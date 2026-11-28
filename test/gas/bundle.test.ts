import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'acorn';
import { afterEach, describe, expect, it } from 'vitest';

import { SETTING_DEFS } from '../../src/core/settings';
import { ADMIN, ALICE, BOB, codeIn, drivers } from '../helpers';
import { loadBundle } from './fakes';
import type { GasWorld } from './fakes';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const worlds: GasWorld[] = [];

/** スプレッドシートに紐づいたスクリプトとして読み込み、初期セットアップまで済ませる。 */
function boot(): GasWorld {
  const w = loadBundle();
  w.sheets.active = w.sheets.newFile('LINE出欠');
  w.call('setup');
  worlds.push(w);
  drivers.push(w.driver);
  return w;
}

/** セットアップ・トークン設定・管理者登録・イベント入力まで済ませた状態。 */
function ready(): GasWorld {
  const w = boot();
  w.ui.answers.push(w.line.accessToken);
  w.call('menuSetToken');
  const code = codeIn(w.ui.shown[0]?.message ?? '');
  w.driver.follow(ADMIN, 'たろう');
  w.driver.say(ADMIN, code);
  w.driver.say(ADMIN, '管理 太郎');
  w.book().sheet('イベント').typeRow({ タイトル: '12月定例会', 開催日: '2026/12/10', 開始時刻: '19:00', 終了時刻: '21:00', 場所: '渋谷カンファレンスルーム' });
  return w;
}

function join2(w: GasWorld, userId: string, name: string): void {
  const code = codeIn(w.driver.say(ADMIN, '招待'));
  w.driver.follow(userId, name);
  w.driver.say(userId, code);
  w.driver.say(userId, name);
}

/** 「設定」シートの値を管理者が書き換えた想定（編集時の onEdit も呼ぶ）。 */
function editSetting(w: GasWorld, key: string, value: string): void {
  const sheet = w.book().sheet('設定');
  sheet.typeWhere('キー', key, '値', value);
  w.call('onEdit', { range: { getSheet: () => sheet } });
}

afterEach(() => {
  for (const w of worlds.splice(0)) {
    // 数式として書き込まれた値や、してはいけない操作が 1 つも無いこと
    expect(w.sheets.formulas).toEqual([]);
    expect(w.violations).toEqual([]);
  }
});

describe('生成物（dist/Code.js）', () => {
  it('ソースから作り直した内容と一致している（ビルドし忘れがない）', async () => {
    const build = (await import(join(ROOT, 'scripts', 'build.mjs'))) as { bundle(): Promise<string> };
    expect(readFileSync(join(ROOT, 'dist', 'Code.js'), 'utf8')).toBe(await build.bundle());
    expect(readFileSync(join(ROOT, 'dist', 'appsscript.json'), 'utf8')).toBe(readFileSync(join(ROOT, 'appsscript.json'), 'utf8'));
  });

  it('ES2019 の構文だけで書かれている（Apps Script で読み込めない新しい構文を含まない）', () => {
    const code = readFileSync(join(ROOT, 'dist', 'Code.js'), 'utf8');
    expect(() => parse(code, { ecmaVersion: 2019, sourceType: 'script' })).not.toThrow();
    expect(code).not.toMatch(/\bimport\s*\(|\bexport\s/);
  });

  it('Apps Script が呼び出す関数を、トップレベルの関数として公開している', () => {
    const w = loadBundle();
    const names = w.globalFunctions();
    for (const name of ['doPost', 'doGet', 'onOpen', 'onEdit', 'setup', 'runScheduler', 'menuSetToken', 'menuSetWebhook', 'menuAnnounce', 'menuRemind', 'menuCheck']) {
      expect(names).toContain(name);
    }
  });

  it('マニフェストは、ウェブアプリを「自分として実行・全員がアクセス可」にし、必要な権限だけを要求する', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'appsscript.json'), 'utf8')) as {
      runtimeVersion: string;
      webapp: { executeAs: string; access: string };
      oauthScopes: string[];
    };
    expect(manifest.runtimeVersion).toBe('V8');
    expect(manifest.webapp).toEqual({ executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' });
    expect(manifest.oauthScopes.slice().sort()).toEqual([
      'https://www.googleapis.com/auth/forms',
      'https://www.googleapis.com/auth/script.container.ui',
      'https://www.googleapis.com/auth/script.external_request',
      'https://www.googleapis.com/auth/script.scriptapp',
      'https://www.googleapis.com/auth/spreadsheets',
    ]);
  });
});

describe('初期セットアップ', () => {
  it('シート・設定・文面・鍵・定期実行トリガーを用意し、管理者登録コードを案内する', () => {
    const w = boot();
    const book = w.book();
    expect(book.getSheets().map((s) => s.getName())).toEqual(['設定', 'イベント', 'メンバー', '紹介コード', '出欠', 'メッセージ', 'ログ']);
    expect(book.sheet('メンバー').header()).toEqual(['会員ID', '名前', '状態', '権限', '紹介者ID', '紹介者名', '紹介コード', 'LINEユーザーID', 'LINE表示名', '登録日時', '更新日時', 'メモ']);
    expect(book.sheet('イベント').frozenRows).toBe(1);

    const settings = book.sheet('設定').records();
    const keys = settings.map((r) => String(r['キー']));
    for (const def of SETTING_DEFS) expect(keys).toContain(def.key);
    expect(keys.filter((k) => k.charAt(0) === '■').length).toBeGreaterThan(3);
    expect(settings.filter((r) => r['キー'] === 'COMMUNITY_NAME')[0]).toMatchObject({ 値: 'サンプル交流会' });
    expect(book.sheet('メッセージ').records().length).toBeGreaterThan(100);

    expect(w.props.SPREADSHEET_ID).toBe(book.getId());
    expect(w.props.WEBHOOK_KEY).toMatch(/^[0-9a-f]{32}$/);
    expect(w.props.MEMBER_KEY_SECRET).toMatch(/^[0-9a-f]{64}$/);
    expect(w.triggers).toEqual([{ handler: 'runScheduler', minutes: 5 }]);

    const dialog = w.ui.shown[0];
    expect(dialog?.title).toBe('初期セットアップが完了しました');
    expect(dialog?.message).toContain('管理者登録コード');
    expect(codeIn(dialog?.message ?? '')).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(book.sheet('紹介コード').records()[0]).toMatchObject({ 発行者ID: 'SYSTEM', 付与権限: '管理者', 最大利用回数: '1', 状態: '有効' });
  });

  it('何度実行しても、値を消したり重複させたりしない', () => {
    const w = boot();
    const book = w.book();
    book.sheet('設定').typeWhere('キー', 'COMMUNITY_NAME', '値', '経営者勉強会');
    const rows = book.sheet('設定').getLastRow();
    const messages = book.sheet('メッセージ').getLastRow();
    const firstCode = codeIn(w.ui.shown[0]?.message ?? '');

    w.call('setup');
    w.call('setup');
    expect(book.sheet('設定').getLastRow()).toBe(rows);
    expect(book.sheet('メッセージ').getLastRow()).toBe(messages);
    expect(book.sheet('設定').records().filter((r) => r['キー'] === 'COMMUNITY_NAME')[0]).toMatchObject({ 値: '経営者勉強会' });
    expect(w.triggers).toHaveLength(1);
    expect(book.sheet('紹介コード').records()).toHaveLength(1);
    expect(codeIn(w.ui.last().message)).toBe(firstCode);
    expect(book.getSheets()).toHaveLength(7);
  });

  it('列を消してしまっても、セットアップをやり直すと末尾に補われる', () => {
    const w = boot();
    const sheet = w.book().sheet('出欠');
    const at = sheet.columnIndex('コメント');
    sheet.cell(1, at).value = '';
    w.call('setup');
    expect(sheet.header()).toContain('コメント');
  });

  it('定期実行の間隔は設定に従う', () => {
    const w = boot();
    editSetting(w, 'SCHEDULER_INTERVAL_MINUTES', '1');
    w.call('setup');
    expect(w.triggers).toEqual([{ handler: 'runScheduler', minutes: 1 }]);
  });

  it('スプレッドシートに紐づいていないスクリプトでは、新しいスプレッドシートを作る', () => {
    const w = loadBundle();
    worlds.push(w);
    w.call('setup');
    expect(Object.keys(w.sheets.files)).toHaveLength(1);
    expect(w.book().getName()).toBe('LINE出欠管理');
    expect(w.ui.shown[0]?.message).toContain('スプレッドシートを新規作成しました');
  });

  it('メニューを追加する', () => {
    const w = boot();
    w.call('onOpen');
    expect(w.ui.menus[0]?.name).toBe('LINE出欠');
    const functions = w.ui.menus[0]?.items.map((i) => i.functionName) ?? [];
    expect(functions).toContain('setup');
    // メニューに載せた関数は、すべて実際に公開されている
    for (const name of functions) expect(w.globalFunctions()).toContain(name);
  });
});

describe('Webhook の入口（doPost）', () => {
  it('鍵が無い・違うリクエストは処理しない', () => {
    const w = ready();
    const body = JSON.stringify({ events: [w.driver.event(ADMIN, 'message', { message: { type: 'text', text: '次回' } })] });
    const sent = w.line.sent.length;
    const opens = w.sheets.openCount;
    w.post(body, '');
    w.post(body, 'wrong-key');
    w.post(body, w.props.WEBHOOK_KEY + 'x');
    expect(w.line.sent.length).toBe(sent);
    expect(w.sheets.openCount).toBe(opens);
    w.post(body);
    expect(w.line.sent.length).toBe(sent + 1);
  });

  it('セットアップ前（鍵が未発行）は、どんなリクエストも受け付けない', () => {
    const w = loadBundle();
    worlds.push(w);
    expect(w.post('{"events":[]}', '')).toEqual({ kind: 'html', content: 'OK' });
    expect(w.sheets.openCount).toBe(0);
  });

  it('応答は HtmlService で返す（ContentService はリダイレクトになるため使わない）', () => {
    const w = ready();
    expect(w.post('{"destination":"U1","events":[]}')).toEqual({ kind: 'html', content: 'OK' });
    expect(w.post('壊れた本文')).toEqual({ kind: 'html', content: 'OK' });
    expect(w.call('doGet')).toMatchObject({ kind: 'html' });
  });

  it('LINE の疎通確認（events が空）では、スプレッドシートを開かない', () => {
    const w = ready();
    const opens = w.sheets.openCount;
    w.post('{"destination":"U1","events":[]}');
    expect(w.sheets.openCount).toBe(opens);
  });

  it('ウェブアプリ実行中は getActiveSpreadsheet() が使えなくても、保存した ID で開いて動く', () => {
    const w = ready();
    w.sheets.active = null;
    expect(w.driver.say(ADMIN, '次回')).toContain('12月定例会');
  });

  it('混雑してロックを取れないときは、やり直しをお願いする', () => {
    const w = ready();
    w.lock.busy = true;
    expect(w.driver.say(ADMIN, '出席')).toContain('ただいま混み合っています');
    w.lock.busy = false;
    expect(w.driver.say(ADMIN, '出席')).toContain('に「出席」で回答しました');
  });
});

describe('スプレッドシートと Google フォームを使った一連の流れ', () => {
  it('登録 → 次回開催 → 回答 → 定期実行でフォームへ出力、までが通る', () => {
    const w = ready();
    const d = w.driver;
    const book = w.book();
    join2(w, ALICE, '山田 花子');

    const next = d.say(ALICE, '次回');
    expect(next).toContain('次回開催のご案内');
    expect(next).toContain('12/10(木) 19:00〜21:00');
    expect(next).toContain('渋谷カンファレンスルーム');
    expect(d.tap(ALICE, '出席')).toContain('12/10(木) 12月定例会 に「出席」で回答しました。');

    // シートには文字列のまま保存される（ID や日付が数値・日付に変換されない）
    expect(book.sheet('メンバー').records()[1]).toMatchObject({ 会員ID: 'M0002', 名前: '山田 花子', 状態: '有効', 紹介者ID: 'M0001', 紹介者名: '管理 太郎' });
    expect(book.sheet('イベント').records()[0]).toMatchObject({ イベントID: 'E0001', 状態: '公開' });
    const attendance = book.sheet('出欠').records()[0];
    expect(attendance).toMatchObject({ イベントID: 'E0001', 会員ID: 'M0002', 名前: '山田 花子', 回答: '出席', 回答元: 'LINE', 版: '1', フォーム連携: '未連携' });
    expect(attendance?.['回答日時']).toBe('2026-11-28 10:00:00');
    for (const sheetName of ['メンバー', '出欠', '紹介コード', 'イベント']) {
      for (const record of book.sheet(sheetName).records()) {
        for (const value of Object.values(record)) expect(typeof value).toBe('string');
      }
    }

    // 定期実行（トリガー）でフォームが作られ、回答が送信される
    expect(w.forms.all()).toHaveLength(0);
    w.call('runScheduler');
    const form = w.forms.all()[0];
    expect(form?.title).toBe('サンプル交流会 出欠 12月定例会');
    expect(form?.published).toBe(true);
    expect(form?.collectEmail).toBe(false);
    expect(form?.items.map((i) => i.title + ':' + i.type)).toEqual([
      'お名前:TEXT',
      '出欠:MULTIPLE_CHOICE',
      'コメント:PARAGRAPH_TEXT',
      '紹介者:TEXT',
      '会員キー（変更しないでください）:TEXT',
    ]);
    expect(form?.item('出欠').choices).toEqual(['出席', '欠席', '未定']);
    expect(form?.answers()).toEqual([
      { お名前: '山田 花子', 出欠: '出席', コメント: '', 紹介者: '管理 太郎', '会員キー（変更しないでください）': expect.stringMatching(/^M0002-[0-9a-f]{12}$/) },
    ]);
    expect(book.sheet('出欠').records()[0]).toMatchObject({ フォーム連携: '連携済み', フォーム回答ID: 'response-1' });
    expect(book.sheet('イベント').records()[0]).toMatchObject({ フォームID: form?.id, フォームURL: form?.getPublishedUrl(), フォーム編集URL: form?.getEditUrl() });

    // 回答を変えると、フォーム上の回答も最新の 1 件に置き換わる
    d.say(ALICE, '欠席');
    d.tap(ALICE, 'コメントを書く');
    d.say(ALICE, '出張のため');
    w.clock.advance(5);
    w.call('runScheduler');
    expect(form?.answers().map((a) => a['出欠'] + '/' + a['コメント'])).toEqual(['欠席/出張のため']);

    expect(d.say(ADMIN, '集計')).toContain('▼欠席 1名\n山田 花子（出張のため）');
    expect(w.logs.filter((l) => l.level === 'error')).toEqual([]);
  });

  it('登録などの記録は「ログ」シートに残り、回答ごとの記録は実行ログだけに出す', () => {
    const w = ready();
    join2(w, ALICE, '山田 花子');
    w.driver.say(ALICE, '出席');
    const log = w.book().sheet('ログ').records();
    expect(log.map((r) => r['種別'])).toContain('register');
    expect(log.map((r) => r['種別'])).not.toContain('answer');
    expect(w.logs.some((l) => l.text.indexOf('[answer]') >= 0)).toBe(true);
  });

  it('書式なしテキストでないセルに入力された日付・時刻・数値（日付型や数値型）も読み取れる', () => {
    const w = ready();
    const sheet = w.book().sheet('イベント');
    const row = sheet.getLastRow() + 1;
    sheet.getRange(row, 1, 1, 26).setNumberFormat('General');
    sheet.typeRow({ タイトル: '新年会', 開催日: '2027/1/15', 開始時刻: '18:30', 定員: '20', 回答期限: '2027/1/10 12:00' });
    expect(sheet.cell(row, sheet.columnIndex('開催日')).value).toBeInstanceOf(Date);
    expect(sheet.cell(row, sheet.columnIndex('定員')).value).toBe(20);

    const list = w.driver.say(ADMIN, '今後の予定');
    expect(list).toContain('新年会');
    expect(list).toContain('2027/1/15(金) 18:30〜');
    expect(list).toContain('回答期限: 2027/1/10(日) 12:00');
    expect(list).toContain('（定員20名）');
    // システムが ID を書き込むときに、表記が変わる値は文字列（書式なしテキスト）にそろえて書き戻す
    expect(sheet.cell(row, sheet.columnIndex('イベントID')).value).toBe('E0002');
    expect(sheet.cell(row, sheet.columnIndex('開催日')).value).toBeInstanceOf(Date);
    expect(sheet.cell(row, sheet.columnIndex('開始時刻')).value).toBe('18:30');
    // 表記が変わらないセル（定員）は書き戻さないので、入力されたときの型のまま
    expect(sheet.cell(row, sheet.columnIndex('定員')).value).toBe(20);
    expect(sheet.cell(row, sheet.columnIndex('回答期限')).value).toBe('2027-01-10 12:00');
  });

  it('フォームで回答する方式: 回答期限を過ぎたらフォームを締め切り、期限を延ばしたら再開する', () => {
    const w = ready();
    editSetting(w, 'FORM_OUTPUT_MODE', 'フォームで回答');
    w.call('menuRunScheduler');
    const form = w.forms.all()[0];
    const events = w.book().sheet('イベント');
    expect(form?.accepting).toBe(true);

    events.typeWhere('タイトル', '12月定例会', '回答期限', '2026-12-07');
    w.clock.set('2026-12-08T09:00:00');
    w.call('menuRunScheduler');
    expect(form?.accepting).toBe(false);
    expect(events.records()[0]).toMatchObject({ フォーム締切済み: 'はい' });

    // 管理者がフォームを「非公開」にしていても、期限を延ばせば公開し直して受付を再開する
    form?.setPublished(false);
    events.typeWhere('タイトル', '12月定例会', '回答期限', '2026-12-09');
    w.call('menuRunScheduler');
    expect(form?.published).toBe(true);
    expect(form?.accepting).toBe(true);
    expect(events.records()[0]).toMatchObject({ フォーム締切済み: '' });
  });

  it('シートの書式が外れていても（貼り付けや書式のクリアなど）、書き込む値は文字列のまま保存される', () => {
    const w = ready();
    const book = w.book();
    for (const name of ['メンバー', '出欠', '紹介コード']) {
      const sheet = book.sheet(name);
      sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).setNumberFormat('General');
    }
    join2(w, ALICE, '山田 花子');
    w.driver.say(ALICE, '出席');
    w.driver.say(ALICE, '欠席');

    const attendance = book.sheet('出欠').records()[0];
    expect(attendance).toMatchObject({ 版: '2', 回答: '欠席', 回答日時: '2026-11-28 10:00:00', 更新日時: '2026-11-28 10:00:00' });
    const member = book.sheet('メンバー').records()[1];
    expect(member).toMatchObject({ 会員ID: 'M0002', 登録日時: '2026-11-28 10:00:00' });
    const invite = book.sheet('紹介コード').records()[1];
    expect(invite).toMatchObject({ 最大利用回数: '1', 利用回数: '1' });
    expect(typeof invite?.['有効期限']).toBe('string');
  });

  it('シートの行が足りなくなっても、行を増やして追記できる', () => {
    const w = ready();
    const sheet = w.book().sheet('ログ');
    const rows = sheet.getMaxRows();
    const members = w.book().sheet('メンバー');
    // 「メンバー」シートを最終行まで埋める
    for (let r = members.getLastRow() + 1; r <= members.getMaxRows(); r++) {
      members.cell(r, 1).value = 'M9' + r;
      members.cell(r, members.columnIndex('名前')).value = '会員' + r;
      members.cell(r, members.columnIndex('LINEユーザーID')).value = 'U' + ('00000000000000000000000000000000' + r).slice(-32);
      members.cell(r, members.columnIndex('状態')).value = '停止';
    }
    const before = members.getMaxRows();
    join2(w, ALICE, '山田 花子');
    expect(members.getMaxRows()).toBeGreaterThan(before);
    const last = members.records()[members.records().length - 1];
    expect(last).toMatchObject({ 名前: '山田 花子', 状態: '有効' });
    expect(typeof last?.['登録日時']).toBe('string');
    expect(sheet.getMaxRows()).toBe(rows);
  });

  it('日付型のセルに入った回答期限・有効期限も、「その日いっぱい」として扱う', () => {
    const w = ready();
    const events = w.book().sheet('イベント');
    events.typeRow({ タイトル: 'A会', 開催日: '2026/12/20', 回答期限: '2026/12/17' }); // 書式なしテキストのセル
    const row = events.getLastRow() + 1;
    events.getRange(row, 1, 1, 26).setNumberFormat('General'); // 日付型になるセル
    events.typeRow({ タイトル: 'B会', 開催日: '2026/12/21', 回答期限: '2026/12/17', 開始時刻: '0:00' });
    expect(events.cell(row, events.columnIndex('回答期限')).value).toBeInstanceOf(Date);

    const list = w.driver.say(ADMIN, '今後の予定');
    expect(list.split('\n').filter((l) => /回答期限/.test(l))).toEqual(['回答期限: 12/17(木) 23:59', '回答期限: 12/17(木) 23:59']);
    // 0:00 開始（時刻だけのセル）も読み取れる
    expect(list).toContain('12/21(月) 00:00〜');

    // 紹介コードの有効期限も同じ
    const invites = w.book().sheet('紹介コード');
    const inviteRow = invites.getLastRow() + 1;
    invites.getRange(inviteRow, 1, 1, 26).setNumberFormat('General');
    invites.typeRow({ コード: 'PARTY2026', 発行者ID: 'M0001', 付与権限: 'メンバー', 最大利用回数: '0', 有効期限: '2026/12/01', 状態: '有効' });
    w.clock.set('2026-12-01T22:00:00');
    w.driver.follow(ALICE, 'はなこ');
    expect(w.driver.say(ALICE, 'PARTY2026')).toContain('紹介コードを確認しました');
  });

  it('初期セットアップをやり直しても、すでに入力されている日付型のセルを壊さない', () => {
    const w = ready();
    const events = w.book().sheet('イベント');
    const row = events.getLastRow() + 1;
    events.getRange(row, 1, 1, 26).setNumberFormat('General');
    events.typeRow({ タイトル: '新年会', 開催日: '2027/1/15', 開始時刻: '18:30' });
    expect(events.cell(row, events.columnIndex('開催日')).value).toBeInstanceOf(Date);

    w.call('setup');
    expect(events.cell(row, events.columnIndex('開催日')).value).toBeInstanceOf(Date);
    expect(w.driver.say(ADMIN, '今後の予定')).toContain('2027/1/15(金) 18:30〜');
    // これから書き込まれる空の行は、書式なしテキストになっている
    expect(events.cell(events.getLastRow() + 1, 1).format).toBe('@');
  });

  it('「設定」シートの行が増減した直後でも、システムは正しい行に書き込む', () => {
    const w = ready();
    editSetting(w, 'FORM_STRATEGY', '共通フォーム');
    w.driver.say(ADMIN, '次回'); // 設定がキャッシュされる
    // 管理者が「設定」シートの先頭付近の行を削除した（行の削除では onEdit は動かない）
    const settings = w.book().sheet('設定');
    settings.deleteRows(2, 1);
    w.driver.say(ADMIN, '出席');
    w.call('runScheduler');

    const form = w.forms.all()[0];
    const rows = settings.records();
    expect(rows.filter((r) => r['キー'] === 'FORM_ID')[0]).toMatchObject({ 値: form?.id });
    expect(rows.filter((r) => r['キー'] === 'FORM_REPLACE_PREVIOUS')[0]).toMatchObject({ 値: 'はい' });
    expect(rows.filter((r) => r['値'] === form?.id)).toHaveLength(1);

    // メニューからの書き込み（ベーシック ID の記録）も同じ
    w.driver.say(ADMIN, 'メニュー'); // 設定がキャッシュされる
    settings.deleteRows(2, 1);
    w.line.botInfo.basicId = '@newbasic';
    w.call('menuConnectionTest');
    const after = settings.records();
    expect(after.filter((r) => r['キー'] === 'LINE_BOT_BASIC_ID')[0]).toMatchObject({ 値: '@newbasic' });
    expect(after.filter((r) => r['値'] === '@newbasic')).toHaveLength(1);
  });

  it('利用者が送った「=」で始まる文字列は、数式としてではなく文字として保存される', () => {
    const w = ready();
    const d = w.driver;
    const code = codeIn(d.say(ADMIN, '招待'));
    d.follow(ALICE, '=HYPERLINK("http://evil.example","x")');
    d.say(ALICE, code);
    d.say(ALICE, '=IMPORTXML("x")');
    d.say(ALICE, '出席');
    d.tap(ALICE, 'コメントを書く');
    d.say(ALICE, '+1名 同伴します');
    w.call('runScheduler');

    const member = w.book().sheet('メンバー').records()[1];
    expect(member?.['名前']).toBe('＝IMPORTXML("x")');
    expect(String(member?.['LINE表示名']).charAt(0)).toBe('＝');
    expect(w.book().sheet('出欠').records()[0]?.['コメント']).toBe('＋1名 同伴します');
    expect(w.sheets.formulas).toEqual([]);
  });

  it('管理者がアポストロフィ付きで入力した「=」や「-」で始まるタイトルも、そのまま扱える', () => {
    const w = ready();
    const sheet = w.book().sheet('イベント');
    sheet.typeWhere('タイトル', '12月定例会', 'タイトル', "'=特別回=");
    w.driver.say(ADMIN, '出席');
    w.call('runScheduler');
    // 「出欠」シートのイベント名は、数式にならず文字のまま書き込まれる
    expect(w.book().sheet('出欠').records()[0]?.['イベント名']).toBe('=特別回=');
    expect(w.forms.all()[0]?.title).toBe('サンプル交流会 出欠 =特別回=');
  });

  it('管理者が独自に足した列（数式を含む）を、システムの書き込みで壊さない', () => {
    const w = ready();
    const sheet = w.book().sheet('メンバー');
    const extra = sheet.getLastColumn() + 1;
    sheet.cell(1, extra).value = '表示用';
    const custom = sheet.cell(2, extra);
    custom.formula = '=B2&"様"';
    custom.value = '管理 太郎様';

    w.driver.say(ADMIN, '名前変更');
    w.driver.say(ADMIN, '管理 一郎');
    expect(sheet.records()[0]).toMatchObject({ 名前: '管理 一郎' });
    expect(sheet.cell(2, extra).formula).toBe('=B2&"様"');
  });

  it('「設定」シートの変更は、編集時にキャッシュが消えてすぐ反映される（消せなくても 5 分で反映）', () => {
    const w = ready();
    const d = w.driver;
    expect(d.say(ADMIN, '次回')).toContain('サンプル交流会');

    // onEdit が動かなかった場合: しばらくは前の設定のまま
    w.book().sheet('設定').typeWhere('キー', 'COMMUNITY_NAME', '値', '経営者勉強会');
    expect(d.say(ADMIN, '次回')).toContain('サンプル交流会');
    w.clock.advance(6);
    expect(d.say(ADMIN, '次回')).toContain('経営者勉強会');

    // onEdit が動いた場合: すぐ反映
    editSetting(w, 'COMMUNITY_NAME', '異業種交流会');
    expect(d.say(ADMIN, '次回')).toContain('異業種交流会');

    // 「メッセージ」シートのカスタム文面も同様
    const messages = w.book().sheet('メッセージ');
    messages.typeWhere('キー', 'event.heading.next', 'カスタム文面', '次の集まり');
    w.call('onEdit', { range: { getSheet: () => messages } });
    expect(d.say(ADMIN, '次回')).toContain('次の集まり');
  });

  it('フォームで回答する方式: 事前入力リンクを配り、フォームの回答を取り込む', () => {
    const w = ready();
    const d = w.driver;
    join2(w, ALICE, '山田 花子');
    editSetting(w, 'FORM_OUTPUT_MODE', 'フォームで回答');
    w.ui.shown.length = 0;
    w.call('menuRunScheduler');
    expect(w.ui.last().message).toContain('作成したフォーム: 1 件');

    const form = w.forms.all()[0];
    const template = String(w.book().sheet('イベント').records()[0]?.['フォーム事前入力URL']);
    expect(template).toContain('{name}');
    expect(template).toContain('{status}');
    expect(template).toContain('{memberKey}');
    expect(template).not.toContain('LAKPH');

    d.say(ALICE, '次回');
    const url = d.uriOf(ALICE, '出席で回答');
    expect(url.indexOf(form?.getPublishedUrl() + '?usp=pp_url&')).toBe(0);
    form?.submitFromUrl(url, { コメント: '楽しみです' });
    w.clock.advance(1);

    const status = d.say(ALICE, '出欠確認');
    expect(status).toContain('あなたの回答: 出席');
    expect(status).toContain('コメント: 楽しみです');
    expect(w.book().sheet('出欠').records()[0]).toMatchObject({ 名前: '山田 花子', 回答: '出席', 回答元: 'フォーム', フォーム連携: '連携済み' });

    // 他人の会員キーに書き換えた回答は取り込まない
    form?.submitFromUrl(url, { '会員キー（変更しないでください）': 'M0001-000000000000', 出欠: '欠席' });
    w.clock.advance(1);
    expect(d.say(ADMIN, '集計')).toContain('▼欠席 0名');
  });

  it('公開状態を指定したフォーム作成や補助的な設定に失敗しても、公開されたフォームを用意できる', () => {
    const w = ready();
    w.forms.rejectPublishArgument = true;
    w.forms.failOptionalSetters = true;
    w.driver.say(ADMIN, '出席');
    w.call('runScheduler');
    const form = w.forms.all()[0];
    expect(form?.published).toBe(true);
    expect(form?.answers().map((a) => a['出欠'])).toEqual(['出席']);
    expect(w.logs.filter((l) => l.level === 'warn').map((l) => l.text).join('\n')).toContain('指定なしで作成します');
  });

  it('フォームへ送信できないとき（1 人 1 回答に制限されたフォームなど）は、回答を保ったまま再送を待つ', () => {
    const w = ready();
    w.driver.say(ADMIN, '出席');
    w.call('runScheduler');
    const form = w.forms.all()[0];
    // 管理者がフォームの設定を「回答を 1 回に制限する」に変えてしまった場合、スクリプトからは送信できない
    form?.setLimitOneResponsePerUser(true);
    w.driver.say(ADMIN, '欠席');
    w.clock.advance(5);
    w.call('runScheduler');
    expect(w.book().sheet('出欠').records()[0]).toMatchObject({ 回答: '欠席', フォーム連携: 'エラー' });
    expect(String(w.book().sheet('出欠').records()[0]?.['フォーム連携メモ'])).toContain('試行1回');
    expect(w.book().sheet('ログ').records().some((r) => r['レベル'] === 'ERROR')).toBe(true);

    form?.setLimitOneResponsePerUser(false);
    w.clock.advance(5);
    w.call('runScheduler');
    expect(w.book().sheet('出欠').records()[0]).toMatchObject({ フォーム連携: '連携済み' });
    expect(form?.answers().map((a) => a['出欠'])).toEqual(['欠席']);
  });

  it('「ログ」シートが大きくなったら、古い行から削除する', () => {
    const w = ready();
    const log = w.book().sheet('ログ');
    for (let i = 0; i < 3600; i++) log.appendRow(['2026-11-01 00:00:00', 'INFO', 'test', '', '行' + i]);
    const before = log.getLastRow();
    w.clock.advance(120);
    w.call('runScheduler');
    expect(log.getLastRow()).toBeLessThan(before);
    expect(log.getLastRow()).toBeLessThanOrEqual(3001 + 10);
    expect(log.header()).toEqual(['日時', 'レベル', '種別', '対象', '内容']);
  });
});

describe('スプレッドシートのメニュー', () => {
  it('アクセストークンは接続を確認できたときだけ保存し、ベーシック ID を設定に記録する', () => {
    const w = boot();
    w.ui.answers.push('wrong-token');
    w.call('menuSetToken');
    expect(w.ui.last().message).toContain('チャネルアクセストークンが正しくありません');
    expect(w.props.LINE_CHANNEL_ACCESS_TOKEN).toBeUndefined();

    w.ui.answers.push('  ' + w.line.accessToken + '\n');
    w.call('menuSetToken');
    expect(w.ui.last().message).toContain('サンプル交流会（@123abcde）');
    expect(w.props.LINE_CHANNEL_ACCESS_TOKEN).toBe(w.line.accessToken);
    expect(w.book().sheet('設定').records().filter((r) => r['キー'] === 'LINE_BOT_BASIC_ID')[0]).toMatchObject({ 値: '@123abcde' });

    // キャンセルしたら何も変えない
    w.ui.answers.push(null);
    w.call('menuSetToken');
    expect(w.props.LINE_CHANNEL_ACCESS_TOKEN).toBe(w.line.accessToken);
  });

  it('Webhook URL は鍵を付けて LINE に設定し、疎通確認の結果を表示する', () => {
    const w = ready();
    const exec = 'https://script.google.com/macros/s/AKfycbx_TEST-id_123/exec';
    w.ui.answers.push('https://example.com/exec');
    w.call('menuSetWebhook');
    expect(w.ui.last().message).toContain('URL の形式が正しくありません');
    expect(w.line.webhookEndpoint).toBe('');

    w.ui.answers.push(exec + '?old=1');
    w.call('menuSetWebhook');
    expect(w.line.webhookEndpoint).toBe(exec + '?key=' + w.props.WEBHOOK_KEY);
    expect(w.props.WEB_APP_URL).toBe(exec);
    expect(w.ui.last().message).toContain('疎通確認: 成功');

    // Google Workspace のドメイン付き URL も受け付ける
    w.ui.answers.push('https://script.google.com/a/macros/example.co.jp/s/AKfycbx_TEST/exec');
    w.call('menuSetWebhook');
    expect(w.line.webhookEndpoint).toContain('/a/macros/example.co.jp/s/AKfycbx_TEST/exec?key=');
  });

  describe('Webhook への応答の返し方を、LINE の疎通確認で実際に確かめて決める', () => {
    const EXEC = 'https://script.google.com/macros/s/AKfycbx_TEST/exec';

    /**
     * LINE の疎通確認の代役: 登録しようとしている URL へ実際に doPost を呼び、
     * 返し方（HtmlService の出力か、何も返さないか）に応じて「LINE から見えるステータス」を決める。
     */
    function lineSees(w: GasWorld, statusFor: (kind: 'html' | 'none') => number): void {
      w.line.webhookTest = (endpoint) => {
        const key = /[?&]key=([^&]+)/.exec(endpoint)?.[1] ?? '';
        const result = w.post('{"destination":"U1","events":[]}', key);
        const statusCode = statusFor(result === undefined ? 'none' : 'html');
        return { statusCode, reason: statusCode === 200 ? 'OK' : 'ERROR_STATUS_CODE' };
      };
    }

    it('HtmlService の出力で 200 になる環境では、そのまま使う', () => {
      const w = ready();
      lineSees(w, () => 200);
      w.ui.answers.push(EXEC);
      w.call('menuSetWebhook');
      expect(w.ui.last().message).toContain('疎通確認: 成功（ステータス 200）');
      expect(w.ui.last().message).not.toContain('切り替えました');
      expect(w.props.WEBHOOK_RESPONSE).toBe('html');
      expect(w.post('{"events":[]}')).toEqual({ kind: 'html', content: 'OK' });
    });

    it('HtmlService の出力がリダイレクト（302）になる環境では、「何も返さない」に自動で切り替える', () => {
      const w = ready();
      lineSees(w, (kind) => (kind === 'html' ? 302 : 200));
      w.ui.answers.push(EXEC);
      w.call('menuSetWebhook');
      expect(w.ui.last().message).toContain('疎通確認: 成功（ステータス 200）');
      expect(w.ui.last().message).toContain('応答の返し方を「none」に切り替えました');
      expect(w.props.WEBHOOK_RESPONSE).toBe('none');
      expect(w.post('{"events":[]}')).toBeUndefined();
      // 切り替えたあとも、メッセージは通常どおり処理される
      expect(w.driver.say(ADMIN, '次回')).toContain('12月定例会');
      // もう一度設定し直しても、うまくいった返し方を保つ
      w.ui.answers.push('');
      w.call('menuSetWebhook');
      expect(w.props.WEBHOOK_RESPONSE).toBe('none');
      expect(w.ui.last().message).not.toContain('切り替えました');
    });

    it('起動が遅くて 1 回目だけ失敗しても、同じ返し方でもう一度確かめる', () => {
      const w = ready();
      let calls = 0;
      w.line.webhookTest = () => {
        calls += 1;
        return calls === 1 ? { statusCode: 0, reason: 'REQUEST_TIMEOUT' } : { statusCode: 200, reason: 'OK' };
      };
      w.ui.answers.push(EXEC);
      w.call('menuSetWebhook');
      expect(w.ui.last().message).toContain('疎通確認: 成功');
      expect(w.props.WEBHOOK_RESPONSE).toBe('html');
    });

    it('どちらの返し方でも 200 にならないときは、元に戻して原因の手がかりを表示する', () => {
      const w = ready();
      lineSees(w, () => 403);
      w.ui.answers.push(EXEC);
      w.call('menuSetWebhook');
      expect(w.ui.last().message).toContain('疎通確認: 失敗（ステータス 403 / ERROR_STATUS_CODE 403）');
      expect(w.ui.last().message).toContain('アクセスできるユーザー: 全員');
      expect(w.props.WEBHOOK_RESPONSE).toBe('html');
    });
  });

  it('Webhook の鍵を再発行すると、古い鍵では届かなくなる', () => {
    const w = ready();
    w.ui.answers.push('https://script.google.com/macros/s/AKfycbx_TEST/exec');
    w.call('menuSetWebhook');
    const oldKey = w.props.WEBHOOK_KEY ?? '';
    w.call('menuRotateWebhookKey');
    expect(w.props.WEBHOOK_KEY).not.toBe(oldKey);
    expect(w.line.webhookEndpoint).toBe('https://script.google.com/macros/s/AKfycbx_TEST/exec?key=' + w.props.WEBHOOK_KEY);

    const body = JSON.stringify({ events: [w.driver.event(ADMIN, 'message', { message: { type: 'text', text: '次回' } })] });
    const sent = w.line.sent.length;
    w.post(body, oldKey);
    expect(w.line.sent.length).toBe(sent);
  });

  it('鍵の再発行で LINE 側の更新に失敗したら、鍵は変えない（古い URL のメッセージを捨てない）', () => {
    const w = ready();
    w.ui.answers.push('https://script.google.com/macros/s/AKfycbx_TEST/exec');
    w.call('menuSetWebhook');
    const oldKey = w.props.WEBHOOK_KEY ?? '';
    const oldUrl = w.line.webhookEndpoint;

    w.line.failNext['/v2/bot/channel/webhook/endpoint'] = [500];
    w.call('menuRotateWebhookKey');
    expect(w.ui.last().message).toContain('処理に失敗しました');
    expect(w.props.WEBHOOK_KEY).toBe(oldKey);
    expect(w.line.webhookEndpoint).toBe(oldUrl);
    // LINE は古い URL のまま送ってくるが、鍵が変わっていないので届く
    expect(w.driver.say(ADMIN, '次回')).toContain('12月定例会');
  });

  it('接続テストと点検で、現在の状態を確認できる', () => {
    const w = ready();
    w.call('menuConnectionTest');
    expect(w.ui.last().message).toContain('公式アカウント: サンプル交流会（@123abcde）');
    expect(w.ui.last().message).toContain('Webhook URL: 未設定');
    expect(w.ui.last().message).toContain('今月の送信数: 0 通 / 上限 200 通');

    w.book().sheet('イベント').typeRow({ タイトル: '日付が変', 開催日: 'らいげつ' });
    editSetting(w, 'REQUIRE_APPROVAL', 'たぶん');
    w.call('menuCheck');
    const message = w.ui.last().message;
    expect(message).toContain('有効メンバー: 1 名（うち管理者 1 名）');
    expect(message).toContain('E0001 12/10(木) 12月定例会');
    expect(message).toContain('⚠ 設定: REQUIRE_APPROVAL');
    expect(message).toContain('⚠ イベント: 「日付が変」');
    expect(message).toContain('⚠ Webhook URL が未設定です。');
  });

  it('管理者登録コードを発行できる', () => {
    const w = ready();
    w.call('menuIssueAdminCode');
    const code = codeIn(w.ui.last().message);
    w.driver.follow(BOB, 'じろう');
    w.driver.say(BOB, code);
    w.driver.say(BOB, '佐藤 次郎');
    expect(w.book().sheet('メンバー').records()[1]).toMatchObject({ 名前: '佐藤 次郎', 権限: '管理者' });
  });

  it('案内とリマインドを、確認のうえで送信できる', () => {
    const w = ready();
    join2(w, ALICE, '山田 花子');
    w.ui.shown.length = 0;

    // 確認で「キャンセル」を選ぶと送らない
    w.ui.confirmations.push(false);
    w.call('menuAnnounce');
    expect(w.line.sent.filter((s) => s.via === 'multicast')).toHaveLength(0);

    w.call('menuAnnounce');
    expect(w.ui.shown.some((s) => s.message.indexOf('2 名に送信します') >= 0)).toBe(true);
    expect(w.ui.last().message).toContain('成功 2 名 / 失敗 0 名');
    expect(w.driver.lastText(ALICE)).toContain('開催のご案内');
    expect(String(w.book().sheet('イベント').records()[0]?.['案内送信日時'])).toMatch(/^2026-11-28 /);

    w.driver.say(ALICE, '出席');
    w.call('menuRemind');
    expect(w.ui.shown.some((s) => s.message.indexOf('1 名に送信します') >= 0)).toBe(true);
    expect(w.driver.lastText(ADMIN)).toContain('出欠のご回答をお願いします');
  });

  it('フォームの用意と再送を、メニューから実行できる', () => {
    const w = ready();
    w.driver.say(ADMIN, '出席');
    w.call('menuPrepareForms');
    expect(w.ui.last().message).toContain('作成したフォーム: 1 件');
    expect(w.ui.last().message).toContain('送信した回答: 1 件');
  });

  it('トークンが未設定などで失敗したときは、原因を表示する', () => {
    const w = boot();
    w.call('menuConnectionTest');
    expect(w.ui.last().message).toContain('チャネルアクセストークンが正しくありません');
    w.call('menuSetWebhook');
    expect(w.ui.last().message).toContain('先に「② LINE のアクセストークンを設定」を実行してください');
  });
});

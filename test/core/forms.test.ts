import { describe, expect, it } from 'vitest';

import { Context } from '../../src/core/context';
import { renderPrefillUrl, signMemberKey, verifyMemberKey } from '../../src/core/forms';
import { ensureEventForm } from '../../src/core/usecases/formSync';
import { NodeCrypto } from '../../src/node/memory';
import type { MemoryForm } from '../../src/node/memory';
import type { LineDriver } from '../../src/node/driver';
import { ADMIN, ALICE, BOB, addEvent, community } from '../helpers';

function onlyForm(d: LineDriver): MemoryForm {
  const forms = Object.values(d.world.forms.forms);
  expect(forms).toHaveLength(1);
  return forms[0] as MemoryForm;
}

function attendanceRow(d: LineDriver, name: string): Record<string, string> {
  const row = d.world.tables.rows('attendance').filter((r) => r['名前'] === name)[0];
  if (!row) throw new Error('出欠の行がありません: ' + name);
  return row;
}

describe('会員キーと事前入力 URL', () => {
  const crypto = new NodeCrypto();

  it('会員キーは書き換えや別イベントへの流用を検出できる', () => {
    const key = signMemberKey(crypto, 'secret', 'E0001', 'M0002');
    expect(key).toMatch(/^M0002-[0-9a-f]{12}$/);
    expect(verifyMemberKey(crypto, 'secret', 'E0001', key)).toBe('M0002');
    expect(verifyMemberKey(crypto, 'secret', 'E0001', ' ' + key + ' ')).toBe('M0002');
    expect(verifyMemberKey(crypto, 'secret', 'E0002', key)).toBeNull();
    expect(verifyMemberKey(crypto, 'other', 'E0001', key)).toBeNull();
    expect(verifyMemberKey(crypto, 'secret', 'E0001', key.replace('M0002', 'M0001'))).toBeNull();
    expect(verifyMemberKey(crypto, 'secret', 'E0001', 'M0002')).toBeNull();
    expect(verifyMemberKey(crypto, 'secret', 'E0001', '')).toBeNull();
  });

  it('事前入力 URL のプレースホルダーを URL エンコードした値に置き換える', () => {
    const template = 'https://docs.google.com/forms/d/e/x/viewform?usp=pp_url&entry.1={name}&entry.2={status}&entry.3={comment}';
    const url = renderPrefillUrl(template, { name: '山田 花子', status: '出席&欠席' });
    expect(url).toBe(
      'https://docs.google.com/forms/d/e/x/viewform?usp=pp_url&entry.1=%E5%B1%B1%E7%94%B0%20%E8%8A%B1%E5%AD%90&entry.2=%E5%87%BA%E5%B8%AD%26%E6%AC%A0%E5%B8%AD&entry.3=',
    );
  });
});

describe('Google フォーム出力（自動送信）', () => {
  it('既定では LINE への応答を優先し、フォームへは定期実行で送信する', () => {
    const d = community();
    d.say(ALICE, '出席');
    expect(Object.keys(d.world.forms.forms)).toHaveLength(0);
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ フォーム連携: '未連携' });

    const report = d.app.runScheduler();
    expect(report).toMatchObject({ skipped: false, synced: 1, syncFailed: 0 });
    const form = onlyForm(d);
    expect(form.title).toBe('サンプル交流会 出欠 12月定例会');
    expect(form.description).toContain('12/10(木) 19:00〜21:00');
    expect(form.items.map((i) => i.title)).toEqual(['お名前', '出欠', 'コメント', '紹介者', '会員キー（変更しないでください）']);
    expect(form.responses).toHaveLength(1);
    expect(form.responses[0]?.values).toMatchObject({ お名前: '山田 花子', 出欠: '出席', 紹介者: '管理 太郎' });
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ フォーム連携: '連携済み' });
    expect(attendanceRow(d, '山田 花子')['フォーム回答ID']).toBe(form.responses[0]?.id);
    expect(d.world.tables.rows('events')[0]).toMatchObject({ フォームID: form.id });
  });

  it('やることが無い定期実行は、シートを開かずに終わる', () => {
    const d = community();
    d.app.runScheduler(true);
    const reads = d.world.tables.reads;
    d.world.clock.advance(5);
    expect(d.app.runScheduler().skipped).toBe(true);
    expect(d.world.tables.reads).toBe(reads);
  });

  it('即時送信の設定では、回答の直後にフォームへ送信する', () => {
    const d = community();
    d.world.tables.setSetting('FORM_SYNC_INLINE', 'はい');
    d.say(ALICE, '出席');
    expect(onlyForm(d).responses).toHaveLength(1);
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ フォーム連携: '連携済み' });
  });

  it('回答を変更すると、フォーム上の古い回答を消して最新の 1 件だけ残す', () => {
    const d = community();
    d.world.tables.setSetting('FORM_SYNC_INLINE', 'はい');
    d.say(ALICE, '出席');
    d.say(ALICE, '欠席');
    d.tap(ALICE, 'コメントを書く');
    d.say(ALICE, '出張のため');
    const form = onlyForm(d);
    expect(form.responses).toHaveLength(1);
    expect(form.responses[0]?.values).toMatchObject({ 出欠: '欠席', コメント: '出張のため' });
  });

  it('変更履歴を残す設定では、古い回答を消さない', () => {
    const d = community();
    d.world.tables.setSetting('FORM_SYNC_INLINE', 'はい');
    d.world.tables.setSetting('FORM_REPLACE_PREVIOUS', 'いいえ');
    d.say(ALICE, '出席');
    d.say(ALICE, '欠席');
    expect(onlyForm(d).responses.map((r) => r.values['出欠'])).toEqual(['出席', '欠席']);
  });

  it('定期実行までに回答が変わった場合は、最新の内容だけを送信する', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.say(ALICE, '未定');
    d.say(BOB, '欠席');
    d.app.runScheduler();
    const responses = onlyForm(d).responses;
    expect(responses).toHaveLength(2);
    expect(responses.map((r) => r.values['お名前'] + ':' + r.values['出欠']).sort()).toEqual(['佐藤 次郎:欠席', '山田 花子:未定']);
  });

  it('フォームへの送信中に回答が変わったら、古い内容を取り消して新しい内容を送り直す', () => {
    const d = community();
    d.world.tables.setSetting('FORM_SYNC_INLINE', 'はい');
    d.say(ALICE, '出席');

    // 「欠席」の送信中（ロックの外）に、別の実行が「未定」へ変更した状況を作る
    const original = d.world.forms.submitResponse.bind(d.world.forms);
    let interleaved = false;
    d.world.forms.submitResponse = (formId, values) => {
      const id = original(formId, values);
      if (!interleaved) {
        interleaved = true;
        d.world.tables.setSetting('FORM_SYNC_INLINE', 'いいえ');
        d.say(ALICE, '未定');
      }
      return id;
    };
    d.say(ALICE, '欠席');
    d.world.forms.submitResponse = original;

    expect(attendanceRow(d, '山田 花子')).toMatchObject({ 回答: '未定', フォーム連携: '未連携' });
    d.app.runScheduler();
    const responses = onlyForm(d).responses;
    expect(responses.map((r) => r.values['出欠'])).toEqual(['未定']);
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ 回答: '未定', フォーム連携: '連携済み' });
  });

  it('同じ回答を 2 つの実行が同時に送信しても、フォームには 1 件しか残らない', () => {
    const d = community();
    d.say(ALICE, '出席');
    // 定期実行がフォームへ送信している最中（ロックの外）に、メニューからの送信が重なった状況
    const original = d.world.forms.submitResponse.bind(d.world.forms);
    let overlapped = false;
    d.world.forms.submitResponse = (formId, values) => {
      if (!overlapped) {
        overlapped = true;
        d.app.prepareForms();
      }
      return original(formId, values);
    };
    d.app.runScheduler();
    d.world.forms.submitResponse = original;

    const form = onlyForm(d);
    expect(form.responses).toHaveLength(1);
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ フォーム連携: '連携済み' });
    expect(attendanceRow(d, '山田 花子')['フォーム回答ID']).toBe(form.responses[0]?.id);
    expect(d.world.logs.errors()).toEqual([]);
  });

  it('送信したあと記録の段階で混雑していたら、送信した回答を取り消して次回やり直す', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.app.runScheduler(true); // フォームを先に用意しておく（回答も 1 件送信される）
    d.say(ALICE, '欠席');

    // フォームへの送信は成功するが、その直後のロックが取れない
    const original = d.world.forms.submitResponse.bind(d.world.forms);
    d.world.forms.submitResponse = (formId, values) => {
      const id = original(formId, values);
      d.world.lock.busy = true;
      return id;
    };
    d.world.clock.advance(5);
    const report = d.app.runScheduler();
    d.world.forms.submitResponse = original;
    d.world.lock.busy = false;

    expect(report).toMatchObject({ synced: 0, syncFailed: 1 });
    // 宙に浮いた回答は残っていない（前回の「出席」だけ）
    expect(onlyForm(d).responses.map((r) => r.values['出欠'])).toEqual(['出席']);
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ 回答: '欠席', フォーム連携: '未連携' });

    // 次の定期実行で送り直され、最新の 1 件に置き換わる
    d.world.clock.advance(5);
    expect(d.app.runScheduler()).toMatchObject({ skipped: false, synced: 1 });
    expect(onlyForm(d).responses.map((r) => r.values['出欠'])).toEqual(['欠席']);
  });

  it('共通フォームは、複数の実行が続けて用意しようとしても 1 つしか作られない', () => {
    const d = community();
    d.world.tables.setSetting('FORM_STRATEGY', '共通フォーム');
    addEvent(d, { title: '新年会', date: '2027-01-15' });
    d.say(ALICE, '次回'); // イベント ID を振っておく
    // 2 つの実行が、どちらも「共通フォームはまだ無い」という設定を読み込んだ状態から始まる
    const first = new Context(d.world.ports);
    const second = new Context(d.world.ports);
    expect(second.settings.formId).toBe('');
    ensureEventForm(first, 'E0001');
    // 後から動く実行は、ロックを取ったあとに最新の設定を読み直すので、同じフォームを使う
    ensureEventForm(second, 'E0002');
    expect(Object.keys(d.world.forms.forms)).toHaveLength(1);
    const ids = d.world.tables.rows('events').map((e) => e['フォームID']);
    expect(ids[0]).toBe(ids[1]);
    expect(d.world.tables.rows('settings').filter((r) => r['キー'] === 'FORM_ID')[0]?.['値']).toBe(ids[0]);
  });

  it('送信に失敗しても回答は失われず、次の定期実行で再送する', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.world.forms.failSubmits = 2;
    expect(d.app.runScheduler()).toMatchObject({ synced: 0, syncFailed: 1 });
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ 回答: '出席', フォーム連携: 'エラー' });
    expect(attendanceRow(d, '山田 花子')['フォーム連携メモ']).toContain('試行1回');
    expect(d.say(ADMIN, '集計')).toContain('フォーム未連携の回答が 1件あります');

    d.world.clock.advance(5);
    expect(d.app.runScheduler()).toMatchObject({ skipped: false, synced: 1 });
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ フォーム連携: '連携済み', フォーム連携メモ: '' });
    expect(onlyForm(d).responses).toHaveLength(1);
  });

  it('5 回失敗したら再送をやめ、管理者の対応を待つ', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.world.forms.failSubmits = 1000;
    for (let i = 0; i < 8; i++) {
      d.app.runScheduler();
      d.world.clock.advance(5);
    }
    expect(attendanceRow(d, '山田 花子')['フォーム連携メモ']).toContain('試行5回');
    const before = d.world.forms.failSubmits;
    d.world.clock.advance(120);
    d.app.runScheduler();
    expect(d.world.forms.failSubmits).toBe(before);
    // 管理者が「未連携」に戻せば、もう一度送信される
    d.world.forms.failSubmits = 0;
    for (const row of d.world.tables.data.attendance.slice(1)) {
      row[10] = '未連携';
      row[12] = '';
    }
    d.world.clock.advance(60);
    expect(d.app.runScheduler().synced).toBe(1);
  });

  it('フォームを作成できないときも、あとで作り直して送信する', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.world.forms.failCreates = 5;
    expect(d.app.runScheduler().synced).toBe(0);
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ フォーム連携: 'エラー' });
    d.world.forms.failCreates = 0;
    d.world.clock.advance(5);
    expect(d.app.runScheduler().synced).toBe(1);
  });

  it('フォーム作成後に選択肢を変えても、フォームを修復して送信する', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.app.runScheduler();
    d.world.tables.setSetting('ATTENDANCE_CHOICES', '出席,欠席,未定,オンライン');
    d.say(BOB, 'オンライン');
    d.world.clock.advance(5);
    expect(d.app.runScheduler().synced).toBe(1);
    const form = onlyForm(d);
    expect(form.items.filter((i) => i.title === '出欠')[0]?.choices).toEqual(['出席', '欠席', '未定', 'オンライン']);
    expect(form.responses.map((r) => r.values['出欠'])).toEqual(['出席', 'オンライン']);
  });

  it('共通フォームでは、1 つのフォームに全開催回の回答を集める', () => {
    const d = community();
    d.world.tables.setSetting('FORM_STRATEGY', '共通フォーム');
    addEvent(d, { title: '新年会', date: '2027-01-15', start: '18:30' });
    d.say(ALICE, '出席');
    d.say(ALICE, '今後の予定');
    d.tap(ALICE, '欠席', 1);
    d.app.runScheduler();

    const form = onlyForm(d);
    expect(form.title).toBe('サンプル交流会 出欠');
    expect(form.items[0]?.title).toBe('開催回');
    expect(form.responses.map((r) => r.values['開催回'] + ':' + r.values['出欠']).sort()).toEqual([
      '2026-12-10 12月定例会:出席',
      '2027-01-15 新年会:欠席',
    ]);
    // 作成したフォームの ID が「設定」シートに記録され、次回以降も同じフォームを使う
    expect(d.world.tables.rows('settings').filter((r) => r['キー'] === 'FORM_ID')[0]?.['値']).toBe(form.id);
    expect(d.world.tables.rows('events').map((e) => e['フォームID'])).toEqual([form.id, form.id]);
  });

  it('フォームを使わない設定では、シートだけに記録する', () => {
    const d = community();
    d.world.tables.setSetting('FORM_OUTPUT_MODE', '使わない');
    d.say(ALICE, '出席');
    d.app.runScheduler(true);
    expect(Object.keys(d.world.forms.forms)).toHaveLength(0);
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ 回答: '出席', フォーム連携: '対象外' });
  });

  it('メニューからフォームの用意と再送をまとめて実行できる', () => {
    const d = community();
    addEvent(d, { title: '新年会', date: '2027-01-15' });
    d.say(ALICE, '出席');
    expect(d.app.prepareForms()).toEqual({ formsCreated: 2, synced: 1, failed: 0 });
  });
});

describe('Google フォームで回答する方式（事前入力リンク）', () => {
  function formMode(): LineDriver {
    const d = community();
    d.world.tables.setSetting('FORM_OUTPUT_MODE', 'フォームで回答');
    d.app.runScheduler(true);
    return d;
  }

  it('カードのボタンが、名前と回答を事前入力したフォームへのリンクになる', () => {
    const d = formMode();
    const card = d.say(ALICE, '次回');
    expect(card).toContain('下のボタンから Google フォームを開き');
    expect(card).toContain('[出席で回答]');
    const url = d.uriOf(ALICE, '出席で回答');
    const form = onlyForm(d);
    expect(url.indexOf('https://docs.google.com/forms/d/e/' + form.id + '/viewform?usp=pp_url&')).toBe(0);
    expect(decodeURIComponent(url)).toContain('=山田 花子');
    expect(decodeURIComponent(url)).toContain('=出席');
    expect(decodeURIComponent(url)).toMatch(/=M0002-[0-9a-f]{12}/);
    // LINE 上ではまだ何も記録されない
    expect(d.world.tables.rows('attendance')).toHaveLength(0);
  });

  it('フォームから送信された回答を取り込み、LINE で確認できる', () => {
    const d = formMode();
    d.say(ALICE, '次回');
    d.world.forms.submitFromUrl(d.uriOf(ALICE, '出席で回答'), { コメント: '=1+1 楽しみです' });
    d.world.clock.advance(1);

    const status = d.say(ALICE, '出欠確認');
    expect(status).toContain('あなたの回答: 出席');
    expect(status).toContain('コメント: ＝1+1 楽しみです');
    expect(status).toContain('フォームで送信した回答は、反映まで少し時間がかかることがあります');
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ 回答: '出席', 回答元: 'フォーム', フォーム連携: '連携済み' });
    expect(d.say(ADMIN, '集計')).toContain('▼出席 1名\n山田 花子');
  });

  it('フォームで回答し直すと最新の回答が有効になり、古い回答は削除される', () => {
    const d = formMode();
    d.say(ALICE, '次回');
    const attend = d.uriOf(ALICE, '出席で回答');
    const absent = d.uriOf(ALICE, '欠席で回答');
    d.world.forms.submitFromUrl(attend);
    d.world.clock.advance(1);
    d.say(ADMIN, '集計');
    d.world.forms.submitFromUrl(absent);
    d.world.clock.advance(1);
    expect(d.say(ADMIN, '集計')).toContain('▼欠席 1名\n山田 花子');
    expect(onlyForm(d).responses.map((r) => r.values['出欠'])).toEqual(['欠席']);
    expect(attendanceRow(d, '山田 花子')).toMatchObject({ 回答: '欠席', 版: '2' });
  });

  it('会員キーを書き換えた回答や、選択肢にない回答は取り込まない', () => {
    const d = formMode();
    d.say(ALICE, '次回');
    const url = d.uriOf(ALICE, '出席で回答');
    d.say(BOB, '次回');
    const bobUrl = d.uriOf(BOB, '出席で回答');
    const bobKey = /=(M0003-[0-9a-f]{12})/.exec(decodeURIComponent(bobUrl))?.[1] ?? '';

    // 他人になりすます（会員ID だけ書き換える）
    d.world.forms.submitFromUrl(url, { '会員キー（変更しないでください）': bobKey.replace(/-.*/, '-000000000000') });
    // 会員キーを消す
    d.world.forms.submitFromUrl(url, { '会員キー（変更しないでください）': '' });
    d.world.clock.advance(1);
    d.say(ADMIN, '集計');
    expect(d.world.tables.rows('attendance')).toHaveLength(0);

    // 管理者がフォームの選択肢を独自に増やし、それが選ばれた場合
    onlyForm(d).items.filter((i) => i.title === '出欠')[0]?.choices?.push('たぶん行く');
    d.world.forms.submitFromUrl(url, { 出欠: 'たぶん行く' });
    d.world.clock.advance(1);
    d.say(ADMIN, '集計');
    expect(d.world.tables.rows('attendance')).toHaveLength(0);
    expect(d.world.logs.entries.filter((e) => e.level === 'WARN').map((e) => e.message).join('\n')).toContain('選択肢にない回答を無視しました');
  });

  it('回答期限を過ぎてからフォームに届いた回答は受け付けない（以前のリンクを開いた場合など）', () => {
    for (const strategy of ['イベントごと', '共通フォーム']) {
      const d = community();
      d.world.tables.setSetting('FORM_OUTPUT_MODE', 'フォームで回答');
      d.world.tables.setSetting('FORM_STRATEGY', strategy);
      (d.world.tables.data.events[1] as string[])[8] = '2026-12-07';
      d.app.runScheduler(true);
      d.say(ALICE, '次回');
      const attend = d.uriOf(ALICE, '出席で回答');
      const absent = d.uriOf(ALICE, '欠席で回答');

      // 期限内の回答は受け付ける
      d.world.clock.set('2026-12-07T23:50:00');
      d.world.forms.submitFromUrl(absent);
      d.world.clock.advance(1);
      expect(d.say(ALICE, '出欠確認')).toContain('あなたの回答: 欠席');

      // 期限後に、古いリンクから回答を変えようとしても反映しない
      d.world.clock.set('2026-12-08T09:00:00');
      if (strategy === '共通フォーム') d.world.forms.submitFromUrl(attend);
      else Object.values(d.world.forms.forms)[0]?.responses.push({ id: 'late', timestampMs: d.world.clock.nowMs(), values: { ...(Object.values(d.world.forms.forms)[0]?.responses[0]?.values ?? {}), 出欠: '出席' } });
      d.world.clock.advance(1);
      expect(d.say(ADMIN, '集計')).toContain('▼欠席 1名\n山田 花子');
      expect(attendanceRow(d, '山田 花子')).toMatchObject({ 回答: '欠席' });
      const warnings = d.world.logs.entries.filter((e) => e.level === 'WARN').map((e) => e.message);
      expect(warnings.filter((m) => m.indexOf('フォームに届いた回答を受け付けませんでした') >= 0)).toHaveLength(1);
      expect(warnings.join('\n')).toContain('回答期限後');
      // 同じ回答について、何度もログを残さない
      d.world.clock.advance(1);
      d.say(ADMIN, '集計');
      expect(d.world.logs.entries.filter((e) => e.message.indexOf('フォームに届いた回答を受け付けませんでした') >= 0)).toHaveLength(1);
    }
  });

  it('回答の変更を禁止している場合、フォームで回答し直しても最初の回答のままにする', () => {
    const d = formMode();
    d.world.tables.setSetting('ALLOW_CHANGE', 'いいえ');
    d.say(ALICE, '次回');
    const attend = d.uriOf(ALICE, '出席で回答');
    const absent = d.uriOf(ALICE, '欠席で回答');
    d.world.forms.submitFromUrl(attend);
    d.world.clock.advance(1);
    d.say(ADMIN, '集計');
    d.world.forms.submitFromUrl(absent);
    d.world.clock.advance(1);
    expect(d.say(ADMIN, '集計')).toContain('▼出席 1名\n山田 花子');
    expect(d.world.logs.entries.map((e) => e.message).join('\n')).toContain('回答の変更は不可');
  });

  it('受付を終了した開催予定に届いたフォーム回答は受け付けない', () => {
    const d = formMode();
    d.say(ALICE, '次回');
    const attend = d.uriOf(ALICE, '出席で回答');
    (d.world.tables.data.events[1] as string[])[9] = '受付終了';
    d.world.forms.submitFromUrl(attend);
    d.world.clock.advance(1);
    expect(d.say(ADMIN, '集計')).toContain('▼出席 0名');
    expect(d.world.logs.entries.map((e) => e.message).join('\n')).toContain('受付していない開催予定');
  });

  it('メニューからのリマインドも、送る前にフォームの回答を取り込む', () => {
    const d = formMode();
    d.say(ALICE, '次回');
    d.world.forms.submitFromUrl(d.uriOf(ALICE, '出席で回答'));
    d.world.clock.advance(1);
    // 花子はフォームで回答済みなので、対象は残りの 2 名
    expect(d.app.previewBroadcast('remind')).toMatchObject({ targets: 2 });
    d.world.forms.submitFromUrl(d.uriOf(ALICE, '出席で回答').replace(/M0002/, 'M0002')); // 変化なし（同じ人の再送）
    const result = d.app.broadcast('E0001', 'remind');
    expect(result).toMatchObject({ targets: 2, ok: 2 });
    expect(d.world.line.sent.filter((s) => s.via === 'multicast')[0]?.to).not.toContain(ALICE);
  });

  it('LINE で「出席」と送っても記録はせず、フォームへのリンクを案内する', () => {
    const d = formMode();
    const reply = d.say(ALICE, '出席');
    expect(reply).toContain('[出席で回答]');
    expect(d.world.tables.rows('attendance')).toHaveLength(0);
    expect(d.say(ALICE, '次回')).not.toContain('コメントを書く');
  });

  it('一斉送信の案内は共通のボタンにし、押した人に個別のリンクを返す', () => {
    const d = formMode();
    d.say(ADMIN, '案内送信');
    d.tap(ADMIN, '送信する');
    expect(d.lastText(ALICE)).toContain('[出欠を回答する]');
    const personal = d.tap(ALICE, '出欠を回答する');
    expect(personal).toContain('[出席で回答]');
    expect(decodeURIComponent(d.uriOf(ALICE, '出席で回答'))).toContain('=山田 花子');
  });

  it('フォームの回答の取り込みは、短時間に何度も行わない', () => {
    const d = formMode();
    d.say(ALICE, '次回');
    const attend = d.uriOf(ALICE, '出席で回答');
    const absent = d.uriOf(ALICE, '欠席で回答');
    d.world.forms.submitFromUrl(attend);
    d.world.clock.advance(1);
    d.say(ALICE, '出欠確認');
    d.world.forms.submitFromUrl(absent);
    // 30 秒以内の再表示では取り込まない
    expect(d.say(ALICE, '出欠確認')).toContain('あなたの回答: 出席');
    d.world.clock.advance(1);
    expect(d.say(ALICE, '出欠確認')).toContain('あなたの回答: 欠席');
  });

  it('回答期限を過ぎたらフォームを締め切り、期限を延ばしたら再開する', () => {
    const d = formMode();
    const form = onlyForm(d);
    (d.world.tables.data.events[1] as string[])[8] = '2026-12-07';
    d.world.clock.set('2026-12-07T12:00:00');
    d.app.runScheduler(true);
    expect(form.accepting).toBe(true);

    d.world.clock.set('2026-12-08T09:00:00');
    d.app.runScheduler(true);
    expect(form.accepting).toBe(false);
    expect(d.world.tables.rows('events')[0]?.['フォーム締切済み']).toBe('はい');

    (d.world.tables.data.events[1] as string[])[8] = '2026-12-09';
    d.app.runScheduler(true);
    expect(form.accepting).toBe(true);
    expect(d.world.tables.rows('events')[0]?.['フォーム締切済み']).toBe('');
  });

  it('フォームが未準備の間は準備中と案内し、次の定期実行（全体実行を待たない）で用意する', () => {
    const d = community();
    // 全体実行は済んでいるが、その時点ではフォームを使わない設定だったので、フォームはまだ無い
    d.world.tables.setSetting('FORM_OUTPUT_MODE', '使わない');
    d.app.runScheduler(true);
    d.world.clock.advance(5);
    d.world.tables.setSetting('FORM_OUTPUT_MODE', 'フォームで回答');
    const card = d.say(ALICE, '次回');
    expect(card).toContain('回答フォームを準備中です');
    expect(card).not.toContain('で回答]');
    // カードを表示した時点で「フォームの準備が必要」という印が付くので、数分後の定期実行で作られる
    d.world.clock.advance(5);
    expect(d.app.runScheduler()).toMatchObject({ skipped: false, full: false, formsCreated: 1 });
    expect(d.say(ALICE, '次回')).toContain('[出席で回答]');
  });

  it('事前入力 URL を作れないときは、原因の手がかりをログに残す', () => {
    const d = community();
    d.world.tables.setSetting('FORM_OUTPUT_MODE', 'フォームで回答');
    d.world.forms.noPrefill = true;
    d.app.runScheduler(true);
    expect(d.say(ALICE, '次回')).toContain('回答フォームを準備中です');
    expect(d.world.logs.errors().join('\n')).toContain('事前入力 URL を作成できませんでした');
  });
});

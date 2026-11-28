import { describe, expect, it } from 'vitest';

import { matchCommand } from '../../src/core/app';
import { validateMessages } from '../../src/core/line/limits';
import { decodePostback, encodePostback } from '../../src/core/line/postback';
import { parseSettings } from '../../src/core/settings';
import { ADMIN, ALICE, BOB, addDecemberMeeting, bootstrapAdmin, community, newDriver } from '../helpers';

describe('Webhook の受け付け', () => {
  it('LINE の疎通確認（events が空）は、シートを開かずに成功を返す', () => {
    const d = newDriver();
    const report = d.app.handleWebhook('{"destination":"U8e742f61d673b39c7fff3cecb7536ef0","events":[]}');
    expect(report).toEqual({ ok: true, events: 0, handled: 0, errors: 0 });
    expect(d.world.tables.reads).toBe(0);
  });

  it('JSON として読めない本文は失敗として扱い、例外は投げない', () => {
    const d = newDriver();
    expect(d.app.handleWebhook('not json').ok).toBe(false);
    expect(d.app.handleWebhook('null')).toMatchObject({ ok: true, events: 0 });
    expect(d.app.handleWebhook('{"events":"x"}')).toMatchObject({ ok: true, events: 0 });
    expect(d.app.handleWebhook('{"events":[null,1,"a"]}')).toMatchObject({ ok: true, handled: 0 });
  });

  it('同じイベントが再配信されても 1 回しか処理しない', () => {
    const d = community();
    const ev = d.event(ALICE, 'message', { message: { type: 'text', text: '出席' } });
    d.deliver([ev]);
    const redelivered = { ...ev, deliveryContext: { isRedelivery: true } };
    expect(d.deliver([redelivered])).toMatchObject({ events: 1, handled: 0 });
    expect(d.world.tables.rows('attendance')).toHaveLength(1);
    expect(d.world.tables.rows('attendance')[0]).toMatchObject({ 版: '1' });
  });

  it('グループ・standby・ユーザー ID なし・未対応の種類のイベントには応答しない', () => {
    const d = community();
    const sent = d.world.line.sent.length;
    const base = d.event(ALICE, 'message', { message: { type: 'text', text: '次回' } });
    const report = d.deliver([
      { ...base, webhookEventId: 'g1', source: { type: 'group', groupId: 'C1', userId: ALICE } },
      { ...base, webhookEventId: 'r1', source: { type: 'room', roomId: 'R1' } },
      { ...base, webhookEventId: 's1', mode: 'standby' },
      { ...base, webhookEventId: 'n1', source: { type: 'user' } },
      { ...base, webhookEventId: 'j1', type: 'join' },
      { ...base, webhookEventId: 'b1', type: 'beacon' },
    ]);
    expect(report).toMatchObject({ events: 6, handled: 0, errors: 0 });
    expect(d.world.line.sent.length).toBe(sent);
  });

  it('1 回の Webhook に複数の人のイベントが入っていても、それぞれ処理する', () => {
    const d = community();
    const report = d.deliver([
      d.event(ALICE, 'message', { message: { type: 'text', text: '出席' } }),
      d.event(BOB, 'message', { message: { type: 'text', text: '欠席' } }),
    ]);
    expect(report).toMatchObject({ events: 2, handled: 2, errors: 0 });
    expect(d.world.tables.rows('attendance').map((r) => String(r['名前']) + String(r['回答'])).sort()).toEqual(['佐藤 次郎欠席', '山田 花子出席']);
  });

  it('カード表示（Flex Message）が拒否されたら、テキスト表示で送り直す', () => {
    const d = community();
    d.world.line.rejectFlex = true;
    const reply = d.say(ALICE, '次回');
    expect(reply).toContain('【次回開催のご案内】');
    expect(reply).toContain('<出席> <欠席> <未定>');
    expect(d.lastMessages(ALICE)[0]?.type).toBe('text');
    // テキスト表示でもボタン（クイックリプライ）から回答できる
    expect(d.tap(ALICE, '出席')).toContain('に「出席」で回答しました');
    // 一斉送信も同様に送り直す
    d.say(ADMIN, '案内送信');
    expect(d.tap(ADMIN, '送信する')).toContain('3名に案内を送信しました');
    expect(d.lastMessages(BOB)[0]?.type).toBe('text');
  });

  it('混雑してロックを取れないときは、やり直しをお願いする', () => {
    const d = community();
    d.world.lock.busy = true;
    expect(d.say(ALICE, '出席')).toContain('ただいま混み合っています');
    expect(d.lastReport).toMatchObject({ errors: 1 });
    d.world.lock.busy = false;
    expect(d.say(ALICE, '出席')).toContain('に「出席」で回答しました');
  });

  it('1 件の処理で想定外のエラーが起きても、ほかのイベントは処理を続ける', () => {
    const d = community();
    const original = d.world.tables.append.bind(d.world.tables);
    let failed = false;
    d.world.tables.append = (table, rows) => {
      if (table === 'attendance' && !failed) {
        failed = true;
        throw new Error('書き込みに失敗（テスト用）');
      }
      original(table, rows);
    };
    const report = d.deliver([
      d.event(ALICE, 'message', { message: { type: 'text', text: '出席' } }),
      d.event(BOB, 'message', { message: { type: 'text', text: '欠席' } }),
    ]);
    expect(report).toMatchObject({ handled: 1, errors: 1 });
    expect(d.lastText(ALICE)).toContain('処理中にエラーが発生しました');
    expect(d.lastText(BOB)).toContain('に「欠席」で回答しました');
    expect(d.world.logs.errors().join('\n')).toContain('書き込みに失敗（テスト用）');
  });

  it('シートの列が欠けているときは、原因をログに残して失敗を返す', () => {
    const d = community();
    d.world.tables.data.settings[0] = ['key', 'value', 'desc'];
    const report = d.deliver([d.event(ALICE, 'message', { message: { type: 'text', text: '次回' } })]);
    expect(report.ok).toBe(false);
    expect(report.reason).toContain('シート「設定」の見出し');
    expect(d.world.logs.errors().join('\n')).toContain('Webhook を処理できません');
  });

  it('LINE への応答に失敗しても、回答の記録は残る', () => {
    const d = community();
    d.world.line.failNext['/v2/bot/message/reply'] = [500];
    d.say(ALICE, '出席');
    expect(d.world.tables.rows('attendance')[0]).toMatchObject({ 回答: '出席' });
    expect(d.world.logs.errors().join('\n')).toContain('応答メッセージの送信に失敗しました');
  });
});

describe('コマンドの解釈と表示の切り替え', () => {
  it('文の中にキーワードがあれば反応し、最も長く一致したコマンドを選ぶ', () => {
    const { settings } = parseSettings({});
    expect(matchCommand(settings, '次回はいつですか?', false, false)).toBe('next');
    expect(matchCommand(settings, '出欠確認', false, false)).toBe('status');
    expect(matchCommand(settings, '今後の予定を教えて', false, false)).toBe('list');
    expect(matchCommand(settings, '予定', false, false)).toBe('next');
    expect(matchCommand(settings, '友人を紹介したい', false, false)).toBe('invite');
    expect(matchCommand(settings, 'こんにちは', false, false)).toBeNull();
    // 管理者のキーワードは、管理者にだけ効く
    expect(matchCommand(settings, '出欠状況', true, false)).toBe('adminSummary');
    expect(matchCommand(settings, '出欠状況', false, false)).toBe('next');
    expect(matchCommand(settings, 'メンバー', false, false)).toBeNull();
    // 完全一致のみ
    expect(matchCommand(settings, '次回はいつですか?', false, true)).toBeNull();
    expect(matchCommand(settings, '次回', false, true)).toBe('next');
  });

  it('完全一致の設定では、キーワードそのものにだけ反応する', () => {
    const d = community();
    d.world.tables.setSetting('KEYWORD_MATCH', '完全一致');
    expect(d.say(ALICE, '次回はいつですか')).toContain('下のメニューから操作を選んでください');
    expect(d.say(ALICE, '次回')).toContain('次回開催のご案内');
  });

  it('長い文章（30 文字超）は、キーワードを含んでいてもコマンドとして扱わない', () => {
    const d = community();
    const long = '先日はありがとうございました。次回もぜひ参加したいと思っています。よろしくお願いします。';
    expect(d.say(ALICE, long)).toContain('下のメニューから操作を選んでください');
  });

  it('認識できないメッセージに返事をしない設定にできる（有人チャットとの併用）', () => {
    const d = community();
    d.world.tables.setSetting('REPLY_UNKNOWN', 'いいえ');
    expect(d.say(ALICE, 'こんにちは')).toBe('');
    expect(d.sticker(ALICE)).toBe('');
    expect(d.say(ALICE, '次回')).toContain('次回開催のご案内');
  });

  it('キーワードと文面をシートから差し替えられる', () => {
    const d = newDriver();
    d.world.tables.setSetting('COMMUNITY_NAME', '経営者勉強会');
    d.world.tables.setSetting('KEYWORDS_NEXT', 'つぎ,ＮＥＸＴ');
    d.world.tables.setMessage('event.heading.next', '【{community}】次の勉強会');
    d.world.tables.setMessage('fallback', 'ご用件はメニューからどうぞ。\\n（{community}事務局）');
    bootstrapAdmin(d);
    addDecemberMeeting(d);
    expect(d.say(ADMIN, 'next')).toContain('【経営者勉強会】次の勉強会');
    expect(d.say(ADMIN, 'つぎはいつ')).toContain('【経営者勉強会】次の勉強会');
    expect(d.say(ADMIN, '次回')).toContain('ご用件はメニューからどうぞ。\n（経営者勉強会事務局）');
    // メニューのボタンは、差し替えた先頭のキーワードを送信する
    expect(d.tap(ADMIN, '次回開催')).toContain('【経営者勉強会】次の勉強会');
  });

  it('テキスト表示の設定では、カードの代わりに文字とクイックリプライで表示する', () => {
    const d = community();
    d.world.tables.setSetting('MESSAGE_STYLE', 'テキスト');
    const reply = d.say(ALICE, '次回');
    expect(reply).toContain('【次回開催のご案内】\n12月定例会\n日時: 12/10(木) 19:00〜21:00');
    expect(d.lastMessages(ALICE).every((m) => m.type === 'text')).toBe(true);
    expect(d.tap(ALICE, '欠席')).toContain('に「欠席」で回答しました');
    // 招待の共有 URL は長いので本文には書かない（ボタンには残る）
    const invite = d.say(ALICE, '招待');
    expect(invite).not.toContain('https://line.me/R/share');
    expect(d.uriOf(ALICE, 'LINEで招待を送る')).toContain('https://line.me/R/share?text=');
  });

  it('ポストバックのデータを組み立て・解釈できる', () => {
    const data = encodePostback({ a: 'ans', e: 'E0001', c: '出席&欠席=?' });
    expect(data).toBe('a=ans&e=E0001&c=%E5%87%BA%E5%B8%AD%26%E6%AC%A0%E5%B8%AD%3D%3F');
    expect(decodePostback(data)).toEqual({ a: 'ans', e: 'E0001', c: '出席&欠席=?' });
    expect(decodePostback('%E0%A4%A')).toEqual({});
    expect(decodePostback('')).toEqual({});
    expect(decodePostback('novalue')).toEqual({});
  });
});

describe('LINE の上限に対する自己検査', () => {
  it('違反しているメッセージを検出できる', () => {
    expect(validateMessages([])).toHaveLength(1);
    expect(validateMessages([{ type: 'text', text: '' }]).join()).toContain('テキストが空');
    expect(validateMessages([{ type: 'text', text: 'あ'.repeat(5001) }]).join()).toContain('5000 文字');
    const many = { items: Array.from({ length: 14 }, (_, i) => ({ type: 'action' as const, action: { type: 'message' as const, label: 'a' + i, text: 'x' } })) };
    expect(validateMessages([{ type: 'text', text: 'ok', quickReply: many }]).join()).toContain('1〜13 個');
    const longLabel = { items: [{ type: 'action' as const, action: { type: 'message' as const, label: 'あ'.repeat(21), text: 'x' } }] };
    expect(validateMessages([{ type: 'text', text: 'ok', quickReply: longLabel }]).join()).toContain('20 文字');
    const badUri = { items: [{ type: 'action' as const, action: { type: 'uri' as const, label: 'x', uri: 'javascript:alert(1)' } }] };
    expect(validateMessages([{ type: 'text', text: 'ok', quickReply: badUri }]).join()).toContain('スキーム');
    expect(
      validateMessages([{ type: 'flex', altText: 'x', contents: { type: 'bubble', body: { type: 'box', layout: 'vertical', contents: [{ type: 'text', text: '' }] } } }]).join(),
    ).toContain('Flex のテキストが空');
  });

  it('極端に長い入力でも、送信するメッセージは上限に収まる', () => {
    const d = newDriver();
    d.world.tables.setSetting('COMMUNITY_NAME', '長'.repeat(200));
    bootstrapAdmin(d, ADMIN, '名'.repeat(30));
    d.world.tables.addRow('events', {
      タイトル: '題'.repeat(300),
      開催日: '2026-12-10',
      場所: '場'.repeat(2000),
      詳細: '詳'.repeat(20000),
    });
    for (const word of ['次回', '出席', '出欠確認', '今後の予定', '集計', '案内送信', 'メンバー', '招待']) d.say(ADMIN, word);
    d.tap(ADMIN, '新しいコードを発行');
    expect(d.world.line.violations).toEqual([]);
    expect(d.world.logs.errors()).toEqual([]);
  });
});

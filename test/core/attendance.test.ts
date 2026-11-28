import { describe, expect, it } from 'vitest';

import { ADMIN, ALICE, BOB, CAROL, addDecemberMeeting, addEvent, bootstrapAdmin, community, join, newDriver } from '../helpers';

describe('次回開催の確認と出欠回答', () => {
  it('開催予定が無いときはその旨を返す', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    expect(d.say(ADMIN, '次回')).toContain('現在、ご案内できる開催予定はありません');
    expect(d.say(ADMIN, '出席')).toContain('現在、ご案内できる開催予定はありません');
    expect(d.say(ADMIN, '出欠確認')).toContain('現在、ご案内できる開催予定はありません');
    expect(d.say(ADMIN, '今後の予定')).toContain('現在、ご案内できる開催予定はありません');
  });

  it('シートに入力したイベントに ID が振られ、状態の空欄は「公開」になる', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    addDecemberMeeting(d);
    d.say(ADMIN, '次回');
    expect(d.world.tables.rows('events')[0]).toMatchObject({ イベントID: 'E0001', 状態: '公開', 開催日: '2026-12-10' });
  });

  it('ボタンでも文字でも回答でき、変更もできる', () => {
    const d = community();
    d.say(ALICE, '次回');
    expect(d.tap(ALICE, '出席')).toContain('に「出席」で回答しました');
    expect(d.say(ALICE, '欠席')).toContain('回答を「出席」から「欠席」に変更しました');
    expect(d.say(ALICE, '　欠席　')).toContain('は「欠席」で回答済みです');
    const rows = d.world.tables.rows('attendance');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ 回答: '欠席', 版: '2', 回答元: 'LINE' });
  });

  it('「出席できません」のような文は、出席の回答として扱わない', () => {
    const d = community();
    d.say(ALICE, '出席できません');
    expect(d.world.tables.rows('attendance')).toHaveLength(0);
  });

  it('回答の変更を禁止できる', () => {
    const d = community();
    d.world.tables.setSetting('ALLOW_CHANGE', 'いいえ');
    d.say(ALICE, '出席');
    expect(d.say(ALICE, '欠席')).toContain('回答の変更は受け付けていません');
    const card = d.say(ALICE, '次回');
    expect(card).toContain('回答の変更は管理者に直接ご連絡ください');
    expect(card).not.toContain('[欠席]');
    expect(d.world.tables.rows('attendance')[0]).toMatchObject({ 回答: '出席' });
  });

  it('回答期限を過ぎると回答・変更できない', () => {
    const d = community();
    for (const row of d.world.tables.data.events.slice(1)) row[8] = '2026-12-07';
    d.say(ALICE, '出席');
    d.world.clock.set('2026-12-07T23:59:30');
    expect(d.say(ALICE, '欠席')).toContain('変更しました');
    d.world.clock.set('2026-12-08T00:00:00');
    expect(d.say(ALICE, '出席')).toContain('回答期限（12/7(月) 23:59）を過ぎています');
    const card = d.say(ALICE, '次回');
    expect(card).toContain('回答期限を過ぎています');
    expect(card).not.toContain('[出席]');
    expect(d.world.tables.rows('attendance')[0]).toMatchObject({ 回答: '欠席' });
  });

  it('開催が終わったイベントは次回として表示しない', () => {
    const d = community();
    addEvent(d, { title: '新年会', date: '2027-01-15', start: '18:30' });
    d.world.clock.set('2026-12-10T20:59:00');
    expect(d.say(ALICE, '次回')).toContain('12月定例会');
    d.world.clock.set('2026-12-10T21:01:00');
    expect(d.say(ALICE, '次回')).toContain('新年会');
  });

  it('定員に達すると出席では受け付けず、空きが出れば受け付ける', () => {
    const d = community();
    for (const row of d.world.tables.data.events.slice(1)) row[7] = '2';
    join(d, CAROL, '高橋 三郎');
    d.say(ADMIN, '出席');
    d.say(ALICE, '出席');
    expect(d.say(BOB, '出席')).toContain('定員（2名）に達したため「出席」では受け付けできません');
    expect(d.say(BOB, '未定')).toContain('に「未定」で回答しました');
    // すでに出席の人は、回答し直しても弾かれない
    expect(d.say(ALICE, '出席')).toContain('回答済みです');
    // 1 人が欠席に変えると空きが出る
    d.say(ADMIN, '欠席');
    expect(d.say(BOB, '出席')).toContain('回答を「未定」から「出席」に変更しました');
    expect(d.say(CAROL, '次回')).toContain('出席予定: 2名（定員2名）');
  });

  it('状態が「受付終了」のイベントは表示するが回答できず、「下書き」「中止」は表示しない', () => {
    const d = community();
    const row = d.world.tables.data.events[1] as string[];
    row[9] = '受付終了';
    const card = d.say(ALICE, '次回');
    expect(card).toContain('12月定例会');
    expect(card).toContain('回答の受付は終了しました');
    expect(d.say(ALICE, '出席')).toContain('現在、回答を受け付けていません');

    row[9] = '下書き';
    expect(d.say(ALICE, '次回')).toContain('開催予定はありません');
    row[9] = '中止';
    expect(d.say(ALICE, '次回')).toContain('開催予定はありません');
  });

  it('入力に不備のあるイベントは公開せず、点検で指摘する', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    addEvent(d, { title: '日付が変', date: '12月10日ごろ' });
    expect(d.say(ADMIN, '次回')).toContain('開催予定はありません');
    const diagnosis = d.app.diagnose();
    expect(diagnosis.eventProblems.join('\n')).toContain('「日付が変」: 開催日「12月10日ごろ」を読み取れません');
    expect(d.world.tables.rows('events')[0]).toMatchObject({ イベントID: '' });
  });

  it('コメントを付けられる', () => {
    const d = community();
    // 回答前はコメントできない
    d.say(ALICE, '次回');
    expect(d.postback(ALICE, 'a=cmt&e=E0001')).toContain('先に出欠を回答してください');
    d.say(ALICE, '次回');
    d.tap(ALICE, '出席');
    expect(d.tap(ALICE, 'コメントを書く')).toContain('コメントを入力して送信してください');
    expect(d.sticker(ALICE)).toContain('文字で送信してください');
    expect(d.say(ALICE, '=1+1 30分ほど遅れます')).toContain('コメントを受け付けました');
    expect(d.world.tables.rows('attendance')[0]).toMatchObject({ コメント: '＝1+1 30分ほど遅れます', 版: '2' });
    expect(d.say(ALICE, '次回')).toContain('コメント: ＝1+1 30分ほど遅れます');
  });

  it('コメントの入力中に別のコマンドを送ると、入力待ちをやめてコマンドを実行する', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.tap(ALICE, 'コメントを書く');
    expect(d.say(ALICE, '出欠確認')).toContain('【出欠確認】');
    // 入力待ちは解除されているので、次の文字はコメントにならない
    d.say(ALICE, 'これはコメントではありません');
    expect(d.world.tables.rows('attendance')[0]).toMatchObject({ コメント: '' });
  });

  it('コメントを無効にするとボタンが出ない', () => {
    const d = community();
    d.world.tables.setSetting('ALLOW_COMMENT', 'いいえ');
    expect(d.say(ALICE, '出席')).not.toContain('コメントを書く');
    expect(d.say(ALICE, '次回')).not.toContain('コメントを書く');
    expect(d.postback(ALICE, 'a=cmt&e=E0001')).toContain('コメントは受け付けていません');
  });

  it('存在しないイベントや不正なデータのボタンは安全に断る', () => {
    const d = community();
    expect(d.postback(ALICE, 'a=ans&e=E9999&c=%E5%87%BA%E5%B8%AD')).toContain('該当する開催予定が見つかりませんでした');
    expect(d.postback(ALICE, 'a=ans&e=E0001&c=%E8%A1%8C%E3%81%8F')).toContain('回答は「出席 / 欠席 / 未定」から選んでください');
    expect(d.postback(ALICE, 'a=show&e=')).toContain('該当する開催予定が見つかりませんでした');
    expect(d.postback(ALICE, '%E0%A4%A')).toContain('下のメニューから操作を選んでください');
    expect(d.postback(ALICE, '')).toContain('下のメニューから操作を選んでください');
    expect(d.world.tables.rows('attendance')).toHaveLength(0);
  });

  it('選択肢を差し替えられる', () => {
    const d = community();
    d.world.tables.setSetting('ATTENDANCE_CHOICES', '参加,不参加,オンライン参加');
    d.world.tables.setSetting('ATTENDING_CHOICES', '参加,オンライン参加');
    d.world.tables.setSetting('REMIND_CHOICES', '');
    const card = d.say(ALICE, '次回');
    expect(card).toContain('[参加]');
    expect(card).toContain('[オンライン参加]');
    d.tap(ALICE, 'オンライン参加');
    d.say(BOB, '参加');
    expect(d.say(ALICE, '次回')).toContain('出席予定: 2名');
    expect(d.say(ALICE, '出席')).not.toContain('回答しました');
  });

  it('出欠確認で、自分の回答と人数を確認できる', () => {
    const d = community();
    addEvent(d, { title: '新年会', date: '2027-01-15', start: '18:30' });
    d.say(ALICE, '出席');
    d.say(BOB, '欠席');
    const status = d.say(ALICE, '出欠確認');
    expect(status).toContain('■ 12/10(木) 19:00〜21:00 12月定例会');
    expect(status).toContain('あなたの回答: 出席');
    expect(status).toContain('出席 1名 / 欠席 1名 / 未定 0名');
    expect(status).toContain('■ 2027/1/15(金) 18:30〜 新年会');
    expect(status).toContain('あなたの回答: 未回答');
    expect(status).not.toContain('佐藤 次郎');
    // 「回答を変更する」から次回のカードを開ける
    expect(d.tap(ALICE, '回答を変更する')).toContain('次回開催のご案内');
  });

  it('出欠状況の公開範囲を切り替えられる', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.say(BOB, '欠席');

    d.world.tables.setSetting('SHOW_ATTENDEES', '名前も表示');
    const names = d.say(ALICE, '出欠確認');
    expect(names).toContain('出席: 山田 花子');
    expect(names).toContain('欠席: 佐藤 次郎');

    d.world.tables.setSetting('SHOW_ATTENDEES', '非表示');
    const hidden = d.say(ALICE, '出欠確認');
    expect(hidden).toContain('あなたの回答: 出席');
    expect(hidden).not.toContain('1名');
    expect(d.say(ALICE, '次回')).not.toContain('出席予定');
    // 管理者には人数が見える
    expect(d.say(ADMIN, '次回')).toContain('出席予定: 1名');
  });

  it('今後の予定を一覧でき、個別に回答できる', () => {
    const d = community();
    addEvent(d, { title: '新年会', date: '2027-01-15', start: '18:30' });
    addEvent(d, { title: '春の交流会', date: '2027-03-10', start: '19:00' });
    d.world.tables.setSetting('UPCOMING_MAX', '2');
    const list = d.say(ALICE, '今後の予定');
    expect(list).toContain('12月定例会');
    expect(list).toContain('新年会');
    expect(list).not.toContain('春の交流会');
    // 2 件目（新年会）の「出席」を押す
    expect(d.tap(ALICE, '出席', 1)).toContain('2027/1/15(金) 新年会 に「出席」で回答しました');
    expect(d.world.tables.rows('attendance')[0]).toMatchObject({ イベントID: 'E0002', 回答: '出席' });
  });

  it('停止中のメンバーの回答は集計に数えない', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.say(BOB, '出席');
    for (const row of d.world.tables.data.members) {
      if (row[1] === '佐藤 次郎') row[2] = '停止';
    }
    expect(d.say(ALICE, '次回')).toContain('出席予定: 1名');
  });

  it('名前を変更すると、集計にも新しい名前で表示される', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.say(ALICE, '名前変更');
    d.say(ALICE, '鈴木 花子');
    expect(d.say(ADMIN, '集計')).toContain('鈴木 花子');
  });
});

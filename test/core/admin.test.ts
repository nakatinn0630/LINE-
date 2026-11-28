import { describe, expect, it } from 'vitest';

import { ADMIN, ALICE, BOB, CAROL, addEvent, bootstrapAdmin, codeIn, community, join, newDriver } from '../helpers';

describe('管理者の機能', () => {
  it('メンバーは管理者のコマンドもボタンも使えない', () => {
    const d = community();
    for (const word of ['管理', '集計', '案内送信', 'リマインド', 'イベント登録', 'メンバー', '承認待ち']) {
      expect(d.say(ALICE, word)).toContain('下のメニューから操作を選んでください');
    }
    const issued = String(Math.floor(d.world.clock.nowMs() / 60000));
    for (const data of ['a=sum&e=E0001', 'a=ann&e=E0001', 'a=annok&e=E0001&t=' + issued, 'a=remok&e=E0001&t=' + issued, 'a=evok', 'a=apv&m=M0003', 'a=rej&m=M0003']) {
      expect(d.postback(ALICE, data)).toContain('下のメニューから操作を選んでください');
    }
    expect(d.world.line.sent.filter((s) => s.via !== 'reply')).toHaveLength(0);
    expect(d.world.tables.rows('members').map((m) => m['状態'])).toEqual(['有効', '有効', '有効']);
    expect(d.say(ALICE, 'メニュー')).not.toContain('<管理>');
  });

  it('集計で、回答ごとの名前・コメント・未回答者を確認できる', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.tap(ALICE, 'コメントを書く');
    d.say(ALICE, '30分ほど遅れます');
    d.say(BOB, '未定');
    const summary = d.say(ADMIN, '集計');
    expect(summary).toContain('【出欠集計】12/10(木) 19:00〜21:00 12月定例会');
    expect(summary).toContain('有効メンバー 3名 / 回答 2名 / 未回答 1名');
    expect(summary).toContain('▼出席 1名\n山田 花子（30分ほど遅れます）');
    expect(summary).toContain('▼未定 1名\n佐藤 次郎');
    expect(summary).toContain('▼未回答 1名\n管理 太郎');
  });

  it('集計は、ほかの開催予定にも切り替えられる', () => {
    const d = community();
    addEvent(d, { title: '新年会', date: '2027-01-15', start: '18:30' });
    d.say(ADMIN, '集計');
    expect(d.tap(ADMIN, '2027/1/15(金) 新年会')).toContain('【出欠集計】2027/1/15(金) 18:30〜 新年会');
  });

  it('案内送信は、人数と今月の通数を確認してから有効メンバー全員に送る', () => {
    const d = community();
    join(d, CAROL, '高橋 三郎');
    d.unfollow(CAROL);
    d.world.line.quotaUsed = 34;

    const confirm = d.say(ADMIN, '案内送信');
    expect(confirm).toContain('12月定例会 の案内を、メンバー 3名に送信します');
    expect(confirm).toContain('今月の送信数: 34通 / 上限 200通（今回の送信後: 37通）');
    expect(d.world.line.sent.filter((s) => s.via === 'multicast')).toHaveLength(0);

    expect(d.tap(ADMIN, '送信する')).toContain('3名に案内を送信しました');
    const casts = d.world.line.sent.filter((s) => s.via === 'multicast');
    expect(casts).toHaveLength(1);
    expect(casts[0]?.to.slice().sort()).toEqual([ADMIN, ALICE, BOB].sort());
    expect(d.world.tables.rows('events')[0]?.['案内送信日時']).toBe('2026-11-28 10:00:00');

    // 届いた案内のボタンから、そのまま回答できる
    expect(d.lastText(ALICE)).toContain('開催のご案内');
    expect(d.tap(ALICE, '出席')).toContain('に「出席」で回答しました');
  });

  it('送信ボタンの二度押しや、時間がたった確認画面からは送信しない', () => {
    const d = community();
    d.say(ADMIN, '案内送信');
    const send = d.findAction(ADMIN, '送信する');
    d.perform(ADMIN, send);
    expect(d.perform(ADMIN, send)).toContain('この送信はすでに実行されています');
    expect(d.world.line.sent.filter((s) => s.via === 'multicast')).toHaveLength(1);

    d.say(ADMIN, 'リマインド');
    const remind = d.findAction(ADMIN, '送信する');
    d.world.clock.advance(16);
    expect(d.perform(ADMIN, remind)).toContain('確認の有効時間が過ぎました');
    expect(d.world.line.sent.filter((s) => s.via === 'multicast')).toHaveLength(1);
  });

  it('確認画面で「やめる」を選ぶと送信しない', () => {
    const d = community();
    d.say(ADMIN, '案内送信');
    expect(d.tap(ADMIN, 'やめる')).toContain('操作を取り消しました');
    expect(d.world.line.sent.filter((s) => s.via === 'multicast')).toHaveLength(0);
  });

  it('今月の上限を超える場合は確認画面で警告し、LINE が拒否したら失敗を伝える', () => {
    const d = community();
    d.world.line.quotaUsed = 199;
    const confirm = d.say(ADMIN, '案内送信');
    expect(confirm).toContain('今回の送信で今月の上限を超えます');
    expect(d.tap(ADMIN, '送信する')).toContain('送信に失敗しました');
    expect(d.world.tables.rows('events')[0]?.['案内送信日時']).toBe('');
    expect(d.world.logs.errors().join('\n')).toContain('一斉送信に失敗しました');
  });

  it('上限なしのプランや、通数を取得できない場合も確認画面を出せる', () => {
    const d = community();
    d.world.line.quotaLimit = null;
    expect(d.say(ADMIN, '案内送信')).toContain('上限なしのプラン');
    d.world.line.failNext['/v2/bot/message/quota'] = [500];
    expect(d.say(ADMIN, '案内送信')).toContain('今月の送信可能数は取得できませんでした');
  });

  it('リマインドは、未回答者と「未定」の人にだけ送る', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.say(BOB, '未定');
    expect(d.say(ADMIN, 'リマインド')).toContain('未回答者 2名に、回答のお願いを送信します');
    expect(d.tap(ADMIN, '送信する')).toContain('2名にリマインドを送信しました');
    const cast = d.world.line.sent.filter((s) => s.via === 'multicast')[0];
    expect(cast?.to.slice().sort()).toEqual([ADMIN, BOB].sort());
    expect(d.lastText(BOB)).toContain('出欠のご回答をお願いします');

    d.say(ADMIN, '欠席');
    d.say(BOB, '欠席');
    expect(d.say(ADMIN, 'リマインド')).toContain('未回答のメンバーはいません');
  });

  it('回答を受け付けていない開催予定には案内を送れない', () => {
    const d = community();
    (d.world.tables.data.events[1] as string[])[9] = '受付終了';
    expect(d.say(ADMIN, '案内送信')).toContain('現在、回答を受け付けていません');
  });

  it('500 人を超える場合は 500 人ごとに分けて送る', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    addEvent(d, { title: '大交流会', date: '2026-12-20' });
    for (let i = 0; i < 1200; i++) {
      d.world.tables.addRow('members', {
        会員ID: 'M' + (1000 + i),
        名前: '会員' + i,
        状態: '有効',
        権限: 'メンバー',
        LINEユーザーID: 'U' + ('0000000000000000000000000000000' + i).slice(-32),
      });
    }
    d.world.line.quotaLimit = null;
    d.say(ADMIN, '案内送信');
    expect(d.tap(ADMIN, '送信する')).toContain('1201名に案内を送信しました');
    expect(d.world.line.sent.filter((s) => s.via === 'multicast').map((s) => s.to.length)).toEqual([500, 500, 201]);
  });

  it('LINE からイベントを登録できる（日時は選択でも文字入力でも可）', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    expect(d.say(ADMIN, 'イベント登録')).toContain('タイトルを送信してください');
    expect(d.say(ADMIN, '   ')).toContain('タイトルは 1〜60 文字で送信してください');
    expect(d.say(ADMIN, '12月定例会')).toContain('開催日時を指定してください');
    expect(d.say(ADMIN, 'らいしゅう')).toContain('日時を読み取れませんでした');
    expect(d.say(ADMIN, '2026-11-01 19:00')).toContain('過去の日時は登録できません');
    expect(d.say(ADMIN, '12/10 19:00')).toContain('場所を送信してください');
    const confirm = d.say(ADMIN, '渋谷カンファレンスルーム');
    expect(confirm).toContain('この内容で登録しますか？');
    expect(confirm).toContain('日時: 12/10(木) 19:00〜');
    expect(confirm).toContain('場所: 渋谷カンファレンスルーム');
    expect(d.tap(ADMIN, '登録する')).toContain('開催予定を登録しました');

    expect(d.world.tables.rows('events')[0]).toMatchObject({
      イベントID: 'E0001', タイトル: '12月定例会', 開催日: '2026-12-10', 開始時刻: '19:00', 場所: '渋谷カンファレンスルーム', 状態: '公開',
    });
    // 登録直後にフォームも用意される
    expect(Object.keys(d.world.forms.forms)).toHaveLength(1);
    expect(d.world.tables.rows('events')[0]?.['フォームURL']).toContain('https://docs.google.com/forms/');
    // 二度押ししても重複登録しない
    expect(d.postback(ADMIN, 'a=evok')).toContain('確認の有効時間が過ぎました');
    expect(d.world.tables.rows('events')).toHaveLength(1);
  });

  it('イベント登録は日時選択のボタンと「なし」でも進められ、途中でやめられる', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    d.say(ADMIN, 'イベント登録');
    d.say(ADMIN, '新年会');
    expect(d.pickDateTime(ADMIN, '日時を選ぶ', '2027-01-15T18:30')).toContain('場所を送信してください');
    expect(d.tap(ADMIN, 'なし')).toContain('場所: なし');
    expect(d.tap(ADMIN, 'やめる')).toContain('操作を取り消しました');
    expect(d.world.tables.rows('events')).toHaveLength(0);

    // 会話の状態が失われた（時間切れなど）あとのボタンは安全に断る
    d.say(ADMIN, 'イベント登録');
    d.say(ADMIN, '新年会');
    d.world.cache.clear();
    expect(d.postback(ADMIN, 'a=evwhen', { datetime: '2027-01-15T18:30' })).toContain('確認の有効時間が過ぎました');
  });

  it('メンバーの一覧を表示できる', () => {
    const d = community();
    const list = d.say(ADMIN, 'メンバー');
    expect(list).toContain('【メンバー】有効 3名 / 承認待ち 0名 / 停止・ブロック 0名');
    expect(list).toContain('管理 太郎★（紹介: なし）');
    expect(list).toContain('山田 花子（紹介: 管理 太郎）');
  });

  it('テキスト表示でも、承認待ちが複数いるときに 1 人ずつ承認・見送りを選べる', () => {
    const d = newDriver();
    d.world.tables.setSetting('REQUIRE_APPROVAL', 'はい');
    d.world.tables.setSetting('MESSAGE_STYLE', 'テキスト');
    bootstrapAdmin(d);
    for (const [id, name] of [[ALICE, '山田 花子'], [BOB, '佐藤 次郎']] as const) {
      const code = codeIn(d.say(ADMIN, '招待'));
      d.follow(id);
      d.say(id, code);
      d.say(id, name);
    }
    const list = d.say(ADMIN, '承認待ち');
    expect(list).toContain('山田 花子');
    expect(list).toContain('佐藤 次郎');
    const labels = d.actions(ADMIN).map((a) => a.label);
    expect(labels).toContain('承認する: 山田 花子');
    expect(labels).toContain('見送る: 山田 花子');
    expect(labels).toContain('承認する: 佐藤 次郎');
    expect(labels).toContain('見送る: 佐藤 次郎');
    expect(d.tap(ADMIN, '見送る: 佐藤 次郎')).toContain('佐藤 次郎さんの登録を見送りました');
    d.say(ADMIN, '承認待ち');
    expect(d.tap(ADMIN, '承認する')).toContain('山田 花子さんを承認しました');
    expect(d.world.tables.rows('members').map((m) => m['状態'])).toEqual(['有効', '有効', '停止']);
  });

  it('日時選択ボタンの名前を長い文面に差し替えても、LINE の上限に収まる', () => {
    const d = newDriver();
    d.world.tables.setMessage('button.pickDateTime', 'ここを押してカレンダーから開催する日時を選んでください');
    bootstrapAdmin(d);
    d.say(ADMIN, 'イベント登録');
    expect(d.say(ADMIN, '12月定例会')).toContain('開催日時を指定してください');
    expect(d.actions(ADMIN)[0]?.label.length).toBeLessThanOrEqual(20);
  });

  it('スプレッドシートのメニューからも案内を送信できる', () => {
    const d = community();
    const preview = d.app.previewBroadcast('announce');
    expect(preview).toMatchObject({ eventId: 'E0001', label: '12/10(木) 12月定例会', targets: 3 });
    const result = d.app.broadcast('E0001', 'announce');
    expect(result).toEqual({ targets: 3, ok: 3, ng: 0 });
    expect(d.lastText(BOB)).toContain('開催のご案内');
  });
});

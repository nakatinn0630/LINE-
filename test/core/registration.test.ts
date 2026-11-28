import { describe, expect, it } from 'vitest';

import { ADMIN, ALICE, BOB, CAROL, addDecemberMeeting, bootstrapAdmin, codeIn, join, newDriver } from '../helpers';

describe('紹介制の登録', () => {
  it('友だち追加 → 紹介コード → 名前 の順に登録できる', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    const code = codeIn(d.say(ADMIN, '招待'));

    expect(d.follow(ALICE, 'はなこ')).toContain('このアカウントは紹介制です');
    expect(d.say(ALICE, code)).toContain('紹介コードを確認しました（ご紹介者: 管理 太郎さん）');
    expect(d.say(ALICE, '山田 花子')).toContain('山田 花子さん、登録が完了しました');

    const members = d.world.tables.rows('members');
    expect(members).toHaveLength(2);
    expect(members[0]).toMatchObject({ 会員ID: 'M0001', 名前: '管理 太郎', 権限: '管理者', 状態: '有効', 紹介者ID: '' });
    expect(members[1]).toMatchObject({
      会員ID: 'M0002', 名前: '山田 花子', 権限: 'メンバー', 状態: '有効',
      紹介者ID: 'M0001', 紹介者名: '管理 太郎', LINEユーザーID: ALICE, LINE表示名: 'はなこ',
    });
    // 紹介コードは登録完了の時点で 1 回分消費される
    const invite = d.world.tables.rows('invites').filter((r) => r['発行者ID'] === 'M0001')[0];
    expect(invite).toMatchObject({ 利用回数: '1', 最大利用回数: '1' });
  });

  it('紹介の連鎖（誰が誰を紹介したか）が記録される', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    join(d, ALICE, '山田 花子', ADMIN);
    join(d, BOB, '佐藤 次郎', ALICE);
    const bob = d.world.tables.rows('members')[2];
    expect(bob).toMatchObject({ 名前: '佐藤 次郎', 紹介者ID: 'M0002', 紹介者名: '山田 花子' });
  });

  it('コードを持たない人は登録できず、雑談はコードの失敗として数えない', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    d.follow(ALICE);
    for (let i = 0; i < 10; i++) {
      expect(d.say(ALICE, 'こんにちは、入会したいです')).toContain('ご利用には紹介コードが必要です');
    }
    expect(d.sticker(ALICE)).toContain('ご利用には紹介コードが必要です');
    expect(d.say(ALICE, '次回')).toContain('ご利用には紹介コードが必要です');
    expect(d.world.tables.rows('members')).toHaveLength(1);
  });

  it('全角・小文字・空白入りのコードも受け付ける', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    const code = codeIn(d.say(ADMIN, '招待'));
    const zenkaku = code
      .toLowerCase()
      .replace('-', ' ')
      .replace(/[a-z0-9]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
    d.follow(ALICE);
    expect(d.say(ALICE, zenkaku)).toContain('紹介コードを確認しました');
  });

  it('ハイフンの代わりに長音記号や全角ダッシュで打ったコードも受け付ける', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    for (const dash of ['ー', '－', '‐', '–', '—', '−', 'ｰ']) {
      const code = codeIn(d.say(ADMIN, '招待'));
      const userId = 'Udash' + dash.charCodeAt(0);
      d.follow(userId);
      expect(d.say(userId, code.replace('-', dash))).toContain('紹介コードを確認しました');
      expect(d.say(userId, '参加者' + dash.charCodeAt(0))).toContain('登録が完了しました');
    }
  });

  it('名前を聞かれているときに紹介コードをもう一度送っても、コードを名前として登録しない', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    const code = codeIn(d.say(ADMIN, '招待'));
    d.follow(ALICE);
    d.say(ALICE, code);
    expect(d.say(ALICE, code)).toContain('お名前（フルネーム）を送信してください');
    expect(d.say(ALICE, code.toLowerCase().replace('-', ' '))).toContain('お名前（フルネーム）を送信してください');
    expect(d.world.tables.rows('members')).toHaveLength(1);
    expect(d.say(ALICE, '山田 花子')).toContain('山田 花子さん、登録が完了しました');
    // 英数字だけの名前（コードではないもの）は、そのまま名前として使える
    const code2 = codeIn(d.say(ADMIN, '招待'));
    d.follow(BOB);
    d.say(BOB, code2);
    expect(d.say(BOB, 'Taro Yamada')).toContain('Taro Yamadaさん、登録が完了しました');
  });

  it('誤ったコードを 5 回続けると受付を一時停止し、30 分後に再開する', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    const code = codeIn(d.say(ADMIN, '招待'));
    d.follow(ALICE);
    for (let i = 0; i < 5; i++) {
      expect(d.say(ALICE, 'ZZZZ-ZZZ' + (i + 2))).toContain('紹介コードを確認できませんでした');
    }
    expect(d.say(ALICE, 'ZZZZ-ZZZ9')).toContain('受付を一時停止しています');
    // 停止中は正しいコードでも受け付けない
    expect(d.say(ALICE, code)).toContain('受付を一時停止しています');
    d.world.clock.advance(31);
    expect(d.say(ALICE, code)).toContain('紹介コードを確認しました');
  });

  it('期限切れ・使用済み・無効のコードでは登録できない', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    const code = codeIn(d.say(ADMIN, '招待'));

    // 使用済み（1 回限りのコードを 2 人目が使う）
    d.follow(ALICE);
    d.say(ALICE, code);
    d.say(ALICE, '山田 花子');
    d.follow(BOB);
    expect(d.say(BOB, code)).toContain('上限に達しています');

    // 期限切れ（既定は 14 日間）
    const second = codeIn(d.tap(ADMIN, '新しいコードを発行'));
    d.world.clock.advance(15 * 24 * 60);
    expect(d.say(BOB, second)).toContain('有効期限が切れています');

    // 管理者がシートで「無効」にしたコード
    const third = codeIn(d.say(ADMIN, '招待'));
    for (const row of d.world.tables.data.invites) {
      if (row[0] === third.replace('-', '')) row[7] = '無効';
    }
    expect(d.say(BOB, third)).toContain('紹介コードを確認できませんでした');
    expect(d.world.tables.rows('members')).toHaveLength(2);
  });

  it('紹介者が停止されると、その人のコードは使えなくなる', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    join(d, ALICE, '山田 花子');
    const code = codeIn(d.say(ALICE, '招待'));
    for (const row of d.world.tables.data.members) {
      if (row[1] === '山田 花子') row[2] = '停止';
    }
    d.follow(BOB);
    expect(d.say(BOB, code)).toContain('紹介コードを確認できませんでした');
    // 停止された本人も利用できない
    expect(d.say(ALICE, '次回')).toContain('現在ご利用いただけません');
  });

  it('名前の入力を検証し、途中でやめられる', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    const code = codeIn(d.say(ADMIN, '招待'));
    d.follow(ALICE);
    d.say(ALICE, code);
    expect(d.sticker(ALICE)).toContain('文字で送信してください');
    expect(d.say(ALICE, 'あ'.repeat(31))).toContain('お名前は 1〜30 文字で送信してください');
    expect(d.say(ALICE, 'キャンセル')).toContain('操作を取り消しました');
    // やめたあとは、もう一度コードから（コードは消費されていない）
    expect(d.say(ALICE, '山田 花子')).toContain('ご利用には紹介コードが必要です');
    d.say(ALICE, code);
    expect(d.say(ALICE, '山田 花子')).toContain('登録が完了しました');
  });

  it('名前や LINE 表示名に含まれる数式や制御文字を無害化して保存する', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    const code = codeIn(d.say(ADMIN, '招待'));
    d.follow(ALICE, '=HYPERLINK("http://evil.example","x")');
    d.say(ALICE, code);
    d.say(ALICE, '=IMPORTXML("x")\n改行');
    const row = d.world.tables.rows('members')[1];
    expect(row?.['名前']).toBe('＝IMPORTXML("x") 改行');
    expect(row?.['LINE表示名']?.charAt(0)).toBe('＝');
    for (const cell of Object.values(row ?? {})) expect(/^[=+\-@]/.test(cell)).toBe(false);
  });

  it('名前を聞かない設定では LINE の表示名で登録する', () => {
    const d = newDriver();
    d.world.tables.setSetting('ASK_NAME', 'いいえ');
    bootstrapAdmin(d);
    const code = codeIn(d.say(ADMIN, '招待'));
    d.follow(ALICE, 'はなこ🌸');
    expect(d.say(ALICE, code)).toContain('はなこ🌸さん、登録が完了しました');

    // 表示名を取得できない場合は名前を聞く
    const code2 = codeIn(d.say(ADMIN, '招待'));
    d.deliver([d.event(BOB, 'follow')]);
    expect(d.say(BOB, code2)).toContain('お名前（フルネーム）を送信してください');
    expect(d.say(BOB, '佐藤 次郎')).toContain('登録が完了しました');
  });

  it('承認制では、管理者が承認するまで利用できない', () => {
    const d = newDriver();
    d.world.tables.setSetting('REQUIRE_APPROVAL', 'はい');
    bootstrapAdmin(d);
    addDecemberMeeting(d);
    const code = codeIn(d.say(ADMIN, '招待'));
    d.follow(ALICE);
    d.say(ALICE, code);
    expect(d.say(ALICE, '山田 花子')).toContain('管理者の承認後にご利用いただけます');
    expect(d.world.tables.rows('members')[1]).toMatchObject({ 状態: '承認待ち' });
    // 管理者へ通知が届く
    expect(d.lastText(ADMIN)).toContain('登録の承認待ちがあります');
    expect(d.say(ALICE, '次回')).toContain('承認待ちです');

    expect(d.tap(ADMIN, '承認待ち')).toContain('山田 花子');
    expect(d.tap(ADMIN, '承認する')).toContain('山田 花子さんを承認しました');
    // 本人へ承認の連絡（プッシュ）が届き、利用できるようになる
    expect(d.lastText(ALICE)).toContain('登録が承認されました');
    expect(d.say(ALICE, '次回')).toContain('12月定例会');
    // 二重に承認しても問題ない
    expect(d.postback(ADMIN, 'a=apv&m=M0002')).toContain('すでに処理済みです');
  });

  it('承認制で見送ると「停止」になる', () => {
    const d = newDriver();
    d.world.tables.setSetting('REQUIRE_APPROVAL', 'はい');
    bootstrapAdmin(d);
    const code = codeIn(d.say(ADMIN, '招待'));
    d.follow(ALICE);
    d.say(ALICE, code);
    d.say(ALICE, '山田 花子');
    d.say(ADMIN, '承認待ち');
    expect(d.tap(ADMIN, '見送る')).toContain('登録を見送りました');
    expect(d.world.tables.rows('members')[1]).toMatchObject({ 状態: '停止' });
    expect(d.say(ADMIN, '承認待ち')).toContain('承認待ちのメンバーはいません');
  });

  it('オープン登録では紹介コードなしで登録でき、管理者登録コードも使える', () => {
    const d = newDriver();
    d.world.tables.setSetting('REGISTRATION_MODE', 'オープン');
    const { display } = d.app.issueAdminInvite();

    expect(d.follow(ALICE)).toContain('お名前（フルネーム）を送信してください');
    expect(d.say(ALICE, '山田 花子')).toContain('登録が完了しました');
    expect(d.world.tables.rows('members')[0]).toMatchObject({ 名前: '山田 花子', 権限: 'メンバー', 紹介コード: '' });

    d.follow(ADMIN);
    d.say(ADMIN, 'キャンセル');
    d.say(ADMIN, display);
    expect(d.say(ADMIN, '管理 太郎')).toContain('登録が完了しました');
    expect(d.world.tables.rows('members')[1]).toMatchObject({ 名前: '管理 太郎', 権限: '管理者' });
  });

  it('ブロックすると配信対象から外れ、ブロック解除で元に戻る', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    join(d, ALICE, '山田 花子');
    d.unfollow(ALICE);
    expect(d.world.tables.rows('members')[1]).toMatchObject({ 状態: 'ブロック中' });
    expect(d.follow(ALICE)).toContain('山田 花子さん、おかえりなさい');
    expect(d.world.tables.rows('members')[1]).toMatchObject({ 状態: '有効' });

    // follow イベントが届かないままメッセージが来た場合も、有効に戻す
    d.unfollow(ALICE);
    expect(d.say(ALICE, 'メニュー')).toContain('【メニュー】');
    expect(d.world.tables.rows('members')[1]).toMatchObject({ 状態: '有効' });
  });

  it('登録済みの人が同じコードをもう一度送っても二重登録されない', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    join(d, ALICE, '山田 花子');
    const before = d.world.tables.rows('members').length;
    d.say(ALICE, codeIn(d.say(ADMIN, '招待')));
    d.follow(ALICE);
    expect(d.world.tables.rows('members')).toHaveLength(before);
    void CAROL;
  });

  it('名前を変更できる', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    join(d, ALICE, '山田 花子');
    expect(d.say(ALICE, '名前変更')).toContain('新しいお名前を送信してください');
    expect(d.say(ALICE, '鈴木 花子')).toContain('お名前を「鈴木 花子」に変更しました');
    expect(d.world.tables.rows('members')[1]).toMatchObject({ 名前: '鈴木 花子' });
  });
});

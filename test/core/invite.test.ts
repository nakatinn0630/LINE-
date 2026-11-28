import { describe, expect, it } from 'vitest';

import { ADMIN, ALICE, BOB, CAROL, bootstrapAdmin, codeIn, join, newDriver } from '../helpers';

describe('招待（紹介コードの発行）', () => {
  it('「招待」は有効なコードがあれば同じものを再表示し、無ければ発行する', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    const first = d.say(ADMIN, '招待');
    expect(first).toContain('紹介コードを発行しました');
    expect(first).toContain('登録できる人数: 1名');
    expect(first).toContain('有効期限: 12/12(土) 23:59');
    const again = d.say(ADMIN, '招待');
    expect(again).toContain('現在有効な紹介コード');
    expect(codeIn(again)).toBe(codeIn(first));
    // SYSTEM 発行の管理者登録コードを除いて 1 件だけ
    expect(d.world.tables.rows('invites').filter((r) => r['発行者ID'] === 'M0001')).toHaveLength(1);
  });

  it('「新しいコードを発行」で追加発行でき、上限に達すると断る', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    const codes = [codeIn(d.say(ADMIN, '招待'))];
    codes.push(codeIn(d.tap(ADMIN, '新しいコードを発行')));
    codes.push(codeIn(d.tap(ADMIN, '新しいコードを発行')));
    expect(new Set(codes).size).toBe(3);
    const limited = d.tap(ADMIN, '新しいコードを発行');
    expect(limited).toContain('有効な紹介コードが上限（3件）に達している');
    expect(d.world.tables.rows('invites').filter((r) => r['発行者ID'] === 'M0001')).toHaveLength(3);
  });

  it('招待メッセージに友だち追加の URL とコードが入り、共有ボタンで送れる', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    const text = d.say(ADMIN, '招待');
    const code = codeIn(text);
    expect(text).toContain('https://line.me/R/ti/p/%40123abcde');
    expect(text).toContain('紹介コード「' + code + '」を送信');
    const share = d.uriOf(ADMIN, 'LINEで招待を送る');
    expect(share.indexOf('https://line.me/R/share?text=')).toBe(0);
    expect(decodeURIComponent(share.slice('https://line.me/R/share?text='.length))).toContain(code);
  });

  it('ベーシック ID が未設定でも、URL なしの招待文で案内できる', () => {
    const d = newDriver();
    d.world.tables.setSetting('LINE_BOT_BASIC_ID', '');
    bootstrapAdmin(d);
    const text = d.say(ADMIN, '招待');
    expect(text).toContain('1. 公式LINEを友だち追加');
    expect(text).not.toContain('https://line.me/R/ti/p/');
  });

  it('メンバーの発行を禁止すると、管理者だけが発行できる', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    join(d, ALICE, '山田 花子');
    d.world.tables.setSetting('MEMBER_CAN_INVITE', 'いいえ');
    expect(d.say(ALICE, '招待')).toContain('紹介コードの発行は管理者のみ行えます');
    expect(d.postback(ALICE, 'a=invnew')).toContain('紹介コードの発行は管理者のみ行えます');
    expect(d.say(ALICE, 'メニュー')).not.toContain('<招待>');
    expect(d.say(ADMIN, '招待')).toContain('紹介コード');
  });

  it('1 つのコードで複数人が登録できる設定にできる', () => {
    const d = newDriver();
    d.world.tables.setSetting('INVITE_MAX_USES', '2');
    bootstrapAdmin(d);
    const code = codeIn(d.say(ADMIN, '招待'));
    for (const [id, name] of [[ALICE, '山田 花子'], [BOB, '佐藤 次郎']] as const) {
      d.follow(id);
      d.say(id, code);
      expect(d.say(id, name)).toContain('登録が完了しました');
    }
    d.follow(CAROL);
    expect(d.say(CAROL, code)).toContain('上限に達しています');
    // 残り人数が減っていく表示
    expect(d.say(ADMIN, '招待')).toContain('紹介コードを発行しました');
  });

  it('無期限・無制限のコードにできる', () => {
    const d = newDriver();
    d.world.tables.setSetting('INVITE_MAX_USES', '0');
    d.world.tables.setSetting('INVITE_EXPIRE_DAYS', '0');
    bootstrapAdmin(d);
    const text = d.say(ADMIN, '招待');
    expect(text).toContain('有効期限: 無期限');
    expect(text).toContain('登録できる人数: 無制限');
    const code = codeIn(text);
    d.world.clock.advance(400 * 24 * 60);
    d.follow(ALICE);
    expect(d.say(ALICE, code)).toContain('紹介コードを確認しました');
  });

  it('管理者がシートに書いた独自のコード（セミナー用など）でも登録できる', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    d.world.tables.addRow('invites', {
      コード: 'seminar-2026',
      発行者ID: 'M0001',
      発行者名: '管理 太郎',
      付与権限: 'メンバー',
      最大利用回数: '0',
      状態: '有効',
    });
    d.follow(ALICE);
    expect(d.say(ALICE, 'SEMINAR2026')).toContain('紹介コードを確認しました（ご紹介者: 管理 太郎さん）');
  });

  it('生成されるコードは紛らわしい文字（0 O 1 I）を含まない 8 文字', () => {
    const d = newDriver();
    d.world.tables.setSetting('INVITE_MAX_ACTIVE', '0');
    bootstrapAdmin(d);
    d.say(ADMIN, '招待');
    for (let i = 0; i < 40; i++) d.tap(ADMIN, '新しいコードを発行');
    const codes = d.world.tables.rows('invites').map((r) => r['コード'] ?? '');
    expect(codes.length).toBeGreaterThan(40);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });
});

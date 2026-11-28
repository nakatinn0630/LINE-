import { describe, expect, it } from 'vitest';

import { Store, StoreError, formatInviteCode, normalizeInviteCode } from '../../src/core/store';
import { MemoryLock, MemoryTables } from '../../src/node/memory';

function newStore(): { store: Store; tables: MemoryTables } {
  const tables = new MemoryTables();
  return { store: new Store(tables, new MemoryLock()), tables };
}

describe('ストア（表とオブジェクトの相互変換）', () => {
  it('紹介コードを正規化・整形する', () => {
    expect(normalizeInviteCode(' ａｂｃｄ-efgh ')).toBe('ABCDEFGH');
    expect(normalizeInviteCode('ABCD EFGH')).toBe('ABCDEFGH');
    expect(formatInviteCode('ABCDEFGH')).toBe('ABCD-EFGH');
    expect(formatInviteCode('SEMINAR2026')).toBe('SEMI-NAR2-026');
  });

  it('トランザクションの外では書き込めない', () => {
    const { store } = newStore();
    expect(() =>
      store.members.insert({
        id: 'M0001', name: 'x', status: 'active', role: 'member', referrerId: '', referrerName: '', inviteCode: '',
        lineUserId: 'U1', lineDisplayName: '', joinedAt: '', updatedAt: '', note: '',
      }),
    ).toThrow(StoreError);
  });

  it('列を並べ替えたり独自の列を足したりしても読み書きでき、独自列の値は保たれる', () => {
    const { store, tables } = newStore();
    // 「メンバー」シートの列を逆順にし、独自列「会社名」を先頭に足す
    const header = (tables.data.members[0] as string[]).slice().reverse();
    tables.data.members[0] = ['会社名'].concat(header);
    tables.addRow('members', {
      会社名: '株式会社サンプル',
      会員ID: 'M0001',
      名前: '山田 花子',
      状態: '有効',
      権限: 'メンバー',
      LINEユーザーID: 'U1',
    });

    const member = store.memberByLineUserId('U1');
    expect(member).toMatchObject({ id: 'M0001', name: '山田 花子', status: 'active', role: 'member' });

    store.transaction(() => {
      const m = store.memberByLineUserId('U1');
      if (!m) throw new Error('not found');
      m.name = '山田 華子';
      m.role = 'admin';
      store.members.save(m);
    });
    expect(tables.rows('members')[0]).toMatchObject({ 会社名: '株式会社サンプル', 名前: '山田 華子', 権限: '管理者', 会員ID: 'M0001' });
  });

  it('必要な列が無いときは、直し方が分かるエラーにする', () => {
    const { store, tables } = newStore();
    tables.data.members[0] = (tables.data.members[0] as string[]).filter((h) => h !== '会員ID');
    expect(() => store.members.all()).toThrow(/シート「メンバー」に列「会員ID」がありません/);
  });

  it('状態が空欄・不明なメンバーは利用不可として扱う', () => {
    const { store, tables } = newStore();
    tables.addRow('members', { 会員ID: 'M0001', 名前: 'a', 状態: '', LINEユーザーID: 'U1' });
    tables.addRow('members', { 会員ID: 'M0002', 名前: 'b', 状態: 'なぞ', LINEユーザーID: 'U2' });
    expect(store.members.all().map((m) => m.status)).toEqual(['suspended', 'suspended']);
    expect(store.activeMembers()).toEqual([]);
  });

  it('イベントの入力不備を見つける', () => {
    const { store, tables } = newStore();
    tables.addRow('events', { タイトル: '正常', 開催日: '2026/12/10', 開始時刻: '19時', 定員: '２０', 回答期限: '2026-12-07' });
    tables.addRow('events', { タイトル: '日付なし', 開催日: '12月ごろ' });
    tables.addRow('events', { タイトル: '', 開催日: '2026-12-20' });
    tables.addRow('events', { タイトル: '不備だらけ', 開催日: '2026-12-21', 開始時刻: '夜', 定員: '多め', 回答期限: '前日', 状態: '検討中' });
    tables.addRow('events', {});

    const events = store.events.all();
    expect(events).toHaveLength(4);
    expect(events[0]).toMatchObject({
      title: '正常', date: '2026-12-10', startTime: '19:00', capacity: 20, deadline: '2026-12-07T23:59', status: 'published', problems: [],
    });
    expect(events[1]?.problems.join()).toContain('開催日');
    expect(events[2]?.problems.join()).toContain('タイトル');
    expect(events[3]?.problems).toHaveLength(4);
    expect(events[3]?.status).toBe('draft');
  });

  it('定員 0 や空欄は制限なしとして扱う', () => {
    const { store, tables } = newStore();
    tables.addRow('events', { タイトル: 'a', 開催日: '2026-12-10', 定員: '0' });
    tables.addRow('events', { タイトル: 'b', 開催日: '2026-12-11', 定員: '' });
    expect(store.events.all().map((e) => e.capacity)).toEqual([null, null]);
  });

  it('紹介コードの期限や回数を読めない行は無効として扱う', () => {
    const { store, tables } = newStore();
    tables.addRow('invites', { コード: 'abcd-efgh', 状態: '有効', 最大利用回数: '3', 有効期限: '2026-12-31' });
    tables.addRow('invites', { コード: 'BADDATE1', 状態: '有効', 有効期限: 'そのうち' });
    tables.addRow('invites', { コード: 'BADUSES1', 状態: '有効', 最大利用回数: 'たくさん' });
    const invites = store.invites.all();
    expect(invites[0]).toMatchObject({ code: 'ABCDEFGH', status: 'active', maxUses: 3, expiresAt: '2026-12-31T23:59' });
    expect(invites[1]?.status).toBe('revoked');
    expect(invites[2]?.status).toBe('revoked');
  });

  it('同じ組み合わせの出欠が複数行あるときは最後の行を正とする', () => {
    const { store, tables } = newStore();
    tables.addRow('attendance', { イベントID: 'E0001', 会員ID: 'M0001', 回答: '出席' });
    tables.addRow('attendance', { イベントID: 'E0001', 会員ID: 'M0002', 回答: '欠席' });
    tables.addRow('attendance', { イベントID: 'E0001', 会員ID: 'M0001', 回答: '未定' });
    expect(store.attendanceOf('E0001', 'M0001')?.choice).toBe('未定');
    expect(store.attendanceForEvent('E0001').map((a) => a.memberId + a.choice)).toEqual(['M0001未定', 'M0002欠席']);
    // 回答元が空欄の行は、管理者がシートに直接書いたものとして扱う
    expect(store.attendanceOf('E0001', 'M0002')?.source).toBe('admin');
  });

  it('連番の ID を振る', () => {
    const { store } = newStore();
    expect(store.nextId('M', [])).toBe('M0001');
    expect(store.nextId('M', ['M0001', 'M0012', 'X9999', ''])).toBe('M0013');
    expect(store.nextId('E', ['E9999'])).toBe('E10000');
  });

  it('設定の値を書き換えられる（無ければ追加する）', () => {
    const { store, tables } = newStore();
    store.transaction(() => {
      store.writeSetting('FORM_ID', 'abc123');
      store.writeSetting('NEW_KEY', 'v');
    });
    const settings = store.readSettings();
    expect(settings.FORM_ID).toBe('abc123');
    expect(settings.NEW_KEY).toBe('v');
    expect(tables.rows('settings').filter((r) => r['キー'] === 'FORM_ID')).toHaveLength(1);
  });

  it('トランザクションの開始時に最新の内容を読み直す', () => {
    const { store, tables } = newStore();
    expect(store.members.all()).toHaveLength(0);
    tables.addRow('members', { 会員ID: 'M0001', 名前: 'a', 状態: '有効', LINEユーザーID: 'U1' });
    // 読み込み済みなので、まだ見えない
    expect(store.members.all()).toHaveLength(0);
    store.transaction(() => {
      expect(store.members.all()).toHaveLength(1);
    });
  });
});

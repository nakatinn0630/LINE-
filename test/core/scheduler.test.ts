import { describe, expect, it } from 'vitest';

import { ADMIN, ALICE, BOB, addEvent, community } from '../helpers';

describe('定期実行（自動送信）', () => {
  it('全体実行はおよそ 1 時間に 1 回だけ行う', () => {
    const d = community();
    expect(d.app.runScheduler()).toMatchObject({ skipped: false, full: true });
    d.world.clock.advance(5);
    expect(d.app.runScheduler()).toMatchObject({ skipped: true });
    d.world.clock.advance(49);
    expect(d.app.runScheduler()).toMatchObject({ skipped: true });
    d.world.clock.advance(1);
    expect(d.app.runScheduler()).toMatchObject({ skipped: false, full: true });
  });

  it('未送信の回答があるときは、全体実行の時刻でなくても送信だけ行う', () => {
    const d = community();
    d.app.runScheduler();
    d.world.clock.advance(5);
    d.say(ALICE, '出席');
    expect(d.app.runScheduler()).toMatchObject({ skipped: false, full: false, synced: 1 });
    d.world.clock.advance(5);
    expect(d.app.runScheduler()).toMatchObject({ skipped: true });
  });

  it('既定では自動送信を行わない', () => {
    const d = community();
    d.world.clock.set('2026-12-09T10:00:00');
    expect(d.app.runScheduler(true)).toMatchObject({ announced: [], reminded: [] });
    expect(d.world.line.sent.filter((s) => s.via === 'multicast')).toHaveLength(0);
  });

  it('開催の N 日前になったら、指定の時刻以降に 1 回だけ案内を自動送信する', () => {
    const d = community();
    d.world.tables.setSetting('AUTO_ANNOUNCE_DAYS_BEFORE', '7');
    d.world.tables.setSetting('AUTO_SEND_HOUR', '10');
    const casts = (): number => d.world.line.sent.filter((s) => s.via === 'multicast').length;

    d.world.clock.set('2026-12-02T12:00:00'); // 8 日前
    d.app.runScheduler(true);
    expect(casts()).toBe(0);

    d.world.clock.set('2026-12-03T09:30:00'); // 7 日前だが 10 時より前
    d.app.runScheduler(true);
    expect(casts()).toBe(0);

    d.world.clock.set('2026-12-03T10:05:00');
    expect(d.app.runScheduler(true).announced).toEqual(['E0001:3/3']);
    expect(casts()).toBe(1);
    expect(d.lastText(ALICE)).toContain('開催のご案内');

    d.world.clock.set('2026-12-03T11:05:00');
    expect(d.app.runScheduler(true).announced).toEqual([]);
    expect(casts()).toBe(1);
  });

  it('夜間（21 時以降）は自動送信せず、翌日に回す', () => {
    const d = community();
    d.world.tables.setSetting('AUTO_ANNOUNCE_DAYS_BEFORE', '7');
    d.world.clock.set('2026-12-03T21:10:00');
    expect(d.app.runScheduler(true).announced).toEqual([]);
    d.world.clock.set('2026-12-04T10:10:00');
    expect(d.app.runScheduler(true).announced).toEqual(['E0001:3/3']);
  });

  it('管理者が手動で案内済みなら、自動では送らない', () => {
    const d = community();
    d.world.tables.setSetting('AUTO_ANNOUNCE_DAYS_BEFORE', '30');
    d.say(ADMIN, '案内送信');
    d.tap(ADMIN, '送信する');
    d.world.clock.advance(120);
    expect(d.app.runScheduler(true).announced).toEqual([]);
    expect(d.world.line.sent.filter((s) => s.via === 'multicast')).toHaveLength(1);
  });

  it('リマインドは指定した「何日前」の日に、未回答者へ 1 回ずつ送る', () => {
    const d = community();
    d.world.tables.setSetting('AUTO_REMIND_DAYS_BEFORE', '3,1');
    d.say(ALICE, '出席');
    const casts = (): string[][] => d.world.line.sent.filter((s) => s.via === 'multicast').map((s) => s.to.slice().sort());

    d.world.clock.set('2026-12-06T10:30:00'); // 4 日前
    d.app.runScheduler(true);
    expect(casts()).toHaveLength(0);

    d.world.clock.set('2026-12-07T10:30:00'); // 3 日前
    expect(d.app.runScheduler(true).reminded).toEqual(['E0001:2/2']);
    expect(casts()).toEqual([[ADMIN, BOB].sort()]);
    d.world.clock.set('2026-12-07T15:30:00');
    expect(d.app.runScheduler(true).reminded).toEqual([]);

    d.say(BOB, '欠席');
    d.world.clock.set('2026-12-09T10:30:00'); // 1 日前
    expect(d.app.runScheduler(true).reminded).toEqual(['E0001:1/1']);
    expect(casts()[1]).toEqual([ADMIN]);
    expect(d.world.tables.rows('events')[0]?.['送信記録']).toBe('R3:2026-12-10,R1:2026-12-10');
  });

  it('全員が回答済みなら、リマインドは送らない', () => {
    const d = community();
    d.world.tables.setSetting('AUTO_REMIND_DAYS_BEFORE', '1');
    for (const id of [ADMIN, ALICE, BOB]) d.say(id, '出席');
    d.world.clock.set('2026-12-09T10:30:00');
    expect(d.app.runScheduler(true).reminded).toEqual(['E0001:0/0']);
    expect(d.world.line.sent.filter((s) => s.via === 'multicast')).toHaveLength(0);
  });

  it('回答期限を過ぎた開催予定には自動送信しない', () => {
    const d = community();
    d.world.tables.setSetting('AUTO_REMIND_DAYS_BEFORE', '1');
    (d.world.tables.data.events[1] as string[])[8] = '2026-12-07';
    d.world.clock.set('2026-12-09T10:30:00');
    expect(d.app.runScheduler(true).reminded).toEqual([]);
  });

  it('複数の開催予定を、それぞれの日程で扱う', () => {
    const d = community();
    addEvent(d, { title: '新年会', date: '2027-01-15', start: '18:30' });
    d.world.tables.setSetting('AUTO_ANNOUNCE_DAYS_BEFORE', '14');
    d.world.clock.set('2026-11-28T10:30:00');
    // 12 月定例会は 12 日前なので案内する。新年会は 48 日前なのでまだ
    expect(d.app.runScheduler(true).announced).toEqual(['E0001:3/3']);
    d.world.clock.set('2027-01-01T10:30:00');
    expect(d.app.runScheduler(true).announced).toEqual(['E0002:3/3']);
  });

  it('案内を送った当日は、リマインドを重ねて送らない（次の定期実行でも送らない）', () => {
    const d = community();
    d.world.tables.setSetting('AUTO_ANNOUNCE_DAYS_BEFORE', '7');
    d.world.tables.setSetting('AUTO_REMIND_DAYS_BEFORE', '3,1');
    // 開催 3 日前（リマインドの日）に、初めて案内が送られる場合
    d.world.clock.set('2026-12-07T10:05:00');
    expect(d.app.runScheduler()).toMatchObject({ announced: ['E0001:3/3'], reminded: [] });
    for (const time of ['2026-12-07T11:05:00', '2026-12-07T15:05:00', '2026-12-07T20:05:00']) {
      d.world.clock.set(time);
      expect(d.app.runScheduler(true)).toMatchObject({ announced: [], reminded: [] });
    }
    expect(d.world.line.quotaUsed).toBe(3);
    // 前日のリマインドは通常どおり送る
    d.world.clock.set('2026-12-09T10:05:00');
    expect(d.app.runScheduler(true).reminded).toEqual(['E0001:3/3']);
  });

  it('管理者が手動で案内した当日も、自動リマインドは送らない', () => {
    const d = community();
    d.world.tables.setSetting('AUTO_REMIND_DAYS_BEFORE', '3');
    d.world.clock.set('2026-12-07T09:00:00');
    d.say(ADMIN, '案内送信');
    d.tap(ADMIN, '送信する');
    d.world.clock.set('2026-12-07T10:30:00');
    expect(d.app.runScheduler(true).reminded).toEqual([]);
    expect(d.world.line.sent.filter((s) => s.via === 'multicast')).toHaveLength(1);
  });

  it('開催日を変更（延期）したら、新しい日付に合わせて案内とリマインドをもう一度送る', () => {
    const d = community();
    d.world.tables.setSetting('AUTO_ANNOUNCE_DAYS_BEFORE', '7');
    d.world.tables.setSetting('AUTO_REMIND_DAYS_BEFORE', '3');
    d.world.clock.set('2026-12-03T10:05:00');
    expect(d.app.runScheduler(true).announced).toEqual(['E0001:3/3']);
    d.world.clock.set('2026-12-07T10:05:00');
    expect(d.app.runScheduler(true).reminded).toEqual(['E0001:3/3']);

    // 12/10 → 12/17 に延期
    (d.world.tables.data.events[1] as string[])[2] = '2026-12-17';
    d.world.clock.set('2026-12-08T10:05:00');
    expect(d.app.runScheduler(true)).toMatchObject({ announced: [], reminded: [] });
    d.world.clock.set('2026-12-10T10:05:00'); // 新しい日付の 7 日前
    expect(d.app.runScheduler(true).announced).toEqual(['E0001:3/3']);
    d.world.clock.set('2026-12-14T10:05:00'); // 新しい日付の 3 日前
    expect(d.app.runScheduler(true).reminded).toEqual(['E0001:3/3']);
    expect(d.world.tables.rows('events')[0]?.['送信記録']).toBe('A:2026-12-10,R3:2026-12-10,A:2026-12-17,R3:2026-12-17');
  });

  it('前の定期実行がまだ動いている間は、次の定期実行を見送る', () => {
    const d = community();
    d.app.runScheduler(true);
    d.world.clock.advance(5);
    d.say(ALICE, '出席');
    // フォームへ送信している最中に、別の人の回答が届き、さらに次の定期実行が始まった状況
    const original = d.world.forms.submitResponse.bind(d.world.forms);
    let overlapping: unknown = null;
    d.world.forms.submitResponse = (formId, values) => {
      if (overlapping === null) {
        d.say(BOB, '欠席'); // 「未送信あり」の印が付く
        overlapping = d.app.runScheduler();
      }
      return original(formId, values);
    };
    d.app.runScheduler();
    d.world.forms.submitResponse = original;
    // 重なった定期実行は何もせずに終わる（印は残るので、次回に処理される）
    expect(overlapping).toMatchObject({ skipped: true });
    d.world.clock.advance(5);
    expect(d.app.runScheduler()).toMatchObject({ skipped: false });
    const responses = Object.values(d.world.forms.forms)[0]?.responses ?? [];
    expect(responses.map((r) => r.values['お名前'] + ':' + r.values['出欠']).sort()).toEqual(['佐藤 次郎:欠席', '山田 花子:出席']);
  });

  it('設定に不備があれば、全体実行のたびにログへ警告を残す', () => {
    const d = community();
    d.world.tables.setSetting('REQUIRE_APPROVAL', 'たぶん');
    d.app.runScheduler(true);
    const warnings = d.world.logs.entries.filter((e) => e.kind === 'settings').map((e) => e.message);
    expect(warnings.join('\n')).toContain('REQUIRE_APPROVAL');
  });
});

import { describe, expect, it } from 'vitest';

import { ADMIN, ALICE, addDecemberMeeting, bootstrapAdmin, join, newDriver } from '../helpers';

describe('一連の流れ（紹介制の登録 → 次回開催 → 出欠回答 → Googleフォーム出力）', () => {
  it('LINE で回答した内容が、定期実行で Google フォームへ送信される', () => {
    const d = newDriver();
    bootstrapAdmin(d);
    addDecemberMeeting(d);

    const joined = join(d, ALICE, '山田 花子');
    expect(joined).toContain('山田 花子さん、登録が完了しました');
    expect(joined).toContain('12月定例会');

    const next = d.say(ALICE, '次回');
    expect(next).toContain('次回開催のご案内');
    expect(next).toContain('12/10(木) 19:00〜21:00');
    expect(next).toContain('渋谷カンファレンスルーム');
    expect(next).toContain('あなたの回答: 未回答');

    const answered = d.tap(ALICE, '出席');
    expect(answered).toContain('12/10(木) 12月定例会 に「出席」で回答しました。');

    // 「出欠」シートに記録され、フォームへは未連携の状態
    const rows = d.world.tables.rows('attendance');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ 名前: '山田 花子', 回答: '出席', フォーム連携: '未連携', 回答元: 'LINE' });

    // 定期実行でフォームが作られ、回答が送信される
    const report = d.app.runScheduler();
    expect(report.synced).toBe(1);
    const forms = Object.values(d.world.forms.forms);
    expect(forms).toHaveLength(1);
    expect(forms[0]?.responses).toHaveLength(1);
    expect(forms[0]?.responses[0]?.values).toMatchObject({ お名前: '山田 花子', 出欠: '出席', 紹介者: '管理 太郎' });
    expect(d.world.tables.rows('attendance')[0]).toMatchObject({ フォーム連携: '連携済み' });

    const status = d.say(ALICE, '出欠確認');
    expect(status).toContain('あなたの回答: 出席');
    expect(status).toContain('出席 1名');

    const summary = d.say(ADMIN, '集計');
    expect(summary).toContain('【出欠集計】');
    expect(summary).toContain('▼出席 1名');
    expect(summary).toContain('山田 花子');
    expect(summary).toContain('▼未回答 1名');

    expect(d.world.line.violations).toEqual([]);
    expect(d.world.logs.errors()).toEqual([]);
  });
});

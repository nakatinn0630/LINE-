import { describe, expect, it } from 'vitest';

import { SETTING_DEFS, parseSettings } from '../../src/core/settings';

function defaults(): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const def of SETTING_DEFS) raw[def.key] = def.def;
  return raw;
}

describe('設定の読み取り', () => {
  it('既定値はすべて警告なしで読める', () => {
    const { settings, warnings } = parseSettings(defaults());
    expect(warnings).toEqual([]);
    expect(settings.registrationMode).toBe('invite');
    expect(settings.choices).toEqual(['出席', '欠席', '未定']);
    expect(settings.attendingChoices).toEqual(['出席']);
    expect(settings.remindChoices).toEqual(['未定']);
    expect(settings.formMode).toBe('auto_submit');
    expect(settings.formStrategy).toBe('per_event');
    expect(settings.formSyncInline).toBe(false);
    expect(settings.schedulerIntervalMinutes).toBe(5);
    expect(settings.autoAnnounceDaysBefore).toBeNull();
    expect(settings.autoRemindDaysBefore).toEqual([]);
    expect(settings.messageStyle).toBe('flex');
    expect(settings.keywords.next).toContain('次回');
  });

  it('シートが空でも既定値で動く', () => {
    const { settings, warnings } = parseSettings({});
    expect(warnings).toEqual([]);
    expect(settings.communityName).toBe('サンプル交流会');
  });

  it('選択肢や方式を差し替えられる', () => {
    const raw = defaults();
    raw.COMMUNITY_NAME = '経営者勉強会';
    raw.ATTENDANCE_CHOICES = '参加、不参加、オンライン参加';
    raw.ATTENDING_CHOICES = '参加,オンライン参加';
    raw.REMIND_CHOICES = '';
    raw.REGISTRATION_MODE = 'オープン';
    raw.FORM_OUTPUT_MODE = 'フォームで回答';
    raw.FORM_STRATEGY = '共通フォーム';
    raw.MESSAGE_STYLE = 'テキスト';
    raw.AUTO_ANNOUNCE_DAYS_BEFORE = '７';
    raw.AUTO_REMIND_DAYS_BEFORE = '3, 1';
    raw.LINE_BOT_BASIC_ID = '123abcde';
    const { settings, warnings } = parseSettings(raw);
    expect(warnings).toEqual([]);
    expect(settings.communityName).toBe('経営者勉強会');
    expect(settings.choices).toEqual(['参加', '不参加', 'オンライン参加']);
    expect(settings.attendingChoices).toEqual(['参加', 'オンライン参加']);
    expect(settings.remindChoices).toEqual([]);
    expect(settings.registrationMode).toBe('open');
    expect(settings.formMode).toBe('prefill_link');
    expect(settings.formStrategy).toBe('single');
    expect(settings.messageStyle).toBe('text');
    expect(settings.autoAnnounceDaysBefore).toBe(7);
    expect(settings.autoRemindDaysBefore).toEqual([3, 1]);
    expect(settings.botBasicId).toBe('@123abcde');
  });

  it('不正な値は警告を出して既定値にする', () => {
    const raw = defaults();
    raw.REQUIRE_APPROVAL = 'たぶん';
    raw.INVITE_MAX_USES = '-3';
    raw.REGISTRATION_MODE = '会員制';
    raw.THEME_COLOR = 'green';
    raw.SCHEDULER_INTERVAL_MINUTES = '7';
    raw.AUTO_REMIND_DAYS_BEFORE = '3,abc';
    raw.LINE_BOT_BASIC_ID = '@あいう';
    const { settings, warnings } = parseSettings(raw);
    expect(settings.requireApproval).toBe(false);
    expect(settings.inviteMaxUses).toBe(1);
    expect(settings.registrationMode).toBe('invite');
    expect(settings.themeColor).toBe('#06C755');
    expect(settings.schedulerIntervalMinutes).toBe(5);
    expect(settings.autoRemindDaysBefore).toEqual([3]);
    expect(settings.botBasicId).toBe('');
    expect(warnings).toHaveLength(7);
  });

  it('選択肢の不整合を警告する', () => {
    const raw = defaults();
    raw.ATTENDANCE_CHOICES = '行く,行かない,' + 'あ'.repeat(13) + ',a,b,c,d,e';
    raw.ATTENDING_CHOICES = '出席';
    const { settings, warnings } = parseSettings(raw);
    expect(settings.choices).toEqual(['行く', '行かない', 'a', 'b', 'c', 'd']);
    // 出席予定に数える選択肢が無いので、先頭の選択肢を使う
    expect(settings.attendingChoices).toEqual(['行く']);
    expect(warnings.join('\n')).toContain('12 文字を超えている');
    expect(warnings.join('\n')).toContain('最大 6 個');
    expect(warnings.join('\n')).toContain('ATTENDING_CHOICES');
  });

  it('フォームの設問タイトルの重複を警告する', () => {
    const raw = defaults();
    raw.FORM_Q_COMMENT = 'お名前';
    expect(parseSettings(raw).warnings.join('\n')).toContain('重複');
  });

  it('紹介者の設問は空欄にすると作らない', () => {
    const raw = defaults();
    raw.FORM_Q_REFERRER = '';
    expect(parseSettings(raw).settings.formTitles.referrer).toBe('');
  });
});

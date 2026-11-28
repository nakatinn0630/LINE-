/**
 * 設定（「設定」シート）の定義と読み取り。
 *
 * このシステムを別のコミュニティでも使い回せるよう、名称・登録方式・出欠の選択肢・
 * フォーム出力の方式・自動送信・コマンドの言い回しなどは、すべてここで定義した設定で切り替える。
 */

import { parseBoolean, parseList, parseNonNegativeInt, toHalfWidth } from './text';

export type CommandId =
  | 'next'
  | 'status'
  | 'list'
  | 'invite'
  | 'help'
  | 'rename'
  | 'cancel'
  | 'admin'
  | 'adminSummary'
  | 'adminAnnounce'
  | 'adminRemind'
  | 'adminCreate'
  | 'adminMembers'
  | 'adminPending';

export type RegistrationMode = 'invite' | 'open';
export type ShowAttendees = 'none' | 'counts' | 'names';
export type FormMode = 'auto_submit' | 'prefill_link' | 'off';
export type FormStrategy = 'per_event' | 'single';
export type MessageStyle = 'flex' | 'text';
export type KeywordMatch = 'contains' | 'exact';

export interface Settings {
  communityName: string;
  timeZone: string;
  botBasicId: string;
  themeColor: string;

  registrationMode: RegistrationMode;
  requireApproval: boolean;
  askName: boolean;
  memberCanInvite: boolean;
  inviteMaxUses: number;
  inviteExpireDays: number;
  inviteMaxActive: number;
  notifyAdminsOnJoin: boolean;

  choices: string[];
  attendingChoices: string[];
  remindChoices: string[];
  allowComment: boolean;
  allowChange: boolean;
  showAttendees: ShowAttendees;

  formMode: FormMode;
  formStrategy: FormStrategy;
  formId: string;
  formReplacePrevious: boolean;
  formSyncInline: boolean;
  schedulerIntervalMinutes: number;
  formTitles: {
    event: string;
    name: string;
    status: string;
    comment: string;
    memberKey: string;
    referrer: string;
  };

  autoAnnounceDaysBefore: number | null;
  autoRemindDaysBefore: number[];
  autoSendHour: number;

  messageStyle: MessageStyle;
  replyUnknown: boolean;
  keywordMatch: KeywordMatch;
  upcomingMax: number;
  keywords: Record<CommandId, string[]>;
}

export interface SettingDef {
  key: string;
  /** 既定値（シートに書かれる表記）。 */
  def: string;
  desc: string;
  /** プルダウンの選択肢。 */
  options?: string[];
  /** 見出し行として表示するグループ名（最初の項目にだけ付ける）。 */
  group?: string;
}

const YES_NO = ['はい', 'いいえ'];

const REGISTRATION_MODE_LABELS: Record<RegistrationMode, string> = { invite: '紹介制', open: 'オープン' };
const SHOW_ATTENDEES_LABELS: Record<ShowAttendees, string> = { none: '非表示', counts: '人数のみ', names: '名前も表示' };
const FORM_MODE_LABELS: Record<FormMode, string> = { auto_submit: '自動送信', prefill_link: 'フォームで回答', off: '使わない' };
const FORM_STRATEGY_LABELS: Record<FormStrategy, string> = { per_event: 'イベントごと', single: '共通フォーム' };
const MESSAGE_STYLE_LABELS: Record<MessageStyle, string> = { flex: 'カード', text: 'テキスト' };
const KEYWORD_MATCH_LABELS: Record<KeywordMatch, string> = { contains: '部分一致', exact: '完全一致' };

function labelsOf<T extends string>(labels: Record<T, string>): string[] {
  return (Object.keys(labels) as T[]).map((k) => labels[k]);
}

/** 選択肢の最大数（カードのボタンとして並べるため）。 */
export const MAX_CHOICES = 6;
/** 選択肢 1 つの最大文字数（ボタンのラベルとポストバックデータの上限に収めるため）。 */
export const MAX_CHOICE_LENGTH = 12;

export const SETTING_DEFS: SettingDef[] = [
  { group: '基本', key: 'COMMUNITY_NAME', def: 'サンプル交流会', desc: 'コミュニティ名。メッセージやフォームのタイトルに表示されます。' },
  { key: 'TIMEZONE', def: 'Asia/Tokyo', desc: '日時の基準にするタイムゾーン（IANA 名）。' },
  { key: 'LINE_BOT_BASIC_ID', def: '', desc: '公式アカウントのベーシックID（@ から始まる ID）。招待リンクに使います。メニューの「② LINE のアクセストークンを設定」や「LINE 接続テスト」で自動入力されます。' },
  { key: 'THEME_COLOR', def: '#06C755', desc: 'カードの見出しと主ボタンの色（#RRGGBB）。' },

  { group: '登録（紹介制）', key: 'REGISTRATION_MODE', def: '紹介制', options: labelsOf(REGISTRATION_MODE_LABELS), desc: '紹介制: 紹介コードを持つ人だけ登録できます。オープン: 友だち追加した人は誰でも登録できます。' },
  { key: 'REQUIRE_APPROVAL', def: 'いいえ', options: YES_NO, desc: 'はい: 登録後、管理者が承認するまで利用できません。' },
  { key: 'ASK_NAME', def: 'はい', options: YES_NO, desc: 'はい: 登録時に名前を入力してもらいます。いいえ: LINE の表示名を使います。' },
  { key: 'MEMBER_CAN_INVITE', def: 'はい', options: YES_NO, desc: 'はい: メンバーも紹介コードを発行できます。いいえ: 管理者だけが発行できます。' },
  { key: 'INVITE_MAX_USES', def: '1', desc: '紹介コード 1 つで登録できる人数（0 は無制限）。' },
  { key: 'INVITE_EXPIRE_DAYS', def: '14', desc: '紹介コードの有効日数（0 は無期限）。' },
  { key: 'INVITE_MAX_ACTIVE', def: '3', desc: 'メンバー 1 人が同時に持てる有効な紹介コードの数（0 は無制限）。' },
  { key: 'NOTIFY_ADMINS_ON_JOIN', def: 'いいえ', options: YES_NO, desc: 'はい: 新規登録があったとき管理者へ LINE で通知します（プッシュメッセージとして通数に数えられます）。' },

  { group: '出欠', key: 'ATTENDANCE_CHOICES', def: '出席,欠席,未定', desc: '出欠の選択肢（カンマ区切り。最大 ' + MAX_CHOICES + ' 個、各 ' + MAX_CHOICE_LENGTH + ' 文字以内）。' },
  { key: 'ATTENDING_CHOICES', def: '出席', desc: '「出席予定」の人数（定員の判定にも使用）に数える選択肢。' },
  { key: 'REMIND_CHOICES', def: '未定', desc: '回答済みでもリマインドの対象に含める選択肢（空欄: 未回答者のみ）。' },
  { key: 'ALLOW_COMMENT', def: 'はい', options: YES_NO, desc: 'はい: 回答にコメントを付けられます。' },
  { key: 'ALLOW_CHANGE', def: 'はい', options: YES_NO, desc: 'はい: 回答期限まで回答を変更できます。' },
  { key: 'SHOW_ATTENDEES', def: '人数のみ', options: labelsOf(SHOW_ATTENDEES_LABELS), desc: 'メンバーに見せる出欠状況の範囲（管理者は常に名前まで見られます）。' },

  { group: 'Googleフォーム出力', key: 'FORM_OUTPUT_MODE', def: '自動送信', options: labelsOf(FORM_MODE_LABELS), desc: '自動送信: LINE で回答すると、システムが Google フォームへ回答を送信します。フォームで回答: LINE から事前入力済みの Google フォームを開いて回答します（回答はシステムが取り込みます）。使わない: シートだけに記録します。' },
  { key: 'FORM_STRATEGY', def: 'イベントごと', options: labelsOf(FORM_STRATEGY_LABELS), desc: 'イベントごと: 開催回ごとにフォームを自動作成します。共通フォーム: 1 つのフォームに全開催回の回答を集めます。' },
  { key: 'FORM_ID', def: '', desc: '共通フォームとして使う既存フォームの ID（空欄なら自動作成してここに記録します）。' },
  { key: 'FORM_REPLACE_PREVIOUS', def: 'はい', options: YES_NO, desc: 'はい: 回答を変更したとき、フォーム上の古い回答を削除して最新の 1 件だけ残します。いいえ: 変更履歴として残します。' },
  { key: 'FORM_SYNC_INLINE', def: 'いいえ', options: YES_NO, desc: 'いいえ: 回答は定期実行（数分おき）でフォームへ送信します。LINE が Webhook に求める 2 秒以内の応答を守りやすい既定の方式です。はい: 回答の直後に送信します（即時に反映されますが、LINE への応答が遅くなります）。' },
  { key: 'SCHEDULER_INTERVAL_MINUTES', def: '5', options: ['1', '5', '10', '15', '30'], desc: '定期実行の間隔（分）。フォームへの送信・回答の取り込み・自動送信の確認を行います。変更後はメニューの「初期セットアップ」を再実行すると反映されます。' },
  { key: 'FORM_Q_NAME', def: 'お名前', desc: 'フォームの設問タイトル: 名前。' },
  { key: 'FORM_Q_STATUS', def: '出欠', desc: 'フォームの設問タイトル: 出欠（選択式）。' },
  { key: 'FORM_Q_COMMENT', def: 'コメント', desc: 'フォームの設問タイトル: コメント。' },
  { key: 'FORM_Q_REFERRER', def: '紹介者', desc: 'フォームの設問タイトル: 紹介者（空欄にするとこの設問を作りません）。' },
  { key: 'FORM_Q_EVENT', def: '開催回', desc: 'フォームの設問タイトル: 開催回（共通フォームのときだけ使います）。' },
  { key: 'FORM_Q_MEMBER_KEY', def: '会員キー（変更しないでください）', desc: 'フォームの設問タイトル: 回答者を照合するためのキー。' },

  { group: '自動送信（プッシュメッセージとして通数に数えられます）', key: 'AUTO_ANNOUNCE_DAYS_BEFORE', def: '', desc: '開催の何日前に案内を自動送信するか（空欄: 自動送信しない）。' },
  { key: 'AUTO_REMIND_DAYS_BEFORE', def: '', desc: '未回答者への自動リマインドを開催の何日前に送るか（カンマ区切り。例: 3,1。空欄: 送らない）。' },
  { key: 'AUTO_SEND_HOUR', def: '10', desc: '自動送信を行う時刻（0〜20 の時。この時刻以降 21 時までの定期実行で送信します）。' },

  { group: '表示・応答', key: 'MESSAGE_STYLE', def: 'カード', options: labelsOf(MESSAGE_STYLE_LABELS), desc: 'カード: ボタン付きのカード（Flex Message）で表示します。テキスト: 文字とクイックリプライだけで表示します。' },
  { key: 'REPLY_UNKNOWN', def: 'はい', options: YES_NO, desc: 'はい: 認識できないメッセージにメニューを返します。いいえ: 何も返しません（有人チャットと併用する場合）。' },
  { key: 'KEYWORD_MATCH', def: '部分一致', options: labelsOf(KEYWORD_MATCH_LABELS), desc: '部分一致:「次回はいつ？」のようにキーワードを含む文でも反応します。完全一致: キーワードそのものだけに反応します。' },
  { key: 'UPCOMING_MAX', def: '5', desc: '「今後の予定」に表示する件数（1〜10）。' },

  { group: 'コマンドの言い回し（カンマ区切り）', key: 'KEYWORDS_NEXT', def: '次回,次回開催,開催予定,予定,出欠,出欠回答', desc: '次回開催の表示と出欠回答。' },
  { key: 'KEYWORDS_STATUS', def: '出欠確認,回答確認,出席予定,確認', desc: '出欠状況の確認。' },
  { key: 'KEYWORDS_LIST', def: '今後の予定,予定一覧,一覧,スケジュール', desc: '今後の開催予定の一覧。' },
  { key: 'KEYWORDS_INVITE', def: '招待,紹介,紹介コード', desc: '紹介コードの発行。' },
  { key: 'KEYWORDS_HELP', def: 'メニュー,ヘルプ,使い方,help', desc: 'メニューの表示。' },
  { key: 'KEYWORDS_RENAME', def: '名前変更', desc: '登録名の変更。' },
  { key: 'KEYWORDS_CANCEL', def: 'キャンセル,やめる,取消', desc: '入力途中の操作の取り消し。' },
  { key: 'KEYWORDS_ADMIN', def: '管理,管理メニュー,admin', desc: '【管理者】管理メニュー。' },
  { key: 'KEYWORDS_ADMIN_SUMMARY', def: '集計,出欠状況', desc: '【管理者】出欠の集計。' },
  { key: 'KEYWORDS_ADMIN_ANNOUNCE', def: '案内送信', desc: '【管理者】メンバー全員へ開催案内を送信。' },
  { key: 'KEYWORDS_ADMIN_REMIND', def: 'リマインド,催促', desc: '【管理者】未回答者へリマインドを送信。' },
  { key: 'KEYWORDS_ADMIN_CREATE', def: 'イベント登録,予定登録', desc: '【管理者】LINE からイベントを登録。' },
  { key: 'KEYWORDS_ADMIN_MEMBERS', def: 'メンバー,名簿', desc: '【管理者】メンバー一覧。' },
  { key: 'KEYWORDS_ADMIN_PENDING', def: '承認待ち', desc: '【管理者】承認待ちの一覧。' },
];

const KEYWORD_KEYS: Record<CommandId, string> = {
  next: 'KEYWORDS_NEXT',
  status: 'KEYWORDS_STATUS',
  list: 'KEYWORDS_LIST',
  invite: 'KEYWORDS_INVITE',
  help: 'KEYWORDS_HELP',
  rename: 'KEYWORDS_RENAME',
  cancel: 'KEYWORDS_CANCEL',
  admin: 'KEYWORDS_ADMIN',
  adminSummary: 'KEYWORDS_ADMIN_SUMMARY',
  adminAnnounce: 'KEYWORDS_ADMIN_ANNOUNCE',
  adminRemind: 'KEYWORDS_ADMIN_REMIND',
  adminCreate: 'KEYWORDS_ADMIN_CREATE',
  adminMembers: 'KEYWORDS_ADMIN_MEMBERS',
  adminPending: 'KEYWORDS_ADMIN_PENDING',
};

export interface ParsedSettings {
  settings: Settings;
  /** 不正な値があったときの警告（既定値で代用した項目）。 */
  warnings: string[];
}

function defaultOf(key: string): string {
  for (const def of SETTING_DEFS) {
    if (def.key === key) return def.def;
  }
  throw new Error('未定義の設定キー: ' + key);
}

/** 「設定」シートの キー→値 から Settings を組み立てる。空欄や不正な値は既定値にする。 */
export function parseSettings(raw: Record<string, string>): ParsedSettings {
  const warnings: string[] = [];

  const text = (key: string): string => {
    const v = raw[key];
    return v === undefined || v.trim() === '' ? defaultOf(key) : v.trim();
  };
  /** 空欄を許す文字列（空欄でも既定値に戻さない）。 */
  const optionalText = (key: string): string => {
    const v = raw[key];
    return v === undefined ? defaultOf(key) : v.trim();
  };
  const bool = (key: string): boolean => {
    const parsed = parseBoolean(text(key));
    if (parsed !== null) return parsed;
    warnings.push(key + ' の値「' + text(key) + '」を解釈できないため、既定値「' + defaultOf(key) + '」を使います。');
    return parseBoolean(defaultOf(key)) === true;
  };
  const int = (key: string, min: number, max: number): number => {
    const parsed = parseNonNegativeInt(text(key));
    if (parsed !== null && parsed >= min && parsed <= max) return parsed;
    warnings.push(key + ' は ' + min + '〜' + max + ' の整数で指定してください。既定値「' + defaultOf(key) + '」を使います。');
    return Number(defaultOf(key));
  };
  const pick = <T extends string>(key: string, labels: Record<T, string>): T => {
    const value = text(key);
    const keys = Object.keys(labels) as T[];
    for (const k of keys) {
      if (labels[k] === value || k === value.toLowerCase()) return k;
    }
    warnings.push(key + ' の値「' + value + '」は選べません（' + labelsOf(labels).join(' / ') + '）。既定値「' + defaultOf(key) + '」を使います。');
    for (const k of keys) {
      if (labels[k] === defaultOf(key)) return k;
    }
    return keys[0] as T;
  };

  // 出欠の選択肢
  let choices = parseList(text('ATTENDANCE_CHOICES'));
  const tooLong = choices.filter((c) => c.length > MAX_CHOICE_LENGTH);
  if (tooLong.length > 0) {
    warnings.push('ATTENDANCE_CHOICES の「' + tooLong.join('」「') + '」は ' + MAX_CHOICE_LENGTH + ' 文字を超えているため使えません。');
    choices = choices.filter((c) => c.length <= MAX_CHOICE_LENGTH);
  }
  if (choices.length > MAX_CHOICES) {
    warnings.push('ATTENDANCE_CHOICES は最大 ' + MAX_CHOICES + ' 個です。先頭の ' + MAX_CHOICES + ' 個だけを使います。');
    choices = choices.slice(0, MAX_CHOICES);
  }
  if (choices.length === 0) {
    warnings.push('ATTENDANCE_CHOICES が空のため、既定値「' + defaultOf('ATTENDANCE_CHOICES') + '」を使います。');
    choices = parseList(defaultOf('ATTENDANCE_CHOICES'));
  }
  const subsetOfChoices = (key: string, allowEmpty: boolean): string[] => {
    const rawValue = raw[key];
    const source = allowEmpty && rawValue !== undefined ? rawValue : text(key);
    const list = parseList(source);
    const unknown = list.filter((c) => choices.indexOf(c) < 0);
    if (unknown.length > 0) {
      warnings.push(key + ' の「' + unknown.join('」「') + '」は ATTENDANCE_CHOICES にありません。');
    }
    return list.filter((c) => choices.indexOf(c) >= 0);
  };
  let attendingChoices = subsetOfChoices('ATTENDING_CHOICES', false);
  if (attendingChoices.length === 0) {
    attendingChoices = [choices[0] as string];
    warnings.push('ATTENDING_CHOICES に有効な選択肢がないため、先頭の「' + attendingChoices[0] + '」を出席予定として数えます。');
  }
  const remindChoices = subsetOfChoices('REMIND_CHOICES', true);

  // 自動送信
  let autoAnnounceDaysBefore: number | null = null;
  const announceRaw = optionalText('AUTO_ANNOUNCE_DAYS_BEFORE');
  if (announceRaw !== '') {
    const parsed = parseNonNegativeInt(announceRaw);
    if (parsed === null || parsed > 365) {
      warnings.push('AUTO_ANNOUNCE_DAYS_BEFORE は 0〜365 の整数で指定してください。自動案内は行いません。');
    } else {
      autoAnnounceDaysBefore = parsed;
    }
  }
  const autoRemindDaysBefore: number[] = [];
  for (const part of parseList(optionalText('AUTO_REMIND_DAYS_BEFORE'))) {
    const parsed = parseNonNegativeInt(part);
    if (parsed === null || parsed > 365) {
      warnings.push('AUTO_REMIND_DAYS_BEFORE の「' + part + '」は 0〜365 の整数ではないため無視します。');
    } else if (autoRemindDaysBefore.indexOf(parsed) < 0) {
      autoRemindDaysBefore.push(parsed);
    }
  }

  // 定期実行の間隔（Apps Script の時間主導型トリガーで指定できる値に限る）
  let schedulerInterval = parseNonNegativeInt(text('SCHEDULER_INTERVAL_MINUTES')) ?? 0;
  if ([1, 5, 10, 15, 30].indexOf(schedulerInterval) < 0) {
    warnings.push('SCHEDULER_INTERVAL_MINUTES は 1 / 5 / 10 / 15 / 30 のいずれかで指定してください。既定値「' + defaultOf('SCHEDULER_INTERVAL_MINUTES') + '」を使います。');
    schedulerInterval = Number(defaultOf('SCHEDULER_INTERVAL_MINUTES'));
  }

  // テーマ色
  let themeColor = toHalfWidth(text('THEME_COLOR'));
  if (!/^#[0-9a-fA-F]{6}$/.test(themeColor)) {
    warnings.push('THEME_COLOR は #RRGGBB 形式で指定してください。既定値を使います。');
    themeColor = defaultOf('THEME_COLOR');
  }

  // ベーシックID（先頭の @ は有無どちらでも受け付け、内部では @ 付きにそろえる）
  let botBasicId = toHalfWidth(optionalText('LINE_BOT_BASIC_ID'));
  if (botBasicId !== '' && botBasicId.charAt(0) !== '@') botBasicId = '@' + botBasicId;
  if (botBasicId !== '' && !/^@[0-9a-z._-]{1,30}$/i.test(botBasicId)) {
    warnings.push('LINE_BOT_BASIC_ID の形式が正しくありません（例: @123abcde）。招待リンクは作成しません。');
    botBasicId = '';
  }

  const keywords = {} as Record<CommandId, string[]>;
  const commandIds = Object.keys(KEYWORD_KEYS) as CommandId[];
  for (const id of commandIds) {
    const list = parseList(text(KEYWORD_KEYS[id]))
      .map((k) => toHalfWidth(k).toLowerCase())
      .filter((k) => k !== '');
    keywords[id] = list;
  }

  const formTitles = {
    event: text('FORM_Q_EVENT'),
    name: text('FORM_Q_NAME'),
    status: text('FORM_Q_STATUS'),
    comment: text('FORM_Q_COMMENT'),
    memberKey: text('FORM_Q_MEMBER_KEY'),
    referrer: optionalText('FORM_Q_REFERRER'),
  };
  const titleValues = [formTitles.event, formTitles.name, formTitles.status, formTitles.comment, formTitles.memberKey, formTitles.referrer]
    .filter((t) => t !== '');
  for (let i = 0; i < titleValues.length; i++) {
    if (titleValues.indexOf(titleValues[i] as string) !== i) {
      warnings.push('フォームの設問タイトル「' + titleValues[i] + '」が重複しています。FORM_Q_* はそれぞれ別の名前にしてください。');
    }
  }

  const settings: Settings = {
    communityName: text('COMMUNITY_NAME'),
    timeZone: text('TIMEZONE'),
    botBasicId,
    themeColor,

    registrationMode: pick('REGISTRATION_MODE', REGISTRATION_MODE_LABELS),
    requireApproval: bool('REQUIRE_APPROVAL'),
    askName: bool('ASK_NAME'),
    memberCanInvite: bool('MEMBER_CAN_INVITE'),
    inviteMaxUses: int('INVITE_MAX_USES', 0, 100000),
    inviteExpireDays: int('INVITE_EXPIRE_DAYS', 0, 3650),
    inviteMaxActive: int('INVITE_MAX_ACTIVE', 0, 1000),
    notifyAdminsOnJoin: bool('NOTIFY_ADMINS_ON_JOIN'),

    choices,
    attendingChoices,
    remindChoices,
    allowComment: bool('ALLOW_COMMENT'),
    allowChange: bool('ALLOW_CHANGE'),
    showAttendees: pick('SHOW_ATTENDEES', SHOW_ATTENDEES_LABELS),

    formMode: pick('FORM_OUTPUT_MODE', FORM_MODE_LABELS),
    formStrategy: pick('FORM_STRATEGY', FORM_STRATEGY_LABELS),
    formId: optionalText('FORM_ID'),
    formReplacePrevious: bool('FORM_REPLACE_PREVIOUS'),
    formSyncInline: bool('FORM_SYNC_INLINE'),
    schedulerIntervalMinutes: schedulerInterval,
    formTitles,

    autoAnnounceDaysBefore,
    autoRemindDaysBefore,
    autoSendHour: int('AUTO_SEND_HOUR', 0, 20),

    messageStyle: pick('MESSAGE_STYLE', MESSAGE_STYLE_LABELS),
    replyUnknown: bool('REPLY_UNKNOWN'),
    keywordMatch: pick('KEYWORD_MATCH', KEYWORD_MATCH_LABELS),
    upcomingMax: int('UPCOMING_MAX', 1, 10),
    keywords,
  };

  return { settings, warnings };
}

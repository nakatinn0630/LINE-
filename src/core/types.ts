/**
 * ドメインの型定義（プラットフォーム非依存）。
 * 日時はすべてコミュニティのタイムゾーンでのローカル文字列（datetime.ts 参照）。
 */

export type MemberStatus = 'active' | 'pending' | 'suspended' | 'blocked';
export type MemberRole = 'admin' | 'member';

/** メンバー（LINE の友だちのうち、紹介コードで登録した人）。 */
export interface Member {
  /** 会員ID。例: "M0001" */
  id: string;
  name: string;
  status: MemberStatus;
  role: MemberRole;
  /** 紹介者の会員ID（管理者登録コードで登録した人は空）。 */
  referrerId: string;
  referrerName: string;
  /** 登録時に使った紹介コード。 */
  inviteCode: string;
  lineUserId: string;
  lineDisplayName: string;
  joinedAt: string;
  updatedAt: string;
  note: string;
}

export type InviteStatus = 'active' | 'revoked';

/** 紹介コード。 */
export interface Invite {
  /** 正規化済みコード（英数字のみ・大文字）。表示時は 4 文字ごとにハイフンを入れる。 */
  code: string;
  /** 発行者の会員ID。システム発行（管理者登録用）は "SYSTEM"。 */
  issuerId: string;
  issuerName: string;
  /** このコードで登録した人に与える権限。 */
  grantsRole: MemberRole;
  /** 最大利用回数（0 は無制限）。 */
  maxUses: number;
  usedCount: number;
  /** 有効期限 "YYYY-MM-DDTHH:mm"（空は無期限）。 */
  expiresAt: string;
  status: InviteStatus;
  createdAt: string;
  note: string;
}

export type EventStatus = 'published' | 'draft' | 'cancelled' | 'closed';

/** 開催予定（イベント）。 */
export interface CommunityEvent {
  /** イベントID。例: "E0001"（シートに手入力された行は空のことがあり、システムが採番する）。 */
  id: string;
  title: string;
  /** 開催日 "YYYY-MM-DD"。 */
  date: string;
  /** 開始・終了時刻 "HH:mm"（空可）。 */
  startTime: string;
  endTime: string;
  place: string;
  detail: string;
  /** 定員（null は制限なし）。 */
  capacity: number | null;
  /** 回答期限 "YYYY-MM-DDTHH:mm"（空は開催終了まで）。 */
  deadline: string;
  status: EventStatus;
  formId: string;
  /** 回答用 URL。 */
  formUrl: string;
  formEditUrl: string;
  /** 事前入力 URL のテンプレート（{name} などのプレースホルダー入り）。 */
  formPrefill: string;
  announcedAt: string;
  /**
   * 案内・リマインドの送信記録。開催日ごとに記録するので、開催日を変更すると新しい日付に対してもう一度送信される。
   * 例: "A:2026-12-10,R3:2026-12-10"（A = 案内、R3 = 3 日前のリマインド）
   */
  sentMarks: string;
  /** フォームの回答を最後に取り込んだ時刻（エポックミリ秒の文字列）。 */
  formPulledAt: string;
  /** 回答期限後にフォームの受付を止めたかどうか（フォームで回答する方式のとき）。 */
  formClosed: boolean;
  createdAt: string;
  updatedAt: string;
  /** シートの入力不備（保存されない）。空でなければ利用者には公開しない。 */
  problems: string[];
}

export type AttendanceSource = 'line' | 'form' | 'admin';
export type FormSyncState = 'none' | 'pending' | 'synced' | 'error';

/** 出欠回答（イベント × メンバーで 1 件）。 */
export interface Attendance {
  eventId: string;
  eventTitle: string;
  memberId: string;
  memberName: string;
  /** 選択肢の表示名そのもの。例: "出席" */
  choice: string;
  comment: string;
  answeredAt: string;
  updatedAt: string;
  source: AttendanceSource;
  /** 回答内容が変わるたびに 1 ずつ増える版番号（フォーム連携の競合検出に使う）。 */
  rev: number;
  formResponseId: string;
  formSync: FormSyncState;
  formSyncNote: string;
}

/** DEBUG は実行ログにだけ出し、「ログ」シートには残さない（回答のたびに出る記録など）。 */
export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

export interface LogEntry {
  level: LogLevel;
  /** 種別。例: "register" "answer" "form" "webhook" */
  kind: string;
  /** 会員ID または LINE ユーザーID（不明なら空）。 */
  who: string;
  message: string;
}

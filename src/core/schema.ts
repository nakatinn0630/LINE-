/**
 * 表（シート）の定義。
 *
 * 管理者が直接スプレッドシートを見て編集できるよう、シート名・見出し・状態の値は日本語にしている。
 * 列は「見出しの文字」で対応づけるので、列の並べ替えや独自列の追加をしても動作する。
 */

import type { TableId } from './ports';
import type {
  AttendanceSource,
  EventStatus,
  FormSyncState,
  InviteStatus,
  MemberRole,
  MemberStatus,
} from './types';

export interface ColumnDef {
  /** プログラム内部での列名。 */
  key: string;
  /** シート上の見出し。 */
  header: string;
  /** 列幅（ピクセル）。 */
  width: number;
  /** 見出しセルに付けるメモ（入力方法の説明）。 */
  note?: string;
  /** プルダウンで選ばせる値。 */
  options?: string[];
  /** システムが書き込む列（管理者は通常さわらない）。 */
  system?: boolean;
}

export interface TableDef {
  id: TableId;
  sheetName: string;
  columns: ColumnDef[];
}

export const MEMBER_STATUS_LABELS: Record<MemberStatus, string> = {
  active: '有効',
  pending: '承認待ち',
  suspended: '停止',
  blocked: 'ブロック中',
};

export const MEMBER_ROLE_LABELS: Record<MemberRole, string> = {
  admin: '管理者',
  member: 'メンバー',
};

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  published: '公開',
  draft: '下書き',
  closed: '受付終了',
  cancelled: '中止',
};

export const INVITE_STATUS_LABELS: Record<InviteStatus, string> = {
  active: '有効',
  revoked: '無効',
};

export const SOURCE_LABELS: Record<AttendanceSource, string> = {
  line: 'LINE',
  form: 'フォーム',
  admin: '管理者',
};

export const FORM_SYNC_LABELS: Record<FormSyncState, string> = {
  none: '対象外',
  pending: '未連携',
  synced: '連携済み',
  error: 'エラー',
};

/** 表示名または内部名から列挙値を引く。見つからなければ null。 */
export function parseEnum<T extends string>(labels: Record<T, string>, input: string): T | null {
  const s = input.trim();
  if (s === '') return null;
  const keys = Object.keys(labels) as T[];
  for (const key of keys) {
    if (labels[key] === s || key.toLowerCase() === s.toLowerCase()) return key;
  }
  return null;
}

function values<T extends string>(labels: Record<T, string>): string[] {
  return (Object.keys(labels) as T[]).map((k) => labels[k]);
}

export const TABLES: Record<TableId, TableDef> = {
  settings: {
    id: 'settings',
    sheetName: '設定',
    columns: [
      { key: 'key', header: 'キー', width: 240, system: true },
      { key: 'value', header: '値', width: 260, note: 'この列を編集します。空欄にすると既定値が使われます。' },
      { key: 'desc', header: '説明', width: 620, system: true },
    ],
  },
  messages: {
    id: 'messages',
    sheetName: 'メッセージ',
    columns: [
      { key: 'key', header: 'キー', width: 220, system: true },
      {
        key: 'custom',
        header: 'カスタム文面',
        width: 420,
        note: '文面を変えたいときだけ入力します（空欄なら「既定の文面」を使用）。{name} のような波かっこは自動で置き換わります。',
      },
      { key: 'default', header: '既定の文面', width: 420, system: true },
    ],
  },
  events: {
    id: 'events',
    sheetName: 'イベント',
    columns: [
      { key: 'id', header: 'イベントID', width: 90, system: true, note: '空欄のままで構いません（自動で採番されます）。' },
      { key: 'title', header: 'タイトル', width: 220, note: '必須' },
      { key: 'date', header: '開催日', width: 110, note: '必須。例: 2026-12-10 または 2026/12/10' },
      { key: 'startTime', header: '開始時刻', width: 80, note: '例: 19:00（空欄可）' },
      { key: 'endTime', header: '終了時刻', width: 80, note: '例: 21:00（空欄可）' },
      { key: 'place', header: '場所', width: 200 },
      { key: 'detail', header: '詳細', width: 280 },
      { key: 'capacity', header: '定員', width: 60, note: '出席の上限人数。空欄は制限なし。' },
      { key: 'deadline', header: '回答期限', width: 140, note: '例: 2026-12-07（その日の 23:59 まで）または 2026-12-07 18:00。空欄は開催終了まで。' },
      {
        key: 'status',
        header: '状態',
        width: 90,
        options: values(EVENT_STATUS_LABELS),
        note: '公開: 案内・回答受付中 / 下書き: 非表示 / 受付終了: 表示するが回答不可 / 中止: 非表示。空欄は「公開」として扱います。',
      },
      { key: 'formUrl', header: 'フォームURL', width: 200, system: true },
      { key: 'formEditUrl', header: 'フォーム編集URL', width: 200, system: true },
      { key: 'formId', header: 'フォームID', width: 120, system: true },
      { key: 'formPrefill', header: 'フォーム事前入力URL', width: 160, system: true },
      { key: 'announcedAt', header: '案内送信日時', width: 150, system: true },
      { key: 'remindedDays', header: 'リマインド送信済み', width: 120, system: true },
      { key: 'formPulledAt', header: 'フォーム取込時刻', width: 120, system: true },
      { key: 'formClosed', header: 'フォーム締切済み', width: 110, system: true },
      { key: 'createdAt', header: '作成日時', width: 150, system: true },
      { key: 'updatedAt', header: '更新日時', width: 150, system: true },
    ],
  },
  members: {
    id: 'members',
    sheetName: 'メンバー',
    columns: [
      { key: 'id', header: '会員ID', width: 80, system: true },
      { key: 'name', header: '名前', width: 160 },
      { key: 'status', header: '状態', width: 100, options: values(MEMBER_STATUS_LABELS), note: '「停止」にすると利用できなくなります。' },
      { key: 'role', header: '権限', width: 90, options: values(MEMBER_ROLE_LABELS), note: '「管理者」にすると LINE から集計・案内送信などができます。' },
      { key: 'referrerId', header: '紹介者ID', width: 80, system: true },
      { key: 'referrerName', header: '紹介者名', width: 140, system: true },
      { key: 'inviteCode', header: '紹介コード', width: 110, system: true },
      { key: 'lineUserId', header: 'LINEユーザーID', width: 280, system: true },
      { key: 'lineDisplayName', header: 'LINE表示名', width: 140, system: true },
      { key: 'joinedAt', header: '登録日時', width: 150, system: true },
      { key: 'updatedAt', header: '更新日時', width: 150, system: true },
      { key: 'note', header: 'メモ', width: 200 },
    ],
  },
  invites: {
    id: 'invites',
    sheetName: '紹介コード',
    columns: [
      { key: 'code', header: 'コード', width: 110, system: true },
      { key: 'issuerId', header: '発行者ID', width: 80, system: true },
      { key: 'issuerName', header: '発行者名', width: 140, system: true },
      { key: 'grantsRole', header: '付与権限', width: 90, options: values(MEMBER_ROLE_LABELS) },
      { key: 'maxUses', header: '最大利用回数', width: 100, note: '0 は無制限。' },
      { key: 'usedCount', header: '利用回数', width: 80, system: true },
      { key: 'expiresAt', header: '有効期限', width: 140, note: '例: 2026-12-31 23:59。空欄は無期限。' },
      { key: 'status', header: '状態', width: 80, options: values(INVITE_STATUS_LABELS), note: '「無効」にするとこのコードでは登録できなくなります。' },
      { key: 'createdAt', header: '発行日時', width: 150, system: true },
      { key: 'note', header: 'メモ', width: 200 },
    ],
  },
  attendance: {
    id: 'attendance',
    sheetName: '出欠',
    columns: [
      { key: 'eventId', header: 'イベントID', width: 90, system: true },
      { key: 'eventTitle', header: 'イベント名', width: 200, system: true },
      { key: 'memberId', header: '会員ID', width: 80, system: true },
      { key: 'memberName', header: '名前', width: 150, system: true },
      { key: 'choice', header: '回答', width: 80, system: true },
      { key: 'comment', header: 'コメント', width: 260, system: true },
      { key: 'answeredAt', header: '回答日時', width: 150, system: true },
      { key: 'updatedAt', header: '更新日時', width: 150, system: true },
      { key: 'source', header: '回答元', width: 80, system: true },
      { key: 'rev', header: '版', width: 50, system: true },
      { key: 'formSync', header: 'フォーム連携', width: 100, system: true },
      { key: 'formResponseId', header: 'フォーム回答ID', width: 160, system: true },
      { key: 'formSyncNote', header: 'フォーム連携メモ', width: 240, system: true },
    ],
  },
};

/** 表を作る順番（シートのタブの並び順）。 */
export const TABLE_ORDER: TableId[] = ['settings', 'events', 'members', 'invites', 'attendance', 'messages'];

/** ログシート（追記専用。TableBackend を通さず LogSink が書き込む）。 */
export const LOG_SHEET = {
  sheetName: 'ログ',
  headers: ['日時', 'レベル', '種別', '対象', '内容'],
  widths: [150, 70, 90, 120, 700],
  /** これを超えたら古い行から削除する。 */
  maxRows: 3000,
};

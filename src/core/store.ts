/**
 * 表（シート）とドメインオブジェクトの相互変換、およびトランザクション。
 *
 * - 列は見出しの文字で対応づける（列の並べ替え・独自列の追加に耐える）。
 * - 書き込みは必ず transaction() の中で行う。transaction() は排他ロックを取り、
 *   読み込み済みのキャッシュを捨ててから処理するので、同時に届いた Webhook どうしで
 *   「読んだ内容が古いまま書き戻す」ことが起きない。
 * - 行の書き戻しでは、システムが知らない列（管理者が追加した列）の値を保持する。
 */

import { parseDate, parseDateTime, parseTime, toSheetTimestamp } from './datetime';
import type { CellChange, Lock, TableBackend, TableId } from './ports';
import {
  EVENT_STATUS_LABELS,
  FORM_SYNC_LABELS,
  INVITE_STATUS_LABELS,
  MEMBER_ROLE_LABELS,
  MEMBER_STATUS_LABELS,
  SOURCE_LABELS,
  TABLES,
  parseEnum,
} from './schema';
import type { TableDef } from './schema';
import { parseBoolean, parseNonNegativeInt, toHalfWidth } from './text';
import type { Attendance, CommunityEvent, Invite, Member } from './types';

/** シートの構成に問題があるときのエラー（利用者ではなく管理者が直すべきもの）。 */
export class StoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StoreError';
  }
}

/** 紹介コードを照合用に正規化する（半角化・大文字化・英数字以外を除去）。 */
export function normalizeInviteCode(input: string): string {
  return toHalfWidth(String(input)).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** 紹介コードを表示用に整形する（4 文字ごとにハイフン）。 */
export function formatInviteCode(code: string): string {
  const parts: string[] = [];
  for (let i = 0; i < code.length; i += 4) parts.push(code.slice(i, i + 4));
  return parts.join('-');
}

type Getter = (key: string) => string;

interface Codec<T> {
  /** 行を解釈する。空行など読み飛ばす行は null。 */
  decode(get: Getter): T | null;
  /** 列キー → セルの文字列。 */
  encode(entity: T): Record<string, string>;
}

interface RowRef {
  index: number;
  cells: string[];
}

/** 1 つの表を、型つきのオブジェクトの配列として扱う。 */
export class Table<T extends object> {
  private rows: T[] | null = null;
  private refs: Map<T, RowRef> = new Map();
  private columnIndex: Record<string, number> = {};
  private width = 0;
  private nextIndex = 1;
  /** 見出しを除く全行の生の値（読み飛ばした行も含む）。 */
  private rawRows: string[][] = [];

  constructor(
    private readonly backend: TableBackend,
    private readonly def: TableDef,
    private readonly codec: Codec<T>,
    private readonly assertWritable: () => void,
    /** 読み込んだ直後に、行どうしの関係（重複など）を検査するための処理。 */
    private readonly afterLoad: (rows: T[]) => void = () => undefined,
  ) {}

  /** 読み込み済みの内容を捨てる（次に all() を呼んだとき読み直す）。 */
  invalidate(): void {
    this.rows = null;
    this.refs = new Map();
    this.rawRows = [];
  }

  /**
   * ある列の生の値を、読み飛ばした行（必須項目が欠けた行など）も含めてすべて返す。
   * ID を採番するときに、不完全な行に残っている番号も避けるために使う。
   */
  rawColumn(key: string): string[] {
    this.all();
    const at = this.columnIndex[key];
    if (at === undefined) return [];
    return this.rawRows.map((cells) => String(cells[at] ?? '').trim());
  }

  /** 全行を返す（初回だけ読み込む）。 */
  all(): T[] {
    if (this.rows === null) this.load();
    return this.rows as T[];
  }

  /** 行を追加する。 */
  insert(entity: T): T {
    this.assertWritable();
    const rows = this.all();
    const cells = this.toCells(entity, []);
    this.backend.append(this.def.id, [cells]);
    rows.push(entity);
    this.refs.set(entity, { index: this.nextIndex, cells });
    this.rawRows[this.nextIndex - 1] = cells;
    this.nextIndex += 1;
    return entity;
  }

  /** all() で取得したオブジェクトの変更を書き戻す。 */
  save(entity: T): void {
    this.assertWritable();
    const ref = this.refs.get(entity);
    if (!ref) throw new StoreError('保存対象の行が見つかりません（' + this.def.sheetName + '）。');
    const cells = this.toCells(entity, ref.cells);
    const changes: CellChange[] = [];
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] !== String(ref.cells[i] ?? '')) changes.push({ column: i, value: cells[i] as string });
    }
    if (changes.length > 0) this.backend.update(this.def.id, ref.index, changes);
    ref.cells = cells;
    this.rawRows[ref.index - 1] = cells;
  }

  private load(): void {
    const data = this.backend.read(this.def.id);
    const header = (data[0] ?? []).map((h) => String(h).trim());
    const index: Record<string, number> = {};
    for (const col of this.def.columns) {
      const at = header.indexOf(col.header);
      if (at < 0) {
        throw new StoreError(
          'シート「' + this.def.sheetName + '」に列「' + col.header + '」がありません。メニューの「初期セットアップ」を実行すると不足している列を補えます。',
        );
      }
      index[col.key] = at;
    }
    this.columnIndex = index;
    this.width = header.length;
    this.nextIndex = Math.max(1, data.length);

    const rows: T[] = [];
    const refs: Map<T, RowRef> = new Map();
    for (let i = 1; i < data.length; i++) {
      const cells = data[i] ?? [];
      if (cells.every((c) => String(c).trim() === '')) continue;
      const entity = this.codec.decode((key) => {
        const at = index[key];
        return at === undefined ? '' : String(cells[at] ?? '');
      });
      if (entity === null) continue;
      rows.push(entity);
      refs.set(entity, { index: i, cells: cells.slice() });
    }
    this.rows = rows;
    this.refs = refs;
    this.rawRows = data.slice(1).map((cells) => cells.map((c) => String(c)));
    this.afterLoad(rows);
  }

  private toCells(entity: T, base: string[]): string[] {
    const cells: string[] = [];
    for (let i = 0; i < this.width; i++) cells.push(String(base[i] ?? ''));
    const encoded = this.codec.encode(entity);
    for (const key of Object.keys(encoded)) {
      const at = this.columnIndex[key];
      if (at !== undefined) cells[at] = encoded[key] as string;
    }
    return cells;
  }
}

function sheetDateTime(local: string): string {
  return local === '' ? '' : local.slice(0, 16).replace('T', ' ');
}

const memberCodec: Codec<Member> = {
  decode(get) {
    const id = get('id').trim();
    const lineUserId = get('lineUserId').trim();
    if (id === '' || lineUserId === '') return null;
    return {
      id,
      name: get('name').trim(),
      // 状態が空欄・不明な行は安全側（利用不可）に倒す
      status: parseEnum(MEMBER_STATUS_LABELS, get('status')) ?? 'suspended',
      role: parseEnum(MEMBER_ROLE_LABELS, get('role')) ?? 'member',
      referrerId: get('referrerId').trim(),
      referrerName: get('referrerName').trim(),
      inviteCode: get('inviteCode').trim(),
      lineUserId,
      lineDisplayName: get('lineDisplayName').trim(),
      joinedAt: get('joinedAt').trim(),
      updatedAt: get('updatedAt').trim(),
      note: get('note'),
    };
  },
  encode(m) {
    return {
      id: m.id,
      name: m.name,
      status: MEMBER_STATUS_LABELS[m.status],
      role: MEMBER_ROLE_LABELS[m.role],
      referrerId: m.referrerId,
      referrerName: m.referrerName,
      inviteCode: m.inviteCode,
      lineUserId: m.lineUserId,
      lineDisplayName: m.lineDisplayName,
      joinedAt: m.joinedAt,
      updatedAt: m.updatedAt,
      note: m.note,
    };
  },
};

const inviteCodec: Codec<Invite> = {
  decode(get) {
    const code = normalizeInviteCode(get('code'));
    if (code === '') return null;
    const expiresRaw = get('expiresAt').trim();
    const expiresAt = expiresRaw === '' ? '' : parseDateTime(expiresRaw, '23:59');
    const maxUsesRaw = get('maxUses').trim();
    const maxUses = maxUsesRaw === '' ? 1 : parseNonNegativeInt(maxUsesRaw);
    let status = parseEnum(INVITE_STATUS_LABELS, get('status')) ?? 'revoked';
    // 期限や回数を読み取れない行は安全側（無効）に倒す
    if (expiresAt === null || maxUses === null) status = 'revoked';
    return {
      code,
      issuerId: get('issuerId').trim(),
      issuerName: get('issuerName').trim(),
      grantsRole: parseEnum(MEMBER_ROLE_LABELS, get('grantsRole')) ?? 'member',
      maxUses: maxUses ?? 1,
      usedCount: parseNonNegativeInt(get('usedCount')) ?? 0,
      expiresAt: expiresAt ?? '',
      status,
      createdAt: get('createdAt').trim(),
      note: get('note'),
    };
  },
  encode(i) {
    return {
      code: i.code,
      issuerId: i.issuerId,
      issuerName: i.issuerName,
      grantsRole: MEMBER_ROLE_LABELS[i.grantsRole],
      maxUses: String(i.maxUses),
      usedCount: String(i.usedCount),
      expiresAt: sheetDateTime(i.expiresAt),
      status: INVITE_STATUS_LABELS[i.status],
      createdAt: i.createdAt,
      note: i.note,
    };
  },
};

const eventCodec: Codec<CommunityEvent> = {
  decode(get) {
    const title = get('title').trim();
    const dateRaw = get('date').trim();
    if (title === '' && dateRaw === '') return null;
    const problems: string[] = [];

    if (title === '') problems.push('タイトルが空です。');
    const date = parseDate(dateRaw);
    if (date === null) problems.push('開催日「' + dateRaw + '」を読み取れません（例: 2026-12-10）。');

    const time = (key: string, label: string): string => {
      const raw = get(key).trim();
      if (raw === '') return '';
      const parsed = parseTime(raw);
      if (parsed === null) {
        problems.push(label + '「' + raw + '」を読み取れません（例: 19:00）。');
        return '';
      }
      return parsed;
    };
    const startTime = time('startTime', '開始時刻');
    const endTime = time('endTime', '終了時刻');

    let capacity: number | null = null;
    const capacityRaw = get('capacity').trim();
    if (capacityRaw !== '') {
      const parsed = parseNonNegativeInt(capacityRaw);
      if (parsed === null) problems.push('定員「' + capacityRaw + '」は数字で入力してください。');
      else if (parsed > 0) capacity = parsed;
    }

    let deadline = '';
    const deadlineRaw = get('deadline').trim();
    if (deadlineRaw !== '') {
      const parsed = parseDateTime(deadlineRaw, '23:59');
      if (parsed === null) problems.push('回答期限「' + deadlineRaw + '」を読み取れません（例: 2026-12-07 または 2026-12-07 18:00）。');
      else deadline = parsed;
    }

    let status = parseEnum(EVENT_STATUS_LABELS, get('status'));
    const statusRaw = get('status').trim();
    if (status === null) {
      if (statusRaw === '') {
        status = 'published';
      } else {
        problems.push('状態「' + statusRaw + '」は選べません（公開 / 下書き / 受付終了 / 中止）。');
        status = 'draft';
      }
    }

    return {
      id: get('id').trim(),
      title,
      date: date ?? '',
      startTime,
      endTime,
      place: get('place').trim(),
      detail: get('detail').trim(),
      capacity,
      deadline,
      status,
      formId: get('formId').trim(),
      formUrl: get('formUrl').trim(),
      formEditUrl: get('formEditUrl').trim(),
      formPrefill: get('formPrefill').trim(),
      announcedAt: get('announcedAt').trim(),
      sentMarks: get('sentMarks').trim(),
      formPulledAt: get('formPulledAt').trim(),
      formClosed: parseBoolean(get('formClosed')) === true,
      createdAt: get('createdAt').trim(),
      updatedAt: get('updatedAt').trim(),
      problems,
    };
  },
  encode(e) {
    return {
      id: e.id,
      title: e.title,
      date: e.date,
      startTime: e.startTime,
      endTime: e.endTime,
      place: e.place,
      detail: e.detail,
      capacity: e.capacity === null ? '' : String(e.capacity),
      deadline: sheetDateTime(e.deadline),
      status: EVENT_STATUS_LABELS[e.status],
      formId: e.formId,
      formUrl: e.formUrl,
      formEditUrl: e.formEditUrl,
      formPrefill: e.formPrefill,
      announcedAt: e.announcedAt,
      sentMarks: e.sentMarks,
      formPulledAt: e.formPulledAt,
      formClosed: e.formClosed ? 'はい' : '',
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
    };
  },
};

const attendanceCodec: Codec<Attendance> = {
  decode(get) {
    const eventId = get('eventId').trim();
    const memberId = get('memberId').trim();
    const choice = get('choice').trim();
    if (eventId === '' || memberId === '' || choice === '') return null;
    return {
      eventId,
      eventTitle: get('eventTitle').trim(),
      memberId,
      memberName: get('memberName').trim(),
      choice,
      comment: get('comment').trim(),
      answeredAt: get('answeredAt').trim(),
      updatedAt: get('updatedAt').trim(),
      // 回答元が空欄の行は、管理者がシートに直接書いたものとして扱う
      source: parseEnum(SOURCE_LABELS, get('source')) ?? 'admin',
      rev: parseNonNegativeInt(get('rev')) ?? 0,
      formResponseId: get('formResponseId').trim(),
      formSync: parseEnum(FORM_SYNC_LABELS, get('formSync')) ?? 'none',
      formSyncNote: get('formSyncNote').trim(),
    };
  },
  encode(a) {
    return {
      eventId: a.eventId,
      eventTitle: a.eventTitle,
      memberId: a.memberId,
      memberName: a.memberName,
      choice: a.choice,
      comment: a.comment,
      answeredAt: a.answeredAt,
      updatedAt: a.updatedAt,
      source: SOURCE_LABELS[a.source],
      rev: String(a.rev),
      formResponseId: a.formResponseId,
      formSync: FORM_SYNC_LABELS[a.formSync],
      formSyncNote: a.formSyncNote,
    };
  },
};

/** 最新の内容を読む（キャッシュを持つ実装では、キャッシュを通さずに読む）。 */
function readFresh(backend: TableBackend, table: TableId): string[][] {
  return backend.readFresh ? backend.readFresh(table) : backend.read(table);
}

/**
 * イベントID が重複している行に、入力不備の印を付ける（行をコピーして次の開催予定を作ったときに起きる）。
 * 上にある行を正とし、下の行は公開しない。どちらが正しいかをプログラムは判断できないので、
 * 勝手に番号を振り直すことはせず、「設定とイベントを点検」で管理者に知らせる。
 */
function flagDuplicateEventIds(events: CommunityEvent[]): void {
  const seen: Record<string, boolean> = {};
  for (const e of events) {
    if (e.id === '') continue;
    if (seen[e.id]) {
      e.problems.push(
        'イベントID「' + e.id + '」が上の行と重複しています。行をコピーして作った場合は、コピーした行の「イベントID」を空にしてください（新しい番号が振られ、フォームや送信の記録も新しくなります）。',
      );
    } else {
      seen[e.id] = true;
    }
  }
}

/** 見出し「キー」「値」形式の表を キー→値 の連想配列として読む。 */
function readKeyValue(backend: TableBackend, table: TableId, valueKey: string, fresh = false): Record<string, string> {
  const def = TABLES[table];
  const data = fresh ? readFresh(backend, table) : backend.read(table);
  const header = (data[0] ?? []).map((h) => String(h).trim());
  const keyHeader = def.columns[0]?.header ?? '';
  const valueHeader = def.columns.filter((c) => c.key === valueKey)[0]?.header ?? '';
  const keyAt = header.indexOf(keyHeader);
  const valueAt = header.indexOf(valueHeader);
  if (keyAt < 0 || valueAt < 0) {
    throw new StoreError('シート「' + def.sheetName + '」の見出し（' + keyHeader + ' / ' + valueHeader + '）が見つかりません。メニューの「初期セットアップ」を実行してください。');
  }
  const out: Record<string, string> = {};
  for (let i = 1; i < data.length; i++) {
    const row = data[i] ?? [];
    const key = String(row[keyAt] ?? '').trim();
    if (key === '' || key.charAt(0) === '#' || key.charAt(0) === '■') continue;
    out[key] = String(row[valueAt] ?? '');
  }
  return out;
}

export class Store {
  readonly events: Table<CommunityEvent>;
  readonly members: Table<Member>;
  readonly invites: Table<Invite>;
  readonly attendance: Table<Attendance>;
  private depth = 0;

  constructor(
    private readonly backend: TableBackend,
    private readonly lock: Lock,
  ) {
    const guard = (): void => {
      if (this.depth === 0) throw new StoreError('表への書き込みは transaction() の中で行ってください。');
    };
    this.events = new Table(backend, TABLES.events, eventCodec, guard, flagDuplicateEventIds);
    this.members = new Table(backend, TABLES.members, memberCodec, guard);
    this.invites = new Table(backend, TABLES.invites, inviteCodec, guard);
    this.attendance = new Table(backend, TABLES.attendance, attendanceCodec, guard);
  }

  /**
   * 排他ロックを取り、最新の内容を読み直してから fn を実行する。
   * 入れ子で呼んだ場合は外側のトランザクションに参加する。
   */
  transaction<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    return this.lock.runExclusive(() => {
      this.invalidate();
      this.depth += 1;
      try {
        return fn();
      } finally {
        this.depth -= 1;
      }
    });
  }

  /** 読み込み済みの内容をすべて捨てる。 */
  invalidate(): void {
    this.events.invalidate();
    this.members.invalidate();
    this.invites.invalidate();
    this.attendance.invalidate();
  }

  readSettings(): Record<string, string> {
    return readKeyValue(this.backend, 'settings', 'value');
  }

  /** 「設定」シートを、キャッシュを通さずに読む（トランザクションの中で最新の値が必要なとき）。 */
  readSettingsFresh(): Record<string, string> {
    return readKeyValue(this.backend, 'settings', 'value', true);
  }

  readMessageOverrides(): Record<string, string> {
    return readKeyValue(this.backend, 'messages', 'custom');
  }

  /** 「設定」シートの値を書き換える（キーが無ければ行を追加する）。 */
  writeSetting(key: string, value: string): void {
    if (this.depth === 0) throw new StoreError('表への書き込みは transaction() の中で行ってください。');
    const def = TABLES.settings;
    // 行の位置を決めるので、必ず最新の内容を読む（古い写しを使うと、行の追加・削除のあとに別の行へ書いてしまう）
    const data = readFresh(this.backend, 'settings');
    const header = (data[0] ?? []).map((h) => String(h).trim());
    const keyAt = header.indexOf(def.columns[0]?.header ?? '');
    const valueAt = header.indexOf(def.columns[1]?.header ?? '');
    if (keyAt < 0 || valueAt < 0) throw new StoreError('シート「' + def.sheetName + '」の見出しが見つかりません。');
    for (let i = 1; i < data.length; i++) {
      const row = (data[i] ?? []).map((c) => String(c));
      if (String(row[keyAt] ?? '').trim() === key) {
        if (String(row[valueAt] ?? '') !== value) this.backend.update('settings', i, [{ column: valueAt, value }]);
        return;
      }
    }
    const row: string[] = [];
    for (let i = 0; i < header.length; i++) row.push('');
    row[keyAt] = key;
    row[valueAt] = value;
    this.backend.append('settings', [row]);
  }

  memberByLineUserId(lineUserId: string): Member | null {
    for (const m of this.members.all()) {
      if (m.lineUserId === lineUserId) return m;
    }
    return null;
  }

  memberById(id: string): Member | null {
    for (const m of this.members.all()) {
      if (m.id === id) return m;
    }
    return null;
  }

  activeMembers(): Member[] {
    return this.members.all().filter((m) => m.status === 'active');
  }

  admins(): Member[] {
    return this.members.all().filter((m) => m.status === 'active' && m.role === 'admin');
  }

  inviteByCode(code: string): Invite | null {
    for (const i of this.invites.all()) {
      if (i.code === code) return i;
    }
    return null;
  }

  eventById(id: string): CommunityEvent | null {
    if (id === '') return null;
    for (const e of this.events.all()) {
      if (e.id === id) return e;
    }
    return null;
  }

  attendanceOf(eventId: string, memberId: string): Attendance | null {
    // 同じ組み合わせの行が複数あるとき（手入力など）は、最後の行を正とする
    let found: Attendance | null = null;
    for (const a of this.attendance.all()) {
      if (a.eventId === eventId && a.memberId === memberId) found = a;
    }
    return found;
  }

  /** イベントの回答一覧（同じメンバーの行が複数あるときは最後の行だけ）。 */
  attendanceForEvent(eventId: string): Attendance[] {
    const byMember: Record<string, Attendance> = {};
    const order: string[] = [];
    for (const a of this.attendance.all()) {
      if (a.eventId !== eventId) continue;
      if (byMember[a.memberId] === undefined) order.push(a.memberId);
      byMember[a.memberId] = a;
    }
    return order.map((id) => byMember[id] as Attendance);
  }

  /**
   * 次の会員ID。メンバーの行を消したあとでも同じ番号を再発行しないよう、
   * 「出欠」「紹介コード」「紹介者ID」に残っている番号や、不完全な行の番号も含めて最大値を求める。
   * （番号を再発行すると、消した人の回答や紹介コードが新しい人のものとして扱われてしまう。）
   */
  nextMemberId(): string {
    return this.nextId(
      'M',
      this.members.rawColumn('id').concat(
        this.members.rawColumn('referrerId'),
        this.invites.rawColumn('issuerId'),
        this.attendance.rawColumn('memberId'),
      ),
    );
  }

  /** 次のイベントID。イベントの行を消したあとでも、「出欠」に残っている番号は再発行しない。 */
  nextEventId(): string {
    return this.nextId('E', this.events.rawColumn('id').concat(this.attendance.rawColumn('eventId')));
  }

  /** 次の連番 ID（例: prefix "M" → "M0001"）。 */
  nextId(prefix: string, existing: string[]): string {
    let max = 0;
    for (const id of existing) {
      const m = new RegExp('^' + prefix + '(\\d+)$').exec(id);
      if (m) max = Math.max(max, Number(m[1]));
    }
    const n = String(max + 1);
    return prefix + (n.length >= 4 ? n : ('0000' + n).slice(-4));
  }
}

export { toSheetTimestamp };

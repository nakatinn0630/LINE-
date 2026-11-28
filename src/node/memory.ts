/**
 * ポートのメモリ内実装（テストとローカルシミュレータ用。本番では使わない）。
 *
 * LINE と Google フォームの代役は、公式資料で確認できた制約（メッセージの上限、応答トークンは 1 回限り、
 * 選択肢にない回答は送信できない、など）をできるだけ再現し、違反があれば検出できるようにしている。
 */

import { createHmac, randomBytes } from 'node:crypto';

import { validateMessages } from '../core/line/limits';
import type { LineMessage } from '../core/line/types';
import { MESSAGE_DEFAULTS } from '../core/messages';
import type {
  CellChange,
  Clock,
  Crypto,
  FormGateway,
  FormInfo,
  FormItemSpec,
  FormResponseRecord,
  FormSpec,
  HttpClient,
  HttpRequest,
  HttpResponse,
  KeyValueCache,
  Lock,
  LogSink,
  Ports,
  Random,
  TableBackend,
  TableId,
} from '../core/ports';
import { LockTimeoutError } from '../core/ports';
import { TABLES, TABLE_ORDER } from '../core/schema';
import { SETTING_DEFS } from '../core/settings';
import type { LogEntry } from '../core/types';

// ---------------------------------------------------------------------------
// 表
// ---------------------------------------------------------------------------

export class MemoryTables implements TableBackend {
  readonly data: Record<TableId, string[][]>;
  /** 読み込み・書き込みの回数（テストでの検証用）。 */
  reads = 0;
  writes = 0;

  constructor() {
    const data = {} as Record<TableId, string[][]>;
    for (const id of TABLE_ORDER) data[id] = [TABLES[id].columns.map((c) => c.header)];
    for (const def of SETTING_DEFS) data.settings.push([def.key, def.def, def.desc]);
    for (const key of Object.keys(MESSAGE_DEFAULTS)) data.messages.push([key, '', MESSAGE_DEFAULTS[key] as string]);
    this.data = data;
  }

  read(table: TableId): string[][] {
    this.reads += 1;
    return this.data[table].map((row) => row.slice());
  }

  append(table: TableId, rows: string[][]): void {
    for (const row of rows) this.data[table].push(row.map((c) => String(c)));
    this.writes += 1;
  }

  update(table: TableId, index: number, changes: CellChange[]): void {
    const row = this.data[table][index];
    if (index < 1 || !row) throw new Error('行番号が範囲外です: ' + table + ' ' + index);
    for (const change of changes) {
      while (row.length <= change.column) row.push('');
      row[change.column] = String(change.value);
    }
    this.writes += 1;
  }

  /** 「設定」シートの値を書き換える（管理者がシートを編集した想定）。 */
  setSetting(key: string, value: string): void {
    for (const row of this.data.settings) {
      if (row[0] === key) {
        row[1] = value;
        return;
      }
    }
    this.data.settings.push([key, value, '']);
  }

  /** 「メッセージ」シートのカスタム文面を書き換える。 */
  setMessage(key: string, custom: string): void {
    for (const row of this.data.messages) {
      if (row[0] === key) {
        row[1] = custom;
        return;
      }
    }
    this.data.messages.push([key, custom, '']);
  }

  /** 見出し名を指定して行を追加する（管理者がシートに手入力した想定）。 */
  addRow(table: TableId, values: Record<string, string>): void {
    const header = this.data[table][0] as string[];
    const row = header.map((h) => values[h] ?? '');
    this.data[table].push(row);
  }

  /** 表を「見出し → 値」のオブジェクトの配列として読む。 */
  rows(table: TableId): Record<string, string>[] {
    const [header, ...rest] = this.data[table];
    return rest.map((row) => {
      const out: Record<string, string> = {};
      (header ?? []).forEach((h, i) => {
        out[h] = row[i] ?? '';
      });
      return out;
    });
  }
}

// ---------------------------------------------------------------------------
// ロック・キャッシュ・時計・乱数・暗号・ログ
// ---------------------------------------------------------------------------

export class MemoryLock implements Lock {
  acquired = 0;
  /** true にすると、ロックを取れない状況（混雑）を再現する。 */
  busy = false;
  private held = false;

  runExclusive<T>(fn: () => T): T {
    if (this.busy || this.held) throw new LockTimeoutError();
    this.held = true;
    this.acquired += 1;
    try {
      return fn();
    } finally {
      this.held = false;
    }
  }
}

export class FakeClock implements Clock {
  private ms: number;

  /** local は "2026-11-28T10:00:00" のようなローカル日時（timeZone での壁時計）。 */
  constructor(local: string, private readonly timeZone = 'Asia/Tokyo') {
    this.ms = FakeClock.localToMs(local, timeZone);
  }

  static localToMs(local: string, timeZone: string): number {
    // まず UTC とみなしてから、指定タイムゾーンとのずれを打ち消す
    const guess = Date.parse(local.length === 16 ? local + ':00Z' : local + 'Z');
    const shown = Date.parse(FakeClock.format(guess, timeZone) + 'Z');
    return guess - (shown - guess);
  }

  static format(ms: number, timeZone: string): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '00';
    return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}`;
  }

  nowMs(): number {
    return this.ms;
  }

  toLocal(epochMs: number, timeZone: string): string {
    return FakeClock.format(epochMs, timeZone);
  }

  /** 時計を進める。 */
  advance(minutes: number): void {
    this.ms += minutes * 60000;
  }

  /** 時計を指定のローカル日時に合わせる。 */
  set(local: string): void {
    this.ms = FakeClock.localToMs(local, this.timeZone);
  }
}

export class SystemClock implements Clock {
  nowMs(): number {
    return Date.now();
  }

  toLocal(epochMs: number, timeZone: string): string {
    return FakeClock.format(epochMs, timeZone);
  }
}

export class MemoryCache implements KeyValueCache {
  private readonly items = new Map<string, { value: string; expires: number }>();

  constructor(private readonly clock: Clock) {}

  get(key: string): string | null {
    const item = this.items.get(key);
    if (!item) return null;
    if (item.expires <= this.clock.nowMs()) {
      this.items.delete(key);
      return null;
    }
    return item.value;
  }

  put(key: string, value: string, ttlSeconds: number): void {
    if (key.length > 250) throw new Error('キャッシュのキーは 250 文字までです');
    if (ttlSeconds < 1 || ttlSeconds > 21600) throw new Error('キャッシュの有効期限は 1〜21600 秒です');
    this.items.set(key, { value, expires: this.clock.nowMs() + ttlSeconds * 1000 });
  }

  remove(key: string): void {
    this.items.delete(key);
  }

  /** すべて消す（キャッシュが失われた状況の再現）。 */
  clear(): void {
    this.items.clear();
  }
}

/** 決まった並びの「乱数」（テストの再現性のため）。 */
export class SequenceRandom implements Random {
  private counter = 0;

  hex(bytes: number): string {
    let out = '';
    while (out.length < bytes * 2) {
      this.counter += 1;
      out += createHmac('sha256', 'sequence').update(String(this.counter)).digest('hex');
    }
    return out.slice(0, bytes * 2);
  }
}

export class NodeRandom implements Random {
  hex(bytes: number): string {
    return randomBytes(bytes).toString('hex');
  }
}

export class NodeCrypto implements Crypto {
  hmacSha256Hex(key: string, message: string): string {
    return createHmac('sha256', key).update(message, 'utf8').digest('hex');
  }
}

export class MemoryLogs implements LogSink {
  readonly entries: (LogEntry & { at: string })[] = [];

  write(entry: LogEntry, localTimestamp: string): void {
    this.entries.push({ ...entry, at: localTimestamp });
  }

  errors(): string[] {
    return this.entries.filter((e) => e.level === 'ERROR').map((e) => e.kind + ': ' + e.message);
  }
}

// ---------------------------------------------------------------------------
// LINE Messaging API の代役
// ---------------------------------------------------------------------------

export interface SentMessage {
  via: 'reply' | 'push' | 'multicast';
  to: string[];
  messages: LineMessage[];
}

export class FakeLine implements HttpClient {
  readonly requests: HttpRequest[] = [];
  readonly sent: SentMessage[] = [];
  /** メッセージの上限違反など、LINE が 400 を返すはずの送信内容。 */
  readonly violations: string[] = [];
  readonly profiles: Record<string, string> = {};
  botInfo = { userId: 'Ubot00000000000000000000000000000', basicId: '@123abcde', displayName: 'サンプル交流会' };
  quotaLimit: number | null = 200;
  quotaUsed = 0;
  webhookEndpoint = '';
  /** true にすると Flex Message を 400 で拒否する（カード表示が使えない状況の再現）。 */
  rejectFlex = false;
  /** Webhook の疎通確認で、LINE が Webhook URL を呼んだときに得る結果（未設定なら常に 200）。 */
  webhookTest: ((endpoint: string) => { statusCode: number; reason: string }) | null = null;
  /** 指定したパスへの次のリクエストを、このステータスで失敗させる。 */
  failNext: Record<string, number[]> = {};
  accessToken = 'test-token';

  private replyTokens: Record<string, string> = {};
  private tokenCounter = 0;
  private readonly retryKeys = new Set<string>();

  /** userId 宛ての応答トークンを発行する。 */
  issueReplyToken(userId: string): string {
    this.tokenCounter += 1;
    const token = 'rt-' + this.tokenCounter;
    this.replyTokens[token] = userId;
    return token;
  }

  request(req: HttpRequest): HttpResponse {
    this.requests.push(req);
    const path = req.url.replace(/^https:\/\/api\.line\.me/, '');
    if (!/^https:\/\/api\.line\.me\//.test(req.url)) return { status: 404, body: '{"message":"Not found"}' };
    if (req.headers.Authorization !== 'Bearer ' + this.accessToken) {
      return { status: 401, body: '{"message":"Authentication failed. Confirm that the access token in the authorization header is valid."}' };
    }
    const queued = this.failNext[path];
    if (queued && queued.length > 0) {
      const status = queued.shift() as number;
      return { status, body: '{"message":"simulated failure"}' };
    }

    if (req.method === 'POST' && path === '/v2/bot/message/reply') return this.reply(req);
    if (req.method === 'POST' && path === '/v2/bot/message/push') return this.pushOrMulticast(req, 'push');
    if (req.method === 'POST' && path === '/v2/bot/message/multicast') return this.pushOrMulticast(req, 'multicast');
    if (req.method === 'GET' && path.indexOf('/v2/bot/profile/') === 0) {
      const userId = decodeURIComponent(path.slice('/v2/bot/profile/'.length));
      const name = this.profiles[userId];
      if (name === undefined) return { status: 404, body: '{"message":"Not found"}' };
      return { status: 200, body: JSON.stringify({ userId, displayName: name }) };
    }
    if (req.method === 'GET' && path === '/v2/bot/info') return { status: 200, body: JSON.stringify(this.botInfo) };
    if (req.method === 'GET' && path === '/v2/bot/message/quota') {
      return { status: 200, body: JSON.stringify(this.quotaLimit === null ? { type: 'none' } : { type: 'limited', value: this.quotaLimit }) };
    }
    if (req.method === 'GET' && path === '/v2/bot/message/quota/consumption') {
      return { status: 200, body: JSON.stringify({ totalUsage: this.quotaUsed }) };
    }
    if (req.method === 'GET' && path === '/v2/bot/channel/webhook/endpoint') {
      return { status: 200, body: JSON.stringify({ endpoint: this.webhookEndpoint, active: this.webhookEndpoint !== '' }) };
    }
    if (req.method === 'PUT' && path === '/v2/bot/channel/webhook/endpoint') {
      const endpoint = String((JSON.parse(req.body ?? '{}') as { endpoint?: string }).endpoint ?? '');
      if (!/^https:\/\//.test(endpoint) || endpoint.length > 500) return { status: 400, body: '{"message":"Invalid webhook endpoint URL"}' };
      this.webhookEndpoint = endpoint;
      return { status: 200, body: '{}' };
    }
    if (req.method === 'POST' && path === '/v2/bot/channel/webhook/test') {
      const endpoint = String((JSON.parse(req.body ?? '{}') as { endpoint?: string }).endpoint ?? this.webhookEndpoint);
      const result = this.webhookTest ? this.webhookTest(endpoint) : { statusCode: 200, reason: 'OK' };
      const success = result.statusCode >= 200 && result.statusCode < 300;
      return {
        status: 200,
        body: JSON.stringify({ success, timestamp: '2026-11-28T00:00:00Z', statusCode: result.statusCode, reason: result.reason, detail: String(result.statusCode) }),
      };
    }
    return { status: 404, body: '{"message":"Not found"}' };
  }

  private checkMessages(messages: unknown): string[] {
    if (!Array.isArray(messages)) return ['messages が配列ではありません'];
    const problems = validateMessages(messages as LineMessage[]);
    if (this.rejectFlex && (messages as LineMessage[]).some((m) => m.type === 'flex')) problems.push('Flex Message は使えません（テスト用の設定）');
    return problems;
  }

  private reply(req: HttpRequest): HttpResponse {
    if (req.headers['X-Line-Retry-Key'] !== undefined) {
      this.violations.push('reply に X-Line-Retry-Key を付けてはいけません');
      return { status: 400, body: '{"message":"The retry key is not supported for this endpoint"}' };
    }
    const body = JSON.parse(req.body ?? '{}') as { replyToken?: string; messages?: LineMessage[] };
    const token = String(body.replyToken ?? '');
    const userId = this.replyTokens[token];
    if (userId === undefined) return { status: 400, body: '{"message":"Invalid reply token"}' };
    const problems = this.checkMessages(body.messages);
    if (problems.length > 0) {
      if (!this.rejectFlex) this.violations.push(...problems);
      return { status: 400, body: JSON.stringify({ message: 'A message (messages[0]) in the request body is invalid', details: problems.map((p) => ({ message: p })) }) };
    }
    // 応答トークンは 1 回しか使えない
    delete this.replyTokens[token];
    this.sent.push({ via: 'reply', to: [userId], messages: body.messages as LineMessage[] });
    return { status: 200, body: '{"sentMessages":[]}' };
  }

  private pushOrMulticast(req: HttpRequest, via: 'push' | 'multicast'): HttpResponse {
    const retryKey = req.headers['X-Line-Retry-Key'];
    if (retryKey !== undefined) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(retryKey)) {
        this.violations.push('X-Line-Retry-Key が UUID 形式ではありません: ' + retryKey);
        return { status: 400, body: '{"message":"Invalid retry key"}' };
      }
      if (this.retryKeys.has(retryKey)) return { status: 409, body: '{"message":"The retry key is already accepted"}' };
    }
    const body = JSON.parse(req.body ?? '{}') as { to?: string | string[]; messages?: LineMessage[] };
    const to = via === 'push' ? [String(body.to ?? '')] : Array.isArray(body.to) ? body.to.map(String) : [];
    const problems = this.checkMessages(body.messages);
    if (to.length === 0 || to.some((id) => id === '')) problems.push('宛先がありません');
    if (via === 'multicast' && to.length > 500) problems.push('multicast の宛先が 500 件を超えています');
    if (new Set(to).size !== to.length) problems.push('宛先が重複しています');
    if (problems.length > 0) {
      if (!this.rejectFlex) this.violations.push(...problems);
      return { status: 400, body: JSON.stringify({ message: 'The request body has ' + problems.length + ' error(s)', details: problems.map((p) => ({ message: p })) }) };
    }
    if (this.quotaLimit !== null && this.quotaUsed + to.length > this.quotaLimit) {
      return { status: 429, body: '{"message":"You have reached your monthly limit."}' };
    }
    if (retryKey !== undefined) this.retryKeys.add(retryKey);
    this.quotaUsed += to.length;
    this.sent.push({ via, to, messages: body.messages as LineMessage[] });
    return { status: 200, body: '{}' };
  }

  /** userId に最後に届いたメッセージ（応答・プッシュ・一斉送信を問わない）。 */
  lastTo(userId: string): SentMessage | null {
    for (let i = this.sent.length - 1; i >= 0; i--) {
      const s = this.sent[i] as SentMessage;
      if (s.to.indexOf(userId) >= 0) return s;
    }
    return null;
  }
}

// ---------------------------------------------------------------------------
// Google フォームの代役
// ---------------------------------------------------------------------------

interface MemoryFormItem extends FormItemSpec {
  entryId: number;
}

export interface MemoryForm {
  id: string;
  title: string;
  description: string;
  items: MemoryFormItem[];
  responses: FormResponseRecord[];
  accepting: boolean;
}

export class MemoryForms implements FormGateway {
  readonly forms: Record<string, MemoryForm> = {};
  /** true にすると、次の操作を失敗させる回数分だけ例外を投げる。 */
  failSubmits = 0;
  failCreates = 0;
  /** true にすると事前入力 URL を作れない状況を再現する。 */
  noPrefill = false;
  private counter = 0;
  private entryCounter = 1000;

  constructor(private readonly clock: Clock) {}

  ensureForm(spec: FormSpec, existingFormId: string): FormInfo {
    if (this.failCreates > 0) {
      this.failCreates -= 1;
      throw new Error('フォームを作成できません（テスト用の失敗）');
    }
    let form = existingFormId === '' ? undefined : this.forms[existingFormId];
    if (existingFormId !== '' && !form) throw new Error('フォームが見つかりません: ' + existingFormId);
    if (!form) {
      this.counter += 1;
      form = { id: 'form' + this.counter, title: spec.title, description: spec.description, items: [], responses: [], accepting: true };
      this.forms[form.id] = form;
    }
    for (const item of spec.items) {
      const found = form.items.filter((i) => i.title === item.title)[0];
      if (!found) {
        this.entryCounter += 1;
        form.items.push({ ...item, choices: item.choices ? item.choices.slice() : undefined, entryId: this.entryCounter });
      } else if (item.type === 'choice' && found.type === 'choice') {
        // 足りない選択肢を補う（既存の選択肢は消さない）
        for (const c of item.choices ?? []) {
          if ((found.choices ?? []).indexOf(c) < 0) found.choices = (found.choices ?? []).concat([c]);
        }
      }
    }
    return {
      formId: form.id,
      publishedUrl: 'https://docs.google.com/forms/d/e/' + form.id + '/viewform',
      editUrl: 'https://docs.google.com/forms/d/' + form.id + '/edit',
      prefillTemplate: this.noPrefill ? '' : this.prefillTemplate(form, spec),
    };
  }

  private prefillTemplate(form: MemoryForm, spec: FormSpec): string {
    const params: string[] = ['usp=pp_url'];
    for (const item of spec.items) {
      const found = form.items.filter((i) => i.title === item.title)[0];
      if (found) params.push('entry.' + found.entryId + '={' + item.key + '}');
    }
    return 'https://docs.google.com/forms/d/e/' + form.id + '/viewform?' + params.join('&');
  }

  private record(form: MemoryForm, values: Record<string, string>): string {
    for (const title of Object.keys(values)) {
      const item = form.items.filter((i) => i.title === title)[0];
      if (!item) throw new Error('フォームに設問「' + title + '」がありません');
      if (item.type === 'choice' && (item.choices ?? []).indexOf(values[title] as string) < 0) {
        throw new Error('設問「' + title + '」の選択肢に「' + values[title] + '」がありません');
      }
    }
    this.counter += 1;
    const id = 'resp' + this.counter;
    const full: Record<string, string> = {};
    // 実際のフォームと同じく、未回答の記述式の設問は空文字で返す
    for (const item of form.items) {
      if (item.type !== 'choice') full[item.title] = '';
    }
    for (const title of Object.keys(values)) full[title] = values[title] as string;
    form.responses.push({ id, timestampMs: this.clock.nowMs(), values: full });
    return id;
  }

  submitResponse(formId: string, values: Record<string, string>): string {
    if (this.failSubmits > 0) {
      this.failSubmits -= 1;
      throw new Error('フォームへ送信できません（テスト用の失敗）');
    }
    const form = this.forms[formId];
    if (!form) throw new Error('フォームが見つかりません: ' + formId);
    return this.record(form, values);
  }

  deleteResponse(formId: string, responseId: string): void {
    const form = this.forms[formId];
    if (!form) throw new Error('フォームが見つかりません: ' + formId);
    const before = form.responses.length;
    form.responses = form.responses.filter((r) => r.id !== responseId);
    if (form.responses.length === before) throw new Error('回答が見つかりません: ' + responseId);
  }

  setAccepting(formId: string, accepting: boolean): void {
    const form = this.forms[formId];
    if (!form) throw new Error('フォームが見つかりません: ' + formId);
    form.accepting = accepting;
  }

  listResponses(formId: string, sinceMs: number): FormResponseRecord[] {
    const form = this.forms[formId];
    if (!form) throw new Error('フォームが見つかりません: ' + formId);
    // 実際の getResponses(timestamp) が境界の回答を含むかどうかは資料で確認できないため、含める側で再現する
    return form.responses.filter((r) => r.timestampMs >= sinceMs).map((r) => ({ id: r.id, timestampMs: r.timestampMs, values: { ...r.values } }));
  }

  /**
   * メンバーが事前入力 URL からフォームを開いて送信した想定で、回答を 1 件追加する。
   * overrides は、開いたあとで書き換えた設問（設問タイトル → 値）。
   */
  submitFromUrl(url: string, overrides: Record<string, string> = {}): string {
    const m = /\/forms\/d\/e\/([^/]+)\/viewform\?(.*)$/.exec(url);
    if (!m) throw new Error('事前入力 URL の形式が正しくありません: ' + url);
    const form = this.forms[m[1] as string];
    if (!form) throw new Error('フォームが見つかりません: ' + m[1]);
    if (!form.accepting) throw new Error('このフォームは回答を受け付けていません');
    const values: Record<string, string> = {};
    for (const pair of (m[2] as string).split('&')) {
      const at = pair.indexOf('=');
      const key = pair.slice(0, at);
      const value = decodeURIComponent(pair.slice(at + 1));
      const item = form.items.filter((i) => 'entry.' + i.entryId === key)[0];
      if (item && value !== '') values[item.title] = value;
    }
    for (const title of Object.keys(overrides)) values[title] = overrides[title] as string;
    return this.record(form, values);
  }
}

// ---------------------------------------------------------------------------
// 一式
// ---------------------------------------------------------------------------

export interface MemoryWorld {
  ports: Ports;
  tables: MemoryTables;
  lock: MemoryLock;
  cache: MemoryCache;
  line: FakeLine;
  forms: MemoryForms;
  clock: FakeClock;
  logs: MemoryLogs;
}

/** メモリ内のポート一式を作る。 */
export function createMemoryWorld(startLocal = '2026-11-28T10:00:00'): MemoryWorld {
  const clock = new FakeClock(startLocal);
  const tables = new MemoryTables();
  const lock = new MemoryLock();
  const cache = new MemoryCache(clock);
  const line = new FakeLine();
  const forms = new MemoryForms(clock);
  const logs = new MemoryLogs();
  const ports: Ports = {
    tables,
    lock,
    cache,
    http: line,
    forms,
    clock,
    random: new SequenceRandom(),
    crypto: new NodeCrypto(),
    logs,
    secrets: { lineChannelAccessToken: line.accessToken, memberKeySecret: 'test-member-key-secret' },
  };
  return { ports, tables, lock, cache, line, forms, clock, logs };
}

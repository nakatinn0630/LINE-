/**
 * ポート（コアと外部サービスの境界）。
 *
 * コアは Google Apps Script にも Node にも直接依存せず、ここで定義したインターフェース越しに
 * シート・LINE・Google フォーム・時計などを使う。Apps Script 用の実装は src/gas、
 * テストとシミュレータ用の実装は src/node にある。
 *
 * Apps Script のサービスはすべて同期 API なので、ポートも同期で定義している。
 */

import type { LogEntry } from './types';

/** 表（シート）の識別子。 */
export type TableId = 'settings' | 'messages' | 'events' | 'members' | 'invites' | 'attendance';

/** 表の読み書き。セルの値はすべて文字列で受け渡しする。 */
export interface TableBackend {
  /** 見出し行を含む全行を返す（[0] が見出し行）。 */
  read(table: TableId): string[][];
  /** キャッシュを持つ実装で、キャッシュを通さずに最新の内容を読む（無ければ read と同じ）。 */
  readFresh?(table: TableId): string[][];
  /** 末尾に行を追加する。排他ロックの中から呼ぶこと。 */
  append(table: TableId, rows: string[][]): void;
  /**
   * read() が返した配列の添字 index（1 以上）の行のうち、指定したセルだけを書き換える。
   * 行全体を書き戻さないのは、管理者が独自に足した列の数式や書式を壊さないため。排他ロックの中から呼ぶこと。
   */
  update(table: TableId, index: number, changes: CellChange[]): void;
}

export interface CellChange {
  /** 列の位置（0 始まり）。 */
  column: number;
  value: string;
}

/** 排他ロック（同時に届いた Webhook どうしで表の更新が競合しないようにする）。 */
export interface Lock {
  /** ロックを取って fn を実行する。時間内に取れなければ LockTimeoutError を投げる。 */
  runExclusive<T>(fn: () => T): T;
}

/** 混雑していて、時間内に排他ロックを取れなかったときの例外。 */
export class LockTimeoutError extends Error {
  constructor(message = '時間内に排他ロックを取得できませんでした。') {
    super(message);
    this.name = 'LockTimeoutError';
  }
}

/** 有効期限つきのキー・バリュー（会話の途中状態や重複排除に使う。消えても致命的でないものだけ置く）。 */
export interface KeyValueCache {
  get(key: string): string | null;
  put(key: string, value: string, ttlSeconds: number): void;
  remove(key: string): void;
}

export interface HttpRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  url: string;
  headers: Record<string, string>;
  /** JSON 文字列（GET では指定しない）。 */
  body?: string;
}

export interface HttpResponse {
  status: number;
  body: string;
}

/** HTTP クライアント（LINE Messaging API の呼び出しに使う）。HTTP エラーでは例外を投げずステータスを返す。 */
export interface HttpClient {
  request(req: HttpRequest): HttpResponse;
}

export type FormItemType = 'text' | 'paragraph' | 'choice';

export interface FormItemSpec {
  /** 項目の内部名（name / status / comment など）。事前入力 URL のプレースホルダー名になる。 */
  key: string;
  /** 設問タイトル（フォーム上の項目はタイトルで対応づける）。 */
  title: string;
  type: FormItemType;
  /** type が choice のときの選択肢。 */
  choices?: string[];
  helpText?: string;
}

export interface FormSpec {
  title: string;
  description: string;
  confirmationMessage: string;
  items: FormItemSpec[];
}

export interface FormInfo {
  formId: string;
  /** 回答用 URL。 */
  publishedUrl: string;
  /** 編集用 URL（回答の集計もここから見られる）。 */
  editUrl: string;
  /**
   * 事前入力 URL のテンプレート。各設問の値の位置に `{key}`（FormItemSpec.key）という
   * プレースホルダーを埋め込んだ URL（作れなければ空文字）。
   * 例: https://docs.google.com/forms/d/e/xxxx/viewform?usp=pp_url&entry.111={name}&entry.222={status}
   */
  prefillTemplate: string;
}

export interface FormResponseRecord {
  id: string;
  timestampMs: number;
  /** 設問タイトル → 回答文字列。 */
  values: Record<string, string>;
}

/** Google フォームの操作。 */
export interface FormGateway {
  /** フォームを作成する（existingFormId があればそれを開き、足りない設問を補う）。 */
  ensureForm(spec: FormSpec, existingFormId: string): FormInfo;
  /** 回答を 1 件送信し、回答 ID を返す。values は 設問タイトル → 回答。 */
  submitResponse(formId: string, values: Record<string, string>): string;
  /** 回答を 1 件削除する。 */
  deleteResponse(formId: string, responseId: string): void;
  /** 回答の受付を開始・停止する。 */
  setAccepting(formId: string, accepting: boolean): void;
  /** sinceMs より後の回答を古い順に返す（sinceMs が 0 なら全件）。 */
  listResponses(formId: string, sinceMs: number): FormResponseRecord[];
}

export interface Clock {
  /** 現在時刻（エポックミリ秒）。 */
  nowMs(): number;
  /** エポックミリ秒を、指定タイムゾーンのローカル日時 "YYYY-MM-DDTHH:mm:ss" にする。 */
  toLocal(epochMs: number, timeZone: string): string;
}

export interface Random {
  /** 暗号学的に十分な乱数を 16 進文字列（bytes * 2 文字）で返す。 */
  hex(bytes: number): string;
}

export interface Crypto {
  /** HMAC-SHA256 を 16 進文字列で返す。 */
  hmacSha256Hex(key: string, message: string): string;
}

export interface LogSink {
  write(entry: LogEntry, localTimestamp: string): void;
}

/** コアが必要とする外部機能の一式。 */
export interface Ports {
  tables: TableBackend;
  lock: Lock;
  cache: KeyValueCache;
  http: HttpClient;
  forms: FormGateway;
  clock: Clock;
  random: Random;
  crypto: Crypto;
  logs: LogSink;
  /** 秘密情報（スクリプトプロパティなど、シートの外に保管するもの）。 */
  secrets: Secrets;
}

export interface Secrets {
  /** LINE チャネルアクセストークン（長期）。 */
  lineChannelAccessToken: string;
  /** 会員キーの署名に使う秘密鍵。 */
  memberKeySecret: string;
}

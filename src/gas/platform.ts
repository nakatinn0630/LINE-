/**
 * Apps Script のサービスを使ったポートの実装（ロック・キャッシュ・時計・乱数・暗号・HTTP・ログ）。
 *
 * 出典（2026-11-28 に確認）:
 *   - LockService: https://developers.google.com/apps-script/reference/lock/lock
 *       「スプレッドシートを扱う場合は、ロックを解放する前に SpreadsheetApp.flush() を呼ぶこと」
 *   - CacheService: https://developers.google.com/apps-script/reference/cache/cache
 *       キーは 250 文字まで、値は 100KB まで、有効期限は最長 21600 秒（6 時間）
 *   - Utilities: https://developers.google.com/apps-script/reference/utilities/utilities
 *       getUuid() は java.util.UUID.randomUUID() と同等
 *   - V8 ランタイム: https://developers.google.com/apps-script/guides/v8-runtime
 *       fetch / crypto / setTimeout などは使えない。I/O はすべて同期（ブロッキング）
 */

import { LockTimeoutError } from '../core/ports';
import type { Clock, Crypto, HttpClient, HttpRequest, HttpResponse, KeyValueCache, Lock, LogSink, Random } from '../core/ports';
import { LOG_SHEET } from '../core/schema';
import type { LogEntry } from '../core/types';

/** 排他ロックを待つ最長時間（ミリ秒）。 */
const LOCK_WAIT_MS = 20000;

export class GasLock implements Lock {
  runExclusive<T>(fn: () => T): T {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(LOCK_WAIT_MS)) throw new LockTimeoutError();
    try {
      // ロックを待っている間に他の実行が書き込んだ内容を、確実に読み直せるようにする。
      // Apps Script は読み込みを先読みキャッシュすることがあり、flush でその影響を避ける
      // （flush で読み込みのキャッシュまで更新されるかは公式資料で確認できていないが、害は無い）
      try {
        SpreadsheetApp.flush();
      } catch (err) {
        // ここでの flush は念のための措置なので、失敗しても処理は続ける
        console.warn('ロック取得直後の flush に失敗しました: ' + String(err));
      }
      return fn();
    } finally {
      try {
        // 保留中の書き込みを、ロックを持っているうちに確定させる
        SpreadsheetApp.flush();
      } finally {
        lock.releaseLock();
      }
    }
  }
}

export class GasCache implements KeyValueCache {
  private readonly cache = CacheService.getScriptCache();

  get(key: string): string | null {
    try {
      return this.cache.get(key);
    } catch (_err) {
      return null;
    }
  }

  put(key: string, value: string, ttlSeconds: number): void {
    try {
      this.cache.put(key, value, Math.max(1, Math.min(21600, Math.floor(ttlSeconds))));
    } catch (err) {
      console.warn('キャッシュへ書き込めませんでした: ' + String(err));
    }
  }

  remove(key: string): void {
    try {
      this.cache.remove(key);
    } catch (_err) {
      // 消せなくても致命的ではない
    }
  }
}

export class GasClock implements Clock {
  nowMs(): number {
    return new Date().getTime();
  }

  toLocal(epochMs: number, timeZone: string): string {
    return Utilities.formatDate(new Date(epochMs), timeZone, "yyyy-MM-dd'T'HH:mm:ss");
  }
}

export class GasRandom implements Random {
  hex(bytes: number): string {
    let out = '';
    while (out.length < bytes * 2) {
      // UUID v4 の 32 桁のうち、バージョン（13 桁目）とバリアント（17 桁目）は乱数ではないので除く
      const digits = Utilities.getUuid().replace(/-/g, '');
      out += digits.slice(0, 12) + digits.slice(13, 16) + digits.slice(17);
    }
    return out.slice(0, bytes * 2);
  }
}

export class GasCrypto implements Crypto {
  hmacSha256Hex(key: string, message: string): string {
    const bytes = Utilities.computeHmacSha256Signature(message, key, Utilities.Charset.UTF_8);
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      // Byte[] は -128〜127 の符号付きで返る
      const value = ((bytes[i] as number) + 256) % 256;
      out += (value < 16 ? '0' : '') + value.toString(16);
    }
    return out;
  }
}

export class GasHttp implements HttpClient {
  request(req: HttpRequest): HttpResponse {
    const headers: Record<string, string> = {};
    let contentType: string | undefined;
    for (const name of Object.keys(req.headers)) {
      // Content-Type はヘッダーではなく contentType オプションで指定する
      if (name.toLowerCase() === 'content-type') contentType = req.headers[name];
      else headers[name] = req.headers[name] as string;
    }
    const options: GoogleAppsScript.URL_Fetch.URLFetchRequestOptions = {
      method: req.method.toLowerCase() as GoogleAppsScript.URL_Fetch.HttpMethod,
      headers,
      muteHttpExceptions: true,
    };
    if (req.body !== undefined) {
      options.payload = req.body;
      options.contentType = contentType ?? 'application/json';
    }
    try {
      const res = UrlFetchApp.fetch(req.url, options);
      return { status: res.getResponseCode(), body: res.getContentText() };
    } catch (err) {
      // 名前解決の失敗やタイムアウトなど、HTTP の応答が得られなかった場合
      return { status: 0, body: '通信に失敗しました: ' + String(err) };
    }
  }
}

/**
 * ログの出力先。すべて実行ログ（console）に出し、INFO 以上は「ログ」シートにも残す。
 * シートへの書き込みは時間がかかるので、flush() でまとめて 1 回で書く。
 */
export class GasLogs implements LogSink {
  private readonly pending: string[][] = [];

  constructor(private readonly spreadsheet: () => GoogleAppsScript.Spreadsheet.Spreadsheet) {}

  write(entry: LogEntry, localTimestamp: string): void {
    const line = '[' + entry.kind + '] ' + (entry.who === '' ? '' : entry.who + ' ') + entry.message;
    if (entry.level === 'ERROR') console.error(line);
    else if (entry.level === 'WARN') console.warn(line);
    else console.log(line);
    if (entry.level !== 'DEBUG') {
      this.pending.push([localTimestamp, entry.level, entry.kind, entry.who, entry.message]);
    }
  }

  /** たまったログを「ログ」シートへ書き出す。実行の最後に 1 回呼ぶ。 */
  flush(): void {
    if (this.pending.length === 0) return;
    const rows = this.pending.splice(0);
    try {
      const sheet = this.spreadsheet().getSheetByName(LOG_SHEET.sheetName);
      if (!sheet) return;
      for (const row of rows) {
        // appendRow は「最終行の取得」と「書き込み」を 1 つの操作として行うので、同時実行でも行がぶつからない
        sheet.appendRow(row);
      }
    } catch (err) {
      console.error('ログをシートへ書き込めませんでした: ' + String(err));
    }
  }
}

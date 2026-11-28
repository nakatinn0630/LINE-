/**
 * 会話の途中状態（名前の入力待ちなど）と、小さな一時フラグ。
 * いずれも KeyValueCache に置く。消えても「もう一度お試しください」で済むものだけを置くこと。
 */

import type { KeyValueCache } from './ports';

export type Session =
  /** 登録: 名前の入力待ち（code は確認済みの紹介コード。オープン登録では空）。 */
  | { t: 'name'; code: string }
  /** コメントの入力待ち。 */
  | { t: 'comment'; e: string }
  /** 名前変更: 新しい名前の入力待ち。 */
  | { t: 'rename' }
  /** 管理者: LINE からのイベント登録の途中。 */
  | { t: 'newEvent'; step: 'title' | 'when' | 'place' | 'confirm'; title: string; date: string; time: string; place: string };

const SESSION_TTL_SECONDS = 30 * 60;

export class Sessions {
  constructor(private readonly cache: KeyValueCache) {}

  get(lineUserId: string): Session | null {
    const raw = this.cache.get('s:' + lineUserId);
    if (raw === null) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed !== null && typeof parsed === 'object' && typeof (parsed as { t?: unknown }).t === 'string') {
        return parsed as Session;
      }
    } catch (_err) {
      // 壊れた値は無かったものとして扱う
    }
    return null;
  }

  set(lineUserId: string, session: Session): void {
    this.cache.put('s:' + lineUserId, JSON.stringify(session), SESSION_TTL_SECONDS);
  }

  clear(lineUserId: string): void {
    this.cache.remove('s:' + lineUserId);
  }
}

/** 一定時間内の失敗回数を数え、上限に達したら受付を止める（紹介コードの総当たり対策）。 */
export class AttemptLimiter {
  constructor(
    private readonly cache: KeyValueCache,
    private readonly prefix: string,
    readonly maxAttempts: number,
    readonly windowSeconds: number,
  ) {}

  private count(id: string): number {
    const raw = this.cache.get(this.prefix + id);
    const n = raw === null ? 0 : Number(raw);
    return isFinite(n) ? n : 0;
  }

  isLocked(id: string): boolean {
    return this.count(id) >= this.maxAttempts;
  }

  /** 失敗を 1 回記録する。 */
  fail(id: string): void {
    this.cache.put(this.prefix + id, String(this.count(id) + 1), this.windowSeconds);
  }

  reset(id: string): void {
    this.cache.remove(this.prefix + id);
  }
}

/**
 * key を「処理済み」として記録する。すでに記録されていれば false を返す（重複の検出）。
 * Webhook の重複配信や、送信ボタンの二度押しの検出に使う。
 */
export function markOnce(cache: KeyValueCache, key: string, ttlSeconds: number): boolean {
  if (cache.get(key) !== null) return false;
  cache.put(key, '1', ttlSeconds);
  return true;
}

/** フォームへ未送信の回答があることを定期実行に知らせるフラグ。 */
export const FLAG_FORM_SYNC = 'flag:formsync';
/** 定期実行の「全体処理」を最後に行った時刻。 */
export const KEY_LAST_FULL_RUN = 'sched:lastfull';
/** 定期実行が動いている間だけ立てる印（次の定期実行が重なって始まらないようにする）。 */
export const KEY_SCHEDULER_BUSY = 'sched:busy';

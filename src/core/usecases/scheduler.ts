/**
 * 定期実行（時間主導型トリガーから数分おきに呼ばれる）。
 *
 * 2 種類の動き方をする。
 *  - 軽い実行: 「フォームへ未送信の回答がある」という印があるときだけ、フォームの用意と送信を行う。
 *  - 全体実行: およそ 1 時間に 1 回。上に加えて、イベント ID の採番、フォーム回答の取り込み、
 *              フォームの締切、案内とリマインドの自動送信を行う。
 * どちらにも当てはまらないときは、シートを開かずにすぐ終了する（実行時間の割り当てを消費しないため）。
 */

import type { Context } from '../context';
import { describeError } from '../context';
import { diffDays } from '../datetime';
import type { CommunityEvent } from '../types';
import { broadcast, broadcastTargets } from './admin';
import { answerWindow, upcomingEvents } from './eventQueries';
import { ensureEventIds } from './events';
import { ensureUpcomingForms, flushPending, maintainFormAcceptance, pullFormResponses } from './formSync';

export interface SchedulerReport {
  /** 何もせずに終了したか。 */
  skipped: boolean;
  full: boolean;
  idsAssigned: number;
  formsCreated: number;
  synced: number;
  syncFailed: number;
  syncRemaining: number;
  pulled: number;
  announced: string[];
  reminded: string[];
}

export function emptyReport(): SchedulerReport {
  return {
    skipped: true,
    full: false,
    idsAssigned: 0,
    formsCreated: 0,
    synced: 0,
    syncFailed: 0,
    syncRemaining: 0,
    pulled: 0,
    announced: [],
    reminded: [],
  };
}

/** Apps Script の 1 回の実行は 6 分までなので、余裕をみて 4 分で切り上げる。 */
const MAX_ELAPSED_MS = 4 * 60 * 1000;
/** 自動送信を行わない時刻（21 時以降は翌日に回す）。 */
const QUIET_HOUR = 21;

/** いまが自動送信してよい時間帯か。 */
function inSendHours(ctx: Context): boolean {
  const hour = Number(ctx.now.slice(11, 13));
  return hour >= ctx.settings.autoSendHour && hour < QUIET_HOUR;
}

/**
 * 「送信済み」の印を先に付ける（同時に 2 つの実行が走っても二重送信しないため）。
 * 印を付けられたら true。
 */
function claim(ctx: Context, eventId: string, kind: 'announce' | 'remind', days: number): boolean {
  return ctx.store.transaction(() => {
    const e = ctx.store.eventById(eventId);
    if (!e) return false;
    if (kind === 'announce') {
      if (e.announcedAt !== '') return false;
      e.announcedAt = ctx.stamp();
    } else {
      const sent = e.remindedDays.split(',').map((s) => s.trim()).filter((s) => s !== '');
      if (sent.indexOf(String(days)) >= 0) return false;
      sent.push(String(days));
      e.remindedDays = sent.join(',');
    }
    ctx.store.events.save(e);
    return true;
  });
}

function autoSend(ctx: Context, report: SchedulerReport): void {
  const { settings } = ctx;
  if (settings.autoAnnounceDaysBefore === null && settings.autoRemindDaysBefore.length === 0) return;
  if (!inSendHours(ctx)) return;

  const events: CommunityEvent[] = upcomingEvents(ctx).filter((e) => answerWindow(ctx, e) === 'open');
  for (const e of events) {
    if (ctx.elapsedMs() > MAX_ELAPSED_MS) return;
    const daysUntil = diffDays(ctx.today, e.date);

    if (settings.autoAnnounceDaysBefore !== null && e.announcedAt === '' && daysUntil >= 0 && daysUntil <= settings.autoAnnounceDaysBefore) {
      if (claim(ctx, e.id, 'announce', 0)) {
        const result = broadcast(ctx, e.id, 'announce');
        report.announced.push(e.id + ':' + result.ok + '/' + result.targets);
        // 案内を送った日は、同じ日のリマインドを重ねて送らない
        continue;
      }
    }

    if (settings.autoRemindDaysBefore.indexOf(daysUntil) >= 0) {
      if (claim(ctx, e.id, 'remind', daysUntil)) {
        pullFormResponses(ctx, e.id);
        if (broadcastTargets(ctx, e, 'remind').length === 0) {
          report.reminded.push(e.id + ':0/0');
        } else {
          const result = broadcast(ctx, e.id, 'remind');
          report.reminded.push(e.id + ':' + result.ok + '/' + result.targets);
        }
      }
    }
  }
}

/** 定期実行の本体。full が false のときはフォームの用意と送信だけを行う。 */
export function runScheduler(ctx: Context, full: boolean): SchedulerReport {
  const report = emptyReport();
  report.skipped = false;
  report.full = full;

  const step = (name: string, fn: () => void): void => {
    if (ctx.elapsedMs() > MAX_ELAPSED_MS) return;
    try {
      fn();
    } catch (err) {
      ctx.log('ERROR', 'scheduler', '', name + 'に失敗しました: ' + describeError(err));
    }
  };

  step('イベントIDの採番', () => {
    report.idsAssigned = ensureEventIds(ctx);
  });
  step('フォームの用意', () => {
    report.formsCreated = ensureUpcomingForms(ctx, 5);
  });
  step('フォームへの送信', () => {
    const flushed = flushPending(ctx, MAX_ELAPSED_MS);
    report.synced = flushed.synced;
    report.syncFailed = flushed.failed;
    report.syncRemaining = flushed.remaining;
  });

  if (full) {
    step('フォーム回答の取り込み', () => {
      if (ctx.settings.formMode !== 'prefill_link') return;
      for (const e of upcomingEvents(ctx).slice(0, 5)) report.pulled += pullFormResponses(ctx, e.id);
    });
    step('フォームの受付状態の更新', () => {
      maintainFormAcceptance(ctx);
    });
    step('自動送信', () => {
      autoSend(ctx, report);
    });
  }

  for (const warning of ctx.settingsWarnings) {
    if (full) ctx.log('WARN', 'settings', '', warning);
  }
  return report;
}

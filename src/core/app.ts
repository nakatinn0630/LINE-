/**
 * アプリケーションの入口（プラットフォーム非依存）。
 *
 *   handleWebhook … LINE から届いた Webhook の本文を処理する
 *   runScheduler  … 定期実行
 *   そのほか      … スプレッドシートのメニューなど、管理者の操作から呼ぶ処理
 */

import { Context, describeError } from './context';
import { decodePostback } from './line/postback';
import type { LineEvent, LineWebhookBody } from './line/types';
import { LockTimeoutError } from './ports';
import type { Ports } from './ports';
import { FLAG_FORM_SYNC, KEY_LAST_FULL_RUN, KEY_SCHEDULER_BUSY, markOnce } from './session';
import type { Session } from './session';
import type { CommandId, Settings } from './settings';
import { formatInviteCode } from './store';
import { cleanSingleLine, normalizeCommand } from './text';
import type { Invite, Member } from './types';
import { textView } from './view';
import {
  confirmBroadcast,
  broadcast,
  broadcastTargets,
  decidePending,
  executeBroadcast,
  finishCreateEvent,
  onCreateEventDatetime,
  onCreateEventSkipPlace,
  onCreateEventText,
  showAdminMenu,
  showMembers,
  showPending,
  showSummary,
  startCreateEvent,
} from './usecases/admin';
import type { BroadcastKind, BroadcastResult } from './usecases/admin';
import { answer, cancelAction, saveComment, showStatus, startComment } from './usecases/attendance';
import { answerWindow, eventLabel, upcomingEvents } from './usecases/eventQueries';
import { ensureEventIds, showEvent, showList, showNext } from './usecases/events';
import { ensureUpcomingForms, flushPending, pullFormResponses, requestFormSync } from './usecases/formSync';
import { SYSTEM_ISSUER, checkInvite, issueAdminInvite, showInvite } from './usecases/invite';
import { NAME_MAX, onFollow, onNonMemberMessage, onUnfollow, reactivate, replyByStatus } from './usecases/registration';
import { emptyReport, runScheduler } from './usecases/scheduler';
import type { SchedulerReport } from './usecases/scheduler';

export interface WebhookReport {
  ok: boolean;
  /** 受け取ったイベントの数。 */
  events: number;
  /** 処理したイベントの数（重複や対象外を除く）。 */
  handled: number;
  errors: number;
  reason?: string;
}

export interface Diagnosis {
  settingsWarnings: string[];
  eventProblems: string[];
  activeMembers: number;
  admins: number;
  upcoming: string[];
  pendingFormSync: number;
}

/** 全体実行（採番・取り込み・自動送信）を行う間隔。 */
const FULL_RUN_INTERVAL_MS = 55 * 60 * 1000;
/** 定期実行が動いている印の有効時間（秒）。異常終了して印が残っても、この時間で消える。 */
const SCHEDULER_BUSY_SECONDS = 300;
/** Webhook の重複を覚えておく時間（秒）。 */
const DEDUPE_TTL_SECONDS = 30 * 60;

const MEMBER_COMMANDS: CommandId[] = ['next', 'status', 'list', 'invite', 'help', 'rename', 'cancel'];
const ADMIN_COMMANDS: CommandId[] = ['admin', 'adminSummary', 'adminAnnounce', 'adminRemind', 'adminCreate', 'adminMembers', 'adminPending'];

/** 文字列に対応するコマンドを探す。部分一致では、最も長く一致したキーワードのコマンドを選ぶ。 */
export function matchCommand(settings: Settings, normalized: string, isAdmin: boolean, exactOnly: boolean): CommandId | null {
  const candidates = isAdmin ? ADMIN_COMMANDS.concat(MEMBER_COMMANDS) : MEMBER_COMMANDS;
  let best: CommandId | null = null;
  let bestLength = 0;
  for (const id of candidates) {
    for (const keyword of settings.keywords[id]) {
      const hit = exactOnly ? normalized === keyword : normalized.indexOf(keyword) >= 0;
      if (hit && keyword.length > bestLength) {
        best = id;
        bestLength = keyword.length;
      }
    }
  }
  return best;
}

export class App {
  constructor(private readonly ports: Ports) {}

  /** 管理者の操作（メニュー）から使う文脈を作る。 */
  context(): Context {
    return new Context(this.ports);
  }

  // ------------------------------------------------------------------
  // Webhook
  // ------------------------------------------------------------------

  /** LINE から届いた Webhook の本文（JSON 文字列）を処理する。 */
  handleWebhook(bodyText: string): WebhookReport {
    let body: LineWebhookBody;
    try {
      body = JSON.parse(bodyText) as LineWebhookBody;
    } catch (_err) {
      return { ok: false, events: 0, handled: 0, errors: 0, reason: '本文を JSON として解釈できません。' };
    }
    const events: LineEvent[] = body !== null && typeof body === 'object' && Array.isArray(body.events) ? body.events : [];
    const report: WebhookReport = { ok: true, events: events.length, handled: 0, errors: 0 };

    // 対象外のイベントと重複は、シートを開く前に除く（LINE の疎通確認は events が空で届く）
    const targets = events.filter((ev) => this.isTarget(ev));
    if (targets.length === 0) return report;

    let ctx: Context;
    try {
      ctx = new Context(this.ports);
    } catch (err) {
      this.writeRawLog('シートを読み込めないため Webhook を処理できません: ' + describeError(err));
      return { ok: false, events: events.length, handled: 0, errors: targets.length, reason: describeError(err) };
    }

    for (const ev of targets) {
      try {
        this.dispatch(ctx, ev);
        report.handled += 1;
      } catch (err) {
        report.errors += 1;
        const userId = ev.source && ev.source.userId ? ev.source.userId : '';
        ctx.log('ERROR', 'webhook', userId, ev.type + ' の処理に失敗しました: ' + describeError(err));
        const key = err instanceof LockTimeoutError ? 'error.busy' : 'error.generic';
        ctx.reply(ev.replyToken, [textView(ctx.msg.t(key))], []);
      }
    }
    return report;
  }

  /** このシステムが扱うイベントか（1 対 1 のトークで、まだ処理していないもの）。 */
  private isTarget(ev: LineEvent): boolean {
    if (ev === null || typeof ev !== 'object') return false;
    // standby は別のモジュールが応答を担当している状態なので、応答してはいけない
    if (ev.mode === 'standby') return false;
    if (['follow', 'unfollow', 'message', 'postback'].indexOf(ev.type) < 0) return false;
    // グループ・複数人トークには応答しない。ユーザー ID が無いイベント（プロフィール取得に未同意の利用者）も扱えない
    if (!ev.source || ev.source.type !== 'user' || typeof ev.source.userId !== 'string' || ev.source.userId === '') return false;
    if (typeof ev.webhookEventId === 'string' && ev.webhookEventId !== '') {
      if (!markOnce(this.ports.cache, 'evt:' + ev.webhookEventId, DEDUPE_TTL_SECONDS)) return false;
    }
    return true;
  }

  private dispatch(ctx: Context, ev: LineEvent): void {
    const userId = ev.source && ev.source.userId ? ev.source.userId : '';
    switch (ev.type) {
      case 'follow':
        onFollow(ctx, userId, ev.replyToken);
        return;
      case 'unfollow':
        onUnfollow(ctx, userId);
        return;
      case 'message': {
        const message = ev.message;
        const text = message && message.type === 'text' && typeof message.text === 'string' ? message.text : null;
        this.onMessage(ctx, userId, ev.replyToken, text);
        return;
      }
      case 'postback':
        this.onPostback(ctx, userId, ev.replyToken, ev);
        return;
    }
  }

  /** 利用できる状態のメンバーを返す。未登録・承認待ち・停止中なら、その旨を返信して null を返す。 */
  private activeMember(ctx: Context, userId: string, replyToken: string | undefined, text: string | null): Member | null {
    let member = ctx.store.memberByLineUserId(userId);
    if (!member) {
      onNonMemberMessage(ctx, userId, replyToken, text);
      return null;
    }
    // ブロック中の人からメッセージが届いた＝ブロックが解除されている
    if (member.status === 'blocked') member = reactivate(ctx, userId) ?? member;
    if (member.status !== 'active') {
      replyByStatus(ctx, member, replyToken);
      return null;
    }
    return member;
  }

  private fallback(ctx: Context, member: Member, replyToken: string | undefined): void {
    if (!ctx.settings.replyUnknown) return;
    ctx.reply(replyToken, [textView(ctx.msg.t('fallback'))], ctx.memberMenu(member));
  }

  private onMessage(ctx: Context, userId: string, replyToken: string | undefined, text: string | null): void {
    const member = this.activeMember(ctx, userId, replyToken, text);
    if (!member) return;
    const { settings, msg } = ctx;
    const session = ctx.sessions.get(userId);

    if (text === null) {
      if (session) ctx.reply(replyToken, [textView(msg.t('textOnly'))], cancelAction(ctx));
      else this.fallback(ctx, member, replyToken);
      return;
    }

    const normalized = normalizeCommand(text);
    const isAdmin = member.role === 'admin';
    const exact = matchCommand(settings, normalized, isAdmin, true);

    if (exact === 'cancel') {
      ctx.sessions.clear(userId);
      ctx.reply(replyToken, [textView(msg.t('cancelled'))], ctx.memberMenu(member));
      return;
    }
    if (session) {
      if (exact === null) {
        this.onSessionText(ctx, member, replyToken, session, text);
        return;
      }
      // 入力待ちの途中で別のコマンドが送られたら、入力待ちをやめてそのコマンドを実行する
      ctx.sessions.clear(userId);
    }

    ensureEventIds(ctx);

    // 選択肢の文字そのもの（「出席」など）は、直近のイベントへの回答として扱う
    const choice = settings.choices.filter((c) => normalizeCommand(c) === normalized)[0];
    if (choice !== undefined) {
      const next = upcomingEvents(ctx)[0];
      if (!next) ctx.reply(replyToken, [textView(msg.t('event.none'))], ctx.memberMenu(member));
      else answer(ctx, member, replyToken, next.id, choice);
      return;
    }

    let command: CommandId | null = exact;
    if (command === null && settings.keywordMatch === 'contains' && normalized.length <= 30) {
      command = matchCommand(settings, normalized, isAdmin, false);
    }
    if (command === null) {
      this.fallback(ctx, member, replyToken);
      return;
    }
    this.runCommand(ctx, member, replyToken, command);
  }

  private onSessionText(ctx: Context, member: Member, replyToken: string | undefined, session: Session, text: string): void {
    switch (session.t) {
      case 'comment':
        saveComment(ctx, member, replyToken, session.e, text);
        return;
      case 'rename':
        this.saveRename(ctx, member, replyToken, text);
        return;
      case 'newEvent':
        if (member.role === 'admin') {
          onCreateEventText(ctx, member, replyToken, session, text);
          return;
        }
        break;
      case 'name':
        break;
    }
    ctx.sessions.clear(member.lineUserId);
    this.fallback(ctx, member, replyToken);
  }

  private runCommand(ctx: Context, member: Member, replyToken: string | undefined, command: CommandId): void {
    const { msg } = ctx;
    switch (command) {
      case 'next':
        showNext(ctx, member, replyToken);
        return;
      case 'status':
        showStatus(ctx, member, replyToken);
        return;
      case 'list':
        showList(ctx, member, replyToken);
        return;
      case 'invite':
        showInvite(ctx, member, replyToken, false);
        return;
      case 'help':
        ctx.reply(replyToken, [textView(msg.t('help.member'))], ctx.memberMenu(member));
        return;
      case 'rename':
        ctx.sessions.set(member.lineUserId, { t: 'rename' });
        ctx.reply(replyToken, [textView(msg.t('rename.ask', { max: NAME_MAX }))], cancelAction(ctx));
        return;
      case 'cancel':
        ctx.sessions.clear(member.lineUserId);
        ctx.reply(replyToken, [textView(msg.t('cancelled'))], ctx.memberMenu(member));
        return;
    }
    // ここから先は管理者専用（matchCommand が管理者にしか返さないが、念のため権限を確かめる）
    if (member.role !== 'admin') {
      this.fallback(ctx, member, replyToken);
      return;
    }
    switch (command) {
      case 'admin':
        showAdminMenu(ctx, replyToken);
        return;
      case 'adminSummary':
        showSummary(ctx, replyToken, undefined);
        return;
      case 'adminAnnounce':
        confirmBroadcast(ctx, replyToken, 'announce', undefined);
        return;
      case 'adminRemind':
        confirmBroadcast(ctx, replyToken, 'remind', undefined);
        return;
      case 'adminCreate':
        startCreateEvent(ctx, member, replyToken);
        return;
      case 'adminMembers':
        showMembers(ctx, replyToken);
        return;
      case 'adminPending':
        showPending(ctx, replyToken);
        return;
    }
  }

  private saveRename(ctx: Context, member: Member, replyToken: string | undefined, text: string): void {
    const name = cleanSingleLine(text, NAME_MAX + 1);
    if (name === '' || name.length > NAME_MAX) {
      ctx.reply(replyToken, [textView(ctx.msg.t('register.nameInvalid', { max: NAME_MAX }))], cancelAction(ctx));
      return;
    }
    const updated = ctx.store.transaction(() => {
      const m = ctx.store.memberByLineUserId(member.lineUserId);
      if (!m) return null;
      m.name = name;
      m.updatedAt = ctx.stamp();
      ctx.store.members.save(m);
      return m;
    });
    ctx.sessions.clear(member.lineUserId);
    ctx.reply(replyToken, [textView(ctx.msg.t('rename.done', { name }))], ctx.memberMenu(updated ?? member));
  }

  private onPostback(ctx: Context, userId: string, replyToken: string | undefined, ev: LineEvent): void {
    const member = this.activeMember(ctx, userId, replyToken, null);
    if (!member) return;
    const params = decodePostback(ev.postback ? ev.postback.data : '');
    const action = params.a ?? '';
    const eventId = params.e ?? '';
    ensureEventIds(ctx);

    switch (action) {
      case 'ans':
        ctx.sessions.clear(userId);
        answer(ctx, member, replyToken, eventId, params.c ?? '');
        return;
      case 'show':
        showEvent(ctx, member, replyToken, eventId);
        return;
      case 'cmt':
        startComment(ctx, member, replyToken, eventId);
        return;
      case 'invnew':
        showInvite(ctx, member, replyToken, true);
        return;
      case 'cancel':
        ctx.sessions.clear(userId);
        ctx.reply(replyToken, [textView(ctx.msg.t('cancelled'))], ctx.memberMenu(member));
        return;
    }

    // ここから先は管理者専用の操作。ボタンのデータは利用者が偽装できるので、必ず権限を確かめる
    if (member.role !== 'admin') {
      this.fallback(ctx, member, replyToken);
      return;
    }
    const kind: BroadcastKind = action === 'rem' || action === 'remok' ? 'remind' : 'announce';
    switch (action) {
      case 'sum':
        showSummary(ctx, replyToken, eventId);
        return;
      case 'ann':
      case 'rem':
        confirmBroadcast(ctx, replyToken, kind, eventId);
        return;
      case 'annok':
      case 'remok':
        executeBroadcast(ctx, replyToken, kind, eventId, params.t ?? '');
        return;
      case 'evwhen': {
        const picked = ev.postback && ev.postback.params ? ev.postback.params.datetime : undefined;
        onCreateEventDatetime(ctx, member, replyToken, picked ?? '');
        return;
      }
      case 'evskip':
        onCreateEventSkipPlace(ctx, member, replyToken);
        return;
      case 'evok':
        finishCreateEvent(ctx, member, replyToken);
        return;
      case 'apv':
        decidePending(ctx, replyToken, params.m ?? '', true);
        return;
      case 'rej':
        decidePending(ctx, replyToken, params.m ?? '', false);
        return;
    }
    this.fallback(ctx, member, replyToken);
  }

  private writeRawLog(message: string): void {
    try {
      const local = this.ports.clock.toLocal(this.ports.clock.nowMs(), 'Asia/Tokyo');
      this.ports.logs.write({ level: 'ERROR', kind: 'webhook', who: '', message }, local.slice(0, 19).replace('T', ' '));
    } catch (_err) {
      // ログも書けない場合はあきらめる
    }
  }

  // ------------------------------------------------------------------
  // 定期実行
  // ------------------------------------------------------------------

  /**
   * 定期実行。やることが無いときはシートを開かずに終了する。
   * force が true のときは、時刻にかかわらず全体実行を行う（メニューからの手動実行用）。
   */
  runScheduler(force = false): SchedulerReport {
    const cache = this.ports.cache;
    const nowMs = this.ports.clock.nowMs();
    const pending = cache.get(FLAG_FORM_SYNC) !== null;
    const last = Number(cache.get(KEY_LAST_FULL_RUN) ?? '0') || 0;
    const full = force || nowMs - last >= FULL_RUN_INTERVAL_MS;
    if (!pending && !full) return emptyReport();

    // 前の定期実行がまだ動いていたら、今回は見送る（同じ回答を二重に送信しに行かないため）。
    // 印は残したままなので、次の定期実行で処理される。手動の実行（force）は見送らない
    if (!force && !markOnce(cache, KEY_SCHEDULER_BUSY, SCHEDULER_BUSY_SECONDS)) return emptyReport();

    try {
      // 印は処理の前に消す（処理の途中で新しく付いた印を消してしまわないため）
      cache.remove(FLAG_FORM_SYNC);
      if (full) cache.put(KEY_LAST_FULL_RUN, String(nowMs), 21600);

      const ctx = new Context(this.ports);
      const report = runScheduler(ctx, full);
      // 送信しきれなかった・失敗した回答が残っていれば、次回の定期実行でもう一度試す
      if (report.syncRemaining > 0 || report.syncFailed > 0) requestFormSync(ctx);
      return report;
    } finally {
      if (!force) cache.remove(KEY_SCHEDULER_BUSY);
    }
  }

  // ------------------------------------------------------------------
  // 管理者の操作（スプレッドシートのメニューなど）
  // ------------------------------------------------------------------

  /** 設定とイベントの入力を点検する。 */
  diagnose(): Diagnosis {
    const ctx = new Context(this.ports);
    ensureEventIds(ctx);
    const eventProblems: string[] = [];
    for (const e of ctx.store.events.all()) {
      for (const p of e.problems) eventProblems.push('「' + (e.title || '(タイトルなし)') + '」: ' + p);
    }
    const pendingFormSync = ctx.store.attendance.all().filter((a) => a.formSync === 'pending' || a.formSync === 'error').length;
    return {
      settingsWarnings: ctx.settingsWarnings,
      eventProblems,
      activeMembers: ctx.store.activeMembers().length,
      admins: ctx.store.admins().length,
      upcoming: upcomingEvents(ctx).map((e) => e.id + ' ' + eventLabel(ctx, e)),
      pendingFormSync,
    };
  }

  /** 管理者登録用の紹介コードを発行し、表示用の文字列（XXXX-XXXX）と一緒に返す。 */
  issueAdminInvite(): { invite: Invite; display: string } {
    const invite = issueAdminInvite(new Context(this.ports));
    return { invite, display: formatInviteCode(invite.code) };
  }

  /**
   * 管理者がまだ 1 人もいないときに、管理者登録用のコードを返す（有効なものがあれば再利用し、無ければ発行する）。
   * 管理者がすでにいれば null。初期セットアップを何度実行しても、コードが増え続けないようにするためのもの。
   */
  adminInviteForSetup(): string | null {
    const ctx = new Context(this.ports);
    if (ctx.store.admins().length > 0) return null;
    const usable = ctx.store.invites
      .all()
      .filter((i) => i.issuerId === SYSTEM_ISSUER && i.grantsRole === 'admin' && checkInvite(ctx, i) === 'ok');
    const latest = usable[usable.length - 1];
    return formatInviteCode((latest ?? issueAdminInvite(ctx)).code);
  }

  /** LINE のベーシック ID を「設定」シートに記録する（接続テストで取得した値）。 */
  saveBotBasicId(basicId: string): void {
    const ctx = new Context(this.ports);
    ctx.store.transaction(() => ctx.store.writeSetting('LINE_BOT_BASIC_ID', basicId));
  }

  /** これから開催されるイベントのフォームを用意し、未送信の回答を送信する。 */
  prepareForms(): { formsCreated: number; synced: number; failed: number } {
    const ctx = new Context(this.ports);
    ensureEventIds(ctx);
    const formsCreated = ensureUpcomingForms(ctx, 10);
    const flushed = flushPending(ctx, 4 * 60 * 1000);
    return { formsCreated, synced: flushed.synced, failed: flushed.failed };
  }

  /** 直近のイベントについて、案内またはリマインドの送信対象人数を調べる（送信はしない）。 */
  previewBroadcast(kind: BroadcastKind): { eventId: string; label: string; targets: number } | null {
    const ctx = new Context(this.ports);
    ensureEventIds(ctx);
    const next = upcomingEvents(ctx).filter((e) => answerWindow(ctx, e) === 'open')[0];
    if (!next) return null;
    // フォームで回答する方式では、すでに回答した人へ送らないよう、先にフォームの回答を取り込む
    if (kind === 'remind') pullFormResponses(ctx, next.id);
    return { eventId: next.id, label: eventLabel(ctx, next), targets: broadcastTargets(ctx, next, kind).length };
  }

  /** 案内またはリマインドを送信する。 */
  broadcast(eventId: string, kind: BroadcastKind): BroadcastResult {
    const ctx = new Context(this.ports);
    try {
      ensureUpcomingForms(ctx, 5);
    } catch (err) {
      ctx.log('ERROR', 'form', eventId, 'フォームの用意に失敗しました: ' + describeError(err));
    }
    if (kind === 'remind') pullFormResponses(ctx, eventId);
    return broadcast(ctx, eventId, kind);
  }
}

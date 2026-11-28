/**
 * 管理者向けの機能（集計・案内送信・リマインド・イベント登録・メンバー一覧・承認）。
 *
 * 案内送信とリマインドはプッシュメッセージ（multicast）なので、LINE 公式アカウントの
 * 月間メッセージ通数に数えられる。必ず「送信人数と今月の通数」を見せてから確認を取る。
 */

import type { Context } from '../context';
import { describeError } from '../context';
import { splitDateTime, splitMonthDayTime, formatEventWhen } from '../datetime';
import { LineApiError } from '../line/client';
import { LIMITS } from '../line/limits';
import type { LineAction } from '../line/types';
import { markOnce } from '../session';
import type { Session } from '../session';
import { cleanSingleLine, joinNames, normalizeCommand, truncate } from '../text';
import type { Attendance, CommunityEvent, Member } from '../types';
import { label, postbackAction, renderViews, textView } from '../view';
import type { Card, View } from '../view';
import { cancelAction } from './attendance';
import { addSentMark, announceMark, answerWindow, eventLabel, eventWhen, isListed, tally, upcomingEvents } from './eventQueries';
import { buildEventCard, eventProblemWarning } from './events';
import { ensureEventForm, pullFormResponses } from './formSync';

export type BroadcastKind = 'announce' | 'remind';

const TITLE_MAX = 60;
const PLACE_MAX = 100;
/** 送信確認の有効時間（分）。 */
const CONFIRM_VALID_MINUTES = 15;

/** 管理メニューを表示する。 */
export function showAdminMenu(ctx: Context, replyToken: string | undefined): void {
  const warning = eventProblemWarning(ctx);
  ctx.reply(replyToken, [textView(ctx.msg.t('help.admin') + (warning === '' ? '' : '\n\n' + warning))], ctx.adminMenu());
}

/** 対象のイベント（ID 指定が無ければ直近のイベント）。 */
function pickEvent(ctx: Context, eventId: string | undefined): CommunityEvent | null {
  if (eventId !== undefined && eventId !== '') {
    const e = ctx.store.eventById(eventId);
    return e && isListed(e) ? e : null;
  }
  return upcomingEvents(ctx)[0] ?? null;
}

/** 直近以外のイベントを選ぶためのクイックリプライ。 */
function otherEventActions(ctx: Context, action: string, current: CommunityEvent): LineAction[] {
  return upcomingEvents(ctx)
    .filter((e) => e.id !== current.id)
    .slice(0, 4)
    .map((e) => {
      const text = eventLabel(ctx, e);
      return postbackAction(text, { a: action, e: e.id }, text);
    });
}

function nameWithComment(ctx: Context, a: Attendance): string {
  if (a.comment === '') return a.memberName;
  return ctx.msg.t('admin.summary.nameWithComment', { name: a.memberName, comment: truncate(a.comment.replace(/\n/g, ' '), 60) });
}

/** 「集計」: 出欠の集計と未回答者を表示する。 */
export function showSummary(ctx: Context, replyToken: string | undefined, eventId: string | undefined): void {
  const { msg } = ctx;
  const e = pickEvent(ctx, eventId);
  const warning = eventProblemWarning(ctx);
  if (!e) {
    const text = msg.t(eventId ? 'event.notFound' : 'event.none');
    ctx.reply(replyToken, [textView(text + (warning === '' ? '' : '\n\n' + warning))], ctx.adminMenu());
    return;
  }
  pullFormResponses(ctx, e.id);

  const t = tally(ctx, e);
  const lines: string[] = [
    msg.t('admin.summary.heading', { when: eventWhen(ctx, e), title: e.title }),
    msg.t('admin.summary.total', { members: t.activeMembers, answered: t.answered, unanswered: t.unanswered.length }),
  ];
  if (e.capacity !== null) lines.push(msg.t('admin.summary.capacity', { capacity: e.capacity, attending: t.attending }));
  for (const choice of t.choices) {
    const rows = t.byChoice[choice] ?? [];
    lines.push('');
    lines.push(msg.t('admin.summary.group', { choice, count: rows.length }));
    if (rows.length > 0) lines.push(joinNames(rows.map((a) => nameWithComment(ctx, a)), 900));
  }
  lines.push('');
  lines.push(msg.t('admin.summary.unanswered', { count: t.unanswered.length }));
  if (t.unanswered.length > 0) lines.push(joinNames(t.unanswered.map((m) => m.name), 900));
  if (t.pendingSync > 0) {
    lines.push('');
    lines.push(msg.t('admin.summary.pendingSync', { count: t.pendingSync }));
  }
  if (e.formEditUrl !== '') {
    lines.push('');
    lines.push(msg.t('admin.summary.form', { url: e.formEditUrl }));
  }
  if (warning !== '') {
    lines.push('');
    lines.push(warning);
  }
  ctx.reply(replyToken, [textView(lines.join('\n'))], otherEventActions(ctx, 'sum', e).concat(ctx.adminMenu()));
}

/** 送信対象（案内: 有効メンバー全員 / リマインド: 未回答者と「未定」などの人）。 */
export function broadcastTargets(ctx: Context, e: CommunityEvent, kind: BroadcastKind): Member[] {
  const active = ctx.store.activeMembers();
  if (kind === 'announce') return active;
  const answered: Record<string, string> = {};
  for (const a of ctx.store.attendanceForEvent(e.id)) answered[a.memberId] = a.choice;
  return active.filter((m) => {
    const choice = answered[m.id];
    return choice === undefined || ctx.settings.remindChoices.indexOf(choice) >= 0;
  });
}

/** 今月の送信数の説明文（取得できなければその旨を返す）。 */
function quotaText(ctx: Context, sending: number): string {
  const { msg } = ctx;
  try {
    const quota = ctx.line.getQuota();
    if (quota.limit === null) return msg.t('admin.quotaUnlimited', { used: quota.used });
    const after = quota.used + sending;
    const line = msg.t('admin.quota', { used: quota.used, limit: quota.limit, after });
    return after > quota.limit ? line + '\n' + msg.t('admin.quotaOver') : line;
  } catch (err) {
    ctx.log('WARN', 'line', '', '送信数を取得できませんでした: ' + describeError(err));
    return msg.t('admin.quotaUnknown');
  }
}

/** 「案内送信」「リマインド」: 送信内容を確認する（まだ送らない）。 */
export function confirmBroadcast(ctx: Context, replyToken: string | undefined, kind: BroadcastKind, eventId: string | undefined): void {
  const { msg } = ctx;
  const e = pickEvent(ctx, eventId);
  if (!e) {
    ctx.reply(replyToken, [textView(msg.t(eventId ? 'event.notFound' : 'event.none'))], ctx.adminMenu());
    return;
  }
  if (answerWindow(ctx, e) !== 'open') {
    ctx.reply(replyToken, [textView(msg.t('answer.closed'))], ctx.adminMenu());
    return;
  }
  if (kind === 'remind') pullFormResponses(ctx, e.id);

  const count = broadcastTargets(ctx, e, kind).length;
  if (count === 0) {
    ctx.reply(replyToken, [textView(msg.t(kind === 'remind' ? 'admin.remind.none' : 'admin.send.noTarget'))], ctx.adminMenu());
    return;
  }
  const text = msg.t(kind === 'announce' ? 'admin.announce.confirm' : 'admin.remind.confirm', {
    when: eventWhen(ctx, e),
    title: e.title,
    count,
    quota: quotaText(ctx, count),
  });
  const issued = String(Math.floor(ctx.startedMs / 60000));
  const menu: LineAction[] = [
    postbackAction(msg.t('button.send'), { a: kind === 'announce' ? 'annok' : 'remok', e: e.id, t: issued }, msg.t('button.send')),
  ];
  ctx.reply(replyToken, [textView(text)], menu.concat(cancelAction(ctx), otherEventActions(ctx, kind === 'announce' ? 'ann' : 'rem', e)));
}

export interface BroadcastResult {
  targets: number;
  ok: number;
  ng: number;
}

/** 同じメッセージを多数のメンバーへ送る（500 人ごとに分割）。カード表示が拒否されたらテキスト表示で再送する。 */
function sendToMany(ctx: Context, lineUserIds: string[], views: View[]): { ok: number; ng: number } {
  const unique: string[] = [];
  for (const id of lineUserIds) {
    if (id !== '' && unique.indexOf(id) < 0) unique.push(id);
  }
  let ok = 0;
  let ng = 0;
  let style = ctx.settings.messageStyle;
  for (let i = 0; i < unique.length; i += LIMITS.multicastRecipients) {
    const chunk = unique.slice(i, i + LIMITS.multicastRecipients);
    try {
      ctx.line.multicast(chunk, renderViews(views, [], { style, themeColor: ctx.settings.themeColor }));
      ok += chunk.length;
      continue;
    } catch (err) {
      const canFallback = err instanceof LineApiError && err.status === 400 && style === 'flex';
      ctx.log(canFallback ? 'WARN' : 'ERROR', 'line', '', '一斉送信に失敗しました: ' + describeError(err));
      if (!canFallback) {
        ng += chunk.length;
        continue;
      }
    }
    style = 'text';
    try {
      ctx.line.multicast(chunk, renderViews(views, [], { style, themeColor: ctx.settings.themeColor }));
      ok += chunk.length;
    } catch (err) {
      ng += chunk.length;
      ctx.log('ERROR', 'line', '', 'テキスト表示での一斉送信にも失敗しました: ' + describeError(err));
    }
  }
  return { ok, ng };
}

/** 案内またはリマインドを送信する（管理者の操作と自動送信の両方から使う）。 */
export function broadcast(ctx: Context, eventId: string, kind: BroadcastKind): BroadcastResult {
  const e = ctx.store.eventById(eventId);
  if (!e || !isListed(e)) return { targets: 0, ok: 0, ng: 0 };
  const targets = broadcastTargets(ctx, e, kind);
  if (targets.length === 0) return { targets: 0, ok: 0, ng: 0 };

  const card = buildEventCard(ctx, e, {
    headingKey: kind === 'announce' ? 'event.heading.announce' : 'event.heading.remind',
    member: null,
  });
  const sent = sendToMany(ctx, targets.map((m) => m.lineUserId), [{ kind: 'card', card }]);

  if (kind === 'announce' && sent.ok > 0) {
    ctx.store.transaction(() => {
      const fresh = ctx.store.eventById(eventId);
      if (!fresh) return;
      fresh.announcedAt = ctx.stamp();
      addSentMark(fresh, announceMark(fresh));
      ctx.store.events.save(fresh);
    });
  }
  ctx.log(
    sent.ng > 0 ? 'WARN' : 'INFO',
    kind,
    e.id,
    (kind === 'announce' ? '案内' : 'リマインド') + 'を送信: 成功 ' + sent.ok + '名 / 失敗 ' + sent.ng + '名',
  );
  return { targets: targets.length, ok: sent.ok, ng: sent.ng };
}

/** 確認画面の「送信する」が押されたとき。 */
export function executeBroadcast(
  ctx: Context,
  replyToken: string | undefined,
  kind: BroadcastKind,
  eventId: string,
  issuedAt: string,
): void {
  const { msg } = ctx;
  const issued = Number(issuedAt);
  const nowMinutes = Math.floor(ctx.startedMs / 60000);
  if (!isFinite(issued) || issued > nowMinutes || nowMinutes - issued > CONFIRM_VALID_MINUTES) {
    ctx.reply(replyToken, [textView(msg.t('admin.send.expired'))], ctx.adminMenu());
    return;
  }
  const e = pickEvent(ctx, eventId);
  if (!e || answerWindow(ctx, e) !== 'open') {
    ctx.reply(replyToken, [textView(msg.t('answer.closed'))], ctx.adminMenu());
    return;
  }
  // 二度押しで二重に送らないよう、同じ確認画面からの送信は 1 回だけにする
  if (!markOnce(ctx.ports.cache, 'bc:' + kind + ':' + e.id + ':' + issuedAt, CONFIRM_VALID_MINUTES * 60)) {
    ctx.reply(replyToken, [textView(msg.t('admin.send.duplicate'))], ctx.adminMenu());
    return;
  }
  try {
    ensureEventForm(ctx, e.id);
  } catch (err) {
    ctx.log('ERROR', 'form', e.id, 'フォームの用意に失敗しました: ' + describeError(err));
  }

  const result = broadcast(ctx, e.id, kind);
  let text: string;
  if (result.targets === 0) text = msg.t(kind === 'remind' ? 'admin.remind.none' : 'admin.send.noTarget');
  else if (result.ok === 0) text = msg.t('admin.send.failed');
  else if (result.ng > 0) text = msg.t('admin.send.partial', { ok: result.ok, ng: result.ng });
  else text = msg.t(kind === 'announce' ? 'admin.announce.done' : 'admin.remind.done', { count: result.ok });
  ctx.reply(replyToken, [textView(text)], ctx.adminMenu());
}

// ---- LINE からのイベント登録 ----

function newEventSession(step: 'title' | 'when' | 'place' | 'confirm', base?: Session): Session {
  const prev = base && base.t === 'newEvent' ? base : { title: '', date: '', time: '', place: '' };
  return { t: 'newEvent', step, title: prev.title, date: prev.date, time: prev.time, place: prev.place };
}

/** 「イベント登録」: タイトルの入力から始める。 */
export function startCreateEvent(ctx: Context, admin: Member, replyToken: string | undefined): void {
  ctx.sessions.set(admin.lineUserId, newEventSession('title'));
  ctx.reply(replyToken, [textView(ctx.msg.t('admin.create.askTitle'))], cancelAction(ctx));
}

function askWhen(ctx: Context, replyToken: string | undefined, prefix: string): void {
  const picker: LineAction = {
    type: 'datetimepicker',
    label: label(ctx.msg.t('button.pickDateTime')),
    data: 'a=evwhen',
    mode: 'datetime',
    min: ctx.nowMinute(),
  };
  const text = (prefix === '' ? '' : prefix + '\n') + ctx.msg.t('admin.create.askWhen');
  const menu: LineAction[] = [picker];
  ctx.reply(replyToken, [textView(text)], menu.concat(cancelAction(ctx)));
}

function confirmCard(ctx: Context, session: Session & { t: 'newEvent' }): Card {
  const { msg } = ctx;
  return {
    tag: ctx.settings.communityName,
    heading: msg.t('admin.create.confirmHeading'),
    title: session.title,
    rows: [
      { label: msg.t('label.when'), value: formatEventWhen(session.date, session.time, '', ctx.today) },
      { label: msg.t('label.place'), value: session.place === '' ? msg.t('word.none') : session.place },
    ],
    notes: [],
    buttons: [
      { style: 'primary', action: postbackAction(msg.t('button.register'), { a: 'evok' }, msg.t('button.register')) },
      { style: 'secondary', action: postbackAction(msg.t('button.cancel'), { a: 'cancel' }, msg.t('button.cancel')) },
    ],
  };
}

/** 日時を受け取って次（場所の入力）へ進む。 */
function acceptWhen(ctx: Context, admin: Member, replyToken: string | undefined, session: Session, date: string, time: string): void {
  const when = date + 'T' + (time === '' ? '23:59' : time);
  if (when < ctx.nowMinute()) {
    askWhen(ctx, replyToken, ctx.msg.t('admin.create.whenPast'));
    return;
  }
  const next = newEventSession('place', session);
  if (next.t === 'newEvent') {
    next.date = date;
    next.time = time;
  }
  ctx.sessions.set(admin.lineUserId, next);
  const menu: LineAction[] = [postbackAction(ctx.msg.t('button.skip'), { a: 'evskip' }, ctx.msg.t('button.skip'))];
  ctx.reply(replyToken, [textView(ctx.msg.t('admin.create.askPlace'))], menu.concat(cancelAction(ctx)));
}

/** イベント登録の途中で文字が届いたとき。 */
export function onCreateEventText(ctx: Context, admin: Member, replyToken: string | undefined, session: Session, text: string): void {
  if (session.t !== 'newEvent') return;
  const { msg } = ctx;

  if (session.step === 'title') {
    const title = cleanSingleLine(text, TITLE_MAX + 1);
    if (title === '' || title.length > TITLE_MAX) {
      ctx.reply(replyToken, [textView(msg.t('admin.create.titleInvalid', { max: TITLE_MAX }))], cancelAction(ctx));
      return;
    }
    const next = newEventSession('when', session);
    if (next.t === 'newEvent') next.title = title;
    ctx.sessions.set(admin.lineUserId, next);
    askWhen(ctx, replyToken, '');
    return;
  }

  if (session.step === 'when') {
    const parsed = splitDateTime(text) ?? splitMonthDayTime(text, ctx.today);
    if (!parsed) {
      askWhen(ctx, replyToken, msg.t('admin.create.whenInvalid'));
      return;
    }
    acceptWhen(ctx, admin, replyToken, session, parsed.date, parsed.time);
    return;
  }

  if (session.step === 'place') {
    const normalized = normalizeCommand(text);
    const skip = ['なし', '無し', 'スキップ', 'skip', '-', '未定'].indexOf(normalized) >= 0;
    setPlaceAndConfirm(ctx, admin, replyToken, session, skip ? '' : cleanSingleLine(text, PLACE_MAX));
    return;
  }

  // 確認待ちのときに文字が届いた場合は、確認画面をもう一度出す
  ctx.reply(replyToken, [{ kind: 'card', card: confirmCard(ctx, session) }], cancelAction(ctx));
}

function setPlaceAndConfirm(ctx: Context, admin: Member, replyToken: string | undefined, session: Session, place: string): void {
  const next = newEventSession('confirm', session);
  if (next.t !== 'newEvent') return;
  next.place = place;
  ctx.sessions.set(admin.lineUserId, next);
  ctx.reply(replyToken, [{ kind: 'card', card: confirmCard(ctx, next) }], cancelAction(ctx));
}

/** 日時選択（datetime picker）の結果が届いたとき。 */
export function onCreateEventDatetime(ctx: Context, admin: Member, replyToken: string | undefined, datetime: string): void {
  const session = ctx.sessions.get(admin.lineUserId);
  if (!session || session.t !== 'newEvent' || session.step !== 'when') {
    ctx.reply(replyToken, [textView(ctx.msg.t('admin.send.expired'))], ctx.adminMenu());
    return;
  }
  const parsed = splitDateTime(datetime);
  if (!parsed) {
    askWhen(ctx, replyToken, ctx.msg.t('admin.create.whenInvalid'));
    return;
  }
  acceptWhen(ctx, admin, replyToken, session, parsed.date, parsed.time);
}

/** 場所の入力で「なし」が押されたとき。 */
export function onCreateEventSkipPlace(ctx: Context, admin: Member, replyToken: string | undefined): void {
  const session = ctx.sessions.get(admin.lineUserId);
  if (!session || session.t !== 'newEvent' || session.step !== 'place') {
    ctx.reply(replyToken, [textView(ctx.msg.t('admin.send.expired'))], ctx.adminMenu());
    return;
  }
  setPlaceAndConfirm(ctx, admin, replyToken, session, '');
}

/** 確認画面の「登録する」が押されたとき。 */
export function finishCreateEvent(ctx: Context, admin: Member, replyToken: string | undefined): void {
  const { msg, store } = ctx;
  const session = ctx.sessions.get(admin.lineUserId);
  if (!session || session.t !== 'newEvent' || session.step !== 'confirm' || session.title === '' || session.date === '') {
    ctx.reply(replyToken, [textView(msg.t('admin.send.expired'))], ctx.adminMenu());
    return;
  }
  ctx.sessions.clear(admin.lineUserId);

  const created = store.transaction(() => {
    const stamp = ctx.stamp();
    return store.events.insert({
      id: store.nextEventId(),
      title: session.title,
      date: session.date,
      startTime: session.time,
      endTime: '',
      place: session.place,
      detail: '',
      capacity: null,
      deadline: '',
      status: 'published',
      formId: '',
      formUrl: '',
      formEditUrl: '',
      formPrefill: '',
      announcedAt: '',
      sentMarks: '',
      formPulledAt: '',
      formClosed: false,
      createdAt: stamp,
      updatedAt: stamp,
      problems: [],
    });
  });
  ctx.log('INFO', 'event', admin.id, 'イベントを登録: ' + created.id + ' ' + created.date + ' ' + created.title);

  const card = buildEventCard(ctx, created, { headingKey: 'event.heading.upcoming', member: admin });
  ctx.reply(replyToken, [textView(msg.t('admin.create.done')), { kind: 'card', card }], ctx.adminMenu());

  // 応答を返したあとでフォームを用意する（数秒かかるため）
  try {
    ensureEventForm(ctx, created.id);
  } catch (err) {
    ctx.log('ERROR', 'form', created.id, 'フォームの用意に失敗しました: ' + describeError(err));
  }
}

// ---- メンバー・承認 ----

/** 「メンバー」: メンバーの一覧を表示する。 */
export function showMembers(ctx: Context, replyToken: string | undefined): void {
  const { msg } = ctx;
  const all = ctx.store.members.all();
  const active = all.filter((m) => m.status === 'active');
  const pending = all.filter((m) => m.status === 'pending');
  const lines: string[] = [
    msg.t('admin.members.heading', { active: active.length, pending: pending.length, inactive: all.length - active.length - pending.length }),
    '',
  ];
  let length = lines[0]?.length ?? 0;
  let shown = 0;
  for (const m of active) {
    const line = msg.t('admin.members.line', {
      name: m.name,
      role: m.role === 'admin' ? msg.t('admin.members.roleAdmin') : '',
      referrer: m.referrerName || msg.t('word.none'),
    });
    if (length + line.length + 1 > 4500) break;
    lines.push(line);
    length += line.length + 1;
    shown += 1;
  }
  if (shown < active.length) lines.push('… ほか' + (active.length - shown) + '名');
  ctx.reply(replyToken, [textView(lines.join('\n'))], ctx.adminMenu());
}

/** 「承認待ち」: 承認待ちのメンバーを、承認・見送りのボタン付きで表示する。 */
export function showPending(ctx: Context, replyToken: string | undefined): void {
  const { msg } = ctx;
  const pending = ctx.store.members.all().filter((m) => m.status === 'pending');
  if (pending.length === 0) {
    ctx.reply(replyToken, [textView(msg.t('admin.pending.none'))], ctx.adminMenu());
    return;
  }
  // テキスト表示ではボタンがクイックリプライ（最大 13 個）になるので、一度に表示するのは 5 名まで
  const cards: Card[] = pending.slice(0, 5).map((m) => {
    const approve = postbackAction(msg.t('button.approve'), { a: 'apv', m: m.id }, msg.t('button.approve') + ': ' + m.name);
    return {
      tag: msg.t('admin.pending.heading', { count: pending.length }),
      heading: '',
      title: m.name,
      rows: [
        { label: msg.t('label.referrer'), value: m.referrerName || msg.t('word.none') },
        { label: msg.t('label.joinedAt'), value: m.joinedAt },
      ],
      notes: [],
      buttons: [
        { style: 'primary', action: approve },
        { style: 'secondary', action: postbackAction(msg.t('button.reject'), { a: 'rej', m: m.id }, msg.t('button.reject') + ': ' + m.name) },
      ],
      compact: [
        postbackAction(msg.t('button.approve') + ': ' + m.name, { a: 'apv', m: m.id }, msg.t('button.approve') + ': ' + m.name),
        postbackAction(msg.t('button.reject') + ': ' + m.name, { a: 'rej', m: m.id }, msg.t('button.reject') + ': ' + m.name),
      ],
    };
  });
  const view: View = cards.length === 1 ? { kind: 'card', card: cards[0] as Card } : { kind: 'carousel', cards };
  ctx.reply(replyToken, [view], ctx.adminMenu());
}

/** 承認待ちのメンバーを承認する、または見送る。 */
export function decidePending(ctx: Context, replyToken: string | undefined, memberId: string, approve: boolean): void {
  const { msg, store } = ctx;
  const decided = store.transaction((): Member | null => {
    const m = store.memberById(memberId);
    if (!m || m.status !== 'pending') return null;
    m.status = approve ? 'active' : 'suspended';
    m.updatedAt = ctx.stamp();
    store.members.save(m);
    return m;
  });
  if (!decided) {
    ctx.reply(replyToken, [textView(msg.t('admin.approve.already'))], ctx.adminMenu());
    return;
  }
  ctx.log('INFO', 'register', decided.id, decided.name + ' を' + (approve ? '承認' : '見送り'));
  ctx.reply(replyToken, [textView(msg.t(approve ? 'admin.approve.done' : 'admin.reject.done', { name: decided.name }))], ctx.adminMenu());
  if (approve) {
    // 承認されたことを本人へ知らせる（プッシュメッセージ 1 通）
    ctx.push(decided.lineUserId, [textView(msg.t('register.approved', { name: decided.name }))], ctx.memberMenu(decided));
  }
}

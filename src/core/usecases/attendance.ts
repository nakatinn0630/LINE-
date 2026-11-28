/**
 * 出欠の回答・コメント・確認。
 */

import type { Context } from '../context';
import { formatDateTimeJa } from '../datetime';
import { cleanMultiline, joinNames, truncate } from '../text';
import type { Attendance, CommunityEvent, Member } from '../types';
import { messageAction, postbackAction, textView } from '../view';
import type { LineAction } from '../line/types';
import { answerWindow, eventLabel, eventWhen, isListed, tally, upcomingEvents } from './eventQueries';
import { refreshFromForm, showEvent } from './events';
import { COMMENT_MAX, afterAnswer } from './formSync';

type AnswerOutcome =
  | { kind: 'rejected'; text: string }
  | { kind: 'same'; event: CommunityEvent }
  | { kind: 'saved'; event: CommunityEvent; previous: string | null };

/** 出欠を回答する（ボタン、または選択肢の文字をそのまま送信したとき）。 */
export function answer(ctx: Context, member: Member, replyToken: string | undefined, eventId: string, choice: string): void {
  const { settings, msg, store } = ctx;

  // フォームで回答する方式では、LINE 上では記録せずフォームへのリンクを案内する
  if (settings.formMode === 'prefill_link') {
    showEvent(ctx, member, replyToken, eventId);
    return;
  }
  if (settings.choices.indexOf(choice) < 0) {
    ctx.reply(replyToken, [textView(msg.t('answer.invalidChoice', { choices: settings.choices.join(' / ') }))], ctx.memberMenu(member));
    return;
  }

  const outcome = store.transaction((): AnswerOutcome => {
    const e = store.eventById(eventId);
    if (!e || !isListed(e)) return { kind: 'rejected', text: msg.t('event.notFound') };
    const window = answerWindow(ctx, e);
    if (window === 'deadline') {
      return { kind: 'rejected', text: msg.t('answer.deadlinePassed', { deadline: formatDateTimeJa(e.deadline, ctx.today) }) };
    }
    if (window !== 'open') return { kind: 'rejected', text: msg.t('answer.closed') };

    const existing = store.attendanceOf(e.id, member.id);
    if (existing && existing.choice === choice) return { kind: 'same', event: e };
    if (existing && !settings.allowChange) return { kind: 'rejected', text: msg.t('answer.changeNotAllowed') };

    // 定員の判定（自分がすでに出席予定に数えられている場合は、その 1 名分を除いて比べる）
    if (e.capacity !== null && settings.attendingChoices.indexOf(choice) >= 0) {
      const mine = existing && settings.attendingChoices.indexOf(existing.choice) >= 0 ? 1 : 0;
      if (tally(ctx, e).attending - mine >= e.capacity) {
        return { kind: 'rejected', text: msg.t('answer.full', { capacity: e.capacity, choice }) };
      }
    }

    const stamp = ctx.stamp();
    const formSync = settings.formMode === 'auto_submit' ? 'pending' : 'none';
    if (existing) {
      const previous = existing.choice;
      existing.eventTitle = e.title;
      existing.memberName = member.name;
      existing.choice = choice;
      existing.updatedAt = stamp;
      existing.source = 'line';
      existing.rev += 1;
      existing.formSync = formSync;
      existing.formSyncNote = '';
      store.attendance.save(existing);
      return { kind: 'saved', event: e, previous };
    }
    store.attendance.insert({
      eventId: e.id,
      eventTitle: e.title,
      memberId: member.id,
      memberName: member.name,
      choice,
      comment: '',
      answeredAt: stamp,
      updatedAt: stamp,
      source: 'line',
      rev: 1,
      formResponseId: '',
      formSync,
      formSyncNote: '',
    });
    return { kind: 'saved', event: e, previous: null };
  });

  if (outcome.kind === 'rejected') {
    ctx.reply(replyToken, [textView(outcome.text)], ctx.memberMenu(member));
    return;
  }

  const label = eventLabel(ctx, outcome.event);
  let text: string;
  if (outcome.kind === 'same') text = msg.t('answer.same', { event: label, choice });
  else if (outcome.previous === null) text = msg.t('answer.done', { event: label, choice });
  else text = msg.t('answer.changed', { event: label, previous: outcome.previous, choice });

  const menu: LineAction[] = [];
  if (settings.allowComment) {
    menu.push(postbackAction(msg.t('button.comment'), { a: 'cmt', e: outcome.event.id }, msg.t('button.comment')));
  }
  ctx.reply(replyToken, [textView(text)], menu.concat(ctx.memberMenu(member)));

  if (outcome.kind === 'saved') {
    ctx.log('DEBUG', 'answer', member.id, outcome.event.id + ' ' + (outcome.previous === null ? '' : outcome.previous + '→') + choice);
    // LINE への応答を先に済ませてから、フォームへ出力する
    afterAnswer(ctx, outcome.event.id, member.id);
  }
}

/** コメントの入力を始める（次に届く文字をコメントとして受け取る）。 */
export function startComment(ctx: Context, member: Member, replyToken: string | undefined, eventId: string): void {
  const { settings, msg } = ctx;
  const cancel = cancelAction(ctx);
  if (!settings.allowComment || settings.formMode === 'prefill_link') {
    ctx.reply(replyToken, [textView(msg.t('comment.notAllowed'))], ctx.memberMenu(member));
    return;
  }
  const e = ctx.store.eventById(eventId);
  if (!e || !isListed(e)) {
    ctx.reply(replyToken, [textView(msg.t('event.notFound'))], ctx.memberMenu(member));
    return;
  }
  if (answerWindow(ctx, e) !== 'open') {
    ctx.reply(replyToken, [textView(msg.t('answer.closed'))], ctx.memberMenu(member));
    return;
  }
  if (!ctx.store.attendanceOf(e.id, member.id)) {
    ctx.reply(replyToken, [textView(msg.t('comment.needAnswer'))], ctx.memberMenu(member));
    return;
  }
  ctx.sessions.set(member.lineUserId, { t: 'comment', e: e.id });
  ctx.reply(replyToken, [textView(msg.t('comment.ask', { max: COMMENT_MAX }))], cancel);
}

/** 入力されたコメントを保存する。 */
export function saveComment(ctx: Context, member: Member, replyToken: string | undefined, eventId: string, input: string): void {
  const { settings, msg, store } = ctx;
  const comment = cleanMultiline(input, COMMENT_MAX);
  if (comment === '') {
    ctx.reply(replyToken, [textView(msg.t('comment.ask', { max: COMMENT_MAX }))], cancelAction(ctx));
    return;
  }

  const error = store.transaction((): string | null => {
    const e = store.eventById(eventId);
    if (!e || !isListed(e)) return msg.t('event.notFound');
    if (answerWindow(ctx, e) !== 'open') return msg.t('answer.closed');
    const existing = store.attendanceOf(e.id, member.id);
    if (!existing) return msg.t('comment.needAnswer');
    existing.comment = comment;
    existing.updatedAt = ctx.stamp();
    existing.rev += 1;
    existing.formSync = settings.formMode === 'auto_submit' ? 'pending' : 'none';
    existing.formSyncNote = '';
    store.attendance.save(existing);
    return null;
  });

  ctx.sessions.clear(member.lineUserId);
  ctx.reply(replyToken, [textView(error === null ? msg.t('comment.done') : error)], ctx.memberMenu(member));
  if (error === null) afterAnswer(ctx, eventId, member.id);
}

/** 入力待ちを取り消すためのクイックリプライ。 */
export function cancelAction(ctx: Context): LineAction[] {
  const keyword = ctx.settings.keywords.cancel[0];
  return keyword === undefined ? [] : [messageAction(ctx.msg.t('button.cancel'), keyword)];
}

function namesOf(rows: Attendance[]): string[] {
  return rows.map((a) => a.memberName).filter((n) => n !== '');
}

/** 「出欠確認」: 自分の回答と、設定で許された範囲の出欠状況を表示する。 */
export function showStatus(ctx: Context, member: Member, replyToken: string | undefined): void {
  const { settings, msg } = ctx;
  const events = upcomingEvents(ctx).slice(0, Math.min(settings.upcomingMax, 5));
  if (events.length === 0) {
    ctx.reply(replyToken, [textView(msg.t('event.none'))], ctx.memberMenu(member));
    return;
  }
  refreshFromForm(ctx, events.slice(0, 2));

  const showCounts = settings.showAttendees !== 'none' || member.role === 'admin';
  const showNames = settings.showAttendees === 'names';
  const lines: string[] = [msg.t('status.heading')];
  for (const e of events) {
    lines.push('');
    lines.push(msg.t('status.event', { when: eventWhen(ctx, e), title: e.title }));
    const mine = ctx.store.attendanceOf(e.id, member.id);
    lines.push(msg.t('event.yourAnswer', { choice: mine ? mine.choice : msg.t('word.unanswered') }));
    if (mine && mine.comment !== '') lines.push(msg.t('event.yourComment', { comment: truncate(mine.comment, 200) }));
    if (showCounts) {
      const t = tally(ctx, e);
      lines.push(t.choices.map((c) => msg.t('status.count', { choice: c, count: (t.byChoice[c] ?? []).length })).join(' / '));
      if (showNames) {
        for (const c of t.choices) {
          const names = namesOf(t.byChoice[c] ?? []);
          if (names.length > 0) lines.push(msg.t('status.names', { choice: c, names: joinNames(names, 300) }));
        }
      }
    }
  }
  if (settings.formMode === 'prefill_link') {
    lines.push('');
    lines.push(msg.t('status.formNote'));
  }

  const first = events[0] as CommunityEvent;
  const menu: LineAction[] = [];
  if (answerWindow(ctx, first) === 'open') {
    const mine = ctx.store.attendanceOf(first.id, member.id);
    const key = mine ? 'button.change' : 'button.answer';
    if (!mine || settings.allowChange) menu.push(postbackAction(msg.t(key), { a: 'show', e: first.id }, msg.t(key)));
  }
  ctx.reply(replyToken, [textView(lines.join('\n'))], menu.concat(ctx.memberMenu(member)));
}

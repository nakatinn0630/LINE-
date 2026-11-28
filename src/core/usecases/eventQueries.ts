/**
 * 開催予定（イベント）の選別と集計（表示やフォーム連携から共通で使う、副作用のない関数）。
 */

import type { Context } from '../context';
import { formatDateJa, formatEventWhen } from '../datetime';
import type { Attendance, CommunityEvent, Member } from '../types';

/** 開始日時 "YYYY-MM-DDTHH:mm"（開始時刻が無ければ 00:00）。 */
export function eventStart(e: CommunityEvent): string {
  return e.date + 'T' + (e.startTime === '' ? '00:00' : e.startTime);
}

/** 終了日時（終了時刻が無い、または開始より前のときはその日の 23:59）。 */
export function eventEnd(e: CommunityEvent): string {
  if (e.endTime !== '' && (e.startTime === '' || e.endTime > e.startTime)) return e.date + 'T' + e.endTime;
  return e.date + 'T23:59';
}

/** メンバーに見せてよいイベントか（採番済み・入力不備なし・公開または受付終了）。 */
export function isListed(e: CommunityEvent): boolean {
  return e.id !== '' && e.problems.length === 0 && (e.status === 'published' || e.status === 'closed');
}

/** これから開催されるイベント（開始が早い順）。 */
export function upcomingEvents(ctx: Context): CommunityEvent[] {
  const now = ctx.nowMinute();
  return ctx.store.events
    .all()
    .filter((e) => isListed(e) && eventEnd(e) >= now)
    .sort((a, b) => {
      const sa = eventStart(a);
      const sb = eventStart(b);
      if (sa !== sb) return sa < sb ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}

/** 回答を受け付ける最終時刻（回答期限。無ければ開催終了。期限が開催終了より後なら開催終了）。 */
export function answerLimit(e: CommunityEvent): string {
  const end = eventEnd(e);
  return e.deadline !== '' && e.deadline < end ? e.deadline : end;
}

/** 案内を送った記録（開催日ごと）。 */
export function announceMark(e: CommunityEvent): string {
  return 'A:' + e.date;
}

/** N 日前のリマインドを送った記録（開催日ごと）。 */
export function remindMark(e: CommunityEvent, daysBefore: number): string {
  return 'R' + daysBefore + ':' + e.date;
}

export function hasSentMark(e: CommunityEvent, mark: string): boolean {
  return e.sentMarks.split(',').map((m) => m.trim()).indexOf(mark) >= 0;
}

export function addSentMark(e: CommunityEvent, mark: string): void {
  const marks = e.sentMarks.split(',').map((m) => m.trim()).filter((m) => m !== '');
  if (marks.indexOf(mark) < 0) marks.push(mark);
  e.sentMarks = marks.join(',');
}

export type AnswerWindow = 'open' | 'closed' | 'deadline' | 'ended';

/** いま回答を受け付けられるか。 */
export function answerWindow(ctx: Context, e: CommunityEvent): AnswerWindow {
  if (!isListed(e) || e.status !== 'published') return 'closed';
  const now = ctx.nowMinute();
  if (now > eventEnd(e)) return 'ended';
  if (e.deadline !== '' && now > e.deadline) return 'deadline';
  return 'open';
}

/** "12/10(木) 19:00〜21:00" */
export function eventWhen(ctx: Context, e: CommunityEvent): string {
  return formatEventWhen(e.date, e.startTime, e.endTime, ctx.today);
}

/** "12/10(木) 12月定例会" */
export function eventLabel(ctx: Context, e: CommunityEvent): string {
  return formatDateJa(e.date, ctx.today) + ' ' + e.title;
}

export interface Tally {
  /** 表示順の選択肢（設定の選択肢に続けて、データにだけ残っている古い選択肢）。 */
  choices: string[];
  byChoice: Record<string, Attendance[]>;
  /** 「出席予定」に数える選択肢の合計人数。 */
  attending: number;
  answered: number;
  /** 未回答の有効メンバー。 */
  unanswered: Member[];
  activeMembers: number;
  /** フォームへ未連携の回答の件数。 */
  pendingSync: number;
}

/** イベントの出欠を集計する。停止中・承認待ちのメンバーの回答は数えない。 */
export function tally(ctx: Context, e: CommunityEvent): Tally {
  const members: Record<string, Member> = {};
  for (const m of ctx.store.members.all()) members[m.id] = m;

  const choices = ctx.settings.choices.slice();
  const byChoice: Record<string, Attendance[]> = {};
  for (const c of choices) byChoice[c] = [];

  const answeredIds: Record<string, boolean> = {};
  let attending = 0;
  let answered = 0;
  let pendingSync = 0;
  for (const a of ctx.store.attendanceForEvent(e.id)) {
    const member = members[a.memberId];
    if (!member || (member.status !== 'active' && member.status !== 'blocked')) continue;
    // 名前変更があっても最新の名前で表示する（「出欠」シートの名前は回答時点の写し）
    a.memberName = member.name;
    if (byChoice[a.choice] === undefined) {
      byChoice[a.choice] = [];
      choices.push(a.choice);
    }
    (byChoice[a.choice] as Attendance[]).push(a);
    answeredIds[a.memberId] = true;
    answered += 1;
    if (ctx.settings.attendingChoices.indexOf(a.choice) >= 0) attending += 1;
    if (a.formSync === 'pending' || a.formSync === 'error') pendingSync += 1;
  }

  const active = ctx.store.activeMembers();
  return {
    choices,
    byChoice,
    attending,
    answered,
    unanswered: active.filter((m) => !answeredIds[m.id]),
    activeMembers: active.length,
    pendingSync,
  };
}

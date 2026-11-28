/**
 * 開催予定（イベント）のカード表示。
 */

import type { Context } from '../context';
import { formatDateTimeJa } from '../datetime';
import { renderPrefillUrl, formValuesByKey, signMemberKey } from '../forms';
import { truncate } from '../text';
import type { Attendance, CommunityEvent, Member } from '../types';
import { postbackAction, textView, uriAction } from '../view';
import type { Card, CardButton, CardRow, View } from '../view';
import { answerWindow, eventLabel, eventWhen, isListed, tally, upcomingEvents } from './eventQueries';
import { needsForm, pullFormResponses, requestFormSync } from './formSync';

export interface EventCardOptions {
  /** 見出しの文面キー。 */
  headingKey: string;
  /** 個人向けに作るときのメンバー。null のときは一斉送信用の共通カード（個人の情報を載せない）。 */
  member: Member | null;
}

/** イベントのカードを組み立てる。 */
export function buildEventCard(ctx: Context, e: CommunityEvent, options: EventCardOptions): Card {
  const { settings, msg } = ctx;
  const member = options.member;
  const window = answerWindow(ctx, e);

  const rows: CardRow[] = [{ label: msg.t('label.when'), value: eventWhen(ctx, e) }];
  if (e.place !== '') rows.push({ label: msg.t('label.place'), value: e.place });
  if (e.detail !== '') rows.push({ label: msg.t('label.detail'), value: truncate(e.detail, 500) });
  if (e.deadline !== '') rows.push({ label: msg.t('label.deadline'), value: formatDateTimeJa(e.deadline, ctx.today) });

  const notes: string[] = [];
  const buttons: CardButton[] = [];
  let mine: Attendance | null = null;

  if (member !== null) {
    if (settings.showAttendees !== 'none' || member.role === 'admin') {
      const t = tally(ctx, e);
      rows.push({
        label: msg.t('label.attending'),
        value:
          e.capacity === null
            ? msg.t('event.attendingCount', { count: t.attending })
            : msg.t('event.attendingCountCap', { count: t.attending, capacity: e.capacity }),
      });
    }
    mine = ctx.store.attendanceOf(e.id, member.id);
    notes.push(msg.t('event.yourAnswer', { choice: mine ? mine.choice : msg.t('word.unanswered') }));
    if (mine && mine.comment !== '') notes.push(msg.t('event.yourComment', { comment: truncate(mine.comment, 200) }));
  }

  const canChoose = window === 'open' && (mine === null || settings.allowChange);
  if (window === 'deadline') notes.push(msg.t('event.deadlinePassed'));
  else if (window !== 'open') notes.push(msg.t('event.closed'));
  else if (!canChoose) notes.push(msg.t('event.changeNotAllowed'));

  if (canChoose) {
    if (settings.formMode === 'prefill_link') {
      if (member === null) {
        // 一斉送信では個人ごとの URL を載せられないので、押した人に個別のカードを返すボタンにする
        buttons.push({
          style: 'primary',
          action: postbackAction(msg.t('button.answer'), { a: 'show', e: e.id }, msg.t('button.answer')),
        });
      } else if (e.formPrefill === '') {
        notes.push(msg.t('event.formUnavailable'));
      } else {
        notes.push(msg.t('event.formPrompt'));
        const memberKey = signMemberKey(ctx.ports.crypto, ctx.ports.secrets.memberKeySecret, e.id, member.id);
        for (const choice of settings.choices) {
          const values = formValuesByKey(msg, { event: e, member, choice, comment: mine ? mine.comment : '', memberKey });
          buttons.push({
            style: settings.attendingChoices.indexOf(choice) >= 0 ? 'primary' : 'secondary',
            action: uriAction(choice + msg.t('button.formSuffix'), renderPrefillUrl(e.formPrefill, values)),
          });
        }
      }
    } else {
      if (mine === null) notes.push(msg.t('event.prompt'));
      for (const choice of settings.choices) {
        buttons.push({
          style: settings.attendingChoices.indexOf(choice) >= 0 ? 'primary' : 'secondary',
          action: postbackAction(choice, { a: 'ans', e: e.id, c: choice }, choice),
        });
      }
    }
  }
  if (member !== null && mine !== null && window === 'open' && settings.allowComment && settings.formMode !== 'prefill_link') {
    buttons.push({ style: 'link', action: postbackAction(msg.t('button.comment'), { a: 'cmt', e: e.id }, msg.t('button.comment')) });
  }

  const title = eventLabel(ctx, e);
  return {
    tag: settings.communityName,
    heading: msg.t(options.headingKey),
    title: e.title,
    rows,
    notes,
    buttons,
    compact: postbackAction(title, { a: 'show', e: e.id }, title),
  };
}

/**
 * フォームで回答する方式のとき、表示の前にフォームの回答を取り込む。
 * 連続して呼ばれても Google フォームへの問い合わせが増えすぎないよう、イベントごとに 30 秒に 1 回までにする。
 */
export function refreshFromForm(ctx: Context, events: CommunityEvent[]): void {
  if (ctx.settings.formMode !== 'prefill_link') return;
  for (const e of events) {
    if (e.formId === '') continue;
    const key = 'pull:' + e.id;
    if (ctx.ports.cache.get(key) !== null) continue;
    ctx.ports.cache.put(key, '1', 30);
    pullFormResponses(ctx, e.id);
  }
}

/**
 * 「イベント」シートに入力不備のある行があるときの警告文（無ければ空文字）。
 * 不備のある行は案内されないので、管理者が LINE で開催予定を見たときに気づけるようにする。
 */
export function eventProblemWarning(ctx: Context): string {
  const count = ctx.store.events.all().filter((e) => e.problems.length > 0).length;
  return count === 0 ? '' : ctx.msg.t('admin.eventProblems', { count });
}

/** 管理者にだけ、入力不備の警告を添える。 */
function withAdminWarning(ctx: Context, member: Member, views: View[]): View[] {
  if (member.role !== 'admin') return views;
  const warning = eventProblemWarning(ctx);
  return warning === '' ? views : views.concat([textView(warning)]);
}

/**
 * 表示するイベントのフォームがまだ用意されていなければ、次の定期実行で用意するよう依頼する。
 * フォームの作成は数秒かかるので、LINE への応答の中では行わない。
 */
function requestMissingForms(ctx: Context, events: CommunityEvent[]): void {
  if (events.some((e) => needsForm(ctx, e))) requestFormSync(ctx);
}

/** 「次回開催」: 直近のイベントを 1 件表示する。 */
export function showNext(ctx: Context, member: Member, replyToken: string | undefined): void {
  const next = upcomingEvents(ctx)[0];
  if (!next) {
    ctx.reply(replyToken, withAdminWarning(ctx, member, [textView(ctx.msg.t('event.none'))]), ctx.memberMenu(member));
    return;
  }
  refreshFromForm(ctx, [next]);
  const card = buildEventCard(ctx, next, { headingKey: 'event.heading.next', member });
  ctx.reply(replyToken, withAdminWarning(ctx, member, [{ kind: 'card', card }]), ctx.memberMenu(member));
  requestMissingForms(ctx, [next]);
}

/** 「今後の予定」: これからのイベントを並べて表示する。 */
export function showList(ctx: Context, member: Member, replyToken: string | undefined): void {
  const events = upcomingEvents(ctx).slice(0, ctx.settings.upcomingMax);
  if (events.length === 0) {
    ctx.reply(replyToken, withAdminWarning(ctx, member, [textView(ctx.msg.t('event.none'))]), ctx.memberMenu(member));
    return;
  }
  refreshFromForm(ctx, events.slice(0, 2));
  const cards = events.map((e, i) =>
    buildEventCard(ctx, e, { headingKey: i === 0 ? 'event.heading.next' : 'event.heading.upcoming', member }),
  );
  const view: View = cards.length === 1 ? { kind: 'card', card: cards[0] as Card } : { kind: 'carousel', cards };
  ctx.reply(replyToken, withAdminWarning(ctx, member, [view]), ctx.memberMenu(member));
  requestMissingForms(ctx, events);
}

/** 指定したイベントのカードを表示する（一覧や案内のボタンから呼ばれる）。 */
export function showEvent(ctx: Context, member: Member, replyToken: string | undefined, eventId: string): void {
  const e = ctx.store.eventById(eventId);
  if (!e || !isListed(e)) {
    ctx.reply(replyToken, [textView(ctx.msg.t('event.notFound'))], ctx.memberMenu(member));
    return;
  }
  refreshFromForm(ctx, [e]);
  const next = upcomingEvents(ctx)[0];
  const headingKey = next && next.id === e.id ? 'event.heading.next' : 'event.heading.upcoming';
  ctx.reply(replyToken, [{ kind: 'card', card: buildEventCard(ctx, e, { headingKey, member }) }], ctx.memberMenu(member));
  requestMissingForms(ctx, [e]);
}

/**
 * シートに手入力された行（イベントID が空）に ID を振る。
 *
 * ID が空の行は「新しい開催予定」なので、フォームや送信の記録などシステムが書く列は空にする。
 * 既存の行をコピーして次回の予定を作ると、これらの列も一緒にコピーされてしまうためである
 * （残したままだと、前回のフォームへ回答が送られたり、案内済みとして扱われたりする）。
 */
export function ensureEventIds(ctx: Context): number {
  const needs = (e: CommunityEvent): boolean => e.id === '' && e.problems.length === 0;
  if (!ctx.store.events.all().some(needs)) return 0;
  return ctx.store.transaction(() => {
    let assigned = 0;
    for (const e of ctx.store.events.all()) {
      if (!needs(e)) continue;
      const stamp = ctx.stamp();
      e.id = ctx.store.nextEventId();
      e.formId = '';
      e.formUrl = '';
      e.formEditUrl = '';
      e.formPrefill = '';
      e.announcedAt = '';
      e.sentMarks = '';
      e.formPulledAt = '';
      e.formClosed = false;
      e.createdAt = stamp;
      e.updatedAt = stamp;
      ctx.store.events.save(e);
      assigned += 1;
    }
    return assigned;
  });
}

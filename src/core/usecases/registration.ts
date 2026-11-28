/**
 * 利用登録（紹介制）。
 *
 * 友だち追加 → 紹介コードの確認 →（設定により）名前の入力 → メンバー登録、の順に進む。
 * 紹介コードは「登録が完了した時点」で 1 回分消費するので、途中でやめても無駄にならない。
 */

import type { Context } from '../context';
import { describeError } from '../context';
import { AttemptLimiter } from '../session';
import { normalizeInviteCode } from '../store';
import { cleanSingleLine, normalizeCommand, toHalfWidth, truncate } from '../text';
import type { Invite, Member } from '../types';
import { textView } from '../view';
import type { View } from '../view';
import { upcomingEvents } from './eventQueries';
import { buildEventCard } from './events';
import { SYSTEM_ISSUER, checkInvite } from './invite';
import type { InviteCheck } from './invite';

/** 名前の最大文字数。 */
export const NAME_MAX = 30;
/** 紹介コードの確認に失敗できる回数と、受付を止める時間。 */
const MAX_CODE_FAILURES = 5;
const LOCK_MINUTES = 30;

function limiter(ctx: Context): AttemptLimiter {
  return new AttemptLimiter(ctx.ports.cache, 'fail:', MAX_CODE_FAILURES, LOCK_MINUTES * 60);
}

/** メンバーの状態に応じた定型の返事（承認待ち・停止中など）。 */
export function replyByStatus(ctx: Context, member: Member, replyToken: string | undefined): void {
  const { msg } = ctx;
  if (member.status === 'pending') ctx.reply(replyToken, [textView(msg.t('register.stillPending'))], []);
  else if (member.status === 'suspended') ctx.reply(replyToken, [textView(msg.t('member.suspended'))], []);
  else ctx.reply(replyToken, [textView(msg.t('welcome.back', { name: member.name }))], ctx.memberMenu(member));
}

/** ブロック解除などで戻ってきたメンバーを「有効」に戻す。 */
export function reactivate(ctx: Context, lineUserId: string): Member | null {
  return ctx.store.transaction(() => {
    const m = ctx.store.memberByLineUserId(lineUserId);
    if (m && m.status === 'blocked') {
      m.status = 'active';
      m.updatedAt = ctx.stamp();
      ctx.store.members.save(m);
    }
    return m;
  });
}

/** 友だち追加（またはブロック解除）されたとき。 */
export function onFollow(ctx: Context, lineUserId: string, replyToken: string | undefined): void {
  let member = ctx.store.memberByLineUserId(lineUserId);
  if (member && member.status === 'blocked') member = reactivate(ctx, lineUserId);
  if (member) {
    replyByStatus(ctx, member, replyToken);
    return;
  }
  if (ctx.settings.registrationMode === 'invite') {
    ctx.reply(replyToken, [textView(ctx.msg.t('welcome.invite'))], []);
    return;
  }
  // オープン登録
  if (ctx.settings.askName) {
    ctx.sessions.set(lineUserId, { t: 'name', code: '' });
    ctx.reply(replyToken, [textView(ctx.msg.t('welcome.open')), textView(ctx.msg.t('register.askNameOpen'))], []);
    return;
  }
  completeRegistration(ctx, lineUserId, replyToken, '', '');
}

/** ブロックされたとき。配信対象から外すため状態を「ブロック中」にする。 */
export function onUnfollow(ctx: Context, lineUserId: string): void {
  ctx.sessions.clear(lineUserId);
  const member = ctx.store.memberByLineUserId(lineUserId);
  if (!member || member.status !== 'active') return;
  ctx.store.transaction(() => {
    const m = ctx.store.memberByLineUserId(lineUserId);
    if (m && m.status === 'active') {
      m.status = 'blocked';
      m.updatedAt = ctx.stamp();
      ctx.store.members.save(m);
    }
  });
}

/**
 * 紹介コードらしい文字列か（英数字 4〜20 文字。区切りのハイフンや空白は入っていてもよい）。
 * 日本語入力で打たれやすい長音記号「ー」や全角のダッシュ類も、ハイフンとして扱う。
 */
export function looksLikeInviteCode(text: string): boolean {
  const code = normalizeInviteCode(text);
  if (code.length < 4 || code.length > 20) return false;
  const halfWidth = toHalfWidth(text).replace(/[\u2010-\u2015\u2212\u30fc\uff70]/g, '-').trim();
  return /^[A-Za-z0-9\s-]+$/.test(halfWidth);
}

function referrerOf(ctx: Context, invite: Invite | null): Member | null {
  if (!invite || invite.issuerId === SYSTEM_ISSUER || invite.issuerId === '') return null;
  return ctx.store.memberById(invite.issuerId);
}

function askName(ctx: Context, lineUserId: string, replyToken: string | undefined, code: string): void {
  ctx.sessions.set(lineUserId, { t: 'name', code });
  if (code === '') {
    ctx.reply(replyToken, [textView(ctx.msg.t('register.askNameOpen'))], []);
    return;
  }
  const referrer = referrerOf(ctx, ctx.store.inviteByCode(code));
  const referrerText = referrer ? ctx.msg.t('register.referrer', { name: referrer.name }) : '';
  ctx.reply(replyToken, [textView(ctx.msg.t('register.askName', { referrer: referrerText }))], []);
}

function codeProblemText(ctx: Context, check: InviteCheck): string {
  if (check === 'expired') return ctx.msg.t('register.codeExpired');
  if (check === 'usedUp') return ctx.msg.t('register.codeUsedUp');
  return ctx.msg.t('register.codeInvalid');
}

/** 未登録の人からメッセージが届いたとき（text が null なら文字以外）。 */
export function onNonMemberMessage(ctx: Context, lineUserId: string, replyToken: string | undefined, text: string | null): void {
  const { settings, msg } = ctx;
  const session = ctx.sessions.get(lineUserId);
  const prompt = (): View =>
    textView(settings.registrationMode === 'invite' ? msg.t('register.askCode') : msg.t('register.askNameOpen'));

  if (session && session.t === 'name') {
    if (text === null) {
      ctx.reply(replyToken, [textView(msg.t('textOnly'))], []);
      return;
    }
    if (settings.keywords.cancel.indexOf(normalizeCommand(text)) >= 0) {
      ctx.sessions.clear(lineUserId);
      ctx.reply(replyToken, [textView(msg.t('cancelled')), prompt()], []);
      return;
    }
    // 紹介コードをもう一度送ってしまった場合は、名前としては受け取らずに聞き直す
    if (looksLikeInviteCode(text)) {
      const again = normalizeInviteCode(text);
      if (again === session.code || ctx.store.inviteByCode(again) !== null) {
        askName(ctx, lineUserId, replyToken, session.code);
        return;
      }
    }
    const name = cleanSingleLine(text, NAME_MAX + 1);
    if (name === '' || name.length > NAME_MAX) {
      ctx.reply(replyToken, [textView(msg.t('register.nameInvalid', { max: NAME_MAX }))], []);
      return;
    }
    completeRegistration(ctx, lineUserId, replyToken, session.code, name);
    return;
  }

  if (text !== null) {
    // 紹介コードらしい文字列（英数字とハイフン・空白だけ）のときだけ、コードとして照合する
    const code = normalizeInviteCode(text);
    if (looksLikeInviteCode(text)) {
      const attempts = limiter(ctx);
      if (attempts.isLocked(lineUserId)) {
        ctx.reply(replyToken, [textView(msg.t('register.locked', { minutes: LOCK_MINUTES }))], []);
        return;
      }
      const check = checkInvite(ctx, ctx.store.inviteByCode(code));
      if (check === 'ok') {
        attempts.reset(lineUserId);
        if (settings.askName) askName(ctx, lineUserId, replyToken, code);
        else completeRegistration(ctx, lineUserId, replyToken, code, '');
        return;
      }
      if (settings.registrationMode === 'invite') {
        if (check === 'notFound' || check === 'revoked') attempts.fail(lineUserId);
        ctx.reply(replyToken, [textView(codeProblemText(ctx, check))], []);
        return;
      }
    }
  }

  if (settings.registrationMode === 'open') {
    if (settings.askName) askName(ctx, lineUserId, replyToken, '');
    else completeRegistration(ctx, lineUserId, replyToken, '', '');
    return;
  }
  ctx.reply(replyToken, [prompt()], []);
}

type RegistrationOutcome =
  | { kind: 'exists'; member: Member }
  | { kind: 'invalid'; check: InviteCheck }
  | { kind: 'ok'; member: Member };

/** メンバーとして登録する。name が空なら LINE の表示名を使う。 */
export function completeRegistration(
  ctx: Context,
  lineUserId: string,
  replyToken: string | undefined,
  code: string,
  name: string,
): void {
  const { settings, msg, store } = ctx;

  let displayName = '';
  try {
    const profile = ctx.line.getProfile(lineUserId);
    if (profile) displayName = cleanSingleLine(profile.displayName, 40);
  } catch (err) {
    ctx.log('WARN', 'register', lineUserId, 'プロフィールを取得できませんでした: ' + describeError(err));
  }
  const finalName = name !== '' ? name : truncate(displayName, NAME_MAX, '');
  if (finalName === '') {
    // 表示名を取得できなかったので、名前を入力してもらう
    askName(ctx, lineUserId, replyToken, code);
    return;
  }

  const outcome = store.transaction((): RegistrationOutcome => {
    const existing = store.memberByLineUserId(lineUserId);
    if (existing) return { kind: 'exists', member: existing };

    let invite: Invite | null = null;
    if (code !== '') {
      invite = store.inviteByCode(code);
      const check = checkInvite(ctx, invite);
      if (check !== 'ok') return { kind: 'invalid', check };
    } else if (settings.registrationMode === 'invite') {
      return { kind: 'invalid', check: 'notFound' };
    }

    const referrer = referrerOf(ctx, invite);
    const role = invite ? invite.grantsRole : 'member';
    const stamp = ctx.stamp();
    const member = store.members.insert({
      id: store.nextMemberId(),
      name: finalName,
      // 管理者登録コードで登録した人は、承認制でもすぐに有効にする
      status: settings.requireApproval && role !== 'admin' ? 'pending' : 'active',
      role,
      referrerId: referrer ? referrer.id : '',
      referrerName: referrer ? referrer.name : '',
      inviteCode: code,
      lineUserId,
      lineDisplayName: displayName,
      joinedAt: stamp,
      updatedAt: stamp,
      note: '',
    });
    if (invite) {
      invite.usedCount += 1;
      store.invites.save(invite);
    }
    return { kind: 'ok', member };
  });

  ctx.sessions.clear(lineUserId);

  if (outcome.kind === 'exists') {
    replyByStatus(ctx, outcome.member, replyToken);
    return;
  }
  if (outcome.kind === 'invalid') {
    ctx.reply(replyToken, [textView(codeProblemText(ctx, outcome.check))], []);
    return;
  }

  const member = outcome.member;
  ctx.log('INFO', 'register', member.id, member.name + '（紹介者: ' + (member.referrerName || 'なし') + '）');

  if (member.status === 'pending') {
    ctx.reply(replyToken, [textView(msg.t('register.pending', { name: member.name }))], []);
  } else {
    const views: View[] = [textView(msg.t('register.done', { name: member.name }))];
    const next = upcomingEvents(ctx)[0];
    if (next) views.push({ kind: 'card', card: buildEventCard(ctx, next, { headingKey: 'event.heading.next', member }) });
    ctx.reply(replyToken, views, ctx.memberMenu(member));
  }
  notifyAdminsOfJoin(ctx, member);
}

/** 新規登録を管理者へ知らせる（承認制のとき、または通知設定が有効なとき）。 */
function notifyAdminsOfJoin(ctx: Context, member: Member): void {
  const pending = member.status === 'pending';
  if (!pending && !ctx.settings.notifyAdminsOnJoin) return;
  const admins = ctx.store.admins().filter((a) => a.id !== member.id);
  if (admins.length === 0) return;
  const text = ctx.msg.t(pending ? 'admin.notifyJoinPending' : 'admin.notifyJoin', {
    name: member.name,
    referrer: member.referrerName || ctx.msg.t('word.none'),
  });
  const action = pending ? ctx.commandAction('adminPending', 'menu.adminPending') : null;
  try {
    ctx.line.multicast(
      admins.map((a) => a.lineUserId),
      ctx.render([textView(text)], action ? [action] : []),
    );
  } catch (err) {
    ctx.log('WARN', 'register', member.id, '管理者への通知に失敗しました: ' + describeError(err));
  }
}

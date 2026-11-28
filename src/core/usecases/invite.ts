/**
 * 紹介コードの発行と検証（紹介制の中核）。
 */

import type { Context } from '../context';
import { addDays, formatDateTimeJa } from '../datetime';
import { formatInviteCode } from '../store';
import type { Invite, Member, MemberRole } from '../types';
import { postbackAction, textView, uriAction } from '../view';
import type { Card } from '../view';

/** システムが発行したコード（管理者登録用）の発行者 ID。 */
export const SYSTEM_ISSUER = 'SYSTEM';

/** 見間違えやすい文字（0 O 1 I）を除いた 32 文字。1 文字あたり 5 ビット。 */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

/** 紹介コードを 1 つ作る（8 文字 = 40 ビットの乱数）。 */
export function generateInviteCode(ctx: Context, isTaken: (code: string) => boolean): string {
  for (let attempt = 0; attempt < 10; attempt++) {
    const hex = ctx.ports.random.hex(CODE_LENGTH);
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) {
      // 1 バイト（0〜255）を 32 で割った余りは偏りなく 0〜31 になる
      code += CODE_ALPHABET.charAt(parseInt(hex.slice(i * 2, i * 2 + 2), 16) % 32);
    }
    if (!isTaken(code)) return code;
  }
  throw new Error('紹介コードを生成できませんでした。');
}

export type InviteCheck = 'ok' | 'notFound' | 'revoked' | 'expired' | 'usedUp';

/** 紹介コードがいま使えるかを調べる。発行者が停止・退会している場合も使えない。 */
export function checkInvite(ctx: Context, invite: Invite | null): InviteCheck {
  if (invite === null) return 'notFound';
  if (invite.status !== 'active') return 'revoked';
  if (invite.expiresAt !== '' && ctx.nowMinute() > invite.expiresAt) return 'expired';
  if (invite.maxUses > 0 && invite.usedCount >= invite.maxUses) return 'usedUp';
  if (invite.issuerId !== SYSTEM_ISSUER && invite.issuerId !== '') {
    const issuer = ctx.store.memberById(invite.issuerId);
    if (!issuer || (issuer.status !== 'active' && issuer.status !== 'blocked')) return 'revoked';
  }
  return 'ok';
}

export interface NewInvite {
  issuer: Member | null;
  grantsRole: MemberRole;
  maxUses: number;
  expireDays: number;
  note: string;
}

/** 紹介コードを発行して保存する（トランザクションの中から呼ぶこと）。 */
export function createInvite(ctx: Context, input: NewInvite): Invite {
  const code = generateInviteCode(ctx, (c) => ctx.store.inviteByCode(c) !== null);
  return ctx.store.invites.insert({
    code,
    issuerId: input.issuer ? input.issuer.id : SYSTEM_ISSUER,
    issuerName: input.issuer ? input.issuer.name : 'システム',
    grantsRole: input.grantsRole,
    maxUses: input.maxUses,
    usedCount: 0,
    expiresAt: input.expireDays > 0 ? addDays(ctx.today, input.expireDays) + 'T23:59' : '',
    status: 'active',
    createdAt: ctx.stamp(),
    note: input.note,
  });
}

/** 管理者登録用のコード（1 回限り・7 日間有効）を発行する。初期セットアップとメニューから使う。 */
export function issueAdminInvite(ctx: Context): Invite {
  return ctx.store.transaction(() =>
    createInvite(ctx, { issuer: null, grantsRole: 'admin', maxUses: 1, expireDays: 7, note: '管理者登録用' }),
  );
}

/** 友だち追加用の URL（ベーシック ID が未設定なら空文字）。 */
export function addFriendUrl(ctx: Context): string {
  const id = ctx.settings.botBasicId;
  return id === '' ? '' : 'https://line.me/R/ti/p/' + encodeURIComponent(id);
}

function expiresText(ctx: Context, invite: Invite): string {
  return invite.expiresAt === '' ? ctx.msg.t('word.noExpiry') : formatDateTimeJa(invite.expiresAt, ctx.today);
}

/** 招待された人に転送するメッセージ本文。 */
export function inviteShareText(ctx: Context, invite: Invite): string {
  const url = addFriendUrl(ctx);
  const vars = { code: formatInviteCode(invite.code), expires: expiresText(ctx, invite), url };
  return ctx.msg.t(url === '' ? 'invite.shareTextNoUrl' : 'invite.shareText', vars);
}

type InviteOutcome = { kind: 'issued' | 'current' | 'limit'; invite: Invite };

/**
 * 「招待」: 自分の紹介コードを表示する。
 * 有効なコードがあればそれを再表示し、無ければ発行する（forceNew なら追加で発行する）。
 */
export function showInvite(ctx: Context, member: Member, replyToken: string | undefined, forceNew: boolean): void {
  const { settings, msg, store } = ctx;
  if (!settings.memberCanInvite && member.role !== 'admin') {
    ctx.reply(replyToken, [textView(msg.t('invite.notAllowed'))], ctx.memberMenu(member));
    return;
  }

  const outcome = store.transaction((): InviteOutcome => {
    const mine = store.invites.all().filter((i) => i.issuerId === member.id && checkInvite(ctx, i) === 'ok');
    const latest = mine[mine.length - 1];
    if (latest && !forceNew) return { kind: 'current', invite: latest };
    if (latest && settings.inviteMaxActive > 0 && mine.length >= settings.inviteMaxActive) {
      return { kind: 'limit', invite: latest };
    }
    const invite = createInvite(ctx, {
      issuer: member,
      grantsRole: 'member',
      maxUses: settings.inviteMaxUses,
      expireDays: settings.inviteExpireDays,
      note: '',
    });
    return { kind: 'issued', invite };
  });

  const invite = outcome.invite;
  const shareText = inviteShareText(ctx, invite);
  const card: Card = {
    tag: settings.communityName,
    heading: msg.t(outcome.kind === 'issued' ? 'invite.heading.issued' : 'invite.heading.current'),
    title: formatInviteCode(invite.code),
    rows: [
      { label: msg.t('label.expires'), value: expiresText(ctx, invite) },
      {
        label: msg.t('label.usesLeft'),
        value: invite.maxUses === 0 ? msg.t('word.unlimited') : msg.t('invite.usesLeft', { count: invite.maxUses - invite.usedCount }),
      },
    ],
    notes: [msg.t('invite.note')],
    buttons: [
      {
        style: 'primary',
        omitUrlInText: true,
        action: uriAction(msg.t('button.share'), 'https://line.me/R/share?text=' + encodeURIComponent(shareText)),
      },
      { style: 'link', action: postbackAction(msg.t('button.newCode'), { a: 'invnew' }, msg.t('button.newCode')) },
    ],
  };

  const views = [];
  if (outcome.kind === 'limit') views.push(textView(msg.t('invite.limit', { max: settings.inviteMaxActive })));
  views.push({ kind: 'card' as const, card });
  views.push(textView(shareText));
  ctx.reply(replyToken, views, ctx.memberMenu(member));
  if (outcome.kind === 'issued') ctx.log('INFO', 'invite', member.id, '紹介コードを発行: ' + invite.code);
}

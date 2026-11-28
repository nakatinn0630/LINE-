/**
 * Google フォーム出力のための組み立て（フォームの構成・回答の値・事前入力 URL・会員キー）。
 * 実際のフォーム操作は FormGateway ポート（Apps Script では FormApp）が行う。
 */

import { formatEventWhen } from './datetime';
import type { Messages } from './messages';
import type { Crypto, FormItemSpec, FormSpec } from './ports';
import type { Settings } from './settings';
import type { CommunityEvent, Member } from './types';

/** 会員キー（会員ID + 署名）。フォームで回答した人を照合するために事前入力する。 */
export function signMemberKey(crypto: Crypto, secret: string, eventId: string, memberId: string): string {
  return memberId + '-' + crypto.hmacSha256Hex(secret, eventId + '|' + memberId).slice(0, 12);
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 会員キーを検証し、正しければ会員ID を返す（書き換えられていれば null）。 */
export function verifyMemberKey(crypto: Crypto, secret: string, eventId: string, key: string): string | null {
  const trimmed = key.trim();
  const at = trimmed.lastIndexOf('-');
  if (at <= 0) return null;
  const memberId = trimmed.slice(0, at);
  return safeEqual(signMemberKey(crypto, secret, eventId, memberId), trimmed) ? memberId : null;
}

/** フォームの構成。event が null のときは共通フォーム（全開催回で 1 つ）。 */
export function buildFormSpec(settings: Settings, msg: Messages, event: CommunityEvent | null, today: string): FormSpec {
  const titles = settings.formTitles;
  const items: FormItemSpec[] = [];
  if (event === null) items.push({ key: 'event', title: titles.event, type: 'text' });
  items.push({ key: 'name', title: titles.name, type: 'text' });
  items.push({ key: 'status', title: titles.status, type: 'choice', choices: settings.choices.slice() });
  items.push({ key: 'comment', title: titles.comment, type: 'paragraph' });
  if (titles.referrer !== '') items.push({ key: 'referrer', title: titles.referrer, type: 'text' });
  items.push({ key: 'memberKey', title: titles.memberKey, type: 'text', helpText: msg.t('form.memberKeyHelp') });

  if (event === null) {
    return {
      title: msg.t('form.titleCommon'),
      description: msg.t('form.descriptionCommon'),
      confirmationMessage: msg.t('form.confirmation'),
      items,
    };
  }
  const description = msg
    .t('form.description', {
      title: event.title,
      when: formatEventWhen(event.date, event.startTime, event.endTime, today),
      place: event.place,
      detail: event.detail,
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return {
    title: msg.t('form.title', { title: event.title, date: event.date }),
    description,
    confirmationMessage: msg.t('form.confirmation'),
    items,
  };
}

export interface FormValueInput {
  event: CommunityEvent;
  member: Member;
  choice: string;
  comment: string;
  memberKey: string;
}

/** 項目の内部名 → 回答の値。 */
export function formValuesByKey(msg: Messages, input: FormValueInput): Record<string, string> {
  return {
    event: msg.t('form.eventValue', { date: input.event.date, title: input.event.title, id: input.event.id }),
    name: input.member.name,
    status: input.choice,
    comment: input.comment,
    referrer: input.member.referrerName,
    memberKey: input.memberKey,
  };
}

/** 項目の内部名 → 値 を、設問タイトル → 値 に変換する（値が空の項目は含めない）。 */
export function toTitleValues(spec: FormSpec, byKey: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const item of spec.items) {
    const value = byKey[item.key];
    if (value !== undefined && value !== '') out[item.title] = value;
  }
  return out;
}

/** 設問タイトル → 値 を、項目の内部名 → 値 に変換する（フォームから取り込んだ回答用）。 */
export function toKeyValues(spec: FormSpec, byTitle: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const item of spec.items) {
    const value = byTitle[item.title];
    if (value !== undefined) out[item.key] = value;
  }
  return out;
}

/** 事前入力 URL のテンプレートの {key} を、URL エンコードした値に置き換える。 */
export function renderPrefillUrl(template: string, byKey: Record<string, string>): string {
  return template.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (_whole, key: string) => {
    const value = byKey[key];
    return value === undefined ? '' : encodeURIComponent(value);
  });
}

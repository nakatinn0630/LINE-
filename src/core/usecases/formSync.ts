/**
 * Google フォームとの連携。
 *
 * 「出欠」シートが正であり、Google フォームはその出力先（写し）として扱う。
 *  - 自動送信（auto_submit）: LINE で受けた回答を、システムがフォームへ回答として送信する。
 *    送信に失敗しても回答自体はシートに残り、「未連携」のまま定期実行で再送される。
 *  - フォームで回答（prefill_link）: メンバーが事前入力済みのフォームから回答し、
 *    システムがフォームの回答を取り込んで「出欠」シートへ反映する。
 */

import type { Context } from '../context';
import { describeError } from '../context';
import { addDays, toMinute, toSheetTimestamp } from '../datetime';
import { buildFormSpec, formValuesByKey, signMemberKey, toKeyValues, toTitleValues, verifyMemberKey } from '../forms';
import type { FormSpec } from '../ports';
import { FLAG_FORM_SYNC, markOnce } from '../session';
import { cleanMultiline, truncate } from '../text';
import type { Attendance, CommunityEvent } from '../types';
import { answerLimit, answerWindow, eventEnd, isListed, upcomingEvents } from './eventQueries';

/** コメントの最大文字数。 */
export const COMMENT_MAX = 200;
/** フォーム送信の最大試行回数（超えたら「エラー」のまま止め、管理者の対応を待つ）。 */
const MAX_SYNC_ATTEMPTS = 5;

/** イベントに対応するフォームの構成（共通フォームのときはイベントによらず同じ）。 */
function specFor(ctx: Context, e: CommunityEvent): FormSpec {
  return buildFormSpec(ctx.settings, ctx.msg, ctx.settings.formStrategy === 'single' ? null : e, ctx.today);
}

/**
 * イベントごとにフォームを分ける方式なのに、上の行のイベントと同じフォーム ID が入っているか。
 * 行をコピーして作ったイベントで起きる。そのまま使うと、別の開催回のフォームへ回答が混ざってしまう。
 */
function formBelongsToEarlierRow(ctx: Context, e: CommunityEvent): boolean {
  if (ctx.settings.formStrategy !== 'per_event' || e.formId === '') return false;
  for (const other of ctx.store.events.all()) {
    if (other.id === e.id) return false;
    if (other.formId === e.formId) return true;
  }
  return false;
}

/** フォームの準備（作成・事前入力 URL の取得）がまだ必要か。 */
export function needsForm(ctx: Context, e: CommunityEvent): boolean {
  if (ctx.settings.formMode === 'off') return false;
  if (e.formId === '' || formBelongsToEarlierRow(ctx, e)) return true;
  return ctx.settings.formMode === 'prefill_link' && e.formPrefill === '';
}

/** 定期実行に「フォーム関連の処理が残っている」ことを知らせる。 */
export function requestFormSync(ctx: Context): void {
  ctx.ports.cache.put(FLAG_FORM_SYNC, '1', 21600);
}

/**
 * イベントのフォームを用意する（無ければ作成し、イベントの行に ID と URL を記録する）。
 * 同時に 2 つ作ってしまわないよう、作成は排他ロックの中で行う。失敗したら例外を投げる。
 */
export function ensureEventForm(ctx: Context, eventId: string): CommunityEvent | null {
  const current = ctx.store.eventById(eventId);
  if (!current) return null;
  if (!needsForm(ctx, current)) return current;

  return ctx.store.transaction(() => {
    const e = ctx.store.eventById(eventId);
    if (!e) return null;
    if (!needsForm(ctx, e)) return e;

    const single = ctx.settings.formStrategy === 'single';
    let existingFormId = formBelongsToEarlierRow(ctx, e) ? '' : e.formId;
    if (single) {
      // 共通フォームの ID は、ロックを取ったあとの最新の設定から読む
      // （待っている間に別の実行が作成していた場合に、もう 1 つ作ってしまわないため）
      existingFormId = (ctx.store.readSettingsFresh().FORM_ID ?? '').trim();
      ctx.settings.formId = existingFormId;
    }
    const info = ctx.ports.forms.ensureForm(specFor(ctx, e), existingFormId);
    if (single && ctx.settings.formId !== info.formId) {
      ctx.store.writeSetting('FORM_ID', info.formId);
      ctx.settings.formId = info.formId;
    }
    e.formId = info.formId;
    e.formUrl = info.publishedUrl;
    e.formEditUrl = info.editUrl;
    e.formPrefill = info.prefillTemplate;
    e.updatedAt = ctx.stamp();
    ctx.store.events.save(e);
    ctx.log('INFO', 'form', e.id, 'フォームを用意しました: ' + info.editUrl);
    if (ctx.settings.formMode === 'prefill_link' && info.prefillTemplate === '') {
      ctx.log('ERROR', 'form', e.id, '事前入力 URL を作成できませんでした。フォームの設問タイトルが「設定」シートの FORM_Q_* と一致しているか確認してください。');
    }
    return e;
  });
}

/** これから開催されるイベントのうち、フォームが未準備のものを用意する。 */
export function ensureUpcomingForms(ctx: Context, limit: number): number {
  if (ctx.settings.formMode === 'off') return 0;
  let created = 0;
  for (const e of upcomingEvents(ctx).slice(0, limit)) {
    if (!needsForm(ctx, e)) continue;
    try {
      ensureEventForm(ctx, e.id);
      created += 1;
    } catch (err) {
      ctx.log('ERROR', 'form', e.id, 'フォームの用意に失敗しました: ' + describeError(err));
    }
  }
  return created;
}

function attemptNote(previous: string, message: string): string {
  const m = /^試行(\d+)回/.exec(previous);
  const attempts = (m ? Number(m[1]) : 0) + 1;
  return '試行' + attempts + '回: ' + truncate(message, 300);
}

function attemptsOf(note: string): number {
  const m = /^試行(\d+)回/.exec(note);
  return m ? Number(m[1]) : 0;
}

/** 送信に失敗したことを記録する（その間に回答が変わっていたら何もしない）。 */
function markSyncError(ctx: Context, eventId: string, memberId: string, rev: number, message: string): void {
  ctx.store.transaction(() => {
    const row = ctx.store.attendanceOf(eventId, memberId);
    if (!row || row.rev !== rev) return;
    row.formSync = 'error';
    row.formSyncNote = attemptNote(row.formSyncNote, message);
    ctx.store.attendance.save(row);
  });
  ctx.log('ERROR', 'form', memberId, 'フォームへの送信に失敗しました（' + eventId + '）: ' + message);
}

/** フォームの回答を 1 件取り消す（失敗しても処理は続ける）。 */
function discardResponse(ctx: Context, formId: string, responseId: string, who: string, why: string): void {
  try {
    ctx.ports.forms.deleteResponse(formId, responseId);
  } catch (err) {
    ctx.log('WARN', 'form', who, why + 'の削除に失敗しました（フォームに残っています）: ' + describeError(err));
  }
}

/**
 * その回答 ID を、別の行（別のメンバーや別のイベントの回答）も指しているか。
 * 「出欠」シートの行をコピーして別の人の回答を書き込むと、回答 ID も一緒にコピーされる。
 * その ID を「この行の古い回答」として消すと、コピー元の人の回答を消してしまう。
 */
function responseUsedByAnotherRow(ctx: Context, responseId: string, eventId: string, memberId: string): boolean {
  return ctx.store.attendance.all().some((a) => a.formResponseId === responseId && !(a.eventId === eventId && a.memberId === memberId));
}

/**
 * 1 件の回答を Google フォームへ送信する。成功したら true。例外は投げない。
 *
 * 流れ: (1) 現在の回答内容でフォームへ送信 → (2) ロックを取り、送信中に状況が変わっていないか確認
 *       → (3) 変わっていなければ回答 ID を記録し、古い回答を削除。変わっていたら今送った回答を取り消す。
 * フォームへの送信（数秒かかる）をロックの外で行うので、他の人の回答処理を待たせない。
 *
 * (2) で確認するのは次の 2 点。
 *   - 版番号が同じか … 送信中に本人が回答を変えていないか
 *   - まだ未連携で、回答 ID も送信前と同じか … 別の実行が同じ回答を先に送信し終えていないか
 *     （定期実行が重なったときに、同じ回答がフォームに 2 件入るのを防ぐ）
 */
export function pushAttendance(ctx: Context, eventId: string, memberId: string): boolean {
  try {
    return pushAttendanceUnsafe(ctx, eventId, memberId);
  } catch (err) {
    ctx.log('WARN', 'form', memberId, 'フォームへの送信を完了できませんでした（次の定期実行でやり直します）: ' + describeError(err));
    return false;
  }
}

function pushAttendanceUnsafe(ctx: Context, eventId: string, memberId: string): boolean {
  if (ctx.settings.formMode !== 'auto_submit') return false;
  const row = ctx.store.attendanceOf(eventId, memberId);
  if (!row || (row.formSync !== 'pending' && row.formSync !== 'error')) return false;
  const rev = row.rev;
  const previousResponseId = row.formResponseId;
  const member = ctx.store.memberById(memberId);
  if (!member) {
    markSyncError(ctx, eventId, memberId, rev, '会員が見つかりません。');
    return false;
  }

  let e: CommunityEvent | null;
  try {
    e = ensureEventForm(ctx, eventId);
  } catch (err) {
    markSyncError(ctx, eventId, memberId, rev, 'フォームを用意できません: ' + describeError(err));
    return false;
  }
  if (!e || e.formId === '') {
    markSyncError(ctx, eventId, memberId, rev, 'イベントが見つかりません。');
    return false;
  }

  const spec = specFor(ctx, e);
  const memberKey = signMemberKey(ctx.ports.crypto, ctx.ports.secrets.memberKeySecret, e.id, member.id);
  const values = toTitleValues(spec, formValuesByKey(ctx.msg, { event: e, member, choice: row.choice, comment: row.comment, memberKey }));
  const formId = e.formId;

  let responseId: string;
  try {
    responseId = ctx.ports.forms.submitResponse(formId, values);
  } catch (first) {
    // 選択肢の変更や設問の削除が原因のことがあるので、フォームを修復して 1 回だけ再試行する
    try {
      ctx.ports.forms.ensureForm(spec, formId);
      responseId = ctx.ports.forms.submitResponse(formId, values);
    } catch (second) {
      markSyncError(ctx, eventId, memberId, rev, describeError(second) + '（初回: ' + describeError(first) + '）');
      return false;
    }
  }

  let committed: boolean;
  let deletePrevious = false;
  try {
    committed = ctx.store.transaction(() => {
      const fresh = ctx.store.attendanceOf(eventId, memberId);
      if (!fresh || fresh.rev !== rev) return false;
      if (fresh.formSync === 'synced' || fresh.formResponseId !== previousResponseId) return false;
      fresh.formResponseId = responseId;
      fresh.formSync = 'synced';
      fresh.formSyncNote = '';
      ctx.store.attendance.save(fresh);
      deletePrevious =
        ctx.settings.formReplacePrevious &&
        previousResponseId !== '' &&
        previousResponseId !== responseId &&
        !responseUsedByAnotherRow(ctx, previousResponseId, eventId, memberId);
      return true;
    });
  } catch (err) {
    // 記録できなかった（混雑でロックを取れない、など）。送信した回答が宙に浮かないよう取り消す
    discardResponse(ctx, formId, responseId, memberId, '記録できなかった回答');
    throw err;
  }

  if (!committed) {
    // 送信中に回答が変更された、または別の実行が先に送信を終えた。今送った分は不要なので取り消す
    discardResponse(ctx, formId, responseId, memberId, '重複した回答');
    return false;
  }
  if (deletePrevious) discardResponse(ctx, formId, previousResponseId, memberId, '変更前の回答');
  return true;
}

/** 回答を受け付けた直後に呼ぶ。設定に応じて即時に送信するか、定期実行に任せる。 */
export function afterAnswer(ctx: Context, eventId: string, memberId: string): void {
  if (ctx.settings.formMode !== 'auto_submit') return;
  if (ctx.settings.formSyncInline && pushAttendance(ctx, eventId, memberId)) return;
  requestFormSync(ctx);
}

export interface FlushResult {
  synced: number;
  failed: number;
  /** 時間切れなどで次回に持ち越した件数。 */
  remaining: number;
}

/** 「未連携」「エラー」の回答をフォームへ送信する。maxElapsedMs を超えたら残りは次回に回す。 */
export function flushPending(ctx: Context, maxElapsedMs: number): FlushResult {
  const result: FlushResult = { synced: 0, failed: 0, remaining: 0 };
  if (ctx.settings.formMode !== 'auto_submit') return result;

  ctx.store.invalidate();
  const targets: Attendance[] = ctx.store.attendance
    .all()
    .filter((a) => a.formSync === 'pending' || (a.formSync === 'error' && attemptsOf(a.formSyncNote) < MAX_SYNC_ATTEMPTS));

  for (let i = 0; i < targets.length; i++) {
    if (ctx.elapsedMs() > maxElapsedMs) {
      result.remaining = targets.length - i;
      break;
    }
    const a = targets[i] as Attendance;
    if (pushAttendance(ctx, a.eventId, a.memberId)) result.synced += 1;
    else result.failed += 1;
  }
  return result;
}

/**
 * フォームに届いた回答を取り込み、「出欠」シートへ反映する（フォームで回答する方式）。
 * 取り込んだ件数を返す。会員キーの署名が合わない回答（書き換えられたもの・別イベントのもの）は無視する。
 */
export function pullFormResponses(ctx: Context, eventId: string): number {
  if (ctx.settings.formMode !== 'prefill_link') return 0;
  const current = ctx.store.eventById(eventId);
  if (!current || current.formId === '') return 0;

  const since = Number(current.formPulledAt) || 0;
  let records;
  try {
    records = ctx.ports.forms.listResponses(current.formId, since);
  } catch (err) {
    ctx.log('ERROR', 'form', eventId, 'フォームの回答を取得できませんでした: ' + describeError(err));
    return 0;
  }
  if (records.length === 0) return 0;

  const formId = current.formId;
  const spec = specFor(ctx, current);
  const superseded: string[] = [];
  const ignored: string[] = [];
  const refused: string[] = [];

  const applied = ctx.store.transaction(() => {
    const e = ctx.store.eventById(eventId);
    if (!e) return 0;
    let count = 0;
    let latest = Number(e.formPulledAt) || 0;

    for (const record of records) {
      latest = Math.max(latest, record.timestampMs);
      const byKey = toKeyValues(spec, record.values);
      const memberId = verifyMemberKey(ctx.ports.crypto, ctx.ports.secrets.memberKeySecret, e.id, byKey.memberKey ?? '');
      if (memberId === null) continue;
      const member = ctx.store.memberById(memberId);
      if (!member || member.status === 'suspended' || member.status === 'pending') continue;
      const choice = (byKey.status ?? '').trim();
      // 同じ回答を何度も記録しないよう、受け付けなかった回答は 1 回だけログに残す
      const logOnce = markOnce(ctx.ports.cache, 'fr:' + record.id, 21600);
      if (ctx.settings.choices.indexOf(choice) < 0) {
        if (logOnce) ignored.push(member.id + ':「' + truncate(choice, 30) + '」');
        continue;
      }
      const comment = cleanMultiline(byKey.comment ?? '', COMMENT_MAX);
      const local = ctx.ports.clock.toLocal(record.timestampMs, ctx.settings.timeZone);
      const stamp = toSheetTimestamp(local);

      const existing = ctx.store.attendanceOf(e.id, member.id);
      if (existing && existing.formResponseId === record.id) continue;

      // LINE で回答するときと同じ条件を、フォームに送信された時刻で確かめる。
      // 以前に配ったリンクは期限後も開けるため、ここで判定しないと期限や変更禁止をすり抜けてしまう
      let refusal = '';
      if (!isListed(e) || e.status !== 'published') refusal = '受付していない開催予定';
      else if (toMinute(local) > answerLimit(e)) refusal = '回答期限後';
      else if (existing && !ctx.settings.allowChange) refusal = '回答の変更は不可';
      if (refusal !== '') {
        if (logOnce) refused.push(member.id + '「' + choice + '」' + stamp + '（' + refusal + '）');
        continue;
      }

      if (existing) {
        if (existing.updatedAt > stamp) continue;
        if (
          existing.formResponseId !== '' &&
          ctx.settings.formReplacePrevious &&
          !responseUsedByAnotherRow(ctx, existing.formResponseId, e.id, member.id)
        ) {
          superseded.push(existing.formResponseId);
        }
        existing.eventTitle = e.title;
        existing.memberName = member.name;
        existing.choice = choice;
        existing.comment = comment;
        existing.updatedAt = stamp;
        existing.source = 'form';
        existing.rev += 1;
        existing.formResponseId = record.id;
        existing.formSync = 'synced';
        existing.formSyncNote = '';
        ctx.store.attendance.save(existing);
      } else {
        ctx.store.attendance.insert({
          eventId: e.id,
          eventTitle: e.title,
          memberId: member.id,
          memberName: member.name,
          choice,
          comment,
          answeredAt: stamp,
          updatedAt: stamp,
          source: 'form',
          rev: 1,
          formResponseId: record.id,
          formSync: 'synced',
          formSyncNote: '',
        });
      }
      count += 1;
    }

    e.formPulledAt = String(latest);
    ctx.store.events.save(e);
    return count;
  });

  if (ignored.length > 0) {
    ctx.log('WARN', 'form', eventId, '選択肢にない回答を無視しました: ' + ignored.join(' '));
  }
  if (refused.length > 0) {
    ctx.log('WARN', 'form', eventId, 'フォームに届いた回答を受け付けませんでした（フォームには残っています）: ' + refused.join(' / '));
  }
  for (const responseId of superseded) discardResponse(ctx, formId, responseId, eventId, '変更前の回答');
  return applied;
}

/**
 * フォームで回答する方式のとき、受付が終わったイベントのフォームを締め切り、
 * 期限が延長されたイベントのフォームは受付を再開する（イベントごとのフォームのみ）。
 */
export function maintainFormAcceptance(ctx: Context): number {
  if (ctx.settings.formMode !== 'prefill_link' || ctx.settings.formStrategy !== 'per_event') return 0;
  // 終了から 30 日以上たったイベントは対象外（過去分をさかのぼって処理しない）
  const oldest = addDays(ctx.today, -30) + 'T00:00';
  let changed = 0;
  for (const current of ctx.store.events.all()) {
    if (current.id === '' || current.problems.length > 0 || current.formId === '') continue;
    if (eventEnd(current) < oldest) continue;
    const open = isListed(current) && answerWindow(ctx, current) === 'open';
    // 受付中なのに締切済み、または受付終了なのに未締切のときだけ切り替える
    if (open !== current.formClosed) continue;
    try {
      ctx.ports.forms.setAccepting(current.formId, open);
      ctx.store.transaction(() => {
        const e = ctx.store.eventById(current.id);
        if (!e) return;
        e.formClosed = !open;
        ctx.store.events.save(e);
      });
      changed += 1;
    } catch (err) {
      ctx.log('ERROR', 'form', current.id, 'フォームの受付状態を変更できませんでした: ' + describeError(err));
    }
  }
  return changed;
}

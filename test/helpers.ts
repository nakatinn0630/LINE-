/**
 * テスト用の補助関数。
 */

import { LineDriver } from '../src/node/driver';
import { createMemoryWorld } from '../src/node/memory';

export const ADMIN = 'Uadmin0000000000000000000000000001';
export const ALICE = 'Ualice0000000000000000000000000002';
export const BOB = 'Ubob000000000000000000000000000003';
export const CAROL = 'Ucarol0000000000000000000000000004';

/** このテストで作ったドライバ（テストの最後に、LINE の上限違反が無かったことをまとめて検査する）。 */
export const drivers: LineDriver[] = [];

/** 既定の開始時刻（2026-11-28 土曜 10:00 JST）で世界を作る。 */
export function newDriver(startLocal = '2026-11-28T10:00:00'): LineDriver {
  const d = new LineDriver(createMemoryWorld(startLocal));
  d.world.tables.setSetting('LINE_BOT_BASIC_ID', '@123abcde');
  drivers.push(d);
  return d;
}

/** 管理者・メンバー（花子・次郎）・12 月定例会がそろった状態を作る。 */
export function community(): LineDriver {
  const d = newDriver();
  bootstrapAdmin(d);
  addDecemberMeeting(d);
  join(d, ALICE, '山田 花子');
  join(d, BOB, '佐藤 次郎');
  return d;
}

/** 文字列から紹介コード（XXXX-XXXX）を取り出す。 */
export function codeIn(text: string): string {
  const m = /[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}/.exec(text);
  if (!m) throw new Error('紹介コードが見つかりません: ' + text);
  return m[0];
}

/** 管理者登録コードで最初の管理者を登録する。 */
export function bootstrapAdmin(d: LineDriver, userId = ADMIN, name = '管理 太郎'): void {
  const { display } = d.app.issueAdminInvite();
  d.follow(userId, name + '（LINE）');
  d.say(userId, display);
  d.say(userId, name);
}

/** inviter が発行した紹介コードで、新しいメンバーを登録する。 */
export function join(d: LineDriver, userId: string, name: string, inviter = ADMIN): string {
  const code = codeIn(d.say(inviter, '招待'));
  // 1 回限りのコードを使い切るので、次の招待では新しいコードが発行される
  d.follow(userId, name + '（LINE）');
  d.say(userId, code);
  return d.say(userId, name);
}

export interface EventInput {
  title: string;
  date: string;
  start?: string;
  end?: string;
  place?: string;
  detail?: string;
  capacity?: string;
  deadline?: string;
  status?: string;
  id?: string;
}

/** 「イベント」シートに行を追加する（管理者がシートに入力した想定）。 */
export function addEvent(d: LineDriver, e: EventInput): void {
  d.world.tables.addRow('events', {
    イベントID: e.id ?? '',
    タイトル: e.title,
    開催日: e.date,
    開始時刻: e.start ?? '',
    終了時刻: e.end ?? '',
    場所: e.place ?? '',
    詳細: e.detail ?? '',
    定員: e.capacity ?? '',
    回答期限: e.deadline ?? '',
    状態: e.status ?? '',
  });
}

/** 12 月定例会（2026-12-10 木 19:00〜21:00）を追加する。 */
export function addDecemberMeeting(d: LineDriver, extra: Partial<EventInput> = {}): void {
  addEvent(d, { title: '12月定例会', date: '2026-12-10', start: '19:00', end: '21:00', place: '渋谷カンファレンスルーム', ...extra });
}

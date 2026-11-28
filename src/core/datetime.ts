/**
 * 日付・時刻ユーティリティ（プラットフォーム非依存）。
 *
 * このシステムでは日時を「コミュニティのタイムゾーンでの壁時計の文字列」で扱う。
 *   日付      : "YYYY-MM-DD"
 *   時刻      : "HH:mm"
 *   ローカル日時: "YYYY-MM-DDTHH:mm"（秒つきの場合は "YYYY-MM-DDTHH:mm:ss"）
 * 同じ書式どうしなら文字列比較がそのまま時系列比較になるので、
 * タイムゾーン計算は「現在時刻をローカル文字列にする」1 か所（Clock ポート）に閉じ込められる。
 */

import { toHalfWidth } from './text';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

function pad4(n: number): string {
  return ('0000' + n).slice(-4);
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (y < 1900 || y > 2999 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** "2026-12-10" / "2026/12/10" / "2026年12月10日" / "2026-12-10 00:00:00" を "YYYY-MM-DD" にする。 */
export function parseDate(input: string): string | null {
  const s = toHalfWidth(String(input)).trim();
  const m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?(?=$|[\sT(（])/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!isValidYmd(y, mo, d)) return null;
  return pad4(y) + '-' + pad2(mo) + '-' + pad2(d);
}

/** "19:00" / "19:00:00" / "19時" / "19時30分" / "19時半" / "1899-12-30 19:00:00" を "HH:mm" にする。 */
export function parseTime(input: string): string | null {
  let s = toHalfWidth(String(input)).trim();
  // 「午後 7:00」「PM 7:30」「7:30pm」のような 12 時間表記
  let meridiem: 'am' | 'pm' | null = null;
  if (/午後|(^|[^a-z])p\.?m\.?(?![a-z])/i.test(s)) meridiem = 'pm';
  else if (/午前|(^|[^a-z])a\.?m\.?(?![a-z])/i.test(s)) meridiem = 'am';
  if (meridiem !== null) {
    s = s
      .replace(/午後|午前/g, ' ')
      .replace(/(^|[^a-z])[ap]\.?m\.?(?![a-z])/gi, '$1 ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  let h: number;
  let mi: number;
  const colon = /(?:^|[\sT])(\d{1,2}):(\d{2})(?::\d{2})?(?=$|\s)/.exec(s);
  if (colon) {
    h = Number(colon[1]);
    mi = Number(colon[2]);
  } else {
    const kanji = /(?:^|\s)(\d{1,2})時(?:(\d{1,2})分?|(半))?(?=$|\s)/.exec(s);
    if (!kanji) return null;
    h = Number(kanji[1]);
    mi = kanji[3] ? 30 : kanji[2] ? Number(kanji[2]) : 0;
  }
  if (meridiem !== null) {
    if (h < 1 || h > 12) return null;
    if (meridiem === 'pm' && h < 12) h += 12;
    if (meridiem === 'am' && h === 12) h = 0;
  }
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
  return pad2(h) + ':' + pad2(mi);
}

const DATE_HEAD = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/;

/**
 * 日付と時刻を分けて読み取る。時刻が書かれていなければ time は空文字。
 * 日付を読めない、または時刻らしきものがあるのに読めない場合は null。
 */
export function splitDateTime(input: string): { date: string; time: string } | null {
  const s = toHalfWidth(String(input)).trim();
  const date = parseDate(s);
  if (!date) return null;
  const rest = s
    .replace(DATE_HEAD, '')
    .replace(/^T/i, ' ')
    .trim()
    .replace(/^[(（][^)）]*[)）]\s*/, '');
  if (rest === '') return { date, time: '' };
  const time = parseTime(rest);
  if (!time) return null;
  return { date, time };
}

/**
 * 日時を "YYYY-MM-DDTHH:mm" にする。時刻が無い場合は defaultTime を補う。
 * 例: "2026-12-07" → "2026-12-07T23:59"（defaultTime が "23:59" のとき）
 */
export function parseDateTime(input: string, defaultTime: string): string | null {
  const parts = splitDateTime(input);
  if (!parts) return null;
  return parts.date + 'T' + (parts.time === '' ? defaultTime : parts.time);
}

/**
 * 年を省いた "12/10 19:00" "12月10日 19時" を読み取る。年は「今日以降で最も近い日付」になるよう補う。
 */
export function splitMonthDayTime(input: string, today: string): { date: string; time: string } | null {
  const s = toHalfWidth(String(input)).trim();
  const m = /^(\d{1,2})\s*[/月]\s*(\d{1,2})\s*日?(?=$|[\s(（])/.exec(s);
  if (!m) return null;
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1]) {
    const candidate = splitDateTime(y + '-' + m[1] + '-' + m[2] + ' ' + s.slice(m[0].length));
    if (candidate && candidate.date >= today) return candidate;
  }
  return null;
}

function toUtcMs(date: string): number {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  return Date.UTC(y, m - 1, d);
}

/** 日付に n 日を足す。 */
export function addDays(date: string, n: number): string {
  const t = new Date(toUtcMs(date) + n * 86400000);
  return pad4(t.getUTCFullYear()) + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
}

/** from から to までの日数（to が未来なら正）。 */
export function diffDays(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / 86400000);
}

/** 曜日（日〜土）。 */
export function weekdayJa(date: string): string {
  return WEEKDAYS[new Date(toUtcMs(date)).getUTCDay()] ?? '';
}

/** "12/10(木)"。基準日と年が違うときは "2027/1/15(金)" のように年を付ける。 */
export function formatDateJa(date: string, today: string): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  const head = date.slice(0, 4) === today.slice(0, 4) ? '' : y + '/';
  return head + m + '/' + d + '(' + weekdayJa(date) + ')';
}

/** ローカル日時を "12/7(月) 23:59" にする。 */
export function formatDateTimeJa(local: string, today: string): string {
  return formatDateJa(local.slice(0, 10), today) + ' ' + local.slice(11, 16);
}

/** ローカル日時（秒つきでも可）を分単位 "YYYY-MM-DDTHH:mm" にそろえる。 */
export function toMinute(local: string): string {
  return local.slice(0, 10) + 'T' + local.slice(11, 16);
}

/** シート保存用の表記 "YYYY-MM-DD HH:mm:ss"。 */
export function toSheetTimestamp(local: string): string {
  const s = local.length >= 19 ? local.slice(0, 19) : toMinute(local) + ':00';
  return s.replace('T', ' ');
}

/** ローカル日時に分を足す（タイムゾーンをまたがない単純な壁時計の加算）。 */
export function addMinutes(local: string, minutes: number): string {
  const base = toUtcMs(local.slice(0, 10)) + (Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16))) * 60000;
  const t = new Date(base + minutes * 60000);
  return (
    pad4(t.getUTCFullYear()) + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate()) +
    'T' + pad2(t.getUTCHours()) + ':' + pad2(t.getUTCMinutes())
  );
}

/** 開催日時の表示。例: "12/10(木) 19:00〜21:00" / "12/10(木) 19:00〜" / "12/10(木)" */
export function formatEventWhen(date: string, startTime: string, endTime: string, today: string): string {
  let out = formatDateJa(date, today);
  if (startTime !== '') out += ' ' + startTime + '〜' + endTime;
  else if (endTime !== '') out += ' 〜' + endTime;
  return out;
}

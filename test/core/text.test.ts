import { describe, expect, it } from 'vitest';

import {
  addDays,
  addMinutes,
  diffDays,
  formatDateJa,
  formatDateTimeJa,
  formatEventWhen,
  parseDate,
  parseDateTime,
  parseTime,
  splitDateTime,
  splitMonthDayTime,
  toSheetTimestamp,
  weekdayJa,
} from '../../src/core/datetime';
import {
  cleanMultiline,
  cleanSingleLine,
  fillTemplate,
  joinNames,
  neutralizeFormula,
  normalizeCommand,
  parseBoolean,
  parseList,
  parseNonNegativeInt,
  toHalfWidth,
  truncate,
} from '../../src/core/text';

describe('文字列ユーティリティ', () => {
  it('全角の英数字・記号・空白を半角にする', () => {
    expect(toHalfWidth('ＡＢＣ１２３　ｘ－ｙ')).toBe('ABC123 x-y');
    expect(toHalfWidth('次回開催ー')).toBe('次回開催ー');
  });

  it('コマンド判定用に正規化する', () => {
    expect(normalizeCommand('　次回　　開催 ')).toBe('次回 開催');
    expect(normalizeCommand('ＨＥＬＰ')).toBe('help');
  });

  it('数式として解釈されうる先頭文字を全角に置き換える', () => {
    expect(neutralizeFormula('=SUM(A1)')).toBe('＝SUM(A1)');
    expect(neutralizeFormula('+1名')).toBe('＋1名');
    expect(neutralizeFormula('-30分')).toBe('－30分');
    expect(neutralizeFormula('@taro')).toBe('＠taro');
    expect(neutralizeFormula('普通の文')).toBe('普通の文');
    expect(neutralizeFormula('')).toBe('');
  });

  it('1 行の入力を無害化する', () => {
    expect(cleanSingleLine('  山田\n太郎\t ', 30)).toBe('山田 太郎');
    expect(cleanSingleLine('=IMPORTXML("http://x")', 30)).toBe('＝IMPORTXML("http://x")');
    expect(cleanSingleLine('​=cmd', 30)).toBe('＝cmd');
    expect(cleanSingleLine('あいうえお', 3)).toBe('あいう');
    expect(cleanSingleLine('\u0000\u0007', 10)).toBe('');
  });

  it('対になっていないサロゲート（壊れた文字）を取り除く', () => {
    const broken = '山田\ud83d太郎\ude00';
    expect(cleanSingleLine(broken, 30)).toBe('山田太郎');
    expect(cleanSingleLine('山田😀太郎', 30)).toBe('山田😀太郎');
    expect(() => encodeURIComponent(cleanSingleLine(broken, 30))).not.toThrow();
    expect(cleanMultiline('a\ud800\nb', 30)).toBe('a\nb');
  });

  it('複数行の入力を無害化する', () => {
    expect(cleanMultiline('1行目\r\n2行目\r\n\r\n\r\n\r\n3行目  ', 100)).toBe('1行目\n2行目\n\n3行目');
    expect(cleanMultiline('\n\n=A1\n', 100)).toBe('＝A1');
    expect(cleanMultiline('あ'.repeat(300), 200)).toHaveLength(200);
  });

  it('サロゲートペアを分断せずに切り詰める', () => {
    const out = truncate('😀😀😀', 3, '');
    expect(out).toBe('😀');
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abc', 4)).toBe('abc');
  });

  it('真偽値・リスト・整数を解釈する', () => {
    expect(parseBoolean('はい')).toBe(true);
    expect(parseBoolean('ＴＲＵＥ')).toBe(true);
    expect(parseBoolean('いいえ')).toBe(false);
    expect(parseBoolean('たぶん')).toBeNull();
    expect(parseList('出席, 欠席、未定，出席\n遅刻')).toEqual(['出席', '欠席', '未定', '遅刻']);
    expect(parseNonNegativeInt('１２')).toBe(12);
    expect(parseNonNegativeInt('-1')).toBeNull();
    expect(parseNonNegativeInt('1.5')).toBeNull();
  });

  it('テンプレートの変数を置き換える', () => {
    expect(fillTemplate('{name}さん、{count}名', { name: '山田', count: 3 })).toBe('山田さん、3名');
    expect(fillTemplate('{unknown}です', {})).toBe('です');
  });

  it('名前の一覧を長さの範囲で打ち切る', () => {
    expect(joinNames(['山田', '佐藤', '鈴木'], 100)).toBe('山田、佐藤、鈴木');
    expect(joinNames(['山田', '佐藤', '鈴木', '高橋'], 12)).toBe('山田、佐藤 ほか2名');
    expect(joinNames([], 10)).toBe('');
  });
});

describe('日付・時刻ユーティリティ', () => {
  it('日付を読み取る', () => {
    expect(parseDate('2026-12-10')).toBe('2026-12-10');
    expect(parseDate('2026/12/1')).toBe('2026-12-01');
    expect(parseDate('２０２６年１２月１０日')).toBe('2026-12-10');
    expect(parseDate('2026-12-10 00:00:00')).toBe('2026-12-10');
    expect(parseDate('2026-12-10(木)')).toBe('2026-12-10');
    expect(parseDate('2026-02-30')).toBeNull();
    expect(parseDate('2026-13-01')).toBeNull();
    expect(parseDate('12/10')).toBeNull();
    expect(parseDate('来週')).toBeNull();
  });

  it('時刻を読み取る', () => {
    expect(parseTime('19:00')).toBe('19:00');
    expect(parseTime('9:05')).toBe('09:05');
    expect(parseTime('19:00:00')).toBe('19:00');
    expect(parseTime('19時')).toBe('19:00');
    expect(parseTime('19時30分')).toBe('19:30');
    expect(parseTime('19時半')).toBe('19:30');
    expect(parseTime('1899-12-30 19:00:00')).toBe('19:00');
    expect(parseTime('25:00')).toBeNull();
    expect(parseTime('夜')).toBeNull();
  });

  it('午前・午後や AM / PM の付いた時刻を 24 時間表記にする', () => {
    expect(parseTime('午後 7:00')).toBe('19:00');
    expect(parseTime('午後7時30分')).toBe('19:30');
    expect(parseTime('午前 9:05')).toBe('09:05');
    expect(parseTime('午前12:10')).toBe('00:10');
    expect(parseTime('午後12:10')).toBe('12:10');
    expect(parseTime('PM 7:30')).toBe('19:30');
    expect(parseTime('7:30pm')).toBe('19:30');
    expect(parseTime('7:30 AM')).toBe('07:30');
    expect(parseTime('午後 19:00')).toBeNull();
    expect(parseDateTime('2026-12-10 午後7時', '23:59')).toBe('2026-12-10T19:00');
  });

  it('日時を読み取る（時刻が無ければ既定の時刻を補う）', () => {
    expect(parseDateTime('2026-12-07', '23:59')).toBe('2026-12-07T23:59');
    expect(parseDateTime('2026/12/7 18:00', '23:59')).toBe('2026-12-07T18:00');
    expect(parseDateTime('2026-12-07T18:00', '23:59')).toBe('2026-12-07T18:00');
    expect(parseDateTime('2026年12月7日(月) 18時', '23:59')).toBe('2026-12-07T18:00');
    expect(parseDateTime('2026-12-07 夕方', '23:59')).toBeNull();
    expect(splitDateTime('2026-12-10')).toEqual({ date: '2026-12-10', time: '' });
  });

  it('年を省いた日付は、今日以降で最も近い日付にする', () => {
    expect(splitMonthDayTime('12/10 19:00', '2026-11-28')).toEqual({ date: '2026-12-10', time: '19:00' });
    expect(splitMonthDayTime('1月15日 18時半', '2026-11-28')).toEqual({ date: '2027-01-15', time: '18:30' });
    expect(splitMonthDayTime('11/28', '2026-11-28')).toEqual({ date: '2026-11-28', time: '' });
    expect(splitMonthDayTime('2/30', '2026-11-28')).toBeNull();
    expect(splitMonthDayTime('あした', '2026-11-28')).toBeNull();
  });

  it('日付の計算と表示', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(diffDays('2026-11-28', '2026-12-10')).toBe(12);
    expect(diffDays('2026-12-10', '2026-11-28')).toBe(-12);
    expect(weekdayJa('2026-11-28')).toBe('土');
    expect(weekdayJa('2026-12-10')).toBe('木');
    expect(formatDateJa('2026-12-10', '2026-11-28')).toBe('12/10(木)');
    expect(formatDateJa('2027-01-15', '2026-11-28')).toBe('2027/1/15(金)');
    expect(formatDateTimeJa('2026-12-07T23:59', '2026-11-28')).toBe('12/7(月) 23:59');
    expect(formatEventWhen('2026-12-10', '19:00', '21:00', '2026-11-28')).toBe('12/10(木) 19:00〜21:00');
    expect(formatEventWhen('2026-12-10', '19:00', '', '2026-11-28')).toBe('12/10(木) 19:00〜');
    expect(formatEventWhen('2026-12-10', '', '', '2026-11-28')).toBe('12/10(木)');
    expect(toSheetTimestamp('2026-11-28T10:00:05')).toBe('2026-11-28 10:00:05');
    expect(addMinutes('2026-12-31T23:30', 45)).toBe('2027-01-01T00:15');
  });
});

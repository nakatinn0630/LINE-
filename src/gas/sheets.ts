/**
 * スプレッドシートを表（TableBackend）として読み書きする。
 *
 * 出典（2026-11-28 に確認）:
 *   - https://developers.google.com/apps-script/reference/spreadsheet/range
 *       setValue / setValues は「= で始まる値を数式として解釈する」（appendRow も同様）。
 *   - https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/other#ExtendedValue
 *       先頭のアポストロフィは値に含まれない（'123 と入力した値は "123" になる）。
 *
 * 文字列をそのまま保存するため、書き込み時に次の 2 つを行う。
 *   1. セルを書式なしテキスト（"@"）にする … "0012" や "2026-12-10" が数値・日付へ自動変換されるのを防ぐ。
 *   2. = + - @ ' で始まる値には先頭にアポストロフィを付ける … 数式として実行されるのを防ぐ。
 *      書式なしテキストのセルでも = で始まる値は数式になる、という検証報告があるため（公式資料では未確認）、
 *      書式だけに頼らない。アポストロフィはセルの値には残らない。
 * これに加えてコア側でも、利用者が送った文字列は先頭の = + - @ を全角に置き換えてから渡している。
 */

import type { CellChange, KeyValueCache, TableBackend, TableId } from '../core/ports';
import { TABLES } from '../core/schema';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Sheet = GoogleAppsScript.Spreadsheet.Sheet;

/**
 * セルの値を文字列にする。日付型のセルは、中身に応じて次の表記にする。
 *   日付だけ（時刻が 0:00）      → "yyyy-MM-dd"   … 「回答期限 2026-12-07」を 0:00 ではなく「その日いっぱい」と解釈できるように
 *   時刻だけ（日付が 1899-12-30）→ "HH:mm:ss"     … スプレッドシートは時刻だけの値をこの日付で表す
 *   日付と時刻                   → "yyyy-MM-dd HH:mm:ss"
 */
export function cellToString(value: unknown, timeZone: string): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    const date = value as GoogleAppsScript.Base.Date;
    if (isNaN(date.getTime())) return '';
    const text = Utilities.formatDate(date, timeZone, 'yyyy-MM-dd HH:mm:ss');
    if (text.slice(0, 10) === '1899-12-30') return text.slice(11);
    if (text.slice(11) === '00:00:00') return text.slice(0, 10);
    return text;
  }
  return String(value);
}

/** セルへ書き込む値にする（数式として解釈されうる値は、アポストロフィで文字列だと明示する）。 */
export function toCellInput(value: string): string {
  const text = String(value);
  return /^[=+\-@']/.test(text) ? "'" + text : text;
}

export class SheetTables implements TableBackend {
  private readonly sheets: Partial<Record<TableId, Sheet>> = {};
  private timeZone: string | null = null;

  constructor(private readonly spreadsheet: () => Spreadsheet) {}

  private sheet(table: TableId): Sheet {
    const cached = this.sheets[table];
    if (cached) return cached;
    const name = TABLES[table].sheetName;
    const sheet = this.spreadsheet().getSheetByName(name);
    if (!sheet) {
      throw new Error('シート「' + name + '」がありません。メニューの「初期セットアップ」を実行してください。');
    }
    this.sheets[table] = sheet;
    return sheet;
  }

  read(table: TableId): string[][] {
    const sheet = this.sheet(table);
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow === 0 || lastColumn === 0) return [];
    if (this.timeZone === null) this.timeZone = this.spreadsheet().getSpreadsheetTimeZone();
    const timeZone = this.timeZone;
    const values = sheet.getRange(1, 1, lastRow, lastColumn).getValues();
    return values.map((row) => row.map((cell) => cellToString(cell, timeZone)));
  }

  append(table: TableId, rows: string[][]): void {
    if (rows.length === 0) return;
    const sheet = this.sheet(table);
    let width = 1;
    for (const row of rows) width = Math.max(width, row.length);
    const first = sheet.getLastRow() + 1;
    const shortage = first + rows.length - 1 - sheet.getMaxRows();
    if (shortage > 0) sheet.insertRowsAfter(sheet.getMaxRows(), shortage + 50);
    if (width > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());
    const padded = rows.map((row) => {
      const out = row.map(toCellInput);
      while (out.length < width) out.push('');
      return out;
    });
    sheet.getRange(first, 1, rows.length, width).setNumberFormat('@').setValues(padded);
  }

  update(table: TableId, index: number, changes: CellChange[]): void {
    if (changes.length === 0) return;
    const sheet = this.sheet(table);
    let maxColumn = 0;
    for (const change of changes) maxColumn = Math.max(maxColumn, change.column + 1);
    if (maxColumn > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), maxColumn - sheet.getMaxColumns());
    // 変更のあったセルだけを書く（続けて行う書き込みは Apps Script がまとめて送信する）
    for (const change of changes) {
      sheet.getRange(index + 1, change.column + 1).setNumberFormat('@').setValue(toCellInput(change.value));
    }
  }
}

/** 設定とメッセージ（めったに変わらない表）を一時的に覚えておく時間（秒）。 */
const CONFIG_CACHE_SECONDS = 300;
/** キャッシュ 1 件の上限（100KB）より余裕を持たせた文字数。 */
const CONFIG_CACHE_MAX_CHARS = 30000;

export function configCacheKey(table: TableId): string {
  return 'tbl:' + table;
}

/**
 * 「設定」「メッセージ」の読み込みをキャッシュして、Webhook の応答を速くする。
 * シートを編集したときは onEdit がキャッシュを消す。消せなかった場合も、5 分で自動的に読み直す。
 */
export class CachedTables implements TableBackend {
  constructor(
    private readonly inner: TableBackend,
    private readonly cache: KeyValueCache,
  ) {}

  private cacheable(table: TableId): boolean {
    return table === 'settings' || table === 'messages';
  }

  read(table: TableId): string[][] {
    if (!this.cacheable(table)) return this.inner.read(table);
    const key = configCacheKey(table);
    const hit = this.cache.get(key);
    if (hit !== null) {
      try {
        const parsed: unknown = JSON.parse(hit);
        if (Array.isArray(parsed)) return parsed as string[][];
      } catch (_err) {
        // 壊れていたら読み直す
      }
    }
    const data = this.inner.read(table);
    const json = JSON.stringify(data);
    if (json.length <= CONFIG_CACHE_MAX_CHARS) this.cache.put(key, json, CONFIG_CACHE_SECONDS);
    return data;
  }

  readFresh(table: TableId): string[][] {
    if (this.cacheable(table)) this.cache.remove(configCacheKey(table));
    return this.inner.read(table);
  }

  append(table: TableId, rows: string[][]): void {
    this.inner.append(table, rows);
    if (this.cacheable(table)) this.cache.remove(configCacheKey(table));
  }

  update(table: TableId, index: number, changes: CellChange[]): void {
    this.inner.update(table, index, changes);
    if (this.cacheable(table)) this.cache.remove(configCacheKey(table));
  }
}

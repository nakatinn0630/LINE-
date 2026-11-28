/**
 * 初期セットアップ（シートの作成・不足している列や設定項目の補充・定期実行トリガーの登録）。
 *
 * 何度実行してもよい。すでにある値・行・列は消さず、足りないものだけを補う。
 */

import { MESSAGE_DEFAULTS } from '../core/messages';
import { LOG_SHEET, TABLES, TABLE_ORDER } from '../core/schema';
import type { TableDef } from '../core/schema';
import { SETTING_DEFS } from '../core/settings';
import { toCellInput } from './sheets';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Sheet = GoogleAppsScript.Spreadsheet.Sheet;

const HEADER_EDITABLE = '#d9ead3';
const HEADER_SYSTEM = '#e8eaed';
const GROUP_BACKGROUND = '#fff2cc';

/** 定期実行トリガーが呼び出す関数名。 */
export const SCHEDULER_FUNCTION = 'runScheduler';

function headerOf(sheet: Sheet): string[] {
  const lastColumn = sheet.getLastColumn();
  if (lastColumn === 0 || sheet.getLastRow() === 0) return [];
  const row = sheet.getRange(1, 1, 1, lastColumn).getValues()[0] ?? [];
  return row.map((v) => String(v).trim());
}

function ensureSize(sheet: Sheet, rows: number, columns: number): void {
  if (sheet.getMaxRows() < rows) sheet.insertRowsAfter(sheet.getMaxRows(), rows - sheet.getMaxRows());
  if (sheet.getMaxColumns() < columns) sheet.insertColumnsAfter(sheet.getMaxColumns(), columns - sheet.getMaxColumns());
}

function listValidation(options: string[]): GoogleAppsScript.Spreadsheet.DataValidation {
  // 一覧にない値も入力はできる（警告だけ出す）。読み取り側で不正な値は既定値に置き換える
  return SpreadsheetApp.newDataValidation().requireValueInList(options, true).setAllowInvalid(true).build();
}

/** 表のシートを用意する。作成した場合は true。 */
function ensureTable(ss: Spreadsheet, def: TableDef): boolean {
  let sheet = ss.getSheetByName(def.sheetName);
  const created = !sheet;
  if (!sheet) sheet = ss.insertSheet(def.sheetName);

  const header = headerOf(sheet);
  const missing = def.columns.filter((c) => header.indexOf(c.header) < 0);
  ensureSize(sheet, 2, header.length + missing.length);
  // 書式なしテキストにする（"0012" や "2026-12-10" が数値・日付に変換されないように）。
  // すでにデータが入っているセルの書式は変えない。日付型のセルを書式なしテキストにすると、
  // 日付が通し番号（46001 など）に変わって読めなくなるおそれがあるため、空いている範囲だけを対象にする
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).setNumberFormat('@');
  } else if (sheet.getMaxRows() > lastRow) {
    sheet.getRange(lastRow + 1, 1, sheet.getMaxRows() - lastRow, sheet.getMaxColumns()).setNumberFormat('@');
  }
  if (missing.length > 0) {
    // 新しく足す列は空なので、列全体を書式なしテキストにしてから見出しを書く
    sheet.getRange(1, header.length + 1, sheet.getMaxRows(), missing.length).setNumberFormat('@');
    sheet.getRange(1, header.length + 1, 1, missing.length).setValues([missing.map((c) => c.header)]);
  }
  sheet.setFrozenRows(1);

  const finalHeader = header.concat(missing.map((c) => c.header));
  for (const column of def.columns) {
    const at = finalHeader.indexOf(column.header) + 1;
    if (at <= 0) continue;
    const cell = sheet.getRange(1, at);
    cell.setFontWeight('bold').setBackground(column.system ? HEADER_SYSTEM : HEADER_EDITABLE);
    if (column.note !== undefined) cell.setNote(column.note);
    if (created || missing.indexOf(column) >= 0) sheet.setColumnWidth(at, column.width);
    if (column.options !== undefined) {
      sheet.getRange(2, at, sheet.getMaxRows() - 1, 1).setDataValidation(listValidation(column.options));
    }
  }
  return created;
}

function ensureLogSheet(ss: Spreadsheet): void {
  let sheet = ss.getSheetByName(LOG_SHEET.sheetName);
  if (sheet) return;
  sheet = ss.insertSheet(LOG_SHEET.sheetName);
  ensureSize(sheet, 2, LOG_SHEET.headers.length);
  sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).setNumberFormat('@');
  sheet.getRange(1, 1, 1, LOG_SHEET.headers.length).setValues([LOG_SHEET.headers]).setFontWeight('bold').setBackground(HEADER_SYSTEM);
  sheet.setFrozenRows(1);
  LOG_SHEET.widths.forEach((width, i) => sheet.setColumnWidth(i + 1, width));
}

function columnOf(sheet: Sheet, def: TableDef, key: string): number {
  const header = headerOf(sheet);
  const column = def.columns.filter((c) => c.key === key)[0];
  return column ? header.indexOf(column.header) + 1 : 0;
}

function readColumn(sheet: Sheet, column: number): string[] {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2 || column <= 0) return [];
  return sheet.getRange(2, column, lastRow - 1, 1).getValues().map((row) => String(row[0] ?? ''));
}

/** 「設定」シートに、足りない設定項目を既定値つきで追加する。既存の値は変えない。 */
function seedSettings(ss: Spreadsheet): number {
  const def = TABLES.settings;
  const sheet = ss.getSheetByName(def.sheetName);
  if (!sheet) return 0;
  const keyAt = columnOf(sheet, def, 'key');
  const valueAt = columnOf(sheet, def, 'value');
  const descAt = columnOf(sheet, def, 'desc');
  if (keyAt <= 0 || valueAt <= 0 || descAt <= 0) return 0;

  const existing = readColumn(sheet, keyAt).map((k) => k.trim());
  const fresh = existing.length === 0;
  const width = Math.max(keyAt, valueAt, descAt);
  const rows: string[][] = [];
  const groupRows: number[] = [];
  const optionRows: { offset: number; options: string[] }[] = [];

  for (const setting of SETTING_DEFS) {
    if (existing.indexOf(setting.key) >= 0) continue;
    // 最初のセットアップのときだけ、区切りの見出し行（■ で始まる行。読み取り時は無視される）を入れる
    if (fresh && setting.group !== undefined) {
      const group: string[] = [];
      for (let i = 0; i < width; i++) group.push('');
      group[keyAt - 1] = '■ ' + setting.group;
      groupRows.push(rows.length);
      rows.push(group);
    }
    const row: string[] = [];
    for (let i = 0; i < width; i++) row.push('');
    row[keyAt - 1] = setting.key;
    row[valueAt - 1] = toCellInput(setting.def);
    row[descAt - 1] = toCellInput(setting.desc);
    if (setting.options !== undefined) optionRows.push({ offset: rows.length, options: setting.options });
    rows.push(row);
  }

  if (rows.length > 0) {
    const first = sheet.getLastRow() + 1;
    ensureSize(sheet, first + rows.length, width);
    sheet.getRange(first, 1, rows.length, width).setNumberFormat('@').setValues(rows);
    for (const offset of groupRows) {
      sheet.getRange(first + offset, 1, 1, width).setFontWeight('bold').setBackground(GROUP_BACKGROUND);
    }
    for (const item of optionRows) {
      sheet.getRange(first + item.offset, valueAt).setDataValidation(listValidation(item.options));
    }
    sheet.getRange(2, descAt, sheet.getMaxRows() - 1, 1).setWrap(true);
  }

  // 既存の項目は、説明だけを最新の内容にそろえる
  if (!fresh) {
    const keys = readColumn(sheet, keyAt).map((k) => k.trim());
    const descriptions = readColumn(sheet, descAt);
    keys.forEach((key, i) => {
      const setting = SETTING_DEFS.filter((d) => d.key === key)[0];
      if (setting && descriptions[i] !== setting.desc) sheet.getRange(i + 2, descAt).setValue(toCellInput(setting.desc));
    });
  }
  return rows.length - groupRows.length;
}

/** 「メッセージ」シートに、足りない文面のキーを追加し、既定の文面の列を最新にする。 */
function seedMessages(ss: Spreadsheet): number {
  const def = TABLES.messages;
  const sheet = ss.getSheetByName(def.sheetName);
  if (!sheet) return 0;
  const keyAt = columnOf(sheet, def, 'key');
  const customAt = columnOf(sheet, def, 'custom');
  const defaultAt = columnOf(sheet, def, 'default');
  if (keyAt <= 0 || customAt <= 0 || defaultAt <= 0) return 0;

  const keys = readColumn(sheet, keyAt).map((k) => k.trim());
  const defaults = readColumn(sheet, defaultAt);
  keys.forEach((key, i) => {
    const latest = MESSAGE_DEFAULTS[key];
    if (latest !== undefined && defaults[i] !== latest) sheet.getRange(i + 2, defaultAt).setValue(toCellInput(latest));
  });

  const width = Math.max(keyAt, customAt, defaultAt);
  const rows: string[][] = [];
  for (const key of Object.keys(MESSAGE_DEFAULTS)) {
    if (keys.indexOf(key) >= 0) continue;
    const row: string[] = [];
    for (let i = 0; i < width; i++) row.push('');
    row[keyAt - 1] = key;
    row[defaultAt - 1] = toCellInput(MESSAGE_DEFAULTS[key] as string);
    rows.push(row);
  }
  if (rows.length > 0) {
    const first = sheet.getLastRow() + 1;
    ensureSize(sheet, first + rows.length, width);
    sheet.getRange(first, 1, rows.length, width).setNumberFormat('@').setValues(rows);
    sheet.getRange(2, customAt, sheet.getMaxRows() - 1, 1).setWrap(true);
    sheet.getRange(2, defaultAt, sheet.getMaxRows() - 1, 1).setWrap(true);
  }
  return rows.length;
}

/** 新規スプレッドシートに最初からある空のシートを片付ける。 */
function removeEmptyDefaultSheet(ss: Spreadsheet): void {
  for (const name of ['シート1', 'Sheet1']) {
    const sheet = ss.getSheetByName(name);
    if (sheet && sheet.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sheet);
  }
}

export interface SheetSetupResult {
  createdSheets: string[];
  addedSettings: number;
  addedMessages: number;
}

/** すべてのシートを用意する。 */
export function ensureSheets(ss: Spreadsheet): SheetSetupResult {
  const createdSheets: string[] = [];
  for (const id of TABLE_ORDER) {
    if (ensureTable(ss, TABLES[id])) createdSheets.push(TABLES[id].sheetName);
  }
  ensureLogSheet(ss);
  const addedSettings = seedSettings(ss);
  const addedMessages = seedMessages(ss);
  removeEmptyDefaultSheet(ss);
  SpreadsheetApp.flush();
  return { createdSheets, addedSettings, addedMessages };
}

/** 定期実行のトリガーを登録し直す（古いものは削除する）。minutes は 1 / 5 / 10 / 15 / 30。 */
export function ensureSchedulerTrigger(minutes: number): void {
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === SCHEDULER_FUNCTION) ScriptApp.deleteTrigger(trigger);
  }
  ScriptApp.newTrigger(SCHEDULER_FUNCTION).timeBased().everyMinutes(minutes).create();
}

/** 「ログ」シートが大きくなりすぎたら、古い行から削除する。 */
export function trimLogSheet(ss: Spreadsheet): void {
  const sheet = ss.getSheetByName(LOG_SHEET.sheetName);
  if (!sheet) return;
  const excess = sheet.getLastRow() - 1 - LOG_SHEET.maxRows;
  // 少し超えるたびに削除すると遅いので、500 行以上超えたときにまとめて消す
  if (excess >= 500) sheet.deleteRows(2, excess);
}

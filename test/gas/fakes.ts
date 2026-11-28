/**
 * Google Apps Script のサービスの代役（テスト用）。
 *
 * dist/Code.js（Apps Script に貼り付ける生成物そのもの）を Node の vm 上で動かすために、
 * SpreadsheetApp / FormApp / UrlFetchApp / PropertiesService などを、公式資料で確認できた挙動に沿って再現する。
 * 再現している主な挙動（出典は docs/sources.md を参照）:
 *   - setValue / setValues / appendRow は、"=" で始まる文字列を数式として扱う（書式なしテキストのセルでも）
 *   - 先頭のアポストロフィは「文字列である」という印で、セルの値には残らない
 *   - 書式なしテキスト（"@"）でないセルでは、数字や日付らしい文字列が数値・日付に自動変換される
 *   - ウェブアプリとして実行中は getActiveSpreadsheet() が使えない
 *   - 選択式の設問に選択肢にない値は入れられない。未公開のフォームでは回答の受付を開始できない
 *   - スプレッドシートを扱うときは、ロックを解放する前に flush する
 */

import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import type { WebhookReport } from '../../src/core/app';
import { LineDriver } from '../../src/node/driver';
import { FakeClock, createMemoryWorld } from '../../src/node/memory';
import type { FakeLine, MemoryWorld } from '../../src/node/memory';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

type CellValue = string | number | boolean | Date;

interface Cell {
  value: CellValue;
  format: string;
  formula: string;
  note: string;
  validation: string[] | null;
  background: string;
  bold: boolean;
}

function emptyCell(): Cell {
  return { value: '', format: 'General', formula: '', note: '', validation: null, background: '', bold: false };
}

// ---------------------------------------------------------------------------
// スプレッドシート
// ---------------------------------------------------------------------------

export class FakeRange {
  constructor(
    private readonly sheet: FakeSheet,
    private readonly row: number,
    private readonly column: number,
    private readonly numRows: number,
    private readonly numColumns: number,
  ) {}

  private each(fn: (cell: Cell, r: number, c: number) => void): void {
    for (let r = 0; r < this.numRows; r++) {
      for (let c = 0; c < this.numColumns; c++) fn(this.sheet.cell(this.row + r, this.column + c), r, c);
    }
  }

  getSheet(): FakeSheet {
    return this.sheet;
  }

  getValues(): CellValue[][] {
    this.sheet.noteRead();
    const out: CellValue[][] = [];
    for (let r = 0; r < this.numRows; r++) {
      const row: CellValue[] = [];
      for (let c = 0; c < this.numColumns; c++) row.push(this.sheet.cell(this.row + r, this.column + c).value);
      out.push(row);
    }
    return out;
  }

  setValues(values: unknown[][]): this {
    if (values.length !== this.numRows || values.some((row) => row.length !== this.numColumns)) {
      throw new Error('The number of rows or columns in the data does not match the range.');
    }
    this.each((cell, r, c) => this.sheet.write(cell, (values[r] as unknown[])[c]));
    return this;
  }

  setValue(value: unknown): this {
    this.each((cell) => this.sheet.write(cell, value));
    return this;
  }

  setNumberFormat(format: string): this {
    this.each((cell) => {
      cell.format = format;
      // 日付型のセルを書式なしテキストにすると、日付ではなく通し番号（1899-12-30 からの日数）として扱われる
      if (format === '@' && cell.value instanceof Date) {
        cell.value = Math.round((cell.value.getTime() - Date.UTC(1899, 11, 30)) / 86400000);
      }
    });
    this.sheet.touch();
    return this;
  }

  setFontWeight(weight: string): this {
    this.each((cell) => {
      cell.bold = weight === 'bold';
    });
    return this;
  }

  setBackground(color: string): this {
    this.each((cell) => {
      cell.background = color;
    });
    return this;
  }

  setNote(note: string): this {
    this.each((cell) => {
      cell.note = note;
    });
    return this;
  }

  setWrap(_wrap: boolean): this {
    return this;
  }

  setDataValidation(rule: { values: string[] } | null): this {
    this.each((cell) => {
      cell.validation = rule ? rule.values : null;
    });
    return this;
  }
}

export class FakeSheet {
  private grid: Cell[][] = [];
  private maxRows = 1000;
  private maxColumns = 26;
  frozenRows = 0;
  readonly columnWidths: Record<number, number> = {};

  constructor(
    private readonly owner: FakeSpreadsheet,
    private name: string,
  ) {}

  getName(): string {
    return this.name;
  }

  touch(): void {
    this.owner.app.dirty = true;
  }

  /** 読み込みが行われたことを記録する（ロック取得後は、読み込みの前に flush が必要）。 */
  noteRead(): void {
    const app = this.owner.app;
    if (app.lockHeld && !app.flushedSinceLock && !app.readBeforeFlush) {
      app.readBeforeFlush = true;
      app.onViolation('ロックを取得したあと、SpreadsheetApp.flush() を呼ぶ前にシートを読んでいます');
    }
  }

  cell(row: number, column: number): Cell {
    if (row < 1 || column < 1 || row > this.maxRows || column > this.maxColumns) {
      throw new Error('The coordinates of the range are outside the dimensions of the sheet. (' + this.name + ' ' + row + ',' + column + ')');
    }
    while (this.grid.length < row) this.grid.push([]);
    const cells = this.grid[row - 1] as Cell[];
    while (cells.length < column) cells.push(emptyCell());
    return cells[column - 1] as Cell;
  }

  /** セルへの書き込み（Sheets の画面で入力したときと同じ解釈をする）。 */
  write(cell: Cell, input: unknown): void {
    this.touch();
    cell.formula = '';
    if (typeof input !== 'string') {
      cell.value = input instanceof Date || typeof input === 'number' || typeof input === 'boolean' ? input : String(input ?? '');
      return;
    }
    if (input.charAt(0) === "'") {
      // 先頭のアポストロフィは「文字列」の印で、値には残らない
      cell.value = input.slice(1);
      return;
    }
    if (input.charAt(0) === '=') {
      // 書式なしテキストのセルでも、= で始まる値は数式として扱われる
      cell.formula = input;
      cell.value = '#FORMULA';
      this.owner.app.formulas.push(this.name + ': ' + input);
      return;
    }
    if (cell.format === '@') {
      cell.value = input;
      return;
    }
    // 書式なしテキストでないセルでは、数字や日付らしい文字列が自動で変換される
    if (/^[+-]?\d+(\.\d+)?$/.test(input)) cell.value = Number(input);
    else if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}( \d{1,2}:\d{2}(:\d{2})?)?$/.test(input)) cell.value = this.owner.app.parseLocal(input);
    else if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(input)) cell.value = this.owner.app.parseLocal('1899-12-30 ' + input);
    else if (input === 'TRUE' || input === 'FALSE') cell.value = input === 'TRUE';
    else cell.value = input;
  }

  /** 管理者が画面でセルに入力した想定（そのセルの書式に従って解釈される）。 */
  type(row: number, column: number, input: string): void {
    this.write(this.cell(row, column), input);
  }

  private isEmpty(cell: Cell | undefined): boolean {
    return !cell || cell.value === '';
  }

  getLastRow(): number {
    for (let r = this.grid.length; r >= 1; r--) {
      if ((this.grid[r - 1] ?? []).some((cell) => !this.isEmpty(cell))) return r;
    }
    return 0;
  }

  getLastColumn(): number {
    let last = 0;
    for (const row of this.grid) {
      for (let c = row.length; c > last; c--) {
        if (!this.isEmpty(row[c - 1])) {
          last = c;
          break;
        }
      }
    }
    return last;
  }

  getMaxRows(): number {
    return this.maxRows;
  }

  getMaxColumns(): number {
    return this.maxColumns;
  }

  getRange(row: number, column: number, numRows = 1, numColumns = 1): FakeRange {
    if (numRows < 1 || numColumns < 1) throw new Error('The number of rows/columns in the range must be at least 1.');
    this.owner.app.rangeReads += 1;
    // 範囲がシートの外にはみ出していれば例外にする
    this.cell(row + numRows - 1, column + numColumns - 1);
    return new FakeRange(this, row, column, numRows, numColumns);
  }

  appendRow(values: unknown[]): this {
    const row = this.getLastRow() + 1;
    if (row > this.maxRows) this.maxRows = row;
    if (values.length > this.maxColumns) this.maxColumns = values.length;
    values.forEach((value, i) => this.write(this.cell(row, i + 1), value));
    return this;
  }

  insertRowsAfter(_afterPosition: number, howMany: number): this {
    this.maxRows += howMany;
    return this;
  }

  insertColumnsAfter(_afterPosition: number, howMany: number): this {
    this.maxColumns += howMany;
    return this;
  }

  deleteRows(rowPosition: number, howMany: number): void {
    this.grid.splice(rowPosition - 1, howMany);
    this.maxRows -= howMany;
    this.touch();
  }

  setFrozenRows(rows: number): void {
    this.frozenRows = rows;
  }

  setColumnWidth(column: number, width: number): this {
    this.columnWidths[column] = width;
    return this;
  }

  // ---- テストから中身を確かめるための補助 ----

  header(): string[] {
    const last = this.getLastColumn();
    const out: string[] = [];
    for (let c = 1; c <= last; c++) out.push(String(this.cell(1, c).value));
    return out;
  }

  /** データ行を「見出し → 値」のオブジェクトにする（値は保存されている型のまま）。 */
  records(): Record<string, CellValue>[] {
    const header = this.header();
    const out: Record<string, CellValue>[] = [];
    for (let r = 2; r <= this.getLastRow(); r++) {
      const record: Record<string, CellValue> = {};
      let any = false;
      header.forEach((h, i) => {
        const value = this.cell(r, i + 1).value;
        record[h] = value;
        if (value !== '') any = true;
      });
      if (any) out.push(record);
    }
    return out;
  }

  columnIndex(headerName: string): number {
    const at = this.header().indexOf(headerName);
    if (at < 0) throw new Error('列「' + headerName + '」がありません（' + this.name + '）');
    return at + 1;
  }

  /** 見出し名を指定して 1 行ぶん入力する（管理者が画面で入力した想定）。行番号を返す。 */
  typeRow(values: Record<string, string>): number {
    const row = this.getLastRow() + 1;
    for (const key of Object.keys(values)) this.type(row, this.columnIndex(key), values[key] as string);
    return row;
  }

  /** キー列の値で行を探し、指定の列に入力する。 */
  typeWhere(keyHeader: string, keyValue: string, targetHeader: string, input: string): void {
    const keyColumn = this.columnIndex(keyHeader);
    for (let r = 2; r <= this.getLastRow(); r++) {
      if (String(this.cell(r, keyColumn).value) === keyValue) {
        this.type(r, this.columnIndex(targetHeader), input);
        return;
      }
    }
    throw new Error(keyHeader + '=' + keyValue + ' の行がありません（' + this.name + '）');
  }
}

export class FakeSpreadsheet {
  readonly sheets: FakeSheet[] = [];

  constructor(
    readonly app: FakeSpreadsheetApp,
    private readonly id: string,
    private readonly name: string,
  ) {}

  getId(): string {
    return this.id;
  }

  getName(): string {
    return this.name;
  }

  getUrl(): string {
    return 'https://docs.google.com/spreadsheets/d/' + this.id + '/edit';
  }

  getSpreadsheetTimeZone(): string {
    return this.app.timeZone;
  }

  getSheetByName(name: string): FakeSheet | null {
    return this.sheets.filter((s) => s.getName() === name)[0] ?? null;
  }

  getSheets(): FakeSheet[] {
    return this.sheets.slice();
  }

  insertSheet(name: string): FakeSheet {
    if (this.getSheetByName(name)) throw new Error('A sheet with the name "' + name + '" already exists.');
    const sheet = new FakeSheet(this, name);
    this.sheets.push(sheet);
    return sheet;
  }

  deleteSheet(sheet: FakeSheet): void {
    const at = this.sheets.indexOf(sheet);
    if (at >= 0) this.sheets.splice(at, 1);
  }

  sheet(name: string): FakeSheet {
    const sheet = this.getSheetByName(name);
    if (!sheet) throw new Error('シート「' + name + '」がありません');
    return sheet;
  }
}

export class FakeUi {
  readonly ButtonSet = { OK: 'OK', OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO' };
  readonly Button = { OK: 'OK', CANCEL: 'CANCEL', YES: 'YES', NO: 'NO', CLOSE: 'CLOSE' };
  /** 表示されたダイアログ。 */
  readonly shown: { title: string; message: string }[] = [];
  /** prompt への返答（先頭から順に使う）。null はキャンセル。 */
  answers: (string | null)[] = [];
  /** 確認ダイアログへの返答（先頭から順に使う。尽きたら OK）。 */
  confirmations: boolean[] = [];
  menus: { name: string; items: { caption: string; functionName: string }[] }[] = [];

  alert(title: string, message?: string, buttons?: string): string {
    this.shown.push({ title, message: message ?? '' });
    if (buttons === this.ButtonSet.OK_CANCEL) {
      const answer = this.confirmations.length > 0 ? this.confirmations.shift() : true;
      return answer ? this.Button.OK : this.Button.CANCEL;
    }
    return this.Button.OK;
  }

  prompt(title: string, message: string, _buttons?: string): { getSelectedButton(): string; getResponseText(): string } {
    this.shown.push({ title, message });
    if (this.answers.length === 0) throw new Error('prompt への返答が用意されていません: ' + title);
    const answer = this.answers.shift() as string | null;
    return {
      getSelectedButton: () => (answer === null ? this.Button.CANCEL : this.Button.OK),
      getResponseText: () => answer ?? '',
    };
  }

  createMenu(name: string): { addItem(c: string, f: string): unknown; addSeparator(): unknown; addToUi(): void } {
    const menu = { name, items: [] as { caption: string; functionName: string }[] };
    const builder = {
      addItem: (caption: string, functionName: string) => {
        menu.items.push({ caption, functionName });
        return builder;
      },
      addSeparator: () => builder,
      addToUi: () => {
        this.menus.push(menu);
      },
    };
    return builder;
  }

  last(): { title: string; message: string } {
    const last = this.shown[this.shown.length - 1];
    if (!last) throw new Error('ダイアログが表示されていません');
    return last;
  }
}

export class FakeSpreadsheetApp {
  readonly files: Record<string, FakeSpreadsheet> = {};
  readonly ui = new FakeUi();
  /** いま「開いている」スプレッドシート（コンテナバインドの親）。 */
  active: FakeSpreadsheet | null = null;
  /** ウェブアプリとして実行中か（その間は getActiveSpreadsheet と getUi が使えない）。 */
  webAppContext = false;
  timeZone = 'Asia/Tokyo';
  /** flush されていない書き込みがあるか。 */
  dirty = false;
  /** スクリプトロックを保持しているか、保持してから flush したか。 */
  lockHeld = false;
  flushedSinceLock = false;
  readBeforeFlush = false;
  onViolation: (message: string) => void = () => undefined;
  /** 数式として書き込まれてしまった値（あってはならない）。 */
  readonly formulas: string[] = [];
  openCount = 0;
  rangeReads = 0;
  private counter = 0;

  parseLocal(text: string): Date {
    const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
    if (!m) throw new Error('日時として解釈できません: ' + text);
    const pad = (s: string | undefined): string => ('0' + (s ?? '0')).slice(-2);
    const local = m[1] + '-' + pad(m[2]) + '-' + pad(m[3]) + 'T' + pad(m[4]) + ':' + pad(m[5]) + ':' + pad(m[6]);
    return new Date(FakeClock.localToMs(local, this.timeZone));
  }

  newFile(name: string): FakeSpreadsheet {
    this.counter += 1;
    const ss = new FakeSpreadsheet(this, 'sheet-id-' + this.counter, name);
    ss.insertSheet('シート1');
    this.files[ss.getId()] = ss;
    return ss;
  }

  create(name: string): FakeSpreadsheet {
    return this.newFile(name);
  }

  openById(id: string): FakeSpreadsheet {
    this.openCount += 1;
    const ss = this.files[id];
    if (!ss) throw new Error('Document ' + id + ' is missing (perhaps it was deleted, or you don\'t have read access?)');
    return ss;
  }

  getActiveSpreadsheet(): FakeSpreadsheet | null {
    return this.webAppContext ? null : this.active;
  }

  getUi(): FakeUi {
    if (this.webAppContext) throw new Error('Cannot call SpreadsheetApp.getUi() from this context.');
    return this.ui;
  }

  flush(): void {
    this.dirty = false;
    this.flushedSinceLock = true;
  }

  newDataValidation(): { requireValueInList(v: string[], d?: boolean): unknown; setAllowInvalid(a: boolean): unknown; build(): { values: string[] } } {
    let values: string[] = [];
    const builder = {
      requireValueInList: (v: string[]) => {
        values = v.slice();
        return builder;
      },
      setAllowInvalid: () => builder,
      build: () => ({ values }),
    };
    return builder;
  }
}

// ---------------------------------------------------------------------------
// Google フォーム
// ---------------------------------------------------------------------------

const ITEM_TYPES = {
  CHECKBOX: 'CHECKBOX',
  LIST: 'LIST',
  MULTIPLE_CHOICE: 'MULTIPLE_CHOICE',
  PARAGRAPH_TEXT: 'PARAGRAPH_TEXT',
  TEXT: 'TEXT',
} as const;

type ItemType = keyof typeof ITEM_TYPES;

export class FakeItem {
  title = '';
  helpText = '';
  choices: string[] = [];
  readonly entryId: number;

  constructor(
    readonly form: FakeForm,
    readonly type: ItemType,
    readonly id: number,
  ) {
    this.entryId = 100000 + id * 7;
  }

  getTitle(): string {
    return this.title;
  }

  getType(): string {
    return this.type;
  }

  getId(): number {
    return this.id;
  }

  setTitle(title: string): this {
    this.title = title;
    return this;
  }

  setHelpText(text: string): this {
    this.helpText = text;
    return this;
  }

  setRequired(_required: boolean): this {
    return this;
  }

  private as(type: ItemType): this {
    if (this.type !== type) throw new Error('Invalid conversion for item type: ' + this.type + '.');
    return this;
  }

  asTextItem(): this {
    return this.as('TEXT');
  }

  asParagraphTextItem(): this {
    return this.as('PARAGRAPH_TEXT');
  }

  asMultipleChoiceItem(): this {
    return this.as('MULTIPLE_CHOICE');
  }

  asListItem(): this {
    return this.as('LIST');
  }

  getChoices(): { getValue(): string }[] {
    return this.choices.map((value) => ({ getValue: () => value }));
  }

  setChoiceValues(values: string[]): this {
    if (values.length === 0) throw new Error('Cannot save a question with no choices.');
    this.choices = values.slice();
    return this;
  }

  createResponse(value: unknown): FakeItemResponse {
    if (typeof value !== 'string') throw new Error('Invalid response type.');
    if ((this.type === 'MULTIPLE_CHOICE' || this.type === 'LIST') && this.choices.indexOf(value) < 0) {
      throw new Error('Invalid response submitted to ' + this.type.toLowerCase() + ' question.');
    }
    return new FakeItemResponse(this, value);
  }
}

export class FakeItemResponse {
  constructor(
    readonly item: FakeItem,
    readonly value: string,
  ) {}

  getItem(): FakeItem {
    return this.item;
  }

  getResponse(): string {
    return this.value;
  }
}

export class FakeFormResponse {
  private answers: FakeItemResponse[] = [];
  private id: string | null = null;
  private timestamp: Date | null = null;

  constructor(private readonly form: FakeForm) {}

  withItemResponse(response: FakeItemResponse): this {
    if (this.id !== null) throw new Error('Cannot modify a submitted response.');
    this.answers = this.answers.filter((a) => a.item !== response.item).concat([response]);
    return this;
  }

  submit(): this {
    if (this.id !== null) throw new Error('This response has already been submitted.');
    if (this.form.limitOneResponse) throw new Error('Sorry, the form response could not be submitted.');
    if (this.form.app.failSubmits > 0) {
      this.form.app.failSubmits -= 1;
      throw new Error('Sorry, the form response could not be submitted. Please wait a few minutes and try again.');
    }
    if (!this.form.published || !this.form.accepting) throw new Error('This form is not accepting responses.');
    this.id = this.form.app.nextResponseId();
    this.timestamp = new Date(this.form.app.nowMs());
    this.form.responses.push(this);
    return this;
  }

  getId(): string | null {
    return this.id;
  }

  getTimestamp(): Date | null {
    return this.timestamp;
  }

  /** 設問の並び順で返す。未回答の記述式は空文字で含め、未回答の選択式は含めない（公式資料の記述どおり）。 */
  getItemResponses(): FakeItemResponse[] {
    const out: FakeItemResponse[] = [];
    for (const item of this.form.items) {
      const answered = this.answers.filter((a) => a.item === item)[0];
      if (answered) out.push(answered);
      else if (item.type === 'TEXT' || item.type === 'PARAGRAPH_TEXT') out.push(new FakeItemResponse(item, ''));
    }
    return out;
  }

  toPrefilledUrl(): string {
    // 実際の事前入力 URL と同じく、空白は + で表す
    const params = this.answers.map((a) => 'entry.' + a.item.entryId + '=' + encodeURIComponent(a.value).replace(/%20/g, '+'));
    return 'https://docs.google.com/forms/d/e/' + this.form.publishedId + '/viewform?usp=pp_url&' + params.join('&');
  }
}

export class FakeForm {
  readonly items: FakeItem[] = [];
  responses: FakeFormResponse[] = [];
  description = '';
  confirmationMessage = '';
  collectEmail = false;
  limitOneResponse = false;
  published: boolean;
  accepting: boolean;
  readonly publishedId: string;
  private itemCounter = 0;

  constructor(
    readonly app: FakeFormApp,
    readonly id: string,
    public title: string,
    published: boolean,
  ) {
    this.published = published;
    this.accepting = published;
    this.publishedId = 'pub-' + id;
  }

  getId(): string {
    return this.id;
  }

  getTitle(): string {
    return this.title;
  }

  getEditUrl(): string {
    return 'https://docs.google.com/forms/d/' + this.id + '/edit';
  }

  getPublishedUrl(): string {
    return 'https://docs.google.com/forms/d/e/' + this.publishedId + '/viewform';
  }

  setDescription(text: string): this {
    this.description = text;
    return this;
  }

  setConfirmationMessage(text: string): this {
    this.confirmationMessage = text;
    return this;
  }

  setCollectEmail(collect: boolean): this {
    if (this.app.failOptionalSetters) throw new Error('This operation is not supported.');
    this.collectEmail = collect;
    return this;
  }

  setAllowResponseEdits(_enabled: boolean): this {
    if (this.app.failOptionalSetters) throw new Error('This operation is not supported.');
    return this;
  }

  setShowLinkToRespondAgain(_enabled: boolean): this {
    if (this.app.failOptionalSetters) throw new Error('This operation is not supported.');
    return this;
  }

  setLimitOneResponsePerUser(enabled: boolean): this {
    this.limitOneResponse = enabled;
    return this;
  }

  supportsAdvancedResponderPermissions(): boolean {
    return true;
  }

  isPublished(): boolean {
    return this.published;
  }

  setPublished(enabled: boolean): this {
    this.published = enabled;
    // 公開状態を変えると、受付状態も上書きされる
    this.accepting = enabled;
    return this;
  }

  isAcceptingResponses(): boolean {
    return this.accepting;
  }

  setAcceptingResponses(enabled: boolean): this {
    if (enabled && !this.published) throw new Error('Cannot enable accepting responses on an unpublished form.');
    this.accepting = enabled;
    return this;
  }

  getItems(): FakeItem[] {
    return this.items.slice();
  }

  private add(type: ItemType): FakeItem {
    this.itemCounter += 1;
    const item = new FakeItem(this, type, this.itemCounter);
    this.items.push(item);
    return item;
  }

  addTextItem(): FakeItem {
    return this.add('TEXT');
  }

  addParagraphTextItem(): FakeItem {
    return this.add('PARAGRAPH_TEXT');
  }

  addMultipleChoiceItem(): FakeItem {
    return this.add('MULTIPLE_CHOICE');
  }

  addListItem(): FakeItem {
    return this.add('LIST');
  }

  createResponse(): FakeFormResponse {
    return new FakeFormResponse(this);
  }

  deleteResponse(responseId: string): this {
    const before = this.responses.length;
    this.responses = this.responses.filter((r) => r.getId() !== responseId);
    if (this.responses.length === before) throw new Error('No response with ID ' + responseId + ' exists for this form.');
    return this;
  }

  getResponses(timestamp?: Date): FakeFormResponse[] {
    if (!timestamp) return this.responses.slice();
    return this.responses.filter((r) => (r.getTimestamp() as Date).getTime() >= timestamp.getTime());
  }

  // ---- テスト用の補助 ----

  item(title: string): FakeItem {
    const item = this.items.filter((i) => i.title === title)[0];
    if (!item) throw new Error('設問「' + title + '」がありません');
    return item;
  }

  /** 回答を「設問タイトル → 値」の一覧にする。 */
  answers(): Record<string, string>[] {
    return this.responses.map((r) => {
      const out: Record<string, string> = {};
      for (const a of r.getItemResponses()) out[a.item.title] = a.value;
      return out;
    });
  }

  /** メンバーが事前入力 URL を開いて送信した想定。overrides は開いたあとで書き換えた設問。 */
  submitFromUrl(url: string, overrides: Record<string, string> = {}): void {
    const at = url.indexOf('?');
    if (url.slice(0, at) !== this.getPublishedUrl()) throw new Error('このフォームの URL ではありません: ' + url);
    if (!this.published || !this.accepting) throw new Error('このフォームは回答を受け付けていません');
    const response = this.createResponse();
    const values: Record<string, string> = {};
    for (const pair of url.slice(at + 1).split('&')) {
      const eq = pair.indexOf('=');
      const item = this.items.filter((i) => 'entry.' + i.entryId === pair.slice(0, eq))[0];
      if (item) values[item.title] = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
    }
    for (const title of Object.keys(overrides)) values[title] = overrides[title] as string;
    for (const title of Object.keys(values)) {
      if (values[title] !== '') response.withItemResponse(this.item(title).createResponse(values[title]));
    }
    response.submit();
  }
}

export class FakeFormApp {
  readonly ItemType = ITEM_TYPES;
  readonly forms: Record<string, FakeForm> = {};
  failSubmits = 0;
  /** true にすると、公開状態を指定した作成（引数 2 つ）を例外にする。 */
  rejectPublishArgument = false;
  /** true にすると、補助的な設定（メール収集の設定など）を例外にする。 */
  failOptionalSetters = false;
  private counter = 0;
  private responseCounter = 0;

  constructor(readonly nowMs: () => number) {}

  nextResponseId(): string {
    this.responseCounter += 1;
    return 'response-' + this.responseCounter;
  }

  create(title: string, isPublished?: boolean): FakeForm {
    if (typeof title !== 'string' || title === '') throw new Error('Invalid argument: title');
    if (isPublished !== undefined && this.rejectPublishArgument) throw new Error('The parameters (String,Boolean) don\'t match the method signature for FormApp.create.');
    this.counter += 1;
    // 公開状態を指定しない作成は「未公開」とする（指定しなくても動く、という前提を置かないため）
    const form = new FakeForm(this, 'form-id-' + this.counter, title, isPublished === true);
    this.forms[form.id] = form;
    return form;
  }

  openById(id: string): FakeForm {
    const form = this.forms[id];
    if (!form) throw new Error('No item with the given ID could be found, or you do not have permission to access it.');
    return form;
  }

  all(): FakeForm[] {
    return Object.keys(this.forms).map((id) => this.forms[id] as FakeForm);
  }
}

// ---------------------------------------------------------------------------
// そのほかのサービス
// ---------------------------------------------------------------------------

function formatDate(date: Date, timeZone: string, pattern: string): string {
  const local = FakeClock.format(date.getTime(), timeZone);
  const map: Record<string, string> = {
    yyyy: local.slice(0, 4),
    MM: local.slice(5, 7),
    dd: local.slice(8, 10),
    HH: local.slice(11, 13),
    mm: local.slice(14, 16),
    ss: local.slice(17, 19),
  };
  let out = '';
  let i = 0;
  while (i < pattern.length) {
    if (pattern.charAt(i) === "'") {
      const end = pattern.indexOf("'", i + 1);
      out += pattern.slice(i + 1, end);
      i = end + 1;
      continue;
    }
    const token = ['yyyy', 'MM', 'dd', 'HH', 'mm', 'ss'].filter((t) => pattern.slice(i, i + t.length) === t)[0];
    if (token) {
      out += map[token];
      i += token.length;
    } else {
      out += pattern.charAt(i);
      i += 1;
    }
  }
  return out;
}

export interface GasWorld {
  memory: MemoryWorld;
  line: FakeLine;
  clock: FakeClock;
  sheets: FakeSpreadsheetApp;
  forms: FakeFormApp;
  ui: FakeUi;
  props: Record<string, string>;
  cache: Map<string, { value: string; expires: number }>;
  triggers: { handler: string; minutes: number }[];
  /** 実行ログ（console）に出た内容。 */
  logs: { level: string; text: string }[];
  /** 「してはいけないこと」をした記録（ロック解放前に flush していない、など）。 */
  violations: string[];
  /** true にすると、排他ロックを取れない状況を再現する。 */
  lock: { busy: boolean };
  /** Apps Script のグローバル関数を呼ぶ。 */
  call(name: string, ...args: unknown[]): unknown;
  /** Webhook を届ける（key を省くと正しい鍵を付ける）。返り値は doPost の戻り値（何も返さない設定では undefined）。 */
  post(body: string, key?: string): { kind: string; content: string } | undefined;
  /** スプレッドシート（setup のあとで使える）。 */
  book(): FakeSpreadsheet;
  /** 会話を進めるドライバ（Webhook は doPost へ届く）。 */
  driver: LineDriver;
  /** グローバルに公開されている関数名。 */
  globalFunctions(): string[];
}

/** dist/Code.js を読み込み、代役のサービスの上で動かせる状態にする。 */
export function loadBundle(startLocal = '2026-11-28T10:00:00'): GasWorld {
  const memory = createMemoryWorld(startLocal);
  const clock = memory.clock;
  const line = memory.line;
  const sheets = new FakeSpreadsheetApp();
  const forms = new FakeFormApp(() => clock.nowMs());
  const props: Record<string, string> = {};
  const cache = new Map<string, { value: string; expires: number }>();
  const triggers: { handler: string; minutes: number }[] = [];
  const logs: { level: string; text: string }[] = [];
  const violations: string[] = [];
  const lock = { busy: false };
  sheets.onViolation = (message) => violations.push(message);

  // new Date() と Date.now() が代役の時計に従うようにする
  const RealDate = Date;
  class ClockDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(clock.nowMs());
      else super(...(args as [number]));
    }

    static override now(): number {
      return clock.nowMs();
    }
  }

  const capture = (level: string) => (...args: unknown[]) => {
    logs.push({ level, text: args.map((a) => String(a)).join(' ') });
  };

  let held = false;
  const globals: Record<string, unknown> = {
    Date: ClockDate,
    console: { log: capture('log'), info: capture('info'), warn: capture('warn'), error: capture('error') },
    SpreadsheetApp: sheets,
    FormApp: forms,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperties: () => ({ ...props }),
        getProperty: (key: string) => (key in props ? props[key] : null),
        setProperty: (key: string, value: string) => {
          props[key] = String(value);
        },
        deleteProperty: (key: string) => {
          delete props[key];
        },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (key: string) => {
          const item = cache.get(key);
          if (!item || item.expires <= clock.nowMs()) return null;
          return item.value;
        },
        put: (key: string, value: string, seconds = 600) => {
          if (key.length > 250) throw new Error('Argument too large: key');
          if (value.length * 3 > 100 * 1024) throw new Error('Argument too large: value');
          if (seconds < 1 || seconds > 21600) throw new Error('Invalid argument: expirationInSeconds');
          cache.set(key, { value, expires: clock.nowMs() + seconds * 1000 });
        },
        remove: (key: string) => {
          cache.delete(key);
        },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: (_ms: number) => {
          if (lock.busy || held) return false;
          held = true;
          sheets.lockHeld = true;
          sheets.flushedSinceLock = false;
          sheets.readBeforeFlush = false;
          return true;
        },
        releaseLock: () => {
          if (held && sheets.dirty) violations.push('ロックを解放する前に SpreadsheetApp.flush() を呼んでいません');
          held = false;
          sheets.lockHeld = false;
        },
        hasLock: () => held,
      }),
    },
    Utilities: {
      Charset: { UTF_8: 'UTF_8', US_ASCII: 'US_ASCII' },
      formatDate,
      getUuid: () => randomUUID(),
      sleep: (ms: number) => {
        clock.advance(ms / 60000);
      },
      computeHmacSha256Signature: (value: string, key: string, charset?: string) => {
        if (charset !== 'UTF_8') violations.push('computeHmacSha256Signature に UTF_8 を指定していません');
        const digest = createHmac('sha256', key).update(value, 'utf8').digest();
        // Apps Script の Byte[] と同じく、符号付き（-128〜127）で返す
        return Array.from(digest).map((b) => (b > 127 ? b - 256 : b));
      },
    },
    UrlFetchApp: {
      fetch: (url: string, options: { method?: string; headers?: Record<string, string>; payload?: string; contentType?: string; muteHttpExceptions?: boolean } = {}) => {
        const headers: Record<string, string> = { ...(options.headers ?? {}) };
        if (options.payload !== undefined) headers['Content-Type'] = options.contentType ?? 'application/x-www-form-urlencoded';
        if (options.payload !== undefined && headers['Content-Type'] !== 'application/json') {
          violations.push('LINE API へ JSON 以外の Content-Type で送信しています: ' + headers['Content-Type']);
        }
        const res = line.request({
          method: (options.method ?? 'get').toUpperCase() as 'GET' | 'POST' | 'PUT' | 'DELETE',
          url,
          headers,
          body: options.payload,
        });
        if (!options.muteHttpExceptions && (res.status < 200 || res.status >= 300)) {
          throw new Error('Request failed for ' + url + ' returned code ' + res.status);
        }
        return { getResponseCode: () => res.status, getContentText: () => res.body };
      },
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((t) => ({ getHandlerFunction: () => t.handler, ref: t })),
      deleteTrigger: (trigger: { ref: { handler: string; minutes: number } }) => {
        const at = triggers.indexOf(trigger.ref);
        if (at >= 0) triggers.splice(at, 1);
      },
      newTrigger: (handler: string) => ({
        timeBased: () => ({
          everyMinutes: (minutes: number) => {
            if ([1, 5, 10, 15, 30].indexOf(minutes) < 0) throw new Error('The value you passed to everyMinutes was invalid. It must be one of 1, 5, 10, 15 or 30.');
            return {
              create: () => {
                triggers.push({ handler, minutes });
              },
            };
          },
        }),
      }),
    },
    HtmlService: {
      createHtmlOutput: (content: string) => ({ kind: 'html', content }),
    },
    ContentService: {
      MimeType: { JSON: 'JSON', TEXT: 'TEXT' },
      createTextOutput: (content: string) => {
        // ContentService の出力はリダイレクトになり、LINE からは 200 に見えない
        violations.push('doPost の応答に ContentService を使っています');
        const output = { kind: 'content', content, setMimeType: () => output };
        return output;
      },
    },
    Session: { getScriptTimeZone: () => 'Asia/Tokyo' },
  };

  const context = vm.createContext(globals);
  const code = readFileSync(join(ROOT, 'dist', 'Code.js'), 'utf8');
  vm.runInContext(code, context, { filename: 'Code.js' });

  const call = (name: string, ...args: unknown[]): unknown => {
    const fn = (context as Record<string, unknown>)[name];
    if (typeof fn !== 'function') throw new Error('グローバル関数 ' + name + ' がありません');
    return (fn as (...a: unknown[]) => unknown)(...args);
  };

  const post = (body: string, key?: string): { kind: string; content: string } | undefined => {
    const k = key === undefined ? (props.WEBHOOK_KEY ?? '') : key;
    const event = {
      queryString: k === '' ? null : 'key=' + k,
      parameter: k === '' ? {} : { key: k },
      parameters: k === '' ? {} : { key: [k] },
      contextPath: '',
      contentLength: body.length,
      postData: { length: body.length, type: 'application/json', contents: body, name: 'postData' },
    };
    // ウェブアプリとして実行されている間は、開いているスプレッドシートや画面を使えない
    sheets.webAppContext = true;
    try {
      return call('doPost', event) as { kind: string; content: string } | undefined;
    } finally {
      sheets.webAppContext = false;
    }
  };

  const driver = new LineDriver(memory, (body: string): WebhookReport | null => {
    post(body);
    return null;
  });

  return {
    memory,
    line,
    clock,
    sheets,
    forms,
    ui: sheets.ui,
    props,
    cache,
    triggers,
    logs,
    violations,
    lock,
    call,
    post,
    book: () => sheets.openById(props.SPREADSHEET_ID ?? ''),
    driver,
    globalFunctions: () => Object.keys(context).filter((k) => typeof (context as Record<string, unknown>)[k] === 'function'),
  };
}

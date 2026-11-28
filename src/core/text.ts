/**
 * 文字列ユーティリティ（プラットフォーム非依存）。
 *
 * LINE から届く文字列・LINE プロフィールの表示名は「外部入力」なので、
 * 保存や表示の前に必ずここを通して無害化する。
 */

/** 全角の英数字・記号・空白を半角にする（かな・漢字はそのまま）。 */
export function toHalfWidth(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xff01 && code <= 0xff5e) {
      out += String.fromCharCode(code - 0xfee0);
    } else if (code === 0x3000) {
      out += ' ';
    } else {
      out += input.charAt(i);
    }
  }
  return out;
}

/** コマンド判定用の正規化（半角化・前後の空白除去・連続空白の圧縮・英字の小文字化）。 */
export function normalizeCommand(input: string): string {
  return toHalfWidth(input).replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * 表計算ソフトで数式として解釈されうる先頭文字（= + - @）を全角に置き換える。
 *
 * Google スプレッドシートの Range.setValue は「= で始まる値を数式として解釈する」ため、
 * 利用者が送った文字列をそのまま書き込むと数式インジェクションになりうる。
 * 見た目と意味を保ったまま確実に無害化できるよう、全角記号への置換を採用している。
 */
export function neutralizeFormula(input: string): string {
  if (input.length === 0) return input;
  const map: Record<string, string> = { '=': '＝', '+': '＋', '-': '－', '@': '＠' };
  const replaced = map[input.charAt(0)];
  return replaced === undefined ? input : replaced + input.slice(1);
}

/** サロゲートペアを分断しないように、UTF-16 の長さ max 以内へ切り詰める。 */
export function truncate(input: string, max: number, ellipsis = '…'): string {
  if (max <= 0) return '';
  if (input.length <= max) return input;
  let end = Math.max(0, max - ellipsis.length);
  const last = input.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1;
  return input.slice(0, end) + (max >= ellipsis.length ? ellipsis : '');
}

/** 制御文字を取り除く（keepNewline が true のときは改行だけ残す）。 */
function stripControl(input: string, keepNewline: boolean): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    const isControl = code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f);
    const isInvisible = code === 0x200b || code === 0x200e || code === 0x200f || code === 0xfeff || (code >= 0x202a && code <= 0x202e);
    if (isInvisible) continue;
    // 対になっていないサロゲート（壊れた文字）は取り除く。残すと URL エンコードなどで例外になる
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input.charAt(i) + input.charAt(i + 1);
        i += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    if (isControl) {
      if (code === 0x0a && keepNewline) out += '\n';
      else out += ' ';
    } else {
      out += input.charAt(i);
    }
  }
  return out;
}

/** 1 行の入力（名前・タイトル・場所など）を無害化する。 */
export function cleanSingleLine(input: string, max: number): string {
  const flat = stripControl(String(input), false).replace(/[ 　]+/g, ' ').trim();
  return neutralizeFormula(truncate(flat, max, ''));
}

/** 複数行の入力（コメント・詳細など）を無害化する。 */
export function cleanMultiline(input: string, max: number): string {
  const normalized = String(input).replace(/\r\n?/g, '\n');
  const stripped = stripControl(normalized, true)
    .split('\n')
    .map((line) => line.replace(/[ 　]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return neutralizeFormula(truncate(stripped, max, ''));
}

/** 「はい」「TRUE」などの真偽値表現を解釈する。解釈できなければ null。 */
export function parseBoolean(input: string): boolean | null {
  const s = normalizeCommand(input);
  if (['はい', 'true', 'yes', 'y', 'on', '1', '有効', 'する', '○', 'o'].indexOf(s) >= 0) return true;
  if (['いいえ', 'false', 'no', 'n', 'off', '0', '無効', 'しない', '×', 'x'].indexOf(s) >= 0) return false;
  return null;
}

/** カンマ・読点・改行区切りのリストを配列にする（空要素と重複は除く）。 */
export function parseList(input: string): string[] {
  const out: string[] = [];
  const parts = String(input).split(/[,、，\n]/);
  for (const part of parts) {
    const item = part.trim();
    if (item !== '' && out.indexOf(item) < 0) out.push(item);
  }
  return out;
}

/** 非負整数を解釈する。解釈できなければ null。 */
export function parseNonNegativeInt(input: string): number | null {
  const s = toHalfWidth(String(input)).trim();
  if (!/^\d{1,9}$/.test(s)) return null;
  return Number(s);
}

/** テンプレート中の {name} を値に置き換える（未定義の変数は空文字）。 */
export function fillTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (_whole, name: string) => {
    const value = vars[name];
    return value === undefined ? '' : String(value);
  });
}

/** 名前の一覧を「、」でつなぎ、長すぎる場合は「ほかN名」で打ち切る。 */
export function joinNames(names: string[], maxLength: number): string {
  if (names.length === 0) return '';
  let out = '';
  for (let i = 0; i < names.length; i++) {
    const name = names[i] ?? '';
    const next = out === '' ? name : out + '、' + name;
    const rest = names.length - i - 1;
    const suffix = rest > 0 ? ' ほか' + rest + '名' : '';
    if (next.length + suffix.length > maxLength && out !== '') {
      return out + ' ほか' + (names.length - i) + '名';
    }
    out = next;
  }
  return out;
}

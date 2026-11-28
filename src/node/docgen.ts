/**
 * 設定・シート構成・文面の一覧を、プログラム中の定義から Markdown にする。
 *
 *   npm run docs … docs/configuration.md と docs/messages.md を書き出す
 *
 * 手で書くと実装とずれるので、定義から生成し、テストで「生成結果と一致しているか」を検査する。
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MESSAGE_DEFAULTS } from '../core/messages';
import { LOG_SHEET, TABLES, TABLE_ORDER } from '../core/schema';
import { SETTING_DEFS } from '../core/settings';

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, '<br>');
}

export function renderConfigurationDoc(): string {
  const lines: string[] = [
    '# 設定リファレンス',
    '',
    '> このファイルは `npm run docs` で自動生成されています（元の定義: `src/core/settings.ts` と `src/core/schema.ts`）。',
    '',
    '設定はスプレッドシートの「設定」シートで行います。「値」の列を書き換えると、次に届いたメッセージから反映されます',
    '（編集を検知できなかった場合でも、最長 5 分で反映されます）。値を空欄にすると既定値が使われます。',
    '',
    '「はい / いいえ」は `TRUE` / `FALSE` と書いても同じです。値が正しくない場合は既定値で動作し、',
    'メニューの「設定とイベントを点検」と「ログ」シートに警告が出ます。',
    '',
  ];

  for (const def of SETTING_DEFS) {
    if (def.group !== undefined) {
      lines.push('## ' + def.group);
      lines.push('');
      lines.push('| キー | 既定値 | 選べる値 | 説明 |');
      lines.push('| --- | --- | --- | --- |');
    }
    lines.push(
      '| `' + def.key + '` | ' + (def.def === '' ? '（空欄）' : cell(def.def)) + ' | ' + (def.options ? def.options.join(' / ') : '') + ' | ' + cell(def.desc) + ' |',
    );
    const next = SETTING_DEFS[SETTING_DEFS.indexOf(def) + 1];
    if (!next || next.group !== undefined) lines.push('');
  }

  lines.push('## シートの構成');
  lines.push('');
  lines.push('列は見出しの文字で対応づけているので、列の並べ替えや独自の列の追加は自由です（見出しの文字は変えないでください）。');
  lines.push('「システム」の列はプログラムが書き込みます。通常は編集しません。');
  lines.push('');
  for (const id of TABLE_ORDER) {
    const table = TABLES[id];
    lines.push('### 「' + table.sheetName + '」シート');
    lines.push('');
    lines.push('| 見出し | 編集 | 入力できる値・補足 |');
    lines.push('| --- | --- | --- |');
    for (const column of table.columns) {
      const notes: string[] = [];
      if (column.options) notes.push(column.options.join(' / '));
      if (column.note) notes.push(column.note);
      lines.push('| ' + column.header + ' | ' + (column.system ? 'システム' : '管理者') + ' | ' + cell(notes.join(' ')) + ' |');
    }
    lines.push('');
  }
  lines.push('### 「' + LOG_SHEET.sheetName + '」シート');
  lines.push('');
  lines.push('登録・招待・送信・エラーなどの記録です（見出し: ' + LOG_SHEET.headers.join(' / ') + '）。');
  lines.push('約 ' + LOG_SHEET.maxRows + ' 行を超えると、古い行から自動的に削除されます。');
  lines.push('');
  return lines.join('\n');
}

export function renderMessagesDoc(): string {
  const lines: string[] = [
    '# メッセージ（文面）一覧',
    '',
    '> このファイルは `npm run docs` で自動生成されています（元の定義: `src/core/messages.ts`）。',
    '',
    '利用者に表示する文面は、スプレッドシートの「メッセージ」シートで差し替えられます。',
    '変えたいキーの「カスタム文面」列に文章を入力してください（空欄のキーは「既定の文面」が使われます）。',
    '',
    '- `{name}` のような波かっこは、実行時に値へ置き換わります。使える名前は既定の文面に出てくるものと、どの文面でも使える `{community}`（コミュニティ名）です。',
    '- 改行はセル内改行（Alt+Enter / Option+Enter）か、`\\n` と書いて表します。',
    '- `menu.` と `button.` で始まるキーはボタンの名前です。20 文字を超えた分は切り詰められます。',
    '',
    '| キー | 既定の文面 |',
    '| --- | --- |',
  ];
  for (const key of Object.keys(MESSAGE_DEFAULTS)) {
    lines.push('| `' + key + '` | ' + cell(MESSAGE_DEFAULTS[key] as string) + ' |');
  }
  lines.push('');
  return lines.join('\n');
}

function main(): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  writeFileSync(join(root, 'docs', 'configuration.md'), renderConfigurationDoc());
  writeFileSync(join(root, 'docs', 'messages.md'), renderMessagesDoc());
  console.log('docs/configuration.md と docs/messages.md を書き出しました');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

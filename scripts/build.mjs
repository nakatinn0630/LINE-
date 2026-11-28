// Apps Script 用のファイル（dist/Code.js と dist/appsscript.json）を作る。
//
// Apps Script の V8 ランタイムは ES モジュール（import / export）に対応していないため、
// TypeScript のソースを 1 つのファイルにまとめる（出典: https://developers.google.com/apps-script/guides/v8-runtime ）。
// 同じ資料に「クラスのプライベートフィールドや static フィールドは使えない」とあるので、
// 構文を ES2019 まで下げて出力する。
//
// 出力は入力だけで決まる（日時などを埋め込まない）ので、テストで「dist がソースと一致しているか」を検査できる。

import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const GLOBAL_NAME = 'LineAttendance';

/** src/gas/index.ts で export している関数名（Apps Script のグローバル関数になる）。 */
export function exportedNames() {
  const source = readFileSync(join(root, 'src/gas/index.ts'), 'utf8');
  const match = /export\s*\{([^}]*)\}/.exec(source);
  if (!match) throw new Error('src/gas/index.ts に export { ... } が見つかりません');
  return match[1]
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '')
    .sort();
}

/** dist/Code.js の内容を組み立てて返す。 */
export async function bundle() {
  const result = await build({
    absWorkingDir: root,
    entryPoints: ['src/gas/index.ts'],
    bundle: true,
    format: 'iife',
    globalName: GLOBAL_NAME,
    target: 'es2019',
    charset: 'utf8',
    legalComments: 'none',
    minify: false,
    write: false,
    logLevel: 'silent',
  });
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const header = [
    '/**',
    ' * LINE出欠システム（紹介制コミュニティ向け） v' + pkg.version,
    ' *',
    ' * このファイルは src/ 以下の TypeScript から自動生成されています（npm run build）。',
    ' * 動作を変えたいときは、まずスプレッドシートの「設定」「メッセージ」シートを編集してください。',
    ' * プログラム自体を直す場合は、このファイルではなく src/ を編集してビルドし直します。',
    ' */',
    '',
  ].join('\n');
  // Apps Script がトリガーやメニューから呼び出せるよう、トップレベルの関数として公開する
  const stubs = exportedNames()
    .map((name) => 'function ' + name + '() {\n  return ' + GLOBAL_NAME + '.' + name + '.apply(this, arguments);\n}')
    .join('\n\n');
  return header + result.outputFiles[0].text + '\n' + stubs + '\n';
}

async function main() {
  const code = await bundle();
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'dist/Code.js'), code);
  writeFileSync(join(root, 'dist/appsscript.json'), readFileSync(join(root, 'appsscript.json'), 'utf8'));
  console.log('dist/Code.js を出力しました（' + Math.round(code.length / 1024) + ' KB）');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

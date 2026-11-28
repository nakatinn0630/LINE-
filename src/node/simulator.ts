/**
 * ローカルシミュレータ。
 *
 * LINE や Google のアカウントが無くても、手元の端末で会話の流れを試せる。
 * 本番と同じコア（src/core）を、メモリ内の表・LINE の代役・Google フォームの代役の上で動かす。
 *
 *   npm run simulate            … 対話モード（自分で文字を打って試す）
 *   npm run simulate -- --demo  … 決まった会話を流して結果を表示する
 */

import { createInterface } from 'node:readline';

import { TABLES } from '../core/schema';
import type { TableId } from '../core/ports';
import type { LineAction } from '../core/line/types';
import { describeMessages } from '../core/view';
import { LineDriver } from './driver';
import { createMemoryWorld } from './memory';

interface User {
  name: string;
  id: string;
}

class Simulator {
  readonly driver: LineDriver;
  private readonly users: User[] = [];
  private current: User;
  private readonly out: (line: string) => void;

  constructor(startLocal: string, out: (line: string) => void) {
    this.driver = new LineDriver(createMemoryWorld(startLocal));
    this.driver.world.tables.setSetting('LINE_BOT_BASIC_ID', '@123abcde');
    this.out = out;
    this.current = this.user('管理者');
  }

  /** 名前に対応する利用者（無ければ作る）。 */
  user(name: string): User {
    const found = this.users.filter((u) => u.name === name)[0];
    if (found) return found;
    const id = 'U' + ('00000000000000000000000000000000' + (this.users.length + 1)).slice(-32);
    const created = { name, id };
    this.users.push(created);
    return created;
  }

  private buttons(): LineAction[] {
    return this.driver.actions(this.current.id);
  }

  /** 利用者に届いたメッセージを、番号付きのボタンと一緒に表示する。 */
  private show(delivered: string): void {
    if (delivered === '') {
      this.out('  （返信なし）');
      return;
    }
    const text = describeMessages(this.driver.lastMessages(this.current.id), false);
    for (const line of text.split('\n')) this.out('  │ ' + line);
    const buttons = this.buttons();
    if (buttons.length > 0) {
      this.out('  └ ボタン: ' + buttons.map((b, i) => i + 1 + ')' + b.label).join('  '));
    }
  }

  private printTable(table: TableId): void {
    const rows = this.driver.world.tables.rows(table).map((row) => {
      const compact: Record<string, string> = {};
      for (const key of Object.keys(row)) {
        const value = row[key] ?? '';
        if (value !== '') compact[key] = value.length > 40 ? value.slice(0, 40) + '…' : value;
      }
      return compact;
    });
    this.out('【' + TABLES[table].sheetName + '】' + rows.length + ' 行');
    for (const row of rows) this.out('  ' + JSON.stringify(row));
  }

  private printForms(): void {
    const forms = this.driver.world.forms.forms;
    const ids = Object.keys(forms);
    if (ids.length === 0) this.out('（Google フォームはまだ作られていません）');
    for (const id of ids) {
      const form = forms[id];
      if (!form) continue;
      this.out('【Googleフォーム】' + form.title + (form.accepting ? '' : '（締切済み）'));
      this.out('  設問: ' + form.items.map((i) => i.title).join(' / '));
      if (form.responses.length === 0) this.out('  回答: なし');
      for (const response of form.responses) this.out('  回答: ' + JSON.stringify(response.values));
    }
  }

  help(): void {
    this.out(
      [
        '使い方:',
        '  文字をそのまま入力     … いまの利用者として LINE で送信',
        '  数字（1, 2, …）        … 直前のメッセージのボタンを押す',
        '  /user 名前             … 利用者を切り替える（初めての名前なら新しい人）',
        '  /follow                … 友だち追加する',
        '  /block                 … ブロックする',
        '  /code                  … 管理者登録コードを発行して表示',
        '  /event タイトル 日付 [開始時刻] [場所] … 「イベント」シートに行を追加（例: /event 12月定例会 2026-12-10 19:00 渋谷）',
        '  /set キー 値           … 「設定」シートの値を変更（例: /set FORM_OUTPUT_MODE フォームで回答）',
        '  /run                   … 定期実行を行う（フォームへの送信・取り込み・自動送信）',
        '  /forms                 … Google フォーム（代役）の中身を表示',
        '  /sheet 名前            … シートの中身を表示（設定 / イベント / メンバー / 紹介コード / 出欠）',
        '  /open 番号             … リンクのボタンが事前入力フォームなら、そのフォームを送信した想定にする',
        '  /time +分 または 日時  … 時計を進める（例: /time +60, /time 2026-12-08T09:00）',
        '  /help, /quit',
      ].join('\n'),
    );
  }

  /** 1 行の入力を処理する。終了するときは false。 */
  handle(input: string): boolean {
    const line = input.trim();
    if (line === '') return true;
    const d = this.driver;
    const me = this.current;

    if (line.charAt(0) !== '/') {
      if (/^\d{1,2}$/.test(line)) {
        const action = this.buttons()[Number(line) - 1];
        if (!action) {
          this.out('その番号のボタンはありません。');
          return true;
        }
        if (action.type === 'uri') {
          this.out('  （リンク）' + action.uri);
          return true;
        }
        if (action.type === 'datetimepicker') {
          this.out('日時選択のボタンです。「2026-12-10 19:00」のように文字で送ってください。');
          return true;
        }
        this.out('[' + me.name + '] ▶ ' + action.label);
        this.show(d.perform(me.id, action));
        return true;
      }
      this.out('[' + me.name + '] ' + line);
      this.show(d.say(me.id, line));
      return true;
    }

    const [command, ...args] = line.slice(1).split(/\s+/);
    switch (command) {
      case 'quit':
      case 'exit':
        return false;
      case 'help':
        this.help();
        break;
      case 'user':
        if (!args[0]) {
          this.out('利用者: ' + this.users.map((u) => (u === me ? '*' : '') + u.name).join(', '));
        } else {
          this.current = this.user(args[0]);
          this.out('利用者を「' + this.current.name + '」に切り替えました。');
        }
        break;
      case 'follow':
        this.out('[' + me.name + '] （友だち追加）');
        this.show(d.follow(me.id, me.name));
        break;
      case 'block':
        d.unfollow(me.id);
        this.out('[' + me.name + '] （ブロック）');
        break;
      case 'code':
        this.out('管理者登録コード: ' + d.app.issueAdminInvite().display);
        break;
      case 'event': {
        const [title, date, start, place] = args;
        if (!title || !date) {
          this.out('例: /event 12月定例会 2026-12-10 19:00 渋谷');
          break;
        }
        d.world.tables.addRow('events', { タイトル: title, 開催日: date, 開始時刻: start ?? '', 場所: place ?? '' });
        this.out('「イベント」シートに追加しました: ' + title + ' ' + date);
        break;
      }
      case 'set':
        if (!args[0]) {
          this.out('例: /set COMMUNITY_NAME 経営者勉強会');
          break;
        }
        d.world.tables.setSetting(args[0], args.slice(1).join(' '));
        this.out('設定を変更しました: ' + args[0] + ' = ' + args.slice(1).join(' '));
        break;
      case 'run': {
        const report = d.app.runScheduler(true);
        this.out('定期実行: フォーム作成 ' + report.formsCreated + ' 件 / フォームへ送信 ' + report.synced + ' 件 / フォームから取込 ' + report.pulled + ' 件' +
          (report.announced.length > 0 ? ' / 自動案内 ' + report.announced.join(',') : '') +
          (report.reminded.length > 0 ? ' / 自動リマインド ' + report.reminded.join(',') : ''));
        break;
      }
      case 'forms':
        this.printForms();
        break;
      case 'sheet': {
        const ids = Object.keys(TABLES) as TableId[];
        const table = ids.filter((id) => TABLES[id].sheetName === args[0] || id === args[0])[0];
        if (!table) this.out('シート名: ' + ids.map((id) => TABLES[id].sheetName).join(' / '));
        else this.printTable(table);
        break;
      }
      case 'open': {
        const action = this.buttons()[Number(args[0]) - 1];
        if (!action || action.type !== 'uri' || action.uri.indexOf('/viewform?') < 0) {
          this.out('その番号は、事前入力フォームへのリンクではありません。');
          break;
        }
        d.world.forms.submitFromUrl(action.uri);
        this.out('[' + me.name + '] （Google フォームを開いて「送信」を押した）');
        break;
      }
      case 'time': {
        const value = args[0] ?? '';
        if (/^\+\d+$/.test(value)) d.world.clock.advance(Number(value.slice(1)));
        else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) d.world.clock.set(value.length === 16 ? value + ':00' : value);
        else {
          this.out('例: /time +60 または /time 2026-12-08T09:00');
          break;
        }
        this.out('現在時刻: ' + d.world.clock.toLocal(d.world.clock.nowMs(), 'Asia/Tokyo').replace('T', ' '));
        break;
      }
      default:
        this.out('不明なコマンドです。/help で使い方を表示します。');
    }
    return true;
  }
}

/** 決まった会話を流す（README の実行例もこの出力）。 */
function demo(): void {
  const sim = new Simulator('2026-11-28T10:00:00', (line) => console.log(line));
  const run = (input: string): void => {
    if (input.charAt(0) === '/' || input.charAt(0) === '#') console.log('\n$ ' + input);
    else console.log('');
    if (input.charAt(0) !== '#') sim.handle(input);
  };
  const adminCode = sim.driver.app.issueAdminInvite().display;

  run('# ---- 管理者の登録（初期セットアップで発行された管理者登録コードを使う） ----');
  run('/follow');
  run(adminCode);
  run('管理 太郎');
  run('/event 12月定例会 2026-12-10 19:00 渋谷カンファレンスルーム');

  run('# ---- 紹介（管理者が紹介コードを発行し、紹介された人が登録する） ----');
  run('招待');
  const invite = /[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}/.exec(sim.driver.lastText(sim.user('管理者').id));
  run('/user 花子');
  run('/follow');
  run(invite ? invite[0] : '');
  run('山田 花子');

  run('# ---- 次回開催の確認と出欠回答（LINE が入力） ----');
  run('次回');
  run('1');
  run('出欠確認');

  run('# ---- Google フォームへの出力（定期実行で送信される） ----');
  run('/run');
  run('/forms');
  run('/sheet 出欠');

  run('# ---- 管理者による集計 ----');
  run('/user 管理者');
  run('集計');
}

function interactive(): void {
  const sim = new Simulator('2026-11-28T10:00:00', (line) => console.log(line));
  console.log('LINE出欠システム ローカルシミュレータ（/help で使い方、/quit で終了）');
  console.log('最初の利用者は「管理者」です。次の順に試すと一通り動かせます:');
  console.log('  /follow → 管理者登録コード「' + sim.driver.app.issueAdminInvite().display + '」を送信 → 名前を送信');
  console.log('  /event 12月定例会 2026-12-10 19:00 渋谷 → 次回 → 1（出席）→ /run → /forms');
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  rl.prompt();
  rl.on('line', (line) => {
    let keep = true;
    try {
      keep = sim.handle(line);
    } catch (err) {
      console.log('エラー: ' + (err instanceof Error ? err.message : String(err)));
    }
    if (!keep) {
      rl.close();
      return;
    }
    rl.prompt();
  });
}

if (process.argv.indexOf('--demo') >= 0) demo();
else interactive();

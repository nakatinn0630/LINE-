/**
 * 1 回の実行（Webhook 1 件・定期実行 1 回）のあいだ共有する文脈。
 * 設定・文面・ストア・LINE クライアント・現在時刻をまとめて持つ。
 */

import { toSheetTimestamp } from './datetime';
import { LineApiError, LineClient } from './line/client';
import type { LineAction, LineMessage } from './line/types';
import { Messages } from './messages';
import type { Ports } from './ports';
import { Sessions } from './session';
import { parseSettings } from './settings';
import type { CommandId, Settings } from './settings';
import { Store } from './store';
import { neutralizeFormula, truncate } from './text';
import type { LogLevel, Member } from './types';
import { messageAction, renderViews } from './view';
import type { View } from './view';

export class Context {
  readonly store: Store;
  readonly settings: Settings;
  readonly settingsWarnings: string[];
  readonly msg: Messages;
  readonly line: LineClient;
  readonly sessions: Sessions;
  /** この実行を開始した時刻（エポックミリ秒）。 */
  readonly startedMs: number;
  /** この実行を開始した時刻のローカル日時 "YYYY-MM-DDTHH:mm:ss"。 */
  readonly now: string;
  /** 今日の日付 "YYYY-MM-DD"。 */
  readonly today: string;

  constructor(readonly ports: Ports) {
    this.store = new Store(ports.tables, ports.lock);
    const parsed = parseSettings(this.store.readSettings());
    this.settings = parsed.settings;
    this.settingsWarnings = parsed.warnings;
    this.msg = new Messages(this.store.readMessageOverrides(), { community: this.settings.communityName });
    this.line = new LineClient(ports.http, ports.secrets.lineChannelAccessToken, ports.random);
    this.sessions = new Sessions(ports.cache);
    this.startedMs = ports.clock.nowMs();
    this.now = ports.clock.toLocal(this.startedMs, this.settings.timeZone);
    this.today = this.now.slice(0, 10);
  }

  /** 現在時刻（分単位）"YYYY-MM-DDTHH:mm"。 */
  nowMinute(): string {
    return this.now.slice(0, 16);
  }

  /** シートに記録する現在時刻 "YYYY-MM-DD HH:mm:ss"。 */
  stamp(): string {
    return toSheetTimestamp(this.ports.clock.toLocal(this.ports.clock.nowMs(), this.settings.timeZone));
  }

  /** この実行を開始してからの経過ミリ秒。 */
  elapsedMs(): number {
    return this.ports.clock.nowMs() - this.startedMs;
  }

  log(level: LogLevel, kind: string, who: string, message: string): void {
    try {
      this.ports.logs.write(
        { level, kind, who, message: neutralizeFormula(truncate(message, 1000)) },
        this.stamp(),
      );
    } catch (_err) {
      // ログの書き込み失敗で本処理を止めない
    }
  }

  render(views: View[], menu: LineAction[]): LineMessage[] {
    return renderViews(views, menu, { style: this.settings.messageStyle, themeColor: this.settings.themeColor });
  }

  /**
   * 応答メッセージを送る。成功したら true。
   * カード表示（Flex Message）が拒否された場合は、テキスト表示に切り替えて 1 回だけ再送する。
   */
  reply(replyToken: string | undefined, views: View[], menu: LineAction[]): boolean {
    if (replyToken === undefined || replyToken === '') return false;
    const messages = this.render(views, menu);
    if (messages.length === 0) return false;
    try {
      this.line.reply(replyToken, messages);
      return true;
    } catch (err) {
      const retryAsText = err instanceof LineApiError && err.status === 400 && this.settings.messageStyle === 'flex';
      this.log(retryAsText ? 'WARN' : 'ERROR', 'line', '', '応答メッセージの送信に失敗しました: ' + describeError(err));
      if (!retryAsText) return false;
    }
    try {
      this.line.reply(replyToken, renderViews(views, menu, { style: 'text', themeColor: this.settings.themeColor }));
      return true;
    } catch (err) {
      this.log('ERROR', 'line', '', 'テキスト表示での再送にも失敗しました: ' + describeError(err));
      return false;
    }
  }

  /** 1 人にプッシュメッセージを送る（通数に数えられる）。成功したら true。 */
  push(lineUserId: string, views: View[], menu: LineAction[]): boolean {
    const messages = this.render(views, menu);
    if (messages.length === 0) return false;
    try {
      this.line.push(lineUserId, messages);
      return true;
    } catch (err) {
      this.log('ERROR', 'line', lineUserId, 'プッシュメッセージの送信に失敗しました: ' + describeError(err));
      return false;
    }
  }

  /** コマンドを呼び出すメニューボタン（押すとそのコマンドの言葉が送信される）。 */
  commandAction(id: CommandId, labelKey: string): LineAction | null {
    const keyword = this.settings.keywords[id][0];
    if (keyword === undefined) return null;
    return messageAction(this.msg.t(labelKey), keyword);
  }

  /** メンバー向けのメニュー（クイックリプライ）。 */
  memberMenu(member: Member): LineAction[] {
    const items: (LineAction | null)[] = [
      this.commandAction('next', 'menu.next'),
      this.commandAction('status', 'menu.status'),
      this.commandAction('list', 'menu.list'),
    ];
    if (this.settings.memberCanInvite || member.role === 'admin') items.push(this.commandAction('invite', 'menu.invite'));
    if (member.role === 'admin') items.push(this.commandAction('admin', 'menu.admin'));
    items.push(this.commandAction('help', 'menu.help'));
    return items.filter((a): a is LineAction => a !== null);
  }

  /** 管理者向けのメニュー。 */
  adminMenu(): LineAction[] {
    const items: (LineAction | null)[] = [
      this.commandAction('adminSummary', 'menu.adminSummary'),
      this.commandAction('adminAnnounce', 'menu.adminAnnounce'),
      this.commandAction('adminRemind', 'menu.adminRemind'),
      this.commandAction('adminCreate', 'menu.adminCreate'),
      this.commandAction('adminMembers', 'menu.adminMembers'),
    ];
    if (this.settings.requireApproval) items.push(this.commandAction('adminPending', 'menu.adminPending'));
    items.push(this.commandAction('help', 'menu.help'));
    return items.filter((a): a is LineAction => a !== null);
  }
}

/** 例外を記録用の短い文字列にする。 */
export function describeError(err: unknown): string {
  if (err instanceof Error) return err.name + ': ' + err.message;
  return String(err);
}

/**
 * LINE の利用者になりきってアプリを操作するドライバ（テストとローカルシミュレータ用）。
 *
 * 「友だち追加する」「文字を送る」「ボタンを押す」といった操作を Webhook のイベントに変換して
 * アプリへ渡し、返ってきたメッセージとボタンを取り出せるようにする。
 */

import { App } from '../core/app';
import type { WebhookReport } from '../core/app';
import type { FlexBubble, FlexComponent, LineAction, LineEvent, LineMessage } from '../core/line/types';
import { describeMessages } from '../core/view';
import { createMemoryWorld } from './memory';
import type { MemoryWorld } from './memory';

/** メッセージに含まれる操作（カードのボタンとクイックリプライ）を、表示順に取り出す。 */
export function actionsOf(messages: LineMessage[]): LineAction[] {
  const out: LineAction[] = [];
  const walk = (component: FlexComponent): void => {
    if (component.type === 'button') out.push(component.action);
    else if (component.type === 'box') component.contents.forEach(walk);
  };
  const bubble = (b: FlexBubble): void => {
    walk(b.body);
    if (b.footer) walk(b.footer);
  };
  for (const message of messages) {
    if (message.type === 'flex') {
      if (message.contents.type === 'bubble') bubble(message.contents);
      else message.contents.contents.forEach(bubble);
    }
    if (message.quickReply) message.quickReply.items.forEach((item) => out.push(item.action));
  }
  return out;
}

export class LineDriver {
  readonly world: MemoryWorld;
  readonly app: App;
  /** 最後の Webhook 処理の結果。 */
  lastReport: WebhookReport | null = null;
  private eventCounter = 0;
  private readonly transport: ((body: string) => WebhookReport | null) | null;

  /**
   * transport を渡すと、Webhook の本文をアプリへ直接渡す代わりにその関数へ渡す
   * （Apps Script 用にまとめたファイルの doPost を呼ぶテストで使う）。
   */
  constructor(world: MemoryWorld = createMemoryWorld(), transport: ((body: string) => WebhookReport | null) | null = null) {
    this.world = world;
    this.app = new App(world.ports);
    this.transport = transport;
  }

  /** Webhook のイベントを組み立てる。 */
  event(userId: string, type: string, extra: Partial<LineEvent> = {}): LineEvent {
    this.eventCounter += 1;
    const ev: LineEvent = {
      type,
      mode: 'active',
      timestamp: this.world.clock.nowMs(),
      source: { type: 'user', userId },
      webhookEventId: '01TESTEVENT' + ('000000' + this.eventCounter).slice(-6),
      deliveryContext: { isRedelivery: false },
      ...extra,
    };
    if (type !== 'unfollow' && ev.replyToken === undefined) ev.replyToken = this.world.line.issueReplyToken(userId);
    return ev;
  }

  /** イベントをアプリへ渡す。 */
  deliver(events: LineEvent[]): WebhookReport {
    const body = JSON.stringify({ destination: this.world.line.botInfo.userId, events });
    this.lastReport = this.transport ? this.transport(body) : this.app.handleWebhook(body);
    return this.lastReport ?? { ok: true, events: events.length, handled: 0, errors: 0 };
  }

  /** 友だち追加。返り値は届いたメッセージの文字表現。 */
  follow(userId: string, displayName?: string): string {
    if (displayName !== undefined) this.world.line.profiles[userId] = displayName;
    return this.send(userId, this.event(userId, 'follow', { follow: { isUnblocked: false } } as Partial<LineEvent>));
  }

  /** ブロック。 */
  unfollow(userId: string): void {
    this.deliver([this.event(userId, 'unfollow')]);
  }

  /** 文字を送る。 */
  say(userId: string, text: string): string {
    return this.send(userId, this.event(userId, 'message', { message: { type: 'text', id: String(this.eventCounter), text } }));
  }

  /** スタンプなど、文字以外を送る。 */
  sticker(userId: string): string {
    return this.send(userId, this.event(userId, 'message', { message: { type: 'sticker', id: String(this.eventCounter) } }));
  }

  /** ポストバック（ボタン押下）を直接送る。 */
  postback(userId: string, data: string, params?: { date?: string; time?: string; datetime?: string }): string {
    const postback = params ? { data, params } : { data };
    return this.send(userId, this.event(userId, 'postback', { postback }));
  }

  private send(userId: string, ev: LineEvent): string {
    const before = this.world.line.sent.length;
    this.deliver([ev]);
    const added = this.world.line.sent.slice(before).filter((s) => s.to.indexOf(userId) >= 0);
    return added.map((s) => describeMessages(s.messages)).join('\n\n');
  }

  /** userId に最後に届いたメッセージ。 */
  lastMessages(userId: string): LineMessage[] {
    const last = this.world.line.lastTo(userId);
    return last ? last.messages : [];
  }

  /** userId に最後に届いたメッセージの文字表現。 */
  lastText(userId: string): string {
    return describeMessages(this.lastMessages(userId));
  }

  /** userId に最後に届いたメッセージのボタン一覧。 */
  actions(userId: string): LineAction[] {
    return actionsOf(this.lastMessages(userId));
  }

  /** ラベルが一致するボタンを探す（同じラベルが複数あるときは nth 番目）。 */
  findAction(userId: string, label: string, nth = 0): LineAction {
    const matches = this.actions(userId).filter((a) => a.label === label);
    const action = matches[nth];
    if (!action) {
      const labels = this.actions(userId).map((a) => a.label).join(' / ');
      throw new Error('ボタン「' + label + '」が見つかりません。表示中のボタン: ' + (labels || '(なし)'));
    }
    return action;
  }

  /** 操作を実行する（ボタンを押したのと同じ Webhook を届ける）。URI のボタンは URL を返すだけ。 */
  perform(userId: string, action: LineAction, datetime?: string): string {
    switch (action.type) {
      case 'postback':
        return this.postback(userId, action.data);
      case 'message':
        return this.say(userId, action.text);
      case 'datetimepicker':
        if (datetime === undefined) throw new Error('日時選択のボタンには日時を指定してください');
        return this.postback(userId, action.data, { datetime });
      case 'uri':
        return action.uri;
    }
  }

  /** 最後に届いたメッセージのボタンを押す。 */
  tap(userId: string, label: string, nth = 0): string {
    return this.perform(userId, this.findAction(userId, label, nth));
  }

  /** 日時選択のボタンを押して日時を選ぶ。 */
  pickDateTime(userId: string, label: string, datetime: string): string {
    return this.perform(userId, this.findAction(userId, label), datetime);
  }

  /** リンクのボタンの URL。 */
  uriOf(userId: string, label: string, nth = 0): string {
    const action = this.findAction(userId, label, nth);
    if (action.type !== 'uri') throw new Error('ボタン「' + label + '」はリンクではありません');
    return action.uri;
  }
}

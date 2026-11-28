/**
 * 画面の抽象表現（View）と、LINE のメッセージへの描画。
 *
 * ユースケースは「カード」「テキスト」といった抽象的な View を組み立てるだけにして、
 * LINE の Flex Message にするか、テキスト＋クイックリプライにするかは設定（MESSAGE_STYLE）で切り替える。
 * こうしておくと、カード表示が使えない環境でもテキスト表示へ自動的に退避できる。
 */

import { LABEL_MAX, LIMITS } from './line/limits';
import { encodePostback } from './line/postback';
import type { PostbackParams } from './line/postback';
import type {
  FlexBubble,
  FlexButton,
  FlexComponent,
  LineAction,
  LineMessage,
  MessageAction,
  PostbackAction,
  UriAction,
} from './line/types';
import type { MessageStyle } from './settings';
import { truncate } from './text';

export type ButtonStyle = 'primary' | 'secondary' | 'link';

export interface CardButton {
  action: LineAction;
  style: ButtonStyle;
  /** テキスト表示のとき、本文に URL を書き出さない（共有用の長い URL など）。 */
  omitUrlInText?: boolean;
}

export interface CardRow {
  label: string;
  value: string;
}

export interface Card {
  /** 小見出し（コミュニティ名など）。 */
  tag: string;
  /** 見出し（「次回開催のご案内」など）。 */
  heading: string;
  /** 大きく表示するタイトル（イベント名など）。 */
  title: string;
  rows: CardRow[];
  /** 本文の下に表示する補足（「あなたの回答: 出席」など）。 */
  notes: string[];
  buttons: CardButton[];
  /** テキスト表示で複数のカードを並べるとき、このカードの操作として出すボタン。 */
  compact?: LineAction | LineAction[];
}

export type View =
  | { kind: 'text'; text: string }
  | { kind: 'card'; card: Card }
  | { kind: 'carousel'; cards: Card[] };

export interface RenderOptions {
  style: MessageStyle;
  themeColor: string;
}

// ---- アクションの組み立て ----

export function label(text: string): string {
  return truncate(text, LABEL_MAX);
}

export function postbackAction(text: string, params: PostbackParams, displayText?: string): PostbackAction {
  const action: PostbackAction = { type: 'postback', label: label(text), data: encodePostback(params) };
  if (displayText !== undefined && displayText !== '') action.displayText = truncate(displayText, LIMITS.displayText);
  return action;
}

export function messageAction(text: string, send: string): MessageAction {
  return { type: 'message', label: label(text), text: truncate(send, LIMITS.messageActionText) };
}

export function uriAction(text: string, uri: string): UriAction {
  return { type: 'uri', label: label(text), uri };
}

export function textView(text: string): View {
  return { kind: 'text', text };
}

// ---- 描画 ----

const COLOR_MUTED = '#8C8C8C';
const COLOR_TEXT = '#333333';

function cardAltText(card: Card): string {
  const text = [card.heading, card.title].filter((s) => s !== '').join(' ');
  return truncate(text === '' ? card.tag || 'お知らせ' : text, 300);
}

function cardToBubble(card: Card, themeColor: string): FlexBubble {
  const body: FlexComponent[] = [];
  if (card.tag !== '') body.push({ type: 'text', text: card.tag, size: 'xs', color: COLOR_MUTED, wrap: true });
  if (card.heading !== '') body.push({ type: 'text', text: card.heading, size: 'sm', weight: 'bold', color: themeColor, wrap: true });
  if (card.title !== '') body.push({ type: 'text', text: card.title, size: 'xl', weight: 'bold', color: COLOR_TEXT, wrap: true });

  const rows = card.rows.filter((r) => r.label !== '' && r.value !== '');
  if (rows.length > 0) {
    if (body.length > 0) body.push({ type: 'separator', margin: 'md' });
    body.push({
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      margin: 'md',
      contents: rows.map((r): FlexComponent => ({
        type: 'box',
        layout: 'baseline',
        spacing: 'sm',
        contents: [
          { type: 'text', text: r.label, size: 'sm', color: COLOR_MUTED, flex: 2, wrap: true },
          { type: 'text', text: r.value, size: 'sm', color: COLOR_TEXT, flex: 5, wrap: true },
        ],
      })),
    });
  }

  const notes = card.notes.filter((n) => n !== '');
  if (notes.length > 0) {
    if (body.length > 0) body.push({ type: 'separator', margin: 'md' });
    for (const note of notes) {
      body.push({ type: 'text', text: note, size: 'sm', color: COLOR_TEXT, wrap: true, margin: 'md' });
    }
  }
  if (body.length === 0) body.push({ type: 'text', text: '-', size: 'sm', color: COLOR_MUTED });

  const bubble: FlexBubble = {
    type: 'bubble',
    body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: body },
  };
  if (card.buttons.length > 0) {
    bubble.footer = {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      contents: card.buttons.map((b): FlexButton => {
        const button: FlexButton = { type: 'button', style: b.style, height: 'sm', action: b.action };
        if (b.style === 'primary') button.color = themeColor;
        return button;
      }),
    };
  }
  return bubble;
}

function cardToText(card: Card): string {
  const lines: string[] = [];
  if (card.heading !== '') lines.push('【' + card.heading + '】');
  if (card.title !== '') lines.push(card.title);
  for (const row of card.rows) {
    if (row.label !== '' && row.value !== '') lines.push(row.label + ': ' + row.value);
  }
  const notes = card.notes.filter((n) => n !== '');
  if (notes.length > 0) {
    lines.push('');
    for (const note of notes) lines.push(note);
  }
  // リンクのボタンは、クイックリプライが表示されない端末でも開けるよう本文にも URL を書く
  for (const b of card.buttons) {
    if (b.action.type === 'uri' && b.omitUrlInText !== true) {
      lines.push('');
      lines.push('▼' + b.action.label);
      lines.push(b.action.uri);
    }
  }
  return lines.join('\n');
}

function sameAction(a: LineAction, b: LineAction): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * View の並びを LINE のメッセージ（最大 5 件）にする。
 * menu は最後のメッセージのクイックリプライになる（テキスト表示ではカードのボタンもここに入る）。
 */
export function renderViews(views: View[], menu: LineAction[], options: RenderOptions): LineMessage[] {
  const messages: LineMessage[] = [];
  let quick: LineAction[] = [];

  for (const view of views) {
    if (view.kind === 'text') {
      if (view.text.trim() === '') continue;
      messages.push({ type: 'text', text: truncate(view.text, LIMITS.textLength) });
      continue;
    }

    const cards = view.kind === 'card' ? [view.card] : view.cards.slice(0, LIMITS.carouselBubbles);
    if (cards.length === 0) continue;
    const first = cards[0] as Card;

    if (options.style === 'flex') {
      if (cards.length === 1) {
        messages.push({ type: 'flex', altText: cardAltText(first), contents: cardToBubble(first, options.themeColor) });
      } else {
        messages.push({
          type: 'flex',
          altText: cardAltText(first),
          contents: { type: 'carousel', contents: cards.map((c) => cardToBubble(c, options.themeColor)) },
        });
      }
      continue;
    }

    // テキスト表示
    const text = cards.map(cardToText).join('\n\n――――――――\n\n');
    messages.push({ type: 'text', text: truncate(text, LIMITS.textLength) });
    if (cards.length === 1) {
      quick = quick.concat(first.buttons.map((b) => b.action));
    } else {
      for (const c of cards) {
        if (Array.isArray(c.compact)) quick = quick.concat(c.compact);
        else if (c.compact) quick.push(c.compact);
      }
    }
  }

  const limited = messages.slice(0, LIMITS.messagesPerRequest);
  const actions: LineAction[] = [];
  for (const action of quick.concat(menu)) {
    if (actions.length >= LIMITS.quickReplyItems) break;
    if (!actions.some((a) => sameAction(a, action))) actions.push(action);
  }
  const last = limited[limited.length - 1];
  if (last && actions.length > 0) {
    last.quickReply = { items: actions.map((action) => ({ type: 'action' as const, action })) };
  }
  return limited;
}

/**
 * メッセージを人が読める文字列にする（シミュレータの表示・ログ・テストの検証用）。
 * withQuickReply が true のときは、クイックリプライのボタン名を <名前> の形で末尾に付ける。
 */
export function describeMessages(messages: LineMessage[], withQuickReply = true): string {
  const walk = (component: FlexComponent, out: string[]): void => {
    if (component.type === 'text') out.push(component.text);
    else if (component.type === 'button') out.push('[' + component.action.label + ']');
    else if (component.type === 'box') {
      if (component.layout === 'baseline') {
        const parts: string[] = [];
        component.contents.forEach((child) => walk(child, parts));
        out.push(parts.join(': '));
      } else {
        component.contents.forEach((child) => walk(child, out));
      }
    }
  };
  const bubbleText = (bubble: FlexBubble): string => {
    const out: string[] = [];
    walk(bubble.body, out);
    if (bubble.footer) walk(bubble.footer, out);
    return out.join('\n');
  };
  const blocks: string[] = [];
  for (const message of messages) {
    let block: string;
    if (message.type === 'text') block = message.text;
    else if (message.contents.type === 'bubble') block = bubbleText(message.contents);
    else block = message.contents.contents.map(bubbleText).join('\n\n――――――――\n\n');
    if (withQuickReply && message.quickReply) {
      block += '\n' + message.quickReply.items.map((item) => '<' + item.action.label + '>').join(' ');
    }
    blocks.push(block);
  }
  return blocks.join('\n\n');
}

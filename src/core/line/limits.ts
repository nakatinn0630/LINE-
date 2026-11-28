/**
 * LINE Messaging API の上限値と、送信前の自己検査。
 *
 * 出典（2026-11-28 に確認）: https://developers.line.biz/en/reference/messaging-api/
 *   - 1 回の送信に含められるメッセージは 5 件まで（reply / push / multicast）
 *   - テキストは 5000 文字まで（UTF-16 のコードユニットで数える）
 *   - クイックリプライは 13 個まで、ラベルは 20 文字まで
 *   - Flex のボタンのラベルは 40 文字まで、altText は 1500 文字まで
 *   - ポストバックの data / displayText、メッセージアクションの text は 300 文字まで
 *   - URI アクションの uri は 10,000 文字まで（http / https / line / tel）
 *   - カルーセルのバブルは 12 個まで、バブル 1 個の JSON は 30KB まで、カルーセルは 50KB まで
 *   - multicast の宛先は 500 件まで
 */

import type { FlexBubble, FlexComponent, LineAction, LineMessage } from './types';

export const LIMITS = {
  messagesPerRequest: 5,
  textLength: 5000,
  quickReplyItems: 13,
  quickReplyLabel: 20,
  flexButtonLabel: 40,
  altText: 1500,
  postbackData: 300,
  displayText: 300,
  messageActionText: 300,
  uriLength: 10000,
  carouselBubbles: 12,
  bubbleBytes: 30 * 1024,
  carouselBytes: 50 * 1024,
  multicastRecipients: 500,
};

/** このシステムが作るボタン名の上限（クイックリプライにも Flex にも使えるよう、短い方に合わせる）。 */
export const LABEL_MAX = LIMITS.quickReplyLabel;

/** UTF-8 でのバイト数（Apps Script には TextEncoder が無いので自前で数える）。 */
export function utf8Length(input: string): number {
  let bytes = 0;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

function checkAction(action: LineAction, labelMax: number, where: string, out: string[]): void {
  if (typeof action.label !== 'string' || action.label === '') out.push(where + ': ラベルが空です');
  else if (action.label.length > labelMax) out.push(where + ': ラベルが ' + labelMax + ' 文字を超えています（' + action.label + '）');
  switch (action.type) {
    case 'postback':
      if (action.data === '' || action.data.length > LIMITS.postbackData) out.push(where + ': postback の data は 1〜' + LIMITS.postbackData + ' 文字です');
      if (action.displayText !== undefined && (action.displayText === '' || action.displayText.length > LIMITS.displayText)) {
        out.push(where + ': displayText は 1〜' + LIMITS.displayText + ' 文字です');
      }
      break;
    case 'message':
      if (action.text === '' || action.text.length > LIMITS.messageActionText) out.push(where + ': message の text は 1〜' + LIMITS.messageActionText + ' 文字です');
      break;
    case 'uri':
      if (!/^(https?|line|tel):/.test(action.uri)) out.push(where + ': uri のスキームは http / https / line / tel のいずれかです');
      if (action.uri.length > LIMITS.uriLength) out.push(where + ': uri が ' + LIMITS.uriLength + ' 文字を超えています');
      break;
    case 'datetimepicker':
      if (action.data === '' || action.data.length > LIMITS.postbackData) out.push(where + ': datetimepicker の data は 1〜' + LIMITS.postbackData + ' 文字です');
      break;
  }
}

function checkComponent(component: FlexComponent, where: string, out: string[], depth: number): void {
  switch (component.type) {
    case 'text':
      // 空文字の可否は公式資料で確認できなかったため、空のテキストは作らない方針にしている
      if (typeof component.text !== 'string' || component.text === '') out.push(where + ': Flex のテキストが空です');
      if (component.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(component.color)) out.push(where + ': 色は #RRGGBB 形式で指定します');
      break;
    case 'button':
      checkAction(component.action, LIMITS.flexButtonLabel, where + ' ボタン', out);
      if (component.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(component.color)) out.push(where + ': 色は #RRGGBB 形式で指定します');
      break;
    case 'box':
      if (depth > 20) out.push(where + ': ボックスの入れ子が 20 階層を超えています');
      component.contents.forEach((child, i) => checkComponent(child, where + '.contents[' + i + ']', out, depth + 1));
      break;
    case 'separator':
      break;
  }
}

function checkBubble(bubble: FlexBubble, where: string, out: string[]): void {
  checkComponent(bubble.body, where + '.body', out, 1);
  if (bubble.footer) checkComponent(bubble.footer, where + '.footer', out, 1);
  if (utf8Length(JSON.stringify(bubble)) > LIMITS.bubbleBytes) out.push(where + ': バブルの JSON が 30KB を超えています');
}

/** 送信するメッセージが公式の上限に収まっているか検査し、違反の説明を返す（空配列なら問題なし）。 */
export function validateMessages(messages: LineMessage[]): string[] {
  const out: string[] = [];
  if (messages.length === 0) out.push('メッセージが 0 件です');
  if (messages.length > LIMITS.messagesPerRequest) out.push('メッセージが ' + LIMITS.messagesPerRequest + ' 件を超えています');
  messages.forEach((message, i) => {
    const where = 'messages[' + i + ']';
    if (message.type === 'text') {
      if (message.text === '') out.push(where + ': テキストが空です');
      if (message.text.length > LIMITS.textLength) out.push(where + ': テキストが ' + LIMITS.textLength + ' 文字を超えています');
    } else {
      if (message.altText === '' || message.altText.length > LIMITS.altText) out.push(where + ': altText は 1〜' + LIMITS.altText + ' 文字です');
      if (message.contents.type === 'bubble') {
        checkBubble(message.contents, where + '.contents', out);
      } else {
        const bubbles = message.contents.contents;
        if (bubbles.length === 0 || bubbles.length > LIMITS.carouselBubbles) out.push(where + ': カルーセルのバブルは 1〜' + LIMITS.carouselBubbles + ' 個です');
        bubbles.forEach((b, j) => checkBubble(b, where + '.contents[' + j + ']', out));
        if (utf8Length(JSON.stringify(message.contents)) > LIMITS.carouselBytes) out.push(where + ': カルーセルの JSON が 50KB を超えています');
      }
    }
    if (message.quickReply) {
      const items = message.quickReply.items;
      if (items.length === 0 || items.length > LIMITS.quickReplyItems) out.push(where + ': クイックリプライは 1〜' + LIMITS.quickReplyItems + ' 個です');
      items.forEach((item, j) => checkAction(item.action, LIMITS.quickReplyLabel, where + '.quickReply[' + j + ']', out));
    }
  });
  return out;
}

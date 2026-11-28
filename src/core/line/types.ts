/**
 * LINE Messaging API の型（このシステムが使う範囲だけ）。
 * 仕様: https://developers.line.biz/en/reference/messaging-api/
 */

// ---- Webhook（受信） ----

export interface LineWebhookBody {
  destination?: string;
  events?: LineEvent[];
}

export interface LineEvent {
  type: string;
  /** "active" または "standby"（standby のイベントには応答してはいけない）。 */
  mode?: string;
  timestamp?: number;
  source?: {
    type: string;
    userId?: string;
    groupId?: string;
    roomId?: string;
  };
  webhookEventId?: string;
  deliveryContext?: { isRedelivery?: boolean };
  replyToken?: string;
  message?: {
    type: string;
    id?: string;
    text?: string;
  };
  postback?: {
    data: string;
    params?: { date?: string; time?: string; datetime?: string };
  };
}

// ---- アクション ----

export interface PostbackAction {
  type: 'postback';
  label: string;
  data: string;
  displayText?: string;
}

export interface MessageAction {
  type: 'message';
  label: string;
  text: string;
}

export interface UriAction {
  type: 'uri';
  label: string;
  uri: string;
}

export interface DatetimePickerAction {
  type: 'datetimepicker';
  label: string;
  data: string;
  mode: 'date' | 'time' | 'datetime';
  initial?: string;
  max?: string;
  min?: string;
}

export type LineAction = PostbackAction | MessageAction | UriAction | DatetimePickerAction;

// ---- メッセージ（送信） ----

export interface QuickReply {
  items: { type: 'action'; action: LineAction }[];
}

export interface TextMessage {
  type: 'text';
  text: string;
  quickReply?: QuickReply;
}

export interface FlexText {
  type: 'text';
  text: string;
  size?: string;
  weight?: 'regular' | 'bold';
  color?: string;
  wrap?: boolean;
  flex?: number;
  margin?: string;
}

export interface FlexSeparator {
  type: 'separator';
  margin?: string;
}

export interface FlexButton {
  type: 'button';
  action: LineAction;
  style?: 'primary' | 'secondary' | 'link';
  color?: string;
  height?: 'sm' | 'md';
  margin?: string;
}

export interface FlexBox {
  type: 'box';
  layout: 'vertical' | 'horizontal' | 'baseline';
  contents: FlexComponent[];
  spacing?: string;
  margin?: string;
}

export type FlexComponent = FlexText | FlexSeparator | FlexButton | FlexBox;

export interface FlexBubble {
  type: 'bubble';
  body: FlexBox;
  footer?: FlexBox;
}

export interface FlexCarousel {
  type: 'carousel';
  contents: FlexBubble[];
}

export interface FlexMessage {
  type: 'flex';
  altText: string;
  contents: FlexBubble | FlexCarousel;
  quickReply?: QuickReply;
}

export type LineMessage = TextMessage | FlexMessage;

// ---- API の応答 ----

export interface LineProfile {
  displayName: string;
}

export interface LineBotInfo {
  userId: string;
  basicId: string;
  displayName: string;
}

export interface LineQuota {
  /** 今月の上限（上限なしのプランは null）。 */
  limit: number | null;
  /** 今月の送信数。 */
  used: number;
}

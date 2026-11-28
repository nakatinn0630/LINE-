import { describe, expect, it } from 'vitest';

import { validateMessages } from '../../src/core/line/limits';
import type { FlexBubble, FlexMessage } from '../../src/core/line/types';
import { describeMessages, messageAction, postbackAction, renderViews, uriAction } from '../../src/core/view';
import type { Card } from '../../src/core/view';

const card: Card = {
  tag: 'サンプル交流会',
  heading: '次回開催のご案内',
  title: '12月定例会',
  rows: [
    { label: '日時', value: '12/10(木) 19:00〜21:00' },
    { label: '場所', value: '' },
  ],
  notes: ['あなたの回答: 未回答', ''],
  buttons: [
    { style: 'primary', action: postbackAction('出席', { a: 'ans', e: 'E0001', c: '出席' }, '出席') },
    { style: 'secondary', action: postbackAction('欠席', { a: 'ans', e: 'E0001', c: '欠席' }, '欠席') },
    { style: 'link', action: uriAction('フォームを開く', 'https://docs.google.com/forms/d/e/x/viewform') },
  ],
  compact: postbackAction('12/10(木) 12月定例会', { a: 'show', e: 'E0001' }),
};
const menu = [messageAction('次回開催', '次回'), messageAction('メニュー', 'メニュー')];

describe('メッセージの描画', () => {
  it('カード表示では Flex Message のバブルになり、空の項目は出力しない', () => {
    const messages = renderViews([{ kind: 'card', card }], menu, { style: 'flex', themeColor: '#06C755' });
    expect(validateMessages(messages)).toEqual([]);
    expect(messages).toHaveLength(1);
    const flex = messages[0] as FlexMessage;
    expect(flex.type).toBe('flex');
    expect(flex.altText).toBe('次回開催のご案内 12月定例会');
    const bubble = flex.contents as FlexBubble;
    expect(bubble.type).toBe('bubble');
    const json = JSON.stringify(bubble);
    expect(json).not.toContain('"text":""');
    expect(json).not.toContain('場所');
    expect(bubble.footer?.contents).toHaveLength(3);
    expect(bubble.footer?.contents[0]).toMatchObject({ type: 'button', style: 'primary', color: '#06C755', height: 'sm' });
    expect(bubble.footer?.contents[1]).toMatchObject({ type: 'button', style: 'secondary' });
    // メニューは最後のメッセージのクイックリプライになる
    expect(flex.quickReply?.items.map((i) => i.action.label)).toEqual(['次回開催', 'メニュー']);
  });

  it('テキスト表示では、ボタンをクイックリプライにし、リンクは本文にも書く', () => {
    const messages = renderViews([{ kind: 'card', card }], menu, { style: 'text', themeColor: '#06C755' });
    expect(validateMessages(messages)).toEqual([]);
    expect(messages[0]).toMatchObject({ type: 'text' });
    const text = describeMessages(messages);
    expect(text).toContain('【次回開催のご案内】\n12月定例会\n日時: 12/10(木) 19:00〜21:00\n\nあなたの回答: 未回答');
    expect(text).toContain('▼フォームを開く\nhttps://docs.google.com/forms/d/e/x/viewform');
    expect(messages[0]?.quickReply?.items.map((i) => i.action.label)).toEqual(['出席', '欠席', 'フォームを開く', '次回開催', 'メニュー']);
  });

  it('複数のカードは、カード表示ではカルーセル、テキスト表示では 1 通にまとめる', () => {
    const cards = [card, { ...card, title: '新年会' }];
    const flex = renderViews([{ kind: 'carousel', cards }], menu, { style: 'flex', themeColor: '#06C755' });
    expect(validateMessages(flex)).toEqual([]);
    expect((flex[0] as FlexMessage).contents.type).toBe('carousel');

    const text = renderViews([{ kind: 'carousel', cards }], menu, { style: 'text', themeColor: '#06C755' });
    expect(text).toHaveLength(1);
    expect(describeMessages(text)).toContain('新年会');
    // テキスト表示では、カードごとの代表ボタンだけを出す（同じ内容のボタンは 1 つにまとめる）
    expect(text[0]?.quickReply?.items.map((i) => i.action.label)).toEqual(['12/10(木) 12月定例会', '次回開催', 'メニュー']);
  });

  it('メッセージは 5 件まで、クイックリプライは 13 個まで、カルーセルは 12 個までに収める', () => {
    const views = Array.from({ length: 8 }, (_, i) => ({ kind: 'text' as const, text: 'メッセージ' + i }));
    const manyMenu = Array.from({ length: 20 }, (_, i) => messageAction('項目' + i, '項目' + i));
    const messages = renderViews(views, manyMenu, { style: 'flex', themeColor: '#06C755' });
    expect(messages).toHaveLength(5);
    expect(messages[4]?.quickReply?.items).toHaveLength(13);
    expect(validateMessages(messages)).toEqual([]);

    const manyCards = Array.from({ length: 20 }, (_, i) => ({ ...card, title: '予定' + i }));
    const carousel = renderViews([{ kind: 'carousel', cards: manyCards }], [], { style: 'flex', themeColor: '#06C755' });
    expect(validateMessages(carousel)).toEqual([]);
    const contents = (carousel[0] as FlexMessage).contents;
    expect(contents.type === 'carousel' && contents.contents.length).toBe(12);
  });

  it('ボタン名は 20 文字に切り詰め、空のテキストは送らない', () => {
    const long = postbackAction('あ'.repeat(40), { a: 'x' });
    expect(long.label).toHaveLength(20);
    expect(long.label.slice(-1)).toBe('…');
    expect(renderViews([{ kind: 'text', text: '   ' }], menu, { style: 'flex', themeColor: '#06C755' })).toEqual([]);
    const messages = renderViews([{ kind: 'text', text: 'あ'.repeat(6000) }], [], { style: 'flex', themeColor: '#06C755' });
    expect(validateMessages(messages)).toEqual([]);
  });

  it('中身が空のカードでも、送信できる形にする', () => {
    const empty: Card = { tag: '', heading: '', title: '', rows: [], notes: [], buttons: [] };
    const messages = renderViews([{ kind: 'card', card: empty }], [], { style: 'flex', themeColor: '#06C755' });
    expect(validateMessages(messages)).toEqual([]);
  });
});

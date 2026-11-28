import { describe, expect, it } from 'vitest';

import { ADMIN, ALICE, BOB, CAROL, addEvent, codeIn, community, join } from '../helpers';

/**
 * 管理者がスプレッドシートを直接編集したとき（行のコピー・削除など）にも、
 * 回答が別のイベントや別の人のものとして扱われないことを確かめる。
 */
describe('管理者がシートを直接編集したとき', () => {
  it('イベントの行をコピーして ID が重複したら、コピーした行は公開せず、点検と管理メニューで知らせる', () => {
    const d = community();
    d.say(ALICE, '出席');
    const copy = (d.world.tables.data.events[1] as string[]).slice();
    copy[1] = '1月定例会';
    copy[2] = '2027-01-14';
    d.world.tables.data.events.push(copy);

    // 元の行（上の行）はそのまま使える。コピーした行は出てこない
    const list = d.say(ALICE, '今後の予定');
    expect(list).toContain('12月定例会');
    expect(list).not.toContain('1月定例会');
    expect(d.say(ALICE, '欠席')).toContain('12/10(木) 12月定例会 の回答を「出席」から「欠席」に変更しました');

    const problems = d.app.diagnose().eventProblems;
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('「1月定例会」: イベントID「E0001」が上の行と重複しています');
    // 管理者には、LINE で開催予定や管理メニューを見たときに警告を添える（メンバーには見せない）
    for (const word of ['管理', '集計', '次回', '今後の予定']) {
      expect(d.say(ADMIN, word)).toContain('「イベント」シートに入力の不備が 1 件あり');
    }
    expect(d.say(ALICE, '次回')).not.toContain('入力の不備');
    // 定期実行のログにも残る
    d.app.runScheduler(true);
    expect(d.world.logs.entries.filter((e) => e.kind === 'event').map((e) => e.message).join('\n')).toContain('重複しています');
  });

  it('コピーした行のイベントID を空にすれば、新しい開催予定として扱われる（フォームや送信の記録は引き継がない）', () => {
    const d = community();
    d.world.tables.setSetting('AUTO_ANNOUNCE_DAYS_BEFORE', '7');
    d.say(ALICE, '出席');
    d.world.clock.set('2026-12-03T10:05:00');
    d.app.runScheduler(true); // 12 月定例会のフォーム作成・回答の送信・自動案内
    expect(d.world.tables.rows('events')[0]?.['送信記録']).toBe('A:2026-12-10');

    // 12 月の行をコピーして 1 月の予定を作り、イベントID だけ空にする
    const copy = (d.world.tables.data.events[1] as string[]).slice();
    copy[0] = '';
    copy[1] = '1月定例会';
    copy[2] = '2027-01-14';
    d.world.tables.data.events.push(copy);
    d.world.clock.set('2026-12-11T09:00:00');

    const next = d.say(BOB, '次回');
    expect(next).toContain('1月定例会');
    expect(next).toContain('あなたの回答: 未回答');
    expect(next).toContain('出席予定: 0名');
    const january = d.world.tables.rows('events')[1];
    expect(january).toMatchObject({ イベントID: 'E0002', フォームID: '', フォームURL: '', 案内送信日時: '', 送信記録: '', フォーム取込時刻: '' });

    // 1 月の回答は 1 月用の新しいフォームへ送られ、12 月のフォームには混ざらない
    d.tap(BOB, '出席');
    d.app.runScheduler(true);
    const forms = Object.values(d.world.forms.forms);
    expect(forms.map((f) => f.title + ':' + f.responses.map((r) => r.values['お名前']).join(','))).toEqual([
      'サンプル交流会 出欠 12月定例会:山田 花子',
      'サンプル交流会 出欠 1月定例会:佐藤 次郎',
    ]);
    // 自動案内も、1 月の予定として改めて送られる
    d.world.clock.set('2027-01-07T10:05:00');
    expect(d.app.runScheduler(true).announced).toEqual(['E0002:3/3']);
  });

  it('イベントID を手で書き換えたコピー行でも、上の行と同じフォームは使わず、専用のフォームを作る', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.app.runScheduler(true);
    const copy = (d.world.tables.data.events[1] as string[]).slice();
    copy[0] = 'E0005';
    copy[1] = '1月定例会';
    copy[2] = '2027-01-14';
    d.world.tables.data.events.push(copy);
    d.world.clock.set('2026-12-11T09:00:00');
    d.say(BOB, '出席');
    d.app.runScheduler(true);
    const forms = Object.values(d.world.forms.forms);
    expect(forms).toHaveLength(2);
    expect(forms.map((f) => f.responses.map((r) => r.values['お名前']).join(','))).toEqual(['山田 花子', '佐藤 次郎']);
    expect(d.world.tables.rows('events')[1]?.['フォームID']).toBe(forms[1]?.id);
  });

  it('イベントの行を削除しても、回答が残っている ID は再発行しない', () => {
    const d = community();
    addEvent(d, { title: 'テスト', date: '2026-12-20' });
    d.say(ALICE, '今後の予定'); // E0002 が振られる
    d.postback(ALICE, 'a=ans&e=E0002&c=' + encodeURIComponent('出席'));
    d.world.tables.data.events.pop(); // 管理者がテスト用の行を削除

    addEvent(d, { title: '新年会', date: '2027-01-15', capacity: '1' });
    d.say(BOB, '今後の予定');
    expect(d.world.tables.rows('events').map((r) => r['イベントID'] + ' ' + r['タイトル'])).toEqual(['E0001 12月定例会', 'E0003 新年会']);
    // 削除したイベントの回答を引き継がないので、定員 1 名の枠はまだ空いている
    expect(d.postback(BOB, 'a=ans&e=E0003&c=' + encodeURIComponent('出席'))).toContain('新年会 に「出席」で回答しました');
  });

  it('メンバーの行を削除しても、紹介コードや回答が残っている会員ID は再発行しない', () => {
    const d = community();
    const code = codeIn(d.say(BOB, '招待')); // 次郎（M0003）が紹介コードを発行
    d.say(BOB, '出席');
    d.world.tables.data.members.pop(); // 管理者が次郎の行を削除

    join(d, CAROL, '鈴木 三郎');
    expect(d.world.tables.rows('members').map((r) => r['会員ID'] + ' ' + r['名前'])).toEqual(['M0001 管理 太郎', 'M0002 山田 花子', 'M0004 鈴木 三郎']);
    // 削除された人の紹介コードは使えないままで、新しい人のものにはならない
    d.follow('Unewcomer');
    expect(d.say('Unewcomer', code)).toContain('紹介コードを確認できませんでした');
    // 削除された人の回答が、新しい人の回答として表示されることもない
    expect(d.say(CAROL, '次回')).toContain('あなたの回答: 未回答');
  });

  it('LINEユーザーID が空の行（不完全な行）に残っている会員ID も避ける', () => {
    const d = community();
    for (const row of d.world.tables.data.members) {
      if (row[1] === '佐藤 次郎') row[7] = '';
    }
    join(d, CAROL, '鈴木 三郎');
    const ids = d.world.tables.rows('members').map((r) => r['会員ID']);
    expect(ids).toEqual(['M0001', 'M0002', 'M0003', 'M0004']);
  });

  it('「出欠」の行をコピーして別の人の回答を書いても、コピー元の人のフォーム回答を消さない', () => {
    const d = community();
    d.say(ALICE, '出席');
    d.app.runScheduler(true);
    const form = Object.values(d.world.forms.forms)[0];
    expect(form?.responses.map((r) => r.values['お名前'])).toEqual(['山田 花子']);

    // 花子の行をコピーして次郎の回答（電話で受けた欠席）にし、フォーム連携を「未連携」にする
    const copy = (d.world.tables.data.attendance[1] as string[]).slice();
    copy[2] = 'M0003';
    copy[3] = '佐藤 次郎';
    copy[4] = '欠席';
    copy[10] = '未連携';
    d.world.tables.data.attendance.push(copy);
    d.world.clock.advance(60);
    d.app.runScheduler(true);

    expect(form?.responses.map((r) => r.values['お名前'] + ':' + r.values['出欠'])).toEqual(['山田 花子:出席', '佐藤 次郎:欠席']);
    const rows = d.world.tables.rows('attendance');
    expect(rows.map((r) => r['名前'] + ' ' + r['フォーム連携'])).toEqual(['山田 花子 連携済み', '佐藤 次郎 連携済み']);
    expect(rows[0]?.['フォーム回答ID']).not.toBe(rows[1]?.['フォーム回答ID']);
  });
});

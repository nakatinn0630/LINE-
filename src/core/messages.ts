/**
 * 利用者に見せる文面の既定値。
 *
 * 「メッセージ」シートの「カスタム文面」列に入力すると、キー単位で差し替えられる。
 * 文中の {name} のような波かっこは実行時に値へ置き換わる。
 */

import { fillTemplate } from './text';

export const MESSAGE_DEFAULTS: Record<string, string> = {
  // ---- メニュー（クイックリプライのボタン名。20 文字以内） ----
  'menu.next': '次回開催',
  'menu.status': '出欠確認',
  'menu.list': '今後の予定',
  'menu.invite': '招待',
  'menu.help': 'メニュー',
  'menu.admin': '管理',
  'menu.adminSummary': '集計',
  'menu.adminAnnounce': '案内送信',
  'menu.adminRemind': 'リマインド',
  'menu.adminCreate': 'イベント登録',
  'menu.adminMembers': 'メンバー',
  'menu.adminPending': '承認待ち',

  // ---- ボタン（20 文字以内） ----
  'button.comment': 'コメントを書く',
  'button.answer': '出欠を回答する',
  'button.change': '回答を変更する',
  'button.share': 'LINEで招待を送る',
  'button.newCode': '新しいコードを発行',
  'button.send': '送信する',
  'button.cancel': 'やめる',
  'button.pickDateTime': '日時を選ぶ',
  'button.skip': 'なし',
  'button.register': '登録する',
  'button.approve': '承認する',
  'button.reject': '見送る',
  'button.formSuffix': 'で回答',

  // ---- ラベル ----
  'label.when': '日時',
  'label.place': '場所',
  'label.detail': '詳細',
  'label.deadline': '回答期限',
  'label.attending': '出席予定',
  'label.title': 'タイトル',
  'label.expires': '有効期限',
  'label.usesLeft': '登録できる人数',
  'label.referrer': '紹介者',
  'label.joinedAt': '登録日時',
  'word.unanswered': '未回答',
  'word.unlimited': '無制限',
  'word.noExpiry': '無期限',
  'word.none': 'なし',

  // ---- 登録（紹介制） ----
  'welcome.invite': '{community}へようこそ。\nこのアカウントは紹介制です。ご紹介者から受け取った「紹介コード」を、このトークに送信してください。',
  'welcome.open': '{community}へようこそ。ご利用登録を行います。',
  'welcome.back': '{name}さん、おかえりなさい。下のメニューからご利用いただけます。',
  'register.askCode': 'ご利用には紹介コードが必要です。ご紹介者から受け取った「紹介コード」（英数字 8 文字）を送信してください。',
  'register.codeInvalid': '紹介コードを確認できませんでした。コードをお確かめのうえ、もう一度送信してください。',
  'register.codeExpired': 'この紹介コードは有効期限が切れています。ご紹介者に新しいコードの発行をご依頼ください。',
  'register.codeUsedUp': 'この紹介コードは利用できる人数の上限に達しています。ご紹介者に新しいコードの発行をご依頼ください。',
  'register.locked': '紹介コードの確認に続けて失敗したため、受付を一時停止しています。{minutes}分ほどおいてからお試しください。',
  'register.askName': '紹介コードを確認しました{referrer}。\n続けて、お名前（フルネーム）を送信してください。',
  'register.askNameOpen': 'お名前（フルネーム）を送信してください。',
  'register.referrer': '（ご紹介者: {name}さん）',
  'register.nameInvalid': 'お名前は 1〜{max} 文字で送信してください。',
  'register.done': '{name}さん、登録が完了しました。\n下のメニューから「次回開催」の確認や出欠の回答ができます。',
  'register.pending': '{name}さん、登録を受け付けました。管理者の承認後にご利用いただけます。承認されましたらお知らせします。',
  'register.stillPending': '現在、管理者の承認待ちです。承認まで今しばらくお待ちください。',
  'register.approved': '{name}さん、登録が承認されました。下のメニューからご利用いただけます。',
  'member.suspended': 'このアカウントは現在ご利用いただけません。管理者にお問い合わせください。',

  // ---- 共通 ----
  'help.member': '【メニュー】\n・次回開催 … 次回の開催予定と出欠の回答\n・出欠確認 … ご自身の回答と出欠状況\n・今後の予定 … 開催予定の一覧\n・招待 … 紹介コードの発行\n\n下のボタンを押すか、同じ言葉を送信してください。',
  'help.admin': '【管理メニュー】\n・集計 … 出欠の集計と未回答者\n・案内送信 … メンバー全員へ開催案内を送信\n・リマインド … 未回答者へ回答のお願いを送信\n・イベント登録 … 開催予定を登録\n・メンバー … メンバーの一覧\n・承認待ち … 登録の承認\n\n設定やイベントの詳細な編集はスプレッドシートで行えます。',
  'fallback': '下のメニューから操作を選んでください。',
  'cancelled': '操作を取り消しました。',
  'error.generic': '申し訳ありません。処理中にエラーが発生しました。時間をおいてもう一度お試しください。',
  'error.busy': 'ただいま混み合っています。少し時間をおいてもう一度お試しください。',
  'textOnly': '文字で送信してください。',

  // ---- 開催予定 ----
  'event.none': '現在、ご案内できる開催予定はありません。決まり次第お知らせします。',
  'event.notFound': '該当する開催予定が見つかりませんでした。「次回開催」から確認してください。',
  'event.heading.next': '次回開催のご案内',
  'event.heading.upcoming': '開催予定',
  'event.heading.announce': '開催のご案内',
  'event.heading.remind': '出欠のご回答をお願いします',
  'event.attendingCount': '{count}名',
  'event.attendingCountCap': '{count}名（定員{capacity}名）',
  'event.yourAnswer': 'あなたの回答: {choice}',
  'event.yourComment': 'コメント: {comment}',
  'event.prompt': '出欠をお選びください。',
  'event.closed': '回答の受付は終了しました。',
  'event.deadlinePassed': '回答期限を過ぎています。変更は管理者に直接ご連絡ください。',
  'event.changeNotAllowed': '回答の変更は管理者に直接ご連絡ください。',
  'event.formPrompt': '下のボタンから Google フォームを開き、「送信」を押すと回答が完了します。',
  'event.formUnavailable': '回答フォームを準備中です。少し時間をおいてもう一度お試しください。',

  // ---- 出欠回答 ----
  'answer.done': '{event} に「{choice}」で回答しました。',
  'answer.changed': '{event} の回答を「{previous}」から「{choice}」に変更しました。',
  'answer.same': '{event} は「{choice}」で回答済みです。',
  'answer.closed': 'この開催予定は現在、回答を受け付けていません。',
  'answer.deadlinePassed': '回答期限（{deadline}）を過ぎています。変更は管理者に直接ご連絡ください。',
  'answer.full': '申し訳ありません。定員（{capacity}名）に達したため「{choice}」では受け付けできません。',
  'answer.invalidChoice': '回答は「{choices}」から選んでください。',
  'answer.changeNotAllowed': '回答の変更は受け付けていません。管理者に直接ご連絡ください。',
  'comment.ask': 'コメントを入力して送信してください（{max}文字以内）。\n例: 30分ほど遅れます',
  'comment.done': 'コメントを受け付けました。',
  'comment.needAnswer': '先に出欠を回答してください。',
  'comment.notAllowed': 'コメントは受け付けていません。',

  // ---- 出欠確認 ----
  'status.heading': '【出欠確認】',
  'status.event': '■ {when} {title}',
  'status.count': '{choice} {count}名',
  'status.names': '{choice}: {names}',
  'status.formNote': '※ フォームで送信した回答は、反映まで少し時間がかかることがあります。',

  // ---- 招待 ----
  'invite.heading.issued': '紹介コードを発行しました',
  'invite.heading.current': '現在有効な紹介コード',
  'invite.note': '下のボタンから、ご紹介したい方へ招待メッセージを送れます（次のメッセージを転送しても招待できます）。',
  'invite.usesLeft': '{count}名',
  'invite.limit': '有効な紹介コードが上限（{max}件）に達しているため、新しいコードは発行できません。',
  'invite.notAllowed': '紹介コードの発行は管理者のみ行えます。管理者にご相談ください。',
  'invite.shareText': '{community}にご招待します。\n\n1. 下のリンクから公式LINEを友だち追加\n{url}\n\n2. トーク画面で紹介コード「{code}」を送信\n\n有効期限: {expires}',
  'invite.shareTextNoUrl': '{community}にご招待します。\n\n1. 公式LINEを友だち追加\n2. トーク画面で紹介コード「{code}」を送信\n\n有効期限: {expires}',

  // ---- 名前変更 ----
  'rename.ask': '新しいお名前を送信してください（{max}文字以内）。',
  'rename.done': 'お名前を「{name}」に変更しました。',

  // ---- 管理者 ----
  'admin.eventProblems': '⚠「イベント」シートに入力の不備が {count} 件あり、その行は案内されていません。スプレッドシートのメニュー「LINE出欠」→「設定とイベントを点検」で確認してください。',
  'admin.summary.heading': '【出欠集計】{when} {title}',
  'admin.summary.total': '有効メンバー {members}名 / 回答 {answered}名 / 未回答 {unanswered}名',
  'admin.summary.group': '▼{choice} {count}名',
  'admin.summary.nameWithComment': '{name}（{comment}）',
  'admin.summary.unanswered': '▼未回答 {count}名',
  'admin.summary.capacity': '定員 {capacity}名（出席予定 {attending}名）',
  'admin.summary.form': 'フォーム（回答の集計・編集）:\n{url}',
  'admin.summary.pendingSync': '※ フォーム未連携の回答が {count}件あります（定期実行で再送されます）。',
  'admin.announce.confirm': '{when} {title} の案内を、メンバー {count}名に送信します。\n{quota}\n送信してよろしいですか？',
  'admin.remind.confirm': '{when} {title} の未回答者 {count}名に、回答のお願いを送信します。\n{quota}\n送信してよろしいですか？',
  'admin.quota': '今月の送信数: {used}通 / 上限 {limit}通（今回の送信後: {after}通）',
  'admin.quotaUnlimited': '今月の送信数: {used}通（上限なしのプラン）',
  'admin.quotaUnknown': '（今月の送信可能数は取得できませんでした）',
  'admin.quotaOver': '⚠ 今回の送信で今月の上限を超えます。上限を超えた分は送信できません。',
  'admin.announce.done': '{count}名に案内を送信しました。',
  'admin.remind.done': '{count}名にリマインドを送信しました。',
  'admin.send.partial': '{ok}名に送信しました。{ng}名分は送信に失敗しました（詳細は「ログ」シート）。',
  'admin.send.failed': '送信に失敗しました。LINE の送信上限やアクセストークンをご確認ください（詳細は「ログ」シート）。',
  'admin.send.noTarget': '送信対象のメンバーがいません。',
  'admin.send.duplicate': 'この送信はすでに実行されています。',
  'admin.send.expired': '確認の有効時間が過ぎました。もう一度最初からやり直してください。',
  'admin.remind.none': '未回答のメンバーはいません。',
  'admin.create.askTitle': '登録する開催予定のタイトルを送信してください。\n例: 12月定例会',
  'admin.create.askWhen': '開催日時を指定してください。\n下の「日時を選ぶ」を押すか、「2026-12-10 19:00」の形式で送信してください。',
  'admin.create.whenInvalid': '日時を読み取れませんでした。「2026-12-10 19:00」の形式で送信してください。',
  'admin.create.whenPast': '過去の日時は登録できません。もう一度指定してください。',
  'admin.create.askPlace': '場所を送信してください（決まっていなければ「なし」）。',
  'admin.create.confirmHeading': 'この内容で登録しますか？',
  'admin.create.done': '開催予定を登録しました。\n定員・回答期限・詳細・終了時刻は「イベント」シートで追記できます。',
  'admin.create.titleInvalid': 'タイトルは 1〜{max} 文字で送信してください。',
  'admin.members.heading': '【メンバー】有効 {active}名 / 承認待ち {pending}名 / 停止・ブロック {inactive}名',
  'admin.members.line': '{name}{role}（紹介: {referrer}）',
  'admin.members.roleAdmin': '★',
  'admin.pending.none': '承認待ちのメンバーはいません。',
  'admin.pending.heading': '【承認待ち】{count}名',
  'admin.pending.item': '{name}さん（紹介者: {referrer}）',
  'admin.approve.done': '{name}さんを承認しました。',
  'admin.reject.done': '{name}さんの登録を見送りました（状態を「停止」にしました）。',
  'admin.approve.already': 'すでに処理済みです。',
  'admin.notifyJoin': '新しい登録がありました。\n{name}さん（紹介者: {referrer}）',
  'admin.notifyJoinPending': '登録の承認待ちがあります。\n{name}さん（紹介者: {referrer}）',

  // ---- Google フォーム ----
  'form.title': '{community} 出欠 {title}',
  'form.titleCommon': '{community} 出欠',
  'form.description': '{when}\n{place}\n\nこのフォームは LINE の出欠システムと連携しています。',
  'form.descriptionCommon': 'このフォームは LINE の出欠システムと連携しています。',
  'form.confirmation': '回答を受け付けました。LINE に戻って「出欠確認」と送ると、回答内容を確認できます。',
  'form.memberKeyHelp': '回答者を照合するための項目です。自動で入力されるので、書き換えないでください。',
  'form.eventValue': '{date} {title}',
};

/** 文面の取得と変数の埋め込みを行う。 */
export class Messages {
  private overrides: Record<string, string>;
  private common: Record<string, string>;

  constructor(overrides: Record<string, string>, common: Record<string, string>) {
    this.overrides = overrides;
    this.common = common;
  }

  /** キーに対応する文面（カスタム文面があればそちら）を返す。 */
  t(key: string, vars: Record<string, string | number> = {}): string {
    const custom = this.overrides[key];
    const template = custom !== undefined && custom.trim() !== '' ? custom : MESSAGE_DEFAULTS[key];
    if (template === undefined) return key;
    const merged: Record<string, string | number> = {};
    for (const k of Object.keys(this.common)) merged[k] = this.common[k] as string;
    for (const k of Object.keys(vars)) merged[k] = vars[k] as string | number;
    return fillTemplate(template.replace(/\\n/g, '\n'), merged);
  }
}

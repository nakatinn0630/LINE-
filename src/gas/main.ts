/**
 * Google Apps Script の入口（Webhook・定期実行・スプレッドシートのメニュー）。
 *
 * 出典（2026-11-28 に確認）:
 *   - https://developers.google.com/apps-script/guides/web
 *       doPost(e) のイベントオブジェクトには queryString / parameter / postData などしか無く、
 *       HTTP ヘッダーは含まれない。そのため LINE の署名（x-line-signature）は Apps Script の中では検証できない。
 *       代わりに、推測できない鍵を Webhook URL の ?key= に付けて照合する。
 *   - https://developers.google.com/apps-script/guides/content
 *       ContentService の出力は script.googleusercontent.com へリダイレクトされる。
 *       LINE は Webhook の応答にステータス 200 を求めるので、リダイレクトされない HtmlService の出力を返す
 *       （HtmlService ならリダイレクトされない、という点は利用者の報告に基づく。公式資料には明記が無い）。
 *   - https://developers.google.com/apps-script/guides/bound
 *       ウェブアプリとして実行されるときは getActiveSpreadsheet() が使えない。
 *       そのためスプレッドシートの ID をスクリプトプロパティに保存し、ID を指定して開く。
 */

import { App } from '../core/app';
import { LineApiError, LineClient } from '../core/line/client';
import type { Ports } from '../core/ports';
import { TABLES } from '../core/schema';
import type { BroadcastKind } from '../core/usecases/admin';
import { FormAppGateway } from './forms';
import { GasCache, GasClock, GasCrypto, GasHttp, GasLock, GasLogs, GasRandom } from './platform';
import { SCHEDULER_FUNCTION, ensureSchedulerTrigger, ensureSheets, trimLogSheet } from './setup';
import { CachedTables, SheetTables, configCacheKey } from './sheets';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

/** スクリプトプロパティのキー（秘密情報はシートではなくここに置く）。 */
const PROP = {
  spreadsheetId: 'SPREADSHEET_ID',
  accessToken: 'LINE_CHANNEL_ACCESS_TOKEN',
  webhookKey: 'WEBHOOK_KEY',
  memberKeySecret: 'MEMBER_KEY_SECRET',
  webAppUrl: 'WEB_APP_URL',
  /** Webhook への応答の返し方。"html"（既定）または "none"。 */
  webhookResponse: 'WEBHOOK_RESPONSE',
};

/**
 * Webhook への応答の返し方。
 *   html … HtmlService の出力を返す（既定）
 *   none … 何も返さない
 * どちらも「LINE から見てステータス 200 になる」という利用者の報告がある返し方で、公式資料には明記が無い。
 * そのため「③ Webhook URL を LINE に設定」のときに、LINE の疎通確認 API で実際に確かめ、
 * 200 にならなければもう一方へ自動で切り替える。
 */
type WebhookResponseMode = 'html' | 'none';

const MENU_NAME = 'LINE出欠';

// ---------------------------------------------------------------------------
// 共通
// ---------------------------------------------------------------------------

function readProps(): Record<string, string> {
  return PropertiesService.getScriptProperties().getProperties();
}

function openSpreadsheet(props: Record<string, string>): Spreadsheet {
  const id = props[PROP.spreadsheetId];
  if (id !== undefined && id !== '') return SpreadsheetApp.openById(id);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) throw new Error('スプレッドシートが未設定です。スプレッドシートのメニュー、またはスクリプトエディタから setup を実行してください。');
  return active;
}

interface Runtime {
  app: App;
  ports: Ports;
  logs: GasLogs;
  spreadsheet: () => Spreadsheet;
}

/** アダプタ一式を組み立てる。スプレッドシートは、最初に必要になったときに開く。 */
function buildRuntime(props: Record<string, string>): Runtime {
  let opened: Spreadsheet | null = null;
  const spreadsheet = (): Spreadsheet => {
    if (opened === null) opened = openSpreadsheet(props);
    return opened;
  };
  const cache = new GasCache();
  const logs = new GasLogs(spreadsheet);
  const ports: Ports = {
    tables: new CachedTables(new SheetTables(spreadsheet), cache),
    lock: new GasLock(),
    cache,
    http: new GasHttp(),
    forms: new FormAppGateway(),
    clock: new GasClock(),
    random: new GasRandom(),
    crypto: new GasCrypto(),
    logs,
    secrets: {
      lineChannelAccessToken: props[PROP.accessToken] ?? '',
      memberKeySecret: props[PROP.memberKeySecret] ?? '',
    },
  };
  return { app: new App(ports), ports, logs, spreadsheet };
}

function lineClient(runtime: Runtime, token?: string): LineClient {
  return new LineClient(runtime.ports.http, token ?? runtime.ports.secrets.lineChannelAccessToken, runtime.ports.random);
}

function clearConfigCache(): void {
  const cache = CacheService.getScriptCache();
  cache.remove(configCacheKey('settings'));
  cache.remove(configCacheKey('messages'));
}

/** 長さの違いと内容の違いで処理時間が変わりにくい文字列比較。 */
function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % Math.max(1, b.length));
  return diff === 0;
}

function errorText(err: unknown): string {
  if (err instanceof LineApiError) {
    if (err.status === 401) return 'LINE のチャネルアクセストークンが正しくありません（401）。トークンを設定し直してください。';
    return 'LINE API がエラーを返しました（' + err.status + '）: ' + err.body.slice(0, 300);
  }
  return err instanceof Error ? err.message : String(err);
}

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------

/** LINE へ返す応答。ContentService はリダイレクトになるため使わない。 */
function webhookResponse(mode: WebhookResponseMode): GoogleAppsScript.HTML.HtmlOutput | undefined {
  return mode === 'none' ? undefined : HtmlService.createHtmlOutput('OK');
}

/** LINE の Webhook を受け取る。 */
export function doPost(e: GoogleAppsScript.Events.DoPost): GoogleAppsScript.HTML.HtmlOutput | undefined {
  const started = new Date().getTime();
  let runtime: Runtime | null = null;
  let mode: WebhookResponseMode = 'html';
  try {
    const props = readProps();
    if (props[PROP.webhookResponse] === 'none') mode = 'none';
    const expected = props[PROP.webhookKey] ?? '';
    const given = e && e.parameter && typeof e.parameter.key === 'string' ? e.parameter.key : '';
    // 鍵が未発行（セットアップ前）のときも受け付けない
    if (expected === '' || !safeEqual(expected, given)) {
      console.warn('Webhook の鍵が一致しないリクエストを無視しました。');
      return webhookResponse(mode);
    }
    const body = e && e.postData && typeof e.postData.contents === 'string' ? e.postData.contents : '';
    runtime = buildRuntime(props);
    const report = runtime.app.handleWebhook(body);
    if (report.events > 0 || !report.ok) {
      console.log('webhook ' + JSON.stringify(report) + ' ' + (new Date().getTime() - started) + 'ms');
    }
  } catch (err) {
    console.error('Webhook の処理で予期しないエラーが発生しました: ' + errorText(err));
  } finally {
    if (runtime) runtime.logs.flush();
  }
  return webhookResponse(mode);
}

/** ブラウザで URL を開いたときの表示（デプロイできているかの確認用）。 */
export function doGet(): GoogleAppsScript.HTML.HtmlOutput {
  return HtmlService.createHtmlOutput(
    '<p>LINE出欠システムは稼働しています。</p><p>この URL は LINE の Webhook 用です。スプレッドシートのメニュー「' + MENU_NAME + '」から設定してください。</p>',
  );
}

// ---------------------------------------------------------------------------
// 定期実行
// ---------------------------------------------------------------------------

/** 時間主導型トリガーから数分おきに呼ばれる。 */
export function runScheduler(): void {
  const runtime = buildRuntime(readProps());
  try {
    const report = runtime.app.runScheduler(false);
    if (!report.skipped) {
      console.log('scheduler ' + JSON.stringify(report));
      if (report.full) trimLogSheet(runtime.spreadsheet());
    }
  } catch (err) {
    console.error('定期実行に失敗しました: ' + errorText(err));
    runtime.logs.write({ level: 'ERROR', kind: 'scheduler', who: '', message: '定期実行に失敗しました: ' + errorText(err) }, nowStamp());
  } finally {
    runtime.logs.flush();
  }
}

function nowStamp(): string {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
}

// ---------------------------------------------------------------------------
// スプレッドシートのメニュー
// ---------------------------------------------------------------------------

/** スプレッドシートを開いたときにメニューを追加する。 */
export function onOpen(): void {
  SpreadsheetApp.getUi()
    .createMenu(MENU_NAME)
    .addItem('① 初期セットアップ（シートの作成・更新）', 'setup')
    .addItem('② LINE のアクセストークンを設定', 'menuSetToken')
    .addItem('③ Webhook URL を LINE に設定', 'menuSetWebhook')
    .addSeparator()
    .addItem('設定とイベントを点検', 'menuCheck')
    .addItem('LINE 接続テスト', 'menuConnectionTest')
    .addItem('管理者登録コードを発行', 'menuIssueAdminCode')
    .addSeparator()
    .addItem('次回開催の案内を送信', 'menuAnnounce')
    .addItem('未回答者へリマインドを送信', 'menuRemind')
    .addItem('フォームを用意して未送信の回答を送る', 'menuPrepareForms')
    .addItem('定期実行を今すぐ行う', 'menuRunScheduler')
    .addSeparator()
    .addItem('Webhook の鍵を再発行', 'menuRotateWebhookKey')
    .addToUi();
}

/** 「設定」「メッセージ」シートを編集したら、覚えておいた内容を捨てて次回から読み直す。 */
export function onEdit(e: GoogleAppsScript.Events.SheetsOnEdit): void {
  try {
    const name = e.range.getSheet().getName();
    if (name === TABLES.settings.sheetName || name === TABLES.messages.sheetName) clearConfigCache();
  } catch (_err) {
    // 消せなくても、最長 5 分で自動的に読み直される
  }
}

/** メッセージを表示する。画面が無い実行（スクリプトエディタからの実行など）ではログに出す。 */
function notify(title: string, lines: string[]): void {
  const message = lines.join('\n');
  console.log(title + '\n' + message);
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert(title, message, ui.ButtonSet.OK);
  } catch (_err) {
    // 画面が無い場合は、実行ログに出した内容を見てもらう
  }
}

function ask(title: string, message: string): string | null {
  const ui = SpreadsheetApp.getUi();
  const result = ui.prompt(title, message, ui.ButtonSet.OK_CANCEL);
  if (result.getSelectedButton() !== ui.Button.OK) return null;
  return result.getResponseText().trim();
}

function confirm(title: string, message: string): boolean {
  const ui = SpreadsheetApp.getUi();
  return ui.alert(title, message, ui.ButtonSet.OK_CANCEL) === ui.Button.OK;
}

/** メニューの処理を実行し、失敗したら内容を表示する。 */
function guarded(title: string, fn: (runtime: Runtime) => void): void {
  const runtime = buildRuntime(readProps());
  try {
    fn(runtime);
  } catch (err) {
    notify(title, ['処理に失敗しました。', errorText(err)]);
  } finally {
    runtime.logs.flush();
  }
}

/** 初期セットアップ。何度実行してもよい（足りないものだけを補う）。 */
export function setup(): void {
  const store = PropertiesService.getScriptProperties();
  const lines: string[] = [];

  // スプレッドシートを決める（保存済みの ID → いま開いているもの → 新規作成 の順）
  let ss: Spreadsheet | null = null;
  const savedId = store.getProperty(PROP.spreadsheetId);
  if (savedId) {
    try {
      ss = SpreadsheetApp.openById(savedId);
    } catch (_err) {
      ss = null;
    }
  }
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    ss = SpreadsheetApp.create('LINE出欠管理');
    lines.push('スプレッドシートを新規作成しました: ' + ss.getUrl());
  }
  store.setProperty(PROP.spreadsheetId, ss.getId());

  const sheets = ensureSheets(ss);
  if (sheets.createdSheets.length > 0) lines.push('シートを作成しました: ' + sheets.createdSheets.join('、'));
  if (sheets.addedSettings > 0) lines.push('設定項目を ' + sheets.addedSettings + ' 件追加しました。');
  if (sheets.addedMessages > 0) lines.push('メッセージの文面を ' + sheets.addedMessages + ' 件追加しました。');

  // 秘密の値（Webhook の鍵・会員キーの署名用の鍵）を、無ければ発行する
  const random = new GasRandom();
  if (!store.getProperty(PROP.webhookKey)) store.setProperty(PROP.webhookKey, random.hex(16));
  if (!store.getProperty(PROP.memberKeySecret)) store.setProperty(PROP.memberKeySecret, random.hex(32));
  clearConfigCache();

  const runtime = buildRuntime(readProps());
  try {
    const diagnosis = runtime.app.diagnose();
    const settings = runtime.app.context().settings;
    ensureSchedulerTrigger(settings.schedulerIntervalMinutes);
    lines.push('定期実行を ' + settings.schedulerIntervalMinutes + ' 分おきに設定しました。');
    for (const warning of diagnosis.settingsWarnings) lines.push('⚠ 設定: ' + warning);

    const adminCode = runtime.app.adminInviteForSetup();
    lines.push('');
    lines.push('【このあと行うこと】');
    if (!store.getProperty(PROP.accessToken)) lines.push('・メニュー「② LINE のアクセストークンを設定」');
    if (!store.getProperty(PROP.webAppUrl)) lines.push('・ウェブアプリとしてデプロイし、メニュー「③ Webhook URL を LINE に設定」');
    if (adminCode !== null) {
      lines.push('・公式アカウントを友だち追加し、次の「管理者登録コード」をトークで送信（7 日間有効・1 回限り）');
      lines.push('　　' + adminCode);
    }
    lines.push('・「イベント」シートに開催予定を入力（LINE で「イベント登録」と送っても登録できます）');
  } finally {
    runtime.logs.flush();
  }
  notify('初期セットアップが完了しました', lines);
}

/** ② LINE のチャネルアクセストークンを保存する（接続を確認できたときだけ保存する）。 */
export function menuSetToken(): void {
  guarded('LINE のアクセストークン', (runtime) => {
    const token = ask(
      'LINE のアクセストークン',
      'LINE Developers コンソールの「Messaging API設定」で発行した「チャネルアクセストークン（長期）」を貼り付けてください。',
    );
    if (token === null) return;
    if (token === '') {
      notify('LINE のアクセストークン', ['トークンが入力されていません。']);
      return;
    }
    const info = lineClient(runtime, token.replace(/\s+/g, '')).getBotInfo();
    PropertiesService.getScriptProperties().setProperty(PROP.accessToken, token.replace(/\s+/g, ''));
    runtime.app.saveBotBasicId(info.basicId);
    clearConfigCache();
    notify('LINE のアクセストークン', [
      '接続を確認し、トークンを保存しました。',
      '公式アカウント: ' + info.displayName + '（' + info.basicId + '）',
      'ベーシック ID を「設定」シートの LINE_BOT_BASIC_ID に記録しました。',
    ]);
  });
}

function webhookUrlWithKey(webAppUrl: string, key: string): string {
  return webAppUrl + '?key=' + encodeURIComponent(key);
}

/**
 * LINE の疎通確認 API で、Webhook URL が LINE から見てステータス 200 を返すかを確かめる。
 * 200 にならない場合は、応答の返し方（html / none）を切り替えてもう一度確かめる。
 * 起動に時間がかかって 1 回目だけ失敗することがあるので、同じ返し方で 2 回まで試す。
 */
function verifyWebhook(client: LineClient, url: string): string[] {
  const store = PropertiesService.getScriptProperties();
  const original: WebhookResponseMode = store.getProperty(PROP.webhookResponse) === 'none' ? 'none' : 'html';
  const modes: WebhookResponseMode[] = original === 'html' ? ['html', 'none'] : ['none', 'html'];
  const lines: string[] = [];
  let lastFailure = '';

  for (const mode of modes) {
    store.setProperty(PROP.webhookResponse, mode);
    for (let attempt = 0; attempt < 2; attempt++) {
      const test = client.testWebhookEndpoint(url);
      if (test.success) {
        lines.push('疎通確認: 成功（ステータス ' + test.statusCode + '）');
        if (mode !== original) {
          lines.push('応答の返し方を「' + mode + '」に切り替えました（「' + original + '」では LINE から 200 に見えなかったため）。');
        }
        return lines;
      }
      lastFailure = 'ステータス ' + test.statusCode + ' / ' + test.reason + ' ' + test.detail;
    }
  }

  // どちらの返し方でも成功しなかったので、元に戻す
  store.setProperty(PROP.webhookResponse, original);
  lines.push('疎通確認: 失敗（' + lastFailure + '）');
  lines.push('ウェブアプリのデプロイ設定が「次のユーザーとして実行: 自分」「アクセスできるユーザー: 全員」になっているか確認してください。');
  lines.push('コードを更新した場合は、「デプロイを管理」で既存のデプロイを新しいバージョンに更新してください。');
  return lines;
}

/**
 * LINE に Webhook URL を設定し、LINE からの疎通確認の結果を文章にして返す。
 * onAccepted は、LINE が URL を受け付けた直後（疎通確認の前）に呼ばれる。
 */
function applyWebhook(runtime: Runtime, webAppUrl: string, key: string, onAccepted: () => void = () => undefined): string[] {
  const client = lineClient(runtime);
  const url = webhookUrlWithKey(webAppUrl, key);
  let lines: string[] = [];
  client.setWebhookEndpoint(url);
  onAccepted();
  lines.push('LINE に Webhook URL を設定しました。');
  try {
    // 登録の反映を待たずに確かめられるよう、確認する URL を明示する
    lines = lines.concat(verifyWebhook(client, url));
  } catch (err) {
    lines.push('疎通確認を実行できませんでした: ' + errorText(err));
  }
  try {
    const endpoint = client.getWebhookEndpoint();
    if (!endpoint.active) {
      lines.push('');
      lines.push('⚠「Webhook の利用」がオフです。LINE Developers コンソールの「Messaging API設定」でオンにしてください。');
    }
  } catch (_err) {
    // 状態を取得できなくても、設定自体は済んでいる
  }
  return lines;
}

/** ③ ウェブアプリの URL を受け取り、鍵を付けた Webhook URL を LINE に設定する。 */
export function menuSetWebhook(): void {
  guarded('Webhook URL の設定', (runtime) => {
    const store = PropertiesService.getScriptProperties();
    const key = store.getProperty(PROP.webhookKey);
    if (!key) {
      notify('Webhook URL の設定', ['先に「① 初期セットアップ」を実行してください。']);
      return;
    }
    if (!store.getProperty(PROP.accessToken)) {
      notify('Webhook URL の設定', ['先に「② LINE のアクセストークンを設定」を実行してください。']);
      return;
    }
    const saved = store.getProperty(PROP.webAppUrl) ?? '';
    const input = ask(
      'Webhook URL の設定',
      'デプロイしたウェブアプリの URL（https://script.google.com/…/exec）を貼り付けてください。' +
        (saved === '' ? '' : '\n空欄のまま OK を押すと、前回の URL を使います:\n' + saved),
    );
    if (input === null) return;
    const webAppUrl = (input === '' ? saved : input).replace(/\?.*$/, '');
    if (!/^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/.test(webAppUrl)) {
      notify('Webhook URL の設定', [
        'URL の形式が正しくありません。',
        '「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」で表示される、/exec で終わる URL を貼り付けてください。',
      ]);
      return;
    }
    store.setProperty(PROP.webAppUrl, webAppUrl);
    notify('Webhook URL の設定', applyWebhook(runtime, webAppUrl, key));
  });
}

/** Webhook の鍵を作り直す（URL が漏れた疑いがあるときなど）。 */
export function menuRotateWebhookKey(): void {
  guarded('Webhook の鍵を再発行', (runtime) => {
    if (!confirm('Webhook の鍵を再発行', '新しい鍵を発行し、LINE の Webhook URL を更新します。よろしいですか？')) return;
    const store = PropertiesService.getScriptProperties();
    const key = new GasRandom().hex(16);
    const webAppUrl = store.getProperty(PROP.webAppUrl);
    if (!webAppUrl || !store.getProperty(PROP.accessToken)) {
      // LINE 側を更新できないので、新しい鍵だけ保存する（③ を実行するまで Webhook は届かない）
      store.setProperty(PROP.webhookKey, key);
      notify('Webhook の鍵を再発行', [
        '鍵を再発行しました。',
        '⚠ このままでは LINE からのメッセージが届きません。続けて「③ Webhook URL を LINE に設定」を実行してください。',
      ]);
      return;
    }
    // 新しい鍵は、LINE が新しい URL を受け付けてから保存する。
    // 先に保存すると、LINE の更新に失敗したときに古い URL のメッセージがすべて捨てられてしまう
    const lines = applyWebhook(runtime, webAppUrl, key, () => store.setProperty(PROP.webhookKey, key));
    notify('Webhook の鍵を再発行', ['鍵を再発行しました。'].concat(lines));
  });
}

/** LINE との接続・Webhook の設定・今月の送信数を確認する。 */
export function menuConnectionTest(): void {
  guarded('LINE 接続テスト', (runtime) => {
    const client = lineClient(runtime);
    const info = client.getBotInfo();
    runtime.app.saveBotBasicId(info.basicId);
    clearConfigCache();
    const lines = ['公式アカウント: ' + info.displayName + '（' + info.basicId + '）'];
    const endpoint = client.getWebhookEndpoint();
    lines.push('Webhook URL: ' + (endpoint.endpoint === '' ? '未設定' : endpoint.endpoint.replace(/key=[^&]+/, 'key=********')));
    lines.push('Webhook の利用: ' + (endpoint.active ? 'オン' : 'オフ（LINE Developers コンソールでオンにしてください）'));
    const quota = client.getQuota();
    lines.push('今月の送信数: ' + quota.used + ' 通' + (quota.limit === null ? '（上限なし）' : ' / 上限 ' + quota.limit + ' 通'));
    notify('LINE 接続テスト', lines);
  });
}

/** 設定とイベントの入力を点検する。 */
export function menuCheck(): void {
  guarded('設定とイベントの点検', (runtime) => {
    clearConfigCache();
    const d = runtime.app.diagnose();
    const lines: string[] = [];
    lines.push('有効メンバー: ' + d.activeMembers + ' 名（うち管理者 ' + d.admins + ' 名）');
    lines.push('これからの開催予定: ' + (d.upcoming.length === 0 ? 'なし' : ''));
    for (const item of d.upcoming) lines.push('　' + item);
    if (d.pendingFormSync > 0) lines.push('フォームへ未送信の回答: ' + d.pendingFormSync + ' 件');
    lines.push('');
    if (d.settingsWarnings.length === 0 && d.eventProblems.length === 0) lines.push('設定とイベントに問題は見つかりませんでした。');
    for (const warning of d.settingsWarnings) lines.push('⚠ 設定: ' + warning);
    for (const problem of d.eventProblems) lines.push('⚠ イベント: ' + problem);
    const props = readProps();
    if (!props[PROP.accessToken]) lines.push('⚠ LINE のアクセストークンが未設定です。');
    if (!props[PROP.webAppUrl]) lines.push('⚠ Webhook URL が未設定です。');
    const hasTrigger = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === SCHEDULER_FUNCTION);
    if (!hasTrigger) lines.push('⚠ 定期実行のトリガーがありません。「① 初期セットアップ」を実行してください。');
    notify('設定とイベントの点検', lines);
  });
}

/** 管理者登録コードを発行する。 */
export function menuIssueAdminCode(): void {
  guarded('管理者登録コード', (runtime) => {
    if (!confirm('管理者登録コード', 'このコードで登録した人は管理者になります。発行しますか？（7 日間有効・1 回限り）')) return;
    const issued = runtime.app.issueAdminInvite();
    notify('管理者登録コード', ['次のコードを、管理者にする人が公式アカウントのトークで送信してください。', '', issued.display]);
  });
}

function menuBroadcast(kind: BroadcastKind): void {
  const title = kind === 'announce' ? '次回開催の案内を送信' : '未回答者へリマインドを送信';
  guarded(title, (runtime) => {
    const preview = runtime.app.previewBroadcast(kind);
    if (preview === null) {
      notify(title, ['回答を受け付けている開催予定がありません。']);
      return;
    }
    if (preview.targets === 0) {
      notify(title, [preview.label, '送信対象のメンバーがいません。']);
      return;
    }
    let quota = '';
    try {
      const q = lineClient(runtime).getQuota();
      quota = '今月の送信数: ' + q.used + ' 通' + (q.limit === null ? '（上限なし）' : ' / 上限 ' + q.limit + ' 通');
    } catch (_err) {
      quota = '（今月の送信数は取得できませんでした）';
    }
    const message = preview.label + '\n' + preview.targets + ' 名に送信します（プッシュメッセージとして通数に数えられます）。\n' + quota;
    if (!confirm(title, message)) return;
    const result = runtime.app.broadcast(preview.eventId, kind);
    notify(title, ['送信しました: 成功 ' + result.ok + ' 名 / 失敗 ' + result.ng + ' 名']);
  });
}

/** 次回開催の案内を、有効なメンバー全員へ送信する。 */
export function menuAnnounce(): void {
  menuBroadcast('announce');
}

/** 未回答のメンバーへリマインドを送信する。 */
export function menuRemind(): void {
  menuBroadcast('remind');
}

/** これからの開催予定のフォームを用意し、未送信の回答を送る。 */
export function menuPrepareForms(): void {
  guarded('フォームの用意', (runtime) => {
    const result = runtime.app.prepareForms();
    notify('フォームの用意', [
      '作成したフォーム: ' + result.formsCreated + ' 件',
      '送信した回答: ' + result.synced + ' 件' + (result.failed > 0 ? '（失敗 ' + result.failed + ' 件。詳細は「ログ」シート）' : ''),
    ]);
  });
}

/** 定期実行（全体実行）を今すぐ行う。 */
export function menuRunScheduler(): void {
  guarded('定期実行', (runtime) => {
    clearConfigCache();
    const report = runtime.app.runScheduler(true);
    notify('定期実行', [
      '採番したイベント: ' + report.idsAssigned + ' 件',
      '作成したフォーム: ' + report.formsCreated + ' 件',
      'フォームへ送信した回答: ' + report.synced + ' 件（失敗 ' + report.syncFailed + ' 件）',
      'フォームから取り込んだ回答: ' + report.pulled + ' 件',
      '自動案内: ' + (report.announced.length === 0 ? 'なし' : report.announced.join(', ')),
      '自動リマインド: ' + (report.reminded.length === 0 ? 'なし' : report.reminded.join(', ')),
    ]);
  });
}

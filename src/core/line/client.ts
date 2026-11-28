/**
 * LINE Messaging API クライアント（HttpClient ポートの上に実装。プラットフォーム非依存）。
 *
 * 出典（2026-11-28 に確認）: https://developers.line.biz/en/reference/messaging-api/
 *   - 応答:     POST /v2/bot/message/reply     （通数に数えられない）
 *   - プッシュ: POST /v2/bot/message/push      （通数に数えられる）
 *   - 一斉送信: POST /v2/bot/message/multicast （宛先 500 件まで。通数に数えられる）
 *   - リトライキー X-Line-Retry-Key は push / multicast などで使える（reply に付けると 400）。
 *     同じキーの再送が受理済みなら 409 が返る。
 */

import type { HttpClient, HttpResponse, Random } from '../ports';
import { LIMITS } from './limits';
import type { LineBotInfo, LineMessage, LineProfile, LineQuota } from './types';

export const LINE_API_BASE = 'https://api.line.me';

/** LINE API がエラーを返したときの例外。 */
export class LineApiError extends Error {
  readonly status: number;
  readonly body: string;
  readonly endpoint: string;

  constructor(endpoint: string, status: number, body: string) {
    super('LINE API エラー ' + status + ' (' + endpoint + '): ' + body.slice(0, 500));
    this.name = 'LineApiError';
    this.status = status;
    this.body = body;
    this.endpoint = endpoint;
  }
}

export interface WebhookEndpointInfo {
  endpoint: string;
  active: boolean;
}

export interface WebhookTestResult {
  success: boolean;
  statusCode: number;
  reason: string;
  detail: string;
}

function parseJson(body: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch (_err) {
    return {};
  }
}

export class LineClient {
  constructor(
    private readonly http: HttpClient,
    private readonly accessToken: string,
    private readonly random: Random,
    private readonly baseUrl: string = LINE_API_BASE,
  ) {}

  /** 応答メッセージを送る（応答トークンは 1 回だけ使える）。 */
  reply(replyToken: string, messages: LineMessage[]): void {
    this.post('/v2/bot/message/reply', { replyToken, messages }, false);
  }

  /** 1 人にプッシュメッセージを送る。 */
  push(to: string, messages: LineMessage[]): void {
    this.post('/v2/bot/message/push', { to, messages }, true);
  }

  /** 複数人（500 人まで）に同じメッセージを送る。 */
  multicast(to: string[], messages: LineMessage[]): void {
    if (to.length === 0) return;
    if (to.length > LIMITS.multicastRecipients) {
      throw new Error('multicast の宛先は ' + LIMITS.multicastRecipients + ' 件までです');
    }
    this.post('/v2/bot/message/multicast', { to, messages }, true);
  }

  /** プロフィール（表示名）を取得する。友だちでない・ブロック中などで取得できなければ null。 */
  getProfile(userId: string): LineProfile | null {
    const res = this.get('/v2/bot/profile/' + encodeURIComponent(userId));
    if (res.status === 404) return null;
    if (res.status < 200 || res.status >= 300) throw new LineApiError('/v2/bot/profile', res.status, res.body);
    const json = parseJson(res.body);
    return { displayName: typeof json.displayName === 'string' ? json.displayName : '' };
  }

  /** 公式アカウント自身の情報（ベーシック ID など）を取得する。 */
  getBotInfo(): LineBotInfo {
    const json = this.getJson('/v2/bot/info');
    return {
      userId: typeof json.userId === 'string' ? json.userId : '',
      basicId: typeof json.basicId === 'string' ? json.basicId : '',
      displayName: typeof json.displayName === 'string' ? json.displayName : '',
    };
  }

  /** 今月の送信上限と送信済み数を取得する。 */
  getQuota(): LineQuota {
    const quota = this.getJson('/v2/bot/message/quota');
    const consumption = this.getJson('/v2/bot/message/quota/consumption');
    return {
      limit: quota.type === 'limited' && typeof quota.value === 'number' ? quota.value : null,
      used: typeof consumption.totalUsage === 'number' ? consumption.totalUsage : 0,
    };
  }

  /** 現在設定されている Webhook URL を取得する。 */
  getWebhookEndpoint(): WebhookEndpointInfo {
    const json = this.getJson('/v2/bot/channel/webhook/endpoint');
    return {
      endpoint: typeof json.endpoint === 'string' ? json.endpoint : '',
      active: json.active === true,
    };
  }

  /** Webhook URL を設定する（反映まで最大 1 分ほどかかることがある）。 */
  setWebhookEndpoint(endpoint: string): void {
    const res = this.http.request({
      method: 'PUT',
      url: this.baseUrl + '/v2/bot/channel/webhook/endpoint',
      headers: this.headers(),
      body: JSON.stringify({ endpoint }),
    });
    if (res.status < 200 || res.status >= 300) throw new LineApiError('/v2/bot/channel/webhook/endpoint', res.status, res.body);
  }

  /**
   * LINE から Webhook URL へ疎通確認のリクエストを送らせ、その結果を得る。
   * endpoint を指定すると、登録済みの URL ではなくその URL を確認する
   * （URL の登録は反映まで最大 1 分ほどかかることがあるため、登録直後は明示する）。
   */
  testWebhookEndpoint(endpoint?: string): WebhookTestResult {
    const res = this.http.request({
      method: 'POST',
      url: this.baseUrl + '/v2/bot/channel/webhook/test',
      headers: this.headers(),
      body: JSON.stringify(endpoint === undefined ? {} : { endpoint }),
    });
    if (res.status < 200 || res.status >= 300) throw new LineApiError('/v2/bot/channel/webhook/test', res.status, res.body);
    const json = parseJson(res.body);
    return {
      success: json.success === true,
      statusCode: typeof json.statusCode === 'number' ? json.statusCode : 0,
      reason: typeof json.reason === 'string' ? json.reason : '',
      detail: typeof json.detail === 'string' ? json.detail : '',
    };
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + this.accessToken,
    };
  }

  private get(path: string): HttpResponse {
    return this.http.request({ method: 'GET', url: this.baseUrl + path, headers: { Authorization: 'Bearer ' + this.accessToken } });
  }

  private getJson(path: string): Record<string, unknown> {
    const res = this.get(path);
    if (res.status < 200 || res.status >= 300) throw new LineApiError(path, res.status, res.body);
    return parseJson(res.body);
  }

  private post(path: string, payload: unknown, retryable: boolean): void {
    const headers = this.headers();
    if (retryable) headers['X-Line-Retry-Key'] = this.retryKey();
    const body = JSON.stringify(payload);
    let res = this.http.request({ method: 'POST', url: this.baseUrl + path, headers, body });
    // サーバー側の一時的なエラーのときだけ、同じリトライキーで 1 回だけ再送する
    if (retryable && res.status >= 500) {
      res = this.http.request({ method: 'POST', url: this.baseUrl + path, headers, body });
    }
    // 409 は「同じリトライキーのリクエストを受理済み」＝送信済みなので成功として扱う
    if (retryable && res.status === 409) return;
    if (res.status < 200 || res.status >= 300) throw new LineApiError(path, res.status, res.body);
  }

  /** リトライキー（16 進の UUID 形式）。 */
  private retryKey(): string {
    const h = this.random.hex(16);
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20, 32);
  }
}

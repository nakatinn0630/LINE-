/**
 * LINE出欠システム（紹介制コミュニティ向け） v0.1.0
 *
 * このファイルは src/ 以下の TypeScript から自動生成されています（npm run build）。
 * 動作を変えたいときは、まずスプレッドシートの「設定」「メッセージ」シートを編集してください。
 * プログラム自体を直す場合は、このファイルではなく src/ を編集してビルドし直します。
 */
var LineAttendance = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // src/gas/index.ts
  var index_exports = {};
  __export(index_exports, {
    doGet: () => doGet,
    doPost: () => doPost,
    menuAnnounce: () => menuAnnounce,
    menuCheck: () => menuCheck,
    menuConnectionTest: () => menuConnectionTest,
    menuIssueAdminCode: () => menuIssueAdminCode,
    menuPrepareForms: () => menuPrepareForms,
    menuRemind: () => menuRemind,
    menuRotateWebhookKey: () => menuRotateWebhookKey,
    menuRunScheduler: () => menuRunScheduler,
    menuSetToken: () => menuSetToken,
    menuSetWebhook: () => menuSetWebhook,
    onEdit: () => onEdit,
    onOpen: () => onOpen,
    runScheduler: () => runScheduler2,
    setup: () => setup
  });

  // src/core/text.ts
  function toHalfWidth(input) {
    let out = "";
    for (let i = 0; i < input.length; i++) {
      const code = input.charCodeAt(i);
      if (code >= 65281 && code <= 65374) {
        out += String.fromCharCode(code - 65248);
      } else if (code === 12288) {
        out += " ";
      } else {
        out += input.charAt(i);
      }
    }
    return out;
  }
  function normalizeCommand(input) {
    return toHalfWidth(input).replace(/\s+/g, " ").trim().toLowerCase();
  }
  function neutralizeFormula(input) {
    if (input.length === 0) return input;
    const map = { "=": "＝", "+": "＋", "-": "－", "@": "＠" };
    const replaced = map[input.charAt(0)];
    return replaced === void 0 ? input : replaced + input.slice(1);
  }
  function truncate(input, max, ellipsis = "…") {
    if (max <= 0) return "";
    if (input.length <= max) return input;
    let end = Math.max(0, max - ellipsis.length);
    const last = input.charCodeAt(end - 1);
    if (end > 0 && last >= 55296 && last <= 56319) end -= 1;
    return input.slice(0, end) + (max >= ellipsis.length ? ellipsis : "");
  }
  function stripControl(input, keepNewline) {
    let out = "";
    for (let i = 0; i < input.length; i++) {
      const code = input.charCodeAt(i);
      const isControl = code < 32 || code === 127 || code >= 128 && code <= 159;
      const isInvisible = code === 8203 || code === 8206 || code === 8207 || code === 65279 || code >= 8234 && code <= 8238;
      if (isInvisible) continue;
      if (code >= 55296 && code <= 56319) {
        const next = input.charCodeAt(i + 1);
        if (next >= 56320 && next <= 57343) {
          out += input.charAt(i) + input.charAt(i + 1);
          i += 1;
        }
        continue;
      }
      if (code >= 56320 && code <= 57343) continue;
      if (isControl) {
        if (code === 10 && keepNewline) out += "\n";
        else out += " ";
      } else {
        out += input.charAt(i);
      }
    }
    return out;
  }
  function cleanSingleLine(input, max) {
    const flat = stripControl(String(input), false).replace(/[ 　]+/g, " ").trim();
    return neutralizeFormula(truncate(flat, max, ""));
  }
  function cleanMultiline(input, max) {
    const normalized = String(input).replace(/\r\n?/g, "\n");
    const stripped = stripControl(normalized, true).split("\n").map((line) => line.replace(/[ 　]+$/g, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return neutralizeFormula(truncate(stripped, max, ""));
  }
  function parseBoolean(input) {
    const s = normalizeCommand(input);
    if (["はい", "true", "yes", "y", "on", "1", "有効", "する", "○", "o"].indexOf(s) >= 0) return true;
    if (["いいえ", "false", "no", "n", "off", "0", "無効", "しない", "×", "x"].indexOf(s) >= 0) return false;
    return null;
  }
  function parseList(input) {
    const out = [];
    const parts = String(input).split(/[,、，\n]/);
    for (const part of parts) {
      const item = part.trim();
      if (item !== "" && out.indexOf(item) < 0) out.push(item);
    }
    return out;
  }
  function parseNonNegativeInt(input) {
    const s = toHalfWidth(String(input)).trim();
    if (!/^\d{1,9}$/.test(s)) return null;
    return Number(s);
  }
  function fillTemplate(template, vars) {
    return template.replace(/\{([A-Za-z0-9_]+)\}/g, (_whole, name) => {
      const value = vars[name];
      return value === void 0 ? "" : String(value);
    });
  }
  function joinNames(names, maxLength) {
    var _a;
    if (names.length === 0) return "";
    let out = "";
    for (let i = 0; i < names.length; i++) {
      const name = (_a = names[i]) != null ? _a : "";
      const next = out === "" ? name : out + "、" + name;
      const rest = names.length - i - 1;
      const suffix = rest > 0 ? " ほか" + rest + "名" : "";
      if (next.length + suffix.length > maxLength && out !== "") {
        return out + " ほか" + (names.length - i) + "名";
      }
      out = next;
    }
    return out;
  }

  // src/core/datetime.ts
  var WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }
  function pad4(n) {
    return ("0000" + n).slice(-4);
  }
  function isValidYmd(y, m, d) {
    if (y < 1900 || y > 2999 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }
  function parseDate(input) {
    const s = toHalfWidth(String(input)).trim();
    const m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?(?=$|[\sT(（])/.exec(s);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (!isValidYmd(y, mo, d)) return null;
    return pad4(y) + "-" + pad2(mo) + "-" + pad2(d);
  }
  function parseTime(input) {
    let s = toHalfWidth(String(input)).trim();
    let meridiem = null;
    if (/午後|(^|[^a-z])p\.?m\.?(?![a-z])/i.test(s)) meridiem = "pm";
    else if (/午前|(^|[^a-z])a\.?m\.?(?![a-z])/i.test(s)) meridiem = "am";
    if (meridiem !== null) {
      s = s.replace(/午後|午前/g, " ").replace(/(^|[^a-z])[ap]\.?m\.?(?![a-z])/gi, "$1 ").replace(/\s+/g, " ").trim();
    }
    let h;
    let mi;
    const colon = /(?:^|[\sT])(\d{1,2}):(\d{2})(?::\d{2})?(?=$|\s)/.exec(s);
    if (colon) {
      h = Number(colon[1]);
      mi = Number(colon[2]);
    } else {
      const kanji = /(?:^|\s)(\d{1,2})時(?:(\d{1,2})分?|(半))?(?=$|\s)/.exec(s);
      if (!kanji) return null;
      h = Number(kanji[1]);
      mi = kanji[3] ? 30 : kanji[2] ? Number(kanji[2]) : 0;
    }
    if (meridiem !== null) {
      if (h < 1 || h > 12) return null;
      if (meridiem === "pm" && h < 12) h += 12;
      if (meridiem === "am" && h === 12) h = 0;
    }
    if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return pad2(h) + ":" + pad2(mi);
  }
  var DATE_HEAD = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/;
  function splitDateTime(input) {
    const s = toHalfWidth(String(input)).trim();
    const date = parseDate(s);
    if (!date) return null;
    const rest = s.replace(DATE_HEAD, "").replace(/^T/i, " ").trim().replace(/^[(（][^)）]*[)）]\s*/, "");
    if (rest === "") return { date, time: "" };
    const time = parseTime(rest);
    if (!time) return null;
    return { date, time };
  }
  function parseDateTime(input, defaultTime) {
    const parts = splitDateTime(input);
    if (!parts) return null;
    return parts.date + "T" + (parts.time === "" ? defaultTime : parts.time);
  }
  function splitMonthDayTime(input, today) {
    const s = toHalfWidth(String(input)).trim();
    const m = /^(\d{1,2})\s*[/月]\s*(\d{1,2})\s*日?(?=$|[\s(（])/.exec(s);
    if (!m) return null;
    const year = Number(today.slice(0, 4));
    for (const y of [year, year + 1]) {
      const candidate = splitDateTime(y + "-" + m[1] + "-" + m[2] + " " + s.slice(m[0].length));
      if (candidate && candidate.date >= today) return candidate;
    }
    return null;
  }
  function toUtcMs(date) {
    const y = Number(date.slice(0, 4));
    const m = Number(date.slice(5, 7));
    const d = Number(date.slice(8, 10));
    return Date.UTC(y, m - 1, d);
  }
  function addDays(date, n) {
    const t = new Date(toUtcMs(date) + n * 864e5);
    return pad4(t.getUTCFullYear()) + "-" + pad2(t.getUTCMonth() + 1) + "-" + pad2(t.getUTCDate());
  }
  function diffDays(from, to) {
    return Math.round((toUtcMs(to) - toUtcMs(from)) / 864e5);
  }
  function weekdayJa(date) {
    var _a;
    return (_a = WEEKDAYS[new Date(toUtcMs(date)).getUTCDay()]) != null ? _a : "";
  }
  function formatDateJa(date, today) {
    const y = Number(date.slice(0, 4));
    const m = Number(date.slice(5, 7));
    const d = Number(date.slice(8, 10));
    const head = date.slice(0, 4) === today.slice(0, 4) ? "" : y + "/";
    return head + m + "/" + d + "(" + weekdayJa(date) + ")";
  }
  function formatDateTimeJa(local, today) {
    return formatDateJa(local.slice(0, 10), today) + " " + local.slice(11, 16);
  }
  function toMinute(local) {
    return local.slice(0, 10) + "T" + local.slice(11, 16);
  }
  function toSheetTimestamp(local) {
    const s = local.length >= 19 ? local.slice(0, 19) : toMinute(local) + ":00";
    return s.replace("T", " ");
  }
  function formatEventWhen(date, startTime, endTime, today) {
    let out = formatDateJa(date, today);
    if (startTime !== "") out += " " + startTime + "〜" + endTime;
    else if (endTime !== "") out += " 〜" + endTime;
    return out;
  }

  // src/core/line/limits.ts
  var LIMITS = {
    messagesPerRequest: 5,
    textLength: 5e3,
    quickReplyItems: 13,
    quickReplyLabel: 20,
    flexButtonLabel: 40,
    altText: 1500,
    postbackData: 300,
    displayText: 300,
    messageActionText: 300,
    uriLength: 1e4,
    carouselBubbles: 12,
    bubbleBytes: 30 * 1024,
    carouselBytes: 50 * 1024,
    multicastRecipients: 500
  };
  var LABEL_MAX = LIMITS.quickReplyLabel;

  // src/core/line/client.ts
  var LINE_API_BASE = "https://api.line.me";
  var LineApiError = class extends Error {
    constructor(endpoint, status, body) {
      super("LINE API エラー " + status + " (" + endpoint + "): " + body.slice(0, 500));
      __publicField(this, "status");
      __publicField(this, "body");
      __publicField(this, "endpoint");
      this.name = "LineApiError";
      this.status = status;
      this.body = body;
      this.endpoint = endpoint;
    }
  };
  function parseJson(body) {
    try {
      const parsed = JSON.parse(body);
      return parsed !== null && typeof parsed === "object" ? parsed : {};
    } catch (_err) {
      return {};
    }
  }
  var LineClient = class {
    constructor(http, accessToken, random, baseUrl = LINE_API_BASE) {
      __publicField(this, "http", http);
      __publicField(this, "accessToken", accessToken);
      __publicField(this, "random", random);
      __publicField(this, "baseUrl", baseUrl);
    }
    /** 応答メッセージを送る（応答トークンは 1 回だけ使える）。 */
    reply(replyToken, messages) {
      this.post("/v2/bot/message/reply", { replyToken, messages }, false);
    }
    /** 1 人にプッシュメッセージを送る。 */
    push(to, messages) {
      this.post("/v2/bot/message/push", { to, messages }, true);
    }
    /** 複数人（500 人まで）に同じメッセージを送る。 */
    multicast(to, messages) {
      if (to.length === 0) return;
      if (to.length > LIMITS.multicastRecipients) {
        throw new Error("multicast の宛先は " + LIMITS.multicastRecipients + " 件までです");
      }
      this.post("/v2/bot/message/multicast", { to, messages }, true);
    }
    /** プロフィール（表示名）を取得する。友だちでない・ブロック中などで取得できなければ null。 */
    getProfile(userId) {
      const res = this.get("/v2/bot/profile/" + encodeURIComponent(userId));
      if (res.status === 404) return null;
      if (res.status < 200 || res.status >= 300) throw new LineApiError("/v2/bot/profile", res.status, res.body);
      const json = parseJson(res.body);
      return { displayName: typeof json.displayName === "string" ? json.displayName : "" };
    }
    /** 公式アカウント自身の情報（ベーシック ID など）を取得する。 */
    getBotInfo() {
      const json = this.getJson("/v2/bot/info");
      return {
        userId: typeof json.userId === "string" ? json.userId : "",
        basicId: typeof json.basicId === "string" ? json.basicId : "",
        displayName: typeof json.displayName === "string" ? json.displayName : ""
      };
    }
    /** 今月の送信上限と送信済み数を取得する。 */
    getQuota() {
      const quota = this.getJson("/v2/bot/message/quota");
      const consumption = this.getJson("/v2/bot/message/quota/consumption");
      return {
        limit: quota.type === "limited" && typeof quota.value === "number" ? quota.value : null,
        used: typeof consumption.totalUsage === "number" ? consumption.totalUsage : 0
      };
    }
    /** 現在設定されている Webhook URL を取得する。 */
    getWebhookEndpoint() {
      const json = this.getJson("/v2/bot/channel/webhook/endpoint");
      return {
        endpoint: typeof json.endpoint === "string" ? json.endpoint : "",
        active: json.active === true
      };
    }
    /** Webhook URL を設定する（反映まで最大 1 分ほどかかることがある）。 */
    setWebhookEndpoint(endpoint) {
      const res = this.http.request({
        method: "PUT",
        url: this.baseUrl + "/v2/bot/channel/webhook/endpoint",
        headers: this.headers(),
        body: JSON.stringify({ endpoint })
      });
      if (res.status < 200 || res.status >= 300) throw new LineApiError("/v2/bot/channel/webhook/endpoint", res.status, res.body);
    }
    /**
     * LINE から Webhook URL へ疎通確認のリクエストを送らせ、その結果を得る。
     * endpoint を指定すると、登録済みの URL ではなくその URL を確認する
     * （URL の登録は反映まで最大 1 分ほどかかることがあるため、登録直後は明示する）。
     */
    testWebhookEndpoint(endpoint) {
      const res = this.http.request({
        method: "POST",
        url: this.baseUrl + "/v2/bot/channel/webhook/test",
        headers: this.headers(),
        body: JSON.stringify(endpoint === void 0 ? {} : { endpoint })
      });
      if (res.status < 200 || res.status >= 300) throw new LineApiError("/v2/bot/channel/webhook/test", res.status, res.body);
      const json = parseJson(res.body);
      return {
        success: json.success === true,
        statusCode: typeof json.statusCode === "number" ? json.statusCode : 0,
        reason: typeof json.reason === "string" ? json.reason : "",
        detail: typeof json.detail === "string" ? json.detail : ""
      };
    }
    headers() {
      return {
        "Content-Type": "application/json",
        Authorization: "Bearer " + this.accessToken
      };
    }
    get(path) {
      return this.http.request({ method: "GET", url: this.baseUrl + path, headers: { Authorization: "Bearer " + this.accessToken } });
    }
    getJson(path) {
      const res = this.get(path);
      if (res.status < 200 || res.status >= 300) throw new LineApiError(path, res.status, res.body);
      return parseJson(res.body);
    }
    post(path, payload, retryable) {
      const headers = this.headers();
      if (retryable) headers["X-Line-Retry-Key"] = this.retryKey();
      const body = JSON.stringify(payload);
      let res = this.http.request({ method: "POST", url: this.baseUrl + path, headers, body });
      if (retryable && res.status >= 500) {
        res = this.http.request({ method: "POST", url: this.baseUrl + path, headers, body });
      }
      if (retryable && res.status === 409) return;
      if (res.status < 200 || res.status >= 300) throw new LineApiError(path, res.status, res.body);
    }
    /** リトライキー（16 進の UUID 形式）。 */
    retryKey() {
      const h = this.random.hex(16);
      return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20, 32);
    }
  };

  // src/core/messages.ts
  var MESSAGE_DEFAULTS = {
    // ---- メニュー（クイックリプライのボタン名。20 文字以内） ----
    "menu.next": "次回開催",
    "menu.status": "出欠確認",
    "menu.list": "今後の予定",
    "menu.invite": "招待",
    "menu.help": "メニュー",
    "menu.admin": "管理",
    "menu.adminSummary": "集計",
    "menu.adminAnnounce": "案内送信",
    "menu.adminRemind": "リマインド",
    "menu.adminCreate": "イベント登録",
    "menu.adminMembers": "メンバー",
    "menu.adminPending": "承認待ち",
    // ---- ボタン（20 文字以内） ----
    "button.comment": "コメントを書く",
    "button.answer": "出欠を回答する",
    "button.change": "回答を変更する",
    "button.share": "LINEで招待を送る",
    "button.newCode": "新しいコードを発行",
    "button.send": "送信する",
    "button.cancel": "やめる",
    "button.pickDateTime": "日時を選ぶ",
    "button.skip": "なし",
    "button.register": "登録する",
    "button.approve": "承認する",
    "button.reject": "見送る",
    "button.formSuffix": "で回答",
    // ---- ラベル ----
    "label.when": "日時",
    "label.place": "場所",
    "label.detail": "詳細",
    "label.deadline": "回答期限",
    "label.attending": "出席予定",
    "label.title": "タイトル",
    "label.expires": "有効期限",
    "label.usesLeft": "登録できる人数",
    "label.referrer": "紹介者",
    "label.joinedAt": "登録日時",
    "word.unanswered": "未回答",
    "word.unlimited": "無制限",
    "word.noExpiry": "無期限",
    "word.none": "なし",
    // ---- 登録（紹介制） ----
    "welcome.invite": "{community}へようこそ。\nこのアカウントは紹介制です。ご紹介者から受け取った「紹介コード」を、このトークに送信してください。",
    "welcome.open": "{community}へようこそ。ご利用登録を行います。",
    "welcome.back": "{name}さん、おかえりなさい。下のメニューからご利用いただけます。",
    "register.askCode": "ご利用には紹介コードが必要です。ご紹介者から受け取った「紹介コード」（英数字 8 文字）を送信してください。",
    "register.codeInvalid": "紹介コードを確認できませんでした。コードをお確かめのうえ、もう一度送信してください。",
    "register.codeExpired": "この紹介コードは有効期限が切れています。ご紹介者に新しいコードの発行をご依頼ください。",
    "register.codeUsedUp": "この紹介コードは利用できる人数の上限に達しています。ご紹介者に新しいコードの発行をご依頼ください。",
    "register.locked": "紹介コードの確認に続けて失敗したため、受付を一時停止しています。{minutes}分ほどおいてからお試しください。",
    "register.askName": "紹介コードを確認しました{referrer}。\n続けて、お名前（フルネーム）を送信してください。",
    "register.askNameOpen": "お名前（フルネーム）を送信してください。",
    "register.referrer": "（ご紹介者: {name}さん）",
    "register.nameInvalid": "お名前は 1〜{max} 文字で送信してください。",
    "register.done": "{name}さん、登録が完了しました。\n下のメニューから「次回開催」の確認や出欠の回答ができます。",
    "register.pending": "{name}さん、登録を受け付けました。管理者の承認後にご利用いただけます。承認されましたらお知らせします。",
    "register.stillPending": "現在、管理者の承認待ちです。承認まで今しばらくお待ちください。",
    "register.approved": "{name}さん、登録が承認されました。下のメニューからご利用いただけます。",
    "member.suspended": "このアカウントは現在ご利用いただけません。管理者にお問い合わせください。",
    // ---- 共通 ----
    "help.member": "【メニュー】\n・次回開催 … 次回の開催予定と出欠の回答\n・出欠確認 … ご自身の回答と出欠状況\n・今後の予定 … 開催予定の一覧\n・招待 … 紹介コードの発行\n\n下のボタンを押すか、同じ言葉を送信してください。",
    "help.admin": "【管理メニュー】\n・集計 … 出欠の集計と未回答者\n・案内送信 … メンバー全員へ開催案内を送信\n・リマインド … 未回答者へ回答のお願いを送信\n・イベント登録 … 開催予定を登録\n・メンバー … メンバーの一覧\n・承認待ち … 登録の承認\n\n設定やイベントの詳細な編集はスプレッドシートで行えます。",
    "fallback": "下のメニューから操作を選んでください。",
    "cancelled": "操作を取り消しました。",
    "error.generic": "申し訳ありません。処理中にエラーが発生しました。時間をおいてもう一度お試しください。",
    "error.busy": "ただいま混み合っています。少し時間をおいてもう一度お試しください。",
    "textOnly": "文字で送信してください。",
    // ---- 開催予定 ----
    "event.none": "現在、ご案内できる開催予定はありません。決まり次第お知らせします。",
    "event.notFound": "該当する開催予定が見つかりませんでした。「次回開催」から確認してください。",
    "event.heading.next": "次回開催のご案内",
    "event.heading.upcoming": "開催予定",
    "event.heading.announce": "開催のご案内",
    "event.heading.remind": "出欠のご回答をお願いします",
    "event.attendingCount": "{count}名",
    "event.attendingCountCap": "{count}名（定員{capacity}名）",
    "event.yourAnswer": "あなたの回答: {choice}",
    "event.yourComment": "コメント: {comment}",
    "event.prompt": "出欠をお選びください。",
    "event.closed": "回答の受付は終了しました。",
    "event.deadlinePassed": "回答期限を過ぎています。変更は管理者に直接ご連絡ください。",
    "event.changeNotAllowed": "回答の変更は管理者に直接ご連絡ください。",
    "event.formPrompt": "下のボタンから Google フォームを開き、「送信」を押すと回答が完了します。",
    "event.formUnavailable": "回答フォームを準備中です。少し時間をおいてもう一度お試しください。",
    // ---- 出欠回答 ----
    "answer.done": "{event} に「{choice}」で回答しました。",
    "answer.changed": "{event} の回答を「{previous}」から「{choice}」に変更しました。",
    "answer.same": "{event} は「{choice}」で回答済みです。",
    "answer.closed": "この開催予定は現在、回答を受け付けていません。",
    "answer.deadlinePassed": "回答期限（{deadline}）を過ぎています。変更は管理者に直接ご連絡ください。",
    "answer.full": "申し訳ありません。定員（{capacity}名）に達したため「{choice}」では受け付けできません。",
    "answer.invalidChoice": "回答は「{choices}」から選んでください。",
    "answer.changeNotAllowed": "回答の変更は受け付けていません。管理者に直接ご連絡ください。",
    "comment.ask": "コメントを入力して送信してください（{max}文字以内）。\n例: 30分ほど遅れます",
    "comment.done": "コメントを受け付けました。",
    "comment.needAnswer": "先に出欠を回答してください。",
    "comment.notAllowed": "コメントは受け付けていません。",
    // ---- 出欠確認 ----
    "status.heading": "【出欠確認】",
    "status.event": "■ {when} {title}",
    "status.count": "{choice} {count}名",
    "status.names": "{choice}: {names}",
    "status.formNote": "※ フォームで送信した回答は、反映まで少し時間がかかることがあります。",
    // ---- 招待 ----
    "invite.heading.issued": "紹介コードを発行しました",
    "invite.heading.current": "現在有効な紹介コード",
    "invite.note": "下のボタンから、ご紹介したい方へ招待メッセージを送れます（次のメッセージを転送しても招待できます）。",
    "invite.usesLeft": "{count}名",
    "invite.limit": "有効な紹介コードが上限（{max}件）に達しているため、新しいコードは発行できません。",
    "invite.notAllowed": "紹介コードの発行は管理者のみ行えます。管理者にご相談ください。",
    "invite.shareText": "{community}にご招待します。\n\n1. 下のリンクから公式LINEを友だち追加\n{url}\n\n2. トーク画面で紹介コード「{code}」を送信\n\n有効期限: {expires}",
    "invite.shareTextNoUrl": "{community}にご招待します。\n\n1. 公式LINEを友だち追加\n2. トーク画面で紹介コード「{code}」を送信\n\n有効期限: {expires}",
    // ---- 名前変更 ----
    "rename.ask": "新しいお名前を送信してください（{max}文字以内）。",
    "rename.done": "お名前を「{name}」に変更しました。",
    // ---- 管理者 ----
    "admin.eventProblems": "⚠「イベント」シートに入力の不備が {count} 件あり、その行は案内されていません。スプレッドシートのメニュー「LINE出欠」→「設定とイベントを点検」で確認してください。",
    "admin.summary.heading": "【出欠集計】{when} {title}",
    "admin.summary.total": "有効メンバー {members}名 / 回答 {answered}名 / 未回答 {unanswered}名",
    "admin.summary.group": "▼{choice} {count}名",
    "admin.summary.nameWithComment": "{name}（{comment}）",
    "admin.summary.unanswered": "▼未回答 {count}名",
    "admin.summary.capacity": "定員 {capacity}名（出席予定 {attending}名）",
    "admin.summary.form": "フォーム（回答の集計・編集）:\n{url}",
    "admin.summary.pendingSync": "※ フォーム未連携の回答が {count}件あります（定期実行で再送されます）。",
    "admin.announce.confirm": "{when} {title} の案内を、メンバー {count}名に送信します。\n{quota}\n送信してよろしいですか？",
    "admin.remind.confirm": "{when} {title} の未回答者 {count}名に、回答のお願いを送信します。\n{quota}\n送信してよろしいですか？",
    "admin.quota": "今月の送信数: {used}通 / 上限 {limit}通（今回の送信後: {after}通）",
    "admin.quotaUnlimited": "今月の送信数: {used}通（上限なしのプラン）",
    "admin.quotaUnknown": "（今月の送信可能数は取得できませんでした）",
    "admin.quotaOver": "⚠ 今回の送信で今月の上限を超えます。上限を超えた分は送信できません。",
    "admin.announce.done": "{count}名に案内を送信しました。",
    "admin.remind.done": "{count}名にリマインドを送信しました。",
    "admin.send.partial": "{ok}名に送信しました。{ng}名分は送信に失敗しました（詳細は「ログ」シート）。",
    "admin.send.failed": "送信に失敗しました。LINE の送信上限やアクセストークンをご確認ください（詳細は「ログ」シート）。",
    "admin.send.noTarget": "送信対象のメンバーがいません。",
    "admin.send.duplicate": "この送信はすでに実行されています。",
    "admin.send.expired": "確認の有効時間が過ぎました。もう一度最初からやり直してください。",
    "admin.remind.none": "未回答のメンバーはいません。",
    "admin.create.askTitle": "登録する開催予定のタイトルを送信してください。\n例: 12月定例会",
    "admin.create.askWhen": "開催日時を指定してください。\n下の「日時を選ぶ」を押すか、「2026-12-10 19:00」の形式で送信してください。",
    "admin.create.whenInvalid": "日時を読み取れませんでした。「2026-12-10 19:00」の形式で送信してください。",
    "admin.create.whenPast": "過去の日時は登録できません。もう一度指定してください。",
    "admin.create.askPlace": "場所を送信してください（決まっていなければ「なし」）。",
    "admin.create.confirmHeading": "この内容で登録しますか？",
    "admin.create.done": "開催予定を登録しました。\n定員・回答期限・詳細・終了時刻は「イベント」シートで追記できます。",
    "admin.create.titleInvalid": "タイトルは 1〜{max} 文字で送信してください。",
    "admin.members.heading": "【メンバー】有効 {active}名 / 承認待ち {pending}名 / 停止・ブロック {inactive}名",
    "admin.members.line": "{name}{role}（紹介: {referrer}）",
    "admin.members.roleAdmin": "★",
    "admin.pending.none": "承認待ちのメンバーはいません。",
    "admin.pending.heading": "【承認待ち】{count}名",
    "admin.pending.item": "{name}さん（紹介者: {referrer}）",
    "admin.approve.done": "{name}さんを承認しました。",
    "admin.reject.done": "{name}さんの登録を見送りました（状態を「停止」にしました）。",
    "admin.approve.already": "すでに処理済みです。",
    "admin.notifyJoin": "新しい登録がありました。\n{name}さん（紹介者: {referrer}）",
    "admin.notifyJoinPending": "登録の承認待ちがあります。\n{name}さん（紹介者: {referrer}）",
    // ---- Google フォーム ----
    "form.title": "{community} 出欠 {title}",
    "form.titleCommon": "{community} 出欠",
    "form.description": "{when}\n{place}\n\nこのフォームは LINE の出欠システムと連携しています。",
    "form.descriptionCommon": "このフォームは LINE の出欠システムと連携しています。",
    "form.confirmation": "回答を受け付けました。LINE に戻って「出欠確認」と送ると、回答内容を確認できます。",
    "form.memberKeyHelp": "回答者を照合するための項目です。自動で入力されるので、書き換えないでください。",
    "form.eventValue": "{date} {title}"
  };
  var Messages = class {
    constructor(overrides, common) {
      __publicField(this, "overrides");
      __publicField(this, "common");
      this.overrides = overrides;
      this.common = common;
    }
    /** キーに対応する文面（カスタム文面があればそちら）を返す。 */
    t(key, vars = {}) {
      const custom = this.overrides[key];
      const template = custom !== void 0 && custom.trim() !== "" ? custom : MESSAGE_DEFAULTS[key];
      if (template === void 0) return key;
      const merged = {};
      for (const k of Object.keys(this.common)) merged[k] = this.common[k];
      for (const k of Object.keys(vars)) merged[k] = vars[k];
      return fillTemplate(template.replace(/\\n/g, "\n"), merged);
    }
  };

  // src/core/session.ts
  var SESSION_TTL_SECONDS = 30 * 60;
  var Sessions = class {
    constructor(cache) {
      __publicField(this, "cache", cache);
    }
    get(lineUserId) {
      const raw = this.cache.get("s:" + lineUserId);
      if (raw === null) return null;
      try {
        const parsed = JSON.parse(raw);
        if (parsed !== null && typeof parsed === "object" && typeof parsed.t === "string") {
          return parsed;
        }
      } catch (_err) {
      }
      return null;
    }
    set(lineUserId, session) {
      this.cache.put("s:" + lineUserId, JSON.stringify(session), SESSION_TTL_SECONDS);
    }
    clear(lineUserId) {
      this.cache.remove("s:" + lineUserId);
    }
  };
  var AttemptLimiter = class {
    constructor(cache, prefix, maxAttempts, windowSeconds) {
      __publicField(this, "cache", cache);
      __publicField(this, "prefix", prefix);
      __publicField(this, "maxAttempts", maxAttempts);
      __publicField(this, "windowSeconds", windowSeconds);
    }
    count(id) {
      const raw = this.cache.get(this.prefix + id);
      const n = raw === null ? 0 : Number(raw);
      return isFinite(n) ? n : 0;
    }
    isLocked(id) {
      return this.count(id) >= this.maxAttempts;
    }
    /** 失敗を 1 回記録する。 */
    fail(id) {
      this.cache.put(this.prefix + id, String(this.count(id) + 1), this.windowSeconds);
    }
    reset(id) {
      this.cache.remove(this.prefix + id);
    }
  };
  function markOnce(cache, key, ttlSeconds) {
    if (cache.get(key) !== null) return false;
    cache.put(key, "1", ttlSeconds);
    return true;
  }
  var FLAG_FORM_SYNC = "flag:formsync";
  var KEY_LAST_FULL_RUN = "sched:lastfull";
  var KEY_SCHEDULER_BUSY = "sched:busy";

  // src/core/settings.ts
  var YES_NO = ["はい", "いいえ"];
  var REGISTRATION_MODE_LABELS = { invite: "紹介制", open: "オープン" };
  var SHOW_ATTENDEES_LABELS = { none: "非表示", counts: "人数のみ", names: "名前も表示" };
  var FORM_MODE_LABELS = { auto_submit: "自動送信", prefill_link: "フォームで回答", off: "使わない" };
  var FORM_STRATEGY_LABELS = { per_event: "イベントごと", single: "共通フォーム" };
  var MESSAGE_STYLE_LABELS = { flex: "カード", text: "テキスト" };
  var KEYWORD_MATCH_LABELS = { contains: "部分一致", exact: "完全一致" };
  function labelsOf(labels) {
    return Object.keys(labels).map((k) => labels[k]);
  }
  var MAX_CHOICES = 6;
  var MAX_CHOICE_LENGTH = 12;
  var SETTING_DEFS = [
    { group: "基本", key: "COMMUNITY_NAME", def: "サンプル交流会", desc: "コミュニティ名。メッセージやフォームのタイトルに表示されます。" },
    { key: "TIMEZONE", def: "Asia/Tokyo", desc: "日時の基準にするタイムゾーン（IANA 名）。" },
    { key: "LINE_BOT_BASIC_ID", def: "", desc: "公式アカウントのベーシックID（@ から始まる ID）。招待リンクに使います。メニューの「② LINE のアクセストークンを設定」や「LINE 接続テスト」で自動入力されます。" },
    { key: "THEME_COLOR", def: "#06C755", desc: "カードの見出しと主ボタンの色（#RRGGBB）。" },
    { group: "登録（紹介制）", key: "REGISTRATION_MODE", def: "紹介制", options: labelsOf(REGISTRATION_MODE_LABELS), desc: "紹介制: 紹介コードを持つ人だけ登録できます。オープン: 友だち追加した人は誰でも登録できます。" },
    { key: "REQUIRE_APPROVAL", def: "いいえ", options: YES_NO, desc: "はい: 登録後、管理者が承認するまで利用できません。" },
    { key: "ASK_NAME", def: "はい", options: YES_NO, desc: "はい: 登録時に名前を入力してもらいます。いいえ: LINE の表示名を使います。" },
    { key: "MEMBER_CAN_INVITE", def: "はい", options: YES_NO, desc: "はい: メンバーも紹介コードを発行できます。いいえ: 管理者だけが発行できます。" },
    { key: "INVITE_MAX_USES", def: "1", desc: "紹介コード 1 つで登録できる人数（0 は無制限）。" },
    { key: "INVITE_EXPIRE_DAYS", def: "14", desc: "紹介コードの有効日数（0 は無期限）。" },
    { key: "INVITE_MAX_ACTIVE", def: "3", desc: "メンバー 1 人が同時に持てる有効な紹介コードの数（0 は無制限）。" },
    { key: "NOTIFY_ADMINS_ON_JOIN", def: "いいえ", options: YES_NO, desc: "はい: 新規登録があったとき管理者へ LINE で通知します（プッシュメッセージとして通数に数えられます）。" },
    { group: "出欠", key: "ATTENDANCE_CHOICES", def: "出席,欠席,未定", desc: "出欠の選択肢（カンマ区切り。最大 " + MAX_CHOICES + " 個、各 " + MAX_CHOICE_LENGTH + " 文字以内）。" },
    { key: "ATTENDING_CHOICES", def: "出席", desc: "「出席予定」の人数（定員の判定にも使用）に数える選択肢。" },
    { key: "REMIND_CHOICES", def: "未定", desc: "回答済みでもリマインドの対象に含める選択肢（空欄: 未回答者のみ）。" },
    { key: "ALLOW_COMMENT", def: "はい", options: YES_NO, desc: "はい: 回答にコメントを付けられます。" },
    { key: "ALLOW_CHANGE", def: "はい", options: YES_NO, desc: "はい: 回答期限まで回答を変更できます。" },
    { key: "SHOW_ATTENDEES", def: "人数のみ", options: labelsOf(SHOW_ATTENDEES_LABELS), desc: "メンバーに見せる出欠状況の範囲（管理者は常に名前まで見られます）。" },
    { group: "Googleフォーム出力", key: "FORM_OUTPUT_MODE", def: "自動送信", options: labelsOf(FORM_MODE_LABELS), desc: "自動送信: LINE で回答すると、システムが Google フォームへ回答を送信します。フォームで回答: LINE から事前入力済みの Google フォームを開いて回答します（回答はシステムが取り込みます）。使わない: シートだけに記録します。" },
    { key: "FORM_STRATEGY", def: "イベントごと", options: labelsOf(FORM_STRATEGY_LABELS), desc: "イベントごと: 開催回ごとにフォームを自動作成します。共通フォーム: 1 つのフォームに全開催回の回答を集めます。" },
    { key: "FORM_ID", def: "", desc: "共通フォームとして使う既存フォームの ID（空欄なら自動作成してここに記録します）。" },
    { key: "FORM_REPLACE_PREVIOUS", def: "はい", options: YES_NO, desc: "はい: 回答を変更したとき、フォーム上の古い回答を削除して最新の 1 件だけ残します。いいえ: 変更履歴として残します。" },
    { key: "FORM_SYNC_INLINE", def: "いいえ", options: YES_NO, desc: "いいえ: 回答は定期実行（数分おき）でフォームへ送信します。LINE が Webhook に求める 2 秒以内の応答を守りやすい既定の方式です。はい: 回答の直後に送信します（即時に反映されますが、LINE への応答が遅くなります）。" },
    { key: "SCHEDULER_INTERVAL_MINUTES", def: "5", options: ["1", "5", "10", "15", "30"], desc: "定期実行の間隔（分）。フォームへの送信・回答の取り込み・自動送信の確認を行います。変更後はメニューの「初期セットアップ」を再実行すると反映されます。" },
    { key: "FORM_Q_NAME", def: "お名前", desc: "フォームの設問タイトル: 名前。" },
    { key: "FORM_Q_STATUS", def: "出欠", desc: "フォームの設問タイトル: 出欠（選択式）。" },
    { key: "FORM_Q_COMMENT", def: "コメント", desc: "フォームの設問タイトル: コメント。" },
    { key: "FORM_Q_REFERRER", def: "紹介者", desc: "フォームの設問タイトル: 紹介者（空欄にするとこの設問を作りません）。" },
    { key: "FORM_Q_EVENT", def: "開催回", desc: "フォームの設問タイトル: 開催回（共通フォームのときだけ使います）。" },
    { key: "FORM_Q_MEMBER_KEY", def: "会員キー（変更しないでください）", desc: "フォームの設問タイトル: 回答者を照合するためのキー。" },
    { group: "自動送信（プッシュメッセージとして通数に数えられます）", key: "AUTO_ANNOUNCE_DAYS_BEFORE", def: "", desc: "開催の何日前に案内を自動送信するか（空欄: 自動送信しない）。" },
    { key: "AUTO_REMIND_DAYS_BEFORE", def: "", desc: "未回答者への自動リマインドを開催の何日前に送るか（カンマ区切り。例: 3,1。空欄: 送らない）。" },
    { key: "AUTO_SEND_HOUR", def: "10", desc: "自動送信を行う時刻（0〜20 の時。この時刻以降 21 時までの定期実行で送信します）。" },
    { group: "表示・応答", key: "MESSAGE_STYLE", def: "カード", options: labelsOf(MESSAGE_STYLE_LABELS), desc: "カード: ボタン付きのカード（Flex Message）で表示します。テキスト: 文字とクイックリプライだけで表示します。" },
    { key: "REPLY_UNKNOWN", def: "はい", options: YES_NO, desc: "はい: 認識できないメッセージにメニューを返します。いいえ: 何も返しません（有人チャットと併用する場合）。" },
    { key: "KEYWORD_MATCH", def: "部分一致", options: labelsOf(KEYWORD_MATCH_LABELS), desc: "部分一致:「次回はいつ？」のようにキーワードを含む文でも反応します。完全一致: キーワードそのものだけに反応します。" },
    { key: "UPCOMING_MAX", def: "5", desc: "「今後の予定」に表示する件数（1〜10）。" },
    { group: "コマンドの言い回し（カンマ区切り）", key: "KEYWORDS_NEXT", def: "次回,次回開催,開催予定,予定,出欠,出欠回答", desc: "次回開催の表示と出欠回答。" },
    { key: "KEYWORDS_STATUS", def: "出欠確認,回答確認,出席予定,確認", desc: "出欠状況の確認。" },
    { key: "KEYWORDS_LIST", def: "今後の予定,予定一覧,一覧,スケジュール", desc: "今後の開催予定の一覧。" },
    { key: "KEYWORDS_INVITE", def: "招待,紹介,紹介コード", desc: "紹介コードの発行。" },
    { key: "KEYWORDS_HELP", def: "メニュー,ヘルプ,使い方,help", desc: "メニューの表示。" },
    { key: "KEYWORDS_RENAME", def: "名前変更", desc: "登録名の変更。" },
    { key: "KEYWORDS_CANCEL", def: "キャンセル,やめる,取消", desc: "入力途中の操作の取り消し。" },
    { key: "KEYWORDS_ADMIN", def: "管理,管理メニュー,admin", desc: "【管理者】管理メニュー。" },
    { key: "KEYWORDS_ADMIN_SUMMARY", def: "集計,出欠状況", desc: "【管理者】出欠の集計。" },
    { key: "KEYWORDS_ADMIN_ANNOUNCE", def: "案内送信", desc: "【管理者】メンバー全員へ開催案内を送信。" },
    { key: "KEYWORDS_ADMIN_REMIND", def: "リマインド,催促", desc: "【管理者】未回答者へリマインドを送信。" },
    { key: "KEYWORDS_ADMIN_CREATE", def: "イベント登録,予定登録", desc: "【管理者】LINE からイベントを登録。" },
    { key: "KEYWORDS_ADMIN_MEMBERS", def: "メンバー,名簿", desc: "【管理者】メンバー一覧。" },
    { key: "KEYWORDS_ADMIN_PENDING", def: "承認待ち", desc: "【管理者】承認待ちの一覧。" }
  ];
  var KEYWORD_KEYS = {
    next: "KEYWORDS_NEXT",
    status: "KEYWORDS_STATUS",
    list: "KEYWORDS_LIST",
    invite: "KEYWORDS_INVITE",
    help: "KEYWORDS_HELP",
    rename: "KEYWORDS_RENAME",
    cancel: "KEYWORDS_CANCEL",
    admin: "KEYWORDS_ADMIN",
    adminSummary: "KEYWORDS_ADMIN_SUMMARY",
    adminAnnounce: "KEYWORDS_ADMIN_ANNOUNCE",
    adminRemind: "KEYWORDS_ADMIN_REMIND",
    adminCreate: "KEYWORDS_ADMIN_CREATE",
    adminMembers: "KEYWORDS_ADMIN_MEMBERS",
    adminPending: "KEYWORDS_ADMIN_PENDING"
  };
  function defaultOf(key) {
    for (const def of SETTING_DEFS) {
      if (def.key === key) return def.def;
    }
    throw new Error("未定義の設定キー: " + key);
  }
  function parseSettings(raw) {
    var _a;
    const warnings = [];
    const text = (key) => {
      const v = raw[key];
      return v === void 0 || v.trim() === "" ? defaultOf(key) : v.trim();
    };
    const optionalText = (key) => {
      const v = raw[key];
      return v === void 0 ? defaultOf(key) : v.trim();
    };
    const bool = (key) => {
      const parsed = parseBoolean(text(key));
      if (parsed !== null) return parsed;
      warnings.push(key + " の値「" + text(key) + "」を解釈できないため、既定値「" + defaultOf(key) + "」を使います。");
      return parseBoolean(defaultOf(key)) === true;
    };
    const int = (key, min, max) => {
      const parsed = parseNonNegativeInt(text(key));
      if (parsed !== null && parsed >= min && parsed <= max) return parsed;
      warnings.push(key + " は " + min + "〜" + max + " の整数で指定してください。既定値「" + defaultOf(key) + "」を使います。");
      return Number(defaultOf(key));
    };
    const pick = (key, labels) => {
      const value = text(key);
      const keys = Object.keys(labels);
      for (const k of keys) {
        if (labels[k] === value || k === value.toLowerCase()) return k;
      }
      warnings.push(key + " の値「" + value + "」は選べません（" + labelsOf(labels).join(" / ") + "）。既定値「" + defaultOf(key) + "」を使います。");
      for (const k of keys) {
        if (labels[k] === defaultOf(key)) return k;
      }
      return keys[0];
    };
    let choices = parseList(text("ATTENDANCE_CHOICES"));
    const tooLong = choices.filter((c) => c.length > MAX_CHOICE_LENGTH);
    if (tooLong.length > 0) {
      warnings.push("ATTENDANCE_CHOICES の「" + tooLong.join("」「") + "」は " + MAX_CHOICE_LENGTH + " 文字を超えているため使えません。");
      choices = choices.filter((c) => c.length <= MAX_CHOICE_LENGTH);
    }
    if (choices.length > MAX_CHOICES) {
      warnings.push("ATTENDANCE_CHOICES は最大 " + MAX_CHOICES + " 個です。先頭の " + MAX_CHOICES + " 個だけを使います。");
      choices = choices.slice(0, MAX_CHOICES);
    }
    if (choices.length === 0) {
      warnings.push("ATTENDANCE_CHOICES が空のため、既定値「" + defaultOf("ATTENDANCE_CHOICES") + "」を使います。");
      choices = parseList(defaultOf("ATTENDANCE_CHOICES"));
    }
    const subsetOfChoices = (key, allowEmpty) => {
      const rawValue = raw[key];
      const source = allowEmpty && rawValue !== void 0 ? rawValue : text(key);
      const list = parseList(source);
      const unknown = list.filter((c) => choices.indexOf(c) < 0);
      if (unknown.length > 0) {
        warnings.push(key + " の「" + unknown.join("」「") + "」は ATTENDANCE_CHOICES にありません。");
      }
      return list.filter((c) => choices.indexOf(c) >= 0);
    };
    let attendingChoices = subsetOfChoices("ATTENDING_CHOICES", false);
    if (attendingChoices.length === 0) {
      attendingChoices = [choices[0]];
      warnings.push("ATTENDING_CHOICES に有効な選択肢がないため、先頭の「" + attendingChoices[0] + "」を出席予定として数えます。");
    }
    const remindChoices = subsetOfChoices("REMIND_CHOICES", true);
    let autoAnnounceDaysBefore = null;
    const announceRaw = optionalText("AUTO_ANNOUNCE_DAYS_BEFORE");
    if (announceRaw !== "") {
      const parsed = parseNonNegativeInt(announceRaw);
      if (parsed === null || parsed > 365) {
        warnings.push("AUTO_ANNOUNCE_DAYS_BEFORE は 0〜365 の整数で指定してください。自動案内は行いません。");
      } else {
        autoAnnounceDaysBefore = parsed;
      }
    }
    const autoRemindDaysBefore = [];
    for (const part of parseList(optionalText("AUTO_REMIND_DAYS_BEFORE"))) {
      const parsed = parseNonNegativeInt(part);
      if (parsed === null || parsed > 365) {
        warnings.push("AUTO_REMIND_DAYS_BEFORE の「" + part + "」は 0〜365 の整数ではないため無視します。");
      } else if (autoRemindDaysBefore.indexOf(parsed) < 0) {
        autoRemindDaysBefore.push(parsed);
      }
    }
    let schedulerInterval = (_a = parseNonNegativeInt(text("SCHEDULER_INTERVAL_MINUTES"))) != null ? _a : 0;
    if ([1, 5, 10, 15, 30].indexOf(schedulerInterval) < 0) {
      warnings.push("SCHEDULER_INTERVAL_MINUTES は 1 / 5 / 10 / 15 / 30 のいずれかで指定してください。既定値「" + defaultOf("SCHEDULER_INTERVAL_MINUTES") + "」を使います。");
      schedulerInterval = Number(defaultOf("SCHEDULER_INTERVAL_MINUTES"));
    }
    let themeColor = toHalfWidth(text("THEME_COLOR"));
    if (!/^#[0-9a-fA-F]{6}$/.test(themeColor)) {
      warnings.push("THEME_COLOR は #RRGGBB 形式で指定してください。既定値を使います。");
      themeColor = defaultOf("THEME_COLOR");
    }
    let botBasicId = toHalfWidth(optionalText("LINE_BOT_BASIC_ID"));
    if (botBasicId !== "" && botBasicId.charAt(0) !== "@") botBasicId = "@" + botBasicId;
    if (botBasicId !== "" && !/^@[0-9a-z._-]{1,30}$/i.test(botBasicId)) {
      warnings.push("LINE_BOT_BASIC_ID の形式が正しくありません（例: @123abcde）。招待リンクは作成しません。");
      botBasicId = "";
    }
    const keywords = {};
    const commandIds = Object.keys(KEYWORD_KEYS);
    for (const id of commandIds) {
      const list = parseList(text(KEYWORD_KEYS[id])).map((k) => toHalfWidth(k).toLowerCase()).filter((k) => k !== "");
      keywords[id] = list;
    }
    const formTitles = {
      event: text("FORM_Q_EVENT"),
      name: text("FORM_Q_NAME"),
      status: text("FORM_Q_STATUS"),
      comment: text("FORM_Q_COMMENT"),
      memberKey: text("FORM_Q_MEMBER_KEY"),
      referrer: optionalText("FORM_Q_REFERRER")
    };
    const titleValues = [formTitles.event, formTitles.name, formTitles.status, formTitles.comment, formTitles.memberKey, formTitles.referrer].filter((t) => t !== "");
    for (let i = 0; i < titleValues.length; i++) {
      if (titleValues.indexOf(titleValues[i]) !== i) {
        warnings.push("フォームの設問タイトル「" + titleValues[i] + "」が重複しています。FORM_Q_* はそれぞれ別の名前にしてください。");
      }
    }
    const settings = {
      communityName: text("COMMUNITY_NAME"),
      timeZone: text("TIMEZONE"),
      botBasicId,
      themeColor,
      registrationMode: pick("REGISTRATION_MODE", REGISTRATION_MODE_LABELS),
      requireApproval: bool("REQUIRE_APPROVAL"),
      askName: bool("ASK_NAME"),
      memberCanInvite: bool("MEMBER_CAN_INVITE"),
      inviteMaxUses: int("INVITE_MAX_USES", 0, 1e5),
      inviteExpireDays: int("INVITE_EXPIRE_DAYS", 0, 3650),
      inviteMaxActive: int("INVITE_MAX_ACTIVE", 0, 1e3),
      notifyAdminsOnJoin: bool("NOTIFY_ADMINS_ON_JOIN"),
      choices,
      attendingChoices,
      remindChoices,
      allowComment: bool("ALLOW_COMMENT"),
      allowChange: bool("ALLOW_CHANGE"),
      showAttendees: pick("SHOW_ATTENDEES", SHOW_ATTENDEES_LABELS),
      formMode: pick("FORM_OUTPUT_MODE", FORM_MODE_LABELS),
      formStrategy: pick("FORM_STRATEGY", FORM_STRATEGY_LABELS),
      formId: optionalText("FORM_ID"),
      formReplacePrevious: bool("FORM_REPLACE_PREVIOUS"),
      formSyncInline: bool("FORM_SYNC_INLINE"),
      schedulerIntervalMinutes: schedulerInterval,
      formTitles,
      autoAnnounceDaysBefore,
      autoRemindDaysBefore,
      autoSendHour: int("AUTO_SEND_HOUR", 0, 20),
      messageStyle: pick("MESSAGE_STYLE", MESSAGE_STYLE_LABELS),
      replyUnknown: bool("REPLY_UNKNOWN"),
      keywordMatch: pick("KEYWORD_MATCH", KEYWORD_MATCH_LABELS),
      upcomingMax: int("UPCOMING_MAX", 1, 10),
      keywords
    };
    return { settings, warnings };
  }

  // src/core/schema.ts
  var MEMBER_STATUS_LABELS = {
    active: "有効",
    pending: "承認待ち",
    suspended: "停止",
    blocked: "ブロック中"
  };
  var MEMBER_ROLE_LABELS = {
    admin: "管理者",
    member: "メンバー"
  };
  var EVENT_STATUS_LABELS = {
    published: "公開",
    draft: "下書き",
    closed: "受付終了",
    cancelled: "中止"
  };
  var INVITE_STATUS_LABELS = {
    active: "有効",
    revoked: "無効"
  };
  var SOURCE_LABELS = {
    line: "LINE",
    form: "フォーム",
    admin: "管理者"
  };
  var FORM_SYNC_LABELS = {
    none: "対象外",
    pending: "未連携",
    synced: "連携済み",
    error: "エラー"
  };
  function parseEnum(labels, input) {
    const s = input.trim();
    if (s === "") return null;
    const keys = Object.keys(labels);
    for (const key of keys) {
      if (labels[key] === s || key.toLowerCase() === s.toLowerCase()) return key;
    }
    return null;
  }
  function values(labels) {
    return Object.keys(labels).map((k) => labels[k]);
  }
  var TABLES = {
    settings: {
      id: "settings",
      sheetName: "設定",
      columns: [
        { key: "key", header: "キー", width: 240, system: true },
        { key: "value", header: "値", width: 260, note: "この列を編集します。空欄にすると既定値が使われます。" },
        { key: "desc", header: "説明", width: 620, system: true }
      ]
    },
    messages: {
      id: "messages",
      sheetName: "メッセージ",
      columns: [
        { key: "key", header: "キー", width: 220, system: true },
        {
          key: "custom",
          header: "カスタム文面",
          width: 420,
          note: "文面を変えたいときだけ入力します（空欄なら「既定の文面」を使用）。{name} のような波かっこは自動で置き換わります。"
        },
        { key: "default", header: "既定の文面", width: 420, system: true }
      ]
    },
    events: {
      id: "events",
      sheetName: "イベント",
      columns: [
        { key: "id", header: "イベントID", width: 90, system: true, note: "空欄のままで構いません（自動で採番されます）。" },
        { key: "title", header: "タイトル", width: 220, note: "必須" },
        { key: "date", header: "開催日", width: 110, note: "必須。例: 2026-12-10 または 2026/12/10" },
        { key: "startTime", header: "開始時刻", width: 80, note: "例: 19:00（空欄可）" },
        { key: "endTime", header: "終了時刻", width: 80, note: "例: 21:00（空欄可）" },
        { key: "place", header: "場所", width: 200 },
        { key: "detail", header: "詳細", width: 280 },
        { key: "capacity", header: "定員", width: 60, note: "出席の上限人数。空欄は制限なし。" },
        { key: "deadline", header: "回答期限", width: 140, note: "例: 2026-12-07（その日の 23:59 まで）または 2026-12-07 18:00。空欄は開催終了まで。" },
        {
          key: "status",
          header: "状態",
          width: 90,
          options: values(EVENT_STATUS_LABELS),
          note: "公開: 案内・回答受付中 / 下書き: 非表示 / 受付終了: 表示するが回答不可 / 中止: 非表示。空欄は「公開」として扱います。"
        },
        { key: "formUrl", header: "フォームURL", width: 200, system: true },
        { key: "formEditUrl", header: "フォーム編集URL", width: 200, system: true },
        { key: "formId", header: "フォームID", width: 120, system: true },
        { key: "formPrefill", header: "フォーム事前入力URL", width: 160, system: true },
        { key: "announcedAt", header: "案内送信日時", width: 150, system: true },
        { key: "sentMarks", header: "送信記録", width: 160, system: true },
        { key: "formPulledAt", header: "フォーム取込時刻", width: 120, system: true },
        { key: "formClosed", header: "フォーム締切済み", width: 110, system: true },
        { key: "createdAt", header: "作成日時", width: 150, system: true },
        { key: "updatedAt", header: "更新日時", width: 150, system: true }
      ]
    },
    members: {
      id: "members",
      sheetName: "メンバー",
      columns: [
        { key: "id", header: "会員ID", width: 80, system: true },
        { key: "name", header: "名前", width: 160 },
        { key: "status", header: "状態", width: 100, options: values(MEMBER_STATUS_LABELS), note: "「停止」にすると利用できなくなります。" },
        { key: "role", header: "権限", width: 90, options: values(MEMBER_ROLE_LABELS), note: "「管理者」にすると LINE から集計・案内送信などができます。" },
        { key: "referrerId", header: "紹介者ID", width: 80, system: true },
        { key: "referrerName", header: "紹介者名", width: 140, system: true },
        { key: "inviteCode", header: "紹介コード", width: 110, system: true },
        { key: "lineUserId", header: "LINEユーザーID", width: 280, system: true },
        { key: "lineDisplayName", header: "LINE表示名", width: 140, system: true },
        { key: "joinedAt", header: "登録日時", width: 150, system: true },
        { key: "updatedAt", header: "更新日時", width: 150, system: true },
        { key: "note", header: "メモ", width: 200 }
      ]
    },
    invites: {
      id: "invites",
      sheetName: "紹介コード",
      columns: [
        { key: "code", header: "コード", width: 110, system: true },
        { key: "issuerId", header: "発行者ID", width: 80, system: true },
        { key: "issuerName", header: "発行者名", width: 140, system: true },
        { key: "grantsRole", header: "付与権限", width: 90, options: values(MEMBER_ROLE_LABELS) },
        { key: "maxUses", header: "最大利用回数", width: 100, note: "0 は無制限。" },
        { key: "usedCount", header: "利用回数", width: 80, system: true },
        { key: "expiresAt", header: "有効期限", width: 140, note: "例: 2026-12-31 23:59。空欄は無期限。" },
        { key: "status", header: "状態", width: 80, options: values(INVITE_STATUS_LABELS), note: "「無効」にするとこのコードでは登録できなくなります。" },
        { key: "createdAt", header: "発行日時", width: 150, system: true },
        { key: "note", header: "メモ", width: 200 }
      ]
    },
    attendance: {
      id: "attendance",
      sheetName: "出欠",
      columns: [
        { key: "eventId", header: "イベントID", width: 90, system: true },
        { key: "eventTitle", header: "イベント名", width: 200, system: true },
        { key: "memberId", header: "会員ID", width: 80, system: true },
        { key: "memberName", header: "名前", width: 150, system: true },
        { key: "choice", header: "回答", width: 80, system: true },
        { key: "comment", header: "コメント", width: 260, system: true },
        { key: "answeredAt", header: "回答日時", width: 150, system: true },
        { key: "updatedAt", header: "更新日時", width: 150, system: true },
        { key: "source", header: "回答元", width: 80, system: true },
        { key: "rev", header: "版", width: 50, system: true },
        { key: "formSync", header: "フォーム連携", width: 100, system: true },
        { key: "formResponseId", header: "フォーム回答ID", width: 160, system: true },
        { key: "formSyncNote", header: "フォーム連携メモ", width: 240, system: true }
      ]
    }
  };
  var TABLE_ORDER = ["settings", "events", "members", "invites", "attendance", "messages"];
  var LOG_SHEET = {
    sheetName: "ログ",
    headers: ["日時", "レベル", "種別", "対象", "内容"],
    widths: [150, 70, 90, 120, 700],
    /** これを超えたら古い行から削除する。 */
    maxRows: 3e3
  };

  // src/core/store.ts
  var StoreError = class extends Error {
    constructor(message) {
      super(message);
      this.name = "StoreError";
    }
  };
  function normalizeInviteCode(input) {
    return toHalfWidth(String(input)).toUpperCase().replace(/[^A-Z0-9]/g, "");
  }
  function formatInviteCode(code) {
    const parts = [];
    for (let i = 0; i < code.length; i += 4) parts.push(code.slice(i, i + 4));
    return parts.join("-");
  }
  var Table = class {
    constructor(backend, def, codec, assertWritable, afterLoad = () => void 0) {
      __publicField(this, "backend", backend);
      __publicField(this, "def", def);
      __publicField(this, "codec", codec);
      __publicField(this, "assertWritable", assertWritable);
      __publicField(this, "afterLoad", afterLoad);
      __publicField(this, "rows", null);
      __publicField(this, "refs", /* @__PURE__ */ new Map());
      __publicField(this, "columnIndex", {});
      __publicField(this, "width", 0);
      __publicField(this, "nextIndex", 1);
      /** 見出しを除く全行の生の値（読み飛ばした行も含む）。 */
      __publicField(this, "rawRows", []);
    }
    /** 読み込み済みの内容を捨てる（次に all() を呼んだとき読み直す）。 */
    invalidate() {
      this.rows = null;
      this.refs = /* @__PURE__ */ new Map();
      this.rawRows = [];
    }
    /**
     * ある列の生の値を、読み飛ばした行（必須項目が欠けた行など）も含めてすべて返す。
     * ID を採番するときに、不完全な行に残っている番号も避けるために使う。
     */
    rawColumn(key) {
      this.all();
      const at = this.columnIndex[key];
      if (at === void 0) return [];
      return this.rawRows.map((cells) => {
        var _a;
        return String((_a = cells[at]) != null ? _a : "").trim();
      });
    }
    /** 全行を返す（初回だけ読み込む）。 */
    all() {
      if (this.rows === null) this.load();
      return this.rows;
    }
    /** 行を追加する。 */
    insert(entity) {
      this.assertWritable();
      const rows = this.all();
      const cells = this.toCells(entity, []);
      this.backend.append(this.def.id, [cells]);
      rows.push(entity);
      this.refs.set(entity, { index: this.nextIndex, cells });
      this.rawRows[this.nextIndex - 1] = cells;
      this.nextIndex += 1;
      return entity;
    }
    /** all() で取得したオブジェクトの変更を書き戻す。 */
    save(entity) {
      var _a;
      this.assertWritable();
      const ref = this.refs.get(entity);
      if (!ref) throw new StoreError("保存対象の行が見つかりません（" + this.def.sheetName + "）。");
      const cells = this.toCells(entity, ref.cells);
      const changes = [];
      for (let i = 0; i < cells.length; i++) {
        if (cells[i] !== String((_a = ref.cells[i]) != null ? _a : "")) changes.push({ column: i, value: cells[i] });
      }
      if (changes.length > 0) this.backend.update(this.def.id, ref.index, changes);
      ref.cells = cells;
      this.rawRows[ref.index - 1] = cells;
    }
    load() {
      var _a, _b;
      const data = this.backend.read(this.def.id);
      const header = ((_a = data[0]) != null ? _a : []).map((h) => String(h).trim());
      const index = {};
      for (const col of this.def.columns) {
        const at = header.indexOf(col.header);
        if (at < 0) {
          throw new StoreError(
            "シート「" + this.def.sheetName + "」に列「" + col.header + "」がありません。メニューの「初期セットアップ」を実行すると不足している列を補えます。"
          );
        }
        index[col.key] = at;
      }
      this.columnIndex = index;
      this.width = header.length;
      this.nextIndex = Math.max(1, data.length);
      const rows = [];
      const refs = /* @__PURE__ */ new Map();
      for (let i = 1; i < data.length; i++) {
        const cells = (_b = data[i]) != null ? _b : [];
        if (cells.every((c) => String(c).trim() === "")) continue;
        const entity = this.codec.decode((key) => {
          var _a2;
          const at = index[key];
          return at === void 0 ? "" : String((_a2 = cells[at]) != null ? _a2 : "");
        });
        if (entity === null) continue;
        rows.push(entity);
        refs.set(entity, { index: i, cells: cells.slice() });
      }
      this.rows = rows;
      this.refs = refs;
      this.rawRows = data.slice(1).map((cells) => cells.map((c) => String(c)));
      this.afterLoad(rows);
    }
    toCells(entity, base) {
      var _a;
      const cells = [];
      for (let i = 0; i < this.width; i++) cells.push(String((_a = base[i]) != null ? _a : ""));
      const encoded = this.codec.encode(entity);
      for (const key of Object.keys(encoded)) {
        const at = this.columnIndex[key];
        if (at !== void 0) cells[at] = encoded[key];
      }
      return cells;
    }
  };
  function sheetDateTime(local) {
    return local === "" ? "" : local.slice(0, 16).replace("T", " ");
  }
  var memberCodec = {
    decode(get) {
      var _a, _b;
      const id = get("id").trim();
      const lineUserId = get("lineUserId").trim();
      if (id === "" || lineUserId === "") return null;
      return {
        id,
        name: get("name").trim(),
        // 状態が空欄・不明な行は安全側（利用不可）に倒す
        status: (_a = parseEnum(MEMBER_STATUS_LABELS, get("status"))) != null ? _a : "suspended",
        role: (_b = parseEnum(MEMBER_ROLE_LABELS, get("role"))) != null ? _b : "member",
        referrerId: get("referrerId").trim(),
        referrerName: get("referrerName").trim(),
        inviteCode: get("inviteCode").trim(),
        lineUserId,
        lineDisplayName: get("lineDisplayName").trim(),
        joinedAt: get("joinedAt").trim(),
        updatedAt: get("updatedAt").trim(),
        note: get("note")
      };
    },
    encode(m) {
      return {
        id: m.id,
        name: m.name,
        status: MEMBER_STATUS_LABELS[m.status],
        role: MEMBER_ROLE_LABELS[m.role],
        referrerId: m.referrerId,
        referrerName: m.referrerName,
        inviteCode: m.inviteCode,
        lineUserId: m.lineUserId,
        lineDisplayName: m.lineDisplayName,
        joinedAt: m.joinedAt,
        updatedAt: m.updatedAt,
        note: m.note
      };
    }
  };
  var inviteCodec = {
    decode(get) {
      var _a, _b, _c;
      const code = normalizeInviteCode(get("code"));
      if (code === "") return null;
      const expiresRaw = get("expiresAt").trim();
      const expiresAt = expiresRaw === "" ? "" : parseDateTime(expiresRaw, "23:59");
      const maxUsesRaw = get("maxUses").trim();
      const maxUses = maxUsesRaw === "" ? 1 : parseNonNegativeInt(maxUsesRaw);
      let status = (_a = parseEnum(INVITE_STATUS_LABELS, get("status"))) != null ? _a : "revoked";
      if (expiresAt === null || maxUses === null) status = "revoked";
      return {
        code,
        issuerId: get("issuerId").trim(),
        issuerName: get("issuerName").trim(),
        grantsRole: (_b = parseEnum(MEMBER_ROLE_LABELS, get("grantsRole"))) != null ? _b : "member",
        maxUses: maxUses != null ? maxUses : 1,
        usedCount: (_c = parseNonNegativeInt(get("usedCount"))) != null ? _c : 0,
        expiresAt: expiresAt != null ? expiresAt : "",
        status,
        createdAt: get("createdAt").trim(),
        note: get("note")
      };
    },
    encode(i) {
      return {
        code: i.code,
        issuerId: i.issuerId,
        issuerName: i.issuerName,
        grantsRole: MEMBER_ROLE_LABELS[i.grantsRole],
        maxUses: String(i.maxUses),
        usedCount: String(i.usedCount),
        expiresAt: sheetDateTime(i.expiresAt),
        status: INVITE_STATUS_LABELS[i.status],
        createdAt: i.createdAt,
        note: i.note
      };
    }
  };
  var eventCodec = {
    decode(get) {
      const title = get("title").trim();
      const dateRaw = get("date").trim();
      if (title === "" && dateRaw === "") return null;
      const problems = [];
      if (title === "") problems.push("タイトルが空です。");
      const date = parseDate(dateRaw);
      if (date === null) problems.push("開催日「" + dateRaw + "」を読み取れません（例: 2026-12-10）。");
      const time = (key, label2) => {
        const raw = get(key).trim();
        if (raw === "") return "";
        const parsed = parseTime(raw);
        if (parsed === null) {
          problems.push(label2 + "「" + raw + "」を読み取れません（例: 19:00）。");
          return "";
        }
        return parsed;
      };
      const startTime = time("startTime", "開始時刻");
      const endTime = time("endTime", "終了時刻");
      let capacity = null;
      const capacityRaw = get("capacity").trim();
      if (capacityRaw !== "") {
        const parsed = parseNonNegativeInt(capacityRaw);
        if (parsed === null) problems.push("定員「" + capacityRaw + "」は数字で入力してください。");
        else if (parsed > 0) capacity = parsed;
      }
      let deadline = "";
      const deadlineRaw = get("deadline").trim();
      if (deadlineRaw !== "") {
        const parsed = parseDateTime(deadlineRaw, "23:59");
        if (parsed === null) problems.push("回答期限「" + deadlineRaw + "」を読み取れません（例: 2026-12-07 または 2026-12-07 18:00）。");
        else deadline = parsed;
      }
      let status = parseEnum(EVENT_STATUS_LABELS, get("status"));
      const statusRaw = get("status").trim();
      if (status === null) {
        if (statusRaw === "") {
          status = "published";
        } else {
          problems.push("状態「" + statusRaw + "」は選べません（公開 / 下書き / 受付終了 / 中止）。");
          status = "draft";
        }
      }
      return {
        id: get("id").trim(),
        title,
        date: date != null ? date : "",
        startTime,
        endTime,
        place: get("place").trim(),
        detail: get("detail").trim(),
        capacity,
        deadline,
        status,
        formId: get("formId").trim(),
        formUrl: get("formUrl").trim(),
        formEditUrl: get("formEditUrl").trim(),
        formPrefill: get("formPrefill").trim(),
        announcedAt: get("announcedAt").trim(),
        sentMarks: get("sentMarks").trim(),
        formPulledAt: get("formPulledAt").trim(),
        formClosed: parseBoolean(get("formClosed")) === true,
        createdAt: get("createdAt").trim(),
        updatedAt: get("updatedAt").trim(),
        problems
      };
    },
    encode(e) {
      return {
        id: e.id,
        title: e.title,
        date: e.date,
        startTime: e.startTime,
        endTime: e.endTime,
        place: e.place,
        detail: e.detail,
        capacity: e.capacity === null ? "" : String(e.capacity),
        deadline: sheetDateTime(e.deadline),
        status: EVENT_STATUS_LABELS[e.status],
        formId: e.formId,
        formUrl: e.formUrl,
        formEditUrl: e.formEditUrl,
        formPrefill: e.formPrefill,
        announcedAt: e.announcedAt,
        sentMarks: e.sentMarks,
        formPulledAt: e.formPulledAt,
        formClosed: e.formClosed ? "はい" : "",
        createdAt: e.createdAt,
        updatedAt: e.updatedAt
      };
    }
  };
  var attendanceCodec = {
    decode(get) {
      var _a, _b, _c;
      const eventId = get("eventId").trim();
      const memberId = get("memberId").trim();
      const choice = get("choice").trim();
      if (eventId === "" || memberId === "" || choice === "") return null;
      return {
        eventId,
        eventTitle: get("eventTitle").trim(),
        memberId,
        memberName: get("memberName").trim(),
        choice,
        comment: get("comment").trim(),
        answeredAt: get("answeredAt").trim(),
        updatedAt: get("updatedAt").trim(),
        // 回答元が空欄の行は、管理者がシートに直接書いたものとして扱う
        source: (_a = parseEnum(SOURCE_LABELS, get("source"))) != null ? _a : "admin",
        rev: (_b = parseNonNegativeInt(get("rev"))) != null ? _b : 0,
        formResponseId: get("formResponseId").trim(),
        formSync: (_c = parseEnum(FORM_SYNC_LABELS, get("formSync"))) != null ? _c : "none",
        formSyncNote: get("formSyncNote").trim()
      };
    },
    encode(a) {
      return {
        eventId: a.eventId,
        eventTitle: a.eventTitle,
        memberId: a.memberId,
        memberName: a.memberName,
        choice: a.choice,
        comment: a.comment,
        answeredAt: a.answeredAt,
        updatedAt: a.updatedAt,
        source: SOURCE_LABELS[a.source],
        rev: String(a.rev),
        formResponseId: a.formResponseId,
        formSync: FORM_SYNC_LABELS[a.formSync],
        formSyncNote: a.formSyncNote
      };
    }
  };
  function readFresh(backend, table) {
    return backend.readFresh ? backend.readFresh(table) : backend.read(table);
  }
  function flagDuplicateEventIds(events) {
    const seen = {};
    for (const e of events) {
      if (e.id === "") continue;
      if (seen[e.id]) {
        e.problems.push(
          "イベントID「" + e.id + "」が上の行と重複しています。行をコピーして作った場合は、コピーした行の「イベントID」を空にしてください（新しい番号が振られ、フォームや送信の記録も新しくなります）。"
        );
      } else {
        seen[e.id] = true;
      }
    }
  }
  function readKeyValue(backend, table, valueKey, fresh = false) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const def = TABLES[table];
    const data = fresh ? readFresh(backend, table) : backend.read(table);
    const header = ((_a = data[0]) != null ? _a : []).map((h) => String(h).trim());
    const keyHeader = (_c = (_b = def.columns[0]) == null ? void 0 : _b.header) != null ? _c : "";
    const valueHeader = (_e = (_d = def.columns.filter((c) => c.key === valueKey)[0]) == null ? void 0 : _d.header) != null ? _e : "";
    const keyAt = header.indexOf(keyHeader);
    const valueAt = header.indexOf(valueHeader);
    if (keyAt < 0 || valueAt < 0) {
      throw new StoreError("シート「" + def.sheetName + "」の見出し（" + keyHeader + " / " + valueHeader + "）が見つかりません。メニューの「初期セットアップ」を実行してください。");
    }
    const out = {};
    for (let i = 1; i < data.length; i++) {
      const row = (_f = data[i]) != null ? _f : [];
      const key = String((_g = row[keyAt]) != null ? _g : "").trim();
      if (key === "" || key.charAt(0) === "#" || key.charAt(0) === "■") continue;
      out[key] = String((_h = row[valueAt]) != null ? _h : "");
    }
    return out;
  }
  var Store = class {
    constructor(backend, lock) {
      __publicField(this, "backend", backend);
      __publicField(this, "lock", lock);
      __publicField(this, "events");
      __publicField(this, "members");
      __publicField(this, "invites");
      __publicField(this, "attendance");
      __publicField(this, "depth", 0);
      const guard = () => {
        if (this.depth === 0) throw new StoreError("表への書き込みは transaction() の中で行ってください。");
      };
      this.events = new Table(backend, TABLES.events, eventCodec, guard, flagDuplicateEventIds);
      this.members = new Table(backend, TABLES.members, memberCodec, guard);
      this.invites = new Table(backend, TABLES.invites, inviteCodec, guard);
      this.attendance = new Table(backend, TABLES.attendance, attendanceCodec, guard);
    }
    /**
     * 排他ロックを取り、最新の内容を読み直してから fn を実行する。
     * 入れ子で呼んだ場合は外側のトランザクションに参加する。
     */
    transaction(fn) {
      if (this.depth > 0) return fn();
      return this.lock.runExclusive(() => {
        this.invalidate();
        this.depth += 1;
        try {
          return fn();
        } finally {
          this.depth -= 1;
        }
      });
    }
    /** 読み込み済みの内容をすべて捨てる。 */
    invalidate() {
      this.events.invalidate();
      this.members.invalidate();
      this.invites.invalidate();
      this.attendance.invalidate();
    }
    readSettings() {
      return readKeyValue(this.backend, "settings", "value");
    }
    /** 「設定」シートを、キャッシュを通さずに読む（トランザクションの中で最新の値が必要なとき）。 */
    readSettingsFresh() {
      return readKeyValue(this.backend, "settings", "value", true);
    }
    readMessageOverrides() {
      return readKeyValue(this.backend, "messages", "custom");
    }
    /** 「設定」シートの値を書き換える（キーが無ければ行を追加する）。 */
    writeSetting(key, value) {
      var _a, _b, _c, _d, _e, _f, _g, _h;
      if (this.depth === 0) throw new StoreError("表への書き込みは transaction() の中で行ってください。");
      const def = TABLES.settings;
      const data = readFresh(this.backend, "settings");
      const header = ((_a = data[0]) != null ? _a : []).map((h) => String(h).trim());
      const keyAt = header.indexOf((_c = (_b = def.columns[0]) == null ? void 0 : _b.header) != null ? _c : "");
      const valueAt = header.indexOf((_e = (_d = def.columns[1]) == null ? void 0 : _d.header) != null ? _e : "");
      if (keyAt < 0 || valueAt < 0) throw new StoreError("シート「" + def.sheetName + "」の見出しが見つかりません。");
      for (let i = 1; i < data.length; i++) {
        const row2 = ((_f = data[i]) != null ? _f : []).map((c) => String(c));
        if (String((_g = row2[keyAt]) != null ? _g : "").trim() === key) {
          if (String((_h = row2[valueAt]) != null ? _h : "") !== value) this.backend.update("settings", i, [{ column: valueAt, value }]);
          return;
        }
      }
      const row = [];
      for (let i = 0; i < header.length; i++) row.push("");
      row[keyAt] = key;
      row[valueAt] = value;
      this.backend.append("settings", [row]);
    }
    memberByLineUserId(lineUserId) {
      for (const m of this.members.all()) {
        if (m.lineUserId === lineUserId) return m;
      }
      return null;
    }
    memberById(id) {
      for (const m of this.members.all()) {
        if (m.id === id) return m;
      }
      return null;
    }
    activeMembers() {
      return this.members.all().filter((m) => m.status === "active");
    }
    admins() {
      return this.members.all().filter((m) => m.status === "active" && m.role === "admin");
    }
    inviteByCode(code) {
      for (const i of this.invites.all()) {
        if (i.code === code) return i;
      }
      return null;
    }
    eventById(id) {
      if (id === "") return null;
      for (const e of this.events.all()) {
        if (e.id === id) return e;
      }
      return null;
    }
    attendanceOf(eventId, memberId) {
      let found = null;
      for (const a of this.attendance.all()) {
        if (a.eventId === eventId && a.memberId === memberId) found = a;
      }
      return found;
    }
    /** イベントの回答一覧（同じメンバーの行が複数あるときは最後の行だけ）。 */
    attendanceForEvent(eventId) {
      const byMember = {};
      const order = [];
      for (const a of this.attendance.all()) {
        if (a.eventId !== eventId) continue;
        if (byMember[a.memberId] === void 0) order.push(a.memberId);
        byMember[a.memberId] = a;
      }
      return order.map((id) => byMember[id]);
    }
    /**
     * 次の会員ID。メンバーの行を消したあとでも同じ番号を再発行しないよう、
     * 「出欠」「紹介コード」「紹介者ID」に残っている番号や、不完全な行の番号も含めて最大値を求める。
     * （番号を再発行すると、消した人の回答や紹介コードが新しい人のものとして扱われてしまう。）
     */
    nextMemberId() {
      return this.nextId(
        "M",
        this.members.rawColumn("id").concat(
          this.members.rawColumn("referrerId"),
          this.invites.rawColumn("issuerId"),
          this.attendance.rawColumn("memberId")
        )
      );
    }
    /** 次のイベントID。イベントの行を消したあとでも、「出欠」に残っている番号は再発行しない。 */
    nextEventId() {
      return this.nextId("E", this.events.rawColumn("id").concat(this.attendance.rawColumn("eventId")));
    }
    /** 次の連番 ID（例: prefix "M" → "M0001"）。 */
    nextId(prefix, existing) {
      let max = 0;
      for (const id of existing) {
        const m = new RegExp("^" + prefix + "(\\d+)$").exec(id);
        if (m) max = Math.max(max, Number(m[1]));
      }
      const n = String(max + 1);
      return prefix + (n.length >= 4 ? n : ("0000" + n).slice(-4));
    }
  };

  // src/core/line/postback.ts
  function encodePostback(params) {
    const parts = [];
    for (const key of Object.keys(params)) {
      parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(params[key]));
    }
    return parts.join("&");
  }
  function decodePostback(data) {
    const out = {};
    if (typeof data !== "string" || data === "") return out;
    for (const part of data.split("&")) {
      const at = part.indexOf("=");
      if (at <= 0) continue;
      try {
        out[decodeURIComponent(part.slice(0, at))] = decodeURIComponent(part.slice(at + 1));
      } catch (_err) {
        return {};
      }
    }
    return out;
  }

  // src/core/view.ts
  function label(text) {
    return truncate(text, LABEL_MAX);
  }
  function postbackAction(text, params, displayText) {
    const action = { type: "postback", label: label(text), data: encodePostback(params) };
    if (displayText !== void 0 && displayText !== "") action.displayText = truncate(displayText, LIMITS.displayText);
    return action;
  }
  function messageAction(text, send) {
    return { type: "message", label: label(text), text: truncate(send, LIMITS.messageActionText) };
  }
  function uriAction(text, uri) {
    return { type: "uri", label: label(text), uri };
  }
  function textView(text) {
    return { kind: "text", text };
  }
  var COLOR_MUTED = "#8C8C8C";
  var COLOR_TEXT = "#333333";
  function cardAltText(card) {
    const text = [card.heading, card.title].filter((s) => s !== "").join(" ");
    return truncate(text === "" ? card.tag || "お知らせ" : text, 300);
  }
  function cardToBubble(card, themeColor) {
    const body = [];
    if (card.tag !== "") body.push({ type: "text", text: card.tag, size: "xs", color: COLOR_MUTED, wrap: true });
    if (card.heading !== "") body.push({ type: "text", text: card.heading, size: "sm", weight: "bold", color: themeColor, wrap: true });
    if (card.title !== "") body.push({ type: "text", text: card.title, size: "xl", weight: "bold", color: COLOR_TEXT, wrap: true });
    const rows = card.rows.filter((r) => r.label !== "" && r.value !== "");
    if (rows.length > 0) {
      if (body.length > 0) body.push({ type: "separator", margin: "md" });
      body.push({
        type: "box",
        layout: "vertical",
        spacing: "sm",
        margin: "md",
        contents: rows.map((r) => ({
          type: "box",
          layout: "baseline",
          spacing: "sm",
          contents: [
            { type: "text", text: r.label, size: "sm", color: COLOR_MUTED, flex: 2, wrap: true },
            { type: "text", text: r.value, size: "sm", color: COLOR_TEXT, flex: 5, wrap: true }
          ]
        }))
      });
    }
    const notes = card.notes.filter((n) => n !== "");
    if (notes.length > 0) {
      if (body.length > 0) body.push({ type: "separator", margin: "md" });
      for (const note of notes) {
        body.push({ type: "text", text: note, size: "sm", color: COLOR_TEXT, wrap: true, margin: "md" });
      }
    }
    if (body.length === 0) body.push({ type: "text", text: "-", size: "sm", color: COLOR_MUTED });
    const bubble = {
      type: "bubble",
      body: { type: "box", layout: "vertical", spacing: "sm", contents: body }
    };
    if (card.buttons.length > 0) {
      bubble.footer = {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: card.buttons.map((b) => {
          const button = { type: "button", style: b.style, height: "sm", action: b.action };
          if (b.style === "primary") button.color = themeColor;
          return button;
        })
      };
    }
    return bubble;
  }
  function cardToText(card) {
    const lines = [];
    if (card.heading !== "") lines.push("【" + card.heading + "】");
    if (card.title !== "") lines.push(card.title);
    for (const row of card.rows) {
      if (row.label !== "" && row.value !== "") lines.push(row.label + ": " + row.value);
    }
    const notes = card.notes.filter((n) => n !== "");
    if (notes.length > 0) {
      lines.push("");
      for (const note of notes) lines.push(note);
    }
    for (const b of card.buttons) {
      if (b.action.type === "uri" && b.omitUrlInText !== true) {
        lines.push("");
        lines.push("▼" + b.action.label);
        lines.push(b.action.uri);
      }
    }
    return lines.join("\n");
  }
  function sameAction(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  function renderViews(views, menu, options) {
    const messages = [];
    let quick = [];
    for (const view of views) {
      if (view.kind === "text") {
        if (view.text.trim() === "") continue;
        messages.push({ type: "text", text: truncate(view.text, LIMITS.textLength) });
        continue;
      }
      const cards = view.kind === "card" ? [view.card] : view.cards.slice(0, LIMITS.carouselBubbles);
      if (cards.length === 0) continue;
      const first = cards[0];
      if (options.style === "flex") {
        if (cards.length === 1) {
          messages.push({ type: "flex", altText: cardAltText(first), contents: cardToBubble(first, options.themeColor) });
        } else {
          messages.push({
            type: "flex",
            altText: cardAltText(first),
            contents: { type: "carousel", contents: cards.map((c) => cardToBubble(c, options.themeColor)) }
          });
        }
        continue;
      }
      const text = cards.map(cardToText).join("\n\n――――――――\n\n");
      messages.push({ type: "text", text: truncate(text, LIMITS.textLength) });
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
    const actions = [];
    for (const action of quick.concat(menu)) {
      if (actions.length >= LIMITS.quickReplyItems) break;
      if (!actions.some((a) => sameAction(a, action))) actions.push(action);
    }
    const last = limited[limited.length - 1];
    if (last && actions.length > 0) {
      last.quickReply = { items: actions.map((action) => ({ type: "action", action })) };
    }
    return limited;
  }

  // src/core/context.ts
  var Context = class {
    constructor(ports) {
      __publicField(this, "ports", ports);
      __publicField(this, "store");
      __publicField(this, "settings");
      __publicField(this, "settingsWarnings");
      __publicField(this, "msg");
      __publicField(this, "line");
      __publicField(this, "sessions");
      /** この実行を開始した時刻（エポックミリ秒）。 */
      __publicField(this, "startedMs");
      /** この実行を開始した時刻のローカル日時 "YYYY-MM-DDTHH:mm:ss"。 */
      __publicField(this, "now");
      /** 今日の日付 "YYYY-MM-DD"。 */
      __publicField(this, "today");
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
    nowMinute() {
      return this.now.slice(0, 16);
    }
    /** シートに記録する現在時刻 "YYYY-MM-DD HH:mm:ss"。 */
    stamp() {
      return toSheetTimestamp(this.ports.clock.toLocal(this.ports.clock.nowMs(), this.settings.timeZone));
    }
    /** この実行を開始してからの経過ミリ秒。 */
    elapsedMs() {
      return this.ports.clock.nowMs() - this.startedMs;
    }
    log(level, kind, who, message) {
      try {
        this.ports.logs.write(
          { level, kind, who, message: neutralizeFormula(truncate(message, 1e3)) },
          this.stamp()
        );
      } catch (_err) {
      }
    }
    render(views, menu) {
      return renderViews(views, menu, { style: this.settings.messageStyle, themeColor: this.settings.themeColor });
    }
    /**
     * 応答メッセージを送る。成功したら true。
     * カード表示（Flex Message）が拒否された場合は、テキスト表示に切り替えて 1 回だけ再送する。
     */
    reply(replyToken, views, menu) {
      if (replyToken === void 0 || replyToken === "") return false;
      const messages = this.render(views, menu);
      if (messages.length === 0) return false;
      try {
        this.line.reply(replyToken, messages);
        return true;
      } catch (err) {
        const retryAsText = err instanceof LineApiError && err.status === 400 && this.settings.messageStyle === "flex";
        this.log(retryAsText ? "WARN" : "ERROR", "line", "", "応答メッセージの送信に失敗しました: " + describeError(err));
        if (!retryAsText) return false;
      }
      try {
        this.line.reply(replyToken, renderViews(views, menu, { style: "text", themeColor: this.settings.themeColor }));
        return true;
      } catch (err) {
        this.log("ERROR", "line", "", "テキスト表示での再送にも失敗しました: " + describeError(err));
        return false;
      }
    }
    /** 1 人にプッシュメッセージを送る（通数に数えられる）。成功したら true。 */
    push(lineUserId, views, menu) {
      const messages = this.render(views, menu);
      if (messages.length === 0) return false;
      try {
        this.line.push(lineUserId, messages);
        return true;
      } catch (err) {
        this.log("ERROR", "line", lineUserId, "プッシュメッセージの送信に失敗しました: " + describeError(err));
        return false;
      }
    }
    /** コマンドを呼び出すメニューボタン（押すとそのコマンドの言葉が送信される）。 */
    commandAction(id, labelKey) {
      const keyword = this.settings.keywords[id][0];
      if (keyword === void 0) return null;
      return messageAction(this.msg.t(labelKey), keyword);
    }
    /** メンバー向けのメニュー（クイックリプライ）。 */
    memberMenu(member) {
      const items = [
        this.commandAction("next", "menu.next"),
        this.commandAction("status", "menu.status"),
        this.commandAction("list", "menu.list")
      ];
      if (this.settings.memberCanInvite || member.role === "admin") items.push(this.commandAction("invite", "menu.invite"));
      if (member.role === "admin") items.push(this.commandAction("admin", "menu.admin"));
      items.push(this.commandAction("help", "menu.help"));
      return items.filter((a) => a !== null);
    }
    /** 管理者向けのメニュー。 */
    adminMenu() {
      const items = [
        this.commandAction("adminSummary", "menu.adminSummary"),
        this.commandAction("adminAnnounce", "menu.adminAnnounce"),
        this.commandAction("adminRemind", "menu.adminRemind"),
        this.commandAction("adminCreate", "menu.adminCreate"),
        this.commandAction("adminMembers", "menu.adminMembers")
      ];
      if (this.settings.requireApproval) items.push(this.commandAction("adminPending", "menu.adminPending"));
      items.push(this.commandAction("help", "menu.help"));
      return items.filter((a) => a !== null);
    }
  };
  function describeError(err) {
    if (err instanceof Error) return err.name + ": " + err.message;
    return String(err);
  }

  // src/core/ports.ts
  var LockTimeoutError = class extends Error {
    constructor(message = "時間内に排他ロックを取得できませんでした。") {
      super(message);
      this.name = "LockTimeoutError";
    }
  };

  // src/core/usecases/eventQueries.ts
  function eventStart(e) {
    return e.date + "T" + (e.startTime === "" ? "00:00" : e.startTime);
  }
  function eventEnd(e) {
    if (e.endTime !== "" && (e.startTime === "" || e.endTime > e.startTime)) return e.date + "T" + e.endTime;
    return e.date + "T23:59";
  }
  function isListed(e) {
    return e.id !== "" && e.problems.length === 0 && (e.status === "published" || e.status === "closed");
  }
  function upcomingEvents(ctx) {
    const now = ctx.nowMinute();
    return ctx.store.events.all().filter((e) => isListed(e) && eventEnd(e) >= now).sort((a, b) => {
      const sa = eventStart(a);
      const sb = eventStart(b);
      if (sa !== sb) return sa < sb ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  }
  function answerLimit(e) {
    const end = eventEnd(e);
    return e.deadline !== "" && e.deadline < end ? e.deadline : end;
  }
  function announceMark(e) {
    return "A:" + e.date;
  }
  function remindMark(e, daysBefore) {
    return "R" + daysBefore + ":" + e.date;
  }
  function hasSentMark(e, mark) {
    return e.sentMarks.split(",").map((m) => m.trim()).indexOf(mark) >= 0;
  }
  function addSentMark(e, mark) {
    const marks = e.sentMarks.split(",").map((m) => m.trim()).filter((m) => m !== "");
    if (marks.indexOf(mark) < 0) marks.push(mark);
    e.sentMarks = marks.join(",");
  }
  function answerWindow(ctx, e) {
    if (!isListed(e) || e.status !== "published") return "closed";
    const now = ctx.nowMinute();
    if (now > eventEnd(e)) return "ended";
    if (e.deadline !== "" && now > e.deadline) return "deadline";
    return "open";
  }
  function eventWhen(ctx, e) {
    return formatEventWhen(e.date, e.startTime, e.endTime, ctx.today);
  }
  function eventLabel(ctx, e) {
    return formatDateJa(e.date, ctx.today) + " " + e.title;
  }
  function tally(ctx, e) {
    const members = {};
    for (const m of ctx.store.members.all()) members[m.id] = m;
    const choices = ctx.settings.choices.slice();
    const byChoice = {};
    for (const c of choices) byChoice[c] = [];
    const answeredIds = {};
    let attending = 0;
    let answered = 0;
    let pendingSync = 0;
    for (const a of ctx.store.attendanceForEvent(e.id)) {
      const member = members[a.memberId];
      if (!member || member.status !== "active" && member.status !== "blocked") continue;
      a.memberName = member.name;
      if (byChoice[a.choice] === void 0) {
        byChoice[a.choice] = [];
        choices.push(a.choice);
      }
      byChoice[a.choice].push(a);
      answeredIds[a.memberId] = true;
      answered += 1;
      if (ctx.settings.attendingChoices.indexOf(a.choice) >= 0) attending += 1;
      if (a.formSync === "pending" || a.formSync === "error") pendingSync += 1;
    }
    const active = ctx.store.activeMembers();
    return {
      choices,
      byChoice,
      attending,
      answered,
      unanswered: active.filter((m) => !answeredIds[m.id]),
      activeMembers: active.length,
      pendingSync
    };
  }

  // src/core/forms.ts
  function signMemberKey(crypto, secret, eventId, memberId) {
    return memberId + "-" + crypto.hmacSha256Hex(secret, eventId + "|" + memberId).slice(0, 12);
  }
  function safeEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }
  function verifyMemberKey(crypto, secret, eventId, key) {
    const trimmed = key.trim();
    const at = trimmed.lastIndexOf("-");
    if (at <= 0) return null;
    const memberId = trimmed.slice(0, at);
    return safeEqual(signMemberKey(crypto, secret, eventId, memberId), trimmed) ? memberId : null;
  }
  function buildFormSpec(settings, msg, event, today) {
    const titles = settings.formTitles;
    const items = [];
    if (event === null) items.push({ key: "event", title: titles.event, type: "text" });
    items.push({ key: "name", title: titles.name, type: "text" });
    items.push({ key: "status", title: titles.status, type: "choice", choices: settings.choices.slice() });
    items.push({ key: "comment", title: titles.comment, type: "paragraph" });
    if (titles.referrer !== "") items.push({ key: "referrer", title: titles.referrer, type: "text" });
    items.push({ key: "memberKey", title: titles.memberKey, type: "text", helpText: msg.t("form.memberKeyHelp") });
    if (event === null) {
      return {
        title: msg.t("form.titleCommon"),
        description: msg.t("form.descriptionCommon"),
        confirmationMessage: msg.t("form.confirmation"),
        items
      };
    }
    const description = msg.t("form.description", {
      title: event.title,
      when: formatEventWhen(event.date, event.startTime, event.endTime, today),
      place: event.place,
      detail: event.detail
    }).replace(/\n{3,}/g, "\n\n").trim();
    return {
      title: msg.t("form.title", { title: event.title, date: event.date }),
      description,
      confirmationMessage: msg.t("form.confirmation"),
      items
    };
  }
  function formValuesByKey(msg, input) {
    return {
      event: msg.t("form.eventValue", { date: input.event.date, title: input.event.title, id: input.event.id }),
      name: input.member.name,
      status: input.choice,
      comment: input.comment,
      referrer: input.member.referrerName,
      memberKey: input.memberKey
    };
  }
  function toTitleValues(spec, byKey) {
    const out = {};
    for (const item of spec.items) {
      const value = byKey[item.key];
      if (value !== void 0 && value !== "") out[item.title] = value;
    }
    return out;
  }
  function toKeyValues(spec, byTitle) {
    const out = {};
    for (const item of spec.items) {
      const value = byTitle[item.title];
      if (value !== void 0) out[item.key] = value;
    }
    return out;
  }
  function renderPrefillUrl(template, byKey) {
    return template.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (_whole, key) => {
      const value = byKey[key];
      return value === void 0 ? "" : encodeURIComponent(value);
    });
  }

  // src/core/usecases/formSync.ts
  var COMMENT_MAX = 200;
  var MAX_SYNC_ATTEMPTS = 5;
  function specFor(ctx, e) {
    return buildFormSpec(ctx.settings, ctx.msg, ctx.settings.formStrategy === "single" ? null : e, ctx.today);
  }
  function formBelongsToEarlierRow(ctx, e) {
    if (ctx.settings.formStrategy !== "per_event" || e.formId === "") return false;
    for (const other of ctx.store.events.all()) {
      if (other.id === e.id) return false;
      if (other.formId === e.formId) return true;
    }
    return false;
  }
  function needsForm(ctx, e) {
    if (ctx.settings.formMode === "off") return false;
    if (e.formId === "" || formBelongsToEarlierRow(ctx, e)) return true;
    return ctx.settings.formMode === "prefill_link" && e.formPrefill === "";
  }
  function requestFormSync(ctx) {
    ctx.ports.cache.put(FLAG_FORM_SYNC, "1", 21600);
  }
  function ensureEventForm(ctx, eventId) {
    const current = ctx.store.eventById(eventId);
    if (!current) return null;
    if (!needsForm(ctx, current)) return current;
    return ctx.store.transaction(() => {
      var _a;
      const e = ctx.store.eventById(eventId);
      if (!e) return null;
      if (!needsForm(ctx, e)) return e;
      const single = ctx.settings.formStrategy === "single";
      let existingFormId = formBelongsToEarlierRow(ctx, e) ? "" : e.formId;
      if (single) {
        existingFormId = ((_a = ctx.store.readSettingsFresh().FORM_ID) != null ? _a : "").trim();
        ctx.settings.formId = existingFormId;
      }
      const info = ctx.ports.forms.ensureForm(specFor(ctx, e), existingFormId);
      if (single && ctx.settings.formId !== info.formId) {
        ctx.store.writeSetting("FORM_ID", info.formId);
        ctx.settings.formId = info.formId;
      }
      e.formId = info.formId;
      e.formUrl = info.publishedUrl;
      e.formEditUrl = info.editUrl;
      e.formPrefill = info.prefillTemplate;
      e.updatedAt = ctx.stamp();
      ctx.store.events.save(e);
      ctx.log("INFO", "form", e.id, "フォームを用意しました: " + info.editUrl);
      if (ctx.settings.formMode === "prefill_link" && info.prefillTemplate === "") {
        ctx.log("ERROR", "form", e.id, "事前入力 URL を作成できませんでした。フォームの設問タイトルが「設定」シートの FORM_Q_* と一致しているか確認してください。");
      }
      return e;
    });
  }
  function ensureUpcomingForms(ctx, limit) {
    if (ctx.settings.formMode === "off") return 0;
    let created = 0;
    for (const e of upcomingEvents(ctx).slice(0, limit)) {
      if (!needsForm(ctx, e)) continue;
      try {
        ensureEventForm(ctx, e.id);
        created += 1;
      } catch (err) {
        ctx.log("ERROR", "form", e.id, "フォームの用意に失敗しました: " + describeError(err));
      }
    }
    return created;
  }
  function attemptNote(previous, message) {
    const m = /^試行(\d+)回/.exec(previous);
    const attempts = (m ? Number(m[1]) : 0) + 1;
    return "試行" + attempts + "回: " + truncate(message, 300);
  }
  function attemptsOf(note) {
    const m = /^試行(\d+)回/.exec(note);
    return m ? Number(m[1]) : 0;
  }
  function markSyncError(ctx, eventId, memberId, rev, message) {
    ctx.store.transaction(() => {
      const row = ctx.store.attendanceOf(eventId, memberId);
      if (!row || row.rev !== rev) return;
      row.formSync = "error";
      row.formSyncNote = attemptNote(row.formSyncNote, message);
      ctx.store.attendance.save(row);
    });
    ctx.log("ERROR", "form", memberId, "フォームへの送信に失敗しました（" + eventId + "）: " + message);
  }
  function discardResponse(ctx, formId, responseId, who, why) {
    try {
      ctx.ports.forms.deleteResponse(formId, responseId);
    } catch (err) {
      ctx.log("WARN", "form", who, why + "の削除に失敗しました（フォームに残っています）: " + describeError(err));
    }
  }
  function responseUsedByAnotherRow(ctx, responseId, eventId, memberId) {
    return ctx.store.attendance.all().some((a) => a.formResponseId === responseId && !(a.eventId === eventId && a.memberId === memberId));
  }
  function pushAttendance(ctx, eventId, memberId) {
    try {
      return pushAttendanceUnsafe(ctx, eventId, memberId);
    } catch (err) {
      ctx.log("WARN", "form", memberId, "フォームへの送信を完了できませんでした（次の定期実行でやり直します）: " + describeError(err));
      return false;
    }
  }
  function pushAttendanceUnsafe(ctx, eventId, memberId) {
    if (ctx.settings.formMode !== "auto_submit") return false;
    const row = ctx.store.attendanceOf(eventId, memberId);
    if (!row || row.formSync !== "pending" && row.formSync !== "error") return false;
    const rev = row.rev;
    const previousResponseId = row.formResponseId;
    const member = ctx.store.memberById(memberId);
    if (!member) {
      markSyncError(ctx, eventId, memberId, rev, "会員が見つかりません。");
      return false;
    }
    let e;
    try {
      e = ensureEventForm(ctx, eventId);
    } catch (err) {
      markSyncError(ctx, eventId, memberId, rev, "フォームを用意できません: " + describeError(err));
      return false;
    }
    if (!e || e.formId === "") {
      markSyncError(ctx, eventId, memberId, rev, "イベントが見つかりません。");
      return false;
    }
    const spec = specFor(ctx, e);
    const memberKey = signMemberKey(ctx.ports.crypto, ctx.ports.secrets.memberKeySecret, e.id, member.id);
    const values2 = toTitleValues(spec, formValuesByKey(ctx.msg, { event: e, member, choice: row.choice, comment: row.comment, memberKey }));
    const formId = e.formId;
    let responseId;
    try {
      responseId = ctx.ports.forms.submitResponse(formId, values2);
    } catch (first) {
      try {
        ctx.ports.forms.ensureForm(spec, formId);
        responseId = ctx.ports.forms.submitResponse(formId, values2);
      } catch (second) {
        markSyncError(ctx, eventId, memberId, rev, describeError(second) + "（初回: " + describeError(first) + "）");
        return false;
      }
    }
    let committed;
    let deletePrevious = false;
    try {
      committed = ctx.store.transaction(() => {
        const fresh = ctx.store.attendanceOf(eventId, memberId);
        if (!fresh || fresh.rev !== rev) return false;
        if (fresh.formSync === "synced" || fresh.formResponseId !== previousResponseId) return false;
        fresh.formResponseId = responseId;
        fresh.formSync = "synced";
        fresh.formSyncNote = "";
        ctx.store.attendance.save(fresh);
        deletePrevious = ctx.settings.formReplacePrevious && previousResponseId !== "" && previousResponseId !== responseId && !responseUsedByAnotherRow(ctx, previousResponseId, eventId, memberId);
        return true;
      });
    } catch (err) {
      discardResponse(ctx, formId, responseId, memberId, "記録できなかった回答");
      throw err;
    }
    if (!committed) {
      discardResponse(ctx, formId, responseId, memberId, "重複した回答");
      return false;
    }
    if (deletePrevious) discardResponse(ctx, formId, previousResponseId, memberId, "変更前の回答");
    return true;
  }
  function afterAnswer(ctx, eventId, memberId) {
    if (ctx.settings.formMode !== "auto_submit") return;
    if (ctx.settings.formSyncInline && pushAttendance(ctx, eventId, memberId)) return;
    requestFormSync(ctx);
  }
  function flushPending(ctx, maxElapsedMs) {
    const result = { synced: 0, failed: 0, remaining: 0 };
    if (ctx.settings.formMode !== "auto_submit") return result;
    ctx.store.invalidate();
    const targets = ctx.store.attendance.all().filter((a) => a.formSync === "pending" || a.formSync === "error" && attemptsOf(a.formSyncNote) < MAX_SYNC_ATTEMPTS);
    for (let i = 0; i < targets.length; i++) {
      if (ctx.elapsedMs() > maxElapsedMs) {
        result.remaining = targets.length - i;
        break;
      }
      const a = targets[i];
      if (pushAttendance(ctx, a.eventId, a.memberId)) result.synced += 1;
      else result.failed += 1;
    }
    return result;
  }
  function pullFormResponses(ctx, eventId) {
    if (ctx.settings.formMode !== "prefill_link") return 0;
    const current = ctx.store.eventById(eventId);
    if (!current || current.formId === "") return 0;
    const since = Number(current.formPulledAt) || 0;
    let records;
    try {
      records = ctx.ports.forms.listResponses(current.formId, since);
    } catch (err) {
      ctx.log("ERROR", "form", eventId, "フォームの回答を取得できませんでした: " + describeError(err));
      return 0;
    }
    if (records.length === 0) return 0;
    const formId = current.formId;
    const spec = specFor(ctx, current);
    const superseded = [];
    const ignored = [];
    const refused = [];
    const applied = ctx.store.transaction(() => {
      var _a, _b, _c;
      const e = ctx.store.eventById(eventId);
      if (!e) return 0;
      let count = 0;
      let latest = Number(e.formPulledAt) || 0;
      for (const record of records) {
        latest = Math.max(latest, record.timestampMs);
        const byKey = toKeyValues(spec, record.values);
        const memberId = verifyMemberKey(ctx.ports.crypto, ctx.ports.secrets.memberKeySecret, e.id, (_a = byKey.memberKey) != null ? _a : "");
        if (memberId === null) continue;
        const member = ctx.store.memberById(memberId);
        if (!member || member.status === "suspended" || member.status === "pending") continue;
        const choice = ((_b = byKey.status) != null ? _b : "").trim();
        const logOnce = markOnce(ctx.ports.cache, "fr:" + record.id, 21600);
        if (ctx.settings.choices.indexOf(choice) < 0) {
          if (logOnce) ignored.push(member.id + ":「" + truncate(choice, 30) + "」");
          continue;
        }
        const comment = cleanMultiline((_c = byKey.comment) != null ? _c : "", COMMENT_MAX);
        const local = ctx.ports.clock.toLocal(record.timestampMs, ctx.settings.timeZone);
        const stamp = toSheetTimestamp(local);
        const existing = ctx.store.attendanceOf(e.id, member.id);
        if (existing && existing.formResponseId === record.id) continue;
        let refusal = "";
        if (!isListed(e) || e.status !== "published") refusal = "受付していない開催予定";
        else if (toMinute(local) > answerLimit(e)) refusal = "回答期限後";
        else if (existing && !ctx.settings.allowChange) refusal = "回答の変更は不可";
        if (refusal !== "") {
          if (logOnce) refused.push(member.id + "「" + choice + "」" + stamp + "（" + refusal + "）");
          continue;
        }
        if (existing) {
          if (existing.updatedAt > stamp) continue;
          if (existing.formResponseId !== "" && ctx.settings.formReplacePrevious && !responseUsedByAnotherRow(ctx, existing.formResponseId, e.id, member.id)) {
            superseded.push(existing.formResponseId);
          }
          existing.eventTitle = e.title;
          existing.memberName = member.name;
          existing.choice = choice;
          existing.comment = comment;
          existing.updatedAt = stamp;
          existing.source = "form";
          existing.rev += 1;
          existing.formResponseId = record.id;
          existing.formSync = "synced";
          existing.formSyncNote = "";
          ctx.store.attendance.save(existing);
        } else {
          ctx.store.attendance.insert({
            eventId: e.id,
            eventTitle: e.title,
            memberId: member.id,
            memberName: member.name,
            choice,
            comment,
            answeredAt: stamp,
            updatedAt: stamp,
            source: "form",
            rev: 1,
            formResponseId: record.id,
            formSync: "synced",
            formSyncNote: ""
          });
        }
        count += 1;
      }
      e.formPulledAt = String(latest);
      ctx.store.events.save(e);
      return count;
    });
    if (ignored.length > 0) {
      ctx.log("WARN", "form", eventId, "選択肢にない回答を無視しました: " + ignored.join(" "));
    }
    if (refused.length > 0) {
      ctx.log("WARN", "form", eventId, "フォームに届いた回答を受け付けませんでした（フォームには残っています）: " + refused.join(" / "));
    }
    for (const responseId of superseded) discardResponse(ctx, formId, responseId, eventId, "変更前の回答");
    return applied;
  }
  function maintainFormAcceptance(ctx) {
    if (ctx.settings.formMode !== "prefill_link" || ctx.settings.formStrategy !== "per_event") return 0;
    const oldest = addDays(ctx.today, -30) + "T00:00";
    let changed = 0;
    for (const current of ctx.store.events.all()) {
      if (current.id === "" || current.problems.length > 0 || current.formId === "") continue;
      if (eventEnd(current) < oldest) continue;
      const open = isListed(current) && answerWindow(ctx, current) === "open";
      if (open !== current.formClosed) continue;
      try {
        ctx.ports.forms.setAccepting(current.formId, open);
        ctx.store.transaction(() => {
          const e = ctx.store.eventById(current.id);
          if (!e) return;
          e.formClosed = !open;
          ctx.store.events.save(e);
        });
        changed += 1;
      } catch (err) {
        ctx.log("ERROR", "form", current.id, "フォームの受付状態を変更できませんでした: " + describeError(err));
      }
    }
    return changed;
  }

  // src/core/usecases/events.ts
  function buildEventCard(ctx, e, options) {
    const { settings, msg } = ctx;
    const member = options.member;
    const window = answerWindow(ctx, e);
    const rows = [{ label: msg.t("label.when"), value: eventWhen(ctx, e) }];
    if (e.place !== "") rows.push({ label: msg.t("label.place"), value: e.place });
    if (e.detail !== "") rows.push({ label: msg.t("label.detail"), value: truncate(e.detail, 500) });
    if (e.deadline !== "") rows.push({ label: msg.t("label.deadline"), value: formatDateTimeJa(e.deadline, ctx.today) });
    const notes = [];
    const buttons = [];
    let mine = null;
    if (member !== null) {
      if (settings.showAttendees !== "none" || member.role === "admin") {
        const t = tally(ctx, e);
        rows.push({
          label: msg.t("label.attending"),
          value: e.capacity === null ? msg.t("event.attendingCount", { count: t.attending }) : msg.t("event.attendingCountCap", { count: t.attending, capacity: e.capacity })
        });
      }
      mine = ctx.store.attendanceOf(e.id, member.id);
      notes.push(msg.t("event.yourAnswer", { choice: mine ? mine.choice : msg.t("word.unanswered") }));
      if (mine && mine.comment !== "") notes.push(msg.t("event.yourComment", { comment: truncate(mine.comment, 200) }));
    }
    const canChoose = window === "open" && (mine === null || settings.allowChange);
    if (window === "deadline") notes.push(msg.t("event.deadlinePassed"));
    else if (window !== "open") notes.push(msg.t("event.closed"));
    else if (!canChoose) notes.push(msg.t("event.changeNotAllowed"));
    if (canChoose) {
      if (settings.formMode === "prefill_link") {
        if (member === null) {
          buttons.push({
            style: "primary",
            action: postbackAction(msg.t("button.answer"), { a: "show", e: e.id }, msg.t("button.answer"))
          });
        } else if (e.formPrefill === "") {
          notes.push(msg.t("event.formUnavailable"));
        } else {
          notes.push(msg.t("event.formPrompt"));
          const memberKey = signMemberKey(ctx.ports.crypto, ctx.ports.secrets.memberKeySecret, e.id, member.id);
          for (const choice of settings.choices) {
            const values2 = formValuesByKey(msg, { event: e, member, choice, comment: mine ? mine.comment : "", memberKey });
            buttons.push({
              style: settings.attendingChoices.indexOf(choice) >= 0 ? "primary" : "secondary",
              action: uriAction(choice + msg.t("button.formSuffix"), renderPrefillUrl(e.formPrefill, values2))
            });
          }
        }
      } else {
        if (mine === null) notes.push(msg.t("event.prompt"));
        for (const choice of settings.choices) {
          buttons.push({
            style: settings.attendingChoices.indexOf(choice) >= 0 ? "primary" : "secondary",
            action: postbackAction(choice, { a: "ans", e: e.id, c: choice }, choice)
          });
        }
      }
    }
    if (member !== null && mine !== null && window === "open" && settings.allowComment && settings.formMode !== "prefill_link") {
      buttons.push({ style: "link", action: postbackAction(msg.t("button.comment"), { a: "cmt", e: e.id }, msg.t("button.comment")) });
    }
    const title = eventLabel(ctx, e);
    return {
      tag: settings.communityName,
      heading: msg.t(options.headingKey),
      title: e.title,
      rows,
      notes,
      buttons,
      compact: postbackAction(title, { a: "show", e: e.id }, title)
    };
  }
  function refreshFromForm(ctx, events) {
    if (ctx.settings.formMode !== "prefill_link") return;
    for (const e of events) {
      if (e.formId === "") continue;
      const key = "pull:" + e.id;
      if (ctx.ports.cache.get(key) !== null) continue;
      ctx.ports.cache.put(key, "1", 30);
      pullFormResponses(ctx, e.id);
    }
  }
  function eventProblemWarning(ctx) {
    const count = ctx.store.events.all().filter((e) => e.problems.length > 0).length;
    return count === 0 ? "" : ctx.msg.t("admin.eventProblems", { count });
  }
  function withAdminWarning(ctx, member, views) {
    if (member.role !== "admin") return views;
    const warning = eventProblemWarning(ctx);
    return warning === "" ? views : views.concat([textView(warning)]);
  }
  function requestMissingForms(ctx, events) {
    if (events.some((e) => needsForm(ctx, e))) requestFormSync(ctx);
  }
  function showNext(ctx, member, replyToken) {
    const next = upcomingEvents(ctx)[0];
    if (!next) {
      ctx.reply(replyToken, withAdminWarning(ctx, member, [textView(ctx.msg.t("event.none"))]), ctx.memberMenu(member));
      return;
    }
    refreshFromForm(ctx, [next]);
    const card = buildEventCard(ctx, next, { headingKey: "event.heading.next", member });
    ctx.reply(replyToken, withAdminWarning(ctx, member, [{ kind: "card", card }]), ctx.memberMenu(member));
    requestMissingForms(ctx, [next]);
  }
  function showList(ctx, member, replyToken) {
    const events = upcomingEvents(ctx).slice(0, ctx.settings.upcomingMax);
    if (events.length === 0) {
      ctx.reply(replyToken, withAdminWarning(ctx, member, [textView(ctx.msg.t("event.none"))]), ctx.memberMenu(member));
      return;
    }
    refreshFromForm(ctx, events.slice(0, 2));
    const cards = events.map(
      (e, i) => buildEventCard(ctx, e, { headingKey: i === 0 ? "event.heading.next" : "event.heading.upcoming", member })
    );
    const view = cards.length === 1 ? { kind: "card", card: cards[0] } : { kind: "carousel", cards };
    ctx.reply(replyToken, withAdminWarning(ctx, member, [view]), ctx.memberMenu(member));
    requestMissingForms(ctx, events);
  }
  function showEvent(ctx, member, replyToken, eventId) {
    const e = ctx.store.eventById(eventId);
    if (!e || !isListed(e)) {
      ctx.reply(replyToken, [textView(ctx.msg.t("event.notFound"))], ctx.memberMenu(member));
      return;
    }
    refreshFromForm(ctx, [e]);
    const next = upcomingEvents(ctx)[0];
    const headingKey = next && next.id === e.id ? "event.heading.next" : "event.heading.upcoming";
    ctx.reply(replyToken, [{ kind: "card", card: buildEventCard(ctx, e, { headingKey, member }) }], ctx.memberMenu(member));
    requestMissingForms(ctx, [e]);
  }
  function ensureEventIds(ctx) {
    const needs = (e) => e.id === "" && e.problems.length === 0;
    if (!ctx.store.events.all().some(needs)) return 0;
    return ctx.store.transaction(() => {
      let assigned = 0;
      for (const e of ctx.store.events.all()) {
        if (!needs(e)) continue;
        const stamp = ctx.stamp();
        e.id = ctx.store.nextEventId();
        e.formId = "";
        e.formUrl = "";
        e.formEditUrl = "";
        e.formPrefill = "";
        e.announcedAt = "";
        e.sentMarks = "";
        e.formPulledAt = "";
        e.formClosed = false;
        e.createdAt = stamp;
        e.updatedAt = stamp;
        ctx.store.events.save(e);
        assigned += 1;
      }
      return assigned;
    });
  }

  // src/core/usecases/attendance.ts
  function answer(ctx, member, replyToken, eventId, choice) {
    const { settings, msg, store } = ctx;
    if (settings.formMode === "prefill_link") {
      showEvent(ctx, member, replyToken, eventId);
      return;
    }
    if (settings.choices.indexOf(choice) < 0) {
      ctx.reply(replyToken, [textView(msg.t("answer.invalidChoice", { choices: settings.choices.join(" / ") }))], ctx.memberMenu(member));
      return;
    }
    const outcome = store.transaction(() => {
      const e = store.eventById(eventId);
      if (!e || !isListed(e)) return { kind: "rejected", text: msg.t("event.notFound") };
      const window = answerWindow(ctx, e);
      if (window === "deadline") {
        return { kind: "rejected", text: msg.t("answer.deadlinePassed", { deadline: formatDateTimeJa(e.deadline, ctx.today) }) };
      }
      if (window !== "open") return { kind: "rejected", text: msg.t("answer.closed") };
      const existing = store.attendanceOf(e.id, member.id);
      if (existing && existing.choice === choice) return { kind: "same", event: e };
      if (existing && !settings.allowChange) return { kind: "rejected", text: msg.t("answer.changeNotAllowed") };
      if (e.capacity !== null && settings.attendingChoices.indexOf(choice) >= 0) {
        const mine = existing && settings.attendingChoices.indexOf(existing.choice) >= 0 ? 1 : 0;
        if (tally(ctx, e).attending - mine >= e.capacity) {
          return { kind: "rejected", text: msg.t("answer.full", { capacity: e.capacity, choice }) };
        }
      }
      const stamp = ctx.stamp();
      const formSync = settings.formMode === "auto_submit" ? "pending" : "none";
      if (existing) {
        const previous = existing.choice;
        existing.eventTitle = e.title;
        existing.memberName = member.name;
        existing.choice = choice;
        existing.updatedAt = stamp;
        existing.source = "line";
        existing.rev += 1;
        existing.formSync = formSync;
        existing.formSyncNote = "";
        store.attendance.save(existing);
        return { kind: "saved", event: e, previous };
      }
      store.attendance.insert({
        eventId: e.id,
        eventTitle: e.title,
        memberId: member.id,
        memberName: member.name,
        choice,
        comment: "",
        answeredAt: stamp,
        updatedAt: stamp,
        source: "line",
        rev: 1,
        formResponseId: "",
        formSync,
        formSyncNote: ""
      });
      return { kind: "saved", event: e, previous: null };
    });
    if (outcome.kind === "rejected") {
      ctx.reply(replyToken, [textView(outcome.text)], ctx.memberMenu(member));
      return;
    }
    const label2 = eventLabel(ctx, outcome.event);
    let text;
    if (outcome.kind === "same") text = msg.t("answer.same", { event: label2, choice });
    else if (outcome.previous === null) text = msg.t("answer.done", { event: label2, choice });
    else text = msg.t("answer.changed", { event: label2, previous: outcome.previous, choice });
    const menu = [];
    if (settings.allowComment) {
      menu.push(postbackAction(msg.t("button.comment"), { a: "cmt", e: outcome.event.id }, msg.t("button.comment")));
    }
    ctx.reply(replyToken, [textView(text)], menu.concat(ctx.memberMenu(member)));
    if (outcome.kind === "saved") {
      ctx.log("DEBUG", "answer", member.id, outcome.event.id + " " + (outcome.previous === null ? "" : outcome.previous + "→") + choice);
      afterAnswer(ctx, outcome.event.id, member.id);
    }
  }
  function startComment(ctx, member, replyToken, eventId) {
    const { settings, msg } = ctx;
    const cancel = cancelAction(ctx);
    if (!settings.allowComment || settings.formMode === "prefill_link") {
      ctx.reply(replyToken, [textView(msg.t("comment.notAllowed"))], ctx.memberMenu(member));
      return;
    }
    const e = ctx.store.eventById(eventId);
    if (!e || !isListed(e)) {
      ctx.reply(replyToken, [textView(msg.t("event.notFound"))], ctx.memberMenu(member));
      return;
    }
    if (answerWindow(ctx, e) !== "open") {
      ctx.reply(replyToken, [textView(msg.t("answer.closed"))], ctx.memberMenu(member));
      return;
    }
    if (!ctx.store.attendanceOf(e.id, member.id)) {
      ctx.reply(replyToken, [textView(msg.t("comment.needAnswer"))], ctx.memberMenu(member));
      return;
    }
    ctx.sessions.set(member.lineUserId, { t: "comment", e: e.id });
    ctx.reply(replyToken, [textView(msg.t("comment.ask", { max: COMMENT_MAX }))], cancel);
  }
  function saveComment(ctx, member, replyToken, eventId, input) {
    const { settings, msg, store } = ctx;
    const comment = cleanMultiline(input, COMMENT_MAX);
    if (comment === "") {
      ctx.reply(replyToken, [textView(msg.t("comment.ask", { max: COMMENT_MAX }))], cancelAction(ctx));
      return;
    }
    const error = store.transaction(() => {
      const e = store.eventById(eventId);
      if (!e || !isListed(e)) return msg.t("event.notFound");
      if (answerWindow(ctx, e) !== "open") return msg.t("answer.closed");
      const existing = store.attendanceOf(e.id, member.id);
      if (!existing) return msg.t("comment.needAnswer");
      existing.comment = comment;
      existing.updatedAt = ctx.stamp();
      existing.rev += 1;
      existing.formSync = settings.formMode === "auto_submit" ? "pending" : "none";
      existing.formSyncNote = "";
      store.attendance.save(existing);
      return null;
    });
    ctx.sessions.clear(member.lineUserId);
    ctx.reply(replyToken, [textView(error === null ? msg.t("comment.done") : error)], ctx.memberMenu(member));
    if (error === null) afterAnswer(ctx, eventId, member.id);
  }
  function cancelAction(ctx) {
    const keyword = ctx.settings.keywords.cancel[0];
    return keyword === void 0 ? [] : [messageAction(ctx.msg.t("button.cancel"), keyword)];
  }
  function namesOf(rows) {
    return rows.map((a) => a.memberName).filter((n) => n !== "");
  }
  function showStatus(ctx, member, replyToken) {
    var _a;
    const { settings, msg } = ctx;
    const events = upcomingEvents(ctx).slice(0, Math.min(settings.upcomingMax, 5));
    if (events.length === 0) {
      ctx.reply(replyToken, [textView(msg.t("event.none"))], ctx.memberMenu(member));
      return;
    }
    refreshFromForm(ctx, events.slice(0, 2));
    const showCounts = settings.showAttendees !== "none" || member.role === "admin";
    const showNames = settings.showAttendees === "names";
    const lines = [msg.t("status.heading")];
    for (const e of events) {
      lines.push("");
      lines.push(msg.t("status.event", { when: eventWhen(ctx, e), title: e.title }));
      const mine = ctx.store.attendanceOf(e.id, member.id);
      lines.push(msg.t("event.yourAnswer", { choice: mine ? mine.choice : msg.t("word.unanswered") }));
      if (mine && mine.comment !== "") lines.push(msg.t("event.yourComment", { comment: truncate(mine.comment, 200) }));
      if (showCounts) {
        const t = tally(ctx, e);
        lines.push(t.choices.map((c) => {
          var _a2;
          return msg.t("status.count", { choice: c, count: ((_a2 = t.byChoice[c]) != null ? _a2 : []).length });
        }).join(" / "));
        if (showNames) {
          for (const c of t.choices) {
            const names = namesOf((_a = t.byChoice[c]) != null ? _a : []);
            if (names.length > 0) lines.push(msg.t("status.names", { choice: c, names: joinNames(names, 300) }));
          }
        }
      }
    }
    if (settings.formMode === "prefill_link") {
      lines.push("");
      lines.push(msg.t("status.formNote"));
    }
    const first = events[0];
    const menu = [];
    if (answerWindow(ctx, first) === "open") {
      const mine = ctx.store.attendanceOf(first.id, member.id);
      const key = mine ? "button.change" : "button.answer";
      if (!mine || settings.allowChange) menu.push(postbackAction(msg.t(key), { a: "show", e: first.id }, msg.t(key)));
    }
    ctx.reply(replyToken, [textView(lines.join("\n"))], menu.concat(ctx.memberMenu(member)));
  }

  // src/core/usecases/admin.ts
  var TITLE_MAX = 60;
  var PLACE_MAX = 100;
  var CONFIRM_VALID_MINUTES = 15;
  function showAdminMenu(ctx, replyToken) {
    const warning = eventProblemWarning(ctx);
    ctx.reply(replyToken, [textView(ctx.msg.t("help.admin") + (warning === "" ? "" : "\n\n" + warning))], ctx.adminMenu());
  }
  function pickEvent(ctx, eventId) {
    var _a;
    if (eventId !== void 0 && eventId !== "") {
      const e = ctx.store.eventById(eventId);
      return e && isListed(e) ? e : null;
    }
    return (_a = upcomingEvents(ctx)[0]) != null ? _a : null;
  }
  function otherEventActions(ctx, action, current) {
    return upcomingEvents(ctx).filter((e) => e.id !== current.id).slice(0, 4).map((e) => {
      const text = eventLabel(ctx, e);
      return postbackAction(text, { a: action, e: e.id }, text);
    });
  }
  function nameWithComment(ctx, a) {
    if (a.comment === "") return a.memberName;
    return ctx.msg.t("admin.summary.nameWithComment", { name: a.memberName, comment: truncate(a.comment.replace(/\n/g, " "), 60) });
  }
  function showSummary(ctx, replyToken, eventId) {
    var _a;
    const { msg } = ctx;
    const e = pickEvent(ctx, eventId);
    const warning = eventProblemWarning(ctx);
    if (!e) {
      const text = msg.t(eventId ? "event.notFound" : "event.none");
      ctx.reply(replyToken, [textView(text + (warning === "" ? "" : "\n\n" + warning))], ctx.adminMenu());
      return;
    }
    pullFormResponses(ctx, e.id);
    const t = tally(ctx, e);
    const lines = [
      msg.t("admin.summary.heading", { when: eventWhen(ctx, e), title: e.title }),
      msg.t("admin.summary.total", { members: t.activeMembers, answered: t.answered, unanswered: t.unanswered.length })
    ];
    if (e.capacity !== null) lines.push(msg.t("admin.summary.capacity", { capacity: e.capacity, attending: t.attending }));
    for (const choice of t.choices) {
      const rows = (_a = t.byChoice[choice]) != null ? _a : [];
      lines.push("");
      lines.push(msg.t("admin.summary.group", { choice, count: rows.length }));
      if (rows.length > 0) lines.push(joinNames(rows.map((a) => nameWithComment(ctx, a)), 900));
    }
    lines.push("");
    lines.push(msg.t("admin.summary.unanswered", { count: t.unanswered.length }));
    if (t.unanswered.length > 0) lines.push(joinNames(t.unanswered.map((m) => m.name), 900));
    if (t.pendingSync > 0) {
      lines.push("");
      lines.push(msg.t("admin.summary.pendingSync", { count: t.pendingSync }));
    }
    if (e.formEditUrl !== "") {
      lines.push("");
      lines.push(msg.t("admin.summary.form", { url: e.formEditUrl }));
    }
    if (warning !== "") {
      lines.push("");
      lines.push(warning);
    }
    ctx.reply(replyToken, [textView(lines.join("\n"))], otherEventActions(ctx, "sum", e).concat(ctx.adminMenu()));
  }
  function broadcastTargets(ctx, e, kind) {
    const active = ctx.store.activeMembers();
    if (kind === "announce") return active;
    const answered = {};
    for (const a of ctx.store.attendanceForEvent(e.id)) answered[a.memberId] = a.choice;
    return active.filter((m) => {
      const choice = answered[m.id];
      return choice === void 0 || ctx.settings.remindChoices.indexOf(choice) >= 0;
    });
  }
  function quotaText(ctx, sending) {
    const { msg } = ctx;
    try {
      const quota = ctx.line.getQuota();
      if (quota.limit === null) return msg.t("admin.quotaUnlimited", { used: quota.used });
      const after = quota.used + sending;
      const line = msg.t("admin.quota", { used: quota.used, limit: quota.limit, after });
      return after > quota.limit ? line + "\n" + msg.t("admin.quotaOver") : line;
    } catch (err) {
      ctx.log("WARN", "line", "", "送信数を取得できませんでした: " + describeError(err));
      return msg.t("admin.quotaUnknown");
    }
  }
  function confirmBroadcast(ctx, replyToken, kind, eventId) {
    const { msg } = ctx;
    const e = pickEvent(ctx, eventId);
    if (!e) {
      ctx.reply(replyToken, [textView(msg.t(eventId ? "event.notFound" : "event.none"))], ctx.adminMenu());
      return;
    }
    if (answerWindow(ctx, e) !== "open") {
      ctx.reply(replyToken, [textView(msg.t("answer.closed"))], ctx.adminMenu());
      return;
    }
    if (kind === "remind") pullFormResponses(ctx, e.id);
    const count = broadcastTargets(ctx, e, kind).length;
    if (count === 0) {
      ctx.reply(replyToken, [textView(msg.t(kind === "remind" ? "admin.remind.none" : "admin.send.noTarget"))], ctx.adminMenu());
      return;
    }
    const text = msg.t(kind === "announce" ? "admin.announce.confirm" : "admin.remind.confirm", {
      when: eventWhen(ctx, e),
      title: e.title,
      count,
      quota: quotaText(ctx, count)
    });
    const issued = String(Math.floor(ctx.startedMs / 6e4));
    const menu = [
      postbackAction(msg.t("button.send"), { a: kind === "announce" ? "annok" : "remok", e: e.id, t: issued }, msg.t("button.send"))
    ];
    ctx.reply(replyToken, [textView(text)], menu.concat(cancelAction(ctx), otherEventActions(ctx, kind === "announce" ? "ann" : "rem", e)));
  }
  function sendToMany(ctx, lineUserIds, views) {
    const unique = [];
    for (const id of lineUserIds) {
      if (id !== "" && unique.indexOf(id) < 0) unique.push(id);
    }
    let ok = 0;
    let ng = 0;
    let style = ctx.settings.messageStyle;
    for (let i = 0; i < unique.length; i += LIMITS.multicastRecipients) {
      const chunk = unique.slice(i, i + LIMITS.multicastRecipients);
      try {
        ctx.line.multicast(chunk, renderViews(views, [], { style, themeColor: ctx.settings.themeColor }));
        ok += chunk.length;
        continue;
      } catch (err) {
        const canFallback = err instanceof LineApiError && err.status === 400 && style === "flex";
        ctx.log(canFallback ? "WARN" : "ERROR", "line", "", "一斉送信に失敗しました: " + describeError(err));
        if (!canFallback) {
          ng += chunk.length;
          continue;
        }
      }
      style = "text";
      try {
        ctx.line.multicast(chunk, renderViews(views, [], { style, themeColor: ctx.settings.themeColor }));
        ok += chunk.length;
      } catch (err) {
        ng += chunk.length;
        ctx.log("ERROR", "line", "", "テキスト表示での一斉送信にも失敗しました: " + describeError(err));
      }
    }
    return { ok, ng };
  }
  function broadcast(ctx, eventId, kind) {
    const e = ctx.store.eventById(eventId);
    if (!e || !isListed(e)) return { targets: 0, ok: 0, ng: 0 };
    const targets = broadcastTargets(ctx, e, kind);
    if (targets.length === 0) return { targets: 0, ok: 0, ng: 0 };
    const card = buildEventCard(ctx, e, {
      headingKey: kind === "announce" ? "event.heading.announce" : "event.heading.remind",
      member: null
    });
    const sent = sendToMany(ctx, targets.map((m) => m.lineUserId), [{ kind: "card", card }]);
    if (kind === "announce" && sent.ok > 0) {
      ctx.store.transaction(() => {
        const fresh = ctx.store.eventById(eventId);
        if (!fresh) return;
        fresh.announcedAt = ctx.stamp();
        addSentMark(fresh, announceMark(fresh));
        ctx.store.events.save(fresh);
      });
    }
    ctx.log(
      sent.ng > 0 ? "WARN" : "INFO",
      kind,
      e.id,
      (kind === "announce" ? "案内" : "リマインド") + "を送信: 成功 " + sent.ok + "名 / 失敗 " + sent.ng + "名"
    );
    return { targets: targets.length, ok: sent.ok, ng: sent.ng };
  }
  function executeBroadcast(ctx, replyToken, kind, eventId, issuedAt) {
    const { msg } = ctx;
    const issued = Number(issuedAt);
    const nowMinutes = Math.floor(ctx.startedMs / 6e4);
    if (!isFinite(issued) || issued > nowMinutes || nowMinutes - issued > CONFIRM_VALID_MINUTES) {
      ctx.reply(replyToken, [textView(msg.t("admin.send.expired"))], ctx.adminMenu());
      return;
    }
    const e = pickEvent(ctx, eventId);
    if (!e || answerWindow(ctx, e) !== "open") {
      ctx.reply(replyToken, [textView(msg.t("answer.closed"))], ctx.adminMenu());
      return;
    }
    if (!markOnce(ctx.ports.cache, "bc:" + kind + ":" + e.id + ":" + issuedAt, CONFIRM_VALID_MINUTES * 60)) {
      ctx.reply(replyToken, [textView(msg.t("admin.send.duplicate"))], ctx.adminMenu());
      return;
    }
    try {
      ensureEventForm(ctx, e.id);
    } catch (err) {
      ctx.log("ERROR", "form", e.id, "フォームの用意に失敗しました: " + describeError(err));
    }
    const result = broadcast(ctx, e.id, kind);
    let text;
    if (result.targets === 0) text = msg.t(kind === "remind" ? "admin.remind.none" : "admin.send.noTarget");
    else if (result.ok === 0) text = msg.t("admin.send.failed");
    else if (result.ng > 0) text = msg.t("admin.send.partial", { ok: result.ok, ng: result.ng });
    else text = msg.t(kind === "announce" ? "admin.announce.done" : "admin.remind.done", { count: result.ok });
    ctx.reply(replyToken, [textView(text)], ctx.adminMenu());
  }
  function newEventSession(step, base) {
    const prev = base && base.t === "newEvent" ? base : { title: "", date: "", time: "", place: "" };
    return { t: "newEvent", step, title: prev.title, date: prev.date, time: prev.time, place: prev.place };
  }
  function startCreateEvent(ctx, admin, replyToken) {
    ctx.sessions.set(admin.lineUserId, newEventSession("title"));
    ctx.reply(replyToken, [textView(ctx.msg.t("admin.create.askTitle"))], cancelAction(ctx));
  }
  function askWhen(ctx, replyToken, prefix) {
    const picker = {
      type: "datetimepicker",
      label: label(ctx.msg.t("button.pickDateTime")),
      data: "a=evwhen",
      mode: "datetime",
      min: ctx.nowMinute()
    };
    const text = (prefix === "" ? "" : prefix + "\n") + ctx.msg.t("admin.create.askWhen");
    const menu = [picker];
    ctx.reply(replyToken, [textView(text)], menu.concat(cancelAction(ctx)));
  }
  function confirmCard(ctx, session) {
    const { msg } = ctx;
    return {
      tag: ctx.settings.communityName,
      heading: msg.t("admin.create.confirmHeading"),
      title: session.title,
      rows: [
        { label: msg.t("label.when"), value: formatEventWhen(session.date, session.time, "", ctx.today) },
        { label: msg.t("label.place"), value: session.place === "" ? msg.t("word.none") : session.place }
      ],
      notes: [],
      buttons: [
        { style: "primary", action: postbackAction(msg.t("button.register"), { a: "evok" }, msg.t("button.register")) },
        { style: "secondary", action: postbackAction(msg.t("button.cancel"), { a: "cancel" }, msg.t("button.cancel")) }
      ]
    };
  }
  function acceptWhen(ctx, admin, replyToken, session, date, time) {
    const when = date + "T" + (time === "" ? "23:59" : time);
    if (when < ctx.nowMinute()) {
      askWhen(ctx, replyToken, ctx.msg.t("admin.create.whenPast"));
      return;
    }
    const next = newEventSession("place", session);
    if (next.t === "newEvent") {
      next.date = date;
      next.time = time;
    }
    ctx.sessions.set(admin.lineUserId, next);
    const menu = [postbackAction(ctx.msg.t("button.skip"), { a: "evskip" }, ctx.msg.t("button.skip"))];
    ctx.reply(replyToken, [textView(ctx.msg.t("admin.create.askPlace"))], menu.concat(cancelAction(ctx)));
  }
  function onCreateEventText(ctx, admin, replyToken, session, text) {
    var _a;
    if (session.t !== "newEvent") return;
    const { msg } = ctx;
    if (session.step === "title") {
      const title = cleanSingleLine(text, TITLE_MAX + 1);
      if (title === "" || title.length > TITLE_MAX) {
        ctx.reply(replyToken, [textView(msg.t("admin.create.titleInvalid", { max: TITLE_MAX }))], cancelAction(ctx));
        return;
      }
      const next = newEventSession("when", session);
      if (next.t === "newEvent") next.title = title;
      ctx.sessions.set(admin.lineUserId, next);
      askWhen(ctx, replyToken, "");
      return;
    }
    if (session.step === "when") {
      const parsed = (_a = splitDateTime(text)) != null ? _a : splitMonthDayTime(text, ctx.today);
      if (!parsed) {
        askWhen(ctx, replyToken, msg.t("admin.create.whenInvalid"));
        return;
      }
      acceptWhen(ctx, admin, replyToken, session, parsed.date, parsed.time);
      return;
    }
    if (session.step === "place") {
      const normalized = normalizeCommand(text);
      const skip = ["なし", "無し", "スキップ", "skip", "-", "未定"].indexOf(normalized) >= 0;
      setPlaceAndConfirm(ctx, admin, replyToken, session, skip ? "" : cleanSingleLine(text, PLACE_MAX));
      return;
    }
    ctx.reply(replyToken, [{ kind: "card", card: confirmCard(ctx, session) }], cancelAction(ctx));
  }
  function setPlaceAndConfirm(ctx, admin, replyToken, session, place) {
    const next = newEventSession("confirm", session);
    if (next.t !== "newEvent") return;
    next.place = place;
    ctx.sessions.set(admin.lineUserId, next);
    ctx.reply(replyToken, [{ kind: "card", card: confirmCard(ctx, next) }], cancelAction(ctx));
  }
  function onCreateEventDatetime(ctx, admin, replyToken, datetime) {
    const session = ctx.sessions.get(admin.lineUserId);
    if (!session || session.t !== "newEvent" || session.step !== "when") {
      ctx.reply(replyToken, [textView(ctx.msg.t("admin.send.expired"))], ctx.adminMenu());
      return;
    }
    const parsed = splitDateTime(datetime);
    if (!parsed) {
      askWhen(ctx, replyToken, ctx.msg.t("admin.create.whenInvalid"));
      return;
    }
    acceptWhen(ctx, admin, replyToken, session, parsed.date, parsed.time);
  }
  function onCreateEventSkipPlace(ctx, admin, replyToken) {
    const session = ctx.sessions.get(admin.lineUserId);
    if (!session || session.t !== "newEvent" || session.step !== "place") {
      ctx.reply(replyToken, [textView(ctx.msg.t("admin.send.expired"))], ctx.adminMenu());
      return;
    }
    setPlaceAndConfirm(ctx, admin, replyToken, session, "");
  }
  function finishCreateEvent(ctx, admin, replyToken) {
    const { msg, store } = ctx;
    const session = ctx.sessions.get(admin.lineUserId);
    if (!session || session.t !== "newEvent" || session.step !== "confirm" || session.title === "" || session.date === "") {
      ctx.reply(replyToken, [textView(msg.t("admin.send.expired"))], ctx.adminMenu());
      return;
    }
    ctx.sessions.clear(admin.lineUserId);
    const created = store.transaction(() => {
      const stamp = ctx.stamp();
      return store.events.insert({
        id: store.nextEventId(),
        title: session.title,
        date: session.date,
        startTime: session.time,
        endTime: "",
        place: session.place,
        detail: "",
        capacity: null,
        deadline: "",
        status: "published",
        formId: "",
        formUrl: "",
        formEditUrl: "",
        formPrefill: "",
        announcedAt: "",
        sentMarks: "",
        formPulledAt: "",
        formClosed: false,
        createdAt: stamp,
        updatedAt: stamp,
        problems: []
      });
    });
    ctx.log("INFO", "event", admin.id, "イベントを登録: " + created.id + " " + created.date + " " + created.title);
    const card = buildEventCard(ctx, created, { headingKey: "event.heading.upcoming", member: admin });
    ctx.reply(replyToken, [textView(msg.t("admin.create.done")), { kind: "card", card }], ctx.adminMenu());
    try {
      ensureEventForm(ctx, created.id);
    } catch (err) {
      ctx.log("ERROR", "form", created.id, "フォームの用意に失敗しました: " + describeError(err));
    }
  }
  function showMembers(ctx, replyToken) {
    var _a, _b;
    const { msg } = ctx;
    const all = ctx.store.members.all();
    const active = all.filter((m) => m.status === "active");
    const pending = all.filter((m) => m.status === "pending");
    const lines = [
      msg.t("admin.members.heading", { active: active.length, pending: pending.length, inactive: all.length - active.length - pending.length }),
      ""
    ];
    let length = (_b = (_a = lines[0]) == null ? void 0 : _a.length) != null ? _b : 0;
    let shown = 0;
    for (const m of active) {
      const line = msg.t("admin.members.line", {
        name: m.name,
        role: m.role === "admin" ? msg.t("admin.members.roleAdmin") : "",
        referrer: m.referrerName || msg.t("word.none")
      });
      if (length + line.length + 1 > 4500) break;
      lines.push(line);
      length += line.length + 1;
      shown += 1;
    }
    if (shown < active.length) lines.push("… ほか" + (active.length - shown) + "名");
    ctx.reply(replyToken, [textView(lines.join("\n"))], ctx.adminMenu());
  }
  function showPending(ctx, replyToken) {
    const { msg } = ctx;
    const pending = ctx.store.members.all().filter((m) => m.status === "pending");
    if (pending.length === 0) {
      ctx.reply(replyToken, [textView(msg.t("admin.pending.none"))], ctx.adminMenu());
      return;
    }
    const cards = pending.slice(0, 5).map((m) => {
      const approve = postbackAction(msg.t("button.approve"), { a: "apv", m: m.id }, msg.t("button.approve") + ": " + m.name);
      return {
        tag: msg.t("admin.pending.heading", { count: pending.length }),
        heading: "",
        title: m.name,
        rows: [
          { label: msg.t("label.referrer"), value: m.referrerName || msg.t("word.none") },
          { label: msg.t("label.joinedAt"), value: m.joinedAt }
        ],
        notes: [],
        buttons: [
          { style: "primary", action: approve },
          { style: "secondary", action: postbackAction(msg.t("button.reject"), { a: "rej", m: m.id }, msg.t("button.reject") + ": " + m.name) }
        ],
        compact: [
          postbackAction(msg.t("button.approve") + ": " + m.name, { a: "apv", m: m.id }, msg.t("button.approve") + ": " + m.name),
          postbackAction(msg.t("button.reject") + ": " + m.name, { a: "rej", m: m.id }, msg.t("button.reject") + ": " + m.name)
        ]
      };
    });
    const view = cards.length === 1 ? { kind: "card", card: cards[0] } : { kind: "carousel", cards };
    ctx.reply(replyToken, [view], ctx.adminMenu());
  }
  function decidePending(ctx, replyToken, memberId, approve) {
    const { msg, store } = ctx;
    const decided = store.transaction(() => {
      const m = store.memberById(memberId);
      if (!m || m.status !== "pending") return null;
      m.status = approve ? "active" : "suspended";
      m.updatedAt = ctx.stamp();
      store.members.save(m);
      return m;
    });
    if (!decided) {
      ctx.reply(replyToken, [textView(msg.t("admin.approve.already"))], ctx.adminMenu());
      return;
    }
    ctx.log("INFO", "register", decided.id, decided.name + " を" + (approve ? "承認" : "見送り"));
    ctx.reply(replyToken, [textView(msg.t(approve ? "admin.approve.done" : "admin.reject.done", { name: decided.name }))], ctx.adminMenu());
    if (approve) {
      ctx.push(decided.lineUserId, [textView(msg.t("register.approved", { name: decided.name }))], ctx.memberMenu(decided));
    }
  }

  // src/core/usecases/invite.ts
  var SYSTEM_ISSUER = "SYSTEM";
  var CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  var CODE_LENGTH = 8;
  function generateInviteCode(ctx, isTaken) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const hex = ctx.ports.random.hex(CODE_LENGTH);
      let code = "";
      for (let i = 0; i < CODE_LENGTH; i++) {
        code += CODE_ALPHABET.charAt(parseInt(hex.slice(i * 2, i * 2 + 2), 16) % 32);
      }
      if (!isTaken(code)) return code;
    }
    throw new Error("紹介コードを生成できませんでした。");
  }
  function checkInvite(ctx, invite) {
    if (invite === null) return "notFound";
    if (invite.status !== "active") return "revoked";
    if (invite.expiresAt !== "" && ctx.nowMinute() > invite.expiresAt) return "expired";
    if (invite.maxUses > 0 && invite.usedCount >= invite.maxUses) return "usedUp";
    if (invite.issuerId !== SYSTEM_ISSUER && invite.issuerId !== "") {
      const issuer = ctx.store.memberById(invite.issuerId);
      if (!issuer || issuer.status !== "active" && issuer.status !== "blocked") return "revoked";
    }
    return "ok";
  }
  function createInvite(ctx, input) {
    const code = generateInviteCode(ctx, (c) => ctx.store.inviteByCode(c) !== null);
    return ctx.store.invites.insert({
      code,
      issuerId: input.issuer ? input.issuer.id : SYSTEM_ISSUER,
      issuerName: input.issuer ? input.issuer.name : "システム",
      grantsRole: input.grantsRole,
      maxUses: input.maxUses,
      usedCount: 0,
      expiresAt: input.expireDays > 0 ? addDays(ctx.today, input.expireDays) + "T23:59" : "",
      status: "active",
      createdAt: ctx.stamp(),
      note: input.note
    });
  }
  function issueAdminInvite(ctx) {
    return ctx.store.transaction(
      () => createInvite(ctx, { issuer: null, grantsRole: "admin", maxUses: 1, expireDays: 7, note: "管理者登録用" })
    );
  }
  function addFriendUrl(ctx) {
    const id = ctx.settings.botBasicId;
    return id === "" ? "" : "https://line.me/R/ti/p/" + encodeURIComponent(id);
  }
  function expiresText(ctx, invite) {
    return invite.expiresAt === "" ? ctx.msg.t("word.noExpiry") : formatDateTimeJa(invite.expiresAt, ctx.today);
  }
  function inviteShareText(ctx, invite) {
    const url = addFriendUrl(ctx);
    const vars = { code: formatInviteCode(invite.code), expires: expiresText(ctx, invite), url };
    return ctx.msg.t(url === "" ? "invite.shareTextNoUrl" : "invite.shareText", vars);
  }
  function showInvite(ctx, member, replyToken, forceNew) {
    const { settings, msg, store } = ctx;
    if (!settings.memberCanInvite && member.role !== "admin") {
      ctx.reply(replyToken, [textView(msg.t("invite.notAllowed"))], ctx.memberMenu(member));
      return;
    }
    const outcome = store.transaction(() => {
      const mine = store.invites.all().filter((i) => i.issuerId === member.id && checkInvite(ctx, i) === "ok");
      const latest = mine[mine.length - 1];
      if (latest && !forceNew) return { kind: "current", invite: latest };
      if (latest && settings.inviteMaxActive > 0 && mine.length >= settings.inviteMaxActive) {
        return { kind: "limit", invite: latest };
      }
      const invite2 = createInvite(ctx, {
        issuer: member,
        grantsRole: "member",
        maxUses: settings.inviteMaxUses,
        expireDays: settings.inviteExpireDays,
        note: ""
      });
      return { kind: "issued", invite: invite2 };
    });
    const invite = outcome.invite;
    const shareText = inviteShareText(ctx, invite);
    const card = {
      tag: settings.communityName,
      heading: msg.t(outcome.kind === "issued" ? "invite.heading.issued" : "invite.heading.current"),
      title: formatInviteCode(invite.code),
      rows: [
        { label: msg.t("label.expires"), value: expiresText(ctx, invite) },
        {
          label: msg.t("label.usesLeft"),
          value: invite.maxUses === 0 ? msg.t("word.unlimited") : msg.t("invite.usesLeft", { count: invite.maxUses - invite.usedCount })
        }
      ],
      notes: [msg.t("invite.note")],
      buttons: [
        {
          style: "primary",
          omitUrlInText: true,
          action: uriAction(msg.t("button.share"), "https://line.me/R/share?text=" + encodeURIComponent(shareText))
        },
        { style: "link", action: postbackAction(msg.t("button.newCode"), { a: "invnew" }, msg.t("button.newCode")) }
      ]
    };
    const views = [];
    if (outcome.kind === "limit") views.push(textView(msg.t("invite.limit", { max: settings.inviteMaxActive })));
    views.push({ kind: "card", card });
    views.push(textView(shareText));
    ctx.reply(replyToken, views, ctx.memberMenu(member));
    if (outcome.kind === "issued") ctx.log("INFO", "invite", member.id, "紹介コードを発行: " + invite.code);
  }

  // src/core/usecases/registration.ts
  var NAME_MAX = 30;
  var MAX_CODE_FAILURES = 5;
  var LOCK_MINUTES = 30;
  function limiter(ctx) {
    return new AttemptLimiter(ctx.ports.cache, "fail:", MAX_CODE_FAILURES, LOCK_MINUTES * 60);
  }
  function replyByStatus(ctx, member, replyToken) {
    const { msg } = ctx;
    if (member.status === "pending") ctx.reply(replyToken, [textView(msg.t("register.stillPending"))], []);
    else if (member.status === "suspended") ctx.reply(replyToken, [textView(msg.t("member.suspended"))], []);
    else ctx.reply(replyToken, [textView(msg.t("welcome.back", { name: member.name }))], ctx.memberMenu(member));
  }
  function reactivate(ctx, lineUserId) {
    return ctx.store.transaction(() => {
      const m = ctx.store.memberByLineUserId(lineUserId);
      if (m && m.status === "blocked") {
        m.status = "active";
        m.updatedAt = ctx.stamp();
        ctx.store.members.save(m);
      }
      return m;
    });
  }
  function onFollow(ctx, lineUserId, replyToken) {
    let member = ctx.store.memberByLineUserId(lineUserId);
    if (member && member.status === "blocked") member = reactivate(ctx, lineUserId);
    if (member) {
      replyByStatus(ctx, member, replyToken);
      return;
    }
    if (ctx.settings.registrationMode === "invite") {
      ctx.reply(replyToken, [textView(ctx.msg.t("welcome.invite"))], []);
      return;
    }
    if (ctx.settings.askName) {
      ctx.sessions.set(lineUserId, { t: "name", code: "" });
      ctx.reply(replyToken, [textView(ctx.msg.t("welcome.open")), textView(ctx.msg.t("register.askNameOpen"))], []);
      return;
    }
    completeRegistration(ctx, lineUserId, replyToken, "", "");
  }
  function onUnfollow(ctx, lineUserId) {
    ctx.sessions.clear(lineUserId);
    const member = ctx.store.memberByLineUserId(lineUserId);
    if (!member || member.status !== "active") return;
    ctx.store.transaction(() => {
      const m = ctx.store.memberByLineUserId(lineUserId);
      if (m && m.status === "active") {
        m.status = "blocked";
        m.updatedAt = ctx.stamp();
        ctx.store.members.save(m);
      }
    });
  }
  function looksLikeInviteCode(text) {
    const code = normalizeInviteCode(text);
    if (code.length < 4 || code.length > 20) return false;
    const halfWidth = toHalfWidth(text).replace(/[\u2010-\u2015\u2212\u30fc\uff70]/g, "-").trim();
    return /^[A-Za-z0-9\s-]+$/.test(halfWidth);
  }
  function referrerOf(ctx, invite) {
    if (!invite || invite.issuerId === SYSTEM_ISSUER || invite.issuerId === "") return null;
    return ctx.store.memberById(invite.issuerId);
  }
  function askName(ctx, lineUserId, replyToken, code) {
    ctx.sessions.set(lineUserId, { t: "name", code });
    if (code === "") {
      ctx.reply(replyToken, [textView(ctx.msg.t("register.askNameOpen"))], []);
      return;
    }
    const referrer = referrerOf(ctx, ctx.store.inviteByCode(code));
    const referrerText = referrer ? ctx.msg.t("register.referrer", { name: referrer.name }) : "";
    ctx.reply(replyToken, [textView(ctx.msg.t("register.askName", { referrer: referrerText }))], []);
  }
  function codeProblemText(ctx, check) {
    if (check === "expired") return ctx.msg.t("register.codeExpired");
    if (check === "usedUp") return ctx.msg.t("register.codeUsedUp");
    return ctx.msg.t("register.codeInvalid");
  }
  function onNonMemberMessage(ctx, lineUserId, replyToken, text) {
    const { settings, msg } = ctx;
    const session = ctx.sessions.get(lineUserId);
    const prompt = () => textView(settings.registrationMode === "invite" ? msg.t("register.askCode") : msg.t("register.askNameOpen"));
    if (session && session.t === "name") {
      if (text === null) {
        ctx.reply(replyToken, [textView(msg.t("textOnly"))], []);
        return;
      }
      if (settings.keywords.cancel.indexOf(normalizeCommand(text)) >= 0) {
        ctx.sessions.clear(lineUserId);
        ctx.reply(replyToken, [textView(msg.t("cancelled")), prompt()], []);
        return;
      }
      if (looksLikeInviteCode(text)) {
        const again = normalizeInviteCode(text);
        if (again === session.code || ctx.store.inviteByCode(again) !== null) {
          askName(ctx, lineUserId, replyToken, session.code);
          return;
        }
      }
      const name = cleanSingleLine(text, NAME_MAX + 1);
      if (name === "" || name.length > NAME_MAX) {
        ctx.reply(replyToken, [textView(msg.t("register.nameInvalid", { max: NAME_MAX }))], []);
        return;
      }
      completeRegistration(ctx, lineUserId, replyToken, session.code, name);
      return;
    }
    if (text !== null) {
      const code = normalizeInviteCode(text);
      if (looksLikeInviteCode(text)) {
        const attempts = limiter(ctx);
        if (attempts.isLocked(lineUserId)) {
          ctx.reply(replyToken, [textView(msg.t("register.locked", { minutes: LOCK_MINUTES }))], []);
          return;
        }
        const check = checkInvite(ctx, ctx.store.inviteByCode(code));
        if (check === "ok") {
          attempts.reset(lineUserId);
          if (settings.askName) askName(ctx, lineUserId, replyToken, code);
          else completeRegistration(ctx, lineUserId, replyToken, code, "");
          return;
        }
        if (settings.registrationMode === "invite") {
          if (check === "notFound" || check === "revoked") attempts.fail(lineUserId);
          ctx.reply(replyToken, [textView(codeProblemText(ctx, check))], []);
          return;
        }
      }
    }
    if (settings.registrationMode === "open") {
      if (settings.askName) askName(ctx, lineUserId, replyToken, "");
      else completeRegistration(ctx, lineUserId, replyToken, "", "");
      return;
    }
    ctx.reply(replyToken, [prompt()], []);
  }
  function completeRegistration(ctx, lineUserId, replyToken, code, name) {
    const { settings, msg, store } = ctx;
    let displayName = "";
    try {
      const profile = ctx.line.getProfile(lineUserId);
      if (profile) displayName = cleanSingleLine(profile.displayName, 40);
    } catch (err) {
      ctx.log("WARN", "register", lineUserId, "プロフィールを取得できませんでした: " + describeError(err));
    }
    const finalName = name !== "" ? name : truncate(displayName, NAME_MAX, "");
    if (finalName === "") {
      askName(ctx, lineUserId, replyToken, code);
      return;
    }
    const outcome = store.transaction(() => {
      const existing = store.memberByLineUserId(lineUserId);
      if (existing) return { kind: "exists", member: existing };
      let invite = null;
      if (code !== "") {
        invite = store.inviteByCode(code);
        const check = checkInvite(ctx, invite);
        if (check !== "ok") return { kind: "invalid", check };
      } else if (settings.registrationMode === "invite") {
        return { kind: "invalid", check: "notFound" };
      }
      const referrer = referrerOf(ctx, invite);
      const role = invite ? invite.grantsRole : "member";
      const stamp = ctx.stamp();
      const member2 = store.members.insert({
        id: store.nextMemberId(),
        name: finalName,
        // 管理者登録コードで登録した人は、承認制でもすぐに有効にする
        status: settings.requireApproval && role !== "admin" ? "pending" : "active",
        role,
        referrerId: referrer ? referrer.id : "",
        referrerName: referrer ? referrer.name : "",
        inviteCode: code,
        lineUserId,
        lineDisplayName: displayName,
        joinedAt: stamp,
        updatedAt: stamp,
        note: ""
      });
      if (invite) {
        invite.usedCount += 1;
        store.invites.save(invite);
      }
      return { kind: "ok", member: member2 };
    });
    ctx.sessions.clear(lineUserId);
    if (outcome.kind === "exists") {
      replyByStatus(ctx, outcome.member, replyToken);
      return;
    }
    if (outcome.kind === "invalid") {
      ctx.reply(replyToken, [textView(codeProblemText(ctx, outcome.check))], []);
      return;
    }
    const member = outcome.member;
    ctx.log("INFO", "register", member.id, member.name + "（紹介者: " + (member.referrerName || "なし") + "）");
    if (member.status === "pending") {
      ctx.reply(replyToken, [textView(msg.t("register.pending", { name: member.name }))], []);
    } else {
      const views = [textView(msg.t("register.done", { name: member.name }))];
      const next = upcomingEvents(ctx)[0];
      if (next) views.push({ kind: "card", card: buildEventCard(ctx, next, { headingKey: "event.heading.next", member }) });
      ctx.reply(replyToken, views, ctx.memberMenu(member));
    }
    notifyAdminsOfJoin(ctx, member);
  }
  function notifyAdminsOfJoin(ctx, member) {
    const pending = member.status === "pending";
    if (!pending && !ctx.settings.notifyAdminsOnJoin) return;
    const admins = ctx.store.admins().filter((a) => a.id !== member.id);
    if (admins.length === 0) return;
    const text = ctx.msg.t(pending ? "admin.notifyJoinPending" : "admin.notifyJoin", {
      name: member.name,
      referrer: member.referrerName || ctx.msg.t("word.none")
    });
    const action = pending ? ctx.commandAction("adminPending", "menu.adminPending") : null;
    try {
      ctx.line.multicast(
        admins.map((a) => a.lineUserId),
        ctx.render([textView(text)], action ? [action] : [])
      );
    } catch (err) {
      ctx.log("WARN", "register", member.id, "管理者への通知に失敗しました: " + describeError(err));
    }
  }

  // src/core/usecases/scheduler.ts
  function emptyReport() {
    return {
      skipped: true,
      full: false,
      idsAssigned: 0,
      formsCreated: 0,
      synced: 0,
      syncFailed: 0,
      syncRemaining: 0,
      pulled: 0,
      announced: [],
      reminded: []
    };
  }
  var MAX_ELAPSED_MS = 4 * 60 * 1e3;
  var QUIET_HOUR = 21;
  function inSendHours(ctx) {
    const hour = Number(ctx.now.slice(11, 13));
    return hour >= ctx.settings.autoSendHour && hour < QUIET_HOUR;
  }
  function claim(ctx, eventId, kind, days) {
    return ctx.store.transaction(() => {
      const e = ctx.store.eventById(eventId);
      if (!e) return false;
      const mark = kind === "announce" ? announceMark(e) : remindMark(e, days);
      if (hasSentMark(e, mark)) return false;
      if (kind === "remind" && e.announcedAt.slice(0, 10) === ctx.today) return false;
      addSentMark(e, mark);
      if (kind === "announce") e.announcedAt = ctx.stamp();
      ctx.store.events.save(e);
      return true;
    });
  }
  function autoSend(ctx, report) {
    const { settings } = ctx;
    if (settings.autoAnnounceDaysBefore === null && settings.autoRemindDaysBefore.length === 0) return;
    if (!inSendHours(ctx)) return;
    const events = upcomingEvents(ctx).filter((e) => answerWindow(ctx, e) === "open");
    for (const e of events) {
      if (ctx.elapsedMs() > MAX_ELAPSED_MS) return;
      const daysUntil = diffDays(ctx.today, e.date);
      if (settings.autoAnnounceDaysBefore !== null && !hasSentMark(e, announceMark(e)) && daysUntil >= 0 && daysUntil <= settings.autoAnnounceDaysBefore) {
        if (claim(ctx, e.id, "announce", 0)) {
          const result = broadcast(ctx, e.id, "announce");
          report.announced.push(e.id + ":" + result.ok + "/" + result.targets);
        }
        continue;
      }
      if (settings.autoRemindDaysBefore.indexOf(daysUntil) >= 0 && !hasSentMark(e, remindMark(e, daysUntil))) {
        if (claim(ctx, e.id, "remind", daysUntil)) {
          pullFormResponses(ctx, e.id);
          if (broadcastTargets(ctx, e, "remind").length === 0) {
            report.reminded.push(e.id + ":0/0");
          } else {
            const result = broadcast(ctx, e.id, "remind");
            report.reminded.push(e.id + ":" + result.ok + "/" + result.targets);
          }
        }
      }
    }
  }
  function runScheduler(ctx, full) {
    const report = emptyReport();
    report.skipped = false;
    report.full = full;
    const step = (name, fn) => {
      if (ctx.elapsedMs() > MAX_ELAPSED_MS) return;
      try {
        fn();
      } catch (err) {
        ctx.log("ERROR", "scheduler", "", name + "に失敗しました: " + describeError(err));
      }
    };
    step("イベントIDの採番", () => {
      report.idsAssigned = ensureEventIds(ctx);
    });
    step("フォームの用意", () => {
      report.formsCreated = ensureUpcomingForms(ctx, 5);
    });
    step("フォームへの送信", () => {
      const flushed = flushPending(ctx, MAX_ELAPSED_MS);
      report.synced = flushed.synced;
      report.syncFailed = flushed.failed;
      report.syncRemaining = flushed.remaining;
    });
    if (full) {
      step("フォーム回答の取り込み", () => {
        if (ctx.settings.formMode !== "prefill_link") return;
        for (const e of upcomingEvents(ctx).slice(0, 5)) report.pulled += pullFormResponses(ctx, e.id);
      });
      step("フォームの受付状態の更新", () => {
        maintainFormAcceptance(ctx);
      });
      step("自動送信", () => {
        autoSend(ctx, report);
      });
    }
    if (full) {
      for (const warning of ctx.settingsWarnings) ctx.log("WARN", "settings", "", warning);
      const problems = [];
      for (const e of ctx.store.events.all()) {
        for (const p of e.problems) problems.push("「" + (e.title || "(タイトルなし)") + "」: " + p);
      }
      const fingerprint = ctx.ports.crypto.hmacSha256Hex("event-problems", problems.join("|")).slice(0, 16);
      if (problems.length > 0 && markOnce(ctx.ports.cache, "evprob:" + fingerprint, 21600)) {
        for (const p of problems) ctx.log("WARN", "event", "", p);
      }
    }
    return report;
  }

  // src/core/app.ts
  var FULL_RUN_INTERVAL_MS = 55 * 60 * 1e3;
  var SCHEDULER_BUSY_SECONDS = 300;
  var DEDUPE_TTL_SECONDS = 30 * 60;
  var MEMBER_COMMANDS = ["next", "status", "list", "invite", "help", "rename", "cancel"];
  var ADMIN_COMMANDS = ["admin", "adminSummary", "adminAnnounce", "adminRemind", "adminCreate", "adminMembers", "adminPending"];
  function matchCommand(settings, normalized, isAdmin, exactOnly) {
    const candidates = isAdmin ? ADMIN_COMMANDS.concat(MEMBER_COMMANDS) : MEMBER_COMMANDS;
    let best = null;
    let bestLength = 0;
    for (const id of candidates) {
      for (const keyword of settings.keywords[id]) {
        const hit = exactOnly ? normalized === keyword : normalized.indexOf(keyword) >= 0;
        if (hit && keyword.length > bestLength) {
          best = id;
          bestLength = keyword.length;
        }
      }
    }
    return best;
  }
  var App = class {
    constructor(ports) {
      __publicField(this, "ports", ports);
    }
    /** 管理者の操作（メニュー）から使う文脈を作る。 */
    context() {
      return new Context(this.ports);
    }
    // ------------------------------------------------------------------
    // Webhook
    // ------------------------------------------------------------------
    /** LINE から届いた Webhook の本文（JSON 文字列）を処理する。 */
    handleWebhook(bodyText) {
      let body;
      try {
        body = JSON.parse(bodyText);
      } catch (_err) {
        return { ok: false, events: 0, handled: 0, errors: 0, reason: "本文を JSON として解釈できません。" };
      }
      const events = body !== null && typeof body === "object" && Array.isArray(body.events) ? body.events : [];
      const report = { ok: true, events: events.length, handled: 0, errors: 0 };
      const targets = events.filter((ev) => this.isTarget(ev));
      if (targets.length === 0) return report;
      let ctx;
      try {
        ctx = new Context(this.ports);
      } catch (err) {
        this.writeRawLog("シートを読み込めないため Webhook を処理できません: " + describeError(err));
        return { ok: false, events: events.length, handled: 0, errors: targets.length, reason: describeError(err) };
      }
      for (const ev of targets) {
        try {
          this.dispatch(ctx, ev);
          report.handled += 1;
        } catch (err) {
          report.errors += 1;
          const userId = ev.source && ev.source.userId ? ev.source.userId : "";
          ctx.log("ERROR", "webhook", userId, ev.type + " の処理に失敗しました: " + describeError(err));
          const key = err instanceof LockTimeoutError ? "error.busy" : "error.generic";
          ctx.reply(ev.replyToken, [textView(ctx.msg.t(key))], []);
        }
      }
      return report;
    }
    /** このシステムが扱うイベントか（1 対 1 のトークで、まだ処理していないもの）。 */
    isTarget(ev) {
      if (ev === null || typeof ev !== "object") return false;
      if (ev.mode === "standby") return false;
      if (["follow", "unfollow", "message", "postback"].indexOf(ev.type) < 0) return false;
      if (!ev.source || ev.source.type !== "user" || typeof ev.source.userId !== "string" || ev.source.userId === "") return false;
      if (typeof ev.webhookEventId === "string" && ev.webhookEventId !== "") {
        if (!markOnce(this.ports.cache, "evt:" + ev.webhookEventId, DEDUPE_TTL_SECONDS)) return false;
      }
      return true;
    }
    dispatch(ctx, ev) {
      const userId = ev.source && ev.source.userId ? ev.source.userId : "";
      switch (ev.type) {
        case "follow":
          onFollow(ctx, userId, ev.replyToken);
          return;
        case "unfollow":
          onUnfollow(ctx, userId);
          return;
        case "message": {
          const message = ev.message;
          const text = message && message.type === "text" && typeof message.text === "string" ? message.text : null;
          this.onMessage(ctx, userId, ev.replyToken, text);
          return;
        }
        case "postback":
          this.onPostback(ctx, userId, ev.replyToken, ev);
          return;
      }
    }
    /** 利用できる状態のメンバーを返す。未登録・承認待ち・停止中なら、その旨を返信して null を返す。 */
    activeMember(ctx, userId, replyToken, text) {
      var _a;
      let member = ctx.store.memberByLineUserId(userId);
      if (!member) {
        onNonMemberMessage(ctx, userId, replyToken, text);
        return null;
      }
      if (member.status === "blocked") member = (_a = reactivate(ctx, userId)) != null ? _a : member;
      if (member.status !== "active") {
        replyByStatus(ctx, member, replyToken);
        return null;
      }
      return member;
    }
    fallback(ctx, member, replyToken) {
      if (!ctx.settings.replyUnknown) return;
      ctx.reply(replyToken, [textView(ctx.msg.t("fallback"))], ctx.memberMenu(member));
    }
    onMessage(ctx, userId, replyToken, text) {
      const member = this.activeMember(ctx, userId, replyToken, text);
      if (!member) return;
      const { settings, msg } = ctx;
      const session = ctx.sessions.get(userId);
      if (text === null) {
        if (session) ctx.reply(replyToken, [textView(msg.t("textOnly"))], cancelAction(ctx));
        else this.fallback(ctx, member, replyToken);
        return;
      }
      const normalized = normalizeCommand(text);
      const isAdmin = member.role === "admin";
      const exact = matchCommand(settings, normalized, isAdmin, true);
      if (exact === "cancel") {
        ctx.sessions.clear(userId);
        ctx.reply(replyToken, [textView(msg.t("cancelled"))], ctx.memberMenu(member));
        return;
      }
      if (session) {
        if (exact === null) {
          this.onSessionText(ctx, member, replyToken, session, text);
          return;
        }
        ctx.sessions.clear(userId);
      }
      ensureEventIds(ctx);
      const choice = settings.choices.filter((c) => normalizeCommand(c) === normalized)[0];
      if (choice !== void 0) {
        const next = upcomingEvents(ctx)[0];
        if (!next) ctx.reply(replyToken, [textView(msg.t("event.none"))], ctx.memberMenu(member));
        else answer(ctx, member, replyToken, next.id, choice);
        return;
      }
      let command = exact;
      if (command === null && settings.keywordMatch === "contains" && normalized.length <= 30) {
        command = matchCommand(settings, normalized, isAdmin, false);
      }
      if (command === null) {
        this.fallback(ctx, member, replyToken);
        return;
      }
      this.runCommand(ctx, member, replyToken, command);
    }
    onSessionText(ctx, member, replyToken, session, text) {
      switch (session.t) {
        case "comment":
          saveComment(ctx, member, replyToken, session.e, text);
          return;
        case "rename":
          this.saveRename(ctx, member, replyToken, text);
          return;
        case "newEvent":
          if (member.role === "admin") {
            onCreateEventText(ctx, member, replyToken, session, text);
            return;
          }
          break;
        case "name":
          break;
      }
      ctx.sessions.clear(member.lineUserId);
      this.fallback(ctx, member, replyToken);
    }
    runCommand(ctx, member, replyToken, command) {
      const { msg } = ctx;
      switch (command) {
        case "next":
          showNext(ctx, member, replyToken);
          return;
        case "status":
          showStatus(ctx, member, replyToken);
          return;
        case "list":
          showList(ctx, member, replyToken);
          return;
        case "invite":
          showInvite(ctx, member, replyToken, false);
          return;
        case "help":
          ctx.reply(replyToken, [textView(msg.t("help.member"))], ctx.memberMenu(member));
          return;
        case "rename":
          ctx.sessions.set(member.lineUserId, { t: "rename" });
          ctx.reply(replyToken, [textView(msg.t("rename.ask", { max: NAME_MAX }))], cancelAction(ctx));
          return;
        case "cancel":
          ctx.sessions.clear(member.lineUserId);
          ctx.reply(replyToken, [textView(msg.t("cancelled"))], ctx.memberMenu(member));
          return;
      }
      if (member.role !== "admin") {
        this.fallback(ctx, member, replyToken);
        return;
      }
      switch (command) {
        case "admin":
          showAdminMenu(ctx, replyToken);
          return;
        case "adminSummary":
          showSummary(ctx, replyToken, void 0);
          return;
        case "adminAnnounce":
          confirmBroadcast(ctx, replyToken, "announce", void 0);
          return;
        case "adminRemind":
          confirmBroadcast(ctx, replyToken, "remind", void 0);
          return;
        case "adminCreate":
          startCreateEvent(ctx, member, replyToken);
          return;
        case "adminMembers":
          showMembers(ctx, replyToken);
          return;
        case "adminPending":
          showPending(ctx, replyToken);
          return;
      }
    }
    saveRename(ctx, member, replyToken, text) {
      const name = cleanSingleLine(text, NAME_MAX + 1);
      if (name === "" || name.length > NAME_MAX) {
        ctx.reply(replyToken, [textView(ctx.msg.t("register.nameInvalid", { max: NAME_MAX }))], cancelAction(ctx));
        return;
      }
      const updated = ctx.store.transaction(() => {
        const m = ctx.store.memberByLineUserId(member.lineUserId);
        if (!m) return null;
        m.name = name;
        m.updatedAt = ctx.stamp();
        ctx.store.members.save(m);
        return m;
      });
      ctx.sessions.clear(member.lineUserId);
      ctx.reply(replyToken, [textView(ctx.msg.t("rename.done", { name }))], ctx.memberMenu(updated != null ? updated : member));
    }
    onPostback(ctx, userId, replyToken, ev) {
      var _a, _b, _c, _d, _e, _f;
      const member = this.activeMember(ctx, userId, replyToken, null);
      if (!member) return;
      const params = decodePostback(ev.postback ? ev.postback.data : "");
      const action = (_a = params.a) != null ? _a : "";
      const eventId = (_b = params.e) != null ? _b : "";
      ensureEventIds(ctx);
      switch (action) {
        case "ans":
          ctx.sessions.clear(userId);
          answer(ctx, member, replyToken, eventId, (_c = params.c) != null ? _c : "");
          return;
        case "show":
          showEvent(ctx, member, replyToken, eventId);
          return;
        case "cmt":
          startComment(ctx, member, replyToken, eventId);
          return;
        case "invnew":
          showInvite(ctx, member, replyToken, true);
          return;
        case "cancel":
          ctx.sessions.clear(userId);
          ctx.reply(replyToken, [textView(ctx.msg.t("cancelled"))], ctx.memberMenu(member));
          return;
      }
      if (member.role !== "admin") {
        this.fallback(ctx, member, replyToken);
        return;
      }
      const kind = action === "rem" || action === "remok" ? "remind" : "announce";
      switch (action) {
        case "sum":
          showSummary(ctx, replyToken, eventId);
          return;
        case "ann":
        case "rem":
          confirmBroadcast(ctx, replyToken, kind, eventId);
          return;
        case "annok":
        case "remok":
          executeBroadcast(ctx, replyToken, kind, eventId, (_d = params.t) != null ? _d : "");
          return;
        case "evwhen": {
          const picked = ev.postback && ev.postback.params ? ev.postback.params.datetime : void 0;
          onCreateEventDatetime(ctx, member, replyToken, picked != null ? picked : "");
          return;
        }
        case "evskip":
          onCreateEventSkipPlace(ctx, member, replyToken);
          return;
        case "evok":
          finishCreateEvent(ctx, member, replyToken);
          return;
        case "apv":
          decidePending(ctx, replyToken, (_e = params.m) != null ? _e : "", true);
          return;
        case "rej":
          decidePending(ctx, replyToken, (_f = params.m) != null ? _f : "", false);
          return;
      }
      this.fallback(ctx, member, replyToken);
    }
    writeRawLog(message) {
      try {
        const local = this.ports.clock.toLocal(this.ports.clock.nowMs(), "Asia/Tokyo");
        this.ports.logs.write({ level: "ERROR", kind: "webhook", who: "", message }, local.slice(0, 19).replace("T", " "));
      } catch (_err) {
      }
    }
    // ------------------------------------------------------------------
    // 定期実行
    // ------------------------------------------------------------------
    /**
     * 定期実行。やることが無いときはシートを開かずに終了する。
     * force が true のときは、時刻にかかわらず全体実行を行う（メニューからの手動実行用）。
     */
    runScheduler(force = false) {
      var _a;
      const cache = this.ports.cache;
      const nowMs = this.ports.clock.nowMs();
      const pending = cache.get(FLAG_FORM_SYNC) !== null;
      const last = Number((_a = cache.get(KEY_LAST_FULL_RUN)) != null ? _a : "0") || 0;
      const full = force || nowMs - last >= FULL_RUN_INTERVAL_MS;
      if (!pending && !full) return emptyReport();
      if (!force && !markOnce(cache, KEY_SCHEDULER_BUSY, SCHEDULER_BUSY_SECONDS)) return emptyReport();
      try {
        cache.remove(FLAG_FORM_SYNC);
        if (full) cache.put(KEY_LAST_FULL_RUN, String(nowMs), 21600);
        const ctx = new Context(this.ports);
        const report = runScheduler(ctx, full);
        if (report.syncRemaining > 0 || report.syncFailed > 0) requestFormSync(ctx);
        return report;
      } finally {
        if (!force) cache.remove(KEY_SCHEDULER_BUSY);
      }
    }
    // ------------------------------------------------------------------
    // 管理者の操作（スプレッドシートのメニューなど）
    // ------------------------------------------------------------------
    /** 設定とイベントの入力を点検する。 */
    diagnose() {
      const ctx = new Context(this.ports);
      ensureEventIds(ctx);
      const eventProblems = [];
      for (const e of ctx.store.events.all()) {
        for (const p of e.problems) eventProblems.push("「" + (e.title || "(タイトルなし)") + "」: " + p);
      }
      const pendingFormSync = ctx.store.attendance.all().filter((a) => a.formSync === "pending" || a.formSync === "error").length;
      return {
        settingsWarnings: ctx.settingsWarnings,
        eventProblems,
        activeMembers: ctx.store.activeMembers().length,
        admins: ctx.store.admins().length,
        upcoming: upcomingEvents(ctx).map((e) => e.id + " " + eventLabel(ctx, e)),
        pendingFormSync
      };
    }
    /** 管理者登録用の紹介コードを発行し、表示用の文字列（XXXX-XXXX）と一緒に返す。 */
    issueAdminInvite() {
      const invite = issueAdminInvite(new Context(this.ports));
      return { invite, display: formatInviteCode(invite.code) };
    }
    /**
     * 管理者がまだ 1 人もいないときに、管理者登録用のコードを返す（有効なものがあれば再利用し、無ければ発行する）。
     * 管理者がすでにいれば null。初期セットアップを何度実行しても、コードが増え続けないようにするためのもの。
     */
    adminInviteForSetup() {
      const ctx = new Context(this.ports);
      if (ctx.store.admins().length > 0) return null;
      const usable = ctx.store.invites.all().filter((i) => i.issuerId === SYSTEM_ISSUER && i.grantsRole === "admin" && checkInvite(ctx, i) === "ok");
      const latest = usable[usable.length - 1];
      return formatInviteCode((latest != null ? latest : issueAdminInvite(ctx)).code);
    }
    /** LINE のベーシック ID を「設定」シートに記録する（接続テストで取得した値）。 */
    saveBotBasicId(basicId) {
      const ctx = new Context(this.ports);
      ctx.store.transaction(() => ctx.store.writeSetting("LINE_BOT_BASIC_ID", basicId));
    }
    /** これから開催されるイベントのフォームを用意し、未送信の回答を送信する。 */
    prepareForms() {
      const ctx = new Context(this.ports);
      ensureEventIds(ctx);
      const formsCreated = ensureUpcomingForms(ctx, 10);
      const flushed = flushPending(ctx, 4 * 60 * 1e3);
      return { formsCreated, synced: flushed.synced, failed: flushed.failed };
    }
    /** 直近のイベントについて、案内またはリマインドの送信対象人数を調べる（送信はしない）。 */
    previewBroadcast(kind) {
      const ctx = new Context(this.ports);
      ensureEventIds(ctx);
      const next = upcomingEvents(ctx).filter((e) => answerWindow(ctx, e) === "open")[0];
      if (!next) return null;
      if (kind === "remind") pullFormResponses(ctx, next.id);
      return { eventId: next.id, label: eventLabel(ctx, next), targets: broadcastTargets(ctx, next, kind).length };
    }
    /** 案内またはリマインドを送信する。 */
    broadcast(eventId, kind) {
      const ctx = new Context(this.ports);
      try {
        ensureUpcomingForms(ctx, 5);
      } catch (err) {
        ctx.log("ERROR", "form", eventId, "フォームの用意に失敗しました: " + describeError(err));
      }
      if (kind === "remind") pullFormResponses(ctx, eventId);
      return broadcast(ctx, eventId, kind);
    }
  };

  // src/gas/forms.ts
  function sentinel(index) {
    return "LAKPH" + index + "X";
  }
  var FormAppGateway = class {
    constructor() {
      __publicField(this, "opened", {});
    }
    open(formId) {
      const cached = this.opened[formId];
      if (cached) return cached;
      const form = FormApp.openById(formId);
      this.opened[formId] = form;
      return form;
    }
    findItem(items, title) {
      for (const item of items) {
        if (item.getTitle() === title) return item;
      }
      return null;
    }
    choiceValues(item) {
      const type = item.getType();
      if (type === FormApp.ItemType.MULTIPLE_CHOICE) return item.asMultipleChoiceItem().getChoices().map((c) => c.getValue());
      if (type === FormApp.ItemType.LIST) return item.asListItem().getChoices().map((c) => c.getValue());
      return null;
    }
    setChoiceValues(item, values2) {
      const type = item.getType();
      if (type === FormApp.ItemType.MULTIPLE_CHOICE) item.asMultipleChoiceItem().setChoiceValues(values2);
      else if (type === FormApp.ItemType.LIST) item.asListItem().setChoiceValues(values2);
    }
    /** 設問の種類に合わせて回答を作る。対応していない種類の設問には回答できない。 */
    itemResponse(item, value) {
      const type = item.getType();
      if (type === FormApp.ItemType.TEXT) return item.asTextItem().createResponse(value);
      if (type === FormApp.ItemType.PARAGRAPH_TEXT) return item.asParagraphTextItem().createResponse(value);
      if (type === FormApp.ItemType.MULTIPLE_CHOICE) return item.asMultipleChoiceItem().createResponse(value);
      if (type === FormApp.ItemType.LIST) return item.asListItem().createResponse(value);
      throw new Error("設問「" + item.getTitle() + "」の種類には対応していません（記述式・段落・ラジオボタン・プルダウンのいずれかにしてください）。");
    }
    addItem(form, spec) {
      if (spec.type === "choice") {
        form.addMultipleChoiceItem().setTitle(spec.title).setChoiceValues(spec.choices && spec.choices.length > 0 ? spec.choices : ["-"]);
        return;
      }
      const item = spec.type === "paragraph" ? form.addParagraphTextItem() : form.addTextItem();
      item.setTitle(spec.title);
      if (spec.helpText !== void 0 && spec.helpText !== "") item.setHelpText(spec.helpText);
    }
    /**
     * 新しく作ったフォームを公開状態にする。
     * 公開の仕組みに対応したフォームでは、公開していないと回答者がアクセスできない。
     */
    publish(form) {
      try {
        if (form.supportsAdvancedResponderPermissions() && !form.isPublished()) form.setPublished(true);
      } catch (err) {
        console.warn("フォームの公開状態を確認できませんでした: " + String(err));
      }
    }
    /** 公開状態でフォームを作る。公開状態を指定する作り方に失敗したら、指定なしで作ってから公開する。 */
    createPublished(title) {
      try {
        return FormApp.create(title, true);
      } catch (err) {
        console.warn("公開状態を指定したフォームの作成に失敗したため、指定なしで作成します: " + String(err));
        return FormApp.create(title);
      }
    }
    optional(what, fn) {
      try {
        fn();
      } catch (err) {
        console.warn("フォームの設定（" + what + "）を変更できませんでした: " + String(err));
      }
    }
    ensureForm(spec, existingFormId) {
      var _a;
      let form;
      if (existingFormId !== "") {
        form = this.open(existingFormId);
      } else {
        form = this.createPublished(spec.title);
        this.opened[form.getId()] = form;
        const created = form;
        this.optional("説明", () => created.setDescription(spec.description));
        this.optional("確認メッセージ", () => created.setConfirmationMessage(spec.confirmationMessage));
        this.optional("メールアドレスの収集", () => created.setCollectEmail(false));
        this.optional("回答の編集", () => created.setAllowResponseEdits(false));
        this.optional("別の回答を送信のリンク", () => created.setShowLinkToRespondAgain(false));
        this.publish(form);
      }
      let items = form.getItems();
      let added = false;
      for (const itemSpec of spec.items) {
        const found = this.findItem(items, itemSpec.title);
        if (!found) {
          this.addItem(form, itemSpec);
          added = true;
          continue;
        }
        if (itemSpec.type === "choice") {
          const current = this.choiceValues(found);
          if (current !== null) {
            const missing = ((_a = itemSpec.choices) != null ? _a : []).filter((c) => current.indexOf(c) < 0);
            if (missing.length > 0) this.setChoiceValues(found, current.concat(missing));
          }
        }
      }
      if (added) items = form.getItems();
      return {
        formId: form.getId(),
        publishedUrl: form.getPublishedUrl(),
        editUrl: form.getEditUrl(),
        prefillTemplate: this.prefillTemplate(form, items, spec)
      };
    }
    /**
     * 事前入力 URL のテンプレートを作る。
     *
     * 各設問に目印の値を入れた回答から toPrefilledUrl() で URL を作り、
     * その URL の中の目印を {key} というプレースホルダーに置き換える。
     * 作れなかった場合は空文字を返す（呼び出し側がログに残す）。
     */
    prefillTemplate(form, items, spec) {
      try {
        const response = form.createResponse();
        const marks = [];
        spec.items.forEach((itemSpec, index) => {
          const item = this.findItem(items, itemSpec.title);
          if (!item) return;
          const choices = this.choiceValues(item);
          const value = choices === null ? sentinel(index) : choices[0];
          if (value === void 0) return;
          response.withItemResponse(this.itemResponse(item, value));
          marks.push({ value, key: itemSpec.key });
        });
        const url = response.toPrefilledUrl();
        const at = url.indexOf("?");
        if (at < 0) return "";
        const used = {};
        const params = url.slice(at + 1).split("&").map((pair) => {
          const eq = pair.indexOf("=");
          if (eq < 0 || pair.slice(0, eq).indexOf("entry.") !== 0) return pair;
          let decoded;
          try {
            decoded = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, " "));
          } catch (_err) {
            return pair;
          }
          for (const mark of marks) {
            if (mark.value === decoded && !used[mark.key]) {
              used[mark.key] = true;
              return pair.slice(0, eq) + "={" + mark.key + "}";
            }
          }
          return pair;
        });
        for (const mark of marks) {
          if (!used[mark.key]) return "";
        }
        if (marks.length === 0) return "";
        return url.slice(0, at) + "?" + params.join("&");
      } catch (err) {
        console.warn("事前入力 URL を作成できませんでした: " + String(err));
        return "";
      }
    }
    submitResponse(formId, values2) {
      const form = this.open(formId);
      const items = form.getItems();
      const response = form.createResponse();
      for (const title of Object.keys(values2)) {
        const item = this.findItem(items, title);
        if (!item) throw new Error("フォームに設問「" + title + "」がありません。");
        response.withItemResponse(this.itemResponse(item, values2[title]));
      }
      const id = response.submit().getId();
      if (typeof id !== "string" || id === "") throw new Error("フォームへ送信しましたが、回答 ID を取得できませんでした。");
      return id;
    }
    deleteResponse(formId, responseId) {
      this.open(formId).deleteResponse(responseId);
    }
    setAccepting(formId, accepting) {
      const form = this.open(formId);
      if (accepting) this.publish(form);
      form.setAcceptingResponses(accepting);
    }
    listResponses(formId, sinceMs) {
      const form = this.open(formId);
      const responses = sinceMs > 0 ? form.getResponses(new Date(sinceMs)) : form.getResponses();
      const out = [];
      for (const response of responses) {
        const id = response.getId();
        const timestamp = response.getTimestamp();
        if (!id || !timestamp) continue;
        const values2 = {};
        for (const itemResponse of response.getItemResponses()) {
          const answer2 = itemResponse.getResponse();
          values2[itemResponse.getItem().getTitle()] = Array.isArray(answer2) ? answer2.join(", ") : String(answer2 === null || answer2 === void 0 ? "" : answer2);
        }
        out.push({ id, timestampMs: timestamp.getTime(), values: values2 });
      }
      out.sort((a, b) => a.timestampMs - b.timestampMs);
      return out;
    }
  };

  // src/gas/platform.ts
  var LOCK_WAIT_MS = 2e4;
  var GasLock = class {
    runExclusive(fn) {
      const lock = LockService.getScriptLock();
      if (!lock.tryLock(LOCK_WAIT_MS)) throw new LockTimeoutError();
      try {
        try {
          SpreadsheetApp.flush();
        } catch (err) {
          console.warn("ロック取得直後の flush に失敗しました: " + String(err));
        }
        return fn();
      } finally {
        try {
          SpreadsheetApp.flush();
        } finally {
          lock.releaseLock();
        }
      }
    }
  };
  var GasCache = class {
    constructor() {
      __publicField(this, "cache", CacheService.getScriptCache());
    }
    get(key) {
      try {
        return this.cache.get(key);
      } catch (_err) {
        return null;
      }
    }
    put(key, value, ttlSeconds) {
      try {
        this.cache.put(key, value, Math.max(1, Math.min(21600, Math.floor(ttlSeconds))));
      } catch (err) {
        console.warn("キャッシュへ書き込めませんでした: " + String(err));
      }
    }
    remove(key) {
      try {
        this.cache.remove(key);
      } catch (_err) {
      }
    }
  };
  var GasClock = class {
    nowMs() {
      return (/* @__PURE__ */ new Date()).getTime();
    }
    toLocal(epochMs, timeZone) {
      return Utilities.formatDate(new Date(epochMs), timeZone, "yyyy-MM-dd'T'HH:mm:ss");
    }
  };
  var GasRandom = class {
    hex(bytes) {
      let out = "";
      while (out.length < bytes * 2) {
        const digits = Utilities.getUuid().replace(/-/g, "");
        out += digits.slice(0, 12) + digits.slice(13, 16) + digits.slice(17);
      }
      return out.slice(0, bytes * 2);
    }
  };
  var GasCrypto = class {
    hmacSha256Hex(key, message) {
      const bytes = Utilities.computeHmacSha256Signature(message, key, Utilities.Charset.UTF_8);
      let out = "";
      for (let i = 0; i < bytes.length; i++) {
        const value = (bytes[i] + 256) % 256;
        out += (value < 16 ? "0" : "") + value.toString(16);
      }
      return out;
    }
  };
  var GasHttp = class {
    request(req) {
      const headers = {};
      let contentType;
      for (const name of Object.keys(req.headers)) {
        if (name.toLowerCase() === "content-type") contentType = req.headers[name];
        else headers[name] = req.headers[name];
      }
      const options = {
        method: req.method.toLowerCase(),
        headers,
        muteHttpExceptions: true
      };
      if (req.body !== void 0) {
        options.payload = req.body;
        options.contentType = contentType != null ? contentType : "application/json";
      }
      try {
        const res = UrlFetchApp.fetch(req.url, options);
        return { status: res.getResponseCode(), body: res.getContentText() };
      } catch (err) {
        return { status: 0, body: "通信に失敗しました: " + String(err) };
      }
    }
  };
  var GasLogs = class {
    constructor(spreadsheet) {
      __publicField(this, "spreadsheet", spreadsheet);
      __publicField(this, "pending", []);
    }
    write(entry, localTimestamp) {
      const line = "[" + entry.kind + "] " + (entry.who === "" ? "" : entry.who + " ") + entry.message;
      if (entry.level === "ERROR") console.error(line);
      else if (entry.level === "WARN") console.warn(line);
      else console.log(line);
      if (entry.level !== "DEBUG") {
        this.pending.push([localTimestamp, entry.level, entry.kind, entry.who, entry.message]);
      }
    }
    /** たまったログを「ログ」シートへ書き出す。実行の最後に 1 回呼ぶ。 */
    flush() {
      if (this.pending.length === 0) return;
      const rows = this.pending.splice(0);
      try {
        const sheet = this.spreadsheet().getSheetByName(LOG_SHEET.sheetName);
        if (!sheet) return;
        for (const row of rows) {
          sheet.appendRow(row);
        }
      } catch (err) {
        console.error("ログをシートへ書き込めませんでした: " + String(err));
      }
    }
  };

  // src/gas/sheets.ts
  function cellToString(value, timeZone) {
    if (value === null || value === void 0) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number") return isFinite(value) ? String(value) : "";
    if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
    if (Object.prototype.toString.call(value) === "[object Date]") {
      const date = value;
      if (isNaN(date.getTime())) return "";
      const text = Utilities.formatDate(date, timeZone, "yyyy-MM-dd HH:mm:ss");
      if (text.slice(0, 10) === "1899-12-30") return text.slice(11);
      if (text.slice(11) === "00:00:00") return text.slice(0, 10);
      return text;
    }
    return String(value);
  }
  function toCellInput(value) {
    const text = String(value);
    return /^[=+\-@']/.test(text) ? "'" + text : text;
  }
  var SheetTables = class {
    constructor(spreadsheet) {
      __publicField(this, "spreadsheet", spreadsheet);
      __publicField(this, "sheets", {});
      __publicField(this, "timeZone", null);
    }
    sheet(table) {
      const cached = this.sheets[table];
      if (cached) return cached;
      const name = TABLES[table].sheetName;
      const sheet = this.spreadsheet().getSheetByName(name);
      if (!sheet) {
        throw new Error("シート「" + name + "」がありません。メニューの「初期セットアップ」を実行してください。");
      }
      this.sheets[table] = sheet;
      return sheet;
    }
    read(table) {
      const sheet = this.sheet(table);
      const lastRow = sheet.getLastRow();
      const lastColumn = sheet.getLastColumn();
      if (lastRow === 0 || lastColumn === 0) return [];
      if (this.timeZone === null) this.timeZone = this.spreadsheet().getSpreadsheetTimeZone();
      const timeZone = this.timeZone;
      const values2 = sheet.getRange(1, 1, lastRow, lastColumn).getValues();
      return values2.map((row) => row.map((cell) => cellToString(cell, timeZone)));
    }
    append(table, rows) {
      if (rows.length === 0) return;
      const sheet = this.sheet(table);
      let width = 1;
      for (const row of rows) width = Math.max(width, row.length);
      const first = sheet.getLastRow() + 1;
      const shortage = first + rows.length - 1 - sheet.getMaxRows();
      if (shortage > 0) sheet.insertRowsAfter(sheet.getMaxRows(), shortage + 50);
      if (width > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());
      const padded = rows.map((row) => {
        const out = row.map(toCellInput);
        while (out.length < width) out.push("");
        return out;
      });
      sheet.getRange(first, 1, rows.length, width).setNumberFormat("@").setValues(padded);
    }
    update(table, index, changes) {
      if (changes.length === 0) return;
      const sheet = this.sheet(table);
      let maxColumn = 0;
      for (const change of changes) maxColumn = Math.max(maxColumn, change.column + 1);
      if (maxColumn > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), maxColumn - sheet.getMaxColumns());
      for (const change of changes) {
        sheet.getRange(index + 1, change.column + 1).setNumberFormat("@").setValue(toCellInput(change.value));
      }
    }
  };
  var CONFIG_CACHE_SECONDS = 300;
  var CONFIG_CACHE_MAX_CHARS = 3e4;
  function configCacheKey(table) {
    return "tbl:" + table;
  }
  var CachedTables = class {
    constructor(inner, cache) {
      __publicField(this, "inner", inner);
      __publicField(this, "cache", cache);
    }
    cacheable(table) {
      return table === "settings" || table === "messages";
    }
    read(table) {
      if (!this.cacheable(table)) return this.inner.read(table);
      const key = configCacheKey(table);
      const hit = this.cache.get(key);
      if (hit !== null) {
        try {
          const parsed = JSON.parse(hit);
          if (Array.isArray(parsed)) return parsed;
        } catch (_err) {
        }
      }
      const data = this.inner.read(table);
      const json = JSON.stringify(data);
      if (json.length <= CONFIG_CACHE_MAX_CHARS) this.cache.put(key, json, CONFIG_CACHE_SECONDS);
      return data;
    }
    readFresh(table) {
      if (this.cacheable(table)) this.cache.remove(configCacheKey(table));
      return this.inner.read(table);
    }
    append(table, rows) {
      this.inner.append(table, rows);
      if (this.cacheable(table)) this.cache.remove(configCacheKey(table));
    }
    update(table, index, changes) {
      this.inner.update(table, index, changes);
      if (this.cacheable(table)) this.cache.remove(configCacheKey(table));
    }
  };

  // src/gas/setup.ts
  var HEADER_EDITABLE = "#d9ead3";
  var HEADER_SYSTEM = "#e8eaed";
  var GROUP_BACKGROUND = "#fff2cc";
  var SCHEDULER_FUNCTION = "runScheduler";
  function headerOf(sheet) {
    var _a;
    const lastColumn = sheet.getLastColumn();
    if (lastColumn === 0 || sheet.getLastRow() === 0) return [];
    const row = (_a = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]) != null ? _a : [];
    return row.map((v) => String(v).trim());
  }
  function ensureSize(sheet, rows, columns) {
    if (sheet.getMaxRows() < rows) sheet.insertRowsAfter(sheet.getMaxRows(), rows - sheet.getMaxRows());
    if (sheet.getMaxColumns() < columns) sheet.insertColumnsAfter(sheet.getMaxColumns(), columns - sheet.getMaxColumns());
  }
  function listValidation(options) {
    return SpreadsheetApp.newDataValidation().requireValueInList(options, true).setAllowInvalid(true).build();
  }
  function ensureTable(ss, def) {
    let sheet = ss.getSheetByName(def.sheetName);
    const created = !sheet;
    if (!sheet) sheet = ss.insertSheet(def.sheetName);
    const header = headerOf(sheet);
    const missing = def.columns.filter((c) => header.indexOf(c.header) < 0);
    ensureSize(sheet, 2, header.length + missing.length);
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).setNumberFormat("@");
    } else if (sheet.getMaxRows() > lastRow) {
      sheet.getRange(lastRow + 1, 1, sheet.getMaxRows() - lastRow, sheet.getMaxColumns()).setNumberFormat("@");
    }
    if (missing.length > 0) {
      sheet.getRange(1, header.length + 1, sheet.getMaxRows(), missing.length).setNumberFormat("@");
      sheet.getRange(1, header.length + 1, 1, missing.length).setValues([missing.map((c) => c.header)]);
    }
    sheet.setFrozenRows(1);
    const finalHeader = header.concat(missing.map((c) => c.header));
    for (const column of def.columns) {
      const at = finalHeader.indexOf(column.header) + 1;
      if (at <= 0) continue;
      const cell = sheet.getRange(1, at);
      cell.setFontWeight("bold").setBackground(column.system ? HEADER_SYSTEM : HEADER_EDITABLE);
      if (column.note !== void 0) cell.setNote(column.note);
      if (created || missing.indexOf(column) >= 0) sheet.setColumnWidth(at, column.width);
      if (column.options !== void 0) {
        sheet.getRange(2, at, sheet.getMaxRows() - 1, 1).setDataValidation(listValidation(column.options));
      }
    }
    return created;
  }
  function ensureLogSheet(ss) {
    let sheet = ss.getSheetByName(LOG_SHEET.sheetName);
    if (sheet) return;
    sheet = ss.insertSheet(LOG_SHEET.sheetName);
    ensureSize(sheet, 2, LOG_SHEET.headers.length);
    sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).setNumberFormat("@");
    sheet.getRange(1, 1, 1, LOG_SHEET.headers.length).setValues([LOG_SHEET.headers]).setFontWeight("bold").setBackground(HEADER_SYSTEM);
    sheet.setFrozenRows(1);
    LOG_SHEET.widths.forEach((width, i) => sheet.setColumnWidth(i + 1, width));
  }
  function columnOf(sheet, def, key) {
    const header = headerOf(sheet);
    const column = def.columns.filter((c) => c.key === key)[0];
    return column ? header.indexOf(column.header) + 1 : 0;
  }
  function readColumn(sheet, column) {
    const lastRow = sheet.getLastRow();
    if (lastRow < 2 || column <= 0) return [];
    return sheet.getRange(2, column, lastRow - 1, 1).getValues().map((row) => {
      var _a;
      return String((_a = row[0]) != null ? _a : "");
    });
  }
  function seedSettings(ss) {
    const def = TABLES.settings;
    const sheet = ss.getSheetByName(def.sheetName);
    if (!sheet) return 0;
    const keyAt = columnOf(sheet, def, "key");
    const valueAt = columnOf(sheet, def, "value");
    const descAt = columnOf(sheet, def, "desc");
    if (keyAt <= 0 || valueAt <= 0 || descAt <= 0) return 0;
    const existing = readColumn(sheet, keyAt).map((k) => k.trim());
    const fresh = existing.length === 0;
    const width = Math.max(keyAt, valueAt, descAt);
    const rows = [];
    const groupRows = [];
    const optionRows = [];
    for (const setting of SETTING_DEFS) {
      if (existing.indexOf(setting.key) >= 0) continue;
      if (fresh && setting.group !== void 0) {
        const group = [];
        for (let i = 0; i < width; i++) group.push("");
        group[keyAt - 1] = "■ " + setting.group;
        groupRows.push(rows.length);
        rows.push(group);
      }
      const row = [];
      for (let i = 0; i < width; i++) row.push("");
      row[keyAt - 1] = setting.key;
      row[valueAt - 1] = toCellInput(setting.def);
      row[descAt - 1] = toCellInput(setting.desc);
      if (setting.options !== void 0) optionRows.push({ offset: rows.length, options: setting.options });
      rows.push(row);
    }
    if (rows.length > 0) {
      const first = sheet.getLastRow() + 1;
      ensureSize(sheet, first + rows.length, width);
      sheet.getRange(first, 1, rows.length, width).setNumberFormat("@").setValues(rows);
      for (const offset of groupRows) {
        sheet.getRange(first + offset, 1, 1, width).setFontWeight("bold").setBackground(GROUP_BACKGROUND);
      }
      for (const item of optionRows) {
        sheet.getRange(first + item.offset, valueAt).setDataValidation(listValidation(item.options));
      }
      sheet.getRange(2, descAt, sheet.getMaxRows() - 1, 1).setWrap(true);
    }
    if (!fresh) {
      const keys = readColumn(sheet, keyAt).map((k) => k.trim());
      const descriptions = readColumn(sheet, descAt);
      keys.forEach((key, i) => {
        const setting = SETTING_DEFS.filter((d) => d.key === key)[0];
        if (setting && descriptions[i] !== setting.desc) sheet.getRange(i + 2, descAt).setValue(toCellInput(setting.desc));
      });
    }
    return rows.length - groupRows.length;
  }
  function seedMessages(ss) {
    const def = TABLES.messages;
    const sheet = ss.getSheetByName(def.sheetName);
    if (!sheet) return 0;
    const keyAt = columnOf(sheet, def, "key");
    const customAt = columnOf(sheet, def, "custom");
    const defaultAt = columnOf(sheet, def, "default");
    if (keyAt <= 0 || customAt <= 0 || defaultAt <= 0) return 0;
    const keys = readColumn(sheet, keyAt).map((k) => k.trim());
    const defaults = readColumn(sheet, defaultAt);
    keys.forEach((key, i) => {
      const latest = MESSAGE_DEFAULTS[key];
      if (latest !== void 0 && defaults[i] !== latest) sheet.getRange(i + 2, defaultAt).setValue(toCellInput(latest));
    });
    const width = Math.max(keyAt, customAt, defaultAt);
    const rows = [];
    for (const key of Object.keys(MESSAGE_DEFAULTS)) {
      if (keys.indexOf(key) >= 0) continue;
      const row = [];
      for (let i = 0; i < width; i++) row.push("");
      row[keyAt - 1] = key;
      row[defaultAt - 1] = toCellInput(MESSAGE_DEFAULTS[key]);
      rows.push(row);
    }
    if (rows.length > 0) {
      const first = sheet.getLastRow() + 1;
      ensureSize(sheet, first + rows.length, width);
      sheet.getRange(first, 1, rows.length, width).setNumberFormat("@").setValues(rows);
      sheet.getRange(2, customAt, sheet.getMaxRows() - 1, 1).setWrap(true);
      sheet.getRange(2, defaultAt, sheet.getMaxRows() - 1, 1).setWrap(true);
    }
    return rows.length;
  }
  function removeEmptyDefaultSheet(ss) {
    for (const name of ["シート1", "Sheet1"]) {
      const sheet = ss.getSheetByName(name);
      if (sheet && sheet.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sheet);
    }
  }
  function ensureSheets(ss) {
    const createdSheets = [];
    for (const id of TABLE_ORDER) {
      if (ensureTable(ss, TABLES[id])) createdSheets.push(TABLES[id].sheetName);
    }
    ensureLogSheet(ss);
    const addedSettings = seedSettings(ss);
    const addedMessages = seedMessages(ss);
    removeEmptyDefaultSheet(ss);
    SpreadsheetApp.flush();
    return { createdSheets, addedSettings, addedMessages };
  }
  function ensureSchedulerTrigger(minutes) {
    for (const trigger of ScriptApp.getProjectTriggers()) {
      if (trigger.getHandlerFunction() === SCHEDULER_FUNCTION) ScriptApp.deleteTrigger(trigger);
    }
    ScriptApp.newTrigger(SCHEDULER_FUNCTION).timeBased().everyMinutes(minutes).create();
  }
  function trimLogSheet(ss) {
    const sheet = ss.getSheetByName(LOG_SHEET.sheetName);
    if (!sheet) return;
    const excess = sheet.getLastRow() - 1 - LOG_SHEET.maxRows;
    if (excess >= 500) sheet.deleteRows(2, excess);
  }

  // src/gas/main.ts
  var PROP = {
    spreadsheetId: "SPREADSHEET_ID",
    accessToken: "LINE_CHANNEL_ACCESS_TOKEN",
    webhookKey: "WEBHOOK_KEY",
    memberKeySecret: "MEMBER_KEY_SECRET",
    webAppUrl: "WEB_APP_URL",
    /** Webhook への応答の返し方。"html"（既定）または "none"。 */
    webhookResponse: "WEBHOOK_RESPONSE"
  };
  var MENU_NAME = "LINE出欠";
  function readProps() {
    return PropertiesService.getScriptProperties().getProperties();
  }
  function openSpreadsheet(props) {
    const id = props[PROP.spreadsheetId];
    if (id !== void 0 && id !== "") return SpreadsheetApp.openById(id);
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (!active) throw new Error("スプレッドシートが未設定です。スプレッドシートのメニュー、またはスクリプトエディタから setup を実行してください。");
    return active;
  }
  function buildRuntime(props) {
    var _a, _b;
    let opened = null;
    const spreadsheet = () => {
      if (opened === null) opened = openSpreadsheet(props);
      return opened;
    };
    const cache = new GasCache();
    const logs = new GasLogs(spreadsheet);
    const ports = {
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
        lineChannelAccessToken: (_a = props[PROP.accessToken]) != null ? _a : "",
        memberKeySecret: (_b = props[PROP.memberKeySecret]) != null ? _b : ""
      }
    };
    return { app: new App(ports), ports, logs, spreadsheet };
  }
  function lineClient(runtime, token) {
    return new LineClient(runtime.ports.http, token != null ? token : runtime.ports.secrets.lineChannelAccessToken, runtime.ports.random);
  }
  function clearConfigCache() {
    const cache = CacheService.getScriptCache();
    cache.remove(configCacheKey("settings"));
    cache.remove(configCacheKey("messages"));
  }
  function safeEqual2(a, b) {
    let diff = a.length ^ b.length;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % Math.max(1, b.length));
    return diff === 0;
  }
  function errorText(err) {
    if (err instanceof LineApiError) {
      if (err.status === 401) return "LINE のチャネルアクセストークンが正しくありません（401）。トークンを設定し直してください。";
      return "LINE API がエラーを返しました（" + err.status + "）: " + err.body.slice(0, 300);
    }
    return err instanceof Error ? err.message : String(err);
  }
  function webhookResponse(mode) {
    return mode === "none" ? void 0 : HtmlService.createHtmlOutput("OK");
  }
  function doPost(e) {
    var _a;
    const started = (/* @__PURE__ */ new Date()).getTime();
    let runtime = null;
    let mode = "html";
    try {
      const props = readProps();
      if (props[PROP.webhookResponse] === "none") mode = "none";
      const expected = (_a = props[PROP.webhookKey]) != null ? _a : "";
      const given = e && e.parameter && typeof e.parameter.key === "string" ? e.parameter.key : "";
      if (expected === "" || !safeEqual2(expected, given)) {
        console.warn("Webhook の鍵が一致しないリクエストを無視しました。");
        return webhookResponse(mode);
      }
      const body = e && e.postData && typeof e.postData.contents === "string" ? e.postData.contents : "";
      runtime = buildRuntime(props);
      const report = runtime.app.handleWebhook(body);
      if (report.events > 0 || !report.ok) {
        console.log("webhook " + JSON.stringify(report) + " " + ((/* @__PURE__ */ new Date()).getTime() - started) + "ms");
      }
    } catch (err) {
      console.error("Webhook の処理で予期しないエラーが発生しました: " + errorText(err));
    } finally {
      if (runtime) runtime.logs.flush();
    }
    return webhookResponse(mode);
  }
  function doGet() {
    return HtmlService.createHtmlOutput(
      "<p>LINE出欠システムは稼働しています。</p><p>この URL は LINE の Webhook 用です。スプレッドシートのメニュー「" + MENU_NAME + "」から設定してください。</p>"
    );
  }
  function runScheduler2() {
    const runtime = buildRuntime(readProps());
    try {
      const report = runtime.app.runScheduler(false);
      if (!report.skipped) {
        console.log("scheduler " + JSON.stringify(report));
        if (report.full) trimLogSheet(runtime.spreadsheet());
      }
    } catch (err) {
      console.error("定期実行に失敗しました: " + errorText(err));
      runtime.logs.write({ level: "ERROR", kind: "scheduler", who: "", message: "定期実行に失敗しました: " + errorText(err) }, nowStamp());
    } finally {
      runtime.logs.flush();
    }
  }
  function nowStamp() {
    return Utilities.formatDate(/* @__PURE__ */ new Date(), Session.getScriptTimeZone() || "Asia/Tokyo", "yyyy-MM-dd HH:mm:ss");
  }
  function onOpen() {
    SpreadsheetApp.getUi().createMenu(MENU_NAME).addItem("① 初期セットアップ（シートの作成・更新）", "setup").addItem("② LINE のアクセストークンを設定", "menuSetToken").addItem("③ Webhook URL を LINE に設定", "menuSetWebhook").addSeparator().addItem("設定とイベントを点検", "menuCheck").addItem("LINE 接続テスト", "menuConnectionTest").addItem("管理者登録コードを発行", "menuIssueAdminCode").addSeparator().addItem("次回開催の案内を送信", "menuAnnounce").addItem("未回答者へリマインドを送信", "menuRemind").addItem("フォームを用意して未送信の回答を送る", "menuPrepareForms").addItem("定期実行を今すぐ行う", "menuRunScheduler").addSeparator().addItem("Webhook の鍵を再発行", "menuRotateWebhookKey").addToUi();
  }
  function onEdit(e) {
    try {
      const name = e.range.getSheet().getName();
      if (name === TABLES.settings.sheetName || name === TABLES.messages.sheetName) clearConfigCache();
    } catch (_err) {
    }
  }
  function notify(title, lines) {
    const message = lines.join("\n");
    console.log(title + "\n" + message);
    try {
      const ui = SpreadsheetApp.getUi();
      ui.alert(title, message, ui.ButtonSet.OK);
    } catch (_err) {
    }
  }
  function ask(title, message) {
    const ui = SpreadsheetApp.getUi();
    const result = ui.prompt(title, message, ui.ButtonSet.OK_CANCEL);
    if (result.getSelectedButton() !== ui.Button.OK) return null;
    return result.getResponseText().trim();
  }
  function confirm(title, message) {
    const ui = SpreadsheetApp.getUi();
    return ui.alert(title, message, ui.ButtonSet.OK_CANCEL) === ui.Button.OK;
  }
  function guarded(title, fn) {
    const runtime = buildRuntime(readProps());
    try {
      fn(runtime);
    } catch (err) {
      notify(title, ["処理に失敗しました。", errorText(err)]);
    } finally {
      runtime.logs.flush();
    }
  }
  function setup() {
    const store = PropertiesService.getScriptProperties();
    const lines = [];
    let ss = null;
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
      ss = SpreadsheetApp.create("LINE出欠管理");
      lines.push("スプレッドシートを新規作成しました: " + ss.getUrl());
    }
    store.setProperty(PROP.spreadsheetId, ss.getId());
    const sheets = ensureSheets(ss);
    if (sheets.createdSheets.length > 0) lines.push("シートを作成しました: " + sheets.createdSheets.join("、"));
    if (sheets.addedSettings > 0) lines.push("設定項目を " + sheets.addedSettings + " 件追加しました。");
    if (sheets.addedMessages > 0) lines.push("メッセージの文面を " + sheets.addedMessages + " 件追加しました。");
    const random = new GasRandom();
    if (!store.getProperty(PROP.webhookKey)) store.setProperty(PROP.webhookKey, random.hex(16));
    if (!store.getProperty(PROP.memberKeySecret)) store.setProperty(PROP.memberKeySecret, random.hex(32));
    clearConfigCache();
    const runtime = buildRuntime(readProps());
    try {
      const diagnosis = runtime.app.diagnose();
      const settings = runtime.app.context().settings;
      ensureSchedulerTrigger(settings.schedulerIntervalMinutes);
      lines.push("定期実行を " + settings.schedulerIntervalMinutes + " 分おきに設定しました。");
      for (const warning of diagnosis.settingsWarnings) lines.push("⚠ 設定: " + warning);
      const adminCode = runtime.app.adminInviteForSetup();
      lines.push("");
      lines.push("【このあと行うこと】");
      if (!store.getProperty(PROP.accessToken)) lines.push("・メニュー「② LINE のアクセストークンを設定」");
      if (!store.getProperty(PROP.webAppUrl)) lines.push("・ウェブアプリとしてデプロイし、メニュー「③ Webhook URL を LINE に設定」");
      if (adminCode !== null) {
        lines.push("・公式アカウントを友だち追加し、次の「管理者登録コード」をトークで送信（7 日間有効・1 回限り）");
        lines.push("　　" + adminCode);
      }
      lines.push("・「イベント」シートに開催予定を入力（LINE で「イベント登録」と送っても登録できます）");
    } finally {
      runtime.logs.flush();
    }
    notify("初期セットアップが完了しました", lines);
  }
  function menuSetToken() {
    guarded("LINE のアクセストークン", (runtime) => {
      const token = ask(
        "LINE のアクセストークン",
        "LINE Developers コンソールの「Messaging API設定」で発行した「チャネルアクセストークン（長期）」を貼り付けてください。"
      );
      if (token === null) return;
      if (token === "") {
        notify("LINE のアクセストークン", ["トークンが入力されていません。"]);
        return;
      }
      const info = lineClient(runtime, token.replace(/\s+/g, "")).getBotInfo();
      PropertiesService.getScriptProperties().setProperty(PROP.accessToken, token.replace(/\s+/g, ""));
      runtime.app.saveBotBasicId(info.basicId);
      clearConfigCache();
      notify("LINE のアクセストークン", [
        "接続を確認し、トークンを保存しました。",
        "公式アカウント: " + info.displayName + "（" + info.basicId + "）",
        "ベーシック ID を「設定」シートの LINE_BOT_BASIC_ID に記録しました。"
      ]);
    });
  }
  function webhookUrlWithKey(webAppUrl, key) {
    return webAppUrl + "?key=" + encodeURIComponent(key);
  }
  function verifyWebhook(client, url) {
    const store = PropertiesService.getScriptProperties();
    const original = store.getProperty(PROP.webhookResponse) === "none" ? "none" : "html";
    const modes = original === "html" ? ["html", "none"] : ["none", "html"];
    const lines = [];
    let lastFailure = "";
    for (const mode of modes) {
      store.setProperty(PROP.webhookResponse, mode);
      for (let attempt = 0; attempt < 2; attempt++) {
        const test = client.testWebhookEndpoint(url);
        if (test.success) {
          lines.push("疎通確認: 成功（ステータス " + test.statusCode + "）");
          if (mode !== original) {
            lines.push("応答の返し方を「" + mode + "」に切り替えました（「" + original + "」では LINE から 200 に見えなかったため）。");
          }
          return lines;
        }
        lastFailure = "ステータス " + test.statusCode + " / " + test.reason + " " + test.detail;
      }
    }
    store.setProperty(PROP.webhookResponse, original);
    lines.push("疎通確認: 失敗（" + lastFailure + "）");
    lines.push("ウェブアプリのデプロイ設定が「次のユーザーとして実行: 自分」「アクセスできるユーザー: 全員」になっているか確認してください。");
    lines.push("コードを更新した場合は、「デプロイを管理」で既存のデプロイを新しいバージョンに更新してください。");
    return lines;
  }
  function applyWebhook(runtime, webAppUrl, key, onAccepted = () => void 0) {
    const client = lineClient(runtime);
    const url = webhookUrlWithKey(webAppUrl, key);
    let lines = [];
    client.setWebhookEndpoint(url);
    onAccepted();
    lines.push("LINE に Webhook URL を設定しました。");
    try {
      lines = lines.concat(verifyWebhook(client, url));
    } catch (err) {
      lines.push("疎通確認を実行できませんでした: " + errorText(err));
    }
    try {
      const endpoint = client.getWebhookEndpoint();
      if (!endpoint.active) {
        lines.push("");
        lines.push("⚠「Webhook の利用」がオフです。LINE Developers コンソールの「Messaging API設定」でオンにしてください。");
      }
    } catch (_err) {
    }
    return lines;
  }
  function menuSetWebhook() {
    guarded("Webhook URL の設定", (runtime) => {
      var _a;
      const store = PropertiesService.getScriptProperties();
      const key = store.getProperty(PROP.webhookKey);
      if (!key) {
        notify("Webhook URL の設定", ["先に「① 初期セットアップ」を実行してください。"]);
        return;
      }
      if (!store.getProperty(PROP.accessToken)) {
        notify("Webhook URL の設定", ["先に「② LINE のアクセストークンを設定」を実行してください。"]);
        return;
      }
      const saved = (_a = store.getProperty(PROP.webAppUrl)) != null ? _a : "";
      const input = ask(
        "Webhook URL の設定",
        "デプロイしたウェブアプリの URL（https://script.google.com/…/exec）を貼り付けてください。" + (saved === "" ? "" : "\n空欄のまま OK を押すと、前回の URL を使います:\n" + saved)
      );
      if (input === null) return;
      const webAppUrl = (input === "" ? saved : input).replace(/\?.*$/, "");
      if (!/^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/.test(webAppUrl)) {
        notify("Webhook URL の設定", [
          "URL の形式が正しくありません。",
          "「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」で表示される、/exec で終わる URL を貼り付けてください。"
        ]);
        return;
      }
      store.setProperty(PROP.webAppUrl, webAppUrl);
      notify("Webhook URL の設定", applyWebhook(runtime, webAppUrl, key));
    });
  }
  function menuRotateWebhookKey() {
    guarded("Webhook の鍵を再発行", (runtime) => {
      if (!confirm("Webhook の鍵を再発行", "新しい鍵を発行し、LINE の Webhook URL を更新します。よろしいですか？")) return;
      const store = PropertiesService.getScriptProperties();
      const key = new GasRandom().hex(16);
      const webAppUrl = store.getProperty(PROP.webAppUrl);
      if (!webAppUrl || !store.getProperty(PROP.accessToken)) {
        store.setProperty(PROP.webhookKey, key);
        notify("Webhook の鍵を再発行", [
          "鍵を再発行しました。",
          "⚠ このままでは LINE からのメッセージが届きません。続けて「③ Webhook URL を LINE に設定」を実行してください。"
        ]);
        return;
      }
      const lines = applyWebhook(runtime, webAppUrl, key, () => store.setProperty(PROP.webhookKey, key));
      notify("Webhook の鍵を再発行", ["鍵を再発行しました。"].concat(lines));
    });
  }
  function menuConnectionTest() {
    guarded("LINE 接続テスト", (runtime) => {
      const client = lineClient(runtime);
      const info = client.getBotInfo();
      runtime.app.saveBotBasicId(info.basicId);
      clearConfigCache();
      const lines = ["公式アカウント: " + info.displayName + "（" + info.basicId + "）"];
      const endpoint = client.getWebhookEndpoint();
      lines.push("Webhook URL: " + (endpoint.endpoint === "" ? "未設定" : endpoint.endpoint.replace(/key=[^&]+/, "key=********")));
      lines.push("Webhook の利用: " + (endpoint.active ? "オン" : "オフ（LINE Developers コンソールでオンにしてください）"));
      const quota = client.getQuota();
      lines.push("今月の送信数: " + quota.used + " 通" + (quota.limit === null ? "（上限なし）" : " / 上限 " + quota.limit + " 通"));
      notify("LINE 接続テスト", lines);
    });
  }
  function menuCheck() {
    guarded("設定とイベントの点検", (runtime) => {
      clearConfigCache();
      const d = runtime.app.diagnose();
      const lines = [];
      lines.push("有効メンバー: " + d.activeMembers + " 名（うち管理者 " + d.admins + " 名）");
      lines.push("これからの開催予定: " + (d.upcoming.length === 0 ? "なし" : ""));
      for (const item of d.upcoming) lines.push("　" + item);
      if (d.pendingFormSync > 0) lines.push("フォームへ未送信の回答: " + d.pendingFormSync + " 件");
      lines.push("");
      if (d.settingsWarnings.length === 0 && d.eventProblems.length === 0) lines.push("設定とイベントに問題は見つかりませんでした。");
      for (const warning of d.settingsWarnings) lines.push("⚠ 設定: " + warning);
      for (const problem of d.eventProblems) lines.push("⚠ イベント: " + problem);
      const props = readProps();
      if (!props[PROP.accessToken]) lines.push("⚠ LINE のアクセストークンが未設定です。");
      if (!props[PROP.webAppUrl]) lines.push("⚠ Webhook URL が未設定です。");
      const hasTrigger = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === SCHEDULER_FUNCTION);
      if (!hasTrigger) lines.push("⚠ 定期実行のトリガーがありません。「① 初期セットアップ」を実行してください。");
      notify("設定とイベントの点検", lines);
    });
  }
  function menuIssueAdminCode() {
    guarded("管理者登録コード", (runtime) => {
      if (!confirm("管理者登録コード", "このコードで登録した人は管理者になります。発行しますか？（7 日間有効・1 回限り）")) return;
      const issued = runtime.app.issueAdminInvite();
      notify("管理者登録コード", ["次のコードを、管理者にする人が公式アカウントのトークで送信してください。", "", issued.display]);
    });
  }
  function menuBroadcast(kind) {
    const title = kind === "announce" ? "次回開催の案内を送信" : "未回答者へリマインドを送信";
    guarded(title, (runtime) => {
      const preview = runtime.app.previewBroadcast(kind);
      if (preview === null) {
        notify(title, ["回答を受け付けている開催予定がありません。"]);
        return;
      }
      if (preview.targets === 0) {
        notify(title, [preview.label, "送信対象のメンバーがいません。"]);
        return;
      }
      let quota = "";
      try {
        const q = lineClient(runtime).getQuota();
        quota = "今月の送信数: " + q.used + " 通" + (q.limit === null ? "（上限なし）" : " / 上限 " + q.limit + " 通");
      } catch (_err) {
        quota = "（今月の送信数は取得できませんでした）";
      }
      const message = preview.label + "\n" + preview.targets + " 名に送信します（プッシュメッセージとして通数に数えられます）。\n" + quota;
      if (!confirm(title, message)) return;
      const result = runtime.app.broadcast(preview.eventId, kind);
      notify(title, ["送信しました: 成功 " + result.ok + " 名 / 失敗 " + result.ng + " 名"]);
    });
  }
  function menuAnnounce() {
    menuBroadcast("announce");
  }
  function menuRemind() {
    menuBroadcast("remind");
  }
  function menuPrepareForms() {
    guarded("フォームの用意", (runtime) => {
      const result = runtime.app.prepareForms();
      notify("フォームの用意", [
        "作成したフォーム: " + result.formsCreated + " 件",
        "送信した回答: " + result.synced + " 件" + (result.failed > 0 ? "（失敗 " + result.failed + " 件。詳細は「ログ」シート）" : "")
      ]);
    });
  }
  function menuRunScheduler() {
    guarded("定期実行", (runtime) => {
      clearConfigCache();
      const report = runtime.app.runScheduler(true);
      notify("定期実行", [
        "採番したイベント: " + report.idsAssigned + " 件",
        "作成したフォーム: " + report.formsCreated + " 件",
        "フォームへ送信した回答: " + report.synced + " 件（失敗 " + report.syncFailed + " 件）",
        "フォームから取り込んだ回答: " + report.pulled + " 件",
        "自動案内: " + (report.announced.length === 0 ? "なし" : report.announced.join(", ")),
        "自動リマインド: " + (report.reminded.length === 0 ? "なし" : report.reminded.join(", "))
      ]);
    });
  }
  return __toCommonJS(index_exports);
})();

function doGet() {
  return LineAttendance.doGet.apply(this, arguments);
}

function doPost() {
  return LineAttendance.doPost.apply(this, arguments);
}

function menuAnnounce() {
  return LineAttendance.menuAnnounce.apply(this, arguments);
}

function menuCheck() {
  return LineAttendance.menuCheck.apply(this, arguments);
}

function menuConnectionTest() {
  return LineAttendance.menuConnectionTest.apply(this, arguments);
}

function menuIssueAdminCode() {
  return LineAttendance.menuIssueAdminCode.apply(this, arguments);
}

function menuPrepareForms() {
  return LineAttendance.menuPrepareForms.apply(this, arguments);
}

function menuRemind() {
  return LineAttendance.menuRemind.apply(this, arguments);
}

function menuRotateWebhookKey() {
  return LineAttendance.menuRotateWebhookKey.apply(this, arguments);
}

function menuRunScheduler() {
  return LineAttendance.menuRunScheduler.apply(this, arguments);
}

function menuSetToken() {
  return LineAttendance.menuSetToken.apply(this, arguments);
}

function menuSetWebhook() {
  return LineAttendance.menuSetWebhook.apply(this, arguments);
}

function onEdit() {
  return LineAttendance.onEdit.apply(this, arguments);
}

function onOpen() {
  return LineAttendance.onOpen.apply(this, arguments);
}

function runScheduler() {
  return LineAttendance.runScheduler.apply(this, arguments);
}

function setup() {
  return LineAttendance.setup.apply(this, arguments);
}

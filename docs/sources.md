# 出典と確認状況

このシステムの設計は、下記の資料で確認した事実に基づいています。**確認日はすべて 2026-11-28** です。
「更新日」は各ページ自身に表示されていた最終更新日で、LINE Developers のページには更新日の表示がありません（その場合は「表示なし」と記載）。

- **公式** … Google / LINE の公式ドキュメント。引用は原文のままです。
- **報告** … 公式資料に記載がなく、利用者の報告（Stack Overflow・Qiita など）に基づくもの。公式の保証はありません。
- **未確認** … 資料から確認できなかったこと、およびこの開発環境では実行して確かめられなかったこと。

## 1. 実行して確認できたこと・できていないこと

| 項目 | 状況 |
| --- | --- |
| プログラムの論理（登録・出欠・招待・集計・送信・フォーム連携・定期実行） | **確認済み**。自動テスト 230 件が通過（`npm test`） |
| Apps Script の API の呼び方（メソッド名・引数の型） | **確認済み**。型定義 `@types/google-apps-script` 2.0.18 に対する型検査が通過（`npm run typecheck`） |
| 生成物 `dist/Code.js` が Apps Script で読み込める構文か | **確認済み**（ES2019 として構文解析できることをテストで検査） |
| 実際の Google Apps Script 上での動作 | **未確認**。この開発環境からは Google アカウントへデプロイできないため、実機では動かしていません |
| 実際の LINE Messaging API との通信 | **未確認**。チャネルアクセストークンが無いため、実際の API は呼んでいません |
| 実際の Google フォームへの回答送信 | **未確認**。同上 |
| Apps Script の応答時間（LINE が求める 2 秒以内に収まるか） | **未確認**。実機で測定していません |

テストでは、Apps Script のサービス（SpreadsheetApp / FormApp など）と LINE API の「代役」を作り、
下記の公式資料の記述どおりに振る舞うようにしたうえで、生成物そのものを動かしています（`test/gas/fakes.ts`）。
代役が実物と違う振る舞いをしている可能性は残るため、**導入時は必ず [セットアップ手順](setup.md) の「動作確認」を行ってください**。

## 2. Google Apps Script（公式）

| 事実 | 出典（更新日） |
| --- | --- |
| `doPost(e)` のイベントオブジェクトにあるのは `queryString` `parameter` `parameters` `pathInfo` `contextPath` `contentLength` `postData.*` だけで、HTTP ヘッダーの項目は無い | [Web Apps](https://developers.google.com/apps-script/guides/web)（2026-09-03） |
| URL パラメータ名 `c` と `sid` は予約されている（このシステムは `key` を使用） | 同上 |
| ContentService の出力は別ドメインへリダイレクトされる: "content returned by the Content service is redirected to a one-time URL at script.googleusercontent.com" | [Content Service](https://developers.google.com/apps-script/guides/content)（2026-09-03） |
| ウェブアプリとして実行中は `getActiveSpreadsheet()` が使えない: "When a bound script is run as a web app or using the Google Apps Script API, these methods aren't available." | [Container-bound Scripts](https://developers.google.com/apps-script/guides/bound)（2026-11-02） |
| 実行環境は同期的: "the Apps Script runtime environment is fundamentally synchronous"。ES モジュール・プライベートフィールド・static フィールド・`fetch`・`crypto`・`setTimeout` は使えない | [V8 Runtime](https://developers.google.com/apps-script/guides/v8-runtime)（2026-09-03） |
| 割り当て: 実行時間 6 分/回、URL Fetch 20,000 回/日（無料アカウント）・100,000 回/日（Workspace）、トリガー 20 個/ユーザー/スクリプト、トリガーの合計実行時間 90 分/日（無料）・6 時間/日（Workspace）、同時実行 30/ユーザー | [Quotas](https://developers.google.com/apps-script/guides/services/quotas)（2026-09-03） |
| ロック解放前に flush する: "you should call SpreadsheetApp.flush() prior to releasing the lock" | [Lock](https://developers.google.com/apps-script/reference/lock/lock)（2026-04-13） |
| キャッシュ: キー 250 文字まで、値 100KB まで、有効期限は最長 21600 秒、1,000 件を超えると期限の近いものから消える | [Cache](https://developers.google.com/apps-script/reference/cache/cache)（2026-04-13） |
| 時間主導型トリガー `everyMinutes(n)` の n は 1, 5, 10, 15, 30 のいずれか | [ClockTriggerBuilder](https://developers.google.com/apps-script/reference/script/clock-trigger-builder)（2026-04-13） |
| `Utilities.getUuid()` は `java.util.UUID.randomUUID()` と同等 | [Utilities](https://developers.google.com/apps-script/reference/utilities/utilities)（2026-04-13） |
| マニフェストの `webapp.access` に `ANYONE_ANONYMOUS`（ログイン不要で誰でも）、`executeAs` に `USER_DEPLOYING`（デプロイした人として実行）を指定できる | [Manifest: web app](https://developers.google.com/apps-script/manifest/web-app-api-executable)（2026-09-03） |
| コードの変更を反映するには、新しいバージョンを作って既存のデプロイを編集する（URL は変わらない） | [Deployments](https://developers.google.com/apps-script/concepts/deployments)（2026-09-15） |
| clasp 3 系は TypeScript を変換しない: "Clasp no longer transpiles typescript code." | [google/clasp README](https://github.com/google/clasp)（v3.4.1、2026-08-28 公開） |

## 3. スプレッドシート（公式）

| 事実 | 出典（更新日） |
| --- | --- |
| `setValue` / `setValues` は "=" で始まる値を数式として解釈する: "If it begins with '=' it is interpreted as a formula." | [Range](https://developers.google.com/apps-script/reference/spreadsheet/range)（2026-08-19） |
| `appendRow` も同様: "If a cell's content begins with =, it's interpreted as a formula." | [Sheet](https://developers.google.com/apps-script/reference/spreadsheet/sheet)（2026-04-13） |
| 先頭のアポストロフィは値に含まれない: "Leading single quotes are not included. For example, if the user typed '123 into the UI, this would be represented as a stringValue of "123"." | [ExtendedValue](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/other#ExtendedValue)（2026-06-16） |

## 4. Google フォーム（公式）

| 事実 | 出典（更新日） |
| --- | --- |
| Apps Script の `Form.createResponse()` → `FormResponse.submit()` で、プログラムから回答を送信できる | [Form](https://developers.google.com/apps-script/reference/forms/form) / [FormResponse](https://developers.google.com/apps-script/reference/forms/form-response)（2026-04-13） |
| **Forms の REST API は回答の送信に対応していない**: "The REST API does not support the following: Submitting form responses"（このため Apps Script を採用） | [Compare REST API and Apps Script](https://developers.google.com/workspace/forms/api/guides/compare-rest-apps-script)（2026-09-03） |
| `FormApp.create(title, isPublished)` で公開状態を指定して作成できる。`setPublished(enabled)` で公開できる | [FormApp](https://developers.google.com/apps-script/reference/forms/form-app) / [Form](https://developers.google.com/apps-script/reference/forms/form)（2026-04-13） |
| REST API で作成したフォームは 2026-06-30 より後は既定で未公開: "forms created by the API after June 30, 2026 will be created in an unpublished state" | [API changes to Google Forms](https://developers.google.com/workspace/forms/api/guides/api-changes-to-google-forms)（2026-09-03） |
| 「回答を 1 回に制限」を有効にすると、スクリプトからは送信できない: "If the value is set to true, the script cannot submit form responses at all." | [Form#setLimitOneResponsePerUser](https://developers.google.com/apps-script/reference/forms/form)（2026-04-13） |
| 選択式の設問に、選択肢にない値は入れられない（例外になる） | [MultipleChoiceItem](https://developers.google.com/apps-script/reference/forms/multiple-choice-item)（2026-04-13） |
| `toPrefilledUrl()` は、回答を事前入力した URL を返す | [FormResponse](https://developers.google.com/apps-script/reference/forms/form-response)（2026-04-13） |
| `deleteResponse(id)` はフォームの集計から回答を消す（連携先のスプレッドシートの写しは消えない） | [Form](https://developers.google.com/apps-script/reference/forms/form)（2026-04-13） |
| スクリプトからの `submit()` では、フォーム送信トリガーは動かない | [Installable Triggers](https://developers.google.com/apps-script/guides/triggers/installable)（2026-09-03） |

## 5. LINE Messaging API（公式。更新日の表示なし）

| 事実 | 出典 |
| --- | --- |
| Webhook にはステータス 200 を返す必要がある: "The bot server must return status code 200" | [Messaging API reference](https://developers.line.biz/en/reference/messaging-api/#response) |
| 2 秒以内に応答が無いとタイムアウトとして記録される: "the bot server didn't return a response within 2 seconds"。20x 以外の応答もエラーとして記録される | [Check webhook error causes and statistics](https://developers.line.biz/en/docs/messaging-api/check-webhook-error-statistics/) |
| 長期間 Webhook を受け取れないと送信を止められることがある: "may suspend sending webhooks to your bot server if your bot server fails to receive webhooks for a long time" | [Receive messages (webhook)](https://developers.line.biz/en/docs/messaging-api/receiving-messages/) |
| Webhook の再送は既定でオフ。重複は `webhookEventId` で見分ける | 同上 |
| 署名は、リクエスト本文とチャネルシークレットから HMAC-SHA256 で作られ、`x-line-signature` ヘッダーで届く | [Verify webhook signature](https://developers.line.biz/en/docs/messaging-api/verify-webhook-signature/) |
| 応答トークンは 1 回限りで、受信から 1 分以内に使う: "Reply tokens can only be used once." "must be used within one minute after receiving the webhook" | [Messaging API reference](https://developers.line.biz/en/reference/messaging-api/#send-reply-message) |
| 1 回の送信はメッセージ 5 件まで。multicast の宛先は 500 件まで | 同上 |
| リトライキー（`X-Line-Retry-Key`）は push / multicast などで使える。reply に付けると 400。受理済みの再送は 409 | [Messaging API reference](https://developers.line.biz/en/reference/messaging-api/#retry-api-request) |
| 上限: テキスト 5000 文字、クイックリプライ 13 個・ラベル 20 文字、ポストバックのデータ 300 文字、Flex の altText 1500 文字、カルーセル 12 個 | [Messaging API reference](https://developers.line.biz/en/reference/messaging-api/) |
| クイックリプライは LINE for iOS / Android で表示される（未対応の端末ではメッセージだけが表示される） | [Use quick replies](https://developers.line.biz/en/docs/messaging-api/using-quick-reply/) |
| 利用者がプロフィール情報の取得に同意していない場合、Webhook にユーザー ID が含まれない | [User consent](https://developers.line.biz/en/docs/messaging-api/user-consent/) |
| 通数に数えられるのは Push / Multicast / Broadcast / Narrowcast。**Reply（応答メッセージ）は数えられない**。通数は送信した人数分 | [Messaging API pricing](https://developers.line.biz/en/docs/messaging-api/pricing/) |
| URL スキーム: 友だち追加 `https://line.me/R/ti/p/{ID}`、共有 `https://line.me/R/share?text={文}`（ID と文は URL エンコードする）。PC 版 LINE では未対応 | [Use LINE URL scheme](https://developers.line.biz/en/docs/messaging-api/using-line-url-scheme/) |
| Messaging API のチャネルは、LINE 公式アカウントを作成して Messaging API を有効にすることで作る（2024-09-04 以降、コンソールから直接は作れない） | [Get started](https://developers.line.biz/en/docs/messaging-api/getting-started/)、[2024-09-04 のお知らせ](https://developers.line.biz/en/news/2024/09/04/no-longer-possible-to-create-messaging-api-channels-from-console/) |
| チャネルアクセストークン（長期）は LINE Developers コンソールの Messaging API タブで発行する | [Channel access token](https://developers.line.biz/en/docs/basics/channel-access-token/) |
| Webhook で応答する場合は、あいさつメッセージと応答メッセージを無効にすることが推奨されている | [Build a bot](https://developers.line.biz/en/docs/messaging-api/building-bot/) |

## 6. LINE 公式アカウントの料金（公式）

出典: [LINE公式アカウント 料金プラン](https://www.lycbiz.com/jp/service/line-official-account/plan/)（ページに更新日の表示なし。追加メッセージ料金は「2026年10月1日に改定」との注記あり）

| プラン | 月額固定費（税別） | 無料メッセージ通数 | 追加メッセージ |
| --- | --- | --- | --- |
| コミュニケーションプラン | 0 円 | 200 通 | 不可 |
| ライトプラン | 5,000 円 | 5,000 通 | 不可 |
| スタンダードプラン | 15,000 円 | 30,000 通 | 従量課金（〜3 円/通） |

同ページの記載: 数えられるのは「メッセージ配信」と Messaging API の Push / Multicast / Broadcast / Narrowcast。
数えられないのは「LINEチャットの送受信、応答メッセージ、あいさつメッセージ、Messaging APIの『Reply API』」。

## 7. 利用者の報告に基づくこと（公式資料には記載なし）

| 内容 | 根拠 | このシステムでの扱い |
| --- | --- | --- |
| `doPost` が ContentService を返すと、LINE の「検証」で「302 Found」のエラーになる | Qiita・teratail などの報告 12 件（2019〜2026 年）。例: [teratail 256515](https://teratail.com/questions/256515)（2020-04-25） | ContentService を使わない |
| HtmlService の出力はリダイレクトされない | Stack Overflow の回答など 5 件。例: [回答 69780530](https://stackoverflow.com/a/69780530)（2021-10-30）、[回答 76058620](https://stackoverflow.com/a/76058620)（2023-04-19） | `doPost` は既定で `HtmlService.createHtmlOutput('OK')` を返す |
| `doPost` が何も返さなくても、LINE の「検証」は成功する | [teratail 256515](https://teratail.com/questions/256515)（2020-04-25）、[Qiita の記事](https://qiita.com/4geru/items/5e5e23d6540beed4adc0)（2026-10-01、2026-11-22 更新） | 上の方式で 200 にならなかった場合の切り替え先。「③ Webhook URL を LINE に設定」のときに LINE の疎通確認 API で確かめ、自動で切り替える |
| Apps Script の中では HTTP ヘッダーを読めない（＝署名を検証できない） | Google 社員の回答 [31751013](https://stackoverflow.com/a/31751013)（2015-07-31）、機能要望 [Issue 67764685](https://issuetracker.google.com/issues/67764685)（2017-10-13 登録、未対応） | Webhook URL に付けた鍵で照合する |
| 書式なしテキストのセルでも、"=" で始まる値は数式として実行される。アポストロフィを付ければ文字として保存される | [GitHub の検証報告](https://github.com/vednemesicnik/cz.vednemesicnik/issues/942)（2026-11-03。要約経由で確認） | 書式に頼らず、アポストロフィを付けて書き込む。利用者の入力はさらに全角へ置き換える |
| `async function doPost` は使えない（戻り値が対応していない型になる） | Stack Overflow の報告 4 件（2021〜2024 年）。例: [回答 68880479](https://stackoverflow.com/a/68880479)（2021-08-22） | すべて同期処理で実装 |
| 書式なしテキストのセルに入力した日付は、文字列として取得される | [Qiita の検証記事](https://qiita.com/sakaimo/items/26086e36d31f726bda13)（2020-05-24） | セットアップでシート全体を書式なしテキストにする。日付型で入っていても読み取れるようにしてある |

## 8. 資料から確認できなかったこと

- LINE が Webhook の応答のリダイレクト（3xx）をたどるかどうか（公式資料に記載なし）。
- HtmlService を返したとき、または何も返さなかったときに、LINE から見て確実に 200 になるか（上記のとおり報告のみ）。
  このためセットアップ時に LINE の疎通確認 API（[Test webhook endpoint](https://developers.line.biz/en/reference/messaging-api/#test-webhook-endpoint)）で実際のステータスを確かめ、200 になる返し方を選ぶようにしています。
- 無効なメッセージで応答 API が 400 を返したとき、応答トークンが消費されるかどうか（カード表示が拒否されたときのテキスト再送は、消費されない前提の「試み」です）。
- Flex Message のテキストに空文字を指定できるかどうか（このシステムは空のテキストを作りません）。
- 公開状態を指定しない `FormApp.create(title)` で作ったフォームが、現在も既定で公開されるかどうか（このシステムは明示的に公開します）。
- 未公開・受付停止中のフォームや、必須の設問が未回答の状態で、スクリプトからの `submit()` が成功するかどうか。
- スクリプトロックを待っている間に他の実行が書き込んだ内容を、ロック取得後の読み込みで必ず取得できるかどうか
  （Apps Script は読み込みを先読みキャッシュすることがある。このシステムはロック取得直後に `SpreadsheetApp.flush()` を呼んでいるが、
  それで読み込みのキャッシュも更新されるかは公式資料で確認できていない）。
- `Form.getResponses(timestamp)` が、指定した時刻ちょうどの回答を含むかどうか（含む・含まないのどちらでも正しく動くように作っている）。
- スクリプトから送信できる回答数の 1 日あたりの上限（割り当ての一覧に記載なし）。

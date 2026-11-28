/**
 * Google フォームの操作（Apps Script の Forms サービス = FormApp を使う）。
 *
 * 出典（2026-11-28 に確認）:
 *   - https://developers.google.com/apps-script/reference/forms/form
 *       createResponse() / deleteResponse(id) / getResponses(timestamp) / setPublished(enabled) など
 *   - https://developers.google.com/apps-script/reference/forms/form-response
 *       submit() は回答を保存する。toPrefilledUrl() は事前入力済みの URL を返す
 *   - https://developers.google.com/apps-script/reference/forms/multiple-choice-item
 *       createResponse(response) は、選択肢にない値を渡すと例外を投げる
 *   - https://developers.google.com/workspace/forms/api/guides/compare-rest-apps-script
 *       Forms の REST API は「回答の送信」に対応していない（Apps Script の FormApp だけができる）
 *
 * フォーム上の項目は「設問タイトル」で対応づける。タイトルを変えなければ、
 * 管理者がフォームに設問や説明を自由に追加しても連携は壊れない。
 */

import type { FormGateway, FormInfo, FormItemSpec, FormResponseRecord, FormSpec } from '../core/ports';

type Form = GoogleAppsScript.Forms.Form;
type Item = GoogleAppsScript.Forms.Item;
type ItemResponse = GoogleAppsScript.Forms.ItemResponse;

/** 事前入力 URL のテンプレートを作るときに、記述式の設問へ仮に入れる目印。 */
function sentinel(index: number): string {
  return 'LAKPH' + index + 'X';
}

export class FormAppGateway implements FormGateway {
  private readonly opened: Record<string, Form> = {};

  private open(formId: string): Form {
    const cached = this.opened[formId];
    if (cached) return cached;
    const form = FormApp.openById(formId);
    this.opened[formId] = form;
    return form;
  }

  private findItem(items: Item[], title: string): Item | null {
    for (const item of items) {
      if (item.getTitle() === title) return item;
    }
    return null;
  }

  private choiceValues(item: Item): string[] | null {
    const type = item.getType();
    if (type === FormApp.ItemType.MULTIPLE_CHOICE) return item.asMultipleChoiceItem().getChoices().map((c) => c.getValue());
    if (type === FormApp.ItemType.LIST) return item.asListItem().getChoices().map((c) => c.getValue());
    return null;
  }

  private setChoiceValues(item: Item, values: string[]): void {
    const type = item.getType();
    if (type === FormApp.ItemType.MULTIPLE_CHOICE) item.asMultipleChoiceItem().setChoiceValues(values);
    else if (type === FormApp.ItemType.LIST) item.asListItem().setChoiceValues(values);
  }

  /** 設問の種類に合わせて回答を作る。対応していない種類の設問には回答できない。 */
  private itemResponse(item: Item, value: string): ItemResponse {
    const type = item.getType();
    if (type === FormApp.ItemType.TEXT) return item.asTextItem().createResponse(value);
    if (type === FormApp.ItemType.PARAGRAPH_TEXT) return item.asParagraphTextItem().createResponse(value);
    if (type === FormApp.ItemType.MULTIPLE_CHOICE) return item.asMultipleChoiceItem().createResponse(value);
    if (type === FormApp.ItemType.LIST) return item.asListItem().createResponse(value);
    throw new Error('設問「' + item.getTitle() + '」の種類には対応していません（記述式・段落・ラジオボタン・プルダウンのいずれかにしてください）。');
  }

  private addItem(form: Form, spec: FormItemSpec): void {
    if (spec.type === 'choice') {
      form.addMultipleChoiceItem().setTitle(spec.title).setChoiceValues(spec.choices && spec.choices.length > 0 ? spec.choices : ['-']);
      return;
    }
    const item = spec.type === 'paragraph' ? form.addParagraphTextItem() : form.addTextItem();
    item.setTitle(spec.title);
    if (spec.helpText !== undefined && spec.helpText !== '') item.setHelpText(spec.helpText);
  }

  /**
   * 新しく作ったフォームを公開状態にする。
   * 公開の仕組みに対応したフォームでは、公開していないと回答者がアクセスできない。
   */
  private publish(form: Form): void {
    try {
      if (form.supportsAdvancedResponderPermissions() && !form.isPublished()) form.setPublished(true);
    } catch (err) {
      console.warn('フォームの公開状態を確認できませんでした: ' + String(err));
    }
  }

  /** 公開状態でフォームを作る。公開状態を指定する作り方に失敗したら、指定なしで作ってから公開する。 */
  private createPublished(title: string): Form {
    try {
      return FormApp.create(title, true);
    } catch (err) {
      console.warn('公開状態を指定したフォームの作成に失敗したため、指定なしで作成します: ' + String(err));
      return FormApp.create(title);
    }
  }

  private optional(what: string, fn: () => unknown): void {
    try {
      fn();
    } catch (err) {
      console.warn('フォームの設定（' + what + '）を変更できませんでした: ' + String(err));
    }
  }

  ensureForm(spec: FormSpec, existingFormId: string): FormInfo {
    let form: Form;
    if (existingFormId !== '') {
      form = this.open(existingFormId);
    } else {
      form = this.createPublished(spec.title);
      this.opened[form.getId()] = form;
      const created = form;
      // 以下は見た目や補助的な設定なので、どれかに失敗してもフォームの作成自体は続ける
      this.optional('説明', () => created.setDescription(spec.description));
      this.optional('確認メッセージ', () => created.setConfirmationMessage(spec.confirmationMessage));
      this.optional('メールアドレスの収集', () => created.setCollectEmail(false));
      this.optional('回答の編集', () => created.setAllowResponseEdits(false));
      this.optional('別の回答を送信のリンク', () => created.setShowLinkToRespondAgain(false));
      this.publish(form);
    }

    // 足りない設問を追加し、選択式の設問には足りない選択肢を補う（既存のものは消さない）
    let items = form.getItems();
    let added = false;
    for (const itemSpec of spec.items) {
      const found = this.findItem(items, itemSpec.title);
      if (!found) {
        this.addItem(form, itemSpec);
        added = true;
        continue;
      }
      if (itemSpec.type === 'choice') {
        const current = this.choiceValues(found);
        if (current !== null) {
          const missing = (itemSpec.choices ?? []).filter((c) => current.indexOf(c) < 0);
          if (missing.length > 0) this.setChoiceValues(found, current.concat(missing));
        }
      }
    }
    if (added) items = form.getItems();

    return {
      formId: form.getId(),
      publishedUrl: form.getPublishedUrl(),
      editUrl: form.getEditUrl(),
      prefillTemplate: this.prefillTemplate(form, items, spec),
    };
  }

  /**
   * 事前入力 URL のテンプレートを作る。
   *
   * 各設問に目印の値を入れた回答から toPrefilledUrl() で URL を作り、
   * その URL の中の目印を {key} というプレースホルダーに置き換える。
   * 作れなかった場合は空文字を返す（呼び出し側がログに残す）。
   */
  private prefillTemplate(form: Form, items: Item[], spec: FormSpec): string {
    try {
      const response = form.createResponse();
      const marks: { value: string; key: string }[] = [];
      spec.items.forEach((itemSpec, index) => {
        const item = this.findItem(items, itemSpec.title);
        if (!item) return;
        const choices = this.choiceValues(item);
        // 選択式の設問には選択肢にある値しか入れられないので、先頭の選択肢を目印にする
        const value = choices === null ? sentinel(index) : choices[0];
        if (value === undefined) return;
        response.withItemResponse(this.itemResponse(item, value));
        marks.push({ value, key: itemSpec.key });
      });

      const url = response.toPrefilledUrl();
      const at = url.indexOf('?');
      if (at < 0) return '';
      const used: Record<string, boolean> = {};
      const params = url
        .slice(at + 1)
        .split('&')
        .map((pair) => {
          const eq = pair.indexOf('=');
          if (eq < 0 || pair.slice(0, eq).indexOf('entry.') !== 0) return pair;
          let decoded: string;
          try {
            decoded = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
          } catch (_err) {
            return pair;
          }
          for (const mark of marks) {
            if (mark.value === decoded && !used[mark.key]) {
              used[mark.key] = true;
              return pair.slice(0, eq) + '={' + mark.key + '}';
            }
          }
          return pair;
        });
      // 目印を入れた設問がすべてプレースホルダーになっていなければ、信頼できないので使わない
      for (const mark of marks) {
        if (!used[mark.key]) return '';
      }
      if (marks.length === 0) return '';
      return url.slice(0, at) + '?' + params.join('&');
    } catch (err) {
      console.warn('事前入力 URL を作成できませんでした: ' + String(err));
      return '';
    }
  }

  submitResponse(formId: string, values: Record<string, string>): string {
    const form = this.open(formId);
    const items = form.getItems();
    const response = form.createResponse();
    for (const title of Object.keys(values)) {
      const item = this.findItem(items, title);
      if (!item) throw new Error('フォームに設問「' + title + '」がありません。');
      response.withItemResponse(this.itemResponse(item, values[title] as string));
    }
    const id = response.submit().getId();
    if (typeof id !== 'string' || id === '') throw new Error('フォームへ送信しましたが、回答 ID を取得できませんでした。');
    return id;
  }

  deleteResponse(formId: string, responseId: string): void {
    this.open(formId).deleteResponse(responseId);
  }

  setAccepting(formId: string, accepting: boolean): void {
    const form = this.open(formId);
    // 未公開のフォームで受付を開始しようとすると例外になるため、先に公開する
    if (accepting) this.publish(form);
    form.setAcceptingResponses(accepting);
  }

  listResponses(formId: string, sinceMs: number): FormResponseRecord[] {
    const form = this.open(formId);
    const responses = sinceMs > 0 ? form.getResponses(new Date(sinceMs)) : form.getResponses();
    const out: FormResponseRecord[] = [];
    for (const response of responses) {
      const id = response.getId();
      const timestamp = response.getTimestamp();
      if (!id || !timestamp) continue;
      const values: Record<string, string> = {};
      for (const itemResponse of response.getItemResponses()) {
        const answer: unknown = itemResponse.getResponse();
        values[itemResponse.getItem().getTitle()] = Array.isArray(answer) ? answer.join(', ') : String(answer === null || answer === undefined ? '' : answer);
      }
      out.push({ id, timestampMs: timestamp.getTime(), values });
    }
    out.sort((a, b) => a.timestampMs - b.timestampMs);
    return out;
  }
}

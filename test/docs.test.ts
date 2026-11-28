import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { MESSAGE_DEFAULTS } from '../src/core/messages';
import { LABEL_MAX } from '../src/core/line/limits';
import { SETTING_DEFS, parseSettings } from '../src/core/settings';
import { renderConfigurationDoc, renderMessagesDoc } from '../src/node/docgen';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('ドキュメントと定義の整合', () => {
  it('設定リファレンスと文面一覧は、定義から生成した内容と一致している（npm run docs のし忘れがない）', () => {
    expect(readFileSync(join(ROOT, 'docs', 'configuration.md'), 'utf8')).toBe(renderConfigurationDoc());
    expect(readFileSync(join(ROOT, 'docs', 'messages.md'), 'utf8')).toBe(renderMessagesDoc());
  });

  it('設定の既定値は、選べる値の中にあり、警告なしで読める', () => {
    const raw: Record<string, string> = {};
    for (const def of SETTING_DEFS) {
      raw[def.key] = def.def;
      if (def.options) expect(def.options).toContain(def.def);
    }
    expect(parseSettings(raw).warnings).toEqual([]);
    expect(new Set(SETTING_DEFS.map((d) => d.key)).size).toBe(SETTING_DEFS.length);
  });

  it('選べる値はどれも、警告なしで読める', () => {
    for (const def of SETTING_DEFS) {
      for (const option of def.options ?? []) {
        expect(parseSettings({ [def.key]: option }).warnings).toEqual([]);
      }
    }
  });

  it('ボタン名の既定の文面は、LINE のラベルの上限（20 文字）に収まっている', () => {
    for (const key of Object.keys(MESSAGE_DEFAULTS)) {
      if (key.indexOf('menu.') === 0 || (key.indexOf('button.') === 0 && key !== 'button.formSuffix')) {
        expect((MESSAGE_DEFAULTS[key] as string).length).toBeLessThanOrEqual(LABEL_MAX);
      }
    }
  });
});

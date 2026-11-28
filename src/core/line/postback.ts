/**
 * ポストバックデータ（ボタンを押したときに届く文字列）の組み立てと解釈。
 * 形式は "a=ans&e=E0001&c=%E5%87%BA%E5%B8%AD" のようなクエリ文字列。
 */

export type PostbackParams = Record<string, string>;

export function encodePostback(params: PostbackParams): string {
  const parts: string[] = [];
  for (const key of Object.keys(params)) {
    parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(params[key] as string));
  }
  return parts.join('&');
}

/** 解釈できない文字列は空のオブジェクトにする（例外は投げない）。 */
export function decodePostback(data: string): PostbackParams {
  const out: PostbackParams = {};
  if (typeof data !== 'string' || data === '') return out;
  for (const part of data.split('&')) {
    const at = part.indexOf('=');
    if (at <= 0) continue;
    try {
      out[decodeURIComponent(part.slice(0, at))] = decodeURIComponent(part.slice(at + 1));
    } catch (_err) {
      return {};
    }
  }
  return out;
}

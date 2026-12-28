// 小模型寫長 JSON，常壞在一兩個括號或引號。整天退回重寫要等好幾分鐘，這裡把還完整的項目一個個撿回來。
import type { Spec } from './engine.ts';
import { DAY, isObj } from './trip.ts';

const parse = (s: string): unknown => { try { return JSON.parse(s); } catch { return undefined; } };
/** 從 { 找到對應的 }，回傳它後面的位置；沒有收尾回 -1 */
export function closing(s: string, i: number) {
  let d = 0, q = false;
  for (; i < s.length; i++) { const c = s[i]; if (q) { if (c === '\\') i++; else if (c === '"') q = false; } else if (c === '"') q = true; else if (c === '{') d++; else if (c === '}' && !--d) return i + 1; }
  return -1;
}
function objects(s: string, i: number) {
  const out: object[] = [];
  for (;;) {
    i += /^[\s,()[\]}]*/.exec(s.slice(i))![0].length; // 多的、少的、寫成圓的括號都跳過
    const e = s[i] === '{' ? closing(s, i) : -1; if (e < 0) return out;
    const o = parse(s.slice(i, e)); if (isObj(o)) out.push(o); i = e;
  }
}
const isList = (x: Spec): x is [Spec] => Array.isArray(x);
export function salvageDay(s: string): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(DAY)) {
    const m = new RegExp(`"${key}"\\s*:\\s*`).exec(s); if (!m) continue;
    const at = m.index + m[0].length, rest = s.slice(at);
    if (spec === 's') { const t = /^"((?:[^"\\]|\\.)*)"/.exec(rest); if (t) out[key] = t[1]; }
    else if (isList(spec) && spec[0] === 's') { const t = [...(/^\[([^\]]*)/.exec(rest)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map(x => x[1]); if (t.length) out[key] = t; }
    else if (typeof spec !== 'string') { const a = objects(s, at); if (a.length) out[key] = isList(spec) ? a : a[0]; }
  }
  return out.slots ? out : undefined;
}
/** JSON 壞在哪裡，講給模型聽 */
export function where(s: string): string {
  try { JSON.parse(s); return ''; } catch (e) { const p = /position (\d+)/.exec((e as Error).message), at = p ? +p[1] : s.length; return `壞在「…${s.slice(Math.max(0, at - 40), at)}」後面`; }
}

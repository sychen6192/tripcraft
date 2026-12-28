import { isObj, type Op } from './trip.ts';

// 文字協定：模型在對話文字後面接 <trip-ops>，一行一個 JSON。邊串流邊讀，湊齊一個就套用一個。
// 給沒有（或不穩）tool calling 的模型，以及 artifact 用；換任何一家的模型都能跑。
const OPEN = '<trip-ops>', CLOSE = '</trip-ops>';
const parse = (s: string): unknown => { try { return JSON.parse(s); } catch { return null; } };

export class OpsStream {
  inside = false; count = 0; private pos = 0; private onOp: (op: Op) => void;
  constructor(onOp: (op: Op) => void) { this.onOp = onOp; }
  /** 每次傳「到目前為止的全文」，回傳可以顯示的對話文字 */
  feed(text: string, end = false): string {
    for (;;) {
      if (!this.inside) { const i = text.indexOf(OPEN, this.pos); if (i < 0) break; this.inside = true; this.pos = i + OPEN.length; }
      const b = text.indexOf('{', this.pos), c = text.indexOf(CLOSE, this.pos);
      if (c >= 0 && (b < 0 || c < b)) { this.inside = false; this.pos = c + CLOSE.length; continue; }
      if (b < 0) break;
      const e = closing(text, b);
      if (e < 0) { if (end) for (const l of text.slice(b).split('\n').slice(1)) if (parse(l.trim())) this.run(l.trim()); break; }
      this.run(text.slice(b, e)); this.pos = e;
    }
    let prose = text.replace(/<trip-ops>[\s\S]*?(<\/trip-ops>|$)/g, '');
    if (!end) for (let k = Math.min(OPEN.length - 1, prose.length); k; k--) if (OPEN.startsWith(prose.slice(-k))) { prose = prose.slice(0, -k); break; }
    return prose.replace(/```\w*\s*```/g, '').trim();
  }
  private run(src: string) {
    const op = parse(src) ?? parse(src.replace(/[\n\r\t]+/g, ' ').replace(/,\s*([}\]])/g, '$1'));
    if (isObj(op)) { this.count++; this.onOp(op as Op); }
  }
}
function closing(s: string, i: number) {
  let d = 0, q = false;
  for (; i < s.length; i++) { const c = s[i]; if (q) { if (c === '\\') i++; else if (c === '"') q = false; } else if (c === '"') q = true; else if (c === '{') d++; else if (c === '}' && !--d) return i + 1; }
  return -1;
}

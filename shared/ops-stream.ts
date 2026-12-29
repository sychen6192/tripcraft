import { closing, salvageDay } from './salvage.ts';
import { isObj, type Op } from './trip.ts';

// 文字協定：模型在對話文字後面接 <trip-ops>，一行一個 JSON。邊串流邊讀，湊齊一個就套用一個。
// 給沒有（或不穩）tool calling 的模型，以及 artifact 用；換任何一家的模型都能跑。
const OPEN = '<trip-ops>', CLOSE = '</trip-ops>', NEXT_OP = /\n(?=\s*\{\s*"(?:set|insert|remove|reset|chips|ledger)")/;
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
      if (e < 0) {
        // 括號對不起來：不是還沒寫完，就是寫壞了。有收尾標籤代表寫完了，一個個拆開來救；沒有的話最後那個當作被截斷，留給它重寫
        if (end) { const all = text.slice(b, c < 0 ? undefined : c).split(NEXT_OP); all.forEach((x, i) => this.run(x.trim(), c >= 0 || i < all.length - 1)); this.inside = c < 0; }
        break;
      }
      this.run(text.slice(b, e)); this.pos = e;
    }
    let prose = text.replace(/<trip-ops>[\s\S]*?(<\/trip-ops>|$)/g, '');
    if (!end) for (let k = Math.min(OPEN.length - 1, prose.length); k; k--) if (OPEN.startsWith(prose.slice(-k))) { prose = prose.slice(0, -k); break; }
    return prose.replace(/```\w*\s*```/g, '').trim();
  }
  private run(src: string, whole = true) {
    const op = parse(src) ?? parse(src.replace(/[\n\r\t]+/g, ' ').replace(/,\s*([}\]])/g, '$1')) ?? (whole ? broken(src) : null);
    if (isObj(op)) { this.count++; this.onOp(op as Op); }
  }
}
/** 一整天的資料壞了一角：撿得回來就用 */
function broken(src: string): unknown {
  const m = /^\{\s*"(set|insert)"\s*:\s*"day"\s*,\s*"n"\s*:\s*"?(\d+)/.exec(src), value = m && salvageDay(src);
  return value ? { [m[1]]: 'day', n: +m[2], value } : null;
}

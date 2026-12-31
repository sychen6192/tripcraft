// 路線圖怎麼擺：座標換成畫面上的位置，放得下的站寫上名字。畫出來的是 web/Route.tsx。
import { engine } from './engine.ts';
import type { Trip } from './trip.ts';

/** 一站在圖上的位置。day、slot 是第幾天的第幾站（slot 從 0 算），n 是全程第幾站 */
export interface Spot { key: string; day: number; slot: number; n: number; name: string; x: number; y: number }
/** 站名寫在哪：左上角 */
export interface Tag { key: string; text: string; x: number; y: number }

/** 一度切成幾格，一格大約 11 公尺 */
const GRID = 10_000;
/** 圖上最少看得到幾格寬。都在同一棟樓的不要放大到像是跑了很遠 */
const LEAST = 20;
/** 每一站離第一站多遠。只跟第一站比：後面再多排幾天，前面算好的也不會變，畫面上只要整張縮小、移動。
    東西向走近的那一邊：東京到夏威夷要往東畫，不是繞過歐洲。day 是只要這一天的 */
export function spots(t: Trip, day?: number): Spot[] {
  const all = engine.collectPoints(t), home = all[0]; if (!home) return []; const k = Math.cos((home.lat * Math.PI) / 180), east = (lng: number) => ((lng - home.lng + 540) % 360) - 180;
  return all.filter(p => !day || p.day === day).map(p => ({ key: `${p.day}-${p.slot}`, day: p.day, slot: p.slot, n: p.n, name: p.name, x: Math.round(east(p.lng) * k * GRID), y: Math.round((home.lat - p.lat) * GRID) }));
}
/** 剛好放進 w × h，上下留 pad，左右留 side：先乘 s，再移 x、y */
export function fitIn(pts: Spot[], w: number, h: number, pad: number, side = pad): { s: number; x: number; y: number } {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), x0 = Math.min(...xs), y0 = Math.min(...ys), dx = Math.max(...xs) - x0, dy = Math.max(...ys) - y0, s = Math.min((w - side * 2) / Math.max(dx, LEAST), (h - pad * 2) / Math.max(dy, LEAST));
  return { s, x: (w - dx * s) / 2 - x0 * s, y: (h - dy * s) / 2 - y0 * s };
}

/** 寫號碼的時候，兩站太近會疊在一起看不出是幾號。各讓一步到至少隔 min，離邊框留 edge；本來就夠遠的不動 */
export function apart(pts: Spot[], min: number, w: number, h: number, edge: number): Spot[] {
  const out = pts.map(p => ({ ...p })), put = (p: Spot, x: number, y: number) => { p.x = Math.min(Math.max(p.x + x, edge), w - edge); p.y = Math.min(Math.max(p.y + y, edge), h - edge); };
  for (let n = 0, hit = true; hit && n < 80; n++) {
    hit = false;
    out.forEach((a, i) => out.slice(i + 1).forEach((b, j) => {
      const d = Math.hypot(b.x - a.x, b.y - a.y); if (d > min - 0.5) return; hit = true;
      const [ux, uy] = d > 0.5 ? [(b.x - a.x) / d, (b.y - a.y) / d] : [Math.cos(i + j), Math.sin(i + j)], by = (min - d) / 2; put(a, -ux * by, -uy * by); put(b, ux * by, uy * by); // 同一個地方就隨便挑一邊，每次挑的都一樣
    }));
  }
  return out;
}

/** 幾個字寬：中文一個字，英文、數字大約半個 */
const wide = (s: string) => [...s].reduce((n, c) => n + (c.codePointAt(0)! > 0x2e7f ? 1 : 0.58), 0);
/** 圖上只寫得下短的：「臺南國家美術館（原南美館 2 館）」寫「臺南國家美術館」 */
export function brief(name: string): string {
  const s = name.replace(/[（(][^）)]*[）)]/g, '').split(/\s*[・/／|｜]\s*/)[0].trim(); if (wide(s) <= 8) return s;
  let out = ''; for (const c of s) { if (wide(out + c) > 7) break; out += c; } return out.trim() + '…';
}
/** 直線有沒有穿過這一塊 */
function crosses(a: Spot, b: Spot, x: number, y: number, w: number, h: number): boolean {
  let t0 = 0, t1 = 1; const dx = b.x - a.x, dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - x], [dx, x + w - a.x], [-dy, a.y - y], [dy, y + h - a.y]]) { if (!p) { if (q < 0) return false; } else if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p); }
  return t0 <= t1;
}
/** 接下來要去的那一站外面那一圈有多大，跟 styles.css 的 .halo 一樣 */
const HALO = 15;
/** 哪幾站寫得下名字：接下來要去的先挑，再來是每天的第一站，依序試右、左、上、下，會疊到別的字、站、線，或超出去的就不寫；圓點疊在一起的只寫一個。
    pts 已經是畫面上的位置，em 是一個字多大，r 是站的圓點多大，next 是畫得比較大的那一站 */
export function tags(pts: Spot[], w: number, h: number, em: number, r = 6, next?: string): Tag[] {
  const out: (Tag & { w: number; p: Spot })[] = [], tall = em * 1.2, size = (p: Spot) => (p.key === next ? HALO : r), rank = (p: Spot, i: number) => (p.key === next ? 0 : first(p, i) ? 1 : 2), lines = pts.flatMap((p, i) => (pts[i + 1]?.day === p.day ? [[p, pts[i + 1]] as const] : [])), first = (p: Spot, i: number) => pts[i - 1]?.day !== p.day;
  for (const p of [0, 1, 2].flatMap(n => pts.filter((p, i) => rank(p, i) === n))) {
    const text = brief(p.name), len = wide(text) * em, gap = size(p) + 4; if (!text || out.some(o => Math.hypot(o.p.x - p.x, o.p.y - p.y) < r * 2)) continue; // 兩個點疊在一起，寫兩個名字也看不出哪個是哪個
    const at = [[p.x + gap, p.y - tall / 2], [p.x - gap - len, p.y - tall / 2], [p.x - len / 2, p.y - gap - tall + 2], [p.x - len / 2, p.y + gap - 2]].find(([x, y]) => x >= 4 && y >= 4 && x + len <= w - 4 && y + tall <= h - 4
      && !out.some(o => x < o.x + o.w + 6 && x + len + 6 > o.x && y < o.y + tall + 1 && y + tall + 1 > o.y)
      && !pts.some(q => { const r = size(q); return q.x > x - r - 1 && q.x < x + len + r + 1 && q.y > y - r && q.y < y + tall + r; })
      && !lines.some(([a, b]) => crosses(a, b, x - 2, y, len + 4, tall)));
    if (at) out.push({ key: p.key, text, x: at[0], y: at[1], w: len, p });
  }
  return out.map(({ key, text, x, y }) => ({ key, text, x, y }));
}

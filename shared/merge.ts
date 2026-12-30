// 同一天兩邊都改過，合在一起。手動的、AI 寫的都是「整天換掉」，沒看到別人剛改的就送出去，會把他的蓋掉。
// 所以每一個都帶著 was：改之前這天叫什麼、有哪幾站，這次各動了哪幾欄。套的時候只換真的動過的，其他照現在的。
// 沒有人同時改的話，結果一定跟他要的那一天一樣。主機和每一台都各自算，答案要一樣，所以只能看傳進來的東西。
import { byTime, fitDay, ride } from './edit.ts';
import type { Day, Slot } from './trip.ts';

/** 第一列是那一天：主題，後面接動過的欄位。之後一站一列：名字，後面接動過的欄位 */
export type Was = string[][];
type Obj = Record<string, any>;

/** 比內容，不管欄位的順序：主機存的和這台的順序不一定一樣 */
export const flat = (x: unknown) => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
/** 外面送來的，形狀不對就當作沒有 */
export const asWas = (x: unknown): Was | null => (Array.isArray(x) && x.length && x.length < 100 && x.every(r => Array.isArray(r) && r.length && r.length < 60 && r.every(s => typeof s === 'string')) ? (x as Was) : null);

/** 同名的照順序編號：早上從飯店出發、晚上回飯店，是兩站 */
const ids = (names: string[]) => { const n = new Map<string, number>(); return names.map(x => { const c = n.get(x) ?? 0; n.set(x, c + 1); return `${x}\n${c}`; }); };
const named = (d: Day) => d.slots.map(s => s.name ?? ''), of = (d: Day) => ids(named(d));
/** 這幾個不能當成「動過的欄位」：站有哪些另外算，名字換了就當作另一站，日期是推出來的 */
const APART = ['slots', 'name', 'date'];
const changed = (a: Obj, b: Obj) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !APART.includes(k) && flat(a[k]) !== flat(b[k]));
const take = <T extends Obj>(to: T, from: Obj, keys: string[]): T => { for (const k of keys) if (!APART.includes(k)) { if (Object.hasOwn(from, k)) (to as Obj)[k] = from[k]; else delete to[k]; } return to; };

/** 記下改之前的樣子，和改了什麼 */
export function seen(before: Day, after: Day = before): Was {
  const now = new Map(of(after).map((k, i) => [k, after.slots[i]]));
  return [[before.theme ?? '', ...changed(before, after)], ...of(before).map((k, i) => { const s = before.slots[i], x = now.get(k); return [s.name ?? '', ...(x ? changed(s, x) : [])]; })];
}

const hits = (d: Day, was: Was) => { const all = new Set(named(d)); return new Set(was.slice(1).map(r => r[0]).filter(x => all.has(x))).size; };
/** 他說的第 n 天（從 0 算）現在是第幾天：別人加了一天、拿掉一天，就不是原本那一天了。主題一樣的先算，再看留著幾站，一樣多挑最近的 */
export function find(days: Day[], n: number, was: Was): number {
  const score = (d: Day) => ((d.theme ?? '') === was[0][0] ? 1000 : 0) + hits(d, was); let at = n, best = days[n] ? score(days[n]) : 0;
  days.forEach((d, i) => { const s = score(d); if (s > best || (s === best && s && Math.abs(i - n) < Math.abs(at - n))) { at = i; best = s; } }); return at;
}
/** 是不是他說的那一天。要拿掉一天之前先確定，別人已經拿掉的話，不能換成拿掉另外一天。主題不一樣、或一半以上的站對不上，就不算 */
export const isDay = (d: Day | undefined, was: Was) => { if (!d || (d.theme && was[0][0] && d.theme !== was[0][0])) return false; const most = Math.max(new Set(named(d)).size, new Set(was.slice(1).map(r => r[0])).size); return !most || hits(d, was) * 2 > most; };

/** now 是現在的，mine 是他要的 */
export function merge(now: Day, mine: Day, was: Was): Day {
  const [head, ...rows] = was, W = ids(rows.map(r => r[0])), N = of(now), M = of(mine), did = new Map(W.map((k, i) => [k, rows[i].slice(1)]));
  const at = (list: string[], d: Day) => new Map(list.map((k, i) => [k, { s: d.slots[i], from: list[i - 1] }])), cur = at(N, now), his = at(M, mine);
  // 原本就有的，一邊拿掉就是拿掉；新加的都留著
  const stay = (k: string) => !did.has(k) || (cur.has(k) && his.has(k));
  // 他換過順序就照他的，不然照現在的。另一邊多的，接在它原本的前一站後面；兩邊都加在那裡的話，先加的在前面
  const turned = M.filter(k => did.has(k)).join() !== W.filter(k => his.has(k)).join(), [main, side] = turned ? [M, N] : [N, M], out = main.filter(stay);
  side.forEach((k, i) => { if (!stay(k) || out.includes(k)) return; let p = i; while (p-- && !out.includes(side[p])); let to = p < 0 ? 0 : out.indexOf(side[p]) + 1; while (!turned && to < out.length && !did.has(out[to]) && !his.has(out[to])) to++; out.splice(to, 0, k); });
  const list = byTime(out.map(k => { const a = cur.get(k), b = his.get(k), f = did.get(k); return { k, a, b, f, s: (f && a && b ? take({ ...a.s }, b.s, f) : { ...(b ?? a)!.s }) as Slot }; }), x => x.s);
  // 怎麼去要看上一站是誰：哪一邊寫的時候上一站就是這個，用那一邊的。都不是就重新估
  list.forEach(({ a, b, f, s }, i) => {
    const from = list[i - 1], x = a?.from === from?.k && a, y = b?.from === from?.k && b, way = y && (!x || !f || f.includes('transport')) ? y.s.transport : x ? x.s.transport : from && ride(from.s, s);
    if (way) s.transport = way; else delete s.transport;
  });
  const d = take({ ...now, slots: list.map(x => x.s) }, mine, head.slice(1)), same = (x: Day) => flat({ ...x, date: 0 }) === flat({ ...d, date: 0 }); return same(mine) ? mine : same(now) ? now : fitDay(d); // 兩邊的時間會撞在一起，後面的往後推
}

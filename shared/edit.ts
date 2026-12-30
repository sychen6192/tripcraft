// 不經過 AI 的修改：拖拉順序、改時間、加減景點。都是純函式，拿現在的行程算出要送的 Op，照樣走 applyOp。
import { engine } from './engine.ts';
import type { Day, Op, Slot, Trip } from './trip.ts';

const two = (n: number) => String(n).padStart(2, '0'), clock = (m: number) => `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`, up5 = (m: number) => Math.ceil(m / 5) * 5;
/** 這一站幾點到幾點（分鐘）。沒寫結束就當一小時；沒寫時間是 null */
export function span(s: Slot): { from: number; to: number; open: boolean } | null {
  const r = engine.parseTimeRanges(s.time)[0], a = engine.parseStart(s.time);
  return r ? { from: r[0], to: r[1], open: false } : a === null ? null : { from: a, to: a + 60, open: true };
}
export const timeText = (from: number, to: number, open = false) => (open ? clock(from) : `${clock(from)}–${clock(to)}`);

const rad = Math.PI / 180;
function km(a: Slot, b: Slot): number | null {
  if ([a.lat, a.lng, b.lat, b.lng].some(x => typeof x !== 'number')) return null;
  const h = Math.sin(((b.lat! - a.lat!) * rad) / 2) ** 2 + Math.cos(a.lat! * rad) * Math.cos(b.lat! * rad) * Math.sin(((b.lng! - a.lng!) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
/** 換了上一站，交通方式要重寫。先用直線距離估，伺服器查到真的路線再換掉 */
export function ride(from: Slot, to: Slot): Slot['transport'] | undefined {
  const d = km(from, to); if (d === null) return undefined;
  const walk = Math.max(1, Math.round((d * 1.3 * 60) / 4.8));
  return walk <= 20 ? { mode: '步行', duration: `約 ${walk} 分鐘` } : { mode: '計程車或開車', duration: `約 ${up5((d * 1.4 * 60) / 28 + 4)} 分鐘` };
}

/** 照新的順序排好：上一站換了的重算交通，時間撞到的往後推。starts 是每個位置想要的開始時間，null 是接在上一站後面 */
function arrange(day: Day, slots: Slot[], starts: (number | null)[]): Day {
  const before = new Map(day.slots.map((s, i) => [s, day.slots[i - 1]])), first = Math.min(...day.slots.map(s => span(s)?.from ?? Infinity)); let free: number | null = null;
  const meals = (day.dining ?? []).flatMap((m: any) => { const r = engine.parseTimeRanges(m.time)[0], a = engine.parseStart(m.time); return r ? [r] : a === null ? [] : [[a, a + 60] as [number, number]]; });
  return { ...day, slots: slots.map((old, i) => {
    const s = { ...old }, prev = slots[i - 1];
    if (!before.has(old) || before.get(old) !== prev) { const t = prev && ride(prev, s); if (t) s.transport = t; else delete s.transport; }
    const r = span(old); if (!r && starts[i] !== null) return s; // 本來就沒寫時間的，不替他編一個
    const stay = r ? r.to - r.from : 60, need = i ? engine.parseDurationMinutes(s.transport?.duration) ?? (prev && s.transport ? 0 : 15) : 0;
    let at = starts[i] ?? (free === null ? (isFinite(first) ? first : 600) : up5(free + need));
    if (free !== null && at < free + (starts[i] === null ? need : Math.min(need, 90))) at = up5(free + need);
    // 被推動過的才避開吃飯時間；原本就跟吃飯重疊的（在夜市邊逛邊吃）不動
    if (at !== r?.from) for (const [a, b] of meals) if (at < b && at + stay > a + 15) at = up5(b);
    s.time = timeText(at, at + stay, r?.open); free = at + stay; return s;
  }) };
}
/** 依開始時間排好。只是順序寫反的話不用再問模型一次；有一站沒寫時間、或凌晨的點可能是跨夜，就照原本的 */
export function byTime<T>(list: T[], of: (x: T) => Slot): T[] {
  const at = list.map(x => engine.parseStart(of(x)?.time) ?? NaN); return at.some(x => isNaN(x) || x < 300) ? list : list.map((x, i) => [x, at[i]] as const).sort((a, b) => a[1] - b[1]).map(x => x[0]);
}
const put = (n: number, value: Day): Op => { const { date, ...d } = value; return { set: 'day', n, value: d }; };
const own = (slots: Slot[]) => slots.map(s => span(s)?.from ?? null);

/** 第 n 天第 i 站（從 0）搬到第 to 個位置；toDay 不同就是搬到別天 */
export function moveSlot(t: Trip, n: number, i: number, to: number, toDay = n): Op[] {
  const day = t.days[n - 1], dest = t.days[toDay - 1], s = day?.slots[i]; if (!s || !dest) return [];
  const rest = day.slots.filter(x => x !== s);
  // 同一天換順序：每個位置的開始時間照舊，換人坐
  if (toDay === n) { if (to === i) return []; const next = [...rest]; next.splice(to, 0, s); return [put(n, arrange(day, next, own(day.slots)))]; }
  const next = [...dest.slots], at = Math.min(to, next.length); next.splice(at, 0, s);
  return [put(n, arrange(day, rest, own(rest))), put(toDay, arrange(dest, next, next.map(x => (x === s ? null : span(x)?.from ?? null))))];
}
export function removeSlot(t: Trip, n: number, i: number): Op[] {
  const day = t.days[n - 1]; if (!day?.slots[i]) return []; const rest = day.slots.filter((_, k) => k !== i); return [put(n, arrange(day, rest, own(rest)))];
}
/** 加在第 at 個位置，沒說就加在最後 */
export function addSlot(t: Trip, n: number, s: Slot, at = t.days[n - 1]?.slots.length ?? 0): Op[] {
  const day = t.days[n - 1]; if (!day || !s.name?.trim()) return [];
  const next = [...day.slots], x: Slot = { closedDays: '公休待確認', ...s }; next.splice(at, 0, x); return [put(n, arrange(day, next, next.map(y => (y === x ? span(y)?.from ?? null : span(y)?.from ?? null))))];
}
/** 改一站的內容。改了時間就依時間重排，後面撞到的往後推。expect 是打開時看到的名字，中間被別人換掉就不改 */
export function editSlot(t: Trip, n: number, i: number, patch: Partial<Slot>, expect?: string): Op[] {
  const day = t.days[n - 1], at = expect === undefined || day?.slots[i]?.name === expect ? i : day?.slots.findIndex(s => s.name === expect) ?? -1, old = day?.slots[at]; if (!old) return [];
  const s: Slot = { ...old, ...patch }; for (const [k, v] of Object.entries(patch)) if (v === undefined || v === '') delete s[k];
  if (!s.name) return []; if (!('time' in patch) && !('lat' in patch)) return [put(n, { ...day, slots: day.slots.map(x => (x === old ? s : x)) })];
  // 換了地點的話，它和下一站的交通都要重算；只改時間就留著原本的
  const base = { ...day, slots: day.slots.map(x => (x === old && !('lat' in patch) ? s : x)) }, next = day.slots.map(x => (x === old ? s : x));
  const order = next.map((x, k) => [x, span(x)?.from ?? NaN, k] as const), sorted = order.some(x => isNaN(x[1])) ? next : [...order].sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]);
  return [put(n, arrange(base, sorted, own(sorted)))];
}
/** 伺服器查回真的路線之後：時間不夠的往後推 */
export const fitDay = (day: Day): Day => arrange(day, day.slots, own(day.slots));
export const dayLabel = (t: Trip, n: number) => { const d = t.days[n - 1]?.date ?? (t.startDate ? engine.addDays(t.startDate, n - 1) : ''); return `第 ${n} 天${d ? `（${+d.slice(5, 7)}/${+d.slice(8)}）` : ''}`; };

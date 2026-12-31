// 旅途中：現在在哪一站、接下來去哪。首頁最上面那份和行程頁底下那條都問這裡。
// 行程頁裡標「現在」的是 skill 的 page.js，兩邊看的是同一種時間：這台裝置的今天、每站寫的起訖。
import { engine } from './engine.ts';
import { todayISO, type Trip } from './trip.ts';

/** sel 是行程頁上那一站的位置，key 是路線圖上的（route.ts），訂好的車票機票沒有 */
export interface Going { sel: string; key?: string; name: string; /** 幾點到幾點 */ at: string; till: string; /** 從上一站過去幾分鐘 */ ride?: number; lat?: number; lng?: number }
export interface Here { /** 旅途第幾天 */ day: number; now?: Going; next?: Going; /** 離接下來那一站還有幾分鐘 */ left?: number; /** 今天的都走完了，next 是明天的第一站 */ late?: boolean }

const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** 第幾天有寫時間的站，加上那天訂好的車票機票，照時間排 */
function stops(t: Trip, i: number): (Going & { a: number; b: number })[] {
  const d = t.days[i]; if (!d) return [];
  const times = engine.dayRanges(d.slots), rides = ((t.transport?.booked ?? []) as { label?: string; date?: string; time?: string }[]).filter(x => !!d.date && x.date === d.date && engine.parseStart(x.time) !== null);
  const put = (r: [number, number] | null, x: Omit<Going, 'at' | 'till'>) => (r ? [{ ...x, at: hm(r[0]), till: hm(r[1]), a: r[0], b: r[1] }] : []);
  return [...d.slots.flatMap((s, j) => { const ride = (j && engine.parseDurationMinutes(s.transport?.duration)) || 0; return put(times[j], { sel: `#s${i + 1}-${j + 1}`, key: `${i + 1}-${j}`, name: s.name ?? '', ...(ride && { ride }), ...(s.lat !== undefined && s.lng !== undefined && { lat: s.lat, lng: s.lng }) }); }),
    ...rides.flatMap((x, j) => put(engine.parseRange(x.time), { sel: `#r${i + 1}-${j + 1}`, name: x.label ?? '' }))].sort((x, y) => x.a - y.a);
}
/** 不在旅途中是 null */
export function here(t: Trip, now = new Date()): Here | null {
  const i = t.days.findIndex(d => !!d.date && d.date === todayISO(now)); if (i < 0) return null;
  const min = now.getHours() * 60 + now.getMinutes(), all = stops(t, i), at = all.findLast(s => s.a <= min && min <= s.b), next = all.find(s => s.a > min), first = next ? undefined : stops(t, i + 1)[0];
  const bare = ({ a, b, ...x }: Going & { a: number; b: number }): Going => x;
  return { day: i + 1, ...(at && { now: bare(at) }), ...(next ? { next: bare(next), left: next.a - min } : first && { next: bare(first), late: true }) };
}

// 旅途中：現在在哪一站、接下來去哪。首頁最上面那份和行程頁底下那條都問這裡。
// 行程頁裡標「現在」的是 skill 的 page.js，兩邊看的是同一種時間：這台裝置的今天、每站寫的起訖。過了半夜怎麼算，它看的是這裡的 clockOf。
import { engine } from './engine.ts';
import { todayISO, type Trip } from './trip.ts';

/** sel 是行程頁上那一站的位置，key 是路線圖上的（route.ts），訂好的車票機票沒有 */
export interface Going { sel: string; key?: string; name: string; /** 幾點到幾點 */ at: string; till: string; /** 從上一站過去幾分鐘 */ ride?: number; lat?: number; lng?: number }
export interface Here { /** 在講第幾天的事 */ day: number; now?: Going; next?: Going; /** 離接下來那一站還有幾分鐘 */ left?: number; /** 今天的都走完了，next 是明天的第一站 */ late?: boolean }

type Stop = Going & { day: number; a: number; b: number };
const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, minutes = (d: Date) => d.getHours() * 60 + d.getMinutes();
/** 今天（或往前幾天）是第幾天，從 0 算，不在這趟裡是 -1 */
const dayOn = (t: Trip, now: Date, back = 0) => { const d = todayISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() - back)); return t.days.findIndex(x => !!x.date && x.date === d); };
/** 第幾天有寫時間的站，加上那天訂好的車票機票，照時間排 */
function stops(t: Trip, i: number): Stop[] {
  const d = t.days[i]; if (!d) return [];
  const times = engine.dayRanges(d.slots), rides = ((t.transport?.booked ?? []) as { label?: string; date?: string; time?: string }[]).filter(x => !!d.date && x.date === d.date && engine.parseStart(x.time) !== null);
  const put = (r: [number, number] | null, x: Pick<Stop, 'sel' | 'key' | 'name' | 'ride' | 'lat' | 'lng'>) => (r ? [{ ...x, at: hm(r[0]), till: hm(r[1]), day: i + 1, a: r[0], b: r[1] }] : []);
  return [...d.slots.flatMap((s, j) => { const ride = (j && engine.parseDurationMinutes(s.transport?.duration)) || 0; return put(times[j], { sel: `#s${i + 1}-${j + 1}`, key: `${i + 1}-${j}`, name: s.name ?? '', ...(ride && { ride }), ...(s.lat !== undefined && s.lng !== undefined && { lat: s.lat, lng: s.lng }) }); }),
    ...rides.flatMap((x, j) => put(engine.parseRange(x.time), { sel: `#r${i + 1}-${j + 1}`, name: x.label ?? '' }))].sort((x, y) => x.a - y.a);
}
/** 過了半夜，昨晚還沒走完的：逛到一點半的夜市、一點五十的夜車、最後一晚的紅眼班機。時間換算成今天的。起訖寫反的（14:00–13:00）會變成二十幾個小時，不算。今天的第一站開始了就不再算昨晚的：住到七點、五點半去看日出，人已經出門了 */
const night = (t: Trip, now: Date) => stops(t, dayOn(t, now)).some(s => s.a <= minutes(now)) ? [] : stops(t, dayOn(t, now, 1)).filter(s => s.b - 1440 >= minutes(now) && s.b - s.a < 900).map(s => ({ ...s, a: s.a - 1440, b: s.b - 1440 }));
/** 行程頁的腳本看的時間：昨晚的還沒走完，就算是昨天的二十幾點，它說的第幾天、現在在哪，才會跟這裡一樣 */
export function clockOf(t: Trip, now = new Date()): Date { if (!night(t, now).length) return now; const d = new Date(now); d.setDate(d.getDate() - 1); return Object.assign(d, { getHours: () => now.getHours() + 24 }); }
/** 不在旅途中是 null */
export function here(t: Trip, now = new Date()): Here | null {
  const i = dayOn(t, now), min = minutes(now), late = night(t, now); if (i < 0 && !late.length) return null;
  const all = [...late, ...stops(t, i)].sort((x, y) => x.a - y.a), at = all.findLast(s => s.a <= min && min <= s.b), next = all.find(s => s.a > min), first = next || i < 0 ? undefined : stops(t, i + 1)[0];
  const bare = ({ a, b, day, ...x }: Stop): Going => x;
  return { day: late.length ? late[0].day : i + 1, ...(at && { now: bare(at) }), ...(next ? { next: bare(next), left: next.a - min } : first && { next: bare(first), late: true }) };
}

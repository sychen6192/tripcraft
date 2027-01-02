// 範例行程的日期寫死在 skill 的檔案裡，過了那天，打開就是「出發日已經過了」。過了就挪到下一年的同一個星期幾：夜市哪天開、哪天公休都還對得上，季節也差不到四天
import { engine } from './engine.ts';
import { addDays, type Trip } from './trip.ts';

const pad = (x: string) => x.padStart(2, '0');
/** 最早的期限：出發日，或出發前要辦完的第一件事 */
const first = (t: Trip): string => [t.startDate!, ...(t.reminders ?? []).filter((r: any) => !r.opens).map((r: any) => addDays(r.date ?? t.startDate, -r.leadDays))].sort()[0];

/** 挪 n 年。內文寫到的日子也一起換，不然出發日是 3/2，待辦還寫「3/5 早上八點取車」 */
function move(t: Trip, n: number): Trip {
  const start = t.startDate!, last = addDays(start, t.days.length - 1), by = 7 * Math.round((n * 365.2425) / 7);
  /** 從查資料那天到回家，都是為這一趟寫的。一號開賣的票，下一年也是一號；其他的跟著出發日 */
  const ours = (d: string) => d > (t.researchedAt ?? start) && d <= last, next = (d: string) => (d < start && d.endsWith('-01') ? +d.slice(0, 4) + n + d.slice(4) : addDays(d, by));
  /** 「施工到 3/31」：到了下一年早就結束了，不用再提 */
  const over = (s: unknown) => { const m = typeof s === 'string' && /到 ?(?:(\d{4})|(\d{1,2})\/(\d{1,2}))/.exec(s), end = m && (m[1] ? `${m[1]}-12-31` : `${start.slice(0, 4)}-${pad(m[2])}-${pad(m[3])}`); return !!end && end > last && end < next(start); };
  const x: Trip = JSON.parse(JSON.stringify(t, (_, v) => (Array.isArray(v) ? v.filter(s => !over(s)) : v))
    .replace(/\d{4}-\d\d-\d\d/g, d => (ours(d) ? next(d) : d))
    .replace(/(?<![\d/])(?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})(?![\d/])/g, (s, y, m, d) => { const at = `${y ?? start.slice(0, 4)}-${pad(m)}-${pad(d)}`; if (!ours(at) || (!y && at < start)) return s; const [a, b, c] = next(at).split('-').map(Number); return `${y ? a + '/' : ''}${b}/${c}`; }));
  (t.reminders ?? []).forEach((r: any, i: number) => { const on = r.date ?? start, open = addDays(on, -r.leadDays); if (r.opens && open.endsWith('-01')) x.reminders[i].leadDays = engine.daysBetween(next(open), next(on)); });
  return x;
}

/** 今天要給人看的那一份。還沒過就是原本的，一個字都不動 */
export function renew(t: Trip, today: string): Trip {
  let n = Math.max(0, +today.slice(0, 4) - +t.startDate!.slice(0, 4)), x = n ? move(t, n) : t;
  for (let i = 0; i < 2 && first(x) < today; i++) x = move(t, ++n);
  return x;
}

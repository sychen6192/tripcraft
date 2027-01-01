// 出發前的預報。排行程那天查的會過時：離得遠的只有去年同期可以看，近的也天天在變。
// 這裡只算，不查：主機的 weather.ts 去拿，畫面的 web/sky.ts 存著、看舊了沒。
// 不進行程、不走 Op：哪天看、哪台看本來就不一樣。AI 排的時候寫的那句（preTrip.weather）留著，畫面上講清楚是那時候寫的。
import { engine } from './engine.ts';
import { addDays, type Trip } from './trip.ts';

/** 一天的預報。rain 是每個小時的降雨機率，第 0 個是半夜十二點到一點，那邊沒給的是 null；gust 是最大陣風，一小時幾公里 */
export interface SkyDay { date: string; hi: number; lo: number; mm: number; rain: (number | null)[]; gust: number | null }
/** 一個地方、連著十六天。at 是什麼時候查的 */
export interface Sky { at: number; days: SkyDay[] }
export type Skies = Record<string, Sky>;

/** 預報只到幾天後（今天算第 0 天）；過了一個禮拜的還會變，不講幾點 */
export const REACH = 15, NEARLY = 7;
/** 這麼高才算會下雨；八級陣風，氣象署發強風特報的標準 */
const LIKELY = 50, GALE = 62;

// —— 看哪裡的 ——
/** 一格大約五公里。主機照這個記，不同人去同一帶只查一次，也不用把他要去的那個門口送出去 */
const GRID = 0.05, NEAR = 0.1;
export const cellOf = (lat: number, lng: number) => [lat, lng].map(x => (Math.round(x / GRID) * GRID + 0).toFixed(2)).join(',');
/** 畫面送來的那幾格，不對就是 null */
export const CELLS = 12;
export function readCells(x: unknown): string[] | null {
  if (!Array.isArray(x) || !x.length || x.length > CELLS) return null;
  return x.every(c => { const m = typeof c === 'string' && /^(-?\d{1,2}\.\d\d),(-?\d{1,3}\.\d\d)$/.exec(c); return m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180 && cellOf(+m[1], +m[2]) === c; }) ? [...new Set(x as string[])] : null;
}
/** 每一站看哪一格。十公里內的看同一格：在一個城市裡跑，查一次就夠。沒寫在哪的跟著前一站 */
function grid(t: Trip): (string | undefined)[][] {
  const seeds: { lat: number; lng: number; cell: string }[] = []; let last: string | undefined;
  return t.days.map(d => d.slots.map(({ lat, lng }) => {
    if (typeof lat !== 'number' || typeof lng !== 'number' || (!lat && !lng)) return last;
    let it = seeds.find(x => Math.abs(x.lat - lat) < NEAR && Math.abs(x.lng - lng) < NEAR); if (!it) seeds.push((it = { lat, lng, cell: cellOf(lat, lng) })); return (last = it.cell);
  }));
}
const soon = (date: string | undefined, today: string) => !!date && date >= today && date <= addDays(today, REACH);
/** 現在查得到預報的那幾天，總共要看哪幾格。最多這麼多：再多也是同一段路上的 */
export function cells(t: Trip | null, today: string): string[] {
  if (!t?.days.some(d => soon(d.date, today))) return [];
  return [...new Set(grid(t).flatMap((g, i) => (soon(t.days[i].date, today) ? g : [])).filter((c): c is string => !!c))].slice(0, 24);
}

// —— 那天會怎樣 ——
type Hours = [from: number, to: number];
export interface Outlook {
  /** 第幾天，從 1 算 */ n: number; date: string; hi: number; lo: number; /** 在外面的時候最高的降雨機率；那邊沒給就是 null */ p: number | null;
  /** 哪幾個小時會下雨。過了半夜的接著往上加 */ wet: Hours[]; /** 在外面的時間幾乎都會下。當天看的時候前半天已經過了，就不說整天 */ all: boolean; /** 下雨的時候在哪幾站 */ under: string[];
  gust: number | null; /** 還早，會再變 */ far: boolean; /** 什麼時候查的 */ at: number;
}
/** 整趟看得到預報的那幾天，照行程那天幾點在哪裡算：半夜下的雨跟他沒關係。hour 是現在幾點，今天已經過去的那幾個小時不用再講 */
export function outlooks(t: Trip | null, have: Skies, today: string, hour = 0): Outlook[] {
  if (!t?.days.some(d => soon(d.date, today))) return []; const at = grid(t); return t.days.flatMap((_, i) => one(t, i, at[i], have, today, hour) ?? []);
}
function one(t: Trip, i: number, at: (string | undefined)[], have: Skies, today: string, hour: number): Outlook | null {
  const d = t.days[i], date = d.date; if (!date || !soon(date, today)) return null;
  const first = at.find(c => c), spots = at.map(c => c ?? first), own = [...new Set(spots)].flatMap(c => (c && have[c] ? [have[c]] : [])), on = own.flatMap(s => s.days.filter(x => x.date === date)); if (!on.length) return null;
  const times = engine.dayRanges(d.slots), stays = times.flatMap((r, j) => (r ? [{ r, j }] : [])).sort((a, b) => a.r[0] - b.r[0]);
  const start = stays.length ? Math.floor(stays[0].r[0] / 60) : 8, from = Math.max(start, date === today ? hour : 0), to = stays.length ? Math.ceil(Math.max(...stays.map(x => x.r[1])) / 60) : 21;
  /** 那個小時人在哪：那時候待的那一站，路上的算前一站 */
  const spot = (h: number) => { const j = stays.findLast(x => x.r[0] < (h + 1) * 60)?.j ?? stays[0]?.j; return (j !== undefined && spots[j]) || spots.find(c => c && have[c]) || ''; };
  const rain = (h: number): number | null => { const day = addDays(date, Math.floor(h / 24)); return have[spot(h)]?.days.find(x => x.date === day)?.rain[h % 24] ?? null; };
  const list = Array.from({ length: Math.max(0, to - from) }, (_, k) => ({ h: from + k, p: rain(from + k) })), known = list.flatMap(x => (x.p === null ? [] : [x.p])), p = known.length ? Math.max(...known) : null, wet: Hours[] = [];
  for (const x of list) if (x.p !== null && x.p >= LIKELY) { const end = wet.at(-1); if (end && x.h - end[1] <= 1) end[1] = x.h + 1; else wet.push([x.h, x.h + 1]); } // 中間停一個小時的算同一陣
  const gusts = on.flatMap(x => (x.gust === null ? [] : [x.gust])), hours = wet.reduce((n, [a, b]) => n + b - a, 0), far = date > addDays(today, NEARLY);
  const under = far ? [] : stays.filter(({ r }) => wet.some(([a, b]) => Math.min(r[1], b * 60) - Math.max(r[0], a * 60) >= 20)).flatMap(({ j }) => d.slots[j].name || []);
  return { n: i + 1, date, hi: Math.round(Math.max(...on.map(x => x.hi))), lo: Math.round(Math.min(...on.map(x => x.lo))), p, wet, all: from === start && hours >= 5 && hours >= list.length * .8, under, gust: gusts.length ? Math.round(Math.max(...gusts)) : null, far, at: Math.min(...own.map(s => s.at)) };
}

// —— 講 ——
const hm = (h: number) => `${String(h % 24).padStart(2, '0')}:00`, short = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8)}`, warm = (lo: number, hi: number) => (lo === hi ? `${hi}°C` : lo < 0 ? `${lo} 到 ${hi}°C` : `${lo}–${hi}°C`);
/** 幾點會下，後面接「降雨機率」。還早的只講機率 */
const when = (o: Pick<Outlook, 'all' | 'wet'>) => (o.all ? '整天' : o.wet.length ? o.wet.map(([a, b]) => `${hm(a)}–${hm(b)}`).join('、') + ' ' : '');
/** 一天一行：「18–26°C，13:00–17:00 降雨機率 70%」 */
export const skyLine = (o: Outlook) => [warm(o.lo, o.hi), o.p !== null && `${o.far ? '' : when(o)}降雨機率 ${o.p}%`, o.gust !== null && o.gust >= GALE && `陣風時速 ${o.gust} 公里`, o.far && '還會再變'].filter(Boolean).join('，');
/** 請 AI 避開。那時候本來就沒有排東西的不用，還早的也不用 */
export const dodge = (o: Outlook): string => (!o.under.length ? '' : o.all ? `第 ${o.n} 天整天降雨機率 ${o.p}%，排在戶外的換成附近室內的。本來就在室內的不用動` : `第 ${o.n} 天 ${when(o)}降雨機率 ${o.p}%，排在戶外的換到不下雨的時段，或換成附近室內的。都在室內就不用改`);
/** 行前須知那張卡片上的：整趟看得到預報的那幾天 */
export function skyAll(list: Outlook[]): string {
  if (!list.length) return ''; const a = list[0].date, b = list.at(-1)!.date, near = list.filter(o => !o.far), wet = near.filter(o => o.wet.length), known = near.flatMap(o => (o.p === null ? [] : [o.p]));
  const rain = wet.length > 3 ? `${wet.map(o => short(o.date)).join('、')} 降雨機率超過一半` : wet.length ? wet.map(o => `${short(o.date)} ${when(o)}降雨機率 ${o.p}%`).join('；') : known.length ? `降雨機率最高 ${Math.max(...known)}%` : '';
  return [`${a === b ? short(a) : `${short(a)} 到 ${short(b)}`}，${warm(Math.min(...list.map(o => o.lo)), Math.max(...list.map(o => o.hi)))}`, rain, near.length < list.length && (near.length ? `${short(list.find(o => o.far)!.date)} 以後的還會再變` : '還早，還會再變')].filter(Boolean).join('。') + '。';
}
/** 這幾陣雨是不是都在 old 裡面：當天時間過去了、雨變短了，也算處理過的那一場 */
export const within = (wet: Hours[], old: unknown) => Array.isArray(old) && wet.every(([a, b]) => old.some(x => Array.isArray(x) && x[0] <= a && b <= x[1]));
/** 給模型看的：那天早上六點以後，哪幾個小時會下 */
export function wetOf(d: SkyDay): string {
  const wet: Hours[] = []; let top = 0; d.rain.forEach((p, h) => { if (h < 6 || p === null || p < LIKELY) return; top = Math.max(top, p); const end = wet.at(-1); if (end && h - end[1] <= 1) end[1] = h + 1; else wet.push([h, h + 1]); });
  return wet.length ? `${when({ wet, all: false })}降雨機率 ${top}%` : '';
}

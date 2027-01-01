// 觀光署的景點資料，一天抓一次，整理好放在記憶體裡。抓檔、解壓縮在另一條執行緒（tour-worker.ts），這裡只管拿來查，查一個不到一毫秒。
// 地圖有寫幾點開的先聽地圖：官方的常常只寫幾點、沒寫哪天休（海科館週一休，它沒寫）。地圖沒寫的才照官方的，而且要講得出是他們哪天更新的。
// 寫著「暫停開放」的也只提醒，不當成那天沒開：有的早就重新開放了，資料還沒改（青山瀑布）。沒開、沒抓到，問什麼都是沒有。
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { engine } from '../shared/engine.ts';
import { part, reopens, theirs, type Proof } from '../shared/proof.ts';
import { spotsIn } from '../shared/spots.ts';
import { todayISO } from '../shared/trip.ts';
import { town } from './cities.ts';
import { keys, match, toFind, trust, usual } from './names.ts';
import { lean, meters, proofOf, type Place, type Pt, type Spot } from './places.ts';
import { AREA, type Sight } from './sights.ts';

const HOUR = 3600_000; let job: Worker | null = null, timer: NodeJS.Timeout | undefined, all: Sight[] = [], index = new Map<string, Sight[]>(), first = Promise.resolve();
/** 開始用。dir 是放資料的地方，least 是至少要有幾個景點才算數 */
export function openTour(url: string, dir: string, least = 3000) {
  mkdirSync(dir, { recursive: true }); let ready = () => {}; first = new Promise(r => { ready = r; });
  const go = () => {
    let bad = ''; const w = (job = new Worker(new URL('./tour-worker.ts', import.meta.url), { workerData: { url, file: join(dir, 'tour.zip'), least, today: todayISO() }, resourceLimits: { maxOldGenerationSizeMb: 512 } })); w.unref();
    w.on('message', (m: { list?: Sight[]; error?: string }) => { if (job !== w) return; if (m.error !== undefined) bad = m.error; if (!m.list) return; all = m.list; index = new Map(); for (const s of all) for (const k of s.keys) { const had = index.get(k); if (had) had.push(s); else index.set(k, [s]); } ready(); });
    w.on('error', e => { bad ||= e instanceof Error ? e.message : String(e); });
    w.on('exit', () => { if (job !== w) return; job = null; ready(); if (bad) console.warn(`[tour] 觀光署的景點資料沒抓成，${all.length ? '先用上次那一份' : '現在沒有'}，一小時後再試：${bad}`); timer = setTimeout(go, bad ? HOUR : 24 * HOUR); timer.unref(); });
  };
  go();
}
export const closeTour = async () => { const w = job; job = null; clearTimeout(timer); all = []; index = new Map(); first = Promise.resolve(); await w?.terminate(); };
export const tourOn = () => all.length > 0;
/** 剛開的時候等它好，最多等這麼久（毫秒） */
export const tourReady = async (ms: number) => { let t: NodeJS.Timeout | undefined; await Promise.race([first, new Promise(r => { t = setTimeout(r, ms); })]); clearTimeout(t); return tourOn(); };

const plain = (s: string) => s.replace(/臺/g, '台');
/** 官方資料裡的這個地方，最近更新的在前面（同一個地方，縣市和管理處可能各登記一筆）。名字要一模一樣才算；at 是它大概在哪、within 是最遠幾公尺，同名的有好幾個、不知道是哪一個的就當作沒有 */
export function sights(name: string, at?: Pt, cities: string[] = [], within = 8000): Sight[] {
  const [x, two] = toFind(name); if (!x || two || !all.length) return []; const got = seek(x, at, cities, within); if (got.length) return got; if (AREA.test(x)) return seek(x.replace(AREA, ''), at, cities, within);
  // 「燕子口步道」他們登記的是「燕子口」。那裡封了，步道也走不了；幾點開就不一定是同一回事
  return /\S{2}步道$/.test(x) ? seek(x.slice(0, -2), at, cities, within).filter(s => s.hold).map(({ hours, some, ...s }) => s) : [];
}
function seek(x: string, at: Pt | undefined, cities: string[], within: number): Sight[] {
  const lone = usual(x), only = (a: Sight[]) => a.every(s => meters(s, a[0]) < 1000), hits = [...new Set(keys(x, cities).flatMap(k => index.get(k) ?? []))].filter(s => match(x, s, cities) === 2);
  // 到處都有的名字（天后宮、美術館）、好幾個地方都有又沒講是哪一個的（淡水、鹿港、鳳山都有龍山寺），要就在那裡才算；沒寫位置的，要在這趟去的那個城市：京都也有清水寺
  const many = !only(hits), loose = (s: Sight) => lone || (many && !trust(x, s, cities)), near = at ? hits.filter(s => meters(s, at) < (loose(s) ? 1000 : within)) : hits.filter(s => !loose(s) && cities.some(c => plain(s.town).includes(plain(c)))), named = near.filter(s => match(x, { name: s.name, also: [] }, cities) === 2), a = named.length ? named : near;
  return (only(a) ? a : at ? a.filter(s => meters(s, at) < 1000) : []).sort((p, q) => (p.on < q.on ? 1 : -1));
}
/** 裡面：這種地方寫 24 小時，多半在講外面的廣場、園區 */
const INSIDE = /[館院廳廠店]$|中心$/;
/** 地圖沒寫幾點開的，照官方的。p 是地圖上查到的 */
export function withTour(name: string, p: Proof | undefined, same: Sight[], today = todayISO()): Proof | undefined {
  const s = same.find(s => s.hours); if (!s || p?.hours || p?.free || (s.hours === '24/7' && INSIDE.test(name))) return p;
  return { ...(p?.wheel && { wheel: p.wheel }), ...(p?.veg && { veg: p.veg }), from: 'tour', on: today, upd: s.on, ...(s.hours === '24/7' ? { free: true as const } : { hours: s.hours, ...(s.some && { some: true as const }) }), ...(s.url && { ref: s.url }) };
}
/** 寫著沒有開放的：他們哪天更新的、怎麼寫。登記了兩筆的看最近更新的那一筆；on 是要去的那天，那時候已經重新開放的不算 */
export function holdFor(same: Sight[], on = ''): [on: string, said: string] | undefined { const s = same[0], hold = s?.hold ? ([s.on, s.hold] as [string, string]) : undefined, back = hold && on ? reopens(hold) : ''; return back && on >= back ? undefined : hold; }
/** 用講的找一個：「台北 象山步道」「象山步道 台北」。講了兩個地方的（「台東 蘭嶼燈塔」）都看。at 是沒講城市的時候，大概在哪 */
export function sightAt(q: string, at?: Pt, cities: string[] = []): Sight | undefined {
  if (!all.length) return; const said = spotsIn(q), had = said.map(town).filter((p): p is Pt => !!p), by = had.length ? had : [at ?? cities.map(town).find(Boolean) ?? undefined], known = [...said, ...cities], bare = q.split(/\s+/).filter(w => !known.includes(w.replace(/(?<=.{2})[市縣]$/, ''))).join(' ');
  return [...new Set([q, bare])].flatMap(x => (x ? by.flatMap(p => sights(x, p, known, 35_000)) : []))[0];
}
/** 官方的這一個，寫成地圖上的樣子 */
export const spotOf = (s: Sight): Spot => ({ name: s.name, address: s.town, lat: s.lat, lng: s.lng, type: 'attraction', also: s.also });
export type Found = Place & { proof?: Proof };
/** 地圖上找到的，加上官方怎麼寫：地圖沒有的（象山步道）放最前面，有、可是沒寫幾點開的補上，寫著暫停開放的也帶著。地圖上有一個同名的在別的地方，就排在它後面，讓人自己看是哪一個。on 是哪天要去 */
export function joined(spots: Spot[], s: Sight | undefined, on?: string): Found[] {
  const like = (x: Spot) => !!s && (match(s.name, x) === 2 || match(x.name, s) === 2), i = s ? spots.findIndex(x => meters(x, s) < 1500 && like(x)) : -1, k0 = i < 0 ? spots.findLastIndex(like) + 1 : i, list = s && i < 0 ? spots.toSpliced(k0, 0, spotOf(s)) : spots, it = s && k0;
  return list.map((x, k) => { const was = proofOf(x), hold = k === it && s ? holdFor([s], on) : undefined, p = k === it && s ? withTour(s.name, was, [s]) : was, proof = hold ? { ...p, hold } : p; return { ...lean(x, on), ...(p?.from === 'tour' && p.hours && theirs(p, x.name, on, '公休日待確認')), ...(proof && { proof }) }; });
}
/** 這幾個位置附近，那天整個沒有開放的，近的在前面。只關一部分的不列 */
export function held(at: Pt[], on = todayISO(), within = 35_000, n = 20): string[] {
  const far = (s: Pt) => Math.min(...at.map(p => meters(p, s))), still = (s: Sight) => { const same = sights(s.name, s); return !!holdFor(same.length ? same : [s], on); }; if (!at.length) return [];
  return [...new Set(all.filter(s => s.hold && !part(s.hold) && engine.daysBetween(s.on, todayISO()) < 400).map(s => ({ s, far: far(s) })).filter(x => x.far < within && still(x.s)).sort((a, b) => a.far - b.far).map(x => x.s.name))].slice(0, n);
}

// 站跟站之間走路、開車實際要多久，問 OpenStreetMap 的路線服務（OSRM）。大眾運輸它查不到，那種就不動。
import { engine } from '../shared/engine.ts';
import type { Day, Slot } from '../shared/trip.ts';
import { config } from './config.ts';
import { spaced } from './polite.ts';

export type Pt = { lat: number; lng: number };
export type Leg = { min: number; km: number } | null;
type Profile = 'foot' | 'car';
let rest = 0; // 連不上就先休息五分鐘，免得每寫一天都要乾等逾時
const cache = new Map<string, Leg>(), turn = spaced(config.osrm), at = (p: Pt) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`;
/** 路線服務算的是一路順暢。開車加上等車、紅燈和找路的時間；二十分鐘以上取到五分 */
const real = (sec: number, how: Profile) => { const m = Math.max(1, Math.ceil(how === 'car' ? (sec / 60) * 1.25 + 2 : sec / 60)); return m >= 20 ? Math.round(m / 5) * 5 : m; };

/** 一串點，回每一段要幾分鐘；查不到的是 null */
export async function legs(pts: Pt[], how: Profile, signal?: AbortSignal, later = false): Promise<Leg[]> {
  const keys = pts.slice(1).map((p, i) => `${how}:${at(pts[i])};${at(p)}`), all = keys.join();
  if (config.osrm && Date.now() > rest && !cache.has(all) && keys.some(k => !cache.has(k))) await turn(async () => {
    const timeout = AbortSignal.timeout(6000);
    const r = await fetch(`${config.osrm!.replace('{profile}', how)}/route/v1/driving/${pts.map(at).join(';')}?overview=false`, { headers: { 'user-agent': `tripcraft/1.0 (${config.contact})` }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    const j = (await r.json().catch(() => null)) as any, got = j?.code === 'Ok' ? j.routes[0].legs : null;
    if (!got && !j?.code) throw new Error('路線服務 HTTP ' + r.status);
    if (cache.size > 5000) cache.clear();
    // 有一段過不去（離島、中間隔著海）整串都會失敗，看不出是哪一段：只記這一串問過了，過得去的那幾段不能跟著算查不到
    if (got) keys.forEach((k, i) => cache.set(k, { min: real(got[i].duration, how), km: Math.round(got[i].distance / 100) / 10 })); else cache.set(all, null);
  }, signal, later).catch(e => { if (!signal?.aborted) { rest = Date.now() + 300_000; console.warn('[route] 路線服務沒有回應，先用原本寫的時間：' + (e as Error).message); } });
  return keys.map(k => cache.get(k) ?? null);
}

const ok = (s: Slot): s is Slot & Pt => typeof s.lat === 'number' && typeof s.lng === 'number';
/** 模型寫的步行、開車時間多半是猜的，差太多就換成查到的（exact：使用者自己改的，有差就換，也讓 AI 要查的先走）。回傳改好的那天，和改了什麼（給模型看） */
export async function timed(day: Day, signal?: AbortSignal, exact = false): Promise<{ day: Day; notes: string[] } | null> {
  const pairs = day.slots.slice(1).flatMap((s, i) => {
    const from = day.slots[i], tr = s.transport, how = engine.travelModeOf(tr?.mode);
    return ok(from) && ok(s) && !(tr?.from && tr.from !== from.name) && (how === 'walking' || how === 'driving') ? [{ i: i + 1, from, to: s, how: (how === 'walking' ? 'foot' : 'car') as Profile }] : [];
  });
  if (!pairs.length) return null;
  const pts = day.slots.filter(ok), took: Partial<Record<Profile, Leg[]>> = {};
  for (const how of new Set(pairs.map(p => p.how))) {
    const got = (took[how] = await legs(pts, how, signal, exact)), runs: number[][] = [];
    // 那天搭了飛機、船，整串就過不去：改問真的要走、要開的那幾段，連在一起的一次問
    for (const p of pairs) { const i = pts.indexOf(p.to) - 1; if (p.how !== how || got[i]) continue; if (runs.at(-1)?.at(-1) === i) runs.at(-1)!.push(i + 1); else runs.push([i, i + 1]); }
    for (const r of runs) (await legs(r.map(i => pts[i]), how, signal, exact)).forEach((leg, k) => { got[r[k]] = leg; });
  }
  const slots = [...day.slots], notes: string[] = []; let changed = false;
  for (const { i, from, to, how } of pairs) {
    const leg = took[how]![pts.indexOf(to) - 1]; if (!leg || pts.indexOf(from) !== pts.indexOf(to) - 1) continue;
    const said = engine.parseDurationMinutes(to.transport.duration), off = said === null || Math.abs(said - leg.min) > (exact ? 0 : Math.max(4, leg.min * 0.3));
    if (off) { slots[i] = { ...to, transport: { ...to.transport, duration: `約 ${leg.min} 分鐘` } }; changed = true; notes.push(`「${from.name}」到「${to.name}」${to.transport.mode}實際約 ${leg.min} 分鐘${said === null ? '' : `（不是 ${said} 分鐘）`}，已經改好`); }
    if (how === 'foot' && leg.min > 40) notes.push(`「${from.name}」到「${to.name}」要走 ${leg.min} 分鐘，太遠了，換成別的交通方式`);
  }
  return changed || notes.length ? { day: { ...day, slots }, notes } : null;
}

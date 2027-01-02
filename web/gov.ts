// 打開行程就拿每一站去對主機上那份觀光署的資料，看有沒有寫著暫停開放（/api/tour）。步道、廣場沒有幾點開，「去地圖上查」輪不到它們，會封起來的卻多半是這些。
// 只疊在這台的畫面上，不寫進行程、不同步：再查就有的東西，寫進去的話，旅伴那邊會跳「小美改了行程」，他正要按的「復原」也會不見。
import { useEffect, useMemo, useRef, useState } from 'react';
import { taiwan } from '../shared/feasts.ts';
import { mergeProof, news, trimProof, type Proofs } from '../shared/proof.ts';
import { todayISO, type Trip } from '../shared/trip.ts';
import { api } from './cloud.ts';
import { GOV_KEY, ls, spare, store } from './store.ts';

const OLD = 3 * 3600_000, AGAIN = 300_000, SOON = 800, LONG = 30 * 86400_000;
/** 什麼時候對的、對過哪幾個、哪幾個寫著沒開 */
interface Got { at: number; names: string[]; now: Proofs }
/** 這台存的，出國、山上沒網路也看得到。壞了、放太久的當作沒有 */
function kept(id: string): Got | null {
  try { const x = JSON.parse(ls.get(GOV_KEY + id) ?? 'null'); return Date.now() - x?.at < LONG && Array.isArray(x.names) ? { at: x.at, names: x.names.filter((n: unknown) => typeof n === 'string'), now: trimProof(x.now, new Set(x.names)) ?? {} } : null; } catch { return null; }
}
/** 送去對的只有這幾樣：去哪、哪天、叫什麼、在哪。走完的、沒有一站在台灣的不用對；只換順序也不用再對一次 */
function stops(t: Trip | null): string {
  const all = t?.days.flatMap(d => d.slots) ?? [], put = all.filter(s => typeof s.lat === 'number' && typeof s.lng === 'number'); if (!all.length || (t!.days.at(-1)!.date ?? '9') < todayISO() || (put.length > 0 && !put.some(s => taiwan(s.lat as number, s.lng as number)))) return '';
  return JSON.stringify({ destination: t!.destination, startDate: t!.startDate, days: t!.days.map(d => ({ slots: d.slots.flatMap(s => (s.name ? [{ name: s.name, lat: s.lat, lng: s.lng }] : [])).sort((a, b) => (a.name < b.name ? -1 : 1)) })) });
}
/** 疊上去之後的行程，只拿來看：要改的時候改原本那一份。on 是現在可以問：主機有那份資料、不是範例、AI 沒有在改 */
export function useGov(id: string, trip: Trip | null, on: boolean): Trip | null {
  const [got, setGot] = useState(() => (__ARTIFACT__ ? null : kept(id))), asked = useRef<{ key: string; at: number }>({ key: '', at: 0 }), body = useMemo(() => (__ARTIFACT__ || !on ? '' : stops(trip)), [trip, on]);
  /** 主機剛記在行程上的跟這裡的不一樣，也再問一次，不然剛在對話裡講的，面板上沒有 */ const key = body && body + Object.entries(trip?.proof ?? {}).flatMap(([n, p]) => (p.hold ? [n + p.hold[0]] : [])).sort();
  useEffect(() => {
    if (!key) return; let off = false, t = 0, /** 送出去了，還沒回 */ out = false;
    const look = async () => {
      const last = asked.current; if (off || document.hidden || !navigator.onLine || (last.key === key && Date.now() < last.at)) return; const mine = (asked.current = { key, at: Date.now() + OLD }); out = true;
      const r = await api<{ proof?: Proofs }>('tour', 'POST', JSON.parse(body)).catch(() => null); if (off) return; out = false; if (!r?.proof) { mine.at = Date.now() + AGAIN; return; }
      const names = [...new Set((JSON.parse(body) as Trip).days.flatMap(d => d.slots.map(s => s.name!)))], x: Got = { at: Date.now(), names, now: trimProof(r.proof, new Set(names)) ?? {} }; setGot(x); if (store.get(id)) spare(GOV_KEY + id, JSON.stringify(x));
    }, go = () => { clearTimeout(t); t = window.setTimeout(() => void look(), SOON); };
    go(); document.addEventListener('visibilitychange', go); addEventListener('online', go); return () => { off = true; /** 問到一半行程變了、AI 開始改：那一次不算問過，等一下再問 */ if (out) asked.current = { key: '', at: 0 }; clearTimeout(t); document.removeEventListener('visibilitychange', go); removeEventListener('online', go); };
  }, [key, id]);
  // 沒有差別就是原本那一份，有差別也等真的變了才換：換一份，整頁就要重畫一次
  const diff = useMemo(() => (trip && got ? JSON.stringify(news(trip.proof, got.now, got.names)) : '{}'), [trip, got]); return useMemo(() => (!trip || diff === '{}' ? trip : { ...trip, proof: mergeProof(trip.proof, JSON.parse(diff)) }), [trip, diff]);
}

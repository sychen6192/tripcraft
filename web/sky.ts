// 出發前的預報。行程裡十六天內的那幾天，打開的時候去主機拿新的（/api/sky），之後三個小時換一次。
// 存在這台，出國沒網路也看得到，畫面上會寫是哪天查的。不進行程，也不同步：再查就有的東西，不值得跟別人的修改搶。
import { useEffect, useMemo, useRef, useState } from 'react';
import { cells, CELLS, outlooks, within, type Outlook, type Skies } from '../shared/sky.ts';
import { todayISO, type Trip } from '../shared/trip.ts';
import { api } from './cloud.ts';
import { ls, SKY_KEY, spare, store } from './store.ts';

const OLD = 3 * 3600_000, AGAIN = 300_000;
/** 這台存的。壞了就當沒有 */
function kept(id: string): { sky: Skies; /** 哪一天、哪幾個小時的雨，他已經請 AI 避開了 */ did: Record<string, string> } {
  try { const x = JSON.parse(ls.get(SKY_KEY + id) ?? '{}'); return { sky: Object.fromEntries(Object.entries((x.sky ?? {}) as Skies).filter(([, s]) => typeof s?.at === 'number' && Array.isArray(s.days) && s.days.every(d => Array.isArray(d?.rain)))), did: x.did ?? {} }; } catch { return { sky: {}, did: {} }; }
}
const mark = (o: Outlook) => JSON.stringify(o.wet);
/** on 是現在可以查：接了天氣、不是範例、AI 沒有在改 */
export function useSky(id: string, trip: Trip | null, on: boolean): { list: Outlook[]; /** 這一天的雨已經請 AI 處理過了 */ did(o: Outlook): boolean; done(o: Outlook): void } {
  const [have, setHave] = useState(() => kept(id)), now = useRef(have); now.current = have; const today = todayISO(), need = useMemo(() => cells(trip, today), [trip, today]), key = need.join(' ');
  const put = (x: typeof have) => { now.current = x; setHave(x); if (store.get(id)) spare(SKY_KEY + id, JSON.stringify(x)); };
  useEffect(() => {
    if (__ARTIFACT__ || !on || !key) return; let off = false, busy = false, wait = 0;
    const look = async () => {
      const t = Date.now(), { sky } = now.current, old = key.split(' ').filter(c => !(t - (sky[c]?.at ?? 0) < OLD)); if (off || busy || document.hidden || !navigator.onLine || !old.length || t < wait) return; busy = true;
      for (let i = 0; i < old.length && !off; i += CELLS) { const got = await api<{ now: number; sky?: Skies }>('sky', 'POST', { at: old.slice(i, i + CELLS) }).catch(() => null); if (!got?.sky || !Object.keys(got.sky).length) { wait = Date.now() + AGAIN; break; }
        // 主機跟手機的鐘不一定一樣：照「多久以前查的」換成這台的時間。用不到的那幾格順便丟掉
        const gap = Date.now() - got.now, had = now.current.sky; if (!off) put({ ...now.current, sky: { ...Object.fromEntries(key.split(' ').flatMap(c => (had[c] ? [[c, had[c]]] : []))), ...Object.fromEntries(Object.entries(got.sky).map(([c, s]) => [c, { ...s, at: s.at + gap }])) } }); }
      busy = false;
    }, go = () => void look();
    go(); const i = setInterval(go, 60_000); document.addEventListener('visibilitychange', go); addEventListener('online', go); return () => { off = true; clearInterval(i); document.removeEventListener('visibilitychange', go); removeEventListener('online', go); };
  }, [on, key, id]);
  const hour = new Date().getHours(), list = useMemo(() => outlooks(trip, have.sky, today, hour), [trip, have.sky, today, hour]);
  return { list, did: o => { try { return within(o.wet, JSON.parse(now.current.did[o.date] ?? 'null')); } catch { return false; } }, done: o => put({ ...now.current, did: { [o.date]: mark(o), ...Object.fromEntries(Object.entries(now.current.did).filter(([d]) => d >= today && d !== o.date)) } }) };
}

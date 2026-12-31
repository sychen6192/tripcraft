// 手機上隨時打得開的地圖。頁面裡那張在每日行程最上面，讀到第三天想看位置得捲回去；這裡一打開就是正在看的那一天，關掉還在原來的地方。
// 地圖還沒載到、或沒有網路的時候，底下先墊著路線圖，要看的那一站圈起來。
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { engine, type Point, type TravelMap } from '../shared/engine.ts';
import type { Trip } from '../shared/trip.ts';
import { Route } from './Route.tsx';
import { Sheet } from './Sheet.tsx';
import { drawMap, dressed, layersOf, openPin, pinOf } from './trip-view.ts';

/** 行程改過之後的同一個地方。第幾天、第幾站都可能變了，只改名字、或只校正位置的也還是它；去兩次的先找同一天的，同一天去兩次就找同一個時間、離原本最近的那一站 */
const same = (all: Point[], p?: Point) => { const like = (x: Point) => (x.name === p!.name ? 2 : 0) + (x.lat === p!.lat && x.lng === p!.lng ? 2 : 0) + (x.day === p!.day ? 1 : 0) + (x.time && x.time === p!.time ? .5 : 0) - Math.abs(x.slot - p!.slot) / 100; return p && all.filter(x => like(x) > 1).sort((a, b) => like(b) - like(a))[0]; };

/** day 是先看哪一天，0 是全部；pin 是先打開哪一站 */
export function MapSheet({ trip, day, pin, onGo, onClose }: { trip: Trip; day: number; pin?: Point; /** 按了「行程說明」 */ onGo(sel: string): void; onClose(): void }) {
  const points = useMemo(() => engine.collectPoints(trip), [trip]), days = [...new Set(points.map(p => p.day))], [want, setWant] = useState(day), at = days.includes(want) ? want : 0, asked = same(points, pin);
  const [live, setLive] = useState<boolean | null>(null), [slow, setSlow] = useState(false), [again, retry] = useReducer((n: number) => n + 1, 0), host = useRef<HTMLDivElement>(null), strip = useRef<HTMLDivElement>(null), map = useRef<TravelMap>(null), /** 開著哪一站 */ on = useRef(pin), /** 重畫之前，游標在不在地圖上 */ had = useRef(false), latest = useRef({ at, onGo }); latest.current = { at, onGo };
  useEffect(() => {
    const h = host.current!, root = h.shadowRoot ?? h.attachShadow({ mode: 'open', clonable: true }); // 面板滑出去的是一份影子，複製得到裡面，地圖才不會先不見
    root.innerHTML = `<style>${dressed()}.body,#map{position:absolute;inset:0}.body{container-type:inline-size;background:none}#map{visibility:inherit}</style><div class="body"></div>`;
    const go = (e: Event) => { const to = (e.target as Element).closest('a')?.getAttribute('href') ?? ''; if (/^#s\d/.test(to)) { e.preventDefault(); latest.current.onGo(to); } /* 小視窗的叉叉也是 # 開頭的連結 */ }; root.addEventListener('click', go); return () => root.removeEventListener('click', go);
  }, []);
  // 開著的時候，旅伴、旁邊的分頁也會改行程：照新的重畫，不然「行程說明」會跳到別站
  useEffect(() => {
    const h = host.current!, root = h.shadowRoot!, layers = layersOf(points); let gone = false; h.dataset.theme = trip.theme || engine.pickTheme(trip.title); root.querySelector('.body')!.innerHTML = '<div id="map"></div>';
    const drop = () => { const m = map.current; map.current = null; if (m) { on.current = pinOf(m, points); try { m.map.remove(); } catch { /* 還沒畫好就收掉 */ } } }, lose = () => { if (!gone) { drop(); setLive(false); } };
    import('./leaflet.ts').then(x => {
      if (gone) return; x.addStyle(root); const el = root.getElementById('map')!, m = (map.current = drawMap(el, points, { layers, onReady: () => { if (!gone) setLive(true); }, onFail: lose })), p = same(points, on.current), now = latest.current.at && p ? p.day : latest.current.at;
      if (now !== latest.current.at) setWant(now); m.showDay(now); if (p) openPin(m, p); if (had.current) el.focus({ preventScroll: true });
    }).catch(lose);
    return () => { had.current = !!root.activeElement; gone = true; layers.length = 0; drop(); };
  }, [JSON.stringify(points), again]);
  // 載太久要講，不然會以為這張就是地圖；沒有網路的，連上了自己再載一次
  useEffect(() => { if (live) return; const t = setTimeout(() => setSlow(true), 3000); if (live === false) window.addEventListener('online', retry); return () => { clearTimeout(t); window.removeEventListener('online', retry); }; }, [live]);
  useLayoutEffect(() => { const b = strip.current!, x = b.querySelector<HTMLElement>('[aria-pressed=true]')!; b.scrollLeft = x.offsetLeft - (b.clientWidth - x.offsetWidth) / 2; }, [at]);
  return <Sheet title="地圖" onClose={onClose} tall>
    <div className="days" ref={strip} role="group" aria-label="看哪一天">{[0, ...days].map(d => <button key={d} type="button" aria-pressed={d === at} onClick={() => { setWant(d); map.current?.showDay(d); }}>{d ? `第 ${d} 天` : '全部'}</button>)}</div>
    <div className="chart" data-live={live ? '' : undefined}><Route trip={trip} day={at || undefined} nums="all" next={asked && `${asked.day}-${asked.slot}`} /><div ref={host} /><p className="hint" role="status">{live === false ? '地圖載不到，先看路線' : !live && slow ? '地圖還在載，先看路線' : ''}</p></div>
  </Sheet>;
}

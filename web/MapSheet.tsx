// 手機上隨時打得開的地圖。頁面裡那張在每日行程最上面，讀到第三天想看位置得捲回去；這裡一打開就是正在看的那一天，關掉還在原來的地方。
// 地圖還沒載到、或沒有網路的時候，底下先墊著路線圖。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { engine, type Point, type TravelMap } from '../shared/engine.ts';
import type { Trip } from '../shared/trip.ts';
import { Route } from './Route.tsx';
import { Sheet } from './Sheet.tsx';
import { drawMap, dressed, layersOf, openPin } from './trip-view.ts';

/** day 是先看哪一天，0 是全部；pin 是先打開哪一站 */
export function MapSheet({ trip, day, pin, onGo, onClose }: { trip: Trip; day: number; pin?: Point; /** 按了「行程說明」 */ onGo(sel: string): void; onClose(): void }) {
  const points = useMemo(() => engine.collectPoints(trip), []), days = [...new Set(points.map(p => p.day))], [at, setAt] = useState(days.includes(day) ? day : 0), [live, setLive] = useState<boolean | null>(null), host = useRef<HTMLDivElement>(null), strip = useRef<HTMLDivElement>(null), map = useRef<TravelMap>(null), latest = useRef({ at, onGo }); latest.current = { at, onGo };
  useEffect(() => {
    const h = host.current!, root = h.shadowRoot ?? h.attachShadow({ mode: 'open' }), layers = layersOf(points); let gone = false; h.dataset.theme = trip.theme || engine.pickTheme(trip.title);
    root.innerHTML = `<style>${dressed()}.body,#map{position:absolute;inset:0}.body{container-type:inline-size;background:none}#map{visibility:visible}</style><div class="body"><div id="map"></div></div>`;
    const go = (e: Event) => { const to = (e.target as Element).closest('a')?.getAttribute('href') ?? ''; if (/^#s\d/.test(to)) { e.preventDefault(); latest.current.onGo(to); } /* 小視窗的叉叉也是 # 開頭的連結 */ }; root.addEventListener('click', go);
    import('./leaflet.ts').then(x => {
      if (gone) return; x.addStyle(root); const m = (map.current = drawMap(root.getElementById('map')!, points, { layers, onReady: () => { if (!gone) setLive(true); }, onFail: () => { if (!gone) setLive(false); } })); m.showDay(latest.current.at); if (pin) openPin(m, pin);
    }).catch(() => { if (!gone) setLive(false); });
    return () => { gone = true; layers.length = 0; root.removeEventListener('click', go); try { map.current?.map.remove(); } catch { /* 載不到圖磚時它自己收掉了 */ } map.current = null; };
  }, []);
  useLayoutEffect(() => { const b = strip.current!, x = b.querySelector<HTMLElement>('[aria-pressed=true]')!; b.scrollLeft = x.offsetLeft - (b.clientWidth - x.offsetWidth) / 2; }, [at]);
  return <Sheet title="地圖" onClose={onClose} tall>
    <div className="days" ref={strip} role="group" aria-label="看哪一天">{[0, ...days].map(d => <button key={d} type="button" aria-pressed={d === at} onClick={() => { setAt(d); map.current?.showDay(d); }}>{d ? `第 ${d} 天` : '全部'}</button>)}</div>
    <div className="chart" data-live={live === true ? '' : undefined}><Route trip={trip} day={at || undefined} nums="all" /><div ref={host} />{live === false && <p className="hint" role="status">地圖載不到，先看路線</p>}</div>
  </Sheet>;
}

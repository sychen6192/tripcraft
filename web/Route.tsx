// 一份行程的路線：照真的座標畫，一天一個顏色，跟行程頁、地圖上的是同一組。
// 不用網路、不載圖磚，所以離線和 artifact 版也有。首頁靠它認出是哪一趟，對話裡看它一天一天長出來，「自己排」看順路不順路。
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { engine } from '../shared/engine.ts';
import { dayInk } from '../shared/look.ts';
import { apart, fitIn, spots, tags } from '../shared/route.ts';
import type { Trip } from '../shared/trip.ts';
import { look } from './files.ts';

/** 有兩站以上知道位置才畫得出路線 */
export const drawable = (t: Trip | null | undefined, day?: number) => !!t && spots(t, day).length > 1;

/** tile：放在一列最前面的小方塊，只有線和點。day：只畫這一天。nums：站上寫號碼，day 是這天的第幾站，all 是全程的，跟行程頁一樣。next：接下來要去的那一站，畫大一點 */
export function Route({ trip, tile, day, nums, next }: { trip: Trip; tile?: boolean; day?: number; nums?: 'day' | 'all'; next?: string }) {
  const el = useRef<SVGSVGElement>(null), [box, setBox] = useState(tile ? { w: 52, h: 52, em: 0 } : null), theme = trip.theme || engine.pickTheme(trip.title), pts = useMemo(() => spots(trip, day), [trip, day]);
  // 多寬、字多大要看畫面，量過才知道名字放不放得下
  useLayoutEffect(() => { if (tile) return; const o = new ResizeObserver(([{ contentRect: { width: w, height: h }, target }]) => { if (w) setBox(b => { const em = parseFloat(getComputedStyle(target).fontSize); return b && b.w === w && b.h === h && b.em === em ? b : { w, h, em }; }); }); o.observe(el.current!); return () => o.disconnect(); }, [tile]);
  const at = useMemo(() => { if (!box || !pts.length) return null; const f = tile ? fitIn(pts, box.w, box.h, 10) : fitIn(pts, box.w, box.h, 26, 40), here = pts.map(p => ({ ...p, x: p.x * f.s + f.x, y: p.y * f.s + f.y })), on = nums ? apart(here, 25, box.w, box.h, 16) : here; return { ...f, on, tags: tile ? [] : tags(on, box.w, box.h, box.em, nums ? 11 : 5, next), pts: nums ? on.map(p => ({ ...p, x: +((p.x - f.x) / f.s).toFixed(3), y: +((p.y - f.y) / f.s).toFixed(3) })) : pts }; /* 圓圈和號碼要在同一個地方，不能取整數：站很近的時候一格有好幾個像素 */ }, [pts, box, tile, nums, next]);
  // 一天一條線。隔天的第一站用淡淡的虛線接：中間回旅館睡了，那一段不是真的走的路
  const days = [...new Set(pts.map(p => p.day))], ink = (d: number) => { const [light, both] = dayInk(look, theme, d); return { stroke: light, style: { stroke: both } as CSSProperties }; };
  return <svg className={tile ? 'way tile' : nums ? 'way nums' : 'way'} ref={el} viewBox={box ? `0 0 ${box.w} ${box.h}` : undefined} aria-hidden="true">{at && <>
    {/* 線和點的粗細不跟著縮放（vector-effect），所以多排一天、整張縮小的時候，只有位置在動 */}
    <g style={{ transform: `translate(${at.x}px,${at.y}px) scale(${at.s})` }}>
      {at.pts.map((p, i, a) => i > 0 && a[i - 1].day !== p.day && <path key={'h' + p.day} className="hop" d={`M${a[i - 1].x} ${a[i - 1].y}L${p.x} ${p.y}`} />)}
      {days.map(d => <path key={d} className="ln" {...ink(d)} d={'M' + at.pts.filter(p => p.day === d).map(p => `${p.x} ${p.y}`).join('L')} />)}
      {/* 底下的圈全部畫完才畫點：同一個城市的幾站疊在一起，會合成一點，不會每一點旁邊都露出一道月牙 */}
      {(['halo', 'ring', 'pt'] as const).flatMap(c => [...at.pts].sort((a, b) => +(a.key === next) - +(b.key === next)).filter(p => (c === 'halo' ? p.key === next : c === 'pt' || !tile)).map(p => <path key={c + p.key} className={p.key === next ? c + ' next' : c} {...(c !== 'ring' && ink(p.day))} d={`M${p.x} ${p.y}h.01`} />))}
    </g>
    {nums && at.on.map(p => <text key={p.key} className="no" dy=".36em" style={{ transform: `translate(${p.x}px,${p.y}px)` }}>{nums === 'day' ? p.slot + 1 : p.n}</text>)}
    {at.tags.map(t => <text key={'t' + t.key} dy=".95em" style={{ transform: `translate(${t.x}px,${t.y}px)` }}>{t.text}</text>)}
  </>}</svg>;
}

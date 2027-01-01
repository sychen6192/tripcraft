import { useLayoutEffect, useRef } from 'react';
import { engine } from '../shared/engine.ts';
import type { Here } from '../shared/today.ts';

const long = (m: number) => (m < 60 ? `${m} 分鐘` : `${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ''}`);
/** 旅途中貼在行程最下面那一條：接下來去哪、還有多久、按一下就導航。頁首那張卡片一捲就看不到了。
    地圖也放在這裡，不再另外浮一顆：底下已經有兩排了，再疊一顆會蓋住正在讀的字。
    名字再長、系統字再大，也只切在兩行：這一條佔著的地方，正在讀的行程就少掉。按下去那一站寫得完整 */
export function Going({ at, onGo, onMap }: { at: Here; onGo(sel: string): void; /** 沒有的話就不放：電腦上地圖就在旁邊 */ onMap?(): void }) {
  const { now, next } = at, x = (next ?? now)!, el = useRef<HTMLDivElement>(null);
  // 多高記在 --low，底下的提示才不會蓋在上面
  useLayoutEffect(() => { const page = document.documentElement.style, o = new ResizeObserver(() => page.setProperty('--low', `${el.current?.offsetHeight ?? 0}px`)); o.observe(el.current!); return () => { o.disconnect(); page.removeProperty('--low'); }; }, []);
  const [who, when] = !next ? ['現在', `・到 ${x.till}`] : now ? [`現在在${now.name}`, `，到 ${now.till}`] : [at.late ? '明天第一站' : `接下來・還有 ${long(at.left!)}`]; // 後面那段不會被切掉
  return <div className="going" role="region" aria-label="接下來" ref={el}><div className="in"><button type="button" className="t" onClick={() => onGo(x.sel)}><small><span>{who}</span>{when && <span>{when}</span>}</small><b>{next && <span className="at">{at.late && now && '明天 '}{x.at}</span>}{x.name}</b></button>
    {onMap && <button type="button" className="to" aria-label="打開地圖" aria-haspopup="dialog" onClick={onMap}>地圖</button>}{x.lat !== undefined && <a className="to" href={engine.navLink(x.lat, x.lng!, x.name)} target="_blank" rel="noopener">導航</a>}</div></div>;
}

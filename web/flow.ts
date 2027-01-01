// 清單裡的一列多了、少了、換了位置，都滑過去，不要用跳的，才看得出是哪一列動了。只動 transform，不會每一格都重排整頁。
import { useLayoutEffect, useRef } from 'react';
import { calm, QUICK } from './ui.tsx';

/** 超過這麼多列就不動了，量位置比動畫還久 */
const MANY = 200;
/** 跟上一層比的位置。整段一起往下的時候，裡面的列才不會再多動一次；捲動也不會影響。
    「自己排」的一列上面有一行怎麼過去，換到第一站就沒了，所以看卡片在哪，不是看整列 */
const top = (e: Element) => (e.querySelector(':scope>.card') ?? e).getBoundingClientRect().top - e.parentElement!.getBoundingClientRect().top;
/** box 裡面 sel 指的那些，每次畫完就看誰換了位置。of 換了（換一天、換一份行程）是整批不同的東西，不要動。
    hold、settle 給自己拖的清單：放手的那一刻先 hold 記住手上的位置，清掉自己加的 transform，畫好之後從那裡滑過去；沒有重畫的話由 settle 收尾 */
export function useFlow(box: () => HTMLElement | null | undefined, sel: string, of?: unknown) {
  const held = useRef<Map<Element, number> | null>(null), last = useRef(of), turn = useRef(0);
  const rows = () => { const b = box(); if (!b?.offsetHeight || calm()) return null; const all = [...b.querySelectorAll<HTMLElement>(sel)]; return all.length > MANY ? null : all; }, read = () => { const a = rows(); return a && new Map<Element, number>(a.map(e => [e, top(e)])); };
  const run = (was: Map<Element, number>) => {
    const all = rows(); if (!all) return; const t = String(++turn.current); all.forEach(e => e.getAnimations().forEach(a => { if (a.id === 'flow') a.cancel(); })); // 還在動的先收掉，量到的才是最後的位置
    for (const [e, y, r] of all.map(e => [e, top(e), e.getBoundingClientRect()] as const)) {
      const old = was.get(e), d = old === undefined ? 0 : old - y; if ((old !== undefined && Math.abs(d) < 1) || Math.min(r.top, r.top + d) > innerHeight || Math.max(r.bottom, r.bottom + d) < 0) continue;
      if (old === undefined) { e.animate({ opacity: [0, 1] }, QUICK); continue; }
      const a = e.animate({ transform: [`translateY(${d}px)`, 'none'] }, QUICK), p = e.parentElement!; a.id = 'flow';
      p.dataset.flow = t; a.onfinish = a.oncancel = () => { if (p.dataset.flow === t) delete p.dataset.flow; }; // 滑動的這段時間要蓋得住底下的，超出清單的也先不裁，見 styles.css
    }
  };
  const was = held.current ?? read(); // 新的還沒畫上去，現在量到的是舊的
  useLayoutEffect(() => { const same = last.current === of; last.current = of; held.current = null; if (same && was) run(was); });
  return { hold() { held.current = read(); }, settle() { const h = held.current; held.current = null; if (h) run(h); } };
}

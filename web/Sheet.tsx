import { useCallback, useContext, useLayoutEffect, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { calm, Said } from './ui.tsx';

/** 面板。手機從底下滑上來，往下拉就關；電腦上預設在正中間，corner 的貼在右上角，像從按鈕長出來的。
    上面那排跟系統一樣：要填的表單左邊取消、右邊送出（go），改了就算數的右邊是完成，左邊可以放別的（side）。step 是一步一步走的，只有取消。
    dirty：填到一半，關掉之前先問 */
export function Sheet(p: { title: string; onClose(): void; children: ReactNode; corner?: boolean; go?: { form: string; label: string }; step?: boolean; side?: ReactNode; dirty?: boolean }) {
  const d = useRef<HTMLDialogElement>(null), said = useContext(Said), [ask, setAsk] = useState(false), latest = useRef(p); latest.current = p;
  // 先離開正在打的那一格：有些欄位是離開時才存
  const shut = useCallback(() => { (document.activeElement as HTMLElement | null)?.blur(); latest.current.onClose(); }, []), want = useCallback(() => (latest.current.dirty ? setAsk(true) : shut()), []);
  // 收掉的時候一定要經過 close()，焦點才會回到打開它的那顆按鈕
  useLayoutEffect(() => { const el = d.current!; el.showModal(); (el.querySelector<HTMLElement>('[data-first]') ?? el.querySelector('h2'))?.focus(); return () => { away(el); el.close(); }; }, []);
  usePull(d, want);
  return <dialog className={`sheet${p.corner ? ' corner' : ''}`} ref={d} aria-label={p.title} onCancel={e => { if (e.target === d.current) { e.preventDefault(); want(); } }} onClose={e => e.target === d.current && p.onClose()} onClick={e => e.target === d.current && want()}><div className="in">
    <header><span className="l">{p.go || p.step ? <button type="button" onClick={want}>取消</button> : p.side}</span><h2 tabIndex={-1}>{p.title}</h2><span className="r">{p.go ? <button type="submit" form={p.go.form}>{p.go.label}</button> : !p.step && <button type="button" onClick={want}>完成</button>}</span></header>{p.children}
  </div><p className="sr" role="status">{said}</p>{ask && <Drop onNo={() => setAsk(false)} onYes={shut} />}</dialog>;
}

function Drop(p: { onNo(): void; onYes(): void }) {
  const d = useRef<HTMLDialogElement>(null); useLayoutEffect(() => { const el = d.current!; el.showModal(); return () => el.close(); }, []);
  return <dialog className="drop" ref={d} role="alertdialog" aria-labelledby="drop" onCancel={e => { e.preventDefault(); p.onNo(); }}><p id="drop">還沒存，要丟掉嗎？</p>
    <div><button className="no" type="button" onClick={p.onYes}>丟掉</button><button type="button" autoFocus onClick={p.onNo}>繼續填</button></div></dialog>;
}

/** 滑出去。面板一關 React 就把它收走了，所以留一份影子來滑；畫面上的事馬上就算數，不用等它滑完。
    後面那層暗的在滑完之前擋著：連按兩下的時候，第二下才不會按到底下的東西 */
function away(d: HTMLDialogElement) {
  if (calm()) return; const g = document.createElement('div'), dim = document.createElement('div'), copy = d.cloneNode(true) as HTMLElement; copy.querySelectorAll('.drop').forEach(x => x.remove());
  const a = d.querySelectorAll<HTMLInputElement>('.in *'), b = copy.querySelectorAll<HTMLInputElement>('.in *'), phone = matchMedia('(max-width:640px)').matches, how = { duration: 220, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' as const };
  g.className = d.className + ' ghost'; g.inert = true; g.setAttribute('aria-hidden', 'true'); g.append(...copy.childNodes); dim.className = phone || !d.classList.contains('corner') ? 'dim' : 'dim clear'; document.body.append(dim, g);
  // 打進去的字、捲到哪，複製的時候不會跟著來
  a.forEach((x, i) => { const y = b[i]; y.removeAttribute('id'); if (/^(INPUT|SELECT|TEXTAREA)$/.test(x.tagName)) { y.value = x.value; y.checked = x.checked; } if (x.scrollLeft) y.scrollLeft = x.scrollLeft; }); g.scrollTop = d.scrollTop;
  dim.animate({ opacity: [1, 0] }, how); g.animate(phone ? { transform: [d.style.transform || 'none', 'translateY(100%)'] } : { opacity: [1, 0], transform: ['none', 'scale(.97)'] }, how); setTimeout(() => { g.remove(); dim.remove(); }, how.duration);
}

/** 手機上往下拉就關，跟系統的面板一樣：拉標題那排隨時可以，拉內容要先捲到最上面。拉不夠遠就彈回去 */
function usePull(d: RefObject<HTMLDialogElement | null>, close: () => void) {
  useEffect(() => {
    const el = d.current!, phone = matchMedia('(max-width:640px)'); let from: { x: number; y: number } | null = null, on = false, y = 0, at = 0, fast = 0;
    const start = (e: TouchEvent) => { const t = e.target as Element; on = false; from = phone.matches && e.touches.length === 1 && !t.closest('.grip,.drop') && (el.scrollTop <= 0 || t.closest('header')) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; };
    const move = (e: TouchEvent) => {
      if (!from) return; const dx = e.touches[0].clientX - from.x, dy = e.touches[0].clientY - from.y; if (!dx && !dy) return;
      if (!on) { if (dy <= 0 || Math.abs(dx) > dy) { from = null; return; } on = true; y = 0; at = e.timeStamp; el.classList.add('pull'); }
      if (e.cancelable) e.preventDefault(); const next = Math.max(0, dy); fast = (next - y) / Math.max(1, e.timeStamp - at); at = e.timeStamp; y = next; el.style.transform = `translateY(${y}px)`;
    };
    const end = () => { if (!on) return; on = false; from = null; el.classList.remove('pull'); el.style.transform = ''; if (y > Math.min(150, el.clientHeight / 3) || (fast > 0.5 && y > 24)) close(); };
    // 要能擋下捲動，所以不能是 passive
    el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('touchmove', move, { passive: false }); el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
  }, []);
}

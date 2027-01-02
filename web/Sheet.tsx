import { useCallback, useContext, useLayoutEffect, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { early, Felt } from './feel.tsx';
import { calm, covered, Said } from './ui.tsx';

/** 面板。手機從底下滑上來，往下拉就關；電腦上預設在正中間，corner 的貼在右上角，像從按鈕長出來的。
    上面那排跟系統一樣：要填的表單左邊取消、右邊送出（go），改了就算數的右邊是完成，左邊可以放別的（side）。step 是一步一步走的，只有取消。
    dirty：填到一半，關掉之前先問 */
export function Sheet(p: { title: string; onClose(): void; children: ReactNode; corner?: boolean; go?: { form: string; label: string }; step?: boolean; side?: ReactNode; dirty?: boolean; /** 固定拉到最高：裡面換一天、少一站的時候，上面那排不會跟著跳 */ tall?: boolean }) {
  const d = useRef<HTMLDialogElement>(null), said = useContext(Said), [ask, setAsk] = useState(false), latest = useRef(p); latest.current = p;
  // 先離開正在打的那一格：有些欄位是離開時才存
  const shut = useCallback(() => { (document.activeElement as HTMLElement | null)?.blur(); latest.current.onClose(); }, []), want = useCallback(() => (latest.current.dirty ? setAsk(true) : shut()), []);
  // 收掉的時候一定要經過 close()，焦點才會回到打開它的那顆按鈕。
  // 先放游標，再開始滑（data-in）：iPhone 看游標進去那一刻，那一格在哪，來決定整頁要往上推多少。還在螢幕底下就放，會推過頭，標題和那一格都跑到螢幕外面
  useLayoutEffect(() => { const el = d.current!; el.showModal(); (el.querySelector<HTMLElement>('[data-first]') ?? el.querySelector('h2'))?.focus(); el.dataset.in = ''; return () => { away(el); el.close(); }; }, []);
  useBoard(d); usePull(d, want);
  return <dialog className={`sheet${p.corner ? ' corner' : ''}${p.tall ? ' tall' : ''}`} ref={d} aria-label={p.title} onCancel={e => { if (e.target === d.current) { e.preventDefault(); want(); } }} onClose={e => e.target === d.current && p.onClose()} onClick={e => e.target === d.current && want()}><div className="in">
    <header><span className="l">{p.go || p.step ? <button type="button" onClick={want}>取消</button> : p.side}</span><h2 tabIndex={-1}>{p.title}</h2><span className="r">{p.go ? <button type="submit" form={p.go.form} onClick={early}>{p.go.label}<Felt /></button> : !p.step && <button type="button" onClick={want}>完成</button>}</span></header>{p.children}
  </div><p className="sr" role="status">{said}</p>{ask && <Drop say="還沒存，要丟掉嗎？" no="繼續填" yes="丟掉" onNo={() => setAsk(false)} onYes={shut} />}</dialog>;
}

/** 系統的小提示窗：問一句，兩個字按鈕。做下去救不回來、或會換一個帳號的才用；children 是底下的說明。
    fine：不是在刪東西，要做的那顆照系統放右邊、不用紅色 */
export function Drop(p: { say: string; no: string; yes: string; fine?: boolean; busy?: boolean; onNo(): void; onYes(): void; children?: ReactNode }) {
  // 游標先停在不會出事的那顆。交給 showModal 的話它會挑第一顆，剛好是「丟掉」，手一快按 Enter 就沒了
  const d = useRef<HTMLDialogElement>(null), no = useRef<HTMLButtonElement>(null); useLayoutEffect(() => { const el = d.current!; el.showModal(); no.current!.focus(); return () => el.close(); }, []);
  return <dialog className="drop" ref={d} role="alertdialog" aria-labelledby="drop" aria-describedby={p.children ? 'drop-more' : undefined} onCancel={e => { e.preventDefault(); if (!p.busy) p.onNo(); }}><p id="drop">{p.say}</p>{p.children && <p className="more" id="drop-more">{p.children}</p>}
    <div className={p.fine ? 'fine' : undefined}><button className={p.fine ? undefined : 'no'} type="button" disabled={p.busy} onClick={p.onYes}>{p.yes}</button><button type="button" ref={no} disabled={p.busy} onClick={p.onNo}>{p.no}</button></div></dialog>;
}

/** 滑出去。面板一關 React 就把它收走了，所以留一份影子來滑；畫面上的事馬上就算數，不用等它滑完。
    後面那層暗的在滑完之前擋著：連按兩下的時候，第二下才不會按到底下的東西 */
function away(d: HTMLDialogElement) {
  if (calm()) return; const g = document.createElement('div'), dim = document.createElement('div'), copy = d.cloneNode(true) as HTMLElement; copy.querySelectorAll('.drop').forEach(x => x.remove());
  const a = d.querySelectorAll<HTMLInputElement>('.in *'), b = copy.querySelectorAll<HTMLInputElement>('.in *'), phone = matchMedia('(max-width:640px)').matches, how = { duration: 220, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' as const };
  g.className = d.className + ' ghost'; g.style.cssText = d.style.cssText; g.inert = true; g.setAttribute('aria-hidden', 'true'); g.append(...copy.childNodes); dim.className = phone || !d.classList.contains('corner') ? 'dim' : 'dim clear'; document.body.append(dim, g);
  // 打進去的字、捲到哪，複製的時候不會跟著來
  a.forEach((x, i) => { const y = b[i]; y.removeAttribute('id'); if (/^(INPUT|SELECT|TEXTAREA)$/.test(x.tagName)) { y.value = x.value; y.checked = x.checked; } if (x.scrollLeft) y.scrollLeft = x.scrollLeft; }); g.scrollTop = d.scrollTop;
  dim.animate({ opacity: [1, 0] }, how); g.animate(phone ? { transform: [d.style.transform || 'none', 'translateY(100%)'] } : { opacity: [1, 0], transform: ['none', 'scale(.97)'] }, how); setTimeout(() => { g.remove(); dim.remove(); }, how.duration);
}

/** iPhone 的鍵盤是蓋上來的，網頁不知道自己變矮了，面板的下半截會被擋住。鍵盤出來就把面板放進看得到的那一塊，正在填的那一格也捲到看得見的地方。
    Android 會自己把網頁變矮，算出來沒有被蓋住的，就不用動 */
function useBoard(d: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const el = d.current!, v = window.visualViewport; if (!v) return;
    const fit = () => {
      const hid = covered(); for (const [k, n] of [['--see', v.height], ['--off', v.offsetTop], ['--kb', Math.max(0, hid - v.offsetTop)]] as const) if (hid) el.style.setProperty(k, `${n}px`); else el.style.removeProperty(k);
      const at = document.activeElement; if (!hid || !at?.matches('input,select,textarea') || !el.contains(at)) return;
      const a = at.getBoundingClientRect(), b = el.getBoundingClientRect(), top = b.top + el.querySelector('header')!.offsetHeight + 8, low = b.bottom - 16; if (a.bottom > low) el.scrollTop += a.bottom - low; else if (a.top < top) el.scrollTop -= top - a.top;
    };
    fit(); v.addEventListener('resize', fit); v.addEventListener('scroll', fit); return () => { v.removeEventListener('resize', fit); v.removeEventListener('scroll', fit); };
  }, []);
}

/** 手機上往下拉就關，跟系統的面板一樣：拉標題那排隨時可以，拉內容要先捲到最上面。拉不夠遠就彈回去 */
function usePull(d: RefObject<HTMLDialogElement | null>, close: () => void) {
  useEffect(() => {
    const el = d.current!, phone = matchMedia('(max-width:640px)'); let from: { x: number; y: number } | null = null, on = false, y = 0, at = 0, fast = 0;
    const start = (e: TouchEvent) => { const t = e.target as Element; on = false; from = phone.matches && e.touches.length === 1 && !t.closest('.grip,.drop,.chart') && (el.scrollTop <= 0 || t.closest('header')) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; };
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

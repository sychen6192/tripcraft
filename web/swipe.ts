// 清單的一列往左滑，露出「刪除」；滑過一半就直接刪，跟系統的清單一樣。一次只開一列，碰到別的地方就收起來。
// 滑不是唯一的做法：首頁有「編輯」，記帳點進去也能刪，所以那顆按鈕不給鍵盤和讀螢幕的軟體。
import { useEffect, useState } from 'react';
import { feel } from './feel.tsx';
const WIDE = 84;
/** 掛在清單上。要能滑的那一列放一個 .slide（會動的內容）和一顆 .wipe（底下露出來的） */
export function useSwipe<T extends HTMLElement>() {
  const [ul, setUl] = useState<T | null>(null);
  useEffect(() => {
    if (!ul) return; let row: HTMLElement | null = null, from: { x: number; y: number; at: number } | null = null, on = false, x = 0, /** 滑過頭了，放手就刪 */ far = false, open: HTMLElement | null = null;
    const put = (r: HTMLElement, v: number) => { r.style.setProperty('--x', `${v}px`); r.toggleAttribute('data-open', v < 0); }, shut = () => { if (open) put(open, 0); open = null; };
    const start = (e: TouchEvent) => { const r = (e.target as Element).closest<HTMLElement>('li:has(>.wipe)'); if (open && r !== open) shut(); on = far = false; row = e.touches.length === 1 ? r : null; from = row && { x: e.touches[0].clientX, y: e.touches[0].clientY, at: row === open ? -WIDE : 0 }; };
    const move = (e: TouchEvent) => {
      if (!row || !from) return; const dx = e.touches[0].clientX - from.x, dy = e.touches[0].clientY - from.y; if (!on) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; if (Math.abs(dy) > Math.abs(dx) || (dx > 0 && !from.at)) { row = null; return; } on = true; row.classList.add('drag'); }
      if (e.cancelable) e.preventDefault(); x = Math.min(0, from.at + dx); put(row, x); const now = x < -row.clientWidth * 0.55; if (now !== far) feel(now ? 'hold' : 'tick'); far = now;
    };
    const end = () => { if (!row || !on) return; const r = row; row = null; r.classList.remove('drag'); if (far) { put(r, -r.clientWidth); open = null; r.querySelector<HTMLElement>('.wipe')!.click(); } else if (x < -WIDE / 2) { put(r, -WIDE); open = r; } else { put(r, 0); open = null; } };
    // 開著的時候點那一列是收起來，不是打開它；手指剛滑完放開也不算點
    const tap = (e: MouseEvent) => { const t = e.target as Element; if (!t.closest('.wipe') && t.closest('[data-open],.drag')) { e.preventDefault(); e.stopPropagation(); shut(); } }, away = (e: Event) => { if (open && !open.contains(e.target as Node)) shut(); };
    ul.addEventListener('touchstart', start, { passive: true }); ul.addEventListener('touchmove', move, { passive: false }); ul.addEventListener('touchend', end); ul.addEventListener('touchcancel', end); ul.addEventListener('click', tap, true); document.addEventListener('touchstart', away, { passive: true });
    return () => { ul.removeEventListener('touchstart', start); ul.removeEventListener('touchmove', move); ul.removeEventListener('touchend', end); ul.removeEventListener('touchcancel', end); ul.removeEventListener('click', tap, true); document.removeEventListener('touchstart', away); };
  }, [ul]);
  return setUl;
}

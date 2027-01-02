// 手上震一下。一種感覺只有一個意思，幾毫秒都寫在 look.ts 的 SHAKE，別的地方不要自己挑。少才有用：換分頁、展開、一般的按鈕都不震。
// Android 用 navigator.vibrate。iPhone 的網頁叫不動，只有系統的開關會震，而且要手指真的按在開關或它的 label 上，按一下震一下。
// 所以要震的按鈕裡放一塊看不見的 label（Felt），做成了才把一顆藏著的開關塞進去，瀏覽器接著把這一下算到它身上。拖著走的、過一會才知道結果的，iPhone 就沒有。
import type { MouseEvent } from 'react';
import { SHAKE } from '../shared/look.ts';
import { ls } from './store.ts';

const STILL = 'tpw:still';
const shakes = 'vibrate' in navigator, borrows = !shakes && 'switch' in HTMLInputElement.prototype;
/** 震動關掉了沒。iPhone 在系統的設定裡關，can 是這台要不要放開關 */
export const still = { can: shakes && matchMedia('(pointer:coarse)').matches, get on() { return ls.get(STILL) === '1'; }, set(v: boolean) { if (v) ls.set(STILL, '1'); else ls.del(STILL); } };

let until = 0, loud = 0, /** iPhone：手指現在按著的那一塊 */ under: Element | null = null; const knob = document.createElement('input');
/** 結果（存好了、沒成）一定要講。一格一格的、抓住的，還在震的時候就讓過去，拖得快才不會糊成一片；「抓住了」蓋得過一格，不然不知道放手會刪。減少動態的人不震 */
export function feel(k: keyof typeof SHAKE) {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  if (borrows) { if (k !== 'no') under?.append(knob); return; } // 只有一種震法，沒成的就不震
  const now = performance.now(), at = k === 'tick' ? 0 : k === 'hold' ? 1 : 2; if (!shakes || still.on || !navigator.userActivation?.hasBeenActive || (at < 2 && at <= loud && now < until)) return;
  loud = at; until = now + SHAKE[k].reduce((a, b) => a + b, 40); navigator.vibrate(SHAKE[k]);
}

// 勾起來、切開關都一樣震。iPhone 的是系統自己震的
document.addEventListener('change', e => { if ((e.target as Element).matches?.('[type=checkbox]')) feel('tick'); });
if (borrows) {
  knob.type = 'checkbox'; knob.hidden = true; knob.tabIndex = -1; knob.setAttribute('switch', ''); for (const k of ['click', 'input', 'change']) knob.addEventListener(k, e => e.stopPropagation());
  document.addEventListener('click', e => { const n = e.composedPath()[0] as Element; if (n === knob) return; under = e.isTrusted && n.matches?.('.feel') ? n : null; if (under) setTimeout(() => { under = null; knob.remove(); }); }, true);
}
/** 放在按鈕裡面，只有 iPhone 才有。鍵盤停不到，讀螢幕的軟體也不會唸 */
export const Felt = () => (borrows ? <label className="feel" aria-hidden="true" /> : null);
/** 行程頁的按鈕和格子不是 React 畫的，畫好再加。格子蓋滿整列，手指直接落在開關上會捲不動，所以讓開，給底下的 label 接 */
export function arm(buttons: Iterable<HTMLElement>, boxes: Iterable<HTMLElement>) {
  if (!borrows) return; for (const b of buttons) { const l = document.createElement('label'); l.className = 'feel'; l.setAttribute('aria-hidden', 'true'); b.append(l); }
  for (const x of boxes) { x.setAttribute('switch', ''); x.setAttribute('role', 'checkbox'); x.style.pointerEvents = 'none'; }
}
/** 送出表單的那一顆。iPhone 要在按下去的當下就知道存好了沒，平常是先算完這一下、再送出，所以自己先送 */
export const early = borrows ? (e: MouseEvent<HTMLButtonElement>) => { const b = e.currentTarget; b.type = 'button'; b.form!.requestSubmit(); setTimeout(() => { b.type = 'submit'; }); } : undefined;

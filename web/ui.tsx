import { createContext, Fragment, useCallback, useEffect, useRef, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { feel } from './feel.tsx';

const PATHS = {
  back: 'm15 5-7 7 7 7', next: 'm9 5 7 7-7 7', write: 'M12 5H7a2.5 2.5 0 0 0-2.5 2.5V17A2.5 2.5 0 0 0 7 19.5h9.5A2.5 2.5 0 0 0 19 17v-5M18.1 3.9a1.5 1.5 0 0 1 2.1 2.1l-8 8-3 .9.9-3z', plus: 'M12 5v14M5 12h14', send: 'M12 19V5M6 11l6-6 6 6', down: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  globe: 'M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0', x: 'M6 6l12 12M18 6 6 18',
  food: 'M7 3v7a2.5 2.5 0 0 0 5 0V3M9.5 12.5V21M17 21V3c-2 1-3 3.5-3 6.5V13h3', ride: 'M7 4h10a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a2 2 0 0 1 2-2M5 11h14M9 14.5v.01M15 14.5v.01M8.5 18 7 21M15.5 18l1.5 3', stay: 'M3 19V6M3 15h18v4M21 15v-2a4 4 0 0 0-4-4h-6v6M7 12a1.6 1.6 0 1 0 0-3.2A1.6 1.6 0 0 0 7 12', fun: 'M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4zM14.5 6.5v2M14.5 11v2M14.5 15.5v2', shop: 'M6 8h12l1 12H5zM9 8V7a3 3 0 0 1 6 0v1', other: 'M5 12h.01M12 12h.01M19 12h.01', lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3', to: 'M4 12h15M13 6l6 6-6 6',
  check: 'M5 12.5 10 17l9-10', warn: 'M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.2', cal: 'M6 6h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2M4 11h16M8 3.5V8M16 3.5V8', stop: 'M8 8h8v8H8z', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20.5c0-4 3.5-6 7.5-6s7.5 2 7.5 6', people: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 19.5c0-3.5 3-5 6.5-5s6.5 1.5 6.5 5M16 4.8a3.4 3.4 0 0 1 0 6.4M18 14.9c2.2.7 3.5 2.2 3.5 4.6', file: 'M13.5 3.5H7A1.8 1.8 0 0 0 5.2 5.3v13.4A1.8 1.8 0 0 0 7 20.5h10a1.8 1.8 0 0 0 1.8-1.8V8.8zM13.5 3.5v5.3h5.3', grip: 'M4.5 8.5h15M4.5 12h15M4.5 15.5h15', updown: 'm7 9.5 5-5 5 5M7 14.5l5 5 5-5', more: 'm6 9.5 6 6 6-6', find: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13M15.3 15.3 20 20', info: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17M12 11v5.5M12 7.8v.01',
  pin: 'M12 21c-3.7-3.4-6.5-7.2-6.5-11a6.5 6.5 0 0 1 13 0c0 3.8-2.8 7.6-6.5 11zM12 12.4a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8',
  chat: 'M12 4.2c-4.9 0-8.8 3.2-8.8 7.2 0 2.3 1.2 4.3 3.1 5.6-.1 1-.6 2-1.4 2.8 1.7-.1 3.2-.7 4.4-1.6.9.2 1.8.3 2.7.3 4.9 0 8.8-3.2 8.8-7.1S16.9 4.2 12 4.2z', trip: 'M5.7 8.3h12.6a2.2 2.2 0 0 1 2.2 2.2v6.8a2.2 2.2 0 0 1-2.2 2.2H5.7a2.2 2.2 0 0 1-2.2-2.2v-6.8a2.2 2.2 0 0 1 2.2-2.2z', money: 'M5.6 5.6h12.8a2.4 2.4 0 0 1 2.4 2.4v8a2.4 2.4 0 0 1-2.4 2.4H5.6A2.4 2.4 0 0 1 3.2 16V8a2.4 2.4 0 0 1 2.4-2.4z', share: 'M12 15V4M8 7.5l4-4 4 4M6 11H5v9h14v-9h-1', link: 'M9 15 15 9M10 6l1-1a4.2 4.2 0 0 1 6 6l-1 1M14 18l-1 1a4.2 4.2 0 0 1-6-6l1-1',
};
export const Icon = ({ n }: { n: keyof typeof PATHS }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[n]} fill={n === 'stop' ? 'currentColor' : undefined} strokeWidth={n === 'other' ? 3.2 : undefined} /></svg>;

/** 分頁列的圖示：沒選到的是線，選到的是實心，跟系統一樣。後面那段線不填色：行李箱的提把、卡片上的橫條 */
const LINES = { chat: '', trip: 'M8.8 8.3V6.5a2 2 0 0 1 2-2h2.4a2 2 0 0 1 2 2v1.8', money: 'M3.2 10h17.6' };
export const TabIcon = ({ n, on }: { n: keyof typeof LINES; on: boolean }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[n]} fill={on ? 'currentColor' : undefined} />{LINES[n] && <path d={LINES[n]} className={on && n === 'money' ? 'cut' : undefined} />}</svg>;
/** 清單編輯時左邊的圓：紅的拿掉、綠的加進來；勾起來的、還沒勾的 */
export const Dot = ({ n }: { n: 'minus' | 'plus' | 'on' | 'off' | 'clash' | 'lack' | 'ok' }) => <svg className={'i dot-' + n} viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r={n === 'off' ? 9.6 : 10.5} /><path d={{ minus: 'M7.5 12h9', plus: 'M7.5 12h9M12 7.5v9', on: 'm7.6 12.4 3.1 3.1 5.8-6.6', ok: 'm7.6 12.4 3.1 3.1 5.8-6.6', off: '', clash: 'M12 6.8v6M12 16.8v.01', lack: 'M12 6.8v6M12 16.8v.01' }[n]} /></svg>;

/** 一列選單：左邊名稱，右邊現在的值。真的 select 透明地蓋在整列上，所以按哪裡都打得開，跳出來的是系統自己的選單 */
export function Pick({ label, text, children, ...rest }: { label: ReactNode; /** 右邊顯示的字 */ text: ReactNode; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  return <label className="fr"><span>{label}</span><span className="v" aria-hidden="true">{text}<Icon n="updown" /></span><select {...rest}>{children}</select></label>;
}
/** 一列日期或時間。手機上右邊的字自己寫，真的欄位跟 Pick 一樣透明地蓋在整列上：iPhone 會自己改日期欄位的寬度，框框會凸到螢幕外面，沒填的時候又是空白一塊。
    電腦看得到真的欄位，才能用鍵盤一格一格打 */
export function PickWhen({ label, text, ...rest }: { label: ReactNode; /** 右邊顯示的字 */ text: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <label className="fr"><span>{label}</span><span className="v" aria-hidden="true"><span className="day">{text}</span></span><input type="date" {...rest} /></label>;
}
/** 開關。Safari 有系統的那一種（還會震一下），其他瀏覽器用 styles.css 畫的 */
export function Toggle({ label, ...rest }: { label: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return <label className="fr"><span>{label}</span><input type="checkbox" role="switch" className="sw" {...{ switch: '' }} {...rest} /></label>;
}
/** 兩三個選一個，底下那塊白的會滑過去。at 是選到第幾個，還沒選是 -1 */
export const Half = ({ at, children, ...rest }: { at: number; children: ReactNode[] } & HTMLAttributes<HTMLDivElement>) => <div className="half" data-on={at < 0 ? undefined : ''} style={{ '--n': children.length, '--i': Math.max(at, 0) } as CSSProperties} {...rest}>{children}</div>;
if ('switch' in HTMLInputElement.prototype) document.documentElement.dataset.switch = '';
/** 還沒有東西的時候放在中間的那一塊 */
export const Empty = ({ icon, title, children }: { icon: keyof typeof LINES; title: string; children?: ReactNode }) => <div className="empty"><TabIcon n={icon} on={false} /><h2>{title}</h2>{children && <p>{children}</p>}</div>;

/** 等待中的轉圈 */
export const Spin = () => <svg className="spin" viewBox="0 0 24 24" aria-hidden="true">{[...Array(8)].map((_, i) => <path key={i} d="M12 3.2v4.4" transform={`rotate(${i * 45} 12 12)`} opacity={0.2 + i * 0.1} />)}</svg>;
/** 畫面上剛跳出來的那句提示。面板打開時外面的東西讀螢幕的軟體都唸不到，所以面板裡要再放一份 */
export const Said = createContext('');
/** 跳一句提示。帶 undo 的話後面多一顆「復原」 */
export type Say = (s: string, undo?: () => void) => void;

/** 欄位底下的錯誤。跟欄位分開放（不要包在 label 裡），再用 wrong() 接起來，讀螢幕的軟體才知道是哪一格。
    跳出來的時候游標會過去；什麼都沒改又送一次，就再過去一次，不然看起來像沒按到 */
export function Bad({ id, say }: { id: string; say?: string | null | false }) {
  const p = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!say) return; const at = () => { if (!p.current) return; feel('no'); document.querySelector<HTMLElement>(`input[aria-describedby="${id}"]`)?.focus(); p.current.scrollIntoView({ block: 'nearest' }); }; // 剛好在看不到的地方就捲過去
    const again = () => setTimeout(at), form = p.current!.closest('form'); at(); form?.addEventListener('submit', again); return () => form?.removeEventListener('submit', again);
  }, [say]);
  return say ? <p className="bad" id={id} role="alert" ref={p}>{say}</p> : null;
}
/** 有錯的那一格要加的屬性 */
export const wrong = (id: string, say?: string | null | false) => (say ? { 'aria-invalid': true, 'aria-describedby': id } as const : {});
/** 剛按的那顆做完就不見了，焦點會掉到最外面，用鍵盤和讀螢幕的人就不知道自己在哪。畫好之後放到 f 指的那一個；焦點自己去了別的地方就不動。
 *  忙的時候不是下一格就畫好，所以多看幾格：那顆還在就等它，放過去的又被換掉就再放一次。連按的時候只聽最後那一次：前一次等的那一列已經不見了，會把焦點搶去標題 */
let landing = 0;
export const land = (f: () => HTMLElement | null | undefined) => {
  const me = ++landing; let mine = document.activeElement, n = 0; const look = () => { if (me !== landing) return; const at = document.activeElement; if (!at || at === document.body) { mine = f() ?? null; (mine as HTMLElement | null)?.focus({ preventScroll: true }); } else if (at !== mine) return; if (++n < 20) requestAnimationFrame(look); }; requestAnimationFrame(look);
};
/** 換了一頁、或問答卡收起來之後：電腦上留在輸入框可以接著打，手機上不要把鍵盤叫出來，放在標題 */
export const main = () => document.querySelector<HTMLElement>(matchMedia('(pointer:fine)').matches ? '#msg' : 'h1');
/** 鍵盤蓋住畫面多高，沒有就是 0。放大來看的時候不算；差一點點的是網址列在收放 */
export const covered = () => { const v = window.visualViewport, h = v && v.scale < 1.05 ? innerHeight - v.height : 0; return h > 120 ? h : 0; };
/** 系統設了減少動態 */
export const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
/** 橫著捲的那幾排（跳到哪一天、地圖看哪一天）：亮著的那一顆放到中間 */
export const center = (row: HTMLElement | null, glide = false) => { const x = row?.querySelector('[aria-current],[aria-pressed=true]'); if (!row || !x) return; const a = x.getBoundingClientRect(), r = row.getBoundingClientRect(); row.scrollTo({ left: row.scrollLeft + a.left - r.left - (r.width - a.width) / 2, behavior: glide && !calm() ? 'smooth' : 'auto' }); };
/** 用鍵盤走到只露一半的那一顆，瀏覽器不會自己捲，這裡補上。聽的是 focusin；行程頁在 shadow root 裡，焦點在裡面換，外面聽不到，那邊自己掛一次 */
export const whole = (e: Event) => { const n = e.composedPath()[0], row = n instanceof HTMLElement && n.matches('button:focus-visible') ? n.parentElement : null; if (row && row.scrollWidth > row.clientWidth + 1) (n as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
/** 跟 styles.css 的 --quick、--glide 同一組，給程式自己動的東西用 */
export const QUICK = { duration: 200, easing: 'cubic-bezier(.32,.72,0,1)' } as const;
/** 新進來的東西從底下一點點浮上來。掛在 ref 上：這一塊剛打開時本來就有的不動，後來才多的才動 */
export function useRise() {
  const live = useRef(false); useEffect(() => { live.current = true; }, []);
  return useCallback((e: HTMLElement | null) => { if (e && live.current && !calm()) e.animate({ opacity: [0, 1], transform: ['translateY(10px)', 'none'] }, QUICK); }, []);
}

function inline(s: string): ReactNode[] {
  const out: ReactNode[] = []; let last = 0;
  for (const m of s.matchAll(/\*\*(.+?)\*\*|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g)) { out.push(s.slice(last, m.index), m[1] ? <strong key={m.index}>{m[1]}</strong> : <a key={m.index} href={m[3]} target="_blank" rel="noopener">{m[2]}</a>); last = m.index + m[0].length; }
  return [...out, s.slice(last)];
}
/** 夠用就好的 markdown：段落、條列、粗體、https 連結。全部走 React 節點，沒有 innerHTML */
export function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = []; let items: ReactNode[] = [], kind: 'ul' | 'ol' = 'ul';
  const flush = () => { if (items.length) { const T = kind; out.push(<T key={out.length}>{items}</T>); items = []; } };
  for (const line of text.split('\n')) {
    const li = !/^\s*\*\*/.test(line) && /^\s*(?:([-*・])|(\d+)[.)、])\s*(.+)/.exec(line), h = /^#{1,6}\s+(.+)/.exec(line);
    if (li) { const k = li[2] ? 'ol' : 'ul'; if (k !== kind) { flush(); kind = k; } items.push(<li key={items.length}>{inline(li[3])}</li>); continue; }
    flush(); if (line.trim()) out.push(h ? <h4 key={out.length}>{inline(h[1])}</h4> : <p key={out.length}>{inline(line)}</p>);
  }
  flush(); return <Fragment>{out}</Fragment>;
}

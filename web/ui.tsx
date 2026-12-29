import { createContext, Fragment, useEffect, useRef, type ReactNode } from 'react';

const PATHS = {
  back: 'm15 5-7 7 7 7', next: 'm9 5 7 7-7 7', write: 'M12 5H7a2.5 2.5 0 0 0-2.5 2.5V17A2.5 2.5 0 0 0 7 19.5h9.5A2.5 2.5 0 0 0 19 17v-5M18.1 3.9a1.5 1.5 0 0 1 2.1 2.1l-8 8-3 .9.9-3z', plus: 'M12 5v14M5 12h14', send: 'M12 19V5M6 11l6-6 6 6', down: 'M12 4v11M7 11l5 5 5-5M5 20h14', up: 'M12 16V5M7 9l5-5 5 5M5 20h14',
  globe: 'M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0', x: 'M6 6l12 12M18 6 6 18', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  food: 'M7 3v7a2.5 2.5 0 0 0 5 0V3M9.5 12.5V21M17 21V3c-2 1-3 3.5-3 6.5V13h3', ride: 'M7 4h10a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a2 2 0 0 1 2-2M5 11h14M9 14.5v.01M15 14.5v.01M8.5 18 7 21M15.5 18l1.5 3', stay: 'M3 19V6M3 15h18v4M21 15v-2a4 4 0 0 0-4-4h-6v6M7 12a1.6 1.6 0 1 0 0-3.2A1.6 1.6 0 0 0 7 12', fun: 'M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4zM14.5 6.5v2M14.5 11v2M14.5 15.5v2', shop: 'M6 8h12l1 12H5zM9 8V7a3 3 0 0 1 6 0v1', other: 'M5 12h.01M12 12h.01M19 12h.01', lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3', to: 'M4 12h15M13 6l6 6-6 6',
  check: 'M5 12.5 10 17l9-10', warn: 'M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.2', cal: 'M6 6h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2M4 11h16M8 3.5V8M16 3.5V8', stop: 'M8 8h8v8H8z', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20.5c0-4 3.5-6 7.5-6s7.5 2 7.5 6', people: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 19.5c0-3.5 3-5 6.5-5s6.5 1.5 6.5 5M16 4.8a3.4 3.4 0 0 1 0 6.4M18 14.9c2.2.7 3.5 2.2 3.5 4.6', grip: 'M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01', share: 'M12 15V4M8 7.5l4-4 4 4M6 11H5v9h14v-9h-1', link: 'M9 15 15 9M10 6l1-1a4.2 4.2 0 0 1 6 6l-1 1M14 18l-1 1a4.2 4.2 0 0 1-6-6l1-1',
};
export const Icon = ({ n }: { n: keyof typeof PATHS }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[n]} fill={n === 'stop' ? 'currentColor' : undefined} strokeWidth={n === 'other' ? 3.2 : undefined} /></svg>;

/** 等待中的轉圈 */
export const Spin = () => <svg className="spin" viewBox="0 0 24 24" aria-hidden="true">{[...Array(8)].map((_, i) => <path key={i} d="M12 3.2v4.4" transform={`rotate(${i * 45} 12 12)`} opacity={0.2 + i * 0.1} />)}</svg>;
/** 畫面上剛跳出來的那句提示。面板打開時外面的東西讀螢幕的軟體都唸不到，所以面板裡要再放一份 */
export const Said = createContext('');
/** 跳一句提示。帶 undo 的話後面多一顆「復原」 */
export type Say = (s: string, undo?: () => void) => void;

/** 欄位底下的錯誤。跟欄位分開放（不要包在 label 裡），再用 wrong() 接起來，讀螢幕的軟體才知道是哪一格。跳出來的時候游標會過去 */
export function Bad({ id, say }: { id: string; say?: string | null | false }) {
  const p = useRef<HTMLParagraphElement>(null); useEffect(() => { if (!say) return; document.querySelector<HTMLElement>(`input[aria-describedby="${id}"]`)?.focus(); p.current!.scrollIntoView({ block: 'nearest' }); }, [say]); // 剛好在看不到的地方就捲過去
  return say ? <p className="bad" id={id} role="alert" ref={p}>{say}</p> : null;
}
/** 有錯的那一格要加的屬性 */
export const wrong = (id: string, say?: string | null | false) => (say ? { 'aria-invalid': true, 'aria-describedby': id } as const : {});
/** 系統設了減少動態 */
export const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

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

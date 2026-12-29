import { useEffect, useState, type ReactNode } from 'react';
import { textOf } from '../shared/chat.ts';
import { engine } from '../shared/engine.ts';
import { todayISO, type Trip } from '../shared/trip.ts';
import { samples } from './files.ts';
import { progress } from './follow.ts';
import { useStore, type Rec } from './store.ts';
import { Icon } from './ui.tsx';

export const PASTE = '這是我現有的行程，幫我整理成行程頁：\n';
const ASKS = ['台南三天兩夜，想吃小吃，步調慢一點', '大阪五天四夜，第一次去，帶爸媽', '花蓮兩天一夜，自己開車'];
export const when = (t: Trip | null) => [t?.startDate?.replace(/-/g, '/'), t?.days.length && t.days.length + ' 天'].filter(Boolean).join('　');
/** 今天是旅途的第幾天；還沒出發是 0，沒日期或已經回來是 null */
const nth = (t: Trip | null) => { const n = t?.startDate ? engine.daysBetween(t.startDate, todayISO()) + 1 : NaN; return n > 0 && n <= t!.days.length ? n : n <= 0 ? 0 : null; };
/** 離出發多久。回來的行程不用講 */
export function soon(t: Trip | null): string { const n = nth(t); return n === null ? '' : n ? `旅途第 ${n} 天` : `還有 ${engine.daysBetween(todayISO(), t!.startDate!)} 天`; }
/** 主機還在寫的、正在走的排最前面，其他照最近改過的 */
export const sorted = (list: Rec[]) => { const top = (r: Rec) => (r.run ? 2 : nth(r.trip) ? 1 : 0); return [...list].sort((a, b) => top(b) - top(a)); };
const RUN = { busy: '正在寫', done: '寫好了', lost: '沒寫完' };
/** 人離開了、主機還在寫的那一份，寫好了沒 */
function useRun(run?: string) {
  const [s, set] = useState<keyof typeof RUN>('busy');
  useEffect(() => { set('busy'); if (!run || __ARTIFACT__) return; let on = true; const look = () => { if (!document.hidden) void progress(run).then(x => { if (on && x !== 'busy') { set(x); clearInterval(t); } }); }, t = setInterval(look, 5000); look(); return () => { on = false; clearInterval(t); }; }, [run]);
  return run ? RUN[s] : '';
}

export function TripRow({ rec, note, onOpen }: { rec: Rec; note?: string; onOpen(r: Rec): void }) {
  const s = useRun(rec.run?.id) || soon(rec.trip), ask = rec.messages.findLast(m => m.role === 'user'), sub = when(rec.trip) + (note ?? '');
  return <button className="open" type="button" onClick={() => onOpen(rec)}><span className="t"><b>{rec.trip?.title || (ask && textOf(ask)) || '還沒取名的行程'}</b>{sub && <small>{sub}</small>}</span>{s && <span className={/^(旅途|寫好|正在)/.test(s) ? 'soon now' : 'soon'}>{s}</span>}<Icon n="next" /></button>;
}

/** composer：電腦上輸入框直接接在標題下面 */
export function Home(p: { onAsk(t: string): void; onPaste(): void; onOpen(r: Rec): void; onAll(): void; onImport(): void; composer?: ReactNode }) {
  const list = sorted(useStore().list);
  return <div className="home scroll-y"><div className="page">
    <h1>這次想去哪？</h1>
    {p.composer}
    <div className="cols">
      {list.length > 0 && <section><h2>我的行程{list.length > 4 && <button className="link" type="button" onClick={p.onAll}>全部 {list.length} 份</button>}</h2><ul className="rows">{list.slice(0, 4).map(r => <li key={r.id}><TripRow rec={r} onOpen={p.onOpen} /></li>)}</ul></section>}
      <section><h2>可以這樣說</h2><ul className="rows asks">
        {ASKS.map(t => <li key={t}><button className="open" type="button" onClick={() => p.onAsk(t)}><span className="t">{t}</span><Icon n="send" /></button></li>)}
        <li><button className="open" type="button" onClick={p.onPaste}><span className="t">貼上現成的行程</span><Icon n="write" /></button></li>
      </ul></section>
      <section><h2>範例</h2><ul className="rows">{samples.map(s => <li key={s.title}><button className="open" type="button" onClick={() => p.onOpen({ id: 'eg-' + s.title, updatedAt: 0, trip: structuredClone(s.trip), messages: [], chips: ['第二天鬆一點', '改成下個月出發', '加一個雨天備案'], example: true })}><span className="t"><b>{s.title}</b><small>{s.note}</small></span><Icon n="next" /></button></li>)}</ul>
        <button className="link" type="button" onClick={p.onImport}>匯入行程檔</button></section>
    </div>
    {!__ARTIFACT__ && <p className="fine"><a className="link" href="./privacy">隱私權</a><a className="link" href="./terms">使用條款</a></p>}
  </div></div>;
}

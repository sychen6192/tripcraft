import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { textOf } from '../shared/chat.ts';
import { engine } from '../shared/engine.ts';
import { todayISO, type Trip } from '../shared/trip.ts';
import { samples } from './files.ts';
import { progress } from './follow.ts';
import { useStore, type Rec } from './store.ts';
import { useSwipe } from './swipe.ts';
import { Dot, Icon } from './ui.tsx';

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

/** 範例。還沒改過就不會存 */
export const examples: Rec[] = samples.map(s => ({ id: 'eg-' + s.title, updatedAt: 0, trip: s.trip, messages: [], chips: ['第二天鬆一點', '改成下個月出發', '加一個雨天備案'], example: true }));

const nameOf = (r: Rec) => { const ask = r.messages.findLast(m => m.role === 'user'); return r.trip?.title || (ask && textOf(ask)) || '還沒取名的行程'; };
function Row({ rec }: { rec: Rec }) { const sub = [when(rec.trip), rec.by ? rec.by + '的行程' : rec.others && `${rec.others + 1} 人一起編`].filter(Boolean).join('　'); return <span className="t"><b>{nameOf(rec)}</b>{sub && <small>{sub}</small>}</span>; }
function Open({ rec, onOpen }: { rec: Rec; onOpen(r: Rec): void }) {
  const s = useRun(rec.run?.id) || soon(rec.trip);
  return <button className="open" type="button" onClick={() => onOpen(rec)}><Row rec={rec} />{s && <span className={/^(旅途|寫好|正在)/.test(s) ? 'soon now' : 'soon'}>{s}</span>}<Icon n="next" /></button>;
}

const FEW = 4;
/** 從行程回來的時候，要回到剛才那個位置 */
let was = { top: 0, all: false };
/** composer：電腦上輸入框直接接在標題下面。note：清單底下要講的一句話 */
export function Home(p: { onAsk(t: string): void; onPaste(): void; onOpen(r: Rec): void; onDrop(r: Rec): void; onImport(): void; note?: string; composer?: ReactNode; /** 有問題找誰 */ reach?: string; /** 登入了，雲端的還沒拿到 */ missed?: boolean }) {
  const list = sorted(useStore().list), [edit, setEdit] = useState(false), [all, setAll] = useState(was.all), box = useRef<HTMLDivElement>(null), swipe = useSwipe<HTMLUListElement>();
  useLayoutEffect(() => { const b = box.current!; b.scrollTop = was.top; return () => { was.top = b.scrollTop; }; }, []); was.all = all;
  return <div className="home scroll-y" ref={box}><div className="page">
    <h1 tabIndex={-1}>這次想去哪？</h1>
    {p.composer}
    <div className="cols">
      {list.length > 0 && <section><div className="head"><h2>我的行程</h2><button className="link" type="button" onClick={() => setEdit(!edit)}>{edit ? '完成' : '編輯'}</button></div>
        <ul className="rows" id="list" ref={swipe}>{(all || edit ? list : list.slice(0, FEW)).map(r => <li key={r.id}>{edit ? <><button className="icon minus" type="button" aria-label={`${r.by ? '退出' : '刪除'}「${nameOf(r)}」`} title={r.by ? '退出' : '刪除'} onClick={() => p.onDrop(r)}><Dot n="minus" /></button><span className="open"><Row rec={r} /></span></> : <><div className="slide"><Open rec={r} onOpen={p.onOpen} /></div><button className="wipe" type="button" tabIndex={-1} aria-hidden="true" onClick={() => p.onDrop(r)}>{r.by ? '退出' : '刪除'}</button></>}</li>)}
          {list.length > FEW && !all && !edit && <li><button className="open do" type="button" onClick={() => setAll(true)}><span className="t">全部 {list.length} 份</span></button></li>}</ul>
        {p.note && <p className="where">{p.note}</p>}</section>}
      {!list.length && p.missed && <section><h2>我的行程</h2><p className="where" role="status">雲端的還沒拿到，等一下會再試。</p></section>}
      <section><h2>可以這樣說</h2><ul className="rows asks">
        {ASKS.map(t => <li key={t}><button className="open" type="button" onClick={() => p.onAsk(t)}><span className="t">{t}</span><Icon n="send" /></button></li>)}
      </ul>
        <ul className="rows"><li><button className="open do" type="button" onClick={p.onPaste}><span className="t">貼上現成的行程</span><Icon n="write" /></button></li><li><button className="open do" type="button" onClick={p.onImport}><span className="t">匯入行程檔</span><Icon n="file" /></button></li></ul></section>
      <section><h2>範例</h2><ul className="rows">{examples.map((r, i) => <li key={r.id}><button className="open" type="button" onClick={() => p.onOpen(r)}><span className="t"><b>{r.trip!.title}</b><small>{samples[i].note}</small></span><Icon n="next" /></button></li>)}</ul></section>
    </div>
    {!__ARTIFACT__ && <p className="fine"><a className="link" href="./privacy">隱私權</a><a className="link" href="./terms">使用條款</a>{p.reach && <a className="link" href={p.reach}>聯絡</a>}</p>}
  </div></div>;
}

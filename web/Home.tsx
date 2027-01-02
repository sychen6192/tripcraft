import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { dated, short } from '../shared/ask.ts';
import { textOf } from '../shared/chat.ts';
import { engine } from '../shared/engine.ts';
import { clockOf } from '../shared/today.ts';
import { due, todayISO, type Trip } from '../shared/trip.ts';
import { samples } from './files.ts';
import { feel, still } from './feel.tsx';
import { progress } from './follow.ts';
import { drawable, Route } from './Route.tsx';
import { useStore, type Rec } from './store.ts';
import { useFlow } from './flow.ts';
import { useSwipe } from './swipe.ts';
import { Dot, Icon, TabIcon } from './ui.tsx';
import { useHere } from './useHere.ts';

export const PASTE = '這是我現有的行程，幫我整理成行程頁：\n';
const ASKS = ['台南三天兩夜，想吃小吃，步調慢一點', '大阪五天四夜，第一次去，帶爸媽', '花蓮兩天一夜，自己開車'];
/** 今天是旅途的第幾天；還沒出發是 0，沒日期或已經回來是 null */
const nth = (t: Trip | null) => { const n = t?.startDate ? engine.daysBetween(t.startDate, todayISO(clockOf(t))) + 1 : NaN; return n > 0 && n <= t!.days.length ? n : n <= 0 ? 0 : null; };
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
/** 「3/12（五）・3 天・還有 71 天」。倒數就在旁邊，一年內的不用再寫年份 */
function when(t: Trip | null): string[] {
  const now = todayISO(), d = t?.startDate, left = d ? engine.daysBetween(now, d) : 0; return [d && (left > 0 && left < 360 ? short(d) : dated(d, now)), t?.days.length && (due(t) ? `排到第 ${t.days.length} 天` : t.days.length + ' 天'), soon(t)].filter((x): x is string => !!x);
}
/** 這一趟長什麼樣子。還沒有行程、或沒有一站知道位置的，放圖示 */
const Pic = ({ trip }: { trip: Trip | null }) => <span className="tile">{drawable(trip) ? <Route trip={trip!} tile /> : <TabIcon n={trip ? 'trip' : 'chat'} on={false} />}</span>;
/** 名稱和底下那一行。hot 是現在進行中的事，放最前面、用藍色 */
function Row({ rec, hot, children }: { rec: Rec; hot?: string; children?: ReactNode }) {
  const sub = [hot, ...when(rec.trip).filter(x => x !== hot), rec.by ? rec.by + '的行程' : rec.others && `${rec.others + 1} 人一起編`].filter(Boolean);
  return <span className="t"><b>{nameOf(rec)}</b>{sub.length > 0 && <small>{sub.map((x, i) => <Fragment key={i}>{i > 0 && '・'}<span className={x === hot ? 'hot' : undefined}>{x}</span></Fragment>)}</small>}{children}</span>;
}
/** big：最上面那一份，路線畫大一點。旅途中只畫今天的，直接寫接下來去哪，不用點進去 */
function Open({ rec, onOpen, big }: { rec: Rec; onOpen(r: Rec): void; big?: boolean }) {
  const run = useRun(rec.run?.id), at = useHere(rec.trip), next = at?.next, day = at && !at.late && drawable(rec.trip, at.day) ? at.day : undefined;
  return <button className={big ? 'open big' : 'open'} type="button" onClick={() => onOpen(rec)}>{big ? <Route trip={rec.trip!} day={day} next={next?.key} /> : <Pic trip={rec.trip} />}<Row rec={rec} hot={run || (at ? soon(rec.trip) : '')}>{next && <small className="next">{at.late ? '明天' : '接下來'} {next.at}　{next.name}</small>}</Row><Icon n="next" /></button>;
}

const FEW = 4;
/** 從行程回來的時候，要回到剛才那個位置 */
let was = { top: 0, all: false };
/** composer：電腦上輸入框直接接在標題下面。note：清單底下要講的一句話 */
export function Home(p: { onAsk(t: string): void; onPaste(): void; onOpen(r: Rec): void; onDrop(r: Rec): void; onImport(): void; note?: string; composer?: ReactNode; /** 有問題找誰 */ reach?: string; /** 登入了，雲端的還沒拿到 */ missed?: boolean }) {
  const list = sorted(useStore().list), [edit, setEdit] = useState(false), [all, setAll] = useState(was.all), [off, setOff] = useState(still.on), box = useRef<HTMLDivElement>(null), swipe = useSwipe<HTMLUListElement>(); useFlow(() => box.current, '#list>li,.cols>section,.fine');
  useLayoutEffect(() => { const b = box.current!; b.scrollTop = was.top; return () => { was.top = b.scrollTop; }; }, []); was.all = all;
  return <div className="home scroll-y" ref={box}><div className="page">
    <h1 tabIndex={-1}>這次想去哪？</h1>
    {p.composer}
    <div className="cols">
      {list.length > 0 && <section><div className="head"><h2>我的行程</h2><button className="link" type="button" onClick={() => setEdit(!edit)}>{edit ? '完成' : '編輯'}</button></div>
        <ul className="rows" id="list" ref={swipe}>{(all || edit ? list : list.slice(0, FEW)).map((r, i) => <li key={r.id}>{edit ? <><button className="icon minus" type="button" aria-label={`${r.by ? '退出' : '刪除'}「${nameOf(r)}」`} title={r.by ? '退出' : '刪除'} onClick={() => p.onDrop(r)}><Dot n="minus" /></button><span className="open"><Pic trip={r.trip} /><Row rec={r} /></span></> : <><div className="slide"><Open rec={r} onOpen={p.onOpen} big={!i && drawable(r.trip)} /></div><button className="wipe" type="button" tabIndex={-1} aria-hidden="true" onClick={() => p.onDrop(r)}>{r.by ? '退出' : '刪除'}</button></>}</li>)}
          {list.length > FEW && !all && !edit && <li><button className="open do" type="button" onClick={() => setAll(true)}><span className="t">全部 {list.length} 份</span></button></li>}</ul>
        {p.note && <p className="where">{p.note}</p>}</section>}
      {!list.length && p.missed && <section><h2>我的行程</h2><p className="where" role="status">雲端的還沒拿到，等一下會再試。</p></section>}
      <section><h2>可以這樣說</h2><ul className="rows asks">
        {ASKS.map(t => <li key={t}><button className="open" type="button" onClick={() => p.onAsk(t)}><span className="t">{t}</span><Icon n="send" /></button></li>)}
      </ul>
        <ul className="rows"><li><button className="open do" type="button" onClick={p.onPaste}><span className="t">貼上現成的行程</span><Icon n="write" /></button></li><li><button className="open do" type="button" onClick={p.onImport}><span className="t">匯入行程檔</span><Icon n="file" /></button></li></ul></section>
      <section><h2>範例</h2><ul className="rows">{examples.map((r, i) => <li key={r.id}><button className="open" type="button" onClick={() => p.onOpen(r)}><Pic trip={r.trip} /><span className="t"><b>{r.trip!.title}</b><small>{samples[i].note}</small></span><Icon n="next" /></button></li>)}</ul></section>
    </div>
    {(!__ARTIFACT__ || still.can) && <p className="fine">{!__ARTIFACT__ && <><a className="link" href="./privacy">隱私權</a><a className="link" href="./terms">使用條款</a>{p.reach && <a className="link" href={p.reach}>聯絡</a>}</>}{still.can && <button className="link" type="button" onClick={() => { still.set(!off); setOff(!off); feel('tick'); }}>{off ? '打開震動' : '關掉震動'}</button>}</p>}
  </div></div>;
}

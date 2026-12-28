import type { Trip } from '../shared/trip.ts';
import { samples } from './files.ts';
import { useStore, type Rec } from './store.ts';
import { Icon } from './ui.tsx';

export const PASTE = '這是我現有的行程，幫我整理成行程頁：\n';
const ASKS = ['台南三天兩夜，想吃小吃，步調慢一點', '大阪五天四夜，第一次去，帶爸媽', '花蓮兩天一夜，自己開車'];
export const when = (t: Trip | null) => [t?.startDate?.replace(/-/g, '/'), t?.days.length && t.days.length + ' 天'].filter(Boolean).join('　');

export function Home(p: { onAsk(t: string): void; onPaste(): void; onOpen(r: Rec): void; onImport(): void }) {
  const { list } = useStore();
  return <div className="home scroll-y">
    <div className="weave"><div className="tag"><h2>這次想去哪？</h2><p>說目的地和天數就能開始，也可以整段貼上你現有的行程。排好之後，哪一站不滿意就直接講。</p></div></div>
    <div className="cols">
      <div><h3>不知道怎麼開口的話</h3><div className="asks">
        {ASKS.map(t => <button key={t} type="button" onClick={() => p.onAsk(t)}>{t}</button>)}
        <button type="button" onClick={p.onPaste}>我已經有行程了，貼上來整理</button>
      </div></div>
      <div>
        {list.length > 0 && <><h3>接著上次的行程</h3><ul className="rows">{list.slice(0, 4).map(r => <li key={r.id}><button className="open" type="button" onClick={() => p.onOpen(r)}><b>{r.trip?.title || '還沒取名的行程'}</b><span>{when(r.trip)}</span></button></li>)}</ul><br /></>}
        <h3>先看範例長怎樣</h3>
        <ul className="rows">{samples.map(s => <li key={s.title}><button className="open" type="button" onClick={() => p.onOpen({ id: 'eg-' + s.title, updatedAt: 0, trip: structuredClone(s.trip), messages: [], chips: ['第二天鬆一點', '改成下個月出發', '加一個雨天備案'], example: true })}><b>{s.title}</b><span>{s.note}</span></button></li>)}</ul>
        <button className="link" type="button" onClick={p.onImport}><Icon n="up" />匯入之前的行程檔</button>
      </div>
    </div>
  </div>;
}

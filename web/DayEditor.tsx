import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent as Drag, type RefObject } from 'react';
import { addSlot, dayLabel, editSlot, fitDay, moveSlot, removeSlot, span, timeText } from '../shared/edit.ts';
import { LONG, SHORT } from '../shared/fit.ts';
import type { Proof } from '../shared/proof.ts';
import type { Day, Op, Slot, Trip } from '../shared/trip.ts';
import { api } from './cloud.ts';
import { feel, Felt } from './feel.tsx';
import { useFlow } from './flow.ts';
import { drawable, Route } from './Route.tsx';
import { Sheet } from './Sheet.tsx';
import { Bad, Dot, Icon, land, Pick, PickWhen, wrong, type Say } from './ui.tsx';

const STAY = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360];
const long = (m: number) => (m < 60 ? `${m} 分鐘` : `${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ''}`);
const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
interface Found { name: string; address: string; lat: number; lng: number; openingHours?: string; closedDays?: string; /** 幾點開是哪裡查來的 */ proof?: Proof }

/** 每一站一個固定的代號。改了名字、換了順序都還是同一列：離開名稱那一格就會存，那一列要是跟著重畫，手指正要按的那顆就不見了，等於沒按到 */
function useIds(names: string[], day: number): number[] {
  const was = useRef({ day, list: [] as { name: string; id: number }[], n: 0 }), w = was.current, old: ({ name: string; id: number } | undefined)[] = w.day === day ? [...w.list] : [], ids: number[] = [];
  const take = (i: number, k: number) => { const o = old[k]; if (ids[i] !== undefined || !o) return; ids[i] = o.id; old[k] = undefined; };
  names.forEach((x, i) => { if (old[i]?.name === x) take(i, i); }); names.forEach((x, i) => take(i, old.findIndex(o => o?.name === x))); names.forEach((_, i) => { take(i, i); ids[i] ??= ++w.n; });
  w.day = day; w.list = names.map((name, i) => ({ name, id: ids[i] })); return ids;
}
/** 拖著一列走，其他列讓位；放手才算數 */
function useSort(ul: RefObject<HTMLUListElement | null>, flow: ReturnType<typeof useFlow>, done: (from: number, to: number) => void) {
  const grab = (e: Drag<HTMLElement>, i: number) => {
    if (e.button) return; e.preventDefault(); const grip = e.currentTarget, rows = [...ul.current!.querySelectorAll<HTMLElement>('li.row')], row = rows[i], box = ul.current!.closest('.sheet')!, y0 = e.clientY, s0 = box.scrollTop;
    const at = rows.map(r => { const b = r.getBoundingClientRect(); return { top: b.top, mid: b.top + b.height / 2, h: b.height }; }); let to = i, y = y0; grip.setPointerCapture(e.pointerId); row.classList.add('lift'); feel('hold');
    const draw = () => {
      const dy = y - y0 + box.scrollTop - s0, mid = at[i].mid + dy, was = to; to = i; at.forEach((r, k) => { if (k < i && mid < r.mid) to = Math.min(to, k); if (k > i && mid > r.mid) to = Math.max(to, k); }); if (to !== was) feel('tick');
      const step = i + 1 < at.length ? at[i + 1].top - at[i].top : i ? at[i].top - at[i - 1].top : 0;
      rows.forEach((r, k) => { r.style.transform = k === i ? `translateY(${dy}px)` : k > i && k <= to ? `translateY(${-step}px)` : k < i && k >= to ? `translateY(${step}px)` : ''; });
    };
    // 拖到邊邊時自己捲
    const roll = setInterval(() => { const b = box.getBoundingClientRect(), d = y < b.top + 70 ? -8 : y > b.bottom - 70 ? 8 : 0; if (d) { box.scrollTop += d; draw(); } }, 16);
    const move = (v: PointerEvent) => { y = v.clientY; draw(); };
    const end = (v: PointerEvent) => { clearInterval(roll); grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', end); grip.removeEventListener('pointercancel', end); flow.hold(); row.classList.remove('lift'); rows.forEach(r => (r.style.transform = '')); if (v.type === 'pointerup' && to !== i) { feel('tick'); done(i, to); } requestAnimationFrame(flow.settle); };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
  };
  return grab;
}

export function DayEditor(p: { trip: Trip; /** 現在的那一份。等路線的時候面板可能關掉又重開了，查回來要照現在的改，不是當時的 */ now(): Trip | null; n: number; busy: boolean; canUndo: boolean; onDay(n: number): void; /** saw 是他動手的時候看到的；more 是程式接著補的（查到的交通時間），跟他上一步算同一步 */ onOps(ops: Op[], saw?: Trip, more?: boolean): Trip | null; onUndo(): void; onClose(): void; toast: Say }) {
  const { trip, n } = p, day = trip.days[n - 1], ids = useIds((day?.slots ?? []).map(s => s.name ?? ''), n), [open, setOpen] = useState<number | null>(null), strip = useRef<HTMLDivElement>(null), [say, setSay] = useState(''), /** 按過幾次「復原」。還在查的路線是退掉之前問的，回來就不要用，不然剛復原的又被改了幾分鐘 */ undone = useRef(0);
  // 先照直線距離估好，馬上看得到；真的路線查回來再換掉
  const real = async (t: Trip | null, days: number[]) => {
    if (__ARTIFACT__ || !t) return; const at = undone.current;
    for (const k of days) {
      const sent = t.days[k - 1]; if (!sent || sent.slots.length < 2) continue; const r = await api<{ day: Day | null }>('route', 'POST', { day: sent }).catch(() => null), now = p.now()?.days[k - 1]; if (at !== undone.current) return; if (!r?.day || !now) continue;
      const got = new Map(r.day.slots.map((s, i) => [`${r.day!.slots[i - 1]?.name}>${s.name}`, s.transport])), slots = now.slots.map((s, i) => { const x = got.get(`${now.slots[i - 1]?.name}>${s.name}`); return x && s.transport?.mode === x.mode ? { ...s, transport: x } : s; });
      if (JSON.stringify(slots) !== JSON.stringify(now.slots)) { const { date, ...d } = fitDay({ ...now, slots }); p.onOps([{ set: 'day', n: k, value: d }], undefined, true); }
    }
  };
  const act = (ops: Op[], days = [n]) => { if (!ops.length) return; void real(p.onOps(ops, trip), days); };
  const move = (i: number, to: number) => { if (to < 0 || to >= day.slots.length) return; act(moveSlot(trip, n, i, to)); setSay(`「${day.slots[i].name}」移到第 ${to + 1} 站`); };
  const ul = useRef<HTMLUListElement>(null), flow = useFlow(() => ul.current?.parentElement, '.stops>li,.stops~.add', n), grab = useSort(ul, flow, move);
  // 天數多的時候，選到的那天可能在右邊看不到的地方。只動這一排，面板不要跟著捲
  useLayoutEffect(() => { const b = strip.current, x = b?.querySelector('[aria-pressed=true]'); if (!b || !x) return; const a = x.getBoundingClientRect(), r = b.getBoundingClientRect(); if (a.left < r.left || a.right > r.right) b.scrollLeft += a.left - r.left - (r.width - a.width) / 2; }, [n]);
  if (!day) return null;
  return <Sheet title={dayLabel(trip, n)} onClose={p.onClose} tall side={<button type="button" disabled={!p.canUndo || p.busy} onClick={() => { undone.current++; p.onUndo(); }}>復原</button>}>
    <div className="days" ref={strip} role="group" aria-label="換一天">{trip.days.map((_, i) => <button key={i} type="button" aria-pressed={i + 1 === n} onClick={() => { setOpen(null); p.onDay(i + 1); }}>第 {i + 1} 天</button>)}</div>
    {p.busy && <p className="lead">AI 正在改，等它寫完</p>}
    {drawable(trip, n) && <div className="lay"><Route trip={trip} day={n} nums="day" /></div>}
    <ul className="stops" ref={ul} inert={p.busy}>{day.slots.map((s, i) => { const t = span(s), k = ids[i]; return <li key={k} className="row">
      {i > 0 && s.transport?.mode && <p className="leg">{s.transport.mode}{s.transport.duration ? `，${s.transport.duration}` : ''}</p>}
      <div className="card">
        <button type="button" className="icon" aria-label={`拿掉「${s.name}」`} onClick={() => { act(removeSlot(trip, n, i)); setOpen(null); p.toast(`拿掉「${s.name}」了`); land(() => { const all = ul.current?.querySelectorAll<HTMLElement>('.card>.icon'); return all?.[i] ?? all?.[i - 1] ?? strip.current?.querySelector<HTMLElement>('[aria-pressed=true]'); }); }}><Dot n="minus" /></button>
        <button type="button" className="what" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}><span className="t"><b>{s.name}</b><small>{t ? timeText(t.from, t.to, t.open) : s.time || '還沒有時間'}</small></span><Icon n="more" /></button>
        <button type="button" className="grip" aria-label={`移動「${s.name}」，可以拖拉，或用上下鍵`} onPointerDown={e => grab(e, i)} onKeyDown={e => { const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (d) { e.preventDefault(); move(i, i + d); requestAnimationFrame(() => ul.current?.querySelectorAll<HTMLElement>('.grip')[i + d]?.focus()); } }}><Icon n="grip" /></button>
      </div>
      {open === k && <Fields s={s} trip={trip} n={n} at={i} onPatch={x => act(editSlot(trip, n, i, x, s.name))} onMove={to => { move(i, to); requestAnimationFrame(() => ul.current?.querySelector<HTMLElement>('[data-nth]')?.focus()); }} onDay={d => { act(moveSlot(trip, n, i, trip.days[d - 1].slots.length, d), [n, d]); setOpen(null); p.toast(`搬到第 ${d} 天了`); }} />}
    </li>; })}</ul>
    {!p.busy && <Add near={trip.destination ?? ''} on={day.date} onAdd={(s, proof) => { const ops = addSlot(trip, n, s); act(proof && ops.length ? [...ops, { set: 'proof', value: { [s.name!]: proof } }] : ops); feel('done'); p.toast(s.lat === undefined ? '加好了，還沒有地圖位置' : '加好了'); }} />}
    <p className="sr" role="status">{say}</p>
  </Sheet>;
}

/** 跟著內容長高的多行輸入，字多的時候不會只看到半行 */
function Grow(p: { value: string; onChange(s: string): void; onBlur(): void }) {
  const t = useRef<HTMLTextAreaElement>(null); useLayoutEffect(() => { const e = t.current!; e.style.height = 'auto'; e.style.height = e.scrollHeight + 'px'; }, [p.value]);
  return <textarea ref={t} rows={2} maxLength={LONG} value={p.value} onChange={e => p.onChange(e.target.value)} onBlur={p.onBlur} />;
}
/** 一站的細項。at 是這天的第幾站（從 0 算）。順序除了拖拉、上下鍵，這裡也能選：不是每個人都拖得動 */
function Fields(p: { s: Slot; trip: Trip; n: number; at: number; onPatch(x: Partial<Slot>): void; onMove(to: number): void; onDay(d: number): void }) {
  const { s, trip } = p, t = span(s), from = t?.from ?? 600, stay = t ? t.to - t.from : 60, count = trip.days[p.n - 1].slots.length, [name, setName] = useState(s.name ?? ''), [note, setNote] = useState(s.review ?? ''), [at, setAt] = useState(t ? hm(t.from) : '');
  useEffect(() => { setAt(t ? hm(t.from) : ''); }, [s.time]); useEffect(() => { setName(s.name ?? ''); }, [s.name]); useEffect(() => { setNote(s.review ?? ''); }, [s.review]);
  const start = () => { const m = /^(\d\d):(\d\d)$/.exec(at); if (m && at !== (t ? hm(t.from) : '')) { const a = +m[1] * 60 + +m[2]; p.onPatch({ time: timeText(a, a + stay, t?.open) }); } };
  return <div className="fields">
    <PickWhen type="time" label="幾點開始" text={at || '挑時間'} value={at} onChange={e => setAt(e.target.value)} onBlur={start} onKeyDown={e => e.key === 'Enter' && start()} />
    <Pick label="待多久" text={long(stay)} value={stay} onChange={e => p.onPatch({ time: timeText(from, from + +e.target.value) })}>{[...new Set([...STAY, stay])].sort((a, b) => a - b).map(m => <option key={m} value={m}>{long(m)}</option>)}</Pick>
    {count > 1 && <Pick label="第幾站" text={`第 ${p.at + 1} 站`} data-nth value={p.at} onChange={e => p.onMove(+e.target.value)}>{Array.from({ length: count }, (_, i) => <option key={i} value={i}>第 {i + 1} 站</option>)}</Pick>}
    {trip.days.length > 1 && <Pick label="哪一天" text={`第 ${p.n} 天`} value={p.n} onChange={e => p.onDay(+e.target.value)}>{trip.days.map((_, i) => <option key={i} value={i + 1}>第 {i + 1} 天</option>)}</Pick>}
    <label className="fr"><span>名稱</span><input value={name} maxLength={SHORT} enterKeyHint="done" onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} onBlur={() => { if (name.trim() && name.trim() !== s.name) p.onPatch({ name: name.trim() }); else setName(s.name ?? ''); }} /></label>
    <label className="fr long"><span>說明</span><Grow value={note} onChange={setNote} onBlur={() => { if (note !== (s.review ?? '')) p.onPatch({ review: note.trim() }); }} /></label>
  </div>;
}

function Add(p: { near: string; /** 哪天要去：分季節的營業時間才知道講哪一季 */ on?: string; onAdd(s: Slot, proof?: Proof): void }) {
  const [q, setQ] = useState(''), [list, setList] = useState<Found[] | null>(null), [busy, setBusy] = useState(false), [bad, setBad] = useState(''), /** 改了字就加一：晚回來的是上一個字的結果 */ turn = useRef(0);
  const add = (s: Slot, proof?: Proof) => { p.onAdd(s, proof); setQ(''); setList(null); setBad(''); };
  const go = async (e: FormEvent) => {
    e.preventDefault(); const name = q.trim(); if (!name) return setBad('先填景點或店名'); if (__ARTIFACT__) return add({ name });
    const at = ++turn.current; let found: Found[] = [], why = ''; setBusy(true); setBad(''); try { const near = p.near && !name.includes(p.near) ? ' ' + p.near : '', ask = (q: string) => api<Found[]>('places?' + new URLSearchParams({ q, ...(p.on && { on: p.on }) })); let r = await ask(name + near); if (!r.length && near) r = await ask(name); found = r; } catch (x) { why = (x as Error).message; } setBusy(false); if (at === turn.current) { setList(found); setBad(why); }
  };
  return <form className="add" onSubmit={e => void go(e)}>
    <h3><label htmlFor="add-stop">加一站</label></h3><div className="find"><span className="search"><Icon n="find" /><input id="add-stop" value={q} maxLength={80} enterKeyHint={__ARTIFACT__ ? 'done' : 'search'} autoComplete="off" onChange={e => { turn.current++; setQ(e.target.value); setList(null); setBad(''); }} placeholder="景點或店名" {...wrong('add-bad', bad)} /></span><button disabled={busy}>{busy ? '正在找' : __ARTIFACT__ ? '加進來' : '找地點'}</button></div><Bad id="add-bad" say={bad} />
    {list && <ul className="rows hits">{list.map((x, i) => <li key={i}><button type="button" className="open" onClick={() => add({ name: x.name, lat: x.lat, lng: x.lng, ...(x.openingHours && { openingHours: x.openingHours }), ...(x.closedDays && { closedDays: x.closedDays }) }, x.proof)}><Dot n="plus" /><span className="t"><b>{x.name}</b><small>{[x.address, x.proof?.hold && `觀光署的資料寫「${x.proof.hold[1]}」`].filter(Boolean).join('・')}</small></span><Felt /></button></li>)}
      <li><button type="button" className="open" onClick={() => add({ name: q.trim() })}><Dot n="plus" /><span className="t"><b>直接加「{q.trim()}」</b>{!list.length && <small>找不到位置</small>}</span><Felt /></button></li></ul>}
  </form>;
}

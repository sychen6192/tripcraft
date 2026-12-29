import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { BASE, cash, CATS, costs, CUR, curName, curOf, guess, hints, nameOf, nowAt, people, rateRow, rateText, whenText, type Cat, type Cost, type Row, type Who } from '../shared/money.ts';
import { todayISO, validISO, type Trip } from '../shared/trip.ts';
import { fillRates, newCard, put, rateFor } from './money.ts';
import { Sheet } from './Sheet.tsx';
import { Bad, Icon, wrong, type Say } from './ui.tsx';

/** 「12,600」「１２６００」都收 */
export const toNum = (s: string) => { const v = Number(s.normalize('NFKC').replace(/[,\s]/g, '')); return s.trim() && isFinite(v) && v > 0 ? v : 0; };
/** 加一個一起分帳的名字，不用有帳號 */
export function AddWho(p: { label: string; rows: Row[]; onAdd(w: Who): void }) {
  const [on, setOn] = useState(false), [name, setName] = useState(''), box = useRef<HTMLInputElement>(null);
  const go = () => { const v = name.trim().slice(0, 20); if (!v) return box.current?.focus(); const had = p.rows.find((r): r is Who => r.k === 'who' && r.name === v); p.onAdd(had ? { ...had, out: undefined } : { k: 'who', id: newCard('p'), name: v }); setName(''); setOn(false); };
  if (!on) return <button type="button" className="chip add" onClick={() => setOn(true)}><Icon n="plus" />{p.label}</button>;
  return <span className="chip in"><input ref={box} autoFocus enterKeyHint="done" autoComplete="off" aria-label="一起分帳的人的名字" placeholder="名字" maxLength={20} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); go(); } }} /><button type="button" onClick={go}>加入</button></span>;
}

/** 記一筆，或改一筆 */
export function Spend(p: { id: string; trip: Trip; rows: Row[]; me: string; cost: Cost | null; onClose(): void; onDrop(c: Cost): void; toast: Say }) {
  const { rows, me, cost: c } = p, now = useMemo(() => (c ? null : nowAt(p.trip)), []), crew = people(rows, me).filter(w => !w.out || c?.by === w.id || c?.to.includes(w.id)), group = crew.length > 1;
  const [date, setDate] = useState(c?.date ?? todayISO()), [amt, setAmt] = useState(c ? String(c.amt) : ''), [name, setName] = useState(c?.name ?? now?.name ?? ''), [cat, setCat] = useState<Cat | null>(c?.cat ?? now?.cat ?? null), [picked, setPicked] = useState(!!c);
  const [cur, setCur] = useState(c?.cur ?? ''), money = cur || costs(rows).filter(x => x.date === date).sort((a, b) => a.at - b.at).at(-1)?.cur || curOf(p.trip, date);
  const [mine, setMine] = useState(c ? !!c.mine : !group), [by, setBy] = useState(c?.by ?? me), [to, setTo] = useState<string[]>(c && !c.mine ? c.to : crew.filter(w => !w.out).map(w => w.id)), [parts, setParts] = useState<Record<string, string> | null>(c?.parts ? Object.fromEntries(Object.entries(c.parts).map(([k, v]) => [k, String(v)])) : null);
  const [rate, setRate] = useState<number | null>(c && c.cur === money ? c.rate : rateRow(rows, money)?.rate ?? null), /** 哪一格有問題、什麼問題 */ [bad, setBad] = useState<{ at: 'amt' | 'to' | 'parts' | 'date'; say: string } | null>(null), form = useRef<HTMLFormElement>(null);
  // 有沒有動過：動過了，關掉之前要先問
  const filled = JSON.stringify([amt, name, date, cat, cur, mine, by, to, parts]), was = useRef(filled);
  useEffect(() => { let on = true; if (money === BASE) { setRate(1); return; } if (c?.cur === money && c.rate !== null) { setRate(c.rate); return; } setRate(rateRow(rows, money)?.rate ?? null); void rateFor(p.id, money).then(r => on && setRate(r)); return () => { on = false; }; }, [money]);
  const n = toNum(amt), kind = cat ?? guess(name) ?? 'other', list = hints(p.trip, date).filter(h => h.name !== name);
  const given = parts ? to.reduce((s, i) => s + toNum(parts[i] ?? ''), 0) : 0, empty = parts ? to.filter(i => !(parts[i] ?? '').trim()) : [], left = Math.round((n - given) * 100) / 100;
  const add = (w: Who) => { put(p.id, w); setMine(false); setTo(x => [...new Set([...x, w.id])]); };
  const say = (at: NonNullable<typeof bad>['at']) => (bad?.at === at ? bad.say : ''), ok = () => bad && setBad(null);
  /** 講清楚哪裡不對，並且把游標放過去。人可能是按標題旁邊那顆，問題卻在下面看不到的地方 */
  const no = (at: NonNullable<typeof bad>['at'], text: string) => { setBad({ at, say: text }); form.current?.querySelector<HTMLElement>(`[data-at=${at}]`)?.focus(); };
  const save = (e: FormEvent) => {
    e.preventDefault(); if (!n) return no('amt', amt.trim() ? '金額要填數字' : '先填金額'); if (!mine && !to.length) return no('to', '至少要有一個人分');
    let split: Record<string, number> | undefined;
    if (parts && !mine) { if (left < 0) return no('parts', `加起來多了 ${cash(-left, money)}`); if (left > 0 && empty.length !== 1) return no('parts', `加起來還差 ${cash(left, money)}`); split = Object.fromEntries(to.map(i => [i, empty[0] === i ? left : toNum(parts[i] ?? '')])); }
    if (!validISO(date)) return no('date', '選一個日期');
    const r = money === BASE ? 1 : rate; put(p.id, { k: 'cost', id: c?.id ?? newCard(), name: name.trim() || CATS[kind], amt: n, cur: money, rate: r, date, cat: kind, by: mine ? me : by, to: mine ? [me] : to, ...(split && { parts: split }), ...(mine && { mine: true as const }), at: c?.at ?? Date.now() });
    if (r === null) void fillRates(p.id); p.toast(c ? '改好了' : '記好了'); p.onClose();
  };
  const pick = (k: string, on: boolean, label: string, f: () => void, at?: string) => <button key={k} type="button" className="chip" data-at={at} aria-pressed={on} onClick={f}>{label}</button>;
  return <Sheet title={c ? '改這筆' : '記一筆'} onClose={p.onClose} wide dirty={filled !== was.current} go={{ form: 'spend', label: c ? '存起來' : '記下來' }}><form id="spend" ref={form} className="form spend" onSubmit={save} noValidate>
    <div><div className="amt"><select aria-label="幣別" value={money} onChange={e => setCur(e.target.value)}>{[...new Set([money, curOf(p.trip, date), BASE, ...Object.keys(CUR)])].map(k => <option key={k} value={k}>{curName(k)}</option>)}</select>
      <input data-first data-at="amt" aria-label="金額" inputMode={CUR[money]?.[2] ? 'decimal' : 'numeric'} enterKeyHint="next" autoComplete="off" placeholder="0" value={amt} onChange={e => { setAmt(e.target.value); ok(); }} {...wrong('sp-amt', say('amt'))} /></div>
      <Bad id="sp-amt" say={say('amt')} />
      {money !== BASE && <p className="hint">{rate ? `${n ? `約 ${cash(n * rate)}，` : ''}${cash(1, money)} = NT$${rateText(rate)}` : __ARTIFACT__ ? '還沒有匯率，記下來之後再填' : '還沒有匯率，連上網路會自動補'}</p>}</div>
    <label>項目<input value={name} maxLength={60} autoComplete="off" enterKeyHint="done" placeholder="買了什麼" onFocus={e => e.target.select()} onChange={e => { setName(e.target.value); if (!picked) setCat(null); }} /></label>
    {list.length > 0 && <div className="chips" role="group" aria-label="從行程帶入">{list.map(h => <button key={h.name} type="button" onClick={() => { setName(h.name); setCat(h.cat); }}>{h.name}</button>)}</div>}
    {group && <div className="half" role="group" aria-label="這筆怎麼算"><button type="button" aria-pressed={!mine} onClick={() => setMine(false)}><Icon n="people" />一起分</button><button type="button" aria-pressed={mine} onClick={() => setMine(true)}><Icon n="lock" />自己的</button></div>}
    {mine ? group ? <p className="hint">只有你看得到</p> : <div className="picks"><AddWho label="跟別人一起分" rows={rows} onAdd={add} /></div> : <>
      <div className="field"><b>誰付的</b><div className="picks" role="group" aria-label="誰付的">{crew.map(w => pick(w.id, by === w.id, nameOf(rows, w.id, me), () => setBy(w.id)))}</div></div>
      <div className="field"><b>誰要分</b><div className="picks" role="group" aria-label="誰要分" aria-describedby={say('to') ? 'sp-to' : undefined}>{crew.map((w, i) => pick(w.id, to.includes(w.id), nameOf(rows, w.id, me), () => { setTo(to.includes(w.id) ? to.filter(x => x !== w.id) : crew.map(x => x.id).filter(x => x === w.id || to.includes(x))); ok(); }, i ? undefined : 'to'))}<AddWho label="加人" rows={rows} onAdd={add} /></div><Bad id="sp-to" say={say('to')} />
        {to.length > 1 && <button type="button" className="link" onClick={() => { setParts(parts ? null : {}); ok(); }}>{parts ? '改回平均分' : '每個人不一樣'}</button>}
        {parts && to.length > 1 && <><div className="parts">{to.map((i, k) => <label key={i}>{nameOf(rows, i, me)}<input data-at={k ? undefined : 'parts'} {...wrong('sp-parts', say('parts'))} inputMode="decimal" enterKeyHint="done" autoComplete="off" value={parts[i] ?? ''} placeholder={empty.length === 1 && empty[0] === i && left > 0 ? String(left) : '0'} onChange={e => { setParts({ ...parts, [i]: e.target.value }); ok(); }} /></label>)}</div><Bad id="sp-parts" say={say('parts')} /></>}</div></>}
    <div className="field"><b>分類</b><div className="picks" role="group" aria-label="分類">{(Object.keys(CATS) as Cat[]).map(k => <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => { setCat(k); setPicked(true); }}><Icon n={k} />{CATS[k]}</button>)}</div></div>
    <div className="f"><label>哪一天<input type="date" data-at="date" value={date} onChange={e => { setDate(e.target.value); ok(); }} {...wrong('sp-date', say('date'))} /></label>{validISO(date) && <p className="hint">{whenText(p.trip, date)}</p>}<Bad id="sp-date" say={say('date')} /></div>
    <button className="btn main">{c ? '存起來' : '記下來'}</button>
    {c && <button type="button" className="link del" onClick={() => { p.onDrop(c); p.onClose(); }}>刪掉這筆</button>}
  </form></Sheet>;
}

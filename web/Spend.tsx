import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { dated } from '../shared/ask.ts';
import { BASE, cash, CATS, costs, CUR, curName, curOf, divide, guess, hints, nameOf, nowAt, people, rateRow, rateText, whenText, type Cat, type Cost, type Row, type Who } from '../shared/money.ts';
import { todayISO, validISO, type Trip } from '../shared/trip.ts';
import { feel } from './feel.tsx';
import { blank, fillRates, newCard, put, rateFor } from './money.ts';
import { Sheet } from './Sheet.tsx';
import { Bad, Dot, Half, Icon, Pick, PickWhen, Toggle, wrong, type Say } from './ui.tsx';

/** 「12,600」「１２６００」都收 */
export const toNum = (s: string) => { const v = Number(s.normalize('NFKC').replace(/[,\s]/g, '')); return s.trim() && isFinite(v) && v > 0 ? v : 0; };
/** 加一個一起分帳的名字，不用有帳號。是清單最後面的一列 */
export function AddWho(p: { label: string; rows: Row[]; onAdd(w: Who): void }) {
  const [on, setOn] = useState(false), [name, setName] = useState(''), box = useRef<HTMLInputElement>(null);
  const go = () => { const v = name.trim().slice(0, 20); if (!v) return box.current?.focus(); const had = p.rows.find((r): r is Who => r.k === 'who' && r.name === v); p.onAdd(had ? { ...had, out: undefined } : { k: 'who', id: newCard('p'), name: v }); setName(''); setOn(false); };
  if (!on) return <button type="button" className="open do" onClick={() => setOn(true)}><Dot n="plus" /><span className="t">{p.label}</span></button>;
  return <span className="fr in"><input ref={box} autoFocus enterKeyHint="done" autoComplete="off" aria-label="一起分帳的人的名字" placeholder="名字" maxLength={20} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); go(); } }} /><button type="button" onClick={go}>加入</button></span>;
}

/** 記一筆，或改一筆 */
export function Spend(p: { id: string; trip: Trip; rows: Row[]; me: string; cost: Cost | null; onClose(): void; onDrop(c: Cost): void; toast: Say }) {
  const { rows, me, cost: c } = p, now = useMemo(() => (c ? null : nowAt(p.trip)), []), crew = people(rows, me).filter(w => !w.out || c?.by === w.id || c?.to.includes(w.id)), group = crew.length > 1;
  const [date, setDate] = useState(c?.date ?? todayISO()), [amt, setAmt] = useState(c ? String(c.amt) : ''), [name, setName] = useState(c?.name ?? now?.name ?? ''), [cat, setCat] = useState<Cat | null>(c?.cat ?? now?.cat ?? null), [picked, setPicked] = useState(!!c);
  const [cur, setCur] = useState(c?.cur ?? ''), money = cur || costs(rows).filter(x => x.date === date).sort((a, b) => a.at - b.at).at(-1)?.cur || curOf(p.trip, date);
  // 怎麼算、誰要分，他還沒動過就跟著名單走：表單開著的時候才有人加入、帳本才載到，不能悄悄記成自己的
  const [own, setMine] = useState<boolean | null>(c ? !!c.mine : null), mine = own ?? !group, [paid, setBy] = useState<string | null>(c?.by ?? null), by = paid ?? me, [among, setTo] = useState<string[] | null>(c && !c.mine ? c.to : null), to = among ?? crew.filter(w => !w.out).map(w => w.id), [typed, setParts] = useState<Record<string, string> | null>(c?.parts ? Object.fromEntries(Object.entries(c.parts).map(([k, v]) => [k, String(v)])) : null), /** 只剩一個人分的時候，各出多少的開關和格子都收起來了，也就不能再照它對金額 */ parts = to.length > 1 ? typed : null;
  const [rate, setRate] = useState<number | null>(c && c.cur === money ? c.rate : rateRow(rows, money)?.rate ?? null), /** 哪一格有問題、什麼問題 */ [bad, setBad] = useState<{ at: 'amt' | 'to' | 'parts' | 'date'; say: string } | null>(null), form = useRef<HTMLFormElement>(null);
  // 有沒有動過：動過了，關掉之前要先問
  const filled = JSON.stringify([amt, name, date, cat, cur, own, paid, among, parts]), was = useRef(filled);
  useEffect(() => { let on = true; if (money === BASE) { setRate(1); return; } if (c?.cur === money && c.rate !== null) { setRate(c.rate); return; } setRate(rateRow(rows, money)?.rate ?? null); void rateFor(p.id, money).then(r => on && setRate(r)); return () => { on = false; }; }, [money]);
  const n = toNum(amt), kind = cat ?? guess(name) ?? 'other', list = hints(p.trip, date).filter(h => h.name !== name);
  const given = parts ? to.reduce((s, i) => s + toNum(parts[i] ?? ''), 0) : 0, empty = parts ? to.filter(i => !(parts[i] ?? '').trim()) : [], left = Math.round((n - given) * 100) / 100;
  const add = (w: Who) => { put(p.id, w); setMine(false); setTo([...new Set([...to, w.id])]); };
  const say = (at: NonNullable<typeof bad>['at']) => (bad?.at === at ? bad.say : ''), ok = () => bad && setBad(null);
  /** 講清楚哪裡不對，並且把游標放過去。人可能是按標題旁邊那顆，問題卻在下面看不到的地方 */
  const no = (at: NonNullable<typeof bad>['at'], text: string) => { setBad({ at, say: text }); form.current?.querySelector<HTMLElement>(`[data-at=${at}]`)?.focus(); };
  const save = (e: FormEvent) => {
    e.preventDefault(); if (!n) return no('amt', amt.trim() ? '金額要填數字' : '先填金額'); if (!mine && !to.length) return no('to', '至少要有一個人分');
    let split: Record<string, number> | undefined;
    if (parts && !mine) { if (left < 0) return no('parts', `加起來多了 ${cash(-left, money)}`); if (left > 0 && empty.length !== 1) return no('parts', `加起來還差 ${cash(left, money)}`); split = Object.fromEntries(to.map(i => [i, empty[0] === i ? left : toNum(parts[i] ?? '')])); }
    if (!validISO(date)) return no('date', '選一個日期');
    const r = money === BASE ? 1 : rate; put(p.id, { k: 'cost', id: c?.id ?? newCard(), name: name.trim() || CATS[kind], amt: n, cur: money, rate: r, date, cat: kind, by: mine ? me : by, to: mine ? [me] : to, ...(split && { parts: split }), ...(mine && { mine: true as const }), at: c?.at ?? Date.now() });
    if (r === null) void fillRates(p.id); feel('done'); p.toast(c ? '改好了' : '記好了'); p.onClose();
  };
  // 每個人要出多少，照帳本的算法先算給他看
  const each = !mine && !parts && n && rate ? divide(Math.round(n * rate), to, by) : null, half = (on: boolean, label: string, icon: 'people' | 'lock') => <button type="button" aria-pressed={mine === on} onClick={() => setMine(on)}><Icon n={icon} />{label}</button>;
  return <Sheet title={c ? '改這筆' : '記一筆'} onClose={p.onClose} dirty={filled !== was.current} go={{ form: 'spend', label: c ? '完成' : '記下來' }}><form id="spend" ref={form} className="form" onSubmit={save} noValidate>
    <div><div className="rows amt"><label className="cur"><span aria-hidden="true">{curName(money)}</span><Icon n="updown" /><select aria-label="幣別" value={money} onChange={e => setCur(e.target.value)}>{[...new Set([money, curOf(p.trip, date), BASE, ...Object.keys(CUR)])].map(k => <option key={k} value={k}>{curName(k)}</option>)}</select></label>
      <input data-first data-at="amt" aria-label="金額" inputMode={CUR[money]?.[2] ? 'decimal' : 'numeric'} enterKeyHint="next" autoComplete="off" placeholder="0" value={amt} onChange={e => { setAmt(e.target.value); ok(); }} {...wrong('sp-amt', say('amt'))} /></div>
      <Bad id="sp-amt" say={say('amt')} />
      {money !== BASE && <p className="hint">{rate ? `${n ? `約 ${cash(n * rate)}，` : ''}${cash(1, money)} = NT$${rateText(rate)}` : __ARTIFACT__ ? '還沒有匯率，記下來之後再填' : '還沒有匯率，連上網路會自動補'}</p>}</div>
    <div><div className="rows">
      <label className="fr"><span>項目</span><input value={name} maxLength={60} autoComplete="off" enterKeyHint="done" placeholder="買了什麼" onFocus={e => e.target.select()} onChange={e => { setName(e.target.value); if (!picked) setCat(null); }} /></label>
      <Pick label="分類" text={<><Icon n={kind} />{CATS[kind]}</>} value={kind} onChange={e => { setCat(e.target.value as Cat); setPicked(true); }}>{(Object.keys(CATS) as Cat[]).map(k => <option key={k} value={k}>{CATS[k]}</option>)}</Pick>
      <PickWhen label={<>哪一天{validISO(date) && <small>{whenText(p.trip, date).split('　').slice(0, -1).join('')}</small>}</>} text={validISO(date) ? dated(date, todayISO()) : '挑日期'} data-at="date" value={date} onChange={e => { setDate(e.target.value); ok(); }} {...wrong('sp-date', say('date'))} />
    </div><Bad id="sp-date" say={say('date')} />
      {list.length > 0 && <div className="chips" role="group" aria-label="從行程帶入">{list.map(h => <button key={h.name} type="button" onClick={() => { setName(h.name); setCat(h.cat); }}>{h.name}</button>)}</div>}</div>
    {!group ? <div><div className="rows"><AddWho label="跟別人一起分" rows={rows} onAdd={add} /></div>{blank(p.id) && <p className="hint">還沒載到一起分帳的人，這筆先記成自己的</p>}</div> : <>
      <div><Half at={mine ? 1 : 0} role="group" aria-label="這筆怎麼算">{half(false, '一起分', 'people')}{half(true, '自己的', 'lock')}</Half>{mine && <p className="hint">只有你看得到</p>}</div>
      {!mine && <>
        <div className="rows"><Pick label="誰付的" text={nameOf(rows, by, me)} value={by} onChange={e => setBy(e.target.value)}>{crew.map(w => <option key={w.id} value={w.id}>{nameOf(rows, w.id, me)}</option>)}</Pick>
          {to.length > 1 && <Toggle label="每個人不一樣" checked={!!parts} onChange={e => { setParts(e.target.checked ? {} : null); ok(); }} />}</div>
        <div><h3 id="sp-who">誰要分</h3><div className="rows" role="group" aria-labelledby="sp-who" aria-describedby={say('to') ? 'sp-to' : undefined}>{crew.map((w, i) => { const on = to.includes(w.id), who = nameOf(rows, w.id, me), k = to.indexOf(w.id); return <div key={w.id} className="fr">
          <label className="ck"><input type="checkbox" role="checkbox" {...{ switch: '' }} data-at={i ? undefined : 'to'} checked={on} onChange={() => { setTo(on ? to.filter(x => x !== w.id) : crew.map(x => x.id).filter(x => x === w.id || to.includes(x))); ok(); }} /><Dot n={on ? 'on' : 'off'} /><span>{who}</span></label>
          {on && parts && to.length > 1 ? <input className="part" aria-label={`${who}出多少`} data-at={k ? undefined : 'parts'} {...wrong('sp-parts', say('parts'))} inputMode="decimal" enterKeyHint="done" autoComplete="off" value={parts[w.id] ?? ''} placeholder={empty.length === 1 && empty[0] === w.id && left > 0 ? String(left) : '0'} onChange={e => { setParts({ ...parts, [w.id]: e.target.value }); ok(); }} /> : on && each && <span className="v">{cash(each.get(w.id) ?? 0)}</span>}</div>; })}
          <AddWho label="加人" rows={rows} onAdd={add} /></div><Bad id="sp-to" say={say('to')} /><Bad id="sp-parts" say={say('parts')} /></div></>}</>}
    {c && <div className="rows"><button type="button" className="open del" onClick={() => { p.onDrop(c); p.onClose(); }}>刪掉這筆</button></div>}
  </form></Sheet>;
}

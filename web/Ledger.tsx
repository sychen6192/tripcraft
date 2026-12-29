// 記帳分頁：花了多少、誰要給誰、每天的花費。數字全部由 shared/money.ts 算。
import { useEffect, useRef, useState } from 'react';
import { balances, BASE, capHint, capId, capOf, cash, CATS, costs, howSplit, inBase, nameOf, people, rateId, rateRow, rateText, rename, settle, sumUp, toCSV, used, whenText, type Cost, type Move, type Paid, type Who } from '../shared/money.ts';
import { todayISO, type Trip } from '../shared/trip.ts';
import { useCloud } from './cloud.ts';
import { fillRates, newCard, pull, put, rateFor, setRate, useBook } from './money.ts';
import { saveFile } from './platform.ts';
import { Sheet } from './Sheet.tsx';
import { AddWho, Spend, toNum } from './Spend.tsx';
import { Icon } from './ui.tsx';

/** 手動加的名字；有帳號的人用的是帳號的代號 */
const byHand = (w: Who) => w.id.startsWith('p_');
export function Ledger(p: { id: string; trip: Trip; on: boolean; canSave: boolean; toast(s: string): void }) {
  const rows = useBook(p.id), me = useCloud().me?.id ?? 'me', [edit, setEdit] = useState<Cost | 'new' | null>(null), [open, setOpen] = useState<{ cap: true } | { who: Who } | { cur: string } | null>(null), [sure, setSure] = useState(''), due = useRef<HTMLElement>(null);
  useEffect(() => { if (p.on) void pull(p.id).then(() => fillRates(p.id)); }, [p.id, p.on, me]);
  const crew = people(rows, me), group = crew.length > 1, sum = sumUp(rows, me), t = todayISO(), cap = capOf(rows, me), left = cap === null ? 0 : cap - sum.spent, name = (id: string) => nameOf(rows, id, me);
  const moves = group ? settle(balances(rows)) : [], net = moves.reduce((n, m) => n + (m.to === me ? m.amt : m.from === me ? -m.amt : 0), 0);
  const days = new Map<string, (Cost | Paid)[]>(); for (const r of rows) if (r.k === 'cost' || r.k === 'paid') days.set(r.date, [...(days.get(r.date) ?? []), r]);
  const curs = [...new Set(costs(rows).map(c => c.cur))].filter(c => c !== BASE), twin = crew.filter(byHand).flatMap(w => { const real = crew.find(x => !byHand(x) && x.name === w.name); return real ? [{ w, real }] : []; })[0];
  const merge = (from: Who, to: Who) => { put(p.id, ...rename(rows, from.id, to.id)); p.toast(`「${from.name}」的帳都算到${name(to.id)}那邊了`); setOpen(null); };
  const paid = (m: Move) => { put(p.id, { k: 'paid', id: newCard('b'), from: m.from, to: m.to, amt: m.amt, date: t, at: Date.now() }); p.toast(`記好了，${name(m.from)}給${name(m.to)} ${cash(m.amt)}`); };
  const csv = async () => { const m = await saveFile(`${(p.trip.title || '旅遊').replace(/[\\/:*?"<>|]/g, '')}-記帳.csv`, toCSV(rows, me)); if (m) p.toast(m); };

  return <section className="money" id="p-money" role="tabpanel" aria-label="記帳"><div className="scroll-y"><div className="led">
    <div className="sums">
      <button type="button" onClick={() => setOpen({ cap: true })}><small>你花了</small><b>{cash(sum.spent)}</b>{cap !== null ? <><i className={left < 0 ? 'meter over' : 'meter'}><i style={{ width: `${Math.min(100, (sum.spent / cap) * 100)}%` }} /></i><small>{left < 0 ? `超過 ${cash(-left)}` : `還剩 ${cash(left)}`}</small><small>預算 {cash(cap)}</small></> : <small className="go-set">設預算</small>}</button>
      {group ? <button type="button" onClick={() => due.current?.scrollIntoView({ block: 'center' })}><small>{net < 0 ? '你要給別人' : '別人要給你'}</small><b>{cash(Math.abs(net))}</b><small className={moves.length && net ? 'go-set' : ''}>{moves.length ? net ? '看怎麼結清' : '你的都結清了' : '目前互不相欠'}</small></button>
        : <div><small>今天</small><b>{cash(sumUp(rows, me, { from: t, to: t }).spent)}</b><small>{days.get(t)?.length ? `${days.get(t)!.length} 筆` : '還沒有花費'}</small></div>}
    </div>
    {twin && <div className="ask"><p>「{twin.real.name}」加入了，跟你手動加的那個是同一個人嗎？</p><div className="two"><button type="button" className="btn" onClick={() => merge(twin.w, twin.real)}>是同一個人</button><button type="button" className="btn" onClick={() => put(p.id, { ...twin.w, name: twin.w.name + '（另一位）' })}>不是</button></div></div>}
    {sum.blank > 0 && <p className="hint">有 {sum.blank} 筆還沒有匯率，沒算進去</p>}
    {!days.size && <p className="none">在對話裡說「晚餐 1200 我付」也能記。</p>}
    {[...days].sort(([a], [b]) => (a < b ? 1 : -1)).map(([d, list]) => <section key={d} className="day-c"><h2><span>{whenText(p.trip, d)}</span><span>{cash(sumUp(rows, me, { from: d, to: d }).spent)}</span></h2><ul className="rows">{list.sort((a, b) => b.at - a.at).map(r => <li key={r.id}>{r.k === 'cost'
      ? <button type="button" className="open" onClick={() => setEdit(r)}><span className="cat"><Icon n={r.cat} /></span><span className="t"><b>{r.name}</b><small>{group ? r.mine ? <><Icon n="lock" />自己的，只有你看得到</> : howSplit(rows, r, me) : CATS[r.cat]}</small></span><span className="v"><b>{cash(r.amt, r.cur)}</b>{r.cur !== BASE && <small>{r.rate === null ? '還沒有匯率' : cash(inBase(r)!)}</small>}</span></button>
      : <button type="button" className="open" onClick={() => { if (sure !== r.id) return setSure(r.id); setSure(''); put(p.id, { id: r.id, gone: true }); }}><span className="cat"><Icon n="to" /></span><span className="t"><b>{name(r.from)}給{name(r.to)}</b><small>{sure === r.id ? '再按一次就刪掉這筆' : '還錢'}</small></span><span className="v"><b>{cash(r.amt)}</b></span></button>}</li>)}</ul></section>)}
    {group && days.size > 0 && <section ref={due}><h2>結清</h2>{moves.length ? <ul className="rows moves">{moves.map(m => <li key={m.from + m.to}><span>{name(m.from)}<Icon n="to" />{name(m.to)}</span><b>{cash(m.amt)}</b><button type="button" className="btn" onClick={() => paid(m)}>給了</button></li>)}</ul> : <p className="hint">目前互不相欠。</p>}</section>}
    {sum.cats.length > 1 && <section><h2>你花在哪</h2><ul className="rows bars">{sum.cats.map(([k, v]) => <li key={k}><span>{CATS[k]}</span><i><i style={{ width: `${(v / sum.cats[0][1]) * 100}%` }} /></i><b>{cash(v)}</b></li>)}</ul></section>}
    <section><h2>一起分帳的人</h2><div className="picks">{crew.map(w => w.id === me ? <span key={w.id} className="chip self">你</span> : <button key={w.id} type="button" className={w.out ? 'chip off' : 'chip'} onClick={() => setOpen({ who: w })}>{w.name}</button>)}<AddWho label="加人" rows={rows} onAdd={w => put(p.id, w)} /></div></section>
    {curs.length > 0 && <section><h2>匯率</h2><ul className="rows rates">{curs.map(c => { const r = rateRow(rows, c); return <li key={c}><span>{r ? `${cash(1, c)} = NT$${rateText(r.rate)}` : `${cash(1, c)} 還沒有匯率`}<small>{r ? r.own ? '你填的' : `${+r.date.slice(5, 7)}/${+r.date.slice(8)} 的參考匯率` : ''}</small></span><button type="button" className="link" onClick={() => setOpen({ cur: c })}>{r ? '改' : '填匯率'}</button></li>; })}</ul></section>}
    {p.canSave && costs(rows).length > 0 && <button type="button" className="btn csv" onClick={() => void csv()}>匯出成表格</button>}
  </div></div>
  <div className="dock"><h2>這趟的帳</h2><button type="button" className="btn main" onClick={() => setEdit('new')}>記一筆</button></div>
  {edit && <Spend id={p.id} trip={p.trip} rows={rows} me={me} cost={edit === 'new' ? null : edit} onClose={() => setEdit(null)} toast={p.toast} />}
  {open && 'cap' in open && <Cap now={cap} hint={capHint(p.trip)} onClose={() => setOpen(null)} onSave={n => { put(p.id, n ? { k: 'cap', id: capId(me), amt: n, mine: true } : { id: capId(me), gone: true }); setOpen(null); }} />}
  {open && 'cur' in open && <RateBox id={p.id} cur={open.cur} rate={rateRow(rows, open.cur)?.rate ?? null} own={!!rateRow(rows, open.cur)?.own} count={costs(rows).filter(c => c.cur === open.cur && c.rate !== null).length} onClose={() => setOpen(null)} toast={p.toast} />}
  {open && 'who' in open && <Person who={open.who} others={crew.filter(w => w.id !== open.who.id && (w.id === me || !byHand(w)))} me={me} can={byHand(open.who)} used={used(rows, open.who.id)} onClose={() => setOpen(null)} onMerge={to => merge(open.who, to)}
    onName={v => { put(p.id, { ...open.who, name: v }); setOpen(null); }} onOut={() => { put(p.id, used(rows, open.who.id) || !byHand(open.who) ? { ...open.who, out: open.who.out ? undefined : true } : { id: open.who.id, gone: true }); setOpen(null); }} />}
  </section>;
}

function Cap(p: { now: number | null; hint: number | null; onClose(): void; onSave(n: number): void }) {
  const [v, setV] = useState(p.now === null ? '' : String(p.now)), n = Math.round(toNum(v));
  return <Sheet title="這趟的預算" onClose={p.onClose}><form className="form" onSubmit={e => { e.preventDefault(); if (n || p.now !== null) p.onSave(n); }}>
    <p className="lead">只有你看得到</p><label>預算（NT$）<input data-first inputMode="numeric" autoComplete="off" value={v} onChange={e => setV(e.target.value)} /></label>
    {p.hint !== null && n !== p.hint && <button type="button" className="link" onClick={() => setV(String(p.hint))}>用 AI 估的每人 {cash(p.hint)}</button>}
    <button className="btn main">{!n && p.now !== null ? '不設預算' : '存起來'}</button></form></Sheet>;
}
function RateBox(p: { id: string; cur: string; rate: number | null; own: boolean; count: number; onClose(): void; toast(s: string): void }) {
  const [v, setV] = useState(p.rate ? String(+p.rate.toPrecision(6)) : ''), [past, setPast] = useState(false), n = toNum(v);
  const auto = async () => { put(p.id, { id: rateId(p.cur), gone: true }); const r = await rateFor(p.id, p.cur); p.toast(r ? '改回每天查的匯率了' : '現在查不到，晚點再試'); p.onClose(); };
  return <Sheet title="換算的匯率" onClose={p.onClose}><form className="form" onSubmit={e => { e.preventDefault(); if (!n) return; setRate(p.id, p.cur, n, past); p.toast('匯率改好了'); p.onClose(); }}>
<label>{cash(1, p.cur)} 等於幾元台幣<input data-first inputMode="decimal" autoComplete="off" value={v} onChange={e => setV(e.target.value)} /></label>
    {p.count > 0 && <label className="tick"><input type="checkbox" checked={past} onChange={e => setPast(e.target.checked)} />之前記的 {p.count} 筆也用這個匯率</label>}
    <button className="btn main" disabled={!n}>存起來</button>{p.own && !__ARTIFACT__ && <button type="button" className="link del" onClick={() => void auto()}>改回每天自動查</button>}</form></Sheet>;
}
function Person(p: { who: Who; others: Who[]; me: string; /** 手動加的才能改名、合併 */ can: boolean; used: boolean; onClose(): void; onName(v: string): void; onMerge(to: Who): void; onOut(): void }) {
  const [v, setV] = useState(p.who.name);
  return <Sheet title={p.who.name} onClose={p.onClose}><form className="form" onSubmit={e => { e.preventDefault(); if (v.trim()) p.onName(v.trim()); }}>
    <label>名字<input data-first maxLength={20} value={v} onChange={e => setV(e.target.value)} /></label><button className="btn main">存起來</button>
    {p.can && p.others.length > 0 && <div className="field"><b>其實就是</b><div className="picks">{p.others.map(w => <button key={w.id} type="button" className="chip" onClick={() => p.onMerge(w)}>{w.id === p.me ? '我自己' : w.name}</button>)}</div></div>}
    <button type="button" className="link del" onClick={p.onOut}>{p.who.out ? '重新加入分帳' : p.used || !p.can ? '之後不跟他分了' : '拿掉'}</button></form></Sheet>;
}

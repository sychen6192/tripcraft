// 記帳分頁：花了多少、誰要給誰、每天的花費。數字全部由 shared/money.ts 算。
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { balances, BASE, capHint, capId, capOf, cash, CATS, costs, howSplit, inBase, nameOf, people, rateId, rateRow, rateText, rename, settle, sumUp, toCSV, used, whenText, type Cost, type Gone, type Move, type Paid, type Row, type Who } from '../shared/money.ts';
import { todayISO, type Trip } from '../shared/trip.ts';
import { useCloud } from './cloud.ts';
import { feel, Felt } from './feel.tsx';
import { fillRates, myId, newCard, pull, put, rateFor, setRate, useBook } from './money.ts';
import { saveFile } from './platform.ts';
import { Sheet } from './Sheet.tsx';
import { AddWho, Spend, toNum } from './Spend.tsx';
import { useFlow } from './flow.ts';
import { useSwipe } from './swipe.ts';
import { Face } from './Account.tsx';
import { Bad, Empty, Icon, Toggle, useRise, wrong, type Say } from './ui.tsx';

/** 上面那幾格的大數字 */
const Sum = ({ n }: { n: number }) => { const s = cash(n), rise = useRise(); return <b key={s} ref={rise} style={{ '--n': s.length } as CSSProperties}>{s}</b>; };
/** 一條橫的，滿的是 1。長度變了會滑過去 */
const Bar = ({ v }: { v: number }) => <i style={{ '--v': Math.min(1, v) } as CSSProperties} />;
/** 手動加的名字；有帳號的人用的是帳號的代號 */
const byHand = (w: Who) => w.id.startsWith('p_');
export function Ledger(p: { id: string; trip: Trip; on: boolean; canSave: boolean; toast: Say }) {
  const rows = useBook(p.id), my = useCloud().me, me = myId(p.id), [edit, setEdit] = useState<Cost | 'new' | null>(null), [open, setOpen] = useState<{ cap: true } | { who: Who } | { cur: string } | { paid: Paid } | null>(null), due = useRef<HTMLElement>(null), swipe = useSwipe<HTMLDivElement>(), box = useRef<HTMLDivElement>(null); useFlow(() => box.current, '.led>*,.day-c li', p.id);
  useEffect(() => { if (p.on) void pull(p.id).then(() => fillRates(p.id)); }, [p.id, p.on, me]);
  const crew = people(rows, me), group = crew.length > 1, sum = sumUp(rows, me), t = todayISO(), cap = capOf(rows, me), left = cap === null ? 0 : cap - sum.spent, name = (id: string) => nameOf(rows, id, me);
  const moves = group ? settle(balances(rows)) : [], net = moves.reduce((n, m) => n + (m.to === me ? m.amt : m.from === me ? -m.amt : 0), 0);
  const days = new Map<string, (Cost | Paid)[]>(); for (const r of rows) if (r.k === 'cost' || r.k === 'paid') days.set(r.date, [...(days.get(r.date) ?? []), r]);
  const curs = [...new Set(costs(rows).map(c => c.cur))].filter(c => c !== BASE), twin = crew.filter(byHand).flatMap(w => { const real = crew.find(x => !byHand(x) && x.name === w.name); return real ? [{ w, real }] : []; })[0];
  const merge = (from: Who, to: Who) => { const next = rename(rows, from.id, to.id), was = next.map((x): Row | Gone => rows.find(r => r.id === x.id) ?? { id: x.id, gone: true }); put(p.id, ...next); p.toast(`「${from.name}」的帳都算到${name(to.id)}那邊了`, () => put(p.id, ...was)); };
  const paid = (m: Move) => { const id = newCard('b'); put(p.id, { k: 'paid', id, from: m.from, to: m.to, amt: m.amt, date: t, at: Date.now() }); feel('done'); p.toast(`記好了，${name(m.from)}給${name(m.to)} ${cash(m.amt)}`, () => put(p.id, { id, gone: true })); };
  const csv = async () => { const m = await saveFile(`${(p.trip.title || '旅遊').replace(/[\\/:*?"<>|]/g, '')}-記帳.csv`, toCSV(rows, me)); if (m) p.toast(m); };
  /** 刪掉一筆。反悔就把原本那張放回去 */
  const drop = (r: Cost | Paid) => { put(p.id, { id: r.id, gone: true }); p.toast(r.k === 'cost' ? `刪掉「${r.name}」了` : '刪掉這筆還錢了', () => put(p.id, r)); };

  return <section className="money" id="p-money" role="tabpanel" aria-label="記帳"><div className="scroll-y" ref={box}><div className="led" ref={swipe}>
    <div className="sums">
      <button type="button" onClick={() => setOpen({ cap: true })}><small>你花了</small><Sum n={sum.spent} />{cap !== null ? <><i className={left < 0 ? 'meter over' : 'meter'}><Bar v={sum.spent / cap} /></i><small>{left < 0 ? `超過 ${cash(-left)}` : `還剩 ${cash(left)}`}</small><small>預算 {cash(cap)}</small></> : <small className="go-set">設預算</small>}</button>
      {group ? <button type="button" onClick={() => due.current?.scrollIntoView({ block: 'center' })}><small>{net < 0 ? '你要給別人' : '別人要給你'}</small><Sum n={Math.abs(net)} /><small className={moves.length && net ? 'go-set' : ''}>{moves.length ? net ? '看怎麼結清' : '你的都結清了' : '現在誰都不欠誰'}</small></button>
        : <div><small>今天</small><Sum n={sumUp(rows, me, { from: t, to: t }).spent} /><small>{days.get(t)?.length ? `${days.get(t)!.length} 筆` : '還沒有花費'}</small></div>}
    </div>
    {twin && <div className="ask"><p>「{twin.real.name}」加入了，跟你手動加的那個是同一個人嗎？</p><div className="two"><button type="button" className="btn" onClick={() => merge(twin.w, twin.real)}>是同一個人</button><button type="button" className="btn" onClick={() => put(p.id, { ...twin.w, name: twin.w.name + '（另一位）' })}>不是</button></div></div>}
    {sum.blank > 0 && <p className="hint">有 {sum.blank} 筆還沒有匯率，沒算進去</p>}
    {!days.size && <div className="none"><Empty icon="money" title="還沒記過帳">在對話裡說「晚餐 1200 我付」也能記。</Empty></div>}
    {[...days].sort(([a], [b]) => (a < b ? 1 : -1)).map(([d, list]) => <section key={d} className="day-c"><h2><span>{whenText(p.trip, d)}</span><span>{cash(sumUp(rows, me, { from: d, to: d }).spent)}</span></h2><ul className="rows">{list.sort((a, b) => b.at - a.at).map(r => <li key={r.id}><div className="slide">{r.k === 'cost'
      ? <button type="button" className="open" onClick={() => setEdit(r)}><span className="cat" data-k={r.cat}><Icon n={r.cat} /></span><span className="t"><b>{r.name}</b><small>{group ? r.mine ? <><Icon n="lock" />自己的，只有你看得到</> : howSplit(rows, r, me) : r.name !== CATS[r.cat] && CATS[r.cat]}</small></span><span className="v"><b>{cash(r.amt, r.cur)}</b>{r.cur !== BASE && <small>{r.rate === null ? '還沒有匯率' : cash(inBase(r)!)}</small>}</span></button>
      : <button type="button" className="open" onClick={() => setOpen({ paid: r })}><span className="cat" data-k="paid"><Icon n="to" /></span><span className="t"><b>{name(r.from)}給{name(r.to)}</b><small>還錢</small></span><span className="v"><b>{cash(r.amt)}</b></span></button>}</div><button className="wipe" type="button" tabIndex={-1} aria-hidden="true" onClick={() => drop(r)}>刪除</button></li>)}</ul></section>)}
    {group && days.size > 0 && <section ref={due}><h2>結清</h2>{moves.length ? <ul className="rows moves">{moves.map(m => <li key={m.from + m.to}><span>{name(m.from)}<Icon n="to" />{name(m.to)}</span><div><b>{cash(m.amt)}</b><button type="button" className="btn" onClick={() => paid(m)}>給了<Felt /></button></div></li>)}</ul> : <p className="hint">現在誰都不欠誰。</p>}</section>}
    {sum.cats.length > 1 && <section><h2>你花在哪</h2><ul className="rows bars">{sum.cats.map(([k, v]) => <li key={k} data-k={k}><span>{CATS[k]}</span><i><Bar v={v / sum.cats[0][1]} /></i><b>{cash(v)}</b></li>)}</ul></section>}
    <section><h2>一起分帳的人</h2><ul className="rows crew">{crew.map(w => <li key={w.id}>{w.id === me ? <span className="open">{my ? <Face who={my} bare /> : <span className="face"><Icon n="user" /></span>}<span className="t">你</span></span> : <button type="button" className="open" onClick={() => setOpen({ who: w })}><Face who={w} bare /><span className="t">{w.name}</span>{w.out && <span className="soon">不分了</span>}<Icon n="next" /></button>}</li>)}<li><AddWho label="加人" rows={rows} onAdd={w => put(p.id, w)} /></li></ul></section>
    {curs.length > 0 && <section><h2>匯率</h2><ul className="rows rates">{curs.map(c => { const r = rateRow(rows, c); return <li key={c}><span>{r ? `${cash(1, c)} = NT$${rateText(r.rate)}` : `${cash(1, c)} 還沒有匯率`}<small>{r ? r.own ? '你填的' : `${+r.date.slice(5, 7)}/${+r.date.slice(8)} 的參考匯率` : ''}</small></span><button type="button" className="link" onClick={() => setOpen({ cur: c })}>{r ? '改' : '填匯率'}</button></li>; })}</ul></section>}
    {p.canSave && costs(rows).length > 0 && <div className="rows"><button type="button" className="open do" onClick={() => void csv()}><span className="t">匯出成表格</span><Icon n="down" /></button></div>}
  </div></div>
  <div className="dock"><h2>這趟的帳</h2><button type="button" className="btn main" onClick={() => setEdit('new')}>記一筆</button></div>
  {edit && <Spend id={p.id} trip={p.trip} rows={rows} me={me} cost={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDrop={drop} toast={p.toast} />}
  {open && 'cap' in open && <Cap now={cap} hint={capHint(p.trip)} onClose={() => setOpen(null)} onSave={n => put(p.id, n ? { k: 'cap', id: capId(me), amt: n, mine: true } : { id: capId(me), gone: true })} />}
  {open && 'paid' in open && <Sheet title="還錢" onClose={() => setOpen(null)}><div className="form"><dl className="rows"><div className="fr"><dt>{name(open.paid.from)}給{name(open.paid.to)}</dt><dd className="v">{cash(open.paid.amt)}</dd></div><div className="fr"><dt>哪一天</dt><dd className="v">{whenText(p.trip, open.paid.date)}</dd></div></dl><div className="rows"><button type="button" className="open del" onClick={() => { drop(open.paid); setOpen(null); }}>刪掉這筆</button></div></div></Sheet>}
  {open && 'cur' in open && <RateBox id={p.id} cur={open.cur} rate={rateRow(rows, open.cur)?.rate ?? null} own={!!rateRow(rows, open.cur)?.own} count={costs(rows).filter(c => c.cur === open.cur && c.rate !== null).length} onClose={() => setOpen(null)} toast={p.toast} />}
  {open && 'who' in open && <Person who={open.who} others={crew.filter(w => w.id !== open.who.id && (w.id === me || !byHand(w)))} me={me} can={byHand(open.who)} used={used(rows, open.who.id)} onClose={() => setOpen(null)} onMerge={to => merge(open.who, to)}
    onName={v => put(p.id, { ...open.who, name: v })} onOut={() => put(p.id, used(rows, open.who.id) || !byHand(open.who) ? { ...open.who, out: open.who.out ? undefined : true } : { id: open.who.id, gone: true })} />}
  </section>;
}

function Cap(p: { now: number | null; hint: number | null; onClose(): void; onSave(n: number): void }) {
  const [v, setV] = useState(p.now === null ? '' : String(p.now)), [bad, setBad] = useState(''), n = Math.round(toNum(v)), none = !v.trim() && p.now !== null;
  return <Sheet title="這趟的預算" onClose={p.onClose} go={{ form: 'cap', label: '完成' }}><form id="cap" className="form" noValidate onSubmit={e => { e.preventDefault(); if (!n && !none) return setBad(v.trim() ? '預算要填數字' : '先填預算'); p.onSave(n); feel('done'); p.onClose(); }}>
    <div><div className="rows"><label className="fr"><span>預算（NT$）</span><input data-first inputMode="numeric" enterKeyHint="done" autoComplete="off" placeholder={p.now === null ? '0' : '不設預算'} value={v} onChange={e => { setV(e.target.value); setBad(''); }} {...wrong('cap-bad', bad)} /></label>
      {p.hint !== null && n !== p.hint && <button type="button" className="open do" onClick={() => { setV(String(p.hint)); setBad(''); }}><span className="t">用 AI 估的每人 {cash(p.hint)}</span></button>}</div>
      <Bad id="cap-bad" say={bad} /><p className="hint">只有你看得到</p></div></form></Sheet>;
}
function RateBox(p: { id: string; cur: string; rate: number | null; own: boolean; count: number; onClose(): void; toast: Say }) {
  const [v, setV] = useState(p.rate ? String(+p.rate.toPrecision(6)) : ''), [past, setPast] = useState(false), [bad, setBad] = useState(''), n = toNum(v);
  const auto = async () => { put(p.id, { id: rateId(p.cur), gone: true }); const r = await rateFor(p.id, p.cur); p.toast(r ? '改回每天查的匯率了' : '現在查不到，晚點再試'); };
  return <Sheet title="換算的匯率" onClose={p.onClose} go={{ form: 'rate', label: '完成' }}><form id="rate" className="form" noValidate onSubmit={e => { e.preventDefault(); if (!n) return setBad(v.trim() ? '匯率要填數字，例如 0.21' : '先填匯率'); setRate(p.id, p.cur, n, past); feel('done'); p.toast('匯率改好了'); p.onClose(); }}>
    <div><div className="rows"><label className="fr"><span>{cash(1, p.cur)} 等於幾元台幣</span><input data-first inputMode="decimal" enterKeyHint="done" autoComplete="off" placeholder="0" value={v} onChange={e => { setV(e.target.value); setBad(''); }} {...wrong('rate-bad', bad)} /></label>
      {p.count > 0 && <Toggle label={`之前記的 ${p.count} 筆也用這個匯率`} checked={past} onChange={e => setPast(e.target.checked)} />}</div><Bad id="rate-bad" say={bad} /></div>
    {p.own && !__ARTIFACT__ && <div className="rows"><button type="button" className="open do" onClick={() => { void auto(); p.onClose(); }}><span className="t">改回每天自動查</span></button></div>}</form></Sheet>;
}
function Person(p: { who: Who; others: Who[]; me: string; /** 手動加的才能改名、合併 */ can: boolean; used: boolean; onClose(): void; onName(v: string): void; onMerge(to: Who): void; onOut(): void }) {
  const [v, setV] = useState(p.who.name), [bad, setBad] = useState('');
  return <Sheet title={p.who.name} onClose={p.onClose} go={{ form: 'who', label: '完成' }}><form id="who" className="form" noValidate onSubmit={e => { e.preventDefault(); if (!v.trim()) return setBad('名字不能空白'); p.onName(v.trim()); feel('done'); p.onClose(); }}>
    <div><div className="rows"><label className="fr"><span>名字</span><input data-first maxLength={20} enterKeyHint="done" autoComplete="off" value={v} onChange={e => { setV(e.target.value); setBad(''); }} {...wrong('who-bad', bad)} /></label></div><Bad id="who-bad" say={bad} /></div>
    {p.can && p.others.length > 0 && <div><h3>其實就是</h3><ul className="rows">{p.others.map(w => <li key={w.id}><button type="button" className="open do" onClick={() => { p.onMerge(w); p.onClose(); }}><span className="t">{w.id === p.me ? '我自己' : w.name}</span></button></li>)}</ul></div>}
    <div className="rows"><button type="button" className={p.who.out ? 'open do' : 'open del'} onClick={() => { p.onOut(); p.onClose(); }}>{p.who.out ? <span className="t">重新加入分帳</span> : p.used || !p.can ? '之後不跟他分了' : '拿掉'}</button></div></form></Sheet>;
}

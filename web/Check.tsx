// 檢查的面板：行程自己有沒有互相衝突、還缺什麼、哪些地方查不到、哪些可能沒開，他講的條件有沒有照做，還有每一處的營業時間有沒有根據。
// 對過幾處就說幾處，不說「都對過了」；只有 AI 說的一處一處列出來，他可以去查、說確認過了，或照查到的改。條件也一樣：數到什麼就寫什麼，看不出來的就說看不出來。
import { useState, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { HEAD, met, okay, order, spoken, unmet, type Term } from '../shared/met.ts';
import { asks, credit, OTHER, partly, todo, TOUR_PAGE, wanted, type Row, type Todo } from '../shared/proof.ts';
import { clockOf } from '../shared/today.ts';
import { check, lacking, plain, todayISO, type Trip } from '../shared/trip.ts';
import { behind, placed, rebook as shift, strike } from '../shared/when.ts';
import { feel, Felt } from './feel.tsx';
import { Sheet } from './Sheet.tsx';
import { Dot, Icon, land, Spin } from './ui.tsx';

/** 今天。過了半夜、昨晚的還沒走完，就算昨天 */
const now = (t: Trip) => todayISO(clockOf(t)), NONE: Todo = { hold: [], none: [], differ: [], shut: [], ok: [] };
/** 檢查的結果，分成幾種講：互相矛盾的、還缺的、查不到的、可能沒開的、只有一部分沒開的（bit）、出發日改了、拿掉過一天，訂好的要去改期（rebook）、還照舊的寫的（late）、沒照他說的做的、可以再看一下的，還有營業時間有沒有根據。範例不用催；artifact 版連不到地圖，沒有東西可以對 */
export function verdict(t: Trip | null, example = false) {
  const c = check(t), say = (missing: boolean) => [...new Set(c.errors.filter(e => lacking(e) === missing).map(plain))], hours = __ARTIFACT__ || example || !t ? NONE : todo(t, now(t)), old = placed(t), own = [...hours.hold, ...hours.differ, ...hours.none].flatMap(r => r.soft || []), told = (w: string) => own.some(s => w.startsWith(s)) || w.includes(OTHER); // 「營業時間」那一段會逐列講，這裡不再講一次
  return { clash: say(false), lack: say(true), doubt: t?.doubt ?? [], rebook: old.filter(x => x.held), late: old.filter(x => !x.held), wish: unmet(t), hints: c.warnings.filter(w => !told(w)).map(plain), ...hours, hold: hours.hold.filter(r => !partly(r)), bit: hours.hold.filter(partly) };
}
/** 一處的營業時間聽誰的：這裡寫的（他確認過），還是查到的 */
export type Choice = 'mine' | 'theirs';
type Pick = (r: Row, x: Choice, e: MouseEvent<HTMLElement>) => void;
/** 按了就處理掉這一列的 */
const Deal = ({ children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" {...rest}>{children}<Felt /></button>;
/** 最要緊的那一種，面板的標題和行程上面那顆都寫它 */
export function gravest({ clash, rebook, lack, doubt, hold, bit, late, wish, none, differ }: ReturnType<typeof verdict>): { tone: 'err' | '' | 'ok'; icon: 'warn' | 'info' | 'check'; say: string } {
  const ask = none.length + differ.length, one = (a: unknown[], say: string) => a.length > 0 && { tone: '' as const, icon: 'warn' as const, say: `${a.length} ${say}` };
  return (clash.length > 0 && { tone: 'err', icon: 'warn', say: `${clash.length} 處衝突` }) || one(rebook, rebook.some(x => x.gone) ? '筆要退或改期' : '筆要改期') || one(lack, '處要補') || one(doubt, '處查不到') || one(hold, '處可能沒開') || one(late, '句舊日期') || one(wish, '項沒照做') || one(bit, '處有一部分沒開') || (ask > 0 && { tone: '', icon: 'info', say: `${ask} 處待確認` }) || { tone: 'ok', icon: 'check', say: '沒有衝突' };
}

export function Check(p: { trip: Trip; busy: boolean; example: boolean; /** 這台主機能去地圖上查幾點開 */ canLook: boolean; /** 正在查：查完幾處、總共幾處 */ looking: [number, number] | null; /** 從行程頁的哪一處點進來的，先看那一列 */ seek: string; onLook(): void; /** 回要怎麼反悔；沒做成就是 null */ onHours(r: Row, x: Choice): (() => void) | null; /** 沒照做的那幾句，他說這樣就好。回要怎麼反悔 */ onFine(says: string[]): (() => void) | null; /** 出發日改了、拿掉過一天，還照原本的日子寫的那一句，他說這樣就好；訂好的改好期了（move），寫的日子一起換；那天拿掉了，這一條也不要了（drop） */ onLate(s: string, how?: 'move' | 'drop'): (() => void) | null; /** 去改條件 */ onTerms(): void; onAsk(s: string): void; onClose(): void }) {
  const { trip } = p, v = verdict(trip, p.example), { clash, rebook, lack, doubt, hold, bit, late, wish, hints, shut, none, differ, ok } = v, { terms, blind } = met(trip), ask = none.length + differ.length, /** 請 AI 換的：他點名要去的自己決定，只關一部分的還去得了 */ swap = hold.filter(r => !wanted(trip, r.name)), bad = clash.length + lack.length + doubt.length + swap.length, all = [...clash, ...lack, ...doubt.map(x => `「${x}」查不到`), ...[...swap, ...differ, ...none].flatMap(r => r.soft ? plain(r.soft) : []), ...hints], wrong = new Map(shut.map(r => [plain(r.bad), r]));
  // 一路按下去會按很多次，所以不跳提示：那一列不見、數字少一個就看得出來。反悔放在左上角，跟「自己排」一樣
  const [undo, setUndo] = useState<(() => void)[] | null>(null), did = (e: MouseEvent<HTMLElement>, f: (() => void) | null) => {
    const li = e.currentTarget.closest('li')!, next = li.nextElementSibling ?? li.previousElementSibling; if (!f) return; feel('tick'); setUndo(a => [...(a ?? []), f]);
    land(() => (next?.isConnected && next.querySelector<HTMLElement>('.picks>*')) || document.querySelector<HTMLElement>('.sheet h2'));
  }, pick: Pick = (r, x, e) => did(e, p.onHours(r, x));
  const list = (h: string, a: string[], k: 'clash' | 'lack' | '') => a.length > 0 && <><h3>{h}</h3><ul className="rows says">{a.map((s, i) => { const r = wrong.get(s); return <li key={s + i}>{k ? <Dot n={k} /> : <Icon n="info" />}<div>{s}{r && <Picks r={r} near={trip.destination} busy={p.busy} on={pick} />}</div></li>; })}</ul></>;
  // 訂好的：改好期了就一起換掉票上寫的那天，不然匯到行事曆還是舊的。旅館沒寫日子，說改好了就好。那天拿掉了的，按一下整條拿掉
  const olds = (h: string, a: typeof late) => a.length > 0 && <><h3>{h}</h3><ul className="rows says">{a.map(({ s, at, held, gone, of }) => { const to = held ? shift(trip, s) : null, drop = gone && !!strike(trip, s); return <li key={s}><Dot n="lack" /><div>{at}：{s}{of && `（有 ${of[0]} 句一樣，${drop ? '只會拿掉' : '講那天的是'} ${of[1]} 句）`}<span className="picks">{to && <Deal disabled={p.busy} onClick={e => did(e, p.onLate(s, 'move'))}>改到 {+to.day.slice(5, 7)}/{+to.day.slice(8)} 了</Deal>}{drop && <Deal disabled={p.busy} onClick={e => did(e, p.onLate(s, 'drop'))}>{held ? '退掉了' : '拿掉'}</Deal>}<Deal disabled={p.busy} onClick={e => did(e, p.onLate(s))}>{held ? (to || (drop && at !== '住宿') ? '不用改' : '改好了') : drop ? '留著' : '這樣就好'}</Deal></span></div></li>; })}</ul></>, both = (a: typeof late, h: string, cut: string) => <>{olds(h, a.filter(x => !x.gone))}{olds(cut, a.filter(x => x.gone))}</>;
  const [job, head]: [string, keyof typeof HEAD] = clash.length ? ['請 AI 修', 'clash'] : lack.length ? ['請 AI 補', 'lack'] : doubt.length ? ['請 AI 換掉', 'doubt'] : swap.length ? [swap.length < hold.length ? '請 AI 換掉沒點名的' : '請 AI 換掉', 'shut'] : [late.length ? (wish.length ? '請 AI 一起改好' : `請 AI 把 ${late.length} 句舊日期改掉`) : wish.length ? '請 AI 照條件改' : '請 AI 看看', 'look'], kept = [order('late', behind(trip)), order('wish', wish)], rest = order(head, all);
  const fix = (rest || kept.some(Boolean)) && <button type="button" className="btn main" disabled={p.busy} onClick={() => { p.onClose(); p.onAsk((bad ? [rest, ...kept] : [...kept, rest]).filter(Boolean).join('\n')); }}>{job}</button>;
  return <Sheet title={gravest(v).say} onClose={p.onClose} corner side={undo && <button type="button" disabled={!undo.length || p.busy} onClick={() => { undo.at(-1)!(); setUndo(undo.slice(0, -1)); }}>復原</button>}>
    {list('互相矛盾', clash, 'clash')}{both(rebook, '訂好的還是原本那天，要去改期', '那天拿掉了，訂好的要去退或改期')}{list('還沒補齊', lack, 'lack')}{list('查不到，去之前先確認', doubt, 'lack')}{hold.length > 0 && <><h3>可能沒開，去之前先確認</h3><ul className="rows says"><Facts {...p} rows={hold} on={pick} /></ul></>}{bad > 0 && fix}
    {bit.length > 0 && <><h3>有一部分沒開</h3><ul className="rows says"><Facts {...p} rows={bit} on={pick} /></ul></>}
    {both(late, '還照原本的日子寫', '那天拿掉了，這幾句還在講它')}{late.length > 0 && !bad && !wish.length && fix}
    <Terms terms={terms} blind={blind} busy={p.busy} onFine={(a, e) => did(e, p.onFine(a))} onTerms={p.onTerms}>{!bad && wish.length > 0 && fix}</Terms>
    {ask + ok.length > 0 && <Hours {...p} none={none} differ={differ} ok={ok} on={pick} />}
    {list('可以再看一下', hints, '')}{!bad && !wish.length && !late.length && fix}
    {!all.length && !hold.length && !bit.length && !rebook.length && !late.length && !ask && !ok.length && !terms.length && !blind.length && <p className="lead mid">{__ARTIFACT__ ? '行程自己沒有互相衝突。營業時間是 AI 寫的，去之前先確認' : p.example ? '這是範例，營業時間沒有查過' : '沒有要再確認的'}</p>}
  </Sheet>;
}
/** 他講的條件：沒照做的放前面，其他的寫數到什麼。children 是「請 AI 照條件改」 */
function Terms(p: { terms: Term[]; blind: string[]; busy: boolean; onFine(says: string[], e: MouseEvent<HTMLElement>): void; onTerms(): void; children: ReactNode }) {
  const bad = p.terms.filter(m => m.lines.some(l => l.miss)), rest = p.terms.filter(m => !bad.includes(m)), says = (m: Term) => [...spoken(m.lines.filter(l => l.miss)), ...spoken(m.lines.filter(l => !l.miss))].map(s => <p key={s}>{s}</p>); if (!p.terms.length && !p.blind.length) return null;
  return <>{bad.length > 0 && <><h3>沒照你說的做</h3><ul className="rows says">{bad.map(m => <li key={m.ask}><Dot n="lack" /><div><b>{m.ask}</b>{says(m)}<span className="picks"><Deal disabled={p.busy} onClick={e => p.onFine(m.lines.flatMap(l => (l.miss ? okay(m, l) : [])), e)}>這樣就好</Deal></span></div></li>)}</ul></>}{p.children}
    <h3>你說的條件</h3><ul className="rows says">{rest.map(m => <li key={m.ask}>{m.lines.length ? <Icon n="info" /> : <Dot n="ok" />}<div><b>{m.ask}</b>{m.good && <p>{m.good}</p>}{says(m)}{m.href && <span className="picks"><a href={m.href} target="_blank" rel="noopener">看那一頁</a></span>}</div></li>)}{p.blind.length > 0 && <li><Icon n="info" /><div><b>{p.blind.join('、')}</b><p>程式看不出來，自己看一下</p></div></li>}<li><button type="button" className="open do" disabled={p.busy} onClick={p.onTerms}><span className="t">改條件</span><Icon n="next" /></button></li></ul></>;
}
/** 一處的營業時間聽誰的。沒開的、可能沒開的、沒根據的先讓他去查；兩邊寫的不一樣就選一邊 */
function Picks({ r, near, busy, on }: { r: Row; near?: string; busy: boolean; on: Pick }) {
  const two = r.state === 'differ' && !r.bad, page = r.page === TOUR_PAGE ? undefined : r.page, held = r.state === 'hold' || !!r.page;
  return <span className="picks">{two ? <Deal disabled={busy} onClick={e => on(r, 'theirs', e)}>照{r.p?.from === 'tour' ? '觀光署' : '地圖'}改</Deal> : <a href={page ?? 'https://www.google.com/search?' + new URLSearchParams({ q: [r.name, near, held ? '暫停開放' : '營業時間'].filter(Boolean).join(' ') })} target="_blank" rel="noopener">{page ? '看那一頁' : '去查'}</a>}<Deal disabled={busy} onClick={e => on(r, 'mine', e)}>{r.bad || (held && !partly(r)) ? '確認過有開' : two ? '不用改' : '確認過了'}</Deal></span>;
}
/** 要他看一下的，一處一列：這裡怎麼寫、那邊怎麼寫 */
function Facts(p: { trip: Trip; busy: boolean; seek: string; on: Pick; rows: Row[] }) {
  return <>{p.rows.map(r => {
    const c = credit(r), hit = r.at === p.seek, meal = r.slot < 0 ? (p.trip.days[r.n - 1].dining as { meal?: string; place?: string }[]).find(m => m.place === r.name)?.meal : '', here = r.state === 'hold' ? '' : r.state === 'none' ? r.said || '沒寫幾點開' : `這裡寫 ${r.said || '（沒寫）'}`;
    return <li key={r.at} {...(hit && { 'data-first': '', tabIndex: -1 })}>{r.state === 'none' ? <Icon n="info" /> : <Dot n="lack" />}<div><b>{r.name}</b><small>第 {r.n} 天{meal && `，${meal}`}</small>{here && <p>{here}</p>}{(r.state !== 'none' || r.theirs) && <p>{c.href ? <a href={c.href} target="_blank" rel="noopener">{c.say}</a> : c.say}</p>}{r.soft && r.state !== 'hold' && <p>{plain(r.soft)}</p>}<Picks r={r} near={p.trip.destination} busy={p.busy} on={p.on} /></div></li>;
  })}</>;
}
/** 對過的講幾處就好，要他看一下的一處一處列。可以再去地圖上查的時候，那顆放最上面，查完下面會少掉一大半 */
function Hours(p: { trip: Trip; busy: boolean; canLook: boolean; looking: [number, number] | null; seek: string; onLook(): void; on: Pick } & Omit<Todo, 'shut' | 'hold'>) {
  const { trip, ok, looking } = p, left = p.canLook && !looking ? asks(trip, now(trip)).length : 0, many = (say: string, f: (r: Row) => boolean) => { const n = ok.filter(f).length; return n ? [`${n} 處${say}`] : []; };
  const tally = [...many('跟地圖對過', r => r.state === 'ok' && r.p?.from !== 'tour'), ...many('跟觀光署的資料對過', r => r.state === 'ok' && r.p?.from === 'tour'), ...many('網頁上查到', r => r.state === 'web'), ...many('確認過', r => r.state === 'me')].join('，');
  const top = ok.length > 0 && <li><Dot n="ok" /><div>{tally}</div></li>, some = [...p.differ, ...p.none], list = <Facts {...p} rows={some} />;
  if (!left && !looking) return <><h3>營業時間</h3><ul className="rows says">{top}{list}</ul></>;
  return <><h3>營業時間</h3><ul className="rows says">{top}<li><button type="button" className="open do" disabled={p.busy || !!looking} onClick={p.onLook}>{looking ? <Spin /> : <Icon n="pin" />}<span className="t">{looking ? `正在查 ${Math.min(looking[0] + 1, looking[1])}／${looking[1]}` : `去地圖上查這 ${left} 處`}</span></button></li></ul>{some.length > 0 && <ul className="rows says">{list}</ul>}</>;
}

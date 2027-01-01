// 檢查的面板：行程自己有沒有互相衝突、還缺什麼、哪些地方查不到，還有每一處的營業時間有沒有根據。
// 對過幾處就說幾處，不說「都對過了」；只有 AI 說的一處一處列出來，他可以去查、說確認過了，或照查到的改。
import { useState, type MouseEvent } from 'react';
import { asks, credit, OTHER, todo, type Row, type Todo } from '../shared/proof.ts';
import { clockOf } from '../shared/today.ts';
import { check, lacking, plain, todayISO, type Trip } from '../shared/trip.ts';
import { Sheet } from './Sheet.tsx';
import { Dot, Icon, land, Spin } from './ui.tsx';

/** 今天。過了半夜、昨晚的還沒走完，就算昨天 */
const now = (t: Trip) => todayISO(clockOf(t)), NONE: Todo = { none: [], differ: [], shut: [], ok: [] };
/** 檢查的結果，分成幾種講：互相矛盾的、還缺的、查不到的、可以再看一下的，還有營業時間有沒有根據。範例不用催；artifact 版連不到地圖，沒有東西可以對 */
export function verdict(t: Trip | null, example = false) {
  const c = check(t), say = (missing: boolean) => [...new Set(c.errors.filter(e => lacking(e) === missing).map(plain))], hours = __ARTIFACT__ || example || !t ? NONE : todo(t, now(t)), own = new Set(hours.differ.map(r => r.soft)), told = (w: string) => own.has(w) || w.includes(OTHER); // 「營業時間」那一段會逐列講，這裡不再講一次
  return { clash: say(false), lack: say(true), doubt: t?.doubt ?? [], hints: c.warnings.filter(w => !told(w)).map(plain), ...hours };
}
/** 一處的營業時間聽誰的：這裡寫的（他確認過），還是查到的 */
export type Choice = 'mine' | 'theirs';
type Pick = (r: Row, x: Choice, e: MouseEvent<HTMLElement>) => void;

export function Check(p: { trip: Trip; busy: boolean; example: boolean; /** 這台主機能去地圖上查幾點開 */ canLook: boolean; /** 正在查：查完幾處、總共幾處 */ looking: [number, number] | null; /** 從行程頁的哪一處點進來的，先看那一列 */ seek: string; onLook(): void; /** 回要怎麼反悔；沒做成就是 null */ onHours(r: Row, x: Choice): (() => void) | null; onAsk(s: string): void; onClose(): void }) {
  const { trip } = p, { clash, lack, doubt, hints, shut, none, differ, ok } = verdict(trip, p.example), ask = none.length + differ.length, bad = clash.length + lack.length + doubt.length, all = [...clash, ...lack, ...doubt.map(x => `「${x}」查不到`), ...differ.flatMap(r => r.soft ? plain(r.soft) : []), ...hints], wrong = new Map(shut.map(r => [plain(r.bad), r]));
  // 一路按下去會按很多次，所以不跳提示：那一列不見、數字少一個就看得出來。反悔放在左上角，跟「自己排」一樣
  const [undo, setUndo] = useState<(() => void)[] | null>(null), pick: Pick = (r, x, e) => {
    const li = e.currentTarget.closest('li')!, next = li.nextElementSibling ?? li.previousElementSibling, f = p.onHours(r, x); if (!f) return; setUndo(a => [...(a ?? []), f]);
    land(() => (next?.isConnected && next.querySelector<HTMLElement>('.picks>*')) || document.querySelector<HTMLElement>('.sheet h2'));
  };
  const list = (h: string, a: string[], k: 'clash' | 'lack' | '') => a.length > 0 && <><h3>{h}</h3><ul className="rows says">{a.map((s, i) => { const r = wrong.get(s); return <li key={s + i}>{k ? <Dot n={k} /> : <Icon n="info" />}<div>{s}{r && <Picks r={r} near={trip.destination} busy={p.busy} on={pick} />}</div></li>; })}</ul></>;
  const fix = all.length > 0 && <button type="button" className="btn main" disabled={p.busy} onClick={() => { p.onClose(); p.onAsk((clash.length ? '幫我把這些衝突修好：\n' : lack.length ? '幫我把這些補好：\n' : doubt.length ? '幫我把查不到的換成查得到的，其他看看要不要調整：\n' : '幫我看看這些要不要調整：\n') + all.map(s => '- ' + s).join('\n')); }}>{clash.length ? '請 AI 修' : lack.length ? '請 AI 補' : doubt.length ? '請 AI 換掉' : '請 AI 看看'}</button>;
  return <Sheet title={clash.length ? `${clash.length} 處衝突` : lack.length ? `${lack.length} 處要補` : doubt.length ? `${doubt.length} 處查不到` : ask ? `${ask} 處待確認` : '沒有衝突'} onClose={p.onClose} corner side={undo && <button type="button" disabled={!undo.length || p.busy} onClick={() => { undo.at(-1)!(); setUndo(undo.slice(0, -1)); }}>復原</button>}>
    {list('互相矛盾', clash, 'clash')}{list('還沒補齊', lack, 'lack')}{list('查不到，去之前先確認', doubt, 'lack')}{bad > 0 && fix}
    {ask + ok.length > 0 && <Hours {...p} none={none} differ={differ} ok={ok} on={pick} />}
    {list('可以再看一下', hints, '')}{!bad && fix}
    {!all.length && !ask && !ok.length && <p className="lead mid">{__ARTIFACT__ ? '行程自己沒有互相衝突。營業時間是 AI 寫的，去之前先確認' : p.example ? '這是範例，營業時間沒有查過' : '沒有要再確認的'}</p>}
  </Sheet>;
}
/** 一處的營業時間聽誰的。沒開的、沒根據的先讓他去查；兩邊寫的不一樣就選一邊 */
function Picks({ r, near, busy, on }: { r: Row; near?: string; busy: boolean; on: Pick }) {
  const two = r.state === 'differ' && !r.bad;
  return <span className="picks">{two ? <button type="button" disabled={busy} onClick={e => on(r, 'theirs', e)}>照{r.p?.from === 'tour' ? '觀光署' : '地圖'}改</button> : <a href={'https://www.google.com/search?' + new URLSearchParams({ q: [r.name, near, '營業時間'].filter(Boolean).join(' ') })} target="_blank" rel="noopener">去查</a>}<button type="button" disabled={busy} onClick={e => on(r, 'mine', e)}>{r.bad ? '確認過有開' : two ? '不用改' : '確認過了'}</button></span>;
}
/** 對過的講幾處就好，要他看一下的一處一處列。可以再去地圖上查的時候，那顆放最上面，查完下面會少掉一大半 */
function Hours(p: { trip: Trip; busy: boolean; canLook: boolean; looking: [number, number] | null; seek: string; onLook(): void; on: Pick } & Omit<Todo, 'shut'>) {
  const { trip, ok, looking } = p, left = p.canLook && !looking ? asks(trip, now(trip)).length : 0, many = (say: string, f: (r: Row) => boolean) => { const n = ok.filter(f).length; return n ? [`${n} 處${say}`] : []; };
  const tally = [...many('跟地圖對過', r => r.state === 'ok' && r.p?.from !== 'tour'), ...many('跟觀光署的資料對過', r => r.state === 'ok' && r.p?.from === 'tour'), ...many('網頁上查到', r => r.state === 'web'), ...many('確認過', r => r.state === 'me')].join('，');
  const top = ok.length > 0 && <li><Dot n="ok" /><div>{tally}</div></li>, list = [...p.differ, ...p.none].map(r => {
    const c = credit(r), hit = r.at === p.seek, meal = r.slot < 0 ? (trip.days[r.n - 1].dining as { meal?: string; place?: string }[]).find(m => m.place === r.name)?.meal : '';
    return <li key={r.at} {...(hit && { 'data-first': '', tabIndex: -1 })}>{r.state === 'none' ? <Icon n="info" /> : <Dot n="lack" />}<div><b>{r.name}</b><small>第 {r.n} 天{meal && `，${meal}`}</small><p>{r.state === 'none' ? r.said || '沒寫幾點開' : `這裡寫 ${r.said || '（沒寫）'}`}</p>{r.state === 'differ' && <p>{c.href ? <a href={c.href} target="_blank" rel="noopener">{c.say}</a> : c.say}</p>}{r.soft && <p>{plain(r.soft)}</p>}<Picks r={r} near={trip.destination} busy={p.busy} on={p.on} /></div></li>;
  });
  if (!left && !looking) return <><h3>營業時間</h3><ul className="rows says">{top}{list}</ul></>;
  return <><h3>營業時間</h3><ul className="rows says">{top}<li><button type="button" className="open do" disabled={p.busy || !!looking} onClick={p.onLook}>{looking ? <Spin /> : <Icon n="pin" />}<span className="t">{looking ? `正在查 ${Math.min(looking[0] + 1, looking[1])}／${looking[1]}` : `去地圖上查這 ${left} 處`}</span></button></li></ul>{list.length > 0 && <ul className="rows says">{list}</ul>}</>;
}

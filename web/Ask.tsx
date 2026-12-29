// 排之前先問的那張卡。問哪幾題由 shared/ask.ts 決定，講過的不再問；不選也能直接排。
import { useState, type ReactNode } from 'react';
import { gist, lack, propose, quick, short, type Ask, type Heard } from '../shared/ask.ts';
import { BUDGET, LIKE, PACE, RIDE, WHO, type Brief } from '../shared/brief.ts';
import { todayISO, validISO } from '../shared/trip.ts';
import { Icon } from './ui.tsx';

/** 一題：標題，底下可以點的 */
const Q = (p: { label: string; children: ReactNode }) => <div className="field" role="group" aria-label={p.label}><b>{p.label}</b>{p.children}</div>;
const Chip = (p: { on: boolean; pick(): void; children: ReactNode }) => <button type="button" className="chip" aria-pressed={p.on} onClick={p.pick}>{p.children}</button>;
/** 按 Enter 是打完了，把鍵盤收起來，不是要送出 */
const done = { enterKeyHint: 'done', onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); } } } as const;

/** 1 到 5 直接點，再多的自己打 */
function Count(p: { label: string; unit: string; max: number; value?: number; set(n?: number): void }) {
  const [more, setMore] = useState((p.value ?? 0) > 5), [over, setOver] = useState(false);
  /** 打太多就用最多的那個數，在底下講；離開那一格時字也換過來 */
  const type = (s: string) => { const n = Number(s.normalize('NFKC')); setOver(n > p.max); p.set(Number.isInteger(n) && n > 0 ? Math.min(n, p.max) : undefined); };
  return <><div className="picks">
    {[1, 2, 3, 4, 5].map(n => <Chip key={n} on={!more && p.value === n} pick={() => { setMore(false); setOver(false); p.set(!more && p.value === n ? undefined : n); }}>{n}</Chip>)}
    {more ? <label className="chip in num"><input {...done} autoFocus={!p.value} inputMode="numeric" maxLength={2} aria-label={p.label} defaultValue={p.value} onChange={e => type(e.target.value)} onBlur={e => { e.target.value = String(p.value ?? ''); }} />{p.unit}</label>
      : <button type="button" className="chip add" aria-label={`更多${p.unit}`} onClick={() => { setMore(true); p.set(undefined); }}>更多</button>}
  </div>{over && <p className="hint" role="status">最多 {p.max} {p.unit}</p>}</>;
}
type Part<T extends Brief> = { b: T; set(b: T): void };
/** 幾個人、跟誰。一個人去就不用問跟誰；只點了另一半，人數就是兩個 */
export function Folk<T extends Brief>({ b, set }: Part<T>) {
  const who = b.who?.filter(w => w !== '自己') ?? [], pal = (w: string) => { const x = who.includes(w) ? who.filter(k => k !== w) : WHO.filter(k => k === w || who.includes(k)); set({ ...b, who: x.length ? x : undefined, people: b.people ?? (w === '另一半' && x.length === 1 ? 2 : undefined) }); };
  return <><Q label="幾個人"><Count label="幾個人" unit="人" max={99} value={b.people} set={n => set({ ...b, people: n, who: n === 1 ? ['自己'] : who.length ? who : undefined })} /></Q>
    {b.people !== 1 && <Q label="跟誰去"><div className="picks">{WHO.slice(1).map(w => <Chip key={w} on={who.includes(w)} pick={() => pal(w)}>{w}</Chip>)}</div></Q>}</>;
}
export const Pace = <T extends Brief>({ b, set }: Part<T>) => <Q label="步調"><div className="tri">{Object.entries(PACE).map(([k, [s]]) => <button key={k} type="button" aria-pressed={b.pace === k} onClick={() => set({ ...b, pace: b.pace === k ? undefined : k })}><span>{k}</span><small>{s}</small></button>)}</div></Q>;

function Where({ b: h, set }: Part<Heard>) {
  const [any, setAny] = useState(false);
  return <Q label="想去哪"><div className="picks"><input {...done} className="wide" aria-label="想去哪" placeholder="城市、國家都可以" maxLength={24} value={h.where ?? ''} onChange={e => { setAny(false); set({ ...h, where: e.target.value || undefined }); }} /><Chip on={any && !h.where} pick={() => { setAny(!any || !!h.where); set({ ...h, where: undefined }); }}>你推薦</Chip></div></Q>;
}
function When({ b: h, set }: Part<Heard>) {
  const today = todayISO(), [later, setLater] = useState(false), fast = quick(h, today), far = !!h.when && !/週末$/.test(h.when), mine = !!h.start && !fast.some(q => q.start === h.start);
  const pick = (x: Pick<Heard, 'start' | 'when'>, undecided = false) => { setLater(undecided); set({ ...h, start: undefined, ...(!far && { when: undefined }), ...x }); };
  return <Q label={far && !h.when!.includes('或') ? `${h.when}哪天出發` : '哪天出發'}><div className="picks">
    <label className="chip date" data-on={mine || undefined}><Icon n="cal" />{mine ? short(h.start!) : '挑日期'}<input type="date" aria-label="出發日" min={today} value={h.start ?? ''} onChange={e => { if (!e.target.value || validISO(e.target.value)) pick({ start: e.target.value || undefined }); }} /></label>
    {fast.map(q => <Chip key={q.label} on={q.start ? h.start === q.start : h.when === q.when} pick={() => pick(q.start ? { start: h.start === q.start ? undefined : q.start } : { when: h.when === q.when ? undefined : q.when })}>{q.label}</Chip>)}
    <Chip on={later && !h.start} pick={() => pick({}, !later || !!h.start)}>還沒決定</Chip>
  </div>{!h.start && (later || (h.when && !far)) && <p className="hint">先抓 {short(propose(h, today))}，之後隨時能改</p>}</Q>;
}
/** 不問也排得出來的，要講的人自己打開 */
function More({ b: h, set }: Part<Heard>) {
  const flip = (k: 'ride' | 'budget', x: string) => set({ ...h, [k]: h[k] === x ? undefined : x }), like = (x: string) => { const a = h.like?.includes(x) ? h.like.filter(y => y !== x) : [...(h.like ?? []), x]; set({ ...h, like: a.length ? a : undefined }); };
  return <>
    <Q label="從哪裡出發"><input {...done} aria-label="從哪裡出發" placeholder="例如：台北" maxLength={24} value={h.from ?? ''} onChange={e => set({ ...h, from: e.target.value || undefined })} /></Q>
    <Q label="在當地怎麼移動"><div className="picks">{RIDE.map(x => <Chip key={x} on={h.ride === x} pick={() => flip('ride', x)}>{x}</Chip>)}</div></Q>
    <Q label="預算"><div className="picks">{[...BUDGET, ...(h.budget && !BUDGET.includes(h.budget) ? [h.budget] : [])].map(x => <Chip key={x} on={h.budget === x} pick={() => flip('budget', x)}>{x}</Chip>)}</div></Q>
    <Q label="想多排一點"><div className="picks">{LIKE.map(x => <Chip key={x} on={!!h.like?.includes(x)} pick={() => like(x)}>{x}</Chip>)}</div></Q>
    <Q label="要注意的"><input {...done} aria-label="要注意的" placeholder="例如：吃素、膝蓋不好" maxLength={60} defaultValue={h.care?.join('、') ?? ''} onChange={e => { const a = e.target.value.split(/[、，,]/).map(x => x.trim()).filter(Boolean); set({ ...h, care: a.length ? a : undefined }); }} /></Q>
  </>;
}

const OF: Record<Ask, (keyof Heard)[]> = { where: ['where'], when: ['start', 'when'], days: ['days'], who: ['people', 'who'], pace: ['pace'] };
/** qs 是要問的那幾題；h 是聽到的加上他點的 */
export function AskCard({ qs, h, set, onGo }: { qs: Ask[]; h: Heard; set(h: Heard): void; onGo(): void }) {
  const [all, setAll] = useState(false), [more, setMore] = useState(false), has = (q: Ask) => all || qs.includes(q), at = { b: h, set };
  // 已經聽到、這次不問的，列出來讓他看有沒有聽錯
  const known = gist(Object.fromEntries(Object.entries(h).filter(([k]) => !qs.some(q => (OF[q] as string[]).includes(k)))) as Heard);
  return <div className="quiz form" role="group" aria-label="排之前先問">
    {!all && known.length > 0 && <div className="known"><span>{known.join('・')}</span><button type="button" className="link" onClick={() => { setAll(true); setMore(true); }}>改</button></div>}
    {has('where') && <Where {...at} />}
    {has('when') && <When {...at} />}
    {has('days') && <Q label="幾天"><Count label="幾天" unit="天" max={40} value={h.days} set={days => set({ ...h, days })} /></Q>}
    {has('who') && <Folk {...at} />}
    {has('pace') && <Pace {...at} />}
    {more ? <More {...at} /> : <button type="button" className="link" onClick={() => setMore(true)}><Icon n="plus" />交通、預算、想玩的</button>}
    <div className="foot"><button type="button" className="btn main" onClick={onGo}>開始排</button>{lack(h).length > 0 && <p className="hint">沒選的 AI 幫你決定</p>}</div>
  </div>;
}

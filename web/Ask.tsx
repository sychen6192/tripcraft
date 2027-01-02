// 排之前先問的那張卡。問哪幾題由 shared/ask.ts 決定，講過的不再問；不選也能直接排。
// 長得跟表單一樣是一組清單：一題一列，選單、日期用系統自己的。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { dated, gist, lack, propose, quick, short, type Ask, type Heard } from '../shared/ask.ts';
import { BUDGET, LIKE, PACE, RIDE, WHO, type Brief } from '../shared/brief.ts';
import { todayISO, validISO } from '../shared/trip.ts';
import { Half, Icon, Pick, PickWhen } from './ui.tsx';

/** 按 Enter 是打完了，把鍵盤收起來，不是要送出 */
const done = { enterKeyHint: 'done', autoComplete: 'off', onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); } } } as const;
const Chip = (p: { on: boolean; pick(): void; children: ReactNode }) => <button type="button" aria-pressed={p.on} onClick={p.pick}>{p.children}</button>;
/** 打字的一列。live 是每個字都交出去（還沒送的表單）；行程上的等他打完、離開這一格、把面板關掉才交，不然每個字都會存一次、送到別台 */
function Line(p: { label: string; hint: string; max: number; value?: string; live: boolean; set(x: string): void }) {
  const now = useRef(p.value ?? ''), was = useRef(now.current), put = useRef(p.set); put.current = p.set; const give = () => { if (now.current !== was.current) { was.current = now.current; put.current(now.current); } };
  useEffect(() => give, []); return <label className="fr"><span>{p.label}</span><input {...done} placeholder={p.hint} maxLength={p.max} defaultValue={now.current} onChange={e => { now.current = e.target.value; if (p.live) give(); }} onBlur={give} /></label>;
}
/** 用頓號、逗號隔開的幾樣 */
const some = (s: string) => { const a = s.split(/[、，,]/).map(x => x.trim()).filter(Boolean); return a.length ? a : undefined; };
/** 好幾個都能選的，全部攤開來 */
const Many = (p: { label: string; children: ReactNode }) => <div className="fr" role="group" aria-label={p.label}><span>{p.label}</span><div className="chips">{p.children}</div></div>;
/** 選一個。none 是還沒選的時候寫什麼 */
function One<T extends string | number>(p: { label: string; none: string; list: T[]; name?(x: T): string; value?: T; set(x?: T): void }) {
  const name = p.name ?? String; return <Pick label={p.label} text={p.value === undefined ? p.none : name(p.value)} value={p.value ?? ''} onChange={e => p.set(p.list.find(x => String(x) === e.target.value))}><option value="">{p.none}</option>{p.list.map(x => <option key={x} value={x}>{name(x)}</option>)}</Pick>;
}
/** 1 到 n；聽到的比 n 多就接在後面 */
const upTo = (n: number, now = 0) => [...Array.from({ length: n }, (_, i) => i + 1), ...(now > n ? [now] : [])];

type Part<T extends Brief> = { b: T; set(b: T): void };
/** 幾個人、跟誰。一個人去就不用問跟誰；只點了另一半，人數就是兩個 */
export function Folk<T extends Brief>({ b, set }: Part<T>) {
  const who = b.who?.filter(w => w !== '自己') ?? [], pal = (w: string) => { const x = who.includes(w) ? who.filter(k => k !== w) : WHO.filter(k => k === w || who.includes(k)); set({ ...b, who: x.length ? x : undefined, people: b.people ?? (w === '另一半' && x.length === 1 ? 2 : undefined) }); };
  return <><One label="幾個人" none="還沒決定" list={upTo(30, b.people)} name={n => `${n} 人`} value={b.people} set={n => set({ ...b, people: n, who: n === 1 ? ['自己'] : who.length ? who : undefined })} />
    {b.people !== 1 && <Many label="跟誰去">{WHO.slice(1).map(w => <Chip key={w} on={who.includes(w)} pick={() => pal(w)}>{w}</Chip>)}</Many>}</>;
}
/** 選了才講一天大概幾站 */
export const Pace = <T extends Brief>({ b, set }: Part<T>) => <div className="fr" role="group" aria-label="步調"><span>步調{b.pace && <small>{PACE[b.pace][0]}</small>}</span><Half at={Object.keys(PACE).indexOf(b.pace ?? '')}>{Object.keys(PACE).map(k => <button key={k} type="button" aria-pressed={b.pace === k} onClick={() => set({ ...b, pace: b.pace === k ? undefined : k })}>{k}</button>)}</Half></div>;

function When({ b: h, set }: Part<Heard>) {
  const today = todayISO(), fast = quick(h, today), far = !!h.when && !/週末$/.test(h.when), label = far && !h.when!.includes('或') ? `${h.when}哪天出發` : '哪天出發';
  const pick = (x: { start?: string; when?: string }) => set({ ...h, start: undefined, ...(!far && { when: undefined }), ...x });
  return <div role="group" aria-label={label}>
    <PickWhen label={label} text={h.start ? dated(h.start, today) : '挑日期'} min={today} value={h.start ?? ''} onChange={e => { if (!e.target.value || validISO(e.target.value)) pick({ start: e.target.value || undefined }); }} />
    {fast.length > 0 && <div className="fr"><div className="chips">{fast.map(q => <Chip key={q.label} on={q.start ? h.start === q.start : h.when === q.when} pick={() => pick(q.start ? { start: h.start === q.start ? undefined : q.start } : { when: h.when === q.when ? undefined : q.when })}>{q.label}</Chip>)}</div></div>}
    {!h.start && <p className="hint">沒選就先抓 {short(propose(h, today))}，之後隨時能改</p>}
  </div>;
}
/** 不問也排得出來的，要講的人自己打開。live 見 Line */
function More<T extends Brief>({ b: h, set, live }: Part<T> & { live: boolean }) {
  const like = (x: string) => { const a = h.like?.includes(x) ? h.like.filter(y => y !== x) : [...(h.like ?? []), x]; set({ ...h, like: a.length ? a : undefined }); }, own = h.budget && !BUDGET.includes(h.budget) ? [h.budget] : [], ride = h.ride && !RIDE.includes(h.ride) ? [h.ride] : [];
  return <>
    <Line label="從哪裡出發" hint="例如：台北" max={24} value={h.from} live={live} set={x => set({ ...h, from: x.trim() || undefined })} />
    <One label="當地交通" none="都可以" list={[...RIDE, ...ride]} value={h.ride} set={ride => set({ ...h, ride })} />
    <One label="預算" none="都可以" list={[...BUDGET, ...own]} value={h.budget} set={budget => set({ ...h, budget })} />
    <Many label="想多排一點">{LIKE.map(x => <Chip key={x} on={!!h.like?.includes(x)} pick={() => like(x)}>{x}</Chip>)}</Many>
    <Line label="一定要有的" hint="例如：林百貨、牛肉湯" max={60} value={h.must?.join('、')} live={live} set={x => set({ ...h, must: some(x) })} />
    <Line label="要注意的" hint="例如：吃素、膝蓋不好" max={60} value={h.care?.join('、')} live={live} set={x => set({ ...h, care: some(x) })} />
  </>;
}
const MORE = (p: { onClick(): void }) => <button type="button" className="open do" onClick={p.onClick}><span className="t">交通、預算、想玩的</span><Icon n="more" /></button>;
/** 排好之後改條件。聽到過的直接攤開，聽錯了才看得到 */
export function Conditions({ b, set }: Part<Brief>) { const [more, setMore] = useState(() => !!(b.from || b.ride || b.budget || b.like || b.must || b.care)); return <><Folk b={b} set={set} /><Pace b={b} set={set} />{more ? <More b={b} set={set} live={false} /> : <MORE onClick={() => setMore(true)} />}</>; }

const OF: Record<Ask, (keyof Heard)[]> = { where: ['where'], when: ['start', 'when'], days: ['days'], who: ['people', 'who'], pace: ['pace'] };
/** qs 是要問的那幾題；h 是聽到的加上他點的 */
export function AskCard({ qs, h, set, onGo }: { qs: Ask[]; h: Heard; set(h: Heard): void; onGo(): void }) {
  const [all, setAll] = useState(false), [more, setMore] = useState(false), has = (q: Ask) => all || qs.includes(q), at = { b: h, set };
  // 已經聽到、這次不問的，列出來讓他看有沒有聽錯
  const known = gist(Object.fromEntries(Object.entries(h).filter(([k]) => !qs.some(q => (OF[q] as string[]).includes(k)))) as Heard);
  return <div className="quiz" role="group" aria-label="排之前先問">
    <div className="rows">
      {!all && known.length > 0 && <button type="button" className="open known" onClick={() => { setAll(true); setMore(true); }}><span className="t">{known.join('・')}</span><span className="hot">改</span></button>}
      {has('where') && <label className="fr"><span>想去哪</span><input {...done} placeholder="城市、國家都可以" maxLength={24} value={h.where ?? ''} onChange={e => set({ ...h, where: e.target.value || undefined })} /></label>}
      {has('when') && <When {...at} />}
      {has('days') && <One label="幾天" none="還沒決定" list={upTo(40, h.days)} name={n => `${n} 天`} value={h.days} set={days => set({ ...h, days })} />}
      {has('who') && <Folk {...at} />}
      {has('pace') && <Pace {...at} />}
      {more ? <More {...at} live /> : <MORE onClick={() => setMore(true)} />}
    </div>
    <div className="foot"><button type="button" className="btn main" onClick={onGo}>開始排</button>{lack(h).length > 0 && <p className="hint">沒選的 AI 幫你決定</p>}</div>
  </div>;
}

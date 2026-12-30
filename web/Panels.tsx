// 從按鈕打開的面板：檢查結果、分享和下載、日期人數步調和顏色。放在分頁外面，在對話、記帳時也打得開。
import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { facts, type Brief } from '../shared/brief.ts';
import { engine } from '../shared/engine.ts';
import { dated } from '../shared/ask.ts';
import { check, lacking, plain, todayISO, validISO, type Op, type Trip } from '../shared/trip.ts';
import { Folk, Pace } from './Ask.tsx';
import { Before } from './Before.tsx';
import { fileName, tripPage } from './export.ts';
import { saveFile } from './platform.ts';
import { Share } from './Share.tsx';
import { Sheet } from './Sheet.tsx';
import { useStore } from './store.ts';
import { Dot, Icon, PickWhen, type Say } from './ui.tsx';

export type Pop = '' | 'check' | 'out' | 'look' | 'past';
/** 檢查的結果，分成四種講：互相矛盾的、還缺的、查不到的、可以再看一下的 */
export function verdict(t: Trip | null) {
  const c = check(t), say = (missing: boolean) => [...new Set(c.errors.filter(e => lacking(e) === missing).map(plain))];
  return { clash: say(false), lack: say(true), doubt: t?.doubt ?? [], hints: c.warnings.map(plain) };
}
/** 每種顏色叫什麼、在畫面上是哪個色（跟 shared/look.css 的主色同一組） */
const COLORS: Record<string, [string, string]> = { ocean: ['藍', 'light-dark(#0062eb,#409cff)'], forest: ['綠', 'light-dark(#1d7a34,#30db5b)'], sunset: ['橘', 'light-dark(#b84a00,#ffb340)'], blossom: ['粉', 'light-dark(#d30f45,#ff6482)'], night: ['靛', 'light-dark(#5856d6,#a5a3ff)'], tea: ['棕', 'light-dark(#7f6545,#c2a27c)'] };

export function Panels(p: { pop: Pop; set(x: Pop): void; id: string; trip: Trip; busy: boolean; example: boolean; canSave: boolean; onLogin(why: string): void; onEdit(op: Op): void; onAsk(s: string): void; onBack(t: Trip): void; toast: Say }) {
  const { trip, pop } = p, saved = useStore().list.find(r => r.id === p.id)?.rev, shut = () => p.set('');
  const save = async (f: string, d: string) => { const m = await saveFile(f, d); if (m) p.toast(m); };

  if (pop === 'check') {
    const { clash, lack, doubt, hints } = verdict(trip), all = [...clash, ...lack, ...doubt.map(x => `「${x}」查不到`), ...hints];
    return <Sheet title={clash.length ? `${clash.length} 處衝突` : lack.length ? `${lack.length} 處要補` : doubt.length ? `${doubt.length} 處查不到` : '沒有衝突'} onClose={shut} corner>
      {([['互相矛盾', clash, 'clash'], ['還沒補齊', lack, 'lack'], ['查不到，去之前先確認', doubt, 'lack'], ['可以再看一下', hints, '']] as const).map(([h, list, k]) => list.length > 0 && <Fragment key={h}><h3>{h}</h3><ul className="rows says">{list.map((s, i) => <li key={i}>{k ? <Dot n={k} /> : <Icon n="info" />}<span>{s}</span></li>)}</ul></Fragment>)}
      {all.length ? <button type="button" className="btn main" disabled={p.busy} onClick={() => { shut(); p.onAsk((clash.length ? '幫我把這些衝突修好：\n' : lack.length ? '幫我把這些補好：\n' : doubt.length ? '幫我把查不到的換成查得到的，其他看看要不要調整：\n' : '幫我看看這些要不要調整：\n') + all.map(s => '- ' + s).join('\n')); }}>{clash.length ? '請 AI 修' : lack.length ? '請 AI 補' : doubt.length ? '請 AI 換掉' : '請 AI 看看'}</button>
        : <p className="lead mid">公休、營業時間、交通時間都對過了</p>}
    </Sheet>;
  }
  if (pop === 'out') return <Sheet title={__ARTIFACT__ ? '匯出' : '分享'} onClose={shut} corner>
    {!__ARTIFACT__ && !p.example && <Share id={p.id} title={trip.title || '旅遊行程'} saved={!!saved} secret={!!trip.transport?.booked?.some((x: { code?: string }) => x.code)} onLogin={p.onLogin} />}
    {p.canSave ? <ul className="rows files">
      <li><button type="button" className="open" onClick={() => void save(fileName(trip) + '.html', tripPage(trip))}><Icon n="down" /><span className="t">下載網頁檔</span></button></li>
      <li><button type="button" className="open" onClick={() => { const s = engine.buildICS(trip); if (s) void save(fileName(trip) + '.ics', s); else p.toast('行程裡還沒有時間'); }}><Icon n="cal" /><span className="t">下載行事曆</span></button></li>
    </ul> : <p className="lead">這裡不能下載檔案</p>}
  </Sheet>;
  if (pop === 'look') return <Look {...p} />;
  if (!__ARTIFACT__ && pop === 'past') return <Sheet title="之前的樣子" onClose={shut} corner><Before id={p.id} busy={p.busy} onBack={p.onBack} /></Sheet>;
  return null;
}

/** 改了日期，後面的天跟著挪就好；人數和步調變了要重新排，所以多給一顆按鈕 */
function Look(p: Parameters<typeof Panels>[0]) {
  const rec = useStore().list.find(r => r.id === p.id), { trip } = p, theme = trip.theme || engine.pickTheme(trip.title), now: Brief = trip.brief ?? {}, key = ({ people, who, pace }: Brief) => JSON.stringify([people, who, pace]), [was] = useState(() => key(now)), said = facts({ people: now.people, who: now.who, pace: now.pace }), set = (value: Brief) => p.onEdit({ set: 'brief', value });
  // 電腦上一個字一個字打的時候，年份會先經過 0002、0202。打的等他停下來、離開這一格才存，用選的馬上存
  const [day, setDay] = useState(trip.startDate ?? ''), typing = useRef(false), timer = useRef(0), keep = (v: string) => { clearTimeout(timer.current); if (validISO(v) && v >= '2000') { if (v !== trip.startDate) p.onEdit({ set: 'startDate', value: v }); } else setDay(trip.startDate ?? ''); };
  useEffect(() => { setDay(trip.startDate ?? ''); }, [trip.startDate]);
  return <Sheet title="日期、人數、步調" onClose={() => p.set('')} corner><div className="form">
    <fieldset disabled={p.busy}><div className="rows"><PickWhen label="出發日" text={trip.startDate ? dated(trip.startDate, todayISO()) : '挑日期'} value={day} onKeyDown={() => { typing.current = true; }} onChange={e => { const v = e.target.value; setDay(v); clearTimeout(timer.current); if (typing.current) timer.current = window.setTimeout(keep, 1200, v); else keep(v); }} onBlur={() => { keep(day); typing.current = false; }} />
      <Folk b={now} set={set} /><Pace b={now} set={set} /></div>
      {said.length > 0 && key(now) !== was && <button type="button" className="btn main" onClick={() => { p.set(''); p.onAsk(`改成${said.join('，')}，整趟照這樣調一下`); }}>請 AI 照這樣調</button>}</fieldset>
    <div><h3>行程頁的顏色</h3><div className="dots" role="group" aria-label="行程頁的顏色">{Object.entries(COLORS).map(([k, [n, c]]) => <button key={k} type="button" aria-label={n} aria-pressed={k === theme} disabled={p.busy} style={{ '--k': c } as CSSProperties} onClick={() => p.onEdit({ set: 'theme', value: k })} />)}</div></div>
    {!__ARTIFACT__ && !p.example && !!rec?.rev && rec.role !== 'edit' && <ul className="rows"><li><button type="button" className="open" onClick={() => p.set('past')}><span className="t">換回之前的樣子</span><Icon n="next" /></button></li></ul>}
  </div></Sheet>;
}

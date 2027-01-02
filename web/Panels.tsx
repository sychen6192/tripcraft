// 從按鈕打開的面板：檢查結果（Check.tsx）、分享和下載、日期人數步調和顏色。放在分頁外面，在對話、記帳時也打得開。
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Brief } from '../shared/brief.ts';
import { engine } from '../shared/engine.ts';
import { dated, retune } from '../shared/ask.ts';
import { order } from '../shared/met.ts';
import { todayISO, validISO, type Op, type Trip } from '../shared/trip.ts';
import { behind } from '../shared/when.ts';
import { Conditions } from './Ask.tsx';
import { Before } from './Before.tsx';
import { Check, verdict } from './Check.tsx';
import { fileName, tripPage } from './export.ts';
import { saveFile } from './platform.ts';
import { Share } from './Share.tsx';
import { Sheet } from './Sheet.tsx';
import { useStore } from './store.ts';
import { Dot, Icon, PickWhen, type Say } from './ui.tsx';

export type Pop = '' | 'check' | 'out' | 'look' | 'past';
/** 每種顏色叫什麼、在畫面上是哪個色（跟 shared/look.css 的主色同一組） */
const COLORS: Record<string, [string, string]> = { ocean: ['藍', 'light-dark(#0062eb,#409cff)'], forest: ['綠', 'light-dark(#1d7a34,#30db5b)'], sunset: ['橘', 'light-dark(#b84a00,#ffb340)'], blossom: ['粉', 'light-dark(#d30f45,#ff6482)'], night: ['靛', 'light-dark(#5856d6,#a5a3ff)'], tea: ['棕', 'light-dark(#7f6545,#c2a27c)'] };

export function Panels(p: Omit<Parameters<typeof Check>[0], 'onClose' | 'onTerms'> & { pop: Pop; set(x: Pop): void; id: string; canSave: boolean; onLogin(why: string): void; onEdit(op: Op): void; onBack(t: Trip): void; toast: Say }) {
  const { trip, pop } = p, saved = useStore().list.find(r => r.id === p.id)?.rev, shut = () => p.set('');
  const save = async (f: string, d: string) => { const m = await saveFile(f, d); if (m) p.toast(m); };

  if (pop === 'check') return <Check {...p} onTerms={() => p.set('look')} onClose={shut} />;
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

/** 改了日期，後面的天和待辦會跟著挪，程式看不出該怎麼換的幾句要請 AI 改；條件變了要重新排。按哪一顆都一起講。
 *  改完怎麼了就寫在日期下面，不跳提示：提示三秒就走，手機上還會蓋住下面的按鈕 */
function Look(p: Parameters<typeof Panels>[0]) {
  const rec = useStore().list.find(r => r.id === p.id), { trip } = p, theme = trip.theme || engine.pickTheme(trip.title), now: Brief = trip.brief ?? {}, [was] = useState(now), [from] = useState(trip.startDate), moved = trip.startDate !== from, v = verdict(trip, p.example), clash = moved ? v.clash.length : 0, look = [clash && `${clash} 處衝突`, v.rebook.length && `${v.rebook.length} 筆要改期`].filter(Boolean).join('，'), line = retune(was, now), old = behind(trip), ask = () => { p.set(''); p.onAsk([line, order('late', old)].filter(Boolean).join('\n')); }, set = (value: Brief) => p.onEdit({ set: 'brief', value });
  // 電腦上一個字一個字打的時候，年份會先經過 0002、0202。打的等他停下來、離開這一格才存，用選的馬上存
  const [day, setDay] = useState(trip.startDate ?? ''), typing = useRef(false), timer = useRef(0), keep = (v: string) => { clearTimeout(timer.current); if (validISO(v) && v >= '2000') { if (v !== trip.startDate) p.onEdit({ set: 'startDate', value: v }); } else setDay(trip.startDate ?? ''); };
  useEffect(() => { setDay(trip.startDate ?? ''); }, [trip.startDate]);
  return <Sheet title="日期和條件" onClose={() => p.set('')} corner><div className="form">
    <fieldset disabled={p.busy}><div className="rows"><PickWhen label="出發日" text={trip.startDate ? dated(trip.startDate, todayISO()) : '挑日期'} value={day} onKeyDown={() => { typing.current = true; }} onChange={e => { const v = e.target.value; setDay(v); clearTimeout(timer.current); if (typing.current) timer.current = window.setTimeout(keep, 1200, v); else keep(v); }} onBlur={() => { keep(day); typing.current = false; }} />
      {look && <button type="button" className="open" onClick={() => p.set('check')}><Dot n={clash ? 'clash' : 'lack'} /><span className="t">{look}</span><Icon n="next" /></button>}
      {old.length > 0 && <button type="button" className="open do" onClick={ask}><Icon n="chat" /><span className="t">請 AI 把 {old.length} 句舊日期改掉</span></button>}
      <Conditions b={now} set={set} /></div><p className="sr" role="status">{moved && ['出發日改好了', look, old.length && `${old.length} 句舊日期`].filter(Boolean).join('，')}</p>
      {line && <button type="button" className="btn main" onClick={ask}>請 AI 照這樣調</button>}</fieldset>
    <div><h3>行程頁的顏色</h3><div className="dots" role="group" aria-label="行程頁的顏色">{Object.entries(COLORS).map(([k, [n, c]]) => <button key={k} type="button" aria-label={n} aria-pressed={k === theme} disabled={p.busy} style={{ '--k': c } as CSSProperties} onClick={() => p.onEdit({ set: 'theme', value: k })} />)}</div></div>
    {!__ARTIFACT__ && !p.example && !!rec?.rev && rec.role !== 'edit' && <ul className="rows"><li><button type="button" className="open" onClick={() => p.set('past')}><span className="t">換回之前的樣子</span><Icon n="next" /></button></li></ul>}
  </div></Sheet>;
}

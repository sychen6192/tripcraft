import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { engine } from '../shared/engine.ts';
import { check, lacking, plain, validISO, type Op, type Trip } from '../shared/trip.ts';
import { fileName, tripArtifact, tripPage } from './export.ts';
import { saveFile } from './platform.ts';
import { Share } from './Share.tsx';
import { useStore } from './store.ts';
import { TripView, type Section } from './trip-view.ts';
import { Icon } from './ui.tsx';

const THEMES: Record<string, [string, string, string]> = { tea: ['米棕', '#F5EFE6', '#85521F'], ocean: ['海藍', '#EEF6F9', '#0B6A87'], forest: ['墨綠', '#14211C', '#6CCB9B'], sunset: ['夕陽橘', '#FFF5EC', '#B8400F'], night: ['深色夜景', '#131722', '#82B4FF'], blossom: ['櫻粉', '#FBF2F5', '#AE3560'] };
const PROMPT = '把附件這個 HTML 檔原封不動發布成 artifact，並宣告 downloads 能力（行事曆按鈕要用）。';

export type Focus = { sel: string; i: number; at: number };
export function TripPane(p: { id: string; trip: Trip | null; visible: boolean; focus: Focus | null; busy: boolean; expect: number; example: boolean; canSave: boolean; onPick(s: string): void; onHand(day: number): void; onLogin(why: string): void; onEdit(op: Op): void; onAsk(s: string): void; toast(s: string): void }) {
  const { trip } = p, host = useRef<HTMLDivElement>(null), view = useRef<TripView>(null), [pop, setPop] = useState<'' | 'check' | 'out' | 'artifact'>(''), [sections, setSections] = useState<Section[]>([]);
  const latest = useRef(p); latest.current = p;
  const c = useMemo(() => check(trip), [trip]), [clash, lack] = useMemo(() => { const say = (missing: boolean) => [...new Set(c.errors.filter(e => lacking(e) === missing).map(plain))]; return [say(false), say(true)]; }, [c]), hints = c.warnings.map(plain), saved = useStore().list.find(r => r.id === p.id)?.rev;
  const ics = () => { const t = latest.current.trip, s = t && engine.buildICS(t); if (s) void save(fileName(t) + '.ics', s); else p.toast('行程裡還沒有時間可以匯出'); };
  // 用 http 連內網 IP 時瀏覽器不給剪貼簿，這裡會直接丟錯
  const copy = async () => { try { await navigator.clipboard.writeText(PROMPT); p.toast('複製好了'); } catch { p.toast('這個連線不能自動複製，請手動選取下面那句'); } };
  const save = async (f: string, d: string) => { const m = await saveFile(f, d); if (m) p.toast(m); };
  useEffect(() => { view.current = new TripView(host.current!); }, []);
  useEffect(() => {
    if (!trip) view.current!.clear(); else view.current!.render(trip, { id: p.id, busy: p.busy, expect: p.expect, example: p.example, onPick: s => latest.current.onPick(s), onHand: d => latest.current.onHand(d), onIcs: p.canSave ? ics : null });
    setSections(trip?.days.length ? view.current!.sections() : []);
  }, [trip, p.busy, p.expect, p.example, p.id, p.canSave]);
  // 要排在上面那個 render 後面；分頁還藏著就先不動，等切過來再捲
  const seen = useRef(0);
  useEffect(() => { if (p.focus && p.visible && p.focus.at !== seen.current) { seen.current = p.focus.at; view.current!.flash(p.focus.sel, p.focus.i); } }, [p.focus, p.visible, trip]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && setPop(''); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  const has = !!trip?.days.length, theme = trip && (trip.theme || engine.pickTheme(trip.title));
  const toggle = (k: typeof pop) => setPop(x => (x === k ? '' : k));

  return <section className="trip" aria-label="行程">
    <div className="bar">
      <nav className="jump" aria-label="跳到">{sections.map(s => <button key={s.sel} type="button" onClick={() => { setPop(''); view.current?.go(s.sel); }}>{s.label}</button>)}</nav>
      {has && !p.busy && <button type="button" className={'act ' + (clash.length ? 'err' : lack.length ? '' : 'ok')} aria-expanded={pop === 'check'} onClick={() => toggle('check')}><Icon n={clash.length + lack.length ? 'warn' : 'check'} /><span className="t">{clash.length ? `${clash.length} 處衝突` : lack.length ? `${lack.length} 處要補` : '檢核通過'}</span></button>}
      {has && <button type="button" className="act main" aria-expanded={pop === 'out' || pop === 'artifact'} onClick={() => toggle('out')}>{__ARTIFACT__ ? <><Icon n="down" />匯出</> : <><Icon n="share" />分享</>}</button>}
    </div>
    {has && pop === 'check' && <div className="pop">
      {([['互相衝突，要修', clash], ['還沒補齊', lack], ['可以再看一下', hints]] as const).map(([h, list]) => list.length > 0 && <Fragment key={h}><h3>{h}</h3><ul>{list.map((s, i) => <li key={i}>{s}</li>)}</ul></Fragment>)}
      {clash.length + lack.length + hints.length ? <button type="button" className="btn red" onClick={() => { setPop(''); p.onAsk((clash.length ? '幫我把檢核抓到的問題修好：\n' : '幫我把這些補好：\n') + [...clash, ...lack, ...hints].map(s => '- ' + s).join('\n')); }}>請 AI {clash.length ? '修' : '補'}</button>
        : <p style={{ margin: 0 }}>公休日、營業時間、時間順序和交通時間都對過了，沒有互相矛盾。店家的實際營業狀況仍以官方公告為準。</p>}
    </div>}
    {has && pop === 'out' && <div className="pop">
      {!__ARTIFACT__ && !p.example && <Share id={p.id} title={trip!.title || '旅遊行程'} saved={!!saved} onLogin={p.onLogin} toast={p.toast} />}
      {p.canSave ? <><h3>帶著走</h3>
        <button type="button" className={__ARTIFACT__ ? 'btn red' : 'btn'} onClick={() => void save(fileName(trip!) + '.html', tripPage(trip!))}><Icon n="down" />下載行程網頁檔</button>
        <button type="button" className="btn" onClick={ics}><Icon n="cal" />下載行事曆 .ics</button>
        <button type="button" className="btn" onClick={() => setPop('artifact')}><Icon n="link" />發布成 artifact</button>
        <p>網頁檔有可以拖拉的地圖，文字離線也看得到；之後匯入回來就能接著改。</p></> : <p style={{ margin: 0 }}>你目前的檢視方式不能下載檔案，請擁有這個頁面的人匯出後傳給你。</p>}
      <h3>出發日</h3><input type="date" aria-label="出發日" disabled={p.busy} value={trip!.startDate ?? ''} onChange={e => { if (validISO(e.target.value)) p.onEdit({ set: 'startDate', value: e.target.value }); }} />
      <h3>配色</h3><div className="sw">{Object.entries(THEMES).map(([k, [n, a, b]]) => <button key={k} type="button" title={n} aria-label={n} aria-pressed={k === theme} disabled={p.busy} style={{ background: a, ['--k' as string]: b }} onClick={() => p.onEdit({ set: 'theme', value: k })} />)}</div>
    </div>}
    {has && pop === 'artifact' && <div className="pop"><h3>發布成 artifact</h3>
      <ol className="steps">
        <li>先下載這份行程的 artifact 版。<button type="button" className="btn red" onClick={() => void save(fileName(trip!) + '-artifact.html', tripArtifact(trip!))}><Icon n="down" />下載 artifact 版</button></li>
        <li>把檔案丟給 Claude，貼上這句話。<button type="button" className="btn" onClick={() => void copy()}>複製這句話</button><p>{PROMPT}</p></li>
        <li>Claude 會給你一個連結，在那裡設定要分享給誰。</li>
      </ol></div>}
    <div className="scroll-y" onPointerDown={() => setPop('')}><div ref={host} /></div>
  </section>;
}

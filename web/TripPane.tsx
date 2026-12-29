import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { engine } from '../shared/engine.ts';
import type { Trip } from '../shared/trip.ts';
import { fileName } from './export.ts';
import { verdict, type Pop } from './Panels.tsx';
import { saveFile } from './platform.ts';
import { TripView, type Section } from './trip-view.ts';
import { calm, Empty, Icon, type Say } from './ui.tsx';

export type Focus = { sel: string; i: number; at: number };
export function TripPane(p: { id: string; trip: Trip | null; visible: boolean; focus: Focus | null; busy: boolean; expect: number; example: boolean; canSave: boolean; /** 「自己排」的面板蓋在上面 */ under: boolean; /** 剛打開既有的行程：旅途中就直接翻到今天 */ opened: boolean; onPick(s: string): void; onHand(day: number): void; /** 查不到的那個地方，他說真的有 */ onSure(name: string): void; onPop(x: Pop): void; /** 行程是空的時候，底下放「換回之前的樣子」 */ before: ReactNode; toast: Say }) {
  const { trip } = p, host = useRef<HTMLDivElement>(null), view = useRef<TripView>(null), nav = useRef<HTMLElement>(null), [sections, setSections] = useState<Section[]>([]), [at, setAt] = useState(''), /** 大標題還看得到，標題列就先不寫名稱，跟系統的大標題一樣 */ [big, setBig] = useState(true);
  const latest = useRef(p); latest.current = p;
  const { clash, lack, doubt } = useMemo(() => verdict(trip), [trip]), has = !!trip?.days.length;
  const ics = async () => { const t = latest.current.trip, s = t && engine.buildICS(t), m = s ? await saveFile(fileName(t) + '.ics', s) : '行程裡還沒有時間'; if (m) p.toast(m); };
  useEffect(() => { view.current = new TripView(host.current!); }, []);
  const drawn = useRef<unknown[]>([]), was = useRef(false);
  useEffect(() => {
    // 面板開著的時候後面先不重畫，天數多的話每按一下都會卡住。手機整頁被蓋住了，關掉再畫；關的時候等面板開始滑出去
    const now = [trip, p.busy, p.expect, p.example, p.id, p.canSave], wait = p.under ? (matchMedia('(max-width:640px)').matches ? -1 : 300) : was.current ? 30 : 0; was.current = p.under;
    if (now.every((x, i) => x === drawn.current[i]) || wait < 0) return; const go = () => { drawn.current = now; draw(); }; if (!wait) return go(); const t = setTimeout(go, wait); return () => clearTimeout(t);
  }, [trip, p.busy, p.expect, p.example, p.id, p.canSave, p.under]);
  const draw = () => {
    if (!trip || (!has && !p.busy)) view.current!.clear(); else view.current!.render(trip.title ? trip : { ...trip, title: '新行程' }, { id: p.id, busy: p.busy, expect: p.expect, example: p.example, onPick: s => latest.current.onPick(s), onHand: d => latest.current.onHand(d), onSure: s => latest.current.onSure(s), onLook: () => latest.current.onPop('look'), onIcs: p.canSave ? () => void ics() : null });
    const list = trip?.days.length ? view.current!.sections() : []; setSections(list); setAt(view.current!.at(list)); setBig(!view.current!.passed('.hero__title'));
  };
  // 藏著的時候量不到位置，切過來再對一次現在讀到哪
  useEffect(() => { if (p.visible && sections.length) { setAt(view.current!.at(sections)); setBig(!view.current!.passed('.hero__title')); } }, [p.visible]);
  // 要排在上面那個 render 後面；分頁還藏著就先不動，等切過來再捲
  const seen = useRef(0), landed = useRef(!p.opened);
  useEffect(() => { if (landed.current || !p.visible || !sections.length) return; landed.current = true; const t = sections.find(s => s.today); if (t) view.current!.go(t.sel); }, [p.visible, sections]);
  useEffect(() => { if (p.focus && p.visible && p.focus.at !== seen.current) { seen.current = p.focus.at; view.current!.flash(p.focus.sel, p.focus.i); } }, [p.focus, p.visible, trip]);
  // 讀到哪一塊，上面那排就亮哪個，並且捲到看得見的地方
  const wait = useRef(0), follow = () => { wait.current ||= requestAnimationFrame(() => { wait.current = 0; if (view.current) { setAt(view.current.at(sections)); setBig(!view.current.passed('.hero__title')); } }); };
  useEffect(() => { const n = nav.current, b = n?.querySelector<HTMLElement>('[aria-current]'); if (n && b) n.scrollTo({ left: b.offsetLeft - n.clientWidth / 2 + b.offsetWidth / 2, behavior: calm() ? 'auto' : 'smooth' }); }, [at]);

  return <section className="trip" id="p-trip" role="tabpanel" aria-label="行程" data-big={trip && big ? '' : undefined}>
    {has && <div className="bar">
      <nav className="jump" ref={nav} aria-label="跳到">{sections.map(s => <button key={s.sel} type="button" aria-current={s.sel === at ? 'true' : undefined} onClick={() => view.current?.go(s.sel)}>{s.label}{s.today && <small>今天</small>}</button>)}</nav>
      {!p.busy && <button type="button" className={'act ' + (clash.length ? 'err' : lack.length + doubt.length ? '' : 'ok')} aria-haspopup="dialog" onClick={() => p.onPop('check')}><Icon n={clash.length + lack.length + doubt.length ? 'warn' : 'check'} /><span className="t">{clash.length ? `${clash.length} 處衝突` : lack.length ? `${lack.length} 處要補` : doubt.length ? `${doubt.length} 處查不到` : '沒有衝突'}</span></button>}
    </div>}
    <div className="scroll-y" onScroll={follow}><div ref={host} />{p.busy ? !trip && <Empty icon="trip" title="正在排">排好一天就出現一天。</Empty> : !has && <><Empty icon="trip" title="還沒有行程">排好會放在這裡。</Empty>{p.before}</>}</div>
  </section>;
}

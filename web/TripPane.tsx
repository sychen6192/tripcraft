import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { engine, type Point } from '../shared/engine.ts';
import { spots } from '../shared/route.ts';
import { dodge, type Outlook } from '../shared/sky.ts';
import type { Trip } from '../shared/trip.ts';
import { fileName } from './export.ts';
import { Going } from './Going.tsx';
import { MapSheet } from './MapSheet.tsx';
import { verdict } from './Check.tsx';
import type { Pop } from './Panels.tsx';
import { saveFile } from './platform.ts';
import { useSky } from './sky.ts';
import { TripView, type Section } from './trip-view.ts';
import { center, Empty, Icon, land, type Say } from './ui.tsx';
import { useHere } from './useHere.ts';

export type Focus = { sel: string; i: number; at: number };
export function TripPane(p: { id: string; trip: Trip | null; visible: boolean; focus: Focus | null; busy: boolean; expect: number; example: boolean; canSave: boolean; /** 「自己排」的面板蓋在上面 */ under: boolean; /** 剛打開既有的行程：旅途中就直接翻到今天 */ opened: boolean; onPick(s: string): void; onHand(day: number): void; /** 查不到的那個地方，他說真的有 */ onSure(name: string): void; /** 這台主機查得到天氣 */ canSky: boolean; /** 請 AI 避開這天的雨 */ onDodge(s: string): void; /** 沒排完，可以接著排。按了接著排；不排了，就這幾天 */ rest: boolean; onRest(): void; onEnough(): void; /** at 是哪一處的營業時間（proof.ts 的 Row.at） */ onPop(x: Pop, at?: string): void; /** 行程是空的時候，底下放「換回之前的樣子」 */ before: ReactNode; toast: Say }) {
  const { trip } = p, host = useRef<HTMLDivElement>(null), view = useRef<TripView>(null), nav = useRef<HTMLElement>(null), [sections, setSections] = useState<Section[]>([]), [at, setAt] = useState(''), /** 大標題還看得到，標題列就先不寫名稱，跟系統的大標題一樣 */ [big, setBig] = useState(true), /** 讀總覽、每日行程，又看不到頁面上那張地圖的時候，右下角才放「地圖」。預算、待辦用不到，還會蓋住右邊的金額 */ [far, setFar] = useState(false), /** 夠寬，地圖就停在行程旁邊 */ [split, setSplit] = useState(false), /** 地圖面板先看哪一天、哪一站 */ [map, setMap] = useState<{ day: number; pin?: Point } | null>(null), here = useHere(p.busy ? null : trip), sky = useSky(p.id, trip, p.canSky && !p.busy && !p.example);
  const latest = useRef(p); latest.current = p; const weather = useRef(sky); weather.current = sky;
  const { clash, lack, doubt, none, differ } = useMemo(() => verdict(trip, p.example), [trip, p.example]), ask = none.length + differ.length, has = !!trip?.days.length;
  const ics = async () => { const t = latest.current.trip, s = t && engine.buildICS(t), m = s ? await saveFile(fileName(t) + '.ics', s) : '行程裡還沒有時間'; if (m) p.toast(m); };
  useEffect(() => { view.current = new TripView(host.current!); }, []);
  const drawn = useRef<unknown[]>([]), was = useRef(false);
  useEffect(() => {
    // 面板開著的時候後面先不重畫，天數多的話每按一下都會卡住。手機整頁被蓋住了，關掉再畫；關的時候等面板開始滑出去
    const now = [trip, p.busy, p.expect, p.example, p.id, p.canSave, p.rest], wait = p.under ? (matchMedia('(max-width:640px)').matches ? -1 : 300) : was.current ? 30 : 0; was.current = p.under;
    if (now.every((x, i) => x === drawn.current[i]) || wait < 0) return; const go = () => { drawn.current = now; draw(); }; if (!wait) return go(); const t = setTimeout(go, wait); return () => clearTimeout(t);
  }, [trip, p.busy, p.expect, p.example, p.id, p.canSave, p.rest, p.under]);
  /** 預報晚一點才到，或又換了一份：只畫那幾行 */
  const skies = () => ({ sky: p.example ? [] : sky.list, canDodge: (o: Outlook) => !weather.current.did(o), onDodge: (o: Outlook) => { weather.current.done(o); latest.current.onDodge(dodge(o)); } });
  useEffect(() => { if (trip && has && drawn.current[0] === trip) view.current!.skies({ busy: p.busy, ...skies() }); }, [sky.list]);
  const draw = () => {
    if (!trip || (!has && !p.busy)) view.current!.clear(); else view.current!.render(trip.title ? trip : { ...trip, title: '新行程' }, { id: p.id, busy: p.busy, expect: p.expect, example: p.example, onPick: s => latest.current.onPick(s), onHand: d => latest.current.onHand(d), onSure: s => latest.current.onSure(s), onLook: () => latest.current.onPop('look'), onCheck: at => latest.current.onPop('check', at), ...skies(), rest: p.rest, onRest: () => latest.current.onRest(), onEnough: () => latest.current.onEnough(), onMap: (day, pin) => setMap({ day, pin }), onIcs: p.canSave ? () => void ics() : null });
    mark(); look();
  };
  /** 上面那排有哪些、哪一天是今天。開著過了一夜也要換 */
  const mark = () => setSections((read.current = trip?.days.length ? view.current!.sections() : [])); useEffect(() => { if (read.current.length) mark(); }, [here?.day]);
  /** 現在讀到哪：上面那排亮哪個、標題列寫不寫名稱、地圖看不看得到 */
  const read = useRef<Section[]>([]), look = () => { const v = view.current; if (!v || !host.current?.offsetHeight) return; const on = v.at(read.current); setAt(on); setBig(!v.passed('.hero__title')); setFar(/^#(overview|day-\d+)$/.test(on) && !v.seesMap()); setSplit(v.wide); v.keep(); };
  // 藏著的時候量不到位置，切過來再對一次現在讀到哪
  useEffect(() => { if (p.visible && sections.length) look(); }, [p.visible]);
  // 大小一變就先把正在讀的那一塊放回來，等下一格再放會閃一下
  useEffect(() => { const o = new ResizeObserver(() => { view.current!.keep(); follow(); }); o.observe(host.current!.parentElement!); return () => o.disconnect(); }, []);
  // 要排在上面那個 render 後面；分頁還藏著就先不動，等切過來再捲
  const seen = useRef(0), landed = useRef(!p.opened);
  useEffect(() => { if (landed.current || !p.visible || !sections.length) return; landed.current = true; const t = sections.find(s => s.today); if (t) view.current!.go(t.sel); }, [p.visible, sections]);
  useEffect(() => { if (p.focus && p.visible && p.focus.at !== seen.current) { seen.current = p.focus.at; view.current!.flash(p.focus.sel, p.focus.i); } }, [p.focus, p.visible, trip]);
  // 讀到哪一塊，上面那排就亮哪個，並且捲到看得見的地方
  const wait = useRef(0), follow = () => { wait.current ||= requestAnimationFrame(() => { wait.current = 0; look(); }); };
  useEffect(() => center(nav.current, true), [at]);

  const placed = !__ARTIFACT__ && has && spots(trip!).length > 0, maps = placed && !p.busy, going = has ? here?.next ?? here?.now : undefined;
  /** 關掉地圖，游標本來會回到打開它的那顆。那顆不見了（轉橫、那一站過了、被旅伴拿掉）就放在正在讀的那一天 */
  const back = () => land(() => nav.current?.querySelector<HTMLElement>('[aria-current]')), shut = (sel?: string) => { flushSync(() => setMap(null)); if (sel) view.current?.show(sel); /* 面板先收好：它會把游標放回剛才那顆按鈕 */ back(); };
  useEffect(() => { if (map && !placed) { setMap(null); back(); } }, [placed]);
  return <section className="trip" id="p-trip" role="tabpanel" aria-label="行程" data-big={trip && big ? '' : undefined}>
    {has && <div className="bar">
      <nav className="jump" ref={nav} aria-label="跳到">{sections.map(s => <button key={s.sel} type="button" aria-current={s.sel === at ? 'true' : undefined} onClick={() => view.current?.go(s.sel)}>{s.label}{s.today && <small>今天</small>}</button>)}</nav>
      {!p.busy && <button type="button" className={'act ' + (clash.length ? 'err' : lack.length + doubt.length + ask ? '' : 'ok')} aria-haspopup="dialog" onClick={() => p.onPop('check')}><Icon n={clash.length + lack.length + doubt.length ? 'warn' : ask ? 'info' : 'check'} /><span className="t">{clash.length ? `${clash.length} 處衝突` : lack.length ? `${lack.length} 處要補` : doubt.length ? `${doubt.length} 處查不到` : ask ? `${ask} 處待確認` : '沒有衝突'}</span></button>}
    </div>}
    <div className="scroll-y" onScroll={follow}><div ref={host} />{p.busy ? !trip && <Empty icon="trip" title="正在排">排好一天就出現一天。</Empty> : !has && <><Empty icon="trip" title="還沒有行程">排好會放在這裡。</Empty>{p.before}</>}</div>
    {maps && !going && far && <div className="float"><button type="button" aria-label="打開地圖" aria-haspopup="dialog" onClick={() => setMap({ day: +(/^#day-(\d+)$/.exec(at)?.[1] ?? 0) })}><Icon n="pin" />地圖</button></div>}
    {here && going && <Going at={here} onGo={sel => view.current!.show(sel)} onMap={maps && !split ? () => setMap({ day: +/\d+/.exec(going.sel)![0], pin: engine.collectPoints(trip!).find(x => `${x.day}-${x.slot}` === going.key) }) : undefined} />}
    {placed && map && <MapSheet trip={trip!} {...map} onClose={() => shut()} onGo={shut} />}
  </section>;
}

import { useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { engine } from '../shared/engine.ts';
import { isObj, type Trip } from '../shared/trip.ts';
import { Account, Face, Login } from './Account.tsx';
import { api, cloud, enter, erase, Failed, hello, pull, sent, useCloud, type LoginConf } from './cloud.ts';
import { Composer } from './Composer.tsx';
import { halt } from './follow.ts';
import { Home, PASTE, sorted, TripRow } from './Home.tsx';
import { restore, rowsOf } from './money.ts';
import { canSave as canSaveP } from './platform.ts';
import { hooks, ls, newId, store, useStore, type Rec } from './store.ts';
import { samplePromise } from './transport.ts';
import { tilesFrom } from './trip-view.ts';
import { Icon, Said } from './ui.tsx';
import { Workspace, type Quiz, type Session, type Tab } from './Workspace.tsx';

type Open = { /** 每打開一次換一個 */ key: string; rec: Rec; first?: string; draft?: string; form?: Quiz['form']; tab?: Tab };
const opened = (o: Omit<Open, 'key'>): Open => ({ key: newId(), ...o });
type Conf = { models: string[]; model: string; login?: LoginConf | null; tiles?: Parameters<typeof tilesFrom>[0] | null };
const ticket = () => (__ARTIFACT__ ? '' : new URLSearchParams(location.hash.slice(1)).get('in') ?? '');
/** 從分享頁、邀請連結、登入信進來時，網址後面帶的東西。讀完就清掉，重新整理才不會再做一次 */
const arrive = (() => { const q = new URLSearchParams(__ARTIFACT__ ? '' : location.search), at = (k: string) => q.get(k) ?? ''; return { join: at('join'), copy: at('copy'), error: at('error'), /** 登入信裡的。放在 # 後面，不會留在主機的紀錄裡 */ token: ticket() }; })();
/** 用 Google、LINE 登入沒成功時帶回來的原因 */
const FAILED: Record<string, string> = { NEED_CODE: '這個帳號還沒加入。第一次請用信箱登入', account_not_linked: '這個信箱已經有帳號了，改用信箱登入', access_denied: '你剛才取消了登入' };
if (!__ARTIFACT__) hooks.halt = halt;
const tidyUrl = () => history.replaceState(null, '', location.pathname);
const media = matchMedia('(min-width:880px)');
/** 剛才在哪。手機切出去再回來，網頁常常已經被收掉重開了，要回到原本那一頁，打到一半的字也還在。
 *  一般分頁記在 sessionStorage，新開的分頁不受影響；裝在主畫面的 app 重開會換一個 session，記在 localStorage，隔太久就從首頁開始 */
export interface Spot { id?: string | null; tab?: Tab; draft: string; /** 排之前先問的那張卡，還沒回答 */ ask?: Quiz }
const spot = (() => {
  const KEY = 'tpw:at', app = matchMedia('(display-mode:standalone)').matches || !!(navigator as { standalone?: boolean }).standalone, box = () => (app ? localStorage : sessionStorage);
  return {
    get(): Spot | null { try { const s = JSON.parse(box().getItem(KEY) ?? 'null'); return s && (!app || Date.now() - s.at < 3600_000 || store.get(s.id)?.run) ? s : null; } catch { return null; } },
    set(s: Spot) { try { box().setItem(KEY, JSON.stringify({ ...s, at: Date.now() })); } catch { /* 瀏覽器不給用就算了 */ } },
  };
})();
const TABS: Record<Tab, string> = { chat: '對話', trip: '行程', money: '記帳' };
/** 圖示已經寫在 HTML 裡當 favicon 了，直接拿來用 */
const LOGO = document.querySelector<HTMLLinkElement>('link[rel=icon]')?.href;

export function App({ resume: hot }: { /** artifact 換新版時帶過來的 */ resume: Partial<Spot> }) {
  const [resume] = useState<Partial<Spot>>(() => (hot.id || hot.draft || hot.ask ? hot : spot.get() ?? {}));
  const [open, setOpen] = useState<Open | null>(() => { const r = resume.id && store.get(resume.id), q = resume.ask; return r ? opened({ rec: structuredClone(r), draft: resume.draft, tab: resume.tab }) : q ? opened({ rec: { id: newId(), updatedAt: 0, trip: null, messages: q.messages, chips: [] }, draft: resume.draft, form: q.form }) : null; });
  /** artifact 版是頁面自己在寫。人先去看別份的時候，那份留在背後寫完，寫好就收掉 */
  const [behind, setBehind] = useState<(Open & { id: string })[]>([]);
  const [draft, setDraft] = useState(open ? '' : resume.draft ?? ''), [focusKey, setFocus] = useState(0), [drawer, setDrawer] = useState(false), [wide, setWide] = useState(media.matches), [toast, setToast] = useState('');
  const [conf, setConf] = useState<Conf | null>(null), [down, setDown] = useState(false), [model, setModel] = useState(ls.get('tpw:model') ?? ''), [canWeb, setCanWeb] = useState(false), [web, setWeb] = useState(ls.get('tpw:web') !== '0'), [canSave, setCanSave] = useState(false);
  const { me, ready, conf: met } = useCloud(), [ask, setAsk] = useState<{ why?: string; invite?: string; bad?: string } | null>(null), [offline, setOffline] = useState(!__ARTIFACT__ && !navigator.onLine), [away, setAway] = useState(false);
  const session = useRef<Session | null>(null), file = useRef<HTMLInputElement>(null), snap = useRef<Spot>({ draft: '' }), stay = (s: Spot) => { snap.current = s; spot.set(s); };

  /** 跟主機打招呼：有哪些模型、我是誰。連不到（多半是 Tailscale 沒開）就先用這台裝置上有的 */
  const greet = useCallback(() => fetch('./api/config').then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((c: Conf) => { setAway(false); if (c.tiles) tilesFrom(c.tiles); setConf(c); setDown(!c.models.length); setModel(m => (c.models.includes(m) ? m : c.model)); void hello(c.login ?? null); }, () => { setAway(true); if (!cloud.ready) void hello(undefined); }), []);
  useEffect(() => { if (!away) return; const t = setInterval(() => { if (!document.hidden) void greet(); }, 15_000); return () => clearInterval(t); }, [away]);
  useEffect(() => { const f = () => setWide(media.matches); media.addEventListener('change', f); return () => media.removeEventListener('change', f); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3200); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    void canSaveP.then(setCanSave);
    if (__ARTIFACT__) { void samplePromise.then(s => s?.limits()).then(l => setCanWeb(!!l?.webSearch), () => {}); window.claude?.hot?.snapshot?.(() => snap.current); }
    else void greet();
  }, []);
  // 切回來就對一次雲端：在別台裝置上改的，這裡要看得到
  useEffect(() => {
    if (__ARTIFACT__) return; let last = Date.now();
    const look = () => { if (document.hidden || Date.now() - last < 15_000) return; last = Date.now(); if (!cloud.met) void greet(); else if (cloud.me) void pull().catch(() => {}); }, net = () => { setOffline(!navigator.onLine); if (navigator.onLine) { last = 0; look(); } };
    document.addEventListener('visibilitychange', look); addEventListener('online', net); addEventListener('offline', net); return () => { document.removeEventListener('visibilitychange', look); removeEventListener('online', net); removeEventListener('offline', net); };
  }, []);
  const came = useRef(false), [again, setAgain] = useState(''), [knock, setKnock] = useState(0);
  // app 已經開著的時候按登入信的連結，網址只有 # 後面變，頁面不會重開
  useEffect(() => { const f = () => { if (!ticket()) return; arrive.token = ticket(); came.current = false; setAgain(''); setKnock(k => k + 1); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => {
    if (!ready || came.current) return;
    // 登入信的連結。登入好了、或過期了，都接著做後面的事（例如加入別人邀的行程）
    if (arrive.token && cloud.conf) { const token = arrive.token; arrive.token = ''; history.replaceState(null, '', location.pathname + location.search); void enter({ token }).then(() => { setAsk(null); say('登入好了'); }, e => setAgain(e.message)); return; }
    if (arrive.copy) { came.current = true; tidyUrl(); void api<{ trip: Trip }>('copy/' + encodeURIComponent(arrive.copy)).then(({ trip }) => { const rec: Rec = { id: newId(), updatedAt: 0, trip, messages: [], chips: ['改成下個月出發', '第二天鬆一點'] }; store.save(rec); show(rec); say('複製好了，這份是你的'); }, e => say(e.message)); return; }
    if (!cloud.conf) return;
    const bad = me ? {} : again ? { bad: again } : arrive.error ? { bad: FAILED[arrive.error] ?? '登入沒成功，再試一次' } : {};
    if (!arrive.join) { came.current = true; if (arrive.error) tidyUrl(); if ('bad' in bad || (!me && sent.get())) setAsk(bad); return; }
    if (!me) {
      setAsk({ why: '有人邀你一起排行程，登入就能加入。', invite: arrive.join, ...bad });
      // 先講清楚是誰邀的、哪一份。連結已經收回的話，不要讓他白開一個帳號
      void api<{ title: string; by: string }>('join/' + encodeURIComponent(arrive.join)).then(i => setAsk(a => a && { ...a, why: `${i.by}邀你一起排「${i.title}」，登入就能加入。` }), e => { if (!(e instanceof Failed) || e.status !== 404) return; came.current = true; tidyUrl(); setAsk(null); say(e.message); });
      return;
    }
    came.current = true; tidyUrl(); void join(arrive.join);
  }, [ready, me, met, again, knock]);
  useEffect(() => { if (!open) stay({ draft }); }, [open, draft]);

  /** 正開著的那一份。剛離開的那份收掉之前可能又登記一次，所以要對代號，不然點回同一份會以為已經開著 */
  const now = useRef(open); now.current = open; const here = () => (now.current && session.current?.key === now.current.key ? session.current : null);
  const leave = () => { const s = here(), o = now.current; now.current = null; if (__ARTIFACT__ && s?.busy && o) setBehind(b => [...b, { ...o, id: s.id }]); else s?.leave(); };
  const start = (text: string) => { if (locked()) { setDraft(text); return; } setDraft(''); setOpen(opened({ rec: { id: newId(), updatedAt: 0, trip: null, messages: [], chips: [] }, first: text })); };
  const show = (rec: Rec) => { setDrawer(false); if (rec.id === here()?.id) return; leave(); const was = behind.find(o => o.id === rec.id); if (was) setBehind(b => b.filter(o => o !== was)); setOpen(was ?? opened({ rec: structuredClone(rec) })); };
  const home = () => { leave(); setDrawer(false); setOpen(null); };
  const say = useCallback((s: string) => setToast(s), []);
  async function join(token: string) { try { const { id } = await api<{ id: string }>('join/' + encodeURIComponent(token), 'POST', {}); await pull(); const r = store.get(id); if (r) { show(r); say(`加入「${r.trip?.title ?? '行程'}」了，可以一起改`); } } catch (e) { say((e as Error).message); } }
  /** 刪帳號。先離開開著的那份，不然它收尾時又會存一次 */
  const quit = async () => { home(); try { await erase(); say('帳號刪掉了'); } catch (e) { say((e as Error).message); } };
  /** 要登入才能用、又還沒登入：打開登入畫面 */
  const locked = () => { const no = !!conf?.login?.required && !cloud.me; if (no) setAsk({ why: '登入才能請 AI 排行程。' }); return no; };
  const entered = () => { setAsk(null); say('登入好了'); };
  async function load(f: File | undefined) {
    if (!f) return;
    const s = await f.text(); let t: unknown = null;
    try { t = /^\s*[{[]/.test(s) ? JSON.parse(s) : engine.extractTripData(s); } catch { /* 下面會講 */ }
    // 「下載我的資料」拿到的檔，裡面是很多份
    const many = isObj(t) && Array.isArray(t.trips) ? t.trips.filter((x): x is { trip: Trip; money?: unknown } => isObj(x) && isObj(x.trip) && Array.isArray(x.trip.days) && x.trip.days.length > 0) : [];
    if (many.length) { for (const x of many) { const id = newId(); store.save({ id, updatedAt: 0, trip: x.trip, messages: [], chips: [] }); restore(id, x.money, String((t as { me?: { id?: string } }).me?.id)); } if (cloud.me) void pull().catch(() => {}); setDrawer(true); return say(`匯入好了，${many.length} 份行程`); }
    if (!isObj(t) || !Array.isArray(t.days)) return say('這個檔案裡找不到行程資料，請選之前匯出的網頁檔或 trip.json');
    const rec: Rec = { id: newId(), updatedAt: 0, trip: t as Trip, messages: [], chips: ['幫我檢查這份行程', '第二天鬆一點'] };
    store.save(rec); show(rec); say('匯入好了');
  }
  const extras = {
    web: canWeb ? { on: web, toggle: () => { ls.set('tpw:web', web ? '0' : '1'); setWeb(!web); } } : null,
    models: conf ? { list: conf.models, value: model, set: (m: string) => { ls.set('tpw:model', m); setModel(m); } } : null,
  };
  const top = (cls: string, mid: ReactNode, right?: ReactNode) => <header className={'top' + cls}>
    <button className="icon" type="button" aria-label="我的行程" onClick={() => setDrawer(true)}><Icon n="menu" /></button>{mid}{right}
    {__ARTIFACT__ && <><claude-people /><claude-comment /><claude-share /></>}
  </header>;
  const composer = <Composer value={draft} onChange={setDraft} onSend={start} busy={false} placeholder="例如：台南三天兩夜，想吃小吃" focusKey={focusKey} {...extras} />;
  const pick = () => file.current!.click();

  return <Said value={toast}>
    {[...behind, ...(open ? [open] : [])].map(({ key, ...o }) => <Workspace key={key} tag={key} {...o} hidden={key !== open?.key} onDone={(id, ok) => { if (ok) setBehind(b => b.filter(x => x.key !== key)); say(`「${store.get(id)?.trip?.title ?? '行程'}」${ok ? '寫好了' : '沒寫完'}`); }} wide={wide} model={model} locked={locked} onLogin={why => setAsk({ why })} onGone={() => { store.drop(o.rec.id); home(); say('這份行程已經被刪掉，或你不在共編名單裡了'); }} web={web && canWeb} canSave={canSave} extras={extras} toast={say} session={session} onState={stay}
      bar={b => {
        const tabs = <Tabs list={(Object.keys(TABS) as Tab[]).filter(t => (t !== 'chat' || !wide) && (t !== 'money' || b.money))} at={wide && b.tab === 'chat' ? 'trip' : b.tab} dot={b.dot} onPick={b.setTab} />, out = __ARTIFACT__ ? '匯出' : '分享';
        const fresh = <button className="icon" type="button" aria-label="開新行程" onClick={home}><Icon n="write" /></button>;
        return top('', wide ? <><h1>{b.title}</h1>{b.money && tabs}</> : <><h1 className="sr">{b.title}</h1>{tabs}</>, <>
          {b.people.length > 0 && <span className="here" aria-label="也在看的人">{b.people.slice(0, 3).map(x => <Face key={x.id} who={x} />)}</span>}
          {(wide || !b.share) && fresh}
          {b.share && (wide ? <button className="act main" type="button" aria-haspopup="dialog" onClick={b.share}>{out}</button> : <button className="icon" type="button" aria-label={out} aria-haspopup="dialog" onClick={b.share}><Icon n={__ARTIFACT__ ? 'down' : 'share'} /></button>)}</>);
      }} />)}
    {!open && <>{top(' plain', <p className="logo"><img src={LOGO} alt="" />TripCraft</p>, conf?.login ? me ? <button className="icon" type="button" aria-label={`帳號：${me.name}`} onClick={() => setDrawer(true)}><Face who={me} /></button> : ready && <button className="act" type="button" onClick={() => setAsk({})}>登入</button> : undefined)}
        <main className="app" data-mode="home"><section className="chat" aria-label="開始排行程">
          {offline || away ? <div className="banner">{offline ? '沒有網路' : '連不到主機，看一下 Tailscale 有沒有連上'}。行程照樣能看、能改。</div> : down && <div className="banner">AI 連不上，行程照樣能看、能改。在主機上跑 npm run doctor 看得到原因。</div>}
          <Home onAsk={start} onOpen={show} onAll={() => setDrawer(true)} onImport={pick} onPaste={() => { setDraft(PASTE); setFocus(k => k + 1); say('貼在後面再送出'); }} composer={wide ? composer : undefined} />
          {!wide && composer}
        </section></main></>}
    {drawer && <Drawer current={here()?.id} onClose={() => setDrawer(false)} onNew={home} onOpen={show} onImport={pick} onLogin={() => { setDrawer(false); setAsk({}); }} onErase={() => void quit()} toast={say} />}
    {ask && <Login {...ask} onClose={() => { setAsk(null); if (arrive.join && !came.current) { came.current = true; tidyUrl(); } }} onDone={entered} />}
    <input type="file" id="file" ref={file} hidden accept=".html,.htm,.json,text/html,application/json" onChange={e => { void load(e.target.files?.[0]); e.target.value = ''; }} />
    {toast && <Toast key={toast} text={toast} />}
  </Said>;
}

function Drawer(p: { current?: string; onClose(): void; onNew(): void; onOpen(r: Rec): void; onImport(): void; onLogin(): void; onErase(): void; toast(s: string): void }) {
  const { me } = useCloud(), { list, cloud } = useStore(), dlg = useRef<HTMLDialogElement>(null), said = useContext(Said), [sure, setSure] = useState('');
  useEffect(() => { dlg.current!.showModal(); dlg.current!.querySelector('h2')?.focus(); }, []);
  return <dialog className="drawer" ref={dlg} onClose={p.onClose} onClick={e => e.target === dlg.current && p.onClose()} aria-label="我的行程"><div className="in">
    <header><h2 tabIndex={-1}>我的行程</h2><button className="close" type="button" aria-label="關閉" onClick={p.onClose}><Icon n="x" /></button></header>
    <ul className="rows">
      <li><button className="open do" type="button" onClick={p.onNew}><Icon n="write" /><span className="t">排新的行程</span></button></li>
      <li><button className="open do" type="button" onClick={p.onImport}><Icon n="up" /><span className="t">匯入行程檔</span></button></li>
    </ul>
    {list.length > 0 && <ul className="rows" id="list">{sorted(list).map(r => <li key={r.id}>
      <TripRow rec={r} note={r.by ? `　${r.by}的行程` : r.others ? `　${r.others + 1} 人一起編` : ''} onOpen={p.onOpen} />
      {sure === r.id ? <button className="sure" type="button" onClick={() => { store.remove(r.id); if (r.id === p.current) p.onNew(); }}>{r.by ? '確定退出' : rowsOf(r.id).some(x => x.k === 'cost') ? '連帳一起刪' : '確定刪除'}</button> : <button className="icon" type="button" aria-label={(r.by ? '退出' : '刪除') + (r.trip?.title ?? '')} onClick={() => setSure(r.id)}><Icon n="trash" /></button>}
    </li>)}</ul>}
    {(!list.length || !(cloud || me)) && <p className="where">{list.length ? '還沒登入，行程只存在這台' : '還沒有行程'}</p>}
    {!__ARTIFACT__ && <Account onLogin={p.onLogin} onErase={p.onErase} toast={p.toast} />}
  </div><p className="sr" role="status">{said}</p></dialog>;
}

/** 分頁。左右鍵也能換 */
function Tabs(p: { list: Tab[]; at: Tab; dot: ReadonlySet<Tab>; onPick(t: Tab): void }) {
  const box = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent, i: number) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); const k = (i + d + p.list.length) % p.list.length; p.onPick(p.list[k]); (box.current!.children[k] as HTMLElement).focus(); };
  return <div className="seg" role="tablist" aria-label="切換" ref={box} style={{ '--n': p.list.length, '--i': p.list.indexOf(p.at) } as CSSProperties}>{p.list.map((t, i) => <button key={t} type="button" role="tab" aria-selected={p.at === t} aria-controls={'p-' + t} tabIndex={p.at === t ? 0 : -1} onKeyDown={e => move(e, i)} onClick={() => p.onPick(t)}>{TABS[t]}{p.dot.has(t) && <span className="dot"><span className="sr">（有更新）</span></span>}</button>)}</div>;
}

/** 放在最上層，面板開著的時候也看得到 */
function Toast({ text }: { text: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => { el.current!.showPopover?.(); }, []);
  return <div className="toast" ref={el} popover="manual" role="status">{text}</div>;
}

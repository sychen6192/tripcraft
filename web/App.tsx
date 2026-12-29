import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { engine } from '../shared/engine.ts';
import { isObj, type Trip } from '../shared/trip.ts';
import { Account, Face, Login } from './Account.tsx';
import { api, cloud, hello, pull, useCloud, type LoginConf } from './cloud.ts';
import { Composer } from './Composer.tsx';
import { Home, PASTE, when } from './Home.tsx';
import { rowsOf } from './money.ts';
import { canSave as canSaveP } from './platform.ts';
import { ls, newId, store, useStore, type Rec } from './store.ts';
import { samplePromise } from './transport.ts';
import { Icon } from './ui.tsx';
import { Workspace, type Session, type Tab } from './Workspace.tsx';

type Open = { rec: Rec; first?: string; draft?: string };
type Conf = { models: string[]; model: string; login?: LoginConf | null };
/** 從分享頁或邀請連結進來時，網址後面帶的東西。讀完就清掉，重新整理才不會再做一次 */
const arrive = (() => { const q = new URLSearchParams(__ARTIFACT__ ? '' : location.search), at = (k: string) => q.get(k) ?? ''; return { join: at('join'), copy: at('copy'), error: at('error') }; })();
/** 用 Google、LINE 登入沒成功時帶回來的原因 */
const FAILED: Record<string, string> = { NEED_CODE: '第一次登入要有註冊碼。在下面填好，再按一次。', account_not_linked: '這個信箱已經用密碼開過帳號了，請用密碼登入。', access_denied: '你剛才取消了登入。' };
const tidyUrl = () => history.replaceState(null, '', location.pathname);
const media = matchMedia('(min-width:880px)');
const TABS: Record<Tab, string> = { chat: '對話', trip: '行程', money: '記帳' };
/** 圖示已經寫在 HTML 裡當 favicon 了，直接拿來用 */
const LOGO = document.querySelector<HTMLLinkElement>('link[rel=icon]')?.href;

export function App({ resume }: { resume: { id?: string; draft?: string } }) {
  const [open, setOpen] = useState<Open | null>(() => { const r = resume.id && store.get(resume.id); return r ? { rec: r, draft: resume.draft } : null; });
  const [draft, setDraft] = useState(open ? '' : resume.draft ?? ''), [focusKey, setFocus] = useState(0), [drawer, setDrawer] = useState(false), [wide, setWide] = useState(media.matches), [toast, setToast] = useState('');
  const [conf, setConf] = useState<Conf | null>(null), [down, setDown] = useState(false), [model, setModel] = useState(ls.get('tpw:model') ?? ''), [canWeb, setCanWeb] = useState(false), [web, setWeb] = useState(ls.get('tpw:web') !== '0'), [canSave, setCanSave] = useState(false);
  const { me, ready } = useCloud(), [ask, setAsk] = useState<{ why?: string; invite?: string; bad?: string; up?: boolean } | null>(null), [offline, setOffline] = useState(!__ARTIFACT__ && !navigator.onLine), [away, setAway] = useState(false);
  const session = useRef<Session | null>(null), file = useRef<HTMLInputElement>(null), snap = useRef<{ id?: string | null; draft: string }>({ draft: '' });

  /** 跟主機打招呼：有哪些模型、我是誰。連不到（多半是 Tailscale 沒開）就先用這台裝置上有的 */
  const greet = useCallback(() => fetch('./api/config').then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((c: Conf) => { setAway(false); setConf(c); setDown(!c.models.length); setModel(m => (c.models.includes(m) ? m : c.model)); void hello(c.login ?? null); }, () => { setAway(true); if (!cloud.ready) void hello(undefined); }), []);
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
  const came = useRef(false);
  useEffect(() => {
    if (!ready || came.current) return;
    if (arrive.copy) { came.current = true; tidyUrl(); void api<{ trip: Trip }>('copy/' + encodeURIComponent(arrive.copy)).then(({ trip }) => { const rec: Rec = { id: newId(), updatedAt: 0, trip, messages: [], chips: ['改成下個月出發', '第二天鬆一點'] }; store.save(rec); show(rec); say('複製好了，這份是你自己的，怎麼改都不會影響原本的'); }, e => say(e.message)); return; }
    if (!cloud.conf) return;
    const bad = arrive.error && !me ? { bad: FAILED[arrive.error] ?? '登入沒成功，再試一次。', up: arrive.error === 'NEED_CODE' } : {};
    if (!arrive.join) { if (arrive.error) { came.current = true; tidyUrl(); if (!me) setAsk(bad); } return; }
    if (!me) return setAsk({ why: '有人邀你一起排行程。登入後就能加入。', invite: arrive.join, ...bad });
    came.current = true; tidyUrl(); void join(arrive.join);
  }, [ready, me]);
  useEffect(() => { if (!open) snap.current = { draft }; }, [open, draft]);

  const leave = () => { session.current?.stop(); session.current = null; };
  const start = (text: string) => { if (locked()) { setDraft(text); return; } setDraft(''); setOpen({ rec: { id: newId(), updatedAt: 0, trip: null, messages: [], chips: [] }, first: text }); };
  const show = (rec: Rec) => { leave(); setDrawer(false); setOpen({ rec: structuredClone(rec) }); };
  const home = () => { leave(); setDrawer(false); setOpen(null); };
  const say = useCallback((s: string) => setToast(s), []);
  async function join(token: string) { try { const { id } = await api<{ id: string }>('join/' + encodeURIComponent(token), 'POST', {}); await pull(); const r = store.get(id); if (r) { show(r); say(`加入「${r.trip?.title ?? '行程'}」了，可以一起改`); } } catch (e) { say((e as Error).message); } }
  /** 要登入才能用、又還沒登入：打開登入畫面 */
  const locked = () => { const no = !!conf?.login?.required && !cloud.me; if (no) setAsk({ why: '這個網站要登入才能請 AI 排行程。' }); return no; };
  const entered = () => { setAsk(null); const n = store.all().length; say(cloud.me ? `${cloud.me.name}，登入好了${n ? `，目前有 ${n} 份行程` : ''}` : '登入好了'); };
  async function load(f: File | undefined) {
    if (!f) return;
    const s = await f.text(); let t: unknown = null;
    try { t = /^\s*[{[]/.test(s) ? JSON.parse(s) : engine.extractTripData(s); } catch { /* 下面會講 */ }
    if (!isObj(t) || !Array.isArray(t.days)) return say('這個檔案裡找不到行程資料，請選之前匯出的網頁檔或 trip.json');
    const rec: Rec = { id: newId(), updatedAt: 0, trip: t as Trip, messages: [], chips: ['幫我體檢這份行程', '第二天鬆一點'] };
    store.save(rec); show(rec); say('匯入好了');
  }
  const extras = {
    web: canWeb ? { on: web, toggle: () => { ls.set('tpw:web', web ? '0' : '1'); setWeb(!web); } } : null,
    models: conf ? { list: conf.models, value: model, set: (m: string) => { ls.set('tpw:model', m); setModel(m); } } : null,
  };
  const top = (mid: ReactNode, right?: ReactNode) => <header className="top">
    <button className="icon" type="button" aria-label="我的行程" onClick={() => setDrawer(true)}><Icon n="menu" /></button>{mid}{right}
    {__ARTIFACT__ && <><claude-people /><claude-comment /><claude-share /></>}
  </header>;

  return <>
    {open ? <Workspace key={open.rec.id} {...open} wide={wide} model={model} locked={locked} onLogin={why => setAsk({ why })} onGone={() => { store.drop(open.rec.id); home(); say('這份行程已經被刪掉，或你不在共編名單裡了'); }} web={web && canWeb} canSave={canSave} extras={extras} toast={say} session={session} onState={s => { snap.current = s; }}
      bar={b => { const at = wide && b.tab === 'chat' ? 'trip' : b.tab, tabs = <div className="seg" role="tablist">{(Object.keys(TABS) as Tab[]).filter(t => (t !== 'chat' || !wide) && (t !== 'money' || b.money)).map(t => <button key={t} type="button" role="tab" aria-selected={at === t} className={b.dot.has(t) ? 'dot' : ''} onClick={() => b.setTab(t)}>{TABS[t]}</button>)}</div>; return top(wide ? <><h1>{b.title}</h1>{b.money && tabs}</> : tabs,
        <>{b.people.length > 0 && <span className="here" aria-label="也在看的人">{b.people.slice(0, 3).map(x => <Face key={x.id} who={x} />)}</span>}<button className="icon" type="button" aria-label="開新行程" onClick={home}><Icon n="plus" /></button></>); }} />
      : <>{top(<h1 className="logo"><img src={LOGO} alt="" />TripCraft</h1>, conf?.login ? me ? <button className="icon" type="button" aria-label={`帳號：${me.name}`} onClick={() => setDrawer(true)}><Face who={me} /></button> : ready && <button className="act" type="button" onClick={() => setAsk({})}>登入</button> : undefined)}
        <main className="app" data-mode="home"><section className="chat" aria-label="對話">
          {offline || away ? <div className="banner">{offline ? '現在沒有網路。' : '連不到主機。看一下 Tailscale 有沒有連上，或主機是不是關了。'}排好的行程照樣看得到，要改的話先自己動手，連上後會同步。</div> : down && <div className="banner">連不到模型。確認推論伺服器有開，再檢查 LLM_BASE_URL，或跑 npm run doctor。</div>}
          <Home onAsk={start} onOpen={show} onImport={() => file.current!.click()} onPaste={() => { setDraft(PASTE); setFocus(k => k + 1); say('把行程貼在後面再送出'); }} />
          <Composer value={draft} onChange={setDraft} onSend={start} busy={false} placeholder="例如：台南三天兩夜，想吃小吃" focusKey={focusKey} {...extras} />
        </section></main></>}
    {drawer && <Drawer current={session.current?.id} onClose={() => setDrawer(false)} onNew={home} onOpen={show} onImport={() => file.current!.click()} onLogin={() => { setDrawer(false); setAsk({}); }} toast={say} />}
    {ask && <Login {...ask} onClose={() => { setAsk(null); if (arrive.join && !came.current) { came.current = true; tidyUrl(); } }} onDone={entered} />}
    <input type="file" id="file" ref={file} hidden accept=".html,.htm,.json,text/html,application/json" onChange={e => { void load(e.target.files?.[0]); e.target.value = ''; }} />
    {toast && <div className="toast" role="status">{toast}</div>}
  </>;
}

function Drawer(p: { current?: string; onClose(): void; onNew(): void; onOpen(r: Rec): void; onImport(): void; onLogin(): void; toast(s: string): void }) {
  const { me } = useCloud(), { list, cloud } = useStore(), dlg = useRef<HTMLDialogElement>(null), [sure, setSure] = useState('');
  useEffect(() => { dlg.current!.showModal(); }, []);
  return <dialog className="drawer" ref={dlg} onClose={p.onClose} onClick={e => e.target === dlg.current && p.onClose()}><div className="in">
    <header><h2>我的行程</h2><button className="icon" type="button" aria-label="關閉" onClick={p.onClose}><Icon n="x" /></button></header>
    <button className="btn red" type="button" onClick={p.onNew}><Icon n="plus" />排新的行程</button>
    <button className="btn" type="button" onClick={p.onImport}><Icon n="up" />匯入行程檔</button><br />
    <ul className="rows" id="list">{list.length ? list.map(r => <li key={r.id}>
      <button className="open" type="button" onClick={() => p.onOpen(r)}><b>{r.trip?.title || '還沒取名的行程'}</b><span>{when(r.trip)}{r.by ? `　${r.by}的行程` : r.others ? `　${r.others + 1} 人一起編` : ''}</span></button>
      {sure === r.id ? <button className="sure" type="button" onClick={() => { store.remove(r.id); if (r.id === p.current) p.onNew(); }}>{r.by ? '確定退出' : rowsOf(r.id).some(x => x.k === 'cost') ? '連帳一起刪' : '確定刪除'}</button> : <button className="icon" type="button" aria-label={(r.by ? '退出' : '刪除') + (r.trip?.title ?? '')} onClick={() => setSure(r.id)}><Icon n="trash" /></button>}
    </li>) : <li><p>還沒有存過的行程。</p></li>}</ul>
    <p className="where">{cloud || me ? '行程存在你自己的帳號底下，換裝置也在。' : '行程只存在這個瀏覽器裡，重要的記得匯出。'}</p>
    {!__ARTIFACT__ && <Account onLogin={p.onLogin} toast={p.toast} />}
    <p className="where">引擎來自 <a href="https://github.com/sychen6192/travel-plan-tw" target="_blank" rel="noopener">travel-plan-tw</a>（MIT），改作自 travel-plan-viz。</p>
  </div></dialog>;
}

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { engine } from '../shared/engine.ts';
import { isObj, type Trip } from '../shared/trip.ts';
import { Composer } from './Composer.tsx';
import { Home, PASTE, when } from './Home.tsx';
import { canSave as canSaveP } from './platform.ts';
import { ls, newId, store, useStore, type Rec } from './store.ts';
import { samplePromise } from './transport.ts';
import { Icon } from './ui.tsx';
import { Workspace, type Session } from './Workspace.tsx';

type Open = { rec: Rec; first?: string; draft?: string };
type Conf = { models: string[]; model: string };
const media = matchMedia('(min-width:880px)');

export function App({ resume }: { resume: { id?: string; draft?: string } }) {
  const [open, setOpen] = useState<Open | null>(() => { const r = resume.id && store.get(resume.id); return r ? { rec: r, draft: resume.draft } : null; });
  const [draft, setDraft] = useState(open ? '' : resume.draft ?? ''), [focusKey, setFocus] = useState(0), [drawer, setDrawer] = useState(false), [wide, setWide] = useState(media.matches), [toast, setToast] = useState('');
  const [conf, setConf] = useState<Conf | null>(null), [down, setDown] = useState(false), [model, setModel] = useState(ls.get('tpw:model') ?? ''), [canWeb, setCanWeb] = useState(false), [web, setWeb] = useState(ls.get('tpw:web') !== '0'), [canSave, setCanSave] = useState(false);
  const session = useRef<Session | null>(null), file = useRef<HTMLInputElement>(null), snap = useRef<{ id?: string | null; draft: string }>({ draft: '' });

  useEffect(() => { const f = () => setWide(media.matches); media.addEventListener('change', f); return () => media.removeEventListener('change', f); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3200); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    void canSaveP.then(setCanSave);
    if (__ARTIFACT__) { void samplePromise.then(s => s?.limits()).then(l => setCanWeb(!!l?.webSearch), () => {}); window.claude?.hot?.snapshot?.(() => snap.current); }
    else fetch('./api/config').then(r => r.json()).then((c: Conf) => { setConf(c); setDown(!c.models.length); setModel(m => (c.models.includes(m) ? m : c.model)); }, () => setDown(true));
  }, []);
  useEffect(() => { if (!open) snap.current = { draft }; }, [open, draft]);

  const leave = () => { session.current?.stop(); session.current = null; };
  const start = (text: string) => { setDraft(''); setOpen({ rec: { id: newId(), updatedAt: 0, trip: null, messages: [], chips: [] }, first: text }); };
  const show = (rec: Rec) => { leave(); setDrawer(false); setOpen({ rec: structuredClone(rec) }); };
  const home = () => { leave(); setDrawer(false); setOpen(null); };
  const say = useCallback((s: string) => setToast(s), []);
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
    {open ? <Workspace key={open.rec.id} {...open} wide={wide} model={model} web={web && canWeb} canSave={canSave} extras={extras} toast={say} session={session} onState={s => { snap.current = s; }}
      bar={b => top(wide ? <h1>{b.title}</h1> : <div className="seg" role="tablist">{(['chat', 'trip'] as const).map(t => <button key={t} type="button" role="tab" aria-selected={b.tab === t} className={t === 'trip' && b.dot ? 'dot' : ''} onClick={() => b.setTab(t)}>{t === 'chat' ? '對話' : '行程'}</button>)}</div>,
        <button className="icon" type="button" aria-label="開新行程" onClick={home}><Icon n="plus" /></button>)} />
      : <>{top(<h1>TripCraft</h1>)}
        <main className="app" data-mode="home"><section className="chat" aria-label="對話">
          {down && <div className="banner">連不到模型。確認推論伺服器有開，再檢查 LLM_BASE_URL，或跑 npm run doctor。</div>}
          <Home onAsk={start} onOpen={show} onImport={() => file.current!.click()} onPaste={() => { setDraft(PASTE); setFocus(k => k + 1); say('把行程貼在後面再送出'); }} />
          <Composer value={draft} onChange={setDraft} onSend={start} busy={false} placeholder="例如：台南三天兩夜，想吃小吃" focusKey={focusKey} {...extras} />
        </section></main></>}
    {drawer && <Drawer current={session.current?.id} onClose={() => setDrawer(false)} onNew={home} onOpen={show} onImport={() => file.current!.click()} />}
    <input type="file" id="file" ref={file} hidden accept=".html,.htm,.json,text/html,application/json" onChange={e => { void load(e.target.files?.[0]); e.target.value = ''; }} />
    {toast && <div className="toast" role="status">{toast}</div>}
  </>;
}

function Drawer(p: { current?: string; onClose(): void; onNew(): void; onOpen(r: Rec): void; onImport(): void }) {
  const { list, cloud } = useStore(), dlg = useRef<HTMLDialogElement>(null), [sure, setSure] = useState('');
  useEffect(() => { dlg.current!.showModal(); }, []);
  return <dialog className="drawer" ref={dlg} onClose={p.onClose} onClick={e => e.target === dlg.current && p.onClose()}><div className="in">
    <header><h2>我的行程</h2><button className="icon" type="button" aria-label="關閉" onClick={p.onClose}><Icon n="x" /></button></header>
    <button className="btn red" type="button" onClick={p.onNew}><Icon n="plus" />排新的行程</button>
    <button className="btn" type="button" onClick={p.onImport}><Icon n="up" />匯入行程檔</button><br />
    <ul className="rows" id="list">{list.length ? list.map(r => <li key={r.id}>
      <button className="open" type="button" onClick={() => p.onOpen(r)}><b>{r.trip?.title || '還沒取名的行程'}</b><span>{when(r.trip)}</span></button>
      {sure === r.id ? <button className="sure" type="button" onClick={() => { store.remove(r.id); if (r.id === p.current) p.onNew(); }}>確定刪除</button> : <button className="icon" type="button" aria-label={'刪除' + (r.trip?.title ?? '')} onClick={() => setSure(r.id)}><Icon n="trash" /></button>}
    </li>) : <li><p>還沒有存過的行程。</p></li>}</ul>
    <p className="where">{cloud ? '行程存在你自己的帳號底下，只有你看得到，換裝置也在。' : '行程只存在這個瀏覽器裡，重要的記得匯出。'}</p>
    <p className="where">引擎來自 <a href="https://github.com/sychen6192/travel-plan-tw" target="_blank" rel="noopener">travel-plan-tw</a>（MIT），改作自 travel-plan-viz。</p>
  </div></dialog>;
}

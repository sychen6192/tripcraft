import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { engine } from '../shared/engine.ts';
import { asChat, textOf } from '../shared/chat.ts';
import { asTrip, isObj, MOST, type Trip } from '../shared/trip.ts';
import { Account, Face, Login } from './Account.tsx';
import { api, cloud, enter, Failed, hello, owing, pull, sent, useCloud, whose, type LoginConf } from './cloud.ts';
import { Composer } from './Composer.tsx';
import { halt, tailnet } from './follow.ts';
import { examples, Home, PASTE } from './Home.tsx';
import { restore } from './money.ts';
import { canSave as canSaveP, fades, installed, OUTSIDE, refresh } from './platform.ts';
import { Drop, Sheet } from './Sheet.tsx';
import { hooks, ls, newId, store, useStore, type Rec } from './store.ts';
import { samplePromise } from './transport.ts';
import { tilesFrom } from './trip-view.ts';
import { calm, Icon, Said, TabIcon, type Say } from './ui.tsx';
import { where } from './where.ts';
import { Workspace, type Quiz, type Session, type Tab } from './Workspace.tsx';

type Open = { /** 每打開一次換一個 */ key: string; rec: Rec; first?: string; draft?: string; form?: Quiz['form']; tab?: Tab };
const opened = (o: Omit<Open, 'key'>): Open => ({ key: newId(), ...o });
/** 還沒有行程可以存的時候（問到一半、第一句就沒寫成），離開時講到哪都在 Spot 裡，照著打開 */
const asking = ({ id, ask, draft }: Partial<Spot>) => opened({ rec: { id: id || newId(), updatedAt: 0, trip: ask!.trip ?? null, messages: ask!.messages, chips: [] }, draft, form: ask!.form });
type Conf = { models: string[]; model: string; /** 開給別人用的，不跟客人講主機的事 */ hosted?: boolean; /** 有問題找誰：信箱或網址 */ reach?: string; login?: LoginConf | null; tiles?: Parameters<typeof tilesFrom>[0] | null };
const ticket = () => (__ARTIFACT__ ? '' : new URLSearchParams(location.hash.slice(1)).get('in') ?? '');
/** 從分享頁、邀請連結、登入信進來時，網址後面帶的東西。讀完就清掉，重新整理才不會再做一次 */
const arrive = (() => { const q = new URLSearchParams(__ARTIFACT__ ? '' : location.search), at = (k: string) => q.get(k) ?? ''; return { join: at('join'), copy: at('copy'), error: at('error'), /** 剛從 LINE 裡換出來，要用 Google 登入 */ out: q.has(OUTSIDE.split('=')[0]), /** 登入信裡的。放在 # 後面，不會留在主機的紀錄裡 */ token: ticket() }; })();
/** 用 Google、LINE 登入沒成功時帶回來的原因 */
const FAILED: Record<string, string> = { NEED_CODE: '這個帳號還沒加入。第一次請用信箱登入', account_not_linked: '這個信箱已經有帳號了，改用信箱登入', access_denied: '你剛才取消了登入', BLOCKED: '這個帳號停用了' };
const FULL = '打開了，但這台裝置存不下';
/** 登入過期之後換了別人登入 */
const ASIDE = '已登入。上一個帳號有修改還沒存上雲端，用那個帳號登入就會補上去';
if (!__ARTIFACT__) hooks.halt = halt;
const find = (id: string) => store.get(id) ?? examples.find(e => e.id === id);
/** 電腦：對話和行程並排。手機：分頁列在最下面；中間的（平板、手機橫放）跟 iPad 一樣，分頁列在上面 */
const media = matchMedia('(min-width:880px)'), phone = matchMedia('(max-width:640px)');
/** 剛才在哪。手機切出去再回來，網頁常常已經被收掉重開了，要回到原本那一頁，打到一半的字也還在。
 *  一般分頁記在 sessionStorage，新開的分頁不受影響；裝在主畫面的 app 重開會換一個 session，記在 localStorage，隔太久就從首頁開始 */
export interface Spot { id?: string | null; tab?: Tab; draft: string; /** 排之前先問的那張卡，還沒回答 */ ask?: Quiz }
const spot = (() => {
  const KEY = 'tpw:at', app = installed, box = () => (app ? localStorage : sessionStorage);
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
  const [open, setOpen] = useState<Open | null>(() => {
    const id = where.get() || resume.id || '', r = find(id), here = id === (resume.id ?? ''), { draft, tab } = resume;
    return r ? opened({ rec: structuredClone(r), ...(here && { draft, tab }) }) : here && resume.ask ? asking(resume) : null;
  });
  /** artifact 版是頁面自己在寫。人先去看別份的時候，那份留在背後寫完，寫好就收掉 */
  const [behind, setBehind] = useState<(Open & { id: string })[]>([]);
  const [draft, setDraft] = useState(open ? '' : resume.draft ?? ''), [focusKey, setFocus] = useState(0), [acct, setAcct] = useState(false), [wide, setWide] = useState(media.matches), [small, setSmall] = useState(phone.matches), [toast, setToast] = useState<{ n: number; text: string; undo?: () => void } | null>(null);
  const [conf, setConf] = useState<Conf | null>(null), [down, setDown] = useState(false), [model, setModel] = useState(ls.get('tpw:model') ?? ''), [canWeb, setCanWeb] = useState(false), [web, setWeb] = useState(ls.get('tpw:web') !== '0'), [canSave, setCanSave] = useState(false);
  const { me, ready, conf: met, lapsed, full, was, aside, missed } = useCloud(), { cloud: synced, loaded, stuck } = useStore(), [ask, setAsk] = useState<{ why?: string; invite?: string; bad?: string } | null>(null), [offline, setOffline] = useState(!__ARTIFACT__ && !navigator.onLine), [away, setAway] = useState(false);
  const session = useRef<Session | null>(null), file = useRef<HTMLInputElement>(null), snap = useRef<Spot>({ draft: '' }), /** 最近一張還沒答完的問答卡，按上一頁離開了，按下一頁還回得來 */ card = useRef<Spot | null>(null), stay = (s: Spot) => { snap.current = s; spot.set(s); if (s.ask) card.current = s; else if (s.id && s.id === card.current?.id) card.current = null; };

  /** 跟主機打招呼：有哪些模型、我是誰。連不到（多半是 Tailscale 沒開）就先用這台裝置上有的 */
  const greet = useCallback(() => fetch('./api/config').then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((c: Conf) => { setAway(false); if (c.tiles) tilesFrom(c.tiles); setConf(c); setDown(!c.models.length); setModel(m => (c.models.includes(m) ? m : c.model)); void hello(c.login ?? null); }, () => { setAway(true); if (!cloud.ready) void hello(undefined); }), []);
  useEffect(() => { if (!away) return; const t = setInterval(() => { if (!document.hidden) void greet(); }, 15_000); return () => clearInterval(t); }, [away]);
  useEffect(() => { const f = () => { setWide(media.matches); setSmall(phone.matches); }; for (const m of [media, phone]) m.addEventListener('change', f); return () => { for (const m of [media, phone]) m.removeEventListener('change', f); }; }, []);
  useEffect(chrome, []);
  // 人走開了，剛刪掉的就真的刪，回來也不能再復原
  useEffect(() => { const f = () => { if (document.hidden && store.sweep()) setToast(t => (t?.undo ? null : t)); }; document.addEventListener('visibilitychange', f); addEventListener('pagehide', f); return () => { document.removeEventListener('visibilitychange', f); removeEventListener('pagehide', f); }; }, []);
  useEffect(() => {
    void canSaveP.then(setCanSave);
    if (__ARTIFACT__) { void samplePromise.then(s => s?.limits()).then(l => setCanWeb(!!l?.webSearch), () => {}); window.claude?.hot?.snapshot?.(() => snap.current); }
    else void greet();
  }, []);
  // 切回來就對一次雲端：在別台裝置上改的，這裡要看得到
  useEffect(() => {
    if (__ARTIFACT__) return; let last = Date.now(), left = 0;
    const look = () => {
      if (document.hidden) { left = Date.now(); return; }
      // 離開半小時才回來，順便看有沒有新版。在哪一份、打到一半的字都記在 spot，載完還在；面板開著、AI 還在寫、有東西存不進這台，就下次再說
      if (left && Date.now() - left > 1800_000 && !session.current?.busy && !store.stuck && !document.querySelector('dialog[open]')) void refresh(); left = 0;
      if (Date.now() - last < 15_000) return; last = Date.now(); if (!cloud.met) void greet(); else if (cloud.me) void pull().catch(() => {});
    }, net = () => { setOffline(!navigator.onLine); if (navigator.onLine) { last = 0; look(); } };
    document.addEventListener('visibilitychange', look); addEventListener('online', net); addEventListener('offline', net); return () => { document.removeEventListener('visibilitychange', look); removeEventListener('online', net); removeEventListener('offline', net); };
  }, []);
  const came = useRef(false), [again, setAgain] = useState(''), [knock, setKnock] = useState(0), /** 手上這張登入連結是誰的，等他說好 */ [key, setKey] = useState<{ token: string; email: string; /** 現在這個人還有沒存上去的 */ owe: boolean } | null>(null);
  // app 已經開著的時候按登入信的連結，網址只有 # 後面變，頁面不會重開
  useEffect(() => { const f = () => { if (!ticket()) return; arrive.token = ticket(); came.current = false; setAgain(''); setKnock(k => k + 1); }; addEventListener('hashchange', f); if (ticket() !== arrive.token) f(); /* 頁面還沒準備好的時候就按了，那一下聽不到 */ return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => {
    if (!ready || came.current) return;
    // 登入信的連結。登入好了、過期了、或說不要，都接著做後面的事（例如加入別人邀的行程）
    if (arrive.token && cloud.conf) {
      const token = arrive.token; arrive.token = ''; where.tidy(location.search); if (open) where.open(open.rec.id);
      // 這台剛要的那封信就直接登入。別台要的、別人傳來的，先問過
      void whose(token).then(async email => { if (email === cloud.me?.email) { say('已登入'); setKnock(k => k + 1); } else if (!cloud.me && email === sent.get()) use(token); else setKey({ token, email, owe: await owing() }); }, e => setAgain(e.message)); return;
    }
    if (arrive.copy) { came.current = true; where.tidy(); void api<{ trip: Trip }>('copy/' + encodeURIComponent(arrive.copy)).then(({ trip }) => { const rec: Rec = { id: newId(), updatedAt: 0, trip, messages: [], chips: ['改成下個月出發', '第二天鬆一點'] }; const ok = store.save(rec); show(rec); say(ok ? '複製好了，這份是你的' : FULL); }, e => say(e.message)); return; }
    if (!cloud.conf) return;
    const bad = me ? {} : again ? { bad: again } : arrive.error ? { bad: FAILED[arrive.error] ?? '登入沒成功，再試一次' } : {};
    if (!arrive.join) { came.current = true; if (arrive.error || arrive.out) where.tidy(); if ('bad' in bad || (!me && (sent.get() || arrive.out))) setAsk(bad); return; }
    if (!me) {
      setAsk({ why: '有人邀你一起排行程，登入就能加入。', invite: arrive.join, ...bad });
      // 先講清楚是誰邀的、哪一份。連結已經收回的話，不要讓他白開一個帳號
      void api<{ title: string; by: string }>('join/' + encodeURIComponent(arrive.join)).then(i => setAsk(a => a && { ...a, why: `${i.by}邀你一起排「${i.title}」，登入就能加入。` }), e => { if (!(e instanceof Failed) || e.status !== 404) return; came.current = true; where.tidy(); setAsk(null); say(e.message); });
      return;
    }
    came.current = true; where.tidy(); void join(arrive.join);
  }, [ready, me, met, again, knock]);
  useEffect(() => { if (!open) stay({ draft }); }, [open, draft]);
  const renew = () => setAsk(a => a ?? { why: '登入過期了，再登入一次，新的修改才存得上去。' }); useEffect(() => { if (lapsed) renew(); }, [lapsed]);
  // 登出、換人了：打到一半的、問到一半的也是他的，不留給下一個人看
  const who = useRef((cloud.likely ?? was)?.id); useEffect(() => { const id = (me ?? cloud.likely ?? was)?.id, gone = who.current && who.current !== id; who.current = id; if (gone) { card.current = null; setDraft(''); } }, [me, was]);

  /** 正開著的那一份。剛離開的那份收掉之前可能又登記一次，所以要對代號，不然點回同一份會以為已經開著 */
  const now = useRef(open); now.current = open; const here = () => (now.current && session.current?.key === now.current.key ? session.current : null), at = () => here()?.id ?? now.current?.rec.id ?? '';
  const leave = () => { const s = here(), o = now.current; now.current = null; if (__ARTIFACT__ && s?.busy && o) setBehind(b => [...b, { ...o, id: s.id }]); else s?.leave(); };
  const start = (text: string) => { if (locked()) { setDraft(text); return; } setDraft(''); setOpen(opened({ rec: { id: newId(), updatedAt: 0, trip: null, messages: [], chips: [] }, first: text })); };
  const show = (rec: Rec) => { if (rec.id === here()?.id) return; leave(); const was = behind.find(o => o.id === rec.id); if (was) setBehind(b => b.filter(o => o !== was)); setOpen(was ?? opened({ rec: structuredClone(rec) })); };
  /** 沒寫成的那句放回首頁的輸入框，不用重打 */
  const home = () => { const left = here()?.left; if (left) setDraft(left); leave(); setOpen(null); };
  const say = useCallback<Say>((text, undo) => setToast(t => ({ n: (t?.n ?? 0) + 1, text, undo })), []); useEffect(() => { if (aside) say(ASIDE); }, [aside]); // 用 Google、LINE 登入回來的，不會經過 entered
  const toss = (r: Rec) => { setBehind(b => b.filter(o => o.id !== r.id)); say(`${r.by ? '退出' : '刪掉'}「${r.trip?.title ?? '行程'}」了`, store.toss(r.id)); };
  // 網址跟著開著的那份走；按上一頁、下一頁時反過來，畫面跟著網址走
  const seek = useRef(open || where.get() === resume.id ? '' : where.get()), nav = useRef(() => {}), first = useRef(true);
  nav.current = () => { if (ticket()) return; const id = where.get(); if (id === at() || id === (open?.rec.id ?? '')) return; const r = find(id); if (r) return show(r); const c = card.current; if (id && c?.ask && c.id === id) { leave(); const end = c.ask.messages.at(-1); setDraft(d => (end && d === textOf(end) ? '' : d)); return setOpen(asking(c)); } seek.current = id; home(); void look(); };
  useEffect(() => (__ARTIFACT__ ? undefined : where.watch(() => nav.current())), []);
  useEffect(() => { if (open) { seek.current = ''; where.open(open.rec.id); } else if (!seek.current) where.home(); }, [open]);
  /** 網址上寫的那份這台沒有：等雲端對過再找一次，還沒登入的先請他登入 */
  async function look() {
    const id = seek.current; if (!id || !ready || arrive.join || arrive.copy) return; let bad = ''; if (!find(id) && cloud.me) await pull().catch(e => { bad = e.message; }); if (seek.current !== id) return;
    const r = find(id); if (r) return show(r); if (cloud.conf && !cloud.me) return setAsk(a => a ?? { why: '登入才看得到這份行程。' }); if (bad) return say(bad); /* 沒問到，不知道還在不在：問到了會再找一次 */ seek.current = ''; where.home(); say('找不到這份行程，可能已經刪掉了');
  }
  useEffect(() => { void look(); }, [ready, me, met, missed]);
  // 換頁之後原本按的那顆已經不在了，焦點移到新的這一頁；電腦上剛送出第一句的話，留在輸入框可以接著打
  useEffect(() => { if (first.current) { first.current = false; return; } if (document.activeElement && document.activeElement !== document.body) return; document.querySelector<HTMLElement>(open?.first && matchMedia('(pointer:fine)').matches ? '#msg' : 'h1')?.focus({ preventScroll: true }); }, [open?.key]);
  /** 加入別人邀的那份講過話了。登入那邊晚一步才好的話，「已登入」不要蓋掉它 */
  const spoke = useRef(false); useEffect(() => { if (!me) spoke.current = false; }, [me]); const answer = (text: string) => { spoke.current = true; say(text); };
  async function join(token: string) { try { const { id } = await api<{ id: string }>('join/' + encodeURIComponent(token), 'POST', {}); await pull(); if (!store.get(id)) await pull(); /* 剛才那次可能是加入之前就出發的，裡面沒有這份 */ const r = store.get(id); if (r) { show(r); answer(`加入「${r.trip?.title ?? '行程'}」了，可以一起改`); } } catch (e) { answer((e as Error).message); } }
  /** 要登入才能用、又還沒登入：打開登入畫面 */
  const locked = () => { const no = !!conf?.login?.required && !cloud.me && !cloud.likely; if (no) setAsk({ why: '登入才能請 AI 排行程。' }); return no; };
  const entered = () => { setAsk(null); if (!spoke.current) say(cloud.aside ? ASIDE : '已登入'); }, /** 信裡的連結多半開在新的分頁，把要登入之前打的那句帶過來 */ use = (token: string) => { const said = sent.said(); void enter({ token }).then(() => { setDraft(d => d || said); entered(); }, e => setAgain(e.message)); };
  async function load(f: File | undefined) {
    if (!f) return;
    const s = await f.text(); let t: unknown = null;
    try { t = /^\s*[{[]/.test(s) ? JSON.parse(s) : engine.extractTripData(s); } catch { /* 下面會講 */ }
    // 「下載我的資料」拿到的檔，裡面是很多份
    const many = isObj(t) && Array.isArray(t.trips) ? t.trips.flatMap(x => { const trip = isObj(x) ? asTrip(x.trip) : null; return trip ? [{ ...(x as { money?: unknown; messages?: unknown }), trip }] : []; }) : [];
    if (many.length) { let ok = true; for (const x of many) { const id = newId(); ok = store.save({ id, updatedAt: 0, trip: x.trip, messages: asChat(x.messages), chips: [] }) && ok; restore(id, x.money, String((t as { me?: { id?: string } }).me?.id)); } if (cloud.me) void pull().catch(() => {}); return say(ok ? `匯入了 ${many.length} 份行程` : FULL); }
    if (isObj(t) && Array.isArray(t.days) && t.days.length > MOST) return say(`這份有 ${t.days.length} 天，最多只能放 ${MOST} 天。拆成兩份再匯入`);
    const trip = asTrip(t); if (!trip) return say('這個檔案裡找不到行程資料，請選之前匯出的網頁檔或 trip.json');
    const rec: Rec = { id: newId(), updatedAt: 0, trip, messages: [], chips: ['幫我檢查這份行程', '第二天鬆一點'] }, ok = store.save(rec); show(rec); say(ok ? '匯入好了' : FULL);
  }
  const extras = {
    web: canWeb ? { on: web, toggle: () => { ls.set('tpw:web', web ? '0' : '1'); setWeb(!web); } } : null,
    models: conf ? { list: conf.models, value: model, set: (m: string) => { ls.set('tpw:model', m); setModel(m); } } : null,
  };
  const top = (cls: string, l: ReactNode, c: ReactNode, r: ReactNode) => <header className={'top' + cls}><div className="l">{l}</div><div className="c">{c}</div><div className="r">{r}{__ARTIFACT__ && <><claude-people /><claude-comment /><claude-share /></>}</div></header>;
  const composer = <Composer value={draft} onChange={setDraft} onSend={t => slide('push', () => start(t))} busy={false} placeholder="例如：台南三天兩夜，想吃小吃" focusKey={focusKey} {...extras} />;
  const pick = () => file.current!.click();
  /** 存不好的時候，掛在最上面講的，一次一件。登入了又有網路的話，雲端有一份，這台存不下沒關係 */
  const cutoff = offline || away, bad = stuck && (!me || cutoff) ? stuck : !cutoff && full, warn = bad ? <div className="banner" role="alert">{bad}</div> : ready && !me && was && !cutoff ? <div className="banner" role="alert">登入過期了，新的修改只留在這台裝置上。{open && <button className="link" type="button" aria-haspopup="dialog" onClick={renew}>登入</button>}</div> : null; // 首頁右上角本來就有「登入」

  return <Said value={toast?.text ?? ''}>
    {[...behind, ...(open ? [open] : [])].map(({ key, ...o }) => <Workspace key={key} tag={key} {...o} hidden={key !== open?.key} onDone={(id, ok) => { if (ok) setBehind(b => b.filter(x => x.key !== key)); say(`「${store.get(id)?.trip?.title ?? '行程'}」${ok ? '寫好了' : '沒寫完'}`); }} wide={wide} model={model} locked={locked} onLogin={why => setAsk({ why })} warn={warn} onGone={(why, stay) => { if (!stay) store.drop(o.rec.id); home(); if (why !== '') say(why ?? '這份行程已經被刪掉，或你不在共編名單裡了'); }} onAgain={id => { const r = store.take(id), { tab, draft } = snap.current; if (r) setOpen(opened({ rec: structuredClone(r), tab, draft })); }} web={web && canWeb} canSave={canSave} extras={extras} toast={say} session={session} onState={s => { stay(s); if (s.id) where.open(s.id); }}
      bar={b => {
        const out = __ARTIFACT__ ? '匯出' : '分享', name = <h1 tabIndex={-1} title={b.title}>{b.title}</h1>, share = b.share && (small ? <button className="icon" type="button" aria-label={out} title={out} aria-haspopup="dialog" onClick={b.share}><Icon n={__ARTIFACT__ ? 'down' : 'share'} /></button> : <button className="act out" type="button" aria-haspopup="dialog" onClick={b.share}>{out}</button>);
        return top(small ? ' slim' : '', <><button className="icon back" type="button" aria-label="回首頁" title="回首頁" onClick={() => slide('pop', home)}><Icon n="back" /></button>{!small && name}</>, small ? name : <Tabs {...b} wide={wide} />,
          <>{b.people.length > 0 && <span className="here" aria-label="也在看的人">{b.people.slice(0, 3).map(x => <Face key={x.id} who={x} />)}</span>}{share}</>);
      }} foot={b => small && <Tabs {...b} wide={wide} low />} />)}
    {!open && <>{top(' plain', <p className="logo"><img src={LOGO} alt="" />TripCraft</p>, null, me ? <button className="icon" type="button" aria-label={`帳號：${me.name}`} aria-haspopup="dialog" onClick={() => setAcct(true)}><Face who={me} /></button> : conf?.login && ready && <button className="act" type="button" aria-haspopup="dialog" onClick={() => setAsk({})}>登入</button>)}
        <main className="app" data-mode="home"><section className="chat" aria-label="開始排行程">
          {offline || away ? <div className="banner">{offline ? '沒有網路' : `連不到主機${tailnet ? '，看一下 Tailscale 有沒有連上' : ''}`}。行程照樣能看、能改。</div> : down && <div className="banner">AI 連不上，行程照樣能看、能改。{!conf?.hosted && '在主機上跑 npm run doctor 看得到原因。'}</div>}
          {warn}
          <Home reach={conf?.reach} missed={!!me && missed} onAsk={t => slide('push', () => start(t))} onOpen={r => slide('push', () => show(r))} onDrop={toss} onImport={pick} onPaste={() => { setDraft(PASTE); setFocus(k => k + 1); say('貼在後面再送出'); }} note={(__ARTIFACT__ ? !loaded : !ready) || me || was || synced ? '' : `${conf?.login ? '還沒登入，' : ''}行程只存在這台${fades ? '，一個禮拜沒打開可能會被瀏覽器清掉' : ''}`} composer={wide ? composer : undefined} />
          {!wide && composer}
        </section></main></>}
    {acct && me && <Sheet title="帳號" corner onClose={() => setAcct(false)}><Account me={me} toast={say} onOut={() => setAcct(false)} /></Sheet>}
    {ask && <Login {...ask} conf={conf?.login} said={open ? '' : draft} onClose={() => { setAsk(null); if (seek.current) { seek.current = ''; where.home(); } if (arrive.join && !came.current) { came.current = true; where.tidy(); } }} onDone={entered} />}
    {key && <Drop say={`用 ${key.email} 登入？`} no="取消" yes="登入" fine onNo={() => { setKey(null); setKnock(k => k + 1); }} onYes={() => { setKey(null); if (me) home(); use(key.token); }}>{me ? `現在是 ${me.email}，會先登出。${key.owe ? '有修改還沒存上雲端，登出就不見了。' : ''}` : '不是你的信箱就按取消。'}</Drop>}
    <input type="file" id="file" ref={file} hidden accept=".html,.htm,.json,text/html,application/json" onChange={e => { void load(e.target.files?.[0]); e.target.value = ''; }} />
    <p className="sr" role="status">{toast?.text}</p>
    {toast && <Toast key={toast.n} {...toast} onEnd={() => setToast(t => (t === toast ? null : t))} />}
  </Said>;
}

/** 切換對話、行程、記帳。low 是手機最下面的分頁列，不然就是上面的分段控制。左右鍵也能換。電腦上對話一直都在，所以不列 */
function Tabs(p: { tab: Tab; dot: ReadonlySet<Tab>; setTab(t: Tab): void; wide: boolean; low?: boolean }) {
  const box = useRef<HTMLDivElement>(null), list = (Object.keys(TABS) as Tab[]).filter(t => t !== 'chat' || !p.wide), at = p.wide && p.tab === 'chat' ? 'trip' : p.tab;
  const move = (e: KeyboardEvent, i: number) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); const k = (i + d + list.length) % list.length; p.setTab(list[k]); (box.current!.children[k] as HTMLElement).focus(); };
  const all = <div className={p.low ? undefined : 'seg'} role="tablist" aria-label="切換" ref={box} style={{ '--n': list.length, '--i': list.indexOf(at) } as CSSProperties}>{list.map((t, i) => <button key={t} type="button" role="tab" aria-selected={at === t} aria-controls={'p-' + t} tabIndex={at === t ? 0 : -1} onKeyDown={e => move(e, i)} onClick={() => p.setTab(t)}>{p.low && <TabIcon n={t} on={at === t} />}{TABS[t]}{p.dot.has(t) && <span className="dot"><span className="sr">（有更新）</span></span>}</button>)}</div>;
  return p.low ? <nav className="tabs">{all}</nav> : all;
}

/** 手機換頁跟系統一樣：打開的從右邊蓋上來，回去的往右邊退出去。按上一頁、從左邊緣滑的時候瀏覽器自己會動，不走這裡 */
function slide(how: 'push' | 'pop', go: () => void) {
  if (!document.startViewTransition || !phone.matches || calm()) return go(); const el = document.documentElement; el.dataset.nav = how; const t = document.startViewTransition(() => flushSync(go)); t.ready.catch(() => {}); void t.finished.finally(() => { delete el.dataset.nav; });
}

/** 跟系統的標題列、分頁列一樣的小動作：內容捲到底下去了才露出那條線；手機打字時鍵盤會跳出來，分頁列收起來。
    打完晚一點再放回來：按「送出」時輸入框先失去焦點，分頁列馬上出現的話，手指放開會按到它。
    橫著捲的那幾排（跳到哪一天、選第幾天），用鍵盤走到只露一半的那一顆，瀏覽器不會自己捲，這裡補上 */
function chrome() {
  const el = document.documentElement, /* 面板裡的不算，分頁列本來就被它蓋住 */ typing = (n: EventTarget | null) => n instanceof HTMLElement && n.matches('textarea,input:not([type=checkbox],[type=date],[type=time],[type=file])') && !n.closest('dialog'); let t = 0;
  const down = (e: Event) => { const n = e.target; if (n instanceof HTMLElement && n.classList.contains('scroll-y')) n.toggleAttribute('data-down', n.scrollTop > 0); }, on = (e: Event) => { if (!typing(e.target) || !matchMedia('(pointer:coarse)').matches) return; clearTimeout(t); el.dataset.typing = ''; }, whole = (e: Event) => { const n = e.composedPath()[0], b = n instanceof HTMLElement && n.matches('button:focus-visible') ? n.parentElement : null; if (b && b.scrollWidth > b.clientWidth + 1) (n as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, off = () => { clearTimeout(t); t = window.setTimeout(() => { if (!typing(document.activeElement)) delete el.dataset.typing; }, 180); };
  const press = () => {}; // iPhone 的 Safari 要有人在聽 touchstart，按下去的樣子（:active）才會出現
  document.addEventListener('scroll', down, { capture: true, passive: true }); document.addEventListener('focusin', on); document.addEventListener('focusin', whole); document.addEventListener('focusout', off); document.addEventListener('touchstart', press, { passive: true });
  return () => { document.removeEventListener('scroll', down, { capture: true }); document.removeEventListener('focusin', on); document.removeEventListener('focusin', whole); document.removeEventListener('focusout', off); document.removeEventListener('touchstart', press); };
}

/** 放在最上層，面板開著的時候也看得到。能復原的留久一點。唸給讀螢幕的軟體聽的是畫面上另外一份一直都在的，這裡不要再唸一次 */
function Toast(p: { text: string; undo?: () => void; onEnd(): void }) {
  const el = useRef<HTMLDivElement>(null), end = useRef(p.onEnd); end.current = p.onEnd;
  useEffect(() => { const t = el.current!, stay = Math.max(p.undo ? 6000 : 3200, p.text.length * 160); t.showPopover?.(); const a = setTimeout(() => t.hidePopover?.(), stay), b = setTimeout(() => end.current(), stay + 220); return () => { clearTimeout(a); clearTimeout(b); }; }, []);
  return <div className="toast" ref={el} popover="manual" role="status" aria-live="off"><span>{p.text}</span>{p.undo && <button type="button" onClick={() => { p.undo!(); p.onEnd(); }}>復原</button>}</div>;
}

import { useChat } from '@ai-sdk/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { amend, asking, gist, hear as listen, known, lack, merge, need, propose, quizzed, rush, says, settle, wants, type Ask, type Heard } from '../shared/ask.ts';
import { askOf, didOf, fold, slim, textOf, type Msg } from '../shared/chat.ts';
import { clean, costs, type Gone, type Row } from '../shared/money.ts';
import { answer, resolve, sceneOf, type Talk } from '../shared/money-talk.ts';
import { flat } from '../shared/merge.ts';
import { adopt, sure, type Row as Fact } from '../shared/proof.ts';
import { act, applyOp, due, notes, offers, reach, restOf, resume, sum, tidy, todayISO, type Edit, type Op, type Trip } from '../shared/trip.ts';
import { rebook, strike } from '../shared/when.ts';
import { AskCard } from './Ask.tsx';
import { Before } from './Before.tsx';
import type { Choice } from './Check.tsx';
import { Live, useCloud, type Hear, type Person } from './cloud.ts';
import { Composer, type ComposerProps } from './Composer.tsx';
import { DayEditor } from './DayEditor.tsx';
import { feel } from './feel.tsx';
import { halt, hold, newRun, turn } from './follow.ts';
import { useGov } from './gov.ts';
import { lookUp } from './hours.ts';
import { Ledger } from './Ledger.tsx';
import { Log } from './Log.tsx';
import { fillRates, myId, newCard, put, rowsOf } from './money.ts';
import { Panels, type Pop } from './Panels.tsx';
import { heed, newId, store, type Rec, type Run, type Was } from './store.ts';
import { TripPane, type Focus } from './TripPane.tsx';
import { makeTransport } from './transport.ts';
import { calm, Empty, land, main, type Say } from './ui.tsx';

export type Session = { /** 是哪一次打開的 */ key: string; id: string; /** AI 正在寫 */ busy: boolean; /** 離開這份行程。自架版主機會繼續寫，回來再接上 */ leave(): void; /** 還沒得到回答、也還沒有行程可以存的那句話 */ left: string };
export type Tab = 'chat' | 'trip' | 'money';
/** 畫標題列、分頁列要知道的 */
export interface Chrome { title: string; tab: Tab; setTab(t: Tab): void; /** 哪些分頁有新東西 */ dot: ReadonlySet<Tab>; people: Person[]; /** 有行程才有得分享 */ share: (() => void) | null }
// 每種修改對應到行程頁的哪一塊
const BLOCK: Record<string, string> = { preTrip: '#pretrip', transport: '#transport', hotelAreas: '#hotels', budget: '#budget', reminders: '#todo', tips: '#tips', title: '.hero', destination: '.hero', startDate: '.hero' };
/** 這筆帳現在的樣子。匯率晚一點才補上，不算改過 */
const faceOf = (r?: Row) => flat({ ...r, m: 0, rate: 0 });
function blockOf(op: Op): Omit<Focus, 'at'> | null {
  if ('insert' in op || ('set' in op && op.set === 'day')) return { sel: '.day', i: Number(op.n) - 1 };
  return 'set' in op && BLOCK[op.set] ? { sel: BLOCK[op.set], i: 0 } : null;
}
/** 還沒有行程可以存的時候：問到一半的那張卡，或第一句就沒寫成。重新整理、切出去再回來都還在 */
export interface Quiz { messages: Msg[]; form: Heard; /** 問到的條件 */ trip?: Trip }
export function Workspace(p: { /** 這一次打開的代號 */ tag: string; /** 人先去看別的，留在背後把這輪寫完 */ hidden: boolean; /** 在背後寫完了。ok 是 false 就是寫到一半出錯，留著等他回來看 */ onDone(id: string, ok: boolean): void; rec: Rec; first?: string; draft?: string; /** 上次那張卡填到哪裡 */ form?: Heard; /** 重新整理之前在看哪一頁 */ tab?: Tab; wide: boolean; model: string; web: boolean; canSave: boolean; /** 主機接了地圖，查得到幾點開 */ canLook: boolean; /** 主機接了天氣 */ canSky: boolean; /** 主機有觀光署的景點資料 */ canGov: boolean; extras: Pick<ComposerProps, 'web' | 'models'>; toast: Say; bar(o: Chrome): ReactNode; /** 手機最下面的分頁列 */ foot(o: Chrome): ReactNode; /** 要登入才能用、又還沒登入時，打開登入畫面並回 true */ locked(): boolean; onLogin(why: string): void; /** 這一頁不能再開著了。why 是要跟他講的話，空的就不用講。stay：存在這台的那份留著，不是刪掉 */ onGone(why?: string, stay?: boolean): void; /** 照這台存的重新打開這一份 */ onAgain(id: string): void; /** 存不好的時候，掛在最上面講的 */ warn: ReactNode; session: { current: Session | null }; onState(s: { id: string | null; draft: string; tab: Tab; ask?: Quiz }): void }) {
  const [trip, setTripState] = useState<Trip | null>(() => (p.rec.trip ? tidy(structuredClone(p.rec.trip)) : null));
  const [chips, setChips] = useState(p.rec.chips), [example, setExample] = useState(!!p.rec.example || !!p.rec.run?.example), [status, setStatus] = useState(''), [lost, setLost] = useState(false), [cut, setCut] = useState(false), [expect, setExpect] = useState(p.rec.run?.expect ?? 0);
  const [tab, setTab] = useState<Tab>(p.tab ?? (p.rec.trip?.days.length && !p.first && !p.draft && !p.rec.run ? 'trip' : 'chat')), [dot, setDot] = useState(false), [coin, setCoin] = useState(false);
  const [pop, setPop] = useState<Pop>(''), /** 檢查的面板先看哪一處 */ [seek, setSeek] = useState(''), [draft, setDraft] = useState(p.draft ?? ''), [pick, setPick] = useState<string | null>(null), [focusKey, setFocus] = useState(0), [form, setForm] = useState<Heard>(p.form ?? {}), /** 另一個分頁正在請 AI 改這一份 */ [apart, setApart] = useState(false);

  // 串流的回呼要讀寫「現在」的行程，不能等 React 重畫，所以真正的狀態放在 ref，畫面跟著它走
  const id = useRef(p.rec.example ? newId() : p.rec.id), live = useRef(trip), /** 這輪動過什麼，照順序 */ touched = useRef<string[]>([...(p.rec.run?.did ?? [])]), undo = useRef(new Map<string, Was>()), before = useRef<Was>(p.rec.run?.before ?? { trip, example }), /** AI 在寫的時候別人也改了 */ mixed = useRef(false);
  // 主機正在寫的那一輪。每套用一個修改就記一次，頁面被關掉再打開也接得回去
  const run = useRef<Run | null>(p.rec.run ?? null), away = useRef(false), free = useRef<(() => void) | null>(null);
  // 改既有的行程時帶使用者看改了哪裡：有動到某一天就看那天，沒有才看其他區塊。第一次排不捲，讓他從頭看
  const [focus, setLook] = useState<Focus | null>(null), look = useRef<{ /** 這一輪是整趟一起排，或接著排 */ fresh: boolean; at: Omit<Focus, 'at'> | null; n: number }>({ fresh: p.rec.run?.fresh ?? !p.rec.trip?.days.length, at: null, n: 0 });
  const lookAt = (b: Omit<Focus, 'at'>) => setLook({ ...b, at: ++look.current.n });
  const setTrip = useCallback((t: Trip | null) => { live.current = t; setTripState(t); }, []);
  const props = useRef(p); props.current = p;
  const state = useRef({ chips, example }); state.current = { chips, example };
  const mark = (messages?: Msg[]) => { const r = run.current; if (!r) return; Object.assign(r, { did: [...touched.current], says: noted.current.says, example: state.current.example }); store.keep({ id: id.current, trip: live.current, chips: state.current.chips, run: { ...r }, messages }); };
  /** 送出去的那一刻，帳本長怎樣。模型回的是編號和名字，要照那時候的對回來 */
  const scene = useRef(p.rec.run?.book ?? null), noted = useRef<{ says: string[]; back: Map<string, Row | null> }>({ says: p.rec.run?.says ?? [], back: new Map() }), unbook = useRef(new Map<string, { back: Map<string, Row | null>; /** 記完當時的樣子 */ face: Map<string, string> }>()), last = p.rec.messages.at(-1), asked = useRef(p.rec.run && last ? textOf(last) : '');
  const transport = useMemo(() => makeTransport(() => { scene.current = live.current?.days.length && !state.current.example ? sceneOf(rowsOf(id.current), live.current, myId(id.current)) : null; return { id: id.current, trip: live.current, model: props.current.model, web: props.current.web, money: scene.current?.scene ?? null, run: run.current }; }, m => { if (run.current) run.current.book = scene.current; mark(m); }, () => run.current), []);
  /** 模型聽懂的帳，在這裡算好寫進帳本 */
  const book = (t: Talk) => {
    const s = scene.current; if (!s) return; const rows = rowsOf(id.current), me = myId(id.current), o = resolve(t, { rows, me, trip: live.current, ...s, text: asked.current, newId: newCard }), { says, back } = noted.current;
    for (const x of [...o.put.map(c => c.id), ...o.drop]) if (!back.has(x)) back.set(x, rows.find(r => r.id === x) ?? null);
    put(id.current, ...o.put, ...o.drop.map((x): Gone => ({ id: x, gone: true }))); if (o.put.some(c => c.k === 'cost' && c.rate === null)) void fillRates(id.current);
    says.push(...o.says, ...(o.ask ? [answer(rowsOf(id.current), me, o.ask, live.current)] : []), ...(o.blank ? [`「${o.blank.name}」多少錢？沒聽清楚，再說一次，或到記帳頁按「記一筆」。`] : []));
  };

  const chat = useChat<Msg>({
    id: p.rec.id, messages: p.rec.messages, transport,
    onData: d => {
      if (away.current) return; // 人走了才到的不要套，也不要記，回來會重收
      if (d.type === 'data-status') { if (d.data) setStatus(d.data); return; }
      if (d.type === 'data-lost') return setLost(d.data);
      if (run.current && (d.type === 'data-money' || d.type === 'data-op')) run.current.n++;
      if (d.type === 'data-money') { book(d.data); return mark(); }
      if (d.type !== 'data-op') return;
      if ('reset' in d.data) look.current.fresh = true;
      if ('chips' in d.data) { const c = d.data.chips.filter(x => typeof x === 'string').slice(0, 4); state.current.chips = c; setChips(c); return mark(); }
      const r = applyOp(live.current, d.data); if (!r) return mark();
      if (r.expect) { setExpect(r.expect); if (run.current) run.current.expect = r.expect; }
      if (r.label) touched.current.push(r.label);
      if (past.current.length) { past.current = []; setSteps(0); } // 「自己排」的復原是整份換回去，AI 改過的也會不見
      setExample(false); state.current.example = false; setTrip(r.trip); link.current?.push(d.data, run.current ? `${run.current.id.slice(0, 8)}:${run.current.n}` : undefined); /* 代號會給一起編輯的人看到，不能放整個：沒登入時開始的那一輪，拿得出來就能看、能停 */ mark();
      const b = look.current.fresh ? null : blockOf(d.data);
      if (b && look.current.at?.sel !== '.day') { look.current.at = b; if (b.sel === '.day') lookAt(b); }
    },
    onFinish: ({ message, messages, isError, isAbort }) => {
      if (away.current) return; // 人先離開，主機還在寫
      const total = run.current?.expect ?? 0; run.current = null; free.current?.();
      setExpect(0); setStatus(''); setLost(false);
      if (look.current.at && look.current.at.sel !== '.day') lookAt(look.current.at);
      // AI 把每一天都拿掉了：原本的放回去。照空的存，這一份（連對話和帳）就會當成沒排成，從這台收掉
      const old = before.current; if (old.trip?.days.length && !live.current?.days.length) { setTrip(old.trip); setExample(old.example); state.current.example = old.example; link.current?.push({ reset: true, value: old.trip }); touched.current = []; }
      const n = noted.current; if (n.says.length) {
        if (n.back.size) { const rows = rowsOf(id.current); unbook.current.set(message.id, { back: n.back, face: new Map([...n.back.keys()].map(k => [k, faceOf(rows.find(r => r.id === k))])) }); }
        messages = messages.map(m => (m.id === message.id ? { ...m, parts: [...m.parts.filter(p => p.type !== 'data-cost'), { type: 'data-cost' as const, data: n.says.join('\n') }] } : m)); tell(messages);
      }
      // 整趟一起排的，還沒排完就停了：講清楚排到哪，接著排的那句也先寫好，按一下就送
      const t = live.current, whole = look.current.fresh && !!t, done = didOf(message), part = whole ? reach(t, total, !done) : done || notes(touched.current, old.trip?.days.length ?? 0); if (whole) offer(part, !isError);
      if (isError) feel('no'); else if (!isAbort && (touched.current.length || n.back.size)) feel('done'); // 只是回答問題、自己按停止的不用
      if (props.current.hidden) setTimeout(() => props.current.onDone(id.current, !isError)); if (!touched.current.length) { save(messages); return; }
      if (!mixed.current) undo.current.set(message.id, before.current); // 混著別人改的，退回去會連別人的一起退掉
      // 中途停止或斷線時伺服器來不及寫摘要，用畫面這邊記到的補上
      const ms = part === done ? messages : messages.map(m => (m.id === message.id ? { ...m, parts: [...m.parts.filter(p => p.type !== 'data-did'), { type: 'data-did' as const, data: part }] } : m));
      if (ms !== messages) tell(ms);
      setDot(true); save(ms);
    },
  });
  const busy = chat.status === 'submitted' || chat.status === 'streaming', /** 現在不能改 */ held = busy || apart;
  /** 拿來看的：疊上觀光署現在怎麼寫。要改的時候改 live 那一份 */ const shown = useGov(id.current, trip, p.canGov && !held && !example && !p.hidden);
  /** 現在的對話、現在能不能改。等主機的時候畫面重畫過好幾次，晚到的路線手上拿的是舊的那一次：照舊的存，別台剛聊的、剛送出去的就不見了 */
  const cur = useRef({ said: chat.messages, held }); cur.current = { said: chat.messages, held };
  const tell = (m: Msg[]) => { cur.current.said = m; chat.setMessages(m); }, swap = (m: Msg[], c: string[]) => { tell(m); state.current.chips = c; setChips(c); };
  const save = (messages = cur.current.said) => {
    if (away.current) return; // 離開之後才查到的路線，那時候可能已經刪掉、登出了
    store.save({ id: id.current, updatedAt: 0, trip: live.current, messages, chips: state.current.chips, example: state.current.example }, !!theirs.current);
    const r = store.get(id.current); if (!r) return; if (r.messages.some(m => !messages.some(x => x.id === m.id))) tell(r.messages); void link.current?.saved(r);
  };
  // 一起編輯：別人的修改進來就換上，復原紀錄作廢，免得把別人的也一起退掉
  const link = useRef<Live | null>(null), { me: self } = useCloud(), me = self?.id, [people, setPeople] = useState<Person[]>([]), [other, setOther] = useState(''), past = useRef<Trip[]>([]), [steps, setSteps] = useState(0), told = useRef(0);
  const hear = useRef<Hear>(null!); hear.current = {
    trip: (t, by) => { setTrip(t); mixed.current = true; undo.current.clear(); past.current = []; setSteps(0); setDot(true); if (!by) return; if (Date.now() - told.current > 4000) p.toast(`${by}改了行程`); told.current = Date.now(); },
    chat: (m, c) => { if (cur.current.held) return false; swap(m, c); return true; }, people: setPeople, busy: setOther, gone: p.onGone,
    money: (by, raw) => { const c = raw.map(clean).find(r => r?.k === 'cost'); if (!c || c.k !== 'cost' || c.mine) return; if (tab !== 'money') setCoin(true); if (Date.now() - told.current > 4000) p.toast(`${by}記了「${c.name}」`); told.current = Date.now(); },
  };
  useEffect(() => {
    if (__ARTIFACT__) return; const h = hear, r = store.get(id.current), now = r?.rev && r.trip ? tidy(structuredClone(r.trip)) : live.current;
    if (JSON.stringify(now) !== JSON.stringify(live.current)) setTrip(now); // 打開的這一瞬間，旁邊的分頁又改了：行程和還沒送的要拿同一刻的
    if (r && !run.current) { const m = fold(cur.current.said, r.messages); if (m.length !== cur.current.said.length) tell(m); }
    const l = (link.current = new Live({ ...(r ?? p.rec), id: id.current, trip: now }, { trip: (t, by) => h.current.trip(t, by), chat: (m, c) => h.current.chat(m, c), people: x => h.current.people(x), busy: x => h.current.busy(x), gone: (why, stay) => h.current.gone(why, stay), money: (by, rows) => h.current.money(by, rows) }));
    return () => { l.close(); link.current = null; setPeople([]); setOther(''); };
  }, [me]);
  // 同一台開兩個分頁，開著同一份：另一邊改了就換上。另一邊正在請 AI 改的話先等它，它要是被關掉了，換這邊接著收
  const theirs = useRef(''), shut = useRef(new AbortController());
  const wait = (run: string) => {
    if (theirs.current === run) return; theirs.current = run; setApart(true); const { signal } = shut.current;
    void turn(run, signal).then(() => { if (signal.aborted || theirs.current !== run) return; store.hear(id.current); /* 它最後存的那一筆，通知可能還在路上 */ if (theirs.current !== run) return; theirs.current = ''; if (store.get(id.current)?.run?.id === run) p.onAgain(id.current); else setApart(false); });
  };
  const same = useRef((_talk: boolean, _theirs: Edit[], _took: string[]) => {}); same.current = (talk, theirs, took) => {
    if (away.current) return; const r = store.get(id.current); if (!r) return p.onGone('這份行程在另一個分頁刪掉了'); const l = link.current, on = !!l?.rev, now = (r.rev && !on && l?.join(r)) || r.trip; /* 旁邊的分頁剛傳好：這邊 AI 還在寫也要接上，後面寫的才記得到 */ if (run.current) return; if (r.run) wait(r.run.id);
    if (r.rev && on) { l!.adopt(theirs, took); return void (talk && swap(r.messages, r.chips)); }
    swap(r.messages, r.chips); unbook.current.clear(); setCut(false); if (JSON.stringify(now) === JSON.stringify(live.current)) return; // 只是多聊了幾句，復原留著
    setTrip(now); undo.current.clear(); past.current = []; setSteps(0); setDot(true);
  };
  useEffect(() => { const off = __ARTIFACT__ ? undefined : heed((x, talk, theirs, took) => { if (x === id.current) same.current(talk, theirs, took); }); return () => { off?.(); shut.current.abort(); }; }, []);
  const undoBook = (mid: string) => {
    const u = unbook.current.get(mid); if (!u) return; unbook.current.delete(mid);
    // 後來又有人改過的不動，不然會把他改的蓋掉
    const rows = rowsOf(id.current), back = [...u.back].reverse(), mine = back.filter(([k]) => faceOf(rows.find(r => r.id === k)) === u.face.get(k)), stay = back.filter(x => !mine.includes(x)).flatMap(([k, old]) => { const r = rows.find(r => r.id === k) ?? old; return r && 'name' in r ? r.name : []; });
    put(id.current, ...mine.map(([k, old]): Row | Gone => old ?? { id: k, gone: true })); p.toast([mine.length > 0 && '已復原', stay.length > 0 && `「${stay.join('、')}」後來又改過，留著沒動`].filter(Boolean).join('。')); if (!mine.length) return;
    const ms = cur.current.said.map(m => (m.id === mid ? { ...m, parts: m.parts.map(x => (x.type === 'data-cost' ? { ...x, data: x.data.split('\n').map(l => (stay.some(s => l.includes(`：${s} `)) ? l : l.replace(/^(記好了|改好了|刪掉了)：/, '已復原：'))).join('\n') } : x)) } : m)); tell(ms); save(ms);
  };
  /** 停下來了，下一句先寫好。還差幾天的那句由 offers 照行程算；這裡放的是每天都有了、其他的還沒寫，或不知道總共幾天的。一天都還沒有就從頭來；是出錯的話，旁邊就有「再試一次」 */
  const offer = (part: string, calm: boolean) => { const t = live.current!, next = t.days.length ? (/^排到/.test(part) && !due(t) ? restOf(0) : '') : calm && t.brief ? '開始排' : ''; if (!next) return; const c = [next, ...state.current.chips.filter(x => x !== next)].slice(0, 4); state.current.chips = c; setChips(c); };
  /** 按停止：叫主機也停下來 */
  const stop = () => { if (run.current && !__ARTIFACT__) halt(run.current.id); void chat.stop(); };
  /** was 是動手之前的樣子，復原會回到這裡。more 是接著排：總共要排幾天，0 是還不知道 */
  const begin = (was = live.current, more: number | null = null) => { const have = live.current?.days.length ?? 0; noted.current = { says: [], back: new Map() }; before.current = { trip: was, example: state.current.example, chips: state.current.chips }; mixed.current = false; touched.current = []; look.current.fresh = !have || more !== null; look.current.at = null; setChips([]); setDot(false); setCut(false);
    const expect = more ?? (have ? 0 : live.current?.goal ?? live.current?.brief?.days ?? 0); setExpect(expect);
    const r: Run = { id: newRun(), n: 0, before: before.current, example: state.current.example, fresh: look.current.fresh, expect, did: [], says: [], book: null }; run.current = r; if (!__ARTIFACT__) void hold(r.id, true).then(f => { if (run.current === r && !away.current) free.current = f; else f?.(); }); // 輪到的時候已經寫完、走了，就馬上放
  };
  const say = (text: string) => { asked.current = text; setPick(null); setDraft(''); void chat.sendMessage({ text }); }, talk = (text: string) => { begin(); say(text); };
  /** 該問的問完了。條件和出發日先記進行程再開始排，模型才不會忘記，也不會自己改 */
  const go = (h: Heard, text: string) => { const was = live.current, ops = settle(h, todayISO()); setTrip(ops.reduce<Trip | null>((t, op) => applyOp(t, op)?.trip ?? t, was)); begin(was); ops.forEach(op => link.current?.push(op)); say(text); };
  const quiz = !trip?.days.length && !trip?.brief ? chat.messages.findLast(m => askOf(m)) : undefined;
  /** on 是針對哪一天、哪一站。不是從輸入框送的（行程頁、面板上的按鈕）講的是整趟，傳 null；那幾句是程式寫的，不從裡面聽條件 */
  const send = (t: string, on = pick, his = true) => {
    if (apart) return p.toast('等另一個分頁改完再送'); if (busy || p.locked()) return; const text = on ? `（針對${on}）${t}` : t, today = todayISO(), now = live.current;
    // 排好了：整趟的條件變了（多一個人、有人吃素）就記著，其他交給模型
    if (now?.days.length) {
      const value = his ? amend(now.brief ?? {}, text, today) : null, more = resume(text, now), ops: Op[] = [...(value ? [{ set: 'brief', value }] : []), ...(more && more !== now.goal ? [{ set: 'dayCount', value: more }] : [])]; // 以前的行程沒記總共幾天，聽出來就記著
      if (ops.length) { also(ops); setTrip(ops.reduce<Trip>((t, op) => applyOp(t, op)?.trip ?? t, now)); ops.forEach(op => link.current?.push(op)); } begin(now, more); return say(text);
    }
    const got = listen(text, today), told = rush(text) || (!asking(text) && Object.values(got).some(x => x !== ''));
    /** 前面只是打招呼、問問題的那幾句，認得的地名才算要去的 */
    const earlier = (t: string): Heard => { const x = listen(t, today); return wants(t, x) ? x : { ...x, where: known(t) }; };
    // 條件都有了，只是上次沒排成
    if (now?.brief) return told ? go(merge({ ...now.brief, ...(!now.brief.guess && { start: now.startDate }) }, got), text) : talk(text);
    const mine = chat.messages.filter(m => m.role === 'user').map(textOf), h = quiz ? merge(form, got) : [...mine.map(earlier), got].reduce(merge, {}), last = chat.messages.at(-1);
    const ask = (data: Ask[], line: string) => { setForm(h); setDraft(''); chat.setMessages([...chat.messages, { id: newId(), role: 'user', parts: [{ type: 'text', text }] }, { id: newId(), role: 'assistant', parts: [{ type: 'text', text: line }, { type: 'data-ask', data }] }]); };
    // 只問一次。問過了他講什麼就照什麼排，只有去哪不能替他猜。地點是在卡片上填的話，對話裡沒有，補進去
    if (quiz) return !told ? talk(text) : h.where === undefined && !rush(text) ? ask(lack(h), '記下了。想去哪？') : go(h, h.where && ![...mine, text].some(t => t.includes(h.where!)) ? `去${h.where}。${text}` : text);
    if (last?.role === 'assistant' && quizzed(textOf(last))) return told ? go(h, text) : talk(text);
    if (!wants(text, got)) return talk(text); const qs = need(text, h); if (!qs.length) return go(h, text);
    ask(qs, `${gist(h).length ? '再' : '先'}問你${qs.length > 1 ? '幾' : '一'}件事，就開始排。`);
  };

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return; const r = run.current; if (p.first) { started.current = true; send(p.first); }
    else if (r && __ARTIFACT__) { started.current = true; run.current = null; setCut(true); if (r.fresh && live.current?.days.length) offer(reach(live.current, r.expect, true), false); save(p.rec.messages); } // 這版是頁面自己在寫，頁面被關掉就斷了
    else if (r) { started.current = true; void hold(r.id).then(f => { if (!f) { run.current = null; wait(r.id); return same.current(true, [], []); } free.current = f; void chat.resumeStream(); }); }
    else if (last?.role === 'user') setCut(true); // 上次最後一句沒寫成
  }, []);
  const leave = () => { if (away.current) return; away.current = !__ARTIFACT__; free.current?.(); void chat.stop(); };
  const end = chat.messages.at(-1), left = !busy && !trip?.days.length && end?.role === 'user' ? textOf(end) : '';
  useLayoutEffect(() => { if (!p.hidden) p.session.current = { key: p.tag, id: id.current, busy, leave, left }; });
  useEffect(() => () => { leave(); away.current = true; }, []); // 不管怎麼被收掉的，都不要再改這台存的東西
  useEffect(() => { if (!p.hidden) p.onState({ id: example ? null : id.current, draft, tab, ...((quiz || left) && { ask: { messages: slim(chat.messages), form, ...(trip && { trip }) } }) }); }, [draft, example, trip, tab, p.hidden, form, quiz?.id, busy, left]);

  const doUndo = (mid: string) => {
    const u = undo.current.get(mid); if (!u || held) return;
    const none = !u.trip?.days.length || u.example; if (none && costs(rowsOf(id.current)).length) return p.toast('已經記了帳，不能退回空白');
    undo.current.delete(mid); const on = sum(live.current);
    setTrip(u.trip); setExample(u.example); setChips(u.chips ?? []); Object.assign(state.current, { example: u.example, chips: u.chips ?? [] });
    if (none) { store.remove(id.current); link.current?.blank(); } else { link.current?.push({ reset: true, value: u.trip, on }); save(); }
    p.toast('已復原');
  };
  /** 復原是把整份換回去。中間改過的條件、出發日、配色不是那一步的事，記著的那幾份也跟著改，不然會一起退掉。
   *  天數只記說好幾天，不能把那一份排好的砍掉；「查不到」只拿掉他剛說有的那幾個；哪一天的內容就是那一步，不動 */
  const also = (ops: Op[]) => {
    const now = live.current?.doubt ?? [], to = (t: Trip) => ops.reduce((t, op) => { if (!('set' in op) || op.set === 'day' || (op.set === 'dayCount' && t.days.length > Number(op.value))) return t; const had = op.set === 'doubt' && now.filter(x => !(op.value as string[]).includes(x)); return applyOp(t, had ? { set: 'doubt', value: (t.doubt ?? []).filter(x => !had.includes(x)) } : op)?.trip ?? t; }, t);
    past.current = past.current.map(to); undo.current.forEach(u => { if (u.trip?.days.length) u.trip = to(u.trip); });
  };
  /** 不經過 AI 的修改（出發日、配色、幾點開），走的是同一個 applyOp */
  const edit = (op: Op) => {
    const r = live.current && !cur.current.held ? act(live.current, op) : null; if (!r) return; also([op]);
    setTrip(r.trip); setExample(false); state.current.example = false; link.current?.push(op); save();
  };
  /** 自己拖拉、改時間：一次可能動到兩天，算一步，可以一步步復原。晚一點才查到的交通時間（more）不另外算一步，不然按「復原」退掉的是那一步，畫面上像沒反應 */
  const [hand, setHand] = useState(0);
  const byHand = (ops: Op[], saw = live.current, more = false): Trip | null => {
    // 拖到一半別人改了的話，他看到的跟現在的不一樣：只換他真的動過的
    if (cur.current.held || !live.current || away.current) return null; const was = live.current; let t = was, s = saw; const good = ops.filter(o => { const r = act(s, o), x = r && (saw === was ? r : applyOp(t, o)); if (r) s = r.trip; if (x) t = x.trip; return x; }); if (!good.length) return null;
    if (!more) { past.current = [...past.current.slice(-29), was]; setSteps(past.current.length); } undo.current.clear(); setTrip(t); setExample(false); state.current.example = false; good.forEach(o => link.current?.push(o)); save(); return t;
  };
  const back = () => { if (cur.current.held) return; const t = past.current.pop(), on = sum(live.current); if (!t) return; setSteps(past.current.length); setTrip(t); link.current?.push({ reset: true, value: t, on }); save(); };
  /** 換回主機留著的那一份 */
  const revert = (t: Trip) => { if (!byHand([{ reset: true, value: t }])) return p.toast('等 AI 寫完再換'); setPop(''); p.toast('換回去了', back); };
  /** 營業時間聽誰的：他說自己確認過了，或照查到的改。回怎麼反悔 */
  const onHours = (r: Fact, x: Choice) => {
    const t = live.current; if (!t || cur.current.held) return null; if (x === 'mine') { const was = r.p?.me ?? null; edit({ set: 'proof', value: sure(r, todayISO()) }); return () => edit({ set: 'proof', value: { [r.name]: { me: was } } }); }
    const { date, ...value } = adopt(t.days[r.n - 1], r); return byHand([{ set: 'day', n: r.n, value }]) ? back : null;
  };
  /** 沒照條件做的那幾句，他看過說這樣就好：不再提，也跟模型講。回怎麼反悔 */
  const onFine = (says: string[]) => { const put = (f: (a: string[]) => string[]) => { const b = live.current?.brief; if (b) edit({ set: 'brief', value: { ...b, fine: f(b.fine ?? []) } }); }; if (cur.current.held) return null; put(a => [...a, ...says]); return () => put(a => a.filter(x => !says.includes(x))); };
  /** 還照原本的日子寫的那一句，他看過說這樣就好：記成是照現在這一天寫的。訂好的說改好期了（move），就把寫的日子換過去；那天拿掉了，這一條也不要了（drop），就整條拿掉。回怎麼反悔 */
  const onLate = (s: string, how?: 'move' | 'drop') => { const t = live.current, was = t?.drift?.[s]; if (!t || !was || cur.current.held) return null; const r = how === 'move' ? rebook(t, s) : null, op = r ? r.op() : how === 'drop' ? strike(t, s) : null, ok: Op = { set: 'drift', value: { [s]: t.startDate ? [t.startDate, null, false] : null } }; /* 「13 號」搬到下個月還是 13 號，字不用換，不再提就好 */ if (op) return byHand(r?.same ? [op, ok] : [op]) ? back : null; edit(ok); return () => edit({ set: 'drift', value: { [s]: was } }); };
  /** 正在去地圖上查：查完幾處、總共幾處。面板關掉照樣查，AI 開始改、離開這一份就停 */
  const [looking, setLooking] = useState<[number, number] | null>(null), onLook = async () => { if (__ARTIFACT__ || looking) return; const why = await lookUp({ now: () => live.current, stop: () => away.current || cur.current.held, put: edit, step: (n, all) => setLooking([n, all]) }); if (away.current) return; setLooking(null); if (why) p.toast(why); };
  const picking = pick ? (/「/.test(pick) ? ['換成別的', '拿掉這站', '多留點時間', '附近有什麼好吃的'] : ['鬆一點', '多排一站', '換成雨天備案', '換個順序']) : null;
  const pickAt = (s: string) => { setPick(s); setTab('chat'); setFocus(k => k + 1); }, /** 行程頁、面板上的按鈕：替他說一句，講的是整趟 */ order = (t: string) => { setTab('chat'); send(t, null, false); }, lines = offers(trip, chips), /** 接著排的那一句，沒有要接的是空的 */ more = lines.find(c => resume(c, trip) !== null) ?? '';
  // 按正在看的那一頁：行程、記帳回到最上面，對話回到最後一句
  const see = (t: Tab) => { if (t === tab) { const b = document.querySelector(`#p-${t} .scroll-y`); b?.scrollTo({ top: t === 'chat' ? b.scrollHeight : 0, behavior: calm() ? 'auto' : 'smooth' }); } setTab(t); if (t === 'trip') setDot(false); if (t === 'money') setCoin(false); }, money = !!trip?.days.length && !example;
  const has = !!trip?.days.length; useEffect(() => { if (!has) setPop(''); }, [has]);
  const growing = busy && !p.wide && look.current.fresh && trip && expect > 1 ? { trip, total: Math.max(expect, trip.days.length) } : null;

  useEffect(() => { if (__ARTIFACT__ || p.hidden) return; document.title = trip?.title ? `${trip.title}｜TripCraft` : 'TripCraft'; return () => { document.title = 'TripCraft'; }; }, [trip?.title, p.hidden]);
  const idea = pick ? `${/「.+」/.exec(pick)?.[0] ?? pick}想怎麼改？` : !trip?.days.length ? (quiz ? '也可以打字：3/12，兩個人' : '例如：台南三天兩夜，想吃小吃') : money && trip.days.some(d => d.date === todayISO()) ? '想改哪裡？也能記帳：晚餐 1200' : '想改哪裡？例如第二天少一站';

  if (p.hidden) return null;
  const chrome: Chrome = { title: trip?.title || '新行程', tab, setTab: see, dot: new Set<Tab>([...(dot && tab === 'chat' && !p.wide ? ['trip' as const] : []), ...(coin && tab !== 'money' ? ['money' as const] : [])]), people, share: has ? () => setPop('out') : null };
  return <>
    {p.bar(chrome)}
    {p.warn}{(apart || other) && <div className="banner">{apart ? '另一個分頁正在請 AI 改行程，等它改完再動' : `${other}正在請 AI 改行程，等他改完再動`}</div>}
    <main className="app" data-mode="work" data-tab={tab}>
      <section className="chat" id="p-chat" role={p.wide ? undefined : 'tabpanel'} aria-label="對話">
        <Log messages={chat.messages} trip={trip} busy={busy} status={status} lost={lost} growing={growing} error={cut ? '剛才那句沒寫完。' : chat.error && (/[\u4e00-\u9fff]/.test(chat.error.message) ? chat.error.message : '連線斷了，剛才那句沒寫完。')} wide={p.wide} undoable={apart ? '' : [...undo.current.keys()].at(-1) ?? ''} onUndo={doUndo} onSeeTrip={() => see('trip')} unbook={new Set(apart ? [] : unbook.current.keys())} onUnbook={undoBook} onSeeMoney={() => see('money')} onRetry={look.current.fresh && more ? undefined : () => { if (held || p.locked()) return; begin(); asked.current = textOf(chat.messages.findLast(m => m.role === 'user')!); chat.clearError(); void chat.regenerate(); }}
          doubt={trip?.doubt ?? []} onSwap={a => send(`${a.map(x => `「${x}」`).join('')}查不到，換成查得到的地方`, null)}
          quiz={quiz && !busy ? <AskCard key={quiz.id} qs={askOf(quiz)!} h={form} set={setForm} onGo={() => { if (p.locked()) return; go(form, says(form, form.start ?? propose(form, todayISO()))); land(main); }} /> : null}
          intro={!p.rec.trip ? undefined : example ? '這是範例，想改什麼直接說。' : '行程讀進來了，想改什麼直接說。'} />
        <Composer value={draft} onChange={setDraft} onSend={send} onStop={stop} busy={busy} chips={busy ? [] : picking ?? lines} pick={pick} onUnpick={() => setPick(null)} focusKey={focusKey} placeholder={idea} {...p.extras} />
      </section>
      <TripPane id={id.current} trip={shown} visible={p.wide ? tab !== 'money' : tab === 'trip'} focus={focus} busy={held} expect={expect} example={example} canSave={p.canSave} under={hand > 0} opened={!!p.rec.trip?.days.length && !p.rec.example} onPick={pickAt} onHand={setHand} onSure={x => edit({ set: 'doubt', value: trip!.doubt!.filter(y => y !== x) })} canSky={p.canSky} onDodge={order} rest={!!more} onRest={() => order(more)} onEnough={() => { const all = trip!.goal!, n = trip!.days.length; edit({ set: 'dayCount', value: n }); offer(reach(live.current!, n, true), true); save(); p.toast(`這趟就排 ${n} 天`, () => edit({ set: 'dayCount', value: all })); }} onPop={(x, at = '') => { setSeek(at); setPop(x); }} toast={p.toast}
        before={!__ARTIFACT__ && trip && me && store.get(id.current)?.rev && store.get(id.current)?.role !== 'edit' ? <Before id={id.current} busy={held} onBack={revert} bare /> : null} />
      {money ? <Ledger id={id.current} trip={trip!} on={tab === 'money'} canSave={p.canSave} toast={p.toast} /> : <section className="money" id="p-money" role="tabpanel" aria-label="記帳"><Empty icon="money" title="還不能記帳">{example ? '這是範例，改成你的行程就能記。' : '行程排好就能在這裡記。'}</Empty></section>}
    </main>
    {p.foot(chrome)}
    {pop && has && <Panels key={pop} pop={pop} set={setPop} id={id.current} trip={shown!} busy={held} example={example} canSave={p.canSave} canLook={p.canLook} looking={looking} seek={seek} onLook={() => void onLook()} onHours={onHours} onFine={onFine} onLate={onLate} onLogin={p.onLogin} onEdit={edit} onAsk={order} onBack={revert} toast={p.toast} />}
    {hand > 0 && trip && <DayEditor trip={trip} now={() => live.current} n={Math.min(hand, trip.days.length)} busy={held} canUndo={steps > 0} onDay={setHand} onOps={byHand} onUndo={back} onClose={() => setHand(0)} toast={p.toast} />}
  </>;
}

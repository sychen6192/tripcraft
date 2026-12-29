import { useChat } from '@ai-sdk/react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { didOf, textOf, type Msg } from '../shared/chat.ts';
import { clean, costs, type Gone, type Row } from '../shared/money.ts';
import { answer, resolve, sceneOf, type Talk } from '../shared/money-talk.ts';
import { applyOp, check, lacking, tidy, todayISO, type Op, type Trip } from '../shared/trip.ts';
import { Live, useCloud, type Hear, type Person } from './cloud.ts';
import { Composer, type ComposerProps } from './Composer.tsx';
import { DayEditor } from './DayEditor.tsx';
import { Ledger } from './Ledger.tsx';
import { Log } from './Log.tsx';
import { fillRates, myId, newCard, put, rowsOf } from './money.ts';
import { newId, store, type Rec } from './store.ts';
import { TripPane, type Focus } from './TripPane.tsx';
import { makeTransport } from './transport.ts';

export type Session = { id: string; stop(): void };
export type Tab = 'chat' | 'trip' | 'money';
// 每種修改對應到行程頁的哪一塊
const BLOCK: Record<string, string> = { preTrip: '#pretrip', transport: '#transport', hotelAreas: '#hotels', budget: '#budget', reminders: '#todo', tips: '#tips', title: '.hero', destination: '.hero', startDate: '.hero' };
function blockOf(op: Op): Omit<Focus, 'at'> | null {
  if ('insert' in op || ('set' in op && op.set === 'day')) return { sel: '.day', i: Number(op.n) - 1 };
  return 'set' in op && BLOCK[op.set] ? { sel: BLOCK[op.set], i: 0 } : null;
}
export function Workspace(p: { rec: Rec; first?: string; draft?: string; wide: boolean; model: string; web: boolean; canSave: boolean; extras: Pick<ComposerProps, 'web' | 'models'>; toast(s: string): void; bar(o: { title: string; tab: Tab; setTab(t: Tab): void; /** 哪些分頁有新東西 */ dot: ReadonlySet<Tab>; /** 有行程才有得記帳 */ money: boolean; people: Person[] }): ReactNode; /** 要登入才能用、又還沒登入時，打開登入畫面並回 true */ locked(): boolean; onLogin(why: string): void; onGone(): void; session: { current: Session | null }; onState(s: { id: string | null; draft: string }): void }) {
  const [trip, setTripState] = useState<Trip | null>(() => (p.rec.trip ? tidy(structuredClone(p.rec.trip)) : null));
  const [chips, setChips] = useState(p.rec.chips), [example, setExample] = useState(!!p.rec.example), [status, setStatus] = useState(''), [expect, setExpect] = useState(0);
  const [tab, setTab] = useState<Tab>(p.rec.example || (p.rec.trip && !p.rec.messages.length) ? 'trip' : 'chat'), [dot, setDot] = useState(false), [coin, setCoin] = useState(false);
  const [draft, setDraft] = useState(p.draft ?? ''), [pick, setPick] = useState<string | null>(null), [focusKey, setFocus] = useState(0);

  // 串流的回呼要讀寫「現在」的行程，不能等 React 重畫，所以真正的狀態放在 ref，畫面跟著它走
  const id = useRef(p.rec.example ? newId() : p.rec.id), live = useRef(trip), touched = useRef(new Set<string>()), undo = useRef(new Map<string, { trip: Trip | null; example: boolean }>()), before = useRef<{ trip: Trip | null; example: boolean }>({ trip, example });
  // 改既有的行程時帶使用者看改了哪裡：有動到某一天就看那天，沒有才看其他區塊。第一次排不捲，讓他從頭看
  const [focus, setLook] = useState<Focus | null>(null), look = useRef<{ fresh: boolean; at: Omit<Focus, 'at'> | null; n: number }>({ fresh: true, at: null, n: 0 });
  const lookAt = (b: Omit<Focus, 'at'>) => setLook({ ...b, at: ++look.current.n });
  const setTrip = useCallback((t: Trip | null) => { live.current = t; setTripState(t); }, []);
  const props = useRef(p); props.current = p;
  const state = useRef({ chips, example }); state.current = { chips, example };
  /** 送出去的那一刻，帳本長怎樣。模型回的是編號和名字，要照那時候的對回來 */
  const scene = useRef<ReturnType<typeof sceneOf> | null>(null), noted = useRef<{ says: string[]; back: Map<string, Row | null> }>({ says: [], back: new Map() }), unbook = useRef(new Map<string, Map<string, Row | null>>()), asked = useRef('');
  const transport = useMemo(() => makeTransport(() => { scene.current = live.current?.days.length && !state.current.example ? sceneOf(rowsOf(id.current), live.current, myId()) : null; return { id: id.current, trip: live.current, model: props.current.model, web: props.current.web, money: scene.current?.scene ?? null }; }), []);
  /** 模型聽懂的帳，在這裡算好寫進帳本 */
  const book = (t: Talk) => {
    const s = scene.current; if (!s) return; const rows = rowsOf(id.current), me = myId(), o = resolve(t, { rows, me, trip: live.current, ...s, text: asked.current, newId: newCard }), { says, back } = noted.current;
    for (const x of [...o.put.map(c => c.id), ...o.drop]) if (!back.has(x)) back.set(x, rows.find(r => r.id === x) ?? null);
    put(id.current, ...o.put, ...o.drop.map((x): Gone => ({ id: x, gone: true }))); if (o.put.some(c => c.k === 'cost' && c.rate === null)) void fillRates(id.current);
    says.push(...o.says, ...(o.ask ? [answer(rowsOf(id.current), me, o.ask, live.current)] : []), ...(o.blank ? [`「${o.blank.name}」多少錢？沒聽清楚，再說一次，或到記帳頁按「記一筆」。`] : []));
  };

  const chat = useChat<Msg>({
    id: p.rec.id, messages: p.rec.messages, transport,
    onData: d => {
      if (d.type === 'data-status') { if (d.data) setStatus(d.data); return; }
      if (d.type === 'data-money') return book(d.data);
      if (d.type !== 'data-op') return;
      if ('reset' in d.data) look.current.fresh = true;
      if ('chips' in d.data) { setChips(d.data.chips.filter(x => typeof x === 'string').slice(0, 4)); return; }
      const r = applyOp(live.current, d.data); if (!r) return;
      if (r.expect) setExpect(r.expect);
      if (r.label) touched.current.add(r.label);
      setExample(false); state.current.example = false; setTrip(r.trip); link.current?.push(d.data);
      const b = look.current.fresh ? null : blockOf(d.data);
      if (b && look.current.at?.sel !== '.day') { look.current.at = b; if (b.sel === '.day') lookAt(b); }
    },
    onFinish: ({ message, messages }) => {
      setExpect(0); setStatus('');
      if (look.current.at && look.current.at.sel !== '.day') lookAt(look.current.at);
      const n = noted.current; if (n.says.length) {
        if (n.back.size) unbook.current.set(message.id, n.back);
        messages = messages.map(m => (m.id === message.id ? { ...m, parts: [...m.parts.filter(p => p.type !== 'data-cost'), { type: 'data-cost' as const, data: n.says.join('\n') }] } : m)); chat.setMessages(messages);
      }
      if (!touched.current.size) { save(messages); return; }
      undo.current.set(message.id, before.current);
      // 中途停止或斷線時伺服器來不及寫摘要，用畫面這邊記到的補上
      const ms = didOf(message) ? messages : messages.map(m => (m.id === message.id ? { ...m, parts: [...m.parts, { type: 'data-did' as const, data: [...touched.current].join('、') }] } : m));
      if (ms !== messages) chat.setMessages(ms);
      setDot(true); save(ms);
    },
  });
  const busy = chat.status === 'submitted' || chat.status === 'streaming';
  const save = (messages: Msg[]) => {
    if (!store.save({ id: id.current, updatedAt: 0, trip: live.current, messages, chips: state.current.chips, example: state.current.example })) p.toast('瀏覽器不讓網頁存檔，離開前記得先匯出');
    const r = store.get(id.current); if (r) void link.current?.saved(r);
  };
  // 一起編輯：別人的修改進來就換上，復原紀錄作廢，免得把別人的也一起退掉
  const link = useRef<Live | null>(null), me = useCloud().me?.id, [people, setPeople] = useState<Person[]>([]), [other, setOther] = useState(''), past = useRef<Trip[]>([]), [steps, setSteps] = useState(0), told = useRef(0);
  const hear = useRef<Hear>(null!); hear.current = {
    trip: (t, by) => { setTrip(t); if (!by) return; undo.current.clear(); past.current = []; setSteps(0); setDot(true); if (Date.now() - told.current > 4000) p.toast(`${by}改了行程`); told.current = Date.now(); },
    chat: (m, c) => { if (busy) return; chat.setMessages(m); setChips(c); }, people: setPeople, busy: setOther, gone: () => p.onGone(),
    money: (by, raw) => { const c = raw.map(clean).find(r => r?.k === 'cost'); if (!c || c.k !== 'cost' || c.mine) return; if (tab !== 'money') setCoin(true); if (Date.now() - told.current > 4000) p.toast(`${by}記了「${c.name}」`); told.current = Date.now(); },
  };
  useEffect(() => {
    if (__ARTIFACT__) return; const h = hear, l = (link.current = new Live({ ...(store.get(id.current) ?? p.rec), id: id.current, trip: live.current }, { trip: (t, by) => h.current.trip(t, by), chat: (m, c) => h.current.chat(m, c), people: x => h.current.people(x), busy: x => h.current.busy(x), gone: () => h.current.gone(), money: (by, rows) => h.current.money(by, rows) }));
    const r = store.get(id.current); if (me && r && !r.rev) void l.saved(r);
    return () => { l.close(); link.current = null; setPeople([]); setOther(''); };
  }, [me]);
  const undoBook = (mid: string) => {
    const back = unbook.current.get(mid); if (!back) return; unbook.current.delete(mid);
    put(id.current, ...[...back].reverse().map(([k, old]): Row | Gone => old ?? { id: k, gone: true })); p.toast('已復原');
    const ms = chat.messages.map(m => (m.id === mid ? { ...m, parts: m.parts.map(x => (x.type === 'data-cost' ? { ...x, data: x.data.replace(/^(記好了|改好了|刪掉了)：/gm, '已復原：') } : x)) } : m)); chat.setMessages(ms); save(ms);
  };
  const begin = () => { noted.current = { says: [], back: new Map() }; before.current = { trip: live.current, example: state.current.example }; touched.current = new Set(); look.current.fresh = !live.current?.days.length; look.current.at = null; setChips([]); setDot(false); };
  const send = (t: string) => { if (busy || p.locked()) return; begin(); const text = pick ? `（針對${pick}）${t}` : t; asked.current = text; setPick(null); setDraft(''); void chat.sendMessage({ text }); };

  const started = useRef(false);
  useEffect(() => { if (p.first && !started.current) { started.current = true; send(p.first); } }, []);
  useEffect(() => { p.session.current = { id: id.current, stop: () => void chat.stop() }; });
  useEffect(() => () => { p.session.current = null; }, []);
  useEffect(() => { p.onState({ id: example ? null : id.current, draft }); }, [draft, example, trip]);

  const doUndo = (mid: string) => {
    const u = undo.current.get(mid); if (!u) return;
    if ((!u.trip || u.example) && costs(rowsOf(id.current)).length) return p.toast('這份行程已經記了帳，退不回全新的。要重來就開一份新的');
    undo.current.delete(mid);
    setTrip(u.trip); setExample(u.example); state.current.example = u.example;
    if (!u.trip || u.example) { store.remove(id.current); link.current?.blank(); } else { link.current?.push({ reset: true, value: u.trip }); save(chat.messages); }
    p.toast('已復原到這次修改之前');
  };
  /** 不經過 AI 的修改（出發日、配色），走的是同一個 applyOp */
  const edit = (op: Op) => {
    const r = live.current && !busy ? applyOp(live.current, op) : null; if (!r) return;
    setTrip(r.trip); setExample(false); state.current.example = false; link.current?.push(op); save(chat.messages);
    if ('set' in op && op.set === 'startDate') { const n = check(r.trip).errors.filter(e => !lacking(e)).length; p.toast(n ? `改好了，但有 ${n} 處互相衝突` : '出發日改好了'); }
  };
  /** 自己拖拉、改時間：一次可能動到兩天，算一步，可以一步步復原 */
  const [hand, setHand] = useState(0);
  const byHand = (ops: Op[]): Trip | null => {
    if (busy || !live.current) return null; const was = live.current; let t = was; const good = ops.filter(o => { const r = applyOp(t, o); if (r) t = r.trip; return r; }); if (!good.length) return null;
    past.current = [...past.current.slice(-29), was]; setSteps(past.current.length); undo.current.clear(); setTrip(t); setExample(false); state.current.example = false; good.forEach(o => link.current?.push(o)); save(chat.messages); return t;
  };
  const back = () => { const t = past.current.pop(); if (!t || busy) return; setSteps(past.current.length); setTrip(t); link.current?.push({ reset: true, value: t }); save(chat.messages); };
  const picking = pick ? (/「/.test(pick) ? ['換成別的', '拿掉這站', '多留點時間', '附近有什麼好吃的'] : ['鬆一點', '多排一站', '換成雨天備案', '換個順序']) : null;
  const pickAt = (s: string) => { setPick(s); setTab('chat'); setFocus(k => k + 1); };
  const see = (t: Tab) => { setTab(t); if (t === 'trip') setDot(false); if (t === 'money') setCoin(false); }, money = !!trip?.days.length && !example;
  useEffect(() => { if (tab === 'money' && !money) setTab('trip'); }, [money]);

  return <>
    {p.bar({ title: trip?.title || 'TripCraft', tab, setTab: see, dot: new Set<Tab>([...(dot && tab === 'chat' && !p.wide ? ['trip' as const] : []), ...(coin && tab !== 'money' ? ['money' as const] : [])]), money, people })}
    <main className="app" data-mode="work" data-tab={tab}>
      <section className="chat" aria-label="對話">
        {other && <div className="banner">{other}正在請 AI 改行程，等他改完再動比較不會互相蓋掉。</div>}
        <Log messages={chat.messages} busy={busy} status={status} error={chat.error && (/[\u4e00-\u9fff]/.test(chat.error.message) ? chat.error.message : '連線斷了，剛才寫到一半。按「再試一次」接著排。')} wide={p.wide} undoable={new Set(undo.current.keys())} onUndo={doUndo} onSeeTrip={() => see('trip')} unbook={new Set(unbook.current.keys())} onUnbook={undoBook} onSeeMoney={() => see('money')} onRetry={() => { begin(); asked.current = textOf(chat.messages.findLast(m => m.role === 'user')!); chat.clearError(); void chat.regenerate(); }}
          intro={!p.rec.trip ? undefined : example ? '這是範例行程。想改什麼直接說，例如「第二天鬆一點」；也可以在行程裡按「改這站」，指定要動哪裡。你一改，就會另存成自己的行程。' : '行程讀進來了。想改什麼直接說，或在行程裡按「改這站」指定要動哪裡。'} />
        <Composer value={draft} onChange={setDraft} onSend={send} onStop={() => void chat.stop()} busy={busy} chips={busy ? [] : picking ?? chips} pick={pick} onUnpick={() => setPick(null)} focusKey={focusKey}
          placeholder={trip?.days.length ? money && trip.days.some(d => d.date === todayISO()) ? '想改哪裡？也能記帳：晚餐 1200 我付' : '想改哪裡？例如：第二天太趕，少一站' : '例如：台南三天兩夜，想吃小吃'} {...p.extras} />
      </section>
      <TripPane id={id.current} trip={trip} visible={p.wide ? tab !== 'money' : tab === 'trip'} focus={focus} busy={busy} expect={expect} example={example} canSave={p.canSave} onPick={pickAt} onHand={setHand} onLogin={p.onLogin} onEdit={edit} onAsk={t => { setTab('chat'); send(t); }} toast={p.toast} />
      {money && <Ledger id={id.current} trip={trip!} on={tab === 'money'} canSave={p.canSave} toast={p.toast} />}
    </main>
    {hand > 0 && trip && <DayEditor trip={trip} n={Math.min(hand, trip.days.length)} busy={busy} canUndo={steps > 0} onDay={setHand} onOps={byHand} onUndo={back} onClose={() => setHand(0)} toast={p.toast} />}
  </>;
}

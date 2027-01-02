import { useSyncExternalStore } from 'react';
import { fold, slim, stitch, type Msg } from '../shared/chat.ts';
import type { sceneOf } from '../shared/money-talk.ts';
import { tidy, type Edit, type Trip } from '../shared/trip.ts';
import type { Collection } from './claude.d.ts';
import { openCloud } from './platform.ts';

export interface Rec {
  id: string; updatedAt: number; trip: Trip | null; messages: Msg[]; chips: string[]; synced?: boolean; example?: boolean;
  // 以下是自架版登入後才有的，見 cloud.ts：雲端版號、對話存檔時間、我的身分、誰的行程、幾個人一起編、還沒送出的修改
  rev?: number; chatAt?: number; role?: 'owner' | 'edit'; by?: string; others?: number; pending?: Edit[]; /** 主機從備份還原過、忘了這一份：之前看過第幾版 */ seen?: number; /** 第一次存進這台時取的代號。刪掉又重新拿回來的會換一個 */ born?: string; /** 傳過了、還沒聽到主機說收到：傳的是哪個樣子（sum）。傳過不只一種就是 '-' */ gave?: string; /** 裡面有哪幾個修改，只記最近的。第一次還在傳的時候也記：旁邊的分頁接手，才知道自己改的哪些已經在裡面 */ took?: string[]; /** 對話還沒存上雲端 */ owe?: boolean;
  /** 主機正在寫、還沒收完的那一輪 */ run?: Run;
}
/** 動手之前的樣子，復原會回到這裡。chips 是那時候輸入框上面的幾句 */
export interface Was { trip: Trip | null; example: boolean; chips?: string[] }
/** 一輪寫到哪裡了。頁面被關掉再打開時，靠這個接回去：n 是已經套用過幾個修改，before 是動手之前的樣子 */
export interface Run { id: string; n: number; before: Was; example: boolean; fresh: boolean; expect: number; did: string[]; says: string[]; /** 送出去時的帳本，模型回的編號要照這個對 */ book: ReturnType<typeof sceneOf> | null }
/** 一份行程在這台分三筆存：行程、對話、正在寫的那一輪。兩個分頁開著同一份的時候各寫各動過的，才不會把另一邊剛收完的蓋回去 */
const KEY = 'tpw:trip:', CHAT = 'tpw:chat:', RUN = 'tpw:run:';
/** 行程頁上的勾選和打卡，一趟一份 */
export const PAGE_KEY = 'tpw:page:';
/** 帳本，一趟一本，見 money.ts */
export const MONEY_KEY = 'tpw:money:', MONEY_DOC = 'money-';
/** 出發前的預報，一趟一份，見 sky.ts */
export const SKY_KEY = 'tpw:sky:';
/** 觀光署寫著暫停開放的那幾站（gov.ts），也一樣 */
export const GOV_KEY = 'tpw:gov:';
/** 換人登入時，前一個人還沒存上雲端的。後面接他的代號。九十天沒再登入就清掉 */
const LEFT = 'tpw:left:', LONG = 90 * 86400_000;
/** 一個修改的代號 */
export const newKey = () => Math.random().toString(36).slice(2, 12);
export const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const ls = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* 沒有就算了 */ } },
};
const parse = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
/** 這個分頁最後讀到、或自己寫的那一筆。跟這台存著的不一樣，就是旁邊的分頁寫過、這邊還沒聽到 */
const last = new Map<string, string>(); export const unheard = (k: string) => ls.get(k) !== (last.get(k) ?? null), look = (k: string) => { const v = ls.get(k); if (v === null) last.delete(k); else last.set(k, v); return v; };

/** 這台現在是誰的：登入著的，或過期了還沒再登入的。on 是哪一次登入：登出又登入，東西是清掉重新拿的，跟換了人一樣 */
export const ME = 'tpw:me', WAS = 'tpw:was'; const holder = (): { id: string; on?: string } | null => parse(ls.get(ME)) ?? parse(ls.get(WAS));
/** 這個分頁手上的是誰的 */
let whose = holder(), /** 換過幾次手。沒登入變成登入的不算，東西是同一個人的 */ hand = 0;
const moved = () => { const h = holder(); return h?.id !== whose?.id || (!!h?.on && h.on !== whose?.on); };
/** 別的分頁換了人，這一頁還沒跟上：手機會把背景的分頁凍住，醒來才一次收到。這時候不能存也不能刪，會動到新的人的。本來沒登入的照樣能存，只有那個人登出時收走的不行 */
const stale = (id: string) => moved() && (!!whose || (told.has(id) && !ls.get(KEY + id) && !unsaved.has(KEY + id)));
/** 這一筆是哪一份行程的 */
const idOf = (k: string) => k.slice(k.indexOf(':', 4) + 1);

// 第一版 artifact 存的是 chat: [{role,text}]，讀進來時轉成現在的訊息格式。行程也整理過：欄位壞掉的那一份，不能讓整個首頁打不開
function upgrade(r: any): Rec | null {
  if (!r?.id || !(Array.isArray(r.trip?.days) || r.run)) return null; const list = (x: unknown): any[] => (Array.isArray(x) ? x : []);
  const messages: Msg[] = r.messages ?? list(r.chat).filter((m: any) => m.role !== 'note').map((m: any, i: number) => ({
    id: `${r.id}-${i}`, role: m.role, parts: [{ type: 'text', text: (m.pick ? `（針對${m.pick}）` : '') + m.text }, ...(m.did ? [{ type: 'data-did', data: m.did }] : [])],
  }));
  return { id: r.id, updatedAt: r.updatedAt ?? 0, trip: r.trip && tidy(r.trip), messages: list(messages), chips: list(r.chips), synced: r.synced, ...(r.rev && { rev: r.rev, chatAt: r.chatAt, role: r.role, by: r.by, others: r.others }), ...(r.took && { took: list(r.took) }), ...(r.rev && { ...(r.owe && { owe: true }), pending: r.pending && list(r.pending).map((o: any, i: number) => (o.k ? o : { ...o, k: r.sent && i < r.sent.n ? `${r.sent.key}:${i}` : `${r.updatedAt}:${i}` })) /* 舊版存的沒有代號，整批才有一個 */ }), ...(r.seen && { seen: r.seen }), ...(r.born && { born: r.born }), ...(r.gave && { gave: r.gave }), ...(r.run && { run: r.run }) };
}

const all = new Map<string, Rec>();
let cloud: Collection | null = null, loaded = false, /** 這台存不進去的原因。存得進去就清掉 */ stuck = '', snap = { list: [] as Rec[], cloud: false, /** 有沒有雲端，已經問清楚了 */ loaded, stuck };
const subs = new Set<() => void>();
/** 剛刪掉、還能復原的，和它的計時器。畫面上看不到，但什麼都還沒動：雲端的、分享的連結、帳本都還在 */
const bin = new Map<string, number>();
const changed = () => { snap = { list: [...all.values()].filter(r => !bin.has(r.id)).sort((a, b) => b.updatedAt - a.updatedAt), cloud: !!cloud, loaded, stuck }; subs.forEach(f => f()); };
/** 這台存不下的先留著，有空間了再存一次 */
const unsaved = new Map<string, string>();
/** 存在這台。存不進去就一直掛著講，不能說「存好了」。滿了和瀏覽器不給存，要做的事不一樣 */
export function stow(k: string, v: string) {
  if (stale(idOf(k))) { hooks.moved?.(); return true; } const ok = ls.set(k, v); if (ok) { unsaved.delete(k); last.set(k, v); } else unsaved.set(k, v); if (ok) for (const [a, b] of unsaved) if (ls.set(a, b)) { unsaved.delete(a); last.set(a, b); }
  const why = !unsaved.size || cloud ? '' : ls.set('tpw:try', '1') ? '這台裝置存不下了，新的東西離開就會不見。先匯出，或刪掉用不到的行程。' : '這台裝置不讓網頁存檔，離開前先匯出。'; if (why !== stuck) { stuck = why; changed(); } return ok;
}
/** 再查就有的：存不下就算了，不用留著再試，也不用講 */
export const spare = (k: string, v: string) => { if (!stale(idOf(k))) ls.set(k, v); };
/** 跟這個分頁上次看到的一樣就不寫：多寫這一次，只會蓋掉旁邊的分頁剛存、這邊還沒聽到的 */
export const jot = (k: string, v: string) => (last.get(k) === v && !unsaved.has(k) && ls.get(k) !== null) || stow(k, v);
/** 從這台拿掉 */
export const unstow = (k: string) => { if (!stale(idOf(k))) { ls.del(k); last.delete(k); } unsaved.delete(k); };
const bare = ({ messages, chips, chatAt, owe, run, ...rest }: Rec) => JSON.stringify(rest);
/** 這個分頁最後看到的對話。沒變就不寫 */
const told = new Map<string, string>();
function chat(id: string) { const { messages, chips, chatAt, owe } = all.get(id)!, talk = JSON.stringify({ messages, chips, chatAt, owe }); if (talk === told.get(id)) return true; told.set(id, talk); return stow(CHAT + id, talk); }
const local = (id: string) => { const ok = jot(KEY + id, bare(all.get(id)!)); return chat(id) && ok; };
/** 這台存著的那一份 */
const read = (id: string) => { const r = parse(look(KEY + id)), said = look(CHAT + id), run = look(RUN + id), talk = r && said; if (talk) told.set(id, talk); return upgrade(r && { ...r, ...parse(talk), run: parse(run) ?? r.run }); };
const keys = () => { try { return Object.keys(localStorage); } catch { return []; } };
/** 這台存著的都讀進來。存不下、只在這一頁的比較新，不要換掉 */
function scan() { for (const k of keys()) if (k.startsWith(KEY) && !unsaved.has(k)) try { const r = read(k.slice(KEY.length)); if (!r) continue; all.set(r.id, r); if (!unsaved.has(MONEY_KEY + r.id)) hooks.shut?.(r.id); } catch { /* 這一份存壞了，別份照樣要打得開 */ } }

type Peer = (id: string, talk: boolean, theirs: Edit[], took: string[]) => void; const peers = new Set<Peer>();
/** 同一台開兩個分頁：另一個分頁動了哪一份，這邊要跟著換，不然之後存檔會把它蓋掉。talk 是對話也變了，theirs 是它還沒送上雲端的，took 是它知道主機收了的 */
export const heed = (f: Peer) => { peers.add(f); return () => { peers.delete(f); }; };
function other(id: string, gone: boolean, born?: string) {
  const mine = all.get(id), was = told.get(id), here = ls.get(KEY + id); if (!gone && mine && !here) { if (was) unsaved.set(CHAT + id, was); return; } // 行程存不下、只在這一頁裡：旁邊的分頁以為這段對話沒有主人，清掉了。不是刪掉，有空間了再一起存
  const r = gone && here && (born ? parse(here)?.born === born : mine && here === bare(mine)) ? null : read(id), held = !!hooks.held?.(id); // 那邊刪掉的同時，這邊剛好又存了一次：算刪掉。刪掉之後又重新拿回來的不算
  // 這邊也開著、又上了雲端的，行程由 cloud.ts 的 Live 管，這裡只換對話和寫到哪了
  if (mine && r && held) all.set(id, { ...mine, born: r.born, run: r.run, chatAt: r.chatAt, owe: r.owe, messages: r.messages, chips: r.chips });
  else if (r) all.set(id, r); else { if (!mine) return; store.drop(id); }
  if (mine?.rev && r?.rev && (mine.born ?? r.born) === r.born) { // 兩邊同一刻存，後寫的不知道這邊剛改了什麼、聊了什麼，蓋過去了：還沒送的補回去
    const says = mine.owe && !r.run ? stitch(r.messages, mine.messages) : r.messages, lost = held ? [] : (mine.pending ?? []).filter(o => !('seen' in o) && !r.took?.includes(o.k) && !r.pending?.some(x => x.k === o.k));
    if (says !== r.messages || lost.length) { const now = all.get(id)!; all.set(id, { ...(lost.length ? hooks.lay!(now, lost) : now), ...(says !== r.messages && { messages: slim(says), owe: true }) }); (lost.length ? local : chat)(id); }
  }
  changed(); peers.forEach(f => f(id, told.get(id) !== was, r?.pending ?? [], r?.took ?? []));
}
if (!__ARTIFACT__) addEventListener('storage', e => { const k = [KEY, CHAT, RUN].find(k => e.key?.startsWith(k)); if (k && !(whose && moved())) other(e.key!.slice(k.length), k === KEY && !e.newValue, k === KEY && !e.newValue ? parse(e.oldValue)?.born : undefined); });

// 同一份文件一次只寫一筆；寫的途中又改了，就再寫最新的那份
const jobs = new Map<string, { again: boolean }>();
/** 寫 artifact 的雲端文件。make 回 null 就是刪掉 */
export function writeDoc(id: string, make: () => object | null, done = () => {}) {
  if (!cloud) return;
  const busy = jobs.get(id); if (busy) { busy.again = true; return; }
  const job = { again: false }, d = make(); jobs.set(id, job);
  (d ? cloud.doc(id).set(d) : cloud.doc(id).delete())
    .then(done, (e: any) => { if (e?.code === 'invalid_argument' || e?.code === 'revoked') { cloud = null; changed(); } })
    .finally(() => { jobs.delete(id); if (job.again) writeDoc(id, make, done); });
}
const push = (id: string) => writeDoc(id, () => { const r = all.get(id); return r ? { ...r, synced: true } : null; }, () => { const r = all.get(id); if (r) { r.synced = true; local(id); } });

/** erase：雲端的也要刪（cloud.ts）。book、shut：讀到雲端的帳本、行程從這台拿掉（money.ts） */
export const hooks: { /** 要存的時候才發現這台換人了（cloud.ts） */ moved?: () => void; /** 刪掉還在寫的那份：叫主機停 */ halt?: (run: string) => void; erase?: (id: string) => void; book?: (docs: any[]) => void; shut?: (id: string) => void; /** 開著、又上了雲端的，行程由 cloud.ts 的 Live 管 */ held?: (id: string) => boolean; /** 還沒送的修改疊上去（cloud.ts） */ lay?: (r: Rec, more: Edit[]) => Rec; /** 旁邊的分頁記的帳，還沒聽到的現在就聽（money.ts） */ hear?: (id?: string) => void } = {};
export const store = {
  get: (id: string) => all.get(id),
  /** 先收起來，過幾秒才真的刪。回傳的函式是反悔 */
  toss(id: string) { const go = () => { if (bin.delete(id)) store.remove(id); }; clearTimeout(bin.get(id)); bin.set(id, window.setTimeout(go, 6500)); changed(); return () => { clearTimeout(bin.get(id)); if (bin.delete(id)) changed(); }; },
  /** 人要走了，收起來的現在就刪。回傳有沒有刪到 */
  sweep() { const ids = [...bin.keys()]; for (const id of ids) { clearTimeout(bin.get(id)); bin.delete(id); store.remove(id); } return ids.length > 0; },
  all: () => [...all.values()],
  /** 剛刪掉、還能復原的 */
  tossed: (id: string) => bin.has(id),
  /** 正在寫的那個分頁被關掉了，換這邊接：它最後存的整份拿來，連還沒送出去的修改 */
  take(id: string) { const r = read(id); if (r) { all.set(id, r); changed(); } return r; },
  /** 旁邊的分頁已經把這份傳上去了：接著用它存的那一份 */
  up(id: string) { return parse(ls.get(KEY + id))?.rev ? this.take(id) : null; },
  /** 照原樣寫進這台裝置，不送雲端。cloud.ts 用 */
  put(r: Rec) { all.set(r.id, { ...r, born: r.born ?? all.get(r.id)?.born ?? newKey() }); local(r.id); changed(); },
  /** 只記在這一頁：旁邊的分頁已經存了，不用再寫一次 */
  hold(r: Rec) { all.set(r.id, r); changed(); },
  /** 旁邊的分頁寫過、這一頁還沒聽到的，現在就聽。手機會把背景的分頁凍住，醒來先收到的可能是主機的回應，不是那邊的通知：照手上舊的存，會把那邊剛改、還沒送的蓋掉 */
  hear(id?: string) {
    if (__ARTIFACT__ || (whose && moved())) return;
    for (const x of id ? [id] : new Set([...all.keys(), ...keys().flatMap(k => (k.startsWith(KEY) ? k.slice(KEY.length) : []))])) {
      const was = last.get(KEY + x); if (unheard(KEY + x)) { const gone = !ls.get(KEY + x); other(x, gone, gone ? parse(was ?? null)?.born : undefined); } else if (was && (unheard(CHAT + x) || unheard(RUN + x))) other(x, false);
    }
    hooks.hear?.(id);
  },
  /** 這台換人了，這一頁手上的還是前一個人的 */
  get moved() { return moved(); }, get whose() { return whose; },
  /** 換過手的話，之前問主機的、晚一點才回來的，都不能再寫進這台 */
  get hand() { return hand; },
  /** 從現在起，手上的算是這台現在那個人的 */
  mine() { if (whose && moved()) hand++; whose = holder(); },
  /** 跟著換人：手上的放掉，照這台存著的重讀。本來沒登入的，存不下、只在這一頁的那幾份還是他的 */
  reload() {
    const guest = !whose; this.mine(); if (!guest) { bin.forEach(clearTimeout); bin.clear(); unsaved.clear(); stuck = ''; }
    for (const id of [...all.keys()]) if (!guest || !(unsaved.has(KEY + id) || ls.get(KEY + id))) { all.delete(id); told.delete(id); hooks.shut?.(id); } scan(); changed();
  },
  /** 有東西存不進這台，只在這一頁裡，重新載入就沒了 */
  get stuck() { return !!unsaved.size; },
  drop(id: string) { all.delete(id); told.delete(id); for (const k of [KEY, CHAT, RUN, PAGE_KEY, MONEY_KEY, SKY_KEY, GOV_KEY]) unstow(k + id); if (stuck) for (const [k, v] of [...unsaved]) stow(k, v); if (!unsaved.size) stuck = ''; hooks.shut?.(id); changed(); },
  /** 登出：都從這台拿掉。還在寫的叫主機停，寫完也沒有人收 */
  forget() { for (const t of bin.values()) clearTimeout(t); bin.clear(); for (const r of [...all.values()]) { if (r.run) hooks.halt?.(r.run.id); this.drop(r.id); } },
  /** 登入過期，換別人登入：這台的都是前一個人的，收走。還沒存上去的（owed）原封不動放在一邊，回傳有沒有 */
  park(who: string, owed: (r: Rec) => boolean) {
    scan(); const left: Record<string, string> = { ...parse(ls.get(LEFT + who))?.all }; // 旁邊的分頁剛改的，這邊可能還沒聽到
    for (const r of [...all.values()]) { if (owed(r)) for (const k of [KEY, CHAT, RUN, PAGE_KEY, MONEY_KEY]) { const v = unsaved.get(k + r.id) ?? ls.get(k + r.id); if (v) left[k + r.id] = v; } this.drop(r.id); }
    const some = Object.keys(left).length > 0; if (some) stow(LEFT + who, JSON.stringify({ at: Date.now(), all: left })); return some;
  },
  /** 他再登入了：放回來 */
  unpark(who: string) {
    const left = parse(ls.get(LEFT + who))?.all as Record<string, string> | undefined; if (!left) return; ls.del(LEFT + who); for (const [k, v] of Object.entries(left)) if (!ls.get(k)) stow(k, k.startsWith(KEY) ? JSON.stringify({ ...parse(v), born: newKey() }) : v);
    for (const k of Object.keys(left)) if (k.startsWith(KEY)) this.take(k.slice(KEY.length));
  },
  /** 主機還在寫的時候，每套用一個修改就記一次。只記在這台 */
  keep(r: Pick<Rec, 'id' | 'trip' | 'chips'> & { run: Run; messages?: Msg[] }) { const old = all.get(r.id); all.set(r.id, { updatedAt: Date.now(), born: newKey(), ...old, id: r.id, trip: r.trip, chips: r.chips, run: r.run, messages: r.messages ? slim(fold(old?.messages ?? [], r.messages)) : old?.messages ?? [], ...(r.messages && old?.rev && { owe: true }) }); local(r.id); stow(RUN + r.id, JSON.stringify(r.run)); changed(); },
  /** 回傳 false 代表哪裡都沒存成。apart：另一個分頁還在寫，它的進度不要動 */
  save(r: Rec, apart = false) {
    const run = apart ? all.get(r.id)?.run : undefined;
    if (r.example || !r.trip?.days.length) { if (all.get(r.id)?.run && !run) this.drop(r.id); return true; } // 只是問個問題，沒有排成行程就不留
    const old = all.get(r.id), messages = slim(fold(old?.messages ?? [], r.messages)), owe = !!old?.rev && JSON.stringify([messages, r.chips]) !== JSON.stringify([old.messages, old.chips]);
    all.set(r.id, { born: newKey(), ...old, run, id: r.id, updatedAt: Date.now(), trip: r.trip, messages, chips: r.chips, synced: old?.synced ?? false, ...(owe && { owe }) });
    const ok = local(r.id); if (!run && (last.has(RUN + r.id) || unsaved.has(RUN + r.id))) unstow(RUN + r.id); /* 沒看過的是旁邊的分頁剛開始寫的，不能拿掉 */ push(r.id); changed(); return ok || !!cloud;
  },
  /** 還沒傳過的也跟主機說一聲：說不定傳到了，只是回應掉在路上 */
  remove(id: string) { const run = all.get(id)?.run; if (run) hooks.halt?.(run.id); this.drop(id); push(id); if (__ARTIFACT__) writeDoc(MONEY_DOC + id, () => null); hooks.erase?.(id); },
  load: () => store.open().finally(() => { loaded = true; changed(); }),
  async open() {
    this.mine(); scan(); for (const k of keys()) { const x = [CHAT, RUN].find(x => k.startsWith(x)); if (x ? !ls.get(KEY + k.slice(x.length)) : k.startsWith(LEFT) && !(Date.now() - parse(ls.get(k))?.at < LONG)) ls.del(k); } // 行程已經不在的，對話不要留著
    changed();
    const col = await openCloud(); if (!col) return;
    const s = await Promise.race([col.get().catch(() => null), new Promise<null>(r => setTimeout(r, 10_000, null))]); if (!s) return;
    cloud = col;
    const seen = new Set<string>(), late: string[] = [];
    for (const d of s.docs) {
      const r = upgrade(structuredClone(d.data())); if (!r) continue;
      seen.add(r.id); const mine = all.get(r.id);
      if (!mine || mine.updatedAt < r.updatedAt) { all.set(r.id, { ...r, synced: true }); local(r.id); } else if (mine.updatedAt > r.updatedAt) late.push(r.id);
    }
    // 同步過、雲端卻沒有的，是在別的裝置刪掉了；沒同步過的補傳上去
    if (!s.metadata.fromCache) for (const [id, r] of [...all]) if (!seen.has(id)) { if (r.synced) this.drop(id); else late.push(id); }
    late.forEach(push); hooks.book?.(s.docs.map(d => d.data()).filter(d => d?.money)); changed();
  },
};
export const useStore = () => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => snap);

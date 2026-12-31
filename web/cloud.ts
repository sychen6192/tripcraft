// 自架版的雲端：登入、同步、共編。artifact 版不走這裡（它用 Claude 自己的帳號和資料庫）。
import { useSyncExternalStore } from 'react';
import { both, type Msg } from '../shared/chat.ts';
import { flat } from '../shared/merge.ts';
import { applyOp, sum, type Edit, type Op, type Trip } from '../shared/trip.ts';
import { hooks, ls, ME, MONEY_KEY, newId, newKey, PAGE_KEY, store, stow, WAS, type Rec } from './store.ts';

export interface Person { id: string; name: string; image?: string | null; role?: 'owner' | 'edit' }
export interface Me extends Person { email: string }
export interface LoginConf { required: boolean; /** 寄得出登入信 */ mail: boolean; /** 信裡放得了連結。放不了就只有數字 */ link: boolean; google: boolean; line: boolean; url: string | null; share: string | null }
interface State { me: Me | null; /** 從 Tailscale 進來，不用也不能登出 */ auto: boolean; conf: LoginConf | null; ready: boolean; /** 雲端存不下的原因。有字就是有修改還沒存上去 */ full: string; /** 登入失效了：太久沒來、在別台裝置登出、或被停用。不是自己按登出的 */ lapsed: boolean; /** 失效的是誰。他的行程還在這台，再登入或自己按登出才清掉 */ was: Pick<Me, 'id' | 'name' | 'email'> | null; /** 剛才換人登入，前一個人還沒存上去的收在一邊了 */ aside: boolean; /** 上次對雲端沒對成：手上的可能少了、舊了，過一會兒會再試 */ missed: boolean }
/** 主機給的整份。took 是裡面已經有哪幾個修改：有的其實早就收了，只是回應掉在路上，再套一次會把後來改的蓋掉 */
interface Whole { rev: number; trip: Trip; took?: string[]; /** 主機從備份還原過，這台的比較新：它什麼都還沒收，要先把這台的整份補回去 */ back?: boolean }
interface Full extends Whole { id: string; at: number; chatAt: number; messages: Msg[]; chips: string[]; role: 'owner' | 'edit' }

const saved = (k: string) => { try { return JSON.parse(ls.get(k) ?? 'null'); } catch { return null; } }; let state: State = { me: null, auto: false, conf: null, ready: false, full: '', lapsed: false, was: saved(WAS), aside: false, missed: false }; const subs = new Set<() => void>();
const set = (x: Partial<State>) => { state = { ...state, ...x }; subs.forEach(f => f()); };
export const useCloud = () => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => state);
/** 這台存的是誰的：登入的那個人，或過期了還沒再登入的 */
const owner = () => state.me?.id ?? state.was?.id ?? '';
let met = false;
export const cloud = { get me() { return state.me; }, get was() { return state.was; }, get aside() { return state.aside; }, get conf() { return state.conf; }, get ready() { return state.ready; }, /** 還沒問到是誰，不過這台有人登入著：先當作還是他，過期的話主機會說 */ get likely() { return state.ready ? null : kept(); }, /** 這次打開之後，有沒有真的連到過主機 */ get met() { return met; } };

/** 這個分頁的代號：自己送出去的修改，廣播時不用再收一次 */
export const cid = Math.random().toString(36).slice(2);
export class Failed extends Error { status: number; code: string; constructor(m: string, status: number, code = '') { super(m); this.status = status; this.code = code; } }
/** 正在送的有幾件 */ let sending = 0;
/** 回應到了，先看旁邊的分頁寫了什麼，再往下做 */
export const api = <T = any>(path: string, method = 'GET', body?: unknown, /** 頁面關掉也要送到 */ keepalive = false): Promise<T> => { const n = Number(method !== 'GET'); sending += n; return call<T>(path, method, body, keepalive).finally(() => { sending -= n; store.hear(); }); };
async function call<T>(path: string, method: string, body: unknown, keepalive: boolean): Promise<T> {
  // 等太久就當作連不上，不要讓按鈕一直轉。x-me 是這一頁以為自己是誰：別的分頁換人登入了、這一頁還不知道，主機就不會照做
  const me = state.me?.id, off = () => new Failed('連不上，檢查網路再試', 0), r = await fetch('./api/' + path, { method, credentials: 'same-origin', keepalive, signal: AbortSignal.timeout?.(30_000), headers: { ...(me && { 'x-me': me }), ...(body !== undefined && { 'content-type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) }).catch(() => { throw off(); });
  // 不是主機說的（飯店的登入頁、公司的防火牆塞回來的網頁）：當作沒連上，不能當成「刪掉了」「不收」。太大、太快的，誰說的都一樣
  const j = await r.json().catch(() => null); if ((typeof j !== 'object' || !j) && r.status < 500 && r.status !== 413 && r.status !== 429) throw off(); if (method !== 'GET' && path.startsWith('trips/')) fits(path, method, r.status === 413 ? j?.error ?? '太大了，雲端存不下，新的修改只留在這台裝置上。' : r.ok ? '' : null); if (r.status === 401 && state.me && state.conf && !path.startsWith('auth/')) void hello(state.conf); if (!r.ok) throw new Failed(j?.error ?? SAY[j?.code] ?? (r.status === 429 ? '試太多次了，等一分鐘再來' : j?.message) ?? '伺服器出錯了，等一下再試', r.status, j?.code); return j;
}
const SAY: Record<string, string> = {
  CODE_BAD: '數字不對', CODE_OLD: '這組數字過期了，再寄一次', LINK_OLD: '登入連結過期了，再寄一次', BLOCKED: '這個帳號停用了',
};

/** 哪幾個地方存不下。存進去了就拿掉；刪掉一份行程有空間了，全部重來 */
const tight = new Map<string, string>();
function fits(path: string, method: string, why: string | null) {
  if (why === null) return; if (why) tight.set(path, why); else if (method === 'DELETE') tight.clear(); else tight.delete(path);
  const full = [...tight.values()][0] ?? ''; if (full !== state.full) set({ full });
}
/** 主機說不行，再送也沒用的。沒登入、太快、存不下的，之後可能就行了，要留著再送 */
export const hopeless = (e: unknown) => e instanceof Failed && e.status >= 400 && e.status < 500 && ![401, 413, 429].includes(e.status);
/** 隔多久再送一次 */
export const again = (e: unknown) => (e instanceof Failed && e.status === 413 ? 60_000 : 5000);

/** 主機從備份還原過、或換成空的：它沒聽過這一份，不是刪掉了。ERA 是上次看到的資料庫代號，舊版的主機不會給，那就跟以前一樣當作刪掉了 */
const ERA = 'tpw:era', forgot = (e: unknown) => e instanceof Failed && e.code === 'LOST' && !!ls.get(ERA);

/** 帳本的那一半在 money.ts，由它掛上來：上了雲端、連上了、別人記了一筆、對一次、登出、主機換了資料庫要整本重對 */
export const books: { redo(): void; /** 這一本還有沒送上去的 */ owed(id: string): boolean; created(id: string): Promise<void>; hello(id: string, n: number): void; heard(id: string, d: { was: number; n: number; rows: unknown[] }): void; /** at 是主機那邊每一本到第幾版 */ sync(at: Map<string, number>): Promise<void>; left(me: string): void } = { redo() {}, owed: () => false, created: async () => {}, hello() {}, heard() {}, sync: async () => {}, left() {} };

// —— 登入 ——
const kept = (): Me | null => saved(ME); /** 登入、登出、換人，就加一 */ let turn = 0;
/** 哪一次登入。過期了再登入還是同一次，手上的接著用；登出過、換過人就是新的。舊版存的沒有，那就空著。
 *  新的用主機給的（on）：兩個分頁同時問到「登入了」，各取各的話，先寫的那一頁會以為自己登出又登入過，把開著的行程關掉 */
const stamp = (id: string, on = newKey()): string | undefined => { const h = saved(ME) ?? saved(WAS); return h?.id === id ? h.on ?? store.whose?.on : on; };
/** 別的分頁登入、登出、換人了，這一頁現在才知道：手上的放掉，照這台現在存的重來。
 *  看現在存的是誰、哪一次登入，不看通知裡寫的：睡著的分頁醒來才收到，中間可能換過好幾個人。東西由換人的那個分頁搬、刪，這邊再做一次，動到的會是新的人的 */
function follow(): boolean {
  if (!store.moved) return false; turn++; const me = kept(), was: State['was'] = me ? null : saved(WAS), guest = !store.whose; if (!me && !was) { empty(); store.reload(); return true; }
  const open = [...Live.on].filter(l => !guest || store.get(l.id)); store.reload(); tight.clear(); refused.clear(); set({ me, was, lapsed: !!was, full: '', aside: false, missed: false });
  for (const l of open) if (!guest || !store.get(l.id)) l.end('', true); return true;
}
/** 通知也可能沒來（被凍住、按上一頁回來的）：切回來、要存東西的時候再看一次 */
const catchUp = () => { if (follow() && state.me && state.conf) void hello(state.conf); store.hear(); };
hooks.moved = () => { setTimeout(catchUp); }; document.addEventListener('visibilitychange', () => { if (!document.hidden) catchUp(); }); addEventListener('pageshow', catchUp);
/** conf 是 null 代表這個網站沒開帳號功能；undefined 是連不上，先當作還是原本那個人，離線改的才記得要補上去 */
export async function hello(conf: LoginConf | null | undefined) {
  follow(); if (conf === undefined) return set({ me: kept(), ready: true });
  met = true; if (!conf) return set({ conf, ready: true }); if (ls.get(BYE) && !(await bye())) return set({ conf, me: null, ready: true });
  const at = turn, m = await api<{ user: Me | null; auto?: boolean; on?: string }>('me').catch(() => null); if (at !== turn || follow()) return hello(conf); // 問的時候登出、換人了：這個答案是之前的，當真的話，登出的人又跑回來
  if (!m) set({ conf, me: kept() }); else { const had = state.me ?? kept(), last = had ?? (saved(WAS) as State['was']), on = stamp((m.user ?? had)?.id ?? '', m.on); if (m.user) { ls.set(ME, JSON.stringify({ ...m.user, on })); ls.del(WAS); } else { if (had) ls.set(WAS, JSON.stringify({ id: had.id, name: had.name, email: had.email, on })); ls.del(ME); } const aside = !!m.user && shift(last, m.user); set({ conf, me: m.user, auto: !!m.auto, lapsed: !m.user && !!had, was: saved(WAS), aside }); if (m.user) await pull().catch(() => {}); }
  set({ ready: true });
}
/** 這台上次是別人：他的先收走，不能傳到這個人的帳號裡。還沒存上去的放在一邊，他再登入就接著存；回傳有沒有。信箱一樣就是同一個人，主機把他的帳號弄丟了、重新開的，東西都留著 */
function shift(last: State['was'], now: Me): boolean {
  store.mine(); let aside = false; if (last && last.id !== now.id) { if (last.email && last.email === now.email) books.left(last.id); else { store.sweep(); aside = store.park(last.id, owed); [...Live.on].forEach(l => l.end('', true)); } }
  store.unpark(now.id); return aside;
}
const code = (s: string) => { document.cookie = `signup_code=${encodeURIComponent(s)}; path=/; max-age=900; samesite=lax`; };
/** 剛寄出去、還沒登入的那個信箱。iPhone 去收信再回來，網頁常常已經重開了，要接得回輸入數字那一步 */
const SENT = 'tpw:sent';
const last = () => { const m = /^(\d+) (\S+) ?([^]*)$/.exec(ls.get(SENT) ?? ''); return m && Date.now() - Number(m[1]) < 15 * 60_000 ? m : null; };
export const sent = { get: () => last()?.[2] ?? '', /** 要登入之前在首頁打的那句 */ said: () => last()?.[3] ?? '', clear: () => ls.del(SENT) };
/** 寄登入信，回傳幾秒後可以再寄。code 是註冊碼，join 是手上的邀請連結 */
export async function mailMe(email: string, { said = '', ...o }: { code?: string; join?: string; said?: string }): Promise<number> { const { wait } = await api<{ wait: number }>('login', 'POST', { email, ...o }); ls.set(SENT, `${Date.now()} ${email} ${said}`); return wait; }
/** 這張登入連結是誰的。先問過再用，才不會按到別人傳來的，就悄悄換成他的帳號 */
export const whose = async (token: string) => (await api<{ email: string }>('whose', 'POST', { token })).email;
/** 用信裡的連結或數字登入。本來登入的是另一個人的話，先把他還沒存的送出去、從這台收走，兩個人的行程才不會混在一起 */
export async function enter(o: { token: string } | { email: string; code: string }) { if (state.me) { await owing(); await leave(); } else if (ls.get(BYE)) await bye(); await api('auth/mail-in', 'POST', o); turn++; ls.del(BYE); sent.clear(); await hello(state.conf); }
export async function rename(name: string) { await api('me', 'POST', { name }); await hello(state.conf); }
// 在別的分頁按了登入信的連結、換了帳號、登出，這一頁也跟著換。只是過期、過期的那個人又登入了，手上的接著用
addEventListener('storage', e => {
  if (e.key !== ME && e.key !== WAS) return; const moved = follow(), me = kept(); if (e.key === ME) turn++; if (moved ? !me : e.key === WAS || me?.id === state.me?.id) return;
  if (me) set({ me, was: null, lapsed: false }); if (state.conf) void hello(state.conf);
});
export async function social(provider: 'google' | 'line', invite: string) { if (ls.get(BYE)) await bye(); if (invite) code(invite); const q = new URLSearchParams(location.search); q.delete('error'); q.delete('error_description'); const back = location.pathname + (q.size ? '?' + q : ''), r = await api<{ url: string }>('auth/sign-in/social', 'POST', { provider, callbackURL: back, errorCallbackURL: back }); ls.del(BYE); location.href = r.url; }
/** 刪帳號。主機那邊刪完，這台裝置上的也一起收掉 */
export async function erase() { await api('me', 'DELETE'); store.sweep(); dead().forEach(id => undead(id)); await leave(); }
/** 按了登出，主機還沒聽到。沒記著的話，這台下次一連上又是他：借別人的電腦時，等於沒登出 */
const BYE = 'tpw:bye'; let saying: Promise<boolean> | null = null;
/** 只說一次，旁邊的分頁正在說的也等它，說完才能登入：回應會把 cookie 清掉，晚到的話，清到的是剛登入的那一個 */
const bye = () => (saying ??= alone('bye', async () => !ls.get(BYE) || api('auth/sign-out', 'POST', {}).then(() => true, e => e.status >= 400 && e.status < 500 && e.status !== 429).then(ok => { if (ok) ls.del(BYE); return ok; })).finally(() => { saying = null; }));
addEventListener('online', () => { if (ls.get(BYE)) void bye(); });
/** all：每一台裝置都登出。這台的東西先收走；主機還沒聽到就回 false，連上再補 */
export async function leave(all = false) { store.sweep(); if (all) await api('me/out', 'POST', {}); ls.set(BYE, '1'); out(); return bye(); }
/** 這一份還有沒存上雲端的：修改、對話、帳，AI 寫到一半的，或整份都還沒傳 */
const owed = (r: Rec) => !!r.run || (r.rev ? !!r.pending?.length || !!r.owe : !!r.trip?.days.length) || books.owed(r.id);
/** 要登出了，還沒送的先送上去。回 true 是送不上去，登出就不見了 */
export async function owing() {
  if (!state.me) return false; store.sweep(); const some = () => store.all().some(owed);
  try { await pull(); if (some()) await pull(); /* 剛才那次可能是改之前就出發的 */ for (let i = 0; i < 60 && some() && sending; i++) await new Promise(ok => setTimeout(ok, 150)); /* 還在路上的等它，沒有在送的馬上問，不要讓他乾等 */ } catch { /* 連不上 */ } return some();
}
/** 這台裝置上，他的東西都收走，開著的也關掉。先講登出了再收，旁邊的分頁才不會以為是一份一份刪掉的 */
function out() { turn++; ls.del(WAS); ls.del(ME); empty(); }
function empty() { store.mine(); store.forget(); tight.clear(); refused.clear(); set({ me: null, auto: false, full: '', lapsed: false, was: null, aside: false, missed: false }); for (const l of [...Live.on]) l.end(''); }

// —— 對一次雲端：比較新的拿下來，還沒上去的送上去 ——
/** 問主機之前先記著，回來再看：登出、換人、同一個人登出又登入，都不能再寫進這台 */
const still = () => { const me = state.me?.id, { hand } = store; return () => state.me?.id === me && store.hand === hand; };
/** 雲端的還沒刪成的：哪一份、誰刪的。要記是誰：旅伴按了退出沒送到，換建立的人在這台登入，拿他的身分補送就是整份刪掉 */
const GONE = 'tpw:gone', gone = (): [string, string][] => { const x = saved(GONE); return (Array.isArray(x) ? x : []).filter(g => Array.isArray(g) && g[1]); }, dead = () => gone().filter(g => g[1] === state.me?.id).map(g => g[0]);
const undead = (id: string, who = owner()) => { const rest = gone().filter(g => g[0] !== id || g[1] !== who); if (rest.length) ls.set(GONE, JSON.stringify(rest)); else ls.del(GONE); };
/** 正在刪的。刪完才能再傳同一個代號 */
const erasing = new Map<string, Promise<unknown>>();
/** 刪雲端的那份。先記著再刪：登入過期了、連不上、刪到一半頁面被關掉，他下次連上會接著刪 */
function wipe(id: string): Promise<void> {
  const who = owner(); undead(id, who); ls.set(GONE, JSON.stringify([...gone(), [id, who]])); if (!state.me) return Promise.resolve();
  const run = api('trips/' + id, 'DELETE', undefined, true).catch(e => { if (e.status !== 404) throw e; }).then(() => undead(id, who)), end = run.then(() => true, () => false).then(ok => { if (erasing.get(id) === end) erasing.delete(id); nudge(ok); }); erasing.set(id, end); return run;
}
hooks.erase = id => { if (owner()) void wipe(id).catch(() => {}); };
let pulling: { still: () => boolean; run: Promise<number>; /** 對到一半又有人叫：剛連上、剛切回來。這一次是之前就出發的，不算 */ more?: boolean } | null = null, retry = 0, when = 0; /** 主機說不行的，再送也一樣 */ const refused = new Set<string>();
/** 開著的，和在背後寫到一半的。它們的修改由 Live 自己送 */
const held = (id: string) => [...Live.on].some(l => l.id === id); hooks.held = id => [...Live.on].some(l => l.id === id && l.rev);
/** 還有沒送上去的：離線時改的、剛好碰到主機壞掉的。正在寫的由收的那個分頁送 */
const behind = () => !!state.me && (dead().length > 0 || store.all().some(r => !held(r.id) && !r.run && (r.rev ? !!r.pending?.length || !!r.owe : !!r.trip?.days.length && !refused.has(r.id))));
/** 還沒送的、沒對成的，過一會兒自己再試，不用等他切走再切回來。沒網路的話，連上的時候本來就會對一次。
 *  soon：刪掉一份、有空間了，或剛才那次是有空間之前就出發的，馬上再試，不要讓他等 */
const due = () => behind() || (!!state.me && state.missed), nudge = (soon = false) => {
  const at = Date.now() + (soon ? 300 : state.full ? 60_000 : 20_000); if (retry && !soon && when <= at && navigator.onLine && due()) return; // 已經排了更早的
  clearTimeout(retry); retry = 0; if (navigator.onLine && due()) { when = at; retry = window.setTimeout(() => { retry = 0; if (due()) void pull().catch(() => {}); }, at - Date.now()); }
};
/** 回傳這次新傳上去幾份。換人了要重新對，不能等前一個人的。inner 是對的時候自己叫的，不用再來一次 */
export function pull(inner = false): Promise<number> { if (pulling?.still()) { if (!inner) pulling.more = true; return pulling.run; } const same = still(), end = (missed: boolean) => { if (same() && state.missed !== missed) set({ missed }); }, now: typeof pulling = (pulling = { still: same, run: sync().then(n => { end(false); return n; }, e => { end(true); throw e; }).finally(() => { if (pulling === now) pulling = null; nudge(now!.more); }) }); return now.run; }
/** 很多份的話，主機分幾次給。got 是前面幾次拿到的：這台沒有收下的也算，不然會一直拿到同一批。moved 是主機換過資料庫（從備份還原），這次對雲端才發現的 */
async function sync(got: Record<string, readonly [number, number]> = {}, turns = 25, moved = false): Promise<number> {
  if (!state.me) return 0; const mine = store.all(), same = still(), on = <T,>(x: Promise<T>) => x.finally(() => { if (!same()) throw new Failed('', 0); }), /** 這次的先放著，做下一件。沒連上就都不用試了 */ skip = (e: Failed) => { if (e.status === 0) throw e; };
  // 還沒刪成的先刪。同一個代號後來又存了新的，就不能再刪
  for (const id of dead()) { await on(erasing.get(id) ?? Promise.resolve()); if (store.up(id)) undead(id); else if (dead().includes(id)) await on(wipe(id)).catch(e => { skip(e); if (hopeless(e)) undead(id); }); }
  // 離線時改的、沒存成的對話，先補上去
  for (const { id, rev, run } of mine) if (rev && !run) {
    const r = store.get(id); if (r?.pending?.length) await on(send(r)).catch(skip);
    if (!held(id)) await on(talk(id)).catch(skip);
  }
  const known = Object.fromEntries(store.all().filter(r => r.rev).map(r => [r.id, [r.rev!, r.chatAt ?? 0] as const])), was = new Set(store.all().map(r => r.id)), last = ls.get(ERA);
  const { list, recs, lost, back, era, more } = await on(api<{ list: { id: string; role: 'owner' | 'edit'; by: string; others: number; /** 帳本第幾版。舊版的主機不會給 */ money?: number }[]; recs: Full[]; /** 主機忘了的 */ lost?: string[]; /** 這台的比主機新 */ back?: string[]; era?: number; /** 還有沒給完的 */ more?: boolean }>('trips/sync', 'POST', { known: { ...known, ...got } }));
  if (last && era && String(era) !== last) moved = true; const have = new Map(list.map(x => [x.id, x])), dying = new Set(dead()), fresh = new Map(recs.map(x => [x.id, x])); let up = 0;
  // 主機沒有的：它忘了的留著，不然就是在別的裝置刪掉了、或被移出共編
  for (const r of store.all()) if (r.rev && known[r.id] && !have.has(r.id)) { if (last && lost?.includes(r.id)) revive(r); else store.drop(r.id); }
  // 一份一份找：傳到一半另外留了一份的，也接著傳
  const tried = new Set<string>(), next = () => store.all().find(r => !r.rev && r.trip?.days.length && !r.run && !tried.has(r.id) && !store.tossed(r.id) && r.id !== Live.open?.id);
  for (let r = next(); r; r = next()) { const { id } = r; tried.add(id); await on(create(r)).then(() => { up++; fresh.delete(id); /* 剛才拿到的那份是傳之前的，不要再換回去 */ }, e => { skip(e); if (hopeless(e)) refused.add(id); }); }
  // 問的時候還在、現在不在了：等回應的時候刪掉的，不要又放回來
  for (const m of list) if (!dying.has(m.id) && (store.get(m.id) || !was.has(m.id))) {
    const f = fresh.get(m.id), old = store.get(m.id), late = !!old?.trip && back?.includes(m.id), at = known[m.id]?.[1] ?? 0, /** 對話也是這台的比較新。還原過的話，主機那份就算比較新也不一定有這台的：同一個人的別台可能先聊了，合在一起才不會少 */ quiet = !!f && !!old && (f.chatAt < at || (f.chatAt > at && (late || moved) && old.messages.length > 0)), who = { role: m.role, by: m.by, others: m.others, ...((quiet || old?.owe) && { owe: true }) };
    if (f && !late && !held(m.id) && f.rev >= (old?.rev ?? 0)) store.put({ ...full(f), ...who, ...(old?.run && { run: old.run }), ...(old && (old.run || who.owe) && { messages: old.messages, chips: old.chips, chatAt: old.chatAt }), ...(old?.pending?.length && left(f, old.pending)) }); else if (old?.rev) store.put({ ...old, ...who }); // 主機有、這邊卻沒有版號：旁邊的分頁剛傳好，這邊還沒看到。現在寫，會蓋掉它記的
    // 開著的由 Live 自己補，正在寫的由收的那個分頁補
    if (late && !old!.run && !held(m.id)) { const now = { ...old!, ...who, pending: mend(old!) }; store.put(now); await on(send(now)).catch(skip); }
    if (quiet) await on(talk(m.id)).catch(skip);
  }
  const open = Live.open; if (open) { // 現在開著的：重新整理的時候，這一輪出發得比打開那一頁還早
    const f = fresh.get(open.id), r = store.get(open.id);
    if (f && r?.rev && !r.owe && f.chatAt > (r.chatAt ?? 0) && open.talked(f.messages, f.chips)) store.put({ ...r, chatAt: f.chatAt, messages: f.messages, chips: f.chips });
    if (open.rev && !r) open.end(); else if (r?.rev && !open.rev) open.join(r); else if (f && open.rev) await open.refresh(); else if (r && !open.rev && !r.run) { await open.saved(r); if (open.rev) up++; }
    open.back();
  }
  if (era && String(era) !== last) { if (last) books.redo(); ls.set(ERA, String(era)); }
  if (more && turns) return up + (await sync({ ...got, ...Object.fromEntries(recs.map(x => [x.id, [x.rev, x.chatAt] as const])) }, turns - 1, moved)); await books.sync(new Map(list.map(x => [x.id, x.money ?? 0]))); return up;
}
/** 另外留一份變成自己的，還沒上過雲端。also 是跟著這一份分開存的那幾樣，要不要一起 */
function twin(r: Rec, also: string[]) { const { rev, chatAt, role, by, others, pending, took, owe, seen, gave, born, ...own } = r, id = newId(); for (const k of also) { const v = ls.get(k + r.id); if (v) stow(k + id, v); } store.put({ ...own, id }); }
/** 主機忘了的那一份，當作還沒傳過：自己的重新傳。別人的不知道他還有沒有，留一份變成自己的 */
function revive(r: Rec) {
  if (store.tossed(r.id)) return; // 正要刪的，反悔了再說
  const { rev, chatAt, role, by, others, pending, took, ...own } = r, open = [...Live.on].find(l => l.id === r.id); if (role !== 'edit') { store.put({ ...own, seen: rev }); open?.blank(true); return; }
  twin(r, [PAGE_KEY, MONEY_KEY]); if (open) open.end('主機上找不到這份了，幫你留了一份'); else store.drop(r.id);
}
const talking = new Map<string, Promise<void>>();
/** 把還沒存的對話存上去。seen 是這台看過的那一版：別台後來也聊了，主機會合在一起還回來 */
function talk(id: string): Promise<void> {
  const now = talking.get(id) ?? (async () => {
    for (let r = store.get(id); r?.rev && r.owe && !r.run && state.me; ) {
      const same = still(), was = JSON.stringify([r.messages, r.chips]), x: { at: number; messages?: Msg[] } = await api(`trips/${id}/chat`, 'PUT', { messages: r.messages, chips: r.chips, seen: r.chatAt ?? 0 }).catch(e => { const now = store.get(id); if (now && same() && hopeless(e)) store.put({ ...now, owe: undefined }); throw e; }), now = store.get(id); if (!now || !same()) return;
      const more = JSON.stringify([now.messages, now.chips]) !== was, messages = !x.messages ? now.messages : more ? both(x.messages, now.messages) : x.messages; // 送的時候又多聊了，再送一次
      if (x.messages && [...Live.on].some(l => l.id === id && !l.talked(messages, now.chips))) return; // 這邊 AI 還在寫，畫面換不了：先不算看過，寫完會再送一次
      store.put(r = { ...now, messages, chatAt: x.at, owe: more || undefined });
    }
  })().finally(() => talking.delete(id)); talking.set(id, now); return now;
}
const full = (f: Full): Rec => ({ id: f.id, updatedAt: Math.max(f.at, f.chatAt), trip: f.trip, messages: f.messages, chips: f.chips, rev: f.rev, chatAt: f.chatAt, role: f.role, took: recent(f.took) });
/** 主機收了哪幾個，這台記最近的。旁邊的分頁靠它知道哪些不用補回去，一批最多送 100 個，要記得下一整批；主機從備份還原過也用得到 */
const recent = (ks: Iterable<string> = []) => [...new Set(ks)].slice(-120);
/** 一批送幾個。主機一次最多收 200 個、3 MB，離線改了很多的要分幾批 */
const lot = (ops: Op[]) => { let n = 0, size = 0; while (n < ops.length && n < 100 && (size += JSON.stringify(ops[n]).length) < 500_000) n++; return Math.max(1, n); };
const edit = (op: Op, k = newKey()): Edit => ({ ...op, k });
/** 照順序套。已經算在哪一份裡的不用再套；那一份可能在前面，也可能主機收了（got） */
const play = (t: Trip | null, ops: Edit[], got?: { has(k: string): boolean }) => { const in_ = new Set<string>(); return ops.reduce<Trip | null>((t, o) => { if ('seen' in o) in_.add(o.k); return o.in && (in_.has(o.in) || got?.has(o.in)) ? t : applyOp(t, o)?.trip ?? t; }, t); };
/** 主機從備份還原過，這台的比較新：整份補回去，還沒送的跟在後面。主機那份舊的會留在「之前的樣子」 */
const mend = ({ trip, rev, took, pending = [] }: Pick<Rec, 'trip' | 'rev' | 'took' | 'pending'>): Edit[] => { const more = pending.filter(o => !('seen' in o)), w = edit({ reset: true, value: trip, seen: rev, has: took, with: more.map(o => o.k) }); return [w, ...more.map(o => ({ ...o, in: w.k }))]; };
/** 送出去的回應。中間有別人改過才有整份 */
type Got = Pick<Whole, 'rev'> & Partial<Whole>;
/** 主機說不行的，記成處理過了：旁邊的分頁才不會又拿回來，兩邊一直送。整份補回去的那種不記，後面跟著它的還要疊 */
const nope = (ops: Edit[]) => ops.flatMap(o => ('seen' in o ? [] : o.k));
/** 主機收了的拿掉，剩下的 */
const less = (all: Edit[] | undefined, got: Edit[]) => { const has = new Set(got.map(o => o.k)); return (all ?? []).filter(o => !has.has(o.k)); };
/** 主機給了整份：扣掉已經在裡面的，剩下的疊上去 */
const left = (x: Whole, all: Edit[]) => { const pending = all.filter(o => !x.took?.includes(o.k)); return { trip: play(x.trip, pending, new Set(x.took)), pending }; };
hooks.lay = (r, more) => ({ ...r, trip: play(r.trip, more, new Set(r.took)), pending: [...(r.pending ?? []), ...more] });
/** 沒開著的那幾份：把離線時改的補上去 */
async function send(r: Rec) {
  for (let now: Rec | undefined = r; now?.pending?.length && !held(r.id);) { // 送到一半被打開了，剩下的由它接著送
    const same = still(), ops: Edit[] = now.pending.slice(0, lot(now.pending)); let no: unknown; const x: Got | null = await api<Got>(`trips/${r.id}/ops`, 'POST', { base: now.rev, cid, ops }).catch(e => { if (!hopeless(e)) throw e; no = e; return null; }); now = store.get(r.id); if (!now || !same() || held(r.id)) return;
    if (!x) { store.put({ ...now, pending: less(now.pending, ops), took: recent([...(now.took ?? []), ...nope(ops)]) }); throw no; } // 不行的只有這一批，後來改的還要送
    const pending: Edit[] = x.back ? mend(now) : less(now.pending, ops); store.put(now = { ...now, pending, ...(!x.back && x.rev >= now.rev! && { rev: x.rev, took: recent([...(x.took ?? now.took ?? []), ...ops.map(o => o.k)]), ...(x.trip && left(x as Whole, pending)) }) });
  }
}
const making = new Map<string, Promise<void>>();
/** 開著行程的時候登入，「對一次雲端」和開著的那份會同時想上傳：只傳一次。正在寫的不要傳：由收的那個分頁寫完再傳，不然半成品會先上去 */
function create(r: Rec): Promise<void> { const now = making.get(r.id) ?? upload(r).finally(() => making.delete(r.id)); making.set(r.id, now); return now; }
/** 兩個分頁都想傳同一份：一個傳好了，另一個接著用，不要拿舊的蓋掉剛改的。手機把那個分頁凍住了就不等。
 *  做完再多握一下才放手：這邊剛存的，旁邊的分頁要過幾毫秒才讀得到，馬上放手的話，它拿到鎖看見的還是舊的，又做一次 */
const alone = <T,>(id: string, f: () => Promise<T>): Promise<T> => (navigator.locks ? new Promise<T>((ok, no) => { const go = () => f().then(ok, no); navigator.locks.request('tpw-up-' + id, { signal: AbortSignal.timeout?.(15_000) }, () => go().then(() => new Promise(free => setTimeout(free, 300)))).catch(e => (e instanceof DOMException ? go() : no(e))); }) : f());
/** 補傳的那個修改，代號裡寫著是哪個樣子：又沒聽到回應的時候，才認得出主機上那份是自己傳的，不是別台改過 */
const UP = 'up-', upKey = (t: Trip) => `${UP}${sum(t)}-${newKey()}`;
/** 傳上去的是 sent，傳的時候又改成 now：還有哪幾個沒送。只有這一頁改過，就是他改的那幾個；旁邊的分頁也改過，就送整份，裡面有哪幾個都列在 took。
 *  比的是內容：重讀過的不是同一個物件，多記一個整份，旁邊的分頁會撿去送，把後來改的換回舊的 */
function more(sent: Rec, now: Rec): Pick<Rec, 'pending' | 'took'> {
  if (flat(now.trip) === flat(sent.trip)) return {}; const pending = [...Live.on].find(l => l.id === now.id)?.since(sent, now) ?? [edit({ reset: true, value: now.trip })];
  return { pending, took: now.took?.filter(k => !pending.some(o => o.k === k)) };
}
/** 傳好了就記進這台，開著的那一頁當場接下去；旁邊的分頁先傳好的，那一份已經在這台了 */
const upload = (r: Rec): Promise<void> => alone(r.id, async () => {
  const same = still(), /** 等主機的時候登出、換人、刪掉了，就停在這裡：再往下做，會換個代號把它放回來 */ now = () => { const x = store.get(r.id); if (!x || store.tossed(r.id) || !same()) throw new Failed('', 0); return x; }; await erasing.get(r.id); if (dead().includes(r.id)) await wipe(r.id); // 上次刪的還沒刪成：先刪完。之後才補刪的話，刪到的是這一份
  store.hear(); if (store.up(r.id)) return; const was = store.get(r.id), seen = was?.seen, gave = was?.gave, is = sum(r.trip!); let theirs: Whole | null = null, near: Rec | null = null; if (was) store.put({ ...was, gave: gave && gave !== is ? '-' : is });
  const { rev } = await api<{ rev: number }>('trips/' + r.id, 'PUT', { trip: r.trip, seen }).catch(async e => {
    if (e.status !== 409) throw e; if ((near = store.up(r.id))) return { rev: near.rev! }; // 旁邊的分頁剛傳好，拿到鎖的時候還沒看到：接著用它那份，不是別台改過
    // 主機忘了的那份，別台已經補回去了：當作沒被忘過，下次對的時候再比誰新
    if (seen) return { rev: seen };
    // 上次其實傳成功了，只是回應掉在路上：接著用那一份，把這台現在的樣子蓋上去。別台已經接著改過的不能蓋：這台傳完沒再動，就用那邊的；兩邊都動過，分不出先後，這台的另外留一份
    let f: Whole = await api<Full>('trips/' + r.id); for (let i = 0; i < 4; i++) {
      const own = now(); if (flat(f.trip) === flat(r.trip!)) return { rev: f.rev };
      // 自己補傳的只蓋得過自己的（on），所以排在別人前面的才是真的蓋上去的。最後蓋上去的是哪個樣子，都沒有就是第一次傳的
      const took = f.took ?? [], n = took.findIndex(k => !k.startsWith(UP)), last = (n < 0 ? took : took.slice(0, n)).at(-1)?.split('-')[1] ?? gave;
      if (n >= 0) { if (own.run) throw new Failed('', 0); /* AI 剛好在寫：寫完再說 */ theirs = f; const open = [...Live.on].find(l => l.id === r.id); if (last === sum(own.trip!)) open?.swap(f); else { twin(own, [PAGE_KEY]); open?.end('別台也改過這份，這台改的另外留了一份', true); } return f; }
      const x = await api<Got>(`trips/${r.id}/ops`, 'POST', { base: f.rev, cid, ops: [edit({ reset: true, value: r.trip, on: sum(f.trip) }, upKey(r.trip!))] }); if (!x.trip) return x; f = x as Whole; // 有整份就是這一下別台又改了，沒蓋上去：再看一次
    }
    throw new Failed('', 0);
  }) as { rev: number }, f = theirs as Whole | null, old = store.get(r.id); if (near || !same()) return; if (!old) return void wipe(r.id).catch(() => {}); // 傳到一半登出了，或被刪掉了
  const rec: Rec = { ...old, rev, seen: undefined, gave: undefined, chatAt: 0, owe: old.messages.length > 0 || undefined, role: 'owner', by: '', others: 0, ...(f ? { trip: f.trip, took: recent(f.took), pending: undefined } : more(r, old)) }; store.put(rec); for (const l of Live.on) if (l.id === r.id) l.take(rec);
  await talk(r.id).catch(() => {}); await books.created(r.id).catch(() => {});
});

export interface Hear { /** 行程換了樣子：別人改的，或旁邊的分頁改的。知道是誰才有 by */ trip(t: Trip, by: string): void; /** 自己在別台裝置上聊的。AI 還在寫，畫面換不了就回 false */ chat(m: Msg[], chips: string[]): boolean; people(p: Person[]): void; busy(name: string): void; /** 不能再開著了。stay：存在這台的那份留著，不是刪掉 */ gone(why?: string, stay?: boolean): void; /** 別人記了帳 */ money(by: string, rows: unknown[]): void }
/** 主機廣播的一版。ops 是空的：只知道有新的，內容要去拿 */
interface News { rev: number; ops: Edit[] | null; by: string }
/** 開著的那一份：自己的修改馬上生效、背景送出；別人的修改進來就疊在底下，再把還沒送出的重套一次 */
export class Live {
  static open: Live | null = null; static on = new Set<Live>();
  readonly id: string; rev = 0; private base: Trip | null; /** 還沒確定存上去的，照順序 */ private pending: Edit[]; /** 前幾個 base 已經含了。這台存的行程是改過的樣子，打開時再套一次的話，加的那天會變成兩天 */ private baked = 0; /** 主機收了的。旁邊的分頁又拿來，就不收 */ private known = new Set<string>(); private sending = false; private late: News[] = [];
  private on: Hear; private es: EventSource | null = null; private timer = 0; private spare = 0; private later = 0; private making = false; private over = false; private hand = store.hand; /** 打開之後這台換過人：手上的、晚到的都不算數 */ private get old() { return this.hand !== store.hand; }
  constructor(rec: Rec, on: Hear) { this.id = rec.id; this.on = on; this.rev = rec.rev ?? 0; this.base = rec.trip; this.pending = [...(rec.pending ?? [])]; this.baked = this.pending.length; this.known = new Set(rec.took); Live.open = this; Live.on.add(this); this.wake(); this.listen(); addEventListener('online', this.wake); }
  close() { this.over = true; [this.timer, this.spare, this.later].forEach(clearTimeout); void this.flush(); this.es?.close(); removeEventListener('online', this.wake); Live.on.delete(this); if (Live.open === this) Live.open = null; nudge(); }
  /** 又登入了：把記著的送出去，重新聽別人改了什麼 */
  back() { this.wake(); this.listen(); }
  private wake = () => { void this.flush(); const r = store.get(this.id); if (r && !r.run) void this.saved(r); };
  private get now(): Trip | null { return play(this.base, this.pending.slice(this.baked), this.known); }

  /** 畫面上已經套用的修改。AI 寫的才給 k：第幾輪的第幾個，重收一次也是同一個代號 */
  push(op: Op, k?: string) {
    if ('chips' in op || this.old || (!this.rev && !this.making)) return; // 還沒上雲端的，等存檔時整份送。登入過期的照樣記著，再登入就會補上去
    const o = edit(op, k); this.pending.push(o); if (this.rev) this.keep(); else { const r = store.get(this.id); if (r) store.put({ ...r, trip: play(r.trip, [o]), took: recent([...(r.took ?? []), o.k]) }); } // 還在傳：旁邊的分頁可能也在改，照存著的那份接著改，不能拿這邊的蓋過去
    clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.flush(), 120);
  }
  /** 旁邊的分頁還沒送出去的，這邊也拿來：兩邊看到的一樣，它要是被關掉了也有人送。它自己會先送，這邊等一下 */
  adopt(theirs: Edit[], took: string[] = []) {
    const news = theirs.filter(o => !this.known.has(o.k)), more = less(news, this.pending); if (!this.rev) return;
    if (more.length) { const was = flat(this.now); if (more.some(o => 'seen' in o)) { this.pending = [...news, ...less(this.pending, news)]; this.baked = 0; } else this.pending.push(...more); this.show(was); clearTimeout(this.spare); this.spare = window.setTimeout(() => void this.flush(), 3000); }
    const back = less(this.pending, theirs).some(o => !took.includes(o.k)); if (back || more.length) this.keep(back); // 它存的時候還不知道我這幾個，補回去。它都有了，就只記在手上
  }
  /** 從 sent 變成 now，是不是都這一頁改的：是的話，改了哪幾個 */
  since(sent: Rec, now: Rec) { return this.making && flat(this.base) === flat(sent.trip) && flat(this.now) === flat(now.trip) ? [...this.pending] : undefined; }
  /** 第一次傳好了，這邊傳的、旁邊的分頁傳的都一樣：從這台存著的那份接下去。這邊改了、那一份還不知道的，接在後面 */
  take(r: Rec) {
    if (this.rev || !r.rev) return; const own = this.pending.slice(this.baked); this.rev = r.rev; this.base = r.trip; this.pending = [...(r.pending ?? [])]; this.baked = this.pending.length; for (const k of r.took ?? []) this.known.add(k);
    const more = less(own, this.pending).filter(o => !this.known.has(o.k)); this.pending.push(...more); if (more.length) this.keep(); if (this.pending.length) { clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.flush(), 120); }
  }
  /** 另一個分頁把這份傳上去了：接著用同一份，還在排隊等著傳的也不用等了。回傳現在該是什麼樣子 */
  join(r: Rec) { if (!this.rev && r.rev) { this.take(r); void this.refresh().then(() => this.listen()); } return this.now; }
  /** 畫面換上了就回 true */
  talked(m: Msg[], chips: string[]) { return !this.over && this.on.chat(m, chips); }
  /** 復原到「還沒有行程」：雲端那份也刪了，之後再排就是新的一份。again 是主機忘了這一份，行程留著，要重新傳 */
  blank(again = false) { this.base = again ? this.now : null; this.rev = 0; this.baked = 0; this.pending = []; this.es?.close(); this.es = null; }
  /** 第一次上傳其實成功了，別台又接著改過：當場換成那一份。等對話、帳本都存好才換的話，這中間改的會跟兩邊都對不上 */
  swap(f: Whole) { const was = flat(this.now); this.rev = f.rev; this.base = f.trip; this.pending = []; this.baked = 0; this.known = new Set(f.took); this.show(was); }
  /** 這一頁不能再開著了。stay：這個代號接著給別的那份用，手上沒送的都不要送 */
  end(why?: string, stay = this.old) { if (this.over) return; if (stay) this.pending = []; this.on.gone(why, stay); }
  /** 一輪結束存檔。第一次就在雲端開一份；對話是各人自己的，另外存 */
  async saved(rec: Rec): Promise<void> {
    if (!state.me || !rec.trip?.days.length) return;
    try {
      if (!this.rev) {
        if (this.making) return; this.making = true; this.base = rec.trip; this.pending = []; this.baked = 0; /* 上次沒傳成時記的，都在 rec.trip 裡了。再套一次的話，加的那天會變成兩天 */ try { await create(rec); } finally { this.making = false; }
        const now = store.get(this.id), was = flat(this.now); if (!this.rev && now?.rev) { this.take(now); this.show(was); if (!this.over) await this.refresh(); } // 旁邊的分頁先傳好的，或這一頁已經關掉了
        this.listen(); void this.flush();
      }
      await talk(this.id);
    } catch (e) { this.lost(e); if (!hopeless(e) && !this.over) { clearTimeout(this.later); this.later = window.setTimeout(this.wake, again(e) * 3); } }
  }
  private keep(write = true) { const r = store.get(this.id); if (r && !this.old && !(this.over && held(this.id))) /* 關掉之後才到的回應，不要蓋掉重新打開的那一個 */ store[write ? 'put' : 'hold']({ ...r, trip: this.now, rev: this.rev || r.rev, pending: [...this.pending], took: recent(this.known) }); }
  private lost(e: unknown) { if (forgot(e) && store.get(this.id)) void pull(true).catch(() => {}); else if (e instanceof Failed && (e.status === 404 || e.status === 403)) this.end(); }
  /** 跟剛才不一樣才換。一樣也換的話，慢的手機整頁白畫一次，復原也會白白作廢 */
  private show(was: string, by = '') { const t = this.now; if (!this.over && t && flat(t) !== was) this.on.trip(t, by); }
  /** 這幾個主機收了：算進 base，從還沒送的拿掉。x 有整份的話直接換成那一份 */
  private got(ops: Edit[], x: Got) {
    const in_ = this.pending.slice(0, this.baked); this.base = x.trip ?? play(this.base, less(ops, in_)); this.baked = x.trip ? 0 : less(in_, ops).length; this.rev = x.rev;
    for (const k of [...ops.map(o => o.k), ...(x.took ?? [])]) this.known.add(k); this.pending = this.pending.filter(o => !this.known.has(o.k)); this.keep();
  }

  private mend() { this.pending = mend({ trip: this.now, rev: this.rev, took: recent(this.known), pending: this.pending }); this.baked = 0; this.keep(); }

  /** 把還沒送的送出去。主機收了就回 true，這時手上的也是最新的 */
  private async flush(by = ''): Promise<boolean> {
    if (this.sending || !this.rev || !this.pending.length || !state.me || this.old) return false;
    const ops = this.pending.slice(0, lot(this.pending)); this.sending = true; let ok = false;
    try {
      const r = await api<Got>(`trips/${this.id}/ops`, 'POST', { base: this.rev, cid, ops }), was = r.trip && flat(this.now);
      if (r.back) this.mend(); else this.got(ops, r); ok = true; if (was) this.show(was, by || this.late.findLast(x => x.by)?.by); // 中間有別人改過，主機回的是整份
    } catch (e) {
      if (forgot(e)) { /* 留著，等一下整份重新傳 */ } else if (hopeless(e)) { this.baked = Math.max(0, this.baked - ops.length); this.pending = less(this.pending, ops); for (const k of nope(ops)) this.known.add(k); this.keep(); } else if (!this.over) { clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.flush(), again(e)); }
      this.lost(e);
    }
    this.sending = false; const late = this.late.splice(0); late.forEach(x => this.heard(x)); if (ok && this.pending.length) void this.flush(); return ok;
  }
  private heard(x: News) {
    if (this.over || x.rev <= this.rev) return; if (this.sending) return void this.late.push(x);
    if (!x.ops || x.rev !== this.rev + 1) return void this.refresh(x.by);
    const was = flat(this.now); this.got(x.ops, { rev: x.rev }); this.show(was, x.by);
  }
  /** 漏聽了幾版。手上有還沒送的就直接送，主機會連最新的整份一起回；都送了才去拿 */
  async refresh(by = '') {
    if (!this.rev || (await this.flush(by))) return;
    try {
      const f = await api<Full>(`trips/${this.id}?base=${this.rev}`); if (this.over || this.sending) return;
      if (f.back) { this.mend(); return void this.flush(); } if (f.rev < this.rev) return; const was = flat(this.now); this.got([], f); this.show(was, by);
    } catch (e) { this.lost(e); }
  }
  private listen() {
    if (this.es || !this.rev || !state.me || this.over) return;
    const es = (this.es = new EventSource(`./api/trips/${this.id}/live?cid=${cid}&me=${state.me.id}`)), on = (k: string, f: (d: any) => void) => es.addEventListener(k, e => { if (this.over || this.old) return; store.hear(this.id); if (!this.over) f(JSON.parse((e as MessageEvent).data)); });
    on('money', d => { books.heard(this.id, d); if (d.by) this.on.money(d.by, d.rows); });
    on('hello', d => { books.hello(this.id, d.money ?? 0); if (d.rev > this.rev) this.heard({ rev: d.rev, ops: null, by: '' }); else if (d.rev < this.rev) void this.refresh(); else void this.flush(); const last = ls.get(ERA); if (last && d.era && String(d.era) !== last) void pull().catch(() => {}); });
    on('ops', d => this.heard(d)); on('people', d => this.on.people((d as Person[]).filter(p => p.id !== state.me?.id))); on('busy', d => { if (d.id !== state.me?.id) this.on.busy(d.on ? d.name : ''); }); on('gone', () => { es.close(); this.on.gone(); });
    // 斷線瀏覽器會自己重連；主機重開時收到的是錯誤頁，它就放棄了，要自己再接一次
    es.onerror = () => { if (es.readyState !== EventSource.CLOSED || this.es !== es) return; this.es = null; if (!this.over) setTimeout(() => void this.refresh().then(() => this.listen()), 8000); };
  }
}

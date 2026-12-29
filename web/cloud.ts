// 自架版的雲端：登入、同步、共編。artifact 版不走這裡（它用 Claude 自己的帳號和資料庫）。
import { useSyncExternalStore } from 'react';
import type { Msg } from '../shared/chat.ts';
import { applyOp, type Op, type Trip } from '../shared/trip.ts';
import { hooks, ls, store, type Rec } from './store.ts';

export interface Person { id: string; name: string; image?: string | null; role?: 'owner' | 'edit' }
export interface Me extends Person { email: string }
export interface LoginConf { required: boolean; /** 寄得出登入信 */ mail: boolean; /** 信裡放得了連結。放不了就只有數字 */ link: boolean; google: boolean; line: boolean; url: string | null; share: string | null }
interface State { me: Me | null; /** 從 Tailscale 進來，不用也不能登出 */ auto: boolean; conf: LoginConf | null; ready: boolean }
interface Full { id: string; rev: number; at: number; trip: Trip; chatAt: number; messages: Msg[]; chips: string[]; role: 'owner' | 'edit' }

let state: State = { me: null, auto: false, conf: null, ready: false }; const subs = new Set<() => void>();
const set = (x: Partial<State>) => { state = { ...state, ...x }; subs.forEach(f => f()); };
export const useCloud = () => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => state);
let met = false;
export const cloud = { get me() { return state.me; }, get conf() { return state.conf; }, get ready() { return state.ready; }, /** 這次打開之後，有沒有真的連到過主機 */ get met() { return met; } };

/** 這個分頁的代號：自己送出去的修改，廣播時不用再收一次 */
export const cid = Math.random().toString(36).slice(2), key = () => cid + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export class Failed extends Error { status: number; code: string; constructor(m: string, status: number, code = '') { super(m); this.status = status; this.code = code; } }
export async function api<T = any>(path: string, method = 'GET', body?: unknown, /** 頁面關掉也要送到 */ keepalive = false): Promise<T> {
  // 等太久就當作連不上，不要讓按鈕一直轉
  const r = await fetch('./api/' + path, { method, credentials: 'same-origin', keepalive, signal: AbortSignal.timeout?.(30_000), ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) }).catch(() => { throw new Failed('連不上，檢查網路再試', 0); });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Failed(j?.error ?? SAY[j?.code] ?? (r.status === 429 ? '試太多次了，等一分鐘再來' : j?.message) ?? '伺服器出錯了，等一下再試', r.status, j?.code); return j;
}
const SAY: Record<string, string> = {
  CODE_BAD: '數字不對', CODE_OLD: '這組數字過期了，再寄一次', LINK_OLD: '登入連結過期了，再寄一次',
};

/** 帳本的那一半在 money.ts，由它掛上來：上了雲端、連上了、別人記了一筆、對一次、登出 */
export const books: { created(id: string): Promise<void>; hello(id: string, n: number): void; heard(id: string, d: { was: number; n: number; rows: unknown[] }): void; sync(): Promise<void>; left(me: string): void } = { created: async () => {}, hello() {}, heard() {}, sync: async () => {}, left() {} };

// —— 登入 ——
const ME = 'tpw:me', kept = (): Me | null => { try { return JSON.parse(ls.get(ME) ?? 'null'); } catch { return null; } };
/** conf 是 null 代表這個網站沒開帳號功能；undefined 是連不上，先當作還是原本那個人，離線改的才記得要補上去 */
export async function hello(conf: LoginConf | null | undefined) {
  if (conf === undefined) return set({ me: kept(), ready: true });
  met = true; if (!conf) return set({ conf, ready: true });
  const m = await api<{ user: Me | null; auto?: boolean }>('me').catch(() => null);
  if (!m) set({ conf, me: kept() }); else { if (m.user) ls.set(ME, JSON.stringify(m.user)); else ls.del(ME); set({ conf, me: m.user, auto: !!m.auto }); if (m.user) await pull().catch(() => {}); }
  set({ ready: true });
}
const code = (s: string) => { document.cookie = `signup_code=${encodeURIComponent(s)}; path=/; max-age=900; samesite=lax`; };
/** 剛寄出去、還沒登入的那個信箱。iPhone 去收信再回來，網頁常常已經重開了，要接得回輸入數字那一步 */
const SENT = 'tpw:sent';
export const sent = { get(): string { const [at, email] = (ls.get(SENT) ?? '').split(' '); return Date.now() - Number(at) < 15 * 60_000 ? email ?? '' : ''; }, clear: () => ls.del(SENT) };
/** 寄登入信，回傳幾秒後可以再寄。code 是註冊碼，join 是手上的邀請連結 */
export async function mailMe(email: string, o: { code?: string; join?: string }): Promise<number> { const { wait } = await api<{ wait: number }>('login', 'POST', { email, ...o }); ls.set(SENT, `${Date.now()} ${email}`); return wait; }
/** 用信裡的連結或數字登入 */
export async function enter(o: { token: string } | { email: string; code: string }) { await api('auth/mail-in', 'POST', o); sent.clear(); await hello(state.conf); }
export async function rename(name: string) { await api('me', 'POST', { name }); await hello(state.conf); }
// 在別的分頁按了登入信的連結，這一頁也跟著登入
addEventListener('storage', e => { if (e.key === ME && e.newValue && !state.me && state.conf) void hello(state.conf); });
export async function social(provider: 'google' | 'line', invite: string) { if (invite) code(invite); const q = new URLSearchParams(location.search); q.delete('error'); q.delete('error_description'); const back = location.pathname + (q.size ? '?' + q : ''), r = await api<{ url: string }>('auth/sign-in/social', 'POST', { provider, callbackURL: back, errorCallbackURL: back }); location.href = r.url; }
/** 刪帳號。主機那邊刪完，這台裝置上的也一起收掉 */
export async function erase() { await api('me', 'DELETE'); await leave(); }
export async function leave() { await api('auth/sign-out', 'POST', {}).catch(() => {}); store.forget(); if (state.me) books.left(state.me.id); ls.del(ME); set({ me: null, auto: false }); }

// —— 對一次雲端：比較新的拿下來，還沒上去的送上去 ——
const GONE = 'tpw:gone', gone = (): string[] => { try { return JSON.parse(ls.get(GONE) ?? '[]'); } catch { return []; } }, regone = (ids: string[]) => (ids.length ? ls.set(GONE, JSON.stringify([...new Set(ids)])) : ls.del(GONE));
/** 刪雲端的那份。先記著再刪：刪到一半頁面被關掉、或連不上，下次打開會接著刪 */
const wipe = (id: string) => { regone([...gone(), id]); return api('trips/' + id, 'DELETE', undefined, true).catch(e => { if (e.status !== 404) throw e; }).then(() => regone(gone().filter(x => x !== id))); };
let pulling: Promise<number> | null = null;
/** 回傳這次新傳上去幾份 */
export const pull = () => (pulling ??= sync().finally(() => { pulling = null; }));
async function sync(): Promise<number> {
  if (!state.me) return 0; const mine = store.all(), open = Live.open;
  for (const id of gone()) await wipe(id);
  // 離線時改的，先補上去
  for (const r of mine) if (r.rev && r.pending?.length && r.id !== open?.id) await send(r).catch(e => { if (e.status === 0) throw e; store.put({ ...r, pending: [] }); });
  const known = Object.fromEntries(store.all().filter(r => r.rev).map(r => [r.id, [r.rev!, r.chatAt ?? 0]]));
  const { list, recs } = await api<{ list: { id: string; role: 'owner' | 'edit'; by: string; others: number }[]; recs: Full[] }>('trips/sync', 'POST', { known });
  const have = new Map(list.map(x => [x.id, x])), fresh = new Map(recs.map(x => [x.id, x])); let up = 0;
  for (const r of store.all()) {
    if (r.rev && !have.has(r.id)) store.drop(r.id); // 在別的裝置刪掉了，或被移出共編
    else if (!r.rev && r.trip?.days.length && r.id !== open?.id) { await create(r).then(() => up++, e => { if (e.status === 0) throw e; }); }
  }
  for (const m of list) { const f = fresh.get(m.id), old = store.get(m.id); if (f && m.id !== open?.id) store.put({ ...full(f), role: m.role, by: m.by, others: m.others, ...(old?.run && { run: old.run, messages: old.messages }) }); else if (old) store.put({ ...old, role: m.role, by: m.by, others: m.others }); }
  if (open) {
    const f = fresh.get(open.id), r = store.get(open.id);
    if (f && r && f.chatAt > (r.chatAt ?? 0)) { store.put({ ...r, chatAt: f.chatAt, messages: f.messages, chips: f.chips }); open.talked(f.messages, f.chips); }
    if (f) await open.refresh(); else if (r && !open.rev) { await open.saved(r); if (open.rev) up++; }
  }
  await books.sync(); return up;
}
const full = (f: Full): Rec => ({ id: f.id, updatedAt: Math.max(f.at, f.chatAt), trip: f.trip, messages: f.messages, chips: f.chips, rev: f.rev, chatAt: f.chatAt, role: f.role });
async function send(r: Rec) { const x = await api<{ rev: number; trip?: Trip }>(`trips/${r.id}/ops`, 'POST', { base: r.rev, cid, key: key(), ops: r.pending }); store.put({ ...r, rev: x.rev, trip: x.trip ?? r.trip, pending: [] }); }
const making = new Map<string, Promise<number>>();
/** 開著行程的時候登入，「對一次雲端」和開著的那份會同時想上傳：只傳一次，兩邊拿同一個結果 */
function create(r: Rec): Promise<number> { const now = making.get(r.id) ?? upload(r).finally(() => making.delete(r.id)); making.set(r.id, now); return now; }
async function upload(r: Rec) {
  await erasing.get(r.id);
  const { rev } = await api<{ rev: number }>('trips/' + r.id, 'PUT', { trip: r.trip }).catch(async e => {
    // 上次其實傳成功了，只是回應掉在路上：接著用那一份，把這台現在的樣子蓋上去
    if (e.status !== 409) throw e; const f = await api<Full>('trips/' + r.id); return api<{ rev: number }>(`trips/${r.id}/ops`, 'POST', { base: f.rev, cid, key: key(), ops: [{ reset: true, value: r.trip }] });
  }); let chatAt = 0;
  if (r.messages.length) chatAt = (await api<{ at: number }>(`trips/${r.id}/chat`, 'PUT', { messages: r.messages, chips: r.chips }).catch(() => ({ at: 0 }))).at;
  store.put({ ...store.get(r.id)!, rev, chatAt, role: 'owner', by: '', others: 0 }); await books.created(r.id).catch(() => {}); return rev;
}
const erasing = new Map<string, Promise<unknown>>();
hooks.erase = id => { if (state.me) erasing.set(id, wipe(id).catch(() => {}).finally(() => erasing.delete(id))); };

export interface Hear { trip(t: Trip, by?: string): void; /** 自己在別台裝置上聊的 */ chat(m: Msg[], chips: string[]): void; people(p: Person[]): void; busy(name: string): void; gone(): void; /** 別人記了帳 */ money(by: string, rows: unknown[]): void }
/** 開著的那一份：自己的修改馬上生效、背景送出；別人的修改進來就疊在底下，再把還沒送出的重套一次 */
export class Live {
  static open: Live | null = null;
  readonly id: string; rev = 0; private base: Trip | null; private pending: Op[]; private sending: Op[] = []; private late: { rev: number; ops: Op[]; by: string }[] = [];
  private on: Hear; private es: EventSource | null = null; private timer = 0; private batch = ''; private making = false; private over = false; private said = '';
  constructor(rec: Rec, on: Hear) { this.id = rec.id; this.on = on; this.rev = rec.rev ?? 0; this.base = rec.trip; this.pending = rec.pending ?? []; this.said = JSON.stringify([rec.messages, rec.chips]); Live.open = this; if (this.pending.length) void this.refresh(); this.listen(); addEventListener('online', this.wake); }
  close() { this.over = true; clearTimeout(this.timer); if (this.pending.length) void this.flush(); this.es?.close(); removeEventListener('online', this.wake); if (Live.open === this) Live.open = null; }
  private wake = () => { void this.flush(); const r = store.get(this.id); if (r) void this.saved(r); };
  private get now(): Trip | null { return [...this.sending, ...this.pending].reduce<Trip | null>((t, o) => applyOp(t, o)?.trip ?? t, this.base); }

  /** 畫面上已經套用的修改 */
  push(op: Op) {
    if ('chips' in op || !state.me || (!this.rev && !this.making)) return; // 還沒上雲端的，等存檔時整份送
    this.pending.push(op); this.keep(); clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.flush(), 120);
  }
  talked(m: Msg[], chips: string[]) { this.said = JSON.stringify([m, chips]); if (!this.over) this.on.chat(m, chips); }
  /** 復原到「還沒有行程」：雲端那份也刪了，之後再排就是新的一份 */
  blank() { this.rev = 0; this.base = null; this.pending = []; this.batch = ''; this.es?.close(); this.es = null; }
  /** 一輪結束存檔。第一次就在雲端開一份；對話是各人自己的，另外存 */
  async saved(rec: Rec) {
    if (!state.me || !rec.trip?.days.length) return;
    try {
      if (!this.rev) { if (this.making) return; this.making = true; this.base = rec.trip; try { this.rev = await create(store.get(rec.id) ?? rec); } finally { this.making = false; } this.listen(); void this.flush(); return; }
      const said = JSON.stringify([rec.messages, rec.chips]); if (said === this.said) return; this.said = said;
      const { at } = await api<{ at: number }>(`trips/${this.id}/chat`, 'PUT', { messages: rec.messages, chips: rec.chips }); const r = store.get(this.id); if (r) store.put({ ...r, chatAt: at });
    } catch (e) { this.said = ''; this.lost(e); }
  }
  private keep() { const r = store.get(this.id); if (r) store.put({ ...r, trip: this.now, rev: this.rev, pending: [...this.sending, ...this.pending] }); }
  private lost(e: unknown) { if (e instanceof Failed && (e.status === 404 || e.status === 403) && !this.over) this.on.gone(); }

  private async flush() {
    if (this.sending.length || !this.rev || !this.pending.length) return;
    this.sending = this.pending; this.pending = []; this.batch ||= key(); let ok = false;
    try {
      const r = await api<{ rev: number; trip?: Trip }>(`trips/${this.id}/ops`, 'POST', { base: this.rev, cid, key: this.batch, ops: this.sending });
      this.base = r.trip ?? this.sending.reduce<Trip | null>((t, o) => applyOp(t, o)?.trip ?? t, this.base); this.rev = r.rev; this.sending = []; this.batch = ''; ok = true;
      if (r.trip && !this.over) this.on.trip(this.now!, '');
    } catch (e) {
      const bad = e instanceof Failed && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429;
      // 斷線就放回去，連上再送（帶同一個 key，送重複也只算一次）；伺服器說不行的就別再送了
      if (!bad) this.pending = [...this.sending, ...this.pending]; else this.batch = ''; this.sending = []; this.lost(e); if (!bad && !this.over) this.timer = window.setTimeout(() => void this.flush(), 5000);
    }
    this.keep(); const late = this.late.splice(0); late.forEach(x => this.heard(x)); if (ok && this.pending.length) void this.flush();
  }
  private heard(x: { rev: number; ops: Op[]; by: string }) {
    if (this.over || x.rev <= this.rev) return; if (this.sending.length) return void this.late.push(x);
    if (x.rev !== this.rev + 1) return void this.refresh(x.by);
    this.base = x.ops.reduce<Trip | null>((t, o) => applyOp(t, o)?.trip ?? t, this.base); this.rev = x.rev; this.keep(); this.on.trip(this.now!, x.by);
  }
  /** 漏聽了幾版：拿整份回來，還沒送出的再疊上去 */
  async refresh(by = '') {
    if (!this.rev) return;
    try { const f = await api<Full>('trips/' + this.id); if (this.over || this.sending.length || f.rev < this.rev) return; const moved = f.rev !== this.rev; this.base = f.trip; this.rev = f.rev; this.keep(); if (moved) this.on.trip(this.now!, by); void this.flush(); } catch (e) { this.lost(e); }
  }
  private listen() {
    if (this.es || !this.rev || !state.me || this.over) return;
    const es = (this.es = new EventSource(`./api/trips/${this.id}/live?cid=${cid}`)), on = (k: string, f: (d: any) => void) => es.addEventListener(k, e => { if (!this.over) f(JSON.parse((e as MessageEvent).data)); });
    on('money', d => { books.heard(this.id, d); if (d.by) this.on.money(d.by, d.rows); });
    on('hello', d => { books.hello(this.id, d.money ?? 0); if (d.rev > this.rev && !this.sending.length) void this.refresh(); else void this.flush(); });
    on('ops', d => this.heard(d)); on('people', d => this.on.people((d as Person[]).filter(p => p.id !== state.me?.id))); on('busy', d => { if (d.id !== state.me?.id) this.on.busy(d.on ? d.name : ''); }); on('gone', () => { es.close(); this.on.gone(); });
    // 斷線瀏覽器會自己重連；主機重開時收到的是錯誤頁，它就放棄了，要自己再接一次
    es.onerror = () => { if (es.readyState !== EventSource.CLOSED || this.es !== es) return; this.es = null; if (!this.over) setTimeout(() => void this.refresh().then(() => this.listen()), 8000); };
  }
}

// 帳本在這台裝置上的樣子，和它跟雲端的來往。跟行程分開存、分開送，所以行程復原、分享、給 AI 看，都碰不到帳。
// 每張卡片各自獨立，最後改的算數；離線記的先標著，連上再送。
import { useSyncExternalStore } from 'react';
import { BASE, clean, cleanGone, costs, isGone, lastDay, rateId, rateRow, rename, type Gone, type Row } from '../shared/money.ts';
import { todayISO } from '../shared/trip.ts';
import { again, api, books, cid, cloud, hopeless } from './cloud.ts';
import { hooks, jot, look, ls, MONEY_DOC, MONEY_KEY, store, unheard, unstow, writeDoc } from './store.ts';

interface Book { /** 雲端的版號 */ n: number; cards: Map<string, Row | Gone>; /** 改了還沒送的 */ dirty: Set<string>; list: Row[]; /** 刪掉的，主機也知道了的 */ husks: Map<string, number> }
const all = new Map<string, Book>(), subs = new Set<() => void>();
/** 登入著的，過期了還沒再登入的，還沒問到主機、不過這台記得是誰的 */
const self = () => cloud.me ?? cloud.was ?? cloud.likely;
/** 帳上的「我」：登入了是帳號。還沒問到、登入過期的話，雲端那幾份還是原本那個人，不然會多出一個自己、互相欠錢。沒登入就叫 me，登入後再換掉 */
export const myId = (id: string) => cloud.me?.id || (store.get(id)?.rev && self()?.id) || 'me';
const inCloud = (id: string) => !!cloud.me && !!store.get(id)?.rev;

function open(id: string): Book {
  let b = all.get(id); if (b) return b;
  let raw: any = null; try { raw = JSON.parse(look(MONEY_KEY + id) ?? 'null'); } catch { /* 壞了就當沒有 */ }
  b = { n: Number(raw?.n) || 0, cards: new Map(), dirty: new Set(Array.isArray(raw?.dirty) ? raw.dirty : []), list: [], husks: new Map() }; all.set(id, b); fill(b, raw?.cards); dig(b, raw?.gone); return b;
}
/** 刪掉的還要記著一陣子：主機從備份還原的話，它又有了，得再說一次。只留最近的 */
function bury(b: Book, id: string, m = 0) { b.cards.delete(id); b.dirty.delete(id); b.husks.set(id, m); if (b.husks.size > 300) b.husks = new Map([...b.husks].sort((x, y) => y[1] - x[1]).slice(0, 300)); }
/** 旁邊的分頁說刪掉了的。它沒有、這邊還沒送的，不一定是新記的：也可能是它剛聽到刪掉了 */
function dig(b: Book, raw: unknown) { for (const x of Array.isArray(raw) ? raw : []) { const m = Number(x?.[1]) || 0; if (typeof x?.[0] === 'string' && m >= (b.cards.get(x[0])?.m ?? b.husks.get(x[0]) ?? 0)) bury(b, x[0], m); } }
function fill(b: Book, raw: unknown) { for (const x of Array.isArray(raw) ? raw : []) { const c = clean(x) ?? cleanGone(x); if (c && (b.cards.get(c.id)?.m ?? b.husks.get(c.id) ?? -1) < (c.m ?? 0)) { b.cards.set(c.id, c); b.husks.delete(c.id); } } b.list = [...b.cards.values()].filter((x): x is Row => !isGone(x)); }
function keep(id: string) {
  const b = open(id); b.list = [...b.cards.values()].filter((x): x is Row => !isGone(x));
  if (b.cards.size || b.husks.size) jot(MONEY_KEY + id, JSON.stringify({ n: b.n, cards: [...b.cards.values()], dirty: [...b.dirty], gone: [...b.husks] })); else unstow(MONEY_KEY + id); subs.forEach(f => f());
}
export const rowsOf = (id: string) => open(id).list;
export const useBook = (id: string) => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => open(id).list);

/** 寫進帳本：畫面馬上看到，連得上就送雲端 */
export function put(id: string, ...rows: (Row | Gone)[]) {
  if (!rows.length || !store.get(id)) return; if (!__ARTIFACT__ && unheard(MONEY_KEY + id)) hear(id); const b = open(id), me = myId(id); // 行程不在了，晚到的匯率不用記
  if (!b.cards.has(me) && rows.some(r => !isGone(r) && (r.k === 'cost' || r.k === 'who'))) rows = [{ k: 'who', id: me, name: (me !== 'me' && self()?.name) || '我' }, ...rows];
  // 刪掉的留個空殼，另一個分頁、別台裝置才知道要拿掉
  for (const r of rows) { const m = Math.max(Date.now(), (b.cards.get(r.id)?.m ?? b.husks.get(r.id) ?? 0) + 1); b.cards.set(r.id, { ...r, m }); b.dirty.add(r.id); b.husks.delete(r.id); }
  keep(id); send(id);
}
/** 匯入「下載我的資料」拿到的檔：帳放進這一份，那時候的自己換成現在的自己 */
export function restore(id: string, raw: unknown, from: string) { const rows = (Array.isArray(raw) ? raw : []).flatMap(x => clean(x) ?? []); if (!rows.length) return; put(id, ...rows); if (from !== myId(id)) put(id, ...rename(rows, from, myId(id))); }
export const newCard = (k = 'c') => k + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const timers = new Map<string, number>(), later = (id: string, ms: number) => { clearTimeout(timers.get(id)); timers.set(id, window.setTimeout(() => void flush(id), ms)); };
const send = (id: string) => { if (__ARTIFACT__) writeDoc(MONEY_DOC + id, () => (all.has(id) ? { money: true, id, cards: [...open(id).cards.values()] } : null)); else later(id, 120); };
/** 舊版在登入過期時記的帳，自己叫 me，送上去就變成兩個人。這台記的、或只有自己在用的，換回同一個人；跟別人一起記的不能猜 */
function mend(id: string) { const b = open(id), me = cloud.me, r = store.get(id); if (me && r?.rev && b.list.some(x => x.id === 'me') && (b.dirty.has('me') || (r.role === 'owner' && !r.others))) put(id, ...rename(b.list, 'me', me.id)); }
const busy = new Map<string, Promise<void>>();
/** 把還沒送的送上去，順便拿回別人改的 */
export function flush(id: string): Promise<void> {
  const now = busy.get(id); if (now) return now; const b = open(id);
  const run = (async () => {
    mend(id); while (b.dirty.size && inCloud(id)) {
      const rows = [...b.dirty].slice(0, 400).flatMap(i => b.cards.get(i) ?? []); if (!rows.length) { b.dirty.clear(); break; }
      const since = b.n, r = await api<Answer>(`trips/${id}/money`, 'POST', { cid, since, rows }), ours = new Set<string>(); if (all.get(id) !== b) return; if (r.back) redo(id); if (r.back || b.n < since) continue; // 等的時候這本收走了；或主機還原過、要整本重對，這個答案少了前面的
      for (const x of rows) if (b.cards.get(x.id)?.m === x.m) { ours.add(x.id); if (isGone(x)) bury(b, x.id, x.m); else b.dirty.delete(x.id); }
      const slow = r.n < b.n; take(b, r, ours); if (slow) { b.n = since; void pull(id); } keep(id);
    }
  })().catch(e => { if (hopeless(e)) { b.dirty.clear(); if (all.has(id)) keep(id); } else later(id, again(e)); }).finally(() => busy.delete(id));
  busy.set(id, run); return run;
}
interface Answer { n: number; rows: unknown[]; /** 主機從備份還原過，這台看過的是之前的：可能忘了幾筆，整本再送一次 */ back?: boolean }
/** 主機給的換上去。路上慢、比手上舊的那種，只看 ours：剛送上去、之後沒再動過的，主機怎麼說就怎麼算。不然新的會被舊的蓋掉，或跟主機一直互相更正 */
function take(b: Book, a: Answer, ours = new Set<string>()) {
  for (const x of a.rows) {
    const c = clean(x) ?? cleanGone(x), had = c && b.cards.get(c.id), mine = !!c && ours.has(c.id); if (!c || (a.n < b.n && !mine) || (had && b.dirty.has(c.id) && (had.m ?? 0) > (c.m ?? 0))) continue;
    if (isGone(c)) { bury(b, c.id, c.m); continue; } const dead = b.husks.get(c.id); b.husks.delete(c.id);
    if (!mine && dead !== undefined && dead >= (c.m ?? 0)) { b.cards.set(c.id, { id: c.id, gone: true, m: dead }); b.dirty.add(c.id); } /* 後來刪掉了，是主機忘了：再說一次 */ else { b.cards.set(c.id, c); b.dirty.delete(c.id); }
  }
  b.n = Math.max(b.n, a.n);
}
/** 拿這台裝置還沒看過的 */
export async function pull(id: string) { if (!inCloud(id)) return; await flush(id); const b = open(id), since = b.n, a = await api<Answer>(`trips/${id}/money?since=${since}`).catch(() => null); if (!a || all.get(id) !== b) return; if (b.n < since) return pull(id); if (a.back || a.n < since) { redo(id); return flush(id); } take(b, a); keep(id); if (b.dirty.size) send(id); }

books.heard = (id, d) => { const b = open(id); if (d.was > b.n) void pull(id); else { take(b, d); keep(id); if (b.dirty.size) send(id); } };
books.hello = (id, n) => { const b = open(id); if (b.dirty.size || n !== b.n) void pull(id); };
/** 主機從備份還原過：這台有的全部再送一次，也從頭拿一次。每一張留改得晚的，所以多送沒關係。-1 是連刪掉的都要講 */
function redo(id: string) { const b = open(id); b.n = -1; for (const [k, m] of b.husks) if (!b.cards.has(k)) b.cards.set(k, { id: k, gone: true, m }); b.husks.clear(); b.dirty = new Set(b.cards.keys()); keep(id); }
books.redo = () => { for (const r of store.all()) if (r.rev && ls.get(MONEY_KEY + r.id)) redo(r.id); };
books.created = async id => { const b = open(id), me = cloud.me; b.n = 0; if (!me || !b.cards.size) return; const mine = rename(b.list, 'me', me.id).map(r => (!isGone(r) && r.k === 'who' && r.id === me.id ? { ...r, name: me.name } : r)); b.dirty = new Set(b.cards.keys()); if (mine.length) put(id, ...mine); await flush(id); };
books.owed = id => open(id).dirty.size > 0;
/** 有別人一起，可是這台還沒拿到過帳本，不知道有誰 */
export const blank = (id: string) => { const r = store.get(id); return !!r?.rev && !!(r.by || r.others) && !open(id).n; };
books.sync = async at => {
  for (const r of store.all()) if (r.rev && ls.get(MONEY_KEY + r.id)) { mend(r.id); if (open(r.id).dirty.size) await flush(r.id); }
  // 還沒結束的那幾趟，帳先拿回來放著：出國沒網路才打開，也看得到、知道跟誰分。去過的不拿，不然這台放不下
  void (async () => { for (const r of store.all()) { const end = lastDay(r.trip); if (r.rev && (!end || end >= todayISO()) && ((at.get(r.id) ?? 0) !== open(r.id).n || blank(r.id))) await pull(r.id); } })();
};
books.left = me => { for (const r of store.all()) if (ls.get(MONEY_KEY + r.id)) { const b = open(r.id); b.n = 0; for (const x of rename(b.list, me, 'me')) if (isGone(x)) b.cards.delete(x.id); else b.cards.set(x.id, x.k === 'who' && x.id === 'me' ? { ...x, name: '我' } : x); keep(r.id); } };
// 同一台裝置開兩個分頁：另一個分頁記的，這邊也要有，不然之後存檔會把它蓋掉。它看過的比較新，它沒有的就是刪掉了
function hear(id: string) {
  const b = all.get(id); if (!b || store.moved) return; const now = look(MONEY_KEY + id); let raw: any = null; try { raw = JSON.parse(now ?? '{}'); } catch { return; } // 看現在存著的，不看通知裡寫的：說拿掉了，可是又有了，是登出又登入，重新拿回來的
  const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), theirs = new Map<string, number>(list(raw?.cards).map(c => [c?.id, Number(c?.m) || 0])), owed = new Set(list(raw?.dirty)), n = now ? Number(raw?.n) || 0 : b.n;
  if (n >= b.n) { b.n = n; for (const k of [...b.cards.keys()]) if (!theirs.has(k) && !b.dirty.has(k)) b.cards.delete(k); }
  for (const [k, m] of theirs) if (m >= (b.cards.get(k)?.m ?? 0)) { if (owed.has(k)) b.dirty.add(k); else b.dirty.delete(k); } fill(b, raw?.cards); dig(b, raw?.gone);
  if ([...b.dirty].some(k => { const c = b.cards.get(k); return !!c && (theirs.get(k) ?? -1) < (c.m ?? 0); })) keep(id); /* 兩邊同一刻存，它還不知道我剛記的，蓋過去了：補回去。真的有那一張才補，不然兩邊會一直互相寫 */ else subs.forEach(f => f());
}
if (!__ARTIFACT__) addEventListener('storage', e => { if (e.key?.startsWith(MONEY_KEY)) hear(e.key.slice(MONEY_KEY.length)); }); hooks.hear = id => { for (const x of id ? [id] : [...all.keys()]) if (unheard(MONEY_KEY + x)) hear(x); };
hooks.shut = id => { all.delete(id); clearTimeout(timers.get(id)); };
// artifact：帳本是另外一份文件。兩邊逐張比，留改得晚的；這台比較新的再寫回去
hooks.book = docs => {
  const seen = new Set<string>();
  for (const d of docs) { if (typeof d.id !== 'string' || !store.get(d.id)) continue; const b = open(d.id), old = new Map<string, number>((Array.isArray(d.cards) ? d.cards : []).map((x: any) => [x?.id, Number(x?.m) || 0])); seen.add(d.id); fill(b, structuredClone(d.cards)); keep(d.id); if ([...b.cards.values()].some(c => (old.get(c.id) ?? -1) < (c.m ?? 0))) send(d.id); }
  for (const r of store.all()) if (!seen.has(r.id) && ls.get(MONEY_KEY + r.id)) send(r.id);
};

// —— 匯率 ——
const looked = new Set<string>();
/** 1 外幣是幾元台幣：自己填的優先，再來是今天查到的，查不到就用上次的 */
export async function rateFor(id: string, cur: string): Promise<number | null> {
  if (cur === BASE) return 1; const had = rateRow(rowsOf(id), cur), key = cur + todayISO(); if (had?.own || (had && looked.has(key))) return had.rate;
  const q = __ARTIFACT__ ? null : await api<{ rate?: number; date?: string }>('rate/' + cur).catch(() => null); if (!q?.rate) return had?.rate ?? null;
  looked.add(key); if (had?.rate !== q.rate || had.date !== q.date) put(id, { k: 'rate', id: rateId(cur), cur, rate: q.rate, date: q.date ?? todayISO() }); return q.rate;
}
/** 記的時候查不到匯率的，現在補上 */
export async function fillRates(id: string) {
  for (const cur of new Set(costs(rowsOf(id)).filter(c => c.rate === null).map(c => c.cur))) { const rate = await rateFor(id, cur); if (rate) put(id, ...costs(rowsOf(id)).filter(c => c.rate === null && c.cur === cur).map(c => ({ ...c, rate }))); }
}
/** 改成自己換錢的匯率。past：之前記的也一起改 */
export function setRate(id: string, cur: string, rate: number, past: boolean) { put(id, { k: 'rate', id: rateId(cur), cur, rate, date: todayISO(), own: true }, ...costs(rowsOf(id)).filter(c => c.cur === cur && (past || c.rate === null)).map(c => ({ ...c, rate }))); }

// 帳本在這台裝置上的樣子，和它跟雲端的來往。跟行程分開存、分開送，所以行程復原、分享、給 AI 看，都碰不到帳。
// 每張卡片各自獨立，最後改的算數；離線記的先標著，連上再送。
import { useSyncExternalStore } from 'react';
import { BASE, clean, cleanGone, costs, isGone, rateId, rateRow, rename, type Gone, type Row } from '../shared/money.ts';
import { todayISO } from '../shared/trip.ts';
import { api, books, cid, cloud, Failed } from './cloud.ts';
import { hooks, ls, MONEY_DOC, MONEY_KEY, store, writeDoc } from './store.ts';

interface Book { /** 雲端的版號 */ n: number; cards: Map<string, Row | Gone>; /** 改了還沒送的 */ dirty: Set<string>; list: Row[] }
const all = new Map<string, Book>(), subs = new Set<() => void>();
/** 帳上的「我」：登入了是帳號，沒登入就叫 me，登入後再換掉 */
export const myId = () => cloud.me?.id ?? 'me';
const inCloud = (id: string) => !!cloud.me && !!store.get(id)?.rev;

function open(id: string): Book {
  let b = all.get(id); if (b) return b;
  let raw: any = null; try { raw = JSON.parse(ls.get(MONEY_KEY + id) ?? 'null'); } catch { /* 壞了就當沒有 */ }
  b = { n: Number(raw?.n) || 0, cards: new Map(), dirty: new Set(Array.isArray(raw?.dirty) ? raw.dirty : []), list: [] }; all.set(id, b); fill(b, raw?.cards); return b;
}
function fill(b: Book, raw: unknown) { for (const x of Array.isArray(raw) ? raw : []) { const c = clean(x) ?? cleanGone(x); if (c && (b.cards.get(c.id)?.m ?? -1) < (c.m ?? 0)) b.cards.set(c.id, c); } b.list = [...b.cards.values()].filter((x): x is Row => !isGone(x)); }
function keep(id: string) {
  const b = open(id); b.list = [...b.cards.values()].filter((x): x is Row => !isGone(x));
  if (b.cards.size) ls.set(MONEY_KEY + id, JSON.stringify({ n: b.n, cards: [...b.cards.values()], dirty: [...b.dirty] })); else ls.del(MONEY_KEY + id); subs.forEach(f => f());
}
export const rowsOf = (id: string) => open(id).list;
export const useBook = (id: string) => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => open(id).list);

/** 寫進帳本：畫面馬上看到，連得上就送雲端 */
export function put(id: string, ...rows: (Row | Gone)[]) {
  const b = open(id), me = myId(); if (!rows.length) return;
  if (!b.cards.has(me) && rows.some(r => !isGone(r) && (r.k === 'cost' || r.k === 'who'))) rows = [{ k: 'who', id: me, name: cloud.me?.name ?? '我' }, ...rows];
  // 刪掉的留個空殼，另一個分頁、別台裝置才知道要拿掉
  for (const r of rows) { const m = Math.max(Date.now(), (b.cards.get(r.id)?.m ?? 0) + 1); b.cards.set(r.id, { ...r, m }); b.dirty.add(r.id); }
  keep(id); send(id);
}
/** 匯入「下載我的資料」拿到的檔：帳放進這一份，那時候的自己換成現在的自己 */
export function restore(id: string, raw: unknown, from: string) { const rows = (Array.isArray(raw) ? raw : []).flatMap(x => clean(x) ?? []); if (!rows.length) return; put(id, ...rows); if (from !== myId()) put(id, ...rename(rows, from, myId())); }
export const newCard = (k = 'c') => k + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const timers = new Map<string, number>(), later = (id: string, ms: number) => { clearTimeout(timers.get(id)); timers.set(id, window.setTimeout(() => void flush(id), ms)); };
const send = (id: string) => { if (__ARTIFACT__) writeDoc(MONEY_DOC + id, () => (all.has(id) ? { money: true, id, cards: [...open(id).cards.values()] } : null)); else later(id, 120); };
const busy = new Map<string, Promise<void>>();
/** 把還沒送的送上去，順便拿回別人改的 */
export function flush(id: string): Promise<void> {
  const now = busy.get(id); if (now) return now; const b = open(id);
  const run = (async () => {
    while (b.dirty.size && inCloud(id)) {
      const rows = [...b.dirty].slice(0, 400).flatMap(i => b.cards.get(i) ?? []); if (!rows.length) { b.dirty.clear(); break; }
      const r = await api<Answer>(`trips/${id}/money`, 'POST', { cid, since: b.n, rows });
      for (const x of rows) if (b.cards.get(x.id)?.m === x.m) { b.dirty.delete(x.id); if (isGone(x)) b.cards.delete(x.id); }
      take(b, r); keep(id);
    }
  })().catch(e => { const no = e instanceof Failed && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429; if (no) { b.dirty.clear(); if (all.has(id)) keep(id); } else later(id, 8000); }).finally(() => busy.delete(id));
  busy.set(id, run); return run;
}
interface Answer { n: number; rows: unknown[] }
function take(b: Book, a: Answer) {
  for (const x of a.rows) {
    const c = clean(x) ?? cleanGone(x), had = c && b.cards.get(c.id); if (!c || (had && b.dirty.has(c.id) && (had.m ?? 0) > (c.m ?? 0))) continue;
    if (isGone(c)) b.cards.delete(c.id); else b.cards.set(c.id, c); b.dirty.delete(c.id);
  }
  b.n = Math.max(b.n, a.n);
}
/** 拿這台裝置還沒看過的 */
export async function pull(id: string) { if (!inCloud(id)) return; await flush(id); const b = open(id), a = await api<Answer>(`trips/${id}/money?since=${b.n}`).catch(() => null); if (a && all.get(id) === b) { take(b, a); keep(id); } }

books.heard = (id, d) => { const b = open(id); if (d.was > b.n) void pull(id); else { take(b, d); keep(id); } };
books.hello = (id, n) => { const b = open(id); if (b.dirty.size || n > b.n) void pull(id); };
books.created = async id => { const b = open(id), me = cloud.me; if (!me || !b.cards.size) return; const mine = rename(b.list, 'me', me.id).map(r => (!isGone(r) && r.k === 'who' && r.id === me.id ? { ...r, name: me.name } : r)); b.dirty = new Set(b.cards.keys()); if (mine.length) put(id, ...mine); await flush(id); };
books.sync = async () => { for (const r of store.all()) if (r.rev && ls.get(MONEY_KEY + r.id) && open(r.id).dirty.size) await flush(r.id); };
books.left = me => { for (const r of store.all()) if (ls.get(MONEY_KEY + r.id)) { const b = open(r.id); b.n = 0; for (const x of rename(b.list, me, 'me')) if (isGone(x)) b.cards.delete(x.id); else b.cards.set(x.id, x.k === 'who' && x.id === 'me' ? { ...x, name: '我' } : x); keep(r.id); } };
// 同一台裝置開兩個分頁：另一個分頁記的，這邊也要有，不然之後存檔會把它蓋掉
if (!__ARTIFACT__) addEventListener('storage', e => {
  const b = e.key?.startsWith(MONEY_KEY) && all.get(e.key.slice(MONEY_KEY.length)); if (!b || !e.newValue) return; let raw: any = null; try { raw = JSON.parse(e.newValue); } catch { return; }
  fill(b, raw?.cards); for (const x of Array.isArray(raw?.dirty) ? raw.dirty : []) if (b.cards.has(x)) b.dirty.add(x); subs.forEach(f => f());
});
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

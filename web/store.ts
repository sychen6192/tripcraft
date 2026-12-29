import { useSyncExternalStore } from 'react';
import { slim, type Msg } from '../shared/chat.ts';
import type { sceneOf } from '../shared/money-talk.ts';
import type { Op, Trip } from '../shared/trip.ts';
import type { Collection } from './claude.d.ts';
import { openCloud } from './platform.ts';

export interface Rec {
  id: string; updatedAt: number; trip: Trip | null; messages: Msg[]; chips: string[]; synced?: boolean; example?: boolean;
  // 以下是自架版登入後才有的，見 cloud.ts：雲端版號、對話存檔時間、我的身分、誰的行程、幾個人一起編、還沒送出的修改
  rev?: number; chatAt?: number; role?: 'owner' | 'edit'; by?: string; others?: number; pending?: Op[];
  /** pending 的前 n 個送過一次，不知道主機有沒有收到。再送要用同一個 key，主機才認得出是同一批 */ sent?: { key: string; n: number };
  /** 主機正在寫、還沒收完的那一輪 */ run?: Run;
}
/** 一輪寫到哪裡了。頁面被關掉再打開時，靠這個接回去：n 是已經套用過幾個修改，before 是動手之前的樣子 */
export interface Run { id: string; n: number; before: { trip: Trip | null; example: boolean }; example: boolean; fresh: boolean; expect: number; did: string[]; says: string[]; /** 送出去時的帳本，模型回的編號要照這個對 */ book: ReturnType<typeof sceneOf> | null }
const KEY = 'tpw:trip:';
/** 行程頁上的勾選和打卡，一趟一份 */
export const PAGE_KEY = 'tpw:page:';
/** 帳本，一趟一本，見 money.ts */
export const MONEY_KEY = 'tpw:money:', MONEY_DOC = 'money-';
export const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const ls = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* 沒有就算了 */ } },
};
const parse = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

// 第一版 artifact 存的是 chat: [{role,text}]，讀進來時轉成現在的訊息格式
function upgrade(r: any): Rec | null {
  if (!r?.id || !(r.trip?.days || r.run)) return null;
  const messages: Msg[] = r.messages ?? (r.chat ?? []).filter((m: any) => m.role !== 'note').map((m: any, i: number) => ({
    id: `${r.id}-${i}`, role: m.role, parts: [{ type: 'text', text: (m.pick ? `（針對${m.pick}）` : '') + m.text }, ...(m.did ? [{ type: 'data-did', data: m.did }] : [])],
  }));
  return { id: r.id, updatedAt: r.updatedAt ?? 0, trip: r.trip, messages, chips: r.chips ?? [], synced: r.synced, ...(r.rev && { rev: r.rev, chatAt: r.chatAt, role: r.role, by: r.by, others: r.others, pending: r.pending, sent: r.sent }), ...(r.run && { run: r.run }) };
}

const all = new Map<string, Rec>();
let cloud: Collection | null = null, loaded = false, snap = { list: [] as Rec[], cloud: false, /** 有沒有雲端，已經問清楚了 */ loaded };
const subs = new Set<() => void>();
/** 剛刪掉、還能復原的，和它的計時器。畫面上看不到，但什麼都還沒動：雲端的、分享的連結、帳本都還在 */
const bin = new Map<string, number>();
const changed = () => { snap = { list: [...all.values()].filter(r => !bin.has(r.id)).sort((a, b) => b.updatedAt - a.updatedAt), cloud: !!cloud, loaded }; subs.forEach(f => f()); };
const local = (id: string) => ls.set(KEY + id, JSON.stringify(all.get(id)));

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

/** erase：刪除時順便刪雲端的（cloud.ts）。book、shut：讀到雲端的帳本、行程從這台拿掉（money.ts） */
export const hooks: { /** 刪掉還在寫的那份：叫主機停 */ halt?: (run: string) => void; erase?: (id: string) => void; book?: (docs: any[]) => void; shut?: (id: string) => void } = {};
export const store = {
  get: (id: string) => all.get(id),
  /** 先收起來，過幾秒才真的刪。回傳的函式是反悔 */
  toss(id: string) { const go = () => { if (bin.delete(id)) store.remove(id); }; clearTimeout(bin.get(id)); bin.set(id, window.setTimeout(go, 6500)); changed(); return () => { clearTimeout(bin.get(id)); if (bin.delete(id)) changed(); }; },
  /** 人要走了，收起來的現在就刪。回傳有沒有刪到 */
  sweep() { const ids = [...bin.keys()]; for (const id of ids) { clearTimeout(bin.get(id)); bin.delete(id); store.remove(id); } return ids.length > 0; },
  all: () => [...all.values()],
  /** 照原樣寫進這台裝置，不送雲端。cloud.ts 用 */
  put(r: Rec) { all.set(r.id, r); local(r.id); changed(); },
  drop(id: string) { all.delete(id); for (const k of [KEY, PAGE_KEY, MONEY_KEY]) ls.del(k + id); hooks.shut?.(id); changed(); },
  /** 登出：雲端有的從這台拿掉，只留還沒上傳的 */
  forget() { for (const r of [...all.values()]) if (r.rev) this.drop(r.id); },
  /** 主機還在寫的時候，每套用一個修改就記一次。只記在這台 */
  keep(r: Pick<Rec, 'id' | 'trip' | 'chips'> & { run: Run; messages?: Msg[] }) { const old = all.get(r.id); all.set(r.id, { updatedAt: Date.now(), ...old, id: r.id, trip: r.trip, chips: r.chips, run: r.run, messages: r.messages ? slim(r.messages) : old?.messages ?? [] }); local(r.id); changed(); },
  /** 回傳 false 代表哪裡都沒存成 */
  save(r: Rec) {
    if (r.example || !r.trip?.days.length) { if (all.get(r.id)?.run) this.drop(r.id); return true; } // 只是問個問題，沒有排成行程就不留
    all.set(r.id, { ...all.get(r.id), run: undefined, id: r.id, updatedAt: Date.now(), trip: r.trip, messages: slim(r.messages), chips: r.chips, synced: all.get(r.id)?.synced ?? false });
    const ok = local(r.id); push(r.id); changed(); return ok || !!cloud;
  },
  remove(id: string) { const had = all.get(id)?.rev, run = all.get(id)?.run; if (run) hooks.halt?.(run.id); this.drop(id); push(id); if (__ARTIFACT__) writeDoc(MONEY_DOC + id, () => null); if (had) hooks.erase?.(id); },
  load: () => store.open().finally(() => { loaded = true; changed(); }),
  async open() {
    try { for (const k of Object.keys(localStorage)) if (k.startsWith(KEY)) { const r = upgrade(parse(ls.get(k))); if (r) all.set(r.id, r); } } catch { /* 瀏覽器不給用 */ }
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

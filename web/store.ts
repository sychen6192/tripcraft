import { useSyncExternalStore } from 'react';
import { slim, type Msg } from '../shared/chat.ts';
import type { Op, Trip } from '../shared/trip.ts';
import type { Collection } from './claude.d.ts';
import { openCloud } from './platform.ts';

export interface Rec {
  id: string; updatedAt: number; trip: Trip | null; messages: Msg[]; chips: string[]; synced?: boolean; example?: boolean;
  // 以下是自架版登入後才有的，見 cloud.ts：雲端版號、對話存檔時間、我的身分、誰的行程、幾個人一起編、還沒送出的修改
  rev?: number; chatAt?: number; role?: 'owner' | 'edit'; by?: string; others?: number; pending?: Op[];
}
const KEY = 'tpw:trip:';
/** 行程頁上的勾選和打卡，一趟一份 */
export const PAGE_KEY = 'tpw:page:';
export const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const ls = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* 沒有就算了 */ } },
};
const parse = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

// 第一版 artifact 存的是 chat: [{role,text}]，讀進來時轉成現在的訊息格式
function upgrade(r: any): Rec | null {
  if (!r?.id || !r.trip?.days) return null;
  const messages: Msg[] = r.messages ?? (r.chat ?? []).filter((m: any) => m.role !== 'note').map((m: any, i: number) => ({
    id: `${r.id}-${i}`, role: m.role, parts: [{ type: 'text', text: (m.pick ? `（針對${m.pick}）` : '') + m.text }, ...(m.did ? [{ type: 'data-did', data: m.did }] : [])],
  }));
  return { id: r.id, updatedAt: r.updatedAt ?? 0, trip: r.trip, messages, chips: r.chips ?? [], synced: r.synced, ...(r.rev && { rev: r.rev, chatAt: r.chatAt, role: r.role, by: r.by, others: r.others, pending: r.pending }) };
}

const all = new Map<string, Rec>();
let cloud: Collection | null = null, snap = { list: [] as Rec[], cloud: false };
const subs = new Set<() => void>();
const changed = () => { snap = { list: [...all.values()].sort((a, b) => b.updatedAt - a.updatedAt), cloud: !!cloud }; subs.forEach(f => f()); };
const local = (id: string) => ls.set(KEY + id, JSON.stringify(all.get(id)));

// 同一份文件一次只寫一筆；寫的途中又改了，就再寫最新的那份
const jobs = new Map<string, { again: boolean }>();
function push(id: string) {
  if (!cloud) return;
  const busy = jobs.get(id); if (busy) { busy.again = true; return; }
  const job = { again: false }, rec = all.get(id); jobs.set(id, job);
  (rec ? cloud.doc(id).set({ ...rec, synced: true }) : cloud.doc(id).delete())
    .then(() => { const r = all.get(id); if (r) { r.synced = true; local(id); } }, (e: any) => { if (e?.code === 'invalid_argument' || e?.code === 'revoked') { cloud = null; changed(); } })
    .finally(() => { jobs.delete(id); if (job.again) push(id); });
}

/** 刪除時順便刪雲端的，由 cloud.ts 掛上來 */
export const hooks: { erase?: (id: string) => void } = {};
export const store = {
  get: (id: string) => all.get(id),
  all: () => [...all.values()],
  /** 照原樣寫進這台裝置，不送雲端。cloud.ts 用 */
  put(r: Rec) { all.set(r.id, r); local(r.id); changed(); },
  drop(id: string) { all.delete(id); for (const k of [KEY, PAGE_KEY]) ls.del(k + id); changed(); },
  /** 登出：雲端有的從這台拿掉，只留還沒上傳的 */
  forget() { for (const r of [...all.values()]) if (r.rev) this.drop(r.id); },
  /** 回傳 false 代表哪裡都沒存成 */
  save(r: Rec) {
    if (r.example || !r.trip?.days.length) return true;
    all.set(r.id, { ...all.get(r.id), id: r.id, updatedAt: Date.now(), trip: r.trip, messages: slim(r.messages), chips: r.chips, synced: all.get(r.id)?.synced ?? false });
    const ok = local(r.id); push(r.id); changed(); return ok || !!cloud;
  },
  remove(id: string) { const had = all.get(id)?.rev; this.drop(id); push(id); if (had) hooks.erase?.(id); },
  async load() {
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
    if (!s.metadata.fromCache) for (const [id, r] of [...all]) if (!seen.has(id)) { if (r.synced) { all.delete(id); ls.del(KEY + id); } else late.push(id); }
    late.forEach(push); changed();
  },
};
export const useStore = () => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => snap);

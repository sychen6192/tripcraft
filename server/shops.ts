// 真的店家清單的窗口。東西在另一條執行緒（shops-worker.ts），這裡只管開它、問它，它壞了就當作沒有。
// 開了才有（server/index.ts、npm run try）。沒開的時候問什麼都是「沒得找」，不會自己連出去。
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Kind } from './kinds.ts';
import type { Pt, Spot } from './places.ts';

/** 一家店。address 是門牌，type 是賣哪一類 */
export interface Shop extends Spot { kind: Kind | ''; /** 資料自己說的「真的有這家」的機率 */ sure: number; tel?: string; site?: string; /** 離問的地方幾公尺 */ far?: number; /** 這個名字出現在附近幾家的店名裡。很多的多半是地名 */ often?: number }

const /** 沒有回應就先休息一下，不要每個人都等到逾時。第一次休息半分鐘（剛開機，網路可能還沒好），一直不行才拉長到五分鐘 */ REST = 5 * 60_000, rest = () => Math.min(REST, 30_000 * 2 ** (fails - 1)), /** 這麼久沒人問就把執行緒關掉，兩三百 MB 的記憶體還給主機。再問的時候一瞬間就開好 */ IDLE = 10 * 60_000, BAD = /malformed|not a database|corrupt/i;
let worker: Worker | null = null, start: (() => Worker) | null = null, next = 0, broke = 0, fails = 0, idle: NodeJS.Timeout | undefined; const waits = new Map<number, { ok(v: any): void; no(e: Error): void }>();
/** 開始用。dir 是放資料的地方，most 是最多佔幾 MB */
export function openShops(url: string, dir: string, most = 800) {
  const file = join(dir, 'shops.db'); mkdirSync(dir, { recursive: true });
  start = () => {
    const w = new Worker(new URL('./shops-worker.ts', import.meta.url), { workerData: { url, file, most: most * 1e6 }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    /** 檔案壞了就整份丟掉重來：都是抓得回來的東西 */
    const gone = (why: string) => { if (worker !== w) return; worker = null; broke = Date.now(); fails++; for (const x of waits.values()) x.no(new Error(why)); waits.clear(); void w.terminate().then(() => { if (BAD.test(why)) for (const x of ['', '-wal', '-shm']) rmSync(file + x, { force: true }); }); console.warn(`[shops] 店家清單停了，${rest() / 1000} 秒後再開：${why}`); };
    w.on('message', (m: { id: number; value?: unknown; error?: string }) => { const x = waits.get(m.id); waits.delete(m.id); if (!waits.size) w.unref(); if (m.error === undefined) { fails = 0; return x?.ok(m.value); } x?.no(new Error(m.error)); if (BAD.test(m.error)) gone(m.error); });
    w.on('error', e => gone(e instanceof Error ? e.message : String(e))); w.on('exit', c => gone('結束代碼 ' + c)); return w;
  };
}
export const closeShops = async () => { const w = worker; worker = start = null; broke = fails = 0; clearTimeout(idle); for (const x of waits.values()) x.no(new Error('關掉了')); waits.clear(); await w?.terminate(); };
/** 現在能不能用 */
export const shopsOn = () => !!start && Date.now() - broke >= rest();
/** 問一件事，最多等 ms 毫秒。沒開、太久、出錯都是 null；太久的它會在後面繼續做，下次就有了 */
function ask<T>(q: object, ms: number): Promise<T | null> {
  if (!shopsOn()) return Promise.resolve(null); clearTimeout(idle); idle = setTimeout(() => { const w = worker; if (waits.size || !w) return; worker = null; void w.terminate(); }, IDLE); idle.unref();
  const job = new Promise<T>((ok, no) => { const w = (worker ??= start!()), id = ++next; waits.set(id, { ok, no }); w.ref(); w.postMessage({ ...q, id }); }).catch((e: Error) => { if (!/抓太多/.test(e.message) && Date.now() - broke >= rest()) { broke = Date.now(); fails++; console.warn(`[shops] 店家清單現在沒有，${rest() / 1000} 秒後再試：${e.message}`); } return null; }); // 一個人抓到上限，不關別人的事
  return Promise.race([job, new Promise<null>(r => setTimeout(r, ms, null).unref())]);
}
/** 先把那一帶抓好，後面問才快。有沒有就看回 true 還是 false */
export const ready = async (at: Pt | undefined, ms = 12_000) => (at ? !!(await ask<boolean>({ op: 'load', lat: at.lat, lng: at.lng }, ms)) : false);
/** 開機先把目錄抓好，第一個客人才不用等 */
export const warm = () => void ask({ op: 'index' }, 60_000);
/** 附近名字像的。null 是沒得找，不能說沒有這家 */
export const findShop = async (names: string[], at: Pt, wide = 0.1) => (names.length ? ask<Shop[]>({ op: 'find', names: names.slice(0, 8), lat: at.lat, lng: at.lng, wide }, 12_000) : []);
/** 附近的這一種，靠得住的、近的在前面 */
export const around = async (at: Pt, kind: Kind, o: { words?: string[]; within?: number; n?: number } = {}) => (await ask<Shop[]>({ op: 'near', lat: at.lat, lng: at.lng, kind, words: o.words ?? [], within: o.within ?? 800, n: o.n ?? 12 }, 12_000)) ?? [];

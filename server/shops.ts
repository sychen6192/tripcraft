// 真的店家清單的窗口。東西在另一條執行緒（shops-worker.ts），這裡只管開它、問它，它壞了就當作沒有。
// 開了才有（server/index.ts、npm run try）。沒開的時候問什麼都是「沒得找」，不會自己連出去。
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Kind } from './kinds.ts';
import type { Pt, Spot } from './places.ts';

/** 一家店。address 是門牌，type 是賣哪一類 */
export interface Shop extends Spot { kind: Kind | ''; /** 資料自己說的「真的有這家」的機率 */ sure: number; tel?: string; site?: string; /** 離問的地方幾公尺 */ far?: number; /** 這個名字出現在附近幾家的店名裡。很多的多半是地名 */ often?: number }

const /** 整份都不能用（目錄抓不到、執行緒倒了）就先休息一下，不要每個人都等到逾時。只有一帶沒抓成的，由執行緒自己記，抓好的別帶照樣問得到。第一次休息半分鐘（剛開機，網路可能還沒好），一直不行才拉長到五分鐘 */ REST = 5 * 60_000, rest = () => Math.min(REST, 30_000 * 2 ** (fails - 1)), /** 這麼久沒人問就把執行緒關掉，兩三百 MB 的記憶體還給主機。再問的時候一瞬間就開好 */ IDLE = 10 * 60_000, BAD = /malformed|not a database|corrupt/i;
let worker: Worker | null = null, start: (() => Worker) | null = null, next = 0, broke = 0, fails = 0, idle: NodeJS.Timeout | undefined; const waits = new Map<number, { ok(v: any): void; no(e: Error): void }>();
/** 是誰要的：抓資料要花流量，一個人一天有上限。執行緒會把它寫進檔案，所以只給亂碼，主機重開就換一組，看不出是哪個帳號、哪個位址 */
const by = new AsyncLocalStorage<string>(), SALT = randomBytes(16);
/** 這裡面查的都算在他頭上 */
export const forWhom = <T>(who: string, f: () => T): T => by.run(createHmac('sha256', SALT).update(who).digest('base64url').slice(0, 12), f);
/** 開始用。dir 是放資料的地方，most 是最多佔幾 MB */
export function openShops(url: string, dir: string, most = 800) {
  const file = join(dir, 'shops.db'); mkdirSync(dir, { recursive: true });
  start = () => {
    const w = new Worker(new URL('./shops-worker.ts', import.meta.url), { workerData: { url, file, most: most * 1e6 }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    /** 檔案壞了就整份丟掉重來：都是抓得回來的東西 */
    const gone = (why: string) => { if (worker !== w) return; worker = null; broke = Date.now(); fails++; for (const x of waits.values()) x.no(new Error(why)); waits.clear(); void w.terminate().then(() => { if (BAD.test(why)) for (const x of ['', '-wal', '-shm']) rmSync(file + x, { force: true }); }); console.warn(`[shops] 店家清單停了，${rest() / 1000} 秒後再開：${why}`); };
    w.on('message', (m: { id: number; value?: unknown; error?: string; soft?: 'say' | 'hush' }) => { const x = waits.get(m.id); waits.delete(m.id); if (!waits.size) w.unref(); if (m.error === undefined) { fails = 0; return x?.ok(m.value); } x?.no(Object.assign(new Error(m.error), { soft: m.soft })); if (BAD.test(m.error)) gone(m.error); });
    w.on('error', e => gone(e instanceof Error ? e.message : String(e))); w.on('exit', c => gone('結束代碼 ' + c)); return w;
  };
}
export const closeShops = async () => { const w = worker; worker = start = null; broke = fails = 0; clearTimeout(idle); for (const x of waits.values()) x.no(new Error('關掉了')); waits.clear(); await w?.terminate(); };
/** 現在能不能用。時鐘調過的，往前往後都算 */
export const shopsOn = () => !!start && Math.abs(Date.now() - broke) >= rest();
/** 問一件事，最多等 ms 毫秒。沒開、太久、出錯都是 null；太久的它會在後面繼續做，下次就有了 */
function ask<T>(q: object, ms: number): Promise<T | null> {
  if (!shopsOn()) return Promise.resolve(null); clearTimeout(idle); idle = setTimeout(() => { const w = worker; if (waits.size || !w) return; worker = null; void w.terminate(); }, IDLE); idle.unref();
  const job = new Promise<T>((ok, no) => { const w = (worker ??= start!()), id = ++next; waits.set(id, { ok, no }); w.ref(); w.postMessage({ ...q, id, who: by.getStore() ?? '' }); }).catch((e: Error & { soft?: string }) => { if (e.soft) { if (e.soft === 'say') console.warn(`[shops] 有一帶的店家清單沒抓成，抓好的還能用：${e.message}`); } else if (shopsOn()) { broke = Date.now(); fails++; console.warn(`[shops] 店家清單現在沒有，${rest() / 1000} 秒後再試：${e.message}`); } return null; });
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

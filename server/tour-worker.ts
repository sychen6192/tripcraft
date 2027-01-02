// 觀光署的景點資料：一天出一版，壓縮檔三 MB，解開十五 MB，六千個景點。抓、解壓縮、整理都在這條執行緒，大家的要求才不會卡住；做完就結束，記憶體還給主機。
// 檔案留在 DATA_DIR/tour.zip。連不到、抓到的不對，就用上次那一份。過年是哪幾天、公告到期了沒有是照今天算的，所以檔案沒換也要重新整理一次。
import { readFileSync, renameSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { inflateRawSync } from 'node:zlib';
import { sightOf, type Sight } from './sights.ts';

const { url, file, least, today } = workerData as { url: string; file: string; /** 至少要有幾個景點，不然就是抓到別的東西 */ least: number; today: string };
const MB = 1e6, MOST = 30 * MB;
/** 壓縮檔裡的這一個 JSON */
function pull(zip: Buffer, want: string): any {
  let end = zip.length - 22; while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--; if (end < 0) throw new Error('抓到的不是壓縮檔'); let p = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n--; ) {
    const len = zip.readUInt16LE(p + 28), at = zip.readUInt32LE(p + 42), size = zip.readUInt32LE(p + 20), packed = zip.readUInt16LE(p + 10), name = zip.toString('utf8', p + 46, p + 46 + len); p += 46 + len + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32); if (name.split('/').at(-1) !== want) continue;
    const from = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28), raw = zip.subarray(from, from + size); return JSON.parse((packed ? inflateRawSync(raw, { maxOutputLength: 200 * MB }) : raw).toString('utf8').replace(/^\uFEFF/, ''));
  }
  throw new Error(`壓縮檔裡少了 ${want}`);
}
/** 裡面的那一串，欄位叫什麼都可以 */
const rows = (x: unknown): Record<string, any>[] => (Array.isArray(x) ? x : Object.values((x ?? {}) as object).find(Array.isArray) ?? []);
function read(zip: Buffer): Sight[] {
  const all = rows(pull(zip, 'AttractionList.json')), times = new Map(rows(pull(zip, 'AttractionServiceTimeList.json')).map(x => [x?.AttractionID, x?.ServiceTimes])), list = all.flatMap(x => sightOf(x, times.get(x?.AttractionID), today) ?? []);
  if (list.length < least || list.length < all.length / 2) throw new Error(`只讀得懂 ${list.length} 個景點（總共 ${all.length} 個），可能換了格式`);
  const shut = list.filter(s => s.hold).length; if (shut > 20 + list.length / 5) throw new Error(`${list.length} 個景點裡有 ${shut} 個寫著沒有開放，不太可能，可能換了格式`); return list; // 平常一百個出頭
}
async function grab(since: number): Promise<{ zip: Buffer; when: number } | null> {
  const r = await fetch(url, { headers: since ? { 'if-modified-since': new Date(since).toUTCString() } : {}, signal: AbortSignal.timeout(180_000) }); if (r.status === 304) return null; if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
  const parts: Uint8Array[] = []; let size = 0; for await (const b of r.body) { size += b.length; if (size > MOST) throw new Error('檔案大得不對勁'); parts.push(b); } return { zip: Buffer.concat(parts), when: Date.parse(r.headers.get('last-modified') ?? '') || 0 };
}

const say = (m: { list?: Sight[]; error?: string }) => parentPort!.postMessage(m); let since = 0;
try { say({ list: read(readFileSync(file)) }); since = statSync(file).mtimeMs; } catch { /* 還沒抓過，或存著的那份壞了：重抓 */ }
try {
  const got = await grab(since); if (got) {
    const list = read(got.zip); say({ list }); writeFileSync(file + '.new', got.zip); if (got.when) utimesSync(file + '.new', got.when / 1000, got.when / 1000); renameSync(file + '.new', file);
  }
} catch (e) { const x = e as Error & { cause?: Error }; say({ error: x.cause?.message ?? x.message }); }

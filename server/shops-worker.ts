// 真的店家清單。資料是 Overture Maps 的 places：全世界九千多萬筆，每個月更新，可以商用，不用金鑰。
// 整份十幾 GB，可是照地區切成八千多塊，每塊都寫了範圍，所以要去哪就抓那幾塊，一個城市幾 MB、幾秒鐘，存在 DATA_DIR/shops.db。
// 解壓縮、寫資料庫很吃 CPU，整個放在另一條執行緒，大家的要求才不會卡住。這裡壞掉也只是少了清單，主機照跑。
import { parentPort, workerData } from 'node:worker_threads';
import { zstdDecompressSync } from 'node:zlib';
import { parquetMetadataAsync, parquetReadObjects, type AsyncBuffer, type FileMetaData, type SchemaElement } from 'hyparquet';
import { trad } from '../shared/words.ts';
import { kindOf, type Kind } from './kinds.ts';
import type { Shop } from './shops.ts';
import { DatabaseSync } from './sqlite.ts';

const { url, file, most } = workerData as { url: string; file: string; /** 最多佔幾個位元組 */ most: number };
const DAY = 86400_000, /** 一個月才出一版，不用一直問 */ FRESH = 30 * DAY, /** 它自己說的「真的有這家」的機率，太低的不算數 */ SURE = 0.35;
/** 抓一帶，往外幾度（十幾公里） */
const WIDE = 0.15, /** 大城市一次最多幾塊，從近的開始 */ PARTS = 60, /** 同時抓幾塊，大家加起來。多了也快不了多少，只是多吃記憶體 */ CREW = 2, /** 大家一小時最多抓幾塊，大約 1 GB */ HOURLY = 1800, /** 一個人一天最多抓幾塊，二十幾個城市。有人一直換地方，也用不光大家的 */ MINE = 600, /** 沒抓成先休息多久，從半分鐘起跳 */ REST = 5 * 60_000;
/** 只拿這幾欄 */
const NEED = ['names.primary', 'names.common.key_value.key', 'names.common.key_value.value', 'basic_category', 'taxonomy.primary', 'confidence', 'operating_status', 'websites.list.element', 'phones.list.element', 'addresses.list.element.freeform', 'bbox.xmin', 'bbox.ymin'];

const db = new DatabaseSync(file);
// 都是抓得回來的東西，寫的時候不等硬碟：停電弄壞了，shops.ts 會整份丟掉重抓。auto_vacuum 要最先講，開了 wal 才講就沒有用
db.exec(`pragma busy_timeout = 5000; pragma auto_vacuum = incremental; pragma journal_mode = wal; pragma synchronous = off;
  create table if not exists meta (k text primary key, v text not null) without rowid;
  create table if not exists part (id integer primary key, file text not null, size integer not null, rows integer not null, x0 real not null, x1 real not null, y0 real not null, y1 real not null, cols text not null, got integer not null default 0, used integer not null default 0);
  create table if not exists shop (id integer primary key, part integer not null, cell integer not null, kind text not null, what text not null, name text not null, also text not null, lat real not null, lng real not null, addr text not null, tel text not null, site text not null, sure real not null);
  create index if not exists shop_cell on shop(cell); create index if not exists shop_part on shop(part);
  create table if not exists spent (hour integer not null, who text not null, n integer not null, primary key (hour, who)) without rowid;
  create virtual table if not exists word using fts5(g, content='', contentless_delete=1);`);
const get = <T>(sql: string, ...a: (string | number)[]) => db.prepare(sql).get(...a) as T | undefined, all = <T>(sql: string, ...a: (string | number)[]) => db.prepare(sql).all(...a) as T[], run = (sql: string, ...a: (string | number)[]) => db.prepare(sql).run(...a);
const meta = (k: string) => get<{ v: string }>('select v from meta where k = ?', k)?.v, keep = (k: string, v: string | number) => run('insert into meta values (?, ?) on conflict do update set v = excluded.v', k, String(v));
/** 一起成功，不然就都不算 */
function whole(f: () => void) { db.exec('begin'); try { f(); db.exec('commit'); } catch (e) { db.exec('rollback'); throw e; } }
/** 一次幾個一起做 */
async function crew<T>(n: number, jobs: T[], f: (x: T) => Promise<void>) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => { while (i < jobs.length) await f(jobs[i++]); })); }

// —— 抓 ——
const ask = async (u: string, headers: Record<string, string> = {}) => { const r = await fetch(u, { headers, signal: AbortSignal.timeout(30_000) }); if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); return r; };
/** 只抓檔案中間的一段 */
const slice = (key: string, size: number): AsyncBuffer => ({ byteLength: size, slice: async (a, b = size) => (await ask(`${url}/${key.split('/').map(encodeURIComponent).join('/')}`, { range: `bytes=${a}-${b - 1}` })).arrayBuffer() });
const list = async (prefix: string, more = '') => (await ask(`${url}/?list-type=2&prefix=${encodeURIComponent(prefix)}${more}`)).text();
const newest = async () => { const last = [...(await list('release/', '&delimiter=/')).matchAll(/<Prefix>(release\/[\d.-]+\/)<\/Prefix>/g)].map(m => m[1]).sort().at(-1); if (!last) throw new Error('找不到最新的一版'); return last; };
/** 每個檔案有哪幾塊、在哪、範圍多大。整份目錄五十幾 MB，抓一次，只留用得到的數字 */
async function catalog(last: string) {
  const files = [...(await list(`${last}theme=places/type=place/`)).matchAll(/<Key>([^<]+\.parquet)<\/Key>[^]*?<Size>(\d+)<\/Size>/g)].map(m => ({ key: m[1], size: +m[2] })), rows: (string | number)[][] = []; let schema = ''; if (!files.length) throw new Error('這一版是空的');
  await crew(CREW, files, async f => {
    const m = await parquetMetadataAsync(slice(f.key, f.size), { initialFetchSize: 3_400_000, geoparquet: false }); schema ||= JSON.stringify(slim(m.schema));
    for (const g of m.row_groups) {
      const by = new Map(g.columns.map(c => [c.meta_data!.path_in_schema.join('.'), c.meta_data!])), stat = (c: string, k: 'min_value' | 'max_value') => Number(by.get(c)?.statistics?.[k]), at = [stat('bbox.xmin', 'min_value'), stat('bbox.xmax', 'max_value'), stat('bbox.ymin', 'min_value'), stat('bbox.ymax', 'max_value')];
      if (at.every(Number.isFinite)) rows.push([f.key, f.size, Number(g.num_rows), ...at, JSON.stringify(NEED.map(n => { const c = by.get(n); if (!c) throw new Error('格式變了，少了 ' + n); return [c.type, c.codec, Number(c.num_values), Number(c.total_compressed_size), Number(c.data_page_offset), Number(c.dictionary_page_offset ?? 0)]; }))]);
    }
  });
  if (!rows.length) throw new Error('格式變了，沒有寫範圍'); return { rows, schema };
}
/** 欄位表只留要用的那幾支 */
function slim(flat: SchemaElement[]): SchemaElement[] {
  let i = 0; const walk = (path: string[]): SchemaElement[] => { const e = flat[i++], here = i === 1 ? [] : [...path, e.name], kids: SchemaElement[][] = []; for (let k = 0; k < (e.num_children ?? 0); k++) { const x = walk(here); if (x.length) kids.push(x); } return e.num_children ? (kids.length ? [{ ...e, num_children: kids.length }, ...kids.flat()] : []) : NEED.includes(here.join('.')) ? [e] : []; };
  return walk([]);
}
let indexing: Promise<void> | undefined;
/** 目錄好了沒，一個月看一次有沒有新的。看不到新的就先用舊的，明天再看；again 是舊的那一版已經被拿掉了 */
const ready = (again = false) => (indexing ??= index(again).finally(() => { indexing = undefined; }));
async function index(again: boolean): Promise<void> {
  const now = Date.now(), had = meta('release'); if (had && !again && now - Number(meta('at')) < FRESH) return; let last = '';
  try {
    last = await newest(); if (last === had) { if (again) throw new Error('這一版的檔案不見了'); return void keep('at', now); }
    // 整份五十幾 MB。讀不懂的那一版，一天只試一次
    if (meta('bad') === last && now - Number(meta('badAt')) < DAY) throw new Error('這一版讀不懂，明天再試'); const { rows, schema } = await catalog(last);
    // 換新的一版，舊的店就整份不要：下次要用再抓，幾秒鐘
    whole(() => { db.exec("delete from part; delete from shop; insert into word(word) values ('delete-all')"); const put = db.prepare('insert into part (file, size, rows, x0, x1, y0, y1, cols) values (?, ?, ?, ?, ?, ?, ?, ?)'); for (const r of rows) put.run(...r); keep('schema', schema); keep('release', last); keep('at', now); });
    db.exec('pragma incremental_vacuum'); console.log(`[shops] 店家清單的目錄好了，${last.slice(8, -1)} 這一版，${rows.length} 塊`);
  } catch (e) {
    if (last && !(e as { status?: number }).status && /格式|是空的/.test((e as Error).message)) { keep('bad', last); keep('badAt', now); } if (!had || again) throw e;
    keep('at', now - FRESH + DAY); console.warn('[shops] 看不到新的一版，先用舊的：' + (e as Error).message);
  }
}

interface Part { id: number; file: string; size: number; rows: number; x0: number; x1: number; y0: number; y1: number; cols: string; got: number }
interface Raw { names?: { primary?: string; common?: Record<string, string> | { key: string; value: string }[] | null }; basic_category?: string | null; taxonomy?: { primary?: string | null } | null; confidence?: number; operating_status?: string | null; websites?: string[] | null; phones?: string[] | null; addresses?: { freeform?: string | null }[] | null; bbox?: { xmin: number; ymin: number } }
/** 一塊的目錄，照解析器要的樣子拼回去 */
const metaOf = (p: Part): FileMetaData => ({ version: 2, schema: JSON.parse(meta('schema')!), num_rows: BigInt(p.rows), metadata_length: 0, row_groups: [{ num_rows: BigInt(p.rows), total_byte_size: 0n, columns: (JSON.parse(p.cols) as [string, string, number, number, number, number][]).map(([type, codec, n, size, data, dict], i) => ({ file_offset: 0n, meta_data: { type, codec, encodings: ['PLAIN', 'RLE', 'RLE_DICTIONARY'], path_in_schema: NEED[i].split('.'), num_values: BigInt(n), total_uncompressed_size: BigInt(size), total_compressed_size: BigInt(size), data_page_offset: BigInt(data), ...(dict && { dictionary_page_offset: BigInt(dict) }) } })) }] }) as unknown as FileMetaData;
const compressors = { ZSTD: (x: Uint8Array) => new Uint8Array(zstdDecompressSync(x)) };
/** 一百分之一度一格，大約一公里 */
const cellOf = (lat: number, lng: number) => Math.floor((lat + 90) * 100) * 100_000 + Math.floor((lng + 180) * 100);
/** 拿來找的字：中日韓文兩個兩個一組，英文一個字一組 */
function grams(s: string): string[] {
  const out = new Set<string>(); for (const w of trad(s).normalize('NFKC').toLowerCase().replace(/臺/g, '台').match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー]+|[\p{L}\p{N}]+/gu) ?? []) { if (w.length < 2 || /^[a-z0-9\u00c0-\u024f]+$/.test(w)) out.add(w); else for (let i = 0; i < w.length - 1; i++) out.add(w.slice(i, i + 2)); }
  return [...out].slice(0, 40);
}
/** 抓到一半換成新的一版了。同一個號碼在新的那版是別的地方，不能寫進去 */
const MOVED = '抓到一半換版了', still = (release: string) => { if (meta('release') !== release) throw new Error(MOVED); };
async function fill(p: Part, release: string): Promise<void> {
  still(release); const rows = (await parquetReadObjects({ file: slice(p.file, p.size), metadata: metaOf(p), compressors })) as Raw[]; still(release);
  whole(() => {
    const put = db.prepare('insert into shop (part, cell, kind, what, name, also, lat, lng, addr, tel, site, sure) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'), word = db.prepare('insert into word (rowid, g) values (?, ?)');
    for (const r of rows) {
      const name = r.names?.primary?.replace(/\s+/g, ' ').trim().slice(0, 80), at = r.bbox; if (!name || !at || (r.confidence ?? 0) < SURE || /closed/.test(r.operating_status ?? '')) continue; const k = kindOf(r.basic_category ?? null, r.taxonomy?.primary ?? null, name); if (!k) continue;
      const other = r.names?.common, also = [...new Set((Array.isArray(other) ? other.map(x => x.value) : Object.values(other ?? {})).filter(x => typeof x === 'string' && x !== name))].slice(0, 6).join('\n').slice(0, 300), lat = +at.ymin.toFixed(5), lng = +at.xmin.toFixed(5);
      const { lastInsertRowid } = put.run(p.id, cellOf(lat, lng), k.kind, k.what, name, also, lat, lng, (r.addresses?.[0]?.freeform ?? '').slice(0, 80), (r.phones?.[0] ?? '').slice(0, 24), (r.websites ?? []).find(u => /^https?:\/\/\S{3,150}$/.test(u)) ?? '', +(r.confidence ?? 0).toFixed(4)); word.run(lastInsertRowid, grams(name + ' ' + also).join(' '));
    }
    run('update part set got = ?, used = ? where id = ?', Date.now(), Date.now(), p.id);
  });
}
/** 空間滿了，太久沒人去的地方先丟 */
function trim(mine: ReadonlySet<number>) {
  const size = () => get<{ n: number }>('select (page_count - freelist_count) * page_size n from pragma_page_count, pragma_freelist_count, pragma_page_size')!.n;
  for (const p of all<{ id: number }>('select id from part where got > 0 order by used')) { if (size() <= most) break; if (!mine.has(p.id)) whole(() => { run('delete from word where rowid in (select id from shop where part = ?)', p.id); run('delete from shop where part = ?', p.id); run('update part set got = 0 where id = ?', p.id); }); }
  db.exec('pragma incremental_vacuum(2000)');
}
/** 那一帶是哪幾塊，近的在前面 */
function partsAt(lat: number, lng: number) {
  const gap = (a: number, lo: number, hi: number) => Math.max(lo - a, a - hi, 0), far = (p: Part) => gap(lng, p.x0, p.x1) + gap(lat, p.y0, p.y1);
  return all<Part>('select * from part where x0 <= ? and x1 >= ? and y0 <= ? and y1 >= ?', lng + WIDE, lng - WIDE, lat + WIDE, lat - WIDE).sort((a, b) => far(a) - far(b)).slice(0, PARTS);
}
/** 排隊要抓的，一帶一條。輪流拿，一次 CREW 塊：後來的只要一小塊，不用等前面的人抓完整個東京 */
const lines: { go(): Promise<void>; no(e: unknown): void }[][] = []; let hands = 0;
function pull() { while (hands < CREW && lines.length) { const line = lines.shift()!, job = line.shift()!; if (line.length) lines.push(line); hands++; void job.go().finally(() => { hands--; pull(); }); } }
/** 正在抓的。代號帶著是哪一版 */
const going = new Map<string, Promise<void>>();
/** 抓這幾塊。有一塊不行，後面還沒抓的就不抓了，skip 說有幾塊沒動到 */
async function fetchAll(todo: Part[], release: string, skip: (n: number) => void): Promise<void> {
  const line: (typeof lines)[number] = [], jobs = todo.map(p => { const k = release + p.id, job = new Promise<void>((ok, no) => line.push({ go: () => fill(p, release).then(ok, no), no })).finally(() => going.delete(k)); going.set(k, job); return job; }); lines.push(line); pull();
  const stop = (e: unknown) => { const at = lines.indexOf(line), rest = line.splice(0); if (at >= 0) lines.splice(at, 1); if (rest.length) skip(rest.length); for (const x of rest) x.no(e); throw e; }; await Promise.all(jobs.map(j => j.catch(stop)));
}
/** 抓了幾塊，記在檔案裡：執行緒閒著會關掉，記在記憶體就忘了。先記再抓，同時來十幾個才不會一起混過去。who 是 shops.ts 給的亂碼，看不出是誰 */
function pay(who: string, n: number) {
  const hour = Math.floor(Date.now() / 3600_000), sum = (w: string, ...a: (string | number)[]) => get<{ n: number | null }>(`select sum(n) n from spent where ${w}`, ...a)!.n ?? 0; run('delete from spent where hour <= ? or hour > ?', hour - 24, hour); if (n > 0 && (sum('hour = ?', hour) + n > HOURLY || (who && sum('who = ?', who) + n > MINE))) throw hush('抓太多了');
  run('insert into spent values (?1, ?2, max(0, ?3)) on conflict do update set n = max(0, n + ?3)', hour, who, n);
}
/** 這一帶現在沒有，可是抓好的別帶還能用。hush 是連試都沒試，不用記 */
const soft = (e: unknown, quiet = false) => Object.assign(e instanceof Error ? e : new Error(String(e)), { soft: quiet ? 'hush' : 'say' }), hush = (s: string) => soft(new Error(s), true);
/** 沒抓成的先休息。空的是整個資料站：連不上的時候，別帶也不用試 */
const sore = new Map<string, { at: number; n: number }>(), resting = (k: string) => { const x = sore.get(k); return !!x && Math.abs(Date.now() - x.at) < Math.min(REST, 30_000 * 2 ** (x.n - 1)); };
const hurt = (k: string) => { const n = (sore.get(k)?.n ?? 0) + 1; sore.delete(k); sore.set(k, { at: Date.now(), n }); if (sore.size > 500) sore.delete(sore.keys().next().value!); };
/** 是網路或那一台的問題，不是這一塊的 */
const offline = (e: unknown) => { const { status, name } = e as { status?: number; name?: string }; return status ? status === 429 || status >= 500 : name === 'TimeoutError' || /fetch failed|terminated|socket/i.test((e as Error).message); };
/** 把一帶的資料準備好。抓過的直接就有。回傳有幾塊，0 是那裡什麼都沒有 */
async function load(y: number, x: number, who: string, second = false): Promise<number> {
  await ready(); const release = meta('release')!, lat = +y.toFixed(1), lng = +x.toFixed(1), area = `${lat},${lng}`, parts = partsAt(lat, lng), ids = new Set(parts.map(p => p.id)), todo = parts.filter(p => !p.got); if (!parts.length) return 0;
  if (todo.length) {
    const now = todo.flatMap(p => going.get(release + p.id) ?? []), more = todo.filter(p => !going.has(release + p.id)); if (more.length) { if (resting(area) || resting('')) throw hush('剛才沒抓成，等一下再抓'); pay(who, more.length); trim(ids); }
    try { await Promise.all([...now, ...(more.length ? [fetchAll(more, release, n => pay(who, -n))] : [])]); sore.delete(area); sore.delete(''); }
    catch (e) {
      const { status, message } = e as Error & { status?: number }, moved = message === MOVED;
      if (!second && (moved || [403, 404, 416].includes(status!))) { if (!moved) await ready(true).catch(x => { hurt(''); throw soft(x); }); return load(y, x, who, true); } // 放在網路上的只留最近兩版
      hurt(area); if (offline(e)) hurt(''); throw soft(e);
    }
  }
  run(`update part set used = ? where id in (${[...ids].join()})`, Date.now()); return parts.length;
}

// —— 找 ——
type Row = { kind: Kind | ''; what: string; name: string; also: string; lat: number; lng: number; addr: string; tel: string; site: string; sure: number };
const shop = (r: Row): Shop => ({ name: r.name, also: r.also ? r.also.split('\n') : [], address: r.addr, lat: r.lat, lng: r.lng, type: r.what || '店家', kind: r.kind, sure: r.sure, ...(r.tel && { tel: r.tel }), ...(r.site && { site: r.site }) });
const LIKE = 'from word join shop s on s.id = word.rowid where word match ? and s.lat between ? and ? and s.lng between ? and ?', quote = (g: string[], how: 'OR' | 'AND') => g.map(x => `"${x}"`).join(` ${how} `);
/** 名字像的，在 at 附近；是不是同一家由 verify.ts 的 listed 決定，這裡只是先撈出來 */
function find(names: string[], lat: number, lng: number, wide: number): Shop[] {
  const out = new Map<string, Shop>(), box = [lat - wide, lat + wide, lng - wide, lng + wide];
  for (const n of names) { const g = grams(n); if (g.length) for (const r of all<Row>(`select s.* ${LIKE} order by bm25(word) limit 15`, quote(g, 'OR'), ...box)) out.set(`${r.name}@${r.lat},${r.lng}`, shop(r)); }
  // 名字整個包在他寫的裡面的，看這個名字是不是到處都有：「道頓堀」是地名，「江水號」只有一家
  const mine = names.map(n => new Set(grams(n))); for (const s of out.values()) { const g = grams(s.name); if (g.length && mine.some(m => g.length < m.size && g.every(x => m.has(x)))) s.often = get<{ n: number }>(`select count(*) n from (select 1 ${LIKE} limit 20)`, quote(g, 'AND'), ...box)!.n; }
  return [...out.values()];
}
const LONG = 111_320, far = (lat: number, lng: number, r: Row) => Math.hypot((r.lat - lat) * LONG, (r.lng - lng) * LONG * Math.cos((lat * Math.PI) / 180));
/** 有多靠得住，差一個 9 算一分。量過台南二十幾家老店，幾乎都在最前面一成，所以遠一點也寧可先列它：1.6 公里扣一分 */
const worth = (sure: number, m: number) => -Math.log10(1.0001 - Math.min(sure, 1)) - m / 1600;
/** 附近的這一種。words 是名字或種類裡要有的字。到處都有的（連鎖店、只叫「蔥油餅」的）不列，不用特地去 */
function near(lat: number, lng: number, kind: string, words: string[], within: number, n: number): Shop[] {
  const d = within / LONG, e = d / Math.max(0.2, Math.cos((lat * Math.PI) / 180)), rows: Row[] = []; for (let y = Math.floor((lat - d + 90) * 100); y <= Math.floor((lat + d + 90) * 100); y++) rows.push(...all<Row>('select * from shop where cell between ? and ? and kind = ?', cellOf((y + 0.5) / 100 - 90, lng - e), cellOf((y + 0.5) / 100 - 90, lng + e), kind));
  const keys = words.map(w => trad(w).toLowerCase()), seen = new Set<string>(), out: Shop[] = [], box = [lat - 0.1, lat + 0.1, lng - 0.1, lng + 0.1], has = (r: Row) => { const t = trad(`${r.name} ${r.what} ${r.also}`).toLowerCase(); return keys.some(k => t.includes(k)); };
  const common = (name: string) => { const g = grams(name); return !g.length || get<{ n: number }>(`select count(*) n from (select 1 ${LIKE} limit 6)`, quote(g, 'AND'), ...box)!.n > 5; };
  for (const { r, m } of rows.map(r => ({ r, m: far(lat, lng, r) })).filter(({ r, m }) => r.sure >= 0.7 && m <= within && (!keys.length || has(r))).sort((a, b) => worth(b.r.sure, b.m) - worth(a.r.sure, a.m))) {
    const k = r.name.replace(/\s/g, ''); if (seen.has(k)) continue; seen.add(k); if (!common(r.name)) out.push({ ...shop(r), far: Math.round(m / 10) * 10 }); if (out.length >= n) break;
  }
  return out;
}

type Ask = { id: number; who: string } & ({ op: 'load'; lat: number; lng: number } | { op: 'index' } | { op: 'find'; names: string[]; lat: number; lng: number; wide: number } | { op: 'near'; lat: number; lng: number; kind: string; words: string[]; within: number; n: number });
async function answer(q: Ask): Promise<unknown> {
  if (q.op === 'index') return ready().then(() => meta('release')); const n = await load(q.lat, q.lng, q.who); if (q.op === 'load') return n > 0;
  return !n ? [] : q.op === 'find' ? find(q.names, q.lat, q.lng, q.wide) : near(q.lat, q.lng, q.kind, q.words, q.within, q.n);
}
parentPort!.on('message', (q: Ask) => void answer(q).then(value => parentPort!.postMessage({ id: q.id, value }), e => parentPort!.postMessage({ id: q.id, error: (e as Error).message, soft: (e as { soft?: string }).soft })));

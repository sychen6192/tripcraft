// 帳號、行程、分享連結都放在同一個 SQLite 檔。用 Node 內建的，不用另外裝資料庫。
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { turn } from './mend.ts';
import { join } from 'node:path';
import type { DatabaseSync as DB } from 'node:sqlite';
import { todayISO } from '../shared/trip.ts';

// Node 會為 node:sqlite 印一行「實驗性功能」，每次啟動都看到只會讓人擔心
const warn = process.emitWarning;
process.emitWarning = ((w: unknown, ...a: any[]) => { if (!/SQLite/.test(String(w))) (warn as any).call(process, w, ...a); }) as typeof warn;
const { DatabaseSync, backup: copy } = await import('node:sqlite');
process.emitWarning = warn;
export type { DB };

// 一步一版，只能往後加，不能改舊的。帳號那幾張表（user、session、account）由 Better Auth 自己管
const STEPS = [`
  create table trip (id text primary key, owner text not null references "user"(id) on delete cascade, rev integer not null, data text not null, at integer not null) without rowid;
  create table member (trip text not null references trip(id) on delete cascade, user text not null references "user"(id) on delete cascade, at integer not null, primary key (trip, user)) without rowid;
  create table chat (trip text not null references trip(id) on delete cascade, user text not null references "user"(id) on delete cascade, data text not null, at integer not null, primary key (trip, user)) without rowid;
  create table link (token text primary key, trip text not null references trip(id) on delete cascade, role text not null, at integer not null, seen integer not null default 0, unique (trip, role)) without rowid;
  create table used (who text not null, day text not null, n integer not null, primary key (who, day)) without rowid;
  create index trip_owner on trip(owner); create index member_user on member(user);`,
  // 記帳。mine 是只有本人看得到；shown 是曾經給大家看過；data 空的是刪掉了；trip.money 是帳本的版號
  `alter table trip add column money integer not null default 0;
  create table money (trip text not null references trip(id) on delete cascade, id text not null, n integer not null, user text not null, mine integer not null, shown integer not null, m integer not null, data text, primary key (trip, id)) without rowid;
  create index money_n on money(trip, n);`,
  // 登入信，見 ticket.ts
  `create table login (email text primary key, token text not null unique, code text not null, until integer not null, tries integer not null, used integer not null) without rowid;`,
  // 用掉多少 token；停用的信箱（帳號刪掉了也要記得，不然他馬上又開一個）；算一個人佔多少空間要的索引
  `alter table used add column read integer not null default 0; alter table used add column wrote integer not null default 0;
  create table blocked (email text primary key, at integer not null) without rowid;
  create index chat_user on chat(user); create index money_user on money(user);`,
  // 最近套過哪幾個修改，記代號，用空白隔開。跟行程寫在同一筆，主機重開了也認得出重送的
  `alter table trip add column took text not null default '';`,
  // 改壞了換得回來的那幾份，壓縮過。user 是誰接著改的，ai 是請 AI 改的
  `create table past (trip text not null references trip(id) on delete cascade, at integer not null, user text references "user"(id) on delete set null, ai integer not null, days integer not null, stops integer not null, data blob not null, primary key (trip, at)) without rowid;
  create index past_user on past(user);`,
  // 刪掉的、退出的、被移除的，留個代號。主機從備份還原之後，才分得出「真的刪掉了」和「主機忘了」。user 空的是整份刪掉
  `create table gone (trip text not null, user text not null, at integer not null, primary key (trip, user)) without rowid;
  alter table trip add column back integer not null default 0; alter table trip add column redo text not null default '';`];
/** 從這一步起，備份檔才有記號 */
const MARKED = 7;

/** dir 給 ':memory:' 就只放在記憶體，測試用 */
export function openDB(dir: string): DB {
  const mem = dir === ':memory:'; if (!mem) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(mem ? dir : join(dir, 'tripcraft.db'));
  db.exec('pragma journal_mode=wal; pragma foreign_keys=on; pragma busy_timeout=5000');
  const at = Number(db.prepare('pragma user_version').get()!.user_version);
  STEPS.slice(at).forEach((sql, i) => db.exec(`begin; ${sql} pragma user_version=${at + i + 1}; commit;`));
  if (!era(db)) db.exec(`begin; ${at >= MARKED ? `update trip set back=rev, redo='', rev=${turn()};` : ''} pragma application_id=${randomInt(1, 2 ** 31)}; commit;`); // 0 是新的，或是備份檔拿來用，見 mend.ts
  return db;
}
/** 這個資料庫的代號。備份檔裡是 0，拿來用的時候會換一個新的，各台裝置看到不一樣，就知道主機回到以前了 */
export const era = (db: DB) => Number(db.prepare('pragma application_id').get()!.application_id);
/** 硬碟剩不到這麼多就要處理了 */
export const LOW = 200 * 1024 * 1024;
/** 還剩幾個位元組。有些網路硬碟說不出來，總量給 0，那就當作夠用 */
export const room = (dir: string) => { const s = statfsSync(dir); return s.blocks ? s.bavail * s.bsize : Infinity; };
/** 哪裡有問題，沒有就回空的 */
export function sick(db: DB, dir: string): string {
  try { db.prepare('select 1 from trip limit 1').get(); } catch (e) { return '資料庫讀不到：' + (e as Error).message; }
  if (dir === ':memory:') return ''; const left = room(dir); return left < LOW ? `硬碟只剩 ${Math.round(left / 1024 / 1024)} MB` : '';
}
/** 全部成功才算數，中途出錯就當沒發生 */
export function together<T>(db: DB, f: () => T): T {
  db.exec('begin immediate');
  try { const r = f(); db.exec('commit'); return r; } catch (e) { db.exec('rollback'); throw e; }
}

export const KEEP = 14;
const NAMED = /^tripcraft-(\d{4}-\d\d-\d\d)\.db$/;
/** 這個資料夾裡有哪幾天的備份，舊的在前面 */
export const saved = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []).flatMap(f => NAMED.exec(f)?.[1] ?? []).sort();
/** 備份放在哪。also 是另外再放一份的地方，見 BACKUP_DIR */
export const spots = (dir: string, also?: string) => [join(dir, 'backup'), ...(also ? [also] : [])];
/** 一天一份備份，放在 data/backup，留最近 14 份。先寫成 .part，打得開、檢查過沒壞才改成正式的名字，寫到一半斷電就不會留下一份打不開的 */
export async function backup(db: DB, dir: string, { day = todayISO(), also }: { day?: string; also?: string } = {}) {
  const [here, ...more] = spots(dir, also), name = `tripcraft-${day}.db`, first = join(here, name);
  const put = async (to: string, make: (part: string) => Promise<unknown>) => { mkdirSync(to, { recursive: true, mode: 0o700 }); const part = join(to, name + '.part'), clear = () => ['', '-wal', '-shm', '-journal'].forEach(x => rmSync(part + x, { force: true })); clear(); try { await make(part); renameSync(part, join(to, name)); } catch (e) { clear(); throw e; } saved(to).slice(0, -KEEP).forEach(d => rmSync(join(to, `tripcraft-${d}.db`))); };
  if (!existsSync(first)) await put(here, async part => {
    await copy(db, part, { rate: 1000 }); const x = new DatabaseSync(part); // 一次抄一點，抄的時候大家照常用
    try { x.exec('pragma journal_mode=delete; pragma application_id=0'); const bad = x.prepare('pragma quick_check(1)').get()!.quick_check; if (bad !== 'ok') throw new Error(`備份檢查沒過：${bad}`); } finally { x.close(); }
  });
  for (const to of more) if (!existsSync(join(to, name))) await put(to, part => copyFile(first, part));
}

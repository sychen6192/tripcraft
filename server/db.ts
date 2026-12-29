// 帳號、行程、分享連結都放在同一個 SQLite 檔。用 Node 內建的，不用另外裝資料庫。
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync as DB } from 'node:sqlite';

// Node 會為 node:sqlite 印一行「實驗性功能」，每次啟動都看到只會讓人擔心
const warn = process.emitWarning;
process.emitWarning = ((w: unknown, ...a: any[]) => { if (!/SQLite/.test(String(w))) (warn as any).call(process, w, ...a); }) as typeof warn;
const { DatabaseSync } = await import('node:sqlite');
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
  `create table login (email text primary key, token text not null unique, code text not null, until integer not null, tries integer not null, used integer not null) without rowid;`];

/** dir 給 ':memory:' 就只放在記憶體，測試用 */
export function openDB(dir: string): DB {
  const mem = dir === ':memory:'; if (!mem) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(mem ? dir : join(dir, 'tripcraft.db'));
  db.exec('pragma journal_mode=wal; pragma foreign_keys=on; pragma busy_timeout=5000');
  const at = Number(db.prepare('pragma user_version').get()!.user_version);
  STEPS.slice(at).forEach((sql, i) => db.exec(`begin; ${sql} pragma user_version=${at + i + 1}; commit;`));
  return db;
}
/** 全部成功才算數，中途出錯就當沒發生 */
export function together<T>(db: DB, f: () => T): T {
  db.exec('begin immediate');
  try { const r = f(); db.exec('commit'); return r; } catch (e) { db.exec('rollback'); throw e; }
}

export const KEEP = 14;
/** 一天一份備份，放在 data/backup，留最近 14 份。還原：停掉服務，把那份蓋回 data/tripcraft.db */
export function backup(db: DB, dir: string, day = new Date().toISOString().slice(0, 10)) {
  const to = join(dir, 'backup'); mkdirSync(to, { recursive: true, mode: 0o700 });
  const have = () => readdirSync(to).filter(f => /^tripcraft-\d{4}-\d\d-\d\d\.db$/.test(f)).sort();
  if (!have().includes(`tripcraft-${day}.db`)) db.prepare('vacuum into ?').run(join(to, `tripcraft-${day}.db`));
  have().slice(0, -KEEP).forEach(f => rmSync(join(to, f)));
}

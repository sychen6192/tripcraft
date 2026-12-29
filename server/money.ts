// 帳本存在哪、誰看得到。跟行程是不同的表：分享頁只讀行程那張，所以帳不可能跟著分享出去。
// 每一張卡片各自一列。同一張兩邊都改過，留改得晚的；刪掉的留一個空殼，別台裝置才知道要拿掉。
import { clean, cleanGone, used, type Gone, type Row, type Who } from '../shared/money.ts';
import { together, type DB } from './db.ts';

interface Line { id: string; n: number; user: string; mine: number; shown: number; m: number; data: string | null }
const MAX = 3000, SKEW = 60_000;

const called = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 20) || '朋友';

export function makeMoney(db: DB) {
  const q = (sql: string) => db.prepare(sql);
  const s = {
    n: q('select money from trip where id=?'), bump: q('update trip set money=? where id=?'), one: q('select * from money where trip=? and id=?'), since: q('select * from money where trip=? and n>? order by n'), count: q('select count(*) n from money where trip=?'),
    put: q('insert into money (trip, id, n, user, mine, shown, m, data) values (?,?,?,?,?,?,?,?) on conflict do update set n=excluded.n, user=excluded.user, mine=excluded.mine, shown=excluded.shown, m=excluded.m, data=excluded.data'),
  };
  const version = (trip: string) => Number(s.n.get(trip)?.money ?? 0), one = (trip: string, id: string) => s.one.get(trip, id) as unknown as Line | undefined;
  const alive = (trip: string) => (s.since.all(trip, 0) as unknown as Line[]).filter(l => l.data);
  /** 一次寫好幾張，算一版 */
  const write = (trip: string, f: (put: (l: Omit<Line, 'n'>) => void) => void) => together(db, () => { const was = version(trip); let hit = false; f(l => { hit = true; s.put.run(trip, l.id, was + 1, l.user, l.mine, l.shown, l.m, l.data); }); if (hit) s.bump.run(was + 1, trip); return { was, n: was + (hit ? 1 : 0) }; });
  return {
    version,
    /** 他手上是第 since 版，給他之後變過的。別人自己的帳一個字都不給；本來是大家的、後來改成自己的，就當作刪掉了 */
    pull(trip: string, user: string, since = 0): { n: number; rows: (Row | Gone)[] } {
      const rows = (s.since.all(trip, since) as unknown as Line[]).flatMap((l): (Row | Gone)[] => {
        const see = !l.mine || l.user === user, gone = since && (see || l.shown) ? [{ id: l.id, gone: true as const, m: l.m }] : [];
        return see && l.data ? [JSON.parse(l.data) as Row] : gone;
      });
      return { n: version(trip), rows };
    },
    push(trip: string, user: string, raw: unknown[]) {
      return write(trip, put => {
        let room = MAX - Number(s.count.get(trip)!.n);
        for (const x of raw) {
          const row = clean(x), gone = row ? null : cleanGone(x), id = (row ?? gone)?.id; if (!id) continue;
          const old = one(trip, id), m = Math.min((row ?? gone)!.m ?? 0, Date.now() + SKEW); if (old ? old.m > m || (old.mine && old.user !== user) : gone || room-- <= 0) continue;
          const mine = row ? Number('mine' in row && !!row.mine) : old!.mine;
          put({ id, user: mine ? user : old?.user ?? user, mine, shown: Number(!!old?.shown || !mine), m, data: row ? JSON.stringify({ ...row, m }) : null });
        }
      });
    },
    /** 有帳號的人自動在分帳名單裡，不用一個個加 */
    seat(trip: string, who: { id: string; name: string }[], back = '') {
      const m = Date.now(), add = who.flatMap(u => { const l = one(trip, u.id), w = l?.data ? (JSON.parse(l.data) as Who) : null; return !w || (w.out && back === u.id) ? [{ k: 'who', id: u.id, name: called(u.name), m } satisfies Who] : []; });
      return add.length ? write(trip, put => add.forEach(w => put({ id: w.id, user: w.id, mine: 0, shown: 1, m, data: JSON.stringify(w) }))) : null;
    },
    /** 改了名字，每一本帳上的也跟著改 */
    renamed(user: string, name: string) {
      return q('select trip from money where id=? and data is not null').all(user).map(r => { const trip = String(r.trip), l = one(trip, user)!, m = Date.now(); return { trip, ...write(trip, put => put({ ...l, m, data: JSON.stringify({ ...JSON.parse(l.data!), name: called(name), m }) })) }; });
    },
    /** 退出共編：帳上沒提到他就拿掉，有的話名字留著，只是之後不再預設要分 */
    leave(trip: string, user: string) {
      const l = one(trip, user); if (!l?.data) return null; const m = Date.now(), rows = alive(trip).filter(x => !x.mine).map(x => JSON.parse(x.data!) as Row), w = JSON.parse(l.data) as Who;
      return write(trip, put => put({ ...l, m, data: used(rows, user) ? JSON.stringify({ ...w, out: true, m }) : null }));
    },
  };
}
export type Money = ReturnType<typeof makeMoney>;

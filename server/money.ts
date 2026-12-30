// 帳本存在哪、誰看得到。跟行程是不同的表：分享頁只讀行程那張，所以帳不可能跟著分享出去。
// 每一張卡片各自一列。同一張兩邊都改過，留改得晚的；刪掉的留一個空殼，別台裝置才知道要拿掉。
import { capId, clean, cleanGone, used, type Gone, type Row, type Who } from '../shared/money.ts';
import { together, type DB } from './db.ts';
import { begun, paged } from './mend.ts';

interface Line { id: string; n: number; user: string; mine: number; shown: number; m: number; data: string | null }
/** 一本帳大家的最多幾筆，每個人只給自己看的再各這麼多：混在一起算的話，旅伴記一堆自己的，別人看不到也刪不掉，就再也記不進去。刪掉的只剩代號，最多也留這麼多 */
const MAX = 3000, SKEW = 60_000, OVER = new Error('滿了');

/** 主機自己改的，要比原本那張新：不然手機記著「刪掉了」的時間比較晚，會以為是主機忘了，又來刪一次 */
const after = (l?: Line) => Math.max(Date.now(), (l?.m ?? 0) + 1);
const called = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 20) || '朋友';

export function makeMoney(db: DB) {
  const q = (sql: string) => db.prepare(sql);
  const s = {
    n: q('select money, rev from trip where id=?'), bump: q('update trip set money=? where id=?'), one: q('select * from money where trip=? and id=?'), since: q('select * from money where trip=? and n>? order by n'), many: q('select count(*) n from money where trip=? and n>?'), count: q('select count(*)-count(data) husks, count(data) filter (where mine=0) ours, count(data) filter (where mine=1 and user=?2) own from money where trip=?1'), bare: q('delete from money where trip=?1 and data is null and id not in (select id from money where trip=?1 and data is null order by n desc limit ?2)'),
    put: q('insert into money (trip, id, n, user, mine, shown, m, data) values (?,?,?,?,?,?,?,?) on conflict do update set n=excluded.n, user=excluded.user, mine=excluded.mine, shown=excluded.shown, m=excluded.m, data=excluded.data'),
  };
  const now = (trip: string) => { const r = s.n.get(trip); return { n: Number(r?.money ?? 0), rev: Number(r?.rev ?? 0) }; }, version = (trip: string) => { const { n, rev } = now(trip); return paged(n, rev); }, one = (trip: string, id: string) => s.one.get(trip, id) as unknown as Line | undefined;
  const alive = (trip: string) => (s.since.all(trip, 0) as unknown as Line[]).filter(l => l.data);
  /** 一次寫好幾張，算一版 */
  const write = (trip: string, f: (put: (l: Omit<Line, 'n'>) => void) => void) => together(db, () => { const { n, rev } = now(trip), was = Math.max(n, begun(rev)); let hit = false; f(l => { hit = true; s.put.run(trip, l.id, was + 1, l.user, l.mine, l.shown, l.m, l.data); }); if (hit) s.bump.run(was + 1, trip); return { was, n: was + (hit ? 1 : 0) }; });
  return {
    version,
    /** 之後變過的有幾筆 */
    count: (trip: string, since: number) => Number(s.many.get(trip, since)!.n),
    /** 他手上是第 since 版，給他之後變過的。別人自己的帳一個字都不給；本來是大家的、後來改成自己的，就當作刪掉了 */
    pull(trip: string, user: string, since = 0, /** 這幾張不管他看過沒有都要講 */ also: string[] = []): { n: number; rows: (Row | Gone)[]; /** 他看過的是還原之前的，主機可能忘了幾筆：請他整本再送一次 */ back?: boolean } {
      const news = s.since.all(trip, since) as unknown as Line[], got = new Set(news.map(l => l.id)), late = new Set(also), rows = [...[...late].flatMap(id => (got.has(id) ? [] : one(trip, id) ?? [])), ...news].flatMap((l): (Row | Gone)[] => {
        const see = !l.mine || l.user === user, gone = (since || late.has(l.id)) && (see || l.shown) ? [{ id: l.id, gone: true as const, m: l.m }] : [];
        return see && l.data ? [JSON.parse(l.data) as Row] : gone;
      });
      return { n: version(trip), rows, ...(since > 0 && since < begun(now(trip).rev) && { back: true }) };
    },
    /** 收下送來的。late 是主機這張比較新、沒收的那幾張。放不下就整批不收，回 null：悄悄丟掉的話，他會以為記好了。room 是他還有沒有空間。name 是他帳號現在的名字：開著沒關的舊畫面送來的是改名之前的。here 是現在一起編的人：不能替他刪，刪了又自動補回來，大家的畫面會一直互相更正 */
    push(trip: string, user: string, raw: unknown[], name = '', room = true, here: ReadonlySet<string> = new Set()) {
      const live = () => s.count.get(trip, user) as { husks: number; ours: number; own: number }, had = live(), late: string[] = [];
      try { return { late, ...write(trip, put => {
        for (const x of raw) {
          const sent = clean(x), row = name && sent?.k === 'who' && sent.id === user ? { ...sent, name: called(name) } : sent, gone = row ? null : cleanGone(x), id = (row ?? gone)?.id; if (!id) continue; if (gone && (here.has(id) || (id.startsWith('cap:') && id !== capId(user)))) { late.push(id); continue; }
          const old = one(trip, id), m = Math.min((row ?? gone)!.m ?? 0, Date.now() + SKEW); if (old && (old.m > m || (old.mine && old.user !== user))) { late.push(id); continue; } if (!old && gone && !room) continue; // 不認得的也記著刪掉了：主機還原過的話，是它忘了，別台還會再送來
          // 一張卡片一種東西，不能換；匯率、預算的代號是固定的，別種不能佔走，預算只能是自己的
          if (row && ((old?.data && (JSON.parse(old.data) as Row).k !== row.k) || (row.k === 'cap' ? id !== capId(user) : row.k !== 'rate' && /^(cap|rate):/.test(id)))) continue;
          const mine = row ? Number('mine' in row && !!row.mine) : old?.mine ?? 0;
          put({ id, user: mine ? user : old?.user ?? user, mine, shown: Number(!!old?.shown || !mine), m, data: row ? JSON.stringify({ ...row, m }) : null });
        }
        const now = live(); if (now.ours > Math.max(MAX, had.ours) || now.own > Math.max(MAX, had.own)) throw OVER; if (now.husks > MAX + 500) s.bare.run(trip, MAX);
      }) }; } catch (e) { if (e === OVER) return null; throw e; }
    },
    /** 有帳號的人自動在分帳名單裡，不用一個個加 */
    seat(trip: string, who: { id: string; name: string }[], back = '') {
      const add = who.flatMap(u => { const l = one(trip, u.id), w = l?.data ? (JSON.parse(l.data) as Who) : null; return !w || (w.out && back === u.id) ? [{ k: 'who', id: u.id, name: called(u.name), m: after(l) } satisfies Who] : []; });
      return add.length ? write(trip, put => add.forEach(w => put({ id: w.id, user: w.id, mine: 0, shown: 1, m: w.m, data: JSON.stringify(w) }))) : null;
    },
    /** 改了名字，每一本帳上的也跟著改 */
    renamed(user: string, name: string) {
      return q('select trip from money where id=? and data is not null').all(user).map(r => { const trip = String(r.trip), l = one(trip, user)!, m = after(l); return { trip, ...write(trip, put => put({ ...l, m, data: JSON.stringify({ ...JSON.parse(l.data!), name: called(name), m }) })) }; });
    },
    /** 退出共編：帳上沒提到他就拿掉，有的話名字留著，只是之後不再預設要分 */
    leave(trip: string, user: string) {
      const l = one(trip, user); if (!l?.data) return null; const m = after(l), rows = alive(trip).filter(x => !x.mine).map(x => JSON.parse(x.data!) as Row), w = JSON.parse(l.data) as Who;
      return write(trip, put => put({ ...l, m, data: used(rows, user) ? JSON.stringify({ ...w, out: true, m }) : null }));
    },
  };
}
export type Money = ReturnType<typeof makeMoney>;

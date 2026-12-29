// 雲端的行程：存檔、同步、共編、分享連結。帳本在 money.ts，這裡只負責送和收。
// 同步靠 Op：每一批修改依到達順序套在最新的行程上，版號加一，再廣播給其他開著的人。畫面和伺服器走的是同一個 applyOp。
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { randomBytes } from 'node:crypto';
import type { Msg } from '../shared/chat.ts';
import { applyOp, isObj, tidy, type Op, type Trip } from '../shared/trip.ts';
import type { User } from './auth.ts';
import { together, type DB } from './db.ts';
import { makeMoney } from './money.ts';

export type Role = 'owner' | 'edit';
export type LinkRole = 'view' | 'edit';
interface Row { id: string; owner: string; rev: number; data: string; at: number }
interface Seat { user: User; cid: string; send(event: string, data: unknown): void; close(): void }
export type Who = (c: Context) => Promise<User | null>;

const MAX_TRIPS = 500, MAX_BYTES = 1024 * 1024, ID = /^[\w-]{6,40}$/;
const trim = (t: unknown): Trip | null => (isObj(t) && Array.isArray(t.days) && t.days.length <= 40 ? tidy(t as Trip) : null);

export function makeTrips(db: DB) {
  const q = (sql: string) => db.prepare(sql);
  const s = {
    get: q('select * from trip where id=?'), add: q('insert into trip (id, owner, rev, data, at) values (?,?,1,?,?)'), put: q('update trip set rev=rev+1, data=?, at=? where id=?'), del: q('delete from trip where id=?'), count: q('select count(*) n from trip where owner=?'),
    mine: q(`select t.id, t.rev, t.at, t.owner, u.name as ownerName, c.at as chatAt, (select count(*) from member m where m.trip=t.id) as others from trip t join "user" u on u.id=t.owner left join chat c on c.trip=t.id and c.user=?1 where t.owner=?1 or t.id in (select trip from member where user=?1)`),
    member: q('select 1 from member where trip=? and user=?'), join: q('insert or ignore into member (trip, user, at) values (?,?,?)'), leave: q('delete from member where trip=? and user=?'),
    people: q(`select u.id, u.name, u.image, 'owner' as role from trip t join "user" u on u.id=t.owner where t.id=?1 union all select u.id, u.name, u.image, 'edit' from member m join "user" u on u.id=m.user where m.trip=?1`),
    chat: q('select data, at from chat where trip=? and user=?'), say: q('insert into chat (trip, user, data, at) values (?,?,?,?) on conflict do update set data=excluded.data, at=excluded.at'),
    heir: q('select user from member where trip=? order by at limit 1'), give: q('update trip set owner=? where id=?'), wipe: q('delete from money where user=? and mine=1'),
    links: q('select token, role, at, seen from link where trip=?'), link: q('select * from link where token=?'), addLink: q('insert into link (token, trip, role, at) values (?,?,?,?)'), dropLink: q('delete from link where trip=? and role=?'), seen: q('update link set seen=seen+1 where token=?'),
  };
  const get = (id: string) => s.get.get(id) as Row | undefined, money = makeMoney(db);
  const role = (r: Row | undefined, user: string): Role | null => (!r ? null : r.owner === user ? 'owner' : s.member.get(r.id, user) ? 'edit' : null);

  // —— 誰正開著哪一份 ——
  const rooms = new Map<string, Set<Seat>>(), done = new Set<string>();
  const tell = (id: string, event: string, data: unknown, but?: string) => rooms.get(id)?.forEach(x => x.cid !== but && x.send(event, data));
  /** 帳本變了：每個人各自拿看得到的那些 */
  const told = (id: string, w: { was: number; n: number } | null, by = '', but?: string) => { if (w && w.n !== w.was) rooms.get(id)?.forEach(x => x.cid !== but && x.send('money', { ...w, by, rows: money.pull(id, x.user.id, w.was).rows })); };
  const here = (id: string) => [...new Map([...(rooms.get(id) ?? [])].map(x => [x.user.id, { id: x.user.id, name: x.user.name, image: x.user.image ?? null }])).values()];
  const drop = (id: string, user?: string) => rooms.get(id)?.forEach(x => { if (!user || x.user.id === user) { rooms.get(id)!.delete(x); x.close(); } });
  /** 退出共編，或被移除 */
  const out = (id: string, user: string) => { drop(id, user); s.leave.run(id, user); tell(id, 'people', here(id)); told(id, money.leave(id, user)); };

  function full(r: Row, user: string) {
    const c = s.chat.get(r.id, user) as { data: string; at: number } | undefined, talk = c ? JSON.parse(c.data) : { messages: [], chips: [] };
    return { id: r.id, rev: r.rev, at: r.at, trip: JSON.parse(r.data) as Trip, chatAt: c?.at ?? 0, messages: talk.messages as Msg[], chips: talk.chips as string[], role: role(r, user)! };
  }
  const api = {
    get, role, full, here, tell,
    link(token: string, want: LinkRole) { const l = /^[\w-]{20,40}$/.test(token) ? (s.link.get(token) as { trip: string; role: string } | undefined) : undefined; return l?.role === want ? get(l.trip) : undefined; },
    seen: (token: string) => void s.seen.run(token),
    /** 邀請連結上寫的是哪一份、誰的 */
    invite(token: string) { const r = api.link(token, 'edit'); return r ? { title: (JSON.parse(r.data) as Trip).title || '還沒取名的行程', by: (s.people.all(r.id) as { name: string; role: string }[]).find(x => x.role === 'owner')?.name ?? '朋友' } : null; },
    /** 改了名字：正在看的人、帳本上的名單都要跟著換 */
    renamed(user: string, name: string) { for (const [id, room] of rooms) if ([...room].filter(x => x.user.id === user).map(x => { x.user = { ...x.user, name }; }).length) tell(id, 'people', here(id)); for (const w of money.renamed(user, name)) told(w.trip, w); },
    /** 刪帳號。跟別人一起編的交給最早加入的那個人，只有自己的就刪掉；別人的行程退出就好 */
    erase(user: string) {
      for (const t of s.mine.all(user) as { id: string; owner: string }[]) {
        const own = t.owner === user, heir = own ? s.heir.get(t.id)?.user : null;
        if (own && !heir) { drop(t.id); s.del.run(t.id); continue; }
        if (heir) together(db, () => { s.give.run(heir, t.id); s.leave.run(t.id, heir); });
        out(t.id, user);
      }
      s.wipe.run(user);
    },
    /** 給他帶走的：行程、自己跟 AI 的對話、看得到的帳 */
    takeout: (user: string) => (s.mine.all(user) as { id: string; owner: string; ownerName: string }[]).map(t => { const { trip, messages } = full(get(t.id)!, user); return { ...(t.owner !== user && { by: t.ownerName }), trip, messages, money: money.pull(t.id, user).rows }; }),
    join(token: string, user: User): string | null { const r = api.link(token, 'edit'); if (!r) return null; if (r.owner !== user.id) { s.join.run(r.id, user.id, Date.now()); tell(r.id, 'people', here(r.id)); if (money.version(r.id)) told(r.id, money.seat(r.id, [user], user.id)); } return r.id; },
    /** 套上一批修改。認不得的那幾個略過，全部都認不得就當作沒這回事 */
    write(id: string, ops: Op[], cid: string, by: string, key = ''): { rev: number; trip: Trip; was: number } | null {
      // 回應在路上掉了，手機會把同一批再送一次。「插入一天」這種套兩次就多一天，所以認得出來就不再套
      if (key && done.has(key)) { const r = get(id); return r ? { rev: r.rev, trip: JSON.parse(r.data) as Trip, was: -1 } : null; }
      const good: Op[] = [], w = together(db, () => {
        const r = get(id); if (!r) return null; let trip = JSON.parse(r.data) as Trip;
        for (const op of ops) { const x = isObj(op) ? applyOp(trip, op) : null; if (x) { trip = x.trip; good.push(op); } }
        if (!good.length) return { rev: r.rev, trip, was: r.rev };
        const data = JSON.stringify(trip); if (data.length > MAX_BYTES) return null;
        s.put.run(data, Date.now(), id); return { rev: r.rev + 1, trip, was: r.rev };
      });
      if (w && key) { done.add(key); if (done.size > 2000) done.delete(done.values().next().value!); }
      if (w && good.length) tell(id, 'ops', { rev: w.rev, ops: good, by }, cid);
      return w;
    },
  };

  const routes = (who: Who) => {
    const app = new Hono<{ Variables: { me: User } }>();
    app.use('*', bodyLimit({ maxSize: 3 * MAX_BYTES }), async (c, next) => { const me = await who(c); if (!me) return c.json({ error: '先登入' }, 401); c.set('me', me); await next(); });
    const body = async (c: Context) => { const b = await c.req.json().catch(() => null); return isObj(b) ? b : {}; };
    const mine = (c: Context<{ Variables: { me: User } }>) => { const r = get(c.req.param('id') ?? ''), as = role(r, c.get('me').id); return as ? { r: r!, as } : null; };
    const lost = (c: Context) => c.json({ error: '找不到這份行程，可能已經刪掉，或你不在共編名單裡' }, 404);

    // 開 app 的時候對一次：手上有什麼版本，回傳比較新的，和目前總共有哪些
    app.post('/sync', async c => {
      const me = c.get('me').id, known = ((await body(c)).known ?? {}) as Record<string, [number, number]>;
      const all = s.mine.all(me) as unknown as { id: string; rev: number; at: number; owner: string; ownerName: string; chatAt: number | null; others: number }[];
      return c.json({
        list: all.map(t => ({ id: t.id, role: t.owner === me ? 'owner' : 'edit', by: t.owner === me ? '' : t.ownerName, others: t.others })),
        recs: all.filter(t => known[t.id]?.[0] !== t.rev || (known[t.id]?.[1] ?? 0) < (t.chatAt ?? 0)).map(t => full(get(t.id)!, me)),
      });
    });
    app.get('/:id', c => { const m = mine(c); return m ? c.json(full(m.r, c.get('me').id)) : lost(c); });
    app.put('/:id', async c => {
      const id = c.req.param('id'), me = c.get('me').id, trip = trim((await body(c)).trip); if (!ID.test(id) || !trip) return c.json({ error: '格式不對' }, 400);
      if (get(id)) return c.json({ error: '這份行程已經在雲端了' }, 409);
      if (Number(s.count.get(me)!.n) >= MAX_TRIPS) return c.json({ error: `最多存 ${MAX_TRIPS} 份行程，先刪掉一些` }, 409);
      const data = JSON.stringify(trip); if (data.length > MAX_BYTES) return c.json({ error: '這份行程太大了' }, 413);
      s.add.run(id, me, data, Date.now()); return c.json({ rev: 1 });
    });
    app.post('/:id/ops', async c => {
      const m = mine(c), b = await body(c); if (!m) return lost(c);
      if (!Array.isArray(b.ops) || !b.ops.length || b.ops.length > 200) return c.json({ error: '格式不對' }, 400);
      const w = api.write(m.r.id, b.ops, String(b.cid ?? ''), c.get('me').name, String(b.key ?? '')); if (!w) return c.json({ error: '存不下，行程太大了' }, 413);
      // 中間有別人改過，整份給回去讓他對齊
      return c.json({ rev: w.rev, ...(w.was !== b.base && { trip: w.trip }) });
    });
    app.put('/:id/chat', async c => {
      const m = mine(c), b = await body(c); if (!m) return lost(c);
      const data = JSON.stringify({ messages: Array.isArray(b.messages) ? b.messages.slice(-60) : [], chips: Array.isArray(b.chips) ? b.chips.slice(0, 4) : [] }); if (data.length > MAX_BYTES) return c.json({ error: '對話太長了' }, 413);
      const at = Date.now(); s.say.run(m.r.id, c.get('me').id, data, at); return c.json({ at });
    });
    app.delete('/:id', c => {
      const m = mine(c); if (!m) return lost(c);
      if (m.as === 'owner') { drop(m.r.id); s.del.run(m.r.id); } else out(m.r.id, c.get('me').id);
      return c.json({ ok: true });
    });

    app.get('/:id/live', c => {
      const m = mine(c); if (!m) return lost(c);
      const id = m.r.id, user = c.get('me'), cid = c.req.query('cid') ?? '';
      c.header('x-accel-buffering', 'no');
      return streamSSE(c, async out => {
        let end = () => {}; const over = new Promise<void>(r => { end = r; });
        const seat: Seat = { user, cid, close: () => void out.writeSSE({ event: 'gone', data: '1' }).catch(() => {}).then(end), send: (event, data) => void out.writeSSE({ event, data: JSON.stringify(data) }).catch(() => end()) };
        const room = rooms.get(id) ?? new Set<Seat>(); rooms.set(id, room); room.add(seat); out.onAbort(() => end());
        seat.send('hello', { rev: get(id)?.rev ?? 0, money: money.version(id) }); tell(id, 'people', here(id));
        const beat = setInterval(() => seat.send('beat', 1), 25_000);
        await over; clearInterval(beat); room.delete(seat);
        if (room.size) tell(id, 'people', here(id)); else rooms.delete(id);
      });
    });

    // —— 帳本。拿之後變過的；送上來的寫完，也回之後變過的 ——
    const seats = (id: string) => told(id, money.seat(id, s.people.all(id) as { id: string; name: string }[]));
    app.get('/:id/money', c => { const m = mine(c); if (!m) return lost(c); seats(m.r.id); return c.json(money.pull(m.r.id, c.get('me').id, Number(c.req.query('since')) || 0)); });
    app.post('/:id/money', async c => {
      const m = mine(c), b = await body(c); if (!m) return lost(c); if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 500) return c.json({ error: '格式不對' }, 400);
      told(m.r.id, money.push(m.r.id, c.get('me').id, b.rows), c.get('me').name, String(b.cid ?? '')); seats(m.r.id); return c.json(money.pull(m.r.id, c.get('me').id, Number(b.since) || 0));
    });

    const share = (id: string) => ({ links: Object.fromEntries((s.links.all(id) as { role: string; token: string; seen: number }[]).map(l => [l.role, { token: l.token, seen: l.seen }])), people: s.people.all(id) });
    app.get('/:id/share', c => { const m = mine(c); return m ? c.json({ ...share(m.r.id), role: m.as }) : lost(c); });
    app.post('/:id/share', async c => {
      const m = mine(c), want = (await body(c)).role; if (!m) return lost(c); if (want !== 'view' && want !== 'edit') return c.json({ error: '格式不對' }, 400);
      if (!s.links.all(m.r.id).some(l => l.role === want)) s.addLink.run(randomBytes(18).toString('base64url'), m.r.id, want, Date.now());
      return c.json({ ...share(m.r.id), role: m.as });
    });
    app.delete('/:id/share/:role', c => { const m = mine(c); if (!m) return lost(c); s.dropLink.run(m.r.id, c.req.param('role')); return c.json({ ...share(m.r.id), role: m.as }); });
    app.delete('/:id/people/:user', c => {
      const m = mine(c); if (!m) return lost(c); if (m.as !== 'owner') return c.json({ error: '只有建立行程的人能移除別人' }, 403);
      out(m.r.id, c.req.param('user')); return c.json({ ...share(m.r.id), role: m.as });
    });
    return app;
  };
  return { ...api, routes };
}
export type Trips = ReturnType<typeof makeTrips>;

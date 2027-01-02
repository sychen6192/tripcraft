// 雲端的行程：存檔、同步、共編、分享連結。帳本在 money.ts，這裡只負責送和收。
// 同步靠 Op：每一批修改依到達順序套在最新的行程上，版號加一，再廣播給其他開著的人。畫面和伺服器走的是同一個 applyOp。
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { randomBytes } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { both, TALK, type Msg } from '../shared/chat.ts';
import { int, word } from '../shared/fit.ts';
import { applyOp, isObj, MOST, sum, tidy, type Edit, type Op, type Trip } from '../shared/trip.ts';
import type { User } from './auth.ts';
import { OVER, take } from './gate.ts';
import { era, together, type DB } from './db.ts';
import { mending, newer, paged, turn, type At } from './mend.ts';
import { makeMoney } from './money.ts';

export type Role = 'owner' | 'edit';
export type LinkRole = 'view' | 'edit';
interface Row extends At { id: string; owner: string; data: string; at: number; took: string }
/** was 是套之前的版號。took 是這一版裡已經有哪幾個修改：回應掉在路上的，手機靠它知道其實收了，不會再拿舊的蓋一次 */
interface Wrote { rev: number; trip: Trip; was: number; took: string[]; /** 他看過更新的：主機從備份還原過。什麼都還沒套，請他先把整份送回來 */ back?: boolean }
interface Seat { user: User; cid: string; /** data 是寫好的 JSON：一樣的內容要送給很多人，只轉一次 */ send(event: string, data: string): void; close(): void }
export type Who = (c: Context) => Promise<User | null>;

const MAX_TRIPS = 500, MAX_BYTES = 1024 * 1024, ID = /^[\w-]{6,40}$/;
/** 一份行程最多幾個字。四十天、每天十站都寫滿說明也才十六萬字；越大，每改一次、每開一次分享頁就算越久 */
const MAX_TRIP = 300_000;
/** 一個人的行程、對話、帳加起來最多多大。平常一份行程連對話不到 0.1 MB；沒有這條，一個帳號就塞得滿硬碟，每天的備份又再乘十幾倍。帳一筆多算 1 KB，刪掉剩空殼的也算：不然記了又刪可以留下幾百萬筆，之後每存一次都要全部數一遍 */
const MAX_ROOM = 50 * MAX_BYTES;
/** 一個人最多開著幾個分頁、一分鐘最多存幾次、總共幾個修改、對幾次、拿幾次 */
const SEATS = 30, SAVES = 300, EDITS = 1000, SYNCS = 30, READS = 600;
/** 改一次要花的時間跟行程多大有關，每這麼多字算一個修改。這批送來的比存著的大，就照這批的算：套到一半的時候就是那麼大 */
const HEFT = 50_000;
/** 這麼多字以上的修改不廣播內容，叫大家自己來拿；一個分頁堆著這麼多還沒收，就是沒在收了 */
const LOUD = 100_000, STUCK = 1_000_000;
/** 一份行程記得最近幾個套過的修改。手機離線一陣子再送，中間別人改不到這麼多次 */
const TOOK = 500, tookOf = (r: Row) => r.took.split(' ').filter(Boolean), mark = (k: unknown) => (typeof k === 'string' && /^[\w:-]{1,60}$/.test(k) ? k : '');
/** 之前的樣子：一份行程留幾份，旅伴造成的最多佔一半；自己動手改的，隔多久留一份 */
export const PAST = 20; const GAP = 10 * 60_000;
/** AI 寫的修改，代號是「第幾輪:第幾個」 */
const ROUND = /^([\w-]{8}):\d+$/;
/** 存不下的時候講的話。畫面會一直掛著，直到存得進去 */
const FULL = '雲端存滿了，新的修改只留在這台裝置上。刪掉用不到的行程，就會補存上去。', BIG = '這份行程太大，雲端存不下，新的修改只留在這台裝置上。', THEIRS = '建立這份行程的人，雲端空間滿了。新的修改只留在這台裝置上。';
const stops = (t: Trip) => t.days.reduce((n, d) => n + d.slots.length, 0);
const trim = (t: unknown): Trip | null => (isObj(t) && Array.isArray(t.days) && t.days.length <= MOST ? tidy(t as Trip) : null);

export function makeTrips(db: DB) {
  const q = (sql: string) => db.prepare(sql);
  const s = {
    get: q('select * from trip where id=?'), add: q('insert into trip (id, owner, rev, back, data, at) values (?,?,?,?,?,?)'), put: q('update trip set rev=?, back=?, redo=?, data=?, at=?, took=? where id=?'), del: q('delete from trip where id=?'), count: q('select count(*) n from trip where owner=?'),
    mine: q(`select t.id, t.rev, t.back, t.at, t.owner, t.money, u.name as ownerName, c.at as chatAt, (select count(*) from member m where m.trip=t.id) as others, octet_length(t.data)+coalesce(octet_length(c.data),0) as size from trip t join "user" u on u.id=t.owner left join chat c on c.trip=t.id and c.user=?1 where t.owner=?1 or t.id in (select trip from member where user=?1)`),
    member: q('select 1 from member where trip=? and user=?'), join: q('insert or ignore into member (trip, user, at) values (?,?,?)'), leave: q('delete from member where trip=? and user=?'),
    people: q(`select u.id, u.name, u.image, 'owner' as role from trip t join "user" u on u.id=t.owner where t.id=?1 union all select u.id, u.name, u.image, 'edit' from member m join "user" u on u.id=m.user where m.trip=?1`),
    chat: q('select data, at from chat where trip=? and user=?'), said: q('select octet_length(data) n from chat where trip=? and user=?'), say: q('insert into chat (trip, user, data, at) values (?,?,?,?) on conflict do update set data=excluded.data, at=excluded.at'),
    room: q('select (select coalesce(sum(octet_length(data)+octet_length(redo)),0) from trip where owner=?1) + (select coalesce(sum(octet_length(data)),0) from chat where user=?1) + (select coalesce(sum(1000+coalesce(octet_length(data),0)),0) from money where user=?1) + (select coalesce(sum(octet_length(p.data)),0) from past p join trip t on t.id=p.trip where t.owner=?1) as n'),
    past: q('select p.at, p.ai, p.days, p.stops, p.user, u.name from past p left join "user" u on u.id=p.user where p.trip=? order by p.at desc'), old: q('select data from past where trip=? and at=?'), same: q('delete from past where trip=? and data=? and (user=?3 or ?3=?4)'), keep: q('insert into past (trip, at, user, ai, days, stops, data) values (?,?,?,?,?,?,?)'),
    cut: q('delete from past where trip=? and at=?'), thin: q('delete from past where trip in (select id from trip where owner=?)'), forget: q('delete from past where trip=?'),
    bury: q('insert or replace into gone (trip, user, at) values (?,?,?)'), mourn: q('insert or replace into gone (trip, user, at) select trip, user, ?2 from member where trip=?1'), buried: q("select 1 from gone where trip=? and user in ('', ?) limit 1"), dig: q("delete from gone where trip=? and user in ('', ?)"), unname: q('delete from gone where user=?'),
    heir: q('select m.user from member m join "user" u on u.id=m.user where m.trip=? order by exists(select 1 from blocked b where b.email=u.email), m.at limit 1'), give: q('update trip set owner=? where id=?'), wipe: q('delete from money where user=? and mine=1'),
    links: q('select token, role, at, seen from link where trip=?'), link: q('select l.trip, l.role, exists(select 1 from "user" u join blocked b on b.email=u.email where u.id=t.owner) as off from link l join trip t on t.id=l.trip where l.token=?'), addLink: q('insert into link (token, trip, role, at) values (?,?,?,?)'), dropLink: q('delete from link where trip=? and role=?'), seen: q('update link set seen=seen+1 where token=?'),
  };
  const get = (id: string) => s.get.get(id) as Row | undefined, money = makeMoney(db);
  /** 他手上有、這裡卻沒有，也查不到刪掉或移除的紀錄：是主機忘了（從備份還原過，或資料庫換成空的）。那台手上的要留著，不能跟著刪 */
  const forgot = (id: string, user: string) => !s.buried.get(id, user);
  const role = (r: Row | undefined, user: string): Role | null => (!r ? null : r.owner === user ? 'owner' : s.member.get(r.id, user) ? 'edit' : null);

  /** 再放這麼多還放得下嗎。變小的一定可以，不然滿了連刪都刪不掉。放不下就先丟他那些行程之前的樣子。旅伴在改的時候不能丟：那是他的 */
  const spare = (user: string, more: number) => Number(s.room.get(user)!.n) + more <= MAX_ROOM, fits = (user: string, more: number, by = user) => more <= 0 || spare(user, more) || (by === user && s.thin.run(user).changes > 0 && spare(user, more));
  /** 上一次是誰改的。主機重開就忘了，那就當作換過人，多留一份 */
  const hands = new Map<string, string>();
  /** 動手之前先留一份，改壞了換得回來。請 AI 改的一輪一份；自己改的隔一陣子一份，AI 剛寫好的也先留；換旅伴動手的時候也留，不然他一站一站拿掉，每次都不到一半，就沒有一份是完整的；整份換掉、一次少掉一半以上的一定留。一模一樣的只留新的，最上面那份永遠是剛剛被改掉的 */
  function keep(r: Row, old: Trip, ops: (Op & { k?: string })[], user: string, now: Trip) {
    const last = s.past.get(r.id) as { at: number; ai: number; user: string | null } | undefined, ago = Date.now() - (last?.at ?? 0), round = (op: { k?: string }) => ROUND.exec(op.k ?? '')?.[1], big = ops.filter(op => !('set' in op && ['brief', 'doubt', 'drift', 'proof', 'theme'].includes(op.set)));
    const ai = ops.some(op => { const x = round(op); return x && !` ${r.took}`.includes(` ${x}:`); }), whole = ops.some(op => 'reset' in op && !op.on) || stops(now) * 2 < stops(old), hand = big.some(op => !round(op));
    if (old.days.length && (ai || whole || (hand && (!last || last.ai)) || (last && big.length > 0 && (ago > GAP || (user !== r.owner && hands.get(r.id) !== user))))) stash(r, r.data, old, user, ai);
    if (big.length) hands.set(r.id, user);
  }
  /** 收一份到「之前的樣子」。user 是誰造成的 */
  function stash(r: Row, raw: string, t: Trip, user: string, ai = false) {
    const data = deflateRawSync(raw); s.same.run(r.id, data, user, r.owner); if (!fits(r.owner, data.length, user)) return; const top = s.past.get(r.id)?.at ?? 0;
    s.keep.run(r.id, Math.max(Date.now(), Number(top) + 1), user, ai ? 1 : 0, t.days.length, stops(t), data);
    // 太多了就丟最舊的。旅伴造成的佔超過一半，就從他的丟，留著他動手之前的那一份：不然亂改二十次，建立的人留的就全被洗掉了
    const all = (s.past.all(r.id) as { at: number; user: string | null }[]).reverse(), his = all.filter(x => x.user !== r.owner);
    if (all.length > PAST) s.cut.run(r.id, (his.length > PAST / 2 ? his.find(x => { const i = all.indexOf(x); return i > 0 && all[i - 1].user !== r.owner; }) ?? his[0] : all[0]).at);
  }

  // —— 誰正開著哪一份 ——
  const rooms = new Map<string, Set<Seat>>();
  const tell = (id: string, event: string, data: unknown, but?: string) => { const text = JSON.stringify(data); rooms.get(id)?.forEach(x => x.cid !== but && x.send(event, text)); };
  /** 帳本變了：每個人各自拿看得到的那些 */
  const told = (id: string, w: { was: number; n: number } | null, by = '', but?: string) => {
    if (!w || w.n === w.was) return; const had = new Map<string, string>(); // 同一個人開很多分頁，拿一次就好
    rooms.get(id)?.forEach(x => { if (x.cid === but) return; if (!had.has(x.user.id)) had.set(x.user.id, JSON.stringify({ ...w, by, rows: money.pull(id, x.user.id, w.was).rows })); x.send('money', had.get(x.user.id)!); });
  };
  const here = (id: string) => [...new Map([...(rooms.get(id) ?? [])].map(x => [x.user.id, { id: x.user.id, name: x.user.name, image: x.user.image ?? null }])).values()];
  const drop = (id: string, user?: string) => rooms.get(id)?.forEach(x => { if (!user || x.user.id === user) { rooms.get(id)!.delete(x); x.close(); } });
  /** 整份刪掉。一起編的人也各記一筆：同一個代號之後又有新的，他們才不會以為是主機忘了 */
  const wipe = (id: string) => { drop(id); hands.delete(id); s.mourn.run(id, Date.now()); s.del.run(id); s.bury.run(id, '', Date.now()); };
  /** 退出共編，或被移除 */
  const out = (id: string, user: string) => { drop(id, user); if (s.leave.run(id, user).changes) s.bury.run(id, user, Date.now()); tell(id, 'people', here(id)); told(id, money.leave(id, user)); };

  function full(r: Row, user: string) {
    const c = s.chat.get(r.id, user) as { data: string; at: number } | undefined, talk = c ? JSON.parse(c.data) : { messages: [], chips: [] };
    return { id: r.id, rev: r.rev, at: r.at, trip: JSON.parse(r.data) as Trip, chatAt: c?.at ?? 0, messages: talk.messages as Msg[], chips: talk.chips as string[], role: role(r, user)!, took: tookOf(r) };
  }
  const api = {
    get, role, full, here, tell,
    /** 連結通到哪一份。擁有的人被停用了，他的連結也一起不能用 */
    link(token: string, want: LinkRole) { const l = /^[\w-]{20,40}$/.test(token) ? (s.link.get(token) as { trip: string; role: string; off: number } | undefined) : undefined; return l?.role === want && !l.off ? get(l.trip) : undefined; },
    seen: (token: string) => void s.seen.run(token),
    /** 邀請連結上寫的是哪一份、誰的 */
    invite(token: string) { const r = api.link(token, 'edit'); return r ? { title: (JSON.parse(r.data) as Trip).title || '還沒取名的行程', by: (s.people.all(r.id) as { name: string; role: string }[]).find(x => x.role === 'owner')?.name ?? '朋友' } : null; },
    /** 改了名字：正在看的人、帳本上的名單都要跟著換 */
    renamed(user: string, name: string) { for (const [id, room] of rooms) if ([...room].filter(x => x.user.id === user).map(x => { x.user = { ...x.user, name }; }).length) tell(id, 'people', here(id)); for (const w of money.renamed(user, name)) told(w.trip, w); },
    /** 刪帳號。跟別人一起編的交給最早加入的那個人，只有自己的就刪掉；別人的行程退出就好 */
    erase(user: string) {
      for (const t of s.mine.all(user) as { id: string; owner: string }[]) {
        const own = t.owner === user, heir = own ? s.heir.get(t.id)?.user : null;
        if (own && !heir) { wipe(t.id); continue; }
        if (heir) together(db, () => { s.give.run(heir, t.id); s.leave.run(t.id, heir); s.forget.run(t.id); }); // 之前的樣子是他的，不跟著給
        out(t.id, user);
      }
      s.wipe.run(user); s.unname.run(user);
    },
    /** 給他帶走的：行程、自己跟 AI 的對話、看得到的帳。一份一份拿，存很多的人也不會一次佔掉一大塊記憶體 */
    *takeout(user: string) { for (const t of s.mine.all(user) as { id: string; owner: string; ownerName: string }[]) { const r = get(t.id); if (!r || !role(r, user)) continue; const { trip, messages } = full(r, user); yield { ...(t.owner !== user && { by: t.ownerName }), trip, messages, money: money.pull(t.id, user).rows }; } },
    join(token: string, user: User): string | null { const r = api.link(token, 'edit'); if (!r) return null; if (r.owner !== user.id) { s.join.run(r.id, user.id, Date.now()); s.dig.run(r.id, user.id); tell(r.id, 'people', here(r.id)); if (money.version(r.id)) told(r.id, money.seat(r.id, [user], user.id)); } return r.id; },
    /** 套上一批修改。認不得的那幾個略過，全部都認不得就當作沒這回事。存不下就回原因。was 是 -1 就是有幾個早就套過了、或套不上。key 是舊版頁面送的，整批一個代號。base 是他手上第幾版 */
    write(id: string, ops: (Op & Partial<Edit>)[], cid: string, by: Pick<User, 'id' | 'name'>, key = '', base = 0): Wrote | string | null {
      let whole = false, heavy = 0; const good: (Op & { k?: string })[] = [], w = together(db, (): Wrote | string | null => {
        const r = get(id); if (!r) return null; const old = JSON.parse(r.data) as Trip, took = new Set(tookOf(r)), at = mending(r), room = 2 * Math.max(MAX_TRIP, r.data.length); let trip = old, was = r.rev, sent = false, most = r.data.length;
        if (newer(r, base) && !ops.some(op => isObj(op) && 'seen' in op)) return { rev: r.rev, trip, was: base, took: [], back: true };
        for (const [i, op] of ops.entries()) {
          if (!isObj(op)) continue; const k = mark(op.k) || mark(key && `${key}:${i}`), size = JSON.stringify(op).length; heavy += size;
          // 存不下的就不用套了：先塞一份超大的、後面再跟兩百個修改，整台主機的人都要等他。most 是現在最多有多大，超過才真的量一次。整份換掉的，真的換了才照新的算
          const swap = 'reset' in op; if (!swap && (most += size) > room) most = JSON.stringify(trip).length + size; if ((swap ? size : most) > room) return BIG;
          // 回應在路上掉了，手機會再送一次；開兩個分頁，兩邊都會送。「插入一天」套兩次就多一天，舊的「第 1 天」再套一次會蓋掉新的
          if (k && took.has(k)) { was = -1; continue; }
          if ('reset' in op && op.seen !== undefined) { // 還原之前送到、回應掉在路上的，別人補回來的那份可能已經有了，所以他有哪些也要記著
            was = -1; if (sent) continue; sent = true; const ids = (x: unknown) => (Array.isArray(x) ? x.slice(0, TOOK).map(mark) : []).filter(Boolean), has = ids(op.has), x = at.take(op.value, int(op.seen), new Set([...has, ...ids(op.with)])); if (!x) continue;
            if (x.shut) { if (x.trip.days.length && sum(x.trip) !== sum(trip)) stash(r, JSON.stringify(x.trip), x.trip, by.id); continue; }
            trip = x.trip; most = JSON.stringify(trip).length; whole = true; good.push(op); for (const y of [...has, k]) if (y) took.add(y); continue;
          }
          if (k) took.add(k); if (op.in && took.has(op.in)) { was = -1; if (!('reset' in op && op.on)) at.note(trip, op, trip); continue; } // 他送回來的整份已經算進去了，記著就好
          const x = applyOp(trip, op); if (!x) { was = -1; continue; } if (swap) most = size; at.note(trip, op, x.trip); trip = x.trip; good.push(op); // 套不上的，手機那邊已經套了，給它整份才會一樣
        }
        const last = [...took].slice(-TOOK), { rev, back, redo } = at.now; if (!good.length) { if (redo !== r.redo || back !== r.back) s.put.run(rev, back, redo, r.data, r.at, last.join(' '), id); return { rev, trip, was, took: last }; }
        const data = JSON.stringify(trip); if (data.length > Math.max(MAX_TRIP, r.data.length)) return BIG; if (!fits(r.owner, Buffer.byteLength(data) + Buffer.byteLength(redo) - Buffer.byteLength(r.data) - Buffer.byteLength(r.redo), by.id)) return by.id === r.owner ? FULL : THEIRS;
        keep(r, old, good, by.id, trip); s.put.run(rev + 1, back, redo, data, Date.now(), last.join(' '), id); return { rev: rev + 1, trip, was, took: last };
      });
      if (!w || typeof w === 'string') return w;
      if (good.length) tell(id, 'ops', { rev: w.rev, ops: whole || heavy > LOUD ? null : good, by: by.name }, cid);
      return w;
    },
  };

  /** often 是 gate.ts 的 makeLimit：正常用碰不到，擋的是壞掉的程式一直打。429 畫面會晚點自己再送 */
  const routes = (who: Who, often: (key: string, max: number, per: number, n?: number) => number) => {
    type Env = { Variables: { me: User; body: Record<string, any> } }; const app = new Hono<Env>();
    app.use('*', bodyLimit({ maxSize: 3 * MAX_BYTES, onError: c => c.json({ error: BIG }, 413) }), async (c, next) => {
      const me = await who(c); if (!me) return c.json({ error: '先登入' }, 401); const read = c.req.method === 'GET', at = Date.now(), save = (n = 1) => often('save:' + me.id, SAVES, 60, n), write = ['POST', 'PUT'].includes(c.req.method), b = write ? await take(c.req, save) : (read ? often('read:' + me.id, READS, 60) : save()) ? OVER : null; if (b === OVER) return c.json({ error: read ? '查太快了，等一分鐘再來' : '存太快了，等一下再試' }, 429);
      // 送來的先收完，後面才看他能不能改。反過來的話，快被移除的人先連著慢慢送，移除之後照樣寫得進去。送到一半斷掉的不能當成空的，不然原本的會被清掉
      if (write) { if (!isObj(b)) return c.json({ error: '格式不對' }, 400); if (Date.now() - at > 2000 && (await who(c))?.id !== me.id) return c.json({ error: '先登入' }, 401); c.set('body', b); }
      c.set('me', me); await next();
    });
    const mine = (c: Context<Env>) => { const r = get(c.req.param('id') ?? ''), as = role(r, c.get('me').id); return as ? { r: r!, as } : null; };
    /** 要給的東西很大，照大小多算幾次。太多就請他等，回那句話 */
    const slow = (c: Context<Env>, size: number) => (often('read:' + c.get('me').id, READS, 60, Math.ceil(size / 100_000)) ? c.json({ error: '查太快了，等一分鐘再來' }, 429) : null);
    const lost = (c: Context<Env>) => c.json({ error: '找不到這份行程，可能已經刪掉，或你不在共編名單裡', ...(forgot(c.req.param('id') ?? '', c.get('me').id) && { code: 'LOST' }) }, 404);

    // 開 app 的時候對一次：手上有什麼版本，回傳比較新的，和目前總共有哪些
    app.post('/sync', c => {
      const me = c.get('me').id, x = c.get('body').known, known = (isObj(x) ? x : {}) as Record<string, [number, number]>; if (often('sync:' + me, SYNCS, 60)) return c.json({ error: '查太快了，等一分鐘再來' }, 429);
      const all = s.mine.all(me) as unknown as { id: string; rev: number; back: number; at: number; owner: string; ownerName: string; money: number | null; chatAt: number | null; others: number; size: number }[], has = new Set(all.map(t => t.id)), recs: ReturnType<typeof full>[] = []; let size = 0, more = false;
      // 很多份的分幾次給，more 是還有。一次全部的話，幾十 MB 要先在記憶體裡組好，別人都在等
      for (const t of all) if (known[t.id]?.[0] !== t.rev || (known[t.id]?.[1] ?? 0) !== (t.chatAt ?? 0)) { if (recs.length && size + t.size > 3 * MAX_BYTES) { more = true; break; } size += t.size; recs.push(full(get(t.id)!, me)); }
      return c.json({
        era: era(db), back: all.filter(t => newer(t, int(known[t.id]?.[0]))).map(t => t.id), lost: Object.keys(known).slice(0, 2 * MAX_TRIPS).filter(id => !has.has(id) && forgot(id, me)),
        list: all.map(t => ({ id: t.id, role: t.owner === me ? 'owner' : 'edit', by: t.owner === me ? '' : t.ownerName, others: t.others, money: paged(t.money ?? 0, t.rev) })),
        recs, ...(more && { more }),
      });
    });
    // base 是他手上第幾版。比這裡新的話順便講，請他補回來
    app.get('/:id', c => { const m = mine(c); return m ? slow(c, m.r.data.length + Number(s.said.get(m.r.id, c.get('me').id)?.n ?? 0)) ?? c.json({ ...full(m.r, c.get('me').id), ...(newer(m.r, Number(c.req.query('base')) || 0) && { back: true }) }) : lost(c); });
    app.put('/:id', c => {
      const id = c.req.param('id'), me = c.get('me').id, b = c.get('body'), trip = trim(b.trip), seen = int(b.seen); if (!ID.test(id) || !trip) return c.json({ error: '格式不對' }, 400);
      if (get(id)) return c.json({ error: '這份行程已經在雲端了' }, 409);
      if (Number(s.count.get(me)!.n) >= MAX_TRIPS) return c.json({ error: `雲端最多存 ${MAX_TRIPS} 份，這份只留在這台裝置上。刪掉用不到的，就會補存上去。` }, 413);
      const data = JSON.stringify(trip); if (data.length > MAX_TRIP) return c.json({ error: BIG }, 413); if (!fits(me, Buffer.byteLength(data))) return c.json({ error: FULL }, 413);
      if (often('new:' + me, MAX_TRIPS, 86400)) return c.json({ error: '今天新開太多份了，明天再來' }, 429); // 刪掉的要留代號，一直開一直刪會越積越多
      // 同一個代號以前可能有過一份：清空重排的，那份刪了，別台手上舊的不能蓋回來；主機忘了的，seen 是他看過第幾版，別台更新的才補得回來
      const from = s.dig.run(id, me).changes || seen > 0 ? turn() : 0; s.add.run(id, me, from + 1, seen > 0 ? Math.min(seen, from) : from, data, Date.now()); return c.json({ rev: from + 1 });
    });
    app.post('/:id/ops', c => {
      const m = mine(c), b = c.get('body'); if (!m) return lost(c);
      if (!Array.isArray(b.ops) || !b.ops.length || b.ops.length > 200) return c.json({ error: '格式不對' }, 400); if (often('edit:' + c.get('me').id, EDITS, 60, b.ops.length * Math.ceil(Math.max(m.r.data.length, JSON.stringify(b.ops).length) / HEFT))) return c.json({ error: '改太快了，等一下再試' }, 429);
      const w = api.write(m.r.id, b.ops, word(b.cid), c.get('me'), word(b.key), int(b.base)); if (!w) return lost(c); if (typeof w === 'string') return c.json({ error: w }, 413);
      // 中間有別人改過，整份給回去讓他對齊
      return c.json({ rev: w.rev, ...(w.was !== b.base && { trip: w.trip, took: w.took }), ...(w.back && { back: true }) });
    });
    // 之前的樣子，新的在前面。只給建立的人：裡面可能有他邀人之前拿掉的東西
    const own = (c: Context<Env>) => { const m = mine(c); return !m ? lost(c) : m.as === 'owner' ? m.r : c.json({ error: '只有建立行程的人換得回去' }, 403); };
    app.get('/:id/past', c => { const r = own(c); if (r instanceof Response) return r; const me = c.get('me').id; return c.json({ list: (s.past.all(r.id) as { at: number; ai: number; days: number; stops: number; user: string | null; name: string | null }[]).map(x => ({ at: x.at, by: x.user === me ? '' : x.name ?? '旅伴', ai: !!x.ai, days: x.days, stops: x.stops })) }); });
    app.get('/:id/past/:at', c => { const r = own(c); if (r instanceof Response) return r; const x = s.old.get(r.id, Number(c.req.param('at')) || 0) as { data: Uint8Array } | undefined; return x ? slow(c, 5 * x.data.length) ?? c.json({ trip: JSON.parse(inflateRawSync(x.data).toString()) }) : c.json({ error: '這一份沒有留著了，挑別的' }, 404); });
    app.put('/:id/chat', c => {
      const m = mine(c), b = c.get('body'); if (!m) return lost(c); if (!Array.isArray(b.messages)) return c.json({ error: '格式不對' }, 400);
      // seen 是他看過的那一版。別台後來也聊了，就合在一起還給他，不能蓋掉
      const me = c.get('me').id, had = s.chat.get(m.r.id, me) as { data: string; at: number } | undefined, says = b.messages.filter(isObj) as unknown as Msg[], more = !!had && b.seen !== undefined && had.at > int(b.seen), no = more && slow(c, had.data.length); if (no) return no;
      const messages = (more ? both((JSON.parse(had.data) as { messages: Msg[] }).messages, says) : says).slice(-TALK);
      const data = JSON.stringify({ messages, chips: Array.isArray(b.chips) ? b.chips.slice(0, 4) : [] }); if (data.length > MAX_BYTES) return c.json({ error: '這份的對話太長，雲端存不下，只留在這台裝置上。' }, 413);
      if (!fits(me, Buffer.byteLength(data) - Buffer.byteLength(had?.data ?? ''))) return c.json({ error: FULL }, 413);
      const at = Math.max(Date.now(), (had?.at ?? 0) + 1); s.say.run(m.r.id, me, data, at); return c.json({ at, ...(more && { messages }) });
    });
    app.delete('/:id', c => {
      const m = mine(c); if (!m) return lost(c);
      if (m.as === 'owner') wipe(m.r.id); else out(m.r.id, c.get('me').id);
      return c.json({ ok: true });
    });

    app.get('/:id/live', c => {
      const m = mine(c); if (!m) return lost(c);
      const id = m.r.id, user = c.get('me'), cid = c.req.query('cid') ?? ''; if ([...rooms.values()].reduce((n, r) => n + [...r].filter(x => x.user.id === user.id).length, 0) >= SEATS) return c.json({ error: '開太多分頁了，關掉幾個再試' }, 429);
      c.header('x-accel-buffering', 'no');
      return streamSSE(c, async out => {
        let end = () => {}; const over = new Promise<void>(r => { end = r; });
        // 沒在收的（手機睡著了、或故意不收），堆太多就斷掉。他回來會自己重接、拿最新的
        let owed = 0; const seat: Seat = { user, cid, close: () => void out.writeSSE({ event: 'gone', data: '1' }).catch(() => {}).then(end), send(event, data) { if ((owed += data.length) > STUCK) { end(); (c.env as { outgoing?: { destroy?(): void } } | undefined)?.outgoing?.destroy?.(); return; } void out.writeSSE({ event, data }).then(() => { owed -= data.length; }, () => end()); } };
        const room = rooms.get(id) ?? new Set<Seat>(); rooms.set(id, room); room.add(seat); out.onAbort(() => end());
        seat.send('hello', JSON.stringify({ rev: get(id)?.rev ?? 0, money: money.version(id), era: era(db) })); tell(id, 'people', here(id));
        // 順便看他還能不能看：在別台裝置登出了、被停用了，就不要再送
        const beat = setInterval(() => void who(c).then(u => (u?.id === user.id ? seat.send('beat', '1') : end())), 25_000);
        await over; clearInterval(beat); room.delete(seat);
        if (room.size) tell(id, 'people', here(id)); else if (rooms.get(id) === room) rooms.delete(id); // 剛被請出去、又有人進來的話，那已經是另一間了
      });
    });

    // —— 帳本。拿之後變過的；送上來的寫完，也回之後變過的 ——
    const seats = (id: string) => told(id, money.seat(id, s.people.all(id) as { id: string; name: string }[]));
    /** 帳本一筆當一千個字 */
    const book = (c: Context<Env>, id: string, since: number) => slow(c, 1000 * money.count(id, since));
    app.get('/:id/money', c => { const m = mine(c), since = Number(c.req.query('since')) || 0; if (!m) return lost(c); const no = book(c, m.r.id, since); if (no) return no; seats(m.r.id); return c.json(money.pull(m.r.id, c.get('me').id, since)); });
    app.post('/:id/money', c => {
      const m = mine(c), b = c.get('body'); if (!m) return lost(c); if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 500) return c.json({ error: '格式不對' }, 400); const room = fits(c.get('me').id, 1); if (!room && b.rows.some(x => isObj(x) && !x.gone)) return c.json({ error: FULL }, 413);
      const no = book(c, m.r.id, int(b.since)); if (no) return no; const got = money.push(m.r.id, c.get('me').id, b.rows, c.get('me').name, room, new Set((s.people.all(m.r.id) as { id: string }[]).map(x => x.id))); if (!got) return c.json({ error: '這本帳太多筆了，雲端存不下，新記的只留在這台裝置上。' }, 413); const { late, ...w } = got; told(m.r.id, w, c.get('me').name, word(b.cid)); seats(m.r.id); return c.json(money.pull(m.r.id, c.get('me').id, int(b.since), late));
    });

    const share = (id: string) => ({ links: Object.fromEntries((s.links.all(id) as { role: string; token: string; seen: number }[]).map(l => [l.role, { token: l.token, seen: l.seen }])), people: s.people.all(id) });
    app.get('/:id/share', c => { const m = mine(c); return m ? c.json({ ...share(m.r.id), role: m.as }) : lost(c); });
    app.post('/:id/share', c => {
      const m = mine(c), want = c.get('body').role; if (!m) return lost(c); if (want !== 'view' && want !== 'edit') return c.json({ error: '格式不對' }, 400);
      if (!s.links.all(m.r.id).some(l => l.role === want)) s.addLink.run(randomBytes(18).toString('base64url'), m.r.id, want, Date.now());
      return c.json({ ...share(m.r.id), role: m.as });
    });
    app.delete('/:id/share/:role', c => { const m = mine(c); if (!m) return lost(c); s.dropLink.run(m.r.id, c.req.param('role')); return c.json({ ...share(m.r.id), role: m.as }); });
    app.delete('/:id/people/:user', c => {
      const m = mine(c); if (!m) return lost(c); if (m.as !== 'owner') return c.json({ error: '只有建立行程的人能移除別人' }, 403);
      out(m.r.id, c.req.param('user')); s.dropLink.run(m.r.id, 'edit'); return c.json({ ...share(m.r.id), role: m.as }); // 他手上還有邀請連結，不一起收回的話，按一下又進來了
    });
    return app;
  };
  return { ...api, routes };
}
export type Trips = ReturnType<typeof makeTrips>;

// npm run user：管帳號。
//   npm run user                        列出所有人，最近請 AI 請得多的在前面
//   npm run user -- link a@b.co         給他一個登入連結，一天內有效。沒設定寄信、或他收不到信的時候用
//   npm run user -- email a@b.co c@d.co 換信箱
//   npm run user -- block a@b.co        停用：馬上登出、不能再登入，他分享出去的連結也打不開。資料留著
//   npm run user -- unblock a@b.co      恢復
//   npm run user -- unlink 分享連結      收回這一個連結，順便告訴你是誰的。有人檢舉的時候用
//   npm run user -- remove a@b.co       刪掉帳號和他的行程，跟自己在畫面上按「刪除帳號」一樣
import { addDays, todayISO } from '../shared/trip.ts';
import { makeAuth } from './auth.ts';
import { config } from './config.ts';
import { openDB } from './db.ts';
import { ALL } from './gate.ts';
import { makeTrips } from './trips.ts';

const raw = process.argv.slice(2).map(s => s.trim()), [what = 'list', mail = '', to = ''] = raw.map(s => s.toLowerCase()), db = openDB(config.dataDir), auth = await makeAuth(db, config.dataDir, () => false);
const at = (email: string) => db.prepare('select id, name from "user" where email=?').get(email) as { id: string; name: string } | undefined;
const stop = (s: string): never => { console.error(s); process.exit(1); }, real = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) || stop(`${s || '（沒給）'} 不是信箱`), find = () => at(mail) ?? stop(`找不到 ${mail || '（沒給信箱）'}。跑 npm run user 看有哪些人`);
/** 用了多少。端點沒報 token 的就只講次數 */
const used = (x: { n: number; t: number }) => `請 AI ${x.n} 次${x.t ? `，約 ${x.t < 1e4 ? x.t : (x.t / 1e4).toFixed(x.t < 1e5 ? 1 : 0) + ' 萬'} token` : ''}`;
if (what === 'list') {
  const today = todayISO(), from = addDays(today, -29), sum = (day: string) => db.prepare('select coalesce(sum(n),0) as n, coalesce(sum(read+wrote),0) as t from used where who=? and day>=?').get(ALL, day) as unknown as { n: number; t: number };
  const all = db.prepare(`select u.name, u.email, date(u.createdAt) as since, (select count(*) from trip t where t.owner=u.id) as trips, coalesce(sum(x.n),0) as n, coalesce(sum(x.read+x.wrote),0) as t, exists(select 1 from blocked b where b.email=u.email) as off
    from "user" u left join used x on x.who=u.id and x.day>=? group by u.id order by t desc, n desc, u.createdAt`).all(from) as unknown as { name: string; email: string; since: string; trips: number; n: number; t: number; off: number }[];
  const gone = (db.prepare('select email from blocked where email not in (select email from "user") order by at').all() as { email: string }[]).map(x => x.email);
  console.log(`整個網站今天${used(sum(today))}；這 30 天${used(sum(from))}\n`);
  console.log(all.length ? all.map(u => `${u.name}　${u.email}　${u.off ? '停用中，' : ''}${u.since} 加入，${u.trips} 份行程${u.n ? `，這 30 天${used(u)}` : ''}`).join('\n') : '還沒有人');
  if (gone.length) console.log(`\n不能開帳號的信箱：${gone.join('、')}`);
} else if (what === 'link') {
  real(mail); if (auth.out(mail)) stop(`${mail} 停用中。先跑 npm run user -- unblock ${mail}`); const t = auth.tickets.give(mail, 86400_000), had = at(mail);
  console.log(`${had ? had.name : `${mail}（新帳號）`}的登入連結，一天內有效：\n${config.publicUrl ?? `http://localhost:${config.port}`}/#in=${t.token}`);
} else if (what === 'email') { const u = find(); real(to); if (at(to)) stop(`${to} 已經有帳號了`); db.prepare('update "user" set email=?, emailVerified=1 where id=?').run(to, u.id); console.log(`${u.name} 的信箱換成 ${to} 了`); }
else if (what === 'block') { real(mail); const u = at(mail); db.prepare('insert or ignore into blocked (email, at) values (?,?)').run(mail, Date.now()); if (u) auth.leave(u.id); console.log(`停用 ${u ? `${u.name}（${mail}）` : mail} 了，${u ? '他已經登出，分享出去的連結也打不開。行程還留著，要刪再跑 remove' : '他還沒有帳號，之後也開不了'}`); }
else if (what === 'unblock') { real(mail); console.log(db.prepare('delete from blocked where email=?').run(mail).changes ? `${mail} 可以登入了` : `${mail} 沒有被停用`); }
else if (what === 'unlink') {
  const token = /([\w-]{20,40})\/?$/.exec(raw[1] ?? '')?.[1] ?? '', l = db.prepare(`select t.data, l.role, u.name, u.email from link l join trip t on t.id=l.trip join "user" u on u.id=t.owner where l.token=?`).get(token) as { data: string; role: string; name: string; email: string } | undefined;
  if (!l) stop('沒有這個連結，可能已經收回了'); db.prepare('delete from link where token=?').run(token);
  console.log(`收回「${JSON.parse(l!.data).title || '沒取名的行程'}」的${l!.role === 'edit' ? '邀請' : '分享'}連結了。是 ${l!.name}（${l!.email}）的，他自己還看得到，也能再開新的連結；不想讓他再分享就跑 block`);
} else if (what === 'remove') { const u = find(); makeTrips(db).erase(u.id); auth.erase({ id: u.id, email: mail }); console.log(`刪掉 ${u.name} 了，他的行程、分享連結和自己的帳也一起刪了。跟別人一起編的留給他們。`); }
else stop('只有 list、link <信箱>、email <舊信箱> <新信箱>、block <信箱>、unblock <信箱>、unlink <分享連結>、remove <信箱>');
db.close();

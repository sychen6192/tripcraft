// npm run user：管帳號。
//   npm run user                        列出所有人
//   npm run user -- link a@b.co         給他一個登入連結，一天內有效。沒設定寄信、或他收不到信的時候用
//   npm run user -- email a@b.co c@d.co 換信箱
//   npm run user -- remove a@b.co       刪掉帳號和他的行程，跟自己在畫面上按「刪除帳號」一樣
import { makeAuth } from './auth.ts';
import { config } from './config.ts';
import { openDB } from './db.ts';
import { makeTrips } from './trips.ts';

const [what = 'list', mail = '', to = ''] = process.argv.slice(2).map(s => s.trim().toLowerCase()), db = openDB(config.dataDir), auth = await makeAuth(db, config.dataDir, () => false);
const at = (email: string) => db.prepare('select id, name from "user" where email=?').get(email) as { id: string; name: string } | undefined;
const stop = (s: string): never => { console.error(s); process.exit(1); }, real = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) || stop(`${s || '（沒給）'} 不是信箱`), find = () => at(mail) ?? stop(`找不到 ${mail || '（沒給信箱）'}。跑 npm run user 看有哪些人`);
if (what === 'list') {
  const all = db.prepare('select u.name, u.email, date(u.createdAt) as since, (select count(*) from trip t where t.owner=u.id) as trips from "user" u order by u.createdAt').all();
  console.log(all.length ? all.map(u => `${u.name}　${u.email}　${u.since} 加入，${u.trips} 份行程`).join('\n') : '還沒有人');
} else if (what === 'link') {
  real(mail); const t = auth.tickets.give(mail, 86400_000), had = at(mail);
  console.log(`${had ? had.name : `${mail}（新帳號）`}的登入連結，一天內有效：\n${config.publicUrl ?? `http://localhost:${config.port}`}/#in=${t.token}`);
} else if (what === 'email') { const u = find(); real(to); if (at(to)) stop(`${to} 已經有帳號了`); db.prepare('update "user" set email=?, emailVerified=1 where id=?').run(to, u.id); console.log(`${u.name} 的信箱換成 ${to} 了`); }
else if (what === 'remove') { const u = find(); makeTrips(db).erase(u.id); auth.erase({ id: u.id, email: mail }); console.log(`刪掉 ${u.name} 了，他的行程、分享連結和自己的帳也一起刪了。跟別人一起編的留給他們。`); }
else stop('只有 list、link <信箱>、email <舊信箱> <新信箱>、remove <信箱>');
db.close();

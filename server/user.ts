// npm run user：管帳號。沒有寄信的功能，忘記密碼就靠這個重設。
//   npm run user                        列出所有人
//   npm run user -- reset a@b.co        換一組新密碼，印出來給他
//   npm run user -- remove a@b.co       刪掉帳號和他的行程
import { randomBytes } from 'node:crypto';
import { makeAuth } from './auth.ts';
import { config } from './config.ts';
import { openDB } from './db.ts';

const [what = 'list', mail = ''] = process.argv.slice(2), db = openDB(config.dataDir), auth = await makeAuth(db, config.dataDir, () => false);
const find = () => { const u = db.prepare('select id, name, email from "user" where email=?').get(mail.toLowerCase()) as { id: string; name: string; email: string } | undefined; if (!u) { console.error(`找不到 ${mail || '（沒給信箱）'}。跑 npm run user 看有哪些人`); process.exit(1); } return u; };
if (what === 'list') {
  const all = db.prepare('select u.name, u.email, date(u.createdAt) as since, (select count(*) from trip t where t.owner=u.id) as trips from "user" u order by u.createdAt').all();
  console.log(all.length ? all.map(u => `${u.name}　${u.email}　${u.since} 加入，${u.trips} 份行程`).join('\n') : '還沒有人');
} else if (what === 'reset') {
  const u = find(), next = randomBytes(9).toString('base64url'); await auth.setPassword(u.id, next, undefined, true); db.prepare('delete from session where userId=?').run(u.id);
  console.log(`${u.name} 的新密碼：${next}\n他在每台裝置上都要重新登入。登入後可以在選單裡自己改。`);
} else if (what === 'remove') { const u = find(); db.prepare('delete from money where user=? and mine=1').run(u.id); db.prepare('delete from "user" where id=?').run(u.id); console.log(`刪掉 ${u.name} 了，他的行程、分享連結和自己的帳也一起刪了。`); }
else { console.error('只有 list、reset <信箱>、remove <信箱>'); process.exit(1); }
db.close();

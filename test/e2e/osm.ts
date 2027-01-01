// 假的 OpenStreetMap、店家資料站、匯率和寄信主機：地點查詢和路線，每段路走路都要 17 分鐘、開車 8 分鐘（加上找路變 12）；1 日圓是 0.21 元
import { createServer } from 'node:http';
import { mailbox } from '../mailbox.ts';
import { shopSite } from '../shop-site.ts';

const box = await mailbox(8895); await shopSite(8894);
createServer((q, s) => {
  const u = new URL(q.url!, 'http://x'), route = /^\/(foot|car)\/route\/v1\/driving\/(.+)$/.exec(u.pathname); s.setHeader('content-type', 'application/json');
  if (route) return s.end(JSON.stringify({ code: 'Ok', routes: [{ legs: route[2].split(';').slice(1).map(() => ({ duration: (route[1] === 'foot' ? 17 : 8) * 60, distance: 1300 })) }] }));
  if (u.pathname === '/mail') return s.end(JSON.stringify(box.last(u.searchParams.get('to')!) ?? null));
  if (u.pathname.startsWith('/v2/rate/')) return s.end(JSON.stringify({ date: '2027-03-12', base: u.pathname.split('/')[3], quote: 'TWD', rate: 0.21 }));
  // 範圍給到整個台南，行程上原本的位置才不會被換掉
  const name = u.searchParams.get('q') ?? ''; s.end(JSON.stringify(/沒有/.test(name) ? [] : [{ name: name.split(' ')[0], display_name: name + ', 中西區, 臺南市', lat: '22.9930', lon: '120.2010', type: 'attraction', extratags: { opening_hours: 'Mo-Su 08:00-22:00' }, boundingbox: ['22.5', '23.6', '119.8', '121'] }]));
}).listen(8897, '127.0.0.1');

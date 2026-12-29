// 假的 OpenStreetMap：地點查詢和路線。每段路走路都要 17 分鐘、開車 8 分鐘（加上找路變 12）
import { createServer } from 'node:http';
createServer((q, s) => {
  const u = new URL(q.url!, 'http://x'), route = /^\/(foot|car)\/route\/v1\/driving\/(.+)$/.exec(u.pathname); s.setHeader('content-type', 'application/json');
  if (route) return s.end(JSON.stringify({ code: 'Ok', routes: [{ legs: route[2].split(';').slice(1).map(() => ({ duration: (route[1] === 'foot' ? 17 : 8) * 60, distance: 1300 })) }] }));
  const name = u.searchParams.get('q') ?? ''; s.end(JSON.stringify(/沒有/.test(name) ? [] : [{ name: name.split(' ')[0], display_name: name + ', 中西區, 臺南市', lat: '22.9930', lon: '120.2010', type: 'attraction', extratags: { opening_hours: 'Mo-Su 08:00-22:00' } }]));
}).listen(8897, '127.0.0.1');

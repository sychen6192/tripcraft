// 假的 OpenStreetMap、店家資料站、匯率和寄信主機：地點查詢和路線，每段路走路都要 17 分鐘、開車 8 分鐘（加上找路變 12）；1 日圓是 0.21 元
import { createServer } from 'node:http';
import { mailbox } from '../mailbox.ts';
import { shopSite } from '../shop-site.ts';

const box = await mailbox(8895); await shopSite(8894);
/** 地圖上登記幾點開。多半跟示範的行程寫的一樣；莉莉水果店晚一個小時關、藍晒圖寫得不一樣，周氏蝦捲沒寫幾點，奇美博物館週三休 */
const HOURS: Record<string, string> = { 赤崁樓: 'Mo-Su 08:30-21:30', 林百貨: 'Mo-Su 11:00-21:00', 大東夜市: 'Mo,Tu,Fr 18:00-01:00', 安平古堡: 'Mo-Su 08:30-17:30', 花園夜市: 'Th-Su 17:00-24:00', '臺南國家美術館': 'Tu-Su 10:00-18:00; Sa 10:00-21:00', 藍晒圖文創園區: 'We-Mo 14:00-21:00', 富盛號碗粿: 'Fr-We 07:00-17:00', 莉莉水果店: 'Th-Tu 11:00-23:00', 金土產牛肉湯: 'We-Su 04:00-11:00', 周氏蝦捲總店: '', 阿堂鹹粥: 'We-Mo 05:00-12:30', 葉家小卷米粉: 'We-Fr 08:30-15:00; Sa,Su 08:30-14:00', 奇美博物館: 'Th-Tu 09:30-17:30' }, ids = Object.keys(HOURS);
createServer((q, s) => {
  const u = new URL(q.url!, 'http://x'), route = /^\/(foot|car)\/route\/v1\/driving\/(.+)$/.exec(u.pathname); s.setHeader('content-type', 'application/json');
  if (route) return s.end(JSON.stringify({ code: 'Ok', routes: [{ legs: route[2].split(';').slice(1).map(() => ({ duration: (route[1] === 'foot' ? 17 : 8) * 60, distance: 1300 })) }] }));
  if (u.pathname === '/mail') return s.end(JSON.stringify(box.last(u.searchParams.get('to')!) ?? null));
  if (u.pathname.startsWith('/v2/rate/')) return s.end(JSON.stringify({ date: '2027-03-12', base: u.pathname.split('/')[3], quote: 'TWD', rate: 0.21 }));
  // 範圍給到整個台南，行程上原本的位置才不會被換掉
  const ask = u.searchParams.get('q') ?? '', name = ask.split(' ').find(x => x !== '台南') ?? ask, hours = HOURS[name] ?? 'Mo-Su 08:00-22:00', i = ids.indexOf(name); s.end(JSON.stringify(/沒有/.test(ask) ? [] : [{ osm_type: 'way', osm_id: 100 + (i < 0 ? ids.length : i), category: 'tourism', name, display_name: name + ', 中西區, 臺南市', lat: '22.9930', lon: '120.2010', type: 'attraction', extratags: hours ? { opening_hours: hours } : null, boundingbox: ['22.5', '23.6', '119.8', '121'] }]));
}).listen(8897, '127.0.0.1');

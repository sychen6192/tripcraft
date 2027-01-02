// 假的 OpenStreetMap、天氣、店家資料站、觀光署、匯率和寄信主機：地點查詢和路線，每段路走路都要 17 分鐘、開車 8 分鐘（加上找路變 12）；1 日圓是 0.21 元
import { createServer } from 'node:http';
import { mailbox } from '../mailbox.ts';
import { shopSite } from '../shop-site.ts';
import { spot, tourSite } from '../tour-site.ts';

const box = await mailbox(8895); await shopSite(8894);
// 觀光署的：一個寫著暫停開放、一個地圖沒寫幾點開的。後面三千個只是湊數，太少的主機當作沒抓好
const ago = (n: number) => new Date(Date.now() - n * 86400_000).toISOString(); await tourSite([spot('河樂廣場', [22.9969, 120.1966], { ServiceStatus: 3, UpdateTime: ago(40) }), spot('蚵灰窯文化館', [22.9981, 120.1584], { ServiceTimeInfo: '10:00~18:00', UpdateTime: ago(9), WebsiteURL: 'https://www.example.com/kiln' }), ...Array.from({ length: 3000 }, (_, i) => spot(`測試景點${i}號`, [24 + i / 10000, 121]))], 8893);
/** 地圖上登記幾點開。多半跟示範的行程寫的一樣；莉莉水果店晚一個小時關、藍晒圖寫得不一樣，周氏蝦捲沒寫幾點，奇美博物館週三休 */
const HOURS: Record<string, string> = { 赤崁樓: 'Mo-Su 08:30-21:30', 林百貨: 'Mo-Su 11:00-21:00', 大東夜市: 'Mo,Tu,Fr 18:00-01:00', 安平古堡: 'Mo-Su 08:30-17:30', 花園夜市: 'Th-Su 17:00-24:00', '臺南國家美術館': 'Tu-Su 10:00-18:00; Sa 10:00-21:00', 藍晒圖文創園區: 'We-Mo 14:00-21:00', 富盛號碗粿: 'Fr-We 07:00-17:00', 莉莉水果店: 'Th-Tu 11:00-23:00', 金土產牛肉湯: 'We-Su 04:00-11:00', 周氏蝦捲總店: '', 阿堂鹹粥: 'We-Mo 05:00-12:30', 葉家小卷米粉: 'We-Fr 08:30-15:00; Sa,Su 08:30-14:00', 奇美博物館: 'Th-Tu 09:30-17:30', 蚵灰窯文化館: '' }, ids = Object.keys(HOURS);
/** 從台北的今天起十六天：白天 24 度、晚上 16 度。後天早上十點到下午一點會下雨，其他時候都是 10% */
const sky = () => {
  const days = Array.from({ length: 16 }, (_, i) => new Date(Date.now() + 8 * 3600_000 + i * 86400_000).toISOString().slice(0, 10)), time = days.flatMap(d => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`));
  return { daily: { time: days, temperature_2m_max: days.map(() => 24.2), temperature_2m_min: days.map(() => 15.8), precipitation_sum: days.map((_, i) => (i === 2 ? 6 : 0)), wind_gusts_10m_max: days.map(() => 25) }, hourly: { time, precipitation_probability: time.map(t => (t >= days[2] + 'T11:00' && t <= days[2] + 'T13:00' ? 70 : 10)) } };
};
createServer((q, s) => {
  const u = new URL(q.url!, 'http://x'), route = /^\/(foot|car)\/route\/v1\/driving\/(.+)$/.exec(u.pathname); s.setHeader('content-type', 'application/json');
  if (route) return s.end(JSON.stringify({ code: 'Ok', routes: [{ legs: route[2].split(';').slice(1).map(() => ({ duration: (route[1] === 'foot' ? 17 : 8) * 60, distance: 1300 })) }] }));
  if (u.pathname === '/v1/forecast') return s.end(JSON.stringify(sky()));
  if (u.pathname === '/mail') return s.end(JSON.stringify(box.last(u.searchParams.get('to')!) ?? null));
  if (u.pathname.startsWith('/v2/rate/')) return s.end(JSON.stringify({ date: '2027-03-12', base: u.pathname.split('/')[3], quote: 'TWD', rate: 0.21 }));
  // 範圍給到整個台南，行程上原本的位置才不會被換掉
  const ask = u.searchParams.get('q') ?? '', name = ask.split(' ').find(x => x !== '台南') ?? ask, hours = HOURS[name] ?? 'Mo-Su 08:00-22:00', i = ids.indexOf(name); s.end(JSON.stringify(/沒有/.test(ask) ? [] : [{ osm_type: 'way', osm_id: 100 + (i < 0 ? ids.length : i), category: 'tourism', name, display_name: name + ', 中西區, 臺南市', lat: '22.9930', lon: '120.2010', type: 'attraction', extratags: hours ? { opening_hours: hours } : null, boundingbox: ['22.5', '23.6', '119.8', '121'] }]));
}).listen(8897, '127.0.0.1');

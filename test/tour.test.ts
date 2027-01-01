import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { engine } from '../shared/engine.ts';
import { openOn } from '../shared/hours.ts';
import { asks, mergeProof, news, reopens, rows, todo, TOUR_PAGE, type Proofs } from '../shared/proof.ts';
import { applyOp, check, plain, tidy, todayISO, Turn, type Trip } from '../shared/trip.ts';
import { mockLLM } from './mock-llm.ts';
import { spot, tourSite } from './tour-site.ts';

const llm = await mockLLM([], { fallback: () => ({ text: '好了。' }) }); test.after(() => llm.close()); Object.assign(process.env, { LLM_BASE_URL: llm.url, LLM_POLISH: 'off', NOMINATIM_URL: 'http://map.test', OSRM_URL: 'off' });
const T = '2027-01-01', { hoursOf, timesOf } = await import('../server/tour-hours.ts'), { holdOf, namesOf, sightOf } = await import('../server/sights.ts'), { closeTour, held, holdFor, joined, openTour, sightAt, sights, tourOn, tourReady, withTour } = await import('../server/tour.ts');

test('官方寫的幾點開：真的寫法都讀成地圖那種縮寫，查表的那一套讀得懂', () => {
  for (const [s, hours, some] of [
    ['09:00-18:00一公休', '09:00-18:00; Mo off'], ['週二～週日 09:00-17:30 (週一休館，逢國定假日或特別活動等照常開放)', 'Tu-Su 09:00-17:30; Mo off; PH 09:00-17:30'], ['週二休館；週三~週一09:30-17:00', 'Mo,We-Su 09:30-17:00; Tu off'], ['週二-週日09:00–12:00, 13:30–17:30', 'Tu-Su 09:00-12:00,13:30-17:30'],
    ['周一至周五13:00-18:00周六至週日：10:30-18:00', 'Mo-Fr 13:00-18:00; Sa,Su 10:30-18:00'], ['13:00-21:00六日09:00-21:00一二公休', '13:00-21:00; Sa,Su 09:00-21:00; Mo,Tu off'], ['08:00-17:00例假日及國定假日公休', '08:00-17:00; Sa,Su off; PH off'], ['平日：08:00~17:00 假日：08:00~18:00', 'Mo-Fr 08:00-17:00; Sa,Su 08:00-18:00; PH 08:00-18:00'],
    ['全年無休(除夕例外)，平日 9:00-17:00，假日 9:00-17:30', 'Mo-Fr 09:00-17:00; Sa,Su 09:00-17:30; PH 09:00-17:30; 2027 Feb 05 off; 2028 Jan 25 off'], ['週二至週日09:00～16:30，週一公休，休館資訊以現場或官方公告為準', 'Tu-Su 09:00-16:30; Mo off'], ['開放時間：週二至週日9:00-17:00休館日：週一及國定假日', 'Tu-Su 09:00-17:00; Mo off; PH off'], ['全天候開放', '24/7'],
    // 平常休的那幾天，學校放假照開
    ['10：00 ~ 17：30※每週二、週三休館日(僅接受團體預約參觀)※國定連假、春節及寒暑假期間無休館日', '10:00-17:30; Tu,We off; SH Tu,We 10:00-17:30; PH 10:00-17:30'], ['早上09:00-下午17:00(週四休館)※寒暑假不休館', '09:00-17:00; Th off; SH Th 09:00-17:00'], ['09:00~17:30(周二休館 寒/暑假除外)', '09:00-17:30; Tu off; SH Tu 09:00-17:30'], ['平日10:30～17:30例假日及國定假日10:30～18:30【週二休館】※若逢農曆春節、國定假日、寒暑假，則為正常營業。', 'Mo-Fr 10:30-17:30; Sa,Su 10:30-18:30; Tu off; SH Tu 10:30-17:30; PH 10:30-18:30'],
    // 只寫了幾點的，不能當成天天開
    ['09:30 AM~11:30 AM02:00 PM~05:30 PM', '09:30-11:30,14:00-17:30', true], ['上午7:00~下午6:00', '07:00-18:00', true], ['05:00~24:00', '05:00-24:00', true], ['09:00~17:00（須事先預約）', '09:00-17:00', true],
  ] as [string, string, boolean?][]) { assert.deepEqual(hoursOf(s, T), { hours, ...(some && { some }) }, s); assert.ok(openOn(hours, '2027-03-12'), hours); }
});
test('有一段看不懂、講的是裡面哪一處、要預約的，整段不用，不猜', () => {
  for (const s of ['週六、日09:00-17:00(平日請事先預約、每周二公休)', '假日 8:30-17:30平日預約(私訊台西村影像館FB粉絲專頁)', '誠品書店11:00-19:30星巴克 07:00-21:30', '07:00~21:30星期一僅開放大雄寶殿', '全天開放。開橋秀：夏季(3~9月)：每週六、日及國定假日下午5時開啟；冬季(10~2月)：每週六、日及國定假日下午4時30分開啟。',
    '週三－週日 10:00-18:00，休館日：每週一、二，寒暑假正常營業', '每週二至週日09:00-17:00，國定假日休館及寒暑假照常營業', '09:00-17:00，週一休館，暑假照常營業', '中午休息一小時-12:00~13:00(不定時公休)', '依各店家營業時間為主', '平日09:00-17:00', '暫停開放', '不對外開放，僅限門外拍照', '請電話洽詢鹿港鎮公所04-7772006(實際開放時間依各進駐藝術家情況不盡相同)', '', null, 42]) assert.equal(hoursOf(s, T), undefined, String(s));
  // 拆好的時間只用林業署那一種：週一到週五、假日分開寫
  const on = (Name: string, ServiceDays: string[], StartTime: string, EndTime: string) => ({ Name, ServiceDays, StartTime, EndTime, EffectiveDate: '', ExpireDate: '' }), week = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  assert.deepEqual(timesOf([on('平日', week, '08:00', '17:00'), on('假日', ['Saturday', 'Sunday', 'PublicHolidays'], '07:00', '17:00')], T)?.hours.replace(/\s/g, ''), 'Mo-Fr08:00-17:00;Sa,Su,PH07:00-17:00'); assert.equal(timesOf('亂寫', T), undefined);
});
test('名字拆得開：縣市、古蹟、括號裡的別名；宣傳文案、裡面有什麼、現在沒開的不是名字', () => {
  for (const [s, ...want] of [['彰化：緞帶王觀光工廠', '緞帶王觀光工廠'], ['草山行館(目前暫停開放)', '草山行館'], ['安平老街(延平老街)', '安平老街', '延平老街'], ['錫口(彩虹)碼頭', '錫口碼頭', '彩虹碼頭'], ['大屯山系_中正山步道', '中正山步道'], ['【二林｜和平公園】登上星球']] as string[][]) { const got = namesOf(s, []); assert.equal(got[0], want[0], s); for (const w of want) assert.ok(got.includes(w), `${s} 也叫 ${w}：${got}`); }
  const gate = namesOf('北門_承恩門(目前暫停開放)', []); assert.ok(gate.includes('北門') && gate.includes('承恩門')); for (const s of ['遊客中心(含停車場)', '鐵道(竹縣段)']) assert.ok(!namesOf(s, []).some(x => /含|段$/.test(x)), s); assert.deepEqual(namesOf('', []), []); assert.deepEqual(namesOf(null, 'x'), []);
});
test('寫著沒有開放的照它的字；遇到颱風才關的、每年固定的、早就過了的、兩年沒更新的不算', () => {
  const hold = (more: Record<string, unknown>, name = '某個步道') => sightOf(spot(name, [23, 120.2], more), undefined, T)?.hold;
  for (const [more, want, name] of [[{ ServiceStatus: 3 }, '暫停開放'], [{ ServiceStatus: '3' }, '暫停開放'], [{ ServiceStatus: 0 }, '停止開放'], [{}, '暫停開放', '草山行館(目前暫停開放)'], [{ ServiceTimeInfo: '暫不對外開放' }, '暫不對外開放'], [{ Description: '因設施更新，115年3月1日起暫時休園整理。' }, '115年3月1日起暫時休園整理'], [{ Description: '文化館自今年6月1日起暫時閉館。' }, '文化館自今年6月1日起暫時閉館']] as [object, string, string?][]) assert.equal(hold(more as Record<string, unknown>, name), want, JSON.stringify(more));
  for (const more of [{}, { ServiceStatus: '' }, { ServiceStatus: ' ' }, { ServiceStatus: [] }, { ServiceStatus: null }, { ServiceStatus: false }, { ServiceStatus: undefined }, { Description: '颱風警報期間暫停開放' }, { Description: '遇豪雨、濃霧將封閉步道' }, { ServiceTimeInfo: '09:00-17:00，如有暫停開放時將公告' }, { Description: '每年除夕休館。' }, { Description: '自115年3月1日起至115年5月31日止休園。' }, { ServiceStatus: 3, UpdateTime: '2024-01-05T00:00:00+08:00' }, { Description: '106年1月5日起溫室封閉。' }]) assert.equal(hold(more), undefined, JSON.stringify(more));
  assert.equal(holdOf('x', '電梯整修中', 1, [], '2026-12-01', T), ''); // 位置不在台灣、沒有名字、日期亂寫的整筆不要
  for (const x of [spot('某地', [35, 135]), spot('', [23, 120.2]), spot('某地', [23, 120.2], { UpdateTime: 'x' }), spot('某地', [NaN, 120.2]), null, {}]) assert.equal(sightOf(x as never, undefined, T), undefined);
  assert.equal(sightOf(spot('成功坑道/成功海灘', [23, 120.2], { ServiceTimeInfo: '09:00-17:00一公休' }), undefined, T)?.hours, undefined, '寫了兩個地方，不知道時間是哪一個的'); assert.equal(sightOf(spot('某地', [23, 120.2], { WebsiteURL: 'javascript:alert(1)' }), undefined, T)?.url, undefined); assert.equal(sightOf(spot('某地', [23, 120.2], { WebsiteURL: 'https://a.gov.tw/x' }), undefined, T)?.url, 'https://a.gov.tw/x');
});

test('那一句自己講了哪天重新開的，過了那天就不用再提醒', () => {
  for (const [on, said, back] of [['2026-11-20', '11月17日施工，工程期間將進行封閉， 預計116年6月1日開放', '2027-06-01'], ['2026-10-15', '115年11月1日起休園整理，並於明年5月1日重新開放參觀', '2027-05-01'], ['2026-11-20', '整修中，3月1日恢復開放', '2027-03-01'], ['2026-05-25', '本館將於5月1日起暫停開放參觀', ''], ['2026-08-04', '115年8月3日起暫不對外開放', ''], ['2026-08-04', '暫停開放', ''], ['2026-08-04', '預計13月40日開放', '']]) assert.equal(reopens([on, said]), back, said);
  const trip = (startDate: string): Trip => ({ destination: '桃園', startDate, days: [{ date: startDate, slots: [{ name: '某古道' }] }], proof: { 某古道: { hold: ['2026-11-20', '工程期間將進行封閉， 預計116年6月1日開放'] } } }) as never; assert.equal(rows(trip('2027-05-31'))[0].state, 'hold'); assert.deepEqual(rows(trip('2027-06-01')), []);
});

// —— 抓檔 ——
const now = todayISO(), ago = (n: number) => engine.addDays(now, -n) + 'T09:00:00+08:00', TPE = { City: '臺北市', Town: '信義區' }, HUA = { City: '花蓮縣', Town: '秀林鄉' };
const ROWS = () => [
  spot('象山步道', [25.0272, 121.5707], { PostalAddress: TPE, UpdateTime: ago(40) }), spot('某某觀光工廠', [22.99, 120.21], { ServiceTimeInfo: '09:00-17:00一公休', UpdateTime: ago(9), WebsiteURL: 'https://factory.tw' }), spot('某某海洋館', [22.991, 120.212], { ServiceTimeInfo: '09:00~17:00', UpdateTime: ago(9) }), spot('赤崁樓', [22.9975, 120.2025], { ServiceTimeInfo: '10:00-12:00', UpdateTime: ago(9) }),
  spot('舊樂園', [22.995, 120.22], { ServiceTimeInfo: '09:00-17:00三公休', UpdateTime: ago(1100) }), spot('老街廣場', [22.996, 120.201], { ServiceTimeInfo: '24小時' }), spot('老文物館', [22.9961, 120.2011], { ServiceTimeInfo: '24小時' }),
  spot('砂卡礑步道', [24.1612, 121.6126], { PostalAddress: HUA, ServiceStatus: 3, UpdateTime: ago(120) }), spot('燕子口', [24.173, 121.565], { PostalAddress: HUA, ServiceStatus: 3, UpdateTime: ago(120) }), spot('七星潭', [24.0258, 121.6323], { PostalAddress: HUA, UpdateTime: ago(3) }), spot('布洛灣遊憩區', [24.171, 121.577], { PostalAddress: HUA, ServiceTimeInfo: '09:00-17:00一公休', UpdateTime: ago(9) }), spot('大池公園', [24.03, 121.6], { PostalAddress: HUA, Description: '戲水區目前封閉。', ServiceTimeInfo: '戲水區整修中', UpdateTime: ago(3) }),
  // 同一個地方，縣市和管理處各登記一筆；同名的在兩個縣市；到處都有的名字
  spot('雙登記碼頭', [23.1, 120.1], { ServiceStatus: 3, UpdateTime: ago(300) }), spot('雙登記碼頭', [23.101, 120.1], { ServiceTimeInfo: '08:00-18:00二公休', UpdateTime: ago(5) }), spot('清水寺', [23.9, 120.7], { PostalAddress: { City: '南投縣', Town: '南投市' } }), spot('兩地瀑布', [24.9, 121.5], { PostalAddress: TPE }), spot('兩地瀑布', [22.9, 120.6], {}), spot('天后宮', [23.0, 120.16], { ServiceTimeInfo: '06:00-21:00' }),
  // 艋舺那座龍山寺他們登記成「艋舺龍山寺」，只寫「龍山寺」的時候對得上的是淡水、鹿港的；紅毛城只有淡水有
  spot('淡水龍山寺', [25.17, 121.442], { PostalAddress: { City: '新北市', Town: '淡水區' } }), spot('鹿港龍山寺', [24.0504, 120.4349], { PostalAddress: { City: '彰化縣', Town: '鹿港鎮' } }), spot('淡水紅毛城', [25.1755, 121.4329], { PostalAddress: { City: '新北市', Town: '淡水區' } }), spot('蘭嶼燈塔', [22.0836, 121.504], { PostalAddress: { City: '臺東縣', Town: '蘭嶼鄉' } }), spot('綠島燈塔', [22.6763, 121.4628], { PostalAddress: { City: '臺東縣', Town: '綠島鄉' } }),
  spot('公告博物館', [22.985, 120.205], { Description: `因整修工程，${engine.addDays(now, -20).replace(/^(\d+)-(\d+)-(\d+)$/, '$1年$2月$3日')}至${engine.addDays(now, 90).replace(/^(\d+)-(\d+)-(\d+)$/, '$1年$2月$3日')}休館。`, UpdateTime: ago(10) }),
];
test('抓一次就記在硬碟；沒換新就不重抓；抓壞了、斷線、抓到別的東西，用上次那一份', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tour-')), site = await tourSite(ROWS()), warn = mock.method(console, 'warn', () => {}), open = async () => { const n = site.asked.length; openTour(site.url, dir, 3); await tourReady(20_000); for (let i = 0; i < 200 && site.asked.length === n; i++) await new Promise(r => setTimeout(r, 25)); await new Promise(r => setTimeout(r, 150)); return site.asked.slice(n); };
  try {
    assert.equal(tourOn(), false); assert.deepEqual(sights('象山步道', { lat: 25.03, lng: 121.57 }), []); assert.deepEqual(held([{ lat: 24.1, lng: 121.6 }]), []);
    assert.deepEqual(await open(), [undefined], '第一次沒有舊的可以比'); assert.equal(tourOn(), true); assert.equal(sights('象山步道', { lat: 25.03, lng: 121.57 })[0].town, '臺北市信義區'); await closeTour(); assert.equal(tourOn(), false);
    const file = readFileSync(join(dir, 'tour.zip')); assert.deepEqual(await open(), [site.when]); assert.equal(tourOn(), true); await closeTour(); assert.deepEqual(readFileSync(join(dir, 'tour.zip')), file);
    for (const broken of ['down', 'garbage', 'other'] as const) { site.broken = broken; assert.equal((await open()).length, 1); assert.equal(sights('象山步道', { lat: 25.03, lng: 121.57 }).length, 1, broken); await closeTour(); assert.deepEqual(readFileSync(join(dir, 'tour.zip')), file, '壞的不能蓋掉好的'); } assert.match(String(warn.mock.calls.at(-1)?.arguments[0]), /先用上次那一份/);
    // 存著的那份壞了：重抓。換了新的一版：換掉
    site.broken = ''; writeFileSync(join(dir, 'tour.zip'), 'x'); assert.deepEqual(await open(), [undefined]); assert.equal(tourOn(), true); await closeTour(); site.rows = [...ROWS(), spot('新開的館', [23, 120.2])]; site.when = 'Thu, 31 Dec 2026 06:30:17 GMT'; await open(); assert.equal(sights('新開的館', { lat: 23, lng: 120.2 }).length, 1); await closeTour();
    // 一大半都寫著沒有開放：不太可能，多半是那一欄換了寫法
    site.rows = Array.from({ length: 200 }, (_, i) => spot(`第${i}館`, [23 + i / 1000, 120.2], { ServiceStatus: i % 3 ? 3 : 1, UpdateTime: ago(3) })); site.when = 'Fri, 01 Jan 2027 06:30:17 GMT'; await open(); assert.equal(sights('新開的館', { lat: 23, lng: 120.2 }).length, 1); assert.deepEqual(sights('第1館', { lat: 23.001, lng: 120.2 }), []); assert.match(String(warn.mock.calls.at(-1)?.arguments[0]), /不太可能/); await closeTour();
    // 第一次就連不到：什麼都沒有，不能當成「沒有這個地方」
    rmSync(join(dir, 'tour.zip')); site.broken = 'down'; await open(); assert.equal(tourOn(), false); assert.match(String(warn.mock.calls.at(-1)?.arguments[0]), /現在沒有/);
  } finally { await closeTour(); site.close(); warn.mock.restore(); rmSync(dir, { recursive: true, force: true }); }
});

// —— 拿來查 ——
let site: Awaited<ReturnType<typeof tourSite>>, dir = '', down = false, map: Record<string, { at: [number, number]; hours?: string }> = {};
test.describe('開著的時候', () => {
  test.before(async () => {
    site = await tourSite(ROWS()); dir = mkdtempSync(join(tmpdir(), 'tour-')); openTour(site.url, dir, 3); assert.equal(await tourReady(20_000), true);
    const real = globalThis.fetch; mock.method(globalThis, 'fetch', async (u: string | URL | Request, init?: RequestInit) => {
      const url = new URL(u instanceof Request ? u.url : u); if (url.hostname === '127.0.0.1') return real(u, init); if (url.hostname !== 'map.test' || down) throw new Error('fetch failed'); const q = url.searchParams.get('q')!, [x0, y1, x1, y0] = url.searchParams.get('viewbox')?.split(',').map(Number) ?? [-180, 90, 180, -90];
      return Response.json(Object.entries(map).filter(([k, m]) => q.includes(k) && m.at[0] > y0 && m.at[0] < y1 && m.at[1] > x0 && m.at[1] < x1).map(([name, m], i) => ({ name, display_name: name + ', 某市', osm_type: 'way', osm_id: 100 + i, lat: String(m.at[0]), lon: String(m.at[1]), type: 'attraction', category: 'tourism', namedetails: { name }, ...(m.hours && { extratags: { opening_hours: m.hours } }), boundingbox: [m.at[0] - 0.0005, m.at[0] + 0.0005, m.at[1] - 0.0005, m.at[1] + 0.0005].map(String) })));
    });
  });
  test.after(async () => { mock.restoreAll(); await closeTour(); site.close(); rmSync(dir, { recursive: true, force: true }); });
  const TN = { lat: 22.99, lng: 120.205 }, HL = { lat: 24.0, lng: 121.6 };

  test('名字一樣、就在附近的才是它：同名的分不出是哪一個、別的國家的、到處都有的名字不算', () => {
    const n = (...a: Parameters<typeof sights>) => sights(...a).map(s => s.name); assert.deepEqual(n('象山步道', undefined, ['台北']), ['象山步道']); assert.deepEqual(n('象山步道', undefined, ['高雄']), []); assert.deepEqual(n('虎山步道', { lat: 25.03, lng: 121.57 }), []); assert.deepEqual(n('象山步道', TN), []);
    assert.deepEqual(n('清水寺', { lat: 34.99, lng: 135.78 }, ['京都']), []); assert.deepEqual(n('清水寺', undefined, ['京都']), []); assert.deepEqual(n('兩地瀑布', undefined, ['台北', '台南']), [], '兩個縣市都有'); assert.deepEqual(n('兩地瀑布', { lat: 22.91, lng: 120.6 }), ['兩地瀑布']);
    assert.deepEqual(n('天后宮', TN), [], '四公里外的天后宮是另一座'); assert.deepEqual(n('天后宮', { lat: 23.001, lng: 120.161 }), ['天后宮']);
    // 同一個地方登記兩筆：看最近更新的那一筆，舊的那筆寫暫停也不算
    const two = sights('雙登記碼頭', { lat: 23.1, lng: 120.1 }); assert.equal(two.length, 2); assert.equal(two[0].hours, '08:00-18:00; Tu off'); assert.equal(holdFor(two), undefined);
    for (const q of ['台北 象山步道', '象山步道 台北', '象山步道']) assert.equal(sightAt(q, undefined, q.includes('台北') ? [] : ['台北'])?.name, '象山步道', q); assert.equal(sightAt('東京 清水寺'), undefined);
  });
  test('好幾個地方都有的，他們登記的前面又多寫了別的地名：要就在那裡才算。講了兩個地方的都看；地圖上同名的在別處，就排在它後面', () => {
    const TP = { lat: 25.0372, lng: 121.4999 }, n = (...a: Parameters<typeof sights>) => sights(...a).map(s => s.name); assert.deepEqual(n('龍山寺', TP, ['台北'], 35_000), [], '萬華的不是淡水那座'); assert.deepEqual(n('龍山寺', undefined, ['台北']), []); assert.deepEqual(n('龍山寺', { lat: 25.171, lng: 121.443 }, ['台北']), ['淡水龍山寺']); assert.deepEqual(n('淡水龍山寺', TP, ['台北'], 35_000), ['淡水龍山寺']); assert.deepEqual(n('紅毛城', TP, ['台北'], 35_000), ['淡水紅毛城'], '只有那裡有');
    assert.equal(sightAt('台北 龍山寺'), undefined); assert.equal(sightAt('淡水 龍山寺')?.name, '淡水龍山寺'); for (const q of ['台東 蘭嶼燈塔', '蘭嶼燈塔', '蘭嶼 燈塔']) assert.equal(sightAt(q)?.name, '蘭嶼燈塔', q); assert.equal(sightAt('綠島燈塔', undefined, ['台東'])?.name, '綠島燈塔'); assert.equal(sightAt('台東 燈塔'), undefined);
    const on = (name: string, lat: number, lng: number) => ({ name, address: '', lat, lng, type: 'attraction', also: [name] }), list = (spots: ReturnType<typeof on>[], q: string) => joined(spots, sightAt(q)).map(s => `${s.name}@${s.lat}`); assert.deepEqual(list([on('紅毛城', 24.5, 121)], '淡水紅毛城'), ['紅毛城@24.5', '淡水紅毛城@25.1755']); assert.deepEqual(list([on('紅毛港', 24.5, 121)], '淡水紅毛城'), ['淡水紅毛城@25.1755', '紅毛港@24.5']); assert.deepEqual(list([on('紅毛城', 25.176, 121.433)], '淡水紅毛城'), ['紅毛城@25.176']);
  });
  test('前面多寫了地區、後面多寫了步道、遊憩區的，也是它；步道幾點開不拿旁邊那個地方的來說', () => {
    const n = (x: string) => sights(x, HL, ['花蓮'], 35_000).map(s => s.name); for (const x of ['太魯閣砂卡礑步道', '太魯閣國家公園 砂卡礑步道', '花蓮太魯閣砂卡礑步道']) assert.deepEqual(n(x), ['砂卡礑步道'], x); for (const x of ['燕子口步道', '太魯閣燕子口步道', '燕子口遊憩區']) assert.deepEqual(n(x), ['燕子口'], x);
    for (const x of ['布洛灣', '布洛灣遊憩區', '太魯閣布洛灣風景區']) assert.equal(sights(x, HL, ['花蓮'], 35_000)[0]?.hours, '09:00-17:00; Mo off', x); for (const x of ['布洛灣步道', '布洛灣吊橋', '燕子口咖啡館', '太魯閣步道', '大燕子口']) assert.deepEqual(n(x), [], x);
  });
  test('地圖有寫的先聽地圖；沒寫的照官方的，講得出是他們哪天更新的；裡面寫 24 小時的不信', () => {
    const at = (name: string) => sights(name, TN), osm = { from: 'osm' as const, on: now, ref: 'way/1' }; assert.deepEqual(withTour('某某觀光工廠', { ...osm, hours: 'Tu-Su 10:00-18:00' }, at('某某觀光工廠')), { ...osm, hours: 'Tu-Su 10:00-18:00' });
    assert.deepEqual(withTour('某某觀光工廠', { ...osm, wheel: 'yes' }, at('某某觀光工廠')), { wheel: 'yes', from: 'tour', on: now, upd: engine.addDays(now, -9), hours: '09:00-17:00; Mo off', ref: 'https://factory.tw' }); assert.equal(withTour('某某海洋館', undefined, at('某某海洋館'))?.some, true);
    assert.equal(withTour('老街廣場', undefined, at('老街廣場'))?.free, true); assert.equal(withTour('老文物館', undefined, at('老文物館')), undefined); assert.equal(withTour('沒有的', undefined, []), undefined);
  });
  test('附近寫著暫停開放的列得出來，近的在前面；只關一部分的、太遠的不列', () => { assert.deepEqual(held([HL]), ['砂卡礑步道', '燕子口']); assert.deepEqual(held([TN]), []); assert.deepEqual(held([]), []); });

  const base = (o: Partial<Trip>): Trip => ({ destination: '台南', startDate: engine.addDays(now, 30), days: [], ...o });
  /** 寫一天、對過，回行程現在的樣子 */
  async function write(trip: Trip, slots: object[], o: { dining?: object[] } = {}) {
    const { checker } = await import('../server/verify.ts'), { forget } = await import('../server/places.ts'); forget(); const turn = new Turn(trip), c = checker(turn); turn.apply({ set: 'day', n: 1, value: { slots, ...o } }); const r = await c.day(turn.trip!.days[0]); if (r.day) turn.apply({ set: 'day', n: 1, value: r.day }); await c.settled(5000); for (const op of [c.mark(), ...c.proven()]) if (op) turn.apply(op); return { c, turn, lost: r.lost, trip: turn.trip! };
  }
  test('地圖上沒有的，官方有就是真的有，位置照它的；沒寫幾點開的補上，只寫幾點的不說天天開', async () => {
    map = { 某某觀光工廠: { at: [22.99, 120.21] }, 赤崁樓: { at: [22.9975, 120.2025], hours: 'Mo-Su 08:30-21:30' } };
    const a = await write(base({ destination: '台北' }), [{ name: '象山步道', time: '09:00–11:00', lat: 25.05, lng: 121.55 }]); assert.deepEqual(a.lost, []); assert.deepEqual([a.trip.days[0].slots[0].lat, a.trip.days[0].slots[0].lng], [25.0272, 121.5707]);
    const b = await write(base({}), [{ name: '赤崁樓', time: '09:00–10:00', lat: 22.9975, lng: 120.2025 }, { name: '某某觀光工廠', time: '10:30–11:30', lat: 22.99, lng: 120.21 }, { name: '某某海洋館', time: '13:00–14:00', lat: 22.991, lng: 120.212, closedDays: '公休待確認' }, { name: '舊樂園', time: '15:00–16:00', lat: 22.995, lng: 120.22 }]), [x, y, z, w] = b.trip.days[0].slots;
    assert.deepEqual([x.openingHours, x.closedDays], ['08:30–21:30', '無休'], '地圖有寫，聽地圖的'); assert.deepEqual([y.openingHours, y.closedDays], ['09:00–17:00', '週一休']); assert.deepEqual([z.openingHours, z.closedDays], ['09:00–17:00', '公休日待確認']); assert.equal(w.openingHours, undefined, '三年沒更新的只拿來參考，不補');
    const say = Object.fromEntries(rows(b.trip).map(r => [r.name, r.state])); assert.deepEqual(say, { 赤崁樓: 'ok', 某某觀光工廠: 'ok', 某某海洋館: 'none', 舊樂園: 'differ' }); assert.equal(b.trip.proof!['某某觀光工廠'].upd, engine.addDays(now, -9));
    // 名字有好幾個地方都有：寫在萬華的不能搬去淡水。官方只有那裡有一個，可是名字多寫了地名的，也要跟同一天的別站搭才搬
    for (const broken of [false, true]) { down = broken; const d = await write(base({ destination: '台北' }), [{ name: '龍山寺', time: '09:00–10:00', lat: 25.0372, lng: 121.4999 }, { name: '紅毛城', time: '11:00–12:00', lat: 25.0421, lng: 121.508 }]); assert.deepEqual(d.trip.days[0].slots.map(s => s.lat), [25.0372, 25.0421]); } down = false;
    // 地圖斷線：官方的還在這台主機上
    down = true; const c = await write(base({}), [{ name: '某某觀光工廠', time: '10:30–11:30', lat: 22.99, lng: 120.21 }]); down = false; assert.equal(c.trip.days[0].slots[0].openingHours, '09:00–17:00'); assert.deepEqual(c.lost, []);
  });
  test('寫著暫停開放的記在行程上，只提醒、不算衝突；後來開了就拿掉。公告寫了哪天到哪天、那天又在裡面的才算沒開', async () => {
    map = { 七星潭: { at: [24.0258, 121.6323] }, 砂卡礑步道: { at: [24.1612, 121.6126] }, 公告博物館: { at: [22.985, 120.205] } };
    const a = await write(base({ destination: '花蓮' }), [{ name: '七星潭', time: '09:00–10:00', lat: 24.0258, lng: 121.6323 }, { name: '砂卡礑步道', time: '13:00–15:00', lat: 24.1612, lng: 121.6126 }]); assert.deepEqual(a.trip.proof!['砂卡礑步道'].hold, [engine.addDays(now, -120), '暫停開放']); assert.equal(a.trip.proof!['七星潭']?.hold, undefined);
    const c = a.turn.review; assert.deepEqual(c.errors.filter(e => !e.startsWith('缺 ')), []); assert.ok(c.warnings.some(w => /「砂卡礑步道」 觀光署的資料寫「暫停開放」/.test(w) && /換一個點$/.test(w))); assert.ok(!c.warnings.map(plain).some(w => /換一個點|days\[/.test(w)));
    // 以前排好的，這輪沒動到也要講；資料後來改了就不留
    const { checker } = await import('../server/verify.ts'), later = structuredClone(a.trip); later.proof!['七星潭'] = { ...later.proof!['七星潭'], hold: [engine.addDays(now, -90), '暫停開放'] }; delete later.proof!['砂卡礑步道'].hold; assert.deepEqual(checker(new Turn(later)).proven(), [], '只是問一句，行程沒動就不寫'); const turn = new Turn(later); turn.apply({ set: 'title', value: '花蓮一日' }); for (const op of checker(turn).proven()) turn.apply(op); assert.equal(turn.trip!.proof!['七星潭']?.hold, undefined); assert.equal(turn.trip!.proof!['砂卡礑步道'].hold?.[1], '暫停開放');
    assert.deepEqual(new Turn(turn.trip!).trip!.proof, turn.trip!.proof); const same = new Turn(turn.trip!); same.apply({ set: 'title', value: '花蓮' }); assert.equal(checker(same).proven().length, 0, '沒有新的就不要一直寫');
    const b = await write(base({}), [{ name: '公告博物館', time: '10:00–11:00', lat: 22.985, lng: 120.205 }]), shut = b.trip.proof!['公告博物館'].shut!; assert.equal(shut[2], TOUR_PAGE); assert.match(check(b.trip).errors.join(), /觀光署的資料寫「.* 到 .*暫停開放」。換一個點/); assert.equal((await write(base({ startDate: engine.addDays(now, 200) }), [{ name: '公告博物館', time: '10:00–11:00', lat: 22.985, lng: 120.205 }])).trip.proof!['公告博物館'].shut, undefined, '那時候已經重新開了');
  });
  test('模型先看得到那一帶哪幾個可能沒開；自己查地點、「加一站」也看得到官方的', async () => {
    const { checker } = await import('../server/verify.ts'), { makeTools } = await import('../server/tools.ts'), { forget, locate } = await import('../server/places.ts'); forget(); map = { 七星潭: { at: [24.0258, 121.6323] } };
    assert.deepEqual(checker(new Turn(base({ destination: '花蓮' }))).shutNow(), ['砂卡礑步道', '燕子口']); assert.deepEqual(checker(new Turn(null)).shutNow('想去花蓮玩三天'), ['砂卡礑步道', '燕子口']); assert.deepEqual(checker(new Turn(base({ destination: '東京' }))).shutNow(), []);
    const turn = new Turn(base({ destination: '花蓮' })), tools = makeTools(turn, { op: () => {}, source: () => {} }) as any, out = await tools.search_places.execute({ queries: ['花蓮 砂卡礑步道', '花蓮 七星潭', '花蓮 大池公園', '花蓮 編出來的地方'] }, {}); assert.deepEqual([out['花蓮 砂卡礑步道'][0].lat, out['花蓮 砂卡礑步道'][0].NOTE], [24.1612, '觀光署的資料寫「暫停開放」，他沒點名就別排']); assert.equal(out['花蓮 大池公園'][0].NOTE, '觀光署的資料寫「戲水區整修中」', '只關一部分的照樣可以排'); assert.equal(out['花蓮 七星潭'][0].proof, undefined); assert.match(out['花蓮 編出來的地方'], /^查不到/);
    const add = joined(await locate('某某觀光工廠 台南').catch(() => []), sightAt('某某觀光工廠 台南'), now); assert.deepEqual([add.length, add[0].name, add[0].openingHours, add[0].closedDays, add[0].proof?.from], [1, '某某觀光工廠', '09:00–17:00', '週一休', 'tour']);
  });
  test('兩種寫法都會先跟 AI 說那一帶哪幾個可能沒開；它還是排了，就跟它說怎麼寫的，改不改由它看是不是點名的', async () => {
    const { runAgent } = await import('../server/agent.ts'), { getModel } = await import('../server/model.ts'), { forget } = await import('../server/places.ts'), start = engine.addDays(now, 30), meta = { title: '花蓮一天', destination: '花蓮', startDate: start, dayCount: 1 }, day = { theme: '海邊和峽谷', slots: [{ name: '七星潭', time: '09:00–10:00', lat: 24.0258, lng: 121.6323, period: 'morning' }, { name: '砂卡礑步道', time: '13:00–15:00', lat: 24.1612, lng: 121.6126, period: 'afternoon' }] }; map = { 七星潭: { at: [24.0258, 121.6323] }, 砂卡礑步道: { at: [24.1612, 121.6126] } };
    for (const mode of ['tools', 'text'] as const) {
      forget(); llm.seen.length = 0; llm.script = mode === 'text' ? [{ text: `<trip-ops>\n${[...Object.entries({ title: meta.title, destination: meta.destination, startDate: start }).map(([set, value]) => ({ set, value })), { set: 'day', n: 1, value: day }].map(o => JSON.stringify(o)).join('\n')}\n</trip-ops>\n排好了。` }] : [{ calls: [{ name: 'set_trip', args: meta }] }, { calls: [{ name: 'set_day', args: { n: 1, day } }] }, { text: '排好了。' }]; let trip: Trip | null = null;
      for await (const c of runAgent({ model: getModel('mock-qwen'), messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: `${+start.slice(5, 7)}/${+start.slice(8)} 去花蓮一天，直接排` }] }] as never, trip: null, mode }) as unknown as AsyncIterable<any>) if (c.type === 'data-op') trip = applyOp(trip, c.data)?.trip ?? trip;
      assert.match(JSON.stringify(llm.seen[0].messages), /【可能沒開】觀光署的資料寫著暫停開放，有的其實已經重新開放：砂卡礑步道、燕子口。你自己挑的不要排這幾個/, mode); assert.equal(trip!.proof?.砂卡礑步道?.hold?.[1], '暫停開放', mode); assert.equal(rows(trip).find(r => r.name === '砂卡礑步道')!.state, 'hold');
    }
  });
  test('以前排好的，他只說第 1 天晚一小時：別天那兩站沒開，不多問模型、也不叫它順手換掉。只是問一句，行程一個字都不寫', async () => {
    const { runAgent } = await import('../server/agent.ts'), { getModel } = await import('../server/model.ts'), { forget } = await import('../server/places.ts'), S = (name: string, time: string, lat: number, lng: number, more: object = {}) => ({ name, time, lat, lng, period: 'morning', openingHours: '全天開放', ...more }), day = (time: string) => ({ theme: '海邊', slots: [S('七星潭', time, 24.0258, 121.6323)] });
    const was = tidy(base({ title: '花蓮兩天', destination: '花蓮', researchedAt: '2026-12-01', days: [day('09:00–10:00'), { theme: '市區', slots: [S('公告博物館', '10:00–11:00', 22.985, 120.205, { openingHours: '09:00–17:00', closedDays: '無休' }), S('砂卡礑步道', '14:00–15:30', 24.1612, 121.6126)] }] as never })); map = { 七星潭: { at: [24.0258, 121.6323] }, 砂卡礑步道: { at: [24.1612, 121.6126] }, 公告博物館: { at: [22.985, 120.205] } };
    const run = async (say: string, mode: 'tools' | 'text', script: typeof llm.script) => { forget(); llm.seen.length = 0; llm.script = script; const ops: any[] = [], status: string[] = []; let trip: Trip | null = was; for await (const c of runAgent({ model: getModel('mock-qwen'), messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: say }] }] as never, trip: was, mode }) as unknown as AsyncIterable<any>) { if (c.type === 'data-op') { ops.push(c.data); trip = applyOp(trip, c.data)?.trip ?? trip; } if (c.type === 'data-status') status.push(JSON.stringify(c.data)); } return { ops, trip: trip!, calls: llm.seen.length, status: status.join() }; };
    for (const mode of ['tools', 'text'] as const) {
      const ask = await run('七星潭幾點日出？', mode, [{ text: '大概六點半。' }]); assert.deepEqual([ask.ops, ask.calls], [[], 1], mode);
      const a = await run('第 1 天晚一小時出發', mode, mode === 'text' ? [{ text: '改成 10 點。\n<trip-ops>\n' + JSON.stringify({ set: 'day', n: 1, value: day('10:00–11:00') }) + '\n</trip-ops>' }] : [{ calls: [{ name: 'set_day', args: { n: 1, day: day('10:00–11:00') } }] }, { text: '改成 10 點。' }]);
      assert.equal(a.calls, mode === 'text' ? 1 : 2, mode); assert.doesNotMatch(a.status, /衝突/); assert.equal(a.trip.days[0].slots[0].time, '10:00–11:00'); assert.deepEqual(todo(a.trip, now).hold.map(r => r.name), ['砂卡礑步道'], '他看得到'); assert.deepEqual(todo(a.trip, now).shut.map(r => r.name), ['公告博物館']);
      if (mode === 'tools') { const told = JSON.stringify((llm.seen[1].messages as unknown[]).at(-1)); assert.match(told, /砂卡礑步道」 觀光署的資料寫「暫停開放」[^；]*；本來就排在這裡，他沒說要改就不要動/); assert.doesNotMatch(told, /你這次才排進去的|ERROR/); }
    }
  });
  test('打開行程就對一次：步道沒有幾點開，也看得到暫停開放；只回現在還寫著的，行程不動', async () => {
    const { config } = await import('../server/config.ts'), { createApp } = await import('../server/app.ts'), app = await createApp(), ask = async (body: unknown) => { const r = await app.fetch(new Request('http://x/api/tour', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://x' }, body: typeof body === 'string' ? body : JSON.stringify(body) })); return { status: r.status, json: await r.json() as { proof?: Proofs } }; };
    const slots = [{ name: '砂卡礑步道', lat: 24.1612, lng: 121.6126 }, { name: '七星潭', lat: 24.0258, lng: 121.6323 }, { name: '部分步道', lat: 24.0, lng: 121.6 }], t = base({ destination: '花蓮', days: [{ slots }, { slots: [{ name: '公告博物館', lat: 22.985, lng: 120.205 }, { name: '清水寺', lat: 34.9948, lng: 135.785 }] }] as never }), { status, json } = await ask(t); assert.equal(status, 200); assert.deepEqual(json.proof!['砂卡礑步道'], { hold: [engine.addDays(now, -120), '暫停開放'] }); assert.ok(!['七星潭', '清水寺'].some(n => n in json.proof!)); assert.equal(json.proof!['公告博物館'].shut![2], TOUR_PAGE);
    // 沒寫位置的，用那天其他站的；日子換到重新開放以後，公告就不算了
    assert.ok((await ask(base({ destination: '花蓮', days: [{ slots: [slots[1], { name: '砂卡礑步道' }] }] as never }))).json.proof!['砂卡礑步道']); assert.equal((await ask({ ...t, startDate: engine.addDays(now, 200) })).json.proof!['公告博物館'], undefined);
    // 疊上去看：步道列得出來、不算待確認，也不拿去查幾點開；原本那份一個字都沒動
    const was = applyOp(t, { set: 'proof', value: { 砂卡礑步道: { from: 'osm', on: now, free: true }, 七星潭: { hold: [engine.addDays(now, -200), '暫停開放'] } } })!.trip!, copy = structuredClone(was), names = was.days.flatMap(d => d.slots.map(s => s.name!)), diff = news(was.proof, json.proof!, names), seen = { ...was, proof: mergeProof(was.proof, diff) }; assert.deepEqual(was, copy);
    assert.equal(diff['七星潭'].hold, null, '後來不寫了'); assert.deepEqual(todo(seen, now).hold.map(r => r.name), ['砂卡礑步道']); assert.ok(!asks(seen, now).some(a => a.name === '砂卡礑步道')); assert.deepEqual(todo(was, now).hold.map(r => r.name), ['七星潭']); assert.equal(todo(seen, now).shut[0]?.name, '公告博物館'); assert.deepEqual(news(seen.proof, json.proof!, names), {}, '疊過就沒有差別');
    // 網頁上看到的閉館、沒對過的那幾個不動
    const web: Proofs = { 公告博物館: { shut: [now, engine.addDays(now, 90), 'https://a.tw/x', '整修'] }, 別的: { hold: [now, '暫停開放'] } }; assert.deepEqual(news(web, {}, ['公告博物館']), {}); assert.deepEqual(news(web, {}, ['別的']), { 別的: { hold: null } });
    for (const bad of ['', '[1]', '{"days":1}', { days: [] }]) assert.equal((await ask(bad)).status, 400, String(bad)); assert.equal((await ask({ days: [{ slots: [{ name: '__proto__' }, { name: 'constructor' }] }] })).status, 200);
    const conf = async () => (await (await app.fetch(new Request('http://x/api/config'))).json() as { gov?: boolean }).gov, had = config.tour; assert.equal(await conf(), undefined); Object.assign(config, { tour: 'http://tour.test/x.zip' }); assert.equal(await conf(), true); Object.assign(config, { tour: had });
  });
  test('按「去地圖上查」也帶回官方的；國外的不看', async () => {
    const { checker } = await import('../server/verify.ts'), { forget } = await import('../server/places.ts'); forget(); map = { 某某觀光工廠: { at: [22.99, 120.21] }, 清水寺: { at: [34.9948, 135.785] } };
    const got = await checker(new Turn(base({}))).lookup([{ name: '某某觀光工廠', at: { lat: 22.99, lng: 120.21 } }, { name: '砂卡礑步道', at: { lat: 24.1612, lng: 121.6126 } }, { name: '清水寺', at: { lat: 34.9948, lng: 135.785 } }]); assert.equal(got['某某觀光工廠'].from, 'tour'); assert.equal(got['砂卡礑步道'].hold?.[1], '暫停開放'); assert.equal(got['清水寺'].from, 'osm');
    const t = applyOp(base({ days: [{ slots: [{ name: '某某觀光工廠', period: 'morning' }] }] as never }), { set: 'proof', value: got })!.trip!; assert.equal(t.proof!['某某觀光工廠'].hold, undefined, '沒寫暫停的不留空的');
  });
});

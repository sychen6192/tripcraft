// 出發前的預報：看哪裡的、哪幾個小時會淋到、講成什麼；主機去拿、共用、超過就擋
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Trip } from '../shared/trip.ts';

const { cellOf, cells, dodge, outlooks, readCells, skyAll, skyLine, wetOf, within } = await import('../shared/sky.ts'), { addDays } = await import('../shared/trip.ts');
type Hours = Record<number, number>;
const TODAY = '2027-03-10', TAINAN = { lat: 22.99, lng: 120.2 }, CITY = cellOf(22.99, 120.2);
const stop = (time: string, name: string, at: object = TAINAN) => ({ time, name, ...at }), trip = (...days: object[][]): Trip => ({ title: '台南', startDate: '2027-03-12', days: days.map((slots, i) => ({ date: addDays('2027-03-12', i), slots })) }) as unknown as Trip;
const day = (date: string, rain: Hours = {}, more = {}) => ({ date, hi: 26, lo: 18, mm: 0, gust: 20, rain: Array.from({ length: 24 }, (_, h) => rain[h] ?? 10), ...more }), sky = (...days: object[]) => ({ at: 1, days }) as any;

test('看哪一格：同一個城市只查一格，隔壁縣市另外算；太遠的日子、過掉的不查', () => {
  const t = trip([stop('09:00–10:00', '赤崁樓'), stop('11:00–12:00', '林百貨', { lat: 22.992, lng: 120.204 }), stop('15:00–16:00', '阿里山', { lat: 23.51, lng: 120.8 })], [stop('09:00–10:00', '沒寫在哪', {})]);
  assert.deepEqual(cells(t, TODAY), [CITY, cellOf(23.51, 120.8)]); assert.equal(CITY, '23.00,120.20'); assert.equal(cellOf(-0.01, 0.01), '0.00,0.00');
  assert.deepEqual(cells(t, '2027-02-20'), [], '還有二十天'); assert.deepEqual(cells(t, '2027-02-25'), [CITY, cellOf(23.51, 120.8)], '第一天剛好第 15 天'); assert.deepEqual(cells(t, '2027-03-13'), [cellOf(23.51, 120.8)], '第一天過了，只剩第二天，跟著前一站'); assert.deepEqual(cells(t, '2027-03-14'), []); assert.deepEqual(cells(null, TODAY), []);
});
test('畫面送來的格子：只收格線上的，亂填的不收', () => {
  assert.deepEqual(readCells([CITY, CITY]), [CITY]); for (const x of [null, [], 'x', ['23.01,120.20'], ['91.00,120.20'], ['23.00,181.00'], ['23,120.2'], [1], Array(13).fill(CITY)]) assert.equal(readCells(x), null, JSON.stringify(x));
  for (const [a, b] of [[25.03, 121.56], [-33.87, 151.2], [64.1, -21.9], [0, 0], [-0.02, -179.99]]) assert.deepEqual(readCells([cellOf(a, b)]), [cellOf(a, b)], '自己算的自己要收');
});
test('只看他在外面的時候：半夜的雨不算，下的那幾個小時連起來，講那時候在哪幾站', () => {
  const t = trip([stop('09:00–11:00', '奇美博物館'), stop('13:00–15:00', '安平老街'), stop('15:30–17:00', '安平樹屋'), stop('18:00–20:00', '花園夜市')]), at = (rain: Hours) => outlooks(t, { [CITY]: sky(day('2027-03-12', rain)) }, TODAY)[0];
  const a = at({ 3: 90, 13: 60, 14: 70, 16: 55 }); assert.equal(skyLine(a), '18–26°C，13:00–17:00 降雨機率 70%', '中間停一個小時的算同一陣'); assert.deepEqual(a.under, ['安平老街', '安平樹屋']);
  assert.equal(dodge(a), '第 1 天 13:00–17:00 降雨機率 70%，排在戶外的換到不下雨的時段，或換成附近室內的。都在室內就不用改');
  const dry = at({ 3: 90 }); assert.equal(skyLine(dry), '18–26°C，降雨機率 10%', '三點的雨他在睡覺'); assert.equal(dodge(dry), ''); assert.deepEqual(dry.under, []);
  const all = at(Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, 80]))); assert.equal(skyLine(all), '18–26°C，整天降雨機率 80%'); assert.match(dodge(all), /^第 1 天整天降雨機率 80%，排在戶外的換成附近室內的/);
  const gap = at({ 12: 80 }); assert.deepEqual(gap.under, [], '中午在吃飯，兩邊都沒碰到'); assert.equal(dodge(gap), '', '沒有哪一站會淋到，就不用改');
});
test('夜市逛到半夜，看的是隔天的凌晨；風很大、還早的、零下的怎麼講；那邊沒給機率就不寫', () => {
  const t = trip([stop('18:00–20:00', '海邊'), stop('22:00–01:30', '大東夜市')]), have = (...d: object[]) => ({ [CITY]: sky(...d) });
  const late = outlooks(t, have(day('2027-03-12'), day('2027-03-13', { 0: 70, 1: 60 })), TODAY)[0]; assert.equal(skyLine(late), '18–26°C，00:00–02:00 降雨機率 70%'); assert.deepEqual(late.under, ['大東夜市']);
  assert.equal(skyLine(outlooks(t, have(day('2027-03-12', {}, { gust: 78.4, lo: -3, hi: 2 })), TODAY)[0]), '-3 到 2°C，降雨機率 10%，陣風時速 78 公里');
  const far = outlooks(t, have(day('2027-03-12', { 19: 90 })), '2027-03-02')[0]; assert.equal(skyLine(far), '18–26°C，降雨機率 90%，還會再變', '十天後的不講幾點'); assert.equal(dodge(far), ''); assert.deepEqual(far.under, []);
  assert.equal(skyLine(outlooks(t, have(day('2027-03-12', {}, { rain: [] })), TODAY)[0]), '18–26°C'); assert.deepEqual(outlooks(t, have(day('2027-03-11')), TODAY), [], '那邊沒有這一天'); assert.deepEqual(outlooks(t, {}, TODAY), []);
});
test('到了當天：已經過去的雨不再講，走完了只剩溫度', () => {
  const t = trip([stop('09:00–11:00', '安平老街'), stop('14:00–17:00', '四草')]), at = (hour: number) => outlooks(t, { [CITY]: sky(day('2027-03-12', { 9: 90, 10: 90, 15: 60 })) }, '2027-03-12', hour)[0];
  assert.equal(skyLine(at(8)), '18–26°C，09:00–11:00、15:00–16:00 降雨機率 90%'); const noon = at(12); assert.equal(skyLine(noon), '18–26°C，15:00–16:00 降雨機率 60%'); assert.deepEqual(noon.under, ['四草']); assert.equal(skyLine(at(20)), '18–26°C'); assert.equal(dodge(at(20)), '');
});
test('當天看的時候前半天過了，不說「整天」；時間過去、雨變短了，還是同一場，不再叫他避開', () => {
  const t = trip([stop('09:00–11:00', '億載金城'), stop('11:30–13:30', '安平樹屋'), stop('14:00–18:00', '四草綠色隧道')]), have = { [CITY]: sky(day('2027-03-12', Object.fromEntries([13, 14, 15, 16, 17].map(h => [h, 80])))) }, at = (hour: number) => outlooks(t, have, '2027-03-12', hour)[0];
  assert.deepEqual([0, 12, 14, 15].map(h => skyLine(at(h)).split('，')[1]), ['13:00–18:00 降雨機率 80%', '13:00–18:00 降雨機率 80%', '14:00–18:00 降雨機率 80%', '15:00–18:00 降雨機率 80%']); assert.ok(at(14).all === false && /14:00–18:00/.test(dodge(at(14))));
  const did = JSON.parse(JSON.stringify(at(0).wet)); assert.ok(within(at(0).wet, did) && within(at(15).wet, did)); assert.equal(within([[12, 18]], did), false, '多下了一個小時，要再講'); assert.equal(within([[13, 14], [20, 21]], did), false); for (const x of [null, undefined, 'x', {}, [null], [1]]) assert.equal(within([[13, 14]], x), false);
});
test('早上在平地、下午上山：冷的那邊也要講；雨看那個小時人在哪', () => {
  const hill = cellOf(23.51, 120.8), t = trip([stop('09:00–11:00', '嘉義公園', { lat: 23.48, lng: 120.47 }), stop('14:00–17:00', '阿里山', { lat: 23.51, lng: 120.8 })]);
  const o = outlooks(t, { [cellOf(23.48, 120.47)]: sky(day('2027-03-12', { 14: 90, 15: 90 })), [hill]: sky(day('2027-03-12', { 9: 90, 15: 60 }, { hi: 12, lo: 5 })) }, TODAY)[0]; assert.equal(skyLine(o), '5–26°C，15:00–16:00 降雨機率 60%'); assert.deepEqual(o.under, ['阿里山']);
});
test('整趟一句：哪幾天會下、都不下、雨天很多、後面的還早', () => {
  const t = trip(...Array.from({ length: 6 }, () => [stop('10:00–16:00', '安平')])), say = (today: string, wet: number[]) => skyAll(outlooks(t, { [CITY]: sky(...t.days.map((d, i) => day(d.date!, wet.includes(i) ? { 13: 70, 14: 70 } : {}))) }, today));
  assert.equal(say(TODAY, [1]), '3/12 到 3/17，18–26°C。3/13 13:00–15:00 降雨機率 70%。'); assert.equal(say(TODAY, []), '3/12 到 3/17，18–26°C。降雨機率最高 10%。'); assert.equal(say(TODAY, [0, 1, 2, 4]), '3/12 到 3/17，18–26°C。3/12、3/13、3/14、3/16 降雨機率超過一半。');
  assert.equal(say('2027-03-06', [0]), '3/12 到 3/17，18–26°C。3/12 13:00–15:00 降雨機率 70%。3/14 以後的還會再變。'); assert.equal(say('2027-03-03', [0]), '3/12 到 3/17，18–26°C。還早，還會再變。'); assert.equal(skyAll([]), '');
  assert.equal(wetOf(day('2027-03-12', { 2: 90, 13: 60, 14: 70, 20: 50 }) as any), '13:00–15:00、20:00–21:00 降雨機率 70%'); assert.equal(wetOf(day('2027-03-12') as any), '');
});
test('主機去拿：三個小時內只問一次，同時來問的也只問一次；壞掉就先休息，好了再拿；沒接天氣就不查', async () => {
  const { forecast, fresh } = await import('../server/weather.ts'), { config } = await import('../server/config.ts'), { openDB } = await import('../server/db.ts'), { createApp } = await import('../server/app.ts'), app = await createApp({ db: openDB(':memory:'), dir: ':memory:' }); let down = false; const seen: URL[] = [];
  const time = ['2027-03-12T13:00', '2027-03-12T14:00', '2027-03-13T00:00'], body = { daily: { time: ['2027-03-12', '2027-03-13'], temperature_2m_max: [25.6, null], temperature_2m_min: [17.5, 16], precipitation_sum: [3.1, 0], wind_gusts_10m_max: [70.2, 10] }, hourly: { time, precipitation_probability: [40, 80, 30] } }, real = globalThis.fetch;
  globalThis.fetch = (async (u: string) => { seen.push(new URL(u)); return down ? new Response('壞了', { status: 502 }) : Response.json(body); }) as typeof fetch;
  try {
    const t0 = Date.now(), c = '24.00,121.60', [a, b] = await Promise.all([forecast(c, t0), forecast(c, t0)]); assert.equal(a, b); assert.equal(seen.length, 1); assert.deepEqual(['latitude', 'longitude', 'forecast_days', 'timezone'].map(k => seen[0].searchParams.get(k)), ['24.00', '121.60', '16', 'auto']);
    assert.equal(a.days.length, 1, '那天沒給溫度就不算'); const [d] = a.days; assert.deepEqual([d.hi, d.lo, d.mm, d.gust, d.rain[12], d.rain[13], d.rain[14], d.rain[23]], [26, 18, 3.1, 70.2, 40, 80, null, 30], '寫 14:00 的，講的是一點到兩點；半夜那格是前一天的最後一個小時');
    await forecast(c, t0 + 2 * 3600_000); assert.equal(seen.length, 1); await forecast(c, t0 + 4 * 3600_000); assert.equal(seen.length, 2, '三個小時換一次');
    const post = async (at: unknown) => { const r = await app.fetch(new Request('http://app.test/api/sky', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://app.test' }, body: JSON.stringify({ at }) })); return { status: r.status, json: await r.json() as any }; }, conf = async () => ((await (await app.fetch(new Request('http://app.test/api/config'))).json()) as any).sky;
    assert.equal(await conf(), true); assert.equal((await post(['24.01,121.60'])).status, 400); const ok = await post([c, '25.00,121.50']); assert.deepEqual(Object.keys(ok.json.sky), [c, '25.00,121.50']);
    down = true; const n = seen.length, late = t0 + 10 * 3600_000; await assert.rejects(forecast('26.00,121.50', late)); await assert.rejects(forecast('26.05,121.50', late + 60_000), /剛才沒有回應/); assert.equal(seen.length, n + 1, '剛壞過，五分鐘內不再打'); assert.equal(fresh('26.00,121.50', late), false, '沒拿到的不能當成有');
    down = false; assert.equal((await forecast('26.00,121.50', late + 301_000)).days.length, 1); const was = config.weather; config.weather = undefined; assert.equal(await conf(), undefined); assert.deepEqual((await post([c])).json, { sky: {} }); config.weather = was;
  } finally { globalThis.fetch = real; }
});

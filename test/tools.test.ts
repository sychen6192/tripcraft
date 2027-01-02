import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

process.env.SEARXNG_URL = 'http://searx.test';
const { searchPlace } = await import('../server/places.ts');
const { getWeather } = await import('../server/weather.ts');
const { webSearch } = await import('../server/search.ts');
const reply = (body: unknown, status = 200) => { const seen: { url: URL; init?: RequestInit }[] = []; mock.method(globalThis, 'fetch', async (u: string, init?: RequestInit) => { seen.push({ url: new URL(u), init }); return new Response(JSON.stringify(body), { status }); }); return seen; };

test('查座標：字串轉數字、帶 User-Agent、同樣的查詢只問一次', async () => {
  const seen = reply([{ name: '赤崁樓', display_name: '赤崁樓, 中西區, 臺南市', lat: '22.9974712', lon: '120.2025123', type: 'attraction', extratags: { opening_hours: 'Apr-Sep Mo-Su 08:30-21:30; Oct-Mar Tu-Su 08:30-17:30' } }]);
  assert.deepEqual(await searchPlace('赤崁樓 台南'), [{ name: '赤崁樓', address: '赤崁樓, 中西區, 臺南市', lat: 22.99747, lng: 120.20251, type: 'attraction', openingHours: '10 月到 3 月 08:30–17:30；4 月到 9 月 08:30–21:30', closedDays: '10 月到 3 月 週一休' }]);
  const [may] = await searchPlace('赤崁樓 台南', undefined, '2027-05-03'); assert.deepEqual([may.openingHours, may.closedDays], ['08:30–21:30（4 月到 9 月）', '無休'], '講了哪天去，就只說那一季的');
  await searchPlace('赤崁樓 台南 '); await searchPlace('赤崁樓 台南 營業時間'); assert.equal(seen.length, 1, '多打的「營業時間」不能送去查地點'); assert.match((seen[0].init!.headers as any)['user-agent'], /tripcraft/);
});
test('天氣：近的用預報，遠的用去年同期', async () => {
  const daily = { time: ['2026-11-06', '2026-11-07'], temperature_2m_max: [27.4, 28.1], temperature_2m_min: [20.6, 21], precipitation_sum: [0, 3.2] }, hourly = { time: ['2026-11-07T14:00', '2026-11-07T15:00', '2026-11-07T16:00'], precipitation_probability: [20, 80, 60] };
  let seen = reply({ daily, hourly }); const a = await getWeather(23, 120, '2026-11-06', 2, '2026-11-01'); assert.equal(a.kind, '天氣預報'); assert.equal(seen[0].url.hostname, 'api.open-meteo.com'); assert.match(a.summary, /28°C.*21°C.*2 天裡 1 天有雨/); assert.deepEqual(a.daily, [{ date: '2026-11-06', high: 27, low: 21, rainMm: 0 }, { date: '2026-11-07', high: 28, low: 21, rainMm: 3.2, rain: '14:00–16:00 降雨機率 80%' }], '那邊寫 15:00 的，講的是兩點到三點');
  seen = reply({ daily: { ...daily, time: ['2026-03-07', '2026-03-08'] } }); const b = await getWeather(23, 120, '2027-03-06', 2, '2026-11-01'); assert.match(b.kind, /去年同期/); assert.equal(seen[0].url.searchParams.get('start_date'), '2026-03-07'); assert.equal(b.daily[0].date, '2027-03-06');
});
test('搜尋：SearXNG 沒開 JSON 時講清楚', async () => {
  reply({ results: [{ title: 'A', url: 'https://a.tw', content: '每週二 公休' }] }); assert.deepEqual(await webSearch('x'), [{ title: 'A', url: 'https://a.tw', snippet: '每週二 公休' }]);
  reply({}, 403); await assert.rejects(webSearch('x'), /search\.formats/);
});
test('搜尋：結果縮短、一輪有次數上限，32K 的 context 才夠用', async () => {
  const { makeTools } = await import('../server/tools.ts'), { Turn } = await import('../shared/trip.ts');
  const seen = reply({ results: Array(10).fill({ title: '長'.repeat(200), url: 'https://a.tw', content: '字'.repeat(2000) }) });
  const search = (makeTools(new Turn(null), { op() {}, source() {} }) as any).web_search, go = (query: string) => search.execute({ query }, {});
  assert.ok(JSON.stringify(await go('0')).length < 2500); for (let i = 1; i < 8; i++) await go(String(i));
  assert.match(await go('8'), /已經查了 8 次/); assert.equal(seen.length, 8, '超過就不再打出去');
});
test('查過的不再查；失敗的可以重試', async () => {
  const { makeTools } = await import('../server/tools.ts'), { Turn } = await import('../shared/trip.ts'), t = makeTools(new Turn(null), { op() {}, source() {} }) as any;
  let seen = reply({ results: [] }); await t.web_search.execute({ query: '花園夜市 公休' }, {}); assert.match(await t.web_search.execute({ query: '花園夜市  公休 ' }, {}), /剛才查過/); assert.equal(seen.length, 1);
  reply({}, 500); await assert.rejects(t.web_search.execute({ query: '林百貨' }, {})); seen = reply({ results: [] }); assert.deepEqual(await t.web_search.execute({ query: '林百貨' }, {}), []);
  reply([], 500); assert.match((await t.search_places.execute({ queries: ['林百貨 台南'] }, {}))['林百貨 台南'], /失敗/); seen = reply([{ name: '林百貨', display_name: '林百貨', lat: '22.99', lon: '120.2' }]);
  assert.equal((await t.search_places.execute({ queries: ['林百貨 台南'] }, {}))['林百貨 台南'][0].lat, 22.99); assert.match(await t.search_places.execute({ queries: ['林百貨 台南'] }, {}), /剛才查過/);
});
test('路線：那天搭了飛機，整串過不去，改問真的要走的那幾段；別天走同一段也還查得到', async () => {
  const { timed } = await import('../server/route.ts'), seen: number[] = [], stop = (name: string, lat: number, lng: number, mode?: string, duration?: string) => ({ name, lat, lng, ...(mode && { transport: { mode, duration } }) }), mk = (...slots: object[]) => ({ slots }) as any, took = (r: any) => r?.day.slots.flatMap((s: any) => (s.transport?.mode === '步行' ? [s.transport.duration] : []));
  // 隔著海的整串都回 NoRoute，過得去的一段走 16 分鐘
  mock.method(globalThis, 'fetch', async (u: string) => { const at = new URL(u).pathname.split('/').at(-1)!.split(';').map(p => +p.split(',')[0]); seen.push(at.length); return at.some((x, i) => i && Math.abs(x - at[i - 1]) > 3) ? new Response('{"code":"NoRoute"}', { status: 400 }) : new Response(JSON.stringify({ code: 'Ok', routes: [{ legs: at.slice(1).map(() => ({ duration: 960, distance: 1200 })) }] })); });
  const hall = stop('沖繩縣廳', 26.212, 127.681, '單軌電車', '12 分鐘'), city = [hall, stop('國際通', 26.216, 127.689, '步行', '3 分鐘'), stop('牧志市場', 26.215, 127.688, '步行', '2 分鐘'), stop('首里城', 26.217, 127.719, '單軌電車', '15 分鐘'), stop('玉陵', 26.218, 127.715, '步行', '5 分鐘')], fly = mk(stop('桃園機場', 25.077, 121.232), stop('那霸機場', 26.206, 127.652, '飛機', '1 小時 30 分'), ...city);
  const r = await timed(fly); assert.deepEqual(took(r), ['約 16 分鐘', '約 16 分鐘', '約 16 分鐘']); assert.match(r!.notes[0], /「沖繩縣廳」到「國際通」步行實際約 16 分鐘（不是 3 分鐘）/); assert.deepEqual(seen, [7, 3, 2], '先整天一次問，不行才一小串一小串問');
  await timed(fly); assert.equal(seen.length, 3, '過不去的那一串也記住，不再問'); assert.deepEqual(took(await timed(mk(hall, city[1]))), ['約 16 分鐘']);
});
test('路線：差太多的步行、開車時間換成查到的，走太遠會提醒；大眾運輸和不是從上一站出發的不動', async () => {
  const { timed, legs } = await import('../server/route.ts'), at = (name: string, lat: number, transport?: object) => ({ name, lat, lng: 120.2, ...(transport && { transport }) });
  const osrm = (...min: number[]) => reply({ code: 'Ok', routes: [{ legs: min.map(m => ({ duration: m * 60, distance: m * 80 })) }] });
  let seen = osrm(9, 52, 6, 3); const mk = (d: object[]) => ({ slots: d }) as any;
  const r = (await timed(mk([at('甲', 1), at('乙', 2, { mode: '步行', duration: '約 25 分鐘', fare: '免費' }), at('丙', 3, { mode: '走路' }), at('丁', 4, { mode: '捷運', duration: '8 分鐘' }), at('戊', 5, { from: '飯店', mode: '步行', duration: '30 分鐘' })])))!;
  assert.deepEqual(r.day.slots.map((s: any) => s.transport?.duration), [undefined, '約 9 分鐘', '約 50 分鐘', '8 分鐘', '30 分鐘']); assert.equal(r.day.slots[1].transport.fare, '免費', '票價留著'); assert.match(r.notes.join(), /不是 25 分鐘/); assert.match(r.notes.join(), /要走 50 分鐘，太遠/);
  assert.equal(seen.length, 1, '沒有開車的就不用查開車'); assert.match(seen[0].url.pathname, /routed-foot\/route\/v1\/driving\/120\.20000,1\.00000;/);
  seen = osrm(8); assert.equal(await timed(mk([at('子', 6), at('丑', 7, { mode: '計程車', duration: '約 10 分鐘' })])), null, '差不多就不動'); assert.match(seen[0].url.pathname, /routed-car/); assert.equal(await timed(mk([at('甲', 1)])), null);
  seen = reply({ code: 'NoRoute' }, 400); assert.deepEqual(await legs([{ lat: 8, lng: 1 }, { lat: 9, lng: 1 }], 'foot'), [null]); await legs([{ lat: 8, lng: 1 }, { lat: 9, lng: 1 }], 'foot'); assert.equal(seen.length, 1, '過不去也記住');
  // 連不上就先休息，不要每寫一天都乾等
  mock.method(console, 'warn', () => {}); let n = 0; mock.method(globalThis, 'fetch', async () => { n++; throw new Error('fetch failed'); }); assert.deepEqual(await legs([{ lat: 18, lng: 1 }, { lat: 19, lng: 1 }], 'car'), [null]); await legs([{ lat: 28, lng: 1 }, { lat: 29, lng: 1 }], 'car'); assert.equal(n, 1);
});

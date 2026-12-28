import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

process.env.SEARXNG_URL = 'http://searx.test';
const { searchPlace } = await import('../server/places.ts');
const { getWeather } = await import('../server/weather.ts');
const { webSearch } = await import('../server/search.ts');
const reply = (body: unknown, status = 200) => { const seen: { url: URL; init?: RequestInit }[] = []; mock.method(globalThis, 'fetch', async (u: string, init?: RequestInit) => { seen.push({ url: new URL(u), init }); return new Response(JSON.stringify(body), { status }); }); return seen; };

test('查座標：字串轉數字、帶 User-Agent、同樣的查詢只問一次', async () => {
  const seen = reply([{ name: '赤崁樓', display_name: '赤崁樓, 中西區, 臺南市', lat: '22.9974712', lon: '120.2025123', type: 'attraction', extratags: { opening_hours: '08:30-21:30' } }]);
  assert.deepEqual(await searchPlace('赤崁樓 台南'), [{ name: '赤崁樓', address: '赤崁樓, 中西區, 臺南市', lat: 22.99747, lng: 120.20251, type: 'attraction', openingHours: '08:30-21:30' }]);
  await searchPlace('赤崁樓 台南 '); await searchPlace('赤崁樓 台南 營業時間'); assert.equal(seen.length, 1, '多打的「營業時間」不能送去查地點'); assert.match((seen[0].init!.headers as any)['user-agent'], /tripcraft/);
});
test('天氣：近的用預報，遠的用去年同期', async () => {
  const daily = { temperature_2m_max: [27.4, 28.1], temperature_2m_min: [20.6, 21], precipitation_sum: [0, 3.2] };
  let seen = reply({ daily }); const a = await getWeather(23, 120, '2026-11-06', 2, '2026-11-01'); assert.equal(a.kind, '天氣預報'); assert.equal(seen[0].url.hostname, 'api.open-meteo.com'); assert.match(a.summary, /28°C.*21°C.*1 天有雨/);
  seen = reply({ daily }); const b = await getWeather(23, 120, '2027-03-06', 2, '2026-11-01'); assert.match(b.kind, /去年同期/); assert.equal(seen[0].url.searchParams.get('start_date'), '2026-03-07'); assert.equal(b.daily[0].date, '2027-03-06');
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

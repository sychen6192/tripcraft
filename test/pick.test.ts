import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { swapOf } from '../shared/chat.ts';
import { met } from '../shared/met.ts';
import { applyOp, check, Turn, type Trip } from '../shared/trip.ts';
import { mockLLM, type Mock } from './mock-llm.ts';
import { OSAKA, shopSite, TAINAN } from './shop-site.ts';

// 從真的店家清單挑：清單是假的資料站（見 shop-site.ts），地圖只認得三個地方
let llm: Mock, site: Awaited<ReturnType<typeof shopSite>>, dir = '', map: string[] = [], /** 在背景查幾點開的，框很小 */ hours: string[] = []; const real = globalThis.fetch, MAP: Record<string, [number, number]> = { 台南: [22.9975, 120.2025], 赤崁樓: [22.9975, 120.2025], 安平古堡: [23.0016, 120.1608] };
/** 連鎖店：清單上台南有七家，每一家開的時間不一樣 */
const CHAIN = [[22.99289, 120.19885, 'Mo-Su 10:00-21:00'], [22.99471, 120.20949, '24/7'], [22.98681, 120.1978, 'Mo-Su 10:00-21:00']].map(([lat, lon, opening_hours], i) => ({ name: '麥當勞', display_name: '麥當勞', lat: String(lat), lon: String(lon), category: 'amenity', type: 'fast_food', osm_type: 'way', osm_id: 100 + i, extratags: { opening_hours } }));
const at = (name: string, lat = TAINAN.lat, lng = TAINAN.lng) => ({ name, lat, lng }), base = (trip: Partial<Trip> = {}): Trip => ({ destination: '台南', startDate: '2027-03-12', days: [], ...trip });
test.before(async () => {
  llm = await mockLLM([], { fallback: body => { const q = JSON.stringify(body.messages.at(-1)); return { text: /在地圖上登記的名字/.test(q) ? '1. 不知道\n2. 不知道' : /這趟行程裡有幾家/.test(q) ? '1. 留著\n2. 六千牛肉湯' : '好。' }; } }); site = await shopSite(); dir = mkdtempSync(join(tmpdir(), 'pick-')); Object.assign(process.env, { LLM_BASE_URL: llm.url, LLM_MODELS: 'mock', LLM_POLISH: 'off', OSRM_URL: 'off', WEATHER_URL: 'off', NOMINATIM_URL: 'http://map.test' }); mock.method(console, 'log', () => {});
  mock.method(globalThis, 'fetch', async (u: string | URL | Request, init?: RequestInit) => { const url = new URL(u instanceof Request ? u.url : u); if (url.hostname === '127.0.0.1') return real(u, init); const q = url.searchParams.get('q')!, [x0, , x1] = url.searchParams.get('viewbox')?.split(',').map(Number) ?? [0, 0, 9]; (x1 - x0 < 0.3 ? hours : map).push(q); if (q.endsWith('麥當勞')) return Response.json(CHAIN); return Response.json(Object.entries(MAP).filter(([k]) => q.endsWith(k)).map(([name, [lat, lon]]) => ({ name, display_name: name, lat: String(lat), lon: String(lon), type: 'attraction' }))); });
  (await import('../server/shops.ts')).openShops(site.url, dir);
});
test.beforeEach(() => { map = []; hours = []; });
test.after(async () => { await (await import('../server/shops.ts')).closeShops(); llm.close(); site.close(); rmSync(dir, { recursive: true, force: true }); });
const atlas = async (trip: Trip | null, heard = '') => { const turn = new Turn(trip); turn.heard = heard; return { turn, c: (await import('../server/verify.ts')).checker(turn) }; };
const FAKE = { theme: '老城', slots: [at('赤崁樓'), at('阿堂鹹粥', 22.97, 120.22), at('赤崁老宅冰室', 22.9973, 120.2021)], dining: [{ meal: '午餐', place: '老城阿嬤的牛肉湯', time: '12:00', note: '開了五十年，人很多', dishes: [{ name: '牛肉湯', price: '180 元' }] }, { meal: '晚餐', place: '福泰飯桌' }] };

test('真的小店不再說查不到，也不用去地圖排隊；編的才說。位置寫錯的換成清單上的', async () => {
  const { turn, c } = await atlas(base()); turn.apply({ set: 'day', n: 1, value: FAKE }); const r = await c.day(turn.trip!.days[0]); assert.deepEqual(r.lost, ['赤崁老宅冰室', '老城阿嬤的牛肉湯']); assert.ok(!map.some(q => /阿堂|福泰/.test(q)), map.join()); await c.settled(2000); assert.deepEqual(hours, ['阿堂鹹粥', '福泰飯桌'], '真的有的，在背景查它幾點開；查不到的不用');
  const moved = r.day!.slots[1]; assert.ok(Math.abs(moved.lat! - 22.9939) < 0.01, `${moved.lat}`);
  // 換成什麼：附近真的有的，寫著賣什麼、多遠；賣一樣東西的在前面
  const say = await c.instead('老城阿嬤的牛肉湯', turn.trip!.days[0]); assert.match(say, /^(?:名字像的有.+；)?附近真的有的：\S*牛肉湯（/); assert.match(say, /公尺）/);
});
test('查不到的請模型從附近真的有的換一家：只寫查得到的事，提到它的地方一起換；說「留著」就留著，亂答的不算', async () => {
  const { turn, c } = await atlas(base()); turn.apply({ set: 'day', n: 1, value: FAKE }); turn.apply({ set: 'reminders', value: [{ item: '訂老城阿嬤的牛肉湯', leadDays: 3 }] }); await c.day(turn.trip!.days[0]); let prompt = '';
  const { pairs, ops } = await c.swap(async p => { prompt = p; return '1. 這家店不存在\n2. 六千牛肉湯（湯品）\n3. 沒有第三題'; }); assert.match(prompt, /1\. 赤崁老宅冰室（第 1 天）：.+\n2\. 老城阿嬤的牛肉湯（第 1 天午餐）：.*六千牛肉湯/); assert.doesNotMatch(prompt, /阿堂鹹粥（|福泰飯桌（/, '行程裡已經有的不列');
  assert.deepEqual(pairs, [['老城阿嬤的牛肉湯', '六千牛肉湯']]); for (const o of ops) turn.apply(o); const meal = turn.trip!.days[0].dining[0]; assert.equal(meal.place, '六千牛肉湯'); assert.equal(meal.time, '12:00'); assert.equal(meal.dishes, undefined, '招牌菜和價錢是講原本那家的'); assert.doesNotMatch(meal.note, /五十年/); assert.equal(turn.trip!.reminders[0].item, '訂六千牛肉湯');
  assert.deepEqual(c.lost(), ['赤崁老宅冰室']); assert.deepEqual(turn.trip!.days[0].slots.map(s => s.name), ['赤崁樓', '阿堂鹹粥', '赤崁老宅冰室']);
  assert.deepEqual(await c.swap(async () => '1. 留著'), { pairs: [], ops: [] }); assert.deepEqual(await c.swap(async () => { throw new Error('斷線'); }), { pairs: [], ops: [] });
});
test('他吃素：換的、列的都只有素食', async () => {
  const { turn, c } = await atlas(base({ brief: { care: ['吃素'] } })); turn.apply({ set: 'day', n: 1, value: FAKE }); await c.day(turn.trip!.days[0]); let prompt = ''; await c.swap(async p => { prompt = p; return ''; }); const line = prompt.split('\n').find(l => l.includes('老城阿嬤的牛肉湯'))!; assert.match(line, /（素食/); assert.ok(line.split('）：')[1].split('、').every(x => x.includes('素食')), line); assert.match(prompt, /他要注意：吃素/);
  const dawn = await atlas(base({ brief: { care: ['吃早素'] } })); dawn.turn.apply({ set: 'day', n: 1, value: FAKE }); await dawn.c.day(dawn.turn.trip!.days[0]); await dawn.c.swap(async p => { prompt = p; return ''; }); assert.match(prompt.split('\n').find(l => l.includes('老城阿嬤的牛肉湯'))!, /（(?!素食)/, '只有早餐吃素的，午餐不用只挑素的');
  // 清單上分得出來是素食的那幾家，寫不寫菜色都知道有素的；地圖沒登記它，就不說查過幾點開
  const shop = /、?([^、\n]+?)（素食/.exec(line.split('）：')[1])![1], b = await atlas(base({ brief: { care: ['吃素'] } })); b.turn.apply({ set: 'day', n: 1, value: { slots: [at('赤崁樓')], dining: [{ meal: '午餐', place: shop }, { meal: '晚餐', place: '福泰飯桌' }] } }); assert.equal(met(b.turn.trip).terms[0].good, ''); await b.c.day(b.turn.trip!.days[0]); await b.c.settled(2000); for (const o of b.c.proven()) b.turn.apply(o);
  assert.equal(b.turn.trip!.proof![shop].veg, 'only'); assert.equal(b.turn.trip!.proof![shop].hours, undefined); assert.equal(b.turn.trip!.proof!.福泰飯桌.veg, undefined); assert.deepEqual(b.c.proven(), [], '記過的不再送'); assert.equal(met(b.turn.trip).terms[0].good, '2 餐裡有 1 餐寫得出素的');
});
test('大阪的民宿查不到，不會換成台南的；寫了是哪個城市、提到哪一站就看那裡，說不準的不換', async () => {
  const both = [{ slots: [at('赤崁樓'), at('神農街', 22.9985), at('林百貨', 22.9917, 120.2024)] }, { slots: [at('道頓堀', OSAKA.lat, OSAKA.lng), at('心齋橋', OSAKA.lat + 0.001, OSAKA.lng)] }], go = async (area: string, reason: string, trip: Partial<Trip> = { destination: '台南、大阪', days: both }) => {
    const { turn, c } = await atlas(base(trip)); turn.apply({ set: 'hotelAreas', value: [{ area, reason, options: [{ tier: '平價', name: '月光海景文旅' }] }] }); assert.deepEqual(await c.hotels(), ['月光海景文旅']); let list = ''; await c.swap(async p => { list = p.split('\n').at(-1)!; return ''; }); return [list, await c.instead('月光海景文旅')];
  };
  for (const [area, why] of [['大阪難波', '離道頓堀近'], ['難波', '走得到道頓堀'], ['市中心', '交通方便']]) assert.deepEqual(await go(area, why), ['', ''], area);
  for (const [area, why] of [['台南車站', '搭車方便'], ['中西區', '離赤崁樓近']]) { const [list, say] = await go(area, why); assert.match(list, /月光海景文旅（推薦的住宿）：.*大飯店（飯店/, area); assert.match(say, /附近真的有的：.*大飯店（飯店/, area); } assert.match((await go('中西區', '走得到', { days: both.slice(0, 1) }))[0], /大飯店/, '只去一個地方，就是那幾站附近');
});
test('問正式名稱的時候，模型把編的店翻成附近真的一家，不能因為這樣就說有；國外的名字本來就不一樣，反過來問得出原本的名字才算', async () => {
  const go = async (city: string, p: { lat: number; lng: number }, name: string, official: string, back = '') => { const { turn, c } = await atlas(base({ destination: city })); turn.apply({ set: 'day', n: 1, value: { slots: [{ name: '赤崁樓', lat: p.lat, lng: p.lng }], dining: [{ meal: '午餐', place: name }] } }); await c.day(turn.trip!.days[0]); assert.ok(c.lost().includes(name)); const asks: string[] = []; await c.again(async q => { asks.push(q); return q.startsWith('下面是幾家店') ? `1. ${back}` : `${/(\d+)\. /.exec(q.split('\n').find(l => l.includes(name) && /^\d/.test(l))!)![1]}. ${official}`; }); c.close(); return [!c.lost().includes(name), asks.length]; };
  assert.deepEqual(await go('大阪', OSAKA, '月光海景小館', '美津の', '美津野大阪燒'), [false, 2], '反過來問，講出來的是別的名字'); assert.deepEqual(await go('大阪', OSAKA, '水野燒', '美津の', '水野燒'), [true, 2]); assert.deepEqual(await go('大阪', OSAKA, '美津野大阪燒', '美津の'), [true, 1], '看得出是同一家，不用再問');
  assert.deepEqual(await go('台南', TAINAN, '阿婆牛肉湯店', '六千牛肉湯'), [false, 1], '只有「牛肉湯」一樣，不是同一家'); assert.deepEqual(await go('台南', TAINAN, '月光海景小館', '福泰飯桌'), [false, 1]);
});
test('連鎖店只寫了店名，不知道是哪一家，最近那家幾點開不能拿來用；寫了位置就看那一家', async () => {
  const meal = async (hours: string) => { const { turn, c } = await atlas(base()); turn.apply({ set: 'day', n: 1, value: { slots: [at('赤崁樓', 22.9917, 120.2024)], dining: [{ meal: '宵夜', place: '麥當勞', time: '22:30–23:30', hours }] } }); const r = await c.day(turn.trip!.days[0]); assert.deepEqual(r.lost, []); await c.settled(2000); for (const o of c.proven()) turn.apply(o); return [turn.trip!.proof!.麥當勞.hours, turn.trip!.days[0].dining[0].hours, check(turn.trip).errors.filter(e => e.includes('麥當勞')).length]; };
  assert.deepEqual(await meal('24 小時營業'), [undefined, '24 小時營業', 0]); assert.deepEqual(await meal('待確認'), [undefined, '待確認', 0]);
  const { c } = await atlas(base({ days: [{ slots: [at('赤崁樓')] }] })), got = await c.lookup([{ name: '麥當勞', at: { lat: 22.9917, lng: 120.2024 }, meal: true }]); assert.equal(got.麥當勞.hours, undefined, '自己按「去查」也一樣');
  const b = await atlas(base()); b.turn.apply({ set: 'day', n: 1, value: { slots: [{ ...at('麥當勞', 22.9948, 120.2094), openingHours: '待確認' }] } }); await b.c.day(b.turn.trip!.days[0]); await b.c.settled(2000); for (const o of b.c.proven()) b.turn.apply(o); assert.equal(b.turn.trip!.proof!.麥當勞.ref, 'way/101');
});
test('列店之前看他講的是什麼：「天氣因素」「日式元素」不是要吃素；「第三天」「最後一天」「3/14」都聽得懂；去兩個城市又沒說哪天，就不列', async () => {
  for (const s of ['考慮天氣因素幫我排', '想找有日式元素的老屋', '想帶素描本去畫畫', '我們都不吃素']) assert.match(await (await atlas(null)).c.menu('台南兩天，' + s), /福泰飯桌/, s); for (const s of ['有一個人吃素', '想吃蔬食', '附近有沒有素食']) assert.doesNotMatch((await (await atlas(null)).c.menu('台南兩天，' + s)).split('\n')[0], /福泰飯桌/, s);
  const days = [{ slots: [at('赤崁樓'), at('林百貨', 22.9917)] }, { slots: [at('神農街', 22.9985)] }, { slots: [at('道頓堀', OSAKA.lat, OSAKA.lng)] }], { c } = await atlas(applyOp(base({ destination: '台南、大阪', days }), { set: 'title', value: '兩個城市' })!.trip), first = async (s: string) => (await c.menu(s)).split('\n')[0];
  for (const s of ['第三天晚餐換一家', '第 3 天晚餐換一家', '最後一天晚餐換一家', '3/14 的晚餐換一家', 'Day 3 晚餐換一家']) assert.match(await first(s), /^第 3 天附近的吃的：.*(?:鳥貴族|牛排)/, s); assert.match(await first('第一天晚餐換一家'), /^第 1 天附近的吃的：.*台灣小吃/); assert.equal(await first('晚餐換一家'), '');
});
test('文字模式查不了，先列給它：新的行程列市中心的，點名要吃的先列；改行程只列那一站、那一天附近的；沒講到店就不列', async () => {
  const { c } = await atlas(null), menu = await c.menu('台南三天兩夜，想吃牛肉湯'); assert.match(menu, /^牛肉湯：.*六千牛肉湯/); assert.match(menu, /\n吃的：.*福泰飯桌/); assert.match(menu, /\n咖啡甜點：/); assert.equal(await c.menu('你好'), ''); assert.equal((await atlas(null)).c.menu('幫我記帳 300') instanceof Promise, true);
  const trip = applyOp(base(), { set: 'day', n: 1, value: FAKE })!.trip, b = (await atlas(trip)).c; assert.equal(await b.menu('第 1 天晚一點出門'), ''); assert.match(await b.menu('把福泰飯桌換掉'), /^「福泰飯桌」附近的吃的：/); assert.doesNotMatch(await b.menu('把福泰飯桌換掉'), /福泰飯桌（/); assert.match(await b.menu('第 1 天午餐換素食'), /^第 1 天附近的吃的：(?:[^、\n]+（素食，[^、\n]+(?:、|$|\n))+/);
});
test('工具：附近真的有哪些店、查座標先看清單；查過的不再查', async () => {
  const { makeTools } = await import('../server/tools.ts'), { turn, c } = await atlas(base()), t = makeTools(turn, { op() {}, source() {} }, c) as any;
  const r = await t.nearby_shops.execute({ near: '赤崁樓', kind: '吃的', words: '牛肉湯' }, {}); assert.ok(r.shops.some((s: string) => s.startsWith('六千牛肉湯（'))); assert.ok(r.shops.every((s: string) => s.includes('牛肉湯'))); assert.match(r.NOTE, /不要編招牌菜/); assert.match(await t.nearby_shops.execute({ near: '赤崁樓', kind: '吃的', words: '牛肉湯' }, {}), /剛才查過/);
  assert.match((await t.nearby_shops.execute({ near: '不知道在哪的地方', kind: '吃的' }, {})).NOTE, /找不到「不知道在哪的地方」/); assert.match((await t.nearby_shops.execute({ near: '赤崁樓', kind: '吃的', words: '韓式烤肉' }, {})).NOTE, /換個字/);
  map = []; const p = await t.search_places.execute({ queries: ['台南 福泰飯桌', '台南 安平古堡'] }, {}); assert.equal(p['台南 福泰飯桌'][0].name, '福泰飯桌'); assert.ok(p['台南 安平古堡'][0].lat); assert.ok(!map.some(q => q.includes('福泰')), map.join());
  turn.apply({ set: 'dayCount', value: 1 }); const w = await t.set_day.execute({ n: 1, day: FAKE }, {}); assert.match(w.PLACES, /查不到「赤崁老宅冰室」「老城阿嬤的牛肉湯」.*下面真的有的，名字照抄/); assert.match(w.PLACES, /牛肉湯（/);
});
test('一整輪：寫完還查不到的換掉，對話下面講換了哪幾家', async () => {
  const { runAgent } = await import('../server/agent.ts'), { getModel } = await import('../server/model.ts'), run = async (mode: 'tools' | 'text', script: any[]) => { llm.script = script; llm.seen.length = 0; const got: any[] = []; for await (const c of runAgent({ model: getModel('mock'), messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: '台南一天，想吃牛肉湯' }] }], trip: null, mode })) got.push(c); return got; };
  const ops = [{ set: 'title', value: '台南 1 天' }, { set: 'destination', value: '台南' }, { set: 'startDate', value: '2027-03-12' }, { set: 'dayCount', value: 1 }, { set: 'day', n: 1, value: FAKE }], text = '排好了。\n<trip-ops>\n' + ops.map(o => JSON.stringify(o)).join('\n') + '\n</trip-ops>';
  const got = await run('text', [{ text }]), trip = got.filter(c => c.type === 'data-op').reduce((t, c) => applyOp(t, c.data)?.trip ?? t, null as Trip | null)!;
  assert.match(llm.seen[0].messages.at(-1).content, /【真的有的店】.*名字照抄.*\n牛肉湯：.*六千牛肉湯/); assert.equal(trip.days[0].dining[0].place, '六千牛肉湯'); assert.deepEqual(trip.doubt, ['赤崁老宅冰室']); const part = got.find(c => c.type === 'data-swap'); assert.deepEqual(part.data, [['老城阿嬤的牛肉湯', '六千牛肉湯']]); assert.equal(swapOf({ id: '', role: 'assistant', parts: [part] }), '查不到「老城阿嬤的牛肉湯」，換成附近真的有的「六千牛肉湯」。');
});
test('請 AI 排、打開舊行程去查的時候，抓了幾塊都算在那個人頭上：不然換著地方一直問，大家就沒得抓了', async () => {
  const { closeShops, openShops } = await import('../server/shops.ts'), { createApp } = await import('../server/app.ts'), { openDB } = await import('../server/db.ts'), { DatabaseSync } = await import('../server/sqlite.ts'), app = await createApp({ db: openDB(':memory:'), dir: ':memory:' });
  const post = async (path: string, ip: string, body: object) => { const r = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) }); assert.equal(r.status, 200); await r.text(); }, dirs: string[] = [], spent = async (f: () => Promise<void>) => { await closeShops(); const d = mkdtempSync(join(tmpdir(), 'pick-')); dirs.push(d); openShops(site.url, d); await f(); const db = new DatabaseSync(join(d, 'shops.db')), rows = db.prepare('select who, n from spent').all().map(r => [String(r.who).length, Number(r.n)]); db.close(); return rows; };
  const ask = (script: object[]) => { llm.script = script as typeof llm.script; return post('/api/chat', '203.0.113.7', { messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: '台南一天，想吃牛肉湯' }] }] }); }, trip = { set: 'day', n: 1, value: { theme: '老城', slots: [at('赤崁樓')], dining: [{ meal: '午餐', place: '福泰飯桌' }] } };
  assert.deepEqual(await spent(() => ask([{ calls: [{ name: 'set_trip', args: { title: '台南一天', destination: '台南', startDate: '2027-03-12', dayCount: 1 } }] }, { calls: [{ name: 'set_day', args: { n: 1, day: trip.value } }] }, { text: '排好了。' }])), [[12, 1]]);
  assert.deepEqual(await spent(() => post('/api/proof', '203.0.113.8', { city: '台南', list: [{ name: '福泰飯桌', ...TAINAN, meal: true }] })), [[12, 1]]); await closeShops(); openShops(site.url, dir); for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

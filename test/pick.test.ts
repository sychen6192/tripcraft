import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { swapOf } from '../shared/chat.ts';
import { met } from '../shared/met.ts';
import { applyOp, Turn, type Trip } from '../shared/trip.ts';
import { mockLLM, type Mock } from './mock-llm.ts';
import { shopSite, TAINAN } from './shop-site.ts';

// 從真的店家清單挑：清單是假的資料站（見 shop-site.ts），地圖只認得三個地方
let llm: Mock, site: Awaited<ReturnType<typeof shopSite>>, dir = '', map: string[] = [], /** 在背景查幾點開的，框很小 */ hours: string[] = []; const real = globalThis.fetch, MAP: Record<string, [number, number]> = { 台南: [22.9975, 120.2025], 赤崁樓: [22.9975, 120.2025], 安平古堡: [23.0016, 120.1608] };
const at = (name: string, lat = TAINAN.lat, lng = TAINAN.lng) => ({ name, lat, lng }), base = (trip: Partial<Trip> = {}): Trip => ({ destination: '台南', startDate: '2027-03-12', days: [], ...trip });
test.before(async () => {
  llm = await mockLLM([], { fallback: body => { const q = JSON.stringify(body.messages.at(-1)); return { text: /在地圖上登記的名字/.test(q) ? '1. 不知道\n2. 不知道' : /這趟行程裡有幾家/.test(q) ? '1. 留著\n2. 六千牛肉湯' : '好。' }; } }); site = await shopSite(); dir = mkdtempSync(join(tmpdir(), 'pick-')); Object.assign(process.env, { LLM_BASE_URL: llm.url, LLM_MODELS: 'mock', LLM_POLISH: 'off', OSRM_URL: 'off', WEATHER_URL: 'off', NOMINATIM_URL: 'http://map.test' }); mock.method(console, 'log', () => {});
  mock.method(globalThis, 'fetch', async (u: string | URL | Request, init?: RequestInit) => { const url = new URL(u instanceof Request ? u.url : u); if (url.hostname === '127.0.0.1') return real(u, init); const q = url.searchParams.get('q')!, [x0, , x1] = url.searchParams.get('viewbox')?.split(',').map(Number) ?? [0, 0, 9]; (x1 - x0 < 0.3 ? hours : map).push(q); return Response.json(Object.entries(MAP).filter(([k]) => q.endsWith(k)).map(([name, [lat, lon]]) => ({ name, display_name: name, lat: String(lat), lon: String(lon), type: 'attraction' }))); });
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
  // 清單上分得出來是素食的那幾家，寫不寫菜色都知道有素的；地圖沒登記它，就不說查過幾點開
  const shop = /、?([^、\n]+?)（素食/.exec(line.split('）：')[1])![1], b = await atlas(base({ brief: { care: ['吃素'] } })); b.turn.apply({ set: 'day', n: 1, value: { slots: [at('赤崁樓')], dining: [{ meal: '午餐', place: shop }, { meal: '晚餐', place: '福泰飯桌' }] } }); assert.equal(met(b.turn.trip).terms[0].good, ''); await b.c.day(b.turn.trip!.days[0]); await b.c.settled(2000); for (const o of b.c.proven()) b.turn.apply(o);
  assert.equal(b.turn.trip!.proof![shop].veg, 'only'); assert.equal(b.turn.trip!.proof![shop].hours, undefined); assert.equal(b.turn.trip!.proof!.福泰飯桌.veg, undefined); assert.deepEqual(b.c.proven(), [], '記過的不再送'); assert.equal(met(b.turn.trip).terms[0].good, '2 餐裡有 1 餐寫得出素的');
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

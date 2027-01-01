import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { met } from '../shared/met.ts';
import type { Row } from '../shared/proof.ts';
import { applyOp, check, Turn, type Trip } from '../shared/trip.ts';
import { mockLLM, type Mock, type Step } from './mock-llm.ts';

// 營業時間去地圖上查。假的地圖：名字、位置、登記的時間；跟真的一樣，給了範圍就只回範圍裡的
interface Spot { name: string; at: [number, number]; hours?: string; kind?: string; id: number; more?: Record<string, string> }
const MAP: Spot[] = [
  { name: '故宮', at: [25.1023, 121.5485], hours: 'Tu-Su 09:00-17:00; Mo off', id: 1 }, { name: '林百貨', at: [22.9917, 120.2024], hours: 'Mo-Su 11:00-21:00', id: 2 }, { name: '赤崁樓', at: [22.9975, 120.2025], id: 3 }, { name: '赤崁樓', at: [22.9976, 120.2029], kind: 'highway/bus_stop', id: 4 },
  { name: '漁光島沙灘', at: [22.978, 120.155], kind: 'natural/beach', id: 5, more: { wheelchair: 'limited' } }, { name: '阿堂鹹粥', at: [22.9939, 120.198], hours: 'We-Mo 05:00-12:00', id: 6, more: { 'diet:vegetarian': 'no', wheelchair: 'hopeless' } }, { name: '小滿食堂', at: [22.994, 120.2], id: 10, more: { 'diet:vegan': 'yes', wheelchair: 'designated' } }, { name: '星巴克', at: [22.99, 120.2], hours: 'Mo-Su 07:00-22:00', id: 7 }, { name: '星巴克', at: [23.01, 120.21], hours: 'Mo-Su 08:00-21:00', id: 8 }, { name: '神奇屋', at: [22.9925, 120.203], hours: 'by appointment', id: 9 },
  // 真的地圖就是這樣：腳踏車站也叫美術館，離寫的位置還比較近；故宮南院的園區是 24 小時，博物館不是
  { name: '國立臺灣美術館', at: [24.1415, 120.6632], kind: 'tourism/museum', hours: 'Tu-Fr 09:00-17:00; Sa-Su 09:00-18:00; Mo off', id: 11 }, { name: '國立臺灣美術館', at: [24.141, 120.6617], kind: 'amenity/bicycle_rental', hours: '24/7', id: 12 }, { name: '故宮南院', at: [23.4759, 120.294], kind: 'leisure/park', hours: '24/7', id: 13 }, { name: '故宮南院', at: [23.4738, 120.2919], kind: 'tourism/museum', id: 14 }, { name: '美術館門口', at: [24.1, 120.6], kind: 'amenity/bicycle_rental', hours: '24/7', id: 15 },
];
let llm: Mock, map: { q: string; wide: number }[] = [], web: { title: string; url: string; content: string }[] = [], sought: string[] = [], slow = 0, broken = false; const real = globalThis.fetch;
test.before(async () => {
  llm = await mockLLM([], { fallback: () => ({ text: '好' }) }); Object.assign(process.env, { LLM_BASE_URL: llm.url, LLM_POLISH: 'off', OSRM_URL: 'off', WEATHER_URL: 'off', NOMINATIM_URL: 'http://map.test', SEARXNG_URL: 'http://searx.test' });
  mock.method(globalThis, 'fetch', async (u: string | URL | Request, init?: RequestInit) => {
    const url = new URL(u instanceof Request ? u.url : u); if (url.hostname === '127.0.0.1') return real(u, init); if (url.hostname === 'searx.test') { sought.push(url.searchParams.get('q')!); return Response.json({ results: web }); }
    const q = url.searchParams.get('q')!, [x0, y1, x1, y0] = url.searchParams.get('viewbox')?.split(',').map(Number) ?? [-180, 90, 180, -90], wide = x1 - x0; map.push({ q, wide }); if (broken) throw new Error('fetch failed'); if (slow && wide < 0.3) await new Promise(r => setTimeout(r, slow));
    return Response.json(MAP.filter(s => q.endsWith(s.name) && s.at[0] > y0 && s.at[0] < y1 && s.at[1] > x0 && s.at[1] < x1).slice(0, 3).map(s => { const [category, type] = (s.kind ?? 'tourism/attraction').split('/'); return { osm_type: 'way', osm_id: s.id, name: s.name, display_name: s.name, lat: String(s.at[0]), lon: String(s.at[1]), category, type, namedetails: { name: s.name }, extratags: s.hours || s.more ? { ...(s.hours && { opening_hours: s.hours }), ...s.more } : null, boundingbox: [s.at[0] - 0.0004, s.at[0] + 0.0004, s.at[1] - 0.0004, s.at[1] + 0.0004].map(String) }; }));
  });
});
test.beforeEach(() => { map = []; web = []; sought = []; slow = 0; broken = false; });
test.after(() => llm.close());
const row = (name: string, said: string, date = '2027-03-16'): Row => ({ at: '', name, n: 1, slot: 0, date, said, state: 'none', theirs: '', bad: '', soft: '' });

test('哪一個才是它：旁邊的先看，有寫時間的先看；同名的有好幾家、知道在哪的卻不在旁邊，都不算', async () => {
  const { proofIn } = await import('../server/proof.ts'), { locate } = await import('../server/places.ts'), on = async (q: string, at: [number, number], sure = true) => { const p = { lat: at[0], lng: at[1] }; const got = [...await locate(q, undefined, p), ...await locate(q)]; return proofIn(q, got, p, sure, ['台南']); };
  assert.deepEqual({ ...await on('林百貨', [22.992, 120.2026]), on: '' }, { from: 'osm', on: '', hours: 'Mo-Su 11:00-21:00', ref: 'way/2' });
  const fort = await on('赤崁樓', [22.9975, 120.2025]); assert.deepEqual([fort!.ref, fort!.hours, fort!.free], ['way/3', undefined, undefined], '公車站也叫赤崁樓，可是它不是一條街'); assert.equal((await on('漁光島沙灘', [22.978, 120.155]))!.free, true);
  assert.equal(await on('林百貨', [22.96, 120.24]), undefined, '位置對過了，旁邊卻沒有'); assert.equal((await on('林百貨', [22.96, 120.24], false))!.hours, 'Mo-Su 11:00-21:00', '位置是猜的，附近又只有這一家'); assert.equal((await on('星巴克', [22.9902, 120.2001]))!.hours, 'Mo-Su 07:00-22:00', '旁邊那一家'); assert.equal(await on('星巴克', [23.0, 120.19], false), undefined, '附近有兩家，不知道是哪一家');
  assert.equal((await on('國立臺灣美術館', [24.1411, 120.6618]))!.ref, 'way/11', '腳踏車站的 24 小時不是美術館的'); assert.equal(await on('美術館門口', [24.1, 120.6]), undefined); const south = await on('故宮南院', [23.4757, 120.2938]); assert.deepEqual([south!.ref, south!.hours], ['way/14', undefined], '園區整天開著，博物館不是');
  assert.deepEqual({ ...await on('神奇屋', [22.9925, 120.203]), on: '' }, { from: 'osm', on: '', ref: 'way/9' }, '看不懂的寫法當作沒寫'); assert.equal(await on('安平老街＋安平樹屋', [22.9975, 120.2025]), undefined);
});
test('畫面上寫的是真的去地圖查的那天；查過的一個禮拜內不再問，再久就重新問，地圖改了才看得到', async () => {
  const { forget, locate, proofOf } = await import('../server/places.ts'), one = async () => { const p = proofOf((await locate('林百貨'))[0])!; return [p.on, p.hours, map.length]; }; forget(); const lin = MAP.find(s => s.name === '林百貨')!, was = lin.hours; mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-01T04:00:00Z') });
  try { assert.deepEqual(await one(), ['2027-03-01', was, 1]); lin.hours = 'Mo-Su 12:00-20:00'; mock.timers.setTime(Date.parse('2027-03-05T04:00:00Z')); assert.deepEqual(await one(), ['2027-03-01', was, 1]); mock.timers.setTime(Date.parse('2027-03-09T04:00:00Z')); assert.deepEqual(await one(), ['2027-03-09', 'Mo-Su 12:00-20:00', 2]); } finally { lin.hours = was; mock.timers.reset(); forget(); }
});
test('輪椅進不進得去、有沒有素的：地圖上有寫就一起記；沒寫、看不懂的當不知道；後來查的那邊沒寫，不是變了', async () => {
  const { lean, locate, proofOf } = await import('../server/places.ts'), one = async (q: string) => (await locate(q))[0]; const beach = await one('漁光島沙灘'), shop = await one('小滿食堂'), soup = await one('阿堂鹹粥');
  assert.deepEqual([beach.wheel, beach.veg, shop.wheel, shop.veg, soup.wheel, soup.veg], ['limited', undefined, 'yes', 'yes', undefined, 'no']); assert.deepEqual(Object.keys(lean(shop)).filter(k => k === 'wheel' || k === 'veg'), [], '給模型的不帶'); assert.deepEqual({ ...proofOf(shop), on: '' }, { from: 'osm', on: '', ref: 'way/10', wheel: 'yes', veg: 'yes' });
  const day = { slots: [{ name: '小滿食堂', time: '10:00–11:00', lat: 22.994, lng: 120.2 }] }, put = (t: Trip, value: object) => applyOp(t, { set: 'proof', value: { 小滿食堂: value } })!.trip; let t = put({ destination: '台南', startDate: '2027-03-16', days: [day] } as unknown as Trip, { veg: 'only' }); assert.deepEqual(t.proof, { 小滿食堂: { veg: 'only' } }, '只知道有素的，不算查過幾點開');
  t = put(t, { from: 'osm', on: '2027-01-02', ref: 'way/10', wheel: 'yes' }); t = put(t, { from: 'web', on: '2027-01-03', hours: '10:00–20:00' }); assert.deepEqual(t.proof!.小滿食堂, { from: 'web', on: '2027-01-03', hours: '10:00–20:00', wheel: 'yes', veg: 'only' }); assert.equal(put(t, { wheel: 'maybe', veg: 3 }).proof!.小滿食堂.wheel, undefined);
});
test('網頁上也這樣寫才算：標題就在講它，時間、公休都對得上；說那天休的不算', async () => {
  const { backed } = await import('../server/proof.ts'), page = (title: string, snippet: string, url = 'https://a.tw/x') => [{ title, url, snippet }], ok = (r: Row, h: ReturnType<typeof page>) => !!backed(r, h);
  for (const [said, text, want] of [
    ['05:00–12:00，週二休', '每週二公休，營業時間 05:00-12:00', true], ['05:00–12:00，週二休', '營業時間：5:00～12:00（星期二公休）', true], ['05:00–12:00，週二休', '05:00-12:00 定休日：火曜日', true], ['05:00–12:00，週二休', 'Open 5:00 AM – 12:00 PM, closed on Tuesdays', true], ['05:00–12:00，週二休', '上午5點到12點，公休日：週二', true],
    ['05:00–12:00，週二休', '05:00-12:00，每週三公休', false], ['05:00–12:00，週二休', '05:00-12:30，週二公休', false], ['05:00–12:00，週二休', '05:00-12:00', false], ['05:00–12:00，無休', '05:00-12:00，全年無休', true], ['05:00–12:00，無休', '05:00-12:00，週一公休', false], ['05:00–12:00，公休待確認', '05:00-12:00，每週一公休', true], ['05:00–12:00，公休待確認', '05:00-12:00，每週三公休', false], ['05:00–12:00，公休待確認', '05:00-12:00', false], ['17:00–01:00，無休', '每日 17:00～01:00', true], ['週二至週日 09:00–17:00', '09:00-17:00，週一休館', true],
  ] as const) assert.equal(ok(row('阿堂鹹粥', said, '2027-03-17'), page('阿堂鹹粥｜台南早餐', text)), want, `${said}｜${text}`);
  assert.equal(ok(row('阿堂鹹粥', '05:00–12:00，週二休'), page('台南早餐十家', '阿堂鹹粥 05:00-12:00 週二公休')), false, '整理了十家的文章，不知道那個時間是講哪一家'); assert.equal(ok(row('阿堂鹹粥', '05:00–12:00，週三休', '2027-03-17'), page('阿堂鹹粥', '05:00-12:00 週三公休')), false, '要去的那天剛好休，輪不到它來證明'); assert.equal(ok(row('阿堂鹹粥', '05:00–12:00，週三休'), page('阿堂鹹粥', '05:00-12:00 週三公休', 'javascript:alert(1)')), false);
});

const user = (text: string) => ({ id: 'u', role: 'user' as const, parts: [{ type: 'text' as const, text }] }), slot = (name: string, time: string, at: [number, number], more: object = {}) => ({ name, time, lat: at[0], lng: at[1], period: 'morning', review: '看得到', openingHours: '09:00–17:00', closedDays: '無休', ...more });
async function run(script: Step[], o: { mode?: 'text'; trip?: Trip; text?: string } = {}) {
  const { runAgent } = await import('../server/agent.ts'), { getModel } = await import('../server/model.ts'); llm.script = script; llm.seen.length = 0; const chunks: any[] = []; for await (const c of runAgent({ model: getModel('mock-qwen'), messages: [user(o.text ?? '台北兩天，直接排')], trip: o.trip ?? null, ...(o.mode && { mode: o.mode }) }) as unknown as AsyncIterable<any>) chunks.push(c);
  const ops = chunks.filter(c => c.type === 'data-op').map(c => c.data); return { ops, trip: ops.reduce<Trip | null>((t, op) => applyOp(t, op)?.trip ?? t, o.trip ?? null)!, status: chunks.filter(c => c.type === 'data-status').map(c => c.data) };
}
const HEAD = { title: '台北兩天', destination: '台北', startDate: '2027-03-15' }, GU: [number, number] = [25.1023, 121.5485], SPOT: [number, number] = [22.9917, 120.2024];
const day = (n: number, slots: object[], more: object = {}): Step => ({ calls: [{ name: 'set_day', args: { n, day: { slots, ...more } } }] }), told = (kind: string) => llm.seen.flatMap(b => b.messages).filter((m: any) => m.role === 'tool' && String(m.content).includes(kind)).map((m: any) => String(m.content));
test('用工具寫：AI 說無休，地圖上寫週一休，當場就告訴它；它換了天，畫面上看得到是哪裡查的', async () => {
  const r = await run([{ calls: [{ name: 'set_trip', args: { ...HEAD, dayCount: 2 } }] }, day(1, [slot('故宮', '10:00–12:00', GU)]), day(2, [slot('林百貨', '11:00–12:00', SPOT, { openingHours: '11:00–21:00' })]), day(1, [slot('林百貨', '11:00–12:00', SPOT, { openingHours: '11:00–21:00' })]), day(2, [slot('故宮', '10:00–12:00', GU)]), { text: '排好了。' }]);
  assert.ok(told('ERROR').some(s => s.includes('「故宮」 排在 2027-03-15（週一），但地圖上寫「09:00–17:00，週一休」，那天沒開')), told('ERROR').join('\n')); assert.deepEqual(check(r.trip).errors.filter(e => !e.startsWith('缺')), []);
  assert.deepEqual(r.trip.proof!.故宮.hours, 'Tu-Su 09:00-17:00; Mo off'); assert.equal(r.trip.proof!.故宮.ref, 'way/1'); assert.equal(r.trip.days[1].slots[0].closedDays, '無休', 'AI 寫的不悄悄換掉'); assert.equal(map.filter(m => m.q.includes('故宮')).length <= 2, true, map.map(m => m.q).join());
});
test('沒寫、寫「待確認」的照地圖補上；補上才發現那天沒開，也要交給模型修', async () => {
  const r = await run([{ calls: [{ name: 'set_trip', args: { title: '台南一天', destination: '台南', startDate: '2027-03-16', dayCount: 1 } }] }, day(1, [slot('林百貨', '13:00–14:00', SPOT, { openingHours: '待確認', closedDays: '公休待確認' })], { dining: [{ meal: '早餐', place: '阿堂鹹粥' }] }), { text: '排好了。' }, { text: '好' }]);
  const [s] = r.trip.days[0].slots, [m] = r.trip.days[0].dining as any[]; assert.deepEqual([s.openingHours, s.closedDays], ['11:00–21:00', '無休']); assert.equal(m.hours, '05:00–12:00，週二休');
  // 那天是週二，鹹粥沒開
  assert.ok(llm.seen.some(b => /阿堂鹹粥[^"]*但(?:資料|地圖上)寫/.test(JSON.stringify(b.messages.at(-1)))), '要再問一次');
});
test('文字模式：寫完先對，那天沒開就再叫它改一次；改完那一天也要對', async () => {
  const text = (...ops: object[]): Step => ({ text: `好了。\n<trip-ops>\n${ops.map(o => JSON.stringify(o)).join('\n')}\n</trip-ops>` }), d = (n: number, slots: object[]) => ({ set: 'day', n, value: { slots } });
  const r = await run([text(...Object.entries(HEAD).map(([set, value]) => ({ set, value })), { set: 'dayCount', value: 2 }, d(1, [slot('故宮', '10:00–12:00', GU)]), d(2, [slot('林百貨', '11:00–12:00', SPOT, { openingHours: '11:00–21:00' })])), text(d(1, [slot('林百貨', '11:00–12:00', SPOT, { openingHours: '11:00–21:00' })]), d(2, [slot('故宮', '10:00–12:00', GU), slot('阿堂鹹粥', '08:00–09:00', [22.9939, 120.198], { openingHours: '待確認' })]))], { mode: 'text' });
  assert.match(JSON.stringify(llm.seen[1].messages.at(-1)), /自動檢核.*故宮.*但地圖上寫/s); const [a, b] = r.trip.days.map(d => d.slots.map(s => s.name)); assert.deepEqual([a, b], [['林百貨'], ['阿堂鹹粥', '故宮']]); assert.equal(r.trip.proof!.阿堂鹹粥.hours, 'We-Mo 05:00-12:00', '第二次寫的也對過'); assert.equal(r.trip.days[1].slots[0].openingHours, '05:00–12:00');
  assert.ok(llm.seen.length < 6, String(llm.seen.length));
});
test('搜尋到的網頁也這樣寫，就以它為準：地圖上的比較舊', async () => {
  web = [{ title: '故宮 營業時間', url: 'https://www.npm.gov.tw/a', content: '故宮開放時間 09:00～17:00，每週二休館。' }]; const mine = slot('故宮', '10:00–12:00', GU, { closedDays: '週二休' });
  const r = await run([{ calls: [{ name: 'set_trip', args: { ...HEAD, dayCount: 1 } }] }, { calls: [{ name: 'web_search', args: { query: '故宮 營業時間' } }] }, day(1, [mine]), { text: '排好了。' }], { text: '台北一天，直接排' });
  const p = r.trip.proof!.故宮; assert.deepEqual([p.from, p.hours, p.ref], ['web', '09:00–17:00，週二休', 'https://www.npm.gov.tw/a']); assert.equal(check(r.trip).errors.filter(e => /故宮/.test(e)).length, 0); assert.equal(r.ops.filter(o => o.set === 'proof').length, 1, '不會來回換');
});
test('那天還在整修，地圖照樣寫有開：程式自己上網看，叫它換掉；兩種模式都是，查的次數有上限', async () => {
  const notice = { title: '林百貨博物館 - 閉館公告', url: 'https://www.a.tw/close', content: '自 2026 年 11 月 9 日起至 2027 年 10 月閉館整修' }, closed = slot('林百貨博物館', '11:00–12:00', SPOT, { openingHours: '11:00–21:00' }), other = slot('赤崁樓', '11:00–12:00', [22.9975, 120.2025]); web = [notice];
  const r = await run([{ calls: [{ name: 'set_trip', args: { ...HEAD, title: '台南一天', destination: '台南', dayCount: 1 } }] }, day(1, [closed]), { text: '排好了。' }, day(1, [other]), { text: '換成赤崁樓了。' }], { text: '台南一天，直接排' });
  assert.deepEqual(sought.filter(q => q.includes('整修')), ['林百貨博物館 休館 整修 暫停開放 2027']); assert.match(JSON.stringify(llm.seen.flatMap(b => b.messages)), /林百貨博物館」 排在 2027-03-15（週一），但網頁上寫「2026\/11\/9 到 2027 年 10 月暫停開放」。換一個點/); assert.deepEqual(r.trip.days[0].slots.map(s => s.name), ['赤崁樓']);
  const kept = r.ops.find(o => o.set === 'proof' && o.value.林百貨博物館?.shut); assert.deepEqual(kept.value.林百貨博物館.shut, ['2026-11-09', '2027-10-31', 'https://www.a.tw/close', '2026/11/9 到 2027 年 10 月暫停開放']);
  sought = []; const text = (...ops: object[]): Step => ({ text: `好了。\n<trip-ops>\n${ops.map(o => JSON.stringify(o)).join('\n')}\n</trip-ops>` }), head = Object.entries({ ...HEAD, title: '台南一天', destination: '台南' }).map(([set, value]) => ({ set, value }));
  const t = await run([text(...head, { set: 'day', n: 1, value: { slots: [closed] } }), text({ set: 'day', n: 1, value: { slots: [other] } }), { text: '換好了。' }], { mode: 'text', text: '台南一天，直接排' });
  assert.ok(t.ops.some(o => o.set === 'proof' && o.value.林百貨博物館?.shut), JSON.stringify(t.ops).slice(0, 400)); assert.deepEqual(t.trip.days[0].slots.map(s => s.name), ['赤崁樓']);
  // 他點名要去的：拿掉之後還記得為什麼，不會再叫模型排回去
  const named = { ...(await run([{ calls: [{ name: 'set_trip', args: { ...HEAD, title: '台南一天', destination: '台南', dayCount: 1 } }] }, day(1, [closed]), { text: '排好了。' }, day(1, [other]), { text: '林百貨博物館那時候在整修，換成赤崁樓。' }], { trip: { days: [], brief: { days: 1, must: ['林百貨博物館'] } } as unknown as Trip, text: '幫我排' })) };
  assert.match(JSON.stringify(llm.seen.flatMap(b => b.messages)), /他點名要去的，在對話裡跟他說那時候沒開/); assert.deepEqual(named.trip.days[0].slots.map(s => s.name), ['赤崁樓']); assert.deepEqual(met(named.trip).terms, [{ ask: '要有林百貨博物館', good: '', lines: [{ n: 0, say: '沒有排，網頁上寫「2026/11/9 到 2027 年 10 月暫停開放」', miss: false }], href: 'https://www.a.tw/close', of: 'must' }]); assert.ok(!JSON.stringify(llm.seen.at(-1)!.messages).includes('還沒排進去'));
  // 一輪最多上網看八次：沒點名的館四次，點名的先看
  const { checker } = await import('../server/verify.ts'), names = Array.from({ length: 9 }, (_, i) => `第${'一二三四五六七八九'[i]}博物館`), look = async (brief: object) => { sought = []; const turn = new Turn({ destination: '台南', startDate: '2027-03-15', days: [], brief } as unknown as Trip), c = checker(turn), d = { slots: [...names, '林百貨', '阿堂鹹粥', '赤崁樓＋林百貨'].map((n, i) => slot(n, `${8 + i}:00–${8 + i}:30`, SPOT)) }; turn.apply({ set: 'day', n: 1, value: d }); await c.day(turn.trip!.days[0]); await c.settled(3000); c.close(); return sought.filter(q => q.includes('整修')).map(q => q.split(' ')[0]); };
  web = []; assert.deepEqual(await look({}), names.slice(0, 4)); assert.deepEqual(await look({ must: ['林百貨'] }), [...names.slice(0, 4), '林百貨']); assert.equal((await look({ must: names })).length, 8);
});
test('改以前的行程：那天原本就有的也順便查，查過的不再查；地圖沒回應就不記，下次還能查', async () => {
  const old: Trip = { destination: '台南', startDate: '2027-03-17', days: [{ slots: [slot('林百貨', '13:00–14:00', SPOT), slot('赤崁樓', '15:00–16:00', [22.9975, 120.2025])] }, { slots: [slot('阿堂鹹粥', '08:00–09:00', [22.9939, 120.198])] }], proof: { 赤崁樓: { on: new Date().toISOString().slice(0, 10) } } } as unknown as Trip;
  slow = 700; const edit = [day(1, [...old.days[0].slots, slot('漁光島沙灘', '17:00–18:00', [22.978, 120.155], { openingHours: '全天開放' })]), { text: '加好了。' }], r = await run(edit, { trip: old, text: '第 1 天加漁光島' }); assert.equal(r.trip.proof!.林百貨.hours, 'Mo-Su 11:00-21:00'); assert.ok(r.status.includes('正在對營業時間'), '在背景查的，寫完之前等它回來'); assert.equal(r.trip.proof!.漁光島沙灘, undefined, '沙灘寫全天開放，不用查'); assert.ok(!map.some(m => /赤崁樓|阿堂/.test(m.q)), map.map(m => m.q).join());
  (await import('../server/places.ts')).forget(); broken = true; mock.method(console, 'warn', () => {}); const s = await run(edit, { trip: old, text: '第 1 天加漁光島' }); assert.deepEqual(Object.keys(s.trip.proof!), ['赤崁樓']);
});
test('畫面來查：格式不對的不收；查得到的回來，查過沒有的也講，地圖沒回應的就不提', async () => {
  const { openDB } = await import('../server/db.ts'), { createApp } = await import('../server/app.ts'), { forget } = await import('../server/places.ts'); forget(); const app = await createApp({ db: openDB(':memory:'), dir: ':memory:' }), post = async (body: unknown) => { const r = await app.fetch(new Request('http://app.test/api/proof', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://app.test' }, body: typeof body === 'string' ? body : JSON.stringify(body) })); return { status: r.status, json: await r.json() as any }; };
  assert.equal((await (await app.fetch(new Request('http://app.test/api/config'))).json() as any).hours, true); for (const b of ['{', {}, { list: [] }, { list: [{ name: '' }] }, { list: Array(9).fill({ name: '林百貨' }) }]) assert.equal((await post(b)).status, 400, JSON.stringify(b).slice(0, 40)); assert.equal(map.length, 0);
  const at = { lat: SPOT[0], lng: SPOT[1] }, ok = await post({ city: '台南', list: [{ name: '林百貨', ...at }, { name: '沒有這家小館', ...at, meal: true }] }); assert.equal(ok.status, 200); assert.deepEqual([ok.json.proof.林百貨.hours, ok.json.proof.林百貨.ref, Object.keys(ok.json.proof.沒有這家小館)], ['Mo-Su 11:00-21:00', 'way/2', ['on']]);
  forget(); broken = true; mock.method(console, 'warn', () => {}); assert.deepEqual((await post({ city: '台南', list: [{ name: '林百貨', ...at }] })).json, { proof: {} });
});
test('條件沒照做：寫那一天當場就講，同一句只講一次；寫完還有就再請它改一輪，只一輪；改不了就留著', async () => {
  const brief = { care: ['膝蓋不好'], must: ['漁光島'] }, go = (min: number) => slot('赤崁樓', '14:00–15:00', [22.9975, 120.2025], { openingHours: '08:30–21:30', transport: { from: '林百貨', mode: '步行', duration: `約 ${min} 分鐘` } }), start = { days: [], brief } as unknown as Trip, head = { calls: [{ name: 'set_trip', args: { title: '台南一天', destination: '台南', startDate: '2027-03-17', dayCount: 1 } }] }, one = (min: number) => day(1, [slot('林百貨', '11:00–12:00', SPOT, { openingHours: '11:00–21:00' }), go(min)]);
  const r = await run([head, one(40), one(30), { text: '排好了。' }, { text: '漁光島在安平那邊，這天走不到，先留著。' }, { text: '不該再問' }], { trip: start, text: '台南一天，直接排' }), cond = told('CONDITION').map(s => JSON.parse(s).CONDITION).filter(Boolean); assert.deepEqual([...new Set(cond.map(String))], ['膝蓋不好：第 1 天走到「赤崁樓」要 40 分鐘', '膝蓋不好：第 1 天走到「赤崁樓」要 30 分鐘']);
  const fix = llm.seen.flatMap(b => b.messages).filter((m: any) => m.role === 'user' && /他講過的條件，這幾項沒照做/.test(String(m.content))).map((m: any) => String(m.content)); assert.equal(new Set(fix).size, 1); assert.match(fix[0], /- 要有漁光島：還沒排進去\n- 膝蓋不好：第 1 天走到「赤崁樓」要 30 分鐘\n請用工具更新/); assert.ok(r.status.includes('每天都排好了，把剩下的補完'), '跟還沒寫的那幾塊一起講'); assert.equal(llm.script.length, 1, '只提一次');
  // 平常改一小段：本來就沒做到的不提，這次弄出來的才提
  llm.seen.length = 0; const again = await run([one(25), { text: '改好了。' }], { trip: r.trip, text: '赤崁樓晚一點再去' }); assert.ok(!llm.seen.some(b => /這幾項沒照做：/.test(JSON.stringify(b.messages))), '本來就走太遠，變近了一點，不算這次弄出來的'); assert.match(JSON.stringify(llm.seen[0].messages.at(-1)), /程式數過，這幾項還沒照做。他沒提就先不用動/); assert.equal(again.trip.days[0].slots[1].transport!.duration, '約 25 分鐘');
  const near = { ...r.trip, days: [{ ...r.trip.days[0], slots: r.trip.days[0].slots.map(s => ({ ...s, transport: undefined })) }] } as Trip; llm.seen.length = 0; await run([one(25), { text: '改好了。' }, { text: '改成坐車了。' }], { trip: near, text: '赤崁樓晚一點再去' }); assert.ok(llm.seen.some(b => /這幾項沒照做：\\n- 膝蓋不好：第 1 天走到「赤崁樓」要 25 分鐘\\n請/.test(JSON.stringify(b.messages))), '這次才弄出來的要講，而且只講這一項');
});
test('他按了「對一次」：只查營業時間，行程不動；店先對清單，查過沒有的也要記', async () => {
  const { checker } = await import('../server/verify.ts'); (await import('../server/places.ts')).forget(); const c = checker(new Turn({ destination: '台南', days: [] })), at = { lat: 22.99, lng: 120.2 };
  const got = await c.lookup([{ name: '林百貨', at: { lat: SPOT[0], lng: SPOT[1] } }, { name: '阿堂鹹粥', at, meal: true }, { name: '沒有這家小館', at, meal: true }, { name: '藍染體驗', at }, { name: '沒寫位置的' }]);
  assert.deepEqual(Object.entries(got).map(([n, p]) => [n, p.from, p.hours]), [['藍染體驗', undefined, undefined], ['林百貨', 'osm', 'Mo-Su 11:00-21:00'], ['阿堂鹹粥', 'osm', 'We-Mo 05:00-12:00'], ['沒有這家小館', undefined, undefined]].sort((a, b) => Object.keys(got).indexOf(a[0]!) - Object.keys(got).indexOf(b[0]!))); assert.ok(map.every(m => m.wide < 0.3));
});

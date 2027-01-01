import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import type { Row } from '../shared/proof.ts';
import { applyOp, check, Turn, type Trip } from '../shared/trip.ts';
import { mockLLM, type Mock, type Step } from './mock-llm.ts';

// 營業時間去地圖上查。假的地圖：名字、位置、登記的時間；跟真的一樣，給了範圍就只回範圍裡的
interface Spot { name: string; at: [number, number]; hours?: string; kind?: string; id: number }
const MAP: Spot[] = [
  { name: '故宮', at: [25.1023, 121.5485], hours: 'Tu-Su 09:00-17:00; Mo off', id: 1 }, { name: '林百貨', at: [22.9917, 120.2024], hours: 'Mo-Su 11:00-21:00', id: 2 }, { name: '赤崁樓', at: [22.9975, 120.2025], id: 3 }, { name: '赤崁樓', at: [22.9976, 120.2029], kind: 'highway/bus_stop', id: 4 },
  { name: '漁光島沙灘', at: [22.978, 120.155], kind: 'natural/beach', id: 5 }, { name: '阿堂鹹粥', at: [22.9939, 120.198], hours: 'We-Mo 05:00-12:00', id: 6 }, { name: '星巴克', at: [22.99, 120.2], hours: 'Mo-Su 07:00-22:00', id: 7 }, { name: '星巴克', at: [23.01, 120.21], hours: 'Mo-Su 08:00-21:00', id: 8 }, { name: '神奇屋', at: [22.9925, 120.203], hours: 'by appointment', id: 9 },
];
let llm: Mock, map: { q: string; wide: number }[] = [], web: { title: string; url: string; content: string }[] = [], slow = 0, broken = false; const real = globalThis.fetch;
test.before(async () => {
  llm = await mockLLM([], { fallback: () => ({ text: '好' }) }); Object.assign(process.env, { LLM_BASE_URL: llm.url, LLM_POLISH: 'off', OSRM_URL: 'off', WEATHER_URL: 'off', NOMINATIM_URL: 'http://map.test', SEARXNG_URL: 'http://searx.test' });
  mock.method(globalThis, 'fetch', async (u: string | URL | Request, init?: RequestInit) => {
    const url = new URL(u instanceof Request ? u.url : u); if (url.hostname === '127.0.0.1') return real(u, init); if (url.hostname === 'searx.test') return Response.json({ results: web });
    const q = url.searchParams.get('q')!, [x0, y1, x1, y0] = url.searchParams.get('viewbox')?.split(',').map(Number) ?? [-180, 90, 180, -90], wide = x1 - x0; map.push({ q, wide }); if (broken) throw new Error('fetch failed'); if (slow && wide < 0.3) await new Promise(r => setTimeout(r, slow));
    return Response.json(MAP.filter(s => q.endsWith(s.name) && s.at[0] > y0 && s.at[0] < y1 && s.at[1] > x0 && s.at[1] < x1).slice(0, 3).map(s => { const [category, type] = (s.kind ?? 'tourism/attraction').split('/'); return { osm_type: 'way', osm_id: s.id, name: s.name, display_name: s.name, lat: String(s.at[0]), lon: String(s.at[1]), category, type, namedetails: { name: s.name }, extratags: s.hours ? { opening_hours: s.hours } : null, boundingbox: [s.at[0] - 0.0004, s.at[0] + 0.0004, s.at[1] - 0.0004, s.at[1] + 0.0004].map(String) }; }));
  });
});
test.beforeEach(() => { map = []; web = []; slow = 0; broken = false; });
test.after(() => llm.close());
const row = (name: string, said: string, date = '2027-03-16'): Row => ({ at: '', name, n: 1, slot: 0, date, said, state: 'none', theirs: '', bad: '', soft: '' });

test('哪一個才是它：旁邊的先看，有寫時間的先看；同名的有好幾家、知道在哪的卻不在旁邊，都不算', async () => {
  const { proofIn } = await import('../server/proof.ts'), { locate } = await import('../server/places.ts'), on = async (q: string, at: [number, number], sure = true) => { const p = { lat: at[0], lng: at[1] }; const got = [...await locate(q, undefined, p), ...await locate(q)]; return proofIn(q, got, p, sure, ['台南']); };
  assert.deepEqual({ ...await on('林百貨', [22.992, 120.2026]), on: '' }, { from: 'osm', on: '', hours: 'Mo-Su 11:00-21:00', ref: 'way/2' });
  const fort = await on('赤崁樓', [22.9975, 120.2025]); assert.deepEqual([fort!.ref, fort!.hours, fort!.free], ['way/3', undefined, undefined], '公車站也叫赤崁樓，可是它不是一條街'); assert.equal((await on('漁光島沙灘', [22.978, 120.155]))!.free, true);
  assert.equal(await on('林百貨', [22.96, 120.24]), undefined, '位置對過了，旁邊卻沒有'); assert.equal((await on('林百貨', [22.96, 120.24], false))!.hours, 'Mo-Su 11:00-21:00', '位置是猜的，附近又只有這一家'); assert.equal((await on('星巴克', [22.9902, 120.2001]))!.hours, 'Mo-Su 07:00-22:00', '旁邊那一家'); assert.equal(await on('星巴克', [23.0, 120.19], false), undefined, '附近有兩家，不知道是哪一家');
  assert.deepEqual({ ...await on('神奇屋', [22.9925, 120.203]), on: '' }, { from: 'osm', on: '', ref: 'way/9' }, '看不懂的寫法當作沒寫'); assert.equal(await on('安平老街＋安平樹屋', [22.9975, 120.2025]), undefined);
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
test('他按了「對一次」：只查營業時間，行程不動；店先對清單，查過沒有的也要記', async () => {
  const { checker } = await import('../server/verify.ts'); (await import('../server/places.ts')).forget(); const c = checker(new Turn({ destination: '台南', days: [] })), at = { lat: 22.99, lng: 120.2 };
  const got = await c.lookup([{ name: '林百貨', at: { lat: SPOT[0], lng: SPOT[1] } }, { name: '阿堂鹹粥', at, meal: true }, { name: '沒有這家小館', at, meal: true }, { name: '藍染體驗', at }, { name: '沒寫位置的' }]);
  assert.deepEqual(Object.entries(got).map(([n, p]) => [n, p.from, p.hours]), [['藍染體驗', undefined, undefined], ['林百貨', 'osm', 'Mo-Su 11:00-21:00'], ['阿堂鹹粥', 'osm', 'We-Mo 05:00-12:00'], ['沒有這家小館', undefined, undefined]].sort((a, b) => Object.keys(got).indexOf(a[0]!) - Object.keys(got).indexOf(b[0]!))); assert.ok(map.every(m => m.wide < 0.3));
});

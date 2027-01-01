import assert from 'node:assert/strict';
import test from 'node:test';
import { apart, brief, fitIn, spots, tags, type Spot } from '../shared/route.ts';
import { clockOf, here } from '../shared/today.ts';
import { applyOp, todayISO, type Trip } from '../shared/trip.ts';
import { sample } from './mock-llm.ts';

const tainan = (): Trip => ({ ...sample(), startDate: '2027-03-12' }), at = (iso: string) => new Date(iso);
/** 排成畫面上的位置，跟 web/Route.tsx 做的一樣 */
const lay = (pts: Spot[], w: number, h: number) => { const f = fitIn(pts, w, h, 26, 40); return pts.map(p => ({ ...p, x: p.x * f.s + f.x, y: p.y * f.s + f.y })); };

test('路線圖：後面多排幾天，前面算好的位置不變；號碼跟行程頁一樣是全程的；可以只看一天', () => {
  const t = tainan(), all = spots(t), two = spots({ ...t, days: t.days.slice(0, 2) }); assert.equal(all.length, 9); assert.deepEqual(all.slice(0, two.length), two); assert.deepEqual([all[0].x, all[0].y], [0, 0]);
  assert.deepEqual(all.map(p => p.n), [1, 2, 3, 4, 5, 6, 7, 8, 9]); const d2 = spots(t, 2); assert.deepEqual(d2.map(p => [p.key, p.n]), [['2-0', 4], ['2-1', 5], ['2-2', 6]]); assert.deepEqual(d2, all.slice(3, 6));
  assert.deepEqual(spots({ ...t, days: t.days.map(d => ({ ...d, slots: d.slots.map(({ lat, lng, ...s }) => s) })) }), [], '沒有一站知道位置'); assert.deepEqual(spots({ title: 'x', days: [] } as unknown as Trip), []);
  // 北邊在上面、東邊在右邊；同樣的距離，左右和上下畫起來一樣長
  const four = applyOp(null, { reset: true, value: { title: '四個角', days: [{ slots: [['中', 25, 121], ['北', 25.1, 121], ['東', 25, 121.1103]].map(([name, lat, lng]) => ({ name, lat, lng })) }] } })!.trip, [, n, e] = spots(four); assert.ok(n.y < 0 && n.x === 0); assert.ok(e.x > 0 && e.y === 0); assert.ok(Math.abs(e.x + n.y) < 10, `${e.x} ${n.y}`);
  const far = applyOp(null, { reset: true, value: { title: '東京到夏威夷', days: [{ slots: [{ name: '成田', lat: 35.77, lng: 140.39 }, { name: '檀香山', lat: 21.32, lng: -157.92 }] }] } })!.trip; assert.ok(spots(far)[1].x > 0, '跨過換日線，還是往東');
});
test('路線圖：再寬再窄都不會畫到框外面；全部在同一個地方也畫得出來', () => {
  const t = tainan();
  for (const [w, h] of [[358, 156], [288, 156], [52, 52], [640, 172], [300, 700]]) { const pad = w === 52 ? 10 : 26, f = fitIn(spots(t), w, h, pad); for (const p of spots(t)) { const x = p.x * f.s + f.x, y = p.y * f.s + f.y; assert.ok(x >= pad - 0.01 && x <= w - pad + 0.01 && y >= pad - 0.01 && y <= h - pad + 0.01, `${w}×${h} ${p.name}`); } }
  const same = fitIn([{ x: 5, y: 5 }, { x: 5, y: 5 }] as Spot[], 100, 60, 10); assert.ok(Number.isFinite(same.s)); assert.deepEqual([5 * same.s + same.x, 5 * same.s + same.y], [50, 30]);
  assert.ok(2 * fitIn([{ x: 0, y: 0 }, { x: 2, y: 1 }] as Spot[], 358, 156, 26, 40).s < 20, '隔壁棟的兩站，不要放大到像是跑了很遠');
});
test('圖上的站名：太長的縮短；不疊到別的字、站、線，也不超出去；每天的第一站先寫', () => {
  assert.equal(brief('臺南國家美術館（原南美館 2 館）'), '臺南國家美術館'); assert.equal(brief('安平樹屋・德記洋行'), '安平樹屋'); assert.equal(brief('美國村'), '美國村'); assert.equal(brief('國立海洋生物博物館'), '國立海洋生物博…'); assert.equal(brief('Universal Studios Japan'), 'Universal St…');
  const t = tainan(), em = 13;
  for (const [w, h] of [[358, 156], [288, 156], [340, 172]]) for (const day of [undefined, 1, 2, 3]) {
    const pts = lay(spots(t, day), w, h), out = tags(pts, w, h, em), box = out.map(o => ({ ...o, w: [...o.text].reduce((n, c) => n + (c > '⺀' ? 1 : 0.58), 0) * em, h: em * 1.2 })); assert.ok(out.length > 0, `${w}×${h} 第 ${day} 天一個名字都沒有`);
    for (const [i, a] of box.entries()) { assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= w && a.y + a.h <= h, `${a.text} 超出去`); for (const b of box.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.text} 疊到 ${b.text}`); for (const p of pts) assert.ok(p.x < a.x || p.x > a.x + a.w || p.y < a.y || p.y > a.y + a.h, `${a.text} 蓋住 ${p.name}`); }
  }
  // 接下來要去的那一站畫得比較大：它的名字先寫，也不會碰到外面那一圈
  for (const slot of [0, 1, 2]) { const next = `2-${slot}`, pts = lay(spots(t, 2), 358, 156), at = pts[slot], out = tags(pts, 358, 156, em, 5, next); assert.equal(out[0].key, next); for (const o of out) { const long = [...o.text].length * em, dx = Math.max(o.x - at.x, 0, at.x - o.x - long), dy = Math.max(o.y - at.y, 0, at.y - o.y - em * 1.2); assert.ok(Math.hypot(dx, dy) >= 15, `${o.text} 碰到 ${at.name}`); } }
  // 兩站擠在一起，只寫得下一個：寫第一站
  const near = [['甲甲甲甲', 0], ['乙乙乙乙', 3]].map(([name, y], slot) => ({ key: `1-${slot}`, day: 1, slot, n: slot + 1, name, x: 50, y: 20 + +y })) as Spot[]; assert.deepEqual(tags(near, 120, 44, em).map(x => x.text), ['甲甲甲甲']);
  // 整趟很遠的時候，同一個城市的站疊成一點：放得下也只寫一個。隔得開的兩個都寫
  assert.deepEqual(tags(near, 358, 156, em, 5).map(x => x.text), ['甲甲甲甲']); assert.equal(tags(near.map((p, i) => ({ ...p, y: 40 + i * 20 })), 358, 156, em, 5).length, 2);
});
test('寫號碼的圖：太近的兩站各讓一步，看得出是幾號；本來就夠遠的不動，也不會擠到框外面', () => {
  const near = (a: Spot[]) => Math.min(...a.flatMap((p, i) => a.slice(i + 1).map(q => Math.hypot(p.x - q.x, p.y - q.y)))), pt = (x: number, y: number, i: number) => ({ key: `1-${i}`, day: 1, slot: i, n: i + 1, name: `${i}`, x, y });
  const far = [[40, 40], [200, 60], [300, 120]].map(([x, y], i) => pt(x, y, i)); assert.deepEqual(apart(far, 25, 358, 156, 16), far);
  const day2 = lay(spots(tainan(), 2), 358, 156); assert.ok(near(day2) < 20, '範例的安平古堡和安平樹屋離得很近'); const out = apart(day2, 25, 358, 156, 16); assert.ok(near(out) >= 24.4); assert.deepEqual(out[2], day2[2]); assert.ok(out[0].x > out[1].x === day2[0].x > day2[1].x && out[0].y > out[1].y === day2[0].y > day2[1].y, '誰在誰的哪一邊沒有變');
  // 全部在同一個地方、擠在角落、一天十二站：都分得開，每次算出來的都一樣
  for (const a of [[0, 0, 0, 0, 0].map((_, i) => pt(100, 80, i)), [0, 1, 2, 3].map(i => pt(16, 16, i)), Array.from({ length: 12 }, (_, i) => pt(170 + (i % 4), 70 + (i % 3), i))]) { const b = apart(a, 25, 358, 156, 16); assert.ok(near(b) >= 22, `${a.length} 站，最近的只隔 ${near(b)}`); assert.ok(b.every(p => p.x >= 16 && p.x <= 342 && p.y >= 16 && p.y <= 140)); assert.deepEqual(apart(a, 25, 358, 156, 16), b); }
});

test('旅途中：現在在哪一站、接下來去哪、還有幾分鐘；今天走完就講明天的', () => {
  const t = tainan(), day2 = t.days[1].slots.map(s => [s.name, s.time]); assert.deepEqual(day2.map(x => x[1]), ['10:00–11:15', '11:25–12:40', '18:00–20:30'], '範例改了，下面的時間要跟著改');
  const a = here(t, at('2027-03-13T10:30:00'))!; assert.equal(a.day, 2); assert.equal(a.now?.name, '安平古堡'); assert.equal(a.now?.till, '11:15'); assert.equal(a.next?.sel, '#s2-2'); assert.equal(a.next?.key, '2-1'); assert.equal(a.next?.at, '11:25'); assert.equal(a.left, 55); assert.equal(typeof a.next?.lat, 'number');
  const b = here(t, at('2027-03-13T14:00:00'))!; assert.equal(b.now, undefined, '兩站中間'); assert.equal(b.next?.name, '花園夜市'); assert.equal(b.left, 240);
  const c = here(t, at('2027-03-13T21:00:00'))!; assert.equal(c.late, true); assert.equal(c.now, undefined); assert.match(c.next!.sel, /^#[sr]3-1$/); assert.equal(c.left, undefined);
  const last = here(t, at('2027-03-14T23:50:00'))!; assert.equal(last.day, 3); assert.equal(last.next, undefined); assert.equal(last.late, undefined);
  assert.equal(here(t, at('2027-03-11T23:59:00')), null, '還沒出發'); assert.equal(here(t, at('2027-03-15T00:01:00')), null, '回來了'); assert.equal(here({ ...t, startDate: undefined, days: t.days.map(({ date, ...d }) => d) } as Trip, at('2027-03-13T10:00:00')), null, '沒有日期');
});
test('旅途中：訂好的車票照時間排進來，沒寫時間的站跳過，過半夜的那一站接得起來', () => {
  const t = applyOp(null, { reset: true, value: { title: '東京 2 天', startDate: '2027-04-01', days: [{ slots: [{ name: '甲', time: '09:00–10:00' }, { name: '沒寫時間' }, { name: '居酒屋', time: '22:30–01:00' }] }, { slots: [{ name: '沒寫時間' }] }], transport: { booked: [{ label: '新幹線', date: '2027-04-01', time: '14:00–16:30' }, { label: '沒寫時間的票', date: '2027-04-01' }] } } })!.trip;
  assert.deepEqual([here(t, at('2027-04-01T12:00:00'))!.next].map(x => [x!.sel, x!.name, x!.key, x!.at]), [['#r1-1', '新幹線', undefined, '14:00']]); const ride = here(t, at('2027-04-01T15:00:00'))!; assert.equal(ride.now?.name, '新幹線'); assert.equal(ride.next?.name, '居酒屋');
  const late = here(t, at('2027-04-01T23:30:00'))!; assert.equal(late.now?.name, '居酒屋'); assert.equal(late.now?.till, '01:00'); assert.equal(late.next, undefined, '明天沒有寫時間的站，就不講'); assert.equal(late.late, undefined);
});
test('旅途中過了半夜：昨晚的還沒走完就先講昨晚的，走完才換成今天；最後一晚的半夜班機也講得到', () => {
  const t = applyOp(null, { reset: true, value: { title: '東京 2 天', startDate: '2027-04-01', days: [{ slots: [{ name: '打錯的', time: '14:00–13:00' }, { name: '夜市', time: '23:00–01:30' }, { name: '夜車', time: '01:50' }] }, { slots: [{ name: '早餐', time: '09:00–10:00' }, { name: '居酒屋', time: '22:00–23:00' }, { name: '去機場', time: '00:40–01:30' }] }] } })!.trip;
  const say = (iso: string) => { const h = here(t, at(iso)); return h && [h.day, h.now && `${h.now.name} 到 ${h.now.till}`, h.next && `${h.next.at} ${h.next.name}`, h.left, h.late]; };
  assert.deepEqual(say('2027-04-01T23:50:00'), [1, '夜市 到 01:30', '01:50 夜車', 120, undefined]); assert.deepEqual(say('2027-04-02T00:01:00'), [1, '夜市 到 01:30', '01:50 夜車', 109, undefined]); assert.deepEqual(say('2027-04-02T01:40:00'), [1, undefined, '01:50 夜車', 10, undefined]);
  assert.deepEqual(say('2027-04-02T02:00:00'), [1, '夜車 到 02:50', '09:00 早餐', 420, undefined], '沒寫到幾點的算一個小時；還在昨晚的車上，講的是第 1 天；今天的早餐不能說是明天'); assert.deepEqual(say('2027-04-02T03:00:00'), [2, undefined, '09:00 早餐', 360, undefined], '起訖寫反的不能算到隔天下午');
  assert.deepEqual(say('2027-04-03T00:01:00'), [2, undefined, '00:40 去機場', 39, undefined]); assert.equal(say('2027-04-03T01:31:00'), null, '回來了');
  // 行程頁自己的腳本看的時間：同一刻，兩邊算的是同一天
  const clock = (iso: string) => { const d = clockOf(t, at(iso)); return [todayISO(d), d.getHours() * 60 + d.getMinutes()]; };
  assert.deepEqual(clock('2027-04-02T00:01:00'), ['2027-04-01', 1441]); assert.deepEqual(clock('2027-04-03T00:01:00'), ['2027-04-02', 1441]); assert.deepEqual(clock('2027-04-02T03:00:00'), ['2027-04-02', 180]); assert.deepEqual(clock('2027-04-01T23:50:00'), ['2027-04-01', 1430]);
});
test('旅途中過了半夜：住到七點、五點半去看日出，人出門了就是今天，兩邊要一起換', () => {
  const t = applyOp(null, { reset: true, value: { title: '阿里山 2 天', startDate: '2027-04-01', days: [{ slots: [{ name: '晚餐', time: '18:00–19:00' }, { name: '民宿', time: '22:00–07:00' }] }, { slots: [{ name: '日出', time: '05:30–06:30' }, { name: '早餐', time: '08:00–09:00' }] }] } })!.trip;
  const say = (iso: string) => { const h = here(t, at(iso))!, d = clockOf(t, at(iso)); return [h.day, h.now?.name, h.next?.name, todayISO(d).slice(-2)]; };
  assert.deepEqual(say('2027-04-02T00:30:00'), [1, '民宿', '日出', '01']); assert.deepEqual(say('2027-04-02T05:29:00'), [1, '民宿', '日出', '01']); assert.deepEqual(say('2027-04-02T05:45:00'), [2, '日出', '早餐', '02']); assert.deepEqual(say('2027-04-02T06:45:00'), [2, undefined, '早餐', '02'], '日出看完了，不會又說人在民宿');
});

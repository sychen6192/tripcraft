import assert from 'node:assert/strict';
import test from 'node:test';
import { addSlot, dayLabel, editSlot, fitDay, moveSlot, removeSlot } from '../shared/edit.ts';
import { applyOp, check, type Op, type Trip } from '../shared/trip.ts';
import { sample } from './mock-llm.ts';

const go = (t: Trip, ops: Op[]) => ops.reduce((x, o) => applyOp(x, o)!.trip, t);
const trip = (...slots: [string, string, number?][]) => applyOp(null, { reset: true, value: { title: '測試 2 天', startDate: '2027-03-12', days: [{ slots: slots.map(([name, time, lng = 120.2]) => ({ name, time, lat: 23, lng, openingHours: '全天開放', transport: { mode: '捷運', duration: '10 分鐘', fare: 'NT$20' } })) }, { slots: [{ name: '丁', time: '10:00–11:00', lat: 23, lng: 120.3 }] }] } })!.trip;
const show = (t: Trip, n = 1) => t.days[n - 1].slots.map(s => `${s.name} ${s.time}`);

test('換順序：每個時段照舊、換人去，撞到的往後推；只有上一站換了的才重算交通', () => {
  const t = trip(['甲', '10:00–11:30'], ['乙', '13:00–14:00', 120.205], ['丙', '15:00–17:00', 120.21]), r = go(t, moveSlot(t, 1, 2, 1));
  assert.deepEqual(show(r), ['甲 10:00–11:30', '丙 13:00–15:00', '乙 15:10–16:10']); const [a, c, b] = r.days[0].slots;
  assert.equal(a.transport.fare, 'NT$20', '第一站沒動'); assert.equal(c.transport.mode, '步行'); assert.equal(c.transport.fare, undefined, '舊的票價不能留在新的路線上'); assert.match(b.transport.duration, /約 \d 分鐘/); assert.deepEqual(moveSlot(t, 1, 1, 1), []);
  const f = go(t, moveSlot(t, 1, 2, 0)); assert.deepEqual(show(f), ['丙 10:00–12:00', '甲 13:00–14:30', '乙 15:00–16:00']); assert.equal(f.days[0].slots[0].transport, undefined, '變成第一站就沒有上一站可以過來');
});
test('搬到別天、拿掉、加一站', () => {
  const t = trip(['甲', '10:00–11:30'], ['乙', '13:00–14:00']), r = go(t, moveSlot(t, 1, 0, 1, 2));
  assert.deepEqual(show(r), ['乙 13:00–14:00'], '剩下的時間不動'); assert.equal(show(r, 2)[0], '丁 10:00–11:00'); assert.match(show(r, 2)[1], /^甲 11:\d5–1[23]:/); assert.match(r.days[1].slots[1].transport.mode, /計程車/);
  assert.deepEqual(show(go(t, removeSlot(t, 1, 0))), ['乙 13:00–14:00']); assert.equal(go(t, removeSlot(t, 1, 0)).days[0].slots[0].transport, undefined); assert.deepEqual(removeSlot(t, 1, 9), []);
  const a = go(t, addSlot(t, 1, { name: '新的', lat: 23, lng: 120.2 })); assert.match(show(a)[2], /^新的 14:05–15:05/); assert.deepEqual(check(a).errors, []); assert.deepEqual(addSlot(t, 1, { name: ' ' }), []);
  const empty = go(t, removeSlot(t, 2, 0)); assert.equal(show(go(empty, addSlot(empty, 2, { name: '早餐', lat: 23, lng: 120.2 })), 2)[0], '早餐 10:00–11:00');
});
test('改時間：依時間重排、後面撞到的往後推；只改說明就什麼都不動', () => {
  const t = trip(['甲', '10:00–11:30'], ['乙', '13:00–14:00'], ['丙', '15:00–17:00']);
  assert.deepEqual(show(go(t, editSlot(t, 1, 0, { time: '10:00–13:30' }))), ['甲 10:00–13:30', '乙 13:40–14:40', '丙 15:00–17:00']);
  assert.deepEqual(show(go(t, editSlot(t, 1, 2, { time: '08:00–09:00' }))), ['丙 08:00–09:00', '甲 10:00–11:30', '乙 13:00–14:00']);
  const n = go(t, editSlot(t, 1, 1, { review: '看夕陽' })); assert.deepEqual(show(n), show(t)); assert.equal(n.days[0].slots[1].review, '看夕陽'); assert.equal(n.days[0].slots[1].transport.fare, 'NT$20');
  assert.equal(go(n, editSlot(n, 1, 1, { review: '' })).days[0].slots[1].review, undefined); assert.deepEqual(editSlot(t, 1, 1, { name: '' }), []);
  const p = go(t, editSlot(t, 1, 1, { name: '新地方', lat: 23, lng: 120.21 })); assert.equal(p.days[0].slots[1].transport.mode, '步行', '換了地點，過去和離開都要重算'); assert.equal(p.days[0].slots[2].transport.fare, undefined);
  // 打開編輯之後別人搬動過：認名字，不是認第幾個；已經被拿掉就不改
  const moved = go(t, moveSlot(t, 1, 1, 0)); assert.equal(go(moved, editSlot(moved, 1, 1, { review: 'x' }, '乙')).days[0].slots[0].review, 'x'); assert.deepEqual(editSlot(go(t, removeSlot(t, 1, 1)), 1, 1, { review: 'x' }, '乙'), []);
});
test('吃飯時間會讓開；沒寫時間的不替他編；查到真的路線後時間不夠就往後推', () => {
  const t = trip(['甲', '10:00–11:30'], ['乙', '13:30–14:00']); t.days[0].dining = [{ meal: '午餐', place: '店', time: '12:00' }];
  assert.deepEqual(show(go(t, editSlot(t, 1, 0, { time: '10:00–12:10' }))), ['甲 10:00–12:10', '乙 13:30–14:00']); assert.match(show(go(t, addSlot(t, 1, { name: '新', lat: 23, lng: 120.2 }, 1)))[1], /^新 (1[3-9]):/);
  const u = trip(['甲', ''], ['乙', '13:00']); assert.deepEqual(show(go(u, moveSlot(u, 1, 1, 0))).map(s => s.trim()), ['乙 13:00', '甲 undefined']);
  const d = structuredClone(t.days[0]); d.slots[1].transport.duration = '約 40 分鐘'; d.slots[0].time = '10:00–13:00'; assert.equal(fitDay(d).slots[1].time, '13:40–14:10'); assert.equal(dayLabel(t, 2), '第 2 天（3/13）');
});
test('範例行程隨便拖，檢核都不會多出衝突以外的錯', () => {
  const t = sample(); for (let n = 1; n <= t.days.length; n++) for (let i = 0; i < t.days[n - 1].slots.length; i++) for (let to = 0; to < t.days[n - 1].slots.length; to++) { const r = go(t, moveSlot(t, n, i, to)); assert.equal(r.days[n - 1].slots.length, t.days[n - 1].slots.length); assert.equal(check(r).errors.filter(e => /時間軸亂了|period/.test(e)).length, 0, `${n} ${i} ${to}`); assert.ok(r.days[n - 1].slots.every(s => t.days[n - 1].slots.find((x: any) => x.name === s.name)!.photo === s.photo)); }
});

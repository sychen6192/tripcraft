import assert from 'node:assert/strict';
import test from 'node:test';
import { slim, textOf } from '../shared/chat.ts';
import { OpsStream } from '../shared/ops-stream.ts';
import { applyOp, check, plain, Turn, type Op } from '../shared/trip.ts';
import { sample } from './mock-llm.ts';

const day = (name = '赤崁樓', extra = {}) => ({ slots: [{ name, period: 'morning', time: '09:00–10:00', lat: 22.9975, lng: 120.2025, ...extra }] });

test('applyOp 不改動原本的行程，日期從出發日推算', () => {
  const a = applyOp(null, { set: 'startDate', value: '2027-01-30' })!.trip, frozen = JSON.stringify(a);
  let b = applyOp(a, { set: 'day', n: 1, value: day() })!.trip; b = applyOp(b, { set: 'day', n: 2, value: day('安平') })!.trip; b = applyOp(b, { set: 'day', n: 3, value: day('奇美') })!.trip;
  assert.equal(JSON.stringify(a), frozen);
  assert.deepEqual(b.days.map(d => d.date), ['2027-01-30', '2027-01-31', '2027-02-01']);
  const c = applyOp(b, { remove: 'day', n: 2 })!.trip;
  assert.deepEqual(c.days.map(d => [d.slots[0].name, d.date]), [['赤崁樓', '2027-01-30'], ['奇美', '2027-01-31']]);
  assert.equal(applyOp(c, { insert: 'day', n: 1, value: day('新') })!.trip.days[0].slots[0].name, '新');
  assert.equal(applyOp(b, { set: 'dayCount', value: 1 })!.trip.days.length, 1);
});
test('壞資料收斂掉，不會讓畫面炸掉', () => {
  const t = new Turn(null);
  t.apply({ set: 'startDate', value: '不是日期' }); t.apply({ set: 'theme', value: '彩虹' }); t.apply({ set: 'preTrip', value: '亂填' });
  t.apply({ set: 'day', n: 1, value: day('x', { lat: '22.99', lng: 'abc', actionLink: { url: 'https://fake' }, photo: 'https://fake/x.jpg', transport: '走路' }) });
  t.apply({ set: 'reminders', value: [{ item: 'ok', leadDays: '7' }, { item: '壞', leadDays: 'x' }, 'y'] });
  const s = t.trip!.days[0].slots[0];
  assert.equal(s.lat, 22.99); assert.ok(!('lng' in s) && !('photo' in s) && !('actionLink' in s)); assert.equal(s.transport.mode, '走路');
  assert.deepEqual(t.trip!.reminders, [{ item: 'ok', leadDays: 7 }]);
  assert.ok(!t.trip!.startDate && !t.trip!.theme && !t.trip!.preTrip);
  for (const bad of [{ set: '__proto__', value: 1 }, { set: 'day', n: 0, value: {} }, { set: 'day', n: 1, value: 'x' }, { remove: 'day', n: 9 }]) assert.equal(applyOp(t.trip, bad as Op), null);
});
test('同一天的順序寫反，直接依時間排好；可能跨夜的不動', () => {
  const slots = (...t: string[]) => ({ slots: t.map(time => ({ name: time, time, lat: 23, lng: 120 })) }), times = (v: object) => { const r = applyOp(null, { set: 'day', n: 1, value: v })!; return [r.sorted, r.trip.days[0].slots.map(s => s.time)]; };
  assert.deepEqual(times(slots('13:00–15:00', '11:00–12:30', '18:00')), [true, ['11:00–12:30', '13:00–15:00', '18:00']]);
  assert.deepEqual(times(slots('09:00', '18:00')), [false, ['09:00', '18:00']]);
  assert.deepEqual(times(slots('20:00–23:00', '00:30–02:00')), [false, ['20:00–23:00', '00:30–02:00']]);
});
test('對話只留真正要說的，工具之間的自言自語不留', () => {
  const t = (text: string) => ({ type: 'text' as const, text }), tool = { type: 'tool-set_day', toolCallId: 'a', state: 'input-available', input: {} } as any, m = (...parts: any[]) => ({ id: 'x', role: 'assistant' as const, parts });
  assert.equal(textOf(m(t('先查一下。'), tool, t('再查一下。'), tool, t('排好了。'))), '排好了。');
  assert.equal(textOf(m(t('先查一下。'), tool)), '先查一下。', '還在跑的時候先留著，畫面才不會空白');
  assert.equal(textOf(m(t('先查。'), tool, t('排好了。'), { type: 'data-pass', data: 1 }, tool, t('夜市換到週六。'))), '排好了。\n\n夜市換到週六。');
  assert.equal(textOf(m(t('自言自語</think>第一段。'), t('第二段。'))), '第一段。\n\n第二段。');
  assert.deepEqual(slim([m(t('先查一下。'), tool, t('排好了。'), { type: 'data-did', data: '第 2 天' })])[0].parts, [t('排好了。'), { type: 'data-did', data: '第 2 天' }]);
});
test('改出發日會重算日期，檢核抓得到公休衝突', () => {
  const t = applyOp(sample(), { set: 'startDate', value: '2026-11-09' })!.trip, e = check(t).errors;
  assert.ok(e.some(x => x.includes('花園夜市')), String(e)); assert.match(plain(e[0]), /^第 \d 天/);
  assert.equal(check(sample()).errors.length, 0);
});
test('OpsStream：任意切點都一樣，標籤不會閃出來，沒收尾的也能用', () => {
  const full = '排好了。\n<trip-ops>\n{"set":"title","value":"有 { 和 \\" 的標題"}\n{"set":"day","n":1,"value":{"slots":[]}}\n</trip-ops>';
  for (const step of [1, 7, 40, 999]) {
    const got: Op[] = [], s = new OpsStream(o => got.push(o)); let prose = '';
    for (let i = step; i < full.length + step; i += step) { prose = s.feed(full.slice(0, i)); assert.ok(!prose.includes('<')); }
    prose = s.feed(full, true); assert.equal(prose, '排好了。'); assert.equal(got.length, 2);
  }
  const got: Op[] = [], s = new OpsStream(o => got.push(o)); s.feed('<trip-ops>\n{"set":"title",\n"value":"A",}\n{"set":"day","n":1,"value":{"slo', true);
  assert.equal(got.length, 1); assert.ok(s.inside);
});

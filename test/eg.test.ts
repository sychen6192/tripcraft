import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renew } from '../shared/eg.ts';
import { addDays, check } from '../shared/trip.ts';
import { sample } from './mock-llm.ts';

const week = (iso: string) => new Date(iso).getUTCDay(), SAMPLES = ['tainan-3d2n', 'okinawa-4d3n'];

test('範例：這十年哪天打開，都沒有「已經過了」，也沒有衝突；星期幾不變，季節差不到四天', () => {
  for (const f of SAMPLES) {
    const t = sample(f), was = JSON.stringify(t);
    for (let d = '2026-12-28'; d < '2037-01-01'; d = addDays(d, 5)) {
      const x = renew(t, d), { errors, warnings } = check(x, d), near = Date.parse(x.startDate!) - Date.parse(x.startDate!.slice(0, 4) + t.startDate!.slice(4));
      assert.deepEqual([errors, warnings.filter(w => /已經過了|不在行程期間|開放/.test(w))], [[], []], `${f} ${d}`); assert.equal(week(x.startDate!), week(t.startDate!)); assert.ok(Math.abs(near) < 4 * 86400_000, `${d} ${x.startDate}`); assert.ok(x.startDate! < addDays(d, 366 + 70), `${d} ${x.startDate}`);
      assert.deepEqual(x.days.map(y => y.date), t.days.map((_: unknown, i: number) => addDays(x.startDate!, i))); assert.equal(x.researchedAt, t.researchedAt, '哪天查的不能改');
      // 內文寫到的都是這一趟的日子
      for (const [, m, n] of JSON.stringify([x.reminders, x.transport]).matchAll(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g)) assert.ok(x.days.some(y => +y.date!.slice(5, 7) === +m && +y.date!.slice(8) === +n), `${f} ${d} ${m}/${n}`);
    }
    assert.equal(JSON.stringify(t), was, '原本那份不能動到');
  }
});

test('範例：還沒過就是原本那一份，一個字都不動；第一件待辦的期限過了才挪', () => {
  const t = sample('okinawa-4d3n'); assert.equal(renew(t, '2027-01-03'), t); assert.equal(renew(t, '2027-01-04').startDate, '2028-03-02'); const u = sample(); assert.equal(renew(u, '2027-01-26'), u); assert.equal(renew(u, '2027-01-27').startDate, '2028-03-10');
});

test('範例：內文寫到的日子跟著換，一號開賣的票還是一號，那時候早就完工的不提', () => {
  const o = renew(sample('okinawa-4d3n'), '2027-06-15'), t = renew(sample(), '2027-06-15'), lead = (x: typeof o, i: number) => addDays(x.reminders[i].date ?? x.startDate, -x.reminders[i].leadDays);
  assert.equal(o.reminders[0].item, '首里城正殿時段票，訂 3/5 上午 10 點前後'); assert.equal(o.reminders[0].date, '2028-03-05'); assert.equal(lead(o, 0), '2028-01-01'); assert.match(o.preTrip.ticketTip, /三月的票 2028\/1\/1 開賣/); assert.match(o.reminders[2].item, /3\/3 早上八點取車、3\/5 早上八點還車/); assert.match(o.transport.candidates[2].note, /^3\/5 早上八點還/);
  assert.equal(t.reminders[1].item, '高鐵 3/10 去程、3/12 回程（早鳥票限量）'); assert.equal(lead(t, 1), '2028-02-11');
  const said = JSON.stringify([o, t]); assert.doesNotMatch(said, /施工到 3\/31|2027 下半年才完工/); assert.match(said, /大修到 2025 年底才完工/); assert.match(said, /2027 年 2 月起沖繩住宿加收/); assert.equal(o.days[1].tips.length, 2); assert.equal(t.tips.length, 4);
});

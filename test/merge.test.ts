import assert from 'node:assert/strict';
import test from 'node:test';
import { addSlot, editSlot, moveSlot, removeSlot } from '../shared/edit.ts';
import { flat, merge, seen } from '../shared/merge.ts';
import { act, applyOp, sum, type Day, type Op, type Slot, type Trip } from '../shared/trip.ts';

let s = 7; const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)], two = (n: number) => String(n).padStart(2, '0');
const NAMES = ['飯店', '甲', '乙', '丙', '丁', '戊', '己']; let fresh = 0;
const slot = (i: number, name: string): Slot => ({ name, time: `${two(8 + i * 2)}:00–${two(9 + i * 2)}:00`, lat: 23 + rnd() / 50, lng: 120.2 + rnd() / 50, closedDays: '無', ...(i && { transport: { mode: pick(['步行', '捷運', '公車']), duration: `約 ${5 + Math.floor(rnd() * 20)} 分鐘` } }), ...(rnd() < .4 && { review: '原本的說明' + i }) });
const day = (theme: string): Day => ({ theme, slots: Array.from({ length: 1 + Math.floor(rnd() * 6) }, (_, i) => slot(i, pick(NAMES))) });
const trip = (): Trip => applyOp(null, { reset: true, value: { title: '測試', startDate: '2027-03-12', days: ['老街', '海邊', '山上'].map(day) } })!.trip;
/** 手動改一下第 n 天，回那幾個 Op */
const hand = (t: Trip, n: number): Op[] => {
  const d = t.days[n - 1], i = Math.floor(rnd() * d.slots.length), x = rnd(); if (!d.slots.length || x < .35) return addSlot(t, n, { name: '新' + ++fresh, lat: 23.01, lng: 120.21 }, Math.floor(rnd() * (d.slots.length + 1)));
  return x < .5 ? removeSlot(t, n, i) : x < .7 ? moveSlot(t, n, i, Math.floor(rnd() * d.slots.length)) : x < .85 ? editSlot(t, n, i, { review: '改過 ' + ++fresh }) : editSlot(t, n, i, { time: `${two(8 + Math.floor(rnd() * 10))}:30–${two(19)}:30` });
};
const names = (d: Day) => d.slots.map(x => x.name!), sorted = (a: string[]) => [...a].sort(), less = (a: string[], b: string[]) => { const r = [...a]; for (const x of b) { const i = r.indexOf(x); if (i >= 0) r.splice(i, 1); } return r; };
const play = (t: Trip, ops: Op[]) => ops.reduce((x, o) => applyOp(x, o)?.trip ?? x, t);
/** 一個人在自己那台改幾下，回送出去的 Op 和他看到的 */
const work = (t: Trip, n: number, times: number) => { const sent: Op[] = []; for (let i = 0; i < times; i++) for (const o of hand(t, n)) { t = act(t, o)!.trip; sent.push(o); } return { sent, t }; };

test('沒有人同時改：帶著「原本的樣子」跟不帶，結果一模一樣。手動的、整天重寫的都是', () => {
  for (let i = 0; i < 3000; i++) {
    const t = trip(), n = 1 + Math.floor(rnd() * 3), ops = rnd() < .7 ? hand(t, n) : [{ set: 'day', n, value: day(pick(['老街', '海邊', '換主題'])) } as Op]; let a = t, b = t;
    for (const o of ops) { a = applyOp(a, structuredClone(o))!.trip; const r = act(b, o)!; assert.ok((o as any).was, '有記下原本的樣子'); assert.equal(flat(applyOp(b, o)!.trip), flat(r.trip)); b = r.trip; } assert.equal(flat(b), flat(a), JSON.stringify(ops));
  }
});
test('兩個人同時改同一天：各自加的都在、拿掉的都不在、沒有變兩份；只有一邊動過的說明留著', () => {
  for (let i = 0; i < 3000; i++) {
    const t = trip(), a = work(t, 2, 1 + Math.floor(rnd() * 3)), b = work(t, 2, 1 + Math.floor(rnd() * 3)), got = play(a.t, b.sent), was = names(t.days[1]), A = names(a.t.days[1]), B = names(b.t.days[1]), why = JSON.stringify({ was, A, B, 結果: names(got.days[1]), 甲送: a.sent, 乙送: b.sent }).slice(0, 3000);
    const gone = less(was, A), gone2 = less(was, B); assert.deepEqual(sorted(names(got.days[1])), sorted([...was.filter((x, k) => { const nth = was.slice(0, k).filter(y => y === x).length, left = was.filter(y => y === x).length - Math.max(gone.filter(y => y === x).length, gone2.filter(y => y === x).length); return nth < left; }), ...less(A, was), ...less(B, was)]), why);
    const note = (d: Day) => new Map(d.slots.map(x => [x.name!, x.review])), [w, x, y, z] = [t, a.t, b.t, got].map(q => note(q.days[1])); for (const k of new Set(was)) if (was.filter(q => q === k).length === 1 && z.has(k)) assert.equal(z.get(k), y.get(k) !== w.get(k) ? y.get(k) : x.get(k), why);
    const at = got.days[1].slots.map(q => q.time!); if (at.every(x => x >= '05' && x.slice(6) > x.slice(0, 5))) /* 沒有排到半夜 */ assert.deepEqual(at, sorted(at), '照時間排'); assert.equal(got.days.length, 3); assert.equal(flat(got.days[0]), flat(t.days[0]), '別天沒動');
  }
});
test('同一天：他加一站的時候我拿掉另一站；兩個人加在同一個時間，後面的往後推，交通照新的上一站估', () => {
  const t = applyOp(null, { reset: true, value: { title: '台南', startDate: '2027-03-12', days: [{ theme: '老街', slots: [['赤崁樓', '09:00–10:00'], ['林百貨', '10:30–12:00'], ['大東夜市', '18:00–20:00']].map(([name, time], i) => ({ name, time, lat: 23, lng: 120.2 + i / 500, transport: { mode: '捷運', duration: '10 分鐘' } })) }] } })!.trip;
  const one = (o: Op[]) => { act(t, o[0]); return o[0]; }, show = (x: Trip) => x.days[0].slots.map(q => `${q.name} ${q.time}`);
  const add = (name: string) => one(addSlot(t, 1, { name, lat: 23, lng: 120.21 })), r = play(t, [add('孔廟'), one(removeSlot(t, 1, 0)), add('神農街')]);
  assert.deepEqual(show(r), ['林百貨 10:30–12:00', '大東夜市 18:00–20:00', '孔廟 20:10–21:10', '神農街 21:15–22:15']); const [a, , c, d] = r.days[0].slots; assert.equal(a.transport, undefined, '變成第一站'); assert.equal(c.transport.mode, '步行'); assert.equal(d.transport.mode, '步行', '上一站從大東夜市變成孔廟');
  // 兩個人都加了同一個地方，只留一個；一個改名、一個改時間，不會變成兩站
  assert.equal(show(play(t, [add('孔廟'), add('孔廟')])).length, 4); assert.deepEqual(play(t, [one(editSlot(t, 1, 1, { name: '林百貨頂樓' })), one(editSlot(t, 1, 1, { time: '11:00–12:30' }))]).days[0].slots.map(q => q.name), ['赤崁樓', '林百貨頂樓', '大東夜市']);
});
test('有人加了一天、拿掉一天：別人改的還是原本那一天；兩個人都拿掉同一天，只少一天', () => {
  const t = trip(), edit = () => { const o = addSlot(t, 3, { name: '山上的店', lat: 23, lng: 120.2 })[0]; act(t, o); return o; }, drop = (n: number) => { const o: Op = { remove: 'day', n }; act(t, o); return o; }, where = (x: Trip) => x.days.map(d => `${d.theme}${names(d).includes('山上的店') ? '＋' : ''}`).join('、');
  assert.equal(where(play(t, [edit()])), '老街、海邊、山上＋'); assert.equal(where(play(t, [drop(1), edit()])), '海邊、山上＋'); assert.equal(where(play(t, [{ insert: 'day', n: 1, value: day('先休息') }, edit()])), '先休息、老街、海邊、山上＋');
  assert.equal(where(play(t, [drop(2), drop(2)])), '老街、山上'); assert.equal(where(play(t, [drop(1), drop(2)])), '山上', '第二天變成第一天了，拿掉的還是海邊'); assert.equal(where(play(t, [{ remove: 'day', n: 2 }, { remove: 'day', n: 2 }])), '老街', '舊的頁面沒帶，照原本的');
});
test('復原：沒有別人動過才算數；自己送過的再送一次也認得', () => {
  const t = trip(), a = addSlot(t, 1, { name: '多的', lat: 23, lng: 120.2 })[0], after = act(t, a)!.trip, back: Op = { reset: true, value: t, on: sum(after) }, other = addSlot(t, 3, { name: '旅伴加的', lat: 23, lng: 120.2 })[0]; act(t, other);
  assert.equal(flat(play(t, [a, back])), flat(t)); const r = play(t, [other, a, back]); assert.ok(names(r.days[2]).includes('旅伴加的'), '不能把旅伴的一起退掉'); assert.ok(names(r.days[0]).includes('多的')); assert.equal(applyOp(r, back), null);
  assert.equal(sum({ ...after, brief: { who: ['長輩'] } as any, doubt: ['多的'] }), sum(after), '條件不算'); assert.equal(sum(JSON.parse(flat(after))), sum(after), '欄位的順序不算');
});
test('外面送來奇怪的 was：不能壞掉，也不能趁機改別的', () => {
  const t = trip(), value = { theme: '老街', slots: [{ name: '甲', time: '09:00–10:00' }] }, plain = flat(applyOp(t, { set: 'day', n: 1, value })!.trip);
  for (const was of ['x', [], [[]], [[1]], [['a'], 'b'], {}, null, Array(200).fill(['a']), [Array(99).fill('a')]]) assert.equal(flat(applyOp(t, { set: 'day', n: 1, value, was } as any)!.trip), plain);
  const r = applyOp(t, { set: 'day', n: 1, value, was: [['老街', '__proto__', 'slots', 'date'], ...t.days[0].slots.map(x => [x.name!, '__proto__', 'constructor', 'name', 'toString'])] } as any)!.trip; assert.ok(r.days[0].slots.every(x => typeof x.name === 'string' && Object.getPrototypeOf(x) === Object.prototype)); assert.equal(r.days[0].date, '2027-03-12');
  // 模型漏寫 slots、寫成別的東西：跟以前一樣當作空的一天，不能丟錯
  for (const value of [{ theme: '休息' }, { theme: '休息', slots: null }, { theme: '休息', slots: '沒有' }]) { const o = { set: 'day', n: 1, value } as Op, x = act(t, o)!.trip; assert.equal(flat(applyOp(t, o)!.trip), flat(x)); assert.equal(flat(x), flat(applyOp(t, { set: 'day', n: 1, value })!.trip)); }
  const d = t.days[0]; assert.equal(flat(merge(d, d, seen(d))), flat(d)); assert.equal((act(t, { set: 'title', value: '換名字', was: [['x']] } as any)!.trip as any).was, undefined);
});

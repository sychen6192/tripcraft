import assert from 'node:assert/strict';
import test from 'node:test';
import { balances, capHint, cash, clean, curOf, divide, guess, hints, howSplit, inBase, nowAt, people, rateText, rename, settle, shareOf, sumUp, toCSV, whenText, type Cost, type Paid, type Row, type Who } from '../shared/money.ts';
import type { Trip } from '../shared/trip.ts';
import { sample } from './mock-llm.ts';

let n = 0; const who = (id: string, name: string): Who => ({ k: 'who', id, name });
const cost = (x: Partial<Cost>): Cost => ({ k: 'cost', id: 'c' + ++n, name: '晚餐', amt: 100, cur: 'TWD', rate: 1, date: '2027-03-13', cat: 'food', by: 'me', to: ['me', 'mei', 'chen'], at: n, ...x });
const crew = [who('me', '我'), who('mei', '阿美'), who('chen', '小陳')];

test('三個人分、外幣、自己的：每個數字都對得起來', () => {
  const rows: Row[] = [...crew, cost({ name: '燒肉', amt: 12600, cur: 'JPY', rate: 0.21 }), cost({ name: '地鐵', amt: 2460, cur: 'JPY', rate: 0.21, by: 'mei', cat: 'ride' }), cost({ name: '藥妝', amt: 4980, cur: 'JPY', rate: 0.21, to: ['me'], mine: true, cat: 'shop' })];
  const b = balances(rows); assert.deepEqual([...b], [['me', 1592], ['mei', -538], ['chen', -1054]]);
  assert.deepEqual(settle(b), [{ from: 'chen', to: 'me', amt: 1054 }, { from: 'mei', to: 'me', amt: 538 }]);
  const s = sumUp(rows, 'me'); assert.equal(s.spent, 2100); assert.equal(s.all, 2646 + 517, '自己的不算進大家的'); assert.deepEqual(s.cats, [['shop', 1046], ['food', 882], ['ride', 172]]); assert.equal(sumUp(rows, 'mei').spent, 882 + 173);
  assert.equal(sumUp(rows, 'me', { cat: 'food' }).spent, 882); assert.equal(sumUp(rows, 'me', { from: '2027-03-14' }).spent, 0);
  // 還了就清掉；還多了會變成對方欠
  const paid: Paid = { k: 'paid', id: 'p1', from: 'mei', to: 'me', amt: 538, date: '2027-03-15', at: 9 }; assert.deepEqual(settle(balances([...rows, paid])), [{ from: 'chen', to: 'me', amt: 1054 }]);
  assert.deepEqual(settle(balances([...rows, { ...paid, amt: 600 }])).find(m => m.to === 'mei'), { from: 'chen', to: 'mei', amt: 62 });
});
test('除不盡：加起來一定等於總數，零頭算付錢的人；每人不同照比例', () => {
  assert.deepEqual([...divide(100, ['a', 'b', 'c'], 'b')], [['a', 33], ['b', 34], ['c', 33]]); assert.deepEqual([...divide(101, ['a', 'b', 'c'], 'x')], [['a', 34], ['b', 34], ['c', 33]]);
  assert.deepEqual([...divide(1000, ['a', 'b'], 'a', { a: 300, b: 700 })], [['a', 300], ['b', 700]]); assert.deepEqual([...divide(10, ['a', 'b'], 'a', { a: 0, b: 3 })], [['a', 0], ['b', 10]]); assert.deepEqual([...divide(9, ['a', 'b'], 'a', { a: 0, b: 0 })], [['a', 5], ['b', 4]]);
  let seed = 7; const rnd = (m: number) => (seed = (seed * 48271) % 2147483647) % m;
  for (let k = 0; k < 400; k++) { const ids = [...'abcdefg'].slice(0, 1 + rnd(7)), total = rnd(100000), parts = k % 2 ? Object.fromEntries(ids.map(i => [i, rnd(500)])) : undefined, d = divide(total, ids, ids[rnd(ids.length)], parts); assert.equal([...d.values()].reduce((a, b) => a + b, 0), total); assert.ok([...d.values()].every(v => v >= 0 && Number.isInteger(v))); }
});
test('結清：每個人都歸零，而且轉帳次數真的最少', () => {
  // 三個人是一組、兩個人是一組，只要轉三次；大的先還會變成四次
  const b = new Map([['a', 50], ['b', 30], ['c', -80], ['d', 45], ['e', -45]]); assert.equal(settle(b).length, 3);
  let seed = 11; const rnd = (m: number) => (seed = (seed * 48271) % 2147483647) % m;
  const fewest = (v: number[]): number => { const p = v.filter(x => x); if (!p.length) return 0; const [h, ...r] = p; let best = Infinity; r.forEach((x, i) => { if (h * x < 0) { const next = [...r]; next[i] = x + h; best = Math.min(best, 1 + fewest(next)); } }); return best; };
  for (let k = 0; k < 150; k++) {
    const size = 2 + rnd(5), v = Array.from({ length: size }, () => rnd(9) - 4); v[size - 1] -= v.reduce((x, y) => x + y, 0); const m = new Map(v.map((x, i) => ['p' + i, x])), moves = settle(m), left = new Map(m);
    for (const x of moves) { assert.ok(x.amt > 0); left.set(x.from, left.get(x.from)! + x.amt); left.set(x.to, left.get(x.to)! - x.amt); } assert.ok([...left.values()].every(x => x === 0), JSON.stringify(v)); assert.equal(moves.length, fewest(v), JSON.stringify(v));
  }
  const many = new Map(Array.from({ length: 21 }, (_, i) => ['p' + i, i === 20 ? -190 : i])); assert.ok(settle(many).length <= 20); assert.deepEqual(settle(new Map()), []);
});
test('收進來的資料：壞的不收，該補的補', () => {
  const ok = cost({}); assert.deepEqual(clean({ ...ok, junk: 1 }), ok);
  assert.equal((clean({ ...ok, amt: 12.345, cur: 'USD', rate: 32 }) as Cost).amt, 12.35); assert.equal((clean({ ...ok, amt: 12600.4, cur: 'JPY', rate: null }) as Cost).amt, 12600); assert.equal((clean({ ...ok, cur: 'JPY', rate: -1 }) as Cost).rate, null);
  assert.deepEqual((clean({ ...ok, mine: true, to: ['me', 'mei'] }) as Cost).to, ['me']); assert.equal((clean({ ...ok, name: ' ', cat: 'toString' }) as Cost).name, '其他'); assert.equal((clean({ ...ok, name: '長'.repeat(99) }) as Cost).name.length, 60);
  for (const bad of [null, 'x', { ...ok, id: '../x' }, { ...ok, amt: 0 }, { ...ok, amt: -5 }, { ...ok, amt: NaN }, { ...ok, amt: '100' }, { ...ok, date: '2027-02-30' }, { ...ok, to: [] }, { ...ok, by: 3 }, { ...ok, cur: 'yen' }, { k: 'who', id: 'a', name: '' }, { k: 'paid', id: 'a', from: 'x', to: 'x', amt: 1, date: '2027-03-01' }, { k: 'rate', id: 'rate:USD', cur: 'JPY', rate: 1, date: '2027-03-01' }, { k: 'cap', id: 'x', amt: 5 }, { k: 'zzz', id: 'a' }]) assert.equal(clean(bad), null, JSON.stringify(bad));
});
test('換人：手動加的名字其實是後來加入的那個人，帳全部接過去', () => {
  const rows: Row[] = [...crew, who('u9', '阿美'), cost({ id: 'x', by: 'mei', to: ['me', 'mei'], parts: { me: 40, mei: 60 } }), cost({ id: 'y', to: ['mei', 'u9'], parts: { mei: 30, u9: 70 } }), { k: 'paid', id: 'p', from: 'mei', to: 'u9', amt: 5, date: '2027-03-13', at: 1 }, { k: 'cap', id: 'cap:mei', amt: 9, mine: true }];
  const out = new Map(rename(rows, 'mei', 'u9').map(r => [r.id, r])); assert.deepEqual(out.get('mei'), { id: 'mei', gone: true }); assert.equal(out.has('u9'), false, '已經有這個人了，名字留他自己的');
  assert.deepEqual([(out.get('x') as Cost).by, (out.get('x') as Cost).to, (out.get('x') as Cost).parts], ['u9', ['me', 'u9'], { me: 40, u9: 60 }]); assert.deepEqual([(out.get('y') as Cost).to, (out.get('y') as Cost).parts], [['u9'], { u9: 100 }]); assert.deepEqual(out.get('p'), { id: 'p', gone: true }, '自己還自己，沒有意義'); assert.equal((out.get('cap:u9') as any).amt, 9);
  assert.deepEqual(rename([who('me', '我')], 'me', 'u1'), [{ id: 'me', gone: true }, who('u1', '我')]);
});
const abroad = (o: Partial<Trip> = {}): Trip => ({ title: '大阪', startDate: '2027-03-12', days: [{ date: '2027-03-12', slots: [{ name: '桃園機場', lat: 25.08, lng: 121.23, time: '07:00–09:00' }, { name: '道頓堀', lat: 34.6687, lng: 135.5013, time: '18:00–20:00' }] }, { date: '2027-03-13', slots: [{ name: '大阪城', lat: 34.6873, lng: 135.5262, time: '10:00–12:00' }], dining: [{ place: '燒肉', meal: '晚餐', time: '18:30–20:00' }], stay: { name: '難波的旅館' } }], ...o });
test('幣別照人在哪裡；出發前多半在台灣付', () => {
  assert.equal(curOf(sample(), '2027-03-13'), 'TWD'); assert.equal(curOf(abroad(), '2027-03-13'), 'JPY'); assert.equal(curOf(abroad(), '2027-02-01'), 'TWD'); assert.equal(curOf(abroad(), '2027-03-20'), 'TWD', '跨國的看不出來就當台幣'); assert.equal(curOf(null), 'TWD');
  assert.equal(curOf(abroad({ timezone: 'Europe/Paris', days: [{ date: '2027-03-12', slots: [{ name: '巴黎', lat: 48.85, lng: 2.35 }] }] }), '2027-03-12'), 'EUR'); assert.equal(curOf(abroad({ timezone: 'Asia/Bangkok', days: [{ date: '2027-03-12', slots: [{ name: '曼谷', lat: 13.75, lng: 100.5 }] }] }), '2027-03-12'), 'THB');
});
test('照行程先帶好名稱', () => {
  assert.deepEqual(nowAt(abroad(), '2027-03-13', 19 * 60), { name: '燒肉', cat: 'food' }); assert.deepEqual(nowAt(abroad(), '2027-03-13', 12 * 60 + 40), { name: '大阪城', cat: 'fun' }); assert.equal(nowAt(abroad(), '2027-03-13', 15 * 60), null); assert.equal(nowAt(abroad(), '2027-04-01', 600), null);
  assert.deepEqual(hints(abroad(), '2027-03-13').map(h => h.name), ['大阪城', '燒肉', '難波的旅館']); const t = sample(); assert.ok(hints(t, '2027-01-05').some(h => h.name.includes('高鐵') && h.cat === 'ride'), '出發前給預算裡的項目'); assert.ok(hints(t, t.days[0].date).length >= 3);
  for (const [s, c] of [['高鐵來回', 'ride'], ['松本清藥妝', 'shop'], ['赤崁樓門票', 'fun'], ['牛肉湯', 'food'], ['難波飯店', 'stay'], ['機票', 'ride'], ['計程車', 'ride'], ['小費', null]] as const) assert.equal(guess(s), c, s);
  assert.equal(whenText(abroad(), '2027-03-13'), '第 2 天　3/13'); assert.equal(whenText(abroad(), '2027-02-01'), '出發前　2/1'); assert.equal(whenText(abroad(), '2027-03-20'), '回來後　3/20');
  assert.equal(capHint({ days: [], budget: { total: '約 NT$6,500／人' } }), 6500); assert.equal(capHint({ days: [], budget: { total: '每人約 NT$ 12,000' } }), 12000); assert.equal(capHint(sample('okinawa-4d3n')), 24000, '有範圍就抓高的'); assert.equal(capHint({ days: [], budget: { total: '約 NT$2,800' } }), null, '沒講是不是一個人的就不猜');
});
test('講得清楚：金額、怎麼分、匯出的表', () => {
  assert.deepEqual([cash(12600, 'JPY'), cash(2646), cash(12.5, 'USD'), cash(12, 'EUR'), cash(-30), cash(5, 'XYZ')], ['¥12,600', 'NT$2,646', 'US$12.50', '€12', '-NT$30', 'XYZ 5']); assert.deepEqual([0.20365, 32.5, 0.0012531, 1, 0.21, 150.26].map(rateText), ['0.204', '32.5', '0.00125', '1', '0.21', '150.3']);
  const say = (x: Partial<Cost>) => howSplit(crew, cost(x), 'me'); assert.deepEqual([say({}), say({ by: 'mei', to: ['me', 'mei'] }), say({ mine: true, to: ['me'] }), say({ to: ['mei'] }), say({ by: 'mei', to: ['me'] }), say({ by: 'mei', to: ['chen'] }), say({ by: 'mei', to: ['mei'] }), say({ parts: { me: 1, mei: 2, chen: 3 } })], ['你付，3 人分', '阿美付，你、阿美分', '自己的', '你幫阿美付', '阿美幫你付', '阿美幫小陳付', '阿美自己付', '你付，3 人各自不同']);
  const csv = toCSV([...crew, cost({ name: '=1+1', amt: 90 }), cost({ name: '湯,麵', cur: 'JPY', rate: null })], 'me').split('\r\n'); assert.match(csv[0], /^\ufeff日期,項目.*我的份,阿美的份,小陳的份$/); assert.match(csv[1], /"'=1\+1"/, '不能變成 Excel 公式'); assert.match(csv[1], /,30,30,30$/); assert.match(csv[2], /"湯,麵",餐飲,JPY,100,,,/);
  assert.equal(inBase(cost({ cur: 'JPY', rate: null })), null); assert.equal(shareOf(cost({ cur: 'JPY', rate: null }), 'me'), 0); assert.equal(sumUp([cost({ cur: 'JPY', rate: null })], 'me').blank, 1); assert.deepEqual(people([], 'u1'), [{ k: 'who', id: 'u1', name: '我' }]);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { aboutMoney, answer, readTalk, resolve, sceneOf, talkPrompt } from '../shared/money-talk.ts';
import type { Cost, Row, Who } from '../shared/money.ts';
import { sample } from './mock-llm.ts';

const trip = sample('okinawa-4d3n'), D = '2027-03-05', who = (id: string, name: string): Who => ({ k: 'who', id, name }), crew: Row[] = [who('u1', '小明'), who('p_a', '阿美'), who('p_b', '小陳')];
const cost = (x: Partial<Cost>): Cost => ({ k: 'cost', id: 'c1', name: '過路費', amt: 2460, cur: 'JPY', rate: 0.21, date: D, cat: 'ride', by: 'p_a', to: ['u1', 'p_a', 'p_b'], at: 1, ...x });
/** 模型回了 raw 之後，帳本會怎麼變 */
function run(text: string, raw: string | object, rows: Row[] = crew, me = 'u1') { const { scene, ids } = sceneOf(rows, trip, me, D); scene.now = '岸本食堂 本店'; let n = 0; const t = readTalk(typeof raw === 'string' ? raw : JSON.stringify(raw), text)!; return { t, ...resolve(t, { rows, me, trip, scene, ids, text, newId: k => `${k}_new${++n}`, now: 100 }) }; }

test('一聽就知道是不是在講帳', () => {
  for (const s of ['晚餐 12600 我付，三個人分', '晚餐 1200', '計程車 850 元 阿美付的', '剛剛買了藥妝 4980 日圓，自己的', '我們到目前花了多少？', '誰要給誰多少錢', '剛剛那筆改成 900', '刪掉那筆', '預算還剩多少', '幫我記一筆 飲料 65', '門票一人 500，三個人分，我先刷卡', '早餐花了三百五', '阿美欠我多少', '加油 ¥3,200', '住宿 6400，我跟阿美平分', '3 個人分 900 的飲料', '結清一下', '昨天的拉麵 980 円我請客']) assert.equal(aboutMoney(s), true, s);
  for (const s of ['第二天改成 9 點出發', '台南三天兩夜，想吃小吃', '把晚餐換成 1000 元以內的', '住宿抓 2000 以下', '第二天太趕，少一站', '加一間咖啡廳', '門票多少錢？', '預算 15000，兩個人', '3/12 出發，兩個人', '高鐵 103 車次', '明天 10:30 集合', '出發日 2027-03-05', '加上赤崁樓 1 小時', '103 路公車要坐多久', '第一天下午想逛街', '自己開車，兩天一夜', '改成 4 個人', '電話 06-2205647']) assert.equal(aboutMoney(s), false, s);
});
test('給模型看的很短，沒有代號；帳用編號', () => {
  const { scene, ids } = sceneOf([...crew, cost({}), cost({ id: 'c2', name: '藥妝', amt: 4980, by: 'u1', to: ['u1'], mine: true, at: 2 })], trip, 'u1', D), p = talkPrompt(scene, '晚餐 5400 我付')[0].content;
  assert.deepEqual(scene.names, ['我', '阿美', '小陳']); assert.equal(scene.cur, 'JPY'); assert.deepEqual(ids, ['c1', 'c2']); assert.match(p, /1\. 03-05 過路費 JPY 2460 阿美付，3 人分/); assert.match(p, /今天 2027-03-05，第 2 天/); assert.doesNotMatch(p, /u1|p_a|c1/); assert.ok(p.length < 2000, String(p.length));
});
test('記一筆：幣別照所在地、沒說的照常理、數字要在原話裡', () => {
  const a = run('晚餐 12600 我付，三個人分', { add: [{ name: '晚餐', amount: 12600, currency: 'JPY', payer: '我', split: ['我', '阿美', '小陳'], category: '餐飲' }] }); assert.deepEqual(a.says, ['記好了：晚餐 ¥12,600，你付，3 人分']); assert.deepEqual(a.put, [{ k: 'cost', id: 'c_new1', name: '晚餐', amt: 12600, cur: 'JPY', rate: null, date: D, cat: 'food', by: 'u1', to: ['u1', 'p_a', 'p_b'], at: 100 }]);
  // 包在廢話和程式碼區塊裡、多一個逗號、數字寫成字串、少包一層
  assert.equal((run('5400 我付', '<think>嗯</think>好的，這是結果：\n```json\n{"add":[{"amount":"5,400",}]}\n```').put[0] as Cost).name, '岸本食堂 本店', '沒說買什麼就用現在這一站'); assert.equal((run('加油 3200', '{"name":"加油","amount":3200}').put[0] as Cost).cat, 'ride');
  assert.equal(run('晚餐 1260 我付', { add: [{ name: '晚餐', amount: 12600 }] }).blank?.name, '晚餐', '跟原話對不起來的數字不收'); assert.equal((run('晚餐一萬二', { add: [{ name: '晚餐', amount: 12000 }] }).put[0] as Cost).amt, 12000); assert.equal((run('門票一人 500，三個人分', { add: [{ name: '門票', amount: 500, times: 3 }] }).put[0] as Cost).amt, 1500);
  const shop = run('藥妝 4980', { add: [{ name: '藥妝', amount: 4980 }] }).put[0] as Cost; assert.equal(shop.mine, true, '買東西沒說要分，就當自己的'); assert.deepEqual(shop.to, ['u1']); assert.equal((run('台幣 200 便利商店，阿美付', { add: [{ name: '便利商店', amount: 200, currency: '台幣', payer: '阿美' }] }).put[0] as Cost).rate, 1);
  const each = run('晚餐我 2400 阿美 3000', { add: [{ name: '晚餐', split: { 我: 2400, 阿美: 3000 } }] }).put[0] as Cost; assert.equal(each.amt, 5400); assert.deepEqual(each.parts, { u1: 2400, p_a: 3000 }); assert.equal(run('早餐 350、咖啡 120 都我付', { add: [{ name: '早餐', amount: 350 }, { name: '咖啡', amount: 120 }] }).put.length, 2);
});
test('人：話裡提到的新名字順手加進去，模型編的不理；人數對不上會講', () => {
  const a = run('計程車 850 小王付的', { add: [{ name: '計程車', amount: 850, payer: '小王' }] }); assert.deepEqual(a.put[0], { k: 'who', id: 'p_new1', name: '小王' }); assert.deepEqual((a.put[1] as Cost).to, ['u1', 'p_a', 'p_b', 'p_new1']); assert.equal((a.put[1] as Cost).by, 'p_new1'); assert.match(a.says[0], /把「小王」加進/);
  const b = run('晚餐 900 我付', { add: [{ name: '晚餐', amount: 900, split: ['我', '佐藤'] }] }); assert.equal(b.put.length, 1); assert.equal((b.put[0] as Cost).mine, true); assert.equal((run('晚餐 900 我付，大家分', { add: [{ name: '晚餐', amount: 900, split: ['大家'] }] }).put[0] as Cost).to.length, 3);
  const alone = run('晚餐 900 三個人分', { add: [{ name: '晚餐', amount: 900, split: ['我'] }] }, [who('u1', '小明')]); assert.equal((alone.put[0] as Cost).mine, true); assert.match(alone.says[1], /你說 3 個人分，但名單上只有你/); assert.match(run('晚餐 900 兩個人分', { add: [{ name: '晚餐', amount: 900 }] }).says[1], /你說 2 個人分，名單上是 3 個人/);
});
test('改、刪、問：對到以前那筆；答案是算出來的', () => {
  const rows = [...crew, cost({}), cost({ id: 'c2', name: '晚餐', amt: 12600, cat: 'food', by: 'u1', at: 2, parts: { u1: 600, p_a: 6000, p_b: 6000 } }), cost({ id: 'c3', name: '藥妝', amt: 4980, cat: 'shop', by: 'u1', to: ['u1'], mine: true, at: 3 })];
  const e = run('剛剛那筆改成 9000', { edit: [{ i: 2, amount: 9000 }] }, rows).put[0] as Cost; assert.equal(e.id, 'c2'); assert.equal(e.amt, 9000); assert.equal(e.parts, undefined, '金額變了，原本各自多少就不算數'); assert.equal(e.rate, 0.21); assert.equal((run('晚餐是阿美付的', { edit: [{ i: 2, payer: '阿美' }] }, rows).put[0] as Cost).by, 'p_a'); assert.deepEqual((run('藥妝其實是阿美付的', { edit: [{ i: 3, payer: '阿美' }] }, rows).put[0] as Cost).mine, undefined);
  const d = run('刪掉過路費', { remove: [1] }, rows); assert.deepEqual(d.drop, ['c1']); assert.deepEqual(d.says, ['刪掉了：過路費 ¥2,460']); assert.deepEqual(run('刪掉', { remove: [99] }, rows).drop, []);
  assert.equal(run('第二天換一間', { other: true }).t.other, true); assert.equal(readTalk('我不懂', 'x'), null); assert.equal(readTalk('{"add":[]}', 'x')!.other, true);
  assert.equal(answer(rows, 'u1', { what: 'total' }, trip, D), '你花了 NT$1,344，大家一起的總共 NT$3,163。最多的是購物 NT$1,046、交通 NT$172。'); assert.equal(answer(rows, 'u1', { what: 'total', cat: 'food', date: D }, trip, D), '今天你在餐飲花了 NT$126，大家一起的總共 NT$2,646。'); assert.match(answer(rows, 'u1', { what: 'total', who: '阿美' }, trip, D), /^阿美花了/);
  assert.equal(answer(rows, 'u1', { what: 'settle' }, trip, D), '小陳要給你 NT$1,432；阿美要給你 NT$916。'); assert.equal(answer([...rows, { k: 'cap', id: 'cap:u1', amt: 1000, mine: true }], 'u1', { what: 'budget' }, trip, D), '預算 NT$1,000，花了 NT$1,344，超過 NT$344。'); assert.match(answer(rows, 'u1', { what: 'budget' }, trip, D), /還沒設預算/); assert.equal(answer(crew, 'u1', { what: 'total' }, trip, D), '還沒有記過帳。');
});

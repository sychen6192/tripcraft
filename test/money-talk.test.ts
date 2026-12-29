import assert from 'node:assert/strict';
import test from 'node:test';
import { aboutMoney, answer, readTalk, resolve, sceneOf, talkPrompt } from '../shared/money-talk.ts';
import type { Cost, Paid, Row, Who } from '../shared/money.ts';
import { sample } from './mock-llm.ts';

const trip = sample('okinawa-4d3n'), D = '2027-03-05', who = (id: string, name: string): Who => ({ k: 'who', id, name }), crew: Row[] = [who('u1', '小明'), who('p_a', '阿美'), who('p_b', '小陳')];
const cost = (x: Partial<Cost>): Cost => ({ k: 'cost', id: 'c1', name: '過路費', amt: 2460, cur: 'JPY', rate: 0.21, date: D, cat: 'ride', by: 'p_a', to: ['u1', 'p_a', 'p_b'], at: 1, ...x });
/** 模型回了 raw 之後，帳本會怎麼變 */
function run(text: string, raw: string | object, rows: Row[] = crew, me = 'u1') { const { scene, ids } = sceneOf(rows, trip, me, D); scene.now = '岸本食堂 本店'; let n = 0; const t = readTalk(typeof raw === 'string' ? raw : JSON.stringify(raw), text)!; return { t, ...resolve(t, { rows, me, trip, scene, ids, text, newId: k => `${k}_new${++n}`, now: 100 }) }; }

test('一聽就知道是不是在講帳', () => {
  for (const s of ['晚餐 12600 我付，三個人分', '晚餐 1200', '計程車 850 元 阿美付的', '剛剛買了藥妝 4980 日圓，自己的', '我們到目前花了多少？', '誰要給誰多少錢', '剛剛那筆改成 900', '刪掉那筆', '預算還剩多少', '幫我記一筆 飲料 65', '門票一人 500，三個人分，我先刷卡', '早餐花了三百五', '阿美欠我多少', '加油 ¥3,200', '住宿 6400，我跟阿美平分', '3 個人分 900 的飲料', '結清一下', '昨天的拉麵 980 円我請客', '門票一人2180 3個人 我付', '住 2 晚 6400 我付', '我還阿美 500', '阿美給我 500 了', 'bus 300 我付', '7-11 飲料 65', '50嵐 珍奶 60', '早餐 100 午餐 200 晚餐 300', '早餐 350、咖啡 120 元']) assert.equal(aboutMoney(s), true, s);
  for (const s of ['第二天改成 9 點出發', '台南三天兩夜，想吃小吃', '把晚餐換成 1000 元以內的', '住宿抓 2000 以下', '第二天太趕，少一站', '加一間咖啡廳', '門票多少錢？', '預算 15000，兩個人', '3/12 出發，兩個人', '高鐵 103 車次', '明天 10:30 集合', '出發日 2027-03-05', '加上赤崁樓 1 小時', '103 路公車要坐多久', '第一天下午想逛街', '自己開車，兩天一夜', '改成 4 個人', '電話 06-2205647', '可以請你幫我排 3 天嗎', '幫我排 3 天，預算每人 8000', '台南 3 天 2 個人', '赤崁樓 10:00 林百貨 14:00', '第二天 10:00 出發 18:00 回飯店', '3/12 台南 3/13 高雄']) assert.equal(aboutMoney(s), false, s);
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
test('小模型漏掉的、寫錯的：話裡講得很明白就由程式補上', () => {
  // 前三句是 qwen3.5:4b 真的這樣回過的
  const own = run('藥妝 4980，自己的', { add: [{ name: '藥妝', amount: 4980, currency: 'TWD', payer: '自己', split: [], category: '購物', date: D }] }).put[0] as Cost; assert.equal(own.cur, 'JPY', '沒說哪一國的錢，不能聽模型的'); assert.equal(own.mine, true);
  const all = run('門票一人 2180，三個人，我先刷卡', { add: [{ name: '門票玩樂', amount: 2180, currency: 'JPY', payer: '我', split: ['我', '阿美', '小陳'], category: '門票玩樂', date: D }] }); assert.equal((all.put[0] as Cost).amt, 6540); assert.deepEqual(all.says, ['記好了：門票玩樂 ¥6,540（¥2,180 × 3），你付，3 人分']);
  assert.deepEqual(readTalk('{"ask":{"who":"settling","category":"settle"}}', '誰要給誰錢')!.ask, { what: 'settle', who: 'settling' }); assert.equal(readTalk('{"ask":{"what":"total"}}', '預算還剩多少')!.ask!.what, 'budget'); assert.equal(readTalk('{"ask":{"what":"total"}}', '今天花了多少')!.ask!.what, 'total');
  const amt = (s: string, x: object) => (run(s, { add: [x] }).put[0] as Cost).amt; assert.equal(amt('船票每人 1200，阿美付', { name: '船票', amount: 1200, payer: '阿美' }), 3600, '沒說幾個人就照要分的人數'); assert.equal(amt('咖啡一杯 60，買三杯', { name: '咖啡', amount: 180 }), 180, '模型自己乘好了就不再乘'); assert.equal(amt('咖啡一杯 60，買三杯', { name: '咖啡', amount: 60, times: 3 }), 180);
  assert.equal(amt('三張票 600', { name: '票', amount: 600, times: 3 }), 600, '沒說是單價就不乘'); assert.equal(amt('拉麵 900 一個人吃', { name: '拉麵', amount: 900 }), 900); assert.equal(amt('溫泉 800 一人 兩個人', { name: '溫泉', amount: 800 }), 1600); assert.match(run('溫泉每人 800 兩個人', { add: [{ name: '溫泉', amount: 800 }] }).says[1], /你說 2 個人分，名單上是 3 個人/);
  const cur = (s: string, ...x: object[]) => run(s, { add: x }).put.map(c => (c as Cost).cur); assert.deepEqual(cur('eSIM 550 台幣', { name: 'eSIM', amount: 550, currency: 'JPY' }), ['TWD'], '說了就照他說的'); assert.deepEqual(cur('晚餐 3000，機場接送 500 台幣', { name: '晚餐', amount: 3000 }, { name: '機場接送', amount: 500, currency: 'TWD' }), ['JPY', 'TWD']); assert.deepEqual(cur('bus 300', { name: 'bus', amount: 300, currency: 'USD' }), ['JPY']); assert.deepEqual(cur('US$12 紀念品', { name: '紀念品', amount: 12 }), ['USD']); assert.deepEqual(cur('NT$90 飲料', { name: '飲料', amount: 90 }), ['TWD']);
  assert.equal((run('阿美自己的 500', { add: [{ name: '點心', amount: 500, payer: '阿美', split: ['阿美'] }] }).put[0] as Cost).mine, undefined, '別人自己的不是我的');
});
test('說的是哪一筆、每個人各自多少：話裡看得出來就不靠模型', () => {
  // 第一句是 qwen3.5:4b 真的這樣回過的
  const rows = [...crew, cost({}), cost({ id: 'c2', name: '冰淇淋', amt: 900, cat: 'food', by: 'u1', at: 2 })], id = (s: string, raw: object) => { const r = run(s, raw, rows); return r.drop[0] ?? (r.put[0] as Cost).id; };
  assert.equal(id('剛剛那筆改成 800', { edit: [{ i: 1, amount: 800 }] }), 'c2'); assert.equal(id('第一筆改成 800', { edit: [{ i: 2, amount: 800 }] }), 'c1'); assert.equal(id('過路費那筆刪掉', { remove: [2] }), 'c1'); assert.equal(id('剛剛記的那筆不要了', { remove: [1] }), 'c2'); assert.equal(id('剛剛那筆應該是 800', { add: [{ name: '冰淇淋', amount: 800 }] }), 'c2', '寫成新的一筆也認得是要改');
  const p = run('晚餐 5000 我先付，我吃 2000、阿美吃 3000', { add: [{ name: '晚餐', amount: 5000, payer: '我', split: ['我', '阿美'], category: '餐飲' }] }).put[0] as Cost; assert.equal(p.amt, 5000); assert.equal(p.by, 'u1'); assert.deepEqual(p.parts, { u1: 2000, p_a: 3000 }); assert.equal((run('晚餐我付，我的 1,200 阿美的 800', { add: [{ name: '晚餐', amount: 1200, payer: '我' }] }).put[0] as Cost).amt, 2000, '模型只抓到一個人的'); assert.equal((run('晚餐 900 我付', { add: [{ name: '晚餐', amount: 900 }] }).put[0] as Cost).parts, undefined);
});
test('日子、問的是哪一類：照話裡說的，模型自己加的不算', () => {
  const day = (s: string, wrote?: string, rows = crew, edit = 0) => (run(s, edit ? { edit: [{ i: edit, amount: 800, date: wrote }] } : { add: [{ name: '晚餐', amount: 800, date: wrote }] }, rows).put[0] as Cost).date;
  assert.equal(day('晚餐 800', '2026-01-01'), D, '沒提到就是今天'); assert.equal(day('昨天晚餐 800'), '2027-03-04'); assert.equal(day('昨天晚餐 800', D), '2027-03-04'); assert.equal(day('大前天晚餐 800'), '2027-03-02'); assert.equal(day('前天晚餐 800'), '2027-03-03'); assert.equal(day('第一天晚餐 800'), '2027-03-04', '行程的第一天'); assert.equal(day('3/6 晚餐 800'), '2027-03-06'); assert.equal(day('12/30 訂金 800'), '2026-12-30', '挑離今天近的那一年'); assert.equal(day('禮拜三的晚餐 800', '2027-03-03'), '2027-03-03');
  assert.equal(day('第一筆改成 800', D, [...crew, cost({ date: '2027-03-04' })], 1), '2027-03-04', '改金額不會動到日期'); assert.equal(day('第一筆是昨天的 800', undefined, [...crew, cost({})], 1), '2027-03-04');
  const two = run('昨天晚餐 500，今天早餐 100', { add: [{ name: '晚餐', amount: 500, date: '2027-03-04' }, { name: '早餐', amount: 100, date: D }] }).put.map(c => (c as Cost).date); assert.deepEqual(two, ['2027-03-04', D]);
  const ask = (s: string, x: object = {}) => run(s, { ask: { what: 'total', ...x } }).ask; assert.deepEqual(ask('我們到現在花了多少', { category: '餐飲', date: D, who: '佐藤' }), { what: 'total' }); assert.deepEqual(ask('昨天吃的花了多少'), { what: 'total', cat: 'food', date: '2027-03-04' }); assert.deepEqual(ask('阿美花了多少'), { what: 'total', who: '阿美' }); assert.deepEqual(ask('我欠阿美多少', { who: '阿美' }), { what: 'settle', who: '阿美' });
});
test('還錢記成誰給了誰，不算花費', () => {
  const back = (s: string, x: object, rows = crew) => run(s, { add: [{ name: '還錢', ...x }] }, rows); const a = back('我還阿美 500', { amount: 500, payer: '我', split: ['阿美'] }); assert.deepEqual(a.put, [{ k: 'paid', id: 'c_new1', from: 'u1', to: 'p_a', amt: 500, date: D, at: 100 }]); assert.deepEqual(a.says, ['記好了：你給阿美 NT$500']);
  assert.deepEqual(back('小陳還我 300 了', { amount: 300, payer: '小陳', split: ['我'] }).says, ['記好了：小陳給你 NT$300']); assert.equal((back('我還阿美 3000 日幣', { amount: 3000, payer: '我', split: ['阿美'] }, [...crew, { k: 'rate', id: 'rate:JPY', cur: 'JPY', rate: 0.21, date: D }]).put[0] as Paid).amt, 630); assert.match(back('我還阿美 3000 日幣', { amount: 3000, payer: '我', split: ['阿美'] }).says[0], /還不知道日圓的匯率/);
  assert.deepEqual(back('我還阿美 500', { name: '我還阿美', amount: 500 }).says, ['記好了：你給阿美 NT$500'], '模型沒寫誰給誰，從句子看'); assert.deepEqual(back('阿美轉帳給我 1,200 了', { amount: 1200 }).says, ['記好了：阿美給你 NT$1,200']); assert.equal(run('阿美給我買的飲料 60', { add: [{ name: '飲料', amount: 60, payer: '阿美', split: ['我'] }] }).put[0].k, 'cost'); assert.equal(run('我買給阿美 500 的禮物', { add: [{ name: '禮物', amount: 500 }] }).put[0].k, 'cost'); assert.equal(run('我把錢還給阿美了 500', { add: [{ amount: 500 }] }).put[0].k, 'paid');
  const treat = run('昨天的拉麵三千二，小陳請客', { add: [{ name: '拉麵', amount: 3200 }] }).put[0] as Cost; assert.equal(treat.by, 'p_b'); assert.deepEqual(treat.to, ['p_b'], '請客的不用還他');
  assert.equal(run('我幫阿美付計程車 300', { add: [{ name: '計程車', amount: 300, payer: '我', split: ['阿美'] }] }).put[0].k, 'cost', '幫忙付的還是花費');
});
test('人：話裡提到的新名字順手加進去，模型編的不理；人數對不上會講', () => {
  const a = run('計程車 850 小王付的', { add: [{ name: '計程車', amount: 850, payer: '小王' }] }); assert.deepEqual(a.put[0], { k: 'who', id: 'p_new1', name: '小王' }); assert.deepEqual((a.put[1] as Cost).to, ['u1', 'p_a', 'p_b', 'p_new1']); assert.equal((a.put[1] as Cost).by, 'p_new1'); assert.match(a.says[0], /把「小王」加進/);
  const b = run('晚餐 900 我付', { add: [{ name: '晚餐', amount: 900, split: ['我', '佐藤'] }] }); assert.equal(b.put.length, 1); assert.equal((b.put[0] as Cost).mine, true); assert.equal((run('晚餐 900 我付，大家分', { add: [{ name: '晚餐', amount: 900, split: ['大家'] }] }).put[0] as Cost).to.length, 3);
  const alone = run('晚餐 900 三個人分', { add: [{ name: '晚餐', amount: 900, split: ['我'] }] }, [who('u1', '小明')]); assert.equal((alone.put[0] as Cost).mine, true); assert.match(alone.says[1], /你說 3 個人分，但名單上只有你/); assert.match(run('晚餐 900 兩個人分', { add: [{ name: '晚餐', amount: 900 }] }).says[1], /你說 2 個人分，名單上是 3 個人/);
});
test('改、刪、問：對到以前那筆；答案是算出來的', () => {
  const rows = [...crew, cost({}), cost({ id: 'c2', name: '晚餐', amt: 12600, cat: 'food', by: 'u1', at: 2, parts: { u1: 600, p_a: 6000, p_b: 6000 } }), cost({ id: 'c3', name: '藥妝', amt: 4980, cat: 'shop', by: 'u1', to: ['u1'], mine: true, at: 3 })];
  const e = run('第二筆改成 9000', { edit: [{ i: 2, amount: 9000 }] }, rows).put[0] as Cost; assert.equal(e.id, 'c2'); assert.equal(e.amt, 9000); assert.equal(e.parts, undefined, '金額變了，原本各自多少就不算數'); assert.equal(e.rate, 0.21); assert.equal((run('晚餐是阿美付的', { edit: [{ i: 2, payer: '阿美' }] }, rows).put[0] as Cost).by, 'p_a'); assert.deepEqual((run('藥妝其實是阿美付的', { edit: [{ i: 3, payer: '阿美' }] }, rows).put[0] as Cost).mine, undefined);
  const d = run('刪掉過路費', { remove: [1] }, rows); assert.deepEqual(d.drop, ['c1']); assert.deepEqual(d.says, ['刪掉了：過路費 ¥2,460']); assert.deepEqual(run('刪掉', { remove: [99] }, rows).drop, []);
  assert.equal(run('第二天換一間', { other: true }).t.other, true); assert.equal(readTalk('我不懂', 'x'), null); assert.equal(readTalk('{"add":[]}', 'x')!.other, true);
  assert.equal(answer(rows, 'u1', { what: 'total' }, trip, D), '你花了 NT$1,344，大家一起的總共 NT$3,163。最多的是購物 NT$1,046、交通 NT$172。'); assert.equal(answer(rows, 'u1', { what: 'total', cat: 'food', date: D }, trip, D), '今天你在餐飲花了 NT$126，大家一起的總共 NT$2,646。'); assert.match(answer(rows, 'u1', { what: 'total', who: '阿美' }, trip, D), /^阿美花了/);
  assert.equal(answer(rows, 'u1', { what: 'settle' }, trip, D), '小陳要給你 NT$1,432；阿美要給你 NT$916。'); assert.equal(answer([...rows, { k: 'cap', id: 'cap:u1', amt: 1000, mine: true }], 'u1', { what: 'budget' }, trip, D), '預算 NT$1,000，花了 NT$1,344，超過 NT$344。'); assert.match(answer(rows, 'u1', { what: 'budget' }, trip, D), /還沒設預算/); assert.equal(answer(crew, 'u1', { what: 'total' }, trip, D), '還沒有記過帳。');
});

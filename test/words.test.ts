import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { aloud, textOf } from '../shared/chat.ts';
import { Turn, type Op, type Trip } from '../shared/trip.ts';
import { chat, drop, empty, hollow, neat, polish, tw } from '../shared/words.ts';

test('用字：簡體字、中國用語、半形標點、表情符號、破折號都換掉', () => {
  for (const [a, b] of [
    ['赤崁楼是1653年建的,门票70元,周一休息', '赤崁樓是1653年建的，門票70元，週一休息'], ['天后宫后面有一条老街,里面很多小吃', '天后宮後面有一條老街，裡面很多小吃'], ['轻松的旅游行程,准备好防晒', '輕鬆的旅遊行程，準備好防曬'], ['冲绳的冲浪', '沖繩的衝浪'],
    ['高质量的视频!', '高品質的影片！'], ['有什么好吃的', '有什麼好吃的'], ['打車回酒店,約 200 元', '叫車回飯店，約 200 元'], ['觀景台(需預約)', '觀景台（需預約）'], ['他說“這家好吃”。', '他說「這家好吃」。'], ['必吃😋碗粿🇯🇵 很棒 ', '必吃碗粿 很棒'], ['赤崁樓——台南最早的古蹟', '赤崁樓，台南最早的古蹟'],
  ]) assert.equal(tw(a), b);
});
test('用字：本來就對的、日文、網址、數字、店名一個字都不動', () => {
  for (const s of ['天后宮后面', '東京駅の近く、国際通り', '看 https://a.com/视频,好', 'NT$1,200', '10:00–11:30', '走路 5-10 分鐘', '國家風景區', '香格里拉酒店', '拍打車窗', '海水平靜', 'McDonald’s 的早餐', '★ 4.5 → 4.2', '自駕遊玩', '菠蘿麵包', '藍晒圖', '清炖牛肉麵', '家裡的老么', '- 第一點\n- 第二點']) assert.equal(tw(s), s);
  const walk = (x: unknown, key = ''): void => { if (typeof x === 'string') { if (key !== 'dataSources') assert.equal(neat(x, key), x, key); } else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(v, Array.isArray(x) ? key : k); };
  for (const f of readdirSync(new URL('../skill/samples', import.meta.url))) { const t = JSON.parse(readFileSync(new URL('../skill/samples/' + f, import.meta.url), 'utf8')); walk(t); assert.deepEqual(hollow(t), [], f + ' 沒有空話'); }
});
test('對話：收尾的客套話拿掉，問問題的不動，使用者打的字不碰', () => {
  assert.equal(chat('排好了,第一天看古蹟。\n\n祝你旅途愉快！'), '排好了，第一天看古蹟。');
  assert.equal(chat('高鐵早鳥票最急。如果有其他想調整的地方，隨時跟我說！'), '高鐵早鳥票最急。');
  for (const s of ['你有什麼想吃的嗎？', '有任何不吃的東西嗎？先跟我說，我再排。', '花 200 元坐船到對岸。']) assert.equal(chat(s), s);
  const say = (role: 'user' | 'assistant') => textOf({ id: 'x', role, parts: [{ type: 'text', text: '台南,三天' }] } as any); assert.equal(say('assistant'), '台南，三天'); assert.equal(say('user'), '台南,三天');
});
test('讀螢幕的軟體唸的：markdown 記號拿掉，一行一句，不會多一個句號', () => {
  assert.equal(aloud(['1/29（五）出發。\n- **第 1 天**：赤崁樓、林百貨\n- 第 2 天：安平\n\n最急的是早鳥票，1/1 零點開賣。', '排好了，3 天、9 站', '', false]), '1/29（五）出發。第 1 天：赤崁樓、林百貨。第 2 天：安平。最急的是早鳥票，1/1 零點開賣。排好了，3 天、9 站');
  assert.equal(aloud(['## 要先訂的\n1. 高鐵\n2. 到[官網](https://a.com/b)買門票', '想改哪裡？', '晚餐 NT$600\n大家平分']), '要先訂的。1. 高鐵。2. 到官網買門票。想改哪裡？晚餐 NT$600。大家平分');
});
test('空話：抓得到，也不會冤枉有內容的句子', () => {
  for (const s of ['必訪的歷史古蹟', '充滿濃厚的文化氣息', '感受台南的獨特魅力', '傳統與現代完美結合', '不僅有老樹，更能感受歷史', '夕陽西下時的絕佳去處', '一場味蕾的饗宴', '讓你彷彿回到荷蘭時代', '歷史悠久的廟宇']) assert.ok(empty(s).length, s);
  for (const s of ['1932 年開的百貨，指針式電梯還在載客', '樹根爬滿整棟磚屋，屋頂有木棧道可以上去', '不只賣碗粿，還有魚羹', '七點前到比較不用排', '晚上風大，帶件外套', '體驗做陶要先預約']) assert.deepEqual(empty(s), [], s);
});
test('空話拿掉後還有事實就留事實；整句都是空話才整句拿掉；拆不開又有事實的不動', () => {
  assert.equal(drop('1665 年創建，是台灣第一座孔廟，充滿濃厚的文化氣息，絕對不容錯過！'), '1665 年創建，是台灣第一座孔廟');
  assert.equal(drop('必訪的歷史古蹟，充滿濃厚的文化氣息，讓人流連忘返。'), '');
  assert.equal(drop('必去的理由是七點前到可以看日出和漁船出港'), null);
});

const place = (name: string, review: string) => ({ name, time: '10:00–11:00', period: 'morning', lat: 23, lng: 120.2, review });
/** 模型寫了這兩天，潤稿之後長怎樣 */
async function run(slots: object[][], reply: string | Error, o: { start?: Trip; heard?: string } = {}) {
  const turn = new Turn(o.start ?? null, '2027-01-02'), ops: Op[] = [], asked: string[] = []; turn.heard = o.heard ?? ''; slots.forEach((s, i) => turn.apply(turn.guard({ set: 'day', n: i + 1, value: { theme: '老城散步', slots: s } })));
  const n = await polish(turn, async p => { asked.push(p); if (reply instanceof Error) throw reply; return reply; }, { op: x => ops.push(x), status: () => {} });
  return { n, ops, asked: asked[0] ?? '', says: turn.trip!.days.map(d => d.slots.map(s => s.review)) };
}
test('潤稿：只重寫空的句子，名字、數字、其他句子都不動', async () => {
  const r = await run([[place('孔廟', '1665 年蓋的，充滿濃厚的文化氣息'), place('林百貨', '指針式電梯還在載客')], [place('安平老街', '漫步在充滿歷史風情的老街，品嚐道地小吃')]], '1. 1665 年蓋的，紅牆配老樹，文化味很重\n2. 沿著老街走，邊走邊吃小吃');
  assert.deepEqual(r.says, [['1665 年蓋的，紅牆配老樹，文化味很重', '指針式電梯還在載客'], ['沿著老街走，邊走邊吃小吃']]); assert.equal(r.n, 2); assert.deepEqual(r.ops.map((o: any) => [o.set, o.n]), [['day', 1], ['day', 2]]);
  assert.match(r.asked, /1\. （孔廟）1665 年蓋的/); assert.doesNotMatch(r.asked, /指針式/, '好的句子不用送去改');
});
test('潤稿：改壞了就不用。數字變了、多了事實、越寫越空，都退回去只拿掉空話', async () => {
  const old = '1665 年創建，是台灣第一座孔廟，充滿濃厚的文化氣息', want = '1665 年創建，是台灣第一座孔廟';
  for (const bad of ['1. 1655 年創建的孔廟', '1. 1665 年創建，門票 50 元', '1. 1665 年創建，必訪的台灣第一座孔廟', '1. 晚上去逛夜市吃牛排', '好的，以下是改寫', new Error('斷線')]) assert.deepEqual((await run([[place('孔廟', old)]], bad)).says, [[want]], String(bad));
});
test('潤稿：整句都是空話又改不出東西，就不留；他自己打的、原本就有的不碰', async () => {
  const dull = '必訪的歷史古蹟，充滿濃厚的文化氣息，讓人流連忘返。'; assert.deepEqual((await run([[place('孔廟', dull)]], '1. 略')).says, [[undefined]]);
  const mine = await run([[place('孔廟', dull)]], '1. 紅牆很好拍', { heard: '第一天孔廟:必訪的歷史古蹟,充滿濃厚的文化氣息,讓人流連忘返' }); assert.equal(mine.asked, ''); assert.equal(mine.says[0][0], dull);
  const start = { days: [{ slots: [place('孔廟', dull)] }] } as Trip; assert.equal((await run([[place('孔廟', dull), place('林百貨', '頂樓有神社')]], '', { start })).asked, '');
});

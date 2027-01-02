import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { aloud, textOf, told } from '../shared/chat.ts';
import { buildRules } from '../shared/prompt.ts';
import { Turn, type Op, type Trip } from '../shared/trip.ts';
import { chat, CLICHE, drop, empty, hollow, neat, polish, polishPrompt, tw } from '../shared/words.ts';

test('用字：簡體字、中國用語、半形標點、表情符號、破折號都換掉', () => {
  for (const [a, b] of [
    ['赤崁楼是1653年建的,门票70元,周一休息', '赤崁樓是1653年建的，門票70元，週一休息'], ['天后宫后面有一条老街,里面很多小吃', '天后宮後面有一條老街，裡面很多小吃'], ['轻松的旅游行程,准备好防晒', '輕鬆的旅遊行程，準備好防曬'], ['冲绳的冲浪', '沖繩的衝浪'], ['岚山的竹林、天龙寺的禅庭', '嵐山的竹林、天龍寺的禪庭'], ['葱抓饼和菠萝油', '蔥抓餅和菠蘿油'], ['淡水渔人码头看夕阳,沪尾炮台很凉爽', '淡水漁人碼頭看夕陽，滬尾炮台很涼爽'],
    ['高质量的视频!', '高品質的影片！'], ['有什么好吃的', '有什麼好吃的'], ['打車回酒店,約 200 元', '叫車回飯店，約 200 元'], ['觀景台(需預約)', '觀景台（需預約）'], ['他說“這家好吃”。', '他說「這家好吃」。'], ['南庄老街很热闹,周庄也是', '南庄老街很熱鬧，周莊也是'], ['台南的咖啡庄园', '台南的咖啡莊園'], ['搭大巴去清境,第四周六停驶', '搭遊覽車去清境，第四週六停駛'], ['叫外卖、吃方便面,看视频', '叫外送、吃泡麵，看影片'], ['立马出发,坐公交或出租车', '馬上出發，坐公車或計程車'], ['必吃😋碗粿🇯🇵 很棒 ', '必吃碗粿 很棒'], ['赤崁樓——台南最早的古蹟', '赤崁樓，台南最早的古蹟'],
  ]) assert.equal(tw(a), b);
});
test('用字：本來就對的、日文、網址、數字、店名一個字都不動', () => {
  for (const s of ['天后宮后面', '東京駅の近く、国際通り', '看 https://a.com/视频,好', 'NT$1,200', '10:00–11:30', '走路 5-10 分鐘', '國家風景區', '香格里拉酒店', '拍打車窗', '海水平靜', 'McDonald’s 的早餐', '★ 4.5 → 4.2', '自駕遊玩', '菠蘿麵包', '藍晒圖', '清炖牛肉麵', '家裡的老么', '- 第一點\n- 第二點']) assert.equal(tw(s), s);
  // 地名、店名裡剛好有那個字，或是一半在前面的詞、一半在後面的詞
  for (const s of ['南庄老街的桂花巷', '浪漫台三線的客庄', '大巴扎週日休', '搭地鐵到大巴窯', '台東的大巴六九部落', '日本最大巴士轉運站', '全台最大巴洛克老街', '日本電視頻道介紹過', '船票另外賣', '廟門外賣香腸的攤子', '熱帶水果有菠蘿蜜、山竹', '四周一片漆黑，帶手電筒', '租車公司出租車輛前會檢查', '停車方便面海', '店家林立馬路兩側', '老闆幽默認真', '辦公交通卡']) assert.equal(tw(s), s);
  for (const s of ['南庄', '南庄老街', '苗栗南庄桂花巷', '客庄文化館']) assert.equal(neat(s, 'name'), s);
  const walk = (x: unknown, key = ''): void => { if (typeof x === 'string') { if (key !== 'dataSources') assert.equal(neat(x, key), x, key); } else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(v, Array.isArray(x) ? key : k); };
  for (const f of readdirSync(new URL('../skill/samples', import.meta.url))) { const t = JSON.parse(readFileSync(new URL('../skill/samples/' + f, import.meta.url), 'utf8')); walk(t); assert.deepEqual(hollow(t), [], f + ' 沒有空話'); }
});
test('用字：待辦、備案名稱、推薦 App 也要整理；車票的起訖和 App 的名字不能改壞', () => {
  const turn = new Turn(null, '2026-12-29'), of = (op: Op) => (turn.guard(op) as any).value, note = '提前预订酒店,打車去機場!', good = '提前預訂飯店，叫車去機場！';
  assert.equal(of({ set: 'reminders', value: [{ item: note, leadDays: 7 }] })[0].item, good); assert.equal(of({ set: 'day', n: 1, value: { slots: [], alternatives: [{ label: note }] } }).alternatives[0].label, good); assert.deepEqual(of({ set: 'preTrip', value: { apps: [note] } }).apps, [good]);
  for (const [a, b] of [['台北 → 台南', '台北 → 台南'], ['台北—台南', '台北—台南'], ['台北➡️台南', '台北 → 台南'], ['台南 → 台北(備案)', '台南 → 台北（備案）'], ['雨天備案——奇美博物館', '雨天備案，奇美博物館']]) assert.equal(neat(a, 'label'), b);
  assert.equal(tw('先去孔廟\n➡️ 林百貨'), '先去孔廟\n→ 林百貨');
  for (const [a, b] of [['打車', '叫車'], ['公交车', '公車'], ['捷運+步行', '捷運+步行'], ['台鐵（自強號）', '台鐵（自強號）']]) assert.equal(neat(a, 'mode'), b);
  for (const s of ['美團外賣', '滴滴打車', 'Yahoo!乗換案内', 'Google 地圖', '台灣高鐵 T Express']) assert.equal(neat(s, 'apps'), s.replace('内', '內'));
});
test('對話：收尾的客套話拿掉，問問題的不動，使用者打的字不碰', () => {
  assert.equal(chat('排好了,第一天看古蹟。\n\n祝你旅途愉快！'), '排好了，第一天看古蹟。');
  assert.equal(chat('高鐵早鳥票最急。如果有其他想調整的地方，隨時跟我說！'), '高鐵早鳥票最急。');
  for (const s of ['你有什麼想吃的嗎？', '有任何不吃的東西嗎？先跟我說，我再排。', '花 200 元坐船到對岸。']) assert.equal(chat(s), s);
  const say = (role: 'user' | 'assistant') => textOf({ id: 'x', role, parts: [{ type: 'text', text: '台南,三天' }] } as any); assert.equal(say('assistant'), '台南，三天'); assert.equal(say('user'), '台南,三天');
});
test('對話：開頭的客套話也拿掉；回答可不可以的、有內容的都留著', () => {
  for (const [a, b] of [
    ['好的！以下是為你規劃的台南三天兩夜行程。\n\n第一天看古蹟。', '第一天看古蹟。'], ['好的,以下是為您安排的行程：\n- 第 1 天：赤崁樓', '- 第 1 天：赤崁樓'], ['沒問題！我已經把第二天改鬆了。', '我已經把第二天改鬆了。'], ['當然可以，我把赤崁樓移到晚上了。', '我把赤崁樓移到晚上了。'],
    ['太棒了，台南是個很棒的選擇！第一天先看古蹟。', '第一天先看古蹟。'], ['好問題！孔廟七點就開門。', '孔廟七點就開門。'], ['收到，第二天少排一站。', '第二天少排一站。'], ['根據你的需求，我為你安排了以下行程：\n- 第 1 天：赤崁樓', '- 第 1 天：赤崁樓'], ['第一天排了赤崁樓。期待你的旅程！', '第一天排了赤崁樓。'],
  ]) assert.equal(chat(a), b);
  for (const s of ['當然可以，推車也進得去。', '沒問題，七點前到都進得去。', '好的餐廳都要先訂位。', '了解當地規定再去。', '收到 500 元，記好了。', '三月是個很好的選擇！白天 20 到 25 度。', '根據你的條件，第二天改去奇美博物館。', '根據你的需求，我幫你安排了奇美博物館。', '以下是要先訂的：\n- 高鐵', '期待看到櫻花的話，三月底去。', '好的！', '太棒了，台南是個很棒的選擇！']) assert.equal(chat(s), s);
});
test('讀螢幕的軟體唸的：markdown 記號拿掉，一行一句，不會多一個句號', () => {
  assert.equal(aloud(['1/29（五）出發。\n- **第 1 天**：赤崁樓、林百貨\n- 第 2 天：安平\n\n最急的是早鳥票，1/1 零點開賣。', '排好了，3 天、9 站', '', false]), '1/29（五）出發。第 1 天：赤崁樓、林百貨。第 2 天：安平。最急的是早鳥票，1/1 零點開賣。排好了，3 天、9 站');
  assert.equal(aloud(['## 要先訂的\n1. 高鐵\n2. 到[官網](https://a.com/b)買門票', '想改哪裡？', '晚餐 NT$600\n大家平分']), '要先訂的。1. 高鐵。2. 到官網買門票。想改哪裡？晚餐 NT$600。大家平分');
});
test('這一輪改了什麼：連著的天數併成一段，加的、拿掉的、改的分開講；排到一半停了，講還有幾天', () => {
  for (const [a, b] of [
    ['完整行程（3 天、9 站）', '排好了，3 天、9 站'], ['排到第 6 天（總共 10 天）', '排到第 6 天，還差 4 天'], ['排到第 10 天（總共 10 天）', '每天都排好了，其他的還沒寫完'], ['排到第 6 天', '排到第 6 天就停了'], ['排到第 0 天（總共 3 天）', '第 1 天還沒排好就停了'],
    ['第 2 天、預算', '改了第 2 天、預算'], ['標題、出發日、第 1 天、第 2 天、第 3 天、第 4 天', '改了標題、出發日、第 1 到 4 天'], ['第 1 天、第 2 天、第 5 天', '改了第 1 天、第 2 天、第 5 天'], ['第 3 天、第 2 天、第 1 天', '改了第 3 天、第 2 天、第 1 天'],
    ['新增第 4 天、第 4 天、第 1 天', '加了第 4 天，改了第 1 天'], ['拿掉第 3 天、預算', '拿掉第 3 天，改了預算'], ['', ''],
  ]) assert.equal(told(a), b);
});
test('空話：抓得到，也不會冤枉有內容的句子', () => {
  for (const s of ['必訪的歷史古蹟', '充滿濃厚的文化氣息', '感受台南的獨特魅力', '傳統與現代完美結合', '不僅有老樹，更能感受歷史', '夕陽西下時的絕佳去處', '一場味蕾的饗宴', '讓你彷彿回到荷蘭時代', '歷史悠久的廟宇', '夕陽令人難忘', '值得一提的是，二樓可以看到整條老街', '這意味著你可以慢慢逛', '這間老店深受在地人喜愛', '牛肉湯廣受好評', '建築展現了巴洛克的優雅', '體現了台南人的生活態度', '走進巷弄一探究竟', '安平港盡收眼底', '整個海岸線一覽無遺', '海風吹來讓人心曠神怡', '古色古香的木造建築', '在夜市大快朵頤', '點杯咖啡細細品味', '夜晚別有一番風味', '新舊交融的街區', '為旅程揭開序幕', '為這趟旅程增添色彩', '是台南的靈魂所在', '網美必拍的打卡聖地', '府城文化深度之旅']) assert.ok(empty(s).length, s);
  for (const s of ['1932 年開的百貨，指針式電梯還在載客', '樹根爬滿整棟磚屋，屋頂有木棧道可以上去', '不只賣碗粿，還有魚羹', '七點前到比較不用排', '晚上風大，帶件外套', '體驗做陶要先預約', '台灣燈會 2/14 揭開序幕', '為期三天的燈會 2/14 揭開序幕', '不是早到就進得去，而是要先抽號碼牌', '湯頭加柴魚增添風味', '必吃蝦捲，兩點就賣完', '窯燒展現了 12 種釉色']) assert.deepEqual(empty(s), [], s);
});
test('空話：跟模型說不准寫的，過濾程式每一個都抓得到，兩邊才不會各講各的', () => {
  for (const s of CLICHE.split('、')) assert.ok(empty(s.replaceAll('⋯⋯', '美食')).length, s);
  assert.ok(buildRules('tools', '', '').includes(CLICHE)); assert.ok(polishPrompt([]).includes(CLICHE));
});
test('空話拿掉後還有事實就留事實；整句都是空話才整句拿掉；拆不開又有事實的不動', () => {
  assert.equal(drop('1665 年創建，是台灣第一座孔廟，充滿濃厚的文化氣息，絕對不容錯過！'), '1665 年創建，是台灣第一座孔廟');
  assert.equal(drop('必訪的歷史古蹟，充滿濃厚的文化氣息，讓人流連忘返。'), '');
  assert.equal(drop('必去的理由是七點前到可以看日出和漁船出港'), null);
  assert.equal(drop('值得一提的是，頂樓有神社'), '頂樓有神社', '只是多了一句開場白，後面的事實再短都要留著'); assert.equal(drop('週一公休，這意味著你得換天去'), '週一公休，你得換天去');
  assert.equal(drop('以前是州廳，廣受好評'), '以前是州廳'); for (const s of ['夜市人多，大快朵頤之餘記得帶現金', '登上頂樓，安平港盡收眼底', '建築展現了巴洛克的優雅', '七點開門，1929 年蓋的樓古色古香']) assert.equal(drop(s), null, s);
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
test('潤稿：備案名稱、待辦是必填的，太空也不能整格拿掉', async () => {
  const turn = new Turn(null, '2027-01-02'), ops: Op[] = [], put = (op: Op) => turn.apply(turn.guard(op)); put({ set: 'day', n: 1, value: { theme: '老城散步', slots: [place('孔廟', '1665 年蓋的')], alternatives: [{ label: '絕佳去處', summary: '奇美博物館' }] } }); put({ set: 'reminders', value: [{ item: '訂高鐵，千萬別錯過早鳥優惠', leadDays: 28 }, { item: '千萬別錯過', leadDays: 7 }] });
  await polish(turn, async () => '1. 略\n2. 略\n3. 略', { op: x => ops.push(x), status: () => {} }); assert.equal((turn.trip as any).days[0].alternatives[0].label, '絕佳去處'); assert.deepEqual((turn.trip as any).reminders.map((r: any) => r.item), ['訂高鐵，千萬別錯過早鳥優惠', '千萬別錯過']);
});
test('標題：寫得太花就換成地點和天數，不用問模型；他自己取的、原本就有的不碰', async () => {
  const go = async (title: string, heard = '', start: Trip | null = null) => {
    const turn = new Turn(start, '2027-01-02'), ops: Op[] = []; turn.heard = heard;
    for (const op of [{ set: 'title', value: title }, { set: 'destination', value: '台南' }, { set: 'startDate', value: '2027-03-12' }, ...[1, 2, 3].map(n => ({ set: 'day', n, value: { theme: '老城散步', slots: [place('孔廟', '1665 年蓋的')] } }))] as Op[]) turn.apply(turn.guard(op));
    await polish(turn, async () => assert.fail('標題不用問模型'), { op: x => ops.push(x), status: () => {} }); return [turn.trip!.title, ops.length];
  };
  const showy = '府城風華：台南三天兩夜古都美食文化深度之旅'; assert.deepEqual(await go(showy), ['台南 3 天 2 夜', 1]); assert.deepEqual(await go('台南 3 天 2 夜古蹟小吃'), ['台南 3 天 2 夜古蹟小吃', 0]);
  assert.deepEqual(await go('台南美食之旅', '幫我排「台南美食之旅」，三天'), ['台南美食之旅', 0]); assert.deepEqual(await go(showy, '標題取得浪漫一點'), [showy, 0], '他在講標題，就照他要的'); assert.deepEqual(await go(showy, '', { title: showy, days: [] }), [showy, 0]);
  assert.deepEqual(hollow({ title: showy, days: [] }), [showy]);
});

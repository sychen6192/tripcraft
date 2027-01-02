import assert from 'node:assert/strict';
import test from 'node:test';
import { amend, asking, gist, hear, known, lack, merge, need, propose, quick, quizzed, rush, says, settle, wants, type Heard } from '../shared/ask.ts';
import { bare, facts, PACE, terms, trimBrief, type Brief } from '../shared/brief.ts';
import { history, slim, type Msg } from '../shared/chat.ts';
import { engine } from '../shared/engine.ts';
import { buildTurn, turnNudge, unwritten } from '../shared/prompt.ts';
import { applyOp, check, tidy, Turn, type Trip } from '../shared/trip.ts';
import { sample } from './mock-llm.ts';

/** 2026-12-29 是星期二 */
const T = '2026-12-29', h = (s: string) => hear(s, T);
const all = (s: string) => ({ ...h(s) });

test('聽得出去哪、哪天、幾天、幾個人、跟誰、步調', () => {
  const cases: [string, Heard][] = [
    ['我想去台南玩', { where: '台南' }],
    ['台南三天兩夜，想吃小吃', { where: '台南', days: 3, like: ['小吃美食'] }],
    ['幫我排 3/12 到 3/14 去花蓮，兩個人，輕鬆一點', { where: '花蓮', start: '2027-03-12', days: 3, people: 2, pace: '輕鬆' }],
    ['下個月跟朋友去玩三天', { when: '1 月', days: 3, who: ['朋友'] }],
    ['過年帶爸媽跟小孩去宜蘭四天，不要太趕', { where: '宜蘭', when: '過年', days: 4, who: ['小孩', '長輩'], pace: '輕鬆' }],
    ['跟老公去京都五天，特種兵行程', { where: '京都', days: 5, people: 2, who: ['另一半'], pace: '緊湊' }],
    ['一個人去台東兩天', { where: '台東', days: 2, people: 1, who: ['自己'] }],
    ['2 大 1 小，4/3 出發去高雄三天', { where: '高雄', start: '2027-04-03', days: 3, people: 3, who: ['小孩'] }],
    ['下週末去台中，自己開車', { where: '台中', start: '2027-01-09', days: 2, ride: '開車' }],
    ['從台北出發去墾丁，預算一人五千', { where: '墾丁', from: '台北', budget: '一人五千' }],
  ];
  for (const [s, want] of cases) assert.deepEqual(all(s), want, s);
});
test('「一天兩三站」講的是步調，不是多一天', () => {
  for (const [s, days, pace] of [['一天兩三站就好，台南三天', 3, '輕鬆'], ['台南三天一天最多三個景點', 3, '輕鬆'], ['一天排四個景點，台北三天', 3, '剛好'], ['台北三天，一天至少五個景點', 3, '緊湊'], ['一天 3-4 個點，高雄三天', 3, '剛好'], ['每天最多兩個地方，帶爸媽去花蓮四天', 4, '輕鬆'], ['一天兩三個點就好，花蓮三天', 3, '輕鬆'], ['一天兩個點就好了，帶爸媽去台東四天', 4, '輕鬆'], ['台北一天走三個點', 1, '輕鬆']] as const) { assert.equal(h(s).days, days, s); assert.equal(h(s).pace, pace, s); }
  for (const s of ['我們每天三點就要回飯店，台南三天', '第一天三點到，台南三天', '台南三天，每天十點出門']) assert.deepEqual(all(s), { where: '台南', days: 3 }, s);
});
test('點名要去、要吃的也聽得出來：像地名、菜名的才算，寧可漏掉；講了別的地方，去哪還是聽得對', () => {
  const must = (s: string) => h(s).must ?? []; for (const [s, want, where] of [
    ['想去東京五天，一定要去 teamLab 跟 Shibuya Sky', ['teamLab', 'Shibuya Sky'], '東京'], ['京都三天，必去清水寺、金閣寺和伏見稻荷大社', ['清水寺', '金閣寺', '伏見稻荷大社'], '京都'], ['台南兩天，想吃鱔魚意麵、虱目魚、牛肉湯', ['鱔魚意麵', '虱目魚', '牛肉湯'], '台南'], ['高雄三天，想去駁二跟旗津', ['駁二', '旗津'], '高雄'],
    ['南投三天，想去日月潭坐船、清境看羊', ['日月潭', '清境'], '南投'], ['嘉義兩天，想去阿里山看日出', ['阿里山'], '嘉義'], ['帶小孩去台北三天，一定要去動物園', ['動物園'], '台北'], ['福岡四天，超想吃拉麵和牛腸鍋', ['拉麵', '牛腸鍋'], '福岡'], ['新竹兩天，想去內灣老街', ['內灣老街'], '新竹'], ['台東四天，一定要去伯朗大道騎腳踏車', ['伯朗大道'], '台東'],
    ['東京五天，不要去迪士尼，想去晴空塔', ['晴空塔'], '東京'], ['我想要去看看太魯閣，花蓮兩天', ['太魯閣'], '花蓮'],
  ] as const) { assert.deepEqual(must(s), want, s); assert.equal(h(s).where, where, s); }
  for (const s of ['去台南三天，想去安靜一點的地方', '想去日本五天，還沒決定去哪', '台南兩天想吃好吃的', '想去墾丁三天', '想去阿里山', '高雄兩天，想看海、想去咖啡廳', '要去參加婚禮，順便在台南玩兩天', '京都三天，一定要看到楓葉', '花蓮四天，不想去夜市', '想去台南吃小吃', '想去大阪跟京都五天']) assert.deepEqual(must(s), [], s);
});
test('「一定要」講得很重，後面是什麼地方都算；在講怎麼玩、幾點、搭什麼的不算。點了名的不會變成愛那一種', () => {
  for (const [s, want, like] of [
    ['花蓮三天，一定要去七星潭', ['七星潭']], ['福岡三天，一定要去太宰府', ['太宰府']], ['香港三天，一定要坐天星小輪、去黃大仙', ['天星小輪', '黃大仙']], ['台中兩天，一定要去宮原眼科跟高美濕地', ['宮原眼科', '高美濕地']], ['台北一天，一定要吃到鼎泰豐', ['鼎泰豐']], ['台北兩天，一定要去西門町逛街', ['西門町'], ['逛街']], ['台北兩天，一定要去台北101看夜景', ['台北101'], ['夜景']], ['台中兩天，一定要去科博館', ['科博館']], ['高雄三天，想去駁二、吃丹丹漢堡', ['駁二', '丹丹漢堡']], ['台北三天，一定要去動物園', ['動物園']],
    ['台北兩天，想去看博物館', [], ['看展']], ['大阪四天，想去樂園玩', [], ['樂園']], ['台南兩天，一定要睡到十點', []], ['台南三天，一定要坐高鐵去', []], ['花蓮三天，一定要去人少一點的', []], ['台中兩天，一定要去山上', []], ['台北三天，一定要去小朋友喜歡的', []], ['台南兩天，一定要吃早餐', []], ['大阪四天，一定要去買藥妝', [], ['逛街']], ['東京四天，一定要去不用排隊的', []], ['花蓮兩天，一定要看到日出', []], ['台南三天，務必安排休息時間', []],
  ] as [string, string[], string[]?][]) { assert.deepEqual(h(s).must ?? [], want, s); assert.deepEqual(h(s).like?.filter(x => x !== '小吃美食'), like, s); }
});
test('有誰不吃什麼、走不動，講的是裡面的一個人，不是一共幾個人去；各種說法都聽得懂', () => {
  for (const [s, want] of [
    ['四個朋友去高雄三天，有一個人不吃牛', { people: 4, who: ['朋友'], care: ['不吃牛'] }], ['五個人去花蓮三天，一個人海鮮過敏', { people: 5, care: ['海鮮過敏'] }], ['全家六個人去台中三天，其中兩個人吃素', { people: 6, who: ['家人'], care: ['吃素'] }], ['跟三個同事去曼谷三天，有人不太能吃辣', { people: 4, who: ['同事'], care: ['不太能吃辣'] }], ['有一個人吃素，台南三天', { care: ['吃素'] }], ['一個人去台南三天，吃素', { people: 1, who: ['自己'], care: ['吃素'] }], ['三個同學去墾丁三天', { people: 3, who: ['朋友'] }],
    ['帶婆婆去香港三天，她不能走太久', { who: ['長輩'], care: ['不能走太久'] }], ['台中三天，我媽腳不方便', { who: ['長輩'], care: ['腳不方便'] }], ['我媽說台南很好玩，想去三天', {}], ['東京三天，她不敢吃生的', { care: ['不吃生食'] }], ['台中三天，要推娃娃車', { care: ['嬰兒車'] }], ['曼谷三天，花生會過敏', { care: ['花生過敏'] }], ['九份三天，膝蓋會痛，不能爬樓梯', { care: ['膝蓋會痛', '不能爬樓梯'] }],
  ] as [string, Heard][]) { const { where, days, ...got } = h(s); assert.equal(days, 3, s); assert.ok(where, s); assert.deepEqual(got, want, s); }
});
test('不想去的是要避開，不是愛那一種', () => {
  for (const x of ['夜市不去也可以', '不去夜市也可以']) assert.deepEqual(h('台南三天，' + x), { where: '台南', days: 3 }, x);
  assert.deepEqual(h('花蓮四天，不想去夜市'), { where: '花蓮', days: 4, care: ['不去夜市'] }); assert.deepEqual(h('東京五天，不要去迪士尼，想去晴空塔').care, ['不去迪士尼']); assert.deepEqual(h('不想去夜市'), { care: ['不去夜市'] });
  for (const s of ['台南三天，不想逛街', '沖繩四天，不愛購物', '不喜歡爬山，花蓮兩天', '台南三天，不要夜市']) assert.equal(h(s).like, undefined, s); assert.deepEqual(h('花蓮三天不要爬山，想看海').like, ['海邊']);
});
test('說「不」的不能當成「是」：不吃素、不會暈船、不用推車、不怕高；小孩不去、不帶小孩就不算跟誰去', () => {
  for (const s of ['我們都不吃素', '我們沒有吃素', '都不是素食者', '沒有人會暈船', '不太會暈車', '不用輪椅', '不帶推車', '我不怕高', '沒有懷孕', '沒有人對海鮮過敏', '對花生不過敏', '膝蓋已經好了', '可以吃辣', '不吃早餐', '不帶小孩', '小孩不去', '不跟爸媽去']) assert.deepEqual(h(`台南三天，${s}`), { where: '台南', days: 3 }, s);
  assert.deepEqual(h('台南三天，小孩不用推車了'), { where: '台南', days: 3, who: ['小孩'] }); assert.deepEqual(h('不帶小孩去台南三天，就我跟老婆').who, ['另一半']); assert.deepEqual(h('跟朋友去台南三天，老婆不去').who, ['朋友']);
});
test('有素食也好、沒有也好的，不是他的條件；只有早上、只有初一十五吃素的，不是每一餐都要', () => {
  const care = (s: string) => h(`台南三天，${s}`).care; for (const s of ['不一定要素食', '不一定要吃素', '不用特別找素食', '不要安排素食餐廳', '別排素食餐廳', '素食也可以', '葷素都可以', '葷食素食都行', '素食不是必要', '素食餐廳太多了', '有一餐想吃素']) { assert.equal(care(s), undefined, s); assert.equal(h(`台南三天，${s}`).where, '台南', s); }
  for (const [s, want] of [['要素食', '素食'], ['一定要素食', '素食'], ['鍋邊素也可以', '鍋邊素'], ['兩個人全素', '全素'], ['我吃早素', '吃早素'], ['早餐吃素，午餐晚餐都可以', '吃早素'], ['奶奶初一、十五要吃素', '初一十五吃素']]) assert.deepEqual(care(s), [want], s);
  // 初一是哪幾天吃素，不是那天出發。他吃素，只是不用特地找：照樣要記著
  assert.equal(h('台南三天，初一十五吃素').start, undefined); assert.equal(h('大年初一去台南三天').start, '2027-02-06'); assert.deepEqual(h('我吃素，不用特別找素食餐廳').care, ['吃素']); for (const s of ['不用特別找素食餐廳', '不一定要素食', '素食也可以']) assert.equal(amend({ care: ['吃素'] }, s, T), null, s);
});
test('一口氣講好幾樣的一樣一樣記；過敏的說法很多種都聽得懂；八十歲的是長輩，不是小孩', () => {
  for (const [s, care] of [['不吃牛跟豬', ['不吃牛', '不吃豬']], ['不吃牛、不吃羊', ['不吃牛', '不吃羊']], ['不吃牛羊', ['不吃牛', '不吃羊']], ['不吃內臟跟香菜', ['不吃內臟', '不吃香菜']], ['我對蝦子過敏', ['蝦過敏']], ['對花生跟蝦過敏', ['花生過敏', '蝦過敏']], ['海鮮、堅果都過敏', ['海鮮過敏', '堅果過敏']], ['過敏原是花生、蝦', ['花生過敏', '蝦過敏']], ['乳糖不耐', ['乳糖不耐']], ['麩質過敏', ['麩質過敏']], ['蝦不能吃', ['不吃蝦']], ['有點怕高', ['怕高']], ['我懷孕 20 週', ['懷孕']], ['不想吃拉麵', ['不吃拉麵']]] as [string, string[]][]) assert.deepEqual(h(`台南三天，${s}`), { where: '台南', days: 3, care }, s);
  for (const [s, who] of [['帶七十歲的媽媽', ['長輩']], ['帶 72 歲的爸爸', ['長輩']], ['帶八十幾歲的阿嬤', ['長輩']], ['帶六歲的女兒', ['小孩']], ['帶十二歲的兒子', ['小孩']]] as [string, string[]][]) assert.deepEqual(h(`台南三天，${s}`).who, who, s); assert.equal(h('台南三天，我四十歲').who, undefined);
});
test('不太想去的是不去，沒有一定要去的兩邊都不記；特別、分別的「別」不是不要', () => {
  for (const [s, care] of [['不太想去花園夜市', ['不去花園夜市']], ['不是很想去赤崁樓', ['不去赤崁樓']], ['不去夜市', ['不去夜市']], ['夜市就不去了', ['不去夜市']], ['赤崁樓不用去', ['不去赤崁樓']], ['不要排林百貨', ['不去林百貨']], ['絕對不要去夜市', ['不去夜市']], ['不要夜市', ['不去夜市']], ['不去夜市也可以', undefined], ['沒有一定要去赤崁樓', undefined], ['赤崁樓不一定要去', undefined], ['不想排隊', undefined], ['不要排太滿', undefined]] as [string, string[]?][]) { const got = h(`台南三天，${s}`); assert.deepEqual([got.care, got.must, got.like], [care, undefined, undefined], s); }
  for (const s of ['絕對不要排迪士尼', '不想去迪士尼', '不要迪士尼']) { const got = h(`東京五天，${s}`); assert.deepEqual([got.care, got.like], [['不去迪士尼'], undefined], s); } assert.equal(h('東京五天，不一定要去迪士尼').like, undefined);
  assert.deepEqual(h('東京五天，特別去看富士山').must, ['富士山']); assert.deepEqual(h('東京五天，特別想去晴空塔').must, ['晴空塔']); assert.equal(h('關西五天，分別去大阪和京都').care, undefined);
});
test('換行、空白隔開的是兩件事；條列的也聽得懂；到飽、跟家人一起玩不是名字；「或」是有一個就好', () => {
  assert.deepEqual(h('東京五天\n一定要去淺草寺\n兩大一小\n步調輕鬆'), { where: '東京', days: 5, people: 3, who: ['小孩'], pace: '輕鬆', must: ['淺草寺'] });
  assert.deepEqual(h('地點：台南\n天數：三天\n人數：4 人\n預算：每人 8000\n想去：林百貨、赤崁樓\n不想去：夜市'), { where: '台南', days: 3, people: 4, budget: '每人 8000', must: ['林百貨', '赤崁樓'], care: ['不去夜市'] });
  for (const [s, must, care] of [['台南三天，想去林百貨 赤崁樓', ['林百貨', '赤崁樓']], ['台南三天，不想去夜市 想去林百貨', ['林百貨'], ['不去夜市']], ['東京五天，一定要看得到富士山', ['富士山']], ['東京五天，想去迪士尼跟家人一起玩', ['迪士尼']], ['京都三天，一定要去清水寺或金閣寺', ['清水寺或金閣寺']], ['台南三天，一定要排林百貨', ['林百貨']]] as [string, string[], string[]?][]) { assert.deepEqual(h(s).must, must, s); assert.deepEqual(h(s).care, care, s); }
  for (const s of ['台南三天，一定要吃到飽', '台南三天，一定要排休息時間', '想去大阪或京都五天']) assert.equal(h(s).must, undefined, s);
});
test('每天十點出門是幾點，不是十個點；「一天排 6 站太趕」「不要一天 5 個點」不是要排那麼多', () => {
  for (const s of ['每天 10 點多才出門', '每天 9 點起床', '每天十點開始就好', '每天三點就要回飯店', '不要一天排 5 個點']) assert.equal(h(`台南三天，${s}`).pace, undefined, s);
  assert.equal(h('台南三天，一天排 6 站太趕').pace, '輕鬆'); assert.equal(h('台南三天，每天最多三站').pace, '輕鬆'); assert.equal(h('台南三天，一天 5 個點').pace, '緊湊');
});
test('預算講一段的，兩頭都要記；1.5~2 萬不是 1 月 5 日；日本兩週是十四天', () => {
  for (const [s, budget] of [['預算 3-5 萬', '3-5 萬'], ['預算一萬五到兩萬', '一萬五到兩萬'], ['預算 1.5~2 萬', '1.5~2 萬'], ['預算 20000-30000', '20000-30000'], ['預算 2 萬 5', '2 萬 5'], ['一個人一萬五到兩萬', '一個人一萬五到兩萬'], ['總共五萬', '總共五萬'], ['預算 3000，不要太趕', '3000']]) { const got = h(`沖繩四天，${s}`); assert.deepEqual([got.budget, got.start, got.people, got.days], [budget, undefined, undefined, 4], s); }
  assert.equal(h('去日本兩週').days, 14); assert.equal(h('去日本兩週').where, '日本');
});
test('預算「一萬兩千」要聽完，後面的幾個人、幾天不是錢；一個人的、一天的、哪一國的錢要一起留著，不然會拿去跟整趟比', () => {
  for (const [s, budget, people, days] of [
    ['預算一萬兩千', '一萬兩千'], ['預算一萬兩千五以內', '一萬兩千五以內'], ['預算1萬2500', '1萬2500'], ['預算 1 萬 2 千 5', '1 萬 2 千 5'], ['預算3千5', '3千5'], ['預算一百二十萬', '一百二十萬'], ['總共 20,000', '總共 20,000'],
    ['預算1萬 2個人', '1萬', 2], ['預算1萬2人', '1萬', 2], ['預算三萬三個人', '三萬', 3], ['預算 1 萬 2 大 1 小', '1 萬', 3], ['預算2萬 5天4夜', '2萬', undefined, 5], ['預算兩萬五天四夜', '兩萬', undefined, 5], ['預算兩萬五，五天四夜', '兩萬五', undefined, 5], ['預算2萬5 大家都想泡湯', '2萬5'],
    ['預算2個人5萬', '5萬', 2], ['預算 5 天 3 萬', '3 萬', undefined, 5], ['預算不高 3個人', '省一點', 3], ['預算有限 2大1小', '省一點', 3],
    ['一個人預算兩萬', '一個人兩萬'], ['我們四個人，一個人預算兩萬', '一個人兩萬', 4], ['每個人的預算大概 2 萬', '每個人大概 2 萬'], ['預算兩萬一個人', '兩萬一個人'], ['預算一萬五一個人', '一萬五一個人'], ['預算 2 萬/人', '2 萬/人'], ['我一個人，預算兩萬', '兩萬', 1], ['預算兩萬一個人去', '兩萬', 1],
    ['預算一天三千', '一天三千'], ['每人每天預算 2000', '每人每天 2000'], ['預算3000/天', '3000/天'], ['預算三千，一天走三個點', '三千'], ['預算10萬日圓', '10萬日圓'], ['機票預算一萬兩千'], ['晚餐預算 500'], ['想吃小吃預算兩萬', '兩萬'], ['想租車 預算兩萬', '兩萬'],
  ] as [string, string?, number?, number?][]) { const got = h(`京都，${s}`); assert.deepEqual([got.budget, got.people, got.days], [budget, people, days], s); }
  const b: Brief = { people: 2, budget: '兩萬' }; assert.equal(amend(b, '預算改成一萬兩千', T)!.budget, '一萬兩千'); assert.equal(amend(b, '預算差不多三萬', T)!.budget, '三萬'); for (const s of ['預算再多 5000', '預算少一萬', '機票預算一萬', '住宿預算一晚 3000']) assert.equal(amend(b, s, T), null, `${s}：不是整趟改成這樣`);
});
test('數字旁邊空了一格也一樣：「跟 3 個朋友」不是另外一天，「3 月 5 天」不是 3/5；真的有兩天可以選的還是兩天', () => {
  const cases: [string, Heard][] = [
    ['3/12 跟 3 個朋友去京都五天', { where: '京都', start: '2027-03-12', days: 5, people: 4, who: ['朋友'] }],
    ['3/12 和 2 位同事去台南', { where: '台南', start: '2027-03-12', people: 3, who: ['同事'] }],
    ['3/12跟3歲的兒子去宜蘭', { where: '宜蘭', start: '2027-03-12', who: ['小孩'] }],
    ['12 號跟 3 個朋友去京都', { where: '京都', start: '2027-01-12', people: 4, who: ['朋友'] }],
    ['3/12、9:30 出發去台南', { where: '台南', start: '2027-03-12' }],
    ['12 月 3 個人去京都', { where: '京都', when: '12 月', people: 3 }],
    ['3月5天4夜去京都', { where: '京都', when: '3 月', days: 5 }],
    ['2027 年 3 月 5 天去京都', { where: '京都', when: '3 月', days: 5 }],
    ['4 月 2 大 1 小去沖繩', { where: '沖繩', when: '4 月', people: 3, who: ['小孩'] }],
    // 後面接的字剛好也能拿來數東西
    ['3/12 或 3/19 天氣好就去台南', { where: '台南', when: '3/12 或 3/19' }],
    ['3/5或3/12大阪五天', { where: '大阪', when: '3/5 或 3/12', days: 5 }],
    ['3/12 或 13 名古屋三天', { where: '名古屋', when: '3/12 或 3/13', days: 3 }],
    ['3 月 12 晚上出發去京都', { where: '京都', start: '2027-03-12' }],
    ['3/12天氣好就去台南', { where: '台南', start: '2027-03-12' }],
    // 一段日子後面講回來，說的是最後一天
    ['3/12-3/15 晚上回來，去京都', { where: '京都', start: '2027-03-12', days: 4 }],
    ['3/12 到 3/15 回來', { start: '2027-03-12', days: 4 }],
  ];
  for (const [s, want] of cases) assert.deepEqual(all(s), want, s);
});
test('幾天也會用回來那天講：週三到五、週六日、3/15 回來；不用開車不是要開車；四口就是四個人', () => {
  const cases: [string, Heard][] = [
    ['下週三到五去台南出差', { where: '台南', start: '2027-01-06', days: 3 }],
    ['這禮拜六日去台中', { where: '台中', start: '2027-01-02', days: 2 }],
    ['週五到週日去台中', { where: '台中', start: '2027-01-01', days: 3 }],
    ['星期五下班後出發去新竹，週日回來', { where: '新竹', start: '2027-01-01', days: 3 }],
    ['下週五去台北，週一回來', { where: '台北', start: '2027-01-08', days: 4 }],
    ['3/12 出發去花蓮，3/15 晚上回來', { where: '花蓮', start: '2027-03-12', days: 4 }],
    ['12/30 去沖繩，1/3 回來', { where: '沖繩', start: '2026-12-30', days: 5 }],
    ['5 號去台東，8 號回來', { where: '台東', start: '2027-01-05', days: 4 }],
    ['我們家四口暑假要去北海道，大概七天', { where: '北海道', when: '7 月', days: 7, people: 4, who: ['家人'] }],
    ['想找一個不用開車的地方，兩個人，兩天', { days: 2, people: 2, ride: '大眾運輸' }],
    ['一個人去京都散心，四天', { where: '京都', days: 4, people: 1, who: ['自己'] }],
    ['周末去宜蘭礁溪泡溫泉，當天來回', { where: '宜蘭礁溪', days: 1, like: ['泡湯'] }],
    ['情人節想去台南，兩天', { where: '台南', when: '情人節', days: 2 }],
    ['情人節去哪裡好玩', { when: '情人節' }],
    ['3/5出發3/9回', { start: '2027-03-05', days: 5 }],
    ['禮拜六早上去禮拜天晚上回，清境，兩大兩小', { where: '清境', start: '2027-01-02', days: 2, people: 4, who: ['小孩'] }],
    ['週五請假去台中三天', { where: '台中', start: '2027-01-01', days: 3 }],
    ['日月潭騎腳踏車兩天', { where: '日月潭', days: 2 }],
    ['不用自己開車的那種，帶爸媽', { ride: '大眾運輸', who: ['長輩'] }],
    ['幫爸媽安排台東三天，他們自己去', { where: '台東', days: 3, who: ['長輩'] }],
    ['我跟老婆還有兩個小孩去沖繩', { where: '沖繩', people: 4, who: ['另一半', '小孩'] }],
    ['帶兩個小孩去沖繩', { where: '沖繩', who: ['小孩'] }],
  ];
  for (const [s, want] of cases) assert.deepEqual(all(s), want, s);
  // 上班的日子不是要去玩的日子，日本不是「六日」，天氣不是「六天」
  for (const x of ['週一到週五要上班，想去台南', '我週一到週五，每天晚上都有空，想去台北']) assert.equal(h(x).start, undefined, x); assert.deepEqual(all('下週六日本五天'), { where: '日本', start: '2027-01-09', days: 5 }); assert.equal(h('下週六天氣好的話去台中').days, undefined);
});
test('聽不準的不要亂猜：讀不懂的地名留空字串，第三天不是三天，一個人一萬不是一個人去', () => {
  assert.equal(h('大阪京都奈良五天').where, '大阪京都奈良'); assert.equal(h('大阪三天、京都兩天').where, '', '有兩段，不要只唸其中一段'); assert.equal(h('大阪三天、京都兩天').days, 5);
  assert.equal(h('第三天鬆一點').days, undefined); assert.equal(h('兩三天就好').days, undefined);
  assert.equal(h('去沖繩，一個人一萬以內').people, undefined); assert.equal(h('10/1 日本七天').start, '2027-10-01'); assert.equal(h('10/1 日本七天').where, '日本');
  assert.equal(h('2/30 出發').start, undefined, '沒有這一天'); assert.equal(h('我朋友推薦台南').who, undefined);
  // 「一家店」不是一家人，百貨公司不是公司
  for (const x of ['台南三天，找一家好吃的牛肉湯', '加一家咖啡廳', '去名古屋逛百貨公司', '飯店附近有全家便利商店']) assert.equal(h(x).who, undefined, x);
  for (const x of ['我們一家去台南', '一家大小去墾丁', '一家四口去沖繩', '全家去宜蘭']) assert.deepEqual(h(x).who, ['家人'], x); assert.deepEqual(h('公司旅遊去花蓮').who, ['同事']);
  // 全形、簡略、沒有標點都要聽得懂
  assert.deepEqual(all('３／１２出發兩個人'), { start: '2027-03-12', people: 2 }); assert.deepEqual(all(''), {});
});
test('講到的日子不一定是要走的那天：不行的、有事的、之後、以前、好幾天有空', () => {
  const cases: [string, Heard][] = [
    ['3/12 不行，3/19 去台南三天，兩個人，輕鬆', { where: '台南', start: '2027-03-19', days: 3, people: 2, pace: '輕鬆' }],
    ['除了 3/12 都可以，台南三天', { where: '台南', days: 3 }],
    ['3/14 要上班，所以 3/12 去台南兩天', { where: '台南', start: '2027-03-12', days: 2 }],
    ['我 3/20 要考試，考完想去台南三天', { where: '台南', days: 3 }],
    ['3/20 考完試想去台南三天', { where: '台南', when: '3/20 之後', days: 3 }],
    ['2/14 生日，3 月想去台南三天', { where: '台南', when: '3 月', days: 3 }],
    ['3/12 之後想去台南三天', { where: '台南', when: '3/12 之後', days: 3 }],
    ['3/12 以後才有空，想去台南三天', { where: '台南', when: '3/12 之後', days: 3 }],
    ['1/20 後放假，想去台南玩三天', { where: '台南', when: '1/20 之後', days: 3 }],
    ['工作到 1/15，之後想去日本五天', { where: '日本', when: '1/15 之後', days: 5 }],
    ['3/12 以前去台南三天', { where: '台南', when: '3/12 以前', days: 3 }],
    ['4/1 前要回來，想去沖繩四天', { where: '沖繩', when: '4/1 以前', days: 4 }],
    ['3/12 或 3/19 去台南三天', { where: '台南', when: '3/12 或 3/19', days: 3 }],
    ['3/12 到 3/20 之間去台南，三天', { where: '台南', when: '3/12 之後', days: 3 }],
    ['3/12 下班後出發去台南，兩天', { where: '台南', start: '2027-03-12', days: 2 }],
    ['3/12 結婚紀念日想去台南', { where: '台南', start: '2027-03-12', people: 2, who: ['另一半'] }],
    ['明天要上班，下週五去台中兩天', { where: '台中', start: '2027-01-08', days: 2 }],
    ['老婆 5 月生日，想帶她去日本五天', { where: '日本', days: 5, people: 2, who: ['另一半'] }],
    ['7 月太熱，10 月去日本七天', { where: '日本', when: '10 月', days: 7 }],
    ['過年後想去台南三天', { where: '台南', when: '過年後', days: 3 }], ['過年前去台南三天', { where: '台南', when: '過年前', days: 3 }],
    ['避開過年，台南三天', { where: '台南', days: 3 }], ['台南三天，不要過年去', { where: '台南', days: 3 }], ['清明連假前去花蓮三天', { where: '花蓮', when: '清明前', days: 3 }],
    // 跨年份、只講幾號、農曆
    ['12/31 到 1/2 去台中', { where: '台中', start: '2026-12-31', days: 3 }], ['12/30-1/2 去沖繩', { where: '沖繩', start: '2026-12-30', days: 4 }],
    ['我 15 日要去台南', { where: '台南', start: '2027-01-15' }], ['15 日去台南，玩兩天', { where: '台南', start: '2027-01-15', days: 2 }], ['12 號到 14 號 花蓮', { where: '花蓮', start: '2027-01-12', days: 3 }], ['12-14 號去花蓮', { where: '花蓮', start: '2027-01-12', days: 3 }],
    ['0312 去台南三天', { where: '台南', start: '2027-03-12', days: 3 }], ['下週一到下週三去台中', { where: '台中', start: '2027-01-04', days: 3 }],
    ['除夕到初三去日月潭', { where: '日月潭', start: '2027-02-05', days: 4 }], ['初二回娘家，初三想去宜蘭兩天', { where: '宜蘭', start: '2027-02-08', days: 2 }],
    ['3 月或 4 月去京都五天', { where: '京都', when: '3、4 月', days: 5 }], ['三月下旬去東京', { where: '東京', when: '3 月底' }], ['母親節帶媽媽去宜蘭兩天', { where: '宜蘭', when: '母親節', days: 2, who: ['長輩'] }],
  ];
  for (const [s, want] of cases) assert.deepEqual(all(s), want, s);
  assert.equal(hear('明年 3 月去日本', '2027-01-15').when, '2028 年 3 月'); assert.equal(h('明年 3 月去日本').when, '3 月');
});
test('幾天不要一直加：其中一天、一天三個景點都在裡面；大阪三天京都兩天才是加起來', () => {
  for (const [s, n] of [['台南三天，其中一天去高雄', 3], ['台南三天，一天大概三個景點', 3], ['台南三天，一天排三個景點就好', 3], ['台南五天，中間兩天想去高雄', 5], ['京都五天，留一天去奈良', 5], ['去沖繩四天，其中兩天租車', 4], ['東京五天，一天去迪士尼', 5], ['五天，大阪三天、京都兩天', 5], ['大阪三天，京都兩天', 5], ['一天去台南，兩天去高雄', 3]] as const) assert.equal(h(s).days, n, s);
  assert.equal(h('東京五天，迪士尼一天').days, undefined, '分不出來是五天還是六天，就再問他');
});
test('打招呼、客氣話不是地名；沒列在表上的也不會只憑兩個字就當成要去的地方', () => {
  for (const s of ['可以幫我排行程嗎', '能幫我規劃旅行嗎', '幫我排個行程好嗎', '想請你幫我安排行程，可以嗎', '你能幫我排旅行嗎', '我們兩個人想去玩', '你好', '謝謝']) assert.equal(h(s).where, undefined, s);
  assert.equal(h('我們兩個人想去玩').people, 2); assert.equal(h('哈囉你好，我想去台南三天').where, '台南'); assert.equal(h('想去台南可以嗎').where, '台南'); assert.equal(h('想去能登半島四天').where, '能登半島'); assert.equal(h('6/15 早上的飛機去大阪').where, '大阪');
  assert.equal(h('想去三天，地點你推薦').where, '', '交給我們挑，不用再問去哪'); assert.equal(h('想去綠島潛水，要考證照，預算一萬五').where, '綠島', '別的字看不懂，地名認得'); assert.equal(h('台南五天，中間兩天想去高雄').where, '');
  assert.equal(known('京都三月會冷嗎'), '京都'); assert.equal(known('大阪跟京都哪個好玩'), undefined); assert.equal(known('你好'), undefined);
  for (const s of ['台南', '京都奈良', '小琉球']) assert.ok(wants(s, h(s)), s); for (const s of ['哈哈', '忘記帳號了', '日本現在幾度']) assert.ok(!wants(s, h(s)), s);
});
test('貼上來的東西很長、中間一大段空白，也不會卡住', () => {
  const t = performance.now(); for (const x of ['週一' + ' '.repeat(20_000) + 'x', '3/12' + ' '.repeat(20_000) + '台南', '1'.repeat(20_000), '一'.repeat(20_000), '3/12-'.repeat(5000), '想去台南玩三天跟朋友吃小吃'.repeat(1000), /* 拿掉星期幾、葷素之後，剩下的又是一大段空白 */ ...['同事', '朋友', '爸媽', '小孩'].flatMap(w => [w + '（六） '.repeat(1000), w + '素的'.repeat(1500)])]) { hear(x, T); wants(x, {}); amend({ people: 2 }, x, T); }
  assert.ok(performance.now() - t < 2000); assert.equal(h('3/12' + ' '.repeat(500) + '台南').where, '台南');
});
test('只問沒講的；講完了、說不用問、差一點小事都不打斷', () => {
  const ask = (s: string) => (wants(s, h(s)) ? need(s, h(s)) : null);
  assert.deepEqual(ask('我想去台南玩'), ['when', 'days', 'who', 'pace']); assert.deepEqual(ask('幫我排行程'), ['where', 'when', 'days', 'who', 'pace']);
  assert.deepEqual(ask('台南三天兩夜'), ['when', 'who', 'pace']); assert.deepEqual(ask('3 月去台南三天，兩個人，輕鬆'), ['when', 'who'], '只說了幾月，日子還是要問');
  assert.deepEqual(ask('3/12 去台南三天，跟朋友四個人，輕鬆一點'), []); assert.deepEqual(ask('3/12 去台南三天，四個人，輕鬆一點'), [], '只差跟誰去');
  for (const s of ['台南三天，其他你決定', '直接幫我排台南三天', '台南三天，不用問我']) assert.deepEqual(ask(s), [], s);
  assert.deepEqual(ask('台南三天，日期都可以'), ['when', 'who', 'pace'], '日期都可以不等於什麼都可以');
  // 問問題、打招呼、記帳、貼現成的行程，都不是要排一趟新的
  for (const s of ['台南三月會冷嗎', '你好', '你會做什麼', 'x', '晚餐 1200 我付', '帶長輩去日本要準備什麼', '第 1 天 09:00 赤崁樓\n第 2 天 10:00 安平']) assert.equal(ask(s), null, s);
  for (const s of ['可以幫我排台南三天嗎', '台南三天怎麼排']) assert.ok(ask(s)?.length, s);
  assert.ok(asking('要帶雨傘嗎') && !asking('可以幫我排台南三天嗎')); assert.ok(rush('好') && rush('OK') && rush('開始排') && !rush('好想去台南'));
  assert.ok(quizzed('去台南幾天？幾個人去？步調要輕鬆還是緊湊？') && !quizzed('台南三天排好了。'));
});
test('還沒挑日子：先抓一天，都在今天之後，短的落在週末，避開過年', () => {
  assert.equal(propose({ days: 3 }, T), '2027-01-29'); assert.equal(propose({ days: 3, when: '3 月' }, T), '2027-03-12'); assert.equal(propose({ days: 2, when: '下週末' }, T), '2027-01-09');
  assert.equal(propose({ days: 4, when: '過年' }, T), '2027-02-06', '2027 年初一。瀏覽器內建的農曆會差一天'); assert.equal(propose({ days: 2, when: '跨年' }, T), '2026-12-31');
  const d = (iso: string, n: number) => new Date(engine.addDays(iso, n) + 'T00:00:00Z').getUTCDay();
  for (let i = 0; i < 366; i++) {
    const today = engine.addDays('2026-12-29', i);
    for (const days of [2, 3, 4, 5]) { const s = propose({ days }, today); assert.ok(s > today, today); assert.equal(d(s, days - 1), 0, `${today} 起 ${days} 天，最後一天是星期日`); }
    for (const when of ['1 月', '7 月底', '這週末', '下週', '過年', '中秋', '清明', '聖誕節']) assert.ok(propose({ when }, today) > today, today + when);
    for (const q of quick({ when: '3 月', days: 3 }, today)) assert.ok(q.start! > today && q.start!.slice(5, 7) === '03');
  }
  assert.deepEqual(quick({ days: 3 }, T), [{ label: '下週末', when: '下週末' }]); assert.deepEqual(quick({ days: 7 }, T), []);
  // 之後、以前、過年後：先抓的那天要說得通
  for (const [when, days, want] of [['3/12 之後', 3, '2027-03-19'], ['3/12 以前', 3, '2027-03-05'], ['1/2 以前', 3, '2026-12-30'], ['3/12 或 3/19', 3, '2027-03-12'], ['過年後', 5, '2027-02-17'], ['過年前', 2, '2027-01-30'], ['清明前', 3, '2027-03-26'], ['3、4 月', 5, '2027-03-10'], ['2028 年 過年', 5, '2028-01-26']] as const) assert.equal(propose({ when, days }, T), want, when);
  assert.equal(propose({ when: '過年後', days: 5 }, '2027-02-08'), '2027-02-17', '初三說的過年後是今年'); assert.deepEqual(quick({ when: '3/12 或 3/19' }, T).map(q => q.start), ['2027-03-12', '2027-03-19']); assert.equal(quick({ when: '過年後' }, T).length, 3);
});
test('替他說的那句話，和聽到了什麼', () => {
  const x: Heard = { where: '台南', start: '2027-03-12', days: 3, people: 2, who: ['另一半'], pace: '輕鬆' };
  assert.equal(says(x, x.start!), '去台南，3/12（五）出發，3 天，2 個人，跟另一半，步調輕鬆。'); assert.deepEqual(gist({ where: '台南', days: 3 }), ['台南', '3 天']); assert.deepEqual(gist({ where: '' }), []);
  assert.equal(says({ where: '台南' }, '2027-01-29'), '去台南，日期還沒定，先抓 1/29（五）出發。其他你決定。'); assert.match(says({}, '2027-01-29'), /^地點你推薦，/);
  // 自己說出來的話，再聽一次要一樣
  assert.deepEqual(h(says(x, x.start!)), x);
});
test('一次講一點，後來說的蓋過前面說的', () => {
  assert.deepEqual(merge({ where: '台南', when: '3 月', like: ['夜景'] }, { start: '2027-03-12', like: ['海邊'] }), { where: '台南', start: '2027-03-12', like: ['夜景', '海邊'] });
  assert.equal(merge({ where: '台南' }, { where: '' }).where, '台南', '聽不懂的不要蓋掉聽懂的'); assert.deepEqual(lack(merge(h('我想去台南玩'), h('3/12 出發三天，兩個人，輕鬆'))), ['who']);
});
test('排好之後又說多一個人、有人吃素，條件跟著改；只動某一天、只是問問題的不算', () => {
  const b = { people: 2, who: ['另一半'], pace: '輕鬆' };
  assert.deepEqual(amend(b, '改成四個人', T), { ...b, people: 4 }); assert.deepEqual(amend(b, '爸媽也要去，改成四個人', T), { ...b, people: 4, who: ['另一半', '長輩'] }); assert.deepEqual(amend(b, '改成跟朋友去', T)!.who, ['朋友']);
  assert.deepEqual(amend(b, '我媽吃素', T)!.care, ['吃素']); assert.equal(amend(b, '整趟緊湊一點', T)!.pace, '緊湊');
  assert.equal(amend(b, '多一個人', T)!.people, 3); assert.equal(amend(b, '爸媽也要去', T)!.people, 4); assert.deepEqual(amend(b, '朋友也要去', T), { who: ['另一半', '朋友'], pace: '輕鬆' }, '不知道多幾個，就別留著兩個人'); assert.deepEqual(amend({ people: 3, who: ['另一半', '小孩'] }, '不帶小孩了，兩個人就好', T), { people: 2, who: ['另一半'] });
  assert.deepEqual(amend(b, '改成我自己去', T), { people: 1, who: ['自己'], pace: '輕鬆' }); assert.equal(amend(b, '有一個人吃素', T)!.people, 2); assert.equal(amend({ pace: '緊湊' }, '太趕了', T)!.pace, '輕鬆'); assert.equal(amend(b, '太鬆了', T)!.pace, '緊湊'); assert.equal(amend(b, '跟同事借車，改成開車', T)!.ride, '開車');
  assert.deepEqual(amend(b, '爸媽也要去，第二天鬆一點', T), { ...b, people: 4, who: ['另一半', '長輩'] }, '同一句裡，整趟的收、那一天的不收');
  // 點名的、要避開的、預算也會改口：後來說的算數
  const c: Brief = { people: 2, must: ['林百貨', '牛肉湯'], care: ['不去夜市'] }; assert.deepEqual(amend(c, '想去奇美博物館', T)!.must, ['林百貨', '牛肉湯', '奇美博物館']); for (const s of ['林百貨不去了', '把林百貨拿掉', '不要去林百貨']) assert.deepEqual(amend(c, s, T)!.must, ['牛肉湯'], s); assert.deepEqual(amend(c, '不要去林百貨', T)!.care, ['不去夜市', '不去林百貨']);
  const night = amend(c, '還是想去花園夜市', T)!; assert.deepEqual(night.must, ['林百貨', '牛肉湯', '花園夜市']); assert.equal(night.care, undefined); assert.equal(amend(c, '預算改成一個人五千', T)!.budget, '一個人五千'); assert.deepEqual(amend(c, '想多排咖啡廳', T)!.like, ['咖啡廳']); assert.equal(amend(c, '晚餐預算 500', T), null);
  assert.deepEqual(merge({ care: ['不去夜市', '吃素'] }, { must: ['花園夜市'] }), { care: ['吃素'], must: ['花園夜市'] }); assert.deepEqual(merge({ must: ['林百貨'] }, { care: ['不去林百貨'] }), { care: ['不去林百貨'] });
  for (const s of ['第二天鬆一點', '這站換成別的', '兩個人要花多少錢？', '我朋友說台南好玩', '晚上想去夜市', '台南還有什麼好吃的', '晚餐改成吃素的', '把晚餐換成素食餐廳', '訂四個人的位子，換一家', '改成 3 個人的房間', '跟爸媽視訊，留半小時', '爸媽家附近的餐廳換掉', '我朋友也想去那家咖啡廳', '加一家適合小孩的餐廳', '搭公車太久，換一站近的', '幫朋友帶伴手禮，加一站名產店', '一個人一間房', '有朋友在台南，想去找他']) assert.equal(amend(b, s, T), null, s);
});

const day = { slots: [{ name: '赤崁樓', time: '09:00–10:00', lat: 22.9975, lng: 120.2025 }] }, begun = (x: Heard) => settle(x, T).reduce<Trip | null>((t, op) => applyOp(t, op)?.trip ?? t, null)!;
test('點名的：說不去了、換成別的才拿掉；「不要拿掉」「旁邊那站」「換掉順序」「改第三天去」都還是要去', () => {
  const b: Brief = { must: ['林百貨', '安平古堡'] }, left = (s: string) => (amend(b, s, T) ?? b).must;
  for (const s of ['林百貨不去了', '林百貨就不用了', '把林百貨拿掉', '不要去林百貨', '不要林百貨', '林百貨不要', '林百貨拿掉好了', '不太想去林百貨', '林百貨就算了', '跳過林百貨', '刪除林百貨', '林百貨換成赤崁樓', '林百貨刪掉，改去赤崁樓', '林百貨不去也可以', '第二天的林百貨拿掉', '林百貨沒興趣']) assert.deepEqual(left(s), ['安平古堡'], s);
  for (const s of ['林百貨不要拿掉', '不要把林百貨拿掉', '不要刪掉林百貨', '林百貨別刪', '林百貨不要換掉', '別忘了林百貨', '刪掉安平古堡後面那站', '取消林百貨旁邊的飯店', '林百貨旁邊的飯店不要', '林百貨附近那家不吃了', '林百貨跟安平古堡換掉順序', '林百貨換成下午去', '林百貨改成第二天', '林百貨不要排太早', '林百貨不用待那麼久', '第二天不去林百貨，改第三天去', '林百貨不見了', '沒有排林百貨']) assert.deepEqual(left(s), b.must, s);
  for (const s of ['把林百貨跟安平古堡都拿掉', '林百貨和安平古堡都不去了']) assert.equal(amend(b, s, T)!.must, undefined, s);
  assert.deepEqual(amend({ must: ['清水寺或金閣寺'] }, '清水寺不去了', T), { must: ['金閣寺'], care: ['不去清水寺'] }); assert.equal(amend({ must: ['清水寺或金閣寺'] }, '清水寺跟金閣寺都不去', T)!.must, undefined);
});
test('後來說沒有、說好了、說可以吃了，前面記的就拿掉；小孩不用推車，小孩還是要去', () => {
  const b: Brief = { people: 4, who: ['小孩', '長輩'], care: ['吃素', '暈車', '不吃牛', '花生過敏', '推車', '膝蓋不好'] }, gone = (s: string) => { const x = amend(b, s, T) ?? b; return b.care!.filter(c => !x.care?.includes(c)).join('、'); };
  for (const [s, want] of [['其實我們不吃素', '吃素'], ['現在可以吃牛了', '不吃牛'], ['不會暈車了', '暈車'], ['小孩不用推車了', '推車'], ['膝蓋已經好多了', '膝蓋不好'], ['花生沒有過敏', '花生過敏'], ['沒有人對花生過敏', '花生過敏'], ['小孩不吃辣', ''], ['爸爸膝蓋不好', ''], ['有人可以吃豬', '']] as const) { assert.equal(gone(s), want, s); assert.deepEqual((amend(b, s, T) ?? b).who, b.who, s); }
  for (const [s, who] of [['小孩不去了', ['長輩']], ['爸媽不來了', ['小孩']], ['不帶小孩了', ['長輩']], ['小孩不想去博物館', b.who], ['小孩不吃辣', b.who], ['小孩不要排太累', b.who]] as [string, string[]][]) assert.deepEqual((amend(b, s, T) ?? b).who, who, s);
});
test('嫌太多的不是想多排：「咖啡廳太多了」拿掉咖啡廳，「多排一點」才是加', () => {
  const b: Brief = { like: ['小吃美食', '老街古蹟', '咖啡廳'] }, like = (s: string, x = b) => (amend(x, s, T) ?? x).like;
  for (const s of ['咖啡廳太多了', '不要那麼多咖啡廳', '少排咖啡廳', '咖啡廳可以少一點']) assert.deepEqual(like(s), ['小吃美食', '老街古蹟'], s); for (const s of ['不用排那麼多老街', '不要再排老街了', '少一點老街']) assert.deepEqual(amend(b, s, T), { like: ['小吃美食', '咖啡廳'] }, s);
  for (const s of ['咖啡廳太多了', '博物館太多了，換一個', '不用排那麼多老街', '不要那麼多咖啡廳', '老街人太多了', '老街很多人']) assert.equal(amend({}, s, T), null, s);
  for (const s of ['多排一點咖啡廳', '咖啡廳多一點', '想多去幾間咖啡廳']) assert.deepEqual(amend({}, s, T), { like: ['咖啡廳'] }, s);
  // 幾點、太趕不是要改成一天幾站
  for (const s of ['每天 10 點再出門就好', '每天 9 點以前要回到飯店', '不要一天排 5 個點']) assert.equal(amend({ pace: '剛好' }, s, T), null, s); assert.equal(amend({ pace: '剛好' }, '一天排 6 站太趕', T)!.pace, '輕鬆');
});
test('條件跟著行程走，但不算行程：檢核看不到、分享頁和匯出檔裡沒有', () => {
  const t = tidy({ ...sample(), brief: { people: 2, who: ['另一半', '外星人'], pace: '很快', care: ['懷孕'], days: 999, x: 1 } } as Trip);
  assert.deepEqual(t.brief, { people: 2, who: ['另一半'], care: ['懷孕'] }); assert.deepEqual(check(t), check(sample())); assert.deepEqual(bare(t), sample());
  assert.doesNotMatch(engine.buildHTML('<!doctype html><title></title>__TRIP_DATA__<!--TRIP--></html>', t, ''), /懷孕|brief/);
  assert.deepEqual(trimBrief({}), {}, '空的也代表問過了'); for (const bad of [null, 'x', 3, []]) assert.equal(trimBrief(bad), undefined);
  assert.equal(applyOp(t, { set: 'brief', value: { pace: '緊湊' } })!.label, null); assert.equal(applyOp(t, { set: 'brief', value: null })!.trip.brief, undefined);
});
test('開始排之前先記進行程；模型不能改條件，也不能改他挑好的出發日', () => {
  const t = begun({ where: '台南', start: '2027-03-12', days: 2, people: 2, pace: '輕鬆' }); assert.deepEqual(t.brief, { days: 2, people: 2, pace: '輕鬆' }); assert.equal(t.startDate, '2027-03-12'); assert.equal(t.title, '台南 2 天 1 夜'); assert.equal(begun({ where: '花蓮', days: 1 }).title, '花蓮 1 天'); assert.equal(begun({ where: '日本' }).title, '日本'); assert.equal(begun({ where: '', days: 3 }).title, undefined, '認不出地名就等模型取');
  const a = new Turn(t); assert.ok(a.told); assert.equal(a.apply(a.guard({ set: 'brief', value: { people: 9 } })), false); a.apply(a.guard({ reset: true })); a.apply(a.guard({ set: 'startDate', value: '2027-03-13' })); a.apply(a.guard({ set: 'day', n: 1, value: day }));
  assert.equal(a.trip!.startDate, '2027-03-12'); assert.equal(a.trip!.brief!.people, 2, '重來也留著'); assert.equal(a.expect, 2, '說好兩天，只寫了一天'); assert.match(a.todo().missing.join(), /總共 2 天，但第 2 天還沒寫/);
  // 日子是先幫他抓的，模型看得懂他的話就讓它改
  const g = begun({ where: '台南' }), b = new Turn(g); assert.equal(g.brief!.guess, true); assert.equal((b.guard({ set: 'startDate', value: '2027-06-02' }) as any).value, '2027-06-02');
  assert.deepEqual(begun({ where: '台南', when: '3 月', days: 3 }).brief, { days: 3, guess: true, when: '3 月' }, '只說了 3 月，沒排成再來一次時還要記得'); assert.equal(trimBrief({ when: '3 月' })!.when, undefined, '日子挑好了就不用留');
  // 聽錯了：他的話裡真的有模型寫的那天，照模型的。回程那天不算；在卡片上改過的，看最後一句
  const at = (heard: string, value: string, start = '2027-03-12') => { const x = new Turn(begun({ where: '台南', start, days: 3 })); x.heard = heard; return (x.guard({ set: 'startDate', value }) as any).value; };
  assert.equal(at('3/12 有別的安排，還是 3/19 去台南好了', '2027-03-19'), '2027-03-19'); assert.equal(at('3/12 去台南，3/14 回來', '2027-03-14'), '2027-03-12'); assert.equal(at('3/12-3/14 去台南', '2027-03-14'), '2027-03-12'); assert.equal(at('3/12 去台南三天\n去台南，3/19（五）出發，3 天。', '2027-03-12', '2027-03-19'), '2027-03-19');
  // 排好的行程換一趟新的：人和步調留著，天數不留；改出發日不受影響
  const c = applyOp({ ...t, days: [day] }, { reset: true })!.trip; assert.deepEqual(c, { days: [], brief: { people: 2, pace: '輕鬆' } }); const e = new Turn({ ...t, days: [day] }); assert.ok(!e.told); assert.equal((e.guard({ set: 'startDate', value: '2027-05-01' }) as any).value, '2027-05-01');
});
test('提示詞：有條件就直接排，沒有就先問；問過了還反問要催', () => {
  const o = { today: '2026-12-29（週二）', web: false, errors: [], warnings: [], text: '我想去台南玩', mode: 'tools' as const };
  const no = buildTurn({ ...o, trip: null }); assert.match(no, /目前還沒有行程/); assert.match(no, /先一次問完/); assert.doesNotMatch(no, /【這趟的條件】/);
  const yes = buildTurn({ ...o, trip: begun({ start: '2027-03-12', days: 3, people: 3, who: ['小孩'], pace: '輕鬆', care: ['吃素'] }) });
  assert.match(yes, /【這趟的條件】/); assert.match(yes, /出發日：2027-03-12，3\/12（五）\n/); assert.match(yes, /總共 3 天/); assert.ok(yes.includes(PACE.輕鬆[1])); assert.match(yes, /一定要注意：吃素/); assert.match(yes, /有小孩/); assert.match(yes, /不要再反問，現在就呼叫 set_trip/); assert.match(yes, /目前還沒有行程/);
  assert.match(buildTurn({ ...o, trip: begun({}) }), /還沒決定，這天是先抓的/); assert.match(buildTurn({ ...o, trip: begun({ when: '過年後' }) }), /只說「過年後」，這天是先抓的/);
  const later = buildTurn({ ...o, text: '第二天鬆一點', trip: { ...sample(), brief: { people: 2, pace: '輕鬆' } } }); assert.match(later, /【目前這份的條件】/); assert.doesNotMatch(later, /"brief"|還沒有行程|總共/);
  assert.ok(unwritten('請問要去幾天？', '我想去台南玩', true) && !unwritten('請問要去幾天？', '我想去台南玩') && !unwritten('會冷。', '台南三月會冷嗎', true)); assert.match(turnNudge('text', true), /不要再反問/); assert.doesNotMatch(turnNudge('text'), /反問/);
});
test('問過哪幾題：存得下來，模型看得到，舊的格式不會壞', () => {
  const ms = [{ id: 'a', role: 'user', parts: [{ type: 'text', text: '我想去台南玩' }] }, { id: 'b', role: 'assistant', parts: [{ type: 'text', text: '再問你幾件事，就開始排。' }, { type: 'data-ask', data: ['when', 'pace'] }] }] as Msg[];
  assert.deepEqual(slim(ms), ms); assert.match(history(ms)[1].content, /畫面上已經問了哪天出發、步調/); assert.doesNotMatch(history([{ ...ms[1], parts: [{ type: 'text', text: '好' }, { type: 'data-ask', data: 'x' as any }] }])[0].content, /系統記錄/);
});
test('條件寫成給人看的和給模型看的', () => {
  assert.deepEqual(facts({ people: 4, who: ['家人', '小孩'], pace: '剛好', from: '台北', ride: '租車', budget: '一般', like: ['夜景'], care: ['吃素'] }), ['4 個人', '跟家人', '帶小孩', '步調剛好', '從台北出發', '租車', '預算一般', '想多排夜景', '吃素']);
  assert.deepEqual(facts({}), []); assert.deepEqual(terms({}), []); assert.match(terms({ who: ['長輩'] }).join(), /一段路走 15 分鐘以內.*少爬樓梯/); assert.deepEqual(facts({ budget: '兩萬', must: ['林百貨', '牛肉湯'], care: ['吃素'] }), ['預算兩萬', '要有林百貨、牛肉湯', '吃素']); assert.match(terms({ must: ['林百貨'], care: ['吃素', '怕冷'] }).join('\n'), /他點名的，都要排進去：林百貨[^]*吃素、怕冷[^]*吃素：每一餐都要有素的可以吃/);
});

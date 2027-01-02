// 他講的條件有沒有照做：程式數得出來的才講，講的時候把數到什麼寫出來；看不出來的說看不出來。說錯一次就沒人信了，所以這裡對的是一句一句的話。
import assert from 'node:assert/strict';
import test from 'node:test';
import { aboutTerms, amend, retune } from '../shared/ask.ts';
import { bare, CARE, facts, KID, LATE, LIKE, PACE, RIDE, RIDE_MAX, terms, trimBrief, WALK, type Brief } from '../shared/brief.ts';
import { afresh, met, okay, spoken, sumOf, unmet } from '../shared/met.ts';
import { TOUR_PAGE } from '../shared/proof.ts';
import { buildTurn, turnFix } from '../shared/prompt.ts';
import { holds } from '../shared/spots.ts';
import { finish, type Left } from '../shared/text-turn.ts';
import { applyOp, asTrip, tidy, Turn, type Trip } from '../shared/trip.ts';
import { sample } from './mock-llm.ts';

const on = (brief: Brief, t: object = sample()) => ({ ...tidy(structuredClone(t) as Trip), brief }) as Trip;
/** 每個條件一行：做到的寫「好」，沒做到的寫「沒」，說不準的寫「看」 */
const said = (t: Trip) => Object.fromEntries(met(t).terms.map(m => [m.ask, [...(m.good ? [`好 ${m.good}`] : []), ...spoken(m.lines.filter(l => l.miss)).map(s => `沒 ${s}`), ...spoken(m.lines.filter(l => !l.miss)).map(s => `看 ${s}`)].join('｜')]));
const stop = (name: string, time = '10:00–11:00', o: object = {}) => ({ name, time, lat: 23, lng: 120.2, period: 'morning', review: '', ...o }), trip = (...days: object[]): Trip => ({ title: '測試', destination: '台南', startDate: '2027-03-12', days: days.map(d => ({ slots: [], ...d })) }) as unknown as Trip;
const at = (mode: string, duration: string) => ({ transport: { from: '前一站', mode, duration } });

test('範例的台南：每個條件講數到什麼，沒做到的寫第幾天、哪一站', () => {
  assert.deepEqual(said(on({ pace: '輕鬆', who: ['小孩', '長輩'], care: ['吃素', '膝蓋不好', '不吃牛', '花生過敏'], like: ['泡湯', '小吃美食'], ride: '大眾運輸', from: '台北', budget: '一個人一萬', must: ['林百貨', '奇美博物館'] })), {
    '步調輕鬆（一天 2、3 站）': '好 每天 3 站', 要有林百貨: '好 第 1 天', 要有奇美博物館: '沒 還沒排進去',
    帶小孩: '沒 第 1 天「大東夜市」一待就是 2 小時｜沒 第 2 天「花園夜市」一待就是 2 小時 30 分｜沒 第 3 天「臺南國家美術館（原南美館 2 館）」一待就是 2 小時',
    '帶長輩、膝蓋不好': '沒 第 3 天走到「神農街」要 20 分鐘｜沒 第 3 天走到「藍晒圖文創園區」要 20 分鐘',
    吃素: '沒 第 2 天早餐「金土產牛肉湯」寫的都是葷的｜沒 第 3 天早餐「阿堂鹹粥」寫的都是葷的｜沒 第 3 天午餐「葉家小卷米粉」寫的都是葷的｜看 第 1 天午餐「富盛號碗粿」、第 1 天點心「莉莉水果店」、第 2 天午餐「周氏蝦捲總店」，沒寫有沒有素的，先問',
    不吃牛: '沒 第 2 天早餐「金土產牛肉湯」有牛肉：牛肉湯', 花生過敏: '看 寫出來的菜裡沒有花生，點餐前還是要問店家', 想多排泡湯: '沒 沒看到有排', 想多排小吃美食: '好 第 1 天「大東夜市」、第 2 天「花園夜市」',
    不開車: '好 沒有要自己開車的，有 4 段坐計程車', 從台北出發: '好 去程、回程都寫了', 預算一個人一萬: '好 行程估 NT$8,000–9,000／人',
  });
  assert.deepEqual(said(on({ pace: '緊湊', ride: '開車', from: '高雄', budget: '5000', people: 2, care: ['不去夜市', '暈車', '懼高'] })), {
    '步調緊湊（一天 5、6 站）': '沒 第 2 天只排了 3 站', 不去夜市: '沒 第 1 天排了「大東夜市」｜沒 第 2 天排了「花園夜市」', 暈車: '好 最久的一段坐 30 分鐘', 懼高: '好 沒有要上高處的', 開車: '沒 沒有一段車程是開車', 從高雄出發: '沒 還沒寫怎麼去、怎麼回', '預算 5000': '沒 行程估 NT$8,000–9,000／人，超過了',
  });
});
test('範例的沖繩：好幾天都一樣的合成一句，像而已的請他看一下', () => {
  const t = said(on({ pace: '輕鬆', who: ['長輩'], care: ['暈車', '不吃豬'], must: ['水族館', '古宇利島', '首里城'], ride: '租車', budget: '2 萬', people: 2 }, sample('okinawa-4d3n')));
  assert.equal(t['步調輕鬆（一天 2、3 站）'], '沒 第 3 天排了 4 站｜沒 第 4 天早上 08:15 就開始了'); assert.equal(t['要有水族館'], '好 第 2 天'); assert.equal(t['要有古宇利島'], '看 第 2 天有「古宇利大橋」，看看是不是這個'); assert.equal(t['要有首里城'], '好 第 4 天');
  assert.equal(t['暈車'], '沒 第 2 天到「沖繩美麗海水族館」要坐 2 小時 30 分的車｜沒 第 2 天回住的地方要坐 1 小時 10 分的車'); assert.equal(t['不吃豬'], '沒 第 1 天晚餐「暖暮 那霸牧志店」有豬肉：豚骨拉麵，煎餃 6 顆多半也有｜沒 第 4 天早餐「豬肉蛋飯糰 牧志市場店」有豬肉：豬肉蛋飯糰'); assert.equal(t['租車'], '好 10 段車程裡 8 段是租車'); assert.equal(t['預算 2 萬'], '看 行程估 NT$18,000–24,000／人，看你說的是一個人還是全部');
  const four = [stop('甲', '10:00–11:00'), stop('乙', '12:00–13:00'), stop('丙', '14:00–15:00'), stop('丁', '16:00–17:00')]; assert.deepEqual(unmet(on({ pace: '輕鬆' }, trip({ slots: four }, { slots: four.slice(0, 3) }, { slots: four }))), ['步調輕鬆（一天 2、3 站）：第 1、3 天排了 4 站']);
});
test('分寸跟寫給模型看的一樣：講了幾分鐘、幾站，就照那個數字量', () => {
  const told = terms({ who: ['小孩', '長輩'], care: ['膝蓋不好', '暈車'], pace: '輕鬆' }).join('\n'); assert.match(told, /一站不要超過一個半小時/); assert.equal(KID, 90); assert.match(told, new RegExp(`一段路走 ${WALK} 分鐘以內`)); assert.match(told, new RegExp(`一段車不要超過 ${RIDE_MAX / 60} 小時`)); assert.match(told, new RegExp(`晚上 ${LATE - 12} 點前結束`)); for (const [say, model, lo, hi] of Object.values(PACE)) { assert.match(say, new RegExp(`${lo}、${hi} 站`)); assert.match(model, new RegExp(`一天 ${lo} 到 ${hi} 個點`)); }
  const miss = (b: Brief, d: object) => unmet(on(b, trip(d))).length, end = (x: string) => ({ slots: [stop('甲', `19:00–${x}`)] });
  for (const [m, n] of [[15, 0], [16, 1]] as const) assert.equal(miss({ care: ['膝蓋不好'] }, { slots: [stop('甲'), stop('乙', '12:00–13:00', at('步行', `約 ${m} 分鐘`))] }), n, `走 ${m} 分`); for (const [m, n] of [[60, 0], [61, 1]] as const) assert.equal(miss({ care: ['暈車'] }, { slots: [stop('甲', '10:00–11:00', at('公車', `約 ${m} 分鐘`))] }), n, `坐 ${m} 分`);
  for (const [x, n] of [['20:30', 0], ['20:31', 1]] as const) assert.equal(miss({ who: ['小孩'] }, end(x)), n, x); assert.equal(miss({ who: ['長輩'] }, { slots: [stop('甲', '20:00–21:00')] }), 0); assert.equal(miss({ who: ['長輩'] }, { slots: [stop('甲', '20:00–21:05')] }), 1);
});
test('不亂說：看不出來的不說做到了，也不說沒做到', () => {
  const ask = (b: Brief, t: Trip) => said(on(b, t));
  // 走多久、幾點、菜色沒寫，就說沒寫
  assert.equal(ask({ care: ['膝蓋不好'] }, trip({ slots: [stop('甲'), stop('乙', '12:00–13:00', at('步行', ''))] })).膝蓋不好, '看 有 1 段沒寫要走多久'); assert.equal(ask({ who: ['小孩'] }, trip({ slots: [stop('甲', ''), stop('乙', '')] })).帶小孩, '看 行程沒寫幾點，看不出來'); assert.equal(ask({ care: ['吃素'] }, trip({ slots: [stop('甲')] })).吃素, '看 行程還沒寫吃什麼');
  // 名字、菜名長得像的不算
  const eat = (place: string, dishes: string[] = [], note = '') => trip({ slots: [stop('甲')], dining: [{ meal: '午餐', place, time: '12:00–13:00', note, dishes: dishes.map(name => ({ name, price: '' })) }] }), veg = (...a: Parameters<typeof eat>) => ask({ care: ['吃素'] }, eat(...a)).吃素, no = (care: string, ...a: Parameters<typeof eat>) => ask({ care: [care] }, eat(...a))[care];
  assert.match(veg('素樸小館'), /沒寫有沒有素的/); assert.match(veg('元素餐廳', ['牛排']), /寫的都是葷的/); assert.equal(veg('清心素食'), '好 1 餐都寫得出素的'); assert.equal(veg('春水堂', ['素麵線']), '好 1 餐都寫得出素的'); assert.match(veg('阿霞飯店', ['紅蟳米糕', '炒青菜']), /沒寫有沒有素的/);
  assert.equal(no('不吃牛', '鮮奶冰店', ['牛奶冰', '牛軋糖']), '好 寫出來的菜裡沒有牛肉'); assert.match(no('不吃牛', '老店', ['牛肉麵']), /^沒 第 1 天午餐「老店」有牛肉：牛肉麵/); assert.match(no('不吃牛', '老店', ['牛肉麵', '陽春麵']), /別點牛肉麵/); assert.equal(no('不吃牛', '老店', ['牛肉麵'], '不吃牛可換雞肉'), '看 第 1 天午餐「老店」有牛肉：牛肉麵，寫了「不吃牛可換雞肉」'); assert.match(no('蝦蟹過敏', '老店', ['鮮蝦餛飩', '乾麵']), /^沒 第 1 天午餐「老店」有蝦蟹：鮮蝦餛飩｜看 點餐前還是要問店家/);
  // 會過敏的永遠不說「都可以」
  for (const c of ['花生過敏', '堅果過敏', '牛奶過敏', '蛋過敏', '麩質過敏', '蝦蟹過敏', '海鮮過敏']) { const s = ask({ care: [c] }, sample() as Trip)[c]; assert.match(s, /點餐前還是要問店家/, c); assert.doesNotMatch(s, /^好/, c); }
  // 過站不算一站；樂園待一整天、早起看日出是本來就這樣
  assert.equal(ask({ pace: '輕鬆' }, trip({ slots: [stop('高鐵台南站', '09:00–09:10'), stop('甲'), stop('乙', '12:00–13:00'), stop('丙', '14:00–15:00')] }))['步調輕鬆（一天 2、3 站）'], '好 3 站'); assert.match(ask({ who: ['小孩'] }, trip({ slots: [stop('義大遊樂世界', '10:00–17:00')] })).帶小孩, /^好/); assert.match(ask({ pace: '輕鬆' }, trip({ slots: [stop('阿里山看日出', '05:30–07:00'), stop('乙')] }))['步調輕鬆（一天 2、3 站）'], /^好/);
  // 趕車、在飯店吃早餐，不算出門玩；在外面吃的才算
  const early = (place: string, name = '甲') => ask({ pace: '輕鬆' }, trip({ slots: [stop(name, name === '甲' ? '10:00–11:00' : '07:30–07:50'), stop('乙', '12:00–13:00')], dining: [{ meal: '早餐', place, time: '08:00–08:30' }] }))['步調輕鬆（一天 2、3 站）']; assert.match(early('飯店早餐'), /^好/); assert.match(early('飯店早餐', '台北車站'), /^好/); assert.equal(early('阿堂鹹粥'), '沒 第 1 天早上 08:00 就開始了');
  // 地名的一部分不算：碼頭、海鮮街不是海邊
  assert.equal(ask({ like: ['海邊'] }, trip({ slots: [stop('海鮮街')] }))['想多排海邊'], '沒 沒看到有排'); assert.match(ask({ like: ['海邊'] }, trip({ slots: [stop('漁光島沙灘')] }))['想多排海邊'], /^好/);
  // 程式沒有辦法數的，老實說
  assert.deepEqual(met(on({ care: ['怕冷', '怕熱'], budget: '省一點', like: ['拍照'] })).blind, ['怕冷', '怕熱', '拍照', '預算省一點']); assert.deepEqual(met(on({ budget: '一般' })), { terms: [], blind: [] });
  // 沒講條件、還沒排、別人看的那份，什麼都沒有
  const none = { terms: [], blind: [] }; assert.deepEqual(met(null), none); assert.deepEqual(met(sample() as Trip), none); assert.deepEqual(met({ days: [], brief: { pace: '輕鬆' } } as unknown as Trip), none); assert.deepEqual(met(bare(on({ pace: '輕鬆', care: ['吃素'] }))), none);
});
test('吃的：菜名寫明的、通常會有的都講；說明在講別的不算交代，有交代的把那一句引出來，會過敏的永遠不說沒有', () => {
  const eat = (care: string, dishes: string[], note = '', place = '老店') => said(on({ care: [care] }, trip({ slots: [stop('甲')], dining: [{ meal: '午餐', place, time: '12:00–13:00', note, dishes: dishes.map(name => ({ name, price: '' })) }] })))[care], where = '第 1 天午餐「老店」';
  // 「沒有訂位」「也有外帶」不是在講花生
  for (const note of ['', '沒有訂位，要排隊', '也有外帶', '假日也有開', '沒有冷氣']) assert.equal(eat('花生過敏', ['花生豬腳'], note), `沒 ${where}有花生：花生豬腳｜看 點餐前還是要問店家`, note);
  assert.equal(eat('花生過敏', ['潤餅'], '不加花生粉就好'), `看 ${where}的潤餅多半有花生，寫了「不加花生粉就好」｜看 點餐前還是要問店家`); assert.equal(eat('花生過敏', ['潤餅（不加花生粉）']), `看 ${where}的潤餅寫了「不加花生粉」｜看 點餐前還是要問店家`);
  // 括號裡交代的是那一道：「請店家不要加辣」不能說它有辣的，「不吃牛的點這個」不能說它有牛肉；寫的是料，還是要算
  for (const [care, dish] of [['不吃辣', '青木瓜沙拉（請店家不要加辣）'], ['不吃牛', '豬肉拌麵（不吃牛的點這個）'], ['不吃豬', '水餃（可換素餡，不要豬肉）'], ['不吃牛', '牛肉麵（不吃牛的可換豬肉麵）']]) assert.match(eat(care, [dish]), /^好 寫出來的菜裡沒有/, dish); for (const [care, dish, say] of [['不吃牛', '招牌麵（牛肉）', '招牌麵'], ['不吃辣', '炒麵（小辣）', '炒麵'], ['不吃牛', '飯（不辣，牛肉）', '飯']]) assert.match(eat(care, [dish]), new RegExp(`^沒 ${where}有.+：${say}$`), dish);
  assert.equal(eat('不吃辣', ['青木瓜沙拉（請店家不要加辣）', '冬蔭功']), `好 其他的菜名裡沒有辣的｜看 ${where}別點冬蔭功`); assert.equal(eat('花生過敏', ['潤餅（花生粉另外放）', '花生湯']), `沒 ${where}有花生：花生湯｜看 ${where}的潤餅寫了「花生粉另外放」｜看 點餐前還是要問店家`);
  for (const [care, dish, say] of [['花生過敏', '潤餅', '的潤餅多半有花生'], ['海鮮過敏', '鮮蚵湯', '有海鮮：鮮蚵湯'], ['海鮮過敏', '紅蟳米糕', '有海鮮：紅蟳米糕'], ['蛋過敏', '親子丼', '有蛋：親子丼'], ['魚過敏', '虱目魚粥', '有魚：虱目魚粥'], ['麩質過敏', '牛肉麵', '有小麥：牛肉麵'], ['乳糖不耐', '珍珠奶茶', '有奶製品：珍珠奶茶'], ['芒果過敏', '芒果冰', '有芒果：芒果冰']]) assert.equal(eat(care, [dish]), `沒 ${where}${say}｜看 點餐前還是要問店家`, `${care} ${dish}`);
  // 不吃的：猜的只請他先問，還有別的可以點就講別點哪一道
  assert.equal(eat('不吃豬', ['水餃']), `看 ${where}的水餃多半有豬肉，點之前先問`); assert.equal(eat('不吃豬', ['滷肉飯', '水餃']), `沒 ${where}有豬肉：滷肉飯，水餃多半也有`); assert.equal(eat('不吃辣', ['泰式炒河粉（不辣）', '打拋豬']), `好 其他的菜名裡沒有辣的｜看 ${where}別點打拋豬`); assert.equal(eat('不吃豬', ['福建炒麵（去豬肉）']), '好 寫出來的菜裡沒有豬肉'); assert.equal(eat('不吃牛', ['水餃', '牛肉麵'], '', '老張牛肉麵'), '沒 第 1 天午餐「老張牛肉麵」有牛肉：牛肉麵');
  // 表上沒有的看菜名有沒有寫到那幾個字；蔥、蒜菜名多半不寫，不能說沒有
  assert.equal(eat('不吃鴨', ['烤鴨']), `沒 ${where}有鴨：烤鴨`); assert.equal(eat('不吃拉麵', ['牛肉湯']), '好 寫出來的菜裡沒有拉麵'); assert.equal(eat('不吃蔥', ['蔥油餅', '豆漿']), `看 ${where}別點蔥油餅`); assert.deepEqual(met(on({ care: ['不吃蔥'] })).blind, ['不吃蔥']);
  // 「沒有素食」「素有台南第一之稱」都不是有素的
  const veg = (note: string, dishes = ['牛肉湯']) => eat('吃素', dishes, note); for (const note of ['沒有素食', '不提供素食', '素食者不適合', '沒有蔬食']) assert.equal(veg(note), `沒 ${where}寫了「${note}」`, note); assert.equal(veg('素有「台南第一」之稱'), `沒 ${where}寫的都是葷的`); for (const note of ['可做素食', '有素的']) assert.equal(veg(note), '好 1 餐都寫得出素的', note);
});
test('走路、坐車、坐船：說明一句一句看，沒寫的說沒寫；渡輪、小輪都是船，「兩個半小時」讀得懂', () => {
  const ask = (b: Brief, ...a: object[]) => said(on(b, trip({ slots: a }))), ride = (mode: string, duration: string) => ask({ care: ['暈車', '暈船'] }, stop('甲'), stop('阿里山', '15:00–16:00', at(mode, duration)));
  for (const s of ['石階陡，要爬 300 階', '石階陡，不好走', '沒有電梯，要爬 300 階', '沒有無障礙設施，要爬樓梯', '要爬 300 階，輪椅不能上去']) assert.match(ask({ care: ['膝蓋不好'] }, stop('赤崁樓', '10:00–11:00', { review: s })).膝蓋不好, /第 1 天「赤崁樓」寫「.+」，先看好不好走/, s);
  assert.equal(ask({ care: ['膝蓋不好'] }, stop('步道', '10:00–11:00', { review: '平緩好走，推車也可以' }), stop('乙', '13:00–14:00', at('計程車', '10 分鐘'))).膝蓋不好, '好 站跟站之間都不是用走的'); assert.equal(ask({ care: ['膝蓋不好'] }, stop('甲'), stop('乙', '13:00–14:00')).膝蓋不好, '看 有 1 段沒寫怎麼去'); assert.equal(ask({ care: ['膝蓋不好'] }, stop('甲'), stop('乙', '13:00–14:00', at('步行', '10–20 分鐘'))).膝蓋不好, '看 第 1 天走到「乙」要 10 到 20 分鐘');
  assert.equal(ask({ who: ['小孩'] }, stop('甲', '10:00–11:00'), stop('乙', '12:00')).帶小孩, '看 有 1 站沒寫待到幾點');
  for (const [mode, t, say] of [['客運', '約兩個半小時', '沒 第 1 天到「阿里山」要坐 2 小時 30 分的車'], ['駕車', '70 分鐘', '沒 第 1 天到「阿里山」要坐 1 小時 10 分的車'], ['客運', '1–3 小時', '看 第 1 天到「阿里山」要坐 1 小時到 3 小時的車'], ['客運', '', '看 有 1 段車沒寫要坐多久'], ['區間車', '70 分鐘', '好 站跟站之間都不用坐車'], ['火車轉公車', '兩小時', '看 第 1 天到「阿里山」要 2 小時，裡面有坐車的']]) assert.equal(ride(mode, t).暈車, say, mode + t);
  assert.equal(ride('天星小輪', '10 分鐘').暈船, '看 第 1 天到「阿里山」要坐 10 分鐘的船'); for (const name of ['旗津渡輪', '天星小輪', '水上巴士']) assert.equal(ask({ care: ['暈船'] }, stop(name)).暈船, `看 第 1 天「${name}」看起來要坐船`, name); assert.equal(ask({ care: ['暈船'] }, stop('搭船遊龜山島')).暈船, '沒 第 1 天「搭船遊龜山島」要坐船'); assert.match(ask({ care: ['暈船'] }, stop('Super Nintendo World')).暈船, /^好/);
  // 大段的交通寫在行前那一格
  const far = on({ care: ['暈船', '暈車'] }, { ...trip({ slots: [stop('甲')] }), transport: { candidates: [{ kind: 'bus', label: '台北→東港 客運 6 小時' }, { kind: 'ferry', label: '東港→小琉球 渡輪' }] } }); assert.match(said(far).暈船, /「東港→小琉球 渡輪」要坐船/); assert.match(said(far).暈車, /「台北→東港 客運 6 小時」要坐 6 小時的車/);
});
test('輪椅、素食看地圖上怎麼寫；沒寫、沒查過的都說不知道，請他先問', () => {
  const t = trip({ slots: [stop('甲館'), stop('乙寺', '12:00–13:00'), stop('丙塔', '14:00–15:00'), stop('丁園', '16:00–17:00')], dining: [{ meal: '午餐', place: '老店', dishes: [{ name: '牛肉麵', price: '' }] }, { meal: '晚餐', place: '小館', dishes: [] }] }), proof = { 甲館: { wheel: 'yes' }, 乙寺: { wheel: 'limited' }, 丙塔: { wheel: 'no' }, 老店: { veg: 'yes' }, 小館: { veg: 'no' } };
  const x = said({ ...on({ care: ['輪椅', '吃素'] }, t), proof } as Trip); assert.equal(x.輪椅, '沒 第 1 天「丙塔」地圖上寫輪椅進不去｜看 第 1 天「乙寺」地圖上寫輪椅只進得去一部分｜看 「丁園」，不知道輪椅進不進得去，去之前先問'); assert.equal(x.吃素, '沒 第 1 天晚餐「小館」地圖上寫沒有素的'); assert.match(said(on({ care: ['輪椅'] }, t)).輪椅, /^看 「甲館」「乙寺」「丙塔」，還有 1 處/);
});
test('點名的：名字多寫、少寫地名都算，吃的看菜名，只在說明裡提到的請他看', () => {
  const t = trip({ slots: [stop('東京迪士尼樂園'), stop('臺南市美術館 2 館', '12:00–13:00', { review: '旁邊就是林百貨' })], dining: [{ meal: '午餐', place: '老店', dishes: [{ name: '台南牛肉湯', price: '' }] }] }), x = said(on({ must: ['迪士尼', '台南牛肉湯', '牛肉湯', '林百貨', '奇美博物館', '台南市美術館'] }, t));
  assert.deepEqual(x, { 要有迪士尼: '好 第 1 天', 要有台南牛肉湯: '好 第 1 天', 要有牛肉湯: '好 第 1 天', 要有林百貨: '看 第 1 天有提到，沒有單獨排一站', 要有奇美博物館: '沒 還沒排進去', 要有台南市美術館: '好 第 1 天' });
});
test('點名用簡稱、別的叫法，也認得是同一個；差一點的請他看，不同的地方不能當成有', () => {
  const is = (k: string, name: string) => Object.values(said(on({ must: [k] }, trip({ slots: [stop(name)] }))))[0];
  for (const [k, name] of [['科博館', '國立自然科學博物館'], ['北美館', '臺北市立美術館'], ['海生館', '國立海洋生物博物館'], ['科工館', '國立科學工藝博物館'], ['南美館', '台南市美術館 1 館'], ['奇美館', '奇美博物館'], ['台史博', '國立臺灣歷史博物館'], ['傳藝中心', '國立傳統藝術中心'], ['傳藝中心', '宜蘭傳藝園區'], ['南故宮', '國立故宮博物院南部院區']]) assert.equal(is(k, name), `好 第 1 天「${name}」`, k);
  assert.equal(is('清水寺或金閣寺', '鹿苑寺'), '好 第 1 天「鹿苑寺」', '有一個就好'); assert.equal(is('清水寺或金閣寺', '伏見稻荷大社'), '沒 還沒排進去');
  for (const [k, name] of [['故宮', '國立故宮博物院'], ['USJ', '日本環球影城'], ['洽圖洽週末市集', '恰圖恰週末市集'], ['金閣寺', '鹿苑寺'], ['黃大仙', '嗇色園黃大仙祠']]) assert.equal(is(k, name), '好 第 1 天', k);
  for (const [k, name] of [['台中公園', '中央公園'], ['兒樂', '兒童新樂園'], ['古宇利島', '古宇利大橋'], ['淺草寺', '淺草']]) assert.equal(is(k, name), `看 第 1 天有「${name}」，看看是不是這個`, k);
  for (const [k, name] of [['科博館', '國立台灣美術館'], ['北美館', '國立故宮博物院'], ['國美館', '國立歷史博物館'], ['東京車站', '上野車站'], ['高雄流行音樂中心', '台北流行音樂中心'], ['北美館', '新北市美術館'], ['迪士尼海洋', '東京迪士尼樂園'], ['昌德宮', '景福宮'], ['大東夜市', '花園夜市'], ['奇美博物館', '台南市美術館'], ['日月潭', '向山遊客中心']]) assert.equal(is(k, name), '沒 還沒排進去', k);
});
test('「一個人五千」「2 萬 5」是多少；不是台幣、看不出來就不算', () => {
  for (const [s, want] of [['一個人五千', { most: 5000, each: true }], ['一人一萬二', { most: 12_000, each: true }], ['2 萬', { most: 20_000 }], ['2萬5', { most: 25_000 }], ['30,000 以內', { most: 30_000 }], ['一萬五千', { most: 15_000 }], ['兩個人三萬', { most: 30_000, each: false }], ['全部 1.5 萬', { most: 15_000, each: false }], ['每個人 3k', { most: 3000, each: true }], ['5 萬日圓', null], ['一天三千', null], ['每人每天 2000', null], ['3000/天', null], ['不多', null], ['', null]] as const) assert.deepEqual(sumOf(s), want, s);
  for (const [s, most] of [['3-5 萬', 50_000], ['一萬五到兩萬', 20_000], ['兩三萬', 30_000], ['5000~8000', 8000], ['1.5–2 萬', 20_000], ['十萬', 100_000], ['一萬兩千', 12_000], ['一萬五以內', 15_000], ['一萬兩千五左右', 12_500], ['1萬2500', 12_500], ['1 萬 2 千 5', 12_500], ['3千500', 3500], ['一萬零五百', 10_500], ['一百二十萬', 1_200_000]] as const) assert.deepEqual(sumOf(s), { most }, s);
  const ask = (budget: string, people?: number, total = 'NT$8,000–9,000／人') => { const t = on({ budget, people }); return Object.values(said({ ...t, budget: { ...(t as any).budget, total } } as Trip))[0]; };
  assert.match(ask('一個人八千五'), /抓緊一點才夠/); assert.match(ask('兩個人兩萬', 2), /^好/); assert.match(ask('兩個人一萬', 2), /超過了/); assert.match(ask('兩萬'), /看你說的是一個人還是全部/); assert.match(ask('一個人一萬', undefined, '約 NT$18,000'), /一個寫每人、一個寫全部/); assert.match(ask('兩萬', 2, '約 NT$30,000'), /看你說的是一個人還是全部/); assert.match(ask('一個人一萬', 2, '約 NT$18,000'), /^好/); assert.equal(ask('一萬', 2, '¥80,000／人'), '看 行程估 ¥80,000／人，不是台幣，比不出來'); assert.equal(ask('一萬', 2, ''), '看 行程沒寫總共要多少'); assert.match(ask('一個人一萬二', 2, '兩人共 NT$23,000'), /^好/); assert.match(ask('一個人一萬', 2, '2 人約 NT$23,000'), /超過了/); assert.match(ask('一個人一萬二', 2, '每人 NT$11,000，兩人共 NT$22,000'), /^好/);
  for (const [total, want] of [['約 1.5–2.2 萬／人', /抓緊一點才夠/], ['約 15,000–22,000／人', /抓緊一點才夠/], ['1.5 萬到 1.8 萬／人', /^好/], ['每人約 2 萬 5 千元', /超過了/], ['約 NT$18,000（約 ¥80,000）／人', /^好/], ['₩800,000', /不是台幣，比不出來/], ['US$800／人', /不是台幣，比不出來/]] as const) assert.match(ask('一個人兩萬', 2, total), want, total);
});
test('他說這樣就好的不再提，也會跟模型講；沒有別的才寫「你說這樣就好」', () => {
  const b: Brief = { who: ['小孩'], care: ['膝蓋不好'] }, t = on(b), knee = met(t).terms.find(m => m.ask === '膝蓋不好')!, two = knee.lines.map(l => okay(knee, l)); assert.equal(two.length, 2);
  const one = on({ ...b, fine: [two[0]] }); assert.deepEqual(unmet(one).filter(s => s.startsWith('膝蓋')), ['膝蓋不好：第 3 天走到「藍晒圖文創園區」要 20 分鐘']); assert.equal(said(on({ ...b, fine: two })).膝蓋不好, '好 你說這樣就好'); assert.match(terms({ ...b, fine: two }).join('\n'), /他看過、說這樣就好的，不用改：膝蓋不好：走到「神農街」要 20 分鐘；膝蓋不好：走到「藍晒圖文創園區」要 20 分鐘$/);
  assert.deepEqual(trimBrief({ fine: ['甲', 3, '', '甲', 'x'.repeat(201)] }), { fine: ['甲'] }); const wordy = okay({ ask: '要有' + '林'.repeat(24) }, { n: 1, say: `有「${'長'.repeat(300)}」，看看是不是這個`, miss: true }); assert.deepEqual(trimBrief({ fine: [wordy] }), { fine: [wordy] }, '句子再長，按了都要算數');
  // 說好的是「林百貨沒排」，奇美博物館沒排還是要提
  const both = on({ must: ['安平樹屋工坊', '奇美博物館'], fine: ['要有安平樹屋工坊：還沒排進去'] }, trip({ slots: [stop('赤崁樓')] })); assert.deepEqual(said(both), { 要有安平樹屋工坊: '好 你說這樣就好', 要有奇美博物館: '沒 還沒排進去' }); assert.equal(trimBrief({ fine: Array.from({ length: 200 }, (_, i) => `第 ${i} 句`) })!.fine!.length, 60); assert.deepEqual(facts({ fine: ['甲'] }), []);
});
test('AI 排完自己再看一次：第一次排、改條件、拿檢查的結果來改，都照條件全部看；平常改一小段只看這次才弄出來的', () => {
  const brief: Brief = { pace: '輕鬆', who: ['長輩'], care: ['吃素'], must: ['奇美博物館'], from: '高雄' }, t = on(brief), turn = (text: string, start: Trip | null = t) => { const x = new Turn(start, '2027-01-02'); x.hear([], text, aboutTerms(text, '2027-01-02')); return x; };
  const fresh = new Turn({ days: [], brief } as unknown as Trip, '2027-01-02'); t.days.forEach(({ date, ...d }, i) => fresh.apply({ set: 'day', n: i + 1, value: d })); assert.deepEqual(fresh.wishes().map(s => s.split('：')[0]), ['要有奇美博物館', '帶長輩', '吃素'], '還沒寫交通票券，先不說沒寫怎麼去'); fresh.apply({ set: 'transport', value: { candidates: [{ label: '高鐵 台北→台南', date: '2027-03-12' }] } }); assert.ok(fresh.wishes().some(s => s.startsWith('從高雄出發')));
  assert.deepEqual(fresh.wishes(3), ['帶長輩：第 3 天走到「神農街」要 20 分鐘；第 3 天走到「藍晒圖文創園區」要 20 分鐘', '吃素：第 3 天早餐「阿堂鹹粥」寫的都是葷的；第 3 天午餐「葉家小卷米粉」寫的都是葷的']);
  // 平常改：本來就沒做到的不提；這次才弄出來的才提，他自己要多排幾站不用管
  const a = turn('第二天換成去海邊'); assert.equal(a.strict, false); assert.deepEqual(a.wishes(), []); a.apply({ set: 'day', n: 2, value: { slots: [stop('甲', '10:00–11:00'), stop('乙', '11:40–12:00', at('步行', '約 40 分鐘')), stop('丙', '13:00–14:00'), stop('丁', '15:00–16:00')], dining: [{ meal: '午餐', place: '老店', dishes: [{ name: '烤雞', price: '' }] }] } as any }); assert.deepEqual(a.wishes(), ['帶長輩：第 2 天走到「乙」要 40 分鐘', '吃素：第 2 天午餐「老店」寫的都是葷的']);
  for (const s of ['改成四個人', '有人不吃牛', '整趟輕鬆一點', retune(brief, { ...brief, pace: '剛好' }), `這幾項沒照我說的條件做，幫我改好：\n- ${unmet(t)[0]}`]) assert.equal(turn(s).strict, true, s); for (const s of ['第三天晚餐換一家', '台南還有什麼好吃的', '把林百貨拿掉']) assert.equal(turn(s).strict, false, s);
});
test('收尾：條件只提一次，還有天數沒寫的時候先不提；跟衝突一起講；改不了就算了', async () => {
  const brief: Brief = { care: ['膝蓋不好'], pace: '輕鬆' }, full = on(brief), run = async (days: number, answer: (left: Left, turn: Turn) => void = () => {}) => { const turn = new Turn({ ...full, days: [], goal: 3 }, '2027-01-02'), asked: Left[] = [], status: string[] = []; turn.hear([], '台南三天'); full.days.slice(0, days).forEach(({ date, ...d }, i) => turn.apply({ set: 'day', n: i + 1, value: d })); await finish(turn, '台南三天', () => '排好了。', async (left, s) => { if (left !== 'nudge') { asked.push(left); answer(left, turn); } status.push(s); return true; }); return { asked, status }; };
  const a = await run(3); assert.deepEqual(a.asked.map(l => l.wish), [['膝蓋不好：第 3 天走到「神農街」要 20 分鐘；第 3 天走到「藍晒圖文創園區」要 20 分鐘']]); assert.deepEqual(a.status, ['有 1 項條件沒照做，正在改']);
  const b = await run(2, (_, turn) => { const { date, ...d } = full.days[2]; if (turn.trip!.days.length < 3) turn.apply({ set: 'day', n: 3, value: d }); }); assert.deepEqual(b.asked.map(l => [l.missing.length, l.wish.length]), [[1, 0], [0, 1]]); assert.deepEqual(b.status, ['還有幾天沒寫，接著寫', '有 1 項條件沒照做，正在改']);
  const fix = turnFix(a.asked[0], 'tools'); assert.match(fix, /^這不是使用者說的，是自動檢核。他講過的條件，這幾項沒照做：\n- 膝蓋不好：/); assert.match(fix, /用最小的改動改到符合/); assert.doesNotMatch(fix, /行程還有這些問題/); assert.match(turnFix({ missing: [], errors: ['甲'], wish: ['乙'] }, 'text'), /行程還有這些問題：\n- 甲\n他講過的條件，這幾項沒照做：\n- 乙\n請輸出需要的/);
});
test('每一輪都跟模型說哪幾項還沒照做：平常不叫他動，要改條件的那一輪才叫他改', () => {
  const t = on({ care: ['膝蓋不好'] }), o = { today: '2027-01-02', web: false, trip: t, errors: [], warnings: [], text: '第二天鬆一點', mode: 'text' as const, wish: unmet(t) }; assert.match(buildTurn(o), /程式數過，這幾項還沒照做。他沒提就先不用動；他問有沒有照做，照這裡的說：\n- 膝蓋不好：第 3 天/); assert.match(buildTurn({ ...o, now: true }), /這次一起改好，用最小的改動：\n- 膝蓋不好/); assert.doesNotMatch(buildTurn({ ...o, wish: [] }), /程式數過/);
});
test('點名要去的整趟都沒開：不排才對，講是誰寫的。觀光署的沒有單獨一頁，就不放連結', () => {
  const t = on({ must: ['奇美博物館'] }), shut = (page: string) => met({ ...t, proof: { 奇美博物館: { shut: ['2026-11-09', '2027-10-31', page, '2026/11/9 到 2027 年 10 月暫停開放'] } } }).terms; assert.deepEqual(shut(TOUR_PAGE), [{ ask: '要有奇美博物館', good: '', lines: [{ n: 0, say: '沒有排，觀光署的資料寫「2026/11/9 到 2027 年 10 月暫停開放」', miss: false }], of: 'must' }]); assert.equal(shut('https://a.tw/x')[0].href, 'https://a.tw/x');
});
test('在面板上改條件，替他說的那一句只講改了什麼；那一句自己不會再改到條件', () => {
  const was: Brief = { people: 2, who: ['另一半'], pace: '輕鬆', care: ['吃素'] }; assert.equal(retune(was, was), ''); assert.equal(retune(was, { ...was, fine: ['甲'], days: 3 }), ''); assert.equal(retune(was, { ...was, pace: '緊湊' }), '條件改成步調緊湊，整趟照這樣調一下'); assert.equal(retune(was, { ...was, people: 4, must: ['林百貨'] }), '條件改成 4 個人，要有林百貨，整趟照這樣調一下'); assert.equal(retune(was, { ...was, care: undefined }), '條件改過了，整趟照這樣調一下'); assert.equal(aboutTerms(retune(was, { ...was, care: undefined }), '2027-01-02'), true);
  // 每一種條件都要：說得出來、檢查得到或老實說看不出來
  for (const b of [...Object.keys(PACE).map(pace => ({ pace })), ...RIDE.map(ride => ({ ride })), ...LIKE.map(x => ({ like: [x] })), ...['吃素', '膝蓋不好', '推車', '暈車', '暈船', '懼高', '懷孕', '花生過敏', '吃早素', '初一十五吃素'].map(x => ({ care: [x] }))] as Brief[]) { const m = met(on(b)); assert.ok(m.terms.length + m.blind.length > 0, JSON.stringify(b)); } assert.equal(Object.keys(CARE).length, 10);
  // 吃早素的只看早餐；初一、十五是哪天看不出來，不猜
  const early = on({ care: ['吃早素'] }), [term] = met(early).terms; assert.ok(term.lines.length); assert.ok(term.lines.every(l => /早餐/.test(l.say)), spoken(term.lines).join()); assert.deepEqual(met(on({ care: ['早上吃素'] })).terms[0].lines, term.lines); assert.deepEqual(met(on({ care: ['初一十五吃素'] })), { terms: [], blind: ['初一十五吃素'] }); assert.match(terms({ care: ['吃早素'] }).join(), /午餐、晚餐照常/); assert.doesNotMatch(terms({ care: ['吃早素', '初一十五吃素'] }).join(), /每一餐都要有素的可以吃/);
});
test('缺東缺西、字很長、四十天，都算得完、不會壞；條件再多也很快', () => {
  const b: Brief = { pace: '輕鬆', who: ['小孩', '長輩'], care: ['吃素', '膝蓋不好', '推車', '暈車', '暈船', '懼高', '不吃牛', '花生過敏', '懷孕', '不去夜市'], like: LIKE.slice(0, 10), ride: '大眾運輸', from: '台北', budget: '一個人一萬', must: ['林百貨', '牛肉湯', '奇美博物館', '夜市', '花園夜市', '古堡', '老街', '美術館', '安平', '海邊'], people: 3 };
  // 亂數拿掉欄位、換成奇怪的字，讀進來之後再看
  let seed = 7; const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x80000000, odd = [null, '', 0, [], {}, '（', '12:00', '約 分鐘', '—'.repeat(50), true]; const hurt = (x: any): any => (Array.isArray(x) ? x.filter(() => rnd() > 0.05).map(hurt) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).flatMap(([k, v]) => (rnd() < 0.06 ? [] : [[k, rnd() < 0.08 ? odd[Math.floor(rnd() * odd.length)] : hurt(v)]]))) : x);
  for (let i = 0; i < 150; i++) { const t = asTrip({ ...hurt(sample(i % 2 ? 'okinawa-4d3n' : 'tainan-3d2n')), brief: b }); if (!t) continue; for (const m of met(t).terms) for (const s of [m.ask, m.good, ...m.lines.map(l => l.say)]) assert.doesNotMatch(s, /undefined|null|NaN|\[object/, `${i}：${s}`); }
  const day = sample().days[1], big = on(b, { ...sample(), days: Array.from({ length: 40 }, () => ({ ...day, slots: Array.from({ length: 25 }, (_, i) => ({ ...day.slots[i % 3], name: `${day.slots[i % 3].name}${i}`, review: '走一段上坡'.repeat(40) })) })) }); const s = performance.now(); met(big); const first = performance.now() - s; assert.ok(first < 400, `${Math.round(first)} ms`);
  const long = on({ must: ['甲'.repeat(24)], care: ['不去' + '乙'.repeat(20), '不吃' + '牛'.repeat(20)], budget: '一'.repeat(24), from: '台'.repeat(24) }, { ...sample(), budget: { total: '1'.repeat(200) } }), z = performance.now(); met(long); assert.ok(performance.now() - z < 100);
});
test('條件跟著行程走：同一個修改兩邊算出來一樣，改條件不會動到行程', () => { const t = sample() as Trip, op = { set: 'brief', value: { care: ['吃素'], must: ['林百貨'], fine: ['甲'] } } as const, a = applyOp(t, op)!.trip, b = applyOp(t, op)!.trip; assert.deepEqual(a, b); assert.deepEqual(bare(a), bare(tidy(structuredClone(t)))); assert.equal(amend(a.brief!, '我們家都不吃牛', '2027-01-02')!.care!.join(), '吃素,不吃牛'); });
test('換去別的地方重排：為原本那裡點名的、說這樣就好的不帶過去，人、步調、吃的照舊；同一個地方重排就都留著', () => {
  const brief: Brief = { people: 2, pace: '輕鬆', must: ['林百貨', '牛肉湯'], care: ['不去花園夜市', '不去夜市', '不吃牛', '膝蓋不好'], fine: ['要有林百貨：還沒排進去'] }, still = { people: 2, pace: '輕鬆', care: ['不去夜市', '不吃牛', '膝蓋不好'] };
  const old = (destination: string, title: string, ...names: string[]) => on(brief, { ...trip({ slots: names.map(n => stop(n)) }), destination, title }), tainan = old('台南', '台南三天兩夜', '赤崁樓'), go = (t: Trip, ...said: string[]) => { const b = afresh(t, said); return b === t.brief ? '都留' : b; };
  for (const said of [['台南三天，要去林百貨', '改去大阪五天'], ['不去台南了，改去大阪'], ['台南不去了換成花蓮'], ['取消台南，排九份兩天一夜'], ['台南改成日本'], ['換一個地方'], ['換個城市吧'], ['改去大阪', '五天'], ['我想去京都大阪五天']]) assert.deepEqual(go(tainan, ...said), still, said.join());
  for (const said of [['整個重排，輕鬆一點'], ['重排台南四天'], ['全部重來'], ['不想去高雄，重排'], ['第二天改去高雄', '整個重排'], ['改去大阪', '算了', '好', '五天']]) assert.equal(go(tainan, ...said), '都留', said.join());
  // 這次又講到的才留
  assert.deepEqual(go(on({ ...brief, must: ['林百貨', '牛肉湯', '環球影城'] }, tainan), '改去大阪，還是要吃牛肉湯', '4/1 出發，一定要去環球影城'), { ...still, must: ['牛肉湯', '環球影城'] }); assert.deepEqual(go(tainan, '改去高雄，一樣不去花園夜市'), { ...still, care: brief.care });
  // 講國名、一大片的：裡面就有原本去的地方，還是同一趟
  const tokyo = old('東京', '東京五天四夜', '淺草寺'), otaru = old('札幌', '北海道五天', '小樽運河'); assert.equal(go(tokyo, '日本五天重排'), '都留'); assert.deepEqual(go(tokyo, '改去韓國'), still); assert.deepEqual(go(tokyo, '改成日本別的城市'), still); assert.equal(go(otaru, '改排北海道七天'), '都留'); assert.equal(go(otaru, '改成小樽三天'), '都留'); assert.deepEqual(go(otaru, '改成沖繩三天'), still);
  assert.deepEqual([['日本', '東京'], ['日本', '首爾'], ['北海道', '小樽'], ['北海道', '那霸'], ['沖繩', '石垣島'], ['法國', '巴黎'], ['泰國', '普吉'], ['東京', '大阪'], ['美國', '溫哥華']].map(([a, b]) => holds(a, b)), [true, false, true, false, true, true, true, false, false]);
  // 沒有條件、沒有點名的，不用動
  assert.equal(afresh(null, ['改去大阪']), undefined); assert.deepEqual(afresh(on({ people: 2 }, tainan), ['改去大阪']), { people: 2 });
});

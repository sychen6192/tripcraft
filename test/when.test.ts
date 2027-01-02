import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aboutTerms } from '../shared/ask.ts';
import { HEAD, his, order } from '../shared/met.ts';
import { bare } from '../shared/brief.ts';
import { buildTurn, turnFix } from '../shared/prompt.ts';
import { finish, type Left } from '../shared/text-turn.ts';
import { addDays, applyOp, asTrip, check, plain, Turn, type Op, type Trip } from '../shared/trip.ts';
import { behind, LAG, lagging, lates, placed, rebook, redate, strike } from '../shared/when.ts';
import { sample } from './mock-llm.ts';

/** 台南 3/12（五）到 3/14（日）。by 是往後挪幾天 */
const go = (s: string, by = 35) => redate(s, '2027-03-12', d => (d >= '2027-03-11' && d <= '2027-03-15' ? addDays(d, by) : undefined));
/** 一句話放在行程的某個地方，改到 4/16（五）或 to 那天出發之後變成怎樣 */
const moved = (put: (t: Trip, s: string) => void, read: (t: Trip) => unknown, s: string, to = '2027-04-16') => { const t = { ...sample(), goal: 3 } as Trip; put(t, s); return read(applyOp(t, { set: 'startDate', value: to })!.trip); };
const todo = (s: string, to?: string) => moved((t, s) => { t.reminders = [{ item: s, leadDays: 28 }]; }, t => t.reminders[0].item, s, to), tip = (s: string, to?: string) => moved((t, s) => { t.tips = [s]; }, t => t.tips[0], s, to), day = (s: string, to?: string) => moved((t, s) => { t.days[1].slots[0].review = s; }, t => t.days[1].slots[0].review, s, to);

test('認得各種寫法，換完還是原本的寫法；星期幾跟著換', () => {
  for (const [a, b, by] of [['3/12 去程、3/14 回程', '4/16 去程、4/18 回程'], ['03/12 去程', '04/16 去程'], ['2027/3/12 去程', '2027/4/16 去程'], ['2027-03-12 去程', '2027-04-16 去程'], ['3 月 12 日去程', '4 月 16 日去程'], ['3月12號去程', '4月16號去程'], ['2027 年 3 月 12 日去程', '2027 年 4 月 16 日去程'],
    ['3/12（五）去程', '4/14（三）去程', 33], ['3/12 (週五) 去程', '4/14 (週三) 去程', 33], ['3/12 星期五去程', '4/14 星期三去程', 33], ['3/12 是週五，班次滿得快', '4/14 是週三，班次滿得快', 33], ['3/14（日）回程', '4/16（五）回程', 33], ['3/12 (Fri) 去程', '4/14 (Wed) 去程', 33],
    ['3/12–3/14 租車', '4/16–4/18 租車'], ['3/12-14 租車', '4/16-18 租車'], ['3/12~14 租車', '4/16~18 租車'], ['3/12、13 兩晚', '4/16、17 兩晚'], ['3/12、3/13 兩晚', '4/16、4/17 兩晚'], ['3 月 12 日到 14 日', '4 月 16 日到 18 日'], ['3/12 到 3/14', '4/16 到 4/18'], ['3/12（五）、13（六）兩晚', '4/14（三）、15（四）兩晚', 33],
    ['3/12、13 兩晚', '3/31、4/1 兩晚', 19], ['3 月 12–13 日', '3 月 31–4 月 1 日', 19], ['3/12 去程', '2028/1/1 去程'.slice(5), 295],
    // 國字、日文的星期、只寫幾號的。「日落」的日不是幾月幾日的日
    ['三月十二日去程', '四月十六日去程'], ['三月十二日到十四日', '四月十六日到十八日'], ['3月12日(金) 去程', '4月14日(水) 去程', 33], ['12 號早上集合', '16 號早上集合'], ['12 號、13 號晚上住中西區', '16 號、17 號晚上住中西區'], ['12號到14號', '16號到18號'], ['14 日回來', '18 日回來'], ['14 號（日）回程', '16 號（五）回程', 33], ['3/13 日落前到', '4/17 日落前到'], ['3 月 13 日遊行', '4 月 17 日遊行'], ['3 月 12 日出發', '4 月 16 日出發']] as [string, string, number?][]) assert.equal(go(a, by), b, a);
  // 換過去再換回來，一個字都不差。只寫幾號的跨了月會補上幾月，換回來還是補著的
  for (const s of ['3/12（五）去程、3/14（日）回程', '03/12–03/14 租車', '2027/3/12 去程', '3 月 12 日到 14 日', '3/12、13 兩晚']) for (const by of [1, 7, 19, 33, 200, 300]) { const to = addDays('2027-03-12', by), back = redate(go(s, by), to, d => addDays(d, -by)); assert.equal(by === 19 && !/回程/.test(s) ? back.replace(/([到、] ?)3(?:\/| 月 )/, '$1') : back, s, `${s} ${by}`); }
});

test('看起來像、其實不是日子的，不動；連著寫的，有一頭不是這趟的就整段不動', () => {
  for (const s of ['從 3/12 號出口出來', '網友給 3/12 分。', '開到 3/20', '3/12–3/21 燈會', '3/1–3/12 特展', '3/10 到 3/14 花季', '3/12-20 花季', 'https://a.b/2027/3/12/x', 'https://a.b/3/12', '12/3/12', '13/12', '3/32', '2/30', '3.3/12', '第 3-12 天', '3-12 歲半價', '營業到 12/31', '共 3/120 份', '從 12 號出口出來', '12 號登機門', '12 號、13 號登機門', '搭 12 號公車', '中正路 12 號早上九點開', '住 12 號房', '12 號線', '十二號倉庫', '3 月 12 人成行', '三月十二人成行', '3/12 日遊', '12 日遊', '3/12 日圓']) assert.equal(go(s), s, s);
  const jul = (s: string) => redate(s, '2027-07-11', d => (d >= '2027-07-10' && d <= '2027-07-13' ? addDays(d, 20) : undefined)); for (const s of ['在 7/11 門市取票', '去 7/11 ibon 領票']) assert.equal(jul(s), s); assert.equal(jul('7/11 早上八點取車'), '7/31 早上八點取車');
  const jan = (s: string) => redate(s, '2027-01-01', d => (d >= '2026-12-31' && d <= '2027-01-05' ? addDays(d, 40) : undefined)); for (const s of ['買 1/2 價的兒童票', '糖放 1/2 杯', '評價 1/3 顆星', '搭 1/2 路公車']) assert.equal(jan(s), s, s); assert.equal(jan('1/2 價格比較便宜'), '2/11 價格比較便宜');
  for (const [a, b] of [['3/12、2 位大人', '4/16、2 位大人'], ['3/12 和 13 個朋友', '4/16 和 13 個朋友'], ['3/12 14:30 去程', '4/16 14:30 去程'], ['3/12 機場接送', '4/16 機場接送'], ['3/12 線上報到', '4/16 線上報到'], ['3/12（五）14 點去程', '4/16（五）14 點去程']]) assert.equal(go(a), b, a);
});

test('改出發日：待辦、還沒訂的班次寫的日子一起換，照著訂才不會訂錯天', () => {
  for (const [a, b] of [['高鐵 3/12 去程、3/14 回程（早鳥票限量）', '高鐵 4/16 去程、4/18 回程（早鳥票限量）'], ['訂住宿和租車：3/12 早上八點取車、3/14 早上八點還車，門市選市區', '訂住宿和租車：4/16 早上八點取車、4/18 早上八點還車，門市選市區'], ['訂 3/13 晚上的燒肉', '訂 4/17 晚上的燒肉'], ['確認 3/13 花園夜市有沒有開', '確認 4/17 花園夜市有沒有開'], ['看 3/12–3/14 的天氣預報，決定要不要帶傘', '看 4/16–4/18 的天氣預報，決定要不要帶傘'], ['國際駕照 3/12 前要拿到', '國際駕照 4/16 前要拿到'], ['3/11 晚上把票存進手機', '4/15 晚上把票存進手機'],
    // 自己那一件的期限也寫在句子裡
    ['高鐵早鳥票 2/12 零點開賣', '高鐵早鳥票 3/19 零點開賣'],
    // 出發前要辦的
    ['3/10 前把行李寄到飯店', '4/14 前把行李寄到飯店'], ['2/20 前訂好住宿，再晚房價會漲', '3/27 前訂好住宿，再晚房價會漲'], ['出發前一週（3/5）再看一次天氣', '出發前一週（4/9）再看一次天氣'], ['護照效期要到 2027/9/12 以後', '護照效期要到 2027/10/17 以後'], ['燒肉提早兩週（2/26）訂', '燒肉提早兩週（4/2）訂'],
    // 前一個月是同一天，不是 28 天前
    ['乘車日前一個月（2/12）開賣', '乘車日前一個月（3/16）開賣'], ['三月十二日早上九點在車站集合', '四月十六日早上九點在車站集合'], ['13 號晚上想吃燒肉', '17 號晚上想吃燒肉'], ['3/12 起飛前兩小時到機場', '4/16 起飛前兩小時到機場']]) assert.equal(todo(a), b, a);
  const t = applyOp({ ...sample('okinawa-4d3n') }, { set: 'startDate', value: '2027-04-16' })!.trip; assert.equal(t.reminders[0].item, '首里城正殿時段票，訂 4/19 上午 10 點前後'); assert.equal(t.reminders[2].item, '訂住宿和租車：4/17 早上八點取車、4/19 早上八點還車，門市選那霸市區'); assert.match(t.transport.candidates[2].note, /^4\/19 早上八點還/);
  // 標題、住哪、預算寫的也是這一趟的
  assert.equal(applyOp({ ...sample(), title: '台南 3/12–3/14' }, { set: 'startDate', value: '2027-04-16' })!.trip.title, '台南 4/16–4/18'); assert.equal(applyOp({ ...sample(), title: '3/14 生日台南' }, { set: 'startDate', value: '2027-04-16' })!.trip.title, '3/14 生日台南');
  const x = applyOp({ ...sample(), hotelAreas: [{ area: '中西區', reason: '3/12、3/13 兩晚都住這裡', options: [{ name: '甲', note: '3/12 入住', booked: true }, { name: '乙', note: '3/12 入住要加床費' }] }], budget: { items: [{ label: '租車', amount: 'NT$3,000', note: '3/12–3/14，含保險' }] } }, { set: 'startDate', value: '2027-04-16' })!.trip;
  assert.deepEqual([x.hotelAreas[0].reason, x.hotelAreas[0].options.map((o: any) => o.note), x.budget.items[0].note], ['4/16、4/17 兩晚都住這裡', ['3/12 入住', '4/16 入住要加床費'], '4/16–4/18，含保險']);
  assert.equal(moved((t, s) => { t.hotelAreas = [{ area: '安平', reason: s }]; }, t => t.hotelAreas[0].reason, '3/12 住中西區，3/13 換到安平'), '4/16 住中西區，4/17 換到安平');
});

test('寫在待辦、提醒、說明裡都一樣：英文和括號裡的星期、加號、幾號起幾天、從那天算的期限；休息有兩種意思', () => {
  for (const [a, b] of [['3/13 Sat 早上去市場', '4/15 Thu 早上去市場'], ['3/13【六】早上集合', '4/15【四】早上集合'], ['3/13＋14 住安平', '4/15＋16 住安平'], ['台南（3/12–3/14）', '台南（4/14–4/16）'], ['3/13–14 安平', '4/15–16 安平'], ['網卡 3/12 起 3 天', '網卡 4/14 起 3 天'], ['3/13 入園，兩個月前（1/13）開賣', '4/15 入園，兩個月前（2/15）開賣'], ['3/14 晚上六點的飛機，前一晚（3/13）先打包', '4/16 晚上六點的飛機，前一晚（4/15）先打包'], ['3/13 下午回飯店休息', '4/15 下午回飯店休息'], ['3/13 包車去七股', '4/15 包車去七股'], ['3/13 晚餐吃燒肉', '4/15 晚餐吃燒肉'], ['3/13 環球影城，八點前要到', '4/15 環球影城，八點前要到'], ['3/13 入園的票還沒抽到', '4/15 入園的票還沒抽到'],
    // 整趟要用的，中間夾著幾點也是一段；從第一天用的、到家、最後半天、船票、換一間住、隔天早上才到的飛機
    ['旅平險保 3/12 06:00 到 3/14 24:00', '旅平險保 4/14 06:00 到 4/16 24:00'], ['JR Pass 3/12 啟用，效期 7 天', 'JR Pass 4/14 啟用，效期 7 天'], ['3/14 晚上到家大概十一點', '4/16 晚上到家大概十一點'], ['3/14 最後半天可以去安平', '4/16 最後半天可以去安平'], ['船票 3/12 08:00 去、3/14 15:30 回', '船票 4/14 08:00 去、4/16 15:30 回'], ['3/13 起換到海邊那間民宿', '4/15 起換到海邊那間民宿'], ['去程 3/12 23:40 起飛，3/13 06:30 抵達法蘭克福', '去程 4/14 23:40 起飛，4/15 06:30 抵達法蘭克福']]) for (const f of [todo, tip, day]) assert.equal(f(a, '2027-04-14'), b, a);
  const late = (s: string, to: string) => [(s: string): object => ({ reminders: [{ item: s, leadDays: 28 }] }), (s: string): object => ({ tips: [s] })].map(put => placed(applyOp({ ...sample(), goal: 3, ...put(s) } as Trip, { set: 'startDate', value: to })!.trip).some(x => x.s === s && !x.held));
  for (const s of ['3/13 大阪城公園擠滿人，九點前到', '3/13 阪神電車減班', '3/13 店家多半休息', '水族館 3/13 餵食秀要先抽籤，3/7 截止', '3/14 晚上要上課', /* 人的事、那個地方那天的事 */ '3/13 晚上跟同事吃飯', '媽媽 3/13 晚上才到', '小孩 3/13 生日，餐廳可以準備蛋糕', '3/12（五）是日本發薪日前後，居酒屋會很滿', '3/13 換錢的銀行沒開', '3/13 超市下午就關', '3/13 白天 18 度，晚上 9 度', /* 換到星期四就去不了 */ '水上市場只有週末開，排在 3/13']) { for (const f of [todo, tip, day]) assert.equal(f(s, '2027-04-14'), s, s); assert.deepEqual(late(s, '2027-04-14'), [true, true], s); } for (const s of ['京都車站 D3 乘車處搭公車', '維他命 D3 每天一顆']) { for (const f of [todo, tip, day]) assert.equal(f(s, '2027-04-14'), s, s); assert.deepEqual(late(s, '2027-04-14'), [false, false], s); }
  // 訂好了有很多種講法；「預約成功後」是還沒
  for (const s of ['燒肉 3/13 18:00 訂位完成', '抽到 3/13 下午兩點的吉卜力', '3/13 的門票，訂單編號 12345', '3/12 去程機票已開票', '3/13 的燒肉，訂位代號 A123']) for (const put of [(s: string) => ({ reminders: [{ item: s, leadDays: 28 }] }), (s: string) => ({ tips: [s] })]) assert.deepEqual(placed(applyOp({ ...sample(), goal: 3, ...put(s) } as Trip, { set: 'startDate', value: '2027-04-14' })!.trip).filter(x => x.s === s).map(x => x.held), [true], s);
  assert.equal(todo('預約成功後，3/13 前付清', '2027-04-14'), '預約成功後，4/15 前付清');
});
test('前一個月、前三個月開賣的：期限照月份算，不是照天數。照天數會晚三天，票早就被搶光了', () => {
  const t = { ...sample(), reminders: [{ item: '新幹線指定席，乘車日前一個月（2/12）早上十點開賣', leadDays: 28, opens: true }, { item: '旅館 3 個月前（2026/12/14）開放訂房', date: '2027-03-14', leadDays: 90, opens: true }, { item: '護照，前一個月先看效期', leadDays: 30 }] } as unknown as Trip, to = (x: Trip, value: string) => applyOp(x, { set: 'startDate', value })!.trip, due = (x: Trip) => x.reminders.map((r: any) => [r.item.match(/（(.+?)）/)?.[1], addDays(r.date ?? x.startDate, -r.leadDays)]);
  const a = to(t, '2027-04-16'); assert.deepEqual(due(a), [['3/16', '2027-03-16'], ['2027/1/18', '2027-01-18'], [undefined, '2027-03-17']]); assert.deepEqual(lates(a), ['三月台南白天約 26°C、早晚 18°C，整個月平均只下 4 天雨，走路騎車都舒服']);
  // 三月三十一號沒有二月三十一號，是三月一號開賣。經過那天再改走，結果一樣；改回來是原本那一份
  const end = to(t, '2027-03-31'); assert.deepEqual(due(end)[0], ['3/1', '2027-03-01']); assert.deepEqual(to(end, '2027-04-16'), a); assert.deepEqual(to(a, '2027-03-12'), applyOp(t, { set: 'title', value: t.title })!.trip);
  // AI 常把一個月寫成 30 天：換過去就照月份算，不會因為中間經過五月（四月剛好 30 天）變成另一個答案
  const loose = { ...t, reminders: [{ ...t.reminders[0], leadDays: 30 }] } as Trip; for (const path of [['2027-04-16'], ['2027-05-12', '2027-04-16'], ['2027-03-31', '2027-07-31', '2027-04-16']]) assert.deepEqual(due(path.reduce(to, loose)), [['3/16', '2027-03-16']], path.join());
});

test('改出發日：外面的事換了就變成假的，不動；說已經訂好的也不動', () => {
  for (const s of ['3/13 有遊行，中西區封路', '3/14 國定假日，店多半休息', '燈會 3/12 到 3/21', '特展到 3/13', '高速公路施工到 3/31', '3/12 起門票漲價', '3/13 市集在公園', '三月的票 2027/1/1 開賣', '3/12 到 3/14 都是好天氣，不用帶傘', '3/12–3/14 剛好碰到府中街的活動', '3/13 晚上花園夜市人最多', '3/12 到 3/14 櫻花滿開', '3/1 前報名有折扣', '3/14 看得到流星雨', '3/13 球場有開幕戰', '3/13 是大潮，退潮走得過去', '3/13 日落 18:05', '3/13 沒有船', '3/13 已訂滿', '3/13 到機場的接駁車停駛', '3/13 在地店家休息', '3/13 早上九點到下午五點管制', '3/13 中午前免費入場', '3/13 中午前客滿', '3/13 提早打烊', '3/13 最晚入場時間提早到四點', '3/13 記得是補班日']) for (const f of [tip, day]) assert.equal(f(s), s, s);
  for (const s of ['高鐵票已經訂好 3/12 去程，3/11 前取票', '已訂 3/13 晚上六點的燒肉', '訂好了 3/12 的房間', '燈會 3/5–3/21，想去要先訂位', '3/13 停駛，改搭公車', '三月的票 1/1 開賣', '三月十三日晚上訂了餐廳', '3/14 是媽媽生日，蛋糕要先訂', '3/15 要上班', '3/13 去哪都是人']) assert.equal(todo(s), s, s); for (const s of ['3/13（六）是週末，餐廳要早點訂', '3/13 人潮很多，早點出門']) assert.equal(todo(s, '2027-04-14'), s, s);
  // 說明和提醒裡，講的是自己要做的事才換
  for (const [a, b] of [['3/14 早上十點前要退房，行李寄放在櫃檯', '4/18 早上十點前要退房，行李寄放在櫃檯'], ['車子 3/14 晚上還，油先加滿', '車子 4/18 晚上還，油先加滿'], ['3/12 去程的票最搶手', '4/16 去程的票最搶手'], ['3/14 12:00 前退房', '4/18 12:00 前退房'], ['3/14 早上 10 點 check out', '4/18 早上 10 點 check out'], ['3/14 是回程，早上別排太遠', '4/18 是回程，早上別排太遠'], ['3/14 中午前退房', '4/18 中午前退房'], ['3/14 10:30 到機場', '4/18 10:30 到機場'], ['3/14 提早兩小時到車站', '4/18 提早兩小時到車站'], ['3/14 搭接駁車去機場', '4/18 搭接駁車去機場'], ['3/14 最晚十二點離開市區', '4/18 最晚十二點離開市區'], ['3/14 記得把車還到機場店', '4/18 記得把車還到機場店'], ['3/14 上午還有時間逛老街', '4/18 上午還有時間逛老街'], ['3/12 深夜到，直接去飯店', '4/16 深夜到，直接去飯店'], ['3/13 傍晚在河邊散步', '4/17 傍晚在河邊散步'], ['第 2 天（3/13）要早起', '第 2 天（4/17）要早起'], ['Day 2（3/13）要早起', 'Day 2（4/17）要早起'], ['3/13 晚上的燒肉要先訂位', '4/17 晚上的燒肉要先訂位'], ['3/13 下雨的話改去美術館', '4/17 下雨的話改去美術館'], ['3/1 前要先填好入境表', '4/5 前要先填好入境表'], ['高鐵 2/12 零點開賣', '高鐵 3/19 零點開賣'],
    // 同一句講好幾天的，不會只換一半
    ['3/12 晚上抵達，3/13 一早去安平', '4/16 晚上抵達，4/17 一早去安平']]) assert.equal(tip(a), b, a);
  // 寫在那一天裡、講的就是那一天
  assert.equal(day('3/13（六）安平一整天'), '4/17（六）安平一整天'); assert.equal(day('3/14 的票今天先領'), '4/18 的票今天先領'); assert.equal(day('3/13 早上有市集'), '3/13 早上有市集'); assert.equal(day('3/13 下午四點的場次已經訂好'), '3/13 下午四點的場次已經訂好');
  const t = applyOp({ ...sample(), transport: { booked: [{ kind: 'hsr', label: '3/12 去程', date: '2027-03-12', note: '3/12 08:31' }], candidates: [] } }, { set: 'startDate', value: '2027-04-16' })!.trip; assert.deepEqual([t.transport.booked[0].label, t.transport.booked[0].date, t.transport.booked[0].note], ['3/12 去程', '2027-03-12', '3/12 08:31']);
});

test('待辦寫「週六下午場」：換到別的星期幾就跟著換；每週、公休、週末不是在講那一天', () => {
  for (const [a, b] of [['預約奇美博物館週六下午場', '預約奇美博物館週四下午場'], ['訂週五晚上的燒肉', '訂週三晚上的燒肉'], ['週五去程、週日回程的高鐵票', '週三去程、週五回程的高鐵票'], ['搶星期六 14:00 場次', '搶星期四 14:00 場次']]) assert.equal(todo(a, '2027-04-14'), b, a);
  for (const s of ['預約故宮，週一休館', '訂住宿，週末房價比平日高', '花園夜市每週六都開', '夜市週四到週日才開', '週二去程']) assert.equal(todo(s, '2027-04-14'), s, s); assert.equal(todo('預約奇美博物館週六下午場', '2027-04-16'), '預約奇美博物館週六下午場');
});

test('AI 先把待辦照新的日子寫好，才改出發日：不會再挪一次；同一輪再改一次出發日，又跟著挪', () => {
  const t = sample() as Trip; t.reminders = [{ item: '高鐵 3/12 去程', leadDays: 28, opens: true }]; t.transport.candidates = [{ kind: 'hsr', label: '台南 → 台北', date: '2027-03-14', note: '3/14 傍晚' }]; t.tips = ['3/14 早上退房'];
  const turn = new Turn(t, '2027-01-02'), ops: Op[] = [{ set: 'reminders', value: [{ item: '高鐵 3/14 去程', leadDays: 28, opens: true }, { item: '3/16 回程的票', leadDays: 28, date: '2027-03-16' }] }, { set: 'startDate', value: '2027-03-14', keep: ['tips', 'transport'] }, { set: 'startDate', value: '2027-03-15' }];
  const said = (x: Trip) => [x.reminders.map((r: any) => r.item).join(), x.reminders[1].date, x.transport.candidates[0].date, x.transport.candidates[0].note, x.tips[0]];
  assert.ok(turn.apply(ops[0]) && turn.apply(ops[1])); assert.deepEqual(said(turn.trip!), ['高鐵 3/14 去程,3/16 回程的票', '2027-03-16', '2027-03-16', '3/16 傍晚', '3/16 早上退房'], '沒先寫過的照樣挪，模型自己說不要挪的不算'); assert.deepEqual((ops[1] as any).keep, ['reminders']);
  assert.ok(turn.apply(ops[2])); assert.deepEqual(said(turn.trip!), ['高鐵 3/15 去程,3/17 回程的票', '2027-03-17', '2027-03-17', '3/17 傍晚', '3/17 早上退房']); assert.ok(!('keep' in ops[2]));
  assert.deepEqual(ops.reduce<Trip>((x, op) => applyOp(x, JSON.parse(JSON.stringify(op)))!.trip, t), turn.trip, '別台照著套，結果一樣');
});

test('一路改好幾次，跟一次改到那天一樣；改回來就是原本那一份', () => {
  const to = (x: Trip, value: string) => applyOp(x, { set: 'startDate', value })!.trip; for (const f of ['tainan-3d2n', 'okinawa-4d3n']) { const t = applyOp(sample(f), { set: 'tips', value: sample(f).tips })!.trip; for (const list of [['2027-03-29', '2027-05-29', '2027-04-16'], ['2027-03-13', '2027-03-14', '2027-04-16'], ['2027-12-30', '2028-01-02', '2027-04-16']]) assert.deepEqual(list.reduce(to, t), to(t, '2027-04-16'), `${f} ${list}`); assert.deepEqual(to(to(t, '2027-04-16'), t.startDate!), t, f); }
  // 排滿一個月、每天都寫了日子：每改一次都看得到最後一天
  const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8)}`, long = { ...sample(), days: Array.from({ length: 30 }, (_, i) => { const date = addDays('2027-03-12', i); return { date, theme: '走走', slots: [], tips: ['早上退房', '中午集合', '晚上入住'].map(x => `${md(date)} ${x}`) }; }) } as unknown as Trip, x = ['2027-05-29', '2027-06-05', '2027-04-16'].reduce(to, long);
  assert.deepEqual(x.days[29].tips, ['5/15 早上退房', '5/15 中午集合', '5/15 晚上入住']); assert.deepEqual(x, to(long, '2027-04-16'));
});

test('亂數：平常會寫的句子隨便放、出發日隨便改好幾次，都跟一次改到那天一樣；改回來是原本那一份；要提醒的都講得出寫在哪裡', () => {
  const LINES = '3/12 起飛前先吃飽｜3/13 晚上看夜景｜3/14 跟朋友碰面｜3/14 有馬拉松，市區會封路｜3/13（六）是週末，人會多｜燈會 3/5–3/21｜3/12–3/14 租車，含保險｜3/12、13 兩晚住中西區｜13 號早上去安平｜12 號、13 號晚上住中西區｜三月十三日早上集合｜3月12日(金) 出發｜第 2 天（3/13）要早起｜3/15 要上班｜3/13 起改收費｜4/1 起漲價｜4/29 開始黃金週｜三月底前無休｜三月起漲價｜六到九月是雨季｜3/13 日落 18:05｜Mar 12 08:31 出發｜3/10 前把行李寄到飯店｜出發前一週（3/5）再看一次天氣｜乘車日前一個月（2/12）買票｜高鐵 2/12 零點開賣｜週六下午場要先訂｜每週六都開｜1/2 查的價格｜護照效期要到 2027/9/12 以後｜已經訂好 3/13 晚上的燒肉｜高鐵票已經訂好 3/12 去程｜3/12 日遊｜從 12 號出口出來｜早晚涼｜白天約 26°C'.split('｜');
  let seed = 7; const rnd = (n: number) => { seed = (seed * 1664525 + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); }, to = (x: Trip, value: string) => applyOp(x, JSON.parse(JSON.stringify({ set: 'startDate', value })))!.trip, start = '2027-03-12';
  for (let i = 0; i < 400; i++) {
    const deck = [...LINES], take = () => deck.splice(rnd(deck.length), 1)[0], some = (n: number) => Array.from({ length: rnd(n) }, () => (rnd(4) ? take() : `${take()}。${take()}`)), on = () => addDays(start, rnd(3));
    const t = applyOp({ title: '台南', startDate: start, days: Array.from({ length: 2 + rnd(3) }, (_, d) => ({ theme: '走走', slots: [{ name: `店${d}`, period: 'morning', time: '09:00–10:00', lat: 23, lng: 120, review: some(3)[0], seasonal: some(2)[0] }], tips: some(3) })), tips: some(4), reminders: some(4).map(item => ({ item, leadDays: [0, 7, 14][rnd(3)], ...(!rnd(3) && { date: on() }) })), transport: { booked: rnd(2) ? [{ kind: 'hsr', label: '台北 → 台南', date: on() }] : [], candidates: some(3).map(label => ({ kind: 'bus', label, date: on(), note: some(2)[0] })) }, hotelAreas: [{ area: '中西區', reason: some(2)[0], options: [{ name: '甲旅店', booked: !rnd(2) }] }], preTrip: { weather: { summary: some(2)[0] ?? '早晚涼' }, packing: some(3) } } as unknown as Trip, { set: 'title', value: '台南三天' })!.trip;
    const path = Array.from({ length: 1 + rnd(4) }, () => addDays(start, [1, -1, 2, 7, 8, 14, 19, 30, 35, 61, 120, 300, -20][rnd(13)])), a = path.reduce(to, t), why = `第 ${i} 份 ${path.join()}`; assert.deepEqual(a, to(t, path.at(-1)!), why); assert.deepEqual(to(a, start), t, why); assert.deepEqual(placed(a).map(x => x.s).sort(), lates(a).sort(), why); assert.deepEqual(asTrip(JSON.parse(JSON.stringify(a))), a, why);
  }
});

test('檢核：待辦寫的日子不在這一趟、內文講的是別的月份，會提醒；對的、外面的事不吵', () => {
  const said = (f: (t: any) => void, to?: string) => { const t = sample('okinawa-4d3n'); f(t); return check(to ? applyOp(t, { set: 'startDate', value: to })!.trip : t, '2027-01-02').warnings.map(plain).filter(w => /不在行程期間|內文寫的/.test(w)); };
  assert.deepEqual(said(() => {}), []); assert.deepEqual(said(() => {}, '2027-03-25'), [], '同一個月裡換，沒有要提醒的');
  // 以前改過出發日的：日期欄位跟上了，句子沒有
  const old = sample('okinawa-4d3n'); assert.deepEqual(said(t => { const x = applyOp(t, { set: 'startDate', value: '2027-04-16' })!.trip; x.reminders.forEach((r: any, i: number) => { r.item = old.reminders[i].item; }); x.transport.candidates.forEach((c: any, i: number) => { c.note = old.transport.candidates[i].note; }); Object.assign(t, x, { preTrip: {} }); }), ['待辦「首里城正殿時段票，訂 3/7 上午 10 點前後」的日期 3/7 不在行程期間', '待辦「訂住宿和租車：3/5 早上八點取車、3/7 早上八點還車，門市選那霸市區」的日期 3/5、3/7 不在行程期間', '交通「小型車兩天，那霸市區取還」的日期 3/7 不在行程期間']);
  // 這邊改的，是哪幾句都記著了，不用再猜一次；沒記的（以前改的、AI 自己寫錯月份）才看天氣寫的是幾月
  assert.deepEqual(said(() => {}, '2027-07-16'), []); const jul = said(t => { const x = applyOp(t, { set: 'startDate', value: '2027-07-16' })!.trip; delete x.drift; delete t.startDate; Object.assign(t, x); }); assert.equal(jul.length, 1, jul.join('\n')); assert.match(jul[0], /^內文寫的是 3 月，這趟是 7 月：「三月上旬白天約 21°C.+」等 5 句$/);
  for (const tips of [['六到九月是雨季，三月去剛好'], ['2026 年 11 月起免稅改成離境才退'], ['五月天演唱會那天人很多'], ['七、八月人最多'], ['每年十月有馬拉松'], ['一月一次的市集'], ['十二月起漲價'], ['3/31 前有折扣'], ['12/25 休館']]) assert.deepEqual(said(t => { t.tips = tips; }), [], tips[0]);
  for (const item of ['3/3 晚上先住機場旁邊', '搶 2/12 零點開賣的票', '2/20 去監理所辦國際駕照', '3/8 凌晨抵達桃園', '訂 1/31 前有早鳥價的那間']) assert.deepEqual(said(t => { t.reminders = [{ item, leadDays: 3 }]; }), [], item);
});

const off = (t: Trip, value: string) => applyOp(t, { set: 'startDate', value })!.trip, tipped = (...tips: string[]) => ({ title: '台南三天', destination: '台南', startDate: '2027-03-12', days: ['2027-03-12', '2027-03-13', '2027-03-14'].map(date => ({ date, theme: '走走', slots: [] })), tips }) as unknown as Trip;
test('沒跟上的記在行程裡：那幾天才有的事、換了月份的天氣；過了還是真的、AI 重寫過的不算', () => {
  const late = (tips: string[], to: string) => lates(off(tipped(...tips), to));
  const gone = ['3/13 國立台灣文學館休館', '燈會到 3/21', '4/1 起新時刻表，到時候再確認', '3/13 晚上花園夜市人最多', '那時候票 2/14 開賣'], same = ['3/12 起停車格改收費', '3/1 起早鳥改成 35 折', '5/1 起漲價', '3/14 早上退房', '帶一件薄外套']; assert.deepEqual(late([...gone, ...same], '2027-04-16'), gone); assert.deepEqual(late(gone, '2027-03-12'), [], '沒改出發日'); assert.deepEqual(late(['3/20 早上有市集。記得帶現金'], '2027-04-16'), ['3/20 早上有市集'], '只列那一句');
  // 往前改也是：本來已經開始的，到時候還沒
  assert.deepEqual(late(['3/1 起早鳥改成 35 折', '三月底前無休', '三月起漲價'], '2027-02-12'), ['3/1 起早鳥改成 35 折', '三月起漲價']); assert.deepEqual(late(['三月底前無休', '三月起漲價', '六到九月是雨季', '三月台南不太下雨', '在 3 月台等車'], '2027-07-16'), ['三月底前無休', '三月台南不太下雨']);
  // 改寫過、拿掉的自己消失，還在的留著
  const x = off(tipped(...gone), '2027-04-16'), y = applyOp(x, { set: 'tips', value: ['4/17 晚上花園夜市人最多', gone[1]] })!.trip; assert.deepEqual(y.drift, { [gone[1]]: ['2027-03-12', null, true] }); assert.equal(applyOp(y, { set: 'tips', value: [] })!.trip.drift, undefined);
  // 天氣沒寫幾月，換了月份一樣不對；同一個月裡換就不用
  const t = sample() as Trip; t.preTrip.weather = { summary: '白天約 26°C，早晚涼。很少下雨' }; assert.deepEqual(lates(off(t, '2027-07-16')), ['白天約 26°C，早晚涼']); assert.deepEqual(lates(off(t, '2027-03-26')), []);
  // 太長的只記前面，還是認得出來
  const long = '3/13 有市集，' + '長'.repeat(300); assert.deepEqual(late([long], '2027-04-16').map(k => [...k].length), [121]); assert.deepEqual(lates(applyOp(off(tipped(long), '2027-04-16'), { set: 'title', value: '改個名字' })!.trip).length, 1);
});
test('只晚一天走：舊的日子還在新的這幾天裡，也不能悄悄留著', () => {
  const at = (s: string, to = '2027-03-13') => { const t = tipped(s) as any, x = off(t, to), y = off({ ...t, tips: [], days: t.days.map((d: any, i: number) => (i === 1 ? { ...d, tips: [s] } : d)) }, to); return [x.tips[0], lates(x).length, (y.days[1] as any).tips[0], lates(y).length]; };
  // 他要做的事，換得了就換，換不了就講
  for (const [a, b] of [['3/13 晚上看夜景', '3/14 晚上看夜景'], ['13 號早上去安平', '14 號早上去安平'], ['3/13 中午在國華街吃飯', '3/14 中午在國華街吃飯'], ['3/12 前一天先線上報到', '3/13 前一天先線上報到'], ['3/13 是 Day 2', '3/14 是 Day 2']]) assert.deepEqual(at(a), [b, 0, b, 0], a);
  for (const s of ['3/14 跟朋友碰面', 'Mar 12 08:31 出發', '3/12（五）開工拜拜，下午才出發', '回程 3/14 是連假最後一天，票要早點搶']) assert.deepEqual(at(s).slice(0, 2), [s, 1], s);
  // 外面的事：那天還在這一趟裡就沒事；第一天的煙火看不到了、回來那天變成要上班的那天，就要講。寫在第 2 天裡的，第 2 天已經不是那一天了
  for (const s of ['3/13（六）是週末，安平人會多', '3/14 有馬拉松，市區會封路', '3/13 起改收費', '3/20 是春分']) assert.deepEqual(at(s).slice(0, 2), [s, 0], s); for (const s of ['3/12 晚上有煙火', '3/15 要上班', '3/15 有颱風假']) assert.deepEqual(at(s).slice(0, 2), [s, 1], s);
  // 回家那天晚上、出發那天早上本來就有的事：晚一天回來、早一天走就撞到了；早一天回來沒有關係
  assert.deepEqual([at('3/14 晚上要上課'), at('3/14 晚上要上課', '2027-03-11'), at('3/12 早上還要上班', '2027-03-11')].map(x => x.slice(0, 2)), [['3/14 晚上要上課', 1], ['3/14 晚上要上課', 0], ['3/12 早上還要上班', 1]]);
  assert.deepEqual(at('3/13 早上有市集'), ['3/13 早上有市集', 0, '3/13 早上有市集', 1]); assert.deepEqual(at('3/13 晚上看夜景', '2027-03-11'), ['3/12 晚上看夜景', 0, '3/12 晚上看夜景', 0]);
});

test('已經訂好的：日子不動，可是要講得去改期；改回來、他說這樣就好、票換好了就不再提', () => {
  const t = tipped('燒肉 3/13 晚上六點已經訂好', '3/12 晚上抵達') as any, [meat] = t.tips, go = '3/12 台北 → 台南', back = '3/14 台南 → 台北', hsr = (label: string, date: string) => ({ kind: 'hsr', label, date, time: '08:31' });
  t.transport = { booked: [hsr('台北 → 台南', '2027-03-12'), hsr('台南 → 台北', '2027-03-14')], candidates: [] }; t.hotelAreas = [{ area: '中西區', reason: '離神農街近', options: [{ name: '甲旅店', booked: true }, { name: '乙旅店' }] }]; t.reminders = [{ item: '高鐵票已經訂好 3/12 去程，3/11 前取票', leadDays: 1 }];
  const say = (x: Trip | null) => placed(x).map(y => `${y.held ? '改期' : '改字'} ${y.at}：${y.s}`), all = [`改期 交通：${go}`, `改期 交通：${back}`, '改期 住宿：甲旅店', '改期 待辦：高鐵票已經訂好 3/12 去程，3/11 前取票', `改期 提醒：${meat}`], warned = (x: Trip) => check(x, '2027-01-02').warnings.filter(w => /行程期間/.test(w));
  const one = off(t, '2027-03-13'), a = off(one, '2027-04-16'); assert.deepEqual(say(one), all, '只晚一天，日子還在新的這幾天裡，也要講'); assert.deepEqual(say(a), all); assert.deepEqual([a.tips, a.transport, a.reminders], [[meat, '4/16 晚上抵達'], t.transport, t.reminders]); assert.deepEqual(warned(a), [], '列過了，不再講一次');
  assert.deepEqual(off(a, '2027-03-12'), applyOp(t, { set: 'title', value: t.title })!.trip); assert.deepEqual(behind(a), []); assert.deepEqual(behind(a, true).length, 5);
  // 他說這樣就好：不再提，檢核也不吵；又改出發日再看一次
  const ok = applyOp(a, { set: 'drift', value: { [go]: ['2027-04-16', null, false], 甲旅店: ['2027-04-16', null, false] } })!.trip; assert.deepEqual(say(ok), [all[1], ...all.slice(3)]); assert.deepEqual(warned(ok), []); assert.deepEqual(say(off(ok, '2027-04-17')), all);
  // 票換好了、飯店換一家，那一列就不見；改到跟票上同一天的，不用改期
  const done = applyOp(applyOp(a, { set: 'transport', value: { booked: [hsr('台北 → 台南', '2027-04-16'), hsr('台南 → 台北', '2027-04-18')], candidates: [] } })!.trip, { set: 'hotelAreas', value: [{ area: '中西區', options: [{ name: '乙旅店', booked: true }] }] })!.trip; assert.deepEqual(say(done), all.slice(3)); assert.deepEqual(say(off(done, '2027-04-16')), all.slice(3));
  const late = { ...t, startDate: '2027-04-16', days: t.days.map((d: any, i: number) => ({ ...d, date: addDays('2027-04-16', i) })), tips: [], reminders: [], hotelAreas: [] }; assert.deepEqual(warned(late).length, 2); assert.deepEqual(say(off(late, '2027-03-12')), []);
  // AI 這一輪才寫進去的，就是照新的日子訂的；它改了出發日，要叫它講，不叫它改字
  assert.deepEqual(say(applyOp(t, { set: 'startDate', value: '2027-04-16', keep: ['hotelAreas', 'transport', 'reminders'] })!.trip), all.slice(4)); const turn = new Turn(t, '2027-01-02'); turn.hear([], '改成 4/16 出發'); turn.apply({ set: 'startDate', value: '2027-04-16' }); assert.deepEqual(turn.late, []); assert.match(turn.review.warnings[0], /^日子改過，這幾個已經訂好，還是原本的日子：交通：3\/12 台北 → 台南；.+日子不要改，也不要刪，跟他說要去改期；那天拿掉了的，去退掉或改期$/); assert.match(buildTurn({ today: '2027-01-02', web: false, trip: a, errors: [], warnings: [], text: '晚餐換一家', mode: 'text' }), /\n日子改過，這幾個已經訂好，[^\n]+不要改、不要刪，畫面上會提醒他去改期\n/, '聊別的事就不用每次都提');
  for (const s of ['訂好了就把訂位號碼存起來', '3/13 已訂滿', '還沒訂 3/13 的燒肉']) assert.ok(!placed(off(tipped(s), '2027-04-16')).some(x => x.held), s);
});

test('訂好的說改好期了：票上、句子裡寫的日子一起換到新的那天，其他的不動；再改出發日，照新的那天算', () => {
  const t = tipped('燒肉 3/13 晚上六點已經訂好。記得帶現金', '3/12 晚上抵達') as any, go = '3/12 台北 → 台南', meat = '燒肉 3/13 晚上六點已經訂好', mine = '高鐵票已經訂好 3/12 去程，3/11 前取票', bus = '3/14 下午的接駁車已經訂好';
  t.transport = { booked: [{ kind: 'hsr', label: '台北 → 台南', date: '2027-03-12', time: '08:31', note: '3/12 第 5 車', code: 'A1' }, { kind: 'hsr', label: '3/14 回程', date: '2027-03-14' }, { kind: 'bus', label: '早就過了的票', date: '2027-01-20' }], candidates: [] }; t.hotelAreas = [{ area: '中西區', options: [{ name: '甲旅店', booked: true }] }]; t.reminders = [{ item: mine, leadDays: 1 }]; t.days[2].tips = [bus, '3/14 早上退房'];
  const a = off(t, '2027-04-16'), did = (x: Trip, s: string) => { const r = rebook(x, s)!; return { day: r.day, trip: applyOp(x, r.op()!)!.trip }; }, left = (x: Trip) => placed(x).map(y => y.s);
  const one = did(a, go); assert.equal(one.day, '2027-04-16'); assert.deepEqual(one.trip.transport.booked, [{ ...t.transport.booked[0], date: '2027-04-16', note: '4/16 第 5 車' }, ...t.transport.booked.slice(1)]); assert.deepEqual(left(one.trip), left(a).filter(s => s !== go));
  const two = did(one.trip, '3/14 回程'); assert.deepEqual([two.day, two.trip.transport.booked[1]], ['2027-04-18', { kind: 'hsr', label: '4/18 回程', date: '2027-04-18' }]);
  const three = did(two.trip, meat); assert.deepEqual([three.day, three.trip.tips], ['2027-04-17', ['燒肉 4/17 晚上六點已經訂好。記得帶現金', '4/16 晚上抵達']]); const four = did(three.trip, mine); assert.deepEqual([four.day, four.trip.reminders[0].item], ['2027-04-16', '高鐵票已經訂好 4/16 去程，4/15 前取票']);
  const five = did(four.trip, bus); assert.deepEqual([five.day, five.trip.days[2].tips, five.trip.days[2].date], ['2027-04-18', ['4/18 下午的接駁車已經訂好', '4/18 早上退房'], '2027-04-18']);
  // 旅館沒寫日子、票本來就不是這一趟的：沒有可以換的，說改好了就不再提
  assert.equal(rebook(five.trip, '甲旅店'), null); assert.deepEqual(left(five.trip), ['1/20 早就過了的票', '甲旅店']); assert.equal(rebook(five.trip, '1/20 早就過了的票'), null); for (const s of ['沒有這句', 'constructor']) assert.equal(rebook(five.trip, s), null, s);
  // 放在待選、說明才寫已經訂好的也是。「13 號」搬到下個月還是 13 號，字不用換
  const c = off({ ...t, transport: { booked: [], candidates: [{ kind: 'bus', label: '台南 → 墾丁', date: '2027-03-13', note: '3/13 早上九點，已經訂好' }, { kind: 'bus', label: '墾丁 → 台南', date: '2027-03-14' }] } }, '2027-04-16') as any; assert.deepEqual(c.transport.candidates.map((x: any) => [x.date, x.note]), [['2027-03-13', '3/13 早上九點，已經訂好'], ['2027-04-18', undefined]]); assert.equal(left(c)[0], '3/13 台南 → 墾丁'); assert.deepEqual(check(c, '2027-01-02').warnings.filter(w => /行程期間/.test(w)), []);
  assert.deepEqual(did(c, '3/13 台南 → 墾丁').trip.transport.candidates[0], { kind: 'bus', label: '台南 → 墾丁', date: '2027-04-17', note: '4/17 早上九點，已經訂好' }); const same = rebook(off(tipped('13 號晚上的燒肉已經訂好'), '2027-04-12'), '13 號晚上的燒肉已經訂好')!; assert.deepEqual([same.day, same.op()], ['2027-04-13', null]);
  // 訂的是演唱會、球賽，也要講：日子一到，人不在那裡。同一句講到停駛、公休的，改的是訂好的那一個，那幾個日子不能跟著換
  for (const [s, now] of [['已經訂好 3/13 的演唱會門票', '已經訂好 4/17 的演唱會門票'], ['3/13 的棒球賽票買好了', '4/17 的棒球賽票買好了'], ['3/13 停駛，已經訂好 3/14 的船票', '3/13 停駛，已經訂好 4/18 的船票'], ['已經訂好 3/13 晚上的燒肉，3/14 沒有船', '已經訂好 4/17 晚上的燒肉，3/14 沒有船'], ['3/10–3/15 的車已經訂好', '4/14–4/19 的車已經訂好'], ['3/15 回程已經劃位，3/16 要上班', '4/19 回程已經劃位，3/16 要上班'], ['燈會到 3/13，旅館已經訂好', ''], ['3/31 前可以免費取消，已經訂好', '']]) { const x = off(tipped(s), '2027-04-16'); assert.deepEqual(placed(x), [{ s, at: '提醒', held: true }]); if (now) assert.equal(did(x, s).trip.tips[0], now); else assert.equal(rebook(x, s), null, s); }
  assert.deepEqual(['已經訂好 3/13 的演唱會門票', '燈會到 3/13，旅館已經訂好', '3/31 前可以免費取消，已經訂好', '2/12 已經訂好來回機票'].map(s => placed(off(tipped(s), '2027-03-13')).length), [1, 1, 0, 0], '只晚一天也一樣；免費取消的期限還沒到、哪天訂的沒有關係');
  // 紀念日是定的，句子不用換，要搬的是旁邊那一格：句子還在，所以要另外記成看過了，不然按完還列著
  const wed = '結婚紀念日 3/14，訂了一間好一點的餐廳', w = off({ ...tipped(), reminders: [{ item: wed, date: '2027-03-14', leadDays: 7 }] } as unknown as Trip, '2027-04-16'), ring = rebook(w, wed)!; assert.deepEqual([ring.day, ring.same, placed(w)], ['2027-04-18', true, [{ s: wed, at: '待辦', held: true }]]); const fed = applyOp(w, ring.op()!)!.trip; assert.deepEqual([fed.reminders[0].item, fed.reminders[0].date], [wed, '2027-04-18']); assert.deepEqual(placed(applyOp(fed, { set: 'drift', value: { [wed]: ['2027-04-16', null, false] } })!.trip), []);
  assert.deepEqual(['租車已經訂好，3/12 早上取車', '3/14 燒肉已經訂好'].map(s => !!rebook(off({ ...tipped(), reminders: [s.startsWith('3/') ? { item: s.slice(5), date: '2027-03-14', leadDays: 7 } : { item: s, date: '2027-03-12', leadDays: 7 }] } as unknown as Trip, '2027-04-16'), s)!.same), [false, false], '句子裡的日子換得動，就不用');
  // 又往後一個禮拜：現在訂的是四月的，要再改一次
  assert.deepEqual(left(off(five.trip, '2027-04-23')), ['4/16 台北 → 台南', '4/18 回程', '1/20 早就過了的票', '甲旅店', '高鐵票已經訂好 4/16 去程，4/15 前取票', '燒肉 4/17 晚上六點已經訂好', '4/18 下午的接駁車已經訂好']);
});

test('一改再改：每一句都從原本寫的那天算，不是跟上一次比；他說這樣就好的不再提，又改出發日才重看一次', () => {
  const t = tipped('3/13 國立台灣文學館休館', '三月台南不太下雨', '3/12 抵達後先寄行李，3/13 早上有市集', '3/14 早上退房'), [shut, dry, mix, out] = t.tips as string[], was = '2027-03-12', a = off(t, '2027-04-16'), far = mix.replace('3/12', '4/16'), bye = '4/18 早上退房';
  assert.deepEqual(a.drift, { [shut]: [was, null, true], [dry]: [was, null, true], [far]: [was, mix, true], [bye]: [was, out, false] }); assert.deepEqual(lates(a), [shut, dry, far]);
  // 四月又往後一個禮拜：還是那三句。改回三月別天，寫三月的就對了；改回那一天，全部都對，什麼都不用記
  const b = off(a, '2027-04-23'), farther = mix.replace('3/12', '4/23'); assert.deepEqual(b.drift, { [shut]: [was, null, true], [dry]: [was, null, true], [farther]: [was, mix, true], ['4/25 早上退房']: [was, out, false] }); assert.deepEqual(lates(off(a, '2027-03-26')), [shut, mix.replace('3/12', '3/26')]); assert.deepEqual(off(b, was), applyOp(t, { set: 'title', value: t.title })!.trip);
  // 他看過說這樣就好：不再提。反悔就回來；又改了出發日，照現在這一天重看
  const say = (x: Trip, value: unknown) => applyOp(x, { set: 'drift', value })!.trip, ok = say(a, { [shut]: ['2027-04-16', null, false] }); assert.deepEqual(lates(ok), [dry, far]); assert.deepEqual(say(ok, { [shut]: a.drift![shut] }), a); assert.deepEqual(lates(off(ok, '2027-05-07')), [dry, mix.replace('3/12', '5/7')], '休館那天早就過了，他也說過不用改'); assert.deepEqual(lates(off(ok, was)), [shut], '改回原本那一天，那天又在這一趟裡了，讓他再看一次');
  // 按下去的時候旅伴剛好又改了出發日：他看的不是現在這一天，留著讓他再看一次
  assert.deepEqual(lates(say(off(a, '2027-05-07'), { [shut]: ['2027-04-16', null, false] })), lates(off(a, '2027-05-07')));
  // 中間插了一天、那一句自己改過：從現在的樣子算，不會把他寫的換回舊的
  const c = applyOp(a, { set: 'tips', value: [shut, dry, far, '4/18 早上退房，鑰匙放信箱'] })!.trip; assert.deepEqual((off(c, '2027-04-23').tips as string[])[3], '4/25 早上退房，鑰匙放信箱'); assert.deepEqual((off(off(c, '2027-04-23'), was).tips as string[])[3], '3/14 早上退房，鑰匙放信箱');
});
test('沒跟上的那幾句只給這個 app 用：亂寫的不收，模型不能自己說改好了，行程檔、分享頁都沒有它', () => {
  const t = tipped('3/13 國立台灣文學館休館', '三月台南不太下雨'), [shut, dry] = t.tips as string[], a = off(t, '2027-04-16'), say = (value: unknown) => applyOp(a, { set: 'drift', value })!.trip.drift;
  assert.deepEqual(say({ 沒有這句: ['2027-03-12', null, true] }), a.drift); for (const bad of ['x', null, [], ['2027-02-30', null, true], ['2027-03-12', 3, true], ['2027-03-12', 'x'.repeat(1001), true], ['2027-03-12', null, 1]]) assert.deepEqual(say({ [shut]: bad }), { [dry]: a.drift![dry] }, JSON.stringify(bad)?.slice(0, 60)); for (const x of ['x', null, 3, []]) assert.deepEqual(say(x), a.drift); assert.deepEqual(say({ [shut]: ['2027-03-12', null, true, '多的'] }), a.drift);
  assert.deepEqual(new Turn(a, '2027-01-02').guard({ set: 'drift', value: {} }), { set: '', value: null }); assert.equal('drift' in bare(a), false); assert.deepEqual(asTrip(JSON.parse(JSON.stringify(a)))!.drift, a.drift);
  for (const k of ['constructor', '__proto__', 'toString']) assert.doesNotThrow(() => off(off({ ...a, tips: [k, shut], drift: JSON.parse(`{"${k}":["2027-03-12",null,true]}`) } as Trip, '2027-05-07'), '2027-06-07'), k);
  // 太多的留對不上的，記的不會比行程還大
  const big = { ...tipped(), days: Array.from({ length: 14 }, (_, d) => ({ date: addDays('2027-03-12', d), theme: '走走', slots: [], tips: Array.from({ length: 20 }, (_, i) => (i % 2 ? `3/14 早上退房，第 ${d * 20 + i} 件行李${'寄'.repeat(60)}` : `3/13 第 ${d * 20 + i} 館休館`)) })) } as unknown as Trip, many = off(big, '2027-04-16'), n = JSON.stringify(many.drift).length; assert.match(JSON.stringify(many.days[13]), /4\/18 早上退房，第 279 件/); assert.ok(n > 5_000 && n < 20_000, `${n}`); assert.equal(lates(many).length, 140);
});

test('AI 改了出發日，內文還照原本的日子寫：收尾多問一次，只問一次；以前就留著的，他沒提就不叫它改', async () => {
  const t = { ...sample('okinawa-4d3n'), brief: { people: 2, must: ['首里城'] } } as unknown as Trip, run = async (start: Trip, ...ops: Op[]) => { const turn = new Turn(start, '2027-01-02'), asked: Left[] = []; turn.hear([], '改一下'); for (const op of ops) turn.apply(op); await finish(turn, '改', () => '改好了。', async left => { if (left !== 'nudge') asked.push(left); return true; }); return { asked, turn }; }, day = (value: string): Op => ({ set: 'startDate', value });
  const { asked: [left, ...rest], turn } = await run(t, day('2027-07-16')); assert.equal(rest.length, 0); assert.ok(left.late.includes('提醒：三月海水浴場還沒開，想浮潛要跟業者的團')); assert.match(turnFix(left, 'text'), /^這不是使用者說的，是自動檢核。日子改了，這幾句還照原本的寫：\n- 行前須知：三月上旬白天約 21°C[^]+內文照新的日子改/); assert.match(turn.review.warnings[0], /^日子改過，這幾句還照原本的寫：行前須知：三月上旬.+；預算「機票來回」：傳統航空三月起價；.+照新的日子改/); assert.deepEqual((await run(t, day('2027-03-11'))).asked, [], '同一個月，都跟著挪好了');
  const jul = turn.trip!, later = await run(jul, { set: 'title', value: '沖繩四天' }); assert.deepEqual(later.asked, []); assert.ok(!later.turn.review.warnings.some(w => w.startsWith(LAG))); const told = (t: Trip, warnings: string[] = []) => buildTurn({ today: '2027-01-02', web: false, trip: t, errors: [], warnings, text: '晚餐換一家', mode: 'text' }); assert.match(told(jul), /\n日子改過，這幾句還照原本的寫：行前須知：三月上旬[^\n]+他沒提就不用動\n/); assert.doesNotMatch(told(jul, turn.review.warnings), /他沒提就不用動/); assert.ok(!told(t).includes(LAG)); assert.ok(told(jul).includes(LAG)); assert.doesNotMatch(told(jul), /"drift"/);
});
test('他從面板請 AI 改的那幾行，不當成他說的話', () => {
  // 「比台北少雨」不是他要改去台北，「高鐵票」也不是他說訂好了
  const t = { ...sample('okinawa-4d3n'), brief: { people: 2, must: ['首里城'] } } as unknown as Trip, x = off(t, '2027-07-16'), text = order('late', [...behind(x), '高鐵票 08:31']), turn = new Turn(x, '2027-01-02'); assert.match(text, /\n- 行前須知：三月上旬.+比台北少雨\n/); turn.hear([], text, aboutTerms(text, '2027-01-02')); assert.equal(turn.brief, x.brief); assert.equal(turn.heard, '日子改過了，這幾句還照原本的寫，幫我改好：'); assert.equal(his(text.replace(HEAD.late, '出發日改過了，這幾句還照原本的日子寫，幫我改好')), '出發日改過了，這幾句還照原本的日子寫，幫我改好：', '換過說法，以前送出去的也要認得'); assert.equal(turn.strict, false); assert.equal(his('幫我改：\n- 改去大阪'), '幫我改：\n- 改去大阪', '他自己列的還是要聽'); assert.equal(his(`${text}\n改去大阪`), `${turn.heard}\n改去大阪`);
});

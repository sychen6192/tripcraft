// 拿掉一天、插進一天、多幾天、少幾天：後面的每一天都換了日子，內文、待辦、票寫的幾月幾日、第幾天要跟著換。認日子的寫法在 when.test.ts。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTurn, turnFix } from '../shared/prompt.ts';
import { finish, type Left } from '../shared/text-turn.ts';
import { makeTools } from '../server/tools.ts';
import { addDays, applyOp, asTrip, check, tidy, Turn, type Op, type Trip } from '../shared/trip.ts';
import { behind, LAG, placed, rebook, strike } from '../shared/when.ts';

const slot = (name: string, review?: string) => ({ name, period: 'morning', time: '09:00–10:00', lat: 26.2, lng: 127.7, ...(review && { review }) }), fresh = { theme: '多一天', slots: [slot('新的')] };
/** 沖繩四天，3/12（五）到 3/15（一），說好就是四天 */
const four = (x: object = {}) => tidy({ title: '沖繩 4 天 3 夜', destination: '沖繩', startDate: '2027-03-12', goal: 4, days: [0, 1, 2, 3].map(i => ({ slots: [slot('點' + i)], tips: [] })), ...x } as unknown as Trip);
const run = (t: Trip, ...ops: Op[]) => ops.reduce((x, op) => applyOp(x, structuredClone(op))!.trip, t), off = (to: string): Op => ({ set: 'startDate', value: to }), cut = (n: number): Op => ({ remove: 'day', n }), add = (n: number): Op => ({ insert: 'day', n, value: fresh });
/** 列出來的：訂好的、那天拿掉了的，寫在哪裡、哪一句 */
const says = (t: Trip) => placed(t).map(x => `${x.held ? '訂好' : ''}${x.gone ? '拿掉了' : ''}${x.held || x.gone ? ' ' : ''}${x.at}：${x.s}`);

test('一句一句看：拿掉第 2 天、在第 2 天插一天、最後多一天、拿掉第 4 天、拿掉第 1 天，各變成怎樣', () => {
  // 每一格是改完的那一句。= 是不用動；沒換可是要請他看的是 ?；講的那天拿掉了是 x；後面有 ? 的，是換了、也要請他看
  const ops = [cut(2), add(2), add(5), cut(4), cut(1)], rows: [string, string, string, string, string, string][] = [
    // 講得出是哪一天的，跟著那一天走。那天拿掉了，整句照原本的留著
    ['3/14 晚上看夜景', '3/13 晚上看夜景', '3/15 晚上看夜景', '=', '=', '3/13 晚上看夜景'], ['3/13 早上 9 點集合', 'x', '3/14 早上 9 點集合', '=', '=', '3/12 早上 9 點集合'], ['3/13 早上 9 點集合，3/14 去水族館', 'x', '3/14 早上 9 點集合，3/15 去水族館', '=', '=', '3/12 早上 9 點集合，3/13 去水族館'],
    ['第三天要早起看日出', '第二天要早起看日出', '第四天要早起看日出', '=', '=', '第二天要早起看日出'], ['第 2、3 天都在北部', '第 2 天都在北部', '第 3、4 天都在北部', '=', '=', '第 1、2 天都在北部'], ['Day 3 走很多路', 'Day 2 走很多路', 'Day 4 走很多路', '=', '=', 'Day 2 走很多路'], ['D1 抵達，D2–D3 北部，D4 回程', 'D1 抵達，D2 北部，D3 回程', 'D1 抵達，D3–D4 北部，D5 回程', 'D1 抵達，D2–D3 北部，D5 回程', 'D1 抵達，D2–D3 北部，D3 回程', 'D1 抵達，D1–D2 北部，D3 回程'],
    ['第二天和第三天住同一間', 'x', '第三天和第四天住同一間', '=', '=', '第一天和第二天住同一間'], ['第 1 晚住那霸，第 2、3 晚住恩納', '第 1 晚住那霸，第 2 晚住恩納', '第 1 晚住那霸，第 3、4 晚住恩納', '=', '第 1 晚住那霸，第 2 晚住恩納', 'x'], ['第 3 天晚上的燒肉還沒訂', '第 2 天晚上的燒肉還沒訂', '第 4 天晚上的燒肉還沒訂', '=', '=', '第 2 天晚上的燒肉還沒訂'],
    // 去程一定是第一天、回程和還車一定是最後一天。頭尾拿掉了，還是要在新的那一天取車、入住、退房；後面多一天，退房要看那一晚住哪裡，請他看
    ['3/12 早上出發、3/15（一）回程', '3/12 早上出發、3/14（日）回程', '3/12 早上出發、3/16（二）回程', '3/12 早上出發、3/16（二）回程', '3/12 早上出發、3/14（日）回程', '3/12 早上出發、3/14（日）回程'], ['3/12 早上取車、3/15 前要還車', '3/12 早上取車、3/14 前要還車', '3/12 早上取車、3/16 前要還車', '3/12 早上取車、3/16 前要還車', '3/12 早上取車、3/14 前要還車', '3/12 早上取車、3/14 前要還車'],
    ['3/12 晚上 8 點以後才入住', '=', '=', '=', '=', '='], ['3/15 中午退房', '3/14 中午退房', '3/16 中午退房', '?', '3/14 中午退房', '3/14 中午退房'], ['第 4 天中午退房', '第 3 天中午退房', '第 5 天中午退房', '?', '第 3 天中午退房', '第 3 天中午退房'], ['第一天下午才到，不要排太滿', '=', '=', '=', '=', '='],
    ['3/13 早上取車、3/15 早上還車', '3/13 早上取車、3/14 早上還車', '3/14 早上取車、3/16 早上還車', '3/13 早上取車、3/16 早上還車', '3/13 早上取車、3/14 早上還車', '3/12 早上取車、3/14 早上還車'], ['3/13 早上八點取車', 'x', '3/14 早上八點取車', '=', '=', '3/12 早上八點取車'], ['3/13 入住、3/15 退房', '3/13 入住、3/14 退房', '3/14 入住、3/16 退房', '?', '3/13 入住、3/14 退房', '3/12 入住、3/14 退房'], ['3/13 入住、3/14 退房', 'x', '3/14 入住、3/15 退房', '=', '=', '3/12 入住、3/13 退房'], ['3/13 中午退房', '=', '3/14 中午退房', '=', '=', 'x'], ['第 2 天中午退房', '=', '第 3 天中午退房', '=', '=', 'x'],
    ['3/15 中午 12 點前到機場', '3/14 中午 12 點前到機場', '3/16 中午 12 點前到機場', '3/16 中午 12 點前到機場', '3/14 中午 12 點前到機場', '3/14 中午 12 點前到機場'], ['3/15 下午三點的飛機', '3/14 下午三點的飛機', '3/16 下午三點的飛機', '3/16 下午三點的飛機', '3/14 下午三點的飛機', '3/14 下午三點的飛機'], ['3/15 還車前去加油', '3/14 還車前去加油', '3/16 還車前去加油', '3/16 還車前去加油', '3/14 還車前去加油', '3/14 還車前去加油'], ['3/12 早上六點去機場', '=', '=', '=', '=', '='], ['3/12 出發去沖繩', '=', '=', '=', '=', '='], ['3/12 第一天晚到，別排行程', '=', '=', '=', '=', '='], ['3/12 抵達後先去超商買網卡', '=', '=', '=', '=', '='],
    // 同一句寫了第幾天、也寫了日子，兩個一起搬
    ['第 4 天（3/15）回程', '第 3 天（3/14）回程', '第 5 天（3/16）回程', '第 5 天（3/16）回程', '第 3 天（3/14）回程', '第 3 天（3/14）回程'], ['3/15（第 4 天）還車', '3/14（第 3 天）還車', '3/16（第 5 天）還車', '3/16（第 5 天）還車', '3/14（第 3 天）還車', '3/14（第 3 天）還車'], ['第 2 天（3/13）去水族館', 'x', '第 3 天（3/14）去水族館', '=', '=', '第 1 天（3/12）去水族館'],
    // 回程、退房那天還要去哪裡：跟著那一天走。那天拿掉了就沒有了；後面多一天，那天不回程了，請他看
    ['3/15 回程前去國際通買伴手禮', '3/14 回程前去國際通買伴手禮', '3/16 回程前去國際通買伴手禮', '?', 'x', '3/14 回程前去國際通買伴手禮'], ['第 4 天回程前去國際通', '第 3 天回程前去國際通', '第 5 天回程前去國際通', '?', 'x', '第 3 天回程前去國際通'], ['3/15 早上泡湯，下午回程', '3/14 早上泡湯，下午回程', '3/16 早上泡湯，下午回程', '?', 'x', '3/14 早上泡湯，下午回程'], ['3/15 最後一天去國際通', '3/14 最後一天去國際通', '3/16 最後一天去國際通', '?', 'x', '3/14 最後一天去國際通'], ['3/13 退房後去水族館', 'x', '3/14 退房後去水族館', '=', '=', '3/12 退房後去水族館?'], ['3/12 抵達後去國際通', '=', '=', '=', '=', 'x'],
    // 一段時間：頭尾跟著縮、跟著長。整趟都要的，多玩一天就多一天；住哪裡不一定
    ['3/12–3/15 租車，含保險', '3/12–3/14 租車，含保險', '3/12–3/16 租車，含保險', '3/12–3/16 租車，含保險', '3/12–3/14 租車，含保險', '3/12–3/14 租車，含保險'], ['3/13–3/15 租車，還車前加滿油', '3/13–3/14 租車，還車前加滿油', '3/14–3/16 租車，還車前加滿油', '3/13–3/16 租車，還車前加滿油', '3/13–3/14 租車，還車前加滿油', '3/12–3/14 租車，還車前加滿油'], ['請假 3/12–3/15', '請假 3/12–3/14', '請假 3/12–3/16', '請假 3/12–3/16', '請假 3/12–3/14', '請假 3/12–3/14'], ['第 2–4 天租車', '第 2–3 天租車', '第 3–5 天租車', '第 2–5 天租車', '第 2–3 天租車', '第 1–3 天租車'],
    ['3/12–3/15 住那霸', '3/12–3/14 住那霸', '3/12–3/16 住那霸', '=', '3/12–3/14 住那霸', '3/12–3/14 住那霸'], ['第 1–4 天都在那霸', '第 1–3 天都在那霸', '第 1–5 天都在那霸', '=', '第 1–3 天都在那霸', '第 1–3 天都在那霸'],
    ['前兩天住那霸', '第一天住那霸', '前三天住那霸', '=', '=', '第一天住那霸'], ['最後兩天都在恩納', '=', '=', '?', '最後一天在恩納', '='], ['最後一天留半天買伴手禮', '=', '=', '=', '=', '='],
    // 外面的事不換：那天還在這一趟裡就還是真的，不在了、說不準了才請他看
    ['燈會到 3/14', '=', '=', '=', '=', '='], ['3/13（六）國際通有市集', '=', '=', '=', '=', '='], ['3/14 花火大會 19:30 開始', '=', '=', '=', '=', '='], ['3/16 起機場捷運改時刻表', '=', '?', '?', '=', '='], ['第 3 天（3/14）是週日，商店街休息', '=', '=', '=', '=', '='], ['3/14（日）公車班次比較少', '=', '=', '=', '=', '='], ['3/16 要上班', '=', '?', '?', '=', '='], ['3/10 前要先填好入境表單', '=', '=', '=', '=', '='],
    // 那一天才有的，換了日子就說不準
    ['第三天晚上煙火大會，六點就要去卡位', '第二天晚上煙火大會，六點就要去卡位?', '第四天晚上煙火大會，六點就要去卡位?', '=', '=', '第二天晚上煙火大會，六點就要去卡位?'], ['第2-3天下雨機率高', 'x', '第3-4天下雨機率高?', '=', '=', '第1-2天下雨機率高?'],
    // 已經訂好的不動，要去改期、要去退
    ['已經訂好 3/14 晚上的燒肉', '?', '?', '=', '=', '?'], ['租車已經訂好，3/12 取車、3/15 還車', '?', '?', '?', '?', '?'], ['已經訂好 3/13 的門票', 'x', '?', '=', '=', '?'],
    // 數的不是這一趟的第幾天
    ...['連住第三晚打八折', '入住第二天才能用泳池', '單軌一日券第二天也能用', '票卡買 24 小時的，第二天早上還能用', '倒數第二天晚上整理行李', '前兩天先訂位', '出發前兩天再確認', '第 10 天再說', 'D2 出口出來左轉', 'D3 登機門', '第三件半價', '三天都要帶雨具', '每天早上八點出門', '護照效期要到 2027/9/12 以後'].map(s => [s, '=', '=', '=', '=', '='] as [string, string, string, string, string, string])];
  for (const [s, ...want] of rows) ops.forEach((op, i) => { const x = run(four({ tips: [s] }), op), got = x.tips[0], a = placed(x), at = JSON.stringify(op).slice(0, 30), w = want[i], look = w === 'x' || w.endsWith('?'), text = w === '=' || w === '?' || w === 'x' ? s : w.replace(/\?$/, ''); assert.equal(got, text, `${s} ${at}`); assert.deepEqual([a.length, !!a[0]?.gone], [look ? 1 : 0, w === 'x'], `${s} ${at} 該不該請他看`); });
});

const rich = () => four({
  days: [{ slots: [slot('國際通', '3/12 下午三點降落')], tips: ['第二天要早起'], stay: { name: '東橫 INN 那霸' } }, { slots: [slot('美麗海水族館', '3/13（六）人最多，九點前到')], tips: ['3/13 早上八點取車'], stay: { name: '恩納飯店' } }, { slots: [slot('古宇利大橋', '3/14 中午退潮')], tips: ['3/14 晚上看夜景', '明天（3/15）要還車'], stay: { name: '東橫 INN 那霸' } }, { slots: [slot('首里城')], tips: ['3/15 下午三點的飛機回台北', '3/15 早上還車'] }],
  tips: ['第 4 天回程前再買伴手禮', '第 3 天是週日，很多店休息', '燈會到 3/15', '3/16 要上班'],
  reminders: [{ item: '3/13 早上八點取車、3/15 早上八點還車', leadDays: 45 }, { item: '美麗海水族館門票', date: '2027-03-13', leadDays: 14 }, { item: '首里城正殿時段票，訂 3/15 上午', date: '2027-03-15', leadDays: 65, opens: true }, { item: '已經訂好 3/14 晚上的燒肉，前一天打電話確認', leadDays: 1 }, { item: '預約週日下午場的玻璃體驗', leadDays: 7 }],
  transport: { booked: [{ kind: 'flight', label: '那霸 → 桃園', date: '2027-03-15', time: '18:00' }], candidates: [{ kind: 'flight', label: '桃園 → 那霸', date: '2027-03-12' }, { kind: 'car', label: '小型車，那霸市區取還', date: '2027-03-13', note: '3/15 早上八點還' }] },
  hotelAreas: [{ area: '那霸（第一、三晚）', reason: '3/12、3/14 兩晚住這裡', options: [{ name: '東橫 INN 那霸', booked: true }] }, { area: '恩納村（第二晚）', options: [{ name: '恩納飯店', booked: true }] }],
  budget: { items: [{ label: '住宿（第 1、3 晚那霸，第 2 晚恩納）', amount: 'NT$9,000' }, { label: '租車', amount: 'NT$3,000', note: '第 2–4 天，含保險' }] } });

test('拿掉一天：待辦的期限、還沒訂的票、住哪幾晚、預算都跟著換；講那天的留著，寫在哪裡講清楚；訂好的不動，說要改期還是要退', () => {
  const x = run(rich(), cut(2)) as any; assert.equal(x.title, '沖繩 3 天 2 夜'); assert.deepEqual(x.days.map((d: any) => [d.date, d.slots[0].name]), [['2027-03-12', '國際通'], ['2027-03-13', '古宇利大橋'], ['2027-03-14', '首里城']]); assert.deepEqual(x.days.map((d: any) => d.tips), [['第二天要早起'], ['3/13 晚上看夜景', '明天（3/14）要還車'], ['3/14 下午三點的飛機回台北', '3/14 早上還車']]);
  assert.deepEqual(x.reminders.map((r: any) => [r.item, r.date]), [['3/13 早上八點取車、3/14 早上八點還車', undefined], ['美麗海水族館門票', '2027-03-13'], ['首里城正殿時段票，訂 3/14 上午', '2027-03-14'], ['已經訂好 3/14 晚上的燒肉，前一天打電話確認', undefined], ['預約週六下午場的玻璃體驗', undefined]]); assert.deepEqual(x.transport.candidates.map((c: any) => c.date), ['2027-03-12', '2027-03-13']); assert.deepEqual(x.transport.booked, rich().transport.booked);
  assert.deepEqual([x.hotelAreas.map((a: any) => a.area), x.hotelAreas[0].reason], [['那霸（第一、二晚）', '恩納村（第二晚）'], '3/12、3/13 兩晚住這裡']); assert.deepEqual(x.budget.items.map((a: any) => a.note ?? a.label), ['住宿（第 1、3 晚那霸，第 2 晚恩納）', '第 2–3 天，含保險']); assert.deepEqual(x.tips, ['第 3 天回程前再買伴手禮', '第 2 天是週日，很多店休息', '燈會到 3/15', '3/16 要上班']);
  assert.deepEqual(says(x), ['訂好 交通：3/15 那霸 → 桃園', '訂好 住宿：東橫 INN 那霸', '訂好拿掉了 住宿：恩納飯店', '拿掉了 待辦：3/13 美麗海水族館門票', '拿掉了 交通：3/13 小型車，那霸市區取還', '訂好 待辦：已經訂好 3/14 晚上的燒肉，前一天打電話確認', '拿掉了 住宿：恩納村（第二晚）', '拿掉了 預算：住宿（第 1、3 晚那霸，第 2 晚恩納）', '提醒：第 2 天是週日，很多店休息', '第 2 天「古宇利大橋」：3/14 中午退潮']);
  assert.deepEqual(['3/15 那霸 → 桃園', '已經訂好 3/14 晚上的燒肉，前一天打電話確認'].map(s => rebook(x, s)!.day), ['2027-03-14', '2027-03-13']); assert.deepEqual(check(x, '2027-01-02').warnings.filter(w => /行程期間/.test(w)), [], '列過了，不再講一次'); assert.deepEqual(asTrip(JSON.parse(JSON.stringify(x)))!.drift, x.drift, '存起來再打開還在');
});
test('前面、後面多一天：第一天才抵達、最後一天才回去的那幾句要請他看，不是換個日子就好', () => {
  const end = run(rich(), add(5)) as any; assert.equal(end.title, '沖繩 5 天 4 夜'); assert.deepEqual(says(end), ['訂好 交通：3/15 那霸 → 桃園', '提醒：3/16 要上班', '第 3 天：明天（3/15）要還車', '第 4 天：3/15 下午三點的飛機回台北', '第 4 天：3/15 早上還車']); assert.deepEqual([end.tips[0], end.reminders[0].item, end.hotelAreas[0].area, end.transport.candidates[1].note], ['第 5 天回程前再買伴手禮', '3/13 早上八點取車、3/16 早上八點還車', '那霸（第一、三晚）', '3/16 早上八點還']);
  const front = run(rich(), add(1)) as any; assert.deepEqual(front.transport.candidates.map((c: any) => c.date), ['2027-03-12', '2027-03-14'], '去程還是第一天'); assert.deepEqual(front.hotelAreas.map((a: any) => a.area), ['那霸（第二、四晚）', '恩納村（第三晚）']); assert.ok(says(front).includes('第 2 天「國際通」：3/13 下午三點降落')); assert.equal(front.reminders[4].item, '預約週一下午場的玻璃體驗');
});
test('改總天數跟一天一天拿掉一樣；還沒寫完、不知道總共幾天的，多寫一天什麼都不換', () => {
  const calm = four({ tips: ['3/12–3/15 租車', '3/13 晚上看夜景', '3/12 去程、3/15 回程', '第 2 天要早起', '最後一天買伴手禮'] }); assert.deepEqual(run(calm, { set: 'dayCount', value: 2 }), run(calm, cut(4), cut(3))); assert.deepEqual(run(calm, { set: 'dayCount', value: 2 }).tips, ['3/12–3/13 租車', '3/13 晚上看夜景', '3/12 去程、3/13 回程', '第 2 天要早起', '最後一天買伴手禮']); const long = run(rich(), { set: 'dayCount', value: 5 }) as any; assert.deepEqual([long.days.length, long.reminders[0].item, long.tips[0]], [4, '3/13 早上八點取車、3/16 早上八點還車', '第 5 天回程前再買伴手禮']); assert.deepEqual(run(long, add(5)).tips, long.tips, '說好五天，第 5 天寫出來不算多一天');
  const todo = [{ item: '3/12 去程、3/15 回程的機票', leadDays: 60 }]; let t = tidy({ title: '沖繩 4 天 3 夜', startDate: '2027-03-12', goal: 4, days: [], reminders: todo } as unknown as Trip); for (let n = 1; n < 5; n++) t = run(t, { set: 'day', n, value: fresh }); assert.deepEqual([t.reminders, t.drift], [todo, undefined]);
  const loose = tidy({ title: '沖繩', startDate: '2027-03-12', days: [fresh, fresh], tips: ['3/13 回程'] } as unknown as Trip); assert.deepEqual(run(loose, { set: 'day', n: 3, value: fresh }).tips, ['3/13 回程']); assert.deepEqual(run(loose, add(1)).tips, ['3/14 回程']);
});
test('還不知道哪天出發的，只換第幾天', () => {
  const t = four({ startDate: undefined, tips: ['第 3 天要早起', '第 2 天去水族館', '第 4 天回程', '第 3 天是連假', '已經訂好第 3 天晚上的燒肉'] }), x = run(t, cut(2)); assert.deepEqual(x.tips, ['第 2 天要早起', '第 2 天去水族館', '第 3 天回程', '第 2 天是連假', '已經訂好第 2 天晚上的燒肉']); assert.deepEqual(says(x), ['拿掉了 提醒：第 2 天去水族館', '提醒：第 2 天是連假', '訂好 提醒：已經訂好第 2 天晚上的燒肉']);
});
test('先後順序不一樣，結果一樣：晚一天出發、拿掉第 1 天，哪個先做都行', () => {
  const plain = four({ theme: 'sunset', tips: ['3/12–3/15 租車', '3/14 晚上看夜景', '3/13 早上取車', '3/12 去程', '3/15 回程', '第 3 天要早起'], reminders: [{ item: '水族館門票', date: '2027-03-13', leadDays: 14 }], transport: { booked: [], candidates: [{ kind: 'flight', label: '桃園 → 那霸', date: '2027-03-12' }, { kind: 'flight', label: '那霸 → 桃園', date: '2027-03-15' }] } }), seen = (t: Trip) => [t.tips, t.reminders, t.transport, t.title, says(t)];
  for (const [a, b] of [[[off('2027-03-13'), cut(1)], [cut(1), off('2027-03-13')]], [[off('2027-03-11'), add(1)], [add(1), off('2027-03-11')]], [[add(2), off('2027-04-16')], [off('2027-04-16'), add(2)]], [[cut(4), off('2027-04-16'), add(1)], [add(1), off('2027-04-16'), cut(5)]]]) assert.deepEqual(seen(run(plain, ...a)), seen(run(plain, ...b)), JSON.stringify(a).slice(0, 80));
  const late = run(plain, off('2027-03-13'), cut(1)); assert.deepEqual([late.tips, late.reminders[0].date], [['3/13–3/15 租車', '3/14 晚上看夜景', '3/13 早上取車', '3/13 去程', '3/15 回程', '第 2 天要早起'], '2027-03-13'], '少玩第一天，其他天還是同一天');
  assert.deepEqual(run(plain, add(2), cut(2)), run(plain, { set: 'title', value: plain.title }), '插了又拿掉，是原本那一份'); assert.deepEqual(says(run(plain, cut(4), add(4))), [], '拿掉最後一天又加回來，沒有東西要看');
});

test('亂數：亂拿掉、亂插、亂改天數、亂改出發日，另外記著每一天跑去哪裡，最後一句一句對', () => {
  let z = 20270102; const rnd = () => (z = (Math.imul(z, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1)), md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8)}`, word = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥'; let uid = 0, checked = 0;
  /** 現在的樣子：哪一天（代號）在第幾個、是幾月幾日 */
  interface At { pos(id: number): number; date(id: number): string; n: number; day(i: number): string } type Want = (o: At) => { text?: string; late?: boolean };
  for (let round = 0; round < 400; round++) {
    uid = int(0, 400); const n = int(2, 7), start = addDays('2027-03-01', int(0, 60)), goal = rnd() < 0.5, D = (i: number) => addDays(start, i), first = Array.from({ length: n }, (_, i) => i), t: any = { title: `${md(D(0))}–${md(D(n - 1))} 沖繩`, startDate: start, ...(goal && { goal: n }), days: first.map(i => ({ theme: 'd' + i, tips: [], slots: [slot('p' + i)] })), tips: [], reminders: [], hotelAreas: [], transport: { booked: [], candidates: [] } };
    /** 一段日子、住哪幾晚；頭尾那一天才做的事 */
    const spans: { ids: number[]; night?: boolean; car?: boolean }[] = [], refs: { id: number; open?: boolean; close?: boolean; visit?: boolean; stay?: boolean; stuck?: string; no?: number; gone?: boolean }[] = [], marks: { key: string; where: string; want: Want; host?: number }[] = []; let whole = -1, one = n < 2, next = n;
    const put = (key: string, where: string, want: Want, host?: number) => { marks.push({ key, where, want, ...(host !== undefined && { host }) }); }, run3 = (l: number[], f: (a: number, b: number) => string) => (l.length ? { text: f(l[0], l.at(-1)!) } : { late: true }), line = (sp: { ids: number[] }, o: At) => sp.ids.map(i => o.pos(i)).sort((p, q) => p - q);
    for (let k = int(4, 14); k--; ) {
      const i = int(0, n - 1), x = word[uid % 22] + word[Math.floor(uid++ / 22) % 22] + '館', d = D(i), say = (f: (d: string) => string): Want => o => (o.pos(i) < 0 ? { late: true } : { text: f(o.date(i)) }), on = (want: string): Want => o => (o.pos(i) < 0 ? { late: true } : { text: want === 'iso' ? o.date(i) : want }), held = (text: string): Want => o => ({ text, late: !(o.pos(i) >= 0 && o.date(i) === d) });
      const kinds: (() => void)[] = [
        () => { t.tips.push(`${md(d)} 早上九點在${x}集合`); put(x, 'tips', say(y => `${md(y)} 早上九點在${x}集合`)); }, () => { t.reminders.push({ item: `訂${x}門票`, date: d, leadDays: 14 }); put(x, 'due', on('iso')); }, () => { t.reminders.push({ item: `訂${x}，${md(d)} 晚上六點的位子`, leadDays: 20 }); put(x, 'todo', say(y => `訂${x}，${md(y)} 晚上六點的位子`)); },
        () => { t.tips.push(`第 ${i + 1} 天要早起去${x}`); put(x, 'tips', o => (o.pos(i) < 0 ? { late: true } : { text: `第 ${o.pos(i) + 1} 天要早起去${x}` })); }, () => { t.days[i].tips.push(`${md(d)} 晚上在${x}看夜景`); put(x, 'day', say(y => `${md(y)} 晚上在${x}看夜景`), i); },
        () => { const j = int(0, n - 1), r = { id: j, open: true }; if (j === i) return; refs.push(r); t.days[i].tips.push(`${md(D(j))} 早上在${x}取車`); put(x, 'day', o => (o.pos(r.id) < 0 ? { late: true } : { text: `${md(o.date(r.id))} 早上在${x}取車` }), i); },
        () => { t.transport.candidates.push({ kind: 'ticket', label: `${x}門票`, date: d }); put(x, 'ticket', on('iso')); }, () => { t.transport.booked.push({ kind: 'ticket', label: `${x}門票`, date: d }); put(x, 'booked', held(d)); }, () => { t.tips.push(`已經訂好 ${md(d)} 的${x}`); put(x, 'tips', held(`已經訂好 ${md(d)} 的${x}`)); },
        () => { t.transport.candidates.push({ kind: 'flight', label: `回程 那霸 → 桃園 ${x}`, date: D(n - 1) }); put(x, 'ticket', o => ({ text: o.day(o.n - 1) })); }, () => { t.transport.candidates.push({ kind: 'flight', label: `去程 桃園 → 那霸 ${x}`, date: D(0) }); put(x, 'ticket', o => ({ text: o.day(0) })); }, () => { /* 回程那天還要去哪裡：跟著那一天走，那天不回程了要講 */ const r: (typeof refs)[number] = { id: n - 1, visit: true }, k = int(0, 2), f = (d: string, v: number) => [`${md(d)} 下午回程前去${x}`, `${md(d)} 早上在${x}泡湯，下午回程`, `第 ${v} 天（${md(d)}）去機場前先去${x}`][k]; refs.push(r); t.tips.push(f(D(n - 1), n)); put(x, 'tips', o => (r.gone ? { late: true } : r.stuck ? { text: f(r.stuck, r.no!), late: true } : { text: f(o.date(r.id), o.pos(r.id) + 1) })); }, () => { const k = int(0, 2), f = (d: string, v: number) => [`第 ${v} 天（${md(d)}）回程，行李先放${x}`, `${md(d)}（第 ${v} 天）還車，地點在${x}`, `${md(d)} 中午前到機場，東西先放${x}`][k]; t.tips.push(f(D(n - 1), n)); put(x, 'tips', o => ({ text: f(o.day(o.n - 1), o.n) })); }, () => { t.tips.push(`${md(D(0))} 早上出發，先去${x}`); put(x, 'tips', o => ({ text: `${md(o.day(0))} 早上出發，先去${x}` })); },
        () => { const a = [...new Set([int(1, n), int(1, n), int(1, n)])].sort((p, q) => p - q); t.tips.push(`第 ${a.join('、')} 天要帶${x}`); put(x, 'tips', o => { const b = a.map(v => o.pos(v - 1) + 1).filter(Boolean); return b.length ? { text: `第 ${b.join('、')} 天要帶${x}` } : { late: true }; }); },
        () => { if (n < 3) return; const a = [...new Set([int(1, n - 1), int(1, n - 1)])].sort((p, q) => p - q), sp = { ids: a.map(v => v - 1), night: true }; spans.push(sp); t.hotelAreas.push({ area: `${x}（第 ${a.join('、')} 晚）`, options: [] }); put(x, 'area', o => { const b = line(sp, o).map(v => v + 1); return b.length ? { text: `${x}（第 ${b.join('、')} 晚）` } : { late: true }; }); },
        () => { const j = int(0, n - 2); if (n < 3 || t.days[j].stay) return; t.days[j].stay = { name: x }; t.hotelAreas.push({ area: x + '區', options: [{ name: x, booked: true }] }); const r: (typeof refs)[number] = { id: j, stay: true }; refs.push(r); put(x + '區', 'stay', o => ({ late: !!r.gone || o.date(j) !== D(j) })); },
        () => { if (n < 3) return; const a = int(0, n - 3), b = int(a + 2, n - 1), sp = { ids: first.slice(a, b + 1), car: true }; spans.push(sp); t.tips.push(`${md(D(a))}–${md(D(b))} 租車去${x}`); put(x, 'tips', o => run3(line(sp, o), (p, q) => `${md(o.day(p))}${p < q ? `–${md(o.day(q))}` : ''} 租車去${x}`)); }, () => { if (n < 3) return; const a = int(1, n - 1), b = int(a + 1, n), sp = { ids: first.slice(a - 1, b), car: true }; spans.push(sp); t.tips.push(`第 ${a}–${b} 天租車去${x}`); put(x, 'tips', o => run3(line(sp, o), (p, q) => `第 ${p + 1}${p < q ? `–${q + 1}` : ''} 天租車去${x}`)); },
        () => { const r: (typeof refs)[number] = { id: n - 1, close: true }, f = (d: string) => `${md(d)} 早上退房，行李先放${x}`; refs.push(r); t.tips.push(f(D(n - 1))); put(x, 'tips', o => (r.gone ? { late: true } : r.stuck ? { text: f(r.stuck), late: true } : { text: f(o.date(r.id)) })); }, () => { t.tips.push(`請假 ${md(D(0))}–${md(D(n - 1))}，貓給${x}`); put(x, 'tips', o => (whole < 0 ? { text: `請假 ${md(o.day(0))}–${md(o.day(o.n - 1))}，貓給${x}` } : o.pos(whole) < 0 ? { late: true } : { text: `請假 ${md(o.date(whole))}，貓給${x}` })); }];
      kinds[int(0, kinds.length - 1)]();
    }
    let now = tidy(t), at = start; const ids = [...first], log: string[] = [];
    for (let k = int(1, 5); k--; ) {
      const what = int(0, 9), head = ids[0], tail = ids.at(-1)!, end = addDays(at, ids.length - 1); let op: Op, n2 = 0;
      if (what < 3 && ids.length > 1) { n2 = int(1, ids.length); op = cut(n2); ids.splice(n2 - 1, 1); } else if (what < 6 && ids.length < 12) { n2 = int(1, ids.length); op = add(n2); ids.splice(n2 - 1, 0, next++); } else if (what < 7 && ids.length > 1) { const c = int(1, ids.length - 1); op = { set: 'dayCount', value: c }; ids.splice(c); } else if (what < 8) { if (!goal) continue; op = add(ids.length + 1); ids.push(next++); } else { at = addDays(at, [1, -1, 7, 3, -2, 30][int(0, 5)]); op = off(at); }
      for (const r of refs) { const gone = !ids.includes(r.id); if (r.stay && (gone || r.id === ids.at(-1))) r.gone = true; if (r.open && gone && r.id === head) r.id = ids[0]; if (r.close && !r.stuck && r.id === tail) { if (gone) r.id = ids.at(-1)!; else if (ids.at(-1) !== tail) r.stuck = end; if (r.id === ids[0]) r.gone = true; } if (r.visit && !r.stuck && r.id === tail) { if (gone) r.gone = true; else if (ids.at(-1) !== tail) { r.stuck = end; r.no = ids.indexOf(tail) + 1; } } } if (ids.length < 2 && whole < 0) whole = ids[0]; one ||= ids.length < 2;
      for (const sp of spans) { if (sp.car && sp.ids.length > 1 && sp.ids.includes(tail) && ids.includes(tail) && ids.at(-1) !== tail) sp.ids.push(ids.at(-1)!); const p = sp.ids.map(i => ids.indexOf(i)).filter(p => p >= 0); if (!sp.night && p.length > 1 && 'insert' in op && n2 - 1 > Math.min(...p) && n2 - 1 < Math.max(...p)) sp.ids.push(ids[n2 - 1]); sp.ids = sp.ids.filter(i => { const p = ids.indexOf(i); return p >= 0 && (!sp.night || p < ids.length - 1); }); }
      now = run(now, op); log.push(JSON.stringify(op).slice(0, 40));
    }
    const o: At = { pos: id => ids.indexOf(id), date: id => addDays(at, ids.indexOf(id)), n: ids.length, day: i => addDays(at, i) }, list = placed(now).map(x => (x.at === '住宿' && x.held ? x.s + '區' : x.s)), x = now as any; assert.equal(x.title, `${md(at)}${one ? '' : `–${md(o.day(o.n - 1))}`} 沖繩`);
    for (const m of marks) {
      if (m.host !== undefined && o.pos(m.host) < 0) continue; checked++; const w = m.want(o), has = (a: any[], k: string) => a.find((r: any) => r[k].includes(m.key)), got = m.where === 'area' ? has(x.hotelAreas, 'area')?.area : m.where === 'due' ? has(x.reminders, 'item')?.date : m.where === 'todo' ? has(x.reminders, 'item')?.item : m.where === 'ticket' || m.where === 'booked' ? has(x.transport[m.where === 'ticket' ? 'candidates' : 'booked'], 'label')?.date : (m.where === 'day' ? x.days[o.pos(m.host!)].tips : x.tips).find((s: string) => s.includes(m.key)), why = `${m.key} ${start} ${n} 天 ${log.join(' ')}`;
      if (w.text !== undefined && m.where !== 'stay') assert.equal(got, w.text, why); assert.equal(list.some(s => s.includes(m.key)), !!w.late, `${why}：${got} 該不該請他看`); if (m.where === 'booked' && w.late) { const s = list.find(s => s.includes(m.key))!, id = first.find(i => D(i) === got)!; assert.equal(rebook(now, s)?.day, o.pos(id) < 0 ? undefined : o.date(id), why); }
    }
  }
  assert.ok(checked > 3000, `${checked}`);
});

test('訂好的旅館退掉了：只住那一晚的整間拿掉，那一帶也沒得選了就一起；別天還住的是去改幾晚，不給退', () => {
  const x = run(rich(), cut(2)) as any, op = strike(x, '恩納飯店'); assert.deepEqual(run(x, op!).hotelAreas.map((a: any) => a.options[0].name), ['東橫 INN 那霸']); assert.ok(!says(run(x, op!)).some(s => /恩納飯店|恩納村/.test(s))); assert.equal(strike(x, '東橫 INN 那霸'), null, '那間還在，只是提早一天');
  const two = rich() as any; two.hotelAreas[1].options.push({ name: '恩納民宿' }); const y = run(run(two, cut(2)), strike(run(two, cut(2)), '恩納飯店')!) as any; assert.deepEqual(y.hotelAreas[1], { area: '恩納村（第二晚）', options: [{ name: '恩納民宿' }] }, '別間還留著'); assert.ok(strike(y, '恩納村（第二晚）'), '沒有訂好的了，整帶拿得掉');
  const z = run(rich(), cut(1)) as any; assert.ok(says(z).includes('訂好拿掉了 住宿：東橫 INN 那霸')); assert.equal(strike(z, '東橫 INN 那霸'), null, '第三晚還住那裡');
});
test('那天拿掉了，按一下就把那一條拿掉：待辦、票、提醒裡的那一句、只住那一晚的那一帶。拿掉會少了別的事的，不給按', () => {
  const x = run(four({ tips: ['3/13 早上 9 點集合。記得帶水', '3/13 中午在名護吃飯', '3/14 晚上看夜景', '3/13 去水族館，3/14 去古宇利島', '第 2 天早睡，第 3 天早起'], reminders: [{ item: '水族館門票', date: '2027-03-13', leadDays: 14 }, { item: '3/13 早上八點取車', leadDays: 3 }, { item: '換日幣', leadDays: 7 }], transport: { booked: [{ kind: 'ticket', label: '水族館套票', date: '2027-03-13' }], candidates: [{ kind: 'ticket', label: '玻璃船', date: '2027-03-13', note: '早上那一班' }] }, hotelAreas: [{ area: '恩納村（第二晚）', options: [] }, { area: '那霸（第一、三晚）', reason: '3/13 晚上有煙火，先訂', options: [] }], budget: { items: [{ label: '水族館', note: '第 2 天的門票' }] } }), cut(2)) as any, gone = placed(x).filter(y => y.gone), drop = (s: string) => { const op = strike(x, s); return op && run(x, op) as any; };
  assert.deepEqual(gone.map(y => y.s), ['3/13 水族館套票', '3/13 水族館門票', '3/13 玻璃船', '3/13 早上八點取車', '恩納村（第二晚）', '第 2 天的門票', '3/13 早上 9 點集合', '3/13 中午在名護吃飯', '3/13 去水族館，3/14 去古宇利島', '第 2 天早睡，第 3 天早起']);
  assert.deepEqual(drop('3/13 水族館套票').transport, { booked: [], candidates: x.transport.candidates }); assert.deepEqual(drop('3/13 玻璃船').transport, { booked: x.transport.booked, candidates: [] }); assert.deepEqual(drop('3/13 水族館門票').reminders, x.reminders.slice(1)); assert.deepEqual(drop('3/13 早上八點取車').reminders, [x.reminders[0], x.reminders[2]]); assert.deepEqual(drop('恩納村（第二晚）').hotelAreas, [x.hotelAreas[1]]);
  assert.deepEqual(drop('3/13 早上 9 點集合').tips, ['記得帶水', ...x.tips.slice(1)], '同一條的另一句留著'); for (const s of ['3/13 去水族館，3/14 去古宇利島', '第 2 天早睡，第 3 天早起']) assert.equal(strike(x, s), null, '還講到別天，不能整句拿掉'); assert.equal(strike(x, '第 2 天的門票'), null, '預算那一格的說明'); for (const s of ['3/13 晚上看夜景', '沒有這句', 'constructor', '換日幣']) assert.equal(strike(x, s), null, s); assert.ok(gone.every(y => rebook(x, y.s) === null), '那天沒有了，沒有哪一天可以改');
  let t = x; for (const y of gone) { const op = strike(t, y.s); if (op) t = run(t, op); } assert.deepEqual(says(t), ['拿掉了 預算「水族館」：第 2 天的門票', '拿掉了 提醒：3/13 去水族館，3/14 去古宇利島', '拿掉了 提醒：第 2 天早睡，第 3 天早起']); const fine = run(t, { set: 'drift', value: { '第 2 天的門票': ['2027-03-12', null, false] } }); assert.equal(says(fine).length, 2, '他說留著就好');
});

test('AI 先寫好新的待辦，再拿掉一天：它寫的那一句不再挪，原本的那幾句照樣換；整塊重寫的也一樣；順序反過來也對', () => {
  const t = four({ reminders: [{ item: '3/14 早上八點取車', leadDays: 3 }, { item: '3/15 回程的機票', leadDays: 60 }], tips: ['3/14 晚上看夜景'] }), turn = (...ops: Op[]) => { const x = new Turn(t, '2027-01-02'); x.hear([], '第 2 天不要了'); for (const op of ops) x.apply(structuredClone(op)); return x; }, more = [...t.reminders, { item: '3/13 晚上的燒肉先訂位', leadDays: 7 }], want = ['3/13 早上八點取車', '3/14 回程的機票', '3/13 晚上的燒肉先訂位'];
  assert.deepEqual(turn({ set: 'reminders', value: more }, cut(2)).trip!.reminders.map((r: any) => r.item), want); assert.deepEqual(turn({ set: 'reminders', value: want.map(item => ({ item, leadDays: 3 })) }, cut(2)).trip!.reminders.map((r: any) => r.item), want, '整塊都照新的日子寫好了'); assert.deepEqual(turn(cut(2), { set: 'reminders', value: want.map(item => ({ item, leadDays: 3 })) }).trip!.reminders.map((r: any) => r.item), want);
  const a = turn({ set: 'reminders', value: more }, off('2027-03-19'), cut(2)).trip!; assert.deepEqual(a.reminders.map((r: any) => r.item), ['3/20 早上八點取車', '3/21 回程的機票', '3/13 晚上的燒肉先訂位'], '改出發日之前寫的那一句，兩次都不挪'); assert.deepEqual(a.tips, ['3/20 晚上看夜景']);
  // 它自己說哪幾塊不用挪，不算：只有程式記得它真的寫過什麼
  assert.deepEqual(turn({ remove: 'day', n: 2, keep: ['tips', 'reminders', '3/14 晚上看夜景'] } as Op).trip!.tips, ['3/13 晚上看夜景']);
});
test('AI 拿掉一天：講那天的待辦、票收尾多問一次，只問一次；字跟著換好了的不問；以前就留著的，他沒提就不叫它改', async () => {
  const go = async (t: Trip, ...ops: Op[]) => { const turn = new Turn(t, '2027-01-02'), asked: Left[] = []; turn.hear([], '第 2 天不要了'); for (const op of ops) turn.apply(op); await finish(turn, '改', () => '改好了。', async left => { if (left !== 'nudge') asked.push(left); return true; }); return { turn, asked }; }, t = rich(), info = (x: Trip, text = '晚餐換一家') => buildTurn({ today: '2027-01-02', web: false, trip: x, errors: [], warnings: [], text, mode: 'text' });
  const { turn, asked: [left, ...rest] } = await go(t, cut(2)); assert.equal(rest.length, 0); assert.ok(left.late.includes('待辦：3/13 美麗海水族館門票（那天拿掉了）'), left.late.join()); assert.ok(!left.late.some(s => /桃園|INN|燒肉/.test(s)), '訂好的不叫它改'); assert.match(turnFix(left, 'tools'), /日子改了，這幾句還照原本的寫：\n[^]+那幾天才有的事、講拿掉那天的就拿掉/); assert.match(turn.review.warnings.filter(w => w.startsWith(LAG)).join('\n'), /日子不要改，也不要刪，跟他說要去改期；那天拿掉了的，去退掉或改期/);
  const calm = four({ tips: ['3/14 晚上看夜景'], reminders: [{ item: '3/15 回程的機票', leadDays: 60 }] }); assert.deepEqual((await go(calm, cut(2))).asked, []); assert.deepEqual((await go(calm, add(3))).asked, []); const later = await go(turn.trip!, { set: 'title', value: '沖繩三天' }); assert.deepEqual(later.asked, []); assert.match(info(turn.trip!), /畫面上會請他看，他沒提就不用動/); assert.ok(!info(run(calm, cut(2))).includes(LAG)); assert.equal(behind(turn.trip).length, left.late.length);
});
test('拿掉、插進一天的工具會回：後面的日子已經換好了，不用再改一次；只改一天內容的不講', async () => {
  const turn = new Turn(rich(), '2027-01-02'), t = makeTools(turn, { op: () => {}, source: () => {} }) as any, note = /後面幾天、待辦、還沒訂的票寫的日子和第幾天，已經一起換好了，不用再改一次/;
  assert.match((await t.remove_day.execute({ n: 2 }, {})).NOTE, note); assert.match((await t.insert_day.execute({ n: 2, day: fresh }, {})).NOTE, note); assert.doesNotMatch(JSON.stringify(await t.set_day.execute({ n: 2, day: fresh }, {})), note);
});

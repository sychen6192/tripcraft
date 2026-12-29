import assert from 'node:assert/strict';
import test from 'node:test';
import { amend, asking, gist, hear, lack, merge, need, propose, quick, quizzed, rush, says, settle, wants, type Heard } from '../shared/ask.ts';
import { bare, facts, PACE, terms, trimBrief } from '../shared/brief.ts';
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
test('貼上來的東西很長、中間一大段空白，也不會卡住', () => {
  const t = performance.now(); for (const x of ['週一' + ' '.repeat(20_000) + 'x', '3/12' + ' '.repeat(20_000) + '台南', '1'.repeat(20_000), '一'.repeat(20_000), '3/12-'.repeat(5000), '想去台南玩三天跟朋友吃小吃'.repeat(1000)]) { hear(x, T); wants(x, {}); amend({ people: 2 }, x, T); }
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
  for (const s of ['第二天鬆一點', '這站換成別的', '兩個人要花多少錢？', '我朋友說台南好玩', '晚上想去夜市', '台南還有什麼好吃的']) assert.equal(amend(b, s, T), null, s);
});

const day = { slots: [{ name: '赤崁樓', time: '09:00–10:00', lat: 22.9975, lng: 120.2025 }] }, begun = (x: Heard) => settle(x, T).reduce<Trip | null>((t, op) => applyOp(t, op)?.trip ?? t, null)!;
test('條件跟著行程走，但不算行程：檢核看不到、分享頁和匯出檔裡沒有', () => {
  const t = tidy({ ...sample(), brief: { people: 2, who: ['另一半', '外星人'], pace: '很快', care: ['懷孕'], days: 999, x: 1 } } as Trip);
  assert.deepEqual(t.brief, { people: 2, who: ['另一半'], care: ['懷孕'] }); assert.deepEqual(check(t), check(sample())); assert.deepEqual(bare(t), sample());
  assert.doesNotMatch(engine.buildHTML('<!doctype html><title></title>__TRIP_DATA__<!--TRIP--></html>', t, ''), /懷孕|brief/);
  assert.deepEqual(trimBrief({}), {}, '空的也代表問過了'); for (const bad of [null, 'x', 3, []]) assert.equal(trimBrief(bad), undefined);
  assert.equal(applyOp(t, { set: 'brief', value: { pace: '緊湊' } })!.label, null); assert.equal(applyOp(t, { set: 'brief', value: null })!.trip.brief, undefined);
});
test('開始排之前先記進行程；模型不能改條件，也不能改他挑好的出發日', () => {
  const t = begun({ where: '台南', start: '2027-03-12', days: 2, people: 2, pace: '輕鬆' }); assert.deepEqual(t.brief, { days: 2, people: 2, pace: '輕鬆' }); assert.equal(t.startDate, '2027-03-12');
  const a = new Turn(t); assert.ok(a.told); assert.equal(a.apply(a.guard({ set: 'brief', value: { people: 9 } })), false); a.apply(a.guard({ reset: true })); a.apply(a.guard({ set: 'startDate', value: '2027-03-13' })); a.apply(a.guard({ set: 'day', n: 1, value: day }));
  assert.equal(a.trip!.startDate, '2027-03-12'); assert.equal(a.trip!.brief!.people, 2, '重來也留著'); assert.equal(a.expect, 2, '說好兩天，只寫了一天'); assert.match(a.todo().missing.join(), /總共 2 天，但第 2 天還沒寫/);
  // 日子是先幫他抓的，模型看得懂他的話就讓它改
  const g = begun({ where: '台南' }), b = new Turn(g); assert.equal(g.brief!.guess, true); assert.equal((b.guard({ set: 'startDate', value: '2027-06-02' }) as any).value, '2027-06-02');
  // 排好的行程換一趟新的：人和步調留著，天數不留；改出發日不受影響
  const c = applyOp({ ...t, days: [day] }, { reset: true })!.trip; assert.deepEqual(c, { days: [], brief: { people: 2, pace: '輕鬆' } }); const e = new Turn({ ...t, days: [day] }); assert.ok(!e.told); assert.equal((e.guard({ set: 'startDate', value: '2027-05-01' }) as any).value, '2027-05-01');
});
test('提示詞：有條件就直接排，沒有就先問；問過了還反問要催', () => {
  const o = { today: '2026-12-29（週二）', web: false, errors: [], warnings: [], text: '我想去台南玩', mode: 'tools' as const };
  const no = buildTurn({ ...o, trip: null }); assert.match(no, /目前還沒有行程/); assert.match(no, /先一次問完/); assert.doesNotMatch(no, /【這趟的條件】/);
  const yes = buildTurn({ ...o, trip: begun({ start: '2027-03-12', days: 3, people: 3, who: ['小孩'], pace: '輕鬆', care: ['吃素'] }) });
  assert.match(yes, /【這趟的條件】/); assert.match(yes, /出發日：2027-03-12，3\/12（五）\n/); assert.match(yes, /總共 3 天/); assert.ok(yes.includes(PACE.輕鬆[1])); assert.match(yes, /一定要注意：吃素/); assert.match(yes, /有小孩/); assert.match(yes, /不要再反問，現在就呼叫 set_trip/); assert.match(yes, /目前還沒有行程/);
  assert.match(buildTurn({ ...o, trip: begun({}) }), /先抓的/);
  const later = buildTurn({ ...o, text: '第二天鬆一點', trip: { ...sample(), brief: { people: 2, pace: '輕鬆' } } }); assert.match(later, /【目前這份的條件】/); assert.doesNotMatch(later, /"brief"|還沒有行程|總共/);
  assert.ok(unwritten('請問要去幾天？', '我想去台南玩', true) && !unwritten('請問要去幾天？', '我想去台南玩') && !unwritten('會冷。', '台南三月會冷嗎', true)); assert.match(turnNudge('text', true), /不要再反問/); assert.doesNotMatch(turnNudge('text'), /反問/);
});
test('問過哪幾題：存得下來，模型看得到，舊的格式不會壞', () => {
  const ms = [{ id: 'a', role: 'user', parts: [{ type: 'text', text: '我想去台南玩' }] }, { id: 'b', role: 'assistant', parts: [{ type: 'text', text: '再問你幾件事，就開始排。' }, { type: 'data-ask', data: ['when', 'pace'] }] }] as Msg[];
  assert.deepEqual(slim(ms), ms); assert.match(history(ms)[1].content, /畫面上已經問了哪天出發、步調/); assert.doesNotMatch(history([{ ...ms[1], parts: [{ type: 'text', text: '好' }, { type: 'data-ask', data: 'x' as any }] }])[0].content, /系統記錄/);
});
test('條件寫成給人看的和給模型看的', () => {
  assert.deepEqual(facts({ people: 4, who: ['家人', '小孩'], pace: '剛好', from: '台北', ride: '租車', budget: '一般', like: ['夜景'], care: ['吃素'] }), ['4 個人', '跟家人', '帶小孩', '步調剛好', '從台北出發', '租車', '預算一般', '想多排夜景', '吃素']);
  assert.deepEqual(facts({}), []); assert.deepEqual(terms({}), []); assert.match(terms({ who: ['長輩'] }).join(), /少走路/);
});

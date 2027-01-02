// 排到一半停了：還差幾天要從行程算得出來，「接著排」要聽得懂，這一輪動了哪幾天要數對。
import assert from 'node:assert/strict';
import test from 'node:test';
import { bare } from '../shared/brief.ts';
import { told } from '../shared/chat.ts';
import { settle } from '../shared/ask.ts';
import { buildTurn } from '../shared/prompt.ts';
import { applyOp, due, notes, offers, reach, restOf, resume, sum, tidy, Turn, wants, wrote, type Op, type Trip } from '../shared/trip.ts';
import { retitle } from '../shared/words.ts';
import { engine } from '../shared/engine.ts';
import { sample } from './mock-llm.ts';

const day = (name: string) => ({ slots: [{ name, period: 'morning', time: '09:00–10:00', lat: 22.9975, lng: 120.2025 }] });
const play = (t: Trip | null, ...ops: Op[]) => ops.reduce<Trip | null>((t, op) => applyOp(t, op)?.trip ?? t, t)!;
/** 說好 all 天，只排了 have 天 */
const half = (have: number, all?: number) => play(null, { set: 'title', value: '環島' }, ...(all ? [{ set: 'dayCount', value: all }] : []), ...Array.from({ length: have }, (_, i): Op => ({ set: 'day', n: i + 1, value: day('第' + (i + 1)) })));

test('說好幾天記在行程裡：排滿就不差了，拿掉、插進一天都跟著算，不會比排好的少', () => {
  const t = half(6, 10); assert.deepEqual([t.goal, due(t)], [10, 4]); assert.equal(due(play(null, { set: 'dayCount', value: 5 })), 0, '一天都還沒有，是從頭排');
  assert.equal(due(play(t, { set: 'day', n: 7, value: day('七') })), 3); assert.equal(due(play(t, { insert: 'day', n: 7, value: day('七') })), 3, '接在後面的是把說好的寫出來'); assert.equal(due(play(t, { insert: 'day', n: 2, value: day('多的') })), 4, '插在中間是多一天');
  assert.equal(due(play(t, { remove: 'day', n: 2 })), 4, '少一天就少一天，不是還差五天'); assert.equal(due(half(10, 10)), 0); assert.equal(due(play(half(10, 10), { remove: 'day', n: 3 })), 0, '排完了再拿掉，不能說成還沒排完');
  assert.equal(play(half(3, 3), { set: 'day', n: 4, value: day('多一天') }).goal, 4); assert.equal(due(play(t, { set: 'dayCount', value: 6 })), 0, '不排了，就這幾天'); assert.equal(due(play(t, { set: 'dayCount', value: 4 })), 0);
});
test('說好幾天不是行程的內容：檢核、分享、匯出、比對都看不到；整份換掉跟著走，重來就不算', () => {
  const t = half(2, 5); assert.ok(!('goal' in bare(t))); assert.equal(sum(t), sum({ ...t, goal: undefined })); assert.equal(tidy(t).goal, 5); assert.equal(play(null, { reset: true, value: t }).goal, 5); assert.ok(!('goal' in play(t, { reset: true })));
  for (const bad of [0, -3, 2.5, '9', NaN, null]) assert.ok(!('goal' in tidy({ ...bare(t), goal: bad } as unknown as Trip)), String(bad)); assert.equal(tidy({ ...t, goal: 999 }).goal, 40); assert.equal(tidy({ ...t, goal: 1 }).goal, 2);
  assert.equal(play(null, ...settle({ where: '台南', days: 3, people: 2 }, '2026-06-01')).goal, 3, '問條件的時候就知道了，不用等模型寫'); assert.ok(!('goal' in tidy(sample())), '本來沒記的不要自己補');
});
test('「接著排」：整句都在講這件事才算，國字、全形都聽得懂；總共幾天照說好的算', () => {
  const t = half(6, 10);
  for (const s of [restOf(4), restOf(0), '把剩下的四天寫完', '請把剩下的 4 天寫完', '把剩下的４天寫完', '幫我把剩下的4天排完，謝謝', '麻煩你把剩下的行程排完', '剩下的也幫我排完', '剩下的四天也排一排吧', '把後面的 4 天排完', '後面的也排好', '排完剩下的 4 天', '繼續排剩下的', '繼續', '好，繼續', '請繼續', '可以繼續嗎？', '繼續寫下去', '接著排', '接著寫完', '繼續，第七天想去墾丁', '把剩下的 4 天寫完，第七天要去墾丁', '把剩下的 3 天寫完']) assert.equal(resume(s, t), 10, s);
  for (const s of ['把剩下的 2 天排完美一點', '把剩下的2天寫完整一點', '把剩下的錢算好', '剩下的時間排夜市就好', '先不要把剩下的排完', '不用繼續', '剩下的不用排了', '剩下的我自己排好了', '第二天繼續往南走', '繼續往東部走', '寫完了嗎', '寫完了', '接著排隊', '第二天鬆一點', '（針對第 2 天）接著排', '（針對第 6 天的「夜市」）把剩下的寫完']) assert.equal(resume(s, t), null, s);
  assert.equal(resume(restOf(4), null), null); assert.equal(resume('繼續', play(null, { set: 'dayCount', value: 5 })), null, '一天都還沒有，是從頭排');
});
test('「接著排」：都排好的行程不要多排；以前的行程沒記總共幾天，就看他講的、條件、標題', () => {
  const full = tidy(sample()), done = play(full, { set: 'dayCount', value: 3 }); for (const s of [restOf(2), restOf(0), '繼續', '把後面的排好']) assert.equal(resume(s, done), null, s);
  const { tips, ...most } = done; assert.equal(resume(restOf(0), most as Trip), 3, '每天都有了，提醒還沒寫'); assert.equal(resume('把後面的排好', most as Trip), null); assert.equal(resume('繼續', most as Trip), null);
  const old = half(2); assert.equal(resume('把剩下的 3 天寫完', old), 5); assert.equal(resume('把剩下的三天寫完', old), 5); assert.equal(resume(restOf(0), old), 0, '不知道總共幾天'); assert.equal(resume('繼續', old), null);
  assert.equal(resume(restOf(0), play(old, { set: 'brief', value: { days: 4 } })), 4); assert.equal(resume(restOf(0), { ...old, title: '花蓮 5 天 4 夜' }), 5); assert.equal(resume(restOf(0), { ...old, title: '花蓮五天四夜' }), 5); assert.equal(resume(restOf(0), { ...old, title: '環島第 3 天之後' }), 0); assert.equal(resume(restOf(0), { ...old, title: '一天走完台北' }), 0, '比排好的還少，不算');
});
test('輸入框上面那幾句：還差幾天照現在的行程，不是停下來那一刻記的', () => {
  const t = half(6, 10); assert.deepEqual(offers(t, ['第二天鬆一點']), ['把剩下的 4 天寫完', '第二天鬆一點']); assert.deepEqual(offers(t, ['把剩下的 2 天寫完', '把剩下的寫完', 'a', 'b', 'c', 'd']), ['把剩下的 4 天寫完', 'a', 'b', 'c']);
  assert.deepEqual(offers(half(10, 10), ['把剩下的 2 天寫完', '把剩下的寫完']), ['把剩下的寫完']); assert.deepEqual(offers(half(2), ['把剩下的 3 天寫完']), ['把剩下的 3 天寫完'], '以前存的，沒記總共幾天，留著'); assert.deepEqual(offers(null, ['開始排']), ['開始排']);
});
test('天數變了，標題裡的「10 天 9 夜」跟著換；自己取的名字、本來就對不上的不動', () => {
  for (const [title, was, now, want] of [['環島 10 天 9 夜', 10, 6, '環島 6 天 5 夜'], ['環島10天9夜', 10, 6, '環島 6 天 5 夜'], ['台南三天兩夜', 3, 4, '台南 4 天 3 夜'], ['3 天 2 夜台南慢慢走', 3, 2, '2 天 1 夜台南慢慢走'], ['大阪 5 天', 5, 4, '大阪 4 天'], ['台南 2 天 1 夜', 2, 1, '台南 1 天'], ['十二天十一夜環歐', 12, 13, '13 天 12 夜環歐'], ['第 3 天的回憶', 3, 4, '第 3 天的回憶'], ['媽媽生日', 3, 4, '媽媽生日'], ['台南 3 天 2 夜', 4, 5, '台南 3 天 2 夜'], ['台南 3 天 3 夜', 3, 4, '台南 3 天 3 夜'], ['第三天就回家', 3, 2, '第三天就回家'], ['沖繩五日遊', 5, 4, '沖繩四日遊'], ['沖繩三日遊', 3, 2, '沖繩二日遊'], ['沖繩 5 日', 5, 6, '沖繩 6 日'], ['沖繩四晚五天', 5, 4, '沖繩三晚四天'], ['沖繩三晚四天', 4, 3, '沖繩兩晚三天'], ['沖繩 5 天 4 晚（親子）', 5, 6, '沖繩 6 天 5 晚（親子）'], ['沖繩5D4N', 5, 4, '沖繩4D3N'], ['沖繩 4 晚 5 天', 5, 1, '沖繩 1 天'], ['沖繩 4 天，住那霸兩晚', 4, 3, '沖繩 3 天，住那霸兩晚'], ['沖繩 2 晚 4 天', 4, 3, '沖繩 2 晚 4 天'], ['京都 2 天＋大阪 3 天', 5, 4, '京都 2 天＋大阪 3 天'], ['3 月 5 日出發', 5, 4, '3 月 5 日出發'], ['大阪 5 日券玩法', 5, 4, '大阪 5 日券玩法']] as const) assert.equal(retitle(title, was, now), want, title);
  const t = play(half(6, 10), { set: 'title', value: '環島 10 天 9 夜' }), title = (...ops: Op[]) => play(t, ...ops).title; assert.equal(title({ set: 'dayCount', value: 6 }), '環島 6 天 5 夜'); assert.equal(title({ set: 'dayCount', value: 6 }, { set: 'dayCount', value: 10 }), '環島 10 天 9 夜', '按錯了退回來'); assert.equal(title({ remove: 'day', n: 2 }), '環島 9 天 8 夜');
  assert.equal(title({ set: 'day', n: 7, value: day('七') }), '環島 10 天 9 夜', '把說好的寫出來，總共還是十天'); assert.equal(title({ set: 'title', value: '環島 7 天 6 夜' }, { set: 'dayCount', value: 7 }), '環島 7 天 6 夜', '模型自己先改好標題了'); assert.equal(title({ set: 'title', value: '環島 10 天 9 夜' }), '環島 10 天 9 夜');
  const old = tidy(sample()); assert.equal(old.title, '台南 3 天 2 夜'); assert.equal(play(old, { insert: 'day', n: 4, value: day('四') }).title, '台南 4 天 3 夜', '以前的行程沒記總共幾天，照現在有幾天'); assert.equal(play(null, { set: 'title', value: '台南 3 天 2 夜' }, { set: 'day', n: 1, value: day('一') }, { set: 'day', n: 2, value: day('二') }).title, '台南 3 天 2 夜', '一天一天寫出來的時候不能動');
});
test('標題換了，配色不會跟著變；一天都還沒有的時候還沒看過，不用守', () => {
  const t = play(half(6, 10), { set: 'title', value: '環島 10 天 9 夜' }), look = (t: Trip) => t.theme || engine.pickTheme(t.title), was = look(t); assert.equal(t.theme, engine.pickTheme('環島')); const none = { ...t, theme: undefined } as Trip, tint = look(none);
  assert.notEqual(engine.pickTheme('環島 6 天 5 夜'), tint, '這兩個標題本來會配到不同的顏色，才測得出來'); for (const op of [{ set: 'dayCount', value: 6 }, { set: 'title', value: '環島 6 天 5 夜' }] as Op[]) assert.equal(look(play(none, op)), tint); assert.equal(look(play(t, { set: 'title', value: '換個名字' })), was); assert.equal(play(none, { set: 'dayCount', value: 9 }, { set: 'theme', value: engine.THEMES[2] }).theme, engine.THEMES[2], '自己挑的還是照他的');
  assert.equal(play(null, { set: 'title', value: '台南' }, { set: 'title', value: '台南 3 天 2 夜' }).theme, undefined);
});
test('行程頁最後那一列：還差幾天；每天都有了，就講還沒寫的那幾塊', () => {
  const t = half(6, 10), { tips, budget, ...most } = play(tidy(sample()), { set: 'dayCount', value: 3 }); assert.equal(wants(t), '還有 4 天沒排'); assert.equal(wants(play(t, { set: 'dayCount', value: 6 })), '行前須知、交通票券、住宿、預算、待辦、提醒還沒寫'); assert.equal(wants(most as Trip), '預算、提醒還沒寫'); assert.equal(wants(half(6)), '還沒排完');
});
test('一輪動了哪幾天：號碼會跟著動，連拿三次第 2 天是拿掉第 2 到 4 天', () => {
  const say = (had: number, ...log: string[]) => told(notes(log, had));
  assert.equal(say(5, '拿掉第 2 天', '拿掉第 2 天', '拿掉第 2 天'), '拿掉第 2 到 4 天'); assert.equal(say(5, '拿掉第 2 天', '拿掉第 4 天'), '拿掉第 2 天、第 5 天'); assert.equal(say(3, '新增第 2 天', '新增第 2 天'), '加了第 2 天、第 3 天'); assert.equal(say(3, '第 4 天'), '加了第 4 天'); assert.equal(say(3, '第 4 天', '第 4 天'), '加了第 4 天', '同一天寫兩次');
  assert.equal(say(3, '第 1 天', '第 1 天', '預算', '預算'), '改了第 1 天、預算'); assert.equal(say(4, '第 3 天', '拿掉第 1 天'), '拿掉第 1 天，改了第 2 天', '改的是現在的第 2 天'); assert.equal(say(3, '新增第 2 天', '拿掉第 2 天'), '', '加了又拿掉，等於沒動'); assert.equal(say(3, '第 2 天', '拿掉第 2 天'), '拿掉第 2 天');
  // 寫過的那幾天現在是第幾天：寫完才要拿去對地圖，這時候號碼可能都動過了
  assert.deepEqual([wrote(['第 4 天', '拿掉第 2 天'], 4), wrote(['第 3 天', '新增第 2 天'], 4), wrote(['第 2 天', '拿掉第 2 天'], 4), wrote(['第 5 天', '預算', '第 1 天'], 4), wrote(['第 3 天', '全新行程', '第 1 天', '第 2 天'], 3)], [[3], [2, 4], [], [1, 5], [1, 2]]);
  const t = new Turn(half(5, 5)); t.apply({ set: 'dayCount', value: 3 }); assert.equal(told(t.did), '拿掉第 4 天、第 5 天'); t.apply({ remove: 'day', n: 1 }); assert.equal(told(t.did), '拿掉第 1 天、第 4 天、第 5 天');
});
test('接著排的那一輪：沒寫滿要催；總共幾天沒人知道，先問清楚才寫；只是改別的，不催', () => {
  const turn = (t: Trip, s: string) => { const x = new Turn(t); x.hear([], s); return x; }, a = turn(half(6, 10), restOf(0)); assert.match(a.todo().missing[0], /總共 10 天，但第 7 天到第 10 天還沒寫/); assert.match(a.next, /第 7 天到第 10 天還沒寫/); assert.equal(a.shortfall, '說好 10 天，AI 只寫到第 6 天。');
  const b = turn(half(2), restOf(0)); assert.match(b.todo().missing[0], /總共幾天還沒定，目前有 2 天/); assert.match(b.next, /先呼叫 set_trip 寫 dayCount/); assert.deepEqual(b.rest, []); b.apply({ set: 'day', n: 3, value: day('三') }); assert.equal(told(b.did), '排到第 3 天就停了', '還是不知道，不能說排好了');
  b.apply({ set: 'dayCount', value: 4 }); assert.match(b.next, /第 4 天還沒寫/); b.apply({ set: 'day', n: 4, value: day('四') }); assert.match(b.next, /每天都寫好了/); assert.equal(b.did, reach(b.trip!, 4)); assert.equal(due(b.trip), 0);
  const c = turn(half(6, 10), '標題改成環島十日'); c.apply({ set: 'title', value: '環島十日' }); c.apply({ set: 'dayCount', value: 10 }); assert.deepEqual([c.expect, c.todo().missing, c.next, c.shortfall], [0, [], '', ''], '順手又寫一次天數，不是要它排剩下的'); c.apply({ set: 'dayCount', value: 8 }); assert.equal(c.expect, 8, '改成別的天數才算');
  const say = (t: Trip) => buildTurn({ today: '2026-06-01', web: false, trip: t, errors: [], warnings: [], text: '第二天鬆一點', mode: 'tools' }); assert.match(say(half(6, 10)), /說好總共 10 天，只排到第 6 天/); assert.doesNotMatch(say(half(6, 10)), /"goal"/); assert.doesNotMatch(say(half(6, 6)), /說好總共/);
});

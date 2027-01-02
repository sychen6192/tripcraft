import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { asChat, both, fold, slim, stitch, TALK, textOf, type Msg } from '../shared/chat.ts';
import { engine } from '../shared/engine.ts';
import { OpsStream } from '../shared/ops-stream.ts';
import { salvageDay, where } from '../shared/salvage.ts';
import { sha1 } from '../shared/sha1.ts';
import { applyOp, asTrip, check, plain, tidy, Turn, type Op } from '../shared/trip.ts';
import { sample } from './mock-llm.ts';

const day = (name = '赤崁樓', extra = {}) => ({ slots: [{ name, period: 'morning', time: '09:00–10:00', lat: 22.9975, lng: 120.2025, ...extra }] });

test('applyOp 不改動原本的行程，日期從出發日推算', () => {
  const a = applyOp(null, { set: 'startDate', value: '2027-01-30' })!.trip, frozen = JSON.stringify(a);
  let b = applyOp(a, { set: 'day', n: 1, value: day() })!.trip; b = applyOp(b, { set: 'day', n: 2, value: day('安平') })!.trip; b = applyOp(b, { set: 'day', n: 3, value: day('奇美') })!.trip;
  assert.equal(JSON.stringify(a), frozen);
  assert.deepEqual(b.days.map(d => d.date), ['2027-01-30', '2027-01-31', '2027-02-01']);
  const c = applyOp(b, { remove: 'day', n: 2 })!.trip;
  assert.deepEqual(c.days.map(d => [d.slots[0].name, d.date]), [['赤崁樓', '2027-01-30'], ['奇美', '2027-01-31']]);
  assert.equal(applyOp(c, { insert: 'day', n: 1, value: day('新') })!.trip.days[0].slots[0].name, '新');
  assert.equal(applyOp(b, { set: 'dayCount', value: 1 })!.trip.days.length, 1);
});
test('壞資料收斂掉，不會讓畫面炸掉', () => {
  const t = new Turn(null);
  t.apply({ set: 'startDate', value: '不是日期' }); t.apply({ set: 'theme', value: '彩虹' }); t.apply({ set: 'preTrip', value: '亂填' });
  t.apply({ set: 'day', n: 1, value: day('x', { lat: '22.99', lng: 'abc', actionLink: { url: 'https://fake' }, photo: 'https://fake/x.jpg', transport: '走路' }) });
  t.apply({ set: 'reminders', value: [{ item: 'ok', leadDays: '7' }, { item: '壞', leadDays: 'x' }, 'y'] });
  const s = t.trip!.days[0].slots[0];
  assert.equal(s.lat, 22.99); assert.ok(!('lng' in s) && !('photo' in s) && !('actionLink' in s)); assert.equal(s.transport.mode, '走路');
  assert.deepEqual(t.trip!.reminders, [{ item: 'ok', leadDays: 7 }]);
  assert.ok(!t.trip!.startDate && !t.trip!.theme && !t.trip!.preTrip);
  for (const bad of [{ set: '__proto__', value: 1 }, { set: 'day', n: 0, value: {} }, { set: 'day', n: 1, value: 'x' }, { remove: 'day', n: 9 }]) assert.equal(applyOp(t.trip, bad as Op), null);
});
test('照 skill 的欄位表收斂：拼錯的欄位改正、只給一句話也收、單位拿掉、認不得的拿掉', () => {
  const t = applyOp(null, { set: 'day', n: 1, value: { title: '老城', spots: [{ title: '赤崁樓', time: '14:00', latitude: '22.99° N', lng: 120.2, opening_hours: '08:30–21:30', transport: '步行', rating: '4.3 分', foo: 1 }], meals: { place: '阿堂鹹粥', dishes: '虱目魚粥' }, hotel: '中西區' } })!.trip.days[0];
  assert.deepEqual(t, { theme: '老城', slots: [{ name: '赤崁樓', time: '14:00', lat: 22.99, lng: 120.2, openingHours: '08:30–21:30', transport: { mode: '步行' }, rating: 4.3, period: 'noon' }], dining: [{ place: '阿堂鹹粥', dishes: [{ name: '虱目魚粥' }] }], stay: { name: '中西區' } });
  assert.deepEqual(applyOp(null, { set: 'day', n: 1, value: { slots: ['赤崁樓'] } })!.trip.days[0].slots, [{ name: '赤崁樓' }]);
  assert.deepEqual(applyOp(null, { set: 'startDate', value: '2027/3/5' })!.trip.startDate, '2027-03-05');
  assert.deepEqual(tidy(sample()), sample(), '本來就對的資料一個字都不能動');
});
test('匯入的檔案：不是行程、一天都沒有的不收；壞掉的欄位整理過才進來，再存一次也一樣', () => {
  for (const x of [null, 5, 'x', [], {}, { days: null }, { days: {} }, { days: [] }, { days: [null, 1, 'x'] }]) assert.equal(asTrip(x), null, JSON.stringify(x));
  assert.deepEqual(asTrip(sample()), sample()); const t = asTrip({ ...sample(), startDate: 20270312, title: { zh: '台南' }, theme: ['x'], days: [null, ...sample().days] })!; assert.equal(t.days.length, sample().days.length); assert.equal(typeof (t.title ?? ''), 'string'); assert.deepEqual(asTrip(JSON.parse(JSON.stringify(t))), t); engine.pageBody(t); check(t);
});
test('照片和連結：模型寫的不收，匯入的行程原本就有的留著', () => {
  const t = tidy({ ...sample(), days: [{ slots: [{ name: '赤崁樓', period: 'morning', lat: 22.9975, lng: 120.2025, photo: 'File:Chihkan Tower.jpg', photoCredit: '某人／CC BY 4.0', officialUrl: 'https://a.tw/' }] }] });
  const s = applyOp(t, { set: 'day', n: 1, value: { slots: [{ name: '赤崁樓', lat: 22.9975, lng: 120.2025, photo: 'https://fake/x.jpg' }, { name: '安平', lat: 23, lng: 120.16, officialUrl: 'https://fake/' }] } })!.trip.days[0].slots;
  assert.equal(s[0].photo, 'File:Chihkan Tower.jpg'); assert.equal(s[0].officialUrl, 'https://a.tw/'); assert.ok(!('officialUrl' in s[1]));
});
test('沒人說訂了，就不准出現「已預訂」', () => {
  const op: Op = { set: 'transport', value: { booked: [{ kind: 'hsr', label: '台北 → 台南', date: '2027-01-01', time: '08:31–10:15', code: '0611 車次', note: '5 車 12A' }], candidates: [{ kind: 'hsr', label: '台南 → 台北' }] } }, hotel: Op = { set: 'hotelAreas', value: [{ area: '中西區', options: [{ name: '友愛街旅館', booked: true }] }] };
  const a = new Turn(null); a.heard = '台南兩天一夜，想吃小吃，兩個人，順便買伴手禮，門票別太貴';
  assert.deepEqual((a.guard(op) as any).value, { booked: [], candidates: [{ kind: 'hsr', label: '台北 → 台南', date: '2027-01-01', time: '08:31–10:15' }, { kind: 'hsr', label: '台南 → 台北' }] }); assert.deepEqual((a.guard(hotel) as any).value[0].options, [{ name: '友愛街旅館' }]);
  for (const said of ['高鐵訂好了，0611 車次', '去程 CI100', '我們搭 0611 去', '飯店已經訂了', '08:31 的高鐵']) { const b = new Turn(null); b.heard = said; assert.deepEqual(b.guard(op), op); assert.deepEqual(b.guard(hotel), hotel); }
  const c = new Turn({ days: [], transport: { booked: [{ label: '匯入時就有的' }] } }); c.heard = '第二天鬆一點'; assert.deepEqual(c.guard(op), op);
  // 還沒訂的票寫了座位，也是抄來的
  const seat = (note: string) => (a.guard({ set: 'transport', value: { candidates: [{ kind: 'hsr', label: '台北 → 台南', note }] } }) as any).value.candidates[0].note;
  assert.deepEqual(['5 車 12A', '第 5 車 12A，靠窗', '12A'].map(seat), [undefined, undefined, undefined]); assert.deepEqual(['週日傍晚最搶手', '自由座在 10 到 12 車', '約 1 小時 45 分'].map(seat), ['週日傍晚最搶手', '自由座在 10 到 12 車', '約 1 小時 45 分']);
});
test('講不出是哪一間的住宿不收；真的有的旅館不能誤殺', () => {
  const kept = (...names: string[]) => (new Turn(null).guard({ set: 'hotelAreas', value: [{ area: '中西區', reason: '走得到', options: names.map(name => ({ tier: '中價位', name })) }] }) as any).value[0].options?.map((o: any) => o.name) ?? [];
  assert.deepEqual(kept('台南市中西區精選飯店', '中西區飯店', '台南車站附近的平價旅館', '旅宿全名', '飯店名稱（待確認）', '某某飯店', '三星級酒店', '老宅民宿', '中價位旅館', '商務旅館'), []);
  const real = ['台南大飯店', '煙波大飯店台南館', '嘉義商旅', '台北商旅大安館', '礁溪大飯店', '城市商旅', '台中城市旅店', '承億文旅', '友愛街旅館', '福華大飯店', '京都站前飯店', 'Hotel Gracery', '捷絲旅台北西門町館', '老爺行旅', '鹿港民宿']; assert.deepEqual(kept(...real), real);
});
test('整理日期只在第一次有內容時補', () => {
  const a = new Turn(null, '2027-01-02'); a.apply({ set: 'title', value: 'x' }); assert.equal(a.stamp(), null); a.apply({ set: 'day', n: 1, value: day() });
  assert.deepEqual(a.stamp(), { set: 'researchedAt', value: '2027-01-02' }); assert.equal(a.stamp(), null); assert.equal(new Turn(sample(), '2099-01-01').stamp(), null);
});
test('瀏覽器算的事件編號跟 Node 一樣', () => {
  for (const s of ['', 'abc', '赤崁樓|1', ...[55, 56, 63, 64, 65, 119, 120, 1000].map(n => '字a'.repeat(n).slice(0, n))]) assert.equal(sha1(s), createHash('sha1').update(s).digest('hex'), String(s.length));
});
test('skill 的頁面還有這個 app 掛東西的地方（同步之後先看這裡）', async () => {
  const { readFileSync } = await import('node:fs'), html = engine.pageBody(sample()), asset = (f: string) => readFileSync(new URL('../skill/assets/' + f, import.meta.url), 'utf8');
  for (const x of ['class="wrap"', 'class="hero"', 'class="btn btn--hero"', 'class="nav"', 'id="map-sec"', 'id="map"', 'class="map-note"', 'class="trip__days"', 'class="day d1" id="day-1"', 'class="day__date"', 'class="day__progress"', 'class="stop"', 'class="links"', 'id="todo"', 'id="transport"', 'id="hotels"', 'id="budget"', 'id="pretrip"', 'id="tips"']) assert.ok(html.includes(x), x);
  for (const x of ['data-theme', '</title>', '</body>', ':root {', 'body {', '@media (min-width: 1024px)']) assert.ok(asset('template.html').includes(x), x);
  for (const x of ['function start() {', "getElementById('trip-data')", 'initTravelMap(', '/dist/leaflet.js']) assert.ok(asset('page.js').includes(x), x);
});
test('同一天的順序寫反，直接依時間排好；可能跨夜的不動', () => {
  const slots = (...t: string[]) => ({ slots: t.map(time => ({ name: time, time, lat: 23, lng: 120 })) }), times = (v: object) => { const r = applyOp(null, { set: 'day', n: 1, value: v })!; return [r.sorted, r.trip.days[0].slots.map(s => s.time)]; };
  assert.deepEqual(times(slots('13:00–15:00', '11:00–12:30', '18:00')), [true, ['11:00–12:30', '13:00–15:00', '18:00']]);
  assert.deepEqual(times(slots('09:00', '18:00')), [false, ['09:00', '18:00']]);
  assert.deepEqual(times(slots('20:00–23:00', '00:30–02:00')), [false, ['20:00–23:00', '00:30–02:00']]);
});
test('對話只留真正要說的，工具之間的自言自語不留', () => {
  const t = (text: string) => ({ type: 'text' as const, text }), tool = { type: 'tool-set_day', toolCallId: 'a', state: 'input-available', input: {} } as any, m = (...parts: any[]) => ({ id: 'x', role: 'assistant' as const, parts });
  assert.equal(textOf(m(t('先查一下。'), tool, t('再查一下。'), tool, t('排好了。'))), '排好了。');
  assert.equal(textOf(m(t('先查一下。'), tool)), '先查一下。', '還在跑的時候先留著，畫面才不會空白');
  assert.equal(textOf(m(t('先查。'), tool, t('排好了。'), { type: 'data-pass', data: 1 }, tool, t('夜市換到週六。'))), '排好了。\n\n夜市換到週六。');
  assert.equal(textOf(m(t('自言自語</think>第一段。'), t('第二段。'))), '第一段。\n\n第二段。');
  assert.deepEqual(slim([m(t('先查一下。'), tool, t('排好了。'), { type: 'data-did', data: '第 2 天' })])[0].parts, [t('排好了。'), { type: 'data-did', data: '第 2 天' }]);
});
test('改出發日會重算日期，檢核抓得到公休衝突', () => {
  const t = applyOp(sample(), { set: 'startDate', value: '2027-03-15' })!.trip, e = check(t).errors;
  assert.ok(e.some(x => x.includes('花園夜市')), String(e)); assert.match(plain(e[0]), /^第 \d 天/);
  assert.equal(check(sample()).errors.length, 0);
  const s = { ...sample(), transport: { booked: [{ kind: 'hsr', label: '去程', date: '2027-03-12' }], candidates: [{ kind: 'hsr', label: '回程', date: '2027-03-14' }] }, reminders: [{ item: '回程票', leadDays: 30, date: '2027-03-14' }] }, m = applyOp(s, { set: 'startDate', value: '2027-03-19' })!.trip;
  assert.deepEqual([m.transport.booked[0].date, m.transport.candidates[0].date, m.reminders[0].date], ['2027-03-12', '2027-03-21', '2027-03-21'], '訂好的不動，其他跟著挪');
});
test('檢核訊息給人看的時候沒有欄位名稱', () => {
  const t = tidy({ startDate: '2027-03-12', days: [{ slots: [{ name: '甲', time: '09:00–10:00', openingHours: '14:00–17:00' }, { name: '乙', time: '11:00–12:00', lat: 23, lng: 120.2, needsBooking: true }] }], transport: { candidates: [{ label: '高鐵', kind: '子彈列車' }] }, reminders: [{ item: '高鐵早鳥開賣', leadDays: 20 }] } as any), c = check(t, '2027-01-01'), all = [...c.errors, ...c.warnings].map(plain);
  assert.ok(all.includes('第 1 天「甲」還沒有地圖位置'), all.join('\n')); assert.ok(all.some(x => x.startsWith('還沒有行前須知')));
  // 引擎的話有一半是教模型怎麼改的，人看到的只留哪裡怪
  const stop = (name: string, lat: number, lng: number, time: string) => ({ name, lat, lng, time, openingHours: '全天開放', closedDays: '無休' }), odd = { title: '台南', startDate: '2027-03-12', days: [{ date: '2027-03-12', slots: [stop('甲', 23, 120.2, '09:00–10:00'), stop('乙', 22.9975, 120.2025, '11:00–12:00'), stop('丙', 22.9975, 120.2025, '13:00–14:00'), stop('丁', 35.6586, 139.7454, '15:00–16:00')] }, { date: '2027-03-13', slots: [stop('戊', 22.9911, 120.1971, '09:00–10:00')] }],
    transport: { booked: [{ label: '去程', kind: '高鐵' }] }, reminders: [{ item: '訂住宿', leadDays: 87 }, { item: '高鐵回程開賣', leadDays: 28, opens: true }, { item: '買門票', leadDays: 3, time: '早上' }, { item: '看展', leadDays: 3, date: '2027-05-01' }] }, said = [...check(odd as any, '2027-01-01').errors, ...check(odd as any, '2027-01-01').warnings].map(plain);
  for (const x of ['待辦「訂住宿」要在 12/15 前做，已經過了', '交通「去程」還沒寫日期，不會進行事曆', '待辦「高鐵回程開賣」是回程票，還沒寫哪天搭', '待辦「買門票」的時間「早上」看不懂', '待辦「看展」的日期 2027-05-01 不在行程期間', '第 1 天「甲」的位置抓得很粗，可能差到一公里', '「乙」和「丙」標在同一個位置，其中一個多半標錯了']) assert.ok(said.includes(x), x + '\n' + said.join('\n'));
  assert.ok(said.some(x => /^第 1 天「丁」離其他點最近也有 \d+ 公里，確認沒查錯城市$/.test(x)), said.join('\n'));
  for (const x of [...all, ...said]) assert.doesNotMatch(x, /\[\d|openingHours|closedDays|leadDays|preTrip|days\b|reminders|transport|candidates|opens|researchedAt|destination|\bdate\b|\btime\b|座標|使用者/, x);
});
test('每一格輪流沒寫、寫錯，檢查的面板講的都是人話，不會露出欄位名稱', () => {
  const full = () => ({ title: '台南 1 天', destination: '台南', startDate: '2027-03-12', researchedAt: '2027-01-01', timezone: 'Asia/Taipei', tips: ['帶傘'], dataSources: [{ name: '官網', scope: '時間' }], reminders: [{ item: '訂住宿', leadDays: 20 }], budget: { items: [{ label: '住宿', amount: 'NT$2,000' }], total: 'NT$5,000' },
    preTrip: { weather: '涼', passes: [{ name: '一日券', price: 'NT$100' }], emergency: [{ name: '報案', phone: '110' }] }, transport: { booked: [{ label: '高鐵', kind: 'hsr', date: '2027-03-12', time: '08:00–09:45' }], candidates: [{ label: '台鐵', kind: 'tra', date: '2027-03-12' }] }, hotelAreas: [{ area: '中西區', options: [{ name: '小旅館', priceRange: 'NT$2,000' }] }],
    days: [{ date: '2027-03-12', theme: '古蹟', alternatives: [{ label: '雨天', summary: '室內' }], slots: [{ name: '赤崁樓', period: 'morning', time: '10:00–11:00', openingHours: '09:00–17:00', closedDays: '無休', lat: 22.9971, lng: 120.2025, rating: 4.3, photo: 'File:Chihkan.jpg', photoCredit: '王小明 / CC BY-SA 4.0', transport: { mode: '公車', minutes: 10 } }], dining: [{ meal: '午餐', place: '牛肉湯', time: '11:30–12:30', hours: '05:00–13:00', dishes: [{ name: '牛肉湯', price: 'NT$150' }] }], stay: { name: '小旅館', note: '近車站' } }] }) as any;
  const cells = (v: unknown, p: string[] = []): string[][] => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [[...p, k], ...cells(x, [...p, k])]) : []), all = new Set<string>(), see = (t: any, why: string) => { const c = check(tidy(t), '2027-01-01'); for (const x of [...c.errors, ...c.warnings].map(plain)) { all.add(x); assert.doesNotMatch(x.replace(/「[^」]*」/g, ''), /[a-z]/i, `${why}：${x}`); } };
  for (const p of cells(full())) for (const v of [undefined, null, '', '亂寫', 9999, -5, {}, []]) { const t = full(), o = p.slice(0, -1).reduce((x, k) => x[k], t), k = p.at(-1)!; if (v === undefined) delete o[k]; else o[k] = v; see(t, `${p.join('.')} = ${JSON.stringify(v)}`); }
  see({ ...full(), title: '台南 3 天 2 夜' }, '標題寫的天數不一樣'); see({ ...full(), days: [{ ...full().days[0], timezone: 'Tokyo' }] }, '那天的時區寫錯');
  for (const x of ['行程還沒取名字', '標題寫 3 天，排了 1 天', '第 1 天還沒寫住哪裡', '第 1 天有一餐還沒寫吃哪家', '第 1 天有一道菜還沒寫名字', '第 1 天有一站還沒有名稱', '第 1 天「赤崁樓」還沒有地圖位置', '有一間住宿還沒寫名字', '預算有一項還沒寫多少', '有一筆交通還沒寫是哪一班', '交通「高鐵」沒寫種類', '緊急電話「報案」還沒寫號碼', '時區「亂寫」認不得', '第 1 天的時區「Tokyo」認不得', '第 1 天「赤崁樓」的評分寫 9999，要在 0 到 5 之間', '第 1 天「赤崁樓」的地圖位置不對，經緯度可能寫反了', '第 1 天「赤崁樓」的照片放不上去：「亂寫」', '照片還沒標作者與授權：赤崁樓']) assert.ok(all.has(x), `${x}\n${[...all].join('\n')}`);
});
test('OpsStream：任意切點都一樣，標籤不會閃出來，沒收尾的也能用', () => {
  const full = '排好了。\n<trip-ops>\n{"set":"title","value":"有 { 和 \\" 的標題"}\n{"set":"day","n":1,"value":{"slots":[]}}\n</trip-ops>';
  for (const step of [1, 7, 40, 999]) {
    const got: Op[] = [], s = new OpsStream(o => got.push(o)); let prose = '';
    for (let i = step; i < full.length + step; i += step) { prose = s.feed(full.slice(0, i)); assert.ok(!prose.includes('<')); }
    prose = s.feed(full, true); assert.equal(prose, '排好了。'); assert.equal(got.length, 2);
  }
  const got: Op[] = [], s = new OpsStream(o => got.push(o)); s.feed('<trip-ops>\n{"set":"title",\n"value":"A",}\n{"set":"day","n":1,"value":{"slo', true);
  assert.equal(got.length, 1); assert.ok(s.inside);
});
test('OpsStream：中間一天的括號寫壞，那天撿得回來，後面的也不會跟著不見；被截斷的那天留給它重寫', () => {
  const read = (body: string) => { const got: any[] = [], s = new OpsStream(o => got.push(o)); s.feed('好。<trip-ops>\n' + body, true); return [got.map(o => `${o.set}${o.n ?? ''}:${o.value.slots?.length ?? o.value}`), s.inside]; };
  const d1 = '{"set":"day","n":1,"value":{"theme":"老城","slots":[{"name":"赤崁樓"},{"name":"林百貨"}"dining":[{"place":"阿堂"}]}}', d2 = '{"set":"day","n":2,"value":{"slots":[{"name":"安平"}]}}', bad = d1.replace('"dining"', ',"dining"').replace('}}', '}');
  assert.deepEqual(read(`${bad}\n${d2}\n{"set":"title","value":"台南"}\n</trip-ops>`), [['day1:2', 'day2:1', 'title:台南'], false]);
  assert.deepEqual(read(`${d2}\n{"set":"day","n":3,"value":{"slots":[{"name":"神農街"},{"name":"藍`), [['day2:1'], true]);
});
test('一天的 JSON 壞了一角：把還完整的撿回來，不會多出怪東西', () => {
  const a = '{"name":"赤崁樓","time":"10:00–11:00","lat":22.99,"lng":120.2}', b = '{"name":"花園夜市","lat":23.01,"lng":120.2}', d = '{"place":"阿堂","dishes":[{"name":"鹹粥"}]}';
  for (const s of [`{"theme":"老城","slots":[${a},${b},"dining":[${d}]}`, `{"theme":"老城","slots":[${a},(${b}],"dining":[${d}]}`, `"theme":"老城","slots":[${a}},${b}],"dining":[${d}]`, `第一天：{"theme":"老城","slots":[${a},${b}],"dining":[${d}]`]) {
    const r = salvageDay(s) as any; assert.deepEqual([r.theme, r.slots.map((x: any) => x.name), r.dining[0].place], ['老城', ['赤崁樓', '花園夜市'], '阿堂'], s);
  }
  assert.equal(salvageDay('{"theme":"老城"'), undefined); assert.match(where(`{"slots":[${a} ${b}]}`), /壞在「….*lng":120\.2\} 」後面/);
});
test('兩台的對話合在一起：那邊的在前，這邊多的接在後面，同一句用這邊的', () => {
  const m = (id: string, text = id): Msg => ({ id, role: 'user', parts: [{ type: 'text', text }] }), ids = (ms: Msg[]) => ms.map(x => x.id + ':' + textOf(x)).join();
  assert.equal(ids(both([m('a'), m('b')], [m('a', '改過'), m('c')])), 'a:改過,b:b,c:c'); assert.equal(ids(both([], [m('a')])), 'a:a'); assert.equal(ids(both([m('a')], [])), 'a:a');
});
test('兩台的對話合在一起：中間那邊沒有的，放回原本的位置；換掉的回答不會回來；太長丟掉的舊話從前面切', () => {
  const m = (id: string): Msg => ({ id, role: id[0] === 'q' ? 'user' : 'assistant', parts: [{ type: 'text', text: id }] }), all = (s: string) => s.split(' ').filter(Boolean).map(m), ids = (theirs: string, mine: string) => both(all(theirs), all(mine)).map(x => x.id).join(' ');
  for (const [theirs, mine, want] of [['q1 a1 q3 a3', 'q1 a1 q2 a2 q3 a3', 'q1 a1 q2 a2 q3 a3'], ['q1 a1 q3 a3', 'q1 a1 q2 a2 q3 a3 q4 a4', 'q1 a1 q2 a2 q3 a3 q4 a4'], ['q1 a1 q3 a3 q5', 'q1 a1 q2 a2 q3 a3 q4 a4', 'q1 a1 q2 a2 q3 a3 q5 q4 a4'], ['q1 a9 q2 a2', 'q1 a1 q2 a2 q3', 'q1 a9 q2 a2 q3'], ['q1 q2 a2', 'q1 a1 q2 a2', 'q1 a1 q2 a2'], ['q2 a2', 'q1 a1 q2 a2 q3', 'q1 a1 q2 a2 q3']]) assert.equal(ids(theirs, mine), want, `${theirs}｜${mine}`);
  const old = Array.from({ length: 64 }, (_, i) => m((i % 2 ? 'a' : 'q') + i)), full = [...old.slice(6), m('q90'), m('a90')]; assert.deepEqual(both(full, old).slice(-TALK).map(x => x.id), full.slice(-TALK).map(x => x.id));
  const many = Array.from({ length: 60_000 }, (_, i) => m('q' + i)), t = performance.now(); both([many[0], many.at(-1)!], many); assert.ok(performance.now() - t < 500, '有人硬塞很多句，也不能算很久');
});
test('照畫面上的對話存：這台存著、畫面還沒有的那幾句留著，按「再試一次」換掉的回答不留', () => {
  const m = (id: string): Msg => ({ id, role: id[0] === 'q' ? 'user' : 'assistant', parts: [{ type: 'text', text: id }] }), all = (s: string) => s.split(' ').filter(Boolean).map(m), ids = (had: string, mine: string) => fold(all(had), all(mine)).map(x => x.id).join(' ');
  for (const [had, mine, want] of [['q1 a1', 'q1 a1 q2 a2', 'q1 a1 q2 a2'], ['q1 a1 q2 a2', 'q1 a1 q3 a3', 'q1 a1 q2 a2 q3 a3'], ['q1 a1 q2 a2', 'q1 a1 q2 a9', 'q1 a1 q2 a9'], ['q1 a1 q2', 'q1 a1', 'q1 a1 q2'], ['', 'q1', 'q1'], ['q1 a1', '', 'q1 a1']]) assert.equal(ids(had, mine), want, `${had}｜${mine}`);
});
test('兩個分頁同一刻存對話，後寫的還不知道這邊剛講了什麼：接在後面，兩邊各接一次就一樣，不會一直互相改寫', () => {
  const m = (id: string): Msg => ({ id, role: id[0] === 'q' ? 'user' : 'assistant', parts: [{ type: 'text', text: id }] }), all = (s: string) => s.split(' ').filter(Boolean).map(m), many = (who: string, n: number) => Array.from({ length: n }, (_, i) => m((i % 2 ? 'a' : 'q') + who + i)), full = many('丙', TALK);
  for (const [theirs, mine, want] of [['q1 a1', 'q1 a1 q2 a2', 'q1 a1 q2 a2'], ['q1 a1 q3 a3', 'q1 a1 q2 a2', 'q1 a1 q3 a3 q2 a2'], ['q1 a1 q2 a2', 'q1 a1', 'q1 a1 q2 a2'], ['q1 a9', 'q1 a1 q2 a2', 'q1 a9 q2 a2'], ['', 'q1 a1', 'q1 a1'], ['q5 a5', 'q1 a1', 'q5 a5 q1 a1']]) assert.equal(stitch(all(theirs), all(mine)).map(x => x.id).join(' '), want, `${theirs}｜${mine}`); assert.equal(stitch(full, all('q1 a1')), full, '一句都對不上、那邊又滿了');
  for (let k = 0; k < 600; k++) {
    const old = many('丁', k % 67), a = [...old, ...many('甲', 2 * (k % 3))].slice(-TALK), b = [...old, ...many('乙', 2 * ((k >> 2) % 3))].slice(-TALK), one = stitch(b, a).slice(-TALK); assert.equal(stitch(one, b), one, '另一邊看到就不用再改');
    for (const x of [...a, ...b]) assert.ok(one.includes(x) || old.includes(x), `少了 ${x.id}`);
  }
});
test('匯入的對話：認得的才收，檔案亂改也不會讓畫面壞掉', () => {
  const said = [{ id: 'x', role: 'user', parts: [{ type: 'text', text: '去台南' }] }, { role: 'assistant', parts: [{ type: 'text', text: '好了。' }, { type: 'data-did', data: '第 2 天' }, { type: 'data-ask', data: ['when', 'toString', 3] }, { type: 'data-doubt', data: ['甲店', 1] }, { type: 'source-url', url: 'https://a.b/c', title: '標題' }, { type: 'source-url', url: 'javascript:alert(1)' }, { type: 'tool-x' }] }];
  const ms = asChat(said); assert.deepEqual(ms.map(m => m.id), ['old-0', 'old-1'], '代號重新編，不會跟這台的撞在一起'); assert.deepEqual(ms[1].parts, [{ type: 'text', text: '好了。' }, { type: 'data-did', data: '第 2 天' }, { type: 'data-ask', data: ['when'] }, { type: 'data-doubt', data: ['甲店'] }, { type: 'source-url', sourceId: 'https://a.b/c', url: 'https://a.b/c', title: '標題' }]);
  for (const bad of [null, 'x', {}, [null, 1, 'x', {}, { role: 'user' }, { role: 'system', parts: [{ type: 'text', text: 'x' }] }, { role: 'user', parts: {} }, { role: 'user', parts: [null, 5, { type: 'text', text: {} }] }]]) assert.deepEqual(asChat(bad), []); assert.equal(asChat(Array(300).fill(said[0])).length, 60);
});

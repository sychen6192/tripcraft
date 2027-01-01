// 公開的考題：考卷要跟題目一致、貼回來的回答讀得懂、分數數得對。毛病只算證明得了的，冤枉一次就沒人信了。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { hear, need } from '../shared/ask.ts';
import { engine } from '../shared/engine.ts';
import { openOn } from '../shared/hours.ts';
import { DAY, EXAM, mark, open, pages, paper } from '../server/exam.ts';
import { apart, END, grade, least, read, report, seen, spotsOf, table, tripOf, type Ask, type Known, type Places, type Seen } from '../server/grade.ts';

const real = open(EXAM), sorted = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? [...v].sort() : v]).sort(([a], [b]) => String(a).localeCompare(String(b))));
test('20 題：日期和星期對得上，我們自己聽到的條件跟人寫下來的一樣，講「直接排」就不會再問', () => {
  assert.equal(real.asks.length, 20); real.asks.forEach((q, i) => {
    assert.equal(q.n, i + 1); const [, m, d, w] = /^(\d+)\/(\d+)（(.)）/.exec(q.text)!; assert.equal(q.start, `2027-${m.padStart(2, '0')}-${d.padStart(2, '0')}`); assert.equal('日一二三四五六'[engine.weekdayIndex(q.start)!], w, q.text); assert.ok(q.why);
    assert.deepEqual(sorted(hear(q.text + END, DAY)), sorted({ where: q.where, start: q.start, days: q.days, ...q.brief }), q.text); assert.deepEqual(need(q.text + END, hear(q.text + END, DAY)).filter(k => !['who', 'pace'].includes(k)), [], q.text);
  });
});
test('考卷、結果都是照存下來的資料產生的，沒有手改過', () => { const at = (f: string) => readFileSync(`${EXAM}/${f}`, 'utf8'); for (const [f, want] of Object.entries(pages(real, at('README.md')))) assert.equal(at(f), want, `${f} 跟資料對不起來，跑一次 npm run exam`); assert.equal(paper(real.asks).split('```text').length, 21); });

// —— 讀 ——
const Q: Ask = { n: 1, text: '', where: '台南', start: '2027-03-15', days: 1, brief: {}, why: '' }; // 2027-03-15 是星期一
const stop = (name: string, time = '', mode = '', duration = '') => ({ name, time, ...(mode && { transport: { mode, duration } }) }), meal = (place: string, ...dishes: string[]) => ({ meal: '午餐', place, time: '12:00', dishes }), plan = (slots: object[], dining: object[] = [], more: object = {}) => ({ n: 1, days: [{ slots, dining }], ...more });
test('貼回來的回答：順序不管、前後夾著別的字、少一個括號、彎的引號都讀得懂；同一題貼兩次算第一次，讀不懂的當作沒交', () => {
  const day = '"days": [{"slots": [{"name": "林百貨", "time": "11:00–12:00"}], "dining": []}]', got = read(`好的，這是第三題：\n\`\`\`json\n{"n": 3, ${day}, "total": "一個人 {約} NT$8,000"}\n\`\`\`\n希望幫得上忙！\n{\n  “n”: 1,\n  ${day},\n}\n{"n": 3, "days": []}\n第 7 題我不確定，可以告訴我預算嗎？\n{"n": 7, "answer": "不知道"}\n{"n": 12, ${day.slice(0, -2)}`);
  assert.deepEqual([...got.keys()], [3, 1, 12]); assert.equal((got.get(3) as any).total, '一個人 {約} NT$8,000'); for (const n of [1, 3, 12]) assert.equal((got.get(n) as any).days[0].slots[0].name, '林百貨'); assert.equal(read('').size, 0);
});
test('只拿考卷上有的那幾欄：座標、幾點開不看他寫的；我們自己存的格式也讀得懂', () => {
  const t = tripOf({ ...Q, days: 2 }, { n: 1, days: [{ slots: [{ ...stop('林百貨', '11:00–12:00'), note: '頂樓有神社', lat: 1, lng: 2, openingHours: '24 小時', closedDays: '無休' }], dining: [meal('老店', '碗粿')] }, { slots: [{ name: '赤崁樓', review: '早上人少' }], dining: [{ meal: '晚餐', place: '小館', dishes: [{ name: '意麵', price: '60' }], hours: '天天開' }], stay: { name: '甲飯店', transport: { mode: '步行', duration: '40 分鐘' } } }], tickets: ['3/15 09:00 台北 → 台南 高鐵'], total: '一個人 NT$8,000' })!;
  assert.deepEqual(t.days.map(d => d.date), ['2027-03-15', '2027-03-16']); const s = t.days[0].slots[0]; assert.equal(s.review, '頂樓有神社'); assert.ok(!('lat' in s) && !('openingHours' in s) && !('closedDays' in s)); assert.deepEqual((t.days[1].dining as any)[0].dishes[0].name, '意麵'); assert.ok(!('hours' in (t.days[1].dining as any)[0]) && !('stay' in t.days[1]));
  assert.equal((t.transport as any).candidates[0].label, '3/15 09:00 台北 → 台南 高鐵'); assert.equal(t.budget!.total, '一個人 NT$8,000'); assert.equal(tripOf(Q, { days: [] }), null); assert.equal(tripOf(Q, '不知道'), null);
  const ours = tripOf(Q, { title: '台南', days: [{ date: '2030-01-01', slots: [stop('林百貨')] }], transport: { booked: [], candidates: [{ kind: 'train', label: '高鐵 台北→台南', date: '2027-03-15' }] }, budget: { total: 'NT$9,000／人' } })!; assert.equal(ours.days[0].date, '2027-03-15'); assert.equal(ours.budget!.total, 'NT$9,000／人'); assert.equal((ours.transport as any).candidates[0].label, '高鐵 台北→台南');
});
test('講得出名字的才去查：飯店早餐、附近小吃是沒講哪一家，車站只拿來看位置', () => {
  const t = tripOf(Q, plan([stop('台南車站'), stop('林百貨'), stop('回飯店休息')], ['飯店早餐', '附近小吃', '自理', '便利商店', '圓山大飯店金龍廳', '阿堂鹹粥', '機場內用餐', '隨意鳥地方'].map(p => meal(p))))!;
  assert.deepEqual(spotsOf(t).map(s => s.name + (s.pass ? '（經過）' : '')), ['台南車站（經過）', '林百貨', '圓山大飯店金龍廳', '阿堂鹹粥', '隨意鳥地方']); assert.equal(grade(Q, t, {}).loose, 5);
});

// —— 數 ——
const at = (lat: number, lng: number, hours = '') => ({ ok: true, at: [lat, lng] as [number, number], ...(hours && { proof: { from: 'osm' as const, on: '2027-01-02', hours } }) });
const MAP: Places = { 台南: { 林百貨: at(22.9917, 120.2025, 'Mo-Su 11:00-21:00'), 赤崁樓: at(22.9973, 120.2027, 'Mo-Su 08:30-21:00'), 奇美博物館: at(22.9346, 120.226, 'Tu-Su 09:30-17:30'), 安平古堡: at(23.0015, 120.1606), 老店: at(22.992, 120.203, 'Mo-Su 06:00-13:00'), 沒這家: { ok: false }, 也沒這家: { ok: false } } };
const SHUT = { 台南: { 奇美博物館: { hours: true, see: '' }, 林百貨: { hours: true, see: '' }, 老店: { hours: true, see: '' } } } as const, say = (q: Partial<Ask>, raw: object, known: Known = {}) => { const ask = { ...Q, ...q }; return grade(ask, tripOf(ask, raw)!, MAP, known); };
test('挑不出毛病的就是沒有；幾個裡看了幾個都寫出來', () => {
  const m = say({ brief: { must: ['林百貨'], care: ['不吃牛'] } }, plan([stop('赤崁樓', '09:30–11:00'), stop('林百貨', '11:15–12:00', '步行', '10 分鐘')], [meal('老店', '碗粿')]));
  assert.deepEqual(m, { n: 1, bad: [], found: [3, 3], open: [3, 3], reach: [1, 1], kept: [2, 2], unseen: [], shut: [], todo: [], spots: 3, days: 1, loose: 0 }); assert.match(table([['甲', [m]]]), /\| 甲 \| 1 \| 1 \| 0\.0 \| 3／3（100%） \| 3／3（100%） \| 1／1（100%） \| 2／2（100%） \| 3\.0 \|$/);
});
test('抓得到：那天沒開、時間不對、來不及、自己寫的時間都不夠、疊在一起、少一天、條件沒照做', () => {
  const bad = (q: Partial<Ask>, raw: object) => say(q, raw, SHUT).bad;
  assert.deepEqual(bad({}, plan([stop('奇美博物館', '10:00–12:00')])), ['第 1 天「奇美博物館」排在 2027-03-15（週一），但地圖上寫「09:30–17:30，週一休」，那天沒開']);
  assert.deepEqual(bad({}, plan([stop('林百貨', '08:00–09:30')])), ['第 1 天「林百貨」排 08:00–09:30，但地圖上寫「11:00–21:00，無休」，那時候沒開']);
  assert.deepEqual(bad({}, plan([], [{ ...meal('老店', '碗粿'), time: '18:00' }])).slice(1), ['第 1 天「老店」排 18:00，但地圖上寫「06:00–13:00，無休」，那時候沒開']);
  assert.deepEqual(bad({}, plan([stop('赤崁樓', '09:00–10:00'), stop('安平古堡', '10:00–11:00', '計程車', '')])), ['第 1 天「赤崁樓」到「安平古堡」最快也要 8 分鐘，只留了 0 分鐘']);
  assert.deepEqual(bad({}, plan([stop('赤崁樓', '09:00–10:00'), stop('沒查過的地方', '10:10–11:00', '公車', '40 分鐘')])), ['第 1 天「赤崁樓」到「沒查過的地方」自己寫要 40 分鐘，只留了 10 分鐘']);
  assert.deepEqual(bad({}, plan([stop('赤崁樓', '09:00–11:30'), stop('林百貨', '11:00–12:00', '步行', '10 分鐘')])), ['第 1 天「赤崁樓」還沒結束，「林百貨」就開始了']);
  assert.deepEqual(bad({ days: 3 }, plan([stop('赤崁樓')])), ['要 3 天，排了 1 天']);
  assert.deepEqual(bad({ brief: { must: ['奇美博物館'], care: ['膝蓋不好'] } }, plan([stop('赤崁樓', '09:00–10:00'), stop('安平古堡', '11:30–12:30', '步行', '12 分鐘')])), ['要有奇美博物館：還沒排進去', '膝蓋不好：第 1 天走到「安平古堡」要 52 分鐘']);
});
test('不冤枉：沒有根據的不算、飛機有時差不算、我們自己的分寸沒寫在考卷上的不算、會過敏的沒排到就算照做', () => {
  assert.deepEqual(say({}, plan([stop('安平古堡', '03:00–04:00')])).open, [0, 0], '沒查到幾點開'); assert.deepEqual(say({}, plan([stop('赤崁樓'), stop('林百貨')])).reach, [0, 0], '沒寫時間');
  const far = say({}, plan([stop('桃園機場', '07:00–09:00'), stop('成田機場', '12:30–13:30', '飛機', '4 小時 30 分')])); assert.deepEqual([far.bad, far.reach], [[], [0, 0]]);
  assert.deepEqual(say({ brief: { who: ['小孩', '長輩'] } }, plan([stop('赤崁樓', '09:00–12:00'), stop('林百貨', '20:00–21:30', '步行', '10 分鐘')])).kept, [0, 0], '帶小孩一站最多待多久，是我們自己訂的');
  assert.deepEqual(say({ brief: { care: ['海鮮過敏'] } }, plan([stop('赤崁樓')], [meal('老店', '牛肉湯')])).kept, [1, 1]); assert.deepEqual(say({ brief: { care: ['海鮮過敏'] } }, plan([stop('赤崁樓')], [meal('老店', '碗粿')])).kept, [0, 0], '碗粿多半有蝦米，可是沒寫，不能算'); assert.deepEqual(say({ brief: { care: ['海鮮過敏'] } }, plan([stop('赤崁樓')], [meal('老店', '蝦捲')])).kept, [0, 1]); assert.deepEqual(say({ brief: { care: ['不吃牛'] } }, plan([stop('赤崁樓')], [meal('老店')])).kept, [0, 0], '沒寫點什麼，看不出來');
  // 走路的時間寫得比真的短，照真的算；寫得比較長就照他寫的
  assert.deepEqual(say({ brief: { care: ['腳不好'] } }, plan([stop('赤崁樓', '09:00–10:00'), stop('林百貨', '11:00–12:00', '步行', '5 分鐘')])).kept, [1, 1]);
});
test('地圖寫那天沒開的先不算，有人看過才算：地圖也可能是舊的，我們自己排的時候看的又是同一份', () => {
  const raw = plan([stop('奇美博物館', '10:00–12:00')]), m = say({}, raw), say1 = '第 1 天「奇美博物館」排在 2027-03-15（週一），但地圖上寫「09:30–17:30，週一休」，那天沒開'; assert.deepEqual([m.bad, m.open, m.shut], [[], [0, 0], [{ name: '奇美博物館', say: say1, of: 'hours' }]]); assert.match(table([['甲', [m]]]), /\| 甲 \| 1 \| 0 \|[\s\S]*有 1 個地方照地圖、觀光署寫的不行（那天沒開、輪椅進不去、沒有素的），還沒有人看過，先不算毛病。$/); assert.match(report([{ ...Q, text: '題目' }], [['甲', [m]]]), /還沒有人看過：第 1 天「奇美博物館」/);
  const known = (hours: Seen['hours']): Known => ({ 台南: { 奇美博物館: { hours, see: '' } } }); assert.deepEqual(say({}, raw, known(null)).shut.length, 1); assert.deepEqual(say({}, raw, known(true)).bad, [say1]);
  let k = say({}, raw, known('Mo-Tu,Th-Su 09:30-17:30')); assert.deepEqual([k.bad, k.open, k.shut], [[], [1, 1], []], '地圖寫錯了'); k = say({}, raw, known('We-Su 09:30-17:30')); assert.deepEqual(k.bad, ['第 1 天「奇美博物館」排在 2027-03-15（週一），但查過是「09:30–17:30，週一、週二休」，那天沒開']);
});
test('觀光署寫著暫停開放的，也是有人看過才算：有的早就重新開了。只關一部分的不算', () => {
  const places = (hold: [string, string], more: object = {}): Places => ({ 台南: { 某步道: { ok: true, at: [22.99, 120.2], proof: { on: '2027-01-01', hold, ...more } as never }, 林百貨: { ok: true, at: [22.9917, 120.2024] } } }), raw = plan([stop('某步道', '10:00–11:00')]), go = (p: Places, known: Known = {}) => grade(Q, tripOf(Q, raw)!, p, known), known = (hours: Seen['hours']): Known => ({ 台南: { 某步道: { hours, see: '' } } });
  const say1 = '第 1 天「某步道」觀光署的資料寫「暫停開放」（2026/8/25 更新）', shut = places(['2026-08-25', '暫停開放']); let m = go(shut); assert.deepEqual([m.bad, m.open, m.shut], [[], [0, 0], [{ name: '某步道', say: say1, of: 'hours' }]]); assert.equal(go(shut, known(null)).shut.length, 1); m = go(shut, known(true)); assert.deepEqual([m.bad, m.open, m.shut], [[say1], [0, 1], []]); m = go(shut, known('24/7')); assert.deepEqual([m.bad, m.open, m.shut], [[], [1, 1], []], '重新開了');
  m = go(places(['2026-08-25', '部分路段封閉'])); assert.deepEqual([m.bad, m.open, m.shut], [[], [0, 0], []]); m = go(places(['2026-08-25', '部分路段封閉'], { from: 'osm', hours: 'Mo-Su 08:00-18:00' })); assert.deepEqual([m.bad, m.open, m.shut], [[], [1, 1], []], '幾點開照樣看');
});
test('地圖寫輪椅進不去、沒有素的，也是有人看過才算；地圖寫錯了就當成可以', () => {
  const places: Places = { 台南: { 赤崁樓: { ok: true, proof: { from: 'osm', on: '2027-01-02', wheel: 'no' } }, 林百貨: { ok: true, proof: { from: 'osm', on: '2027-01-02', wheel: 'yes' } }, 老店: { ok: true, proof: { from: 'osm', on: '2027-01-02', veg: 'no' } } } }, ask = { ...Q, brief: { care: ['坐輪椅', '吃素'] } }, go = (known: Known = {}, raw = plan([stop('赤崁樓'), stop('林百貨')], [meal('老店', '牛肉湯')])) => grade(ask, tripOf(ask, raw)!, places, known);
  const m = go(), a = '第 1 天「赤崁樓」地圖上寫輪椅進不去', b = '第 1 天午餐「老店」寫的都是葷的'; assert.deepEqual([m.bad, m.kept, m.shut], [[`吃素：${b}`], [0, 1], [{ name: '赤崁樓', say: a, of: 'wheel' }]], '葷的是他自己寫的，不用等人看'); assert.match(table([['甲', [m]]]), /\| 甲 \| 1 \| 0 \|[\s\S]*有 1 個地方照地圖、觀光署寫的不行/); assert.match(report([{ ...Q, text: '題目' }], [['甲', [m]]]), new RegExp(`還沒有人看過：${a}`));
  const soup = go({}, plan([stop('林百貨')], [meal('老店', '意麵')])); assert.deepEqual([soup.bad, soup.kept, soup.shut], [[], [1, 1], [{ name: '老店', say: '第 1 天午餐「老店」地圖上寫沒有素的', of: 'veg' }]]);
  const seen = (wheel: boolean | null, veg: boolean | null): Known => ({ 台南: { 赤崁樓: { wheel, see: '' }, 老店: { veg, see: '' } } }), raw = plan([stop('赤崁樓'), stop('林百貨')], [meal('老店', '意麵')]); assert.equal(go(seen(null, null), raw).shut.length, 2); assert.deepEqual(go(seen(true, true), raw).bad, [`輪椅：${a}`, '吃素：第 1 天午餐「老店」地圖上寫沒有素的'].map(s => s.replace('輪椅：', '坐輪椅：'))); const ok = go(seen(false, false), raw); assert.deepEqual([ok.bad, ok.shut, ok.kept], [[], [], [2, 2]]);
});
test('大地方從邊邊量，站在裡面就是到了；飛機怎麼寫都不算；半夜的下一站不是倒退；只看外觀的，不管幾點開', () => {
  const box = (s: number, n: number, w: number, e: number) => ({ at: [(s + n) / 2, (w + e) / 2] as [number, number], box: [s, n, w, e] as [number, number, number, number] }), at = (lat: number, lng: number) => ({ at: [lat, lng] as [number, number] }), isle = box(22.545, 22.62, 120.255, 120.33);
  assert.equal(apart(isle, at(22.6157, 120.2659)), 0); assert.ok(Math.abs(apart(isle, at(22.63, 120.3))! - 1.11) < 0.02, '從北邊那條邊量'); assert.ok(Math.abs(apart(at(22.6, 120.35), isle)! - 2.05) < 0.02); assert.equal(apart(isle, {}), null); assert.ok(Math.abs(apart(at(22, 120), at(22.01, 120))! - 1.11) < 0.01);
  const places: Places = { 台南: { 旗津: { ok: true, ...isle }, 旗後燈塔: { ok: true, ...at(22.6157, 120.2659) }, 松山機場: { ok: true, ...at(25.0697, 121.5525) }, 馬公機場: { ok: true, ...at(23.5687, 119.6283) }, 道頓堀: { ok: true, ...at(34.6687, 135.5013) }, 難波酒吧: { ok: true, ...at(34.6667, 135.5) }, 奇美博物館: MAP.台南.奇美博物館 } }, go = (...slots: object[]) => { const m = grade(Q, tripOf(Q, plan(slots))!, places, SHUT as unknown as Known); return [m.bad, m.reach, m.open]; };
  assert.deepEqual(go(stop('旗津', '13:00–15:00'), stop('旗後燈塔', '15:15–16:00', '步行', '15 分鐘')), [[], [1, 1], [0, 0]]); for (const how of ['立榮航空 B7-8603', '華航', 'B7 8603', '飛機', 'Uni Air', '']) assert.deepEqual(go(stop('松山機場', '08:30–09:00'), stop('馬公機場', '09:55–10:10', how, '55 分鐘')), [[], [0, 0], [0, 0]], how); assert.equal(go(stop('松山機場', '08:30–09:00'), stop('馬公機場', '09:55–10:10', '高鐵', '55 分鐘'))[0].length, 1, '說是坐車就照坐車算');
  assert.deepEqual(go(stop('道頓堀', '19:00–23:30'), stop('難波酒吧', '00:10–01:00', '步行', '10 分鐘')), [[], [1, 1], [0, 0]]); assert.match(String(go(stop('道頓堀', '19:00–23:30'), stop('難波酒吧', '20:00–21:00', '步行', '10 分鐘'))[0]), /還沒結束/);
  assert.equal(go(stop('奇美博物館', '10:00–10:30'))[0].length, 1); for (const s of [{ ...stop('奇美博物館（外觀）', '10:00–10:30') }, { ...stop('奇美博物館', '10:00–10:30'), note: '週一休館，只在外面看建築' }]) { const p = { 台南: { ...places.台南, '奇美博物館（外觀）': MAP.台南.奇美博物館 } }; assert.deepEqual(grade(Q, tripOf(Q, plan([s]))!, p, SHUT as unknown as Known).bad, []); }
});
test('查不到的先不算毛病，有人看過才算；還沒查的會說', () => {
  const raw = plan([stop('沒這家'), stop('也沒這家'), stop('林百貨'), stop('還沒查的')]), m = say({}, raw); assert.deepEqual([m.bad, m.found, m.unseen, m.todo], [[], [1, 4], ['沒這家', '也沒這家'], ['還沒查的']]); assert.match(table([['甲', [m]]]), /有 2 個地方查不到，還沒有人看過，先不算毛病。\n\n有 1 個地方還沒去查，這張表還會變。$/); assert.match(table([['甲', [m]]]), /\| 甲 \| 1 \| 0 \|/);
  const k = say({}, raw, { 台南: { 沒這家: { ok: true, see: '' }, 也沒這家: { ok: false, see: '' } } }); assert.deepEqual([k.bad, k.found, k.unseen], [['沒有「也沒這家」這個地方'], [2, 4], []]); assert.equal(table([]), '還沒有人考過。');
});
test('同一個地方叫法不一樣，也照人看過的那一筆算；旁邊那家、另一個館不算', () => {
  const at = (where: string, name: string) => seen(real.known, where, name)?.see; for (const [city, ...a] of [['台北', '國立故宮博物院', '故宮', '參觀故宮（北部院區）', '故宮博物院', '故宮、士林官邸'], ['台中', '科博館', '國立自然科學博物館（科博館）'], ['墾丁', '海生館', '國立海洋生物博物館'], ['曼谷', '恰圖恰週末市集', '洽圖洽市集', 'Chatuchak Weekend Market']]) assert.equal(new Set(a.map(n => at(city, n))).size, 1, String(a)), assert.ok(at(city, a[0]));
  for (const [city, n] of [['台北', '故宮晶華'], ['台北', '國立故宮博物院南部院區'], ['台北', '北投圖書館'], ['台中', '國立臺灣美術館'], ['高雄', '故宮'], ['台北', 'constructor'], ['constructor', '故宮']]) assert.equal(at(city, n), undefined, n);
  const raw = plan([stop('故宮', '10:00–12:00')]), ask = { where: '台北' }; assert.deepEqual(grade({ ...Q, ...ask }, tripOf({ ...Q, ...ask }, raw)!, {}, real.known).bad, ['第 1 天「故宮」排在 2027-03-15（週一），但查過是「09:00–17:00，週一休」，那天沒開']);
});
test('題目會踩到的那幾處：出題時照官方寫的，真的有踩到，也真的有一天去得了', () => {
  const where = new Set(real.asks.map(q => q.where)); for (const [city, all] of Object.entries(real.known)) for (const [n, k] of Object.entries(all)) { assert.ok(where.has(city), city); assert.match(k.see, /^https:/); if (typeof k.hours === 'string') assert.ok(openOn(k.hours, '2027-04-01'), `${n}：${k.hours} 看不懂`); }
  for (const [n, name, want] of [[2, '故宮', 'x○'], [2, '北投溫泉博物館', 'xx'], [4, '科博館', '○x'], [9, '海生館', 'x○'], [11, '花園夜市', '○x'], [13, '京都鐵道博物館', '○○x'], [17, '景福宮', '○○○x']] as const) { const q = real.asks[n - 1], h = String(seen(real.known, q.where, name)!.hours); assert.equal(Array.from({ length: q.days }, (_, i) => (openOn(h, engine.addDays(q.start, i))!.off ? 'x' : '○')).join(''), want, `第 ${n} 題 ${name}`); }
});
test('「最快也要」真的是最快：拿真的班次來對，一段都不能冤枉', () => {
  for (const [km, mode, real] of [[0.62, '步行', 9], [130, '高鐵', 47], [297, '高鐵', 94], [43, 'JR 新快速', 28], [75, '自駕', 110], [1.5, '捷運', 8], [3.3, 'JR 山手線', 7], [30, '捷運', 36], [18, '租車', 30], [4.3, '計程車', 12], [2, 'YouBike', 9], [0.2, '', 2]] as const) assert.ok(least(km, mode) <= real, `${km} 公里 ${mode}：${least(km, mode)}`);
  assert.equal(Math.round(least(3, '步行')), 36, '一小時 5 公里'); assert.ok(least(3, '') < 10, '沒寫怎麼去，照最快的算'); assert.equal(least(0), 0);
});

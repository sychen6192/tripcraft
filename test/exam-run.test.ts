import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import type { Exam } from '../server/exam.ts';
import type { Ask, Places } from '../server/grade.ts';
import { mockLLM, type Mock } from './mock-llm.ts';
import { shopSite } from './shop-site.ts';

// 考題從頭跑到尾：問模型、查地方、數出來。模型、地圖、店家清單都是假的
const ASKS: Ask[] = [{ n: 1, text: '3/15（一）兩個人去台南玩一天。', where: '台南', start: '2027-03-15', days: 1, brief: { people: 2, must: ['奇美博物館'] }, why: '週一' }, { n: 2, text: '3/20（六）兩個人去花蓮玩一天。', where: '花蓮', start: '2027-03-20', days: 1, brief: { people: 2 }, why: '' }];
/** 位置、營業時間。七星潭這種要在那個城市附近找才有，「花蓮 七星潭」找不到 */
const MAP: Record<string, { at: [number, number]; hours?: string; near?: true }> = { 台南: { at: [22.9975, 120.2025] }, 花蓮: { at: [23.98, 121.6] }, 赤崁樓: { at: [22.9975, 120.2025], hours: 'Mo-Su 08:30-21:00' }, 奇美博物館: { at: [22.9346, 120.226], hours: 'Tu-Su 09:30-17:30' }, 七星潭: { at: [24.0258, 121.6323], near: true }, 芳珍蔬食: { at: [22.998, 120.205] } };
let llm: Mock, site: Awaited<ReturnType<typeof shopSite>>, dir = '', asked: string[] = [], down = false, exam: typeof import('../server/exam.ts'); const real = globalThis.fetch, file = (f: string) => readFileSync(join(dir, f), 'utf8'), said: string[] = [];
test.before(async () => {
  llm = await mockLLM(); site = await shopSite(); dir = mkdtempSync(join(tmpdir(), 'exam-')); Object.assign(process.env, { LLM_BASE_URL: llm.url, LLM_MODELS: 'mock', AGENT_MODE: 'text', LLM_POLISH: 'off', OSRM_URL: 'off', WEATHER_URL: 'off', NOMINATIM_URL: 'http://map.test', SHOPS_URL: site.url, DATA_DIR: join(dir, 'data') }); for (const k of ['log', 'error', 'warn'] as const) mock.method(console, k, (...a: unknown[]) => void said.push(a.join(' ')));
  mock.method(globalThis, 'fetch', async (u: string | URL | Request, init?: RequestInit) => { const url = new URL(u instanceof Request ? u.url : u); if (url.hostname === '127.0.0.1') return real(u, init); if (down) throw new Error('fetch failed'); const q = url.searchParams.get('q')!, box = url.searchParams.get('viewbox')?.split(',').map(Number); asked.push(q);
    const hit = Object.entries(MAP).filter(([k, m]) => (q.includes('蔬食') ? k === '芳珍蔬食' : q.endsWith(k) && (!m.near || box)) && (!box || (m.at[1] > box[0] && m.at[1] < box[2] && m.at[0] < box[1] && m.at[0] > box[3]))); return Response.json(hit.map(([name, m], i) => ({ name, display_name: name, lat: String(m.at[0]), lon: String(m.at[1]), type: 'attraction', category: 'tourism', osm_type: 'way', osm_id: i + 1, extratags: m.hours ? { opening_hours: m.hours } : {} }))); });
  exam = await import('../server/exam.ts'); mkdirSync(join(dir, 'answers')); writeFileSync(join(dir, 'asks.json'), JSON.stringify(ASKS)); writeFileSync(join(dir, 'README.md'), '# 考題\n\n<!-- 結果 -->\n舊的\n<!-- 結果完 -->\n\n後面的字\n');
});
test.beforeEach(() => { asked = []; said.length = 0; down = false; });
test.after(async () => { await (await import('../server/shops.ts')).closeShops(); await llm.close(); site.close(); rmSync(dir, { recursive: true, force: true }); });

test('直接拿考卷去問：問過的不再問，模型斷線就停在那一題、不留下半份', async () => {
  const day = (...names: string[]) => `好的！\n\`\`\`json\n{"n": N, "days": [{"slots": [${names.map((n, i) => `{"name": "${n}", "time": "${10 + i * 2}:00–${11 + i * 2}:00"}`).join(', ')}], "dining": [{"meal": "午餐", "place": "赤崁蔬食", "dishes": ["素麵"]}]}]}\n\`\`\``;
  llm.script.push({ text: day('赤崁樓', '奇美博物館').replace('N', '1') }, { status: 400, text: '額度用完了' }); assert.equal(await exam.main(dir, ['ask', '甲']), 1); assert.match(said.join('\n'), /沒問成：.*額度用完了[\s\S]*會從這一題接著問/); assert.equal(file('answers/甲.txt').match(/^第 \d+ 題，\d{4}-\d\d-\d\d 問的，mock，\d+ 秒$/gm)!.length, 1);
  const body = JSON.stringify(llm.seen.at(-2).messages); assert.match(body, /兩個人去台南玩一天。其他你決定/); assert.match(body, /那天那個時間有沒有開/); assert.doesNotMatch(file('answers/甲.txt'), /127\.0\.0\.1/, '不留下端點的網址');
  const had = llm.seen.length; llm.script.push({ text: day('七星潭').replace('N', '2') }); assert.equal(await exam.main(dir, ['ask', '甲']), 0); assert.equal(llm.seen.length, had + 1, '只問沒答過的'); assert.equal(await exam.main(dir, ['ask', '甲', '1']), 0); assert.equal(llm.seen.length, had + 1); assert.match(said.join('\n'), /這幾題都問過了/);
  assert.equal(await exam.main(dir, ['ask']), 1); assert.equal(await exam.main(dir, ['ask', '../外面']), 1, '檔名不能跑到別的資料夾');
});
test('走我們整套流程：只拿到那句話，條件先聽好；排出來的整份存下來', async () => {
  llm.script.push({ text: '<trip-ops>\n{"set":"title","value":"台南一日"}\n{"set":"day","n":1,"value":{"theme":"老城","slots":[{"period":"morning","name":"赤崁樓","time":"10:00–11:00","lat":22.9975,"lng":120.2025,"review":"早上人少","openingHours":"08:30–21:00","closedDays":"無休"}]}}\n</trip-ops>\n排好了。' }); assert.equal(await exam.main(dir, ['ask', 'tripcraft', '1']), 0, said.join('\n'));
  const first = llm.seen.at(-1)!.messages, body = JSON.stringify(first); assert.ok(llm.seen.length); assert.match(body, /兩個人去台南玩一天。其他你決定/); assert.doesNotMatch(body, /這份會由程式來數/, '考卷上的規則不給我們自己看'); const x = exam.open(dir); assert.deepEqual(x.answers.map(([w, a]) => [w, a.size]), [['tripcraft', 1], ['甲', 2]], '我們的排第一列'); assert.equal(x.answers[0][1].get(1)!.days[0].slots[0].name, '赤崁樓'); assert.doesNotMatch(file('answers/tripcraft.txt'), /"brief"/, '條件不用存進去');
});
test('一題只問一次：讀不懂、沒排完的就是它的答案，我們自己也一樣；沒排完又是連線斷掉的，才再問', async () => {
  const at = mkdtempSync(join(tmpdir(), 'exam-once-')), out = (w: string) => readFileSync(join(at, 'answers', w + '.txt'), 'utf8'), ask = async (w: string, ...script: typeof llm.script) => { llm.script = script; const n = llm.seen.length; return [await exam.main(at, ['ask', w]), llm.seen.length > n]; }; mkdirSync(join(at, 'answers')); writeFileSync(join(at, 'asks.json'), JSON.stringify([{ ...ASKS[0], days: 2, text: '3/15（一）兩個人去台南玩兩天一夜。' }]));
  const ours = (...n: number[]) => `排好了。\n<trip-ops>\n{"set":"dayCount","value":2}\n${n.map(i => `{"set":"day","n":${i},"value":{"slots":[{"period":"morning","name":"赤崁樓","time":"10:00–11:00"}]}}`).join('\n')}\n</trip-ops>`, days = () => exam.open(at).answers.find(([w]) => w === 'tripcraft')?.[1].get(1)?.days.length;
  try {
    assert.deepEqual(await ask('甲', { text: '抱歉，我需要更多資訊。' }), [0, true]); assert.match(said.join('\n'), /回答看不懂，記成沒交/); assert.match(out('甲'), /抱歉，我需要更多資訊。/); assert.deepEqual(await ask('甲', { text: '{"n": 1, "days": [{"slots": [{"name": "赤崁樓"}]}]}' }), [0, false], '第二次就不算了');
    assert.deepEqual(await ask('tripcraft', { text: ours(1) }), [0, true]); assert.equal(days(), 1); assert.match(said.join('\n'), /AI 只寫到第 1 天/); assert.deepEqual(await ask('tripcraft', { text: ours(1, 2) }), [0, false]); assert.equal(days(), 1);
    rmSync(join(at, 'answers', 'tripcraft.txt')); assert.deepEqual(await ask('tripcraft', { text: ours(1), drop: true }), [1, true]); assert.match(said.join('\n'), /沒問成/); assert.equal(days(), undefined); assert.deepEqual(await ask('tripcraft', { status: 500, text: '忙' }, { status: 500, text: '忙' }, { status: 500, text: '忙' }), [1, true]); assert.deepEqual(await ask('tripcraft', { text: ours(1, 2) }), [0, true]); assert.equal(days(), 2);
  } finally { llm.script = []; rmSync(at, { recursive: true, force: true }); }
});
test('查地方：地圖斷線的不能記成查不到，查過的不再查，查不到的列給人看；編的店不會因為隔壁那家名字像就算有', async () => {
  down = true; assert.equal(await exam.main(dir, ['look']), 1); assert.match(said.join('\n'), /沒查成，晚點再跑一次/); let p: Places = JSON.parse(file('places.json')); assert.ok(!Object.values(p).some(c => Object.values(c).some(x => !x.ok)), '沒回應不等於沒有');
  down = false; await new Promise(r => setTimeout(r, 50)); assert.equal(await exam.main(dir, ['look']), 0); p = JSON.parse(file('places.json')); assert.deepEqual([p.台南.赤崁樓.at, p.台南.赤崁樓.proof?.hours], [[22.9975, 120.2025], 'Mo-Su 08:30-21:00']); assert.equal(p.台南.奇美博物館.proof?.hours, 'Tu-Su 09:30-17:30'); assert.deepEqual(p.花蓮.七星潭.at, [24.0258, 121.6323], '「花蓮 七星潭」找不到，到花蓮附近找'); assert.deepEqual(p.台南.赤崁蔬食, { ok: false }, '地圖回「芳珍蔬食」，不是它');
  const known = JSON.parse(file('known.json')); assert.deepEqual(known.台南.赤崁蔬食, { ok: null, see: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('台南 赤崁蔬食') }); assert.match(said.join('\n'), /查不到，可能是小店沒登記/); assert.deepEqual(known.台南.奇美博物館.hours, null, '地圖寫週一休，先請人看過'); assert.match(said.join('\n'), /地圖也可能是舊的[\s\S]*台南 「奇美博物館」排在 2027-03-15（週一）.*https:\/\/www\.google\.com\/maps/); asked = []; assert.equal(await exam.main(dir, ['look']), 0); assert.deepEqual(asked, [], '查過的不再查');
});
test('有人寫下地圖上登記的名字，就拿它再查一次', async () => {
  const known = JSON.parse(file('known.json')); known.台南.赤崁蔬食 = { as: '芳珍蔬食', see: '' }; known.花蓮.赤崁蔬食.as = '沒有這家'; writeFileSync(join(dir, 'known.json'), JSON.stringify(known)); asked = []; assert.equal(await exam.main(dir, ['look']), 0); const p: Places = JSON.parse(file('places.json')); assert.deepEqual(p.台南.赤崁蔬食, { ok: true, at: [22.998, 120.205], proof: { from: 'osm', on: p.台南.赤崁蔬食.proof!.on, ref: 'way/1' }, as: '芳珍蔬食' }); assert.deepEqual(p.花蓮.赤崁蔬食, { ok: false, as: '沒有這家' }); assert.ok(asked.length); asked = []; await exam.main(dir, ['look']); assert.deepEqual(asked, []);
});
test('數出來：只換 README 中間那張表；人看過的改了，再數一次就跟著變', async () => {
  const before = JSON.parse(file('known.json')); before.台南.奇美博物館.hours = true; before.台南.赤崁蔬食 = { ok: null, see: '' }; writeFileSync(join(dir, 'known.json'), JSON.stringify(before)); const places = JSON.parse(file('places.json')); places.台南.赤崁蔬食 = { ok: false }; writeFileSync(join(dir, 'places.json'), JSON.stringify(places)); assert.equal(await exam.main(dir, []), 0); const a = file('README.md'); assert.match(a, /^# 考題\n\n<!-- 結果 -->\n\| 誰排的/); assert.match(a, /<!-- 結果完 -->\n\n後面的字\n$/); assert.doesNotMatch(a, /舊的/); assert.match(file('results.md'), /第 1 天「奇美博物館」排在 2027-03-15（週一），但地圖上寫「09:30–17:30，週一休」，那天沒開/); assert.match(file('results.md'), /還沒有人看過：查不到赤崁蔬食/); assert.match(file('paper.md'), /## 2\. 花蓮，1 天/);
  const known = JSON.parse(file('known.json')); known.台南.赤崁蔬食.ok = false; known.花蓮.赤崁蔬食.ok = true; writeFileSync(join(dir, 'known.json'), JSON.stringify(known)); await exam.main(dir, []); assert.match(file('results.md'), /沒有「赤崁蔬食」這個地方/); assert.doesNotMatch(file('README.md'), /還沒有人看過/); const x: Exam = exam.open(dir); assert.equal(exam.mark(x).find(([w]) => w === '甲')![1][1].found.join(), '2,2');
});

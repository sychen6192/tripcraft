import { serve } from '@hono/node-server';
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { applyOp } from '../shared/trip.ts';
import { mockLLM, sample, tainanScript, type Mock, type Step } from './mock-llm.ts';

// config 在 import 時就讀環境變數，所以先開假端點再載入伺服器
let llm: Mock, app: { fetch(r: Request): Response | Promise<Response> }, runAgent: typeof import('../server/agent.ts').runAgent, getModel: typeof import('../server/model.ts').getModel;
before(async () => {
  llm = await mockLLM(); process.env.LLM_BASE_URL = llm.url; process.env.LLM_MODELS = 'mock-qwen,no-tools,leaky'; process.env.OSRM_URL = process.env.NOMINATIM_URL = 'off'; process.env.LLM_EXTRA_BODY = '{"chat_template_kwargs":{"enable_thinking":false}}';
  app = await (await import('../server/app.ts')).createApp({ dir: ':memory:', db: (await import('../server/db.ts')).openDB(':memory:') }); ({ runAgent } = await import('../server/agent.ts')); ({ getModel } = await import('../server/model.ts'));
});
after(() => llm.close());

const user = (text: string) => ({ id: 'u' + text.length, role: 'user' as const, parts: [{ type: 'text' as const, text }] });
const post = (body: object, type = 'application/json') => new Request('http://x/api/chat', { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) });
async function chat(body: object, script: Step[]) {
  llm.script = script; llm.seen.length = 0;
  const r = await app.fetch(post(body));
  const chunks = (await r.text()).split('\n\n').filter(l => l.startsWith('data: {')).map(l => JSON.parse(l.slice(6)));
  return { status: r.status, chunks, ops: chunks.filter(c => c.type === 'data-op').map(c => c.data), text: chunks.filter(c => c.type === 'text-delta').map(c => c.delta).join(''), did: chunks.find(c => c.type === 'data-did')?.data, error: chunks.find(c => c.type === 'error')?.errorText };
}
const withoutDate = (d: any) => { const { date, ...x } = structuredClone(d); return x; };
/** 畫面收到這些 op 之後，行程長怎樣 */
const applied = (trip: any, ops: any[]) => ops.reduce((t, o) => applyOp(t, o)?.trip ?? t, trip);
const setDay = (n: unknown, day: unknown): Step => ({ calls: [{ name: 'set_day', args: { n, day } }] });

test('從零排行程：工具一步步寫，每一步都送出 op', async () => {
  const r = await chat({ messages: [user('台南三天兩夜，想吃小吃')], trip: null }, tainanScript());
  assert.equal(r.error, undefined);
  assert.deepEqual(r.ops.filter(o => o.set === 'day').map(o => o.n), [1, 2, 3]);
  assert.equal(r.did, '完整行程（3 天、9 站）');
  assert.deepEqual(r.ops.at(-1), { chips: ['第二天鬆一點', '加一間咖啡廳'] });
  assert.match(r.text, /高鐵早鳥/); assert.doesNotMatch(r.text, /使用者要台南/, '思考過程不能漏進對話');
  assert.equal(llm.seen[0].chat_template_kwargs.enable_thinking, false, 'LLM_EXTRA_BODY 要帶出去');
  assert.match(llm.seen[0].messages[0].content, /trip\.json 資料契約/); assert.doesNotMatch(llm.seen[0].messages[0].content, /頁面會有哪些區塊\n|photos\.js 找/, '用不到的章節不送');
});
test('衝突會回報給模型，模型在同一輪修掉', async () => {
  const t = sample(), good = withoutDate(t.days[1]), bad = structuredClone(good); bad.slots[0].closedDays = '週六休';
  const r = await chat({ messages: [user('改第二天')], trip: t }, [setDay(2, bad), setDay(2, good), { text: '改好了。' }]);
  const tool = llm.seen[1].messages.at(-1); assert.equal(tool.role, 'tool'); assert.match(tool.content, /ERROR.*公休/);
  assert.equal(r.did, '第 2 天'); assert.equal(llm.seen.length, 3);
});
test('檢核提醒：同一句只講一次，還沒輪到的區塊先不催', async () => {
  const d = withoutDate(sample().days[0]); delete d.slots[0].closedDays;
  await chat({ messages: [user('台南兩天')], trip: null }, [{ calls: [{ name: 'set_trip', args: { title: '台南 2 天', startDate: '2027-03-12', dayCount: 2 } }] }, setDay(1, d), setDay(2, withoutDate(sample().days[1])), { calls: [{ name: 'set_section', args: { section: 'tips', value: ['早點出門'] } }] }, { text: '好了。' }]);
  const said = (i: number) => llm.seen[i].messages.at(-1).content as string;
  assert.match(said(2), /沒寫哪天公休：赤崁樓/); assert.doesNotMatch(said(2), /沒寫 preTrip|標題寫/); assert.doesNotMatch(said(3), /公休：赤崁樓/); assert.match(said(4), /沒寫 preTrip/);
});
test('模型沒修就再追一次，只追一次；中途出錯就不追', async () => {
  const t = sample(), bad = withoutDate(t.days[1]); bad.slots[0].closedDays = '週六休';
  await chat({ messages: [user('改第二天')], trip: t }, [setDay(2, bad), { text: '好了。' }, { text: '修不了。' }]);
  assert.equal(llm.seen.length, 3); assert.match(llm.seen[2].messages.at(-1).content, /自動檢核/);
  await chat({ messages: [user('改第二天')], trip: t }, [{ calls: [{ name: 'set_day', args: {}, raw: '{"n":2,' }] }, setDay(2, bad), { text: '好了。' }, { text: '修不了。' }]);
  assert.equal(llm.seen.length, 4, '參數寫壞過、但有補救回來，衝突還是要追');
  const r = await chat({ messages: [user('改第二天')], trip: t }, [setDay(2, bad), ...Array(2).fill({ status: 400, text: 'maximum context length exceeded' })]);
  assert.equal(llm.seen.length, 3); assert.match(r.error, /32K/); assert.equal(r.did, '第 2 天', '前面改好的要留著');
});
test('排到一半停了、接著排：沒寫滿照樣會催，寫完說的是整趟；平常多排一天說的是新增', async () => {
  // 直接跑，不經過主機：這個檔送得很快，再多幾次就會碰到一分鐘的上限
  const s = sample(), half = { ...s, days: s.days.slice(0, 1) }, day = (n: number) => setDay(n, withoutDate(s.days[n - 1])), run = async (text: string, trip: unknown, script: Step[]) => { llm.script = script; llm.seen.length = 0; const got: any[] = []; for await (const c of runAgent({ model: getModel('mock-qwen'), messages: [user(text) as any], trip: trip as any, mode: 'tools' })) got.push(c); return { did: got.find(c => c.type === 'data-did')?.data, error: got.find(c => c.type === 'error')?.errorText }; };
  assert.deepEqual(await run('把剩下的 2 天寫完', half, [day(2), { text: '第二天好了。' }, day(3), { text: '都好了。' }]), { did: '完整行程（3 天、9 站）', error: undefined }); assert.match(llm.seen[2].messages.at(-1).content, /總共 3 天，但第 3 天還沒寫/);
  assert.deepEqual(await run('把剩下的 2 天寫完', half, [day(2), ...Array(12).fill({ text: '好了。' })]), { did: '排到第 2 天（總共 3 天）', error: '說好 3 天，AI 只寫到第 2 天。' });
  assert.equal((await run('多排一天', s, [setDay(4, withoutDate(s.days[0])), { text: '加好了。' }])).did, '新增第 4 天');
});
test('換成別的旅程：清空先扣著，寫出第一天才跟著一起送。寫不出來、寫到一半停掉，原本那份還在', async () => {
  const t = sample(), over = { calls: [{ name: 'set_trip', args: { startOver: true, title: '京都 1 天', destination: '京都', startDate: '2027-04-02', dayCount: 1 } }] }, d = withoutDate(t.days[0]);
  const r = await chat({ messages: [user('換成京都')], trip: t }, [over, { calls: [{ name: 'suggest_replies', args: { replies: ['再加一天'] } }] }, setDay(1, d), { text: '換好了。' }]);
  assert.deepEqual(r.ops.slice(0, 7).map(o => Object.keys(o)[0] + ':' + (o.set ?? '')), ['chips:', 'reset:', 'set:title', 'set:destination', 'set:startDate', 'set:dayCount', 'set:day'], '建議的下一句不用等'); const now = applied(t, r.ops); assert.deepEqual([now.title, now.days.length], ['京都 1 天', 1]); assert.equal(r.did, '完整行程（1 天、3 站）');
  // 小模型只清了、說好了，催過還是沒寫
  const no = await chat({ messages: [user('換成京都')], trip: t }, [over, ...Array(12).fill({ text: '換好了。' })]); assert.deepEqual(no.ops, []); assert.equal(no.did, undefined); assert.equal(no.error, 'AI 沒有寫出新的行程，原本的還在。再試一次。');
  for (const day of [null, d]) { // 文字格式也一樣
    const line = (o: object) => JSON.stringify(o) + '\n'; llm.script = [{ text: '換。\n<trip-ops>\n' + line({ reset: true }) + line({ set: 'title', value: '京都' }) + (day ? line({ set: 'day', n: 1, value: day }) : '') + '</trip-ops>' }, ...Array(6).fill({ text: '好了。' })];
    const got: any[] = []; for await (const c of runAgent({ model: getModel('mock-qwen'), messages: [user('換成京都') as any], trip: t, mode: 'text' })) if (c.type === 'data-op') got.push(c.data); assert.deepEqual(got.slice(0, 3).map(o => o.set ?? Object.keys(o)[0]), day ? ['reset', 'title', 'day'] : []);
  }
  // 還沒有行程的時候沒有東西要留，照樣馬上看得到
  const first = await chat({ messages: [user('京都一天')], trip: null }, [over, setDay(1, d), { text: '好了。' }]); assert.equal(Object.keys(first.ops[0])[0], 'reset'); assert.equal(first.did, '完整行程（1 天、3 站）');
});
test('換去別的城市：為原本那裡點名的不跟模型說，也不帶到新的行程；跟著清空一起送，兩邊算的才會一樣', async () => {
  const t = { ...sample(), brief: { people: 2, must: ['林百貨', '牛肉湯'], care: ['不吃牛'], fine: ['要有牛肉湯：還沒排進去'] } }, d = withoutDate(t.days[0]), line = (o: object) => JSON.stringify(o) + '\n', left = { people: 2, care: ['不吃牛'] };
  const over = { calls: [{ name: 'set_trip', args: { startOver: true, title: '京都 1 天', destination: '京都', startDate: '2027-04-02', dayCount: 1 } }] }, text = { text: '換。\n<trip-ops>\n' + line({ reset: true, brief: { people: 9 } }) + line({ set: 'title', value: '京都' }) + line({ set: 'day', n: 1, value: d }) + '</trip-ops>' };
  for (const [mode, script] of [['tools', [over, setDay(1, d), { text: '換好了。' }]], ['text', [text]]] as [string, Step[]][]) {
    const run = async (say: string) => { llm.script = [...script, ...Array(6).fill({ text: '好了。' })]; llm.seen.length = 0; const ops: any[] = []; for await (const c of runAgent({ model: getModel('mock-qwen'), messages: [user(say) as any], trip: structuredClone(t) as any, mode: mode as 'tools' })) if (c.type === 'data-op') ops.push(c.data); return { ops, trip: applied(t, ops), told: String(llm.seen[0].messages.findLast((m: any) => m.role === 'user').content) }; };
    const a = await run('改去京都一天'); assert.deepEqual(a.ops.find(o => 'reset' in o), { reset: true, brief: left }, mode); assert.deepEqual(a.trip.brief, left); assert.doesNotMatch(a.told, /他點名的|還沒照做|說這樣就好/); assert.match(a.told, /一定要注意：不吃牛/);
    const b = await run('整個重排成一天'); assert.deepEqual(b.ops.find(o => 'reset' in o), { reset: true }, mode); assert.deepEqual(b.trip.brief, t.brief); assert.match(b.told, /他點名的，都要排進去：林百貨、牛肉湯/);
  }
});
test('設完天數就收工：會要它把缺的天數補完，而且記得原本的要求', async () => {
  const [d1, d2] = sample().days.map(withoutDate), start = { name: 'set_trip', args: { title: '台南', startDate: '2026-11-06', dayCount: 2 } };
  const r = await chat({ messages: [user('台南兩天，想吃小吃')], trip: null }, [{ calls: [start] }, { text: '台南兩天排好：第一天古蹟。' }, setDay(1, d1), { text: '寫了第一天。' }, setDay(2, d2), { text: '補完了。' }, { text: '其他先不寫。' }]);
  assert.equal(r.did, '完整行程（2 天、6 站）'); assert.equal(llm.seen.length, 7); assert.match(llm.seen[6].messages.at(-1).content, /還沒寫 preTrip/);
  const m = llm.seen[2].messages; assert.match(m.at(-1).content, /第 1 天到第 2 天還沒寫/); assert.match(m.at(-3).content, /想吃小吃/); assert.equal(m.at(-2).role, 'assistant', '角色要交錯，有些模板不吃連續兩則 user');
  assert.match(llm.seen[1].messages.at(-1).content, /NEXT.*呼叫 set_day 寫第 1 天/, '工具回報要提醒接下來做什麼'); assert.match(llm.seen[3].messages.at(-1).content, /第 2 天還沒寫/);
});
test('行程只寫在對話裡、催了還是不用工具：剩下的改用文字格式請它寫，真的寫不出來就老實說', async () => {
  const days = sample().days.slice(0, 2).map(withoutDate), start = { calls: [{ name: 'set_trip', args: { title: '台南', startDate: '2027-03-12', dayCount: 2 } }] }, line = (o: object) => JSON.stringify(o) + '\n';
  const r = await chat({ messages: [user('台南兩天，想吃小吃')], trip: null }, [start, { text: '第 1 天赤崁樓，第 2 天安平。' }, { text: '已補齊。' }, { text: '寫進去了。\n<trip-ops>\n' + days.map((value: any, i: number) => line({ set: 'day', n: i + 1, value })).join('') + '</trip-ops>' }]);
  assert.equal(r.error, undefined); assert.equal(r.did, '完整行程（2 天、6 站）'); assert.ok(llm.seen[2].tools && !llm.seen[3].tools); assert.match(JSON.stringify(llm.seen[3].messages), /想吃小吃.*第 1 天赤崁樓/, '它剛才講的要帶著，照抄就好');
  const bad = await chat({ messages: [user('台南兩天')], trip: null }, [start, { text: '排好了。' }, { text: '真的排好了。' }, { text: '好了。' }, { text: '好了。' }, { text: '不該問到這裡' }]);
  assert.equal(llm.seen.length, 5, '沒有進展就停'); assert.equal(bad.did, undefined, '不能說「完整行程（0 天）」'); assert.match(bad.error, /沒有真的排進/);
  // 真模型給過的：一個工具都沒叫，只回一段介紹
  const ops = '<trip-ops>\n' + line({ set: 'title', value: '台南' }) + line({ set: 'startDate', value: '2027-03-12' }) + days.map((value: any, i: number) => line({ set: 'day', n: i + 1, value })).join('') + '</trip-ops>', intro = { text: '2天1夜台南行程，主打小吃與老城漫步。最急著要訂：奇美博物館預約。' };
  const w = await chat({ messages: [user('台南兩天一夜，想吃小吃，兩個人')], trip: null }, [intro, intro, { text: '寫好了。' + ops }]); assert.equal(w.error, undefined); assert.match(w.did, /2 天/); assert.match(llm.seen[1].messages.at(-1).content, /什麼都沒變/); assert.ok(!llm.seen[2].tools);
  const no = await chat({ messages: [user('台南兩天一夜')], trip: null }, [intro, intro, intro, intro]); assert.match(no.error, /沒有真的排進/); assert.equal(llm.seen.length, 4);
  // 反問、回答問題都不算
  for (const [q, a] of [['幫我排行程', '想去哪裡？玩幾天？'], ['台南兩天大概要花多少錢', '兩個人抓一萬二。'], ['你好', '你好，想去哪都可以說。']]) { const c = await chat({ messages: [user(q)], trip: null }, [{ text: a }]); assert.equal(llm.seen.length, 1, q); assert.equal(c.error, undefined, q); }
});
test('模型停不下來：有輸出上限，切掉之後接得回來；伺服器嫌上限太大就不帶', async () => {
  const [d1, d2] = sample().days.map(withoutDate), start = { name: 'set_trip', args: { title: '台南', startDate: '2026-11-06', dayCount: 2 } };
  const r = await chat({ messages: [user('台南兩天')], trip: null }, [{ calls: [start] }, { text: '赤崁樓、'.repeat(3000), finish: 'length' }, setDay(1, d1), setDay(2, d2), { text: '補完了。' }]);
  assert.equal(llm.seen[0].max_tokens, 16384); assert.match(r.did, /2 天/); assert.ok(llm.seen[2].messages.at(-2).content.length <= 2000, '跳針的那一大段不能再餵回去');
  // vLLM 和 Strata 實際會回的錯誤
  for (const [flat, text] of [[false, "'max_tokens' or 'max_completion_tokens' is too large: 16384. This model's maximum context length is 32768 tokens"], [true, 'prompt (20111 tokens) + max tokens (16384) exceeds the context (32768); requests are never truncated']] as const) {
    const w = await chat({ messages: [user('嗨')], trip: sample() }, [{ status: 400, flat, text }, { text: '嗨。' }]);
    assert.equal(w.error, undefined); assert.equal(w.text, '嗨。'); assert.equal(llm.seen.length, 2); assert.equal(llm.seen[1].max_tokens, undefined);
  }
});
test('只說沒做會提醒一次；單純問問題不會', async () => {
  const d = withoutDate(sample().days[1]);
  const r = await chat({ messages: [user('第二天鬆一點')], trip: sample() }, [{ text: '第二天調整好了，少一站。' }, setDay(2, d), { text: '這次真的改了。' }]); assert.equal(r.did, '第 2 天'); assert.match(llm.seen[1].messages.at(-1).content, /什麼都沒變/);
  const w = await chat({ messages: [user('台南兩天')], trip: null }, [{ text: '第一天去赤崁樓，第二天去安平。' }, { calls: [{ name: 'set_trip', args: { title: '台南', startDate: '2026-11-06' } }, { name: 'set_day', args: { n: 1, day: d } }] }, { text: '寫進去了。' }]); assert.match(w.did, /完整行程/);
  await chat({ messages: [user('第一天的赤崁樓要預約嗎')], trip: sample() }, [{ text: '不用。第一天的赤崁樓現場買票就好，第二天已經排了安平。' }]); assert.equal(llm.seen.length, 1);
});
test('思考內容只有結尾標籤：畫面上會清掉，第二次起完全不會出現', async () => {
  const { textOf } = await import('../shared/chat.ts'), go = () => chat({ messages: [user('嗨')], trip: sample(), model: 'leaky' }, [{ text: '好的，用户说嗨，我应该回答。\n</think>\n\n嗨，想改哪裡？' }]);
  const a = await go(); assert.equal(textOf({ id: 'a', role: 'assistant', parts: [{ type: 'text', text: a.text }] }), '嗨，想改哪裡？');
  const b = await go(); assert.equal(b.text.trim(), '嗨，想改哪裡？'); assert.ok(b.chunks.some(c => c.type === 'reasoning-delta'));
});
test('小模型的壞習慣：物件寫成字串、數字寫成字串、選填給 null、JSON 壞掉、finish_reason 亂給', async () => {
  const d = withoutDate(sample().days[0]); d.slots[0].lat = String(d.slots[0].lat); d.slots[0].closedDays = null; d.slots[0].needsBooking = 'false';
  const r = await chat({ messages: [user('x')], trip: { ...sample(), days: [] } }, [
    { calls: [{ name: 'set_trip', args: { title: '101', startDate: null } }], finish: 'stop' }, setDay('1', JSON.stringify(d)), { calls: [{ name: 'set_day', args: {}, raw: '{"n":2,"day":{"slots":[' }] }, { text: '<think>再想想</think>好。' }]);
  assert.equal(r.error, undefined); assert.deepEqual(r.ops[0], { set: 'title', value: '101' }, '標題是數字也要保持字串');
  const s = applied(null, r.ops).days[0].slots; assert.equal(s.length, 3); assert.equal(typeof s[0].lat, 'number'); assert.equal(s[0].needsBooking, false); assert.ok(!('closedDays' in s[0]));
  assert.equal(llm.seen.length, 4, '壞掉的呼叫要讓模型知道並繼續'); assert.equal(r.text, '好。');
});
test('真模型給過的壞參數：清單括號寫壞、日期不存在、整塊包成字串', async () => {
  const { loosen } = await import('../server/tools.ts');
  assert.deepEqual(loosen({ queries: '["南紡購物中心 台南",("西明夜市 台南",("成功路市場 台南","大東興牛肉湯 台南")' }), { queries: ['南紡購物中心 台南', '西明夜市 台南', '成功路市場 台南', '大東興牛肉湯 台南'] });
  assert.deepEqual(loosen({ queries: '赤崁樓 台南' }), { queries: ['赤崁樓 台南'] });
  assert.deepEqual((loosen({ value: '{"items":[{"label":"高鐵","amount":"NT$2,700"}],"total":"約 NT$5,000",}' }) as any).value.total, '約 NT$5,000');
  const set = (name: string, args: object): Step => ({ calls: [{ name, args }] });
  const r = await chat({ messages: [user('x')], trip: sample() }, [set('set_trip', { startDate: '2027-02-31' }), set('set_section', { section: 'budget', value: '大約一萬' }), set('set_section', { section: 'tips', value: '早點出門' }), { text: '好。' }]);
  assert.match(llm.seen[1].messages.at(-1).content, /不是真實存在的日期/); assert.match(llm.seen[2].messages.at(-1).content, /要是一個物件/, '不能默默丟掉還回報成功');
  assert.deepEqual(r.ops.map(o => o.set), ['tips']); assert.deepEqual(applied(sample(), r.ops).tips, ['早點出門']);
});
test('不支援 tool calling 就自動改走文字模式，之後直接走', async () => {
  const no = { status: 400, text: 'registry.ollama.ai/library/foo does not support tools' }, op = '好。\n<trip-ops>\n{"set":"title","value":"新標題"}\n</trip-ops>';
  const r = await chat({ messages: [user('改標題')], trip: sample(), model: 'no-tools' }, [{ ...no, flat: true }, { text: op }]);
  assert.equal(r.error, undefined); assert.equal(r.text, '好。'); assert.equal(r.did, '標題'); assert.ok(llm.seen[0].tools && !llm.seen[1].tools);
  await chat({ messages: [user('再改')], trip: sample(), model: 'no-tools' }, [{ text: op }]); assert.equal(llm.seen.length, 1, '第二次不用再撞一次牆');
  await chat({ messages: [user('嗨')], trip: null, model: 'mock-qwen' }, [{ text: '嗨。' }]); assert.ok(llm.seen[0].tools, '別的模型不受影響');
});
test('只顧著想、沒有回答：再問一次，還是沒有就講清楚', async () => {
  const think = { think: '使用者問要不要預約，我想想。' };
  for (const model of ['mock-qwen', 'no-tools']) {
    const a = await chat({ messages: [user('赤崁樓要預約嗎')], trip: sample(), model }, [think, { text: '不用。' }]); assert.equal(a.error, undefined, model); assert.match(a.text, /不用。/); assert.equal(llm.seen.length, 2);
    const b = await chat({ messages: [user('赤崁樓要預約嗎')], trip: sample(), model }, [think, think]); assert.match(b.error, /沒有回答/, model); assert.equal(llm.seen.length, 2);
  }
});
test('每天都寫完就收工：再提醒一次缺哪幾塊，補了就停；說用不到就不再催', async () => {
  const t = sample(), days = t.days.map(withoutDate), all = [{ calls: [{ name: 'set_trip', args: { title: t.title, startDate: t.startDate, dayCount: 3 } }] }, ...days.map((d: any, i: number) => setDay(i + 1, d))], sec = (...k: string[]): Step => ({ calls: k.map(section => ({ name: 'set_section', args: { section, value: t[section] } })) });
  const a = await chat({ messages: [user('台南三天')], trip: null }, [...all, sec('preTrip', 'transport'), { text: '排好了。' }, sec('budget', 'reminders', 'tips'), { text: '補完了。' }]);
  assert.equal(llm.seen.length, 8); assert.match(llm.seen[6].messages.at(-1).content, /還沒寫 budget、reminders、tips/, '每晚都有 stay，不用再催住宿'); assert.match(a.text, /補完了/);
  await chat({ messages: [user('台南三天')], trip: null }, [...all, sec('preTrip', 'transport', 'reminders', 'tips'), { text: '排好了。' }, { text: '預算你沒說，先不寫。' }, { text: '不該問到這裡' }]); assert.equal(llm.seen.length, 7);
});
test('工具呼叫一直寫壞，或推論伺服器解析失敗：不中斷，改用文字格式接著寫，查到的座標也帶過去', async () => {
  const [d1, d2] = sample().days.map(withoutDate), start = { calls: [{ name: 'set_trip', args: { title: '台南', startDate: '2027-03-12', dayCount: 2 } }] }, rest = { text: '接著寫完了。\n<trip-ops>\n' + JSON.stringify({ set: 'day', n: 2, value: d2 }) + '\n</trip-ops>' };
  const junk = { calls: [{ name: 'set_day', args: {}, raw: '{"n":2,"day":"第二天去安平"}' }] };
  const a = await chat({ messages: [user('台南兩天，想吃小吃')], trip: null }, [start, setDay(1, d1), junk, junk, junk, rest]);
  assert.equal(a.error, undefined); assert.equal(a.did, '完整行程（2 天、6 站）'); assert.equal(llm.seen.length, 6); assert.ok(!llm.seen[5].tools); assert.match(llm.seen[5].messages.at(-1).content, /工具呼叫格式壞掉了.*第 1 天.*第 2 天還沒寫/s); assert.match(llm.seen[3].messages.at(-1).content, /樣子像這樣/);
  const b = await chat({ messages: [user('台南兩天，想吃小吃')], trip: null }, [start, setDay(1, d1), { broken: 'XML syntax error on line 4: element <function> closed by </parameter>' }, rest]);
  assert.equal(b.error, undefined); assert.equal(b.did, '完整行程（2 天、6 站）'); assert.equal(llm.seen.length, 4);
  // 壞一個括號的，不用重寫就收得下來；放錯名字、攤在外面的也收
  const s = JSON.stringify(d1.slots), broken = `{"theme":"老城","slots":${s.slice(0, -1)},"dining":${JSON.stringify(d1.dining)}}`;
  for (const args of [{ n: 1, day: broken }, { n: '1', data: d1 }, { n: 1, theme: d1.theme, slots: s }]) { const c = await chat({ messages: [user('改第一天')], trip: sample() }, [{ calls: [{ name: 'set_day', args }] }, { text: '好。' }]); assert.equal(c.did, '第 1 天'); assert.deepEqual(applied(sample(), c.ops).days[0].slots.map((x: any) => x.name), d1.slots.map((x: any) => x.name)); }
});
test('工具呼叫漏成文字：畫面上看不到，那一輪改走文字模式，下一輪照樣用工具', async () => {
  const { textOf } = await import('../shared/chat.ts'), op = '好。\n<trip-ops>\n{"set":"title","value":"新標題"}\n</trip-ops>';
  for (const leak of ['我來改。\n<tool_call>\n{"name": "set_trip", "arguments": {"title": "新標題"}}\n</tool_call>', '<function=set_trip>\n<parameter=title>新標題', '```json\n{"name": "set_trip", "arguments": {"title": "新標題"}}\n```']) {
    const r = await chat({ messages: [user('改標題')], trip: sample() }, [{ text: leak }, { text: op }]);
    assert.equal(r.did, '標題'); assert.ok(llm.seen[0].tools && !llm.seen[1].tools);
    const parts = r.chunks.filter(c => c.type === 'text-start').map(s => ({ type: 'text' as const, text: r.chunks.filter(c => c.type === 'text-delta' && c.id === s.id).map(c => c.delta).join('') }));
    assert.doesNotMatch(textOf({ id: 'a', role: 'assistant', parts }), /tool_call|function|arguments|parameter/);
  }
  await chat({ messages: [user('嗨')], trip: sample() }, [{ text: '嗨。' }]); assert.ok(llm.seen[0].tools);
});
test('text 模式：截斷會接著寫', async () => {
  const t = sample(), line = (o: object) => JSON.stringify(o) + '\n', days = t.days.map(withoutDate);
  const head = '排好了。\n<trip-ops>\n' + line({ set: 'title', value: t.title }) + line({ set: 'startDate', value: t.startDate }) + line({ set: 'day', n: 1, value: days[0] });
  llm.seen.length = 0; llm.script = [{ text: head + '{"set":"day","n":2,"value":{"slo', finish: 'length' }, { text: '<trip-ops>\n' + line({ set: 'day', n: 2, value: days[1] }) + line({ set: 'day', n: 3, value: days[2] }) + '</trip-ops>' }];
  const chunks: any[] = []; for await (const c of runAgent({ model: getModel('mock-qwen'), messages: [user('台南') as any], trip: null, mode: 'text' })) chunks.push(c);
  assert.equal(chunks.find(c => c.type === 'data-did').data, '完整行程（3 天、9 站）'); assert.equal(chunks.filter(c => c.type === 'text-delta').map(c => c.delta).join(''), '排好了。');
  assert.equal(llm.seen[0].tools, undefined); assert.match(llm.seen[1].messages.at(-1).content, /截斷/);
  llm.seen.length = 0; llm.script = [{ text: '好。<trip-ops>\n' + line({ set: 'title', value: 'x' }) + line({ set: 'startDate', value: t.startDate }) + line({ set: 'dayCount', value: 2 }) + line({ set: 'day', n: 1, value: days[0] }) + '</trip-ops>' }, { text: '補上第二天。<trip-ops>\n' + line({ set: 'day', n: 2, value: days[1] }) + '</trip-ops>' }];
  const more: any[] = []; for await (const c of runAgent({ model: getModel('mock-qwen'), messages: [user('台南') as any], trip: null, mode: 'text' })) more.push(c);
  assert.equal(more.find(c => c.type === 'data-did').data, '完整行程（2 天、6 站）'); assert.equal(more.filter(c => c.type === 'text-delta').map(c => c.delta).join(''), '好。\n\n補上第二天。');
});
test('按停止：真的切斷模型，不讓 GPU 白跑', async () => {
  for (const mode of ['tools', 'text']) {
    const slow = await mockLLM([{ text: '慢'.repeat(6000) }], { delay: 20 }), { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
    const model = createOpenAICompatible({ name: 's', baseURL: slow.url })('slow');
    const { createUIMessageStreamResponse } = await import('ai');
    const srv = serve({ port: 0, hostname: '127.0.0.1', fetch: req => createUIMessageStreamResponse({ stream: runAgent({ model, messages: [user('x') as any], trip: null, signal: req.signal, mode: mode as any }) }) });
    await new Promise(r => srv.once('listening', r));
    const ctl = new AbortController(), r = await fetch(`http://127.0.0.1:${(srv.address() as any).port}`, { signal: ctl.signal }), rd = r.body!.getReader();
    await rd.read(); await new Promise(r => setTimeout(r, 150)); ctl.abort(); await rd.read().catch(() => {});
    for (let i = 0; i < 40 && !slow.cut; i++) await new Promise(r => setTimeout(r, 50));
    assert.equal(slow.cut, 1, mode); assert.equal(slow.seen.length, 1, mode); srv.close(); await slow.close();
  }
});
test('擋掉奇怪的請求，錯誤講人話', async () => {
  assert.equal((await chat({ messages: 'x' }, [])).status, 400);
  assert.equal((await app.fetch(post({ messages: [user('x')] }, 'text/plain'))).status, 415, '別的網站不能偷用你的模型');
  assert.match((await chat({ messages: [user('嗨')] }, [{ status: 404, text: 'model "foo" not found' }])).error, /npm run doctor/);
  assert.deepEqual(await (await app.fetch(new Request('http://x/api/config'))).json(), { models: ['mock-qwen', 'no-tools', 'leaky'], model: 'mock-qwen', search: false, mode: 'tools', hosted: false, login: { required: false, mail: false, google: false, line: false, link: true, url: null, share: null }, sky: true });
});
const scene = { today: '2027-03-12', when: '第 1 天　3/12', now: '', cur: 'TWD', names: ['我', '阿美'], recent: [{ i: 1, line: '03-12 早餐 TWD 200 我付，2 人分' }] }, heard = (r: { chunks: any[] }) => r.chunks.filter(c => c.type === 'data-money').map(c => c.data);
test('記帳：直接用很短的提示問，不帶行程和工具；聽懂了只送出聽到的，不動行程', async () => {
  const r = await chat({ messages: [user('晚餐 1200 我付，兩個人分')], trip: sample(), money: scene }, [{ text: '{"add":[{"name":"晚餐","amount":1200,"payer":"我","split":["我","阿美"]}]}' }]);
  assert.deepEqual(heard(r), [{ add: [{ name: '晚餐', amount: 1200, payer: '我', split: ['我', '阿美'] }], edit: [], drop: [], ask: null, other: false }]); assert.equal(llm.seen.length, 1); assert.equal(llm.seen[0].tools, undefined); assert.ok(JSON.stringify(llm.seen[0].messages).length < 3000); assert.doesNotMatch(JSON.stringify(llm.seen[0].messages), /赤崁樓|資料契約/);
  assert.equal(r.error, undefined); assert.equal(r.did, undefined); assert.deepEqual(r.ops, []); assert.ok(r.chunks.some(c => c.type === 'data-cost' && !c.transient), '要留一個位置給畫面寫結果');
});
test('記帳：其實是在改行程，就照常交給排行程的；沒猜到是在講帳的，它也會轉過來', async () => {
  const a = await chat({ messages: [user('計程車 300 改成公車')], trip: sample(), money: scene }, [{ text: '{"other":true}' }, { calls: [{ name: 'set_trip', args: { title: '台南坐公車' } }] }, { text: '改好了。' }]); assert.deepEqual(heard(a), []); assert.equal(a.did, '標題'); assert.equal(llm.seen.length, 3);
  const b = await chat({ messages: [user('對了，飲料那個也算進去，兩百')], trip: sample(), money: scene }, [{ calls: [{ name: 'ledger', args: { text: '飲料那個也算進去，兩百' } }] }, { text: '{"add":[{"name":"飲料","amount":200,"payer":"我","split":["大家"]}]}' }, { text: '' }]);
  assert.equal(heard(b)[0].add[0].amount, 200); assert.equal(llm.seen.length, 3, '記好了就不用催它改行程'); assert.equal(b.error, undefined); assert.match(llm.seen[2].messages.at(-1).content, /已經記好/);
  const c = await chat({ messages: [user('飲料那個也算進去')], trip: sample(), money: scene }, [{ calls: [{ name: 'ledger', args: { text: '飲料那個也算進去' } }] }, { text: '不懂' }, { text: '換個說法試試？' }]); assert.deepEqual(heard(c), []); assert.match(llm.seen[2].messages.at(-1).content, /沒聽懂/); assert.match(c.text, /換個說法/);
});
test('記帳：還沒有帳本就沒有這個工具；文字模式也轉得過去', async () => {
  await chat({ messages: [user('晚餐 1200 我付')], trip: null }, [{ text: '想去哪裡玩、幾天？' }]); assert.ok(!llm.seen[0].tools.some((t: any) => t.function.name === 'ledger')); await chat({ messages: [user('第二天鬆一點')], trip: sample(), money: { today: 'x' } }, [{ text: '好，想少哪一站？' }]); assert.ok(!llm.seen[0].tools.some((t: any) => t.function.name === 'ledger'), '亂送的現況不收');
  llm.script = [{ text: '好。\n<trip-ops>\n{"ledger":"飲料兩百我請"}\n</trip-ops>' }, { text: '{"add":[{"name":"飲料","amount":200}]}' }]; llm.seen.length = 0; const got: any[] = [];
  for await (const c of runAgent({ model: getModel('mock-qwen'), messages: [user('飲料那個也算進去')] as any, trip: sample(), mode: 'text', money: scene }) as any) got.push(c);
  assert.equal(got.find(c => c.type === 'data-money').data.add[0].name, '飲料'); assert.equal(llm.seen.length, 2); assert.ok(!got.some(c => c.type === 'error')); assert.doesNotMatch(got.filter(c => c.type === 'text-delta').map(c => c.delta).join(''), /ledger/);
});
test('建議的下一句：工具模式也整理用字，空話不拿出來給人按', async () => {
  const r = await chat({ messages: [user('第二天鬆一點')], trip: sample() }, [{ calls: [{ name: 'suggest_replies', args: { replies: ['换成雨天备案', '開啟美食之旅!'] } }] }, { text: '想少哪一站？' }]); assert.deepEqual(r.ops.filter(o => o.chips), [{ chips: ['換成雨天備案'] }]);
});
test('寫得太空的句子：排完後只把那幾句送去重寫，不帶行程和規則', async () => {
  const script = tainanScript(), day = (script[1].calls![0].args as any).day, name = day.slots[0].name, was = day.slots[0].review; day.slots[0].review = '1653 年蓋的，充滿濃厚的歷史氣息，絕對不容錯過!'; script.at(-1)!.text += '\n\n祝你旅途愉快！';
  const r = await chat({ messages: [user('台南三天兩夜，想吃小吃')], trip: null }, [...script, { text: '1. 1653 年蓋的，歷史比旁邊的廟都久' }]), t = applied(null, r.ops), ask = llm.seen.at(-1)!;
  assert.equal(t.days[0].slots[0].review, '1653 年蓋的，歷史比旁邊的廟都久'); const says = (x: any) => x.days.flatMap((d: any) => [d.theme, ...d.slots.map((s: any) => s.review)]).filter((s: string) => !/1653/.test(s)); assert.deepEqual(says(t), says(sample()).filter((s: string) => s !== was), '其他的都不動');
  assert.equal(ask.messages.length, 1); assert.match(ask.messages[0].content, new RegExp(`1\\. （${name}）1653 年蓋的`)); assert.ok(ask.messages[0].content.length < 700); assert.equal(r.did, '完整行程（3 天、9 站）'); assert.equal(r.error, undefined);
});
test('聽帳、改句子溫度調到 0；模型不給調就照它預設的', async () => {
  const say = '{"add":[{"name":"晚餐","amount":1200,"payer":"我"}]}', ask = { messages: [user('晚餐 1200 我付')], trip: sample(), money: scene };
  assert.equal(heard(await chat(ask, [{ text: say }]))[0].add[0].amount, 1200); assert.equal(llm.seen[0].temperature, 0);
  assert.equal(heard(await chat(ask, [{ status: 400, text: "Unsupported value: 'temperature' does not support 0 with this model. Only the default (1) value is supported." }, { text: say }]))[0].add[0].amount, 1200); assert.equal(llm.seen.length, 2); assert.equal(llm.seen[1].temperature, undefined);
});
test('端點看不懂 stream_options：不帶再問一次，之後都不帶', async () => {
  const r = await chat({ messages: [user('嗨')] }, [{ status: 400, text: "Unknown parameter: 'stream_options'" }, { text: '好。' }]); assert.equal(r.error, undefined); assert.equal(r.text, '好。'); assert.deepEqual(llm.seen.map(b => b.stream_options), [{ include_usage: true }, undefined]);
  await chat({ messages: [user('嗨')] }, [{ text: '好。' }]); assert.equal(llm.seen[0].stream_options, undefined);
});

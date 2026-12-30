import { serve } from '@hono/node-server';
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { makeRuns } from '../server/runs.ts';
import { mockLLM, type Mock } from './mock-llm.ts';

let llm: Mock, url = '', close = () => {};
before(async () => {
  llm = await mockLLM([], { delay: 15, fallback: () => ({ text: '慢慢寫。'.repeat(400) }) }); process.env.LLM_BASE_URL = llm.url; process.env.LLM_MODELS = 'mock-qwen'; process.env.OSRM_URL = process.env.NOMINATIM_URL = 'off'; process.env.LLM_POLISH = 'off';
  const app = await (await import('../server/app.ts')).createApp({ dir: ':memory:', db: (await import('../server/db.ts')).openDB(':memory:') });
  const srv = serve({ port: 0, hostname: '127.0.0.1', fetch: app.fetch }); await new Promise(r => srv.once('listening', r)); url = `http://127.0.0.1:${(srv.address() as any).port}/api/chat`; close = () => { (srv as any).closeAllConnections(); srv.close(); };
});
after(async () => { close(); await llm.close(); });
const KEY = 'run-abcdefghij-0123456789', wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const send = (run?: string, signal?: AbortSignal) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ run, trip: null, messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: '台南' }] }] }), signal });
const lines = (s: string) => s.split('\n\n').filter(x => x.startsWith('data: ')).map(x => x.slice(6));

test('手機斷線了，主機繼續寫；回來從斷掉的地方接著收，不缺也不重複', async () => {
  const ctl = new AbortController(), r = await send(KEY, ctl.signal), rd = r.body!.getReader(), dec = new TextDecoder(); let got = '';
  while (lines(got).length < 5) got += dec.decode((await rd.read()).value); ctl.abort(); await rd.read().catch(() => {});
  const had = lines(got.slice(0, got.lastIndexOf('\n\n') + 2)); assert.deepEqual(await (await fetch(`${url}/${KEY}/state`)).json(), { done: false });
  await wait(300); assert.equal(llm.cut, 0, '連線斷了，模型不能跟著停');
  const rest = lines(await (await fetch(`${url}/${KEY}?from=${had.length}`)).text()), whole = lines(await (await fetch(`${url}/${KEY}`)).text());
  assert.equal(rest.at(-1), '[DONE]'); assert.deepEqual([...had, ...rest], whole); assert.deepEqual(await (await fetch(`${url}/${KEY}/state`)).json(), { done: true });
  assert.equal(whole.filter(x => x !== '[DONE]').map(x => JSON.parse(x)).filter(x => x.type === 'text-delta').map(x => x.delta).join(''), '慢慢寫。'.repeat(400));
});
test('手機沒收到回應又送了一次，主機只寫一份，也只算一次', async () => {
  const n = llm.seen.length, [a, b] = await Promise.all([send(KEY + 'twice').then(r => r.text()), wait(60).then(() => send(KEY + 'twice')).then(r => r.text())]); assert.equal(a, b); assert.equal(llm.seen.length, n + 1);
});
test('按停止才會真的停；代號不對、重開過的主機會說清楚', async () => {
  const key = KEY + 'b', r = await send(key), rd = r.body!.getReader(); await rd.read(); await wait(200); const n = llm.cut;
  assert.deepEqual(await (await fetch(`${url}/${key}`, { method: 'DELETE' })).json(), { ok: true }); for (let i = 0; i < 40 && llm.cut === n; i++) await wait(50); assert.equal(llm.cut, n + 1);
  const lost = await fetch(`${url}/${KEY}x`); assert.equal(lost.status, 404); assert.match((await lost.json()).error, /沒寫完/);
});
test('沒給代號的接不回來，人走了就停，不讓模型白寫', async () => {
  const ctl = new AbortController(), r = await send(undefined, ctl.signal), n = llm.cut; await r.body!.getReader().read(); await wait(200); ctl.abort(); for (let i = 0; i < 40 && llm.cut === n; i++) await wait(50); assert.equal(llm.cut, n + 1);
});
test('別人的接不到；寫好的加起來太大才丟，先丟最早的，正在寫的不會被擠掉', async () => {
  const runs = makeRuns(300), quick = () => new ReadableStream({ start(c) { c.enqueue({ a: 1 }); c.close(); } }), slow = runs.start('slow', 'me', () => new ReadableStream({}));
  runs.start('one', 'me', quick); assert.ok(runs.get('one', 'me')); assert.equal(runs.get('one', 'you'), undefined); assert.equal(runs.get('one', ''), undefined); runs.start('guest', '', quick); assert.ok(runs.get('guest', 'me'), '沒登入時送的，寫到一半才登入也接得回來');
  for (let i = 0; i < 80; i++) { runs.start('k' + i, 'me', quick); await wait(1); } assert.equal(runs.get('one', 'me'), undefined); assert.ok(runs.get('k79', 'me')); assert.equal(runs.get('slow', 'me'), slow);
  assert.equal(await runs.listen(runs.get('k79', 'me')!, 99).text(), ': ok\n\ndata: [DONE]\n\n');
});

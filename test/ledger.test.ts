import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test, { before } from 'node:test';
import type { Cost, Row } from '../shared/money.ts';
import { mockLLM, sample, type Mock } from './mock-llm.ts';

let llm: Mock, app: { fetch(r: Request): Response | Promise<Response> }, tickets: import('../server/ticket.ts').Tickets, asked: string[] = [], down = false; const day = new Date().toISOString().slice(0, 10);
const bank = createServer((q, s) => { asked.push(q.url!); if (down) return s.writeHead(503).end('x'); const cur = q.url!.split('/')[3]; if (cur === 'ZZZ') return s.writeHead(422).end('{"status":422}'); s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ date: day, base: cur, quote: 'TWD', rate: { JPY: 0.2037, KRW: 0.0231 }[cur] ?? 32.5 })); });
before(async () => {
  await new Promise<void>(r => bank.listen(0, '127.0.0.1', r)); llm = await mockLLM();
  Object.assign(process.env, { LLM_BASE_URL: llm.url, OSRM_URL: 'off', NOMINATIM_URL: 'off', RATES_URL: `http://127.0.0.1:${(bank.address() as any).port}` });
  const db = (await import('../server/db.ts')).openDB(':memory:'); app = await (await import('../server/app.ts')).createApp({ db, dir: ':memory:' }); tickets = (await import('../server/ticket.ts')).makeTickets(db);
});
test.after(async () => { await llm.close(); bank.closeAllConnections(); bank.close(); });

const at = 'http://app.test'; let n = 0;
type Me = { cookie: string; id: string };
async function call(me: Me | null, method: string, path: string, body?: unknown) {
  const r = await app.fetch(new Request(at + path, { method, headers: { ...(body !== undefined && { 'content-type': 'application/json' }), origin: at, ...(me && { cookie: me.cookie }) }, ...(body !== undefined && { body: JSON.stringify(body) }) })), text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* 不是 JSON */ } return { status: r.status, json, text };
}
async function signUp(name: string): Promise<Me> {
  const r = await app.fetch(new Request(at + '/api/auth/mail-in', { method: 'POST', headers: { 'content-type': 'application/json', origin: at, 'x-forwarded-for': '10.0.1.' + ++n }, body: JSON.stringify({ token: tickets.give(`m${n}@example.com`).token }) }));
  const cookie = r.headers.get('set-cookie')!.split(';')[0]; await call({ cookie, id: '' }, 'POST', '/api/me', { name }); return { cookie, id: (await call({ cookie, id: '' }, 'GET', '/api/me')).json.user.id };
}
const cost = (id: string, by: string, to: string[], x: Partial<Cost> = {}) => ({ k: 'cost', id, name: '晚餐', amt: 900, cur: 'TWD', rate: 1, date: '2027-03-13', cat: 'food', by, to, at: 1, m: Date.now(), ...x });
/** 小明的行程，小美一起編 */
async function pair(trip: string) {
  const ming = await signUp('小明'), mei = await signUp('小美'); await call(ming, 'PUT', '/api/trips/' + trip, { trip: sample() });
  const { token } = (await call(ming, 'POST', `/api/trips/${trip}/share`, { role: 'edit' })).json.links.edit; await call(mei, 'POST', '/api/join/' + token); return { ming, mei, url: `/api/trips/${trip}/money` };
}
const names = (rows: Row[]) => rows.map(r => (r.k === 'cost' ? r.name : r.k === 'who' ? '@' + r.name : r.k)).sort();

test('主機不認得的也記著刪掉了：從備份還原之後，還沒聽到的那台再送來也不會活過來', async () => {
  const { ming, mei, url } = await pair('led-back'), t = Date.now(); await call(ming, 'POST', url, { rows: [{ id: 'later', gone: true, m: t }] }); await call(mei, 'POST', url, { rows: [cost('later', mei.id, [mei.id], { name: '備份之後才記的', m: t - 5 })] });
  assert.deepEqual(names((await call(ming, 'GET', url)).json.rows).filter(x => x[0] !== '@'), []); await call(mei, 'POST', url, { rows: [cost('later', mei.id, [mei.id], { name: '又記一次', m: t + 5 })] }); assert.deepEqual(names((await call(ming, 'GET', url)).json.rows).filter(x => x[0] !== '@'), ['又記一次']);
});
test('送來的比主機這張舊、沒收：把主機這張一起回給他，不然他以為存好了，兩邊一直不一樣', async () => {
  const { ming, mei, url } = await pair('led-old'), t = Date.now(), put = (me: Me, rows: unknown[], since = 0) => call(me, 'POST', url, { since, rows }).then(r => r.json as { n: number; rows: any[] });
  await put(ming, [cost('a', ming.id, [ming.id, mei.id], { name: '晚餐', m: t }), cost('b', ming.id, [ming.id, mei.id], { name: '門票', m: t }), cost('p', ming.id, [ming.id], { name: '禮物', mine: true, m: t })]); await put(ming, [{ id: 'a', gone: true, m: t + 9 }, cost('b', ming.id, [ming.id, mei.id], { name: '門票改過', m: t + 9 })]);
  const { n } = (await call(mei, 'GET', url)).json, r = await put(mei, [cost('a', ming.id, [ming.id, mei.id], { name: '晚餐', m: t }), cost('b', ming.id, [ming.id, mei.id], { name: '門票', m: t }), cost('p', mei.id, [mei.id], { name: '亂猜的代號', m: t + 99 })], n); assert.deepEqual(r.rows.map(x => x.name ?? [x.id, x.gone]), [['a', true], '門票改過']); assert.equal(r.n, n);
});
test('帳本：共編的人自動在名單裡；自己的帳別人看不到，也改不到；分享頁沒有帳', async () => {
  const { ming, mei, url } = await pair('led-one'); assert.deepEqual(names((await call(ming, 'GET', url)).json.rows), ['@小明', '@小美']);
  const w = (await call(ming, 'POST', url, { since: 0, rows: [cost('c1', ming.id, [ming.id, mei.id], { name: '燒肉' }), cost('c2', ming.id, [ming.id], { name: '秘密禮物', mine: true }), { k: 'cap', id: 'cap:' + ming.id, amt: 23456, mine: true, m: 1 }, { junk: 1 }] })).json; assert.deepEqual(names(w.rows), ['@小明', '@小美', 'cap', '燒肉', '秘密禮物']);
  const seen = await call(mei, 'GET', url); assert.deepEqual(names(seen.json.rows), ['@小明', '@小美', '燒肉']); assert.doesNotMatch(seen.text, /秘密|23456/); assert.deepEqual((await call(mei, 'GET', `${url}?since=${seen.json.n}`)).json.rows, []);
  await call(mei, 'POST', url, { rows: [cost('c2', mei.id, [mei.id], { name: '亂改', m: Date.now() + 9999 }), { id: 'c2', gone: true, m: Date.now() + 9999 }] }); assert.ok(names((await call(ming, 'GET', url)).json.rows).includes('秘密禮物'));
  const { token } = (await call(ming, 'POST', '/api/trips/led-one/share', { role: 'view' })).json.links.view; for (const p of ['/t/' + token, '/api/copy/' + token, '/api/trips/led-one']) assert.doesNotMatch((await call(p.startsWith('/api/trips') ? ming : null, 'GET', p)).text, /燒肉|秘密禮物|23456/, p);
  assert.equal((await call(await signUp('路人'), 'GET', url)).status, 404); assert.equal((await call(null, 'GET', url)).status, 401); assert.equal((await call(ming, 'POST', url, { rows: [] })).status, 400);
});
test('改了名字，帳本上的也跟著改', async () => {
  const { ming, mei, url } = await pair('led-name'), n = (await call(ming, 'GET', url)).json.n; await call(mei, 'POST', '/api/me', { name: '小美美' });
  assert.deepEqual(names((await call(ming, 'GET', `${url}?since=${n}`)).json.rows), ['@小美美']); assert.deepEqual(names((await call(ming, 'GET', url)).json.rows), ['@小明', '@小美美']);
  // 開著沒關的舊畫面還以為自己叫小美，連名片一起送上來：以帳號現在的名字為準。別人不能改他的名字也一樣
  const w = (await call(mei, 'POST', url, { since: 0, rows: [{ k: 'who', id: mei.id, name: '小美', m: Date.now() + 500 }, cost('c1', mei.id, [mei.id, ming.id], { name: '點心' })] })).json; assert.deepEqual(names(w.rows), ['@小明', '@小美美', '點心']);
});
test('對雲端的時候講每一本帳到第幾版，手機才知道要不要先拿回來', async () => {
  const { ming, mei, url } = await pair('led-seen'), at = async (who: typeof ming) => (await call(who, 'POST', '/api/trips/sync', { known: {} })).json.list.find((x: { id: string }) => x.id === 'led-seen').money, n = (await call(ming, 'GET', url)).json.n; assert.equal(await at(mei), n); await call(ming, 'POST', url, { rows: [cost('c1', ming.id, [ming.id, mei.id])] }); assert.equal(await at(mei), n + 1); assert.equal((await call(mei, 'GET', url)).json.n, n + 1);
});
test('帳本：改得晚的算數；刪掉的別台裝置也會知道；改成自己的，別人那邊就消失', async () => {
  const { ming, mei, url } = await pair('led-two'), t = Date.now(); await call(ming, 'POST', url, { rows: [cost('c1', ming.id, [ming.id, mei.id], { m: t }), cost('c3', ming.id, [ming.id, mei.id], { name: '門票', m: t })] });
  const base = (await call(mei, 'GET', url)).json.n; await call(mei, 'POST', url, { rows: [cost('c1', mei.id, [mei.id], { name: '改過', m: t + 500 })] });
  const late = (await call(ming, 'POST', url, { since: base, rows: [cost('c1', ming.id, [ming.id], { name: '離線時改的舊版', m: t + 100 })] })).json; assert.deepEqual(names(late.rows), ['改過'], '晚到但比較舊的不算，順便把新的帶回去');
  await call(mei, 'POST', url, { rows: [{ id: 'c1', gone: true, m: t + 900 }] }); assert.deepEqual((await call(ming, 'GET', `${url}?since=${late.n}`)).json.rows, [{ id: 'c1', gone: true, m: t + 900 }]); assert.deepEqual(names((await call(ming, 'GET', url)).json.rows), ['@小明', '@小美', '門票'], '第一次拿不用給刪掉的');
  const n1 = (await call(mei, 'GET', url)).json.n; await call(ming, 'POST', url, { rows: [cost('c3', ming.id, [ming.id], { name: '門票', mine: true, m: t + 901 })] }); const r = (await call(mei, 'GET', `${url}?since=${n1}`)).json; assert.equal(r.rows.length, 1); assert.equal(r.rows[0].gone, true);
  // 時鐘快很多的手機，不能讓別人從此改不動
  await call(mei, 'POST', url, { rows: [cost('c9', mei.id, [mei.id, ming.id], { m: t + 1e9 })] }); assert.ok((await call(ming, 'GET', url)).json.rows.find((x: Row) => x.id === 'c9').m <= Date.now() + 60_000);
});
test('帳本：開著的人馬上看到，只看得到該看的；退出的人名字留在帳上', async () => {
  const { ming, mei, url } = await pair('led-live'), live = await app.fetch(new Request(at + '/api/trips/led-live/live?cid=mei', { headers: { cookie: mei.cookie } })), reader = live.body!.pipeThrough(new TextDecoderStream()).getReader(); let heard = '';
  const until = async (s: string) => { while (!heard.includes(s)) { const r = await reader.read(); if (r.done) assert.fail('提早斷線：' + heard); heard += r.value; } };
  await until('"money":0'); await call(ming, 'POST', url, { cid: 'ming', rows: [cost('p1', ming.id, [ming.id], { name: '自己的藥妝', mine: true }), cost('c1', ming.id, [ming.id, mei.id], { name: '晚餐燒肉' })] }); await until('晚餐燒肉'); assert.match(heard, /"by":"小明"/); assert.doesNotMatch(heard, /自己的藥妝/); await reader.cancel();
  await call(ming, 'DELETE', `/api/trips/led-live/people/${mei.id}`); const w = (await call(ming, 'GET', url)).json.rows.find((r: Row) => r.id === mei.id); assert.equal(w.name, '小美'); assert.equal(w.out, true); assert.equal((await call(mei, 'GET', url)).status, 404);
  const { token } = (await call(ming, 'POST', '/api/trips/led-live/share', { role: 'edit' })).json.links.edit; await call(mei, 'POST', '/api/join/' + token); // 移除的時候舊的邀請連結一起收回了 assert.equal((await call(ming, 'GET', url)).json.rows.find((r: Row) => r.id === mei.id).out, undefined, '又加入就算回來');
  await call(ming, 'POST', url, { rows: [{ id: 'c1', gone: true, m: Date.now() + 5 }] }); await call(ming, 'DELETE', `/api/trips/led-live/people/${mei.id}`); assert.deepEqual(names((await call(ming, 'GET', url)).json.rows), ['@小明', '自己的藥妝'], '帳上沒提到的人就不留');
});
test('匯率：一天只問一次、只送幣別；問不到就給上次的', async () => {
  assert.deepEqual((await call(null, 'GET', '/api/rate/JPY')).json, { rate: 0.2037, date: day, day }); await Promise.all([1, 2, 3].map(() => call(null, 'GET', '/api/rate/JPY'))); assert.deepEqual(asked, ['/v2/rate/JPY/TWD']);
  assert.deepEqual((await call(null, 'GET', '/api/rate/ZZZ')).json, {}); assert.equal((await call(null, 'GET', '/api/rate/jp')).status, 400); down = true; assert.deepEqual((await call(null, 'GET', '/api/rate/KRW')).json, {}); assert.equal((await call(null, 'GET', '/api/rate/JPY')).json.rate, 0.2037); const n = asked.length; await call(null, 'GET', '/api/rate/USD'); assert.equal(asked.length, n, '剛斷過就先別一直問');
});

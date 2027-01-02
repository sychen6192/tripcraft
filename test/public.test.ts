// 給別人用之前要有的：隱私權和條款、帶走資料、刪帳號、別讓一個人把大家卡住、付費的天氣
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { before } from 'node:test';
import type { Cost, Row } from '../shared/money.ts';
import { mockLLM, sample, type Mock } from './mock-llm.ts';

let llm: Mock, app: { fetch(r: Request): Response | Promise<Response> }, tickets: import('../server/ticket.ts').Tickets, db: import('../server/db.ts').DB;
before(async () => {
  llm = await mockLLM([], { delay: 20, fallback: () => ({ text: '慢慢寫。'.repeat(200) }) });
  Object.assign(process.env, { LLM_BASE_URL: llm.url, OSRM_URL: 'http://127.0.0.1:9/{profile}', RATES_URL: 'off', LLM_CONCURRENCY: '1', SITE_OWNER: '小島<b>旅遊', SITE_CONTACT: 'hi@example.com', SHARE_URL: 'https://share.example', TAVILY_API_KEY: 'x', TILES_URL: 'https://tiles.example.com/{z}/{x}/{y}.png?key=1', TILES_CREDIT: '某某圖資' });
  db = (await import('../server/db.ts')).openDB(':memory:'); app = await (await import('../server/app.ts')).createApp({ db, dir: ':memory:' }); tickets = (await import('../server/ticket.ts')).makeTickets(db);
});
test.after(() => llm.close());

const at = 'http://app.test'; let n = 0;
type Me = { cookie: string; id: string; email: string };
async function call(me: Me | null, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const r = await app.fetch(new Request(at + path, { method, headers: { ...(body !== undefined && { 'content-type': 'application/json' }), origin: at, ...(me && { cookie: me.cookie }), ...extra }, ...(body !== undefined && { body: JSON.stringify(body) }) })), text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* 不是 JSON */ } return { status: r.status, json, text, headers: r.headers };
}
async function signUp(name: string, email = `p${++n}@example.com`): Promise<Me> {
  const r = await app.fetch(new Request(at + '/api/auth/mail-in', { method: 'POST', headers: { 'content-type': 'application/json', origin: at, 'x-forwarded-for': '10.0.2.' + ++n, 'user-agent': 'TestPhone' }, body: JSON.stringify({ token: tickets.give(email).token }) }));
  const me = { cookie: r.headers.get('set-cookie')!.split(';')[0], id: '', email }; await call(me, 'POST', '/api/me', { name }); return { ...me, id: (await call(me, 'GET', '/api/me')).json.user.id };
}
const cost = (id: string, by: string, to: string[], x: Partial<Cost> = {}) => ({ k: 'cost', id, name: '晚餐', amt: 900, cur: 'TWD', rate: 1, date: '2027-03-13', cat: 'food', by, to, at: 1, m: Date.now(), ...x });
const names = (rows: Row[]) => rows.map(r => (r.k === 'cost' ? r.name : r.k === 'who' ? '@' + r.name : r.k)).sort();
const join = async (trip: string, own: Me, ...all: Me[]) => { const { token } = (await call(own, 'POST', `/api/trips/${trip}/share`, { role: 'edit' })).json.links.edit; for (const x of all) assert.equal((await call(x, 'POST', '/api/join/' + token)).status, 200); };
const count = (sql: string, ...x: string[]) => Number(db.prepare(sql).get(...x)!.n);

test('隱私權、條款：不用登入；照實際接的服務寫，自架的不列，填的字不會變成程式；公開網址只看得到分享頁', async () => {
  const p = await call(null, 'GET', '/privacy'), t = await call(null, 'GET', '/terms');
  for (const x of [p, t]) { assert.equal(x.status, 200); assert.match(x.text, /小島&#60;b&#62;旅遊經營/); assert.match(x.text, /href="mailto:hi@example\.com"/); assert.doesNotMatch(x.text, /undefined|null|false|NaN|\[object/); }
  for (const s of ['nominatim.openstreetmap.org', 'open-meteo.com', 'Tavily', 'tiles.example.com', '模型是自己架的', '下載我的資料', '刪除帳號', '只留最近 14 份']) assert.ok(p.text.includes(s), s); assert.doesNotMatch(p.text, /127\.0\.0\.1|查匯率|查走路/, '自架的沒有送出去，關掉的沒有在用');
  for (const s of ['用掉多少 token', '被停用的信箱', '看不出信箱的代號', '登出所有裝置', '用過的裝置也會留一份']) assert.ok(p.text.includes(s), s); for (const s of ['檢舉這一頁', 'href="./licenses.txt"']) assert.ok(t.text.includes(s), s); assert.doesNotMatch(t.text, /一天的上限/, '沒設上限就不寫');
  const { config } = await import('../server/config.ts'), tour = /打開行程的時候，主機會收到每一站的名稱、位置和日期.*看完不留/; assert.doesNotMatch(p.text, tour); Object.assign(config, { tour: 'https://tour.example.com/a.zip' }); assert.match((await call(null, 'GET', '/privacy')).text, tour); Object.assign(config, { tour: undefined });
  assert.match(t.text, /AI 會寫錯/); for (const x of ['/privacy', '/terms']) assert.equal((await call(null, 'GET', x, undefined, { 'x-forwarded-host': 'share.example', 'x-forwarded-proto': 'https' })).status, 404, x);
});
test('安全標頭：自己的頁面只跑自己的程式、不能被框進別的網站；帳號的資料不留在快取', async () => {
  const p = await call(null, 'GET', '/privacy'), csp = p.headers.get('content-security-policy')!; for (const s of ["script-src 'self';", "frame-ancestors 'none'", "connect-src 'self'"]) assert.ok(csp.includes(s), s); assert.doesNotMatch(csp, /script-src[^;]*unsafe/);
  for (const x of ['/privacy', '/api/me', '/t/nothing']) assert.equal((await call(null, 'GET', x)).headers.get('x-content-type-options'), 'nosniff', x); assert.equal((await call(null, 'GET', '/api/me')).headers.get('cache-control'), 'no-store');
  assert.deepEqual((await call(null, 'GET', '/api/config')).json.tiles, { url: 'https://tiles.example.com/{z}/{x}/{y}.png?key=1', credit: '某某圖資' });
  const me = await signUp('小明'); await call(me, 'PUT', '/api/trips/pub-csp', { trip: sample() }); const { token } = (await call(me, 'POST', '/api/trips/pub-csp/share', { role: 'view' })).json.links.view, t = await call(null, 'GET', '/t/' + token); assert.match(t.headers.get('content-security-policy')!, /unpkg/, '分享頁用它自己的那份'); assert.equal(t.headers.get('referrer-policy'), 'no-referrer');
});
test('每個入口都亂送一通：主機不會出錯，行程還打得開', async () => {
  let s = 5; const rnd = (k: number) => (s = (s * 48271) % 2147483647) % k, pick = <T>(a: T[]) => a[rnd(a.length)], T = sample() as any, own = await signUp('甲'), id = 'garbage1'; await call(own, 'PUT', '/api/trips/' + id, { trip: T }); const { token } = (await call(own, 'POST', `/api/trips/${id}/share`, { role: 'view' })).json.links.view;
  const BAD: unknown[] = [null, true, 0, -1, 1.5, 1e308, '', 'x', '\ud83d', '１２３', '__proto__', 'constructor', [], [null], [[]], {}, { length: -1 }, { toString: 1, valueOf: 1 }, 'a'.repeat(4000), Array(300).fill(0), '\u0000', '2027-02-30'];
  const hurt = (v: any, p = 6): any => (!rnd(p) ? pick(BAD) : Array.isArray(v) ? v.map(x => hurt(x, p + 3)) : v && typeof v === 'object' ? Object.fromEntries([...Object.entries(v).filter(() => rnd(25)).map(([k, x]) => [k, hurt(x, p + 3)]), ...(rnd(10) ? [] : [[pick(['k', 'in', 'was', 'on', 'seen', 'has', 'n', 'constructor']), pick(BAD)]])]) : v);
  const op = () => pick<any>([{ set: 'title', value: '新名字', k: 'k' + rnd(50) }, { set: 'day', n: 1 + rnd(4), value: T.days[0], was: [['x'], ['a']], k: 'k' + rnd(50) }, { insert: 'day', n: 1, value: T.days[1] }, { remove: 'day', n: 1 + rnd(4) }, { set: 'brief', value: { people: 2, pace: '輕鬆' } }, { reset: true, value: T }, { reset: true, value: T, on: 'abc' }, { reset: true, value: T, seen: rnd(99), has: ['k1'], k: 'r' + rnd(9) }, { set: 'doubt', value: ['x'] }]);
  const row = () => pick<any>([cost('c_' + rnd(20), 'p1', ['p1', 'p2']), { k: 'who', id: 'p' + rnd(5), name: '小美', m: 1 }, { k: 'rate', id: 'r_JPY', cur: 'JPY', rate: 0.21, date: '2027-01-01', m: 1 }, { k: 'paid', id: 'q', from: 'p1', to: 'p2', amt: 100, date: '2027-03-13', at: 1, m: 9 }, { id: 'c_1', gone: true, m: 9 }]), trips = '/api/trips/', msg = [{ id: 'm', role: 'user', parts: [{ type: 'text', text: '第二天鬆一點' }] }];
  const ways: (() => [string, string, any?])[] = [() => ['POST', `${trips}${id}/ops`, { ops: [op(), op(), op()], base: rnd(50), cid: 'c', key: 'key' + rnd(9) }], () => ['POST', `${trips}${id}/money`, { rows: [row(), row()], since: rnd(9), cid: 'x' }], () => ['PUT', trips + pick(['garbage' + (2 + rnd(20)), 'x', '%00']), { trip: T, seen: rnd(9) }], () => ['POST', trips + 'sync', { known: { [id]: [1, 0], nope: [3, 4] } }], () => ['PUT', `${trips}${id}/chat`, { messages: msg, chips: ['a'] }], () => ['GET', `${trips}${id}?base=${pick(['1', 'x', '-1', '1e99', '%ff'])}`], () => ['GET', `${trips}${id}/past/${pick(['1', 'x', '1e99', '%00'])}`], () => ['POST', `${trips}${id}/share`, { role: 'view' }], () => ['DELETE', `${trips}${id}/people/${pick(['x', '%00', '__proto__'])}`], () => ['POST', '/api/me', { name: '小明' }], () => ['POST', '/api/login', { email: 'x@example.com', code: 'a', join: 'b' }], () => ['POST', '/api/whose', { token: 'x' }], () => ['POST', '/api/oops', { code: 'A1B2', what: 'x', at: ['a.js:1:2'] }], () => ['POST', '/api/auth/mail-in', { email: 'a@example.com', code: '123456' }], () => ['GET', '/api/join/' + pick(['x', '%00', '%ff'])], () => ['GET', '/t/' + pick([token, '%00', '%ff', 'x'])], () => ['GET', '/api/rate/' + pick(['JPY', '%ff', '___'])], () => ['POST', '/api/route', { day: T.days[0] }], () => ['POST', '/api/chat', { messages: msg, trip: T, model: 'x', id, run: 'r'.repeat(30), money: { today: '2027-03-12', names: ['我'], recent: [] } }], () => ['GET', `/api/chat/x?from=${pick(['x', '-5', '1e99'])}`]];
  for (let i = 0; i < 700; i++) { const [how, path, body] = pick(ways)(), sent = how === 'GET' || how === 'DELETE' ? undefined : hurt(body), r = await call(rnd(4) ? own : null, how, path, sent, { 'x-forwarded-for': `10.9.${i >> 8}.${i & 255}` }); assert.ok(r.status < 500 || /不能寄信|沒有回應/.test(r.text), `${how} ${path} ${r.status} ${JSON.stringify(sent)?.slice(0, 300)}`); if (i % 50 === 49) for (const x of [`${trips}${id}`, '/t/' + token]) assert.equal((await call(own, 'GET', x)).status, 200, x); }
});
test('打錯網址：人看到的是中文、按得回首頁；程式來要的只給一行字', async () => {
  const seen = await call(null, 'GET', '/tripp', undefined, { accept: 'text/html,application/xhtml+xml' }); assert.equal(seen.status, 404); assert.match(seen.text, /<h1>沒有這一頁<\/h1>.*<a href="\/">回 TripCraft<\/a>/); assert.match(seen.text, /noindex/); assert.match(seen.headers.get('content-security-policy')!, /default-src 'none'/);
  for (const x of ['/tripp', '/assets/none.js', '/api/none']) { const r = await call(null, 'GET', x); assert.equal(r.status, 404, x); assert.equal(r.text, '404 Not Found', x); }
});
test('客人的畫面出錯：主機記下錯在哪一行和代號，行程的內容不會跟著進紀錄；亂送的不收，一直送就不記了', async () => {
  const { bald, lines } = await import('../shared/oops.ts'), said: string[] = [], real = console.error; console.error = (...a) => { said.push(a.join(' ')); };
  assert.equal(bald(`Unexpected token '台', "台南三天 Grand Hotel" is not valid JSON`), 'Unexpected token … is not valid JSON'); assert.equal(bald("Cannot read properties of undefined (reading 'days')"), "Cannot read properties of undefined (reading 'days')"); assert.equal(bald("undefined is not an object (evaluating 'a.days[0].slots')"), "undefined is not an object (evaluating 'a.days[0].slots')");
  assert.equal(bald('Minified React error #31; visit https://react.dev/errors/31?args[]=Grand%20Hotel for the full message'), 'Minified React error #31; visit https://react.dev/errors/31 for the full message'); assert.equal(bald('雲端存滿了\n[page] 假的一行'), '[page]'); assert.ok(bald('x'.repeat(1e6)).length <= 200);
  assert.deepEqual(lines('TypeError: x\n    at f (https://trip.example/assets/index-Ab_1.js:12:3456)\n    at g (chrome-extension://abc/assets.js:1:2)\nh@https://trip.example/assets/leaflet-x.js:1:9#trip=secret'), ['index-Ab_1.js:12:3456', 'leaflet-x.js:1:9']);
  const send = (x: unknown, ip = '10.9.9.1') => call(null, 'POST', '/api/oops', x, { 'x-forwarded-for': ip, 'user-agent': 'Mozilla/5.0 (iPhone)\u00e9\u00e9' }), one = { code: 'A1B2', what: `TypeError: 壞在 "台南三天"`, at: ['index-Ab_1.js:12:3456', '../../etc/passwd', 5] };
  assert.equal((await send(one)).status, 200); assert.deepEqual(said, ['[page] A1B2 TypeError: …　index-Ab_1.js:12:3456　Mozilla/5.0 (iPhone)']);
  for (const x of [null, [], 'x', {}, { ...one, code: 'a\nb' }, { ...one, at: 'x' }, { ...one, what: 1 }]) assert.equal((await send(x)).status, 204); assert.equal(said.length, 1); assert.equal((await send({ ...one, what: 'x'.repeat(5000) })).status, 413);
  for (let i = 0; i < 20; i++) await send(one); assert.equal(said.length, 10, '同一個人一小時十行'); await send(one, '10.9.9.2'); assert.equal(said.length, 11); console.error = real;
});
test('下載我的資料：行程、自己的對話、看得到的帳；別人自己的帳不會跟著出去', async () => {
  const ming = await signUp('小明'), mei = await signUp('小美'), url = '/api/trips/out-one'; await call(ming, 'PUT', url, { trip: { ...sample(), brief: { people: 2 } } }); await join('out-one', ming, mei);
  for (const [who, said] of [[ming, '小明說的'], [mei, '小美說的']] as const) await call(who, 'PUT', url + '/chat', { messages: [{ id: 'a', role: 'user', parts: [{ type: 'text', text: said }] }] });
  await call(ming, 'POST', url + '/money', { rows: [cost('c1', ming.id, [ming.id, mei.id], { name: '燒肉' }), cost('c2', ming.id, [ming.id], { name: '秘密禮物', mine: true })] });
  const r = await call(mei, 'GET', '/api/me/data'); assert.match(r.headers.get('content-disposition')!, /^attachment; filename="tripcraft-\d{4}-\d\d-\d\d\.json"$/); assert.equal(r.json.me.email, mei.email); assert.match(r.json.me.since, /^\d{4}-\d\d-\d\d$/);
  assert.equal(r.json.trips.length, 1); assert.equal(r.json.trips[0].by, '小明'); assert.equal(r.json.trips[0].trip.brief.people, 2); assert.deepEqual(names(r.json.trips[0].money), ['@小明', '@小美', '燒肉']); assert.match(r.text, /小美說的/); assert.doesNotMatch(r.text, /秘密禮物|小明說的/);
  assert.match((await call(ming, 'GET', '/api/me/data')).text, /秘密禮物/); assert.equal((await call(null, 'GET', '/api/me/data')).status, 401);
  assert.deepEqual(db.prepare('select distinct ipAddress, userAgent from session').all().map(r => ({ ...r })), [{ ipAddress: '', userAgent: '' }], '登入時的 IP 和瀏覽器用不到，不留');
});
test('刪帳號：自己的都不見；一起編的留給最早加入的人，帳上名字還在；同一個信箱再來是全新的', async () => {
  const ming = await signUp('小明'), mei = await signUp('小美'), wang = await signUp('老王'); await call(ming, 'PUT', '/api/trips/bye-own', { trip: sample() }); await call(ming, 'PUT', '/api/trips/bye-co', { trip: sample() }); await call(wang, 'PUT', '/api/trips/bye-wang', { trip: sample() });
  await join('bye-co', ming, mei); await new Promise(r => setTimeout(r, 5)); await join('bye-co', ming, wang); await join('bye-wang', wang, ming);
  await call(ming, 'POST', '/api/trips/bye-co/money', { rows: [cost('c1', ming.id, [ming.id, mei.id], { name: '燒肉' }), cost('c2', ming.id, [ming.id], { name: '秘密禮物', mine: true })] }); await call(ming, 'POST', '/api/trips/bye-wang/money', { rows: [cost('c3', ming.id, [ming.id], { name: '自己的藥妝', mine: true })] });
  const { token } = (await call(ming, 'POST', '/api/trips/bye-co/share', { role: 'view' })).json.links.view, live = await app.fetch(new Request(at + '/api/trips/bye-co/live?cid=x', { headers: { cookie: ming.cookie } }));
  assert.equal((await call(null, 'DELETE', '/api/me')).status, 401); assert.equal((await call(ming, 'DELETE', '/api/me', undefined, { origin: 'https://evil.example' })).status, 403, '別的網站不能幫他刪'); assert.equal((await call(ming, 'DELETE', '/api/me')).status, 200); assert.match(await live.text(), /event: gone/, '開著的也斷開');
  assert.equal((await call(ming, 'GET', '/api/me')).json.user, null); for (const [sql, x] of [['select count(*) n from "user" where id=?', ming.id], ['select count(*) n from session where userId=?', ming.id], ['select count(*) n from chat where user=?', ming.id], ['select count(*) n from member where user=?', ming.id], ['select count(*) n from trip where owner=?', ming.id], ['select count(*) n from money where mine=1 and user=?', ming.id], ['select count(*) n from login where email=?', ming.email]]) assert.equal(count(sql, x), 0, sql);
  const s = (await call(mei, 'POST', '/api/trips/sync', {})).json; assert.deepEqual(s.list.map((x: any) => [x.id, x.role, x.others]), [['bye-co', 'owner', 1]], '小美比老王早加入'); const rows = (await call(mei, 'GET', '/api/trips/bye-co/money')).json.rows as Row[]; assert.deepEqual(names(rows), ['@小明', '@小美', '@老王', '燒肉']); assert.equal((rows.find(r => r.id === ming.id) as any).out, true);
  assert.equal((await call(null, 'GET', '/t/' + token)).status, 200, '分享出去的連結跟著行程走'); assert.equal((await call(wang, 'GET', '/api/trips/bye-wang/share')).json.people.length, 1); assert.equal((await call(wang, 'GET', '/api/trips/bye-co')).json.role, 'edit');
  const back = await signUp('小明', ming.email); assert.notEqual(back.id, ming.id); assert.deepEqual((await call(back, 'POST', '/api/trips/sync', {})).json.list, []);
});
test('一個人不能把大家卡住：最多同時寫三份、一分鐘查三十次，別人不受影響；刪了帳號，寫到一半的也停', async () => {
  const ming = await signUp('小明'), mei = await signUp('小美'), ask = (me: Me, i: number) => app.fetch(new Request(at + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', origin: at, cookie: me.cookie }, body: JSON.stringify({ run: `pub-run-${me.id.slice(0, 8)}-${i}-0123456789`, messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: '嗨' }] }], trip: sample() }) }));
  const got = []; for (let i = 0; i < 4; i++) got.push(await ask(ming, i)); assert.deepEqual(got.map(r => r.status), [200, 200, 200, 429]); assert.match((await got[3].json()).error, /等寫好一份再送/); const other = await ask(mei, 0); assert.equal(other.status, 200);
  const cut = llm.cut; assert.equal((await call(ming, 'DELETE', '/api/me')).status, 200); for (let i = 0; i < 40 && llm.cut === cut; i++) await new Promise(r => setTimeout(r, 25)); assert.equal(llm.cut, cut + 1); assert.match(await other.text(), /慢慢寫。/, '排在後面的人接著輪到');
  for (let i = 0; i < 30; i++) assert.equal((await call(mei, 'GET', '/api/places?q=')).status, 200); for (const [m, p, b] of [['GET', '/api/places?q=', undefined], ['GET', '/api/rate/JPY', undefined], ['POST', '/api/route', { day: { slots: [] } }]] as const) assert.equal((await call(mei, m, p, b)).status, 429, p);
  assert.equal((await call(await signUp('老王'), 'GET', '/api/places?q=')).status, 200);
});
test('查地點排隊：AI 要查的先走，等到一半不要的就離開，不佔時間', async () => {
  const { spaced } = await import('../server/polite.ts'), turn = spaced('http://map.lan'), did: string[] = [], job = (n: string) => async () => void did.push(n), quit = new AbortController(); let go = () => {};
  const first = turn(() => new Promise<void>(ok => { go = ok; })), a = turn(job('畫面 1'), undefined, true), gone = turn(job('走掉的'), quit.signal, true), b = turn(job('畫面 2'), undefined, true), ai = turn(job('AI')), bad = turn(async () => { throw new Error('壞了'); }); await Promise.resolve();
  quit.abort(); await assert.rejects(gone); await assert.rejects(turn(job('一來就不要的'), quit.signal)); go(); await assert.rejects(bad, /壞了/); await Promise.all([first, a, b, ai]); assert.deepEqual(did, ['AI', '畫面 1', '畫面 2']);
  // 公用站隔一秒：已經走掉的不用等
  const slow = spaced('https://nominatim.openstreetmap.org'), t = performance.now(); await Promise.allSettled(Array.from({ length: 5 }, () => slow(job('x'), quit.signal))); await slow(job('y')); assert.ok(performance.now() - t < 500);
});
test('算次數：IPv6 換尾巴還是同一戶；擠進很多人時，正在超量的那個不會被忘掉；反向代理在別的容器要自己說', async () => {
  const { makeLimit, netOf } = await import('../server/gate.ts'), { config } = await import('../server/config.ts');
  for (const [ip, want] of [['203.0.113.5', '203.0.113.5'], ['::ffff:203.0.113.5', '203.0.113.5'], ['2001:db8:1:2::1', '2001:db8:1:0::'], ['2001:0db8:1:2:aaaa:bbbb:cccc:dddd', '2001:db8:1:0::'], ['2001:db8:1:12ff::1', '2001:db8:1:1200::'], ['2001:db8::5', '2001:db8:0:0::'], ['fe80::1%eth0', 'fe80:0:0:0::'], ['::1', '0:0:0:0::'], ['', '']]) assert.equal(netOf(ip), want, ip);
  const often = makeLimit(3); assert.equal(often('a', 1, 60), 0); for (const k of ['b', 'c', 'd', 'e', 'f']) { assert.ok(often('a', 1, 60) > 0, k); assert.equal(often(k, 1, 60), 0); } assert.equal(often('b', 1, 60), 0, '太久沒來的就忘了');
  const from = async (peer: string, ip: string) => (await (app as any).fetch(new Request(at + '/api/places?q=', { headers: { 'x-forwarded-for': ip } }), { incoming: { socket: { remoteAddress: peer } } })).status, spin = async (peer: string, ip: (i: number) => string) => { let s = 0; for (let i = 0; i < 31; i++) s = await from(peer, ip(i)); return s; };
  assert.equal(await spin('127.0.0.1', i => `2001:db8:7:7::${i}`), 429); assert.equal(await spin('127.0.0.1', i => `198.51.100.${i}`), 200); assert.equal(await spin('172.18.0.1', i => `198.51.100.${i}`), 429, '沒說的話，外面轉達的不信'); config.trustProxy = true;
  try { assert.equal(await spin('::ffff:172.18.0.1', i => `198.51.101.${i}`), 200); assert.equal(await spin('203.0.113.9', i => `198.51.102.${i}`), 429, '不是內網來的還是不信'); } finally { config.trustProxy = false; }
});
test('沒登入的人只記 IP，過了那天就刪掉；登入的人次數留著；過期的登入信不留信箱', async () => {
  const { fade, spend } = await import('../server/gate.ts'); spend(db, 'ip:203.0.113.5', 0, '2027-01-01'); spend(db, 'someone', 0, '2027-01-01'); fade(db, '2027-01-01'); assert.equal(count("select count(*) n from used where who='ip:203.0.113.5'"), 1); fade(db, '2027-01-02'); assert.equal(count("select count(*) n from used where who='ip:203.0.113.5'"), 0); assert.equal(count("select count(*) n from used where who='someone'"), 1);
  tickets.give('late@example.com'); fade(db); const n = () => count("select count(*) n from login where email='late@example.com'"); assert.equal(n(), 1); db.prepare("update login set until=1 where email='late@example.com'").run(); fade(db); assert.equal(n(), 0);
});
test('天氣：有金鑰就走付費版的網址，自架的走自己的；查不到就叫模型往下寫，關掉就沒有這個工具', async () => {
  const { getWeather } = await import('../server/weather.ts'), { makeTools } = await import('../server/tools.ts'), { config } = await import('../server/config.ts'), { Turn } = await import('../shared/trip.ts'), real = globalThis.fetch, seen: URL[] = []; let ok = true;
  globalThis.fetch = (async (u: string) => { seen.push(new URL(u)); return ok ? Response.json({ daily: { time: [/archive/.test(u) ? '2026-08-03' : '2027-03-02'], temperature_2m_max: [28], temperature_2m_min: [21], precipitation_sum: [0] } }) : new Response('{}', { status: 403 }); }) as typeof fetch; const warn = console.warn; console.warn = () => {};
  try {
    for (const from of [undefined, { url: undefined, key: 'abc' }, { url: 'http://sky.lan:8080', key: undefined }]) for (const day of ['2027-03-02', '2027-08-02']) await getWeather(from ? (from.key ? 24 : 25) : 23, 120, day, 1, '2027-03-01', from);
    assert.deepEqual(seen.map(u => u.origin + u.pathname), ['https://api.open-meteo.com/v1/forecast', 'https://archive-api.open-meteo.com/v1/archive', 'https://customer-api.open-meteo.com/v1/forecast', 'https://customer-archive-api.open-meteo.com/v1/archive', 'http://sky.lan:8080/v1/forecast', 'http://sky.lan:8080/v1/archive']); assert.deepEqual(seen.map(u => u.searchParams.get('apikey')), [null, null, 'abc', 'abc', null, null]);
    ok = false; const tools = makeTools(new Turn(sample(), '2027-03-01'), { op() {}, source() {} }) as any, run = () => tools.get_weather.execute({ lat: 23, lng: 120, startDate: '2027-08-02', days: 1 }, {}), n = seen.length; assert.match(await run(), /不用再查/); assert.match(await run(), /不用再查/); assert.equal(seen.length, n + 1, '第二次不用再問');
    const was = config.weather; config.weather = undefined; assert.equal('get_weather' in makeTools(new Turn(sample(), '2027-03-01'), { op() {}, source() {} }), false); config.weather = was;
  } finally { globalThis.fetch = real; console.warn = warn; }
});
test('Docker 建得起來：打包會讀的檔，.dockerignore 都有放行。少一個，更新的人就停在舊版', () => {
  const file = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), pass = file('.dockerignore').split('\n').filter(l => l.startsWith('!')).map(l => l.slice(1)), used = [...file('vite.config.ts').matchAll(/'((?:docs|skill)\/[\w./-]+|THIRD_PARTY_NOTICES\.md)'/g)].map(m => m[1]);
  assert.ok(used.length >= 4); for (const f of used) { assert.ok(file(f).length > 100); assert.ok(pass.some(p => f === p || f.startsWith(p + '/')), f); }
});

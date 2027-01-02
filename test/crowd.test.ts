// 一台主機很多人用：一個人不能拖住大家，被請出去的人不能再改，旅伴毀不掉建立的人留著的東西
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { act, applyOp, sum, type Op, type Trip } from '../shared/trip.ts';
import { mockLLM, sample, type Mock, type Step } from './mock-llm.ts';
import { mailbox, type Mailbox } from './mailbox.ts';
import { spot, tourSite } from './tour-site.ts';

let llm: Mock, box: Mailbox, app: Awaited<ReturnType<typeof import('../server/app.ts').createApp>>, db: import('../server/db.ts').DB, tickets: import('../server/ticket.ts').Tickets;
before(async () => {
  llm = await mockLLM([], { fallback: () => ({ text: '好。' }) }); box = await mailbox(); Object.assign(process.env, { MAIL_USER: 'trip@example.com', MAIL_PASS: 'x', MAIL_HOST: '127.0.0.1:' + box.port, LLM_BASE_URL: llm.url, LLM_MODELS: 'm', OSRM_URL: 'off', NOMINATIM_URL: 'off', LOGIN: 'required', DAILY_SIGNUPS: '0' });
  const { openDB } = await import('../server/db.ts'); db = openDB(':memory:'); app = await (await import('../server/app.ts')).createApp({ db, dir: ':memory:' }); tickets = (await import('../server/ticket.ts')).makeTickets(db);
});
test.after(() => { box.close(); return llm.close(); });

type Me = { cookie: string; id: string; email: string }; const at = 'http://app.test', wait = (ms: number) => new Promise(r => setTimeout(r, ms)); let n = 0;
const raw = (me: Me | null, method: string, path: string, body?: unknown, ip = '10.0.4.1') => app.fetch(new Request(at + path, { method, headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(body instanceof ReadableStream && { 'content-length': '900' }), origin: at, 'x-forwarded-for': ip, ...(me && { cookie: me.cookie }) }, ...(body !== undefined && { body: body instanceof ReadableStream ? body : typeof body === 'string' ? body : JSON.stringify(body), duplex: 'half' }) } as RequestInit));
async function call(me: Me | null, method: string, path: string, body?: unknown, ip?: string) { const r = await raw(me, method, path, body, ip), text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* 不是 JSON */ } return { status: r.status, json, text }; }
async function signUp(name: string): Promise<Me> { const email = `c${++n}@example.com`, r = await raw(null, 'POST', '/api/auth/mail-in', { token: tickets.give(email).token }, '10.0.5.' + n), me = { cookie: r.headers.get('set-cookie')!.split(';')[0], id: '', email }; await call(me, 'POST', '/api/me', { name }); return { ...me, id: (await call(me, 'GET', '/api/me')).json.user.id }; }
/** 小明建一份，小美進來一起編 */
async function pair(id: string, trip: unknown = sample()) { const ming = await signUp('小明'), mei = await signUp('小美'); await call(ming, 'PUT', '/api/trips/' + id, { trip }); const { links } = (await call(ming, 'POST', `/api/trips/${id}/share`, { role: 'edit' })).json; assert.equal((await call(mei, 'POST', '/api/join/' + links.edit.token)).json.id, id); return { ming, mei, url: '/api/trips/' + id }; }
const theme = (t: Trip, i: number, theme: string) => { const op = { set: 'day', n: i + 1, value: { ...structuredClone(t.days[i]), theme } } as Op; act(t, op); return op; };
/** 花了多少毫秒的 CPU */
const ms = async (f: () => Promise<unknown>) => { const t = process.cpuUsage(); await f(); const x = process.cpuUsage(t); return (x.user + x.system) / 1000; };
const slot = (i: number, len = 60) => ({ name: 's' + i, period: 'morning', time: '09:00–10:00', lat: 23 + i / 1000, lng: 120.2, review: 'x'.repeat(len) }), big = (days: number, slots: number, len?: number) => ({ title: 'big', startDate: '2027-01-01', days: Array.from({ length: days }, (_, d) => ({ theme: 'd' + d, slots: Array.from({ length: slots }, (_, i) => slot(i, len)) })) });

test('送到一半才被移除：改不了、記不了帳，也拿不到新的邀請連結', async () => {
  const { ming, mei, url } = await pair('held-one'), held: { end(): void; done: Promise<{ status: number; text: string }> }[] = [];
  for (const [how, path, body] of [['POST', '/ops', { base: 1, ops: [{ set: 'title', value: '被移除的人改的' }] }], ['POST', '/money', { rows: [{ k: 'cost', id: 'evil', name: '亂記', amt: 9, cur: 'TWD', date: '2027-01-01', by: mei.id, to: [mei.id], m: 1 }] }], ['PUT', '/chat', { messages: [] }], ['POST', '/share', { role: 'edit' }]] as const) {
    const s = new TextEncoder().encode(JSON.stringify(body)); let end = () => {}; const slow = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(s.slice(0, 5)); end = () => { c.enqueue(s.slice(5)); c.close(); }; } }); held.push({ end, done: call(mei, how, url + path, slow) });
  }
  await wait(50); assert.equal((await call(ming, 'DELETE', `${url}/people/${mei.id}`)).status, 200); for (const h of held) { h.end(); const r = await h.done; assert.equal(r.status, 404, r.text); assert.doesNotMatch(r.text, /token/); }
  assert.equal((await call(ming, 'GET', url)).json.trip.title, sample().title); assert.ok(!(await call(ming, 'GET', url + '/money')).json.rows.some((r: any) => r.id === 'evil')); assert.equal((await call(ming, 'GET', url + '/share')).json.links.edit, undefined);
});
test('送到一半斷掉、不是 JSON、包了幾千層的：不收，原本的都還在', async () => {
  const { ming, url } = await pair('cut-one'); await call(ming, 'PUT', url + '/chat', { messages: [{ id: 'a', role: 'user', parts: [{ type: 'text', text: '台南' }] }] });
  const broken = () => new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('{"messages":[')); setTimeout(() => c.error(new Error('斷線')), 20); } }), deep = `{"base":1,"ops":[{"set":"title","value":${'['.repeat(20_000)}${']'.repeat(20_000)}}]}`, err = console.error, said: unknown[] = []; console.error = (...x) => said.push(x);
  for (const path of ['/chat', '/ops', '/money', '/share', '']) for (const body of [broken(), '', '[1]', '{"messages":[']) assert.equal((await call(ming, ['/chat', ''].includes(path) ? 'PUT' : 'POST', url + path, body)).status, 400, path); assert.equal((await call(ming, 'POST', url + '/ops', deep)).status, 400); console.error = err; assert.deepEqual(said, [], '是他送的東西怪，不用記');
  const f = (await call(ming, 'GET', url)).json; assert.equal(f.messages.length, 1); assert.equal(f.rev, 1);
});
test('很大的行程：一次改兩百個還算得完，一直改就請他等；復原、整份換掉、超長的欄位名不會卡住大家', async () => {
  const me = await signUp('大明'), url = '/api/trips/huge-one', small = { days: [{ theme: 'a', slots: [] }] }, ops = Array.from({ length: 200 }, (_, i) => (i % 2 ? { reset: true, value: small, on: 'x' } : { set: 'title', value: 'a' + i }));
  assert.equal((await call(me, 'PUT', url, { trip: big(40, 60, 200) })).status, 413, '太大的不收'); assert.equal((await call(me, 'PUT', url, { trip: big(40, 45) })).status, 200);
  assert.ok((await ms(() => call(me, 'POST', url + '/ops', { base: 1, ops }))) < 4000); assert.equal((await call(me, 'POST', url + '/ops', { base: 1, ops })).status, 429, '大的一個算好幾個');
  const you = await signUp('小小'), at2 = '/api/trips/tiny-one'; await call(you, 'PUT', at2, { trip: small }); const stale = Array.from({ length: 199 }, () => ({ reset: true, value: small, on: 'x' }));
  for (const [what, body] of [['先塞超大的再復原兩百次', { base: 1, ops: [{ reset: true, value: big(40, 60, 1000) }, ...stale] }], ['每塞一天就夾一個對不上的復原', { base: 1, ops: big(36, 70, 900).days.flatMap(value => [{ insert: 'day', n: 1, value }, stale[0]]) }], ['超長的欄位名', { base: 1, ops: [{ set: 'day', n: 1, value: { slots: [{ ['k'.repeat(900_000)]: 1 }] } }] }]] as const) assert.ok((await ms(() => call(you, 'POST', at2 + '/ops', body))) < 1000, what);
  // 存著的很小，送來的很大：中間套的都是大的，要照大的算次數
  const he = await signUp('小大'), at3 = '/api/trips/tiny-two', swell = { base: 1, ops: [{ reset: true, value: big(40, 45) }, ...ops.slice(0, 198), { reset: true, value: small }] }; await call(he, 'PUT', at3, { trip: small }); assert.equal((await call(he, 'POST', at3 + '/ops', swell)).status, 200); assert.equal((await call(he, 'POST', at3 + '/ops', swell)).status, 429);
  for (let i = 0; i < 3; i++) assert.equal((await call(await signUp('路人' + i), 'POST', '/api/trips/sync', { known: {} })).status, 200);
});

test('每一句都塞滿日子、月份、第幾天的大行程：改一次出發日、拿掉一天都要看過全部的字，一直改也不會卡住大家', async () => {
  const day = { slots: [slot(1)] }, move = (i: number) => ({ set: 'startDate', value: i % 2 ? '2027-03-12' : '2027-08-02' }), swap = (i: number) => (i % 2 ? { insert: 'day', n: 2, value: day } : { remove: 'day', n: 2 });
  for (const [who, text, op] of [['日明', '3/12 去程、', move], ['月明', '三月到', move], ['週明', '週六下午場、', move], ['天明', '第 3 天晚上煙火，第 1–4 天住那霸。', move], ['日拿', '3/12 去程、', swap], ['天拿', '第 3 天晚上煙火，第 1–4 天住那霸。', swap]] as [string, string, (i: number) => object][]) {
    const me = await signUp(who), url = '/api/trips/dates-' + me.id.slice(0, 6), t = { ...big(40, 30), startDate: '2027-03-12', tips: Array.from({ length: 20 }, () => text.repeat(90)) }; for (const d of t.days) for (const s of d.slots) s.review = text.repeat(20).slice(0, 110);
    assert.equal((await call(me, 'PUT', url, { trip: t })).status, 200); assert.ok((await ms(() => call(me, 'POST', url + '/ops', { base: 1, ops: Array.from({ length: 100 }, (_, i) => op(i)) }))) < 5000, who);
  }
});
test('打開行程就對一次觀光署的資料：再大的一份也很快；一直送就請他等，別人照樣能用', async t => {
  const { closeTour, openTour, tourReady } = await import('../server/tour.ts'), dir = mkdtempSync(join(tmpdir(), 'tour-')), site = await tourSite(Array.from({ length: 3000 }, (_, i) => spot(`景點${i}號`, [23 + i / 3000, 121], { ServiceStatus: i % 6 ? 1 : 3, Description: '因整修工程，2027年1月3日至2099年12月31日休館。', UpdateTime: new Date().toISOString() }))); t.after(async () => { await closeTour(); site.close(); rmSync(dir, { recursive: true, force: true }); }); openTour(site.url, dir, 3); assert.ok(await tourReady(20_000));
  const trip = (n: number, name = (i: number) => `景點${i}號`) => ({ startDate: '2027-02-01', days: Array.from({ length: 40 }, (_, d) => ({ slots: Array.from({ length: n }, (_, k) => ({ name: name(d * n + k), lat: 23 + (d * n + k) / 3000, lng: 121 })) })) }), me = await signUp('小開'), ask = (who: Me, body: unknown) => call(who, 'POST', '/api/tour', body);
  for (const [what, body] of [['四十天、每站都有公告', trip(15)], ['同一站寫幾百次', trip(16, () => '景點0號')], ['名字很長', trip(6, i => '某某國家森林遊樂區（步道）'.repeat(4) + i)]] as const) { let r: Awaited<ReturnType<typeof ask>>; assert.ok((await ms(async () => { r = await ask(me, body); })) < 1000, what); assert.equal(r!.status, 200, what); }
  let n = 0; while (n < 40 && (await ask(me, trip(15))).status === 200) n++; assert.ok(n > 3 && n < 20, String(n)); assert.equal((await ask(await signUp('路人'), trip(15))).status, 200); assert.equal((await ask(me, { days: [], x: 'x'.repeat(70_000) })).status, 413);
});
test('存進去就太大的，改小、刪掉還是可以', async () => {
  const me = await signUp('舊明'), t = applyOp(null, { reset: true, value: big(40, 60, 100) })!.trip; await call(me, 'PUT', '/api/trips/was-big', { trip: { days: [{ theme: 'a', slots: [] }] } }); db.prepare('update trip set data=? where id=?').run(JSON.stringify(t), 'was-big'); assert.ok(JSON.stringify(t).length > 300_000);
  assert.equal((await call(me, 'POST', '/api/trips/was-big/ops', { base: 1, ops: [{ remove: 'day', n: 1 }] })).status, 200); assert.equal((await call(me, 'POST', '/api/trips/was-big/ops', { base: 2, ops: [{ insert: 'day', n: 1, value: t.days[0] }, { insert: 'day', n: 1, value: t.days[0] }] })).status, 413);
});
test('以前存得下的大行程：復原、整份換掉、換回之前的樣子，都還做得到；再變大就不收', async () => {
  const me = await signUp('舊明'), t = applyOp(null, { reset: true, value: big(40, 60, 100) })!.trip, put = async (op: object) => (await call(me, 'POST', '/api/trips/old-big/ops', { base: 1, ops: [op] })).status; await call(me, 'PUT', '/api/trips/old-big', { trip: { days: [{ theme: 'a', slots: [] }] } }); db.prepare('update trip set data=? where id=?').run(JSON.stringify(t), 'old-big'); assert.ok(JSON.stringify(t).length > 300_000);
  assert.equal(await put({ reset: true, value: { ...t, title: 'b' }, on: sum(t) }), 200); assert.equal(await put({ reset: true, value: { ...t, title: 'c' } }), 200); assert.equal(await put({ reset: true, value: { ...t, title: 'c'.repeat(60) } }), 413); assert.equal((await call(me, 'GET', '/api/trips/old-big')).json.trip.title, 'c');
});
test('旅伴一站一站拿掉，每次都不到一半：他動手之前的那一份有留', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() }); const { ming, mei, url } = await pair('slow-wash'), now = async () => (await call(ming, 'GET', url)).json as { rev: number; trip: Trip }, send = async (who: Me, i: number, f: (s: any[]) => any[]) => { const { rev, trip } = await now(), op = { set: 'day', n: i + 1, value: { ...trip.days[i], slots: f(trip.days[i].slots) } } as Op; act(trip, op); assert.equal((await call(who, 'POST', url + '/ops', { base: rev, ops: [op] })).status, 200); };
  for (let i = 0; i < 6; i++) { await send(ming, i % 3, s => [...s, { name: '我查了很久的店' + i, period: 'evening', time: '20:00' }]); t.mock.timers.tick(60_000); }
  for (let i = 0; i < 3; i++) while ((await now()).trip.days[i].slots.length) { await send(mei, i, s => s.slice(0, -1)); t.mock.timers.tick(5000); }
  const { list } = (await call(ming, 'GET', url + '/past')).json, all = await Promise.all(list.map(async (x: any) => JSON.stringify((await call(ming, 'GET', `${url}/past/${x.at}`)).json.trip).split('我查了很久的店').length - 1)); assert.ok(all.includes(6), JSON.stringify([list, all]));
});
test('兩個人輪流改，十分鐘內旅伴又一站一站拿掉：換他動手之前的那一份有留；自己接著自己改的不用每次都留', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() }); const { ming, mei, url } = await pair('turn-wash'), now = async () => (await call(ming, 'GET', url)).json as { rev: number; trip: Trip }, mine = '我查了很久的店', send = async (who: Me, i: number, f: (s: any[]) => any[]) => { const { rev, trip } = await now(), op = { set: 'day', n: i + 1, value: { ...trip.days[i], slots: f(trip.days[i].slots) } } as Op; act(trip, op); assert.equal((await call(who, 'POST', url + '/ops', { base: rev, ops: [op] })).status, 200); t.mock.timers.tick(20_000); };
  const add = (name: string) => (s: any[]) => [...s, { name, period: 'evening', time: '20:00' }], count = (t: Trip) => JSON.stringify(t).split(mine).length - 1; await send(ming, 0, s => s.slice(0, -1)); await send(mei, 1, add('她隨手加的')); for (let i = 0; i < 5; i++) await send(ming, i % 3, add(mine + i)); assert.equal(count((await now()).trip), 5);
  for (let i = 0; i < 3; i++) while ((await now()).trip.days[i].slots.some(s => s.name!.startsWith(mine))) await send(mei, i, s => s.toSpliced(s.findLastIndex(y => y.name.startsWith(mine)), 1));
  const { list } = (await call(ming, 'GET', url + '/past')).json, all = await Promise.all(list.map(async (x: any) => count((await call(ming, 'GET', `${url}/past/${x.at}`)).json.trip))); assert.ok(all.includes(5), JSON.stringify([list, all])); assert.equal(all.length, 3, '他動手之前一份、她第一次動手之前一份、她第二次動手之前一份');
});
test('旅伴洗不掉：亂改幾十次、假裝是同一輪 AI、用復原清空，他動手之前的那一份都還在', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() }); const { ming, mei, url } = await pair('wash-one'); let k = 0;
  const now = async () => (await call(ming, 'GET', url)).json as { rev: number; trip: Trip }, send = async (who: Me, op: object) => { const x = await call(who, 'POST', url + '/ops', { base: (await now()).rev, ops: [op] }); assert.equal(x.status, 200, x.text); t.mock.timers.tick(200); return x.json; };
  const kept = async () => Promise.all((await call(ming, 'GET', url + '/past')).json.list.map(async (x: any) => { const { trip } = (await call(ming, 'GET', `${url}/past/${x.at}`)).json; return { by: x.by, theme: trip.days[0]?.theme as string }; })) as Promise<{ by: string; theme: string }[]>, day = async (name: string) => theme((await now()).trip, 0, name);
  for (let i = 0; i < 12; i++) await send(ming, { ...(await day('我的' + i)), k: `mineab${i + 10}:1` }); await send(mei, { ...(await day('她先改一點')), k: 'meiround:1' }); await send(ming, await day('我最後的樣子')); t.mock.timers.tick(11 * 60_000);
  // 接著同一輪的代號，整份清掉。少掉一大半的一定留
  await send(mei, { set: 'dayCount', value: 1, k: 'meiround:2' }); assert.ok((await kept()).some(x => x.theme === '我最後的樣子')); const full = (await now()).trip; await send(mei, { reset: true, value: { days: [] }, on: sum(full), k: 'meiround:3' }); assert.equal((await now()).trip.days.length, 0);
  for (let i = 0; i < 40; i++) await send(mei, { reset: true, value: { days: [{ theme: '亂' + i, slots: [{ name: 'x' }] }] }, k: 'junk' + k++ }); const all = await kept(); assert.equal(all.length, 20); assert.ok(all.filter(x => x.by === '小美').length <= 11, JSON.stringify(all)); assert.ok(all.some(x => x.theme === '我最後的樣子'), JSON.stringify(all)); assert.ok(all.filter(x => !x.by).length >= 9);
  // 旅伴在改的時候空間不夠，不能丟建立的人留的
  db.prepare('update past set data=zeroblob(2700000) where trip=? and at in (select at from past where trip=?1 order by at limit 20)').run('wash-one'); const x = await call(mei, 'POST', url + '/ops', { base: (await now()).rev, ops: [{ insert: 'day', n: 1, value: { theme: '長'.repeat(100), slots: [slot(1, 900)] } }] }); assert.equal(x.status, 413); assert.match(x.json.error, /建立這份行程的人/, '不是叫他刪自己的'); assert.equal((await call(ming, 'GET', url + '/past')).json.list.length, 20);
  assert.equal((await call(ming, 'POST', url + '/ops', { base: (await now()).rev, ops: [{ insert: 'day', n: 1, value: { theme: '長'.repeat(100), slots: [slot(1, 900)] } }] })).status, 200, '他自己改的時候才丟');
});
test('清空之後請 AI 重寫：寫到一半的樣子不留', async () => {
  const { ming, url } = await pair('half-one'), put = async (ops: object[]) => call(ming, 'POST', url + '/ops', { base: 1, ops }), days = async () => (await call(ming, 'GET', url + '/past')).json.list.map((x: any) => x.days); await put([{ reset: true }]); assert.deepEqual(await days(), [3]); db.prepare('delete from past where trip=?').run('half-one');
  for (let i = 1; i < 4; i++) await put([{ insert: 'day', n: i, value: { theme: '第' + i, slots: [slot(i)] }, k: `rewrite1:${i}` }]); assert.deepEqual(await days(), []); await put([{ set: 'title', value: '自己改的' }]); assert.deepEqual(await days(), [3], '寫完之後自己動手，才留 AI 寫好的');
});
test('帳本：刪掉的不佔位子；滿了講出來、整批都不收；卡片不能換種類，也不能佔走別人的預算、匯率', async () => {
  const { ming, mei, url } = await pair('book-one'), cost = (id: string, more = {}) => ({ k: 'cost', id, name: '晚餐', amt: 100, cur: 'TWD', date: '2027-01-01', by: ming.id, to: [ming.id], m: 1, ...more }), push = (who: Me, rows: object[]) => call(who, 'POST', url + '/money', { rows }), rows = async (who: Me) => (await call(who, 'GET', url + '/money')).json.rows as any[];
  const full = db.prepare('insert into money (trip, id, n, user, mine, shown, m, data) values (?,?,1,?,0,1,1,?)'); for (let i = 0; i < 2990; i++) full.run('book-one', 'old' + i, mei.id, i < 2900 ? null : JSON.stringify(cost('old' + i)));
  assert.equal((await push(ming, [cost('new-one')])).status, 200); assert.ok((await rows(mei)).some(r => r.id === 'new-one'), '刪掉的只剩代號，不佔位子');
  for (let i = 0; i < 2900; i++) db.prepare('update money set data=? where trip=? and id=?').run(JSON.stringify(cost('old' + i)), 'book-one', 'old' + i); const many = Array.from({ length: 30 }, (_, i) => cost('more' + i)), over = await push(ming, many); assert.equal(over.status, 413); assert.match(over.json.error, /太多筆/); assert.ok(!(await rows(ming)).some(r => /^more/.test(r.id)), '整批都不收，畫面上才知道還沒存');
  assert.equal((await push(ming, [cost('old1', { amt: 5 }), { id: 'old2', gone: true, m: 2 }])).status, 200, '滿了還是能改、能刪');
  await push(mei, [cost(ming.id, { mine: true, by: mei.id, m: 9e15 }), { k: 'cap', id: 'cap:' + ming.id, amt: 1, mine: true, m: 1 }, cost('rate:JPY', { mine: true, by: mei.id }), cost('cap:x')]);
  const mine = await rows(ming); assert.equal(mine.find(r => r.id === ming.id)?.k, 'who', '名字的卡片不能變成別的'); for (const id of ['rate:JPY', 'cap:x', 'cap:' + ming.id]) assert.ok(![...mine, ...(await rows(mei))].some(r => r.id === id), id);
  await push(ming, [{ k: 'cap', id: 'cap:' + ming.id, amt: 5000, mine: true, m: 1 }, { k: 'rate', id: 'rate:JPY', cur: 'JPY', rate: 0.2, date: '2027-01-01', m: 1 }]); assert.deepEqual((await rows(ming)).filter(r => /^(cap|rate):/.test(r.id)).map(r => r.k).sort(), ['cap', 'rate']);
});
test('旅伴只給自己看的帳記再多，也塞不滿大家那一本：別人看不到，也沒辦法幫他刪', async () => {
  const { ming, mei, url } = await pair('book-two'), cost = (id: string, by: string, more = {}) => ({ k: 'cost', id, name: '晚餐', amt: 100, cur: 'TWD', date: '2027-01-01', by, to: [by], m: 1, ...more }), push = async (who: Me, rows: object[]) => (await call(who, 'POST', url + '/money', { rows })).status, add = db.prepare('insert into money (trip, id, n, user, mine, shown, m, data) values (?,?,1,?,1,0,1,?)');
  for (let i = 0; i < 3000; i++) add.run('book-two', 'hers' + i, mei.id, JSON.stringify(cost('hers' + i, mei.id, { mine: true }))); assert.equal(await push(ming, [cost('coffee', ming.id)]), 200); assert.equal(await push(ming, [cost('secret', ming.id, { mine: true })]), 200);
  assert.equal(await push(mei, [cost('hers-more', mei.id, { mine: true })]), 413, '她自己的滿了'); assert.equal(await push(mei, [cost('ours', mei.id)]), 200, '大家的還記得進去'); assert.equal(await push(mei, [cost('hers1', mei.id, { mine: true, amt: 5 })]), 200);
});
test('記了又刪、刪了又記：留下的空殼也算空間，不會越積越多，每次存檔都要數半天', async () => {
  const { ming, url } = await pair('husk-one'), add = db.prepare('insert into money (trip, id, n, user, mine, shown, m, data) values (?,?,1,?,0,1,1,null)'), cost = (id: string) => ({ k: 'cost', id, name: '晚餐', amt: 100, cur: 'TWD', date: '2027-01-01', by: ming.id, to: [ming.id], m: 1 }), push = (rows: object[]) => call(ming, 'POST', url + '/money', { rows });
  assert.equal((await push([cost('first')])).status, 200); db.exec('begin'); for (let i = 0; i < 53_000; i++) add.run('husk-one', 'husk' + i, ming.id); db.exec('commit'); const over = await push([cost('second')]); assert.equal(over.status, 413); assert.match(over.json.error, /存滿了/);
  assert.equal((await push(Array.from({ length: 400 }, (_, i) => ({ id: 'none' + i, gone: true, m: 9 })))).status, 200); assert.equal(db.prepare("select count(*) n from money where id like 'none%'").get()!.n, 0, '滿了就不再幫忙記不認得的，不然空間還是會被塞爆'); assert.equal((await push([{ id: 'first', gone: true, m: 9 }])).status, 200, '滿了還是能刪'); assert.equal((await push([{ id: 'first', gone: true, m: 10 }])).status, 200);
});
test('開著不收的分頁：堆太多就斷掉；改很大的只講有新的，不把內容塞給每個人', async () => {
  const { ming, mei, url } = await pair('live-one', big(20, 20, 200)), open = async (who: Me) => { const r = await raw(who, 'GET', url + '/live?cid=x' + ++n); let text = '', over = false; const reader = r.body!.getReader(), go = (async () => { const d = new TextDecoder(); for (;;) { const x = await reader.read().catch(() => ({ done: true, value: undefined })); if (x.done) break; text += d.decode(x.value); } over = true; })(); return { get text() { return text; }, get over() { return over; }, stop: () => reader.cancel().then(() => go) }; };
  const a = await open(mei); await call(ming, 'POST', url + '/ops', { base: 1, ops: Array.from({ length: 10 }, (_, i) => ({ set: 'day', n: i + 1, value: { theme: '新的', slots: Array.from({ length: 50 }, (_, k) => slot(k, 200)) } })) }); await wait(50); const ops = /event: ops\ndata: (.*)/.exec(a.text)?.[1]; assert.equal(JSON.parse(ops!).ops, null); assert.ok(a.text.length < 5000); await a.stop();
  // 一直不收：旁邊的人照樣用，主機不會一直幫他留著
  const stuck = await raw(mei, 'GET', url + '/live?cid=stuck'); let rev = (await call(ming, 'GET', url)).json.rev; for (let i = 0; i < 40; i++) rev = (await call(ming, 'POST', url + '/ops', { base: rev, ops: [{ set: 'day', n: 1, value: { theme: '第' + i, slots: Array.from({ length: 60 }, (_, k) => slot(k, 800)) } }] })).json.rev ?? rev; await wait(50);
  let got = 0; const reader = stuck.body!.getReader(); for (const t0 = Date.now(); Date.now() - t0 < 3000;) { const x = await Promise.race([reader.read(), wait(500).then(() => null)]); if (!x) break; if (x.done) { got = -got; break; } got += x.value.length; } assert.ok(Math.abs(got) < 1_500_000, String(got));
});
test('分享頁：一直改、換著位址來開，一分鐘只重排到一個量。沒改過的、別人的照樣打得開', async () => {
  const { ming, url } = await pair('page-one'), you = await signUp('別人'), share = async (who: Me, at: string) => '/t/' + (await call(who, 'POST', at + '/share', { role: 'view' })).json.links.view.token, mine = await share(ming, url), look = async (path: string, i: number) => (await call(null, 'GET', path, undefined, `10.6.${i >> 8}.${i & 255}`)).status;
  await call(you, 'PUT', '/api/trips/page-two', { trip: sample() }); const yours = await share(you, '/api/trips/page-two'); let ok = 0; for (let i = 0; i < 200; i++) { db.prepare("update trip set rev=rev+1 where id='page-one'").run(); if ((await look(mine, i)) === 200) ok++; } assert.ok(ok > 100 && ok <= 151, String(ok));
  assert.equal(await look(mine, 999), 429); assert.equal(await look(yours, 999), 200); for (let i = 0; i < 300; i++) assert.equal(await look(yours, i), 200, '同一版的不用重排');
});
test('很多份的分幾次給：每次不超過幾 MB，照著一直要就拿得齊', async () => {
  const me = await signUp('多明'), trip = applyOp(null, { reset: true, value: big(40, 30, 100) })!.trip, data = JSON.stringify(trip), add = db.prepare("insert into trip (id, owner, rev, data, at) values (?,?,1,?,1)"); for (let i = 0; i < 25; i++) add.run('many-' + String(i).padStart(3, '0'), me.id, data);
  const known: Record<string, [number, number]> = {}; let rounds = 0; for (;;) { const r = await call(me, 'POST', '/api/trips/sync', { known }); rounds++; assert.equal(r.json.list.length, 25, '有哪些一次就講完'); assert.ok(r.text.length < 4_000_000, String(r.text.length)); for (const x of r.json.recs) known[x.id] = [x.rev, x.chatAt]; if (!r.json.more) break; assert.ok(rounds < 20); }
  assert.equal(Object.keys(known).length, 25); assert.ok(rounds > 1); const file = await call(me, 'GET', '/api/me/data'); assert.equal(file.json.trips.length, 25); assert.equal(file.json.app, 'TripCraft'); assert.equal(file.json.trips[24].trip.days.length, 40);
});
test('一直讀很大的、同一個人開很多分頁：照大小算次數，不會把主機佔滿；平常的大小不受影響', async () => {
  const me = await signUp('讀明'), you = await signUp('平常'), url = '/api/trips/read-one', big2 = big(40, 45), talk = Array.from({ length: 58 }, (_, i) => ({ id: 'm' + i, role: i % 2 ? 'assistant' : 'user', parts: [{ type: 'text', text: '台南好玩'.repeat(3900) }] })), times = async (who: Me, path: string, max: number) => { let n = 0; while (n < max && (await call(who, 'GET', path)).status === 200) n++; return n; };
  await call(me, 'PUT', url, { trip: big2 }); assert.equal((await call(me, 'PUT', url + '/chat', { messages: talk })).status, 200); const n = await times(me, url, 100); assert.ok(n > 5 && n < 40, String(n)); await call(you, 'PUT', '/api/trips/read-two', { trip: sample() }); assert.equal(await times(you, '/api/trips/read-two', 200), 200);
  const book = await signUp('帳明'), at2 = '/api/trips/read-book'; await call(book, 'PUT', at2, { trip: sample() }); const add = db.prepare('insert into money (trip, id, n, user, mine, shown, m, data) values (?,?,1,?,0,1,1,?)'); for (let i = 0; i < 2900; i++) add.run('read-book', 'old' + i, book.id, JSON.stringify({ id: 'old' + i, m: 1, k: 'cost', name: '晚餐', amt: 100, cur: 'TWD', date: '2027-01-01', by: book.id, to: [book.id] })); db.prepare("update trip set money=1 where id='read-book'").run();
  const all = await times(book, at2 + '/money', 100); assert.ok(all > 5 && all < 40, String(all));
  // 對話合在一起也要整份讀、整份回，送來的再小都一樣
  const chat = await signUp('合明'), at3 = '/api/trips/read-chat/chat'; await call(chat, 'PUT', '/api/trips/read-chat', { trip: sample() }); await call(chat, 'PUT', at3, { messages: talk }); let ok = 0; while (ok < 200 && (await call(chat, 'PUT', at3, { messages: [talk[0]], seen: 0 })).status === 200) ok++; assert.ok(ok > 5 && ok < 100, String(ok));
});
test('去地圖上查幾點開：照幾處算，一個人查太多就請他等，不會把大家排隊的那一條佔滿', async () => {
  const a = await signUp('小明'), b = await signUp('小美'), list = Array.from({ length: 8 }, (_, i) => ({ name: `店${i}`, lat: 23, lng: 120.2 })), ask = (me: Me | null, x: unknown = list) => call(me, 'POST', '/api/proof', { city: '台南', list: x }); assert.equal((await ask(null)).status, 401); assert.equal((await ask(a, [...list, ...list])).status, 400, '一次最多八處');
  for (let i = 0; i < 15; i++) assert.equal((await ask(a)).status, 200, String(i)); const no = await ask(a, list.slice(0, 1)); assert.equal(no.status, 429); assert.match(no.json.error, /等十分鐘/); assert.equal((await ask(b)).status, 200, '別人照樣查得到');
});
test('查天氣：同一帶的人共用一份，不會一直打出去；一個人亂要很多地方就請他等，已經有的照樣給', async t => {
  const a = await signUp('天明'), b = await signUp('天美'), real = globalThis.fetch; let asked = 0; t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = (async (u: string | URL, o?: RequestInit) => { if (!/open-meteo/.test(String(u))) return real(u, o); asked++; return Response.json({ daily: { time: ['2027-01-01'], temperature_2m_max: [26], temperature_2m_min: [18], precipitation_sum: [0], wind_gusts_10m_max: [20] }, hourly: { time: [], precipitation_probability: [] } }); }) as typeof fetch;
  const spot = (i: number) => `${(i * 0.05).toFixed(2)},120.00`, ask = (me: Me | null, from: number, n = 12) => call(me, 'POST', '/api/sky', { at: Array.from({ length: n }, (_, i) => spot(from + i)) });
  assert.equal((await ask(null, 0)).status, 401); assert.equal((await ask(a, 0, 13)).status, 400, '一次最多十二個地方'); const one = await ask(a, 0); assert.equal(one.status, 200); assert.equal(Object.keys(one.json.sky).length, 12); assert.ok(Math.abs(one.json.now - one.json.sky[spot(0)].at) < 5000); assert.equal(asked, 12);
  for (let i = 0; i < 30; i++) assert.equal((await ask(b, 0)).status, 200); assert.equal(asked, 12, '別人問過的不用再打出去，也不算次數');
  for (let i = 1; i < 10; i++) assert.equal((await ask(a, i * 12)).status, 200, String(i)); const no = await ask(a, 120); assert.equal(no.status, 429); assert.match(no.json.error, /晚點再查/); assert.equal((await ask(a, 0)).status, 200); assert.equal((await ask(b, 120)).status, 200, '別人照樣查得到'); assert.equal(asked, 132);
});
test('查天氣：一個人用不光整個網站一天的量；那邊沒回應的時候沒打出去，就不算次數', async t => {
  const a = await signUp('天亮'), b = await signUp('天黑'), c = await signUp('天晴'), real = globalThis.fetch; let asked = 0, down = false; t.after(() => { globalThis.fetch = real; }); t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  globalThis.fetch = (async (u: string | URL, o?: RequestInit) => { if (!/open-meteo/.test(String(u))) return real(u, o); asked++; return down ? new Response('', { status: 503 }) : Response.json({ daily: { time: ['2027-01-01'], temperature_2m_max: [26], temperature_2m_min: [18], precipitation_sum: [0], wind_gusts_10m_max: [20] }, hourly: { time: [], precipitation_probability: [] } }); }) as typeof fetch;
  let k = 0; const ask = async (me: Me) => { const r = await call(me, 'POST', '/api/sky', { at: Array.from({ length: 12 }, () => `${((++k % 1000) * 0.05).toFixed(2)},${(-60 + Math.floor(k / 1000)).toFixed(2)}`) }); return r.status === 200 ? Object.keys(r.json.sky).length : r.status; }, hours = async (me: Me, n: number) => { for (let i = 0; i < n * 6; i++) { for (let j = 0; j < 10; j++) await ask(me); t.mock.timers.tick(601_000); } };
  await hours(a, 2); assert.equal(asked, 396, '一天四百格'); assert.equal(await ask(a), 429); assert.equal(await ask(b), 12, '別人照樣查得到'); t.mock.timers.tick(86_400_000); assert.equal(await ask(a), 12, '隔天又可以了');
  down = true; asked = 0; assert.equal(await ask(c), 0); for (let i = 0; i < 100; i++) assert.equal(await ask(c), 0); assert.equal(asked, 12, '剛才沒回應，先不打出去'); down = false; t.mock.timers.tick(301_000); assert.equal(await ask(c), 12);
});
test('很多人共用一個位址（手機網路、活動現場）：一個接一個登入都進得來；一直要信又不登入的才擋', async () => {
  const at2 = '10.5.5.5', join = async (i: number) => { const email = `cafe${i}@example.com`; if ((await call(null, 'POST', '/api/login', { email }, at2)).status !== 200) return false; return (await raw(null, 'POST', '/api/auth/mail-in', { email, code: box.last(email)!.code }, at2)).status === 200; };
  for (let i = 0; i < 38; i++) assert.ok(await join(i), '第 ' + i + ' 個'); let sent = 0; for (let i = 0; i < 60; i++) if ((await call(null, 'POST', '/api/login', { email: `fake${i}@example.com` }, at2)).status === 200) sent++; assert.equal(sent, 40); assert.equal((await call(null, 'POST', '/api/login', { email: 'else@example.com' }, '10.5.5.6')).status, 200);
});
test('不認識的人拿別人的信箱一直要登入信：用掉的是自己的份，他本人照樣收得到', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() }); const me = await signUp('信明'), ask = (ip: string) => call(null, 'POST', '/api/login', { email: me.email }, ip); let ok = 0;
  for (let i = 0; i < 25; i++) { t.mock.timers.tick(31_000); if ((await ask('10.9.9.9')).status === 200) ok++; } assert.equal(ok, 10); t.mock.timers.tick(31_000); assert.equal((await ask('10.8.8.8')).status, 200, '本人在別的地方，還是收得到');
  // 一戶人家的 IPv6 有兩百多段，換著用還是同一戶。被擋掉的那次沒寄信，不能讓本人以為剛寄過
  for (let i = 0; i < 60; i++) { t.mock.timers.tick(31_000); await ask(`2001:b011:1:2${(i % 100) + 10}::5`); } t.mock.timers.tick(31_000); assert.equal((await ask('2001:b011:1:2ff::5')).status, 429); const had = box.all.length, mine = await ask('10.8.8.9'); assert.equal(mine.status, 200); assert.equal(box.all.length, had + 1, '真的寄了一封新的');
});
test('客人用不了，監控看得到：登入信連續三封寄不出去、AI 連續三次沒寫出東西、今天的額度用完；好了自己變回來', async () => {
  const { config } = await import('../server/config.ts'), all = async (path = '/healthz/all') => { const r = await raw(null, 'GET', path); return `${r.status} ${await r.text()}`; }, mail = (i: number) => call(null, 'POST', '/api/login', { email: `pulse${i}@example.com` }, '10.7.7.' + i), me = await signUp('小監');
  const ask = (script: Step[] = []) => { llm.script = script; return call(me, 'POST', '/api/chat', { messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: '嗨' }] }], trip: sample() }); }, said: string[] = [], quiet = async (f: () => Promise<void>) => { const { error, warn } = console; console.error = () => {}; console.warn = (...x) => { if (!/只有數字/.test(x[0])) said.push(x.join(' ')); }; try { await f(); } finally { Object.assign(console, { error, warn }); } };
  await quiet(async () => {
    assert.equal(await all(), '200 ok'); box.nobody = true; for (const i of [1, 2, 3]) { const r = await mail(i); assert.equal(r.status, 400); assert.match(r.json.error, /看一下有沒有打錯/); } box.nobody = false; assert.equal(await all(), '200 ok', '他的信箱打錯，不是我們壞了');
    assert.equal(said.length, 3); for (const x of said) { assert.match(x, /5\.1\.1/, '還是記一行：每個人都這樣的話，就不是他們打錯'); assert.doesNotMatch(x, /pulse/); }
    box.say = '450 4.1.8 <trip@example.com>: Sender address rejected: Domain not found'; for (const i of [11, 12, 13]) { assert.equal(await all(), '200 ok'); assert.equal((await mail(i)).status, 502, '寄信的網域壞了，不能說是他打錯'); } box.say = ''; assert.equal(await all(), '503 bad: mail'); assert.equal((await mail(14)).status, 200); assert.equal(await all(), '200 ok');
    box.locked = true; for (const i of [4, 5, 6]) { assert.equal(await all(), '200 ok'); assert.equal((await mail(i)).status, 502); } box.locked = false; assert.equal(await all(), '503 bad: mail'); assert.equal(await all('/healthz'), '200 ok', '重開救不了它'); assert.equal((await mail(7)).status, 200); assert.equal(await all(), '200 ok');
    for (let i = 0; i < 3; i++) { assert.equal(await all(), '200 ok'); await ask([{ status: 401, text: 'Invalid API key' }]); } assert.equal(await all(), '503 bad: ai'); await ask(); assert.equal(await all(), '200 ok');
    config.dailyTotal = 1; assert.equal(await all(), '503 bad: quota'); config.dailyTotal = 0; assert.equal(await all(), '200 ok');
  });
});

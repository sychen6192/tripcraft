import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { act, applyOp, sum, type Op, type Trip } from '../shared/trip.ts';
import { mailbox, type Mailbox } from './mailbox.ts';
import { mockLLM, sample, type Mock } from './mock-llm.ts';

let llm: Mock, box: Mailbox, app: { fetch(r: Request, env?: any): Response | Promise<Response> }, db: import('../server/db.ts').DB;
before(async () => {
  llm = await mockLLM([], { fallback: () => ({ text: '好。' }) }); box = await mailbox();
  Object.assign(process.env, { MAIL_USER: 'trip@example.com', MAIL_PASS: 'x', MAIL_HOST: '127.0.0.1:' + box.port, LLM_BASE_URL: llm.url, OSRM_URL: 'off', NOMINATIM_URL: 'off', TRUST_TAILSCALE: '1', SIGNUP_CODE: '巷口', DAILY_LIMIT: '3', SHARE_URL: 'https://share.example', LINE_CLIENT_ID: 'line-id', LINE_CLIENT_SECRET: 'line-secret' });
  const { openDB } = await import('../server/db.ts'); db = openDB(':memory:');
  app = await (await import('../server/app.ts')).createApp({ db, dir: ':memory:' });
});
test.after(() => { box.close(); return llm.close(); });

type Who = { cookie?: string; headers?: Record<string, string> };
const at = 'http://app.test';
async function call(me: Who, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const r = await app.fetch(new Request(at + path, { method, headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(method !== 'GET' && { origin: at }), ...(me.cookie && { cookie: me.cookie }), ...me.headers, ...extra }, ...(body !== undefined && { body: JSON.stringify(body) }) }));
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* 不是 JSON */ }
  return { status: r.status, json, text, headers: r.headers };
}
let n = 0; const ip = () => ({ 'x-forwarded-for': '10.0.0.' + ++n });
/** 收信、按連結。回來的是登入之後的 cookie */
async function mailIn(email: string, o: { code?: string; join?: string } = { code: '巷口' }): Promise<Who> {
  const r = await call({}, 'POST', '/api/login', { email, ...o }, ip()); assert.equal(r.status, 200, r.text);
  const go = await call({}, 'POST', '/api/auth/mail-in', { email, code: box.last(email)!.code }, ip()); assert.equal(go.status, 200, go.text); return { cookie: go.headers.get('set-cookie')!.split(';')[0] };
}
async function signUp(name: string, o?: { code?: string; join?: string }): Promise<Who> { const me = await mailIn(`u${n}@example.com`, o); assert.equal((await call(me, 'POST', '/api/me', { name })).status, 200); return me; }
const day = (i: number) => { const { date, ...d } = structuredClone(sample().days[i]); return d; };

test('帳號：註冊碼不對開不了、信也不寄；登入後看得到自己是誰，別的網站送來的不收', async () => {
  for (const code of [undefined, 'x']) { const no = await call({}, 'POST', '/api/login', { email: 'x@example.com', code }, ip()); assert.equal(no.status, 403); assert.equal(no.json.code, 'NEED_CODE'); } assert.equal(box.last('x@example.com'), undefined);
  assert.equal((await call({}, 'GET', '/api/me')).json.user, null);
  const ming = await mailIn('ming@example.com'); assert.deepEqual((({ name, email }) => ({ name, email }))((await call(ming, 'GET', '/api/me')).json.user), { name: 'ming', email: 'ming@example.com' });
  assert.equal((await call(ming, 'POST', '/api/me', { name: ' 小明 ' })).status, 200); assert.equal((await call(ming, 'POST', '/api/me', { name: ' ' })).status, 400); assert.equal((await call(ming, 'GET', '/api/me')).json.user.name, '小明'); assert.equal((await call({}, 'POST', '/api/me', { name: '路人' })).status, 401);
  assert.equal((await call(ming, 'POST', '/api/trips/sync', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call({}, 'POST', '/api/trips/sync', {})).status, 401);
  assert.equal((await call({}, 'POST', '/api/auth/sign-out', {}, { cookie: ming.cookie! })).status, 200); assert.equal((await call(ming, 'GET', '/api/me')).json.user, null, '登出了');
  const twice = await call({}, 'POST', '/api/auth/sign-out', {}); assert.deepEqual([twice.status, twice.headers.get('set-cookie')], [200, null], '沒登入的又說一次：不能叫瀏覽器清 cookie，晚到的話清到的是剛登入的'); const li = await mailIn('ming@example.com'), on = async (w: Who) => (await call(w, 'GET', '/api/me')).json.on; assert.ok(await on(li)); assert.equal(await on(li), await on(li), '同一次登入，每個分頁問到的一樣'); const next = await mailIn('ming@example.com'); assert.notEqual(await on(next), await on(li), '又登入一次就換一個'); assert.match((await call(li, 'POST', '/api/auth/sign-out', {})).headers.get('set-cookie')!, /session_token=;.*Max-Age=0/, '真的登入著的才清');
});
test('登入信：連結和數字都能用，重寄是同一組；猜錯五次作廢，過期要重寄', async () => {
  const lan = { 'x-forwarded-host': '192.168.1.20:8787' }, to = 'mei@example.com', post = (o: object, h = ip()) => call({}, 'POST', '/api/auth/mail-in', o, h);
  assert.equal((await call({}, 'POST', '/api/login', { email: ' Mei@Example.com ', code: '巷口' }, { ...lan, origin: 'http://192.168.1.20:8787', ...ip() })).status, 200); const a = box.last(to)!;
  assert.equal(a.subject, '登入 TripCraft：' + a.code); assert.ok(a.link.startsWith('http://192.168.1.20:8787/#in='), a.text); assert.match(a.html, new RegExp(`href="http://192.168.1.20:8787/#in=${a.token}"`)); assert.ok(a.html.includes(a.code));
  const soon = await call({}, 'POST', '/api/login', { email: to, code: '巷口' }, ip()); assert.ok(soon.json.wait > 0 && soon.json.wait <= 30); assert.equal(box.all.filter(m => m.to === to).length, 1, '剛寄過就不再寄，信箱裡那封還能用');
  for (const o of [{ token: a.token }, { token: a.token }, { email: to, code: a.code }]) assert.equal((await post(o)).status, 200, '電腦按過了，手機上再按一次也要能用');
  for (let i = 0; i < 5; i++) assert.equal((await post({ email: to, code: !i ? '１２３４５６' : '000000' === a.code ? '111111' : '000000' })).json.code, 'CODE_BAD', '全形的也只是打錯，不是主機壞掉'); assert.equal((await post({ email: to, code: a.code })).json.code, 'CODE_OLD', '猜太多次，對的也不行了'); assert.equal((await post({ email: 'nobody@example.com', code: '123456' })).json.code, 'CODE_OLD');
  db.prepare('update login set until=1 where email=?').run(to); assert.equal((await post({ token: a.token })).json.code, 'LINK_OLD');
  for (const path of ['sign-up/email', 'sign-in/email', 'get-session', 'change-email']) assert.equal((await call({}, 'POST', '/api/auth/' + path, { email: to, password: 'correct horse', name: 'x' })).status, 404, path);
  const { makeTickets } = await import('../server/ticket.ts'), t = makeTickets(db), one = t.give('a@b.co'); assert.deepEqual(t.give('a@b.co').code, one.code);
});
test('登入信：網址是別人亂填的，就只寄數字，而且畫面和紀錄都說得出來；寄不出去會說', async () => {
  const warn = console.warn, told: string[] = []; console.warn = (...x) => told.push(x.join(' ')); const link = async (host: string) => (await call({}, 'GET', '/api/config', undefined, { 'x-forwarded-host': host })).json.login.link;
  for (const host of ['evil.example', '10.0.0.1.evil.example', '100.1.2.3']) { const to = `v${++n}@example.com`; assert.equal((await call({}, 'POST', '/api/login', { email: to, code: '巷口' }, { 'x-forwarded-host': host, origin: 'http://' + host, ...ip() })).status, 200); const m = box.last(to)!; assert.equal(m.link, '', host); assert.doesNotMatch(m.html, /href/); assert.match(m.code, /^\d{6}$/); assert.equal(await link(host), false, '畫面才不會叫人去按不存在的連結'); }
  console.warn = warn; assert.equal(told.length, 3); assert.match(told[0], /沒有連結.*evil\.example.*PUBLIC_URL/); assert.doesNotMatch(told.join(), /@example\.com/, '紀錄裡不要有信箱'); assert.equal(await link('192.168.1.20:8787'), true);
  for (const email of ['x', 'a@b', 'a b@c.co', 'a@b.co\r\nBcc: c@d.co', 'line@line.invalid', 'a@b.co,c@d.co']) assert.equal((await call({}, 'POST', '/api/login', { email, code: '巷口' }, ip())).status, 400, email);
  box.locked = true; const log = console.error, said: string[] = []; console.error = (...x) => said.push(x.join(' ')); const r = await call({}, 'POST', '/api/login', { email: 'late@example.com', code: '巷口' }, ip()); box.locked = false; console.error = log; assert.equal(r.status, 502); assert.match(r.json.error, /寄不出去/); assert.match(said.join(), /信箱或密碼不對/);
  assert.equal((await call({}, 'POST', '/api/login', { email: 'late@example.com', code: '巷口' }, ip())).status, 200); assert.ok(box.last('late@example.com'), '剛才沒寄成的不算，馬上可以再寄');
});
test('存檔和同步：只回傳比手上新的；別人看不到、也改不到', async () => {
  const ming = await signUp('小明'), mei = await signUp('小美');
  assert.deepEqual((await call(ming, 'PUT', '/api/trips/trip-one', { trip: sample() })).json, { rev: 1 }); assert.equal((await call(ming, 'PUT', '/api/trips/trip-one', { trip: sample() })).status, 409);
  await call(ming, 'PUT', '/api/trips/trip-one/chat', { messages: [{ id: 'a', role: 'user', parts: [{ type: 'text', text: '台南' }] }], chips: ['再鬆一點'] });
  const s = (await call(ming, 'POST', '/api/trips/sync', { known: {} })).json; assert.equal(s.list[0].role, 'owner'); assert.equal(s.recs[0].trip.days.length, 3); assert.equal(s.recs[0].messages[0].parts[0].text, '台南');
  assert.deepEqual((await call(ming, 'POST', '/api/trips/sync', { known: { 'trip-one': [1, s.recs[0].chatAt] } })).json.recs, [], '沒變的不重傳');
  for (const [m, p, b] of [['GET', '', undefined], ['POST', '/ops', { base: 1, ops: [{ set: 'title', value: '偷改' }] }], ['DELETE', '', undefined], ['POST', '/share', { role: 'view' }], ['GET', '/share', undefined], ['GET', '/live', undefined]] as const) assert.equal((await call(mei, m, '/api/trips/trip-one' + p, b)).status, 404, m + p);
  assert.equal((await call(ming, 'GET', '/api/trips/trip-one')).json.trip.title, sample().title);
  assert.equal((await call(ming, 'PUT', '/api/trips/bad id!', { trip: sample() })).status, 400); assert.equal((await call(ming, 'PUT', '/api/trips/trip-two', { trip: { days: 'x' } })).status, 400);
});
test('對話：兩台同時都在聊就合在一起，不會蓋掉；送壞的不收，原本的還在', async () => {
  const ming = await signUp('小明'), say = (id: string, text = id) => ({ id, role: 'user', parts: [{ type: 'text', text }] }), put = (body: object) => call(ming, 'PUT', '/api/trips/two-talk/chat', body), ids = async () => (await call(ming, 'POST', '/api/trips/sync', { known: {} })).json.recs[0].messages.map((m: any) => m.id + ':' + m.parts[0].text).join();
  await call(ming, 'PUT', '/api/trips/two-talk', { trip: sample() }); const a = (await put({ messages: [say('a')], seen: 0 })).json; assert.equal(a.messages, undefined);
  const b = (await put({ messages: [say('a'), say('b')], seen: a.at })).json; assert.ok(b.at > a.at); assert.equal(b.messages, undefined, '看過最新的，直接換掉');
  const c = (await put({ messages: [say('a', '改過'), say('c')], seen: a.at })).json; assert.ok(c.at > b.at); assert.deepEqual(c.messages.map((m: any) => m.id), ['a', 'b', 'c'], '別台多聊的還給他'); assert.equal(await ids(), 'a:改過,b:b,c:c');
  for (const bad of [{}, { messages: 'x' }, { messages: null, seen: c.at }]) assert.equal((await put(bad)).status, 400); assert.equal(await ids(), 'a:改過,b:b,c:c');
  assert.equal((await put({ messages: [say('z')] })).status, 200); assert.equal(await ids(), 'z:z', '改版前就開著的頁面不會說它看過哪一版，照舊換掉');
});
test('對話超過六十則以後，兩台都在聊：新講的接在後面，主機早就丟掉的舊話不會又跑回來，別台聊的也不會被擠掉', async () => {
  const ming = await signUp('小明'), url = '/api/trips/long-talk', run = (who: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: who + (i + 1), role: 'user', parts: [{ type: 'text', text: who }] })), put = async (messages: object[], seen: number) => (await call(ming, 'PUT', url + '/chat', { messages: messages.slice(-60), seen })).json, ids = async () => (await call(ming, 'GET', url)).json.messages.map((m: any) => m.id) as string[]; await call(ming, 'PUT', url, { trip: sample() });
  for (const [more, left] of [[10, 10], [60, 58]]) {
    const old = run('舊', 60), { at } = await put(old, 9e15); await put([...old, ...run('手機', more)], at); const x = await put([...old, ...run('電腦', 2)], at), now = await ids();
    assert.equal(now.length, 60); assert.deepEqual(now.slice(-left - 2), [...run('手機', more).slice(-left).map(m => m.id), '電腦1', '電腦2']); assert.deepEqual(x.messages.map((m: any) => m.id), now);
  }
  await put(run('這台', 4), 9e15); await put(run('那台', 4), 0); assert.deepEqual(await ids(), [...run('這台', 4), ...run('那台', 4)].map(m => m.id), '一開始就各聊各的，都留');
});
test('旁邊的分頁換人登入了，它還不知道：不能拿新的那個人的身分去改、去刪', async () => {
  const ming = await signUp('小明'), mei = await signUp('小美'), id = async (w: Who) => (await call(w, 'GET', '/api/me')).json.user.id as string, [m, e] = [await id(ming), await id(mei)]; await call(ming, 'PUT', '/api/trips/not-hers', { trip: sample() });
  for (const [how, path, body] of [['DELETE', '', undefined], ['POST', '/ops', { base: 1, ops: [{ set: 'title', value: '改' }] }], ['PUT', '/chat', { messages: [] }], ['GET', '/live?me=' + e, undefined]] as const) { const r = await call(ming, how, '/api/trips/not-hers' + path, body, path.includes('me=') ? {} : { 'x-me': e }); assert.equal(r.status, 401, how + path); }
  assert.equal((await call(ming, 'POST', '/api/trips/not-hers/ops', { base: 1, ops: [{ set: 'title', value: '改' }] }, { 'x-me': m })).json.rev, 2); assert.equal((await call(ming, 'GET', '/api/me', undefined, { 'x-me': e })).json.user.id, m, '問「我是誰」照實回答，它才知道換人了');
});
test('一起改：依到達順序套用，落後的人拿到整份，開著的人即時收到', async () => {
  const ming = await signUp('小明'), mei = await signUp('小美'); await call(ming, 'PUT', '/api/trips/trip-co', { trip: sample() });
  const { token } = (await call(ming, 'POST', '/api/trips/trip-co/share', { role: 'edit' })).json.links.edit; assert.ok(token.length >= 24);
  assert.equal((await call({}, 'POST', '/api/join/' + token)).status, 401); assert.equal((await call(mei, 'POST', '/api/join/' + token)).json.id, 'trip-co'); assert.equal((await call(mei, 'POST', '/api/join/' + 'x'.repeat(24))).status, 404);
  const live = await app.fetch(new Request(at + '/api/trips/trip-co/live?cid=mei', { headers: { cookie: mei.cookie! } })), reader = live.body!.pipeThrough(new TextDecoderStream()).getReader(); let heard = '';
  const until = async (s: string) => { while (!heard.includes(s)) { const r = await reader.read(); if (r.done) assert.fail('提早斷線：' + heard); heard += r.value; } };
  await until('event: people');
  const a = await call(ming, 'POST', '/api/trips/trip-co/ops', { base: 1, cid: 'ming', ops: [{ set: 'title', value: '台南慢慢走' }] }); assert.deepEqual(a.json, { rev: 2 });
  await until('台南慢慢走'); assert.match(heard, /"by":"小明"/);
  const b = await call(mei, 'POST', '/api/trips/trip-co/ops', { base: 1, cid: 'mei', ops: [{ set: 'day', n: 2, value: { ...day(1), theme: '小美改的' } }, { nonsense: 1 }] });
  assert.equal(b.json.rev, 3); assert.equal(b.json.trip.title, '台南慢慢走', '小美落後一版，要拿到小明的修改'); assert.equal(b.json.trip.days[1].theme, '小美改的');
  assert.equal((await call(mei, 'POST', '/api/trips/trip-co/ops', { base: 3, ops: [{ nonsense: 1 }] })).json.rev, 3, '認不得的修改不算一版');
  const twice = { base: 3, key: 'k1', ops: [{ insert: 'day', n: 1, value: day(0) }] }; await call(ming, 'POST', '/api/trips/trip-co/ops', twice); assert.equal((await call(ming, 'POST', '/api/trips/trip-co/ops', twice)).json.trip.days.length, 4, '舊版頁面整批一個代號，重送不會多插一天');
  // 共編的人不能刪掉別人的行程，只是自己離開；主人可以把人移除
  assert.equal((await call(mei, 'DELETE', '/api/trips/trip-co/people/x')).status, 403); await call(mei, 'DELETE', '/api/trips/trip-co'); await until('event: gone');
  assert.equal((await call(ming, 'GET', '/api/trips/trip-co')).status, 200); assert.equal((await call(mei, 'GET', '/api/trips/trip-co')).status, 404);
  await call(mei, 'POST', '/api/join/' + token); const id = (await call(mei, 'GET', '/api/me')).json.user.id; assert.equal((await call(ming, 'DELETE', '/api/trips/trip-co/people/' + id)).json.people.length, 1); assert.equal((await call(mei, 'GET', '/api/trips/trip-co')).status, 404);
  await call(ming, 'DELETE', '/api/trips/trip-co/share/edit'); assert.equal((await call(mei, 'POST', '/api/join/' + token)).status, 404, '收回之後就不能再加入');
});
test('同一個修改送幾次都只套一次：換一批送、主機重開都認得；舊的再送一次，蓋不掉後來改的', async () => {
  const me = await signUp('阿重'), url = '/api/trips/trip-twice', send = (...ops: object[]) => call(me, 'POST', url + '/ops', { base: 1, cid: 'a', ops }); await call(me, 'PUT', url, { trip: sample() });
  const plus = { insert: 'day', n: 4, value: day(0), k: 'k-plus' }, old = { set: 'day', n: 1, value: { ...day(0), theme: '先改的' }, k: 'k-old' }, late = { ...old, value: { ...day(0), theme: '後改的' }, k: 'k-late' };
  assert.deepEqual((await send(old)).json, { rev: 2 }); await send(late, plus); const r = (await send(old, plus, { set: 'title', value: '換個名字', k: 'k-title' })).json;
  assert.deepEqual([r.rev, r.trip.title, r.trip.days.length, r.trip.days[0].theme], [4, '換個名字', 4, '後改的'], '套過的略過，沒套過的照套，整份給回去對齊'); assert.deepEqual(r.trip && r.took, ['k-old', 'k-late', 'k-plus', 'k-title'], '整份裡已經有哪些也一起講'); assert.deepEqual((await call(me, 'GET', url)).json.took, r.took); assert.equal((await send(old, plus)).json.rev, 4, '全都套過了就不算一版');
  const { makeTrips } = await import('../server/trips.ts'), again = makeTrips(db), { owner } = again.get('trip-twice')!, write = (...ops: object[]) => again.write('trip-twice', ops as Op[], 'b', { id: owner, name: '阿重' }) as { rev: number; trip: { title: string; days: unknown[] } };
  assert.equal(write(plus).trip.days.length, 4, '主機重開過也認得');
  for (let i = 0; i < 6; i++) write(...Array.from({ length: 100 }, (_, j) => ({ set: 'title', value: `第 ${i * 100 + j} 版`, k: `t${i}-${j}` }))); const took = again.get('trip-twice')!.took.split(' '); assert.deepEqual([took.length, took.at(-1)], [500, 't5-99'], '只留最近的，不會越長越大');
  assert.equal(write({ set: 'title', value: '一', k: '有 空白' }, { set: 'title', value: '二', k: { a: 1 } }).trip.title, '二', '代號亂寫的當作沒有');
});
test('之前的樣子：請 AI 改的一輪留一份，AI 剛寫好的、自己改了一陣子的也留；換回去的時候現在這份也留著；旅伴看不到', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() }); const ming = await signUp('小明'), mei = await signUp('小美'), url = '/api/trips/trip-past'; await call(ming, 'PUT', url, { trip: sample() });
  await call(mei, 'POST', '/api/join/' + (await call(ming, 'POST', url + '/share', { role: 'edit' })).json.links.edit.token); let k = 0;
  const send = async (me: Who, ...ops: object[]) => { t.mock.timers.tick(1000); const r = await call(me, 'POST', url + '/ops', { base: 0, cid: 'a', ops: ops.map(o => ({ k: 'k' + ++k, ...o })) }); assert.equal(r.status, 200, r.text); return r.json.trip; };
  const list = async (me = ming) => (await call(me, 'GET', url + '/past')).json.list as { at: number; by: string; ai: boolean; days: number; stops: number }[], says = async () => (await list()).map(x => (x.ai ? 'AI' : x.by || '我')), old = async (i: number) => (await call(ming, 'GET', `${url}/past/${(await list())[i].at}`)).json.trip, act = (theme: string) => ({ set: 'day', n: 1, value: { ...day(0), theme } });
  await send(ming, { set: 'theme', value: 'tea' }, { set: 'brief', value: { people: 2 } }); assert.deepEqual(await says(), [], '換顏色、改人數不算');
  await send(ming, act('一')); await send(ming, act('二')); assert.deepEqual(await says(), ['我'], '自己連著改，只留動手之前那份'); assert.deepEqual([(await list())[0].days, (await list())[0].stops, (await old(0)).days[0].theme], [3, sample().days.flatMap((d: any) => d.slots).length, sample().days[0].theme]);
  await send(ming, { ...act('AI 寫的'), k: 'round-01:1' }); await send(ming, { set: 'title', value: '換個名字', k: 'round-01:2' }); assert.deepEqual(await says(), ['AI', '我'], '一輪一份'); assert.equal((await old(0)).days[0].theme, '二');
  await send(mei, act('小美改壞了')); await send(mei, act('又改')); assert.deepEqual(await says(), ['小美', 'AI', '我'], 'AI 剛寫好的也留'); assert.deepEqual([(await old(0)).days[0].theme, (await old(0)).title], ['AI 寫的', '換個名字']);
  t.mock.timers.tick(11 * 60_000); await send(ming, act('三')); assert.equal((await list()).length, 4, '隔一陣子再留一份');
  // 換回去、換錯了再換回來：現在這份都留著，一樣的不重複留
  const good = await old(1); assert.equal((await send(ming, { reset: true, value: good })).days[0].theme, 'AI 寫的'); assert.equal((await list()).length, 5); const mine = await old(0); assert.equal(mine.days[0].theme, '三'); await send(ming, { reset: true, value: mine }); await send(ming, { reset: true, value: good }); assert.deepEqual([(await list()).length, (await old(0)).days[0].theme, (await old(1)).days[0].theme], [5, '三', 'AI 寫的'], '一模一樣的只留一份，最上面是剛剛那份');
  await send(ming, act('清空前才改的')); await send(mei, { reset: true }); assert.deepEqual([(await list()).length, (await old(0)).days[0].theme], [6, '清空前才改的'], '整份清空的，剛留過也再留'); await send(ming, { reset: true, value: good });
  assert.equal((await call(mei, 'GET', url + '/past')).status, 403, '他邀人之前拿掉的東西可能在裡面'); assert.equal((await call(mei, 'GET', `${url}/past/${(await list())[0].at}`)).status, 403); assert.equal((await call(await signUp('路人'), 'GET', url + '/past')).status, 404); assert.equal((await call(ming, 'GET', url + '/past/123')).status, 404);
  for (let i = 0; i < 25; i++) await send(ming, { ...act('第 ' + i), k: `round-${i + 10}:1` }); assert.equal((await list()).length, 20); assert.equal((await old(0)).days[0].theme, '第 23');
  // 空間滿了，先丟的是這些，不是不讓他存
  db.prepare('update past set data=zeroblob(3000000) where trip=?').run('trip-past'); assert.equal((await send(ming, { set: 'title', value: '名字長一點也存得下，不會說滿了' })).title, '名字長一點也存得下，不會說滿了'); assert.ok((await list()).length <= 1);
  await send(ming, { ...act('最後'), k: 'round-99:1' }); assert.ok((await list()).length); await call(ming, 'DELETE', '/api/me'); assert.equal((await call(mei, 'GET', url)).json.role, 'owner'); assert.deepEqual(await list(mei), [], '帳號刪掉，行程留給旅伴，之前的樣子不給');
});
test('拿邀請連結的人不用註冊碼', async () => {
  const ming = await signUp('小明'); await call(ming, 'PUT', '/api/trips/trip-inv', { trip: sample() }); const { links } = (await call(ming, 'POST', '/api/trips/trip-inv/share', { role: 'edit' })).json;
  const friend = await signUp('朋友', { join: links.edit.token }); assert.equal((await call(friend, 'POST', '/api/join/' + links.edit.token)).json.id, 'trip-inv');
});
test('分享頁：不用登入、永遠是最新的、使用者寫的字不會變成程式、收回就看不到', async () => {
  const ming = await signUp('小明'), t = sample(); t.title = '台南"><script>alert(1)</script>'; await call(ming, 'PUT', '/api/trips/trip-sh', { trip: t });
  const { links } = (await call(ming, 'POST', '/api/trips/trip-sh/share', { role: 'view' })).json, url = '/t/' + links.view.token;
  const p = await call({}, 'GET', url); assert.equal(p.status, 200); assert.doesNotMatch(p.text, /<script>alert/); assert.match(p.text, /og:title/); assert.match(p.text, /https:\/\/share\.example\/t\//); assert.match(p.headers.get('content-security-policy')!, /default-src 'none'/); assert.match(p.text, /赤崁樓/);
  assert.match(p.text, /複製一份來改/); const out = { headers: { 'x-forwarded-host': 'share.example', 'x-forwarded-proto': 'https' } };
  assert.doesNotMatch((await call(out, 'GET', url)).text, /複製一份來改/, '從公開網址進來的人連不到 app，不放按了沒用的按鈕'); for (const path of ['/', '/api/config', '/api/me', '/healthz', '/t/../api/config']) assert.equal((await call(out, 'GET', path)).status, 404, '公開網址只能看分享頁：' + path);
  assert.equal((await call({ headers: { 'tailscale-funnel-request': '?1' } }, 'GET', '/api/config')).status, 404);
  assert.equal((await call({}, 'GET', url, undefined, { 'if-none-match': p.headers.get('etag')! })).status, 304);
  await call(ming, 'POST', '/api/trips/trip-sh/ops', { base: 1, ops: [{ set: 'title', value: '改過了' }] }); const q = await call({}, 'GET', url); assert.match(q.text, /改過了/); assert.notEqual(q.headers.get('etag'), p.headers.get('etag'));
  assert.equal((await call({}, 'GET', '/api/copy/' + links.view.token)).json.trip.title, '改過了'); assert.equal((await call(ming, 'POST', '/api/join/' + links.view.token)).status, 404, '只能看的連結不能拿來加入編輯');
  await call(ming, 'DELETE', '/api/trips/trip-sh/share/view'); assert.equal((await call({}, 'GET', url)).status, 404);
});
test('有人拿一堆假信箱來灌：新的人一天只寄這麼多封，已經有帳號的照樣收得到信', async t => {
  const { config } = await import('../server/config.ts'), old = `old${++n}@example.com`, ask = (email: string) => call({}, 'POST', '/api/login', { email, code: '巷口' }, ip()); await mailIn(old); t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 40_000 }); config.dailySignups = 3; const sent = box.all.length;
  const got = []; for (let i = 0; i < 5; i++) got.push((await ask(`flood${++n}@example.com`)).status); assert.deepEqual(got, [200, 200, 200, 429, 429]); const late = `flood${++n}@example.com`; assert.match((await ask(late)).json.error, /今天新加入的人太多了/); assert.equal((await ask(old)).status, 200); assert.equal(box.all.length, sent + 4);
  config.dailySignups = 0; assert.equal((await ask(late)).json.wait, 30, '沒寄成的不算剛寄過'); assert.ok(box.last(late));
});
test('PUBLIC_URL 漏寫 https:// 也要能用，不然信裡的按鈕按了沒反應；亂填的啟動時就說', async () => {
  const { site } = await import('../server/config.ts');
  for (const [a, b] of [['trip.example.com', 'https://trip.example.com'], [' https://trip.example.com/ ', 'https://trip.example.com'], ['http://trip.example.com', 'http://trip.example.com'], ['192.168.1.20:8787', 'http://192.168.1.20:8787'], ['box.tail1.ts.net:8443', 'https://box.tail1.ts.net:8443'], ['', undefined], [undefined, undefined]] as const) assert.equal(site(a, 'PUBLIC_URL'), b, a);
  for (const x of ['我的網站 com', 'https://', 'http:']) assert.throws(() => site(x, 'PUBLIC_URL'), /PUBLIC_URL 不是網址/, x);
});
test('Tailscale：自動登入，中文名字解得開；從 Cloudflare 進來的標頭不信；搶先用這個信箱的人要讓出來', async () => {
  const ts = { headers: { 'tailscale-user-login': 'Chen@example.com', 'tailscale-user-name': '=?utf-8?q?=E9=99=B3=E5=B0=8F=E6=98=8E?=' } };
  const me = (await call(ts, 'GET', '/api/me')).json; assert.equal(me.user.name, '陳小明'); assert.equal(me.auto, true);
  assert.equal((await call({ headers: { ...ts.headers, 'cf-ray': '1' } }, 'GET', '/api/me')).json.user, null);
  assert.equal((await call(ts, 'PUT', '/api/trips/trip-ts', { trip: sample() })).status, 200);
  // 在外面收信登入，看到的是同一批行程
  const { makeTickets } = await import('../server/ticket.ts');
  assert.equal((await call(await mailIn('chen@example.com', {}), 'POST', '/api/trips/sync', {})).json.list[0].id, 'trip-ts'); await call(ts, 'POST', '/api/me', { name: '阿明' }); assert.equal((await call(ts, 'GET', '/api/me')).json.user.name, '阿明');
  const old = await mailIn('lin@example.com'); db.prepare('update "user" set emailVerified=0 where email=?').run('lin@example.com'); // 以前用密碼開的帳號，沒證明過信箱是他的
  await call({ headers: { 'tailscale-user-login': 'lin@example.com', 'tailscale-user-name': 'Lin' } }, 'GET', '/api/me'); assert.equal((await call(old, 'GET', '/api/me')).json.user, null, '先註冊的那個人要被登出');
  // 在終端機刪掉的（另一個程式改的資料庫），不能還當成是他
  const gone = (await call(ts, 'GET', '/api/me')).json.user.id; db.prepare('delete from "user" where id=?').run(gone); const again = (await call(ts, 'GET', '/api/me')).json.user.id; assert.ok(again && again !== gone);
  const was = await mailIn('wang@example.com'); db.prepare('update "user" set emailVerified=0 where email=?').run('wang@example.com'); const now = { cookie: (await call({}, 'POST', '/api/auth/mail-in', { token: makeTickets(db).give('wang@example.com').token }, ip())).headers.get('set-cookie')!.split(';')[0] }; assert.equal((await call(was, 'GET', '/api/me')).json.user, null); assert.equal((await call(now, 'GET', '/api/me')).json.user.email, 'wang@example.com');
});
test('每天的次數上限、還有共編時看得到誰在用 AI', async () => {
  const ming = await signUp('小明'), ask = { messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: '嗨' }] }], trip: sample() };
  for (let i = 0; i < 3; i++) assert.equal((await call(ming, 'POST', '/api/chat', ask)).status, 200); const r = await call(ming, 'POST', '/api/chat', ask); assert.equal(r.status, 429); assert.match(r.json.error, /3 次用完/);
  // 沒登入的看位址。自己寫的 x-forwarded-for 不能拿來換身分
  const guest = async (peer: string, said: string) => { const r = await app.fetch(new Request(at + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': said }, body: JSON.stringify(ask) }), { incoming: { socket: { remoteAddress: peer } } }); await r.text(); return r.status; };
  for (const [peer, said] of [['203.0.113.9', (i: number) => '10.9.9.' + i], ['::ffff:127.0.0.1', (i: number) => `10.8.8.${i}, 198.51.100.7`]] as const) { const got: number[] = []; for (let i = 0; i < 4; i++) got.push(await guest(peer, said(i))); assert.deepEqual(got, [200, 200, 200, 429], peer); }
  assert.equal(await guest('127.0.0.1', '198.51.100.8'), 200, '換一個人就重算');
  assert.equal((await call(await signUp('小美'), 'POST', '/api/chat', ask)).status, 200, '每個人分開算');
});
test('排隊：一次一個，後面的知道前面有幾個，取消會讓出位置', async () => {
  const { makeGate } = await import('../server/gate.ts'), enter = makeGate(1), told: string[] = [], stop = new AbortController();
  const a = await enter(() => {}); const b = enter(n => told.push('b' + n)), c = enter(n => told.push('c' + n), stop.signal), d = enter(n => told.push('d' + n)); assert.deepEqual(told, ['b1', 'c2', 'd3']);
  stop.abort(); await assert.rejects(c); assert.deepEqual(told.slice(3), ['b1', 'd2']); a(); a(); const done = await b; assert.equal(told.at(-1), 'd1'); done(); (await d)(); assert.equal(typeof (await enter(() => assert.fail('空的就不用排'))), 'function');
});
test('主機從備份還原過：刪掉的、移除的講得出來，其他沒有的是它忘了', async () => {
  const ming = await signUp('還明'), mei = await signUp('還美'), put = (id: string) => call(ming, 'PUT', '/api/trips/' + id, { trip: sample() }), sync = async (me: Who, ...ids: string[]) => (await call(me, 'POST', '/api/trips/sync', { known: Object.fromEntries(ids.map(x => [x, [9, 9]])) })).json, code = async (me: Who, id: string) => { const r = await call(me, 'GET', '/api/trips/' + id); return [r.status, r.json.code]; };
  for (const id of ['back-one', 'back-del', 'back-lost']) await put(id); const { token } = (await call(ming, 'POST', '/api/trips/back-one/share', { role: 'edit' })).json.links.edit; await call(mei, 'POST', '/api/join/' + token); const who = (await call(mei, 'GET', '/api/me')).json.user.id;
  await call(ming, 'DELETE', '/api/trips/back-del'); db.prepare('delete from trip where id=?').run('back-lost'); // 還原之後就是這樣：那一列不在，也沒有刪掉的紀錄
  const s = await sync(ming, 'back-one', 'back-del', 'back-lost', 'never-seen'); assert.deepEqual(s.lost, ['back-lost', 'never-seen']); assert.ok(s.era > 0); assert.deepEqual([await code(ming, 'back-del'), await code(ming, 'back-lost')], [[404, undefined], [404, 'LOST']]);
  await call(ming, 'DELETE', '/api/trips/back-one/people/' + who); assert.deepEqual([(await sync(mei, 'back-one')).lost, await code(mei, 'back-one')], [[], [404, undefined]], '被移除的不是忘了'); const again = (await call(ming, 'POST', '/api/trips/back-one/share', { role: 'edit' })).json.links.edit.token; await call(mei, 'POST', '/api/join/' + again); db.prepare('delete from member where trip=?').run('back-one'); assert.deepEqual((await sync(mei, 'back-one')).lost, ['back-one'], '又加入過，之前移除的就不算');
  await put('back-del'); db.prepare('delete from trip where id=?').run('back-del'); assert.deepEqual((await sync(ming, 'back-del')).lost, ['back-del'], '又傳上來過，之前刪掉的就不算');
  // 清空重排的是另一份：別台手上舊的不能蓋回來。忘了的補上來時講看過第幾版，別台更新的才補得回來
  await put('back-new'); await call(ming, 'DELETE', '/api/trips/back-new'); await put('back-new'); await call(ming, 'PUT', '/api/trips/back-lost', { trip: sample(), seen: 5 }); const c = await sync(ming, 'back-new', 'back-lost'); assert.deepEqual([c.back, c.lost], [['back-lost'], []]);
});
test('主機從備份還原過：比較新的那台整份補回來，還原之後別人改的疊上去；復原、整份換掉、號碼亂來的', async () => {
  const ming = await signUp('補明'), url = '/api/trips/mend-one', T = 2 ** 20, name = (title: string, ...more: string[]) => { const t = { ...sample(), title }; t.days[0].slots.push(...more.map(n => ({ start: '20:00', name: n }))); return t; };
  const send = async (base: number, ...ops: object[]) => (await call(ming, 'POST', url + '/ops', { base, cid: 'a', ops })).json, now = async () => (await call(ming, 'GET', url)).json as { rev: number; trip: Trip }, stops = (t: Trip) => t.days[0].slots.map(s => s.name ?? '').filter(n => /^站/.test(n)).sort().join(), plus = (t: Trip, n: string) => { const d = structuredClone(t.days[0]); d.slots.push({ start: '21:00', name: n } as never); const op = { set: 'day', n: 1, value: d } as Op; act(t, op); return op; };
  // 主機在第 1 版，手機看過第 8 版。先不收，請他把整份送回來；他還沒送的跟在後面，已經算進去的不會套兩次
  await call(ming, 'PUT', url, { trip: sample() }); const late = { set: 'title', value: '晚到的', k: 'late' }, a = await send(8, late); assert.deepEqual([a.back, a.trip, (await now()).trip.title], [true, undefined, sample().title]); assert.equal((await call(ming, 'GET', url + '?base=8')).json.back, true);
  const b = await send(8, { reset: true, value: name('第 8 版'), seen: 8, k: 'w8' }, { ...late, in: 'w8' }); assert.deepEqual([b.rev, b.back, b.trip.title], [9, undefined, '第 8 版']); const c = await send(6, { reset: true, value: name('第 6 版'), seen: 6, k: 'w6' }, { set: 'title', value: '第 6 版的人改的', k: 'l6', in: 'w6' }); assert.deepEqual([c.rev, c.trip.title], [10, '第 6 版的人改的'], '已經有更新的，舊的那份不收，他沒送的照樣套'); assert.equal((await send(12, { reset: true, value: 'x', seen: 12 })).rev, 10, '不是行程的不收');
  // 用備份檔還原的：版號跳到現在，跟以前的分得開
  const restore = () => db.prepare("update trip set back=rev, redo='', rev=? where id='mend-one'").run(Math.floor(Date.now() / 1000) * T); restore(); const r0 = (await now()).rev; assert.ok(r0 > 1e12); const back = async (n: number) => (await call(ming, 'POST', '/api/trips/sync', { known: { 'mend-one': [n, 0] } })).json.back.length; assert.deepEqual([await back(10), await back(11), await back(r0)], [0, 1, 0]);
  const x = await send(r0, { ...plus((await now()).trip, '站甲'), k: 'p1' }); assert.equal(x.rev, r0 + 1); // 還原之後有人先加了一站，還加了一天
  await send(x.rev, { insert: 'day', n: 4, value: { theme: '多一天', slots: [{ start: '09:00', name: '海邊' }] }, k: 'p2' }); const d = await send(13, { reset: true, value: name('第 13 版', '站乙'), seen: 13, k: 'w13' }, { ...plus(name('第 13 版'), '站乙'), k: 'p3', in: 'w13' }); assert.deepEqual([d.trip.title, stops(d.trip), d.trip.days.length], ['第 13 版', '站乙,站甲', 4]);
  const e = await send(15, { reset: true, value: name('第 15 版', '站丙'), seen: 15, k: 'w15' }); assert.deepEqual([e.trip.title, stops(e.trip), e.trip.days.length, await back(14), await back(16)], ['第 15 版', '站丙,站乙,站甲', 4, 0, 1], '更新的那台後來才打開，前面補的、改的都還在');
  // 還原之前送到了、回應掉在路上：別人補回來的那份已經有了，他再送一次也不會多一天
  const twice = { insert: 'day', n: 5, value: { theme: '又一天', slots: [] }, k: 'p0' }, y = await send(16, { reset: true, value: applyOp(e.trip, twice as Op)!.trip, seen: 16, has: ['p0', 'p1', 'p2', 'p3', 7], k: 'w16' }); assert.deepEqual([stops(y.trip), y.trip.days.length], ['站丙,站乙,站甲', 5]); assert.equal((await send(14, twice)).trip.days.length, 5);
  // 復原只退一步，之後補回來的不會又把它加回去
  const before = (await now()).trip, f = await send(y.rev, { ...plus(before, '站丁'), k: 'p4' }), after = (await now()).trip; assert.equal(stops(after), '站丁,站丙,站乙,站甲'); await send(f.rev, { reset: true, value: before, on: sum(after), k: 'u4' }); const g = await send(17, { reset: true, value: name('第 17 版', '站戊'), seen: 17, k: 'w17' }); assert.equal(stops(g.trip), '站乙,站戊,站甲');
  // 整份換掉以後就以主機這份為準。比較新的那台還是要請它送回來，收在「之前的樣子」，他沒送的照樣套
  const past = async () => (await call(ming, 'GET', url + '/past')).json.list as { at: number }[];
  await send(g.rev, { reset: true, value: name('換掉了'), k: 'all' }); assert.equal(await back(17), 0); assert.equal(await back(99), 1); assert.equal((await send(99, { set: 'theme', value: 'sea', k: 'z' })).back, true);
  const y99 = await send(99, { reset: true, value: name('第 99 版'), seen: 99, k: 'w99' }, { set: 'title', value: '第 99 版的人改的', k: 'z99', in: 'w99' }); assert.deepEqual([y99.trip.title, stops(y99.trip), y99.took.includes('w99'), await back(99)], ['第 99 版的人改的', '', false, 0]); assert.ok((await Promise.all((await past()).map(async x => (await call(ming, 'GET', `${url}/past/${x.at}`)).json.trip.title))).includes('第 99 版'));
  // 號碼亂來的灌不爆
  const h = await send(1, { reset: true, value: name('亂來的'), seen: 1e300 }); assert.ok(h.rev <= (Date.now() / 1000 + 1) * T); assert.equal((await call(ming, 'GET', url + '/past')).json.list.length, 8, '整份換掉七次，換掉前的都留著，加上第 99 版那份');
});
test('主機從備份還原過：兩個分頁都把同一個還沒送的「加一天」算進去、各自補一整份，還是只多一天', async () => {
  const ming = await signUp('雙明'), url = '/api/trips/mend-two', T = 2 ** 20, name = (t: Trip, title: string): Trip => ({ ...structuredClone(t), title }), day = { insert: 'day', n: 4, value: { theme: '多一天', slots: [{ start: '09:00', name: '海邊' }] }, k: 'd1' }, more = applyOp(sample(), day as Op)!.trip;
  const send = async (base: number, ...ops: object[]) => { const { trip } = (await call(ming, 'POST', url + '/ops', { base, cid: 'a', ops })).json; return [trip.title, trip.days.length, trip.days.filter((d: any) => d.theme === '多一天').length]; };
  await call(ming, 'PUT', url, { trip: sample() }); db.prepare("update trip set back=rev, redo='', rev=? where id='mend-two'").run(Math.floor(Date.now() / 1000) * T); assert.deepEqual(await send(8, { reset: true, value: name(more, '第 8 版'), seen: 8, k: 'w8', with: ['d1'] }, { ...day, in: 'w8' }), ['第 8 版', 4, 1]);
  // 旁邊的分頁看過更新的一版，手上也有同一個。整份很大的話，跟在後面的會分開送
  assert.deepEqual(await send(12, { reset: true, value: name(more, '第 12 版'), seen: 12, k: 'w12', with: ['d1'] }), ['第 12 版', 4, 1]); assert.deepEqual(await send(12, { ...day, in: 'w12' }), ['第 12 版', 4, 1]);
  // 又一台更新的，它沒有那一天：要疊上去，也只有一次
  assert.deepEqual(await send(20, { reset: true, value: name(sample(), '第 20 版'), seen: 20, k: 'w20' }), ['第 20 版', 4, 1]);
});
test('備份：一天一份、只留最近的；資料庫重開還在；整份換掉和中途失敗', async () => {
  const { backup, era, openDB, together } = await import('../server/db.ts'), dir = mkdtempSync(join(tmpdir(), 'tc-')), d = openDB(dir), first = era(d);
  for (let i = 1; i <= 16; i++) await backup(d, dir, { day: `2026-12-${String(i).padStart(2, '0')}` }); await backup(d, dir, { day: '2026-12-16' }); const files = readdirSync(join(dir, 'backup')); assert.equal(files.length, 14); assert.equal(files.sort()[0], 'tripcraft-2026-12-03.db'); assert.match(readFileSync(join(dir, 'backup', files[0])).subarray(0, 15).toString(), /SQLite/);
  d.exec("insert into used (who, day, n) values ('a','2026-12-01',2)"); assert.throws(() => together(d, () => { d.exec("update used set n=9"); throw new Error('x'); })); d.close(); const x = openDB(dir); assert.equal(x.prepare('select n from used').get()!.n, 2); assert.ok(first); assert.equal(era(x), first, '重開還是同一個'); x.close();
  const back = mkdtempSync(join(tmpdir(), 'tc-')); copyFileSync(join(dir, 'backup', files[0]), join(back, 'tripcraft.db')); const y = openDB(back); assert.ok(era(y)); assert.notEqual(era(y), first, '拿備份來用，代號要換'); y.close();
  assert.equal(applyOp(sample(), { reset: true, value: { days: [day(0)], title: '復原' } })!.trip.title, '復原'); const { Turn } = await import('../shared/trip.ts'); assert.deepEqual(new Turn(null).guard({ reset: true, value: { days: [] } } as Op), { reset: true }, '模型不能整份換掉');
});
test('關掉服務：資料都寫回主檔，不會留在暫存檔裡；剛啟動、備份還在抄的時候關也一樣', async () => {
  const { openDB } = await import('../server/db.ts'), dir = mkdtempSync(join(tmpdir(), 'tc-')), big = openDB(dir); big.exec("create table pad (x text); with recursive n(i) as (select 1 union all select i+1 from n where i<1500) insert into pad select hex(zeroblob(10000)) from n"); big.close(); // 三十 MB，抄得久一點
  const p = spawn(process.execPath, ['server/index.ts'], { cwd: new URL('..', import.meta.url), env: { ...process.env, PORT: '0', DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
  await once(p.stdout, 'data'); assert.ok(readdirSync(dir).includes('tripcraft.db-wal')); p.kill('SIGTERM'); assert.deepEqual(await once(p, 'exit'), [0, null]);
  assert.deepEqual(readdirSync(dir).sort(), ['backup', 'secret', 'tripcraft.db']); assert.match(readdirSync(join(dir, 'backup')).join(), /^tripcraft-[\d-]{10}\.db$/, '抄完了，不是半份');
});
test('LINE 登入：沒給信箱也進得來，下次是同一個人；沒有註冊碼會帶著原因回來', async t => {
  const real = globalThis.fetch, b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url'); let who = { sub: 'U4af49806', name: '阿萊' }; t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = (async (u: any, o: any) => (String(u?.url ?? u).startsWith('https://api.line.me/oauth2/v2.1/token') ? Response.json({ access_token: 'a', token_type: 'Bearer', expires_in: 9, scope: 'openid profile', id_token: `${b64({ alg: 'HS256' })}.${b64({ iss: 'https://access.line.me', aud: 'line-id', ...who })}.x` }) : real(u, o))) as typeof fetch;
  const enter = async (code: string) => {
    const jar = code && 'signup_code=' + encodeURIComponent(code), a = await call({ cookie: jar }, 'POST', '/api/auth/sign-in/social', { provider: 'line', callbackURL: '/?join=abc', errorCallbackURL: '/?join=abc' }); assert.equal(a.status, 200, a.text);
    const to = new URL(a.json.url); assert.equal(to.host, 'access.line.me'); assert.equal(to.searchParams.get('redirect_uri'), at + '/api/auth/callback/line');
    const back = await call({ cookie: [jar, ...a.headers.getSetCookie().map(c => c.split(';')[0])].filter(Boolean).join('; ') }, 'GET', '/api/auth/callback/line?code=x&state=' + encodeURIComponent(to.searchParams.get('state')!)); assert.equal(back.status, 302, back.text);
    return { to: back.headers.get('location')!, cookie: back.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.includes('session_token')) };
  };
  const no = await enter(''); assert.match(no.to, /^\/\?join=abc&error=NEED_CODE/); assert.equal(no.cookie, undefined);
  const yes = await enter('巷口'); assert.equal(yes.to, '/?join=abc'); const me = (await call({ cookie: yes.cookie }, 'GET', '/api/me')).json.user; assert.equal(me.name, '阿萊'); assert.equal(me.email, 'u4af49806@line.invalid');
  assert.equal((await call({ cookie: (await enter('')).cookie }, 'GET', '/api/me')).json.user.id, me.id, '已經有帳號，不用再給註冊碼');
});

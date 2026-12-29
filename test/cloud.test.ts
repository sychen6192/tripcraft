import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { applyOp, type Op } from '../shared/trip.ts';
import { mockLLM, sample, type Mock } from './mock-llm.ts';

let llm: Mock, app: { fetch(r: Request, env?: any): Response | Promise<Response> }, db: import('../server/db.ts').DB;
before(async () => {
  llm = await mockLLM([], { fallback: () => ({ text: '好。' }) });
  Object.assign(process.env, { LLM_BASE_URL: llm.url, OSRM_URL: 'off', TRUST_TAILSCALE: '1', SIGNUP_CODE: '巷口', DAILY_LIMIT: '3', SHARE_URL: 'https://share.example', LINE_CLIENT_ID: 'line-id', LINE_CLIENT_SECRET: 'line-secret' });
  const { openDB } = await import('../server/db.ts'); db = openDB(':memory:');
  app = await (await import('../server/app.ts')).createApp({ db, dir: ':memory:' });
});
test.after(() => llm.close());

type Who = { cookie?: string; headers?: Record<string, string> };
const at = 'http://app.test';
async function call(me: Who, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const r = await app.fetch(new Request(at + path, { method, headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(method !== 'GET' && { origin: at }), ...(me.cookie && { cookie: me.cookie }), ...me.headers, ...extra }, ...(body !== undefined && { body: JSON.stringify(body) }) }));
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* 不是 JSON */ }
  return { status: r.status, json, text, headers: r.headers };
}
let n = 0;
async function signUp(name: string, code = '巷口'): Promise<Who> {
  const r = await call({ cookie: 'signup_code=' + encodeURIComponent(code) }, 'POST', '/api/auth/sign-up/email', { name, email: `u${++n}@example.com`, password: 'correct horse' }, { 'x-forwarded-for': '10.0.0.' + n });
  assert.equal(r.status, 200, r.text); return { cookie: r.headers.get('set-cookie')!.split(';')[0] };
}
const day = (i: number) => { const { date, ...d } = structuredClone(sample().days[i]); return d; };

test('帳號：註冊碼不對開不了，登入後看得到自己是誰，別的網站送來的不收', async () => {
  const no = await call({ cookie: 'signup_code=x' }, 'POST', '/api/auth/sign-up/email', { name: '路人', email: 'x@example.com', password: 'correct horse' }); assert.equal(no.status, 403); assert.equal(no.json.code, 'NEED_CODE');
  assert.equal((await call({}, 'GET', '/api/me')).json.user, null);
  const ming = await signUp('小明'); const me = (await call(ming, 'GET', '/api/me')).json; assert.equal(me.user.name, '小明'); assert.equal(me.password, true); assert.equal(me.auto, false);
  assert.equal((await call(ming, 'POST', '/api/trips/sync', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call({}, 'POST', '/api/trips/sync', {})).status, 401);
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
  const twice = { base: 3, key: 'k1', ops: [{ insert: 'day', n: 1, value: day(0) }] }; await call(ming, 'POST', '/api/trips/trip-co/ops', twice); assert.equal((await call(ming, 'POST', '/api/trips/trip-co/ops', twice)).json.trip.days.length, 4, '同一批重送不會多插一天');
  // 共編的人不能刪掉別人的行程，只是自己離開；主人可以把人移除
  assert.equal((await call(mei, 'DELETE', '/api/trips/trip-co/people/x')).status, 403); await call(mei, 'DELETE', '/api/trips/trip-co'); await until('event: gone');
  assert.equal((await call(ming, 'GET', '/api/trips/trip-co')).status, 200); assert.equal((await call(mei, 'GET', '/api/trips/trip-co')).status, 404);
  await call(mei, 'POST', '/api/join/' + token); const id = (await call(mei, 'GET', '/api/me')).json.user.id; assert.equal((await call(ming, 'DELETE', '/api/trips/trip-co/people/' + id)).json.people.length, 1); assert.equal((await call(mei, 'GET', '/api/trips/trip-co')).status, 404);
  await call(ming, 'DELETE', '/api/trips/trip-co/share/edit'); assert.equal((await call(mei, 'POST', '/api/join/' + token)).status, 404, '收回之後就不能再加入');
});
test('拿邀請連結的人不用註冊碼', async () => {
  const ming = await signUp('小明'); await call(ming, 'PUT', '/api/trips/trip-inv', { trip: sample() }); const { links } = (await call(ming, 'POST', '/api/trips/trip-inv/share', { role: 'edit' })).json;
  const friend = await signUp('朋友', links.edit.token); assert.equal((await call(friend, 'POST', '/api/join/' + links.edit.token)).json.id, 'trip-inv');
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
test('Tailscale：自動登入，中文名字解得開；從 Cloudflare 進來的標頭不信；搶註冊的密碼作廢', async () => {
  const ts = { headers: { 'tailscale-user-login': 'Chen@example.com', 'tailscale-user-name': '=?utf-8?q?=E9=99=B3=E5=B0=8F=E6=98=8E?=' } };
  const me = (await call(ts, 'GET', '/api/me')).json; assert.equal(me.user.name, '陳小明'); assert.equal(me.auto, true); assert.equal(me.password, false);
  assert.equal((await call({ headers: { ...ts.headers, 'cf-ray': '1' } }, 'GET', '/api/me')).json.user, null);
  assert.equal((await call(ts, 'PUT', '/api/trips/trip-ts', { trip: sample() })).status, 200);
  // 幫自己設密碼之後，在外面也登得進來，看到的是同一批行程
  assert.equal((await call(ts, 'POST', '/api/me/password', { next: 'short' })).status, 400); assert.equal((await call(ts, 'POST', '/api/me/password', { next: 'outside home' })).status, 200); assert.equal((await call(ts, 'POST', '/api/me/password', { next: 'another one' })).status, 400, '已經有密碼就要先給舊的');
  const r = await call({}, 'POST', '/api/auth/sign-in/email', { email: 'chen@example.com', password: 'outside home' }); assert.equal(r.status, 200); assert.equal((await call({ cookie: r.headers.get('set-cookie')!.split(';')[0] }, 'POST', '/api/trips/sync', {})).json.list[0].id, 'trip-ts');
  const squat = await call({ cookie: 'signup_code=' + encodeURIComponent('巷口') }, 'POST', '/api/auth/sign-up/email', { name: '冒名', email: 'lin@example.com', password: 'correct horse' }, { 'x-forwarded-for': '10.1.0.1' }), old = { cookie: squat.headers.get('set-cookie')!.split(';')[0] };
  await call({ headers: { 'tailscale-user-login': 'lin@example.com', 'tailscale-user-name': 'Lin' } }, 'GET', '/api/me'); assert.equal((await call(old, 'GET', '/api/me')).json.user, null, '先註冊的那個人要被登出');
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
test('備份：一天一份、只留最近的；資料庫重開還在；整份換掉和中途失敗', async () => {
  const { backup, openDB, together } = await import('../server/db.ts'), dir = mkdtempSync(join(tmpdir(), 'tc-')), d = openDB(dir);
  for (let i = 1; i <= 16; i++) backup(d, dir, `2026-12-${String(i).padStart(2, '0')}`); backup(d, dir, '2026-12-16'); const files = readdirSync(join(dir, 'backup')); assert.equal(files.length, 14); assert.equal(files.sort()[0], 'tripcraft-2026-12-03.db'); assert.match(readFileSync(join(dir, 'backup', files[0])).subarray(0, 15).toString(), /SQLite/);
  d.exec("insert into used values ('a','2026-12-01',2)"); assert.throws(() => together(d, () => { d.exec("update used set n=9"); throw new Error('x'); })); d.close(); assert.equal(openDB(dir).prepare('select n from used').get()!.n, 2);
  assert.equal(applyOp(sample(), { reset: true, value: { days: [day(0)], title: '復原' } })!.trip.title, '復原'); const { Turn } = await import('../shared/trip.ts'); assert.deepEqual(new Turn(null).guard({ reset: true, value: { days: [] } } as Op), { reset: true }, '模型不能整份換掉');
});
test('關掉服務：資料都寫回主檔，不會留在暫存檔裡', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tc-')), p = spawn(process.execPath, ['server/index.ts'], { cwd: new URL('..', import.meta.url), env: { ...process.env, PORT: '0', DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
  await once(p.stdout, 'data'); assert.ok(readdirSync(dir).includes('tripcraft.db-wal')); p.kill('SIGTERM'); assert.deepEqual(await once(p, 'exit'), [0, null]);
  assert.deepEqual(readdirSync(dir).sort(), ['backup', 'secret', 'tripcraft.db']);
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

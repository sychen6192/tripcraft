// 開給不認識的人用：帳單和硬碟不會被用爆、出錯的說法客人看得懂、擋得掉人、關機和備份不掉資料
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { promisify } from 'node:util';
import { mockLLM, sample, type Mock, type Step } from './mock-llm.ts';

type App = Awaited<ReturnType<typeof import('../server/app.ts').createApp>>;
let llm: Mock, app: App, db: import('../server/db.ts').DB, config: typeof import('../server/config.ts').config, tickets: import('../server/ticket.ts').Tickets, open: (dir: string) => import('../server/db.ts').DB, slow = false;
before(async () => {
  llm = await mockLLM([], { fallback: () => (slow ? { hang: true } : { text: '好。', usage: [1000, 200] }) });
  Object.assign(process.env, { LLM_BASE_URL: llm.url, LLM_MODELS: 'mock-qwen', LLM_TIMEOUT: '2', OSRM_URL: 'off', NOMINATIM_URL: 'off', LLM_CONCURRENCY: '1', LOGIN: 'required', SITE_OWNER: '小島旅遊', SITE_CONTACT: 'hi@example.com' });
  ({ openDB: open } = await import('../server/db.ts')); db = open(':memory:'); ({ config } = await import('../server/config.ts')); app = await (await import('../server/app.ts')).createApp({ db, dir: ':memory:' }); tickets = (await import('../server/ticket.ts')).makeTickets(db);
});
test.after(() => llm.close());

const at = 'http://app.test', wait = (ms: number) => new Promise(r => setTimeout(r, ms)); let n = 0;
type Me = { cookie: string; id: string; email: string };
const raw = (me: Me | null, method: string, path: string, body?: unknown, to = app) => to.fetch(new Request(at + path, { method, headers: { ...(body !== undefined && { 'content-type': 'application/json' }), origin: at, 'x-forwarded-for': '10.0.3.' + (path.includes('mail-in') ? ++n : 1), ...(me && { cookie: me.cookie }) }, ...(body !== undefined && { body: JSON.stringify(body) }) }));
async function call(me: Me | null, method: string, path: string, body?: unknown, to = app) { const r = await raw(me, method, path, body, to), text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* 不是 JSON */ } return { status: r.status, json, text }; }
async function signUp(email = `o${++n}@example.com`, to = app): Promise<Me> { const r = await raw(null, 'POST', '/api/auth/mail-in', { token: tickets.give(email).token }, to), me = { cookie: r.headers.get('set-cookie')!.split(';')[0], id: '', email }; return { ...me, id: (await call(me, 'GET', '/api/me', undefined, to)).json.user.id }; }
const say = (text = '嗨') => [{ id: 'u', role: 'user', parts: [{ type: 'text', text }] }], run = () => `open-run-${++n}-0123456789abcdef`;
/** 請 AI 一次。回來的是狀態碼，和畫面上看到的錯誤 */
async function ask(me: Me, script: Step[] = [], body: object = {}, to = app) { llm.script = script; const r = await call(me, 'POST', '/api/chat', { messages: say(), trip: sample(), ...body }, to), error = r.json?.error ?? /"errorText":"(.*?)"/.exec(r.text)?.[1]; return { status: r.status, error: error as string | undefined, text: r.text }; }
const used = (who: string) => ({ n: 0, read: 0, wrote: 0, ...db.prepare('select n, read, wrote from used where who=?').get(who) });
/** 這段時間紀錄裡寫了什麼 */
async function logged(f: () => Promise<unknown>) { const { error, warn } = console, all: string[] = []; console.error = console.warn = (...x: unknown[]) => void all.push(x.join(' ')); try { await f(); } finally { Object.assign(console, { error, warn }); } return all.join('\n'); }

test('整個網站一天的上限：次數、token 哪個先到就停，紀錄只講一次；每個人的次數另外算', async () => {
  const ming = await signUp(), mei = await signUp(); assert.equal((await ask(ming)).status, 200); assert.deepEqual(used(ming.id), { n: 1, read: 1000, wrote: 200 }); assert.deepEqual(used('all'), { n: 1, read: 1000, wrote: 200 });
  const told = await logged(async () => {
    config.dailyTokens = 1200; for (const me of [ming, mei]) { const r = await ask(me); assert.equal(r.status, 429); assert.match(r.error!, /整個網站的額度用完了，明天再來/); } config.dailyTokens = 1201; assert.equal((await ask(mei)).status, 200, '還沒到就放行'); config.dailyTokens = 0;
    config.dailyTotal = 2; assert.equal((await ask(ming)).status, 429); config.dailyTotal = 0;
  });
  assert.equal(told.match(/DAILY_TOTAL/g)?.length, 1, told); config.dailyLimit = 1; assert.match((await ask(mei)).error!, /1 次用完/); config.dailyLimit = 0; assert.equal(used('all').n, 2, '被擋下來的不算');
});
test('AI 沒寫出東西就不算一次；還在排隊就按停止也不算，輪到了才按的要算', async () => {
  const ming = await signUp(), mei = await signUp(), all = used('all').n; await logged(async () => { for (const s of [{ status: 400, text: 'boom' }, { status: 404, text: 'model not found' }]) assert.ok((await ask(ming, [s])).error); }); assert.equal(used(ming.id).n, 0); assert.equal(used('all').n, all);
  slow = true; const a = run(), b = run(), first = await raw(ming, 'POST', '/api/chat', { run: a, messages: say(), trip: sample() }), second = await raw(mei, 'POST', '/api/chat', { run: b, messages: say(), trip: sample() }); await wait(100); assert.equal(used(mei.id).n, 1);
  await call(mei, 'DELETE', '/api/chat/' + b); await second.text(); assert.equal(used(mei.id).n, 0, '還沒輪到'); await call(ming, 'DELETE', '/api/chat/' + a); await first.text(); slow = false; assert.equal(used(ming.id).n, 1, '已經在寫了'); assert.equal(used('all').n, all + 1);
});
test('排隊的看得到前面還有幾份；輪到了就換掉，不會寫完之前都掛著', async () => {
  const ming = await signUp(), mei = await signUp(), a = run(); slow = true; const first = await raw(ming, 'POST', '/api/chat', { run: a, messages: say(), trip: sample() }), second = await raw(mei, 'POST', '/api/chat', { run: run(), messages: say(), trip: sample() }); await wait(100); slow = false; await call(ming, 'DELETE', '/api/chat/' + a);
  const told = async (r: Response) => [...(await r.text()).matchAll(/"type":"data-status","data":"(.+?)"/g)].map(m => m[1]); assert.deepEqual(await told(second), ['前面還有 1 份，輪到你會自動開始', '正在想']); assert.deepEqual(await told(first), [], '不用排的就不講');
});
test('模型卡住：等太久就放棄，換下一個人；SDK 不會自己又問兩次', async () => {
  const me = await signUp(), before = llm.seen.length, t = Date.now(); let r!: Awaited<ReturnType<typeof ask>>; await logged(async () => { r = await ask(me, [{ hang: true }]); }); assert.match(r.error!, /太久沒有回應/); assert.equal(llm.seen.length, before + 1); assert.ok(Date.now() - t < 8000); assert.equal(used(me.id).n, 0); assert.equal((await ask(me)).status, 200);
});
test('排隊的人太多就請他晚點來，不收也不算次數', async () => {
  const all = await Promise.all(Array.from({ length: 4 }, () => signUp())), keys: [Me, string][] = [], total = used('all').n; slow = true; const open: Response[] = [];
  for (const me of all) for (let i = 0; i < 3; i++) if (keys.length < 11) { const k = run(); keys.push([me, k]); open.push(await raw(me, 'POST', '/api/chat', { run: k, messages: say(), trip: null })); } // 一個在寫，十個在等
  const late = await ask(all[3]); assert.equal(late.status, 503); assert.match(late.error!, /排隊的人太多/); assert.equal(used('all').n, total + 11);
  for (const [me, k] of keys.reverse()) await call(me, 'DELETE', '/api/chat/' + k); await Promise.all(open.map(r => r.text())); slow = false; assert.equal(used('all').n, total + 1);
});
test('太長的不送給模型：一句話、整份行程都有上限；奇怪的格式也不收', async () => {
  const me = await signUp(), before = llm.seen.length; assert.match((await ask(me, [], { messages: say('字'.repeat(20_001)) })).error!, /20001 個字，一次最多 20000 個/); const big = { ...sample(), tips: Array.from({ length: 300 }, () => '長'.repeat(1000)) }; assert.match((await ask(me, [], { trip: big })).error!, /太大，AI 讀不完/); assert.match((await ask(me, [], { messages: say('字'.repeat(400_000)) })).error!, /分幾次送/);
  for (const parts of [[null], [{}], [{ type: 'text' }], [{ type: 'text', text: 1 }]]) assert.equal((await ask(me, [], { messages: [{ id: 'u', role: 'user', parts }] })).status, 400); assert.equal(llm.seen.length, before); assert.equal(used(me.id).n, 0);
});
test('出錯的說法：客人看到的不講主機的事，只給代號；用代號在紀錄裡找得到原因', async () => {
  const { explain } = await import('../server/agent.ts'), { APICallError } = await import('ai'), fail = (statusCode: number, message: string) => new APICallError({ message, statusCode, url: 'x', requestBodyValues: {} });
  const all: [unknown, RegExp, RegExp][] = [
    [fail(401, 'Incorrect API key provided'), /現在不能用/, /LLM_API_KEY/], [fail(429, 'You exceeded your current quota, please check your plan and billing details'), /現在不能用/, /額度用完了，去儲值/], [fail(402, 'Insufficient balance'), /現在不能用/, /額度用完了/], [fail(429, 'Rate limit reached'), /太忙，等一分鐘/, /太忙，等一分鐘/],
    [fail(404, 'model "foo" not found'), /現在不能用/, /npm run doctor/], [fail(400, 'maximum context length exceeded'), /太長，AI 讀不完。開一個新行程/, /32K/], [fail(400, 'tool choice requires --enable-auto-tool-choice'), /現在不能用/, /--tool-call-parser/], [new Error('fetch failed'), /連不上，等一下再試。(?!.*doctor)/, /npm run doctor/], [new Error('Failed to process successful response', { cause: new Error('terminated') }), /寫到一半斷線了/, /寫到一半斷線了/], [fail(500, 'CUDA out of memory at 0x1'), /出錯了，等一下再試/, /CUDA/],
  ];
  for (const [e, guest, admin] of all) {
    let a = '', b = ''; const log = await logged(async () => { a = explain(e, false); b = explain(e, true); }), code = /代號 ([0-9A-F]{4})/.exec(a)?.[1]; assert.match(a, guest); assert.match(b, admin); assert.doesNotMatch(a, /npm|vLLM|LLM_|主機|模型|CUDA|context/); assert.equal(!!code, a.split('還是')[0] !== b, a); if (code) assert.ok(log.includes(code + ' '), log);
  }
  let r!: Awaited<ReturnType<typeof ask>>; const me = await signUp(), log = await logged(async () => { r = await ask(me, [{ status: 404, text: 'model "foo" not found' }]); }); assert.match(r.error!, /把代號 [0-9A-F]{4} 給管理的人/); assert.equal((await call(null, 'GET', '/api/config')).json.reach, 'mailto:hi@example.com', '首頁的「聯絡」連到這裡'); assert.ok(log.includes(/代號 (\w+)/.exec(r.error!)![1])); assert.equal((await call(null, 'GET', '/api/config')).json.hosted, true);
  await logged(async () => { r = await ask(me, [{ text: '寫到一半', drop: true }]); }); assert.match(r.error!, /斷線了，再送一次/);
});
test('存滿了：變大的不收、講得出原因，變小和刪掉都可以；刪了就又存得下', async () => {
  const me = await signUp(), url = '/api/trips/full-one', put = (id: string) => call(me, 'PUT', '/api/trips/' + id, { trip: sample() }), op = (value: string) => call(me, 'POST', url + '/ops', { base: 1, key: 'k' + ++n, ops: [{ set: 'title', value }] }); assert.equal((await put('full-one')).status, 200); assert.equal((await put('full-two')).status, 200);
  db.prepare('insert into chat (trip, user, data, at) values (?,?,?,1)').run('full-two', me.id, 'x'.repeat(50 * 1024 * 1024));
  for (const r of [await put('full-three'), await op('一個很長很長很長很長很長很長很長很長很長很長的名字'), await call(me, 'PUT', url + '/chat', { messages: say() }), await call(me, 'POST', url + '/money', { rows: [{ k: 'cost', id: 'c1', name: '晚餐', amt: 1, cur: 'TWD', date: '2027-03-05', by: 'x', to: ['x'], m: 1 }] })]) { assert.equal(r.status, 413); assert.match(r.json.error, /存滿了.*只留在這台裝置上/); }
  assert.equal((await op('短')).status, 200, '變小的可以'); assert.equal((await call(me, 'GET', url)).json.trip.title, '短'); assert.equal((await call(me, 'DELETE', '/api/trips/full-two')).status, 200); assert.equal((await put('full-three')).status, 200); assert.equal((await op('又可以改成比較長的名字了')).status, 200);
  const add = db.prepare('insert into trip (id, owner, rev, data, at) values (?,?,1,?,1)'); for (let i = 0; i < 498; i++) add.run('many-' + i, me.id, '{"days":[]}'); const over = await put('full-four'); assert.equal(over.status, 413, '不能是 409：畫面會以為雲端已經有了，把這台的刪掉'); assert.match(over.json.error, /最多存 500 份/);
});
test('壞掉的程式一直打：存檔、對雲端、開著的分頁都有上限，別人不受影響', async () => {
  const me = await signUp(), other = await signUp(), url = '/api/trips/busy-one'; await call(me, 'PUT', url, { trip: sample() }); let last = 0; for (let i = 0; i < 31; i++) last = (await call(me, 'POST', '/api/trips/sync', {})).status; assert.equal(last, 429);
  const open = await Promise.all(Array.from({ length: 30 }, (_, i) => raw(me, 'GET', `${url}/live?cid=${i}`))); assert.ok(open.every(r => r.status === 200)); await wait(20); const more = await call(me, 'GET', url + '/live?cid=x'); assert.equal(more.status, 429); await open[0].body!.cancel(); await wait(20); const again = await raw(me, 'GET', url + '/live?cid=y'); assert.equal(again.status, 200, '關掉一個就又開得了'); await Promise.all([...open.slice(1), again].map(r => r.body!.cancel()));
  for (let i = 0; i < 300; i++) last = (await call(me, 'POST', url + '/share', { role: 'view' })).status; assert.equal(last, 429); assert.equal((await call(me, 'GET', url)).status, 200, '看還是可以'); assert.equal((await call(other, 'POST', '/api/trips/sync', {})).status, 200);
});
test('停用帳號：馬上登出、不能再登入也不能重開，分享的連結打不開；恢復之後都還在', async () => {
  const bad = await signUp('Bad@example.com'), mei = await signUp(); await call(bad, 'PUT', '/api/trips/bad-one', { trip: sample() }); await call(mei, 'PUT', '/api/trips/mei-one', { trip: sample() }); const links: Record<string, string> = {}; for (const role of ['view', 'edit']) links[role] = (await call(bad, 'POST', '/api/trips/bad-one/share', { role })).json.links[role].token;
  assert.equal((await call(null, 'GET', '/t/' + links.view)).status, 200); db.prepare('insert into blocked (email, at) values (?,1)').run('bad@example.com'); assert.equal((await call(bad, 'GET', '/api/me')).json.user, null); assert.equal((await call(bad, 'POST', '/api/trips/sync', {})).status, 401); assert.equal((await ask(bad)).status, 401);
  for (const [path, want] of [['/t/' + links.view, 404], ['/api/join/' + links.edit, 404], ['/api/copy/' + links.view, 404]] as const) assert.equal((await call(null, 'GET', path)).status, want, path); const again = await raw(null, 'POST', '/api/auth/mail-in', { token: tickets.give('bad@example.com').token }); assert.equal(again.status, 403); assert.equal((await again.json() as any).code, 'BLOCKED');
  db.prepare('insert into blocked (email, at) values (?,1)').run('new@example.com'); assert.equal((await raw(null, 'POST', '/api/auth/mail-in', { token: tickets.give('new@example.com').token })).status, 403); assert.equal(db.prepare('select count(*) n from "user" where email=?').get('new@example.com')!.n, 0, '沒有帳號的也開不了');
  assert.equal((await call(mei, 'GET', '/api/trips/mei-one')).status, 200); db.prepare('delete from blocked').run(); const back = await signUp('bad@example.com'); assert.equal(back.id, bad.id); assert.equal((await call(back, 'GET', '/api/trips/bad-one')).status, 200); assert.equal((await call(null, 'GET', '/t/' + links.view)).status, 200);
});
test('手機掉了：登出所有裝置，別台馬上看不到新的', async () => {
  const phone = await signUp('lost@example.com'), pc = await signUp('lost@example.com'); assert.equal(phone.id, pc.id); assert.notEqual(phone.cookie, pc.cookie); assert.equal((await call(null, 'POST', '/api/me/out', {})).status, 401); assert.equal((await call(pc, 'POST', '/api/me/out', {})).status, 200); for (const me of [phone, pc]) assert.equal((await call(me, 'GET', '/api/me')).json.user, null);
});
test('分享頁最下面可以檢舉，信裡帶著是哪一頁；填的字不會變成程式', async () => {
  const { hrefOf, tripPage } = await import('../server/page.ts'), page = (reach?: string) => /<p class="foot tc-say">.*?<\/p>/.exec(tripPage(sample(), { rev: 1, url: 'https://a.example/t/x', cover: 'y', reach }))?.[0] ?? '';
  assert.match(page('hi@example.com'), /href="mailto:hi@example\.com\?subject=[^"]*body=https%3A%2F%2Fa\.example%2Ft%2Fx/); assert.match(page('https://help.example/report'), /href="https:\/\/help\.example\/report"/); assert.match(page('LINE @trip'), /要檢舉這一頁，找 LINE @trip/); assert.equal(page(), ''); assert.doesNotMatch(page('"><script>alert(1)</script>'), /<script/); assert.equal(hrefOf('javascript:alert(1)'), '');
});
test('要關機了：正在寫的寫完才走，不收新的；等不到的不算次數', async () => {
  const make = async () => (await import('../server/app.ts')).createApp({ db, dir: ':memory:' }), mine = await make(), me = await signUp('rest@example.com', mine); llm.script = [{ text: '慢慢寫' }]; const first = await raw(me, 'POST', '/api/chat', { run: run(), messages: say(), trip: sample() }, mine), rest = mine.rest(5000), no = await ask(me, llm.script, {}, mine); assert.equal(no.status, 503); assert.match(no.error!, /正在更新/); assert.equal(await rest, 0); assert.match(await first.text(), /慢慢寫[\s\S]*\[DONE\]/); assert.equal(used(me.id).n, 1);
  const other = await make(), again = await signUp('rest@example.com', other); assert.equal(again.id, me.id); slow = true; const stuck = await raw(again, 'POST', '/api/chat', { run: run(), messages: say(), trip: sample() }, other); await wait(50); assert.equal(await other.rest(300), 1); assert.equal(used(me.id).n, 1, '切斷的退回去'); slow = false; await stuck.body!.cancel();
});
test('真的關掉服務：寫到一半的收得完，再開起來什麼都沒少；關掉之前擋新的', async () => {
  const own = await mockLLM([], { delay: 30, fallback: () => ({ text: '慢慢寫。'.repeat(400) }) }), dir = mkdtempSync(join(tmpdir(), 'tc-')), p = spawn(process.execPath, ['server/index.ts'], { cwd: new URL('..', import.meta.url), env: { ...process.env, LLM_BASE_URL: own.url, LLM_TIMEOUT: '30', LOGIN: 'optional', PORT: '0', DATA_DIR: dir, BACKUP_DIR: join(dir, 'away') }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = ''; p.stdout.on('data', d => { out += d; }); while (!/:(\d+)\n/.test(out)) await wait(20); const url = `http://127.0.0.1:${/:(\d+)\n/.exec(out)![1]}`, send = () => fetch(url + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ run: run(), messages: say(), trip: null }) });
  const r = await send(), text = r.text(); await wait(150); p.kill('SIGTERM'); await wait(100); assert.equal((await send()).status, 503); assert.equal((await fetch(url + '/healthz')).status, 200); const all = await text; assert.equal((all.match(/慢慢寫。/g) ?? []).length >= 100, true); assert.match(all, /\[DONE\]/); if (p.exitCode === null) await once(p, 'exit'); assert.equal(p.exitCode, 0); await own.close();
  assert.deepEqual(readdirSync(dir).sort(), ['away', 'backup', 'secret', 'tripcraft.db']); assert.deepEqual(readdirSync(join(dir, 'away')), readdirSync(join(dir, 'backup')));
});
test('備份：寫到一半斷電的會重做，不會留著一份打不開的；多放一份到別的地方', async () => {
  const { backup, saved, sick } = await import('../server/db.ts'), dir = mkdtempSync(join(tmpdir(), 'tc-')), also = join(dir, 'usb'), d = open(dir); d.exec("insert into used (who, day, n) values ('a','2026-12-01',2)");
  await backup(d, dir, { day: '2026-12-01' }); writeFileSync(join(dir, 'backup', 'tripcraft-2026-12-02.db.part'), 'SQLite format 3 斷電了'); await backup(d, dir, { day: '2026-12-02', also }); assert.deepEqual(readdirSync(join(dir, 'backup')).sort(), ['tripcraft-2026-12-01.db', 'tripcraft-2026-12-02.db']); assert.deepEqual(saved(also), ['2026-12-02']);
  const { DatabaseSync } = await import('node:sqlite'), x = new DatabaseSync(join(also, 'tripcraft-2026-12-02.db')); assert.equal(x.prepare('select n from used').get()!.n, 2); x.close(); assert.deepEqual(saved(join(dir, '沒有這裡')), []);
  assert.equal(sick(d, dir), ''); d.close(); assert.match(sick(d, dir), /資料庫讀不到/); const gone = open(':memory:'), a = await (await import('../server/app.ts')).createApp({ db: gone, dir: ':memory:' }); assert.equal((await a.fetch(new Request(at + '/healthz'))).status, 200); gone.close(); await logged(async () => assert.equal((await a.fetch(new Request(at + '/healthz'))).status, 503));
});
test('npm run user：看用量、停用、收回連結；打錯了講得出來', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tc-')), d = open(dir), user = async (...a: string[]) => { const r = await promisify(execFile)(process.execPath, ['server/user.ts', ...a], { cwd: new URL('..', import.meta.url), env: { ...process.env, DATA_DIR: dir } }).catch(e => e); return String(r.stdout) + String(r.stderr); }, { todayISO } = await import('../shared/trip.ts');
  assert.match(await user(), /今天請 AI 0 次[\s\S]*還沒有人/); const old = db, mine = await (await import('../server/app.ts')).createApp({ db: d, dir }), t = (await import('../server/ticket.ts')).makeTickets(d); assert.equal(old, db);
  const r = await raw(null, 'POST', '/api/auth/mail-in', { token: t.give('ming@example.com').token }, mine), ming = { cookie: r.headers.get('set-cookie')!.split(';')[0], id: '', email: '' }; await call(ming, 'PUT', '/api/trips/cli-one', { trip: { ...sample(), title: '台南' } }, mine); const { token } = (await call(ming, 'POST', '/api/trips/cli-one/share', { role: 'view' }, mine)).json.links.view, id = String(d.prepare('select id from "user"').get()!.id);
  for (const who of [id, 'all']) d.prepare('insert into used (who, day, n, read, wrote) values (?,?,3,24000,1000)').run(who, todayISO()); const list = await user(); assert.match(list, /整個網站今天請 AI 3 次，約 2\.5 萬 token/); assert.match(list, /ming　ming@example\.com　\d{4}-\d\d-\d\d 加入，1 份行程，這 30 天請 AI 3 次，約 2\.5 萬 token/);
  assert.match(await user('unlink', `https://a.example/t/${token}`), /收回「台南」的分享連結了。是 ming（ming@example\.com）的/); assert.equal((await call(null, 'GET', '/t/' + token, undefined, mine)).status, 404); assert.match(await user('unlink', 'https://a.example/t/' + token), /沒有這個連結/);
  assert.match(await user('block', 'Ming@example.com'), /停用 ming（ming@example\.com） 了/); assert.equal((await call(ming, 'GET', '/api/me', undefined, mine)).json.user, null); assert.match(await user(), /ming@example\.com　停用中/); assert.match(await user('link', 'ming@example.com'), /停用中。先跑/); assert.match(await user('unblock', 'ming@example.com'), /可以登入了/); assert.match(await user('link', 'ming@example.com'), /#in=/);
  const [a, b, c] = await Promise.all([user('block', 'nobody'), user('remove', 'x@example.com'), user('blok')]); assert.match(a, /不是信箱/); assert.match(b, /找不到/); assert.match(c, /只有 list/); d.close(); assert.ok(existsSync(join(dir, 'tripcraft.db')));
});
test('信寄不出去的原因記在紀錄裡，不帶是寄給誰的；收信的人不存在才是他打錯，寄信的網域壞了是主機的事', async () => {
  const { nobody, whyNot } = await import('../server/mail.ts'), his = (response: string) => nobody({ command: 'RCPT TO', response }); for (const x of ['550-5.1.1 The email account that you tried to reach does not exist', '450 4.1.2 <a@b.example>: Recipient address rejected: Domain not found', '550 5.1.10 Recipient address has null MX']) assert.ok(his(x), x);
  for (const x of ['450 4.1.8 <trip@example.com>: Sender address rejected: Domain not found', '550 5.1.7 <trip@>: Sender address rejected', '550 5.1.0 sender rejected', '554 5.7.1 Relay access denied']) assert.ok(!his(x), x);
  const why = whyNot(Object.assign(new Error("Can't send mail - all recipients were rejected: 550 5.7.1 <ming.lin+trip@example.com>: blocked, ask postmaster@mx.example.net"), { code: 'EENVELOPE' })); assert.match(why, /550 5\.7\.1 .*blocked/); assert.doesNotMatch(why, /@/);
});
test('npm run ready：開門前還差什麼，照設定一項一項講；都設好就沒有一定要處理的', async () => {
  const { ready } = await import('../server/ready.ts'), seen = { left: 50 * 1024 ** 3, last: '2027-03-01', out: '', today: '2027-03-02' }, flat = (c: object, x: object = {}) => new Map(ready({ ...config, ...c }, { ...seen, ...x }).flatMap(g => g.rows).map(([ok, name, note]) => [name, { ok, note }] as const)), bad = (m: ReturnType<typeof flat>) => [...m].filter(([, x]) => x.ok === false).map(([k]) => k);
  const none = { login: 'optional', dailyLimit: 0, dailyTotal: 0, dailyTokens: 0, owner: '', reach: '', publicUrl: undefined, mail: undefined, google: undefined, line: undefined, weather: {}, baseURL: 'http://localhost:8080/v1' }; assert.deepEqual(bad(flat(none)), ['登入', '每人每天', '整個網站一天', '網址', '怎麼登入', '誰在經營', '天氣']);
  const open = { login: 'required', dailyLimit: 30, dailyTotal: 0, dailyTokens: 9e6, dailySignups: 100, owner: '小島旅遊', reach: 'hi@example.com', publicUrl: 'https://trip.example.com', mail: { host: 'smtp.example.com', port: 465, user: 'hi@example.com', pass: 'x', from: '' }, weather: { key: 'k' }, nominatim: 'http://geo.internal', shops: 'https://shops.example.com', tour: 'https://tour.example.com/a.zip', osrm: undefined, tiles: { url: 'https://t.example.com/{z}/{x}/{y}.png', credit: '' }, backupDir: '/mnt/b', baseURL: 'http://localhost:8080/v1' };
  assert.deepEqual([...flat(open)].filter(([, x]) => x.ok !== true), []); assert.match(flat(open).get('整個網站一天')!.note, /9000000 個 token/);
  for (const [name, c, x] of [['網址', { publicUrl: 'http://trip.example.com' }], ['網址', { publicUrl: 'https://192.168.1.5' }], ['誰在經營', { reach: 'LINE @trip' }], ['硬碟', {}, { left: 1e8 }], ['備份', {}, { last: '2027-02-20' }], ['天氣', { weather: {} }]] as [string, object, object?][]) assert.deepEqual(bad(flat({ ...open, ...c }, x)), [name]);
  for (const [name, c, x] of [['網址', {}, { out: 'ENOTFOUND' }], ['第二份備份', {}, { same: true }], ['第二份備份', { backupDir: undefined }], ['模型的帳單', { baseURL: 'https://api.example.com/v1' }], ['看得出誰連進來', { host: '0.0.0.0' }], ['一天幾個新的人', { dailySignups: 0 }], ['地點', { nominatim: 'https://nominatim.openstreetmap.org' }], ['備份', {}, { last: undefined }]] as [string, object, object?][]) { const m = flat({ ...open, ...c }, x); assert.deepEqual(bad(m), [], name); assert.equal(m.get(name)!.ok, null, name); }
  // 登入信會不會被當成垃圾信：看寄件的網域有沒有寫好。問不到就不講，不要亂嚇人
  const { lacks } = await import('../server/ready.ts'), dns = (all: Record<string, string>, code = 'ENODATA') => async (name: string) => { if (all[name]) return [['其他的'], all[name].match(/.{1,20}/g)!]; throw Object.assign(new Error(code), { code }); }, spf = 'v=spf1 include:mail.example.net ~all', dmarc = 'v=DMARC1; p=none; rua=mailto:a@example.com';
  assert.deepEqual(await lacks('TripCraft <hi@trip.example.com>', dns({ 'trip.example.com': spf, '_dmarc.example.com': dmarc })), []); assert.deepEqual(await lacks('hi@example.com', dns({ 'example.com': spf })), ['DMARC']); assert.deepEqual(await lacks('hi@example.com', dns({ 'example.com': '別的' }, 'ENOTFOUND')), ['SPF', 'DMARC']); for (const code of ['ETIMEOUT', 'ENOTFOUND']) assert.equal(await lacks('hi@example.com', dns({}, code)), undefined); assert.equal(await lacks('', dns({})), undefined);
  const post = (from: string, host: string, lack?: string[]) => flat({ ...open, mail: { ...open.mail, host, from } }, { lack }).get('登入信進得了信箱'); assert.equal(post('hi@example.com', 'smtp.example.com', [])!.ok, true); assert.deepEqual([post('hi@example.com', 'smtp.example.com', ['SPF', 'DMARC'])!.ok, /example\.com 上沒有 SPF、DMARC/.test(post('hi@example.com', 'smtp.example.com', ['SPF', 'DMARC'])!.note)], [null, true]); assert.equal(post('hi@example.com', 'smtp.example.com'), undefined);
  assert.equal(post('TripCraft <me@gmail.com>', 'smtp.example.com', [])!.ok, null); assert.match(post('TripCraft <me@gmail.com>', 'smtp.example.com', [])!.note, /冒名/); assert.equal(post('TripCraft <me@gmail.com>', 'smtp.gmail.com:465', [])!.ok, true);
  // 真的跑一次：沒設好的回 1，設好的回 0
  const run = (env: object) => promisify(execFile)('node', ['server/ready.ts'], { env: { ...process.env, DATA_DIR: mkdtempSync(join(tmpdir(), 'tc-')), ...env } }).then(r => ({ code: 0, out: r.stdout }), e => ({ code: e.code as number, out: e.stdout as string }));
  const [a, b] = await Promise.all([run({ LOGIN: 'optional', SITE_OWNER: '' }), run({ DAILY_LIMIT: '9', DAILY_TOTAL: '99', PUBLIC_URL: 'https://trip.invalid', MAIL_USER: 'a@example.com', MAIL_PASS: 'x', MAIL_HOST: 'smtp.example.com', WEATHER_URL: 'off' })]); assert.equal(a.code, 1); assert.match(a.out, /✗ 登入/); assert.match(a.out, /要先處理/); assert.equal(b.code, 0, b.out); assert.match(b.out, /沒有一定要處理的。！ 的 \d+ 項自己看過一次/);
});
test('分享頁一直換著開：重做太多次就請他等，同一份再多人看都不算', async () => {
  const me = await signUp(), links: string[] = []; for (let i = 0; i < 42; i++) { const id = `page-${me.id.slice(0, 6)}-${i}`; assert.equal((await call(me, 'PUT', '/api/trips/' + id, { trip: sample() })).status, 200); links.push('/t/' + (await call(me, 'POST', `/api/trips/${id}/share`, { role: 'view' })).json.links.view.token); }
  const see = async (l: string) => { const r = await app.fetch(new Request(at + l, { headers: { 'x-forwarded-for': '10.0.9.9' } })); return { status: r.status, text: await r.text() }; };
  for (let i = 0; i < 60; i++) assert.equal((await see(links[0])).status, 200); const all = []; for (const l of links.slice(1)) all.push((await see(l)).status); assert.equal(all.filter(x => x === 200).length, 39); assert.equal(all.at(-1), 429); assert.match((await see(links.at(-1)!)).text, /過一分鐘重新整理就好/); assert.equal((await see(links[0])).status, 200);
});
test('一分鐘內改太多：先請他等，正常的離線補傳過得去', async () => {
  const me = await signUp(), id = 'edit-' + me.id.slice(0, 8), send = () => call(me, 'POST', `/api/trips/${id}/ops`, { base: 1, ops: Array.from({ length: 100 }, (_, i) => ({ set: 'title', value: 'a' + i })) }); await call(me, 'PUT', '/api/trips/' + id, { trip: sample() });
  for (let i = 0; i < 10; i++) assert.equal((await send()).status, 200); assert.equal((await send()).status, 429);
});
test('送來的東西很大就算好幾次：一直送 1 MB 的垃圾很快就擋下來，照常用的人碰不到', async () => {
  const { heft } = await import('../server/gate.ts'); assert.deepEqual([0, 30_000, 50_001, 3e6, NaN].map(heft), [1, 1, 2, 60, 1]);
  const bad = await signUp(), good = await signUp(), junk = JSON.stringify({ messages: say(), junk: 'x'.repeat(900_000) }), put = async (me: Me, to: string, method: string, body: string) => { const r = await app.fetch(new Request(at + to, { method, headers: { 'content-type': 'application/json', ...(said && { 'content-length': String(body.length) }), origin: at, cookie: me.cookie }, body })); await r.text(); return r.status; }; let said = true;
  const saves = []; for (let i = 0; i < 18; i++) saves.push(await put(bad, '/api/trips/heavy-' + bad.id.slice(0, 6), 'PUT', junk)); assert.equal(saves.filter(x => x !== 429).length, 15); assert.equal(await put(good, '/api/trips/heavy-' + good.id.slice(0, 6), 'PUT', JSON.stringify({ trip: sample() })), 200);
  const asks = []; for (let i = 0; i < 5; i++) asks.push(await put(bad, '/api/chat', 'POST', JSON.stringify({ messages: [], junk: 'x'.repeat(900_000) }))); assert.deepEqual(asks, [400, 400, 400, 429, 429]); assert.equal((await ask(good)).status, 200);
  // 有的反向代理會拿掉「有多大」那一行：小的照樣一直送得了，大的收完再照真的算
  said = false; const slim = await signUp(), url = '/api/trips/heavy-' + slim.id.slice(0, 6); assert.equal(await put(slim, url, 'PUT', JSON.stringify({ trip: sample() })), 200); for (let i = 0; i < 100; i++) assert.equal(await put(slim, url + '/chat', 'PUT', '{"messages":[]}'), 200); for (let i = 0; i < 20; i++) assert.notEqual(await put(slim, '/api/chat', 'POST', '{"messages":[]}'), 429); let big = 0; while (big < 40 && (await put(slim, url, 'PUT', junk)) !== 429) big++; assert.ok(big > 5 && big < 15, String(big));
});
test('登入連結是誰的：先問得到，問了不算用掉；過期的講清楚', async () => {
  const t = tickets.give('mei@example.com').token; for (let i = 0; i < 12; i++) assert.deepEqual((await call(null, 'POST', '/api/whose', { token: t })).json, { email: 'mei@example.com' }); assert.ok((await raw(null, 'POST', '/api/auth/mail-in', { token: t })).headers.get('set-cookie')); for (const token of ['', 'nope', 1, null]) { const r = await call(null, 'POST', '/api/whose', { token }); assert.equal(r.status, 400); assert.equal(r.json.code, 'LINK_OLD'); }
});
test('移除共編的人：邀請連結一起收回，他按舊的進不來；只看的連結不受影響', async () => {
  const ming = await signUp(), mei = await signUp(), id = 'kick-' + ming.id.slice(0, 8); await call(ming, 'PUT', '/api/trips/' + id, { trip: sample() }); await call(ming, 'POST', `/api/trips/${id}/share`, { role: 'view' }); const { token } = (await call(ming, 'POST', `/api/trips/${id}/share`, { role: 'edit' })).json.links.edit;
  assert.equal((await call(mei, 'POST', '/api/join/' + token, {})).status, 200); const r = await call(ming, 'DELETE', `/api/trips/${id}/people/${mei.id}`); assert.deepEqual(Object.keys(r.json.links), ['view']); assert.equal((await call(mei, 'POST', '/api/join/' + token, {})).status, 404); assert.equal((await call(mei, 'GET', '/api/trips/' + id)).status, 404);
});
test('刪掉帳號馬上再開：今天用掉的次數接著算；紀錄裡看不到信箱，隔天就刪', async () => {
  const { fade } = await import('../server/gate.ts'), me = await signUp('again@example.com'); config.dailyLimit = 2; await ask(me); await ask(me); assert.equal((await ask(me)).status, 429); assert.equal((await call(me, 'DELETE', '/api/me')).status, 200);
  const kept = db.prepare("select who, n from used where who like 'box:%'").all() as { who: string; n: number }[]; assert.equal(kept.length, 1); assert.equal(kept[0].n, 2); assert.doesNotMatch(kept[0].who, /again|example/); const back = await signUp('again@example.com'); assert.notEqual(back.id, me.id); assert.equal((await ask(back)).status, 429); config.dailyLimit = 0;
  await call(back, 'DELETE', '/api/me'); assert.equal(db.prepare("select count(*) n from used where who like 'box:%'").get()!.n, 1); fade(db, '2999-01-01'); assert.equal(db.prepare("select count(*) n from used where who like 'box:%'").get()!.n, 0);
});

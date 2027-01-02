// 這台存的是誰的：刪掉、退出、登出、換人登入，剛好碰到連不上的時候，不該消失的不會消失，該收走的不會又跑回來
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { ask, cards, device, done, dozy, edit, erase, fresh, HOME, idle, mail, plan, quiet, ready, sent, signIn, signUp, sleep, stored, tab, trip, wake, tardy } from './helpers.ts';

const list = (p: Page) => p.locator('#list .open'), toast = (p: Page) => p.locator('.toast'), wait = (ms: number) => new Promise(ok => setTimeout(ok, ms));
const spend = async (p: Page, n: number, what: string) => { await tab(p, '記帳'); await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill(String(n)); await p.getByLabel('項目').fill(what); await done(p); await expect(p.locator('.day-c button', { hasText: what })).toBeVisible(); };
/** 切出去再切回來：剛刪掉的真的刪，也會對一次雲端 */
const blink = async (p: Page) => { for (const h of [true, false]) await p.evaluate(h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, h); };
/** 連上了，對一次雲端 */
const sync = (p: Page) => p.evaluate(() => { dispatchEvent(new Event('online')); });
const beside = async (c: BrowserContext, url: string) => { const q = await c.newPage(); await quiet(q); await q.goto(url); return q; };
const key = async (c: BrowserContext) => (await c.cookies()).map(x => `${x.name}=${x.value}`).join('; ');
/** 主機上這個人現在有的：每天幾站、幾句話 */
const above = async (cookie: string) => ((await (await fetch(HOME + 'api/trips/sync', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{"known":{}}' })).json()) as { recs: { id: string; trip: { days: { slots: unknown[] }[] }; messages: { role: string; parts: { text?: string }[] }[] }[] }).recs.map(r => ({ id: r.id, days: r.trip.days.map(d => d.slots.length).join('/'), said: r.messages.filter(m => m.role === 'user').map(m => m.parts[0].text) }));
/** 這台存著哪些東西 */
const here = (p: Page) => p.evaluate(() => Object.keys(localStorage).filter(k => /^tpw:(trip|chat|money|run|gone|left)/.test(k)).sort());
/** 這台什麼都不留。主機先做完、回應晚一點才到，所以要等 */
const clean = (p: Page) => expect.poll(() => here(p)).toEqual([]);
const menu = (p: Page) => p.getByRole('button', { name: /^帳號/ }).click(), out = async (p: Page) => { await menu(p); await p.getByRole('button', { name: '登出', exact: true }).click(); };
/** 在這台走登入畫面。前面已經打開的話，從填信箱開始 */
const login = async (p: Page, email: string) => { if (!(await p.getByLabel('信箱').isVisible())) await p.getByRole('button', { name: '登入', exact: true }).first().click(); await p.getByLabel('信箱').fill(email); await p.getByLabel('信箱').press('Enter'); await expect(p.getByLabel('或輸入信裡的 6 位數')).toBeVisible(); await p.getByLabel('或輸入信裡的 6 位數').fill((await mail(email)).code); await expect(p.getByRole('dialog', { name: '去收信' })).toHaveCount(0); };
const person = async (b: Browser, name: string) => { const d = await device(b), email = await signUp(d.p, name); return { ...d, email }; };
const lapse = async (c: BrowserContext, p: Page) => { await c.clearCookies(); await p.reload(); await expect(p.locator('.sheet .lead')).toHaveText('登入過期了，再登入一次，新的修改才存得上去。'); await p.getByRole('button', { name: '取消' }).click(); };

test('第一次排的按了復原，雲端那份剛好沒刪成：重排的不會過一會兒被當成舊的刪掉', async ({ browser }) => {
  const { c, p } = await ready(browser), me = await key(c); let left = 1; await p.route('**/api/trips/*', r => (r.request().method() === 'DELETE' && left-- > 0 ? r.abort() : r.continue()));
  await tab(p, '對話'); await p.locator('.log').getByRole('button', { name: '復原' }).click(); await expect(toast(p)).toHaveText('已復原'); await p.getByRole('button', { name: '開始排' }).click(); await idle(p); await stored(p); await spend(p, 1200, '晚餐'); await sent(p);
  await sync(p); await wait(1500); expect((await above(me)).map(x => x.days)).toEqual(['3/3/3']); await fresh(p); await expect(list(p)).toHaveCount(1); await p.reload(); await expect(list(p)).toHaveCount(1); await c.close();
});
test('退出別人的行程沒送到，換建立的人在這台登入：他的行程還在', async ({ browser }) => {
  const a = await ready(browser), owner = await key(a.c), [{ id }] = await above(owner), { links } = await (await fetch(`${HOME}api/trips/${id}/share`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: owner }, body: '{"role":"edit"}' })).json() as { links: { edit: { token: string } } };
  const b = await person(browser, '阿美'), names = async () => ((await (await fetch(`${HOME}api/trips/${id}/share`, { headers: { cookie: owner } })).json()) as { people: unknown[] }).people.length; await b.p.goto(`${HOME}?join=${links.edit.token}`); await expect(cards(b.p)).toHaveCount(9); await fresh(b.p); await b.p.route('**/api/trips/*', r => (r.request().method() === 'DELETE' ? r.abort() : r.continue()));
  await erase(b.p); await blink(b.p); await expect(list(b.p)).toHaveCount(0); await out(b.p); await expect(toast(b.p)).toContainText('登出了'); expect(await names(), '主機還沒聽到').toBe(2); await b.p.unroute('**/api/trips/*');
  await login(b.p, a.email); await expect(list(b.p)).toHaveCount(1); await wait(500); expect((await above(owner)).map(x => x.days)).toEqual(['3/3/3']); await expect(cards(a.p)).toHaveCount(9);
  // 他自己再登入，那次退出才補上去
  await out(b.p); await expect(list(b.p)).toHaveCount(0); await login(b.p, b.email); await expect.poll(names).toBe(1); await expect(list(b.p)).toHaveCount(0); expect((await above(owner)).length).toBe(1); await a.c.close(); await b.c.close();
});
test('改完馬上走，路線晚一點才查到：刪掉的、登出的，都不會又存回這台', async ({ browser }) => {
  for (const how of ['刪掉', '登出']) {
    const { c, p } = await ready(browser), me = await key(c); let go = () => {}; const slow = new Promise<void>(ok => { go = ok; }); await p.route('**/api/route', async r => { await slow; await r.continue().catch(() => {}); });
    await edit(p, '林百貨'); await stored(p); await fresh(p); if (how === '刪掉') { await erase(p); await blink(p); await expect.poll(async () => (await above(me)).length).toBe(0); } else { await out(p); await expect(toast(p)).toContainText('登出了'); } await expect(list(p)).toHaveCount(0); await clean(p);
    const back = p.waitForResponse('**/api/route'); go(); await back; await wait(300); expect(await here(p), how).toEqual([]); await p.reload(); await expect(p.locator('.home')).toBeVisible(); await expect(list(p)).toHaveCount(0); await c.close();
  }
});
test('登入過期，換別人登入：前一個人的從畫面收走，沒存上去的留著；他再登入就補上去', async ({ browser }) => {
  const a = await ready(browser), { c, p } = a, me = await key(c), b = await person(browser, '阿美'); await b.c.close(); let n = 0; p.on('request', r => { if (/api\/trips\//.test(r.url())) n++; });
  await lapse(c, p); await edit(p, '赤崁樓'); await spend(p, 300, '計程車'); await tab(p, '對話'); await ask(p, '再加一天'); await idle(p); await p.locator('.banner').getByRole('button', { name: '登入' }).click(); await login(p, b.email);
  await expect(p.locator('.home')).toBeVisible(); await expect(list(p)).toHaveCount(0); await expect(toast(p)).toHaveText('已登入。上一個帳號有修改還沒存上雲端，用那個帳號登入就會補上去'); const was = n; await wait(3000); expect(n - was, '不會一直問').toBeLessThan(4); expect(await above(await key(c))).toEqual([]);
  expect((await above(me))[0].days, '還沒補上去').toBe('3/3/3'); await out(p); await expect(p.getByRole('button', { name: '登入', exact: true })).toBeVisible(); await login(p, a.email); await expect(list(p)).toHaveCount(1); await expect.poll(async () => (await above(me))[0]).toEqual({ id: expect.any(String), days: '2/3/3/1', said: ['台南', expect.any(String), '再加一天'] });
  await list(p).click(); await tab(p, '記帳'); await expect(p.locator('#p-money').getByText('計程車')).toBeVisible(); await sent(p); expect((await here(p)).filter(k => /left/.test(k))).toEqual([]); await c.close();
});
test('刪掉的不會跑回來：登入過期的時候刪、刪了馬上登出、第一次上傳的回應掉了就刪', async ({ browser }) => {
  { const { c, p, email } = await ready(browser), me = await key(c); await lapse(c, p); await fresh(p); await erase(p); await blink(p); await expect(list(p)).toHaveCount(0); expect((await above(me)).length).toBe(1); await login(p, email); await expect.poll(async () => (await above(me)).length).toBe(0); await expect(list(p)).toHaveCount(0); await clean(p); await c.close(); }
  { const { c, p, email } = await ready(browser), me = await key(c); await fresh(p); await erase(p); await out(p); await expect(toast(p)).toContainText('登出了'); await login(p, email); await wait(500); await expect(list(p)).toHaveCount(0); expect(await above(await key(c))).toEqual([]); expect(me).not.toBe(''); await c.close(); }
  { const { c, p } = await device(browser); await signUp(p, '小明'); const me = await key(c); let left = 1; await p.route('**/api/trips/*', async r => { if (r.request().method() !== 'PUT' || left-- <= 0) return r.continue(); await r.fetch(); await r.abort(); }); await plan(p); await idle(p); await expect.poll(async () => (await above(me)).length).toBe(1); await fresh(p); await erase(p); await blink(p); await expect.poll(async () => (await above(me)).length).toBe(0); await p.reload(); await wait(800); await expect(list(p)).toHaveCount(0); await c.close(); }
});
test('第一次上傳主機收到了，這台沒聽到：別台接著改的不會被蓋掉；兩台都改過，就各留一份', async ({ browser }) => {
  const a = await device(browser), email = await signUp(a.p, '小明'), me = await key(a.c), b = await device(browser); await signIn(b.p, email); let lost = false, down = false, hold = false, go = () => {}; const held = new Promise<void>(ok => { go = ok; });
  await a.c.route('**/api/trips/**', async r => { if (down) return r.abort(); if (/chat$/.test(r.request().url())) { hold = true; await held; } if (lost && r.request().method() === 'PUT' && !/chat$/.test(r.request().url())) { lost = false; down = true; await r.fetch(); return r.abort(); } return r.fallback(); });
  const days = async () => (await above(me)).map(x => x.days).sort(), lose = async () => { lost = true; await plan(a.p); await idle(a.p); await expect.poll(() => down).toBe(true); }, also = async (n: number) => { await sync(b.p); await expect(list(b.p)).toHaveCount(n); await list(b.p).first().click(); await expect(cards(b.p)).toHaveCount(9); await edit(b.p, '赤崁樓', '林百貨'); await stored(b.p); await fresh(b.p); };
  // 開著、傳完沒再動過：馬上換成別台改過的那份，對話還在存的時候又改的也算在那份上
  await lose(); await also(1); down = false; await sync(a.p); await expect.poll(() => hold).toBe(true); await tab(a.p, '行程'); await edit(a.p, '大東夜市'); await expect(cards(a.p)).toHaveCount(6); go(); await stored(a.p); await wait(500); expect(await above(me)).toEqual([{ id: expect.any(String), days: '0/3/3', said: ['台南', expect.any(String)] }]); await expect(cards(a.p)).toHaveCount(6);
  // 兩台都改過：分不出先後，各留一份
  await fresh(a.p); await lose(); await tab(a.p, '行程'); await edit(a.p, '大東夜市'); await expect(cards(a.p)).toHaveCount(8); await also(2); down = false; await sync(a.p); await expect(a.p.locator('.home')).toBeVisible(); await expect(toast(a.p)).toHaveText('別台也改過這份，這台改的另外留了一份'); await expect(list(a.p)).toHaveCount(3); await sync(a.p); await stored(a.p); await expect.poll(days).toEqual(['0/3/3', '1/3/3', '2/3/3']);
  // 沒聽到就關掉了，之後再打開
  await lose(); await also(4); await a.p.goto('about:blank'); down = false; await a.p.goto(HOME); await stored(a.p); await wait(500); expect(await days()).toEqual(['0/3/3', '1/3/3', '1/3/3', '2/3/3']); await tab(a.p, '行程'); await expect(cards(a.p)).toHaveCount(7); await fresh(a.p); await expect(list(a.p)).toHaveCount(4); expect(a.errors.filter(e => !/^Failed to load/.test(e))).toEqual([]); await a.c.close(); await b.c.close();
});
/** 這台的網路時好時壞。lose：下一個這種請求主機做了、回應掉在路上，之後全斷。hold：下一個這種請求卡在路上，按 go 才放行 */
const shaky = async (c: BrowserContext) => {
  const s = { down: false, lose: '', hold: '', held: false, go: () => {} }; await c.route('**/api/trips/**', async r => {
    const q = r.request(), at = new URL(q.url()).pathname, kind = /\/ops$/.test(at) ? 'ops' : /\/trips\/\w+$/.test(at) ? q.method() : ''; if (s.down) return r.abort(); if (kind && kind === s.lose) { s.lose = ''; s.down = true; await r.fetch(); return r.abort(); } if (!kind || kind !== s.hold) return r.fallback();
    s.hold = ''; const slow = new Promise<void>(ok => { s.go = ok; }); s.held = true; if (kind !== 'GET') { await slow; return r.fallback(); } const x = await r.fetch(); await slow; await r.fulfill({ response: x }).catch(() => {});
  }); return s;
};
test('網路斷斷續續，只有這一台：第一次上傳、補傳的回應都掉了，中間又一直改，還是同一份，帳也在上面', async ({ browser }) => {
  const { c, p } = await device(browser); await signUp(p, '小明'); const me = await key(c), net = await shaky(c); net.lose = 'PUT'; await plan(p); await idle(p); await expect.poll(() => net.down).toBe(true); await spend(p, 50, '早餐'); await tab(p, '行程'); await edit(p, '赤崁樓'); await expect(cards(p)).toHaveCount(8);
  net.lose = 'ops'; net.down = false; await sync(p); await expect.poll(() => net.down, { timeout: 20_000 }).toBe(true); await edit(p, '林百貨'); await expect(cards(p)).toHaveCount(7); await wait(300); net.down = false; await sync(p); await stored(p); await sent(p); await wait(300);
  const all = await above(me); expect(all.map(x => x.days)).toEqual(['1/3/3']); await expect(cards(p)).toHaveCount(7); expect((await (await fetch(`${HOME}api/trips/${all[0].id}/money`, { headers: { cookie: me } })).json()).rows.map((r: { name?: string }) => r.name)).toContain('早餐'); await fresh(p); await expect(list(p)).toHaveCount(1); await c.close();
});
/** 小明的兩台都改過同一份：這台第一次上傳的回應掉了，改了之後正要補傳，卡在 hold 那一步 */
const split = async (browser: Browser, hold: 'GET' | 'ops', open = false) => {
  const a = await device(browser), email = await signUp(a.p, '小明'), me = await key(a.c), b = await device(browser), net = await shaky(a.c), also = async () => { await edit(b.p, '赤崁樓', '林百貨'); await stored(b.p); }; await signIn(b.p, email); net.lose = 'PUT'; await plan(a.p); await idle(a.p); await expect.poll(() => net.down).toBe(true); await tab(a.p, '行程'); await edit(a.p, '大東夜市'); await expect(cards(a.p)).toHaveCount(8); if (!open) await fresh(a.p);
  await sync(b.p); await expect(list(b.p)).toHaveCount(1); await list(b.p).click(); await expect(cards(b.p)).toHaveCount(9); if (hold === 'GET') await also(); net.hold = hold; net.down = false; await sync(a.p); await expect.poll(() => net.held, { timeout: 20_000 }).toBe(true); return { a, b, me, net, also, end: async () => { await a.c.close(); await b.c.close(); } };
};
for (const how of ['刪掉', '刪掉，還能復原的那幾秒', '在旁邊的分頁登出']) test(`補傳到一半${how}：晚到的回應不會換個代號把它放回來`, async ({ browser }) => {
  const { a: { c, p }, me, net, end } = await split(browser, 'GET'); if (how === '在旁邊的分頁登出') await p.evaluate(() => { const k = 'tpw:me', v = localStorage.getItem(k); localStorage.removeItem(k); dispatchEvent(new StorageEvent('storage', { key: k, oldValue: v, newValue: null })); }); else { await erase(p); if (how === '刪掉') await blink(p); }
  await expect(list(p)).toHaveCount(0); net.go(); await wait(800); await expect(list(p)).toHaveCount(0); if (how === '在旁邊的分頁登出') { await c.clearCookies(); await signUp(p, '小美'); await sync(p); await wait(800); expect(await above(await key(c))).toEqual([]); } else { await blink(p); await expect.poll(() => above(me), { timeout: 15_000 }).toEqual([]); }
  await expect(list(p)).toHaveCount(0); expect((await here(p)).filter(k => /trip|chat/.test(k))).toEqual([]); await end();
});
for (const open of [false, true]) test(`補傳的前一刻別台剛好改了（這台${open ? '開著那份' : '在首頁'}）：不會整份蓋掉，各留一份`, async ({ browser }) => {
  const { a: { p }, me, net, also, end } = await split(browser, 'ops', open); await also(); net.go(); if (open) await expect(toast(p)).toHaveText('別台也改過這份，這台改的另外留了一份'); await expect(list(p)).toHaveCount(2); await sync(p); await stored(p); await expect.poll(async () => (await above(me)).map(x => x.days).sort()).toEqual(['1/3/3', '2/3/3']); await expect(list(p)).toHaveCount(2); await end();
});
test('睡著的分頁醒來才收到「登出了」，那時候已經換人登入：新的人不會被登出，還沒傳上去的行程也還在', async ({ browser }) => {
  const { c, p } = await ready(browser), mei = await person(browser, '阿美'); await mei.c.close(); const q = await c.newPage(); await quiet(q); await dozy(q);
  await q.goto(HOME); await expect(list(q)).toHaveCount(1); await q.locator('#msg').fill('偷偷去台東'); await sleep(q); await fresh(p); await out(p); await expect(toast(p)).toContainText('登出了'); await login(p, mei.email);
  let full = true; await c.route('**/api/trips/*', r => (full && r.request().method() === 'PUT' ? r.fulfill({ status: 503, json: { error: '等一下再試' } }) : r.fallback())); await plan(p); await idle(p); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9);
  await wake(q); await wait(800); await expect(q.locator('#msg')).toHaveValue(''); await expect(cards(p)).toHaveCount(9); expect(await p.evaluate(() => JSON.parse(localStorage['tpw:me'] ?? '{}').email)).toBe(mei.email); expect((await here(p)).filter(k => /left/.test(k))).toEqual([]);
  full = false; await sync(p); await stored(p); expect((await above(await key(c))).map(x => x.days)).toEqual(['3/3/3']); await expect(list(q)).toHaveCount(1); await c.close();
});
for (const how of ['登出了', '登入過期了']) test(`睡著的分頁醒來，上一個人${how}、這台換人登入，開的是同一份：新的人講的、記的、還沒送的都在，不會收到上一個人名下`, async ({ browser }) => {
  test.setTimeout(120_000); const { c, p, email } = await ready(browser), me = await key(c), url = p.url(), [{ id }] = await above(me), at = `${HOME}api/trips/${id}`, { links } = await (await fetch(at + '/share', { method: 'POST', headers: { 'content-type': 'application/json', cookie: me }, body: '{"role":"edit"}' })).json(), b = await person(browser, '小美'); await b.p.goto(`${HOME}?join=${links.edit.token}`); await expect(cards(b.p)).toHaveCount(9); const hers = await key(b.c); await b.c.close();
  // 小明在第二個分頁拿掉一站，還沒送出去，那個分頁就睡著了
  if (how === '登入過期了') await lapse(c, p); const q = await c.newPage(); await quiet(q); await dozy(q); await q.route('**/api/trips/*/ops', r => r.abort()); await q.goto(url); await expect(cards(q)).toHaveCount(9); await edit(q, '赤崁樓'); await expect(cards(q)).toHaveCount(8); await expect(cards(p)).toHaveCount(8); await sleep(q); await p.bringToFront();
  // 換小美在這台登入。講了一句、記了一筆只給自己看的；沒網路的時候又拿掉一站、記了一筆
  if (how === '登出了') { await stored(p); await fresh(p); await out(p); await expect(toast(p)).toContainText('登出了'); } else await p.locator('.banner').getByRole('button', { name: '登入' }).click(); await login(p, b.email); await expect(p.locator('.home')).toBeVisible(); await expect(list(p)).toHaveCount(1); await list(p).click(); const n = how === '登出了' ? 8 : 9; await expect(cards(p)).toHaveCount(n);
  await tab(p, '對話'); await ask(p, '第二天鬆一點，我要偷偷去買戒指'); await idle(p); await stored(p); await tab(p, '記帳'); await expect(p.locator('.crew li')).toHaveCount(3); await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill('88000'); await p.getByLabel('項目').fill('求婚戒指'); await p.getByRole('button', { name: '自己的' }).click(); await done(p); await sent(p);
  await c.setOffline(true); await tab(p, '行程'); const had = await cards(p).count(); await edit(p, '林百貨'); await spend(p, 1200, '按摩');
  await wake(q); await wait(1000); await expect(p.locator('.day-c button', { hasText: '按摩' })).toBeVisible(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(had - 1); expect(await p.evaluate(() => JSON.parse(localStorage['tpw:me']).name)).toBe('小美'); await expect(q.locator('.home')).toBeVisible(); await expect(list(q)).toHaveCount(1);
  const left = await p.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('tpw:left:')).map(([, v]) => v as string)); expect(left.length).toBe(how === '登出了' ? 0 : 1); expect(left.join()).not.toMatch(/戒指|按摩/);
  await c.setOffline(false); await sync(p); await stored(p); await sent(p); const rows = async (cookie: string) => ((await (await fetch(at + '/money', { headers: { cookie } })).json()).rows as { k: string; name?: string }[]).filter(r => r.k === 'cost').map(r => r.name).sort(); expect(await rows(hers)).toEqual(['按摩', '求婚戒指'].sort());
  // 小美登出，小明再登入：看不到她講的、她自己的帳；他沒送出去的那一站也補上去了
  await fresh(p); await out(p); await expect(toast(p)).toContainText('登出了'); await login(p, email); await expect(list(p)).toHaveCount(1); await list(p).click(); await stored(p); const first = async () => (await (await fetch(at, { headers: { cookie: hers } })).json()).trip.days[0].slots.map((s: { name: string }) => s.name); await expect.poll(first).toEqual(['大東夜市']);
  await tab(p, '對話'); await expect(p.locator('.log .user').first()).toBeVisible(); await expect(p.locator('.log')).not.toContainText('戒指'); await tab(p, '記帳'); await expect(p.locator('.day-c button', { hasText: '按摩' })).toBeVisible(); await expect(p.locator('#p-money')).not.toContainText('戒指'); expect((await above(await key(c)))[0].said.join()).not.toContain('戒指'); await c.close();
});
test('同一個人登出又登入，睡著的分頁醒來：不會當成刪掉了，沒網路的時候改的、記的也都在', async ({ browser }) => {
  const a = await ready(browser), me = await key(a.c), [{ id }] = await above(me); await a.c.close(); const { c, p: q } = await device(browser); await dozy(q); await q.reload(); await signIn(q, a.email); await expect(list(q)).toHaveCount(1); await sleep(q);
  const p = await beside(c, HOME); await expect(list(p)).toHaveCount(1); await out(p); await expect(toast(p)).toContainText('登出了'); await login(p, a.email); await expect(list(p)).toHaveCount(1); await wait(500); await p.reload(); await expect(list(p)).toHaveCount(1); await wait(500); await list(p).click(); await expect(cards(p)).toHaveCount(9);
  await c.setOffline(true); await edit(p, '赤崁樓'); await expect(cards(p)).toHaveCount(8); await spend(p, 1200, '晚餐'); await wake(q); await wait(800); await expect(p.locator('.day-c button', { hasText: '晚餐' })).toBeVisible(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(8); await expect(list(q)).toHaveCount(1);
  await c.setOffline(false); await sync(p); await stored(p); await sent(p); const mine = await key(c); expect((await above(mine)).map(x => x.days)).toEqual(['2/3/3']); expect((await (await fetch(`${HOME}api/trips/${id}/money`, { headers: { cookie: mine } })).json()).rows.map((r: { name?: string }) => r.name)).toContain('晚餐'); await list(q).click(); await expect(cards(q)).toHaveCount(8); await c.close();
});
for (const how of ['通知晚一點才到', '通知沒有來，切回來才發現', '還沒發現就先改了一站']) test(`還沒登入就開著的分頁睡著了，旁邊登入、登出、又換了人（${how}）：前一個人的不會跑到新的人那裡`, async ({ browser }) => {
  const a = await person(browser, '小明'), b = await person(browser, '小美'); await a.c.close(); await b.c.close(); const { c, p: q } = await device(browser); await dozy(q); await q.reload(); await plan(q); await idle(q); await tab(q, '行程'); await expect(cards(q)).toHaveCount(9); await sleep(q);
  const p = await beside(c, HOME); await expect(list(p)).toHaveCount(1); await login(p, a.email); await stored(p); const his = await key(c); await out(p); await expect(toast(p)).toContainText('登出了'); await login(p, b.email); await expect(list(p)).toHaveCount(0); const hers = await key(c);
  if (how === '通知晚一點才到') await wake(q); else if (how === '還沒發現就先改了一站') { await q.getByRole('button', { name: '自己排' }).first().click(); await q.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); } else await blink(q);
  await expect(q.locator('.home')).toBeVisible(); await wait(500); await sync(p); await sync(q); await wait(1500); expect(await above(hers)).toEqual([]); expect((await here(p)).filter(k => /trip|chat|money/.test(k))).toEqual([]); await expect(list(p)).toHaveCount(0); await expect(list(q)).toHaveCount(0); await expect(q.getByRole('button', { name: '帳號：小美' })).toBeVisible();
  await out(p); await login(p, a.email); await expect(list(p)).toHaveCount(1); expect((await above(await key(c))).map(x => x.days)).toEqual(['3/3/3']); expect(his).not.toBe(''); await c.close();
});
test('沒登出就直接換了人（Google 登入比較晚才回來）：旁邊的分頁不會把新的人的東西收走、記到上一個人名下', async ({ browser }) => {
  const a = await person(browser, '小明'), b = await person(browser, '阿美'), who = (p: Page) => p.evaluate(() => JSON.parse(localStorage['tpw:me']).id as string), mei = await who(b.p), theirs = await b.c.cookies(); await b.c.close(); const { c, p } = a, q = await beside(c, HOME); await expect(q.getByRole('button', { name: /^帳號/ })).toBeVisible();
  // 阿美上次有一份沒存上雲端，收在一邊；這次主機剛好也收不下
  await q.evaluate(([mei, trip]) => { localStorage['tpw:left:' + mei] = JSON.stringify({ at: Date.now(), all: { 'tpw:trip:meitrip00001': JSON.stringify({ id: 'meitrip00001', updatedAt: Date.now(), trip }) } }); }, [mei, trip] as const); let full = true; await c.route('**/api/trips/*', r => (full && r.request().method() === 'PUT' ? r.fulfill({ status: 503, json: { error: '等一下再試' } }) : r.fallback()));
  await c.addCookies(theirs); await q.reload(); await expect(list(q)).toHaveCount(1); await wait(1000); expect((await here(q)).filter(k => /^tpw:(left|trip):/.test(k))).toEqual(['tpw:trip:meitrip00001']); await expect(list(p)).toHaveCount(1); expect(await who(p)).toBe(mei); full = false; await sync(p); await stored(p); expect((await above(await key(c))).length).toBe(1); await c.close();
});
test('中間的網路塞了一頁網頁回來（403、404、登入飯店網路那種 200）：當作沒連上，修改和帳都留著再送', async ({ browser }) => {
  const { c, p } = await ready(browser), me = await key(c), [{ id }] = await above(me), html = (status: number) => ({ status, contentType: 'text/html', body: '<html><h1>Access denied</h1></html>' }); await p.clock.install();
  // 開著的時候
  for (const [i, status] of [403, 404, 200].entries()) { let left = 1, hit = 0; await p.route('**/api/trips/*/ops', r => { hit++; return left-- > 0 ? r.fulfill(html(status)) : r.continue(); }); await edit(p, ['赤崁樓', '林百貨', '大東夜市'][i]); await expect.poll(() => hit).toBe(1); await expect(cards(p)).toHaveCount(8 - i); await p.clock.fastForward(20_000); await stored(p); expect((await above(me))[0].days).toBe(`${2 - i}/3/3`); await p.unroute('**/api/trips/*/ops'); }
  // 離線時改的、記的，回首頁才連上
  await c.setOffline(true); await p.getByRole('button', { name: '自己排' }).nth(1).click(); await p.getByRole('button', { name: /^拿掉/ }).first().click(); await done(p); await spend(p, 1200, '晚餐'); await fresh(p); let a = 1, b = 1; await p.route('**/api/trips/*/ops', r => (a-- > 0 ? r.fulfill(html(403)) : r.continue())); await p.route('**/api/trips/*/money', r => (r.request().method() === 'POST' && b-- > 0 ? r.fulfill(html(404)) : r.continue()));
  await c.setOffline(false); await expect.poll(async () => { await p.clock.fastForward(30_000); return (await above(me))[0].days; }).toBe('0/2/3'); await expect.poll(async () => { await p.clock.fastForward(10_000); return ((await (await fetch(`${HOME}api/trips/${id}/money`, { headers: { cookie: me } })).json()) as { rows: { name?: string }[] }).rows.some(r => r.name === '晚餐'); }).toBe(true); await c.close();
});
test('對話沒存上去：關掉再打開會補送；另一台同時也在聊，兩邊的都留著', async ({ browser }) => {
  const a = await ready(browser), me = await key(a.c), b = await device(browser); await signIn(b.p, a.email); await expect(list(b.p)).toHaveCount(1); let off = true; await a.p.route('**/api/trips/*/chat', r => (off ? r.abort() : r.continue()));
  await tab(a.p, '對話'); await ask(a.p, '再加一天'); await idle(a.p); await expect.poll(async () => (await above(me))[0].days).toBe('3/3/3/1'); await fresh(a.p); await list(b.p).click(); await tab(b.p, '對話'); await ask(b.p, '第二天鬆一點'); await idle(b.p); await expect.poll(async () => (await above(me))[0].said.at(-1)).toBe('第二天鬆一點'); expect((await above(me))[0].said).not.toContain('再加一天');
  off = false; await a.p.reload(); await expect.poll(async () => (await above(me))[0].said.slice(-2).sort()).toEqual(['再加一天', '第二天鬆一點']); await list(a.p).click(); await tab(a.p, '對話'); for (const x of ['再加一天', '第二天鬆一點']) await expect(a.p.locator('.log .user', { hasText: x })).toHaveCount(1);
  await blink(b.p); await sync(b.p); for (const x of ['再加一天', '第二天鬆一點']) await expect(b.p.locator('.log .user', { hasText: x })).toHaveCount(1); await a.c.close(); await b.c.close();
});
test('路線晚一點才查到，對話已經往前走了：別台剛聊的不會被舊的蓋掉，AI 正在寫的關掉再開也接得回來', async ({ browser }) => {
  const a = await ready(browser), me = await key(a.c), b = await device(browser); await signIn(b.p, a.email); await list(b.p).click(); await tab(b.p, '對話'); await ask(b.p, '第二天鬆一點'); await idle(b.p); await expect.poll(async () => (await above(me))[0].said.at(-1)).toBe('第二天鬆一點');
  let go = () => {}, slow = new Promise<void>(ok => { go = ok; }), asked = 0; const late = async () => { const back = a.p.waitForResponse('**/api/route'); go(); await back; await wait(150); }; await a.p.route('**/api/route', async r => { asked++; await slow; await r.continue().catch(() => {}); });
  await edit(a.p, '林百貨'); await expect.poll(() => asked).toBe(1); await sync(a.p); await tab(a.p, '對話'); const theirs = a.p.locator('.log .user', { hasText: '第二天鬆一點' }); await expect(theirs).toHaveCount(1); await late(); await stored(a.p); await wait(500); expect((await above(me))[0].said.at(-1)).toBe('第二天鬆一點'); await expect(theirs).toHaveCount(1);
  slow = new Promise<void>(ok => { go = ok; }); await tab(a.p, '行程'); await a.p.getByRole('button', { name: '自己排' }).nth(2).click(); await a.p.getByRole('button', { name: '拿掉「神農街」' }).click(); await done(a.p); await expect.poll(() => asked).toBe(2); await tab(a.p, '對話'); await ask(a.p, '再加一天'); await expect.poll(() => a.p.evaluate(() => JSON.parse(localStorage[Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!]).trip.days.length)).toBe(4); await late(); await a.p.reload(); await idle(a.p);
  await expect(a.p.locator('.log')).toContainText('加好了，第 4 天早上去孔廟。'); await stored(a.p); await expect.poll(async () => (await above(me))[0]).toEqual({ id: expect.any(String), days: '2/3/2/1', said: ['台南', expect.any(String), '第二天鬆一點', '再加一天'] }); await a.c.close(); await b.c.close();
});
test('別台聊的：重新整理就看得到；這個分頁在等 AI、旁邊的分頁先拿到，寫完也都還在', async ({ browser }) => {
  const a = await ready(browser), me = await key(a.c), b = await device(browser), line = (p: Page, x: string) => p.locator('.log .user', { hasText: x }), said = async () => (await above(me))[0].said.slice(2); await signIn(b.p, a.email); await list(b.p).click(); await tab(b.p, '對話'); await ask(b.p, '第二天鬆一點'); await idle(b.p); await expect.poll(said).toEqual(['第二天鬆一點']);
  await tab(a.p, '對話'); await expect(line(a.p, '第二天鬆一點')).toHaveCount(0); await a.p.reload(); await expect(line(a.p, '第二天鬆一點')).toHaveCount(1);
  const q = await beside(a.c, a.p.url()); await tab(q, '對話'); await ask(b.p, '第三天太趕了'); await idle(b.p); await expect.poll(said).toEqual(['第二天鬆一點', '第三天太趕了']); await ask(a.p, '換成去京都'); await sync(q); await wait(800); await expect(a.p.locator('.wait')).toBeVisible(); await idle(a.p); await wait(800);
  expect((await said()).sort()).toEqual(['換成去京都', '第三天太趕了', '第二天鬆一點'].sort()); for (const p of [a.p, q]) for (const x of ['第二天鬆一點', '第三天太趕了', '換成去京都']) await expect(line(p, x)).toHaveCount(1); await a.c.close(); await b.c.close();
});
test('AI 還在寫，旁邊的分頁把那份刪掉：這邊也收掉，寫完不會又存回來', async ({ browser }) => {
  const { c, p } = await device(browser); await plan(p); await idle(p); const q = await beside(c, HOME); await expect(list(q)).toHaveCount(1); await tab(p, '對話'); await ask(p, '再加一天'); await expect(p.locator('.wait')).toBeVisible(); await q.bringToFront(); await erase(q); await blink(q); await expect(list(q)).toHaveCount(0);
  await expect(p.locator('.home')).toBeVisible(); await expect(toast(p)).toHaveText('這份行程在另一個分頁刪掉了'); await wait(1500); expect(await here(p)).toEqual([]); await expect(list(p)).toHaveCount(0); await c.close();
});
/** 主機回了，但要等 go 才送到這一頁 */
const late = async (p: Page, url: string) => { let go = () => {}, hit = false; const slow = new Promise<void>(ok => { go = ok; }); await p.route(url, async r => { const x = await r.fetch(); hit = true; await slow; await r.fulfill({ response: x }).catch(() => {}); }); return { go: () => go(), hit: () => expect.poll(() => hit).toBe(true) }; };
test('旁邊的分頁正在問「我是誰」的時候登出：晚到的答案不會把人放回來，也不會說成登入過期', async ({ browser }) => {
  const { c, p } = await ready(browser); await fresh(p); const q = await c.newPage(); await quiet(q); const me = await late(q, '**/api/me'); await q.goto(HOME); await me.hit(); await p.bringToFront(); await out(p); await expect(toast(p)).toContainText('登出了'); me.go(); await wait(800);
  for (const x of [q, p]) { await expect(x.getByRole('button', { name: '登入', exact: true })).toBeVisible(); await expect(x.getByRole('dialog')).toHaveCount(0); await expect(x.locator('.banner')).toHaveCount(0); await expect(list(x)).toHaveCount(0); } expect(await p.evaluate(() => Object.keys(localStorage).filter(k => /^tpw:(me|was|bye|trip|chat)/.test(k)))).toEqual([]); await c.close();
});
test('網路慢，主機還沒說他是誰就按了送出：登入著的人直接開始排；沒登入的人，登入框一打開就能填', async ({ browser }) => {
  const need = (p: Page) => p.route('**/api/config', async r => { const x = await r.fetch(), j = await x.json(); j.login.required = true; await r.fulfill({ response: x, json: j }); }), go = async (p: Page) => { await need(p); const me = await late(p, '**/api/me'); await p.reload(); await me.hit(); await p.getByRole('button', { name: /^台南三天兩夜/ }).click(); return me; };
  { const { c, p } = await person(browser, '小明'), me = await go(p); await expect(p.locator('.quiz')).toBeVisible(); await expect(p.getByRole('dialog')).toHaveCount(0); me.go(); await p.locator('.quiz input[type=date]').fill('2027-03-12'); await p.getByRole('button', { name: '開始排' }).click(); await idle(p); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); await stored(p); await c.close(); }
  { const { c, p } = await device(browser), me = await go(p); await expect(p.locator('.sheet .lead')).toHaveText('登入才能請 AI 排行程。'); await expect(p.getByLabel('信箱')).toBeFocused(); me.go(); await wait(500); await expect(p.locator('.sheet .lead')).toHaveCount(1); await expect(p.getByLabel('信箱')).toBeFocused(); await c.close(); }
});
test('按邀請連結、當場登入：加入的時候還有一次同步在路上，照樣打開那一份，不會停在首頁沒反應', async ({ browser }) => {
  const a = await ready(browser), [{ id }] = await above(await key(a.c)), { links } = await (await fetch(`${HOME}api/trips/${id}/share`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: await key(a.c) }, body: '{"role":"edit"}' })).json(), { c, p } = await device(browser, `${HOME}?join=${links.edit.token}`), sync = await late(p, '**/api/trips/sync');
  await p.route('**/api/join/*', async r => { if (r.request().method() === 'POST') await sync.hit(); /* 同步先到主機 */ await r.continue(); }); const joined = p.waitForResponse(r => r.url().includes('/api/join/') && r.request().method() === 'POST'); await expect(p.getByLabel('信箱')).toBeVisible(); await login(p, `mei${Date.now()}@example.com`); await joined; await wait(300); sync.go(); await expect(toast(p)).toContainText('加入「台南'); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); await c.close(); await a.c.close();
});
test('「記一筆」開著的時候，別人才加入（或帳本才載到）：沒動過就是一起分，不會悄悄記成自己的', async ({ browser }) => {
  const a = await ready(browser), me = await key(a.c), [{ id }] = await above(me), { links } = await (await fetch(`${HOME}api/trips/${id}/share`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: me }, body: '{"role":"edit"}' })).json(), b = await person(browser, '小美'), { p } = a;
  await tab(p, '記帳'); await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill('300'); await p.getByLabel('項目').fill('晚餐'); await expect(p.getByRole('button', { name: '一起分', exact: true })).toHaveCount(0);
  await b.p.goto(`${HOME}?join=${links.edit.token}`); await tab(b.p, '記帳'); await expect(p.getByRole('button', { name: '一起分', exact: true })).toHaveAttribute('aria-pressed', 'true'); for (const who of ['你', '小美']) await expect(p.getByRole('group', { name: '誰要分' }).getByRole('checkbox', { name: new RegExp(who) })).toBeChecked();
  await done(p); await sent(p); await expect(b.p.locator('.day-c button', { hasText: '晚餐' })).toBeVisible(); await a.c.close(); await b.c.close();
});
test('網路慢，主機還沒說他是誰就打開記帳：帳上的「你」還是他，不會多出一個人', async ({ browser }) => {
  const a = await ready(browser), { p } = a, me = await key(a.c), [{ id }] = await above(me), at = `${HOME}api/trips/${id}`, { links } = await (await fetch(at + '/share', { method: 'POST', headers: { 'content-type': 'application/json', cookie: me }, body: '{"role":"edit"}' })).json(), b = await person(browser, '小美'), own = await p.evaluate(() => JSON.parse(localStorage['tpw:me']).id);
  await b.p.goto(`${HOME}?join=${links.edit.token}`); await tab(b.p, '記帳'); await expect(b.p.locator('.crew li')).toHaveCount(3); await spend(b.p, 100, '早餐'); await sent(b.p); await tab(p, '記帳'); await expect(p.locator('.crew li')).toHaveCount(3); await expect(p.locator('.day-c button', { hasText: '早餐' })).toBeVisible(); await sent(p); // 早餐到了才算這台看過，不然重新整理之後當然沒有
  const who = await late(p, '**/api/me'); await p.reload(); await who.hit(); await tab(p, '記帳'); await expect(p.locator('.crew li')).toHaveCount(3); await expect(p.locator('.sums')).toContainText('你要給別人'); await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill('300'); await p.getByLabel('項目').fill('晚餐');
  who.go(); await wait(600); await done(p); await sent(p); const { rows } = await (await fetch(at + '/money', { headers: { cookie: me } })).json(), c = rows.find((r: { name?: string }) => r.name === '晚餐'); expect([c.by, c.to.length, c.mine]).toEqual([own, 2, undefined]); expect(rows.filter((r: { k: string }) => r.k === 'who').length).toBe(2); await a.c.close(); await b.c.close();
});
test('手機只在首頁對過雲端、沒打開過那份：出國沒網路才打開，帳都在，也知道跟誰分', async ({ browser }) => {
  const a = await ready(browser), me = await key(a.c), [{ id }] = await above(me), { links } = await (await fetch(`${HOME}api/trips/${id}/share`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: me }, body: '{"role":"edit"}' })).json(), b = await person(browser, '小美'); await b.p.goto(`${HOME}?join=${links.edit.token}`); await tab(b.p, '記帳'); await expect(b.p.locator('.crew li')).toHaveCount(3); await spend(b.p, 100, '早餐'); await sent(b.p);
  const { c, p } = await device(browser); await signIn(p, a.email); await expect(list(p)).toHaveCount(1); await expect.poll(() => p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:money:')).length)).toBe(1);
  await c.setOffline(true); await list(p).click(); await tab(p, '記帳'); await expect(p.locator('.day-c button', { hasText: '早餐' })).toContainText('小美付，2 人分'); await expect(p.locator('.crew li')).toHaveCount(3); await spend(p, 300, '晚餐');
  await c.setOffline(false); await sent(p); await expect(b.p.locator('.day-c button', { hasText: '晚餐' })).toContainText('小明付，2 人分');
  // 帳本真的拿不到：不知道跟誰分，要先講這筆只有自己看得到
  const d = await device(browser), hint = d.p.locator('.sheet .hint', { hasText: '先記成自己的' }); await d.p.route('**/api/trips/*/money*', r => r.abort()); await signIn(d.p, a.email); await list(d.p).click(); await tab(d.p, '記帳'); await d.p.getByRole('button', { name: '記一筆' }).click(); await expect(hint).toBeVisible(); await d.p.unroute('**/api/trips/*/money*'); await sync(d.p); await expect(d.p.getByRole('button', { name: '一起分', exact: true })).toHaveAttribute('aria-pressed', 'true'); await expect(hint).toHaveCount(0); for (const x of [a, b, d, { c }]) await x.c.close();
});
test('跟雲端對到一半就登出：晚到的回應不會把行程放回這台', async ({ browser }) => {
  const { c, p } = await ready(browser); await fresh(p); let go = () => {}, hit = false; const slow = new Promise<void>(ok => { go = ok; }); await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^tpw:(trip|chat):/.test(k)) localStorage.removeItem(k); }); await p.route('**/api/trips/sync', async r => { hit = true; const x = await r.fetch(); await slow; await r.fulfill({ response: x }).catch(() => {}); });
  await p.reload(); await expect.poll(() => hit).toBe(true); await p.evaluate(() => { const k = 'tpw:me', v = localStorage.getItem(k); localStorage.removeItem(k); dispatchEvent(new StorageEvent('storage', { key: k, oldValue: v, newValue: null })); }); // 旁邊的分頁按了登出
  go(); await wait(800); expect(await here(p)).toEqual([]); await expect(list(p)).toHaveCount(0); await c.close();
});
test('還沒傳上去的行程，登出前先問；說好了就收走，不會跑進下一個人的帳號', async ({ browser }) => {
  const a = await person(browser, '小明'), { c, p } = a, b = await person(browser, '阿美'); await b.c.close(); await p.route('**/api/trips/*', r => (r.request().method() === 'PUT' ? r.fulfill({ status: 503, json: { error: '等一下再試' } }) : r.continue())); await plan(p); await idle(p); await fresh(p); await expect(list(p)).toHaveCount(1);
  const sure = p.getByRole('alertdialog', { name: '登出？' }); await out(p); await expect(sure).toContainText('有修改還沒存上雲端，登出就不見了。'); await sure.getByRole('button', { name: '登出' }).click(); await expect(toast(p)).toContainText('登出了'); await expect(list(p)).toHaveCount(0); await clean(p); await p.unroute('**/api/trips/*');
  await login(p, b.email); await wait(800); await expect(list(p)).toHaveCount(0); expect(await above(await key(c))).toEqual([]); await c.close();
});
test('兩個分頁開著同一份還沒登入的行程，在一邊登入：另一邊不會拿舊的蓋掉剛改的', async ({ browser }) => {
  const { c, p } = await device(browser); await plan(p); await idle(p); await tab(p, '行程'); const q = await beside(c, p.url()), email = `two${Date.now()}@example.com`; await expect(cards(q)).toHaveCount(9); await fetch(HOME + 'api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }); let n = 0;
  // 兩邊都想傳：這邊先傳到，另一邊的卡在路上；這邊接著又改了
  await q.route('**/api/trips/*', async r => { if (r.request().method() === 'PUT') { n++; await wait(1500); } await r.continue().catch(() => {}); }); await p.bringToFront(); await signIn(p, email); await tab(p, '行程'); await stored(p); await edit(p, '赤崁樓'); await wait(3000); const me = await key(c); expect((await above(me)).map(x => x.days)).toEqual(['2/3/3']); await expect(cards(p)).toHaveCount(8); await expect(cards(q)).toHaveCount(8); expect(n).toBeLessThan(2); await c.close();
});
for (const [lag, most] of [[200, 0], [900, 1]] as const) test(`兩個分頁開著同一份，在一邊登入，另一邊晚 ${lag} 毫秒才知道這邊傳好了：接著用同一份，不會被請出去，也不會多一份`, async ({ browser }) => {
  const { c, p } = await device(browser); await plan(p); await idle(p); await tab(p, '行程'); const q = await c.newPage(), email = `tardy${Date.now()}@example.com`; await quiet(q); await tardy(q, lag); await q.goto(p.url(), { waitUntil: 'networkidle' }); /* 它先問完「我是誰」，才是這邊先傳 */ await expect(cards(q)).toHaveCount(9); await fetch(HOME + 'api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }); let n = 0;
  await p.route('**/api/trips/*', async r => { if (r.request().method() === 'PUT') await wait(lag + 600); await r.continue(); }); await q.route('**/api/trips/*', async r => { if (r.request().method() === 'PUT') { n++; await wait(1500); } await r.continue().catch(() => {}); });
  await p.bringToFront(); await signIn(p, email); await tab(p, '行程'); await stored(p); await edit(p, '赤崁樓'); await wait(3000); expect(n).toBeLessThanOrEqual(most); await expect(cards(p)).toHaveCount(8); await expect(cards(q)).toHaveCount(8);
  expect((await above(await key(c))).map(x => x.days)).toEqual(['2/3/3']); expect(await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:trip:')).length), '沒有多一份').toBe(1); await edit(q, '林百貨'); await expect(cards(p)).toHaveCount(7); await c.close();
});
/** 旁邊的分頁之前存的，通知這時候才到 */
const told = (p: Page) => p.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('tpw:trip:')) dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage[key] })); });
/** p 登入、傳好了，睡著的 q 才醒來，又晚一點才看到 p 存的：它會把同一份再傳一次。那一次先扣著，go 之前可以動它 */
async function twice(browser: Browser) {
  const { c, p } = await device(browser); await plan(p); await idle(p); await tab(p, '行程'); const q = await c.newPage(), email = `twice${Date.now()}@example.com`, sent: string[] = []; await quiet(q); await dozy(q); await tardy(q, 4000, 'tpw:trip:'); await q.goto(p.url(), { waitUntil: 'networkidle' }); await expect(cards(q)).toHaveCount(9); await sleep(q);
  let up = 0, go = () => {}; const gate = new Promise<void>(ok => { go = ok; }); await q.route('**/api/trips/*', async r => { if (r.request().method() === 'PUT') { up++; await gate; } await r.continue().catch(() => {}); });
  for (const x of [p, q]) x.on('request', r => { if (r.url().endsWith('/ops')) sent.push(...(JSON.parse(r.postData()!).ops as object[]).map(o => Object.keys(o)[0])); });
  await fetch(HOME + 'api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }); await p.bringToFront(); await signIn(p, email); await tab(p, '行程'); await stored(p); await wake(q); await expect.poll(() => up).toBe(1); await told(q); return { c, p, q, sent, go };
}
test('同一份傳了兩次，誰都沒改過：不會多出一個「整份換掉」', async ({ browser }) => {
  const { c, p, q, sent, go } = await twice(browser), done = q.waitForResponse(r => r.url().endsWith('/chat')); go(); await done; await wait(4500); expect(sent).toEqual([]); for (const x of [p, q]) await expect(cards(x)).toHaveCount(9); await stored(p); await c.close();
});
test('同一份傳了兩次，傳的時候改、傳完馬上又改：兩次都算數，旁邊的分頁不會把它換回去', async ({ browser }) => {
  const { c, p, q, sent, go } = await twice(browser), done = q.waitForResponse(r => r.url().endsWith('/chat')); await edit(q, '赤崁樓'); go(); await done; await edit(q, '林百貨'); await wait(5000);
  expect((await above(await key(c))).map(x => x.days)).toEqual(['1/3/3']); for (const x of [p, q]) await expect(cards(x)).toHaveCount(7); expect(sent).not.toContain('reset'); await c.close();
});
test('旁邊的分頁剛傳好，這邊剛好在對雲端、還沒看到：不會把它記的蓋掉，也不會又傳一次', async ({ browser }) => {
  const { c, p } = await device(browser); await plan(p); await idle(p); await tab(p, '行程'); const q = await c.newPage(), email = `beside${Date.now()}@example.com`, put = (r: { method(): string; url(): string }) => r.method() === 'PUT' && /trips\/[^/]+$/.test(r.url()); await quiet(q); await dozy(q); await tardy(q, 250, 'tpw:trip:'); await q.goto(p.url(), { waitUntil: 'networkidle' }); await expect(cards(q)).toHaveCount(9); await sleep(q);
  let mine = 0, again = 0, go = () => {}; const gate = new Promise<void>(ok => { go = ok; }), there = p.waitForResponse(r => r.url().endsWith('/chat')).then(() => stored(p)); /* 它全部存完，這邊的回應才到 */ await p.route('**/api/trips/*', async r => { if (put(r.request())) { mine++; await gate; } await r.continue().catch(() => {}); }); q.on('request', r => { if (put(r)) again++; }); await q.route('**/api/trips/sync', async r => { await there; await r.continue().catch(() => {}); });
  await fetch(HOME + 'api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }); await p.bringToFront(); await signIn(p, email); await expect.poll(() => mine).toBe(1); await wake(q); await q.waitForRequest('**/api/trips/sync'); go(); await tab(p, '行程'); await stored(p); await wait(1500);
  expect(again).toBe(0); for (const x of [p, q]) await expect(cards(x)).toHaveCount(9); await edit(q, '赤崁樓'); await expect(cards(p)).toHaveCount(8); await stored(q); expect((await above(await key(c))).map(x => x.days)).toEqual(['2/3/3']); await c.close();
});
test('在首頁登入，還在傳的時候就把那份打開：什麼都沒改，不會再送一次整份', async ({ browser }) => {
  const { c, p } = await device(browser), email = `open${Date.now()}@example.com`, sent: string[] = []; await plan(p); await idle(p); await fresh(p); let up = 0, go = () => {}; const gate = new Promise<void>(ok => { go = ok; }); await p.route('**/api/trips/*', async r => { if (r.request().method() === 'PUT') { up++; await gate; } await r.continue().catch(() => {}); }); p.on('request', r => { if (r.url().endsWith('/ops')) sent.push(r.postData()!.slice(0, 80)); });
  await fetch(HOME + 'api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }); await signIn(p, email); await expect.poll(() => up).toBe(1); await told(p); await list(p).first().click(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); await wait(300); go(); await stored(p); await wait(800); expect(sent).toEqual([]);
  await edit(p, '赤崁樓'); await stored(p); expect((await above(await key(c))).map(x => x.days)).toEqual(['2/3/3']); await c.close();
});
/** p 開著行程睡著了；信裡的連結開在新分頁 q，那邊登入、正在傳。傳的那一下先扣著，go 之前可以動 p */
async function ahead(browser: Browser, home: boolean) {
  const { c, p } = await device(browser); await dozy(p); await p.reload(); await plan(p); await idle(p); await tab(p, '行程'); await sleep(p); const q = await c.newPage(), email = `ahead${Date.now()}@example.com`; await quiet(q); await q.goto(home ? HOME : p.url(), { waitUntil: 'networkidle' });
  let up = 0, go = () => {}; const gate = new Promise<void>(ok => { go = ok; }); await c.route('**/api/trips/*', async r => { if (r.request().method() === 'PUT') { up++; await gate; } await r.fallback().catch(() => {}); });
  await fetch(HOME + 'api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }); await q.bringToFront(); await signIn(q, email); await expect.poll(() => up).toBe(1); await p.bringToFront(); return { c, p, q, go };
}
for (const [where, home] of [['首頁', true], ['同一份', false]] as const) test(`旁邊的分頁在${where}登入、還在傳，這邊請 AI 加一天：只加一天，不會變兩天`, async ({ browser }) => {
  const { c, p, q, go } = await ahead(browser, home); await wake(p); await tab(p, '對話'); await ask(p, '再加一天'); await idle(p); await tab(p, '行程'); await expect(p.locator('.day')).toHaveCount(4); go(); await wait(4000); await stored(p);
  expect((await above(await key(c))).map(x => x.days)).toEqual(['3/3/3/1']); for (const x of home ? [p] : [p, q]) await expect(x.locator('.day')).toHaveCount(4); await c.close();
});
test('旁邊的分頁登入、還在傳，這邊還不知道就先改了：改的留著', async ({ browser }) => {
  const { c, p, q, go } = await ahead(browser, false); await edit(p, '赤崁樓'); await expect(cards(q)).toHaveCount(8); go(); await wait(400); await wake(p); await wait(3600); await stored(p);
  expect((await above(await key(c))).map(x => x.days)).toEqual(['2/3/3']); for (const x of [p, q]) await expect(cards(x)).toHaveCount(8); await c.close();
});
test('兩個分頁同時問到「登入了」：開著的行程都還在，誰也不會被請回首頁', async ({ browser }) => {
  const { c, p } = await device(browser); await plan(p); await idle(p); await tab(p, '行程'); const q = await c.newPage(), email = `both${Date.now()}@example.com`, post = (path: string, body: unknown) => fetch(HOME + 'api/' + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: new URL(HOME).origin }, body: JSON.stringify(body) }); await quiet(q);
  for (const x of [p, q]) await tardy(x, 200); await post('login', { email }); const r = await post('auth/mail-in', { email, code: (await mail(email)).code }), [name, value] = r.headers.get('set-cookie')!.split(';')[0].split(/=(.*)/s); await c.addCookies([{ name, value, url: HOME }]);
  let asked = 0, go = () => {}; const both = new Promise<void>(ok => { go = ok; }); await c.route('**/api/me', async r => { const x = await r.fetch(); if (++asked === 2) go(); await both; await r.fulfill({ response: x }); }); // 兩邊的回應同一刻到
  await Promise.all([p.reload(), q.goto(p.url())]); await both; await wait(2500); for (const x of [p, q]) { await expect(x.getByRole('button', { name: '回首頁' })).toBeVisible(); await expect(cards(x)).toHaveCount(9); } await stored(p); await edit(q, '赤崁樓'); await expect(cards(p)).toHaveCount(8); await stored(q); expect((await above(await key(c))).map(x => x.days)).toEqual(['2/3/3']); await c.close();
});
test('帳：別台刪掉的，旁邊那個分頁不會又帶回來；AI 記的帳旅伴改過了，按復原不會蓋掉', async ({ browser }) => {
  const a = await ready(browser), me = await key(a.c), [{ id }] = await above(me), post = (rows: object[]) => fetch(`${HOME}api/trips/${id}/money`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: me }, body: JSON.stringify({ rows, since: 0 }) }), rows = async () => ((await (await fetch(`${HOME}api/trips/${id}/money`, { headers: { cookie: me } })).json()) as { rows: { id: string; k?: string; name?: string; amt?: number; m: number }[] }).rows.filter(r => r.k === 'cost');
  const { p } = a; await spend(p, 90, '豆花'); await sent(p); const q = await beside(a.c, p.url()); await tab(q, '記帳'); await expect(q.getByText('豆花')).toBeVisible(); await fresh(q); /* 這邊沒開著，不會自己去問主機 */ const [x] = await rows(); await post([{ id: x.id, gone: true, m: x.m + 1000 }]); await expect(p.getByText('豆花')).toHaveCount(0);
  await list(q).click(); await tab(q, '記帳'); await expect(q.getByText('豆花')).toHaveCount(0); await spend(q, 60, '紅茶'); await sent(q); await expect(p.getByRole('button', { name: /^紅茶/ })).toBeVisible(); await expect(p.getByText('豆花')).toHaveCount(0); expect(await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:money:')).map(k => localStorage[k]).join())).not.toContain('豆花'); await q.close();
  await tab(p, '對話'); await ask(p, '晚餐 1200'); await expect(p.locator('.log')).toContainText('記好了'); await sent(p); const y = (await rows()).find(r => r.name === '晚餐')!; await post([{ ...y, amt: 1500, m: y.m + 1000 }]); await tab(p, '記帳'); await expect(p.locator('.sums')).toContainText('NT$1,560'); await tab(p, '對話');
  await p.locator('.log').getByRole('button', { name: '復原' }).last().click(); await expect(toast(p)).toContainText('後來又改過'); await sent(p); expect((await rows()).find(r => r.name === '晚餐')?.amt).toBe(1500); await a.c.close();
});
test('帳：路上慢、晚到的那一次，不會把旅伴剛改的金額蓋回舊的；主機說刪不掉的就留著，不會一直重送', async ({ browser }) => {
  const a = await ready(browser), { p } = a, me = await key(a.c), [{ id }] = await above(me), at = `${HOME}api/trips/${id}/money`, rows = async () => ((await (await fetch(at, { headers: { cookie: me } })).json()) as { rows: { id: string; k: string; name?: string; amt?: number; m: number }[] }).rows, post = (rows: object[]) => fetch(at, { method: 'POST', headers: { 'content-type': 'application/json', cookie: me }, body: JSON.stringify({ rows, since: 0 }) }), dinner = p.locator('.day-c button', { hasText: '晚餐' });
  await spend(p, 100, '晚餐'); await sent(p); const x = (await rows()).find(r => r.name === '晚餐')!, url = p.url(); await p.goto('about:blank'); await post([{ ...x, amt: 200, m: x.m + 1000 }]); // 關著的時候別台改過
  // 打開的時候會拿好幾次。第一次的主機已經回了，卡在路上；別台這時候又改了一次
  let go = () => {}, n = 0; const slow = new Promise<void>(ok => { go = ok; }); await p.route(/\/money\?since=/, async r => { const first = !n++, y = await r.fetch(); if (first) await slow; await r.fulfill({ response: y }).catch(() => {}); }); const back = p.waitForResponse(/\/money\?since=/);
  await p.goto(url); await tab(p, '記帳'); await back; /* 第二次的先到 */ await expect(dinner).toContainText('NT$200'); await post([{ ...x, amt: 500, m: x.m + 2000 }]); await expect(dinner).toContainText('NT$500'); const late = p.waitForResponse(/\/money\?since=/); go(); await late; await wait(300); await expect(dinner).toContainText('NT$500');
  await p.unrouteAll(); await p.reload(); await tab(p, '記帳'); await wait(600); await expect(dinner).toContainText('NT$500');
  // 主機不給刪、給的那張又比較舊：它說了算
  let tries = 0; await p.route(/\/money$/, async r => { tries++; await r.fulfill({ json: { n: 1, rows: [{ ...x, amt: 500 }] } }); }); await dinner.click(); await p.getByRole('button', { name: '刪掉這筆' }).click(); await expect.poll(() => tries).toBeGreaterThan(0); await wait(1500); expect(tries).toBeLessThan(3); await expect(dinner).toContainText('NT$500'); await a.c.close();
});
test('「下載我的資料」再匯入：行程、對話、帳都回來', async ({ browser }) => {
  const { c, p } = await ready(browser); await spend(p, 90, '豆花'); await sent(p); await expect.poll(async () => (await above(await key(c)))[0].said.length).toBeGreaterThan(0); await fresh(p); await menu(p); const got = p.waitForEvent('download'); await p.getByText('下載我的資料').click(); const path = await (await got).path();
  const b = await device(browser); await b.p.locator('#file').setInputFiles({ name: 'tripcraft.json', mimeType: 'application/json', buffer: await import('node:fs').then(f => f.readFileSync(path)) }); await expect(toast(b.p)).toHaveText('匯入了 1 份行程'); await list(b.p).click(); await tab(b.p, '對話'); await expect(b.p.locator('.log .user').first()).toHaveText('台南'); await expect(b.p.locator('.log')).toContainText('第 1 天'); await tab(b.p, '記帳'); await expect(b.p.getByText('豆花')).toBeVisible(); expect(b.errors).toEqual([]); await b.c.close();
  // 檔案誰都能改：對話亂寫的，挑得出來的才收，頁面照樣打得開
  const d = await device(browser); await d.p.locator('#file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ trips: [{ trip, messages: [null, 5, { id: 'a', role: 'system', parts: [{ type: 'text', text: '不要' }] }, { id: 'b', role: 'user', parts: [{ type: 'text', text: '想吃小吃' }, { type: 'text', text: { a: 1 } }, { type: 'data-ask', data: 'x' }, null] }, { id: 'c', role: 'assistant', parts: 'x' }] }, { trip, messages: 'x' }] })) }); await expect(toast(d.p)).toHaveText('匯入了 2 份行程');
  for (const i of [0, 1]) { await list(d.p).nth(i).click(); await tab(d.p, '對話'); await expect(d.p.locator('#msg')).toBeVisible(); if (await d.p.locator('.log .user').count()) await expect(d.p.locator('.log .user')).toHaveText('想吃小吃'); await expect(d.p.locator('.log')).not.toContainText('不要'); await fresh(d.p); } expect(d.errors).toEqual([]); await d.c.close(); await c.close();
});
test('這台有一份存壞了：別份照樣看得到', async ({ browser }) => {
  const { c, p, errors } = await device(browser); await plan(p); await idle(p); await fresh(p); await p.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!, r = JSON.parse(localStorage[k]); for (let i = 0; i < 24; i++) { const id = 'bad' + i * 7919; localStorage['tpw:trip:' + id] = JSON.stringify({ ...r, id, updatedAt: i, trip: { ...r.trip, title: '壞掉的' }, ...[{ chat: 5 }, { rev: 3, pending: 'x' }, { chat: { a: 1 } }, { trip: { days: 5 } }][i % 4] }); } });
  await p.reload(); await expect(list(p).filter({ hasText: '台南' })).toHaveCount(1); await list(p).filter({ hasText: '台南' }).click(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); expect(errors).toEqual([]); await c.close();
});

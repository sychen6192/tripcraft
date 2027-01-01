// 修改不會不見：雲端存不下、回應掉在路上、離線改了很多、登入在別台被登出、還沒存上去就登出
import { expect, test, type Page } from '@playwright/test';
import { again, cards, cloud, days, device, done, edit, erase, fresh, HOME, idle, mail, plan, quiet, ready, stored, tab, tardy } from './helpers.ts';

const online = (p: Page) => p.evaluate(() => dispatchEvent(new Event('online')));
/** 直接改這台存著的那份，假裝是上次關掉時的樣子 */
const patch = (p: Page, f: (r: any, x: any) => any, x?: unknown) => p.evaluate(([src, x]) => { const k = Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!; localStorage[k] = JSON.stringify(new Function('return ' + src)()(JSON.parse(localStorage[k]), x)); }, [String(f), x] as const);

test('雲端存滿了：原因一直掛著，修改留在這台；有空間了自己補上去', async ({ browser }) => {
  const { c, p, errors } = await ready(browser), say = '雲端存滿了，新的修改只留在這台裝置上。刪掉用不到的行程，就會補存上去。'; await p.route('**/api/trips/*/ops', r => r.fulfill({ status: 413, json: { error: say } }));
  await edit(p, '赤崁樓'); await expect(p.locator('.banner')).toHaveText(say); await expect(p.getByRole('alert')).toHaveText(say); await expect(cards(p)).toHaveCount(8); await again(p); await p.locator('.home .open', { hasText: '台南' }).first().click(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(8); await expect(p.locator('.banner')).toHaveText(say); await fresh(p); await expect(p.locator('.home .banner, .chat > .banner')).toHaveText(say);
  expect((await cloud(p)).days[0].slots).toHaveLength(3); await p.unroute('**/api/trips/*/ops'); await online(p); await expect(p.locator('.banner')).toHaveCount(0); await stored(p); expect((await cloud(p)).days[0].slots).toHaveLength(2); expect(errors.filter(e => !/413/.test(e))).toEqual([]); await c.close();
});
test('雲端存滿了，照著說的刪掉一份：剩下的當場就存上去。正在對的時候才有空間、又連上一次，也不用再等一分鐘', async ({ browser }) => {
  const { c, p } = await ready(browser), say = '雲端存滿了，新的修改只留在這台裝置上。刪掉用不到的行程，就會補存上去。', banner = p.locator('.banner'), first = () => p.locator('#list .open').first().click(); let full = true, asked = 0, go = () => {}; const wait = new Promise<void>(ok => { go = ok; });
  await fresh(p); await plan(p); await idle(p); await tab(p, '行程'); await stored(p); await p.route('**/api/trips/*/ops', r => (full ? r.fulfill({ status: 413, json: { error: say } }) : r.continue())); await p.route('**/api/trips/*', async r => { if (r.request().method() === 'DELETE') full = false; await r.fallback(); });
  await edit(p, '赤崁樓'); await expect(banner).toHaveText(say); await fresh(p); await p.route('**/api/trips/sync', async r => { asked++; await wait; await r.continue(); }); await online(p); await expect.poll(() => asked).toBe(1); full = false; await online(p); go(); await expect(banner).toHaveCount(0); await stored(p);
  full = true; await first(); await tab(p, '行程'); await edit(p, '林百貨'); await expect(banner).toHaveText(say); await fresh(p); await erase(p, 1); await p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }); /* 人走開就真的刪 */ await stored(p); await expect(banner).toHaveCount(0); expect((await cloud(p)).days[0].slots).toHaveLength(1); await c.close();
});
test('送到了、回應掉在路上，又改了別的：兩個都存上去，一個也沒重複', async ({ browser }) => {
  const { c, p } = await ready(browser), keys: string[][] = []; let lost = 0; await p.route('**/api/trips/*/ops', async r => { keys.push(r.request().postDataJSON().ops.map((o: { k: string }) => o.k)); if (lost++) return r.continue(); await r.fetch(); await r.abort(); });
  await edit(p, '赤崁樓'); await expect.poll(() => lost).toBe(1); await edit(p, '林百貨'); await online(p); await stored(p); expect(keys[1][0], '再送的時候代號一樣').toBe(keys[0][0]); expect(new Set(keys.flat()).size).toBe(2); expect((await cloud(p)).days[0].slots).toHaveLength(1); await expect(cards(p)).toHaveCount(7); await c.close();
});
test('多一天的修改還沒送就關掉：重新打開不會變成兩天，送上去也只多一天', async ({ browser }) => {
  const { c, p } = await ready(browser); await fresh(p); await p.route('**/api/trips/*/ops', r => r.abort()); await patch(p, (r, day) => { const op = { insert: 'day', n: 1, value: { ...day, title: '多出來的' } }; r.trip.days.unshift(op.value); return { ...r, pending: [op] }; }, days[0]);
  for (let i = 0; i < 2; i++) { await again(p); await p.locator('.home .open', { hasText: '台南' }).first().click(); await tab(p, '行程'); await expect(p.locator('.day')).toHaveCount(4); await expect(cards(p)).toHaveCount(12); }
  await p.unroute('**/api/trips/*/ops'); await online(p); await stored(p); const t = await cloud(p); expect(t.days).toHaveLength(4); await expect(p.locator('.day')).toHaveCount(4); await c.close();
});
test('離線改了三百次：分批補上去，一個都沒少', async ({ browser }) => {
  const { c, p } = await ready(browser), size: number[] = []; await fresh(p); await p.route('**/api/trips/*/ops', async r => { size.push(r.request().postDataJSON().ops.length); await r.continue(); });
  await patch(p, r => ({ ...r, trip: { ...r.trip, title: '台南第 300 版' }, pending: Array.from({ length: 300 }, (_, i) => ({ set: 'title', value: `台南第 ${i + 1} 版` })) })); await again(p); await stored(p); expect(size).toEqual([100, 100, 100]); expect((await cloud(p)).title).toBe('台南第 300 版'); await c.close();
});
test('在別台按了登出所有裝置：這台馬上知道，改的東西留著，再登入就補上去', async ({ browser }) => {
  const { c, p, email } = await ready(browser), b = await device(browser), menu = () => b.p.getByRole('button', { name: /^帳號/ }).click(); const code = (await mail(email)).code; await b.p.getByRole('button', { name: '登入', exact: true }).click(); await b.p.getByLabel('信箱').fill(email); await b.p.getByLabel('信箱').press('Enter'); await b.p.getByLabel('或輸入信裡的 6 位數').fill(code); await expect(b.p.locator('#list .open', { hasText: '台南' })).toBeVisible();
  await menu(); await b.p.getByRole('button', { name: '登出所有裝置' }).click(); await expect(b.p.locator('.toast')).toHaveText('每一台裝置都登出了'); await expect(b.p.getByRole('button', { name: '登入', exact: true })).toBeVisible(); await expect(b.p.locator('#list')).toHaveCount(0); await b.c.close();
  await p.getByRole('button', { name: '自己排' }).first().click(); await p.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); await expect(p.locator('.sheet .lead')).toHaveText('登入過期了，再登入一次，新的修改才存得上去。'); await p.getByRole('button', { name: '取消' }).click(); await p.getByRole('button', { name: '完成' }).click(); await edit(p, '林百貨'); await expect(cards(p)).toHaveCount(7); await fresh(p);
  await p.getByRole('button', { name: '登入', exact: true }).click(); await p.getByLabel('信箱').fill(email); await p.getByLabel('信箱').press('Enter'); await p.getByLabel('或輸入信裡的 6 位數').fill(code); await expect(p.locator('.toast')).toHaveText('已登入'); await stored(p); expect((await cloud(p)).days[0].slots).toHaveLength(1); await c.close();
});
test('打開的時候就沒有網路：帳號那顆還在，登得出去，連上就真的登出', async ({ browser }) => {
  const { c, p, email } = await ready(browser), pass = (await c.cookies()).map(x => `${x.name}=${x.value}`).join('; '), who = async () => (await (await fetch(HOME + 'api/me', { headers: { cookie: pass } })).json()).user?.email ?? null; await fresh(p); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await c.setOffline(true); await p.reload(); await expect(p.locator('#list .open')).toHaveCount(1); await out(p); await expect(p.locator('.toast')).toHaveText('這台的行程收掉了，有網路時會自動登出'); await expect(p.locator('#list')).toHaveCount(0); expect(await who()).toBe(email); await c.setOffline(false); await expect.poll(who, { timeout: 20_000 }).toBeNull(); await c.close();
});
test('登出的回應很慢，馬上又登入：晚到的那個不會把剛登入的清掉。同一頁、旁邊的分頁、剛好還在問「我是誰」的時候，都一樣', async ({ browser }) => {
  const { c, p, email } = await ready(browser), q = await c.newPage(), nap = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms)); let late: number[] = [], left = 0, deny = false, asked = false, told = () => {}, who = Promise.resolve(); await quiet(q); await q.goto(HOME); await fresh(p);
  await c.route('**/api/auth/sign-out', async r => { left++; const ms = late.shift() ?? 0, x = await r.fetch(); told(); await nap(ms); await r.fulfill({ response: x }); left--; }); await c.route('**/api/trips/sync', r => (deny ? r.fulfill({ status: 401, json: {} }) : r.continue())); await c.route('**/api/me', async r => { asked = true; const x = await r.fetch(); await who; await r.fulfill({ response: x }); });
  for (const [from, to, busy] of [[p, p, false], [p, q, false], [p, p, true]] as const) {
    await from.bringToFront(); late = busy ? [300, 2500] : [2000]; if (busy) { who = new Promise(ok => { told = ok; }); asked = false; deny = true; await online(from); await expect.poll(() => asked).toBe(true); deny = false; } // 登出那一刻才答「我是誰」：不能又說一次登出
    await out(from); await expect(to.locator('#list')).toHaveCount(0); await expect.poll(() => left).toBeGreaterThan(0); await to.bringToFront(); await login(to, email); await expect.poll(() => left).toBe(0); await to.waitForTimeout(300);
    await to.reload(); await expect(to.locator('#list .open', { hasText: '台南' })).toBeVisible(); await expect(from.locator('#list .open', { hasText: '台南' })).toBeVisible(); await expect(to.getByRole('button', { name: '登入', exact: true })).toHaveCount(0);
  }
  await c.close();
});
for (const [lag, most, title] of [[200, 1, '登出只說一次'], [900, 2, '多說的那一次也不會把剛登入的清掉']] as const) test(`旁邊的分頁晚 ${lag} 毫秒才讀得到這邊剛存的：${title}`, async ({ browser }) => {
  const { c, p, email } = await ready(browser), q = await c.newPage(), nap = (ms: number) => new Promise(ok => setTimeout(ok, ms)); let told = () => {}, says = 0, left = 0, asked = 0; await quiet(q); await tardy(q, lag); await q.goto(HOME); await fresh(p);
  // 旁邊的正在問「我是誰」，這邊登出了：它要等這邊說完登出，再看還要不要說
  const who = new Promise<void>(ok => { told = ok; }); await c.route('**/api/me', async r => { asked++; const x = await r.fetch(); if (r.request().frame().page() === q) await who; await r.fulfill({ response: x }); }); await c.route('**/api/auth/sign-out', async r => { const more = says++; left++; const x = await r.fetch(); if (!more) { await nap(lag + 100); told(); } await nap(more ? 2500 : 400); await r.fulfill({ response: x }); left--; });
  asked = 0; await q.reload({ waitUntil: 'commit' }); await expect.poll(() => asked).toBeGreaterThan(0); await p.bringToFront(); await out(p); await expect.poll(() => says, { timeout: 9000 }).toBe(most); /* 收信、打數字要好幾秒，旁邊的早就說了 */ await login(p, email); await nap(lag + 600); await expect.poll(() => left, { timeout: 9000 }).toBe(0); expect(says).toBeLessThanOrEqual(most);
  await p.reload(); await expect(p.locator('#list .open', { hasText: '台南' })).toBeVisible(); await nap(500); await expect(p.getByRole('button', { name: '登入', exact: true })).toHaveCount(0); await expect(p.locator('.home .banner, .chat > .banner')).toHaveCount(0); await c.close();
});
const menu = (p: Page) => p.getByRole('button', { name: /^帳號/ }).click(), out = async (p: Page) => { await menu(p); await p.getByRole('button', { name: '登出', exact: true }).click(); }, login = async (p: Page, email: string) => { await p.getByRole('button', { name: '登入', exact: true }).click(); await p.getByLabel('信箱').fill(email); await p.getByLabel('信箱').press('Enter'); await p.getByLabel('或輸入信裡的 6 位數').fill((await mail(email)).code); await expect(p.locator('#list .open', { hasText: '台南' })).toBeVisible(); };
test('還有修改、帳沒存上雲端就按登出：先問一聲；存得上去的先存，再登入都在', async ({ browser }) => {
  const { c, p, email } = await ready(browser), ask = p.getByRole('alertdialog', { name: '登出？' }), cut = (what: string) => p.route(`**/api/trips/*/${what}`, r => r.abort()); await cut('ops'); await edit(p, '赤崁樓'); await fresh(p);
  await out(p); await expect(ask).toContainText('有修改還沒存上雲端，登出就不見了。'); await expect(ask.getByRole('button', { name: '取消' })).toBeFocused(); await ask.getByRole('button', { name: '取消' }).click(); await p.keyboard.press('Escape'); await expect(p.locator('#list .open')).toHaveCount(1);
  await p.unroute('**/api/trips/*/ops'); await cut('money'); await p.locator('#list .open').click(); await tab(p, '記帳'); await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill('90'); await p.getByLabel('項目').fill('豆花'); await done(p); await fresh(p); await out(p); if (!process.env.LAG) await expect(ask, '送不出去的馬上問').toBeVisible({ timeout: 1500 }); await expect(ask).toBeVisible();
  await p.unroute('**/api/trips/*/money'); await ask.getByRole('button', { name: '取消' }).click(); await p.getByRole('button', { name: '登出', exact: true }).click(); await expect(p.locator('.toast')).toHaveText('登出了。再登入，行程就會回來'); await expect(p.locator('#list')).toHaveCount(0);
  await login(p, email); expect((await cloud(p)).days[0].slots).toHaveLength(2); await p.locator('#list .open').click(); await tab(p, '記帳'); await expect(p.getByText('豆花')).toBeVisible(); await c.close();
});
test('沒網路時按登出：這台先收乾淨，連上就真的登出，不會重新打開又是他', async ({ browser }) => {
  const { c, p, email } = await ready(browser), pass = async () => (await c.cookies()).map(x => `${x.name}=${x.value}`).join('; '), who = async (cookie: string) => (await (await fetch(HOME + 'api/me', { headers: { cookie } })).json()).user?.email ?? null, bye = '這台的行程收掉了，有網路時會自動登出'; await fresh(p);
  const first = await pass(); expect(await who(first)).toBe(email); await c.setOffline(true); await out(p); await expect(p.locator('.toast')).toHaveText(bye); await expect(p.locator('#list')).toHaveCount(0); expect(await who(first), '主機還不知道').toBe(email); await p.close(); await c.setOffline(false);
  const q = await c.newPage(); await quiet(q); await q.goto(HOME); await expect(q.getByRole('button', { name: '登入', exact: true })).toBeVisible(); await expect.poll(() => who(first)).toBeNull(); await expect(q.locator('#list')).toHaveCount(0);
  await login(q, email); await q.reload(); await expect(q.locator('#list .open')).toHaveCount(1); const next = await pass(); await c.setOffline(true); await out(q); await expect(q.locator('.toast')).toHaveText(bye); await c.setOffline(false); await expect.poll(() => who(next), '頁面沒關，一連上就登出').toBeNull(); await c.close();
});

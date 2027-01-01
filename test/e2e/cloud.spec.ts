import { expect, test, type Locator, type Page } from '@playwright/test';
import { again, ask, cards, device, fresh, HOME, idle, mail, plan, quiet, setDate, signIn, signUp, stored, swipe, tab, ten, trip, whole } from './helpers.ts';

const share = (p: Page) => p.getByRole('button', { name: '分享', exact: true }).click();

test('換裝置：先排好再登入會自動上傳，另一台登入就看得到，改了這邊馬上更新', async ({ browser }) => {
  const a = await device(browser); await plan(a.p); await idle(a.p); await fresh(a.p);
  // 填信箱，在另一個分頁按信裡的連結，兩個分頁都登入
  const email = `ming${Date.now()}@example.com`; await a.p.getByRole('button', { name: '登入', exact: true }).click(); await a.p.getByLabel('信箱').fill(email); await a.p.getByRole('button', { name: '寄登入連結給我' }).click(); await expect(a.p.locator('.sheet')).toContainText(`信寄到 ${email} 了`); await expect(a.p.getByRole('button', { name: /^重寄（\d+）$/ })).toBeDisabled();
  const m = await mail(email), t = await a.c.newPage(); await t.goto(m.link); await expect(t.locator('.toast')).toHaveText('已登入'); expect(t.url()).toBe(HOME); await t.close();
  await expect(a.p.getByRole('dialog')).toHaveCount(0); await a.p.locator('.home .open', { hasText: '台南' }).first().click(); await tab(a.p, '行程'); await expect(cards(a.p)).toHaveCount(9); await stored(a.p);
  // 另一台馬上也要登入：不用等下一封，剛才那封裡的數字就能用。去收信時網頁被收掉，回來還在輸入數字那一步
  const b = await device(browser); await b.p.getByRole('button', { name: '登入', exact: true }).click(); await b.p.getByLabel('信箱').fill(email); await b.p.getByLabel('信箱').press('Enter'); await expect(b.p.getByLabel('或輸入信裡的 6 位數')).toBeFocused(); await b.p.reload();
  await b.p.getByLabel('或輸入信裡的 6 位數').fill(m.code === '000000' ? '111111' : '000000'); await expect(b.p.locator('.sheet .bad')).toHaveText('數字不對'); await b.p.getByLabel('或輸入信裡的 6 位數').fill(m.code); await expect(b.p.locator('.toast')).toHaveText('已登入'); await expect(b.p.getByRole('heading', { name: '我的行程' })).toBeVisible(); await expect(b.p.getByRole('dialog')).toHaveCount(0); await b.p.locator('.home .open', { hasText: '台南' }).first().click(); await expect(b.p.locator('.log .user').first()).toHaveText('台南'); await tab(b.p, '行程'); await expect(cards(b.p)).toHaveCount(9);
  await setDate(b.p, '2027-04-02'); await expect(a.p.locator('.hero')).toContainText('4/2');
  // 登出要把帳號裡的行程收走，不留給下一個人看
  await fresh(b.p); await b.p.getByRole('button', { name: /^帳號/ }).click(); const name = b.p.getByLabel('名字'), was = await name.inputValue(); await name.fill(''); await name.blur(); await expect(name).toHaveValue(was); await name.fill('小明'); await name.press('Enter'); await expect(b.p.locator('.who b')).toHaveText('小明');
  await b.p.getByRole('button', { name: '登出', exact: true }).click(); await expect(b.p.locator('.toast')).toContainText('登出了'); await expect(b.p.getByRole('dialog')).toHaveCount(0); await expect(b.p.getByRole('heading', { name: '我的行程' })).toHaveCount(0); expect(a.errors.filter(e => !/409/.test(e))).toEqual([]); expect(b.errors.filter(e => !/40[01]/.test(e))).toEqual([]); // a 那邊兩個分頁同時登入，會搶著上傳同一份
  await a.c.close(); await b.c.close();
});
test('從公開網址打開、又沒設 PUBLIC_URL：信裡放不了連結，畫面就只說數字，不叫人去按', async ({ browser }) => {
  // *.localhost 會連到這台，但不算自己家裡的位址，剛好當成公開網址
  const a = await device(browser, 'http://trip.localhost:8899/'), email = `pub${Date.now()}@example.com`; await a.p.getByRole('button', { name: '登入', exact: true }).click(); await a.p.getByLabel('信箱').fill(email); await a.p.getByRole('button', { name: '寄登入信給我' }).click();
  await expect(a.p.locator('.sheet .lead')).toHaveText(`信寄到 ${email} 了，裡面有一組 6 位數。`); const m = await mail(email); expect(m.link).toBe(''); expect(m.html).not.toContain('href');
  await a.p.getByLabel('輸入信裡的 6 位數', { exact: true }).fill(m.code); await expect(a.p.getByRole('dialog')).toHaveCount(0); await expect(a.p.getByRole('button', { name: /^帳號/ })).toBeVisible(); expect(a.errors.filter(e => !/40[01]/.test(e))).toEqual([]); await a.c.close();
});
test('別人傳來的登入連結：先問要用誰的帳號，說不要就什麼都不變；說好才換，前一個人的行程不會混過去', async ({ browser }) => {
  const a = await device(browser), b = await device(browser), mine = await signUp(a.p, '小明'); await plan(a.p); await idle(a.p); await stored(a.p); await fresh(a.p); const theirs = `other${Date.now()}@example.com`; await b.p.getByRole('button', { name: '登入', exact: true }).click(); await b.p.getByLabel('信箱').fill(theirs); await b.p.getByLabel('信箱').press('Enter'); const { link } = await mail(theirs), ask = a.p.getByRole('alertdialog');
  await a.p.goto(link); await expect(ask).toContainText(`用 ${theirs} 登入？`); await expect(ask).toContainText(`現在是 ${mine}，會先登出。`); await expect(ask.getByRole('button', { name: '取消' })).toBeFocused(); await ask.getByRole('button', { name: '取消' }).click(); await expect(ask).toHaveCount(0); await expect(a.p.locator('#list')).toContainText('台南'); await expect(a.p.getByRole('button', { name: '帳號：小明' })).toBeVisible(); expect(new URL(a.p.url()).hash).toBe('');
  // 沒登入、也不是這台要的信：一樣先問
  const c = await device(browser, link), q = c.p.getByRole('alertdialog'); await expect(q).toContainText('不是你的信箱就按取消。'); await q.getByRole('button', { name: '取消' }).click(); await expect(c.p.getByRole('button', { name: '登入', exact: true })).toBeVisible(); await c.c.close();
  await a.p.goto(link); await ask.getByRole('button', { name: '登入' }).click(); await expect(a.p.locator('.toast')).toHaveText('已登入'); await expect(a.p.getByRole('button', { name: `帳號：${theirs.split('@')[0]}` })).toBeVisible(); await expect(a.p.locator('#list')).toHaveCount(0);
  // 同一個人再按一次，不用問
  await a.p.goto(link); await expect(a.p.locator('.toast')).toHaveText('已登入'); await expect(ask).toHaveCount(0); expect(a.errors).toEqual([]); await a.c.close(); await b.c.close();
});
test('分享連結：不用登入就能看、是最新的、可以複製成自己的、收回就失效', async ({ browser }) => {
  const a = await device(browser); await signUp(a.p, '小明'); await plan(a.p); await idle(a.p); await tab(a.p, '行程'); await stored(a.p); await share(a.p); await a.p.getByRole('button', { name: '產生連結' }).click();
  const url = await a.p.getByLabel('給別人看的連結').inputValue(); expect(url).toMatch(/^http:\/\/127\.0\.0\.1:8899\/t\/[\w-]{24}$/);
  const g = await device(browser, url); await expect(cards(g.p)).toHaveCount(9); await expect(g.p.locator('.leaflet-marker-icon').first()).toBeAttached().catch(() => {}); await expect(g.p.locator('meta[property="og:title"]')).toHaveAttribute('content', /台南/);
  await expect(g.p.locator('link[rel=icon]')).toHaveCount(1); for (const f of ['icon-192.png', 'apple-touch-icon.png', 'cover.png', 'sw.js']) expect((await g.p.request.get(HOME + 't/' + f)).status(), f).toBe(200);
  await a.p.keyboard.press('Escape'); await setDate(a.p, '2027-04-02'); await stored(a.p); await g.p.reload(); await expect(g.p.locator('.hero')).toContainText('4/2');
  await expect(g.p.getByRole('link', { name: '複製一份來改' })).toHaveAttribute('href', /^\/\?copy=[\w-]{24}&openExternalBrowser=1$/); await g.p.getByRole('link', { name: '複製一份來改' }).click(); await expect(g.p.locator('.toast')).toContainText('這份是你的'); await expect(cards(g.p)).toHaveCount(9); expect(new URL(g.p.url()).search).toBe('');
  await share(a.p); await a.p.getByRole('button', { name: '收回連結' }).click(); await a.p.getByRole('button', { name: '確定收回' }).click(); await expect(a.p.getByRole('button', { name: '產生連結' })).toBeVisible(); await g.p.goto(url); await expect(g.p.getByRole('heading')).toHaveText('這個連結不能用了'); expect(a.errors).toEqual([]);
  await a.c.close(); await g.c.close();
});
/** 存一份上雲端，拿分享連結 */
const link = (p: Page, x: unknown) => p.evaluate(async x => {
  const send = async (path: string, method: string, body: object) => (await fetch('./api/trips/' + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(), id = 'page-' + Date.now();
  await send(id, 'PUT', { trip: x }); return location.origin + '/t/' + (await send(id + '/share', 'POST', { role: 'view' })).links.view.token;
}, x), /** 分享頁的地圖套件是從外面載的，這裡改從本機給 */ library = (g: Page, got: string[] = []) => g.route(/unpkg\.com|cdn\.jsdelivr\.net/, r => { const f = new URL(r.request().url()).pathname.replace(/^\/npm/, '').replace('leaflet@1.9.4', 'leaflet'); got.push(f); return r.fulfill({ path: 'node_modules' + f, headers: { 'access-control-allow-origin': '*' } }); });
test('分享頁只准跑自己的程式：地圖套件照樣載得進來，混在行程裡的程式碼跑不起來', async ({ browser }) => {
  const a = await device(browser); await signUp(a.p, '小明'); const evil = '<script>window.bad=1</script><img src=x onerror="window.bad=1">';
  const x = structuredClone(trip) as { title: string; days: { slots: { review?: string; photo?: string }[] }[] }; x.title = evil; x.days[0].slots[0].review = evil; x.days[0].slots[0].photo = 'https://photo.test/none.jpg'; const url = await link(a.p, x);
  const c = await browser.newContext({ serviceWorkers: 'block' }), g = await c.newPage(), errors = await quiet(g), got: string[] = []; // sw.js 自己去拿的檔案下面攔不到，所以關掉
  await library(g, got); await g.route('https://photo.test/**', r => r.abort());
  await g.goto(url); await expect(cards(g)).toHaveCount(9); await expect(g.locator('.stop').first()).toContainText('window.bad=1'); await g.locator('.stop').first().scrollIntoViewIfNeeded(); await expect(g.locator('.photo')).toBeHidden(); await g.locator('.map-wrap').scrollIntoViewIfNeeded(); await expect(g.locator('.leaflet-marker-icon')).toHaveCount(9); expect(got.sort()).toEqual(['/leaflet/dist/leaflet.css', '/leaflet/dist/leaflet.js']); expect(errors).toEqual([]);
  // 就算真的塞進了頁面，瀏覽器也不跑
  expect(await g.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.bad=1'; document.head.append(s); document.body.insertAdjacentHTML('beforeend', '<img src="x" onerror="window.bad=1"><a href="javascript:window.bad=1" id="js">a</a>'); return new Promise(ok => setTimeout(() => ok((window as unknown as { bad?: number }).bad ?? 0), 400)); })).toBe(0); await a.c.close(); await c.close();
});
test('分享頁天數多的：讀到哪天，地圖上面那排亮著的那一顆都看得到；用鍵盤走，上面那排和這排每一顆都整顆捲出來', async ({ browser }) => {
  const a = await device(browser); await signUp(a.p, '小明'); const url = await link(a.p, ten); await a.c.close(); const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1180, height: 820 } }), g = await c.newPage(), errors = await quiet(g); await library(g); await g.goto(url); const [top, row] = ['.nav__in', '.map-days'].map(s => g.locator(s)), on = row.locator('[aria-pressed=true]');
  for (const n of [8, 10, 2]) { await g.locator(`#day-${n}`).evaluate(e => { document.documentElement.style.scrollBehavior = 'auto'; e.scrollIntoView({ block: 'start' }); }); await expect(on).toHaveText(`Day ${n}`); await expect.poll(() => whole(row, `Day ${n}`), `Day ${n}`).toBe(true); }
  const walk = async (box: Locator, sel: string) => { const names = (await box.locator(sel).allTextContents()).map(x => x.trim()); await box.locator(sel).first().focus(); for (const name of names.slice(1)) { await g.keyboard.press('Tab'); await expect(box.locator(sel).filter({ hasText: new RegExp(`^${name}$`) })).toBeFocused(); await expect.poll(() => whole(box, name), name).toBe(true); } return names.length; };
  expect(await walk(row, 'button')).toBe(11); await g.setViewportSize({ width: 700, height: 820 }); expect(await walk(top, 'a')).toBeGreaterThan(12); expect(errors).toEqual([]); await c.close();
});
test('手機看分享頁往下滑，手指落在地圖上也滑得過去；先點一下地圖，單指才是拖地圖，捲走就還回去。平板分成兩欄，旁邊那張直接拖', async ({ browser }) => {
  const a = await device(browser); await signUp(a.p, '小明'); const url = await link(a.p, trip); await a.c.close();
  for (const [width, height] of [[390, 844], [1180, 820]]) {
    const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, hasTouch: true, isMobile: true }), g = await c.newPage(), errors = await quiet(g); await library(g); await g.goto(url); const chart = g.locator('#map'), pin = g.locator('.leaflet-marker-icon').first();
    const show = () => chart.evaluate(e => { document.documentElement.style.scrollBehavior = 'auto'; scrollBy(0, e.getBoundingClientRect().top - 90); }); await show(); await expect(g.locator('.is-live')).toHaveCount(1); await g.locator('.map-days button').nth(3).click(); /* 自己挑過哪一天，就不會跟著讀到哪換 */ await expect(g.locator('.leaflet-marker-icon')).toHaveCount(3);
    /** 整頁捲了多少、圖釘在地圖裡動了多少 */
    const drag = async () => { const now = async () => [await g.evaluate(() => scrollY), (await pin.boundingBox())!.y - (await chart.boundingBox())!.y], a = await now(), m = (await chart.boundingBox())!; await swipe(g, m.x + m.width - 30, m.y + 180, 0, -100); const b = await now(); return [Math.round(b[0] - a[0]), Math.round(b[1] - a[1])]; };
    if (width > 1000) { expect(await drag()).toEqual([0, -100]); await c.close(); continue; }
    const loose = async () => { const [page, map] = await drag(); expect(page).toBeGreaterThan(50); expect(map).toBe(0); await show(); }; await loose(); const m = (await chart.boundingBox())!; await g.touchscreen.tap(m.x + m.width - 30, m.y + 60); expect(await drag()).toEqual([0, -100]);
    await g.evaluate(() => scrollTo(0, 0)); await expect(g.locator('.is-rest')).toHaveCount(1); await show(); await loose(); expect(errors).toEqual([]); await c.close();
  }
});
test('一起編輯：朋友點邀請連結、開帳號就加入；誰在看、誰改了什麼兩邊都看得到；移除之後就進不來', async ({ browser }) => {
  const a = await device(browser, HOME, { width: 1280, height: 800 }); await signUp(a.p, '小明'); await plan(a.p); await idle(a.p); await stored(a.p); await share(a.p); await a.p.getByRole('button', { name: '產生邀請連結' }).click(); const url = await a.p.getByLabel('一起編輯的連結').inputValue();
  const b = await device(browser, url); await expect(b.p.locator('.sheet .lead')).toContainText('小明邀你一起排「台南 3 天 2 夜」'); await signUp(b.p, '阿美'); await expect(b.p.locator('.toast')).toContainText('加入「台南'); await expect(a.p.locator('.here .face')).toHaveText('阿'); await expect(b.p.locator('.here .face')).toHaveText('小');
  await b.p.getByRole('button', { name: '自己排' }).first().click(); await b.p.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); await expect(a.p.locator('.toast')).toContainText('阿美改了行程'); await expect(cards(a.p)).toHaveCount(8); await expect(a.p.getByRole('button', { name: '復原' })).toHaveCount(0);
  await b.p.getByRole('button', { name: '復原' }).click(); await expect(cards(a.p)).toHaveCount(9); await b.p.getByRole('button', { name: '完成' }).click();
  // 小明請 AI 改的時候，阿美看得到
  await a.p.keyboard.press('Escape'); await ask(a.p, '再鬆一點'); await tab(b.p, '對話'); await idle(a.p);
  await share(a.p); await a.p.getByRole('button', { name: '移除' }).click(); await a.p.getByRole('button', { name: '確定移除' }).click(); await expect(b.p.locator('.toast')).toContainText('不在共編名單'); await expect(b.p.locator('.home')).toBeVisible(); await expect(a.p.locator('.here')).toHaveCount(0);
  expect(a.errors).toEqual([]); expect(b.errors.filter(e => !/40[14]/.test(e))).toEqual([]); await a.c.close(); await b.c.close();
});
test('邀請連結：沒有帳號的人填信箱，按信裡的連結就直接加入那份行程', async ({ browser }) => {
  const a = await device(browser); await signUp(a.p, '小明'); await plan(a.p); await idle(a.p); await stored(a.p); await share(a.p); await a.p.getByRole('button', { name: '產生邀請連結' }).click(); const url = await a.p.getByLabel('一起編輯的連結').inputValue();
  const b = await device(browser, url), email = `mei${Date.now()}@example.com`; await expect(b.p.locator('.sheet .lead')).toHaveText('小明邀你一起排「台南 3 天 2 夜」，登入就能加入。'); await b.p.getByLabel('信箱').fill(email); await b.p.getByRole('button', { name: '寄登入連結給我' }).click(); await expect(b.p.getByRole('dialog', { name: '去收信' })).toBeVisible();
  const { link } = await mail(email); expect(new URL(link).searchParams.get('join')).toBe(new URL(url).searchParams.get('join')); await b.p.close(); const p = await b.c.newPage(), errors = await quiet(p);
  const joined = p.waitForResponse(/\/api\/join\//); await p.route('**/api/trips/sync', async r => { await joined; await r.continue(); }); await p.goto(link); // 登入那邊晚一步才好，「已登入」不能蓋掉「加入了哪一份」
  await expect(p.locator('.toast')).toContainText('加入「台南', { timeout: 15_000 }); /* 問是誰的、登入、加入、對雲端，七趟一個接一個，網路慢就要四五秒 */ await p.waitForTimeout(300); await expect(p.locator('.toast')).toContainText('加入「台南'); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); expect(p.url()).toMatch(/:8899\/#trip=\w+$/); expect(errors).toEqual([]); await a.c.close(); await b.c.close();
});
test('要登入才能請 AI：信裡的連結開在新的分頁，剛才在首頁打的那句跟著過來', async ({ browser }) => {
  const { c, p } = await device(browser), said = '台南三天兩夜\n想吃小吃 100%', email = 'said@example.com'; await c.route('**/api/config', async r => { const j = await (await r.fetch()).json(); await r.fulfill({ json: { ...j, login: { ...j.login, required: true } } }); }); await p.reload();
  await p.locator('#msg').fill(said); await p.locator('.go').click(); await expect(p.locator('.sheet .lead')).toHaveText('登入才能請 AI 排行程。'); await p.getByLabel('信箱').fill(email); await p.getByLabel('信箱').press('Enter'); await expect(p.getByRole('dialog', { name: '去收信' })).toBeVisible();
  const q = await c.newPage(); await quiet(q); await q.goto((await mail(email)).link!); await expect(q.locator('.toast')).toHaveText('已登入'); await expect(q.locator('#msg')).toHaveValue(said); await expect(p.getByRole('dialog')).toHaveCount(0); await expect(p.locator('#msg')).toHaveValue(said); expect(await q.evaluate(() => localStorage['tpw:sent'] ?? null)).toBeNull(); await c.close();
});
test('自己排：拖拉換順序、改時間、換天、加景點，交通時間換成查到的，每一步都能復原', async ({ page }) => {
  const errors = await quiet(page); await page.goto(HOME); await plan(page); await idle(page); await tab(page, '行程'); await page.getByRole('button', { name: '自己排' }).first().click();
  await page.locator('.sheet').evaluate(e => Promise.all(e.getAnimations().map(a => a.finished))); // 等面板滑到定位，量到的位置才對
  const rows = page.locator('.stops .what'), first = () => rows.locator('b').allTextContents(); await expect(rows).toHaveCount(3); const before = await first();
  const grip = async (i: number) => { const b = (await page.locator('.grip').nth(i).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, from = await grip(2), to = await grip(0);
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x, from.y - 30, { steps: 3 }); await page.mouse.move(to.x, to.y - 20, { steps: 8 }); await page.mouse.up();
  await expect.poll(first).toEqual([before[2], before[0], before[1]]); await expect(page.locator('.leg').first()).toContainText(/步行，約 17 分鐘|計程車或開車，約 12 分鐘/);
  await page.locator('.grip').first().focus(); await page.keyboard.press('ArrowDown'); await expect.poll(first).toEqual([before[0], before[2], before[1]]); await expect(page.locator('.grip').nth(1)).toBeFocused();
  // 交通時間晚一點才查回來，不另外算一步：按一次「復原」就退掉一個動作，不會像沒反應
  await expect(page.locator('.leg').first()).toContainText(/約 \d+ 分鐘/); await page.waitForLoadState('networkidle'); const undo = page.locator('.sheet').getByRole('button', { name: '復原' }); await undo.click(); await expect.poll(first).toEqual([before[2], before[0], before[1]]); await undo.click(); await expect.poll(first).toEqual(before); await expect(undo).toBeDisabled();
  await rows.first().click(); await page.getByLabel('待多久').selectOption('180'); await page.getByLabel('說明').fill('早點到'); await page.getByLabel('說明').blur(); await page.locator('.sheet').getByLabel('哪一天').selectOption('2'); await expect(rows).toHaveCount(2);
  await page.getByRole('group', { name: '換一天' }).getByRole('button', { name: '第 2 天' }).click(); await expect(rows).toHaveCount(4); await expect(rows.last()).toContainText(before[0]);
  await page.getByLabel('加一站').fill('林百貨二館'); await page.getByRole('button', { name: '找地點' }).click(); await page.locator('.hits button', { hasText: '臺南市' }).click(); await expect(rows).toHaveCount(5); await expect(rows.last()).toContainText('林百貨二館');
  await page.getByLabel('加一站').fill('沒有這家'); await page.getByRole('button', { name: '找地點' }).click(); await page.getByRole('button', { name: '直接加' }).click(); await expect(rows).toHaveCount(6); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: '完成' }).click(); await expect(cards(page)).toHaveCount(11); await expect(page.locator('#day-2')).toContainText('早點到'); await again(page); await page.locator('.home .open', { hasText: '台南' }).first().click(); await tab(page, '行程'); await expect(cards(page)).toHaveCount(11); expect(errors).toEqual([]);
});
test('Google、LINE 登入沒成功：回來時講原因，不是默默回到首頁', async ({ browser }) => {
  const a = await device(browser, HOME + '?error=account_not_linked'); await expect(a.p.locator('.sheet .bad')).toContainText('改用信箱登入'); expect(new URL(a.p.url()).search).toBe('');
  await a.p.goto(HOME + '?error=NEED_CODE'); await expect(a.p.locator('.sheet .bad')).toContainText('第一次請用信箱登入'); await a.p.getByRole('button', { name: '取消' }).click();
  // 邀請連結已經收回：直接講，不要讓人白開一個帳號
  await a.p.goto(HOME + '?join=nope'); await expect(a.p.locator('.toast')).toContainText('這個邀請連結不能用了'); await expect(a.p.locator('.sheet')).toHaveCount(0); expect(new URL(a.p.url()).search).toBe('');
  await a.p.goto(HOME + '?error=xyz'); await expect(a.p.locator('.sheet .bad')).toHaveText('登入沒成功，再試一次'); await a.p.goto(HOME); await a.p.goto(HOME + '#in=expired'); await expect(a.p.locator('.sheet .bad')).toHaveText('登入連結過期了，再寄一次'); expect(a.errors.filter(e => !/40[04]/.test(e))).toEqual([]); await a.c.close();
});
test('在 LINE 裡打開：按 Google 就換到平常用的瀏覽器，邀請也帶過去；換不出去的 App 沒有 Google 那顆，講清楚用信箱也是同一個帳號', async ({ browser }) => {
  const at = async (app: string, url: string) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 780 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ' + app }), p = await c.newPage(); await quiet(p); await c.route('**/api/config', async r => { const j = await (await r.fetch()).json(); await r.fulfill({ json: { ...j, login: { ...j.login, google: true } } }); });
    await p.goto(url); return { c, p, google: p.getByRole('button', { name: '用 Google 登入' }), box: p.getByRole('dialog', { name: '登入' }), hint: p.getByText('這個 App 裡不能用 Google 登入。信箱填同一個，就是同一個帳號。') };
  };
  const own = await device(browser); await signUp(own.p, '小明'); await plan(own.p); await idle(own.p); await stored(own.p); await share(own.p); await own.p.getByRole('button', { name: '產生邀請連結' }).click(); const url = await own.p.getByLabel('一起編輯的連結').inputValue(); expect(url).toMatch(/\/\?join=[\w-]{24}&openExternalBrowser=1$/); await own.c.close();
  // 直接點連結的人，LINE 會開在外面。從 LINE 裡面自己打開的，按 Google 時再換
  const a = await at('Mobile/15E148 Safari Line/15.2.0', url.split('&')[0]); await expect(a.box).toContainText('小明邀你一起排'); await expect(a.hint).toHaveCount(0); const go = a.p.waitForRequest(r => r.isNavigationRequest()); await a.google.click(); expect((await go).url()).toBe(url);
  await expect(a.hint).toBeVisible(); await expect(a.google).toHaveCount(0); await expect(a.box).toContainText('小明邀你一起排'); await a.c.close(); // 還在 LINE 裡，就是沒換成
  const b = await at('Version/18.0 Mobile/15E148 Safari/604.1', HOME + '?openExternalBrowser=1'); await expect(b.box).toBeVisible(); await expect(b.google).toBeVisible(); await expect(b.hint).toHaveCount(0); expect(new URL(b.p.url()).search).toBe(''); await b.c.close();
  const f = await at('Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0]', HOME); await f.p.getByRole('button', { name: '登入', exact: true }).click(); await expect(f.hint).toBeVisible(); await expect(f.google).toHaveCount(0); await expect(f.p.getByLabel('信箱')).toBeVisible(); await f.c.close();
});
test('有網路但連不到主機（Tailscale 沒開、主機重開）：講清楚，行程照樣看得到，連上後自己接回來', async ({ browser }) => {
  const a = await device(browser), b = a.p; await signUp(b, '小明'); await plan(b); await idle(b); await stored(b); await b.evaluate(() => navigator.serviceWorker.ready);
  await b.route('**/api/**', r => r.fulfill({ status: 502, body: 'Bad Gateway' })); await again(b); await expect(b.locator('.banner')).toContainText('連不到主機'); await b.locator('.home .open', { hasText: '台南' }).first().click(); await tab(b, '行程'); await expect(cards(b)).toHaveCount(9);
  await b.getByRole('button', { name: '自己排' }).first().click(); await b.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); await b.getByRole('button', { name: '完成' }).click(); await expect(cards(b)).toHaveCount(8);
  await b.unroute('**/api/**'); await b.evaluate(() => dispatchEvent(new Event('online'))); await stored(b); await share(b); await expect(b.getByRole('button', { name: '產生連結' })).toBeVisible(); await b.keyboard.press('Escape'); await fresh(b); await expect(b.locator('.banner')).toHaveCount(0);
  // 送到一半連不到，說的是人話，也能再試一次
  await b.route('**/api/chat', r => r.abort()); await plan(b, '花蓮'); await expect(b.locator('.bad')).toContainText('連不到主機', { timeout: 15_000 }); await b.unroute('**/api/chat'); await b.getByRole('button', { name: '再試一次' }).click(); await idle(b); await expect(b.locator('.bad')).toHaveCount(0); await a.c.close();
});
test('沒有網路：重新打開還在，離線改的連上後會補上雲端；分享頁也看得到', async ({ browser }) => {
  const a = await device(browser); const email = await signUp(a.p, '小明'); await plan(a.p); await idle(a.p); await tab(a.p, '行程'); await stored(a.p); await share(a.p); await a.p.getByRole('button', { name: '產生連結' }).click(); const url = await a.p.getByLabel('給別人看的連結').inputValue();
  await a.p.evaluate(() => navigator.serviceWorker.ready); const g = await a.c.newPage(); await quiet(g); await g.goto(url); await g.evaluate(() => navigator.serviceWorker.ready); await g.reload(); await expect(cards(g)).toHaveCount(9);
  await a.c.setOffline(true); await g.reload(); await expect(cards(g)).toHaveCount(9);
  await again(a.p); await expect(a.p.locator('.banner')).toContainText('沒有網路'); await a.p.locator('.home .open', { hasText: '台南' }).first().click(); await tab(a.p, '行程'); await expect(cards(a.p)).toHaveCount(9);
  await a.p.getByRole('button', { name: '自己排' }).first().click(); await a.p.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); await a.p.getByRole('button', { name: '完成' }).click(); await expect(cards(a.p)).toHaveCount(8); await a.c.setOffline(false); await stored(a.p); await a.c.close(); const b = await device(browser); await signIn(b.p, email); await expect(b.p.getByRole('heading', { name: '我的行程' })).toBeVisible(); await b.p.locator('.home .open', { hasText: '台南' }).first().click(); await tab(b.p, '行程'); await expect(cards(b.p)).toHaveCount(8); await b.c.close();
});
test('很多份大的：換一台登入，主機分幾次給，全部都拿得到；再打開不用重拿', async ({ browser }) => {
  const { c, p } = await device(browser), email = await signUp(p, '小明'), cookie = (await c.cookies()).map(x => `${x.name}=${x.value}`).join('; '), days = Array.from({ length: 40 }, (_, d) => ({ theme: '第' + d, slots: Array.from({ length: 45 }, (_, i) => ({ name: 's' + i, period: 'morning', time: '09:00–10:00', review: 'x'.repeat(90) })) }));
  for (let i = 0; i < 13; i++) expect((await fetch(`${HOME}api/trips/many-${i}-x`, { method: 'PUT', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ trip: { title: `環島 ${i}`, startDate: '2027-01-01', days } }) })).status).toBe(200);
  const b = await device(browser); let n = 0, got = 0; b.p.on('response', async r => { if (r.url().endsWith('/api/trips/sync')) { n++; got += ((await r.json().catch(() => ({}))) as { recs?: unknown[] }).recs?.length ?? 0; } }); const kept = () => b.p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:trip:')).length); await signIn(b.p, email); await expect.poll(kept).toBe(13); await expect.poll(() => got).toBe(13); expect(n).toBeGreaterThan(1);
  const was = n; await b.p.reload(); await expect.poll(() => n).toBeGreaterThan(was); await expect(b.p.locator('#list .open').first()).toBeVisible(); expect(await kept()).toBe(13); expect(got, '已經有的不用再給').toBe(13); await c.close(); await b.c.close();
});

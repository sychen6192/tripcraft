import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { again, ask, cards, device, erase, fresh, HOME, idle, plan, quiet, setDate, tab, wobbly } from './helpers.ts';

test.beforeEach(async ({ page }) => { await quiet(page); await page.goto('http://127.0.0.1:8899/'); });

test('手機：在對話裡等排完，再切過去看行程和地圖', async ({ page }) => {
  const errors = await quiet(page);
  await plan(page, '台南三天兩夜，想吃小吃');
  await expect(page.locator('.wait')).toBeVisible(); await expect(page.locator('.grow .done').first()).toContainText('赤崁樓'); await idle(page); await expect(page.locator('.grow')).toHaveCount(0);
  await expect(page.locator('.did')).toContainText('排好了，3 天、9 站'); await expect(page.locator('.chips button')).toHaveCount(2);
  await expect(page.locator('.log + .sr')).toHaveText(/^3\/12（五）出發。第 1 天：赤崁樓、林百貨、大東夜市。第 2 天：[^*]+。第 3 天：[^*]+。最急的是高鐵早鳥票，2\/12 零點開賣。排好了，3 天、9 站$/); // 給讀螢幕的軟體唸的
  await page.getByRole('button', { name: '看行程' }).click();
  await expect(cards(page)).toHaveCount(9);
  await page.getByRole('button', { name: '地圖', exact: true }).click();
  // 地圖是在隱藏的分頁裡建立的，每個點都要落在畫面裡才算數
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(9);
  await expect.poll(() => page.locator('#map').evaluate(m => { const a = m.getBoundingClientRect(); return [...m.querySelectorAll('.leaflet-marker-icon')].every(x => { const b = x.getBoundingClientRect(); return b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom; }); })).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390); expect(errors).toEqual([]);
});
test('行程頁：頁內連結、勾選、打卡、地圖篩選都能用，重新整理還記得', async ({ page }) => {
  const errors = await quiet(page); await plan(page); await idle(page); await tab(page, '行程');
  await page.locator('.ov__day a').nth(1).click(); await expect(page.locator('#day-2')).toBeInViewport();
  await page.locator('#day-2 .done-btn').first().click(); await expect(page.locator('#day-2 .day__progress')).toHaveText('已打卡 1／3');
  await page.getByRole('button', { name: '地圖', exact: true }).click(); await expect(page.locator('.leaflet-marker-icon')).toHaveCount(9);
  await page.locator('.map-days button', { hasText: 'Day 3' }).click(); await expect(page.locator('.leaflet-marker-icon')).toHaveCount(3);
  await page.getByRole('button', { name: '待辦', exact: true }).click(); await page.locator('#todo input').first().click(); await expect(page.locator('#todo input').first()).toBeChecked();
  await again(page); await page.locator('.home .open', { hasText: '台南 3 天 2 夜' }).first().click(); await tab(page, '行程');
  await expect(page.locator('#todo input').first()).toBeChecked(); await expect(page.locator('#day-2 .day__progress')).toHaveText('已打卡 1／3'); expect(errors).toEqual([]);
});
test('兩個分頁開著同一份，各自打勾：後勾的不會把先勾的蓋掉', async ({ page }) => {
  await plan(page); await idle(page); await tab(page, '行程'); const q = await page.context().newPage(), errors = await quiet(q), box = (p: Page, n: number) => p.locator('#todo input').nth(n); await q.goto(page.url()); await tab(q, '行程'); await expect(box(q, 0)).not.toBeChecked();
  await box(page, 0).check(); await page.locator('#day-2 .done-btn').first().click(); await box(q, 1).check(); await q.locator('#day-1 .done-btn').first().click(); await box(page, 0).uncheck(); await box(page, 2).check();
  for (const p of [page, q]) { await p.reload(); await tab(p, '行程'); for (const [n, on] of [false, true, true].entries()) await expect(box(p, n)).toBeChecked({ checked: on }); for (const d of [1, 2]) await expect(p.locator(`#day-${d} .day__progress`)).toHaveText('已打卡 1／3'); } expect(errors).toEqual([]); await q.close();
});
test('指定某一站、復原、停止', async ({ page }) => {
  await plan(page); await idle(page); await tab(page, '行程');
  await page.locator('.stop').getByRole('button', { name: '請 AI 改' }).nth(3).click(); await expect(page.locator('.pick')).toContainText('第 2 天的「安平古堡」');
  await page.getByRole('button', { name: '復原' }).click(); await tab(page, '行程'); await expect(cards(page)).toHaveCount(0);
  // 十天的那份後面幾天慢慢寫：換過去看一眼再回來按，一定還沒寫完
  await fresh(page); await plan(page, '環島十天'); await tab(page, '行程'); await expect(cards(page).first()).toBeVisible(); await tab(page, '對話');
  await page.getByRole('button', { name: '停止' }).click(); await idle(page); await expect(page.locator('.did')).toContainText(/排到第 \d 天，還差 \d 天/);
});
test('電腦：面板點旁邊就關；復原到空行程，分享收起來', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 }); await plan(page); await idle(page);
  await page.getByRole('button', { name: '分享', exact: true }).click(); await expect(page.locator('.sheet.corner')).toBeVisible(); await page.mouse.click(500, 500); await expect(page.locator('.sheet')).toHaveCount(0);
  await page.getByRole('button', { name: '復原' }).click(); await expect(page.getByRole('button', { name: '分享', exact: true })).toHaveCount(0); await expect(page.locator('#msg')).toBeVisible(); await expect(cards(page)).toHaveCount(0); await expect(page.locator('.trip .empty')).toBeVisible();
});
test('匯出、匯入、改日期會抓到公休衝突、重新整理還在', async ({ page }) => {
  await plan(page); await idle(page); await tab(page, '行程'); await page.getByRole('button', { name: '分享', exact: true }).click();
  const grab = async (name: string) => { const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()]); return d; };
  const html = await grab('下載網頁檔'); expect(html.suggestedFilename()).toBe('台南 3 天 2 夜.html'); expect(readFileSync(await html.path(), 'utf8'), '手機上往下滑不會卡在地圖上').toContain('is-rest');
  expect((await grab('下載行事曆')).suggestedFilename()).toBe('台南 3 天 2 夜.ics');
  await page.keyboard.press('Escape'); await setDate(page, '2027-03-15'); await expect(page.locator('.act.err')).toContainText('衝突');
  await again(page); await expect(page.locator('.home .open', { hasText: /3\/15（一）/ })).toBeVisible();
  await page.locator('#file').setInputFiles({ name: 'x.html', mimeType: 'text/html', buffer: readFileSync(await html.path()) }); await expect(cards(page)).toHaveCount(9);
  await fresh(page); await expect(page.locator('#list .open')).toHaveCount(2); await erase(page); await expect(page.locator('.toast')).toContainText('刪掉「台南 3 天 2 夜」了'); await expect(page.locator('#list .open')).toHaveCount(1);
});
test('旅途中：首頁排最前面、標出第幾天；打開直接翻到今天，上面那排也標出來', async ({ browser }) => {
  const { p, c, errors } = await device(browser, HOME, undefined, '2027-03-05T14:20:00+08:00'); await p.locator('#file').setInputFiles('skill/samples/okinawa-4d3n.trip.json');
  await expect(p.locator('#day-2')).toBeInViewport(); await expect(p.locator('.jump [aria-current]')).toHaveText('Day 2今天'); await p.locator('.trip .scroll-y').evaluate(e => e.scrollTo(0, 0)); await expect(p.locator('.jump [aria-current]')).toHaveText('總覽');
  await again(p); await expect(p.locator('.home .open').first()).toContainText('旅途第 2 天'); expect(errors).toEqual([]); await c.close();
});
test('面板開著時，提示也看得到、讀螢幕的軟體也唸得到；分頁可以用左右鍵', async ({ page }) => {
  await plan(page); await idle(page); await tab(page, '行程'); await page.getByRole('button', { name: '自己排' }).first().click(); await page.getByRole('button', { name: '拿掉「赤崁樓」' }).click();
  await expect(page.locator('.toast')).toContainText('拿掉「赤崁樓」了'); await expect(page.locator('.sheet [role=status]').last()).toContainText('拿掉「赤崁樓」了');
  expect(await page.locator('.toast').evaluate(t => t.matches(':popover-open')), '要在最上層，不然會被面板蓋住').toBe(true); await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: '行程' }).focus(); await page.keyboard.press('ArrowRight'); await expect(page.getByRole('tab', { name: '記帳' })).toBeFocused(); await expect(page.locator('.money')).toBeVisible(); await page.keyboard.press('ArrowRight'); await expect(page.getByRole('tab', { name: '對話' })).toHaveAttribute('aria-selected', 'true');
});
test('裝在 iPhone 主畫面：最上面是一條固定、滿版、不透明的，系統才不會蓋一層毛玻璃', async ({ page }) => {
  // iOS 26 之後看的是最上緣正中間、往下 4px 那一點：往上找第一個 fixed 或 sticky 的，寬要九成以上、高過 10px、底色不透明、路上不能有 backdrop-filter
  const bar = () => page.evaluate(() => { let glass = false; for (let e = document.elementFromPoint(innerWidth / 2, 4); e; e = e.parentElement) { const s = getComputedStyle(e), r = e.getBoundingClientRect(); glass ||= s.backdropFilter !== 'none'; if (/fixed|sticky/.test(s.position)) return { wide: r.width >= (innerWidth - 8) * 0.9, tall: r.height > 10, solid: /^rgb\(/.test(s.backgroundColor), glass }; } return null; });
  const good = { wide: true, tall: true, solid: true, glass: false }; expect(await bar(), '首頁').toEqual(good); await page.locator('.home').evaluate(e => e.scrollTo(0, 200)); expect(await bar(), '首頁往下捲').toEqual(good);
  await plan(page); await idle(page); for (const t of ['對話', '行程', '記帳'] as const) { await tab(page, t); expect(await bar(), t).toEqual(good); } await tab(page, '行程'); await page.locator('.trip .scroll-y').evaluate(e => e.scrollTo(0, 900)); expect(await bar(), '行程往下捲').toEqual(good);
});
test('第一次打開要載的東西是壓過的', async ({ page, request }) => {
  const js = await page.locator('script[type=module]').getAttribute('src'), css = await page.locator('link[rel=stylesheet]').getAttribute('href');
  for (const f of [js!, css!]) for (const how of ['br', 'gzip']) expect((await request.get(HOME + f, { headers: { 'accept-encoding': how } })).headers()['content-encoding'], f + ' ' + how).toBe(how);
});
/** 存在這台、還沒收完的那一輪 */
const left = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:run:')).length);
const whole = async (page: Page) => { await idle(page); await expect(page.locator('.did')).toHaveText(/排好了，3 天、9 站/); await tab(page, '行程'); await expect(cards(page)).toHaveCount(9); await expect(page.locator('.day')).toHaveCount(3); expect(await left(page)).toBe(0); };
test('排到一半重新整理：回到同一份，接著寫完，還可以復原', async ({ page }) => {
  await plan(page, '台南三天兩夜'); await expect(page.locator('.grow .done').first()).toContainText('赤崁樓'); expect(await left(page)).toBe(1);
  await page.reload(); await expect(page.locator('.log .user').first()).toHaveText('台南三天兩夜'); await expect(page.locator('.wait')).toBeVisible(); await whole(page);
  await tab(page, '對話'); await page.getByRole('button', { name: '復原' }).click(); await tab(page, '行程'); await expect(cards(page)).toHaveCount(0);
});
test('手機把頁面收掉又重開：回到同一份、同一頁，打到一半的字還在；新開的分頁從首頁開始', async ({ page, context }) => {
  await page.locator('#msg').fill('花蓮兩天，想'); await page.reload(); await expect(page.locator('#msg')).toHaveValue('花蓮兩天，想'); await expect(page.locator('.home')).toBeVisible();
  await plan(page); await idle(page); await page.locator('#msg').fill('第二天太趕，'); await page.reload(); await expect(page.locator('#msg')).toHaveValue('第二天太趕，'); await expect(page.locator('.did')).toBeVisible(); await expect(page.getByRole('tab', { name: '對話' })).toHaveAttribute('aria-selected', 'true');
  await tab(page, '記帳'); await page.reload(); await expect(page.locator('.money')).toBeVisible(); const q = await context.newPage(); await q.goto(HOME); await expect(q.locator('.home')).toBeVisible(); await fresh(page); await page.reload(); await expect(page.locator('.home')).toBeVisible();
});
test('排到一半去看別的：首頁看得到還在寫、寫好了，點進去就是完整的', async ({ page }) => {
  await plan(page, '台南三天兩夜'); await expect(page.locator('.wait')).toBeVisible(); await fresh(page); await expect(page.locator('.home .open').first()).toContainText('正在寫');
  await expect(page.locator('.home .open').first()).toContainText('寫好了', { timeout: 40_000 }); await page.locator('.home .open').first().click(); await whole(page);
  await again(page);
  // 還在寫就刪掉：主機也停下來
  const run = page.waitForRequest(r => r.url().endsWith('/api/chat')); await plan(page, '花蓮'); const { run: id } = (await run).postDataJSON(); await expect(page.locator('.grow .done').first()).toBeVisible(); await fresh(page); const halt = page.waitForRequest(r => r.method() === 'DELETE' && r.url().endsWith('/api/chat/' + id)); await erase(page); await expect(page.locator('#list .open')).toHaveCount(1);
  await halt; await expect.poll(async () => (await (await page.request.get(`${HOME}api/chat/${id}/state`)).json()).done).toBe(true); expect(await left(page)).toBe(0);
});
test('排到一半斷線：不會跳錯誤，連上了就從斷掉的地方接著寫', async ({ page }) => {
  const net = await wobbly(); await page.goto(net.url); await plan(page, '台南三天兩夜'); await expect(page.locator('.grow .done').first()).toContainText('赤崁樓');
  net.cut(); await expect(page.locator('.wait')).toContainText('連線斷了，正在接回來'); await page.waitForTimeout(2500); await expect(page.locator('.bad')).toHaveCount(0); await expect(page.locator('.wait')).toBeVisible();
  net.mend(); await whole(page); await expect(page.locator('.bad')).toHaveCount(0); net.close();
});
test('手機切出去太久，回來的連線是死的：自己重接，不用等它逾時', async ({ page }) => {
  const from: string[] = []; page.on('request', r => { if (/\/api\/chat\/[^/]+\?from=/.test(r.url())) from.push(r.url()); });
  await page.addInitScript(() => { let h = false; Object.defineProperty(document, 'hidden', { get: () => h }); (window as any).leave = (x: boolean) => { h = x; document.dispatchEvent(new Event('visibilitychange')); }; }); await page.reload();
  await plan(page, '台南三天兩夜'); await expect(page.locator('.grow .done').first()).toContainText('赤崁樓'); await page.evaluate(() => (window as any).leave(true)); await page.waitForTimeout(3200); await page.evaluate(() => (window as any).leave(false));
  await whole(page); expect(from.length).toBeLessThanOrEqual(1);
});
test('按停止就真的停，重新整理也不會自己又寫起來；只問問題不會留下空的行程', async ({ page }) => {
  await plan(page, '台南三天兩夜'); await expect(page.locator('.grow .done').first()).toContainText('赤崁樓'); await page.getByRole('button', { name: '停止' }).click(); await idle(page); expect(await left(page)).toBe(0); await page.reload(); await expect(page.locator('.did')).toBeVisible(); await expect(page.locator('.wait')).toHaveCount(0); await again(page);
  await expect(page.locator('.home .open').first()).toContainText('台南 3 天 2 夜'); await expect(page.locator('.home .soon', { hasText: '寫' })).toHaveCount(0); await ask(page, '你會做什麼？'); await idle(page); await expect(page.locator('.log .bot').last()).toContainText('先說要去哪'); const n = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:trip:')).length); expect(n).toBe(1);
});

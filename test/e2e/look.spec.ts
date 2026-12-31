// 一眼看得懂、對得到：路線圖、地圖、接下來去哪，還有清單怎麼動。為什麼要這樣，寫在 DESIGN.md。
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ask, cards, device, done, fresh, HOME, idle, plan, quiet, signIn, signUp, stored, swipe, tab, trip } from './helpers.ts';

const WIDE = { width: 1280, height: 800 }, DAY2 = '2027-03-13T';
const open = async (p: Page, x: unknown = trip) => { await p.locator('#file').setInputFiles({ name: 'trip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(x)) }); await expect(p.locator('.toast')).toHaveText('匯入好了'); };
/** 過了一陣子再回來看：時間換掉，畫面自己要跟著換 */
const later = async (p: Page, time: string) => { await p.clock.setFixedTime(new Date(`${DAY2}${time}:00+08:00`)); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); };
const map = (p: Page) => p.getByRole('dialog', { name: '地圖' }), pins = '.leaflet-marker-icon', TILES = /tile\.openstreetmap\.org|wmts\.nlsc\.gov\.tw|cyberjapandata\.gsi\.go\.jp/;
const number = (p: Page, name: string) => p.getByRole('button', { name: `在地圖上看「${name}」` });
/** 換成這個大小，等畫面跟上 */
const size = async (p: Page, [width, height]: readonly number[]) => { await p.setViewportSize({ width, height }); await p.waitForFunction(w => innerWidth === w, width); await frames(p); }, frames = (p: Page) => p.evaluate(() => new Promise<void>(ok => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => ok())))));
/** 行程頁裡的東西離捲動區上緣多遠；to 有給就先捲到那裡 */
const from = (p: Page, sel: string, to?: number) => p.locator('#p-trip .scroll-y').evaluate((b, [sel, to]) => { const n = b.firstElementChild!.shadowRoot!.querySelector(sel as string)!, y = () => n.getBoundingClientRect().top - b.getBoundingClientRect().top; if (to !== undefined) b.scrollTop += y() - (to as number); return Math.round(y()); }, [sel, to] as const);
/** 有幾個整個在 #map 的框裡面 */
const inside = (at: Locator, sel: string) => at.locator('#map').evaluate((m, sel) => { const a = m.getBoundingClientRect(); return [...m.querySelectorAll(sel)].map(x => x.getBoundingClientRect()).filter(b => b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom).length; }, sel);

test('首頁認得出是哪一趟：每一份都有自己的路線；旅途中最上面那份寫著接下來去哪，時間過了自己會換', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, undefined, DAY2 + '14:00:00+08:00'); await open(p); await fresh(p); await open(p, { title: '還沒查位置的 1 天', startDate: '2027-05-01', days: [{ slots: [{ name: '某個地方', time: '10:00–11:00' }, { name: '另一個地方', time: '12:00–13:00' }] }] }); await fresh(p);
  const [now, next] = [0, 1].map(i => p.locator('#list .open').nth(i)); await expect(now).toContainText('台南 3 天 2 夜'); await expect(now.locator('small').first()).toHaveText('旅途第 2 天・3/12（五）・3 天'); await expect(now.locator('small.next')).toHaveText('接下來 18:00　花園夜市');
  await expect(now.locator('.way .pt')).toHaveCount(3); await expect(now.locator('.way .halo')).toHaveCount(1); // 旅途中只畫今天的，接下來那一站大一點
  await expect(next.locator('.tile svg')).toHaveCount(1); await expect(next.locator('.way')).toHaveCount(0); // 沒有一站知道位置，放圖示，不是一張空的圖
  await later(p, '21:00'); await expect(now.locator('small.next')).toHaveText('明天 10:00　臺南國家美術館（原南美館 2 館）'); await expect(now.locator('.way .pt')).toHaveCount(9);
  await p.getByRole('button', { name: '編輯' }).click(); await expect(p.locator('#list span.tile')).toHaveCount(2); expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390); expect(errors).toEqual([]); await c.close();
});
test('在對話裡看著路線長出來；排好留一張圖，按圖也打得開行程；往上看舊的，按一下就回到最後一句', async ({ page }) => {
  const errors = await quiet(page); await page.goto(HOME); await plan(page); await expect(page.locator('.grow .way .pt')).not.toHaveCount(0); await idle(page);
  const pic = page.locator('.did .pic'); await expect(pic.locator('.way .pt')).toHaveCount(9); await expect(pic.locator('.way text').first()).toHaveText('赤崁樓'); await pic.click(); await expect(cards(page)).toHaveCount(9); await tab(page, '對話');
  await ask(page, '第二天鬆一點'); await idle(page); await expect(pic).toHaveCount(1); // 沒有改到行程，圖還在上次改的那一則
  const end = page.getByRole('button', { name: '回到最後一句' }), left = () => page.locator('.chat .scroll-y').evaluate(b => Math.round(b.scrollHeight - b.scrollTop - b.clientHeight)); await expect(end).toHaveCount(0); await page.setViewportSize({ width: 390, height: 480 }); await expect.poll(left).toBeLessThan(4); await page.locator('.chat .scroll-y').evaluate(b => { b.scrollTop = 0; });
  await end.click(); await expect.poll(left).toBeLessThan(4); await expect(end).toHaveCount(0); expect(errors).toEqual([]);
});
test('天數多的，小手機上也一直看得到路線和正在寫的那一天；後面還沒輪到的併成一列', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, { width: 320, height: 568 }), li = p.locator('.grow li'), days = () => li.locator('b').allTextContents(); await plan(p, '環島十天'); await expect(li.last()).toHaveText(/^第 \d+ 到 10 天$/);
  /** 圖整張在、正在寫的那一天在圖的下面、沒有被擠到底下 */ const seen = () => p.locator('.chat .scroll-y').evaluate(b => { const [box, way, on] = [b, ...['.way', '.on'].map(s => b.querySelector('.grow ' + s)!)].map(e => e.getBoundingClientRect()); return way.top > box.top - 1 && on.top > way.bottom - 1 && on.bottom < box.bottom + 1; });
  await expect(p.locator('.grow .done')).toHaveCount(6, { timeout: 20_000 }); expect((await days()).slice(-2)).toEqual(['第 7 天', '第 8 到 10 天']); await expect.poll(seen).toBe(true);
  await expect(p.locator('.grow .done')).toHaveCount(8); expect((await days()).slice(-2)).toEqual(['第 9 天', '第 10 天']); await expect.poll(seen).toBe(true); // 剩兩天就不用併了
  await idle(p); const names = await p.locator('.did .pic text').allTextContents(); expect(names.length).toBeGreaterThan(5); expect(new Set(names.map(x => x.slice(0, 2))).size, '疊成一點的只寫一個名字').toBe(names.length); expect(errors).toEqual([]); await c.close();
});
test('排到一半按停止：一行講清楚排到第幾天，圖還在；按一下就接著排，一樣看著它長', async ({ page }) => {
  const errors = await quiet(page), did = page.locator('.did'), more = page.getByRole('button', { name: /^把剩下的/ }); await page.goto(HOME); await plan(page, '環島十天'); await expect(page.locator('.grow .done')).toHaveCount(6, { timeout: 20_000 }); await page.getByRole('button', { name: '停止' }).click(); await idle(page);
  const said = /^排到第 (\d+) 天，還差 (\d+) 天$/.exec(await did.locator('>span').first().innerText())!, [have, left] = [+said[1], +said[2]]; expect(have + left).toBe(10); await expect(did.locator('.pic .pt')).toHaveCount(have * 3); await expect(more).toHaveText(`把剩下的 ${left} 天寫完`);
  await page.reload(); await expect(did).toContainText(`還差 ${left} 天`); await more.click(); await expect(page.locator('.grow .done')).toHaveCount(have + 1); await expect(page.locator('.grow .way .pt')).toHaveCount(have * 3 + 3); // 重新打開也在；已經排好的也畫進去
  await idle(page); const end = did.filter({ hasText: '排好了，10 天、30 站' }); await expect(end).toHaveCount(1); await expect(more).toHaveCount(0);
  await end.getByRole('button', { name: '復原' }).click(); await tab(page, '行程'); await expect(page.locator('.day')).toHaveCount(have); expect(errors).toEqual([]);
});
test('停在一半之後：問了別的、按了復原，「還差幾天」都是現在的；沒講幾天也接得起來；不想排了，按一下就到這天為止', async ({ page }) => {
  const errors = await quiet(page), more = page.locator('.chips button').first(), row = page.locator('.left'), stop = async (n: number) => { await expect(page.locator('.grow .done')).toHaveCount(n, { timeout: 20_000 }); await page.getByRole('button', { name: '停止' }).click(); await idle(page); return Number(/^把剩下的 (\d+) 天寫完$/.exec(await more.innerText())![1]); }, undo = () => page.locator('.log').getByRole('button', { name: '復原' });
  await page.goto(HOME); await plan(page, '環島十天'); const first = await stop(6); await tab(page, '行程'); await expect(row).toContainText(`還有 ${first} 天沒排`); await expect(row.getByRole('button')).toHaveText(['接著排', `就排 ${10 - first} 天`]);
  // 問別的，那顆還在。從行程頁接著排：回到對話看著它長，再停一次
  await tab(page, '對話'); await ask(page, '會下雨嗎'); await idle(page); await expect(more).toHaveText(`把剩下的 ${first} 天寫完`); await tab(page, '行程'); await row.getByRole('button', { name: '接著排' }).click(); await expect(page.locator('.log .user').last()).toHaveText(`把剩下的 ${first} 天寫完`); const next = await stop(10 - first + 2); expect(next).toBeLessThan(first);
  // 只有最後改過的那一輪能復原：退回去還差幾天，按鈕、行程頁都要跟著變回來；再退一次就什麼都沒有了，不能留著「把剩下的寫完」
  await expect(undo()).toHaveCount(1); await undo().click(); await expect(more).toHaveText(`把剩下的 ${first} 天寫完`); await tab(page, '行程'); await expect(page.locator('.day')).toHaveCount(10 - first); await expect(row).toContainText(`還有 ${first} 天沒排`); await fresh(page); await expect(page.locator('#list small').first()).toContainText(`排到第 ${10 - first} 天`); await page.locator('#list .open').first().click();
  // 不排了：標題跟著換，還沒寫的那幾塊也講；按錯了退得回來。游標一直在那一列
  const enough = row.getByRole('button', { name: `就排 ${10 - first} 天` }), title = page.locator('.hero__title'), at = () => page.evaluate(() => document.activeElement?.shadowRoot?.activeElement?.className), tint = () => row.evaluate(e => getComputedStyle(e.querySelector('button')!).color), was = await tint(); await expect(title).toHaveText('環島 10 天 9 夜'); await enough.focus(); await page.keyboard.press('Enter'); await expect(row).toHaveText(/預算.*還沒寫接著寫$/); await expect(title).toHaveText(`環島 ${10 - first} 天 ${9 - first} 夜`); expect(await at()).toBe('left'); expect(await tint(), '標題換了，顏色不變').toBe(was); await expect(page.locator('.toast')).toContainText(`這趟就排 ${10 - first} 天`); await page.locator('.toast').getByRole('button', { name: '復原' }).click(); await expect(row).toContainText(`還有 ${first} 天沒排`); await expect(title).toHaveText('環島 10 天 9 夜');
  await tab(page, '對話'); await ask(page, '請把剩下的寫完'); await idle(page); await expect(page.locator('.did', { hasText: '排好了，10 天、30 站' })).toHaveCount(1); await expect(page.locator('.chips button', { hasText: '把剩下的' })).toHaveCount(0); await tab(page, '行程'); await expect(row).toHaveCount(0); await expect(page.locator('.day')).toHaveCount(10); expect(errors).toEqual([]);
});
test('排到一半停了，換一台打開：還差幾天、接著排的那句都在；在那台說就排這幾天，原本這台也跟著收掉', async ({ browser }) => {
  const a = await device(browser, HOME), email = await signUp(a.p, '小明'), more = (p: Page) => p.locator('.chips button', { hasText: '把剩下的' }), row = (p: Page) => p.locator('.left'); await plan(a.p, '環島十天'); await expect(a.p.locator('.grow .done')).toHaveCount(6, { timeout: 20_000 }); await a.p.getByRole('button', { name: '停止' }).click(); await idle(a.p); await stored(a.p); await tab(a.p, '行程'); const have = await a.p.locator('.day').count(); expect(have).toBeLessThan(10);
  const b = await device(browser, HOME); await signIn(b.p, email); const card = b.p.locator('#list .open').first(); await expect(card).toContainText(`排到第 ${have} 天`); await card.click(); await tab(b.p, '對話'); await expect(more(b.p)).toHaveText(`把剩下的 ${10 - have} 天寫完`); await tab(b.p, '行程'); await expect(row(b.p)).toContainText(`還有 ${10 - have} 天沒排`);
  await row(b.p).getByRole('button', { name: `就排 ${have} 天` }).click(); await expect(row(b.p)).not.toContainText('天沒排'); await expect(row(a.p)).toHaveCount(0); await expect(a.p.locator('.hero__title')).toHaveText(`環島 ${have} 天 ${have - 1} 夜`); await tab(a.p, '對話'); await expect(more(a.p)).toHaveCount(0); expect([...a.errors, ...b.errors]).toEqual([]); await a.c.close(); await b.c.close();
});
test('不想排滿：就排這幾天，標題跟著換；預算、待辦還沒寫也看得到，按一下就補上', async ({ page }) => {
  const { preTrip, transport, hotelAreas, budget, reminders, tips, ...days } = trip, row = page.locator('.left'), errors = await quiet(page); await page.goto(HOME); await open(page, { ...days, title: '台南 5 天 4 夜', goal: 5 }); await tab(page, '行程'); await expect(row).toContainText('還有 2 天沒排'); await row.getByRole('button', { name: '就排 3 天' }).click(); await expect(page.locator('.hero__title')).toHaveText('台南 3 天 2 夜'); await expect(page.locator('#budget')).toHaveCount(0);
  await page.reload(); await expect(row).toContainText('預算、待辦、提醒還沒寫'); await tab(page, '對話'); await expect(page.locator('.chips button').first()).toHaveText('把剩下的寫完'); await tab(page, '行程'); await row.getByRole('button', { name: '接著寫' }).click(); await expect(page.locator('.log .user').last()).toHaveText('把剩下的寫完'); await idle(page);
  await expect(page.locator('.did').last()).toContainText('排好了，3 天、9 站'); await expect(page.locator('.chips button', { hasText: '把剩下的' })).toHaveCount(0); await tab(page, '行程'); await expect(row).toHaveCount(0); await expect(page.locator('#budget')).toBeAttached(); await expect(page.locator('.day')).toHaveCount(3); expect(errors).toEqual([]);
});
test('第一次排到一半停了又整份復原：不留「把剩下的寫完」，剛才問的那張卡還在', async ({ page }) => {
  await page.goto(HOME); await plan(page, '環島十天'); await expect(page.locator('.grow .done')).toHaveCount(6, { timeout: 20_000 }); await page.getByRole('button', { name: '停止' }).click(); await idle(page); await page.locator('.log').getByRole('button', { name: '復原' }).click(); await expect(page.locator('.quiz')).toBeVisible(); await expect(page.locator('.chips button', { hasText: '把剩下的' })).toHaveCount(0);
});
test('排到一半的行程，沒送到的時候：問別的按「再試一次」；接著排的，下面那顆就是，不用再多一顆', async ({ page }) => {
  await page.goto(HOME); await open(page, { ...trip, goal: 5 }); await tab(page, '對話'); const again = page.getByRole('button', { name: '再試一次' }), more = page.getByRole('button', { name: '把剩下的 2 天寫完' }), bad = page.locator('.bad'); await page.route('**/api/chat', r => r.abort());
  await ask(page, '會下雨嗎'); await expect(bad).toBeVisible({ timeout: 15_000 }); await expect(again).toBeVisible(); await expect(more).toBeVisible(); await more.click(); await expect(bad).toHaveCount(0); await expect(bad).toBeVisible({ timeout: 15_000 }); await expect(more).toBeVisible(); await expect(again).toHaveCount(0);
  await page.unroute('**/api/chat'); await more.click(); await idle(page); await expect(page.locator('.did', { hasText: '排好了，5 天' })).toHaveCount(1); await expect(more).toHaveCount(0);
});
test('AI 改過兩次：能復原的只有最後那一次，退掉了才輪到前一次；退第一次不會連後面改的一起不見', async ({ page }) => {
  await page.goto(HOME); await plan(page); await idle(page); const undo = page.locator('.log').getByRole('button', { name: '復原' }), next = page.locator('.chips button'), said = ['第二天鬆一點', '加一間咖啡廳'], names = async () => { await tab(page, '行程'); const a = await page.locator('.stop__name').allTextContents(); await tab(page, '對話'); return a; };
  await expect(next).toHaveText(said); await ask(page, '第二天改去奇美'); await idle(page); await expect(page.locator('.did').last()).toContainText('改了第 2 天'); await expect(next).toHaveCount(0); await ask(page, '再加一天'); await idle(page); await expect(page.locator('.did').last()).toContainText('加了第 4 天');
  await expect(undo).toHaveCount(1); await undo.click(); expect(await names()).toHaveLength(7); await undo.click(); expect(await names()).toHaveLength(9); await expect(next).toHaveText(said); await undo.click(); await expect(page.locator('.quiz')).toBeVisible(); await expect(undo).toHaveCount(0);
});
test('「自己排」的復原只退自己動的：改過的出發日、AI 改的都留著；退掉之後，晚到的路線不會又把它改掉', async ({ page }) => {
  let slow = 0; await page.route('**/api/route', async r => { if (slow) await new Promise(ok => setTimeout(ok, slow)); await r.continue().catch(() => {}); }); await page.goto(HOME); await open(page); await tab(page, '行程');
  const sheet = page.locator('dialog.sheet'), self = (n = 0) => page.getByRole('button', { name: '自己排' }).nth(n).click(), undo = sheet.getByRole('button', { name: '復原' }), legs = () => page.locator('#day-3 .leg').allTextContents(), was = await legs(); slow = 1200;
  await self(2); const late = page.waitForResponse('**/api/route'); await page.getByRole('button', { name: /^拿掉「臺南國家美術館/ }).click(); await undo.click(); await late; await page.waitForTimeout(400); await done(page); await expect(cards(page)).toHaveCount(9); await page.waitForTimeout(400); expect(await legs()).toEqual(was); slow = 0;
  await self(); await page.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); await done(page); await page.getByRole('button', { name: '改日期、人數、步調' }).click(); await sheet.getByLabel('出發日').fill('2027-03-19'); await page.keyboard.press('Escape'); await expect(cards(page)).toHaveCount(8); await self(); await undo.click(); await done(page); await expect(cards(page)).toHaveCount(9); await expect(page.locator('#day-1 .day__date')).toContainText('3/19');
  await self(); await page.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); await done(page); await tab(page, '對話'); await ask(page, '第二天改去奇美'); await idle(page); await tab(page, '行程'); await expect(cards(page)).toHaveCount(6); await self(); await expect(undo).toBeDisabled();
});
test('第一天還沒寫好就按停止：說得清楚，按「開始排」照剛才選的重來', async ({ page }) => {
  const sent: any[] = []; page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/chat')) sent.push(r.postDataJSON()); }); await page.goto(HOME); await page.route('**/api/chat', async r => { await new Promise(f => setTimeout(f, 1500)); await r.continue().catch(() => {}); });
  await ask(page, '台南三天兩夜，兩個人'); await page.getByRole('button', { name: '開始排' }).click(); await page.getByRole('button', { name: '停止' }).click(); await idle(page); await page.unroute('**/api/chat'); await expect(page.locator('.did')).toHaveCount(0); await page.getByRole('button', { name: '開始排' }).click(); await idle(page);
  await expect(page.locator('.did')).toContainText('排好了，3 天、9 站'); expect(sent.at(-1).trip.brief).toEqual(expect.objectContaining({ days: 3, people: 2 })); expect(sent.at(-1).trip.startDate).toBe(sent[0].trip.startDate);
});
test('等第一天的時候，行程頁先擺出它會長成的樣子；排好就收掉', async ({ page }) => {
  await page.goto(HOME); await plan(page); await tab(page, '行程'); const wait = page.locator('.soon.on'); await expect(wait).toContainText('正在排'); await expect(wait.locator('.bone')).toHaveCount(3); await expect(cards(page)).not.toHaveCount(0); await expect(page.locator('.disclaimer')).toBeAttached();
  await idle(page); await expect(cards(page)).toHaveCount(9); await expect(page.locator('.soon')).toHaveCount(0);
});
test('自己排：圖照現在的順序畫；拿掉一站、換一天，面板和上面那排都不會跳', async ({ browser }) => {
  for (const at of [undefined, WIDE]) {
    const { c, p, errors } = await device(browser, HOME, at); await open(p); if (!at) await tab(p, '行程'); await p.getByRole('button', { name: '自己排' }).nth(1).click(); await p.locator('dialog.sheet').evaluate(e => Promise.all(e.getAnimations().map(a => a.finished)).then(() => 0)); // 等面板停好再量
    const fixed = () => p.locator('dialog.sheet').evaluate(e => [e, e.querySelector('.days')!].map(x => Math.round(x.getBoundingClientRect().top))), was = await fixed(), nums = () => p.locator('.lay .way .no').evaluateAll(a => Object.fromEntries(a.map(e => [(e as SVGElement).style.transform, e.textContent])));
    const first = await nums(); expect(Object.values(first)).toEqual(['1', '2', '3']); await p.locator('.grip').first().press('ArrowDown'); const [a, b, d] = Object.keys(first); expect(await nums()).toEqual({ [a]: '2', [b]: '1', [d]: '3' });
    await p.getByRole('button', { name: '拿掉「花園夜市」' }).click(); await expect(p.locator('.stops .row')).toHaveCount(2); await expect(p.locator('.lay .way .no')).toHaveCount(2); expect(await fixed()).toEqual(was);
    await p.locator('.days').getByRole('button', { name: '第 3 天' }).click(); await expect(p.locator('.stops .row')).toHaveCount(3); expect(await fixed()).toEqual(was); await done(p); await expect(cards(p)).toHaveCount(8); expect(errors).toEqual([]); await c.close();
  }
});
test('站跟站只差幾十公尺、或在同一棟樓：每個號碼都在自己的圓圈正中間，也分得開', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME), day = (...a: [string, number, number][]) => ({ slots: a.map(([name, lat, lng], i) => ({ name, lat, lng, time: `${10 + i}:00–${10 + i}:50` })) });
  await open(p, { title: '走路逛的 2 天', startDate: '2027-05-01', days: [day(['西門紅樓', 25.04205, 121.50672], ['電影主題公園', 25.04442, 121.50462], ['武昌街', 25.04447, 121.50466], ['峨眉街', 25.04331, 121.50758]), day(['一樓', 25.0339, 121.5645], ['二樓', 25.0339, 121.5645], ['三樓', 25.03392, 121.56452])] });
  await tab(p, '行程'); await p.getByRole('button', { name: '自己排' }).first().click();
  for (const [n, many] of [[1, 4], [2, 3]]) {
    await p.locator('.days').getByRole('button', { name: `第 ${n} 天` }).click(); await expect(p.locator('.lay .no')).toHaveCount(many);
    const [no, dot] = await p.locator('.lay').evaluate(e => ['.no', '.pt'].map(s => [...e.querySelectorAll<SVGGraphicsElement>(s)].map(x => { const m = x.getScreenCTM()!, d = /^M(-?[\d.]+) (-?[\d.]+)/.exec(x.getAttribute('d') ?? 'M0 0')!; return [m.a * +d[1] + m.e, m.d * +d[2] + m.f]; })));
    for (const [i, [x, y]] of no.entries()) { expect(Math.hypot(x - dot[i][0], y - dot[i][1]), `第 ${n} 天的 ${i + 1}`).toBeLessThan(1); for (const [a, b] of no.slice(i + 1)) expect(Math.hypot(x - a, y - b)).toBeGreaterThan(22); }
  }
  expect(errors).toEqual([]); await c.close();
});
test('電腦上行程和地圖並排：按哪一站的號碼，地圖就打開哪一站；游標移到哪一站，哪一個圖釘變大', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, WIDE); await open(p); await expect(p.locator(pins)).toHaveCount(9); const [days, box] = [(await p.locator('.trip__days').boundingBox())!, (await p.locator('.map-box').boundingBox())!]; expect(days.x + days.width).toBeLessThanOrEqual(box.x); await expect(p.getByRole('button', { name: '打開地圖' })).toHaveCount(0);
  const no = p.getByRole('button', { name: '在地圖上看「花園夜市」' }); await no.click(); await expect(p.locator('.leaflet-popup')).toContainText('花園夜市'); await expect(p.locator(pins)).toHaveCount(3); await expect(p.locator('.map-days [aria-pressed=true]')).toHaveText(/Day 2/); await expect(no).toBeInViewport();
  // 小視窗整個看得到，沒有被推到地圖外面
  await expect.poll(() => p.locator('#map').evaluate(m => { const a = m.getBoundingClientRect(), b = m.querySelector('.leaflet-popup-content-wrapper')!.getBoundingClientRect(); return b.left >= a.left && b.right <= a.right && b.top >= a.top; })).toBe(true);
  await p.locator('#s2-1').hover(); await expect(p.locator('.route-pin__num.hot')).toHaveText('4'); await p.locator('.top').hover(); await expect(p.locator('.route-pin__num.hot')).toHaveCount(0);
  await p.locator('.leaflet-popup').getByRole('link', { name: '行程說明' }).click(); await expect(p.locator('#s2-3')).toBeFocused();
  // 只用鍵盤也看得了地圖：停在它上面，方向鍵就會動，讀螢幕的軟體也說得出這是什麼
  const chart = p.getByRole('region', { name: '地圖，方向鍵移動、加減號縮放' }), x = async () => (await p.locator(pins).first().boundingBox())!.x, x0 = await x(), m = (await chart.boundingBox())!, edge = () => p.screenshot({ clip: { x: m.x + m.width / 2 - 20, y: m.y, width: 40, height: 6 } }), plain = await edge(); await p.locator('.map-days button').last().focus(); await p.keyboard.press('Tab'); await expect(chart).toBeFocused(); expect((await edge()).equals(plain), '看得出游標停在地圖上').toBe(false); await p.keyboard.press('ArrowRight'); await expect.poll(async () => Math.round((await x()) - x0)).toBe(-80); expect(errors).toEqual([]); await c.close();
});
test('手機讀到哪一天，地圖就打開哪一天；按「行程說明」回到那一站', async ({ page }) => {
  const errors = await quiet(page); await page.goto(HOME); await open(page); await tab(page, '行程'); const far = page.getByRole('button', { name: '打開地圖' }), sheet = map(page), day = (name: string) => sheet.getByRole('button', { name, exact: true });
  await page.locator('.ov__day a').nth(2).click(); await far.click(); await expect(day('第 3 天')).toHaveAttribute('aria-pressed', 'true'); await expect(sheet.locator(pins)).toHaveCount(3); await day('全部').click(); await expect(sheet.locator(pins)).toHaveCount(9);
  const high = await sheet.evaluate(e => e.getBoundingClientRect().height / innerHeight); expect(high).toBeGreaterThan(0.85); await page.keyboard.press('Escape'); await expect(sheet).toHaveCount(0); await expect(far).toBeFocused(); await expect(page.locator('#day-3')).toBeInViewport();
  await page.getByRole('button', { name: '在地圖上看「花園夜市」' }).click(); await expect(day('第 2 天')).toHaveAttribute('aria-pressed', 'true'); await expect(sheet.locator('.leaflet-popup')).toContainText('花園夜市'); await expect(sheet.locator('.leaflet-control-zoom')).toBeHidden(); // 不要蓋住站名
  expect(await sheet.locator('.leaflet-popup-content').evaluate(e => { const x = e.getBoundingClientRect().left, a = [...e.querySelectorAll('a')].map(n => n.getBoundingClientRect()); return a.filter((r, i) => !i || r.top > a[i - 1].top + 9).map(r => Math.round(r.left - x)); }), '每一行都從最左邊開始').toEqual([0, 0]); await sheet.getByRole('link', { name: '行程說明' }).click(); await expect(sheet).toHaveCount(0); await expect(page.locator('#s2-3')).toBeInViewport(); await expect(page.locator('#s2-3')).toBeFocused();
  // 安平古堡和安平樹屋幾乎疊在一起：打開哪一站，它的號碼就在最上面。關掉小視窗，地圖還在
  const top = () => sheet.locator(pins).evaluateAll(a => (a as HTMLElement[]).sort((x, y) => +y.style.zIndex - +x.style.zIndex)[0].textContent); await page.getByRole('button', { name: '在地圖上看「安平樹屋・德記洋行」' }).click(); await expect(sheet.locator('.leaflet-popup')).toContainText('安平樹屋'); expect(await top()).toBe('5');
  await sheet.getByRole('button', { name: '關閉' }).click(); await expect(sheet.locator('.leaflet-popup')).toHaveCount(0); expect(await top()).toBe('4'); await expect(sheet.locator('.route-pin:focus')).toHaveText('5'); await expect(sheet.getByRole('button', { name: '放大' })).toBeVisible(); await page.keyboard.press('Escape'); await expect(sheet).toHaveCount(0);
  // 頁面上那張看得到的時候，不用再放一顆；讀預算用不到，也不要蓋住金額
  for (const name of ['地圖', '預算']) { await page.getByRole('navigation', { name: '跳到' }).getByRole('button', { name, exact: true }).click(); await expect(far).toHaveCount(0); await page.getByRole('navigation', { name: '跳到' }).getByRole('button', { name: 'Day 2' }).click(); await expect(far).toBeVisible(); } expect(errors).toEqual([]);
});
test('同一天去兩次的地方：按第幾站的號碼，地圖打開的就是第幾站；開著的時候行程改了，游標還在地圖上', async ({ browser }) => {
  const twice = structuredClone(trip); twice.days[0].slots[2] = { ...twice.days[0].slots[0], time: '19:00–20:00', period: 'evening' }; const { c, p, errors } = await device(browser, HOME); await open(p, twice); await tab(p, '行程'); const pop = map(p).locator('.leaflet-popup'), no = number(p, '赤崁樓'); await expect(no).toHaveCount(2);
  for (const [i, n] of [[1, 3], [0, 1]]) { await no.nth(i).click(); await expect(pop).toContainText(`${n}. 赤崁樓`); await expect(pop.getByRole('link', { name: '行程說明' })).toHaveAttribute('href', `#s1-${n}`); await p.keyboard.press('Escape'); await expect(map(p)).toHaveCount(0); }
  const q = await c.newPage(); await q.goto(p.url()); await tab(q, '行程'); await number(p, '花園夜市').click(); await map(p).locator(pins).first().focus(); const at = () => p.evaluate(() => { const r = document.activeElement?.shadowRoot?.activeElement; return r?.closest('#map') ? 'map' : r?.className ?? document.activeElement?.tagName; }); expect(await at()).toBe('map');
  await q.getByRole('button', { name: '自己排' }).nth(1).click(); await q.getByRole('button', { name: '拿掉「安平古堡」' }).click(); await expect(map(p).locator(pins)).toHaveText(['4', '5']); await expect.poll(at).toBe('map'); expect(errors).toEqual([]); await c.close();
});
test('旅途中底下寫著接下來去哪、還有多久：按下去捲到那一站，導航直接打開，地圖打開的就是那一站；時間過了自己換，走完換成明天第一站', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, undefined, DAY2 + '17:20:00+08:00'); await open(p); await tab(p, '行程'); const bar = p.getByRole('region', { name: '接下來' }), go = bar.getByRole('button').first(); await expect(go).toHaveText('接下來・還有 40 分鐘18:00花園夜市');
  await go.click(); await expect(p.locator('#s2-3')).toBeInViewport(); await expect(p.locator('#s2-3')).toHaveClass(/flash/); await expect(bar.getByRole('link', { name: '導航' })).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/.+23\.0/);
  // 地圖就在這一條裡，不再另外浮一顆蓋住正在讀的字
  await expect(p.getByRole('button', { name: '打開地圖' })).toHaveCount(1); const look = bar.getByRole('button', { name: '打開地圖' }); await look.click(); await expect(map(p).getByRole('button', { name: '第 2 天', exact: true })).toHaveAttribute('aria-pressed', 'true'); await expect(map(p).locator('.leaflet-popup')).toContainText('花園夜市'); await p.keyboard.press('Escape'); await expect(map(p)).toHaveCount(0); await expect(look).toBeFocused();
  await later(p, '10:30'); await expect(go).toHaveText('現在在安平古堡，到 11:1511:25安平樹屋・德記洋行'); await later(p, '19:00'); await expect(go).toHaveText('現在在花園夜市，到 20:30明天 10:00臺南國家美術館（原南美館 2 館）'); await later(p, '21:30'); await expect(go).toHaveText('明天第一站10:00臺南國家美術館（原南美館 2 館）');
  expect(errors).toEqual([]); await c.close(); const b = await device(browser, HOME, undefined, '2027-03-20T10:00:00+08:00'); await open(b.p); await tab(b.p, '行程'); await expect(cards(b.p)).toHaveCount(9); await expect(b.p.locator('.going')).toHaveCount(0); await b.c.close(); // 回來了就不用再講
});
test('過了半夜還在外面：底下那一條、頁首那張卡片講的都還是昨晚，走完才換成今天', async ({ browser }) => {
  const late = structuredClone(trip); Object.assign(late.days[1].slots.at(-1)!, { time: '23:00–01:30' }); late.days[1].slots.push({ name: '夜車', time: '01:50' }); const { c, p, errors } = await device(browser, HOME, undefined, '2027-03-14T00:10:00+08:00'); await open(p, late); await tab(p, '行程');
  const go = p.locator('.going .t'), card = p.locator('[data-now]'), today = p.locator('.jump button', { hasText: '今天' }); await expect(go).toHaveText('現在在花園夜市，到 01:3001:50夜車'); await expect(card).toHaveText('旅途第 2 天現在：23:00 花園夜市接下來：01:50 夜車'); await expect(today).toHaveText('Day 2今天');
  await p.clock.setFixedTime(new Date('2027-03-14T03:00:00+08:00')); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await expect(go).toHaveText('接下來・還有 7 小時10:00臺南國家美術館（原南美館 2 館）'); await expect(card).toHaveText('旅途第 3 天接下來：10:00 臺南國家美術館（原南美館 2 館）'); await expect(today).toHaveText('Day 3今天'); expect(errors).toEqual([]); await c.close();
});
test('開著過了一夜：上面那排的「今天」自己換；住到七點、五點半去看日出，底下、頁首、首頁講的是同一件事', async ({ browser }) => {
  const t = structuredClone(trip); Object.assign(t.days[1].slots.at(-1)!, { name: '民宿', time: '22:00–07:00' }); t.days[2].slots.unshift({ ...t.days[2].slots[0], name: '看日出', time: '05:30–06:30', period: 'morning' }); const { c, p, errors } = await device(browser, HOME, undefined, DAY2 + '23:00:00+08:00'); await open(p, t); await tab(p, '行程');
  const go = p.locator('.going .t'), card = p.locator('[data-now]'), today = p.locator('.jump button', { hasText: '今天' }), at = async (time: string) => { await p.clock.setFixedTime(new Date(`2027-03-14T${time}:00+08:00`)); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); };
  await expect(today).toHaveText('Day 2今天'); await at('00:30'); await expect(go).toHaveText('現在在民宿，到 07:0005:30看日出'); await expect(today).toHaveText('Day 2今天'); await at('05:45'); await expect(go).toContainText('現在在看日出，到 06:30'); await expect(card).toContainText('旅途第 3 天'); await expect(card).toContainText('看日出'); await expect(today).toHaveText('Day 3今天'); await at('06:45'); await expect(go).toContainText('接下來'); await expect(today).toHaveText('Day 3今天');
  await fresh(p); const top = p.locator('#list .open').first(); await at('00:30'); await expect(top).toContainText('旅途第 2 天'); await expect(top.locator('.way .pt')).toHaveCount(3); await at('05:45'); await expect(top).toContainText('旅途第 3 天'); await expect(top.locator('.way .pt')).toHaveCount(4); expect(errors).toEqual([]); await c.close();
});
test('手機轉橫、視窗拉寬：欄數變了，正在讀的那一站還在原來的地方；頁首的還在頁首，最底下的還在最底下；藏著的時候變的，切回來地圖也擺得好好的', async ({ browser }) => {
  for (const [a, b] of [[[390, 844], [844, 390]], [[1180, 820], [820, 1180]], [[1200, 800], [1280, 800]]] as const) {
    const { c, p, errors } = await device(browser, HOME, { width: a[0], height: a[1] }); await open(p); if (a[0] < 1000) await tab(p, '行程');
    for (const [x, y] of [[a, b], [b, a]]) { for (const s of ['#s1-2', '#s3-2']) { await size(p, x); await from(p, s, 100); await frames(p); await size(p, y); expect(Math.abs((await from(p, s)) - 100), `${x} 變成 ${y}，${s}`).toBeLessThan(24); } await size(p, x); await p.locator('#p-trip .scroll-y').evaluate(e => e.scrollTo(0, 0)); await frames(p); await size(p, y); expect(await p.locator('#p-trip .scroll-y').evaluate(e => e.scrollTop)).toBe(0); await size(p, x); await p.locator('#p-trip .scroll-y').evaluate(e => e.scrollTo(0, e.scrollHeight)); await frames(p); await size(p, y); expect(await p.locator('#p-trip .scroll-y').evaluate(e => e.scrollHeight - e.scrollTop - e.clientHeight), `${x} 變成 ${y}，讀到最底下的`).toBeLessThan(2); }
    // 分成兩欄，左右各有一塊：讀的是預算，轉過去再轉回來還是預算，不是旁邊的住宿
    for (const x of ['#budget', '#todo', '#tips']) for (const [at, more] of a[0] < 1000 ? [[40, 0], [40, 20], [100, 0]] : [[40, 0]]) { await size(p, a); const y = await from(p, x, at); await frames(p); await size(p, b); await p.locator('#p-trip .scroll-y').evaluate((e, y) => e.scrollBy(0, y), more); await frames(p); await size(p, a); expect(Math.abs((await from(p, x)) - y + more), `${a} 轉過去，往下 ${more}，再轉回來，${x}`).toBeLessThan(24); }
    if (a[0] < 1000) { await from(p, '#budget', 40); await frames(p); await size(p, b); await p.locator('#p-trip .scroll-y').evaluate(e => e.scrollBy(0, 150)); await frames(p); await size(p, a); expect(await p.locator('#budget').evaluate(n => { const r = n.getBoundingClientRect(), y = n.closest('.body')!.parentElement!.parentNode!, top = (y as ShadowRoot).host.parentElement!.getBoundingClientRect().top + 72; return r.top < top && r.bottom > top; }), '在右邊那欄往下讀了一段，轉回來還在那一塊').toBe(true); }
    // 藏著的時候視窗變小，切回來每一根圖釘都還在框裡
    const all = async (n: number) => { await expect(p.locator('.is-live')).toHaveCount(1); await expect(p.locator(pins)).toHaveCount(n); await expect.poll(() => inside(p.locator('#p-trip'), pins)).toBe(n); }, chat = p.getByRole('tab', { name: '記帳' }), back = p.getByRole('tab', { name: '行程' });
    if (a[0] < 1000) { await size(p, a); await p.locator('.jump').getByRole('button', { name: '地圖', exact: true }).click(); await all(9); await chat.click(); await size(p, [320, 568]); await back.click(); await all(9); }
    else if (a[0] === 1200) { await size(p, [1600, 1000]); await all(9); await size(p, [1300, 700]); await all(9); await chat.click(); await size(p, [1280, 600]); await back.click(); await all(9); }
    expect(errors).toEqual([]); await c.close();
  }
});
test('對話往回讀到一半，手機轉橫，還是在讀的那一則；在最底下的還在最底下。iPhone 不會自己守住，要由畫面來守', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, { width: 390, height: 844 }); await p.addStyleTag({ content: '*{overflow-anchor:none!important}' }); await plan(p); await idle(p); for (let i = 1; i < 6; i++) { await ask(p, `第二天鬆一點，下午不要排太滿，晚上想早點回去休息，記得留時間買伴手禮和喝咖啡，第 ${i} 次說`); await idle(p); }
  const box = p.locator('.chat .scroll-y'), far = () => box.evaluate(b => Math.round(b.scrollHeight - b.scrollTop - b.clientHeight)), one = p.locator('.log>li').nth(6), at = () => one.evaluate(n => Math.round(n.getBoundingClientRect().top - n.closest('.scroll-y')!.getBoundingClientRect().top)); expect(await far()).toBeLessThan(2); await size(p, [844, 390]); expect(await far()).toBeLessThan(2); await size(p, [390, 844]); expect(await far()).toBeLessThan(2);
  await one.evaluate(n => { const b = n.closest('.scroll-y')!; b.scrollTop += n.getBoundingClientRect().top - b.getBoundingClientRect().top - 40; }); await frames(p); expect(await at()).toBe(40); await size(p, [844, 390]); expect(Math.abs((await at()) - 40)).toBeLessThan(4); await size(p, [390, 844]); expect(Math.abs((await at()) - 40)).toBeLessThan(4); expect(errors).toEqual([]); await c.close();
});
test('地圖開著，旁邊的分頁改了行程：圖釘跟著變，改了名字的還開著，「行程說明」還是到同一站；那一站拿掉了就收掉小視窗，整天拿掉就看全部', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME); await open(p); await tab(p, '行程'); const q = await c.newPage(); await q.goto(p.url()); await tab(q, '行程'); const sheet = map(p), pop = sheet.locator('.leaflet-popup'), cut = (name: string) => q.getByRole('button', { name: `拿掉「${name}」` }).click();
  await number(p, '安平樹屋・德記洋行').click(); await expect(pop).toContainText('5. 安平樹屋'); await q.getByRole('button', { name: '自己排' }).nth(1).click(); await cut('安平古堡'); await expect(sheet.locator(pins)).toHaveText(['4', '5']); await expect(pop).toContainText('4. 安平樹屋');
  await q.locator('.stops .what').filter({ hasText: '安平樹屋' }).click(); await q.getByLabel('名稱').fill('樹屋和德記洋行'); await q.getByLabel('名稱').press('Enter'); await expect(pop).toContainText('4. 樹屋和德記洋行'); await pop.getByRole('link', { name: '行程說明' }).click(); await expect(sheet).toHaveCount(0); await expect(p.locator('#s2-1')).toBeFocused(); await expect(p.locator('#s2-1')).toContainText('樹屋和德記洋行');
  await number(p, '樹屋和德記洋行').click(); await expect(pop).toHaveCount(1); await cut('樹屋和德記洋行'); await expect(sheet.locator(pins)).toHaveText(['4']); await expect(pop).toHaveCount(0); await cut('花園夜市'); await expect(sheet.locator('.days button')).toHaveText(['全部', '第 1 天', '第 3 天']); await expect(sheet.locator('.days [aria-pressed=true]')).toHaveText('全部'); await expect(sheet.locator(pins)).toHaveCount(6); expect(errors).toEqual([]); await c.close();
});
test('圖磚載不到：圈出要看的那一站，看不見的地圖按不到也走不到，連上了自己換成真的；旁邊那張還沒載好，按號碼就另外打開一張', async ({ browser }) => {
  const { c, p } = await device(browser, HOME); let off = true; await p.route(TILES, r => (off ? r.abort() : r.fallback())); await open(p); await tab(p, '行程'); await number(p, '安平古堡').click(); const sheet = map(p); await expect(sheet.getByText('地圖載不到，先看路線')).toBeVisible(); await expect(sheet.locator('.way .no')).toHaveText(['4', '5', '6']); await expect(sheet.locator('.way .halo')).toHaveCount(1); await expect(sheet.locator(pins)).toHaveCount(0);
  off = false; await p.evaluate(() => dispatchEvent(new Event('online'))); await expect(sheet.locator('.chart[data-live]')).toHaveCount(1); await expect(sheet.locator('.leaflet-popup')).toContainText('安平古堡'); await expect(sheet.locator('.hint')).toHaveText(''); await c.close();
  const b = await device(browser, HOME, WIDE); await b.p.route(TILES, () => {}); await open(b.p); await number(b.p, '花園夜市').click(); await expect(map(b.p).locator('.way .halo')).toHaveCount(1); await map(b.p).locator('.days').getByRole('button', { name: '第 2 天' }).focus(); await b.p.keyboard.press('Tab'); await b.p.keyboard.press('Tab'); expect(await b.p.evaluate(() => !document.activeElement?.shadowRoot)).toBe(true); await expect(map(b.p).getByText('地圖還在載，先看路線')).toBeVisible(); await b.c.close();
});
test('地圖上的小視窗：按「全部」、手機轉橫，都還整個看得到；打開它的那顆不見了，關掉就停在正在讀的那一天；滑出去的時候地圖還在', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, { width: 390, height: 844 }), sheet = map(p), whole = () => inside(sheet, '.leaflet-popup-content-wrapper'); await open(p); await tab(p, '行程'); await number(p, '安平樹屋・德記洋行').click(); await expect.poll(whole).toBe(1); await sheet.getByRole('button', { name: '全部' }).click(); await expect(sheet.locator(pins)).toHaveCount(9); await expect.poll(whole).toBe(1);
  await size(p, [844, 390]); await expect.poll(whole).toBe(1); await size(p, [390, 844]); await expect.poll(whole).toBe(1); await p.emulateMedia({ reducedMotion: 'no-preference' }); expect(await sheet.getByRole('button', { name: '完成' }).evaluate((b: HTMLElement) => { b.click(); return new Promise(ok => requestAnimationFrame(() => ok([...document.querySelectorAll('.ghost .chart>div')].map(x => x.shadowRoot?.querySelectorAll('.leaflet-marker-icon').length ?? 0)))); })).toContain(9); await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.locator('.jump').getByRole('button', { name: 'Day 2' }).click(); await p.getByRole('button', { name: '打開地圖' }).click(); await expect(sheet).toBeVisible(); await size(p, [844, 390]); await p.keyboard.press('Escape'); await expect(sheet).toHaveCount(0); await expect(p.locator('.jump [aria-current]')).toBeFocused(); expect(errors).toEqual([]); await c.close();
});
test('手機往下滑，手指落在頁面的地圖上也滑得過去；點一下打開大的，看的是同一天；點在圖釘旁邊就是那一站。橫著拿也一樣，平板旁邊那張照樣拖得動', async ({ browser }) => {
  for (const [at, side] of [[[390, 844], false], [[844, 390], false], [[820, 1180], true]] as const) {
    const { c, p, errors } = await device(browser, HOME, { width: at[0], height: at[1] }); await open(p); await tab(p, '行程'); const page = p.locator('#p-trip'), chart = page.locator('#map'), box = page.locator('.scroll-y'), pin = page.locator(pins).first(), sheet = map(p), full = page.getByRole('button', { name: '打開大張地圖' });
    await p.locator('.jump').getByRole('button', { name: '地圖', exact: true }).click(); await expect(page.locator('.is-live')).toHaveCount(1); await page.locator('.map-days button').nth(3).click(); await expect(page.locator(pins)).toHaveCount(3);
    /** 整頁捲了多少、圖釘在地圖裡動了多少 */
    const drag = async () => { const now = async () => [await box.evaluate(b => b.scrollTop), (await pin.boundingBox())!.y - (await chart.boundingBox())!.y], a = await now(), m = (await chart.boundingBox())!; await swipe(p, m.x + 24, m.y + 160, 0, -100); const b = await now(); return [Math.round(b[0] - a[0]), Math.round(b[1] - a[1])]; };
    const [moved, slid] = await drag(); if (side) { expect(moved).toBe(0); expect(slid).toBe(-100); await expect(full).toBeHidden(); await expect(page.getByRole('button', { name: '放大' })).toBeVisible(); await c.close(); continue; }
    expect(moved).toBeGreaterThan(50); expect(slid).toBe(0); await expect(page.getByRole('button', { name: '放大' })).toBeHidden(); await from(p, '#map', 60); await frames(p); const was = await box.evaluate(b => b.scrollTop), m = (await chart.boundingBox())!, two = page.locator(pins).filter({ hasText: '9' });
    // 圖釘旁邊也算，差一根手指寬的一半；小視窗開著的時候點地圖是收掉它，不會順便打開大的
    const b = (await two.boundingBox())!, blank = () => p.touchscreen.tap(m.x + 24, m.y + m.height - 40); await p.touchscreen.tap(b.x + 15 - 25, b.y + 15); await expect(page.locator('.leaflet-popup')).toContainText('藍晒圖'); await expect(full).toBeHidden(); await blank(); await expect(page.locator('.leaflet-popup')).toHaveCount(0); await expect(sheet).toHaveCount(0);
    for (const press of [blank, () => full.click()]) { await press(); await expect(sheet.locator('.days [aria-pressed=true]')).toHaveText('第 3 天'); await expect(sheet.locator('.chart[data-live]')).toHaveCount(1); await sheet.getByRole('button', { name: '完成' }).click(); await expect(sheet).toHaveCount(0); expect(await box.evaluate(b => b.scrollTop)).toBe(was); }
    // 大的那張單指就是拖地圖，不會把面板拉掉
    await blank(); await expect(sheet.locator('.chart[data-live]')).toHaveCount(1); await sheet.evaluate(e => Promise.all(e.getAnimations().map(x => x.finished))); const big = sheet.locator('#map'), k = sheet.locator(pins).first(), y = async () => (await k.boundingBox())!.y - (await big.boundingBox())!.y, y0 = await y(), n = (await big.boundingBox())!; await swipe(p, n.x + n.width / 2, n.y + n.height / 2, 0, 60); expect(Math.round((await y()) - y0)).toBe(60); await expect(sheet).toBeVisible();
    // 橫著拿很矮：挑哪一天的那排跟「完成」同一列，地圖佔掉面板的七成
    if (at[1] < 480) { const [row, done, day] = await Promise.all([sheet.locator('.days'), sheet.getByRole('button', { name: '完成' }), sheet.locator('.days button').last()].map(async l => (await l.boundingBox())!)); expect(Math.abs(row.y + row.height / 2 - done.y - done.height / 2)).toBeLessThan(2); expect(row.x + row.width).toBeLessThanOrEqual(done.x); expect(day.x + day.width).toBeLessThan(done.x); expect(n.height / (await sheet.boundingBox())!.height).toBeGreaterThan(0.7); }
    expect(errors).toEqual([]); await c.close();
  }
});
test('整天都不知道位置：旁邊那張看全部，不是一張空的。明天第一站不知道位置，「地圖」打開的還是明天', async ({ browser }) => {
  const none = structuredClone(trip), first = structuredClone(trip); for (const s of none.days[2].slots) { delete s.lat; delete s.lng; } delete first.days[2].slots[0].lat; delete first.days[2].slots[0].lng;
  const { c, p } = await device(browser, HOME, WIDE); await open(p, none); await expect(p.locator('.is-live')).toHaveCount(1); await p.locator('.jump').getByRole('button', { name: 'Day 2' }).click(); await expect(p.locator('.map-days [aria-pressed=true]')).toHaveText('Day 2'); await p.locator('.jump').getByRole('button', { name: 'Day 3' }).click(); await expect(p.locator('.map-days [aria-pressed=true]')).toHaveText('全部'); await expect(p.locator(pins)).toHaveCount(6); await c.close();
  const b = await device(browser, HOME, undefined, DAY2 + '21:30:00+08:00'); await open(b.p, first); await tab(b.p, '行程'); await b.p.locator('.going').getByRole('button', { name: '打開地圖' }).click(); await expect(map(b.p).locator('.days [aria-pressed=true]')).toHaveText('第 3 天'); await b.c.close();
});
test('系統字調到最大、站名又很長：「接下來」那一條切在兩行，留得下行程，按鈕也按得到；提示浮在它上面', async ({ browser }) => {
  const long = structuredClone(trip); long.days[1].slots[0].name = '安平古堡（熱蘭遮城）與旁邊的舊聚落、延平街、天后宮一起慢慢走完'; long.days[1].slots[1].name = '安平樹屋與德記洋行與朱玖瑩故居與英商德記洋行與台灣開拓史料蠟像館一次看完';
  const { c, p, errors } = await device(browser, HOME, { width: 320, height: 568 }, DAY2 + '10:30:00+08:00'); await open(p, long); await tab(p, '行程'); const box = (s: string) => p.locator(s).evaluate(e => e.getBoundingClientRect().toJSON() as DOMRect); expect((await box('.going')).height).toBeLessThan(84);
  await p.addStyleTag({ content: 'html{font-size:28px!important}' }); await frames(p); const bar = await box('.going'), read = await box('#p-trip .scroll-y'), tip = await box('.toast'); expect(bar.height).toBeLessThan(180); expect((await box('.going .t')).width, '寫得下八個字').toBeGreaterThan(28 * 8); expect(read.height).toBeGreaterThan(240); expect(tip.bottom).toBeLessThanOrEqual(bar.top); await expect(p.locator('.going small')).toHaveText(/，到 11:15$/);
  for (const name of ['打開地圖', '導航']) { const b = p.locator('.going').getByRole(name === '導航' ? 'link' : 'button', { name }); await expect(b).toBeInViewport({ ratio: 1 }); await b.click({ trial: true }); } expect(errors).toEqual([]); await c.close();
});
test('用鍵盤走一遍行程頁：停在哪裡都看得到，不會被「地圖」、別的圖釘蓋住，框也是完整的；上面那排只露一半的會整個捲出來', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, { width: 320, height: 568 }); await open(p); await tab(p, '行程'); const go = (name: string) => p.locator('.jump').getByRole('button', { name, exact: true }).click();
  await go('地圖'); await expect(p.locator(pins)).toHaveCount(9); await go('總覽'); await expect(p.getByRole('button', { name: '打開地圖' })).toBeVisible(); await expect(p.locator('.toast')).toHaveCount(0, { timeout: 12_000 }); await p.locator('.jump button').first().focus(); const hid: string[] = [], cut: string[] = [], seen = new Map<string, number>(); let steps = 0;
  /** 框的四邊各挑五個點，看那裡是不是框的顏色。右邊會淡出去的那幾排不算右邊 */
  const sides = async (b: { x: number; y: number; w: number; h: number }, off: number, ink: string) => { const at = { x: Math.max(0, Math.floor(b.x) - 8), y: Math.max(0, Math.floor(b.y) - 8) }, shot = await p.screenshot({ clip: { ...at, width: Math.min(320, b.x + b.w + 8) - at.x, height: Math.min(568, b.y + b.h + 8) - at.y } });
    return p.evaluate(async ([png, b, at, off, ink]) => {
      const pic = await createImageBitmap(new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))])), g = new OffscreenCanvas(pic.width, pic.height).getContext('2d')!; g.drawImage(pic, 0, 0); const [r, gr, bl] = ink.match(/\d+/g)!.map(Number), d = off + 1;
      const is = (x: number, y: number) => [-1, 0, 1].some(k => [-1, 0, 1].some(l => { const [R, G, B, A] = g.getImageData(Math.round(x - at.x) + k, Math.round(y - at.y) + l, 1, 1).data; return A > 0 && Math.abs(R - r) + Math.abs(G - gr) + Math.abs(B - bl) < 90; })), five = [0.3, 0.4, 0.5, 0.6, 0.7];
      const has = (f: (t: number) => [number, number]) => five.filter(t => is(...f(t))).length >= 4; return [has(t => [b.x + b.w * t, b.y - d]) || '上', has(t => [b.x + b.w * t, b.y + b.h + d]) || '下', has(t => [b.x - d, b.y + b.h * t]) || '左', has(t => [b.x + b.w + d, b.y + b.h * t]) || '右'].filter(x => x !== true).join('');
    }, [shot.toString('base64'), b, at, off, ink] as const); };
  for (; steps < 220; steps++) {
    const now = await p.evaluate(() => {
      const deep = (r: Document | ShadowRoot, f: (r: Document | ShadowRoot) => Element | null): Element | null => { const e = f(r), s = e?.shadowRoot; return (s && deep(s, f)) || e; }, at = deep(document, r => r.activeElement)!, e = at.matches('.tick input') ? at.nextElementSibling! /* 打勾的框畫在字那一整列 */ : at, b = e.getBoundingClientRect(); if (e === document.body) return null; // 走完了
      const s = getComputedStyle(e), row = e.closest('.jump,.map-days'); return { name: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 20), kind: `${e.tagName}.${e.getAttribute('class')}`, b: { x: b.x, y: b.y, w: b.width, h: b.height }, off: parseFloat(s.outlineOffset), ink: s.outlineStyle === 'solid' && s.outlineWidth === '2px' ? s.outlineColor : '', fade: !!row, seen: [0.15, 0.5, 0.85].every(x => { const t = deep(document, r => r.elementFromPoint(b.left + b.width * x, b.top + b.height / 2)); return !!t && (e.contains(t) || t.contains(e) || t === at); }) };
    }); if (!now) break; if (!now.seen) hid.push(`${now.name}@${Math.round(now.b.y)}`);
    const times = seen.get(now.kind) ?? 0; if (now.ink && times < 2) { seen.set(now.kind, times + 1); const miss = (await sides(now.b, now.off, now.ink)).replace(now.fade ? /[左右]/g : '', ''); if (miss) cut.push(`${now.name} 少了${miss}邊`); }
    await p.keyboard.press('Tab');
  }
  expect(hid).toEqual([]); expect(cut).toEqual([]); expect(seen.size).toBeGreaterThan(15); expect(steps).toBeGreaterThan(100); expect(errors).toEqual([]); await c.close();
});
test('清單多一列、少一列，其他的滑過去，不是用跳的；開了減少動態就直接換好', async ({ browser }) => {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    const c = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, reducedMotion }), p = await c.newPage(), errors = await quiet(p), moves = reducedMotion === 'no-preference'; await p.goto(HOME); for (const title of ['第一份', '第二份', '第三份']) { await open(p, { ...trip, title }); await fresh(p); }
    /** 按下去，看下一格有幾列正在滑 */
    const press = (sel: string) => p.evaluate(sel => { document.querySelector<HTMLElement>(sel)!.click(); return new Promise<number>(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(document.getAnimations().filter(a => a.id === 'flow').length)))); }, sel), rest = () => expect.poll(() => p.evaluate(() => document.getAnimations().filter(a => a.id === 'flow').length + document.querySelectorAll('[data-flow]').length)).toBe(0);
    await p.getByRole('button', { name: '編輯' }).click(); await rest(); await expect(p.locator('#list .minus')).toHaveCount(3); expect((await press('#list .minus')) > 0, '刪掉第一份').toBe(moves); await expect(p.locator('#list .minus')).toHaveCount(2); await rest();
    expect((await press('.toast button')) > 0, '復原').toBe(moves); await expect(p.locator('#list .minus')).toHaveCount(3); await rest(); await p.getByRole('button', { name: '完成' }).click(); await p.locator('#list .open').first().click(); await tab(p, '行程'); await p.getByRole('button', { name: '自己排' }).first().click(); await expect.poll(() => p.evaluate(() => document.querySelector('dialog.sheet')?.getAnimations().length)).toBe(0); // 等面板滑完
    expect((await press('.stops .card>.icon')) > 0, '拿掉第一站').toBe(moves); await expect(p.locator('.stops .row')).toHaveCount(2); await rest(); expect(errors).toEqual([]); await c.close();
  }
});

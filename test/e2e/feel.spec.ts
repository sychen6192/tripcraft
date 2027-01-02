// 震動：該震的地方震對，不該震的不震。Android 看 navigator.vibrate 收到什麼；iPhone 看手指那一下有沒有算到系統的開關上，真的 iPhone 只有這樣才會震。先 npm run build。
import { expect, test, type Locator, type Page } from '@playwright/test';
import { CSP, tripPage } from '../../server/page.ts';
import { SHAKE } from '../../shared/look.ts';
import { ask, done, fresh, HOME, idle, plan, quiet, swipe, tab, trip } from './helpers.ts';

test.use({ contextOptions: { reducedMotion: 'no-preference' } }); // 減少動態的人不震
const WHAT = Object.fromEntries(Object.entries(SHAKE).map(([k, v]) => [JSON.stringify(v), k])), OKINAWA = 'skill/samples/okinawa-4d3n.trip.json';
const android = (p: Page) => p.addInitScript(() => { const a: unknown[] = ((window as any).buzz = []); Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value: (x: unknown) => { a.push(x); return true; } }); });
/** 看得懂 switch、叫不動 vibrate。記下每一次點到開關的是不是真的手指。面板收掉的同時點到的，已經不在頁面上，視窗聽不到，所以盯著那一格本身 */
const apple = (p: Page) => p.addInitScript(() => {
  const a: unknown[] = ((window as any).buzz = []), had = new WeakSet<Event>(), make = document.createElement.bind(document), hear = (e: Event) => { const n = e.composedPath()[0] as Element; if (!n.matches?.('input[switch]') || had.has(e)) return; had.add(e); a.push(e.isTrusted ? 'finger' : 'fake'); };
  delete (Navigator.prototype as any).vibrate; (HTMLInputElement.prototype as any).switch = false; window.addEventListener('click', hear, true); document.createElement = ((t: string, o?: ElementCreationOptions) => { const n = make(t, o); if (t === 'input') n.addEventListener('click', hear); return n; }) as typeof document.createElement;
});
/** 上次問完到現在震了什麼 */
const felt = async (p: Page) => ((await p.evaluate(() => (window as any).buzz.splice(0))) as unknown[]).map(x => WHAT[JSON.stringify(x)] ?? x);
const still = (p: Page) => p.locator('.sheet').last().evaluate(e => Promise.all(e.getAnimations().map(a => a.finished))), save = async (p: Page) => { await still(p); await done(p); };
/** 手沒有程式那麼快：上一下還沒震完就按的，會被讓過去 */
const press = async (x: Locator) => { await x.click(); await x.page().waitForTimeout(200); };
const spend = async (p: Page, n: string, v: string) => { await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill(v); await p.getByLabel('項目').fill(n); await save(p); await expect(p.locator('.sheet')).toHaveCount(0); };

test('Android：AI 排完、存好、沒填好、勾起來、抓住，震得不一樣；回答問題、按停止、換分頁、展開都不震；可以關掉', async ({ page: p }) => {
  await android(p); const errors = await quiet(p); await p.goto(HOME); await plan(p); await idle(p); expect(await felt(p)).toEqual(['done']);
  await ask(p, '會做什麼'); await idle(p); await tab(p, '行程'); await tab(p, '記帳'); expect(await felt(p)).toEqual([]);
  // 什麼都沒改又按一次，也要知道還是沒填好，游標回到那一格
  const amount = p.getByLabel('金額'); await p.getByRole('button', { name: '記一筆' }).click(); await save(p); await expect(amount).toBeFocused(); expect(await felt(p)).toEqual(['no']); await done(p); await expect.poll(() => felt(p)).toEqual(['no']); await expect(amount).toBeFocused();
  await amount.fill('120'); await done(p); await expect(p.locator('.toast')).toContainText('記好了'); expect(await felt(p)).toEqual(['done']);
  // 滑過會刪的那條線：抓住了；滑回來：放開了
  await spend(p, '冰', '90'); await felt(p); const row = p.locator('.day-c li'), b = (await row.first().boundingBox())!, cdp = await p.context().newCDPSession(p), touch = (type: string, x = 0) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: x ? [{ x, y: b.y + b.height / 2 }] : [] }), x = b.x + b.width - 30;
  await touch('touchStart', x); for (const d of [40, 120, 260, 300, 270, 120, 60, 200, 280]) { await touch('touchMove', x - d); await p.waitForTimeout(70); } await touch('touchEnd'); await expect(row).toHaveCount(1); expect(await felt(p)).toEqual(['hold', 'tick', 'hold']);
  await tab(p, '行程'); const list = p.locator('#todo .tick'), n = await list.count(); expect(n).toBeGreaterThan(1); for (let i = 0; i < n; i++) await press(list.nth(i)); expect(await felt(p)).toEqual([...Array(n - 1).fill('tick'), 'done']);
  const here = p.locator('#day-2 .done-btn'); await expect(here).toHaveCount(3); for (const i of [0, 1, 2, 0]) await press(here.nth(i)); expect(await felt(p)).toEqual(['tick', 'tick', 'done', 'tick']);
  // 拖著一站走：抓住、過一站、再過一站、放下
  await p.getByRole('button', { name: '自己排' }).first().click(); await still(p); const grip = async (i: number) => { const g = (await p.locator('.grip').nth(i).boundingBox())!; return [g.x + g.width / 2, g.y + g.height / 2] as const; }, [fx, fy] = await grip(2), [, ty] = await grip(0);
  await p.mouse.move(fx, fy); await p.mouse.down(); for (let i = 1; i <= 8; i++) { await p.mouse.move(fx, fy + ((ty - 20 - fy) * i) / 8); await p.waitForTimeout(70); } await p.mouse.up(); expect(await felt(p)).toEqual(['hold', 'tick', 'tick', 'tick']);
  await p.locator('.stops .what').first().click(); expect(await felt(p)).toEqual([]); await p.keyboard.press('Escape');
  // 自己按停止的，不是寫完
  await tab(p, '對話'); await ask(p, '再加一天'); await expect.poll(() => p.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('tpw:trip:') && localStorage[k].includes('孔廟')))).toBe(true); await p.getByRole('button', { name: '停止' }).click(); await idle(p); await p.waitForTimeout(200); expect(await felt(p)).toEqual([]);
  await fresh(p); await p.getByRole('button', { name: '關掉震動' }).click(); await p.locator('#list .open').first().click(); await tab(p, '行程'); await list.first().click(); expect(await felt(p)).toEqual([]);
  await p.reload(); await p.getByRole('button', { name: '回首頁' }).click(); await p.getByRole('button', { name: '打開震動' }).click(); await expect(p.getByRole('button', { name: '關掉震動' })).toBeVisible(); expect(await felt(p)).toEqual(['tick']); expect(errors).toEqual([]);
});

test('iPhone：做成了那一下才算到系統的開關上，只算一次；沒填好、換分頁都不算', async ({ page: p }) => {
  await apple(p); const errors = await quiet(p); await p.goto(HOME); await expect(p.getByRole('button', { name: '可以這樣說' }).or(p.locator('.home'))).toBeVisible(); await expect(p.getByRole('button', { name: '關掉震動' })).toHaveCount(0);
  await p.locator('#file').setInputFiles(OKINAWA); await tab(p, '記帳'); await p.getByRole('button', { name: '記一筆' }).click(); await save(p); await expect(p.locator('.sheet .bad')).toHaveText('先填金額'); await done(p); await expect(p.getByLabel('金額')).toBeFocused(); expect(await felt(p)).toEqual([]);
  await p.getByLabel('金額').fill('5400'); await done(p); const row = p.locator('.day-c li'); await expect(row).toHaveCount(1); expect(await felt(p)).toEqual(['finger']);
  // 鍵盤上的「完成」一樣存得進去，也只存一次
  await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill('90'); await p.getByLabel('項目').press('Enter'); await expect(row).toHaveCount(2); await expect(p.locator('.sheet')).toHaveCount(0); expect(await felt(p)).toEqual([]);
  // 分帳：勾人、開關、給了
  await p.getByRole('button', { name: '加人' }).click(); await p.getByLabel('一起分帳的人的名字').fill('阿美'); await p.getByRole('button', { name: '加入' }).click(); await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill('1000'); await p.getByLabel('誰付的').selectOption({ label: '阿美' }); await still(p);
  const mine = p.locator('.ck').first(); await mine.tap(); await expect(mine.locator('input')).not.toBeChecked(); await mine.tap(); await expect(mine.locator('input')).toBeChecked(); expect(await felt(p)).toEqual(['finger', 'finger']); await p.locator('.fr', { hasText: '每個人不一樣' }).tap(); await expect(p.getByLabel('每個人不一樣')).toBeChecked(); await p.locator('.fr', { hasText: '每個人不一樣' }).tap(); await felt(p); await done(p); await expect(row).toHaveCount(3); expect(await felt(p)).toEqual(['finger']);
  await p.getByRole('button', { name: '給了' }).tap(); await expect(p.locator('.money')).toContainText('現在誰都不欠誰'); await expect(row).toHaveCount(4); expect(await felt(p)).toEqual(['finger']);
  // 行程頁：手指落在 label 上，不是開關上，往下滑才不會被擋住
  await tab(p, '行程'); const todo = p.locator('#todo .tick').first(), here = p.locator('#day-2 .done-btn').first(); expect(await todo.evaluate(e => { e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), n = (e.getRootNode() as ShadowRoot).elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)!; return !!n.closest('label') && !n.matches('input'); })).toBe(true);
  await todo.tap(); await expect(todo.locator('input')).toBeChecked(); await here.tap(); await expect(here).toHaveAttribute('aria-pressed', 'true'); await expect(p.locator('#day-2 .day__progress')).toContainText('已打卡 1／'); expect(await felt(p)).toEqual(['finger', 'finger']);
  await expect(p.getByRole('checkbox', { name: (await todo.locator('.tick__text').textContent())! })).toBeChecked(); const top = () => p.locator('.trip .scroll-y').evaluate(e => e.scrollTop); await todo.evaluate(e => e.scrollIntoView({ block: 'center' })); const was = await top(), at = (await todo.boundingBox())!; await swipe(p, at.x + 60, at.y + 20, 0, -160); expect(await top()).toBeGreaterThan(was + 60); await felt(p);
  // 自己加一站
  await p.getByRole('button', { name: '自己排' }).first().click(); await still(p); await p.getByLabel('加一站').fill('安平古堡'); await p.getByRole('button', { name: '找地點' }).click(); await p.getByRole('button', { name: /^直接加/ }).tap(); await expect(p.locator('.stops .what', { hasText: '安平古堡' })).toHaveCount(1); expect(await felt(p)).toEqual(['finger']); expect(errors).toEqual([]);
});
test('iPhone：檢查面板說這樣就好，處理掉的那一下也算', async ({ page: p }) => {
  await apple(p); const errors = await quiet(p); await p.goto(HOME); await p.locator('#file').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...trip, brief: { care: ['吃素'] } })) }); await tab(p, '行程'); await p.locator('.bar .act').click(); await still(p);
  const fine = p.getByRole('button', { name: '這樣就好', exact: true }), n = await fine.count(); expect(n).toBeGreaterThan(0); const b = (await fine.first().boundingBox())!; await p.touchscreen.tap(b.x + b.width / 2, b.y - 3); /* 旁邊多按得到的那一圈 */ await expect(fine).toHaveCount(n - 1); expect(await felt(p)).toEqual(['finger']); expect(errors).toEqual([]);
});

test('分享頁、匯出檔也一樣：勾待辦、打卡會震，最後一個不一樣', async ({ page: p, browser }) => {
  const url = HOME + 't/feel', html = tripPage(trip, { rev: 1, url, cover: url }), open = async (q: Page) => { const errors = await quiet(q); await q.route(url, r => r.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html })); await q.goto(url); return errors; };
  const list = (q: Page) => q.locator('#todo .tick'), here = (q: Page) => q.locator('#day-2 .done-btn');
  await android(p); const errors = await open(p), n = await list(p).count(); for (let i = 0; i < n; i++) await list(p).nth(i).click(); await here(p).first().click(); expect(await felt(p)).toEqual([...Array(n - 1).fill('tick'), 'done', 'tick']);
  const c = await browser.newContext(), q = await c.newPage(); await apple(q); const more = await open(q); await list(q).first().tap(); await expect(list(q).first().locator('input')).toBeChecked(); await here(q).first().tap(); await expect(here(q).first()).toHaveAttribute('aria-pressed', 'true'); expect(await felt(q)).toEqual(['finger', 'finger']); expect([...errors, ...more]).toEqual([]); await c.close();
});

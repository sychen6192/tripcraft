// 介面本身的規矩：上一頁、面板怎麼關、填錯怎麼講、刪掉能不能反悔、字調大和橫放會不會壞。為什麼要這樣，寫在 DESIGN.md。
import { expect, test, type Page } from '@playwright/test';
import { ask, cards, device, erase, fresh, HOME, idle, plan as start, quiet, signUp, stored, tab } from './helpers.ts';

test.beforeEach(async ({ page }) => { await quiet(page); await page.goto(HOME); });
const plan = async (p: Page) => { await start(p); await idle(p); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); };
const at = (p: Page) => p.evaluate(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return (e?.getAttribute('aria-label') || e?.textContent || '').trim(); });

test('上一頁回首頁、下一頁再進去；網址存起來，換個分頁打開是同一份', async ({ page, context }) => {
  await plan(page); const link = page.url(); expect(link).toMatch(/#trip=\w+$/); await expect(page).toHaveTitle('台南 3 天 2 夜｜TripCraft');
  await page.goBack(); await expect(page.locator('.home')).toBeVisible(); expect(page.url()).toBe(HOME); await expect(page).toHaveTitle('TripCraft'); await page.goForward(); await expect(cards(page)).toHaveCount(9);
  // 按左上角回去也是退一步，不會越疊越多層
  const deep = await page.evaluate(() => history.length); await fresh(page); await page.locator('#list .open').first().click(); await expect(cards(page)).toHaveCount(9); await fresh(page); expect(await page.evaluate(() => history.length)).toBe(deep); expect(page.url()).toBe(HOME);
  const q = await context.newPage(); await quiet(q); await q.goto(link); await expect(cards(q)).toHaveCount(9); await q.goto(HOME + '#trip=nope123'); await expect(q.locator('.sheet .lead')).toHaveText('登入才看得到這份行程。'); await q.keyboard.press('Escape'); await expect(q.locator('.home')).toBeVisible(); expect(q.url()).toBe(HOME); await q.close();
});
test('別台裝置打開自己的網址：先請他登入，登入完直接看到那份', async ({ browser }) => {
  const a = await device(browser), email = await signUp(a.p, '小明'); await plan(a.p); await stored(a.p); const b = await device(browser, a.p.url()); await expect(b.p.locator('.sheet .lead')).toHaveText('登入才看得到這份行程。');
  await b.p.getByLabel('信箱').fill(email); await b.p.getByLabel('信箱').press('Enter'); const m = await (await fetch('http://127.0.0.1:8897/mail?to=' + encodeURIComponent(email))).json(); await b.p.getByLabel('或輸入信裡的 6 位數').fill(m.code); await expect(cards(b.p)).toHaveCount(9); await expect(b.p.getByRole('dialog')).toHaveCount(0);
  await b.p.goto(HOME + '#trip=nope123'); await expect(b.p.locator('.toast')).toContainText('找不到這份行程'); await expect(b.p.locator('.home')).toBeVisible(); expect(b.p.url()).toBe(HOME); await a.c.close(); await b.c.close();
});
test('剛打開行程，上面那排亮的是「總覽」；關掉面板，焦點回到打開它的那顆', async ({ page }) => {
  await plan(page); await expect(page.locator('.jump [aria-current]')).toHaveText('總覽');
  for (const close of [() => page.getByRole('button', { name: '關閉' }).press('Enter'), () => page.keyboard.press('Escape')]) { await page.getByRole('button', { name: '分享', exact: true }).focus(); await page.keyboard.press('Enter'); await expect(page.getByRole('dialog')).toBeVisible(); await close(); await expect(page.getByRole('dialog')).toHaveCount(0); expect(await at(page)).toBe('分享'); }
  await fresh(page); expect(await at(page)).toBe('這次想去哪？'); await page.locator('.home .open', { hasText: '沖繩' }).click(); await expect(cards(page)).toHaveCount(10); await expect(page.locator('.jump [aria-current]')).toHaveText('總覽');
});
test('刪掉行程可以復原；過一下、或離開頁面，才真的刪', async ({ page }) => {
  const kept = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:trip:')).length); await plan(page); await fresh(page); await erase(page); await expect(page.locator('#list')).toHaveCount(0); expect(await kept()).toBe(1);
  await page.locator('.toast').getByRole('button', { name: '復原' }).click(); await expect(page.locator('#list .open')).toHaveCount(1); await expect(page.locator('.toast')).toHaveCount(0); await page.locator('#list .sure').click(); await page.reload(); await expect(page.locator('.home')).toBeVisible(); expect(await kept()).toBe(0); await expect(page.locator('#list')).toHaveCount(0);
});
test('記一筆填錯：講在那一格底下、游標也過去；填到一半要關先問一次', async ({ page }) => {
  await plan(page); await tab(page, '記帳'); const add = () => page.getByRole('button', { name: '記一筆' }).click(), amount = page.getByLabel('金額'), item = page.getByLabel('項目'); await add(); await page.locator('#spend .btn.main').click();
  await expect(amount).toBeFocused(); await expect(amount).toHaveAttribute('aria-invalid', 'true'); expect(await amount.evaluate(e => document.getElementById(e.getAttribute('aria-describedby')!)?.textContent)).toBe('先填金額'); await amount.fill('12'); await expect(page.locator('.bad')).toHaveCount(0); await expect(amount).not.toHaveAttribute('aria-invalid', 'true');
  await item.fill('冰'); await page.keyboard.press('Escape'); await expect(page.getByRole('alertdialog')).toContainText('還沒存，要丟掉嗎？'); await page.getByRole('button', { name: '繼續填' }).click(); await expect(item).toHaveValue('冰'); await page.getByRole('button', { name: '關閉' }).click(); await page.getByRole('button', { name: '丟掉' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0); await expect(page.locator('.day-c')).toHaveCount(0);
  // 什麼都沒動就不用問
  await add(); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  // 沒填就按存，要講，不能按了沒反應
  await page.getByRole('button', { name: /^你花了/ }).click(); await page.getByRole('button', { name: '存起來' }).click(); await expect(page.locator('.sheet .bad')).toHaveText('先填預算');
});
test('不用拖的也能換順序：選第幾站', async ({ page }) => {
  await plan(page); await page.getByRole('button', { name: '自己排' }).first().click(); const names = page.locator('.stops .what b'); await expect(names).toHaveCount(3); const was = await names.allTextContents(); await page.locator('.what').first().click();
  // 說明有幾行就露出幾行
  expect(await page.getByLabel('說明').evaluate(e => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
  await page.getByLabel('第幾站').selectOption('2'); await expect(names).toHaveText([was[1], was[2], was[0]]); await expect(page.getByLabel('第幾站')).toBeFocused(); await expect(page.getByLabel('第幾站')).toHaveValue('2');
});
test('手機往下拉面板就關，拉不夠遠彈回去；關掉是滑出去的，連按兩下不會多記一筆', async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, reducedMotion: 'no-preference' }), p = await c.newPage(); await quiet(p); await p.goto(HOME); await plan(p); await tab(p, '記帳');
  const cdp = await c.newCDPSession(p), touch = (type: string, y = 0) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: y ? [{ x: 195, y }] : [] }), pull = async (far: number) => { const y = await p.locator('dialog.sheet header').evaluate(e => e.getBoundingClientRect().top + 30); await touch('touchStart', y); for (let d = 10; d <= far; d += 10) { await touch('touchMove', y + d); await p.waitForTimeout(16); } await p.waitForTimeout(120); await touch('touchMove', y + far); await touch('touchEnd'); };
  const settled = () => p.locator('dialog.sheet').evaluate(e => Promise.all(e.getAnimations().map(a => a.finished)).then(() => e.getBoundingClientRect().top));
  await p.getByRole('button', { name: /^你花了/ }).click(); const top = await settled(); await pull(40); await expect.poll(settled).toBe(top); await pull(200); await expect(p.locator('dialog')).toHaveCount(0); await expect(p.locator('.ghost')).toHaveCount(0);
  await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill('50'); await settled(); const b = (await p.locator('#spend .btn.main').boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2; await Promise.all([p.touchscreen.tap(x, y), p.touchscreen.tap(x, y)]);
  await p.waitForTimeout(500); await expect(p.locator('.day-c .rows li')).toHaveCount(1); await expect(p.locator('dialog')).toHaveCount(0); await c.close();
});
test('系統字調到最大：每一頁都沒有東西跑出畫面', async ({ page }) => {
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = 'html{font-size:40px!important}'; document.head.append(s); })); await page.reload();
  const fits = async (where: string) => expect(await page.evaluate(() => { const out: string[] = [], see = (root: Document | ShadowRoot) => root.querySelectorAll<HTMLElement>('*').forEach(e => { if (e.shadowRoot) see(e.shadowRoot); const r = e.getBoundingClientRect(); if (r.width && r.right > innerWidth + 1 && !e.closest('.jump,.chips,.days,.nav,.map-wrap,.map-days,.sr,.leaflet-container,svg')) out.push(e.className + ' ' + Math.round(r.right)); }); see(document); return out.slice(0, 5); }), where).toEqual([]);
  expect(await page.locator('body').evaluate(e => getComputedStyle(e).fontSize), '再大也有個上限').toBe('28px'); await fits('首頁'); await ask(page, '我想去台南玩'); await page.getByRole('button', { name: '交通、預算、想玩的' }).click(); await fits('問答卡'); await fresh(page); await plan(page); await fits('行程'); expect(await page.locator('.stop__name').first().evaluate(e => getComputedStyle(e).fontSize)).toBe('31px');
  await page.getByRole('button', { name: '自己排' }).first().click(); await page.locator('.what').first().click(); await fits('自己排'); await page.keyboard.press('Escape'); await tab(page, '記帳'); await fits('記帳'); await page.getByRole('button', { name: '記一筆' }).click(); await fits('記一筆'); await page.keyboard.press('Escape'); await tab(page, '對話'); await fits('對話');
});
test('手機橫放：讓開瀏海，上面那排矮一點，內容還看得到', async ({ page }) => {
  await plan(page); await page.setViewportSize({ width: 844, height: 390 }); const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: { left: 59, right: 59, bottom: 21 } } as any);
  const box = (s: string) => page.locator(s).first().evaluate(e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, height: r.height }; }); expect((await box('.jump button')).left).toBeGreaterThanOrEqual(48); expect((await box('.bar .act')).right).toBeLessThanOrEqual(785); expect((await box('.top')).height).toBeLessThanOrEqual(45);
  expect(await page.locator('.trip .scroll-y').evaluate(e => e.clientHeight)).toBeGreaterThan(290);
});

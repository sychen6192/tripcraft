// 介面本身的規矩：上一頁、面板怎麼關、填錯怎麼講、刪掉能不能反悔、字調大和橫放會不會壞。為什麼要這樣，寫在 DESIGN.md。
import { expect, test, type Page } from '@playwright/test';
import { ask, cards, device, done, erase, fresh, HOME, idle, iphone, plan as start, quiet, seen, signUp, stored, tab } from './helpers.ts';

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
test('程式載不下來：幾秒後講怎麼辦，不是一直空白；正常打開看不到那句話', async ({ browser, page }) => {
  await expect(page.locator('.late')).toHaveCount(0); const c = await browser.newContext({ serviceWorkers: 'block' }), p = await c.newPage(); await p.route('**/assets/*.js', r => r.abort()); await p.goto(HOME); await expect(p.locator('.late')).toBeHidden(); await expect(p.locator('.late')).toBeVisible({ timeout: 8000 }); await expect(p.locator('.late')).toContainText('重新整理'); await c.close();
});
test('隱私權、條款從首頁點得到，手機上沒有東西跑出去；用到的套件和授權看得到，中文沒有變亂碼', async ({ page }) => {
  const errors = await quiet(page); for (const [name, says] of [['隱私權', '會送到哪裡'], ['使用條款', 'AI 會寫錯']] as const) {
    await page.goto(HOME); await page.getByRole('link', { name, exact: true }).click(); await expect(page.getByRole('heading', { name, exact: true })).toBeVisible(); await expect(page.getByRole('heading', { name: says })).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await page.getByRole('link', { name: '套件名稱和授權' }).click(); for (const s of ['react - ', 'leaflet - ', 'Permission is hereby granted', '說人話', 'Lucide', 'TERMS AND CONDITIONS']) await expect(page.locator('body')).toContainText(s); expect(errors).toEqual([]);
});
test('別台裝置打開自己的網址：先請他登入，登入完直接看到那份', async ({ browser }) => {
  const a = await device(browser), email = await signUp(a.p, '小明'); await plan(a.p); await stored(a.p); const b = await device(browser, a.p.url()); await expect(b.p.locator('.sheet .lead')).toHaveText('登入才看得到這份行程。');
  await b.p.getByLabel('信箱').fill(email); await b.p.getByLabel('信箱').press('Enter'); const m = await (await fetch('http://127.0.0.1:8897/mail?to=' + encodeURIComponent(email))).json(); await b.p.getByLabel('或輸入信裡的 6 位數').fill(m.code); await expect(cards(b.p)).toHaveCount(9); await expect(b.p.getByRole('dialog')).toHaveCount(0);
  await b.p.goto(HOME + '#trip=nope123'); await expect(b.p.locator('.toast')).toContainText('找不到這份行程'); await expect(b.p.locator('.home')).toBeVisible(); expect(b.p.url()).toBe(HOME); await a.c.close(); await b.c.close();
});
test('剛打開行程，上面那排亮的是「總覽」；關掉面板，焦點回到打開它的那顆', async ({ page }) => {
  await plan(page); await expect(page.locator('.jump [aria-current]')).toHaveText('總覽');
  for (const close of [() => page.getByRole('button', { name: '完成' }).press('Enter'), () => page.keyboard.press('Escape')]) { await page.getByRole('button', { name: '分享', exact: true }).focus(); await page.keyboard.press('Enter'); await expect(page.getByRole('dialog')).toBeVisible(); await close(); await expect(page.getByRole('dialog')).toHaveCount(0); expect(await at(page)).toBe('分享'); }
  await fresh(page); expect(await at(page)).toBe('這次想去哪？'); await page.locator('.home .open', { hasText: '沖繩' }).click(); await expect(cards(page)).toHaveCount(10); await expect(page.locator('.jump [aria-current]')).toHaveText('總覽');
});
test('沒登入的人：清單底下講行程只在這台；用 Safari 的再多講一句，一個禮拜沒打開可能會被清掉', async ({ browser }) => {
  for (const [userAgent, say] of [[undefined, '還沒登入，行程只存在這台'], ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', '還沒登入，行程只存在這台，一個禮拜沒打開可能會被瀏覽器清掉']] as const) {
    const c = await browser.newContext({ viewport: { width: 390, height: 780 }, ...(userAgent && { userAgent }) }), p = await c.newPage(); await quiet(p); await p.goto(HOME); await plan(p); await fresh(p); await expect(p.locator('.home .where')).toHaveText(say); await c.close();
  }
});
test('刪掉行程可以復原；過一下、或離開頁面，才真的刪', async ({ page }) => {
  const kept = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:trip:')).length); await plan(page); await fresh(page); await erase(page); await expect(page.locator('#list')).toHaveCount(0); expect(await kept()).toBe(1);
  await page.locator('.toast').getByRole('button', { name: '復原' }).click(); await expect(page.locator('#list .open')).toHaveCount(1); await expect(page.locator('.toast')).toHaveCount(0); await page.locator('#list .minus').click(); await page.reload(); await expect(page.locator('.home')).toBeVisible(); expect(await kept()).toBe(0); await expect(page.locator('#list')).toHaveCount(0);
});
test('記一筆填錯：講在那一格底下、游標也過去；填到一半要關先問一次', async ({ page }) => {
  await plan(page); await tab(page, '記帳'); const add = () => page.getByRole('button', { name: '記一筆' }).click(), amount = page.getByLabel('金額'), item = page.getByLabel('項目'); await add(); await done(page);
  await expect(amount).toBeFocused(); await expect(amount).toHaveAttribute('aria-invalid', 'true'); expect(await amount.evaluate(e => document.getElementById(e.getAttribute('aria-describedby')!)?.textContent)).toBe('先填金額'); await amount.fill('12'); await expect(page.locator('.bad')).toHaveCount(0); await expect(amount).not.toHaveAttribute('aria-invalid', 'true');
  await item.fill('冰'); await page.keyboard.press('Escape'); await expect(page.getByRole('alertdialog')).toContainText('還沒存，要丟掉嗎？'); await expect(page.getByRole('button', { name: '繼續填' }), '手一快按 Enter 也不會丟掉').toBeFocused(); await page.getByRole('button', { name: '繼續填' }).click(); await expect(item).toHaveValue('冰'); await page.getByRole('button', { name: '取消' }).click(); await page.getByRole('button', { name: '丟掉' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0); await expect(page.locator('.day-c')).toHaveCount(0);
  // 什麼都沒動就不用問
  await add(); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  // 沒填就按存，要講，不能按了沒反應
  await page.getByRole('button', { name: /^你花了/ }).click(); await done(page); await expect(page.locator('.sheet .bad')).toHaveText('先填預算');
});
test('不用拖的也能換順序：選第幾站', async ({ page }) => {
  await plan(page); await page.getByRole('button', { name: '自己排' }).first().click(); const names = page.locator('.stops .what b'); await expect(names).toHaveCount(3); const was = await names.allTextContents(); await page.locator('.what').first().click();
  // 說明有幾行就露出幾行
  expect(await page.getByLabel('說明').evaluate(e => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
  await page.getByLabel('第幾站').selectOption('2'); await expect(names).toHaveText([was[1], was[2], was[0]]); await expect(page.getByLabel('第幾站')).toBeFocused(); await expect(page.getByLabel('第幾站')).toHaveValue('2');
});
test('iPhone 上記一筆：鍵盤跳出來，標題和金額都還在；收掉就回原位', async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, reducedMotion: 'no-preference' }), p = await c.newPage(), errors = await quiet(p), shift = () => p.evaluate(() => Math.round(visualViewport!.offsetTop)); await iphone(p); await p.goto(HOME); await start(p); await tab(p, '記帳');
  // 人多的時候面板比較高，以前就是這樣整個被推到螢幕外面
  for (const name of ['小美', '阿德']) { await p.getByRole('button', { name: '加人' }).click(); await p.getByLabel('一起分帳的人的名字').fill(name); await p.getByRole('button', { name: '加入' }).click(); } await expect.poll(shift).toBe(0);
  await p.evaluate(() => document.addEventListener('focusin', e => { const at = (e.target as Element).getBoundingClientRect(); Object.assign(window, { at: Math.round(at.bottom) }); }, { capture: true, once: true }));
  await p.getByRole('button', { name: '記一筆' }).tap(); expect(await p.evaluate(() => (window as unknown as { at: number }).at), '游標進去的時候，那一格要已經在螢幕裡').toBeLessThan(780);
  await expect.poll(() => p.evaluate(() => visualViewport!.height)).toBe(444); for (const at of ['.sheet header', '[data-at=amt]']) await expect.poll(() => seen(p, at), at).toBe(true);
  // 下面的格子一樣：點到哪一格，那一格就在鍵盤上面
  await p.getByLabel('每個人不一樣').check(); await p.getByLabel('金額').first().fill('900'); const last = p.locator('.sheet .rows .fr input:not([type=checkbox],[type=date])').last(); await last.focus(); await expect.poll(() => last.evaluate(e => { const r = e.getBoundingClientRect(), v = visualViewport!; return r.top >= v.offsetTop && r.bottom <= v.offsetTop + v.height; })).toBe(true); await expect.poll(() => seen(p, '.sheet header')).toBe(true);
  await last.blur(); await expect.poll(shift).toBe(0); await expect.poll(() => p.locator('.sheet').evaluate(e => Math.round(e.getBoundingClientRect().bottom))).toBe(780); expect(errors).toEqual([]); await c.close();
});
test('iPhone 的日期欄位不會凸出去：問答卡、改日期、記一筆、排順序；沒選的時候有字', async ({ page: p }) => {
  await quiet(p); await iphone(p); await p.goto(HOME); await ask(p, '我想去台南玩'); const day = p.locator('.fr:has(>input:is([type=date],[type=time])) .day');
  const inside = async (where: string) => { await expect(day).toHaveCount(1); expect(await day.evaluate(e => { const r = e.getBoundingClientRect(), row = e.closest('.fr')!.getBoundingClientRect(), box = e.closest<HTMLElement>('dialog,.log')!; return [r.left >= row.left, r.right <= row.right, row.right <= innerWidth, box.scrollWidth <= box.clientWidth]; }), where).toEqual([true, true, true, true]); };
  await expect(day).toHaveText('挑日期'); await inside('問答卡'); await p.locator('.quiz input[type=date]').fill('2027-03-12'); await expect(day).toHaveText('3/12（五）'); await p.getByRole('button', { name: '開始排' }).click(); await idle(p);
  await tab(p, '行程'); await p.getByRole('button', { name: '改日期和條件' }).click(); await expect(day).toHaveText('3/12（五）'); await inside('改日期'); await p.getByLabel('出發日').fill('2028-03-12'); await expect(day, '隔很久的要看得出是哪一年').toHaveText('2028/3/12（日）'); await p.getByLabel('出發日').fill('2027-03-12'); await done(p);
  await p.getByRole('button', { name: '自己排' }).first().click(); await p.locator('.what').first().click(); await expect(day).toHaveText(/^\d\d:\d\d$/); await inside('幾點開始'); await done(p);
  await tab(p, '記帳'); await p.getByRole('button', { name: '記一筆' }).click(); await inside('記一筆');
});
test('手機往下拉面板就關，拉不夠遠彈回去；關掉是滑出去的，連按兩下不會多記一筆', async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, reducedMotion: 'no-preference' }), p = await c.newPage(); await quiet(p); await p.goto(HOME); await plan(p); await tab(p, '記帳');
  const cdp = await c.newCDPSession(p), touch = (type: string, y = 0) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: y ? [{ x: 195, y }] : [] }), pull = async (far: number) => { const y = await p.locator('dialog.sheet header').evaluate(e => e.getBoundingClientRect().top + 30); await touch('touchStart', y); for (let d = 10; d <= far; d += 10) { await touch('touchMove', y + d); await p.waitForTimeout(16); } await p.waitForTimeout(120); await touch('touchMove', y + far); await touch('touchEnd'); };
  const settled = () => p.locator('dialog.sheet').evaluate(e => Promise.all(e.getAnimations().map(a => a.finished)).then(() => e.getBoundingClientRect().top));
  await p.getByRole('button', { name: /^你花了/ }).click(); const top = await settled(); await pull(40); await expect.poll(settled).toBe(top); await pull(200); await expect(p.locator('dialog')).toHaveCount(0); await expect(p.locator('.ghost')).toHaveCount(0);
  await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill('50'); await settled(); const b = (await p.getByRole('button', { name: '記下來' }).boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2; await Promise.all([p.touchscreen.tap(x, y), p.touchscreen.tap(x, y)]);
  await p.waitForTimeout(500); await expect(p.locator('.day-c .rows li')).toHaveCount(1); await expect(p.locator('dialog')).toHaveCount(0); await c.close();
});
test('系統字調到最大：每一頁都沒有東西跑出畫面', async ({ page }) => {
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = 'html{font-size:40px!important}'; document.head.append(s); })); await page.reload();
  const fits = async (where: string) => expect(await page.evaluate(() => { const out: string[] = [], see = (root: Document | ShadowRoot) => root.querySelectorAll<HTMLElement>('*').forEach(e => { if (e.shadowRoot) see(e.shadowRoot); const r = e.getBoundingClientRect(); if (r.width && r.right > innerWidth + 1 && !e.closest('.jump,.chips,.days,.nav,.map-wrap,.map-days,.sr,.leaflet-container,.wipe,svg')) out.push(e.className + ' ' + Math.round(r.right)); }); see(document); return out.slice(0, 5); }), where).toEqual([]);
  expect(await page.locator('body').evaluate(e => getComputedStyle(e).fontSize), '再大也有個上限').toBe('28px'); await fits('首頁'); await ask(page, '我想去台南玩'); await page.getByRole('button', { name: '交通、預算、想玩的' }).click(); await fits('問答卡'); await fresh(page); await plan(page); await fits('行程'); expect(await page.locator('.stop__name').first().evaluate(e => getComputedStyle(e).fontSize)).toBe('31px');
  await page.getByRole('button', { name: '自己排' }).first().click(); await page.locator('.what').first().click(); await fits('自己排'); await page.keyboard.press('Escape'); await tab(page, '記帳'); await fits('記帳'); await page.getByRole('button', { name: '記一筆' }).click(); await fits('記一筆'); await page.keyboard.press('Escape'); await tab(page, '對話'); await fits('對話');
});
test('手機橫放：讓開瀏海，上面那排矮一點，內容還看得到', async ({ page }) => {
  await plan(page); await page.setViewportSize({ width: 844, height: 390 }); const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: { left: 59, right: 59, bottom: 21 } } as any);
  const box = (s: string) => page.locator(s).first().evaluate(e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, height: r.height }; }); expect((await box('.jump button')).left).toBeGreaterThanOrEqual(48); expect((await box('.bar .act')).right).toBeLessThanOrEqual(785); expect((await box('.top')).height).toBeLessThanOrEqual(45);
  expect(await page.locator('.trip .scroll-y').evaluate(e => e.clientHeight)).toBeGreaterThan(290);
});
test('手機的分頁列在最下面、名稱在上面；打字時分頁列收起來；平板和橫放移到上面', async ({ page }) => {
  // 還沒開始排就先去看：排了再去，機器忙的時候第一天已經寫好了
  await ask(page, '台南'); await tab(page, '記帳'); await expect(page.locator('.money .empty')).toContainText('行程排好就能在這裡記'); await tab(page, '對話'); await page.locator('.quiz input[type=date]').fill('2027-03-12'); await page.getByRole('button', { name: '開始排' }).click();
  await tab(page, '記帳'); await idle(page); await expect(page.locator('.money .sums')).toBeVisible(); await tab(page, '對話'); await page.locator('#msg').blur();
  const bar = page.locator('.tabs'), name = page.locator('.top h1'), seen = () => name.evaluate(e => getComputedStyle(e).opacity); await expect(bar).toBeVisible(); expect(await bar.evaluate(e => Math.round(innerHeight - e.getBoundingClientRect().bottom))).toBe(0); await expect(name).toHaveText('台南 3 天 2 夜'); expect(await seen()).toBe('1');
  // 按「送出」時輸入框先失去焦點，分頁列要晚一點才回來，不然會按到它
  await page.locator('#msg').focus(); await expect(bar).toBeHidden(); await page.locator('#msg').blur(); await expect(bar).toBeHidden(); await expect(bar).toBeVisible();
  // 大標題還看得到，上面就先不寫；捲過去才出現，線也才出現
  await tab(page, '行程'); await expect.poll(seen).toBe('0'); await page.locator('.trip .scroll-y').evaluate(e => e.scrollTo(0, 700)); await expect.poll(seen).toBe('1'); await expect(page.locator('.trip .scroll-y')).toHaveAttribute('data-down', ''); await tab(page, '行程'); await expect.poll(() => page.locator('.trip .scroll-y').evaluate(e => e.scrollTop)).toBe(0);
  for (const [width, height] of [[768, 1024], [844, 390]]) { await page.setViewportSize({ width, height }); await expect(bar).toHaveCount(0); await expect(page.locator('.top .seg')).toBeVisible(); await expect(page.getByRole('tab')).toHaveText(['對話', '行程', '記帳']); }
});
test('往左滑：滑一半露出刪除、點一下收起來，滑到底直接刪；直的捲動不受影響', async ({ page }) => {
  await plan(page); await tab(page, '記帳'); const row = page.locator('.day-c li'), add = async (n: string, v: string) => { await page.getByRole('button', { name: '記一筆' }).click(); await page.getByLabel('金額').fill(v); await page.getByLabel('項目').fill(n); await done(page); }; for (const [n, v] of [['晚餐', '1200'], ['冰', '90'], ['車票', '300'], ['茶', '60'], ['門票', '70']]) await add(n, v); await expect(row).toHaveCount(5);
  const cdp = await page.context().newCDPSession(page), touch = (type: string, x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: x ? [{ x, y }] : [] }), swipe = async (i: number, dx: number, dy = 0) => { const b = (await row.nth(i).boundingBox())!, x = b.x + b.width - 30, y = b.y + b.height / 2; await touch('touchStart', x, y); for (let k = 1; k <= 20; k++) await touch('touchMove', x + (dx * k) / 20, y + (dy * k) / 20); await touch('touchEnd'); };
  await swipe(1, -70); await expect(page.locator('[data-open]')).toHaveCount(1); await expect(row.nth(1).locator('.wipe')).toBeInViewport(); await row.nth(1).tap(); await expect(page.locator('[data-open]')).toHaveCount(0); await expect(page.getByRole('dialog')).toHaveCount(0);
  await swipe(1, -20); await expect(page.locator('[data-open]')).toHaveCount(0); await swipe(1, -70); await row.nth(1).locator('.wipe').tap(); await expect(row).toHaveCount(4); await page.locator('.toast').getByRole('button', { name: '復原' }).click(); await expect(row).toHaveCount(5);
  await swipe(0, -300); await expect(row).toHaveCount(4); await expect(page.locator('.toast')).toContainText('刪掉「門票」了'); await swipe(2, -4, -120); await expect.poll(() => page.locator('.money .scroll-y').evaluate(e => e.scrollTop)).toBeGreaterThan(20); await expect(page.locator('[data-open]')).toHaveCount(0); await expect(row).toHaveCount(4);
});
test('加人：名字和「加入」在同一列；按 Enter 也行', async ({ page }) => {
  await plan(page); await tab(page, '記帳'); await page.getByRole('button', { name: '加人' }).click(); const name = page.getByLabel('一起分帳的人的名字'), mid = (e: Element) => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); };
  expect(Math.abs(await name.evaluate(mid) - await page.getByRole('button', { name: '加入' }).evaluate(mid))).toBeLessThan(3); await name.fill('阿美'); await name.press('Enter'); await expect(page.locator('.crew .t')).toHaveText(['你', '阿美', '加人']);
});
test('換頁的動畫：滑進來、滑出去之後，網址、焦點、內容都對，不留痕跡', async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, reducedMotion: 'no-preference' }), p = await c.newPage(), errors = await quiet(p); await p.goto(HOME); await plan(p); const moving = () => p.evaluate(() => document.documentElement.dataset.nav ?? '');
  await p.getByRole('button', { name: '回首頁' }).click(); await expect(p.locator('.home')).toBeVisible(); await expect.poll(moving).toBe(''); expect(p.url()).toBe(HOME); await p.locator('#list .open').click(); await expect(cards(p)).toHaveCount(9); await expect.poll(moving).toBe(''); expect(p.url()).toMatch(/#trip=/); expect(await at(p)).toBe('台南 3 天 2 夜');
  await p.goBack(); await expect(p.locator('.home')).toBeVisible(); expect(await moving()).toBe(''); expect(errors).toEqual([]); await c.close();
});
test('範例的日子過了：打開是下一年的，星期幾一樣，待辦和檢查都不說「過了」；還沒過的照原本', async ({ browser }) => {
  for (const [when, days] of [['2027-01-02T10:00:00+08:00', ['2027/3/12（五）', '2027/3/4（四）']], ['2027-06-15T10:00:00+08:00', ['2028/3/10（五）', '2028/3/2（四）']]] as const) {
    const { c, p, errors } = await device(browser, HOME, undefined, when), due = p.locator('[data-due]');
    for (const [i, day] of days.entries()) {
      await p.locator('.home section', { hasText: '範例' }).locator('.open').nth(i).click(); await tab(p, '行程'); await expect(p.locator('.hero__dates')).toContainText(day); await expect(due.last()).toHaveText(/^還有 \d+ 天$/); await expect(due.filter({ hasText: '過了' })).toHaveCount(0);
      await p.locator('.bar .act').first().click(); await expect(p.locator('.sheet')).toContainText('沒有衝突'); await expect(p.locator('.sheet')).not.toContainText('過了'); await done(p); await fresh(p);
    }
    expect(errors).toEqual([]); await c.close();
  }
});

import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ask, cards, idle, quiet, tab } from './helpers.ts';

test.beforeEach(async ({ page }) => { await quiet(page); await page.goto('http://127.0.0.1:8899/'); });

test('手機：在對話裡等排完，再切過去看行程和地圖', async ({ page }) => {
  const errors = await quiet(page);
  await ask(page, '台南三天兩夜，想吃小吃');
  await expect(page.locator('.wait')).toBeVisible(); await idle(page);
  await expect(page.locator('.did')).toContainText('完整行程（3 天、9 個點）'); await expect(page.locator('.chips button')).toHaveCount(2);
  await page.getByRole('button', { name: '看行程' }).click();
  await expect(cards(page)).toHaveCount(9);
  await page.getByRole('button', { name: '地圖', exact: true }).click();
  // 地圖是在隱藏的分頁裡建立的，每個點都要落在畫面裡才算數
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(9);
  await expect.poll(() => page.locator('#map').evaluate(m => { const a = m.getBoundingClientRect(); return [...m.querySelectorAll('.leaflet-marker-icon')].every(x => { const b = x.getBoundingClientRect(); return b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom; }); })).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390); expect(errors).toEqual([]);
});
test('行程頁：頁內連結、勾選、打卡、地圖篩選都能用，重新整理還記得', async ({ page }) => {
  const errors = await quiet(page); await ask(page, '台南'); await idle(page); await tab(page, '行程');
  await page.locator('.ov__day a').nth(1).click(); await expect(page.locator('#day-2')).toBeInViewport();
  await page.locator('#day-2 .done-btn').first().click(); await expect(page.locator('#day-2 .day__progress')).toHaveText('已打卡 1／3');
  await page.getByRole('button', { name: '地圖', exact: true }).click(); await expect(page.locator('.leaflet-marker-icon')).toHaveCount(9);
  await page.locator('.map-days button', { hasText: 'Day 3' }).click(); await expect(page.locator('.leaflet-marker-icon')).toHaveCount(3);
  await page.getByRole('button', { name: '待辦', exact: true }).click(); await page.locator('#todo input').first().click(); await expect(page.locator('#todo input').first()).toBeChecked();
  await page.reload(); await page.locator('.home .open', { hasText: '台南 3 天 2 夜' }).first().click(); await tab(page, '行程');
  await expect(page.locator('#todo input').first()).toBeChecked(); await expect(page.locator('#day-2 .day__progress')).toHaveText('已打卡 1／3'); expect(errors).toEqual([]);
});
test('指定某一站、復原、停止', async ({ page }) => {
  await ask(page, '台南'); await idle(page); await tab(page, '行程');
  await page.getByRole('button', { name: '改這站' }).nth(3).click(); await expect(page.locator('.pick')).toContainText('第 2 天的「安平古堡」');
  await page.getByRole('button', { name: '復原' }).click(); await tab(page, '行程'); await expect(cards(page)).toHaveCount(0);
  await page.getByRole('button', { name: '開新行程' }).click(); await ask(page, '再一次'); await tab(page, '行程'); await expect(cards(page).first()).toBeVisible(); await tab(page, '對話');
  await page.getByRole('button', { name: '停止' }).click(); await idle(page); await expect(page.locator('.did')).toContainText('行程已更新');
});
test('電腦：匯出選單開著時復原到空行程，畫面不會當掉', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 }); await ask(page, '台南'); await idle(page);
  await page.getByRole('button', { name: '分享', exact: true }).click(); await expect(page.locator('.pop')).toBeVisible();
  await page.getByRole('button', { name: '復原' }).click(); await expect(page.locator('.pop')).toHaveCount(0); await expect(page.locator('#msg')).toBeVisible(); await expect(cards(page)).toHaveCount(0);
});
test('匯出、匯入、改日期會抓到公休衝突、重新整理還在', async ({ page }) => {
  await ask(page, '台南'); await idle(page); await tab(page, '行程'); await page.getByRole('button', { name: '分享', exact: true }).click();
  const grab = async (name: string) => { const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()]); return d; };
  const html = await grab('下載行程網頁檔'); expect(html.suggestedFilename()).toBe('台南 3 天 2 夜.html');
  expect((await grab('下載行事曆')).suggestedFilename()).toBe('台南 3 天 2 夜.ics');
  await page.locator('input[type=date]').fill('2027-03-15'); await expect(page.locator('.act.err')).toContainText('衝突');
  await page.reload(); await expect(page.locator('.home .open', { hasText: '2027/03/15' })).toBeVisible();
  await page.locator('#file').setInputFiles({ name: 'x.html', mimeType: 'text/html', buffer: readFileSync(await html.path()) }); await expect(cards(page)).toHaveCount(9);
  await page.getByRole('button', { name: '我的行程' }).click(); await expect(page.locator('#list .open')).toHaveCount(2);
  await page.locator('#list .icon').first().click(); await page.getByRole('button', { name: '確定刪除' }).click(); await expect(page.locator('.home .open', { hasText: '台南' }).first()).toBeVisible();
});

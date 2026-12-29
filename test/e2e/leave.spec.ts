import { expect, test } from '@playwright/test';
import { cards, device, done, fresh, HOME, idle, plan, quiet, signUp, stored, tab } from './helpers.ts';

test('帶走資料再刪帳號：這台上的也收掉；之後匯入那個檔，行程和帳都回來', async ({ browser }, info) => {
  const { c, p, errors } = await device(browser), menu = () => p.getByRole('button', { name: /^帳號/ }).click(); await signUp(p, '小明'); await plan(p); await idle(p); await stored(p);
  await tab(p, '記帳'); await p.getByRole('button', { name: '記一筆' }).first().click(); await p.getByLabel('金額').fill('1200'); await done(p); await expect(p.locator('#p-money')).toContainText('1,200'); await p.waitForTimeout(400);
  await fresh(p); await menu(); const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('link', { name: '下載我的資料' }).click()]); expect(file.suggestedFilename()).toMatch(/^tripcraft-\d{4}-\d\d-\d\d\.json$/); const at = info.outputPath('me.json'); await file.saveAs(at);
  await p.getByRole('button', { name: '刪除帳號' }).click(); const ask = p.getByRole('alertdialog', { name: '刪除帳號？' }); await expect(ask).toContainText('1 份行程、跟 AI 的對話、自己的帳都會刪掉，救不回來。'); await expect(ask.getByRole('button', { name: '取消' })).toBeFocused(); await p.keyboard.press('Enter'); await expect(ask).toHaveCount(0); await expect(p.getByRole('button', { name: '登出', exact: true })).toBeVisible();
  await p.getByRole('button', { name: '刪除帳號' }).click(); await ask.getByRole('button', { name: '刪除', exact: true }).click(); await expect(p.locator('.toast')).toHaveText('帳號刪掉了'); await expect(p.getByRole('button', { name: '登入', exact: true })).toBeVisible(); await p.reload(); await expect(p.getByRole('button', { name: '登入', exact: true })).toBeVisible(); await expect(p.locator('#list')).toHaveCount(0);
  await p.locator('#file').setInputFiles(at); await expect(p.locator('.toast')).toHaveText('匯入了 1 份行程'); await p.locator('#list .open', { hasText: '台南' }).click(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); await tab(p, '記帳'); await expect(p.locator('#p-money')).toContainText('1,200'); expect(errors.filter(e => !/40[01]/.test(e))).toEqual([]); await c.close();
});
test('隱私權、條款從首頁點得到，也回得來；離線打開還是首頁，不會變成隱私權', async ({ page: p, context }) => {
  const errors = await quiet(p); await p.goto(HOME); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  for (const [name, h1] of [['使用條款', '使用條款'], ['隱私權', '隱私權']]) { await p.getByRole('link', { name }).click(); await expect(p.getByRole('heading', { level: 1 })).toHaveText(h1); expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390); await p.getByRole('link', { name: '回 TripCraft' }).click(); await expect(p.locator('.home')).toBeVisible(); }
  await p.getByRole('link', { name: '隱私權' }).click(); await expect(p.getByRole('heading', { level: 1 })).toHaveText('隱私權'); await context.setOffline(true); await p.goto(HOME); await expect(p.getByRole('heading', { level: 1 })).toHaveText('這次想去哪？'); await context.setOffline(false); expect(errors.filter(e => !/ERR_INTERNET|Failed to load/.test(e))).toEqual([]);
});

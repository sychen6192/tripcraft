// AI 寫了一家不存在的店：對話和行程頁都要講，使用者說真的有就不再提。先 npm run build。
import { expect, test } from '@playwright/test';
import { again, ask, idle, plan, quiet, tab } from './helpers.ts';

const FAKE = '沒有這間咖啡館';
test('查不到的地方：對話裡講出來，行程頁標在那一站，說「真的有」就拿掉', async ({ page: p }) => {
  const errors = await quiet(p); await p.goto('http://127.0.0.1:8899/'); await plan(p, '台南三天，亂編一家也沒關係'); await idle(p);
  const line = p.locator('.log .did', { hasText: '查不到' }); await expect(line).toContainText(`查不到「${FAKE}」。可能是小店沒登記，也可能是 AI 記錯，去之前先確認。`); await expect(line.getByRole('button', { name: '請 AI 換掉' })).toBeVisible();
  await tab(p, '行程'); const stop = p.locator('.stop', { hasText: FAKE }); await expect(stop.locator('.unsure')).toContainText('查不到這個地方，去之前先確認'); await expect(p.locator('.unsure')).toHaveCount(1);
  await p.getByRole('button', { name: '1 處查不到' }).click(); await expect(p.locator('.sheet')).toContainText(FAKE); await expect(p.locator('.sheet').getByRole('button', { name: '請 AI 換掉' })).toBeVisible(); await p.keyboard.press('Escape');
  await stop.getByRole('button', { name: '真的有' }).click(); await expect(p.locator('.unsure')).toHaveCount(0); await expect(p.locator('.bar .act')).toHaveText(/^\d+ 處待確認$/); await expect(stop.locator('.src')).toHaveText('還沒確認'); await tab(p, '對話'); // 真的有，可是幾點開還是沒人對過 await expect(line).toHaveCount(0);
  expect(errors).toEqual([]);
});
test('編出來的店換成附近真的有的，對話下面講換了哪一家；AI 說確定有的就留著、照樣標', async ({ page: p }) => {
  const errors = await quiet(p); await p.goto('http://127.0.0.1:8899/'); await plan(p, '台南三天，亂編兩家也沒關係'); await idle(p);
  const line = p.locator('.log .did', { hasText: '換成附近真的有的' }); await expect(line).toHaveText(/^查不到「沒有這家小館」，換成附近真的有的「.+」。$/); const real = /有的「(.+)」/.exec(await line.innerText())![1]; await expect(p.locator('.log .did', { hasText: `查不到「${FAKE}」。` })).toBeVisible();
  await tab(p, '行程'); await expect(p.locator('.day').first()).toContainText(real); await expect(p.locator('.day').first()).not.toContainText('開了五十年'); await expect(p.locator('.unsure')).toHaveCount(1);
  await p.reload(); await tab(p, '對話'); await expect(line).toBeVisible(); expect(errors).toEqual([]);
});
test('還在寫的時候先不標；寫到一半按停止，已經寫好的那幾天照樣標', async ({ page: p }) => {
  await quiet(p); await p.goto('http://127.0.0.1:8899/'); await plan(p, '台南三天，亂編一家也沒關係'); await tab(p, '行程'); await expect(p.locator('.stop', { hasText: FAKE })).toBeVisible();
  await expect(p.locator('.day')).toHaveCount(2); await expect(p.locator('.unsure')).toHaveCount(0); await tab(p, '對話'); await p.getByRole('button', { name: '停止' }).click(); await idle(p);
  await tab(p, '行程'); await expect(p.locator('.stop', { hasText: FAKE }).locator('.unsure')).toContainText('查不到這個地方，去之前先確認'); await expect(p.locator('.unsure')).toHaveCount(1); await expect(p.locator('.soon')).toHaveCount(0);
});
test('請 AI 換掉：把是哪幾個講給它聽；重新整理之後提醒還在', async ({ page: p }) => {
  await quiet(p); await p.goto('http://127.0.0.1:8899/'); await plan(p, '台南三天，亂編一家也沒關係'); await idle(p); await p.reload(); await tab(p, '對話');
  await p.getByRole('button', { name: '請 AI 換掉' }).click(); await expect(p.locator('.log .user').last()).toHaveText(`「${FAKE}」查不到，換成查得到的地方`); await idle(p);
  // 示範的假模型不會改行程，所以還是查不到
  await tab(p, '行程'); await expect(p.locator('.unsure')).toHaveCount(1);
});
test('推薦的住宿查不到，標在那一間，說「真的有」就拿掉；手機上不會撐破', async ({ page: p }) => {
  await p.setViewportSize({ width: 375, height: 760 }); await quiet(p); await p.goto('http://127.0.0.1:8899/'); await plan(p); await idle(p);
  const name = await p.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!, r = JSON.parse(localStorage[k]), x = r.trip.hotelAreas[0].options[0].name as string; localStorage[k] = JSON.stringify({ ...r, trip: { ...r.trip, doubt: [x] } }); return x; });
  await p.reload(); await tab(p, '行程'); const inn = p.locator('.hotel', { hasText: name }); await expect(inn.locator('.unsure')).toContainText('查不到這間，訂之前先確認'); await expect(p.locator('.unsure')).toHaveCount(1);
  await inn.scrollIntoViewIfNeeded(); await p.screenshot({ path: test.info().outputPath('hotel.png') }); expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await inn.getByRole('button', { name: '真的有' }).click(); await expect(p.locator('.unsure')).toHaveCount(0);
});

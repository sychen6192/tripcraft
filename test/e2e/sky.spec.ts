// 出發前的預報：打開行程就換成新的，講那時候人在哪；沒網路看得到上次的。先 npm run build。
import { expect, test, type Page } from '@playwright/test';
import { addDays } from '../../shared/trip.ts';
import { again, erase, fresh, HOME, idle, quiet, tab, trip } from './helpers.ts';

/** 台北的今天，往後幾天 */
const after = (n: number) => addDays(new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10), n), short = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
/** 範例那三天改成幾天後出發 */
const from = (n: number) => ({ ...trip, startDate: after(n), days: trip.days.map((d: object, i: number) => ({ ...d, date: after(n + i) })), transport: undefined, reminders: undefined });
const bring = async (p: Page, t: unknown) => { await p.goto(HOME); await p.locator('#file').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(t)) }); await tab(p, '行程'); }, line = (p: Page, n: number) => p.locator(`#day-${n} .sky`);

test('打開就有新的預報：每天一行，會下雨的講幾點、那時候在哪；請 AI 避開只按一次；沒網路還看得到上次的', async ({ page: p }) => {
  const errors = await quiet(p); let asked = 0; await p.route('**/api/sky', r => { asked++; return r.continue(); }); await bring(p, from(1));
  await expect(line(p, 1)).toContainText('16–24°C，降雨機率 10%'); await expect(line(p, 1).getByRole('button')).toHaveCount(0); await expect(line(p, 2)).toContainText('16–24°C，10:00–13:00 降雨機率 70%'); await expect(line(p, 2)).toContainText('那時候在安平古堡、安平樹屋・德記洋行');
  const by = line(p, 1).getByRole('link'); await expect(by).toHaveText(`${short(after(0))} 更新`); await expect(by).toHaveAttribute('href', 'https://open-meteo.com/'); await expect(by).toHaveAttribute('rel', 'noopener');
  // 行前須知的天氣：新的在上面，AI 當初寫的留著，講清楚是那時候寫的
  const card = p.locator('#pretrip .info', { hasText: '天氣' }).first(); await expect(card).toContainText(`${short(after(1))} 到 ${short(after(3))}，16–24°C。${short(after(2))} 10:00–13:00 降雨機率 70%。`); await expect(card).toContainText('排行程的時候寫的'); await expect(card).toContainText(trip.preTrip.weather.summary);
  await line(p, 2).getByRole('button', { name: '請 AI 避開下雨' }).click(); await expect(p.locator('.log .user').last()).toContainText('第 2 天 10:00–13:00 降雨機率 70%，排在戶外的換到不下雨的時段，或換成附近室內的。都在室內就不用改'); await idle(p); await tab(p, '行程'); await expect(line(p, 2)).toContainText('70%'); await expect(line(p, 2).getByRole('button')).toHaveCount(0);
  expect(asked).toBe(1); await again(p); await p.unroute('**/api/sky'); await p.route('**/api/sky', r => { asked++; return r.abort(); }); await p.locator('.home .open').first().click(); await tab(p, '行程'); await expect(line(p, 2)).toContainText('10:00–13:00 降雨機率 70%'); await expect(line(p, 2).getByRole('button')).toHaveCount(0); expect(asked, '剛查過的不用再查').toBe(1);
  // 隔天才又打開，可是沒有網路：看得到上次的，也看得出是哪天的
  await p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('tpw:sky:'))!, x = JSON.parse(localStorage.getItem(k)!); for (const s of Object.values<{ at: number }>(x.sky)) s.at -= 86400_000; localStorage.setItem(k, JSON.stringify(x)); }); await p.reload(); await tab(p, '行程'); await expect(line(p, 2)).toContainText('10:00–13:00'); await expect(line(p, 1).getByRole('link')).toHaveText(`${short(after(-1))} 更新`); await expect.poll(() => asked).toBe(2);
  // 刪掉行程，這台就不留
  await fresh(p); await erase(p); await p.reload(); await expect(p.locator('.home')).toBeVisible(); expect(await p.evaluate(() => Object.keys(localStorage).filter(x => x.startsWith('tpw:sky:')))).toEqual([]); expect(errors).toEqual([]);
});
test('晚一點才到：在讀的那一行不動；還早的不講幾點、不催；太遠的、範例都不查', async ({ page: p }) => {
  const errors = await quiet(p); let go = () => {}; const held = new Promise<void>(ok => { go = ok; }); let asked = 0; await p.route('**/api/sky', async r => { asked++; await held; await r.continue(); }); await p.addInitScript(() => addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>.scroll-y{overflow-anchor:none!important}</style>')));
  await bring(p, from(1)); await expect(p.locator('.stop').first()).toBeVisible(); await p.locator('#s3-2').evaluate(e => e.scrollIntoView({ block: 'start' })); await p.waitForTimeout(200); const y = () => p.locator('#s3-2').evaluate(e => Math.round(e.getBoundingClientRect().top)), was = await y(); await expect(p.locator('.sky')).toHaveCount(0); go(); await expect(p.locator('.sky').first()).toBeAttached(); expect(Math.abs((await y()) - was)).toBeLessThanOrEqual(1);
  await fresh(p); await bring(p, from(9)); await expect(line(p, 1)).toContainText('16–24°C，降雨機率 10%，還會再變'); const n = asked; await fresh(p); await bring(p, from(40)); await expect(p.locator('.stop').first()).toBeVisible(); await p.waitForTimeout(300); await expect(p.locator('.sky')).toHaveCount(0);
  await fresh(p); await p.locator('.home section', { hasText: '範例' }).locator('.open').first().click(); await tab(p, '行程'); await p.waitForTimeout(300); await expect(p.locator('.sky')).toHaveCount(0); expect(asked).toBe(n); expect(errors).toEqual([]);
});

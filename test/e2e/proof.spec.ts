// 每一站幾點開，是哪裡查來的：行程頁上寫得出來，檢查面板照實講幾處對過、幾處要自己看一下。先 npm run build。
import { expect, test, type Page } from '@playwright/test';
import { again, ask, device, done, HOME, idle, plan, quiet, tab, trip } from './helpers.ts';

const box = (p: Page) => p.locator('.sheet'), undo = (p: Page) => box(p).getByRole('button', { name: '復原' }), chip = (p: Page) => p.locator('.bar .act'), /** 要他看一下的那一列：下面有兩顆小按鈕 */ line = (p: Page, name: string) => box(p).locator('.says li:has(.picks)', { hasText: name }), stop = (p: Page, name: string) => p.locator('.stop', { hasText: name });
/** 讀一份以前的行程進來：存的時候還沒有「哪裡查來的」這回事 */
const bring = async (p: Page, t: unknown = trip) => { await p.goto(HOME); await p.locator('#file').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(t)) }); await tab(p, '行程'); };

test('剛排好的：對過的寫哪天、跟誰對的，點得開；不一樣的兩邊都寫；沒根據的講還沒確認，點了就到那一處', async ({ page: p }) => {
  const errors = await quiet(p); await p.goto(HOME); await plan(p); await idle(p); await tab(p, '行程');
  const ok = stop(p, '赤崁樓').locator('.src'); await expect(ok).toHaveText(/^\d+\/\d+ 跟地圖對過$/); await expect(ok).toHaveAttribute('href', /^https:\/\/www\.openstreetmap\.org\/way\/\d+$/); await expect(ok).toHaveAttribute('rel', 'noopener');
  await expect(p.locator('.side .card', { hasText: '莉莉水果店' }).locator('.src')).toHaveText(/^地圖上寫 11:00–23:00，週三休（\d+\/\d+ 查的）$/); await expect(stop(p, '神農街').locator('.src')).toHaveCount(0); await expect(chip(p)).toHaveText('4 處待確認');
  // 說多少就是多少：對過的幾處，剩下的一處一處列，不說「都對過了」
  await stop(p, '安平樹屋').getByRole('button', { name: '還沒確認' }).click(); await expect(line(p, '安平樹屋')).toBeFocused(); await expect(line(p, '安平樹屋')).toBeInViewport({ ratio: 1 }); await expect(box(p)).toContainText('10 處跟地圖對過'); await expect(box(p)).not.toContainText('都對過了'); await expect(line(p, '周氏蝦捲')).toContainText('第 2 天，午餐'); await expect(box(p).getByRole('button', { name: /去地圖上查/ })).toHaveCount(0, { timeout: 1000 });
  await expect(line(p, '安平樹屋').getByRole('link', { name: '去查' })).toHaveAttribute('href', /^https:\/\/www\.google\.com\/search\?q=.+%E7%87%9F%E6%A5%AD%E6%99%82%E9%96%93$/);
  // 照地圖改、確認過了，一路按下去都反悔得了；按完焦點到下一列，用鍵盤的人不用從頭走
  await expect(undo(p)).toHaveCount(0); await line(p, '莉莉水果店').getByRole('button', { name: '照地圖改' }).click(); await expect(box(p)).toContainText('11 處跟地圖對過'); await expect(line(p, '莉莉水果店')).toHaveCount(0); await expect(line(p, '藍晒圖').getByRole('button', { name: '照地圖改' })).toBeFocused();
  await line(p, '周氏蝦捲').getByRole('button', { name: '確認過了' }).click(); await expect(box(p)).toContainText('11 處跟地圖對過，1 處確認過'); await undo(p).click(); await expect(line(p, '周氏蝦捲')).toBeVisible(); await expect(line(p, '莉莉水果店')).toHaveCount(0); await undo(p).click(); await expect(line(p, '莉莉水果店')).toContainText('這裡寫 11:00–22:00，週三休'); await expect(undo(p)).toBeDisabled(); await expect(p.locator('.toast')).toHaveCount(0);
  await line(p, '藍晒圖').getByRole('button', { name: '不用改' }).click(); await line(p, '莉莉水果店').getByRole('button', { name: '照地圖改' }).click(); await line(p, '安平樹屋').getByRole('button', { name: '確認過了' }).click(); await line(p, '周氏蝦捲').getByRole('button', { name: '確認過了' }).click();
  await expect(box(p).locator('h2')).toHaveText('沒有衝突'); await expect(box(p)).toContainText('11 處跟地圖對過，3 處確認過'); await done(p); await expect(chip(p)).toHaveClass(/ok/); await expect(stop(p, '藍晒圖').locator('.src')).toHaveText(/確認過$/); await expect(p.locator('.side .card', { hasText: '莉莉水果店' })).toContainText('11:00–23:00，週三休');
  await again(p); await p.locator('.home .open').first().click(); await tab(p, '行程'); await expect(chip(p)).toHaveText('沒有衝突'); expect(errors).toEqual([]);
});
test('以前排的：老實說 14 處都還沒確認；按一下就去地圖上查，面板關掉照樣查，查過的不再查', async ({ page: p }) => {
  const errors = await quiet(p), asked: string[][] = []; let wait = 0; await p.route('**/api/proof', async r => { asked.push(r.request().postDataJSON().list.map((x: { name: string }) => x.name)); await new Promise(ok => setTimeout(ok, wait)); await r.continue(); }); await bring(p);
  await expect(chip(p)).toHaveText('14 處待確認'); await chip(p).click(); await expect(box(p)).not.toContainText('對過'); wait = 400; await box(p).getByRole('button', { name: '去地圖上查這 14 處' }).click(); await expect(box(p)).toContainText('正在查 1／14'); await expect(box(p).getByRole('button', { name: /正在查/ })).toBeDisabled(); await done(p);
  await expect(chip(p)).toHaveText('4 處待確認'); expect(asked.map(a => a.length)).toEqual([4, 4, 4, 2]); expect(new Set(asked.flat()).size).toBe(14); await expect(stop(p, '林百貨').locator('.src')).toHaveText(/跟地圖對過$/); await chip(p).click(); await expect(box(p).getByRole('button', { name: /去地圖上查|正在查/ })).toHaveCount(0);
  await p.reload(); await tab(p, '行程'); await expect(chip(p)).toHaveText('4 處待確認'); expect(errors).toEqual([]);
});
test('地圖說那天沒開：是衝突，請 AI 修的時候會講；自己確認過有開，就不再擋', async ({ page: p }) => {
  await quiet(p); await bring(p, { title: '台南一天', destination: '台南', startDate: '2027-03-17', days: [{ slots: [{ name: '奇美博物館', time: '10:00–12:00', lat: 22.9346, lng: 120.2261, period: 'morning', review: '看雕塑', openingHours: '09:30–17:30', closedDays: '無休' }] }] });
  await chip(p).click(); await box(p).getByRole('button', { name: '去地圖上查這 1 處' }).click(); const bad = box(p).locator('.says li', { hasText: '第 1 天「奇美博物館」排在 2027-03-17（週三），但地圖上寫「09:30–17:30，週三休」，那天沒開' }); await expect(bad).toBeVisible(); await expect(box(p).locator('h2')).toHaveText('1 處衝突'); await expect(box(p).getByText('待確認')).toHaveCount(0);
  await expect(bad.getByRole('link', { name: '去查' })).toBeVisible(); await bad.getByRole('button', { name: '確認過有開' }).click(); await expect(bad).toHaveCount(0); await undo(p).click(); await expect(bad).toBeVisible();
  await box(p).getByRole('button', { name: '請 AI 修' }).click(); await expect(p.locator('.log .user').last()).toContainText('但地圖上寫「09:30–17:30，週三休」，那天沒開');
});
test('那天還在整修：講哪天到哪天，按一下就看那一頁怎麼寫', async ({ page: p }) => {
  const url = 'https://www.example.com/closed', name = '奇美博物館'; await quiet(p); await p.route('**/api/proof', r => r.fulfill({ json: { proof: { [name]: { from: 'osm', on: '2027-01-01', hours: 'Mo-Su 09:30-17:30', ref: 'way/1', shut: ['2026-11-09', '2027-10-31', url, '2026/11/9 到 2027 年 10 月暫停開放'] } } } }));
  await bring(p, { title: '台南一天', destination: '台南', startDate: '2027-03-17', days: [{ slots: [{ name, time: '10:00–12:00', lat: 22.9346, lng: 120.2261, period: 'morning', review: '看雕塑', openingHours: '09:30–17:30', closedDays: '無休' }] }] }); await chip(p).click(); await box(p).getByRole('button', { name: '去地圖上查這 1 處' }).click();
  const bad = box(p).locator('.says li', { hasText: `第 1 天「${name}」排在 2027-03-17（週三），但網頁上寫「2026/11/9 到 2027 年 10 月暫停開放」。換一個點` }); await expect(bad.getByRole('link', { name: '看那一頁' })).toHaveAttribute('href', url); await expect(bad.getByRole('link', { name: '看那一頁' })).toHaveAttribute('rel', 'noopener'); await done(p);
  const src = stop(p, name).locator('.src'); await expect(src).toHaveText('網頁上寫「2026/11/9 到 2027 年 10 月暫停開放」'); await expect(src).toHaveClass(/\boff\b/); await expect(src).toHaveAttribute('href', url); await chip(p).click(); await bad.getByRole('button', { name: '確認過有開' }).click(); await expect(bad).toHaveCount(0);
});
test('觀光署寫著暫停開放的：打開就看得到，自己一段，講怎麼寫、哪天更新的；說有開就不再提，也能請 AI 換掉', async ({ page: p }) => {
  const errors = await quiet(p); await bring(p, { title: '台南一天', destination: '台南', startDate: '2027-03-17', days: [{ slots: [{ name: '河樂廣場', time: '09:00–10:00', lat: 22.9969, lng: 120.1966, period: 'morning', review: '踩水' }, { name: '蚵灰窯文化館', time: '11:00–12:00', lat: 22.9981, lng: 120.1584, period: 'noon', review: '看窯' }] }] });
  // 廣場沒有幾點開，不用按「去地圖上查」也會講；行程頁上那一行按了直接到那一列
  const says = /^觀光署的資料寫「暫停開放」（\d{4}\/\d+\/\d+ 更新）$/, src = stop(p, '河樂廣場').locator('.src'); await expect(chip(p)).toHaveText('1 處可能沒開'); await expect(src).toHaveText(says); await expect(src).toHaveClass(/\boff\b/); await expect(src).toHaveCSS('text-align', 'left'); await src.click();
  await expect(box(p).getByRole('heading', { name: '可能沒開，去之前先確認' })).toBeVisible(); await expect(line(p, '河樂廣場').getByText(says)).toBeVisible(); await expect(line(p, '河樂廣場')).toBeFocused(); await expect(line(p, '河樂廣場').getByRole('link', { name: '去查' })).toHaveAttribute('href', new RegExp(encodeURIComponent('暫停開放')));
  // 地圖沒寫幾點開的，照觀光署的補上。它沒寫哪天休，就說沒寫，不能說天天開
  await box(p).getByRole('button', { name: '去地圖上查這 1 處' }).click(); await expect(line(p, '蚵灰窯文化館')).toContainText('10:00–18:00，公休日待確認'); await expect(line(p, '蚵灰窯文化館').getByRole('link', { name: /^觀光署寫 10:00–18:00，沒寫公休日（\d{4}\/\d+\/\d+ 更新）$/ })).toHaveAttribute('href', 'https://www.example.com/kiln');
  // 他說有開：不再提，反悔就回來
  const sure = line(p, '河樂廣場').getByRole('button', { name: '確認過有開' }); await sure.click(); await expect(box(p).getByRole('heading', { name: '可能沒開，去之前先確認' })).toBeHidden(); await undo(p).click(); await expect(sure).toBeVisible();
  // 關掉再開：沒有網路也還在。請 AI 換掉，講的是哪一站、怎麼寫的
  await done(p); await p.route('**/api/tour', r => r.abort()); await p.reload(); await tab(p, '行程'); await expect(chip(p)).toHaveText('1 處可能沒開'); await chip(p).click(); await box(p).getByRole('button', { name: '請 AI 換掉' }).click(); await expect(p.locator('.log .user').last()).toContainText('幫我把可能沒開的換成別的'); await expect(p.locator('.log .user').last()).toContainText('「河樂廣場」觀光署的資料寫「暫停開放」'); await idle(p);
  expect(errors.filter(e => !/api\/tour|Failed to load/.test(e))).toEqual([]);
});
test('地圖沒有回應：講一句，還是「待確認」，等一下可以再查', async ({ page: p }) => {
  await quiet(p); let down = true; await p.route('**/api/proof', r => (down ? r.fulfill({ json: { proof: {} } }) : r.continue())); await bring(p); await chip(p).click(); const go = box(p).getByRole('button', { name: '去地圖上查這 14 處' }); await go.click();
  await expect(p.locator('.toast')).toHaveText('地圖現在沒有回應，等一下再查'); await expect(go).toBeEnabled(); down = false; await go.click(); await expect(box(p).locator('h2')).toHaveText('4 處待確認');
});
test('自己加一站：從地圖上挑的，幾點開就有根據；範例不催人去確認', async ({ page: p }) => {
  await quiet(p); await p.goto(HOME); await p.locator('.home section', { hasText: '範例' }).locator('.open').first().click(); await tab(p, '行程'); await expect(chip(p)).toHaveText('沒有衝突'); await expect(p.locator('.src')).toHaveCount(0);
  await bring(p, { ...trip, days: [trip.days[0]] }); await p.getByRole('button', { name: '自己排' }).first().click(); await p.getByLabel('加一站').fill('奇美博物館'); await p.getByRole('button', { name: '找地點' }).click(); await p.locator('.hits button', { hasText: '臺南市' }).click(); await done(p);
  await expect(stop(p, '奇美博物館').locator('.src')).toHaveText(/跟地圖對過$/); await expect(stop(p, '赤崁樓').locator('.src')).toHaveText('還沒確認');
});
test('AI 正在改的時候不顯示、不能按；電腦、深色、字放到最大，都不會撐破', async ({ browser }) => {
  for (const at of [{ width: 1280, height: 800 }, { width: 320, height: 568 }, { width: 740, height: 360 }]) {
    const { c, p, errors } = await device(browser, HOME, at); await p.emulateMedia({ colorScheme: 'dark' }); await plan(p); if (at.width < 900) await tab(p, '行程'); await expect(p.locator('.stop').first()).toBeVisible(); await expect(p.locator('.src')).toHaveCount(0); await idle(p); await expect(stop(p, '赤崁樓').locator('.src')).toBeVisible();
    await p.addStyleTag({ content: 'html{font-size:200%!important}' }); await chip(p).click(); await expect(line(p, '藍晒圖')).toBeVisible(); expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(at.width); expect(await box(p).evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0); expect(errors).toEqual([]); await c.close();
  }
});

import { expect, test, type Page } from '@playwright/test';
import { ask, cards, device, fresh, HOME, idle, quiet, signUp, stored, tab } from './helpers.ts';

// 先問再排：說一句話，先把日期、人數、步調問完才動手
const quiz = (p: Page) => p.locator('.quiz'), of = (p: Page, q: string) => quiz(p).getByRole('group', { name: q, exact: true }), chip = (p: Page, q: string, name: string) => of(p, q).getByRole('button', { name, exact: true }), go = (p: Page) => quiz(p).getByRole('button', { name: '開始排' }).click();
const labels = (p: Page) => quiz(p).locator('.field').evaluateAll(a => a.map(x => x.getAttribute('aria-label')));
/** 送給主機的東西 */
const watch = (p: Page) => { const sent: any[] = []; p.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/chat')) sent.push(r.postDataJSON()); }); return sent; };

test('說「我想去台南玩」：先問日期、天數、幾個人、跟誰、步調，選好才開始寫', async ({ page }) => {
  const errors = await quiet(page), sent = watch(page); await page.goto(HOME); await ask(page, '我想去台南玩'); await expect(quiz(page)).toBeVisible();
  expect(await labels(page)).toEqual(['哪天出發', '幾天', '幾個人', '跟誰去', '步調']); await expect(quiz(page).locator('.known')).toContainText('台南'); await expect(page.locator('.log .bot').first()).toHaveText('再問你幾件事，就開始排。'); expect(sent, '還沒問完，不能先叫 AI').toHaveLength(0);
  // 每一顆都好按、字不會擠出去，開始排一直看得到
  expect(await quiz(page).locator('button, label.chip').evaluateAll(a => a.map(x => x.getBoundingClientRect()).filter(r => r.height < 43.5 || r.width < 38 || r.right > innerWidth).length)).toBe(0); await expect(quiz(page).getByRole('button', { name: '開始排' })).toBeInViewport();
  await of(page, '哪天出發').getByLabel('出發日').fill('2027-03-12'); await expect(of(page, '哪天出發')).toContainText('3/12（五）'); await chip(page, '幾天', '3').click(); await chip(page, '跟誰去', '另一半').click(); await expect(chip(page, '幾個人', '2'), '兩個人不用再點一次').toHaveAttribute('aria-pressed', 'true'); await of(page, '步調').getByRole('button', { name: /輕鬆/ }).click(); await expect(quiz(page)).not.toContainText('沒選的');
  await go(page); await expect(quiz(page)).toHaveCount(0); await expect(page.locator('.log .user').last()).toHaveText('去台南，3/12（五）出發，3 天，2 個人，跟另一半，步調輕鬆。'); await expect(page.locator('.grow li'), '第一刻就知道要排幾天').toHaveCount(3); await idle(page);
  expect(sent).toHaveLength(1); expect(sent[0].trip).toEqual(expect.objectContaining({ days: [], startDate: '2027-03-12', brief: { days: 3, people: 2, who: ['另一半'], pace: '輕鬆' } }));
  // 之後想改，同一組選項在行程頁也有；改了才會出現那顆按鈕
  await tab(page, '行程'); await expect(cards(page)).toHaveCount(9); await page.getByRole('button', { name: '改日期、人數、步調' }).click(); const sheet = page.locator('.sheet'); await expect(sheet.getByRole('button', { name: /輕鬆/ })).toHaveAttribute('aria-pressed', 'true'); await expect(sheet.locator('.btn.main')).toHaveCount(0);
  await sheet.getByRole('button', { name: /緊湊/ }).click(); await sheet.getByRole('button', { name: '請 AI 照這樣調' }).click(); await idle(page); expect(sent[1].messages.at(-1).parts[0].text).toBe('改成2 個人，跟另一半，步調緊湊，整趟照這樣調一下'); expect(sent[1].trip.brief.pace).toBe('緊湊'); expect(errors).toEqual([]);
});
test('已經講過的不再問；用打字回答也行；問問題的時候卡片留著', async ({ page }) => {
  const sent = watch(page); await page.goto(HOME); await ask(page, '跟朋友去花蓮三天，輕鬆一點'); expect(await labels(page)).toEqual(['哪天出發', '幾個人', '跟誰去']); await expect(chip(page, '跟誰去', '朋友')).toHaveAttribute('aria-pressed', 'true');
  await ask(page, '你會做什麼？'); await idle(page); await expect(page.locator('.log')).toContainText('先說要去哪'); await expect(quiz(page)).toBeVisible(); expect(sent[0].trip).toBeNull();
  await ask(page, '3/12 出發，四個人'); await expect(quiz(page)).toHaveCount(0); await idle(page); expect(sent[1].trip).toEqual(expect.objectContaining({ startDate: expect.stringMatching(/-03-12$/), brief: { days: 3, people: 4, who: ['朋友'], pace: '輕鬆' } }));
  // 都講了、或說不用問，就不要攔他
  await fresh(page); await ask(page, '台南三天，其他你決定'); await expect(page.locator('.wait')).toBeVisible(); await expect(quiz(page)).toHaveCount(0); expect(sent[2].trip.brief).toEqual({ days: 3, guess: true });
});
test('一個都不選也能排；沒說去哪會再問一次；復原之後卡片還在，選過的也在', async ({ page }) => {
  const sent = watch(page); await page.goto(HOME); await ask(page, '幫我排行程'); expect((await labels(page))[0]).toBe('想去哪'); await ask(page, '兩個人，三天'); await expect(page.locator('.log')).toContainText('記下了。想去哪？'); expect(sent).toHaveLength(0); await expect(quiz(page)).toHaveCount(1);
  await of(page, '想去哪').getByRole('textbox').fill('台南'); await chip(page, '哪天出發', '還沒決定').click(); await expect(of(page, '哪天出發')).toContainText('先抓'); await go(page); await idle(page); await expect(page.locator('.log .user').last()).toContainText('去台南，日期還沒定，先抓'); expect(sent[0].trip.brief).toEqual({ days: 3, people: 2, guess: true });
  await page.getByRole('button', { name: '復原' }).click(); await expect(quiz(page)).toBeVisible(); await expect(of(page, '想去哪').getByRole('textbox')).toHaveValue('台南'); await go(page); await idle(page); expect(sent).toHaveLength(2);
});
test('問到一半重新整理、按到上一頁：題目和選過的都還在；天數打太多會講', async ({ page }) => {
  await page.goto(HOME); await ask(page, '我想去台南玩'); await chip(page, '幾天', '4').click(); await chip(page, '幾個人', '更多人').click(); await of(page, '幾個人').getByLabel('幾個人').fill('8'); await chip(page, '跟誰去', '同事').click(); await page.reload();
  await expect(chip(page, '幾天', '4')).toHaveAttribute('aria-pressed', 'true'); await expect(of(page, '幾個人').getByLabel('幾個人')).toHaveValue('8'); await expect(chip(page, '跟誰去', '同事')).toHaveAttribute('aria-pressed', 'true'); await expect(page.locator('.log .user')).toHaveText('我想去台南玩');
  await page.goBack(); await expect(page.locator('.home')).toBeVisible(); await expect(page.locator('#list')).toHaveCount(0); await page.goForward(); await expect(chip(page, '幾天', '4')).toHaveAttribute('aria-pressed', 'true'); await expect(chip(page, '跟誰去', '同事')).toHaveAttribute('aria-pressed', 'true');
  await chip(page, '幾天', '更多天').click(); const days = of(page, '幾天').getByLabel('幾天'); await days.fill('60'); await expect(of(page, '幾天')).toContainText('最多 40 天'); await days.press('Enter'); await expect(days).toHaveValue('40');
});
test('條件只給一起編的人：分享頁、複製出去的都沒有', async ({ browser }) => {
  const a = await device(browser); await signUp(a.p, '小明'); await ask(a.p, '台南三天，我老婆懷孕'); await go(a.p); await idle(a.p); await stored(a.p); await a.p.getByRole('button', { name: '分享', exact: true }).click(); await a.p.getByRole('button', { name: '產生連結' }).first().click();
  const url = await a.p.locator('.lk input').first().inputValue(), html = await (await a.p.request.get(url)).text(); expect(html).toContain('赤崁樓'); expect(html).not.toMatch(/懷孕|brief/);
  const copy = await a.p.request.get(`${HOME}api/copy/${url.split('/').pop()}`); expect((await copy.json()).trip.brief).toBeUndefined(); const mine = await a.p.evaluate(() => JSON.parse(localStorage[Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!]).trip.brief); expect(mine.care).toEqual(['懷孕']); await a.c.close();
});
test('題目全打開也只有對話那塊在捲：整頁不會被撐高，輸入框不會跑掉', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 }); await page.goto(HOME); await ask(page, '我想去台南玩'); await quiz(page).getByRole('button', { name: '交通、預算、想玩的' }).click(); await of(page, '要注意的').getByRole('textbox').fill('吃素');
  expect(await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollTop])).toEqual([0, 0]); await expect(page.locator('#msg')).toBeInViewport();
});
test('電腦、小螢幕：不會左右捲，鍵盤也能選', async ({ page }) => {
  for (const [width, height] of [[1280, 800], [320, 568]] as const) {
    await page.setViewportSize({ width, height }); await page.goto(HOME); await page.evaluate(() => sessionStorage.clear()); await page.goto(HOME); await ask(page, '下個月想去玩'); await expect(quiz(page)).toBeVisible(); await quiz(page).getByRole('button', { name: '交通、預算、想玩的' }).click();
    expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, Math.max(...[...document.querySelectorAll('.quiz *')].map(e => e.getBoundingClientRect().right)) - document.querySelector('.quiz')!.getBoundingClientRect().right].every(x => x < 1)), String(width)).toBe(true);
    await chip(page, '預算', '省一點').focus(); await page.keyboard.press('Enter'); await expect(chip(page, '預算', '省一點')).toHaveAttribute('aria-pressed', 'true'); await of(page, '想去哪').getByRole('textbox').fill('花蓮'); await page.keyboard.press('Enter'); await expect(quiz(page), 'Enter 是打完了，不是送出').toBeVisible();
  }
});

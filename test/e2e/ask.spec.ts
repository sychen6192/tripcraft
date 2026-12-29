import { expect, test, type Page } from '@playwright/test';
import { ask, cards, device, fresh, HOME, idle, quiet, signUp, stored, tab } from './helpers.ts';

// 先問再排：說一句話，先把日期、人數、步調問完才動手
const quiz = (p: Page) => p.locator('.quiz'), of = (p: Page, q: string) => quiz(p).getByRole('group', { name: q, exact: true }), chip = (p: Page, q: string, name: string) => of(p, q).getByRole('button', { name, exact: true }), menu = (p: Page, q: string) => quiz(p).getByRole('combobox', { name: q, exact: true }), day = (p: Page) => quiz(p).locator('input[type=date]'), go = (p: Page) => quiz(p).getByRole('button', { name: '開始排' }).click();
const labels = (p: Page) => quiz(p).locator('.fr>span:first-child').evaluateAll(a => a.map(x => x.firstChild!.textContent));
/** 太小、或跑到螢幕外面的。圓鈕看起來 34 高，按得到的範圍（::after）比較大 */
const small = (p: Page) => quiz(p).locator('button,label').evaluateAll(a => a.map(x => { const r = x.getBoundingClientRect(), s = getComputedStyle(x, '::after'); return [x.textContent, r.width, s.position === 'absolute' && s.content !== 'none' ? r.height - parseFloat(s.top) - parseFloat(s.bottom) : r.height, r.right] as const; }).filter(r => r[1] < 38 || r[2] < 43.5 || r[3] > innerWidth));
/** 送給主機的東西 */
const watch = (p: Page) => { const sent: any[] = []; p.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/chat')) sent.push(r.postDataJSON()); }); return sent; };

test('說「我想去台南玩」：先問日期、天數、幾個人、跟誰、步調，選好才開始寫', async ({ page }) => {
  const errors = await quiet(page), sent = watch(page); await page.goto(HOME); await ask(page, '我想去台南玩'); await expect(quiz(page)).toBeVisible();
  expect(await labels(page)).toEqual(['哪天出發', '幾天', '幾個人', '跟誰去', '步調']); await expect(quiz(page).locator('.known')).toContainText('台南'); await expect(page.locator('.log .bot').first()).toHaveText('再問你幾件事，就開始排。'); expect(sent, '還沒問完，不能先叫 AI').toHaveLength(0);
  // 每一顆都好按、字不會擠出去，開始排一直看得到
  expect(await small(page)).toEqual([]); await expect(quiz(page).getByRole('button', { name: '開始排' })).toBeInViewport();
  await day(page).fill('2027-03-12'); await expect(of(page, '哪天出發')).toContainText('3/12（五）'); await menu(page, '幾天').selectOption('3'); await chip(page, '跟誰去', '另一半').click(); await expect(menu(page, '幾個人'), '兩個人不用再選一次').toHaveValue('2'); await chip(page, '步調', '輕鬆').click(); await expect(of(page, '步調')).toContainText('一天 2、3 站'); await expect(quiz(page)).not.toContainText('沒選的');
  await go(page); await expect(quiz(page)).toHaveCount(0); await expect(page.locator('.log .user').last()).toHaveText('去台南，3/12（五）出發，3 天，2 個人，跟另一半，步調輕鬆。'); await expect(page.locator('.grow li'), '第一刻就知道要排幾天').toHaveCount(3); await idle(page);
  expect(sent).toHaveLength(1); expect(sent[0].trip).toEqual(expect.objectContaining({ days: [], startDate: '2027-03-12', brief: { days: 3, people: 2, who: ['另一半'], pace: '輕鬆' } }));
  // 之後想改，同一組選項在行程頁也有；改了才會出現那顆按鈕
  await tab(page, '行程'); await expect(cards(page)).toHaveCount(9); await page.getByRole('button', { name: '改日期、人數、步調' }).click(); const sheet = page.locator('.sheet'); await expect(sheet.getByRole('button', { name: '輕鬆' })).toHaveAttribute('aria-pressed', 'true'); await expect(sheet.locator('.btn.main')).toHaveCount(0);
  await sheet.getByRole('button', { name: '緊湊' }).click(); await sheet.getByRole('button', { name: '請 AI 照這樣調' }).click(); await idle(page); expect(sent[1].messages.at(-1).parts[0].text).toBe('改成2 個人，跟另一半，步調緊湊，整趟照這樣調一下'); expect(sent[1].trip.brief.pace).toBe('緊湊'); expect(errors).toEqual([]);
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
  await quiz(page).getByLabel('想去哪').fill('台南'); await expect(of(page, '哪天出發')).toContainText('沒選就先抓'); await expect(quiz(page)).toContainText('沒選的 AI 幫你決定'); await go(page); await idle(page); await expect(page.locator('.log .user').last()).toContainText('去台南，日期還沒定，先抓'); expect(sent[0].trip.brief).toEqual({ days: 3, people: 2, guess: true });
  await page.getByRole('button', { name: '復原' }).click(); await expect(quiz(page)).toBeVisible(); await expect(quiz(page).getByLabel('想去哪')).toHaveValue('台南'); await go(page); await idle(page); expect(sent).toHaveLength(2);
});
test('問到一半重新整理、按到上一頁：題目和選過的都還在；講過的按「改」就能重選', async ({ page }) => {
  const kept = async () => { await expect(menu(page, '幾天')).toHaveValue('4'); await expect(menu(page, '幾個人')).toHaveValue('8'); await expect(chip(page, '跟誰去', '同事')).toHaveAttribute('aria-pressed', 'true'); };
  await page.goto(HOME); await ask(page, '我想去台南玩'); await menu(page, '幾天').selectOption('4'); await menu(page, '幾個人').selectOption('8'); await chip(page, '跟誰去', '同事').click(); await page.reload(); await kept(); await expect(page.locator('.log .user')).toHaveText('我想去台南玩');
  await page.goBack(); await expect(page.locator('.home')).toBeVisible(); await expect(page.locator('#list')).toHaveCount(0); await page.goForward(); await kept();
  await quiz(page).getByRole('button', { name: '改', exact: false }).first().click(); await expect(quiz(page).getByLabel('想去哪')).toHaveValue('台南'); await quiz(page).getByLabel('想去哪').fill('高雄'); await kept(); await go(page); await expect(page.locator('.log .user').last()).toHaveText(/^去高雄，日期還沒定，先抓 .+出發，4 天，8 個人，跟同事。其他你決定。$/);
});
test('條件只給一起編的人：分享頁、複製出去的都沒有', async ({ browser }) => {
  const a = await device(browser); await signUp(a.p, '小明'); await ask(a.p, '台南三天，我老婆懷孕'); await go(a.p); await idle(a.p); await stored(a.p); await a.p.getByRole('button', { name: '分享', exact: true }).click(); await a.p.getByRole('button', { name: '產生連結' }).first().click();
  const url = await a.p.getByLabel('給別人看的連結').inputValue(), html = await (await a.p.request.get(url)).text(); expect(html).toContain('赤崁樓'); expect(html).not.toMatch(/懷孕|brief/);
  const copy = await a.p.request.get(`${HOME}api/copy/${url.split('/').pop()}`); expect((await copy.json()).trip.brief).toBeUndefined(); const mine = await a.p.evaluate(() => JSON.parse(localStorage[Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!]).trip.brief); expect(mine.care).toEqual(['懷孕']); await a.c.close();
});
test('題目全打開也只有對話那塊在捲：整頁不會被撐高，輸入框不會跑掉', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 }); await page.goto(HOME); await ask(page, '我想去台南玩'); await quiz(page).getByRole('button', { name: '交通、預算、想玩的' }).click(); await quiz(page).getByLabel('要注意的').fill('吃素');
  expect(await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollTop])).toEqual([0, 0]); await expect(page.locator('#msg')).toBeInViewport();
});
test('電腦、小螢幕：不會左右捲，鍵盤也能選', async ({ page }) => {
  for (const [width, height] of [[1280, 800], [320, 568]] as const) {
    await page.setViewportSize({ width, height }); await page.goto(HOME); await page.evaluate(() => sessionStorage.clear()); await page.goto(HOME); await ask(page, '下個月想去玩'); await expect(quiz(page)).toBeVisible(); await quiz(page).getByRole('button', { name: '交通、預算、想玩的' }).click();
    expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, Math.max(...[...document.querySelectorAll('.quiz *')].map(e => e.getBoundingClientRect().right)) - document.querySelector('.quiz')!.getBoundingClientRect().right].every(x => x < 1)), String(width)).toBe(true);
    await menu(page, '預算').selectOption('省一點'); await chip(page, '想多排一點', '夜景').focus(); await page.keyboard.press('Enter'); await expect(chip(page, '想多排一點', '夜景')).toHaveAttribute('aria-pressed', 'true'); await quiz(page).getByLabel('想去哪').fill('花蓮'); await page.keyboard.press('Enter'); await expect(quiz(page), 'Enter 是打完了，不是送出').toBeVisible();
  }
});

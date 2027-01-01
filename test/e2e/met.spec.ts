// 他講的條件有沒有照做：排完程式對一次，沒照做的 AI 自己改；改不了的寫在檢查面板，他可以說這樣就好、改條件、再請 AI 改。先 npm run build。
import { expect, test, type Page } from '@playwright/test';
import { ask, device, done, HOME, idle, plan, quiet, tab, trip } from './helpers.ts';

const box = (p: Page) => p.locator('.sheet'), chip = (p: Page) => p.locator('.bar .act'), /** 哪一項條件那一列 */ term = (p: Page, name: string) => box(p).locator('.says li').filter({ has: p.locator('b', { hasText: new RegExp(`^${name}`) }) }), /** 幾項條件沒照做 */ bad = (p: Page) => box(p).locator('.says li:has(.dot-lack):has(button:text-is("這樣就好"))');
const watch = (p: Page) => { const sent: any[] = []; p.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/chat')) sent.push(r.postDataJSON()); }); return sent; };
/** 讀一份帶著條件的行程進來 */
const bring = async (p: Page, brief: object) => { await p.goto(HOME); await p.locator('#file').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...trip, brief })) }); await tab(p, '行程'); await chip(p).click(); };
const says = (p: Page) => p.locator('.log .user').last();

test('講了膝蓋不好、吃素、一定要去哪：排完對一次，走太遠的 AI 自己改，改不了的列出來', async ({ page: p }) => {
  const errors = await quiet(p), sent = watch(p); await p.goto(HOME); await plan(p, '台南三天，帶我媽，她膝蓋不好、吃素，一定要去林百貨和奇美博物館'); await idle(p);
  expect(sent).toHaveLength(1); expect(sent[0].trip.brief).toEqual(expect.objectContaining({ who: ['長輩'], care: ['膝蓋不好', '吃素'], must: ['林百貨', '奇美博物館'] })); await expect(p.locator('.log .bot').last()).toContainText('走比較遠的都改成坐車了。'); await tab(p, '行程'); await expect(chip(p)).toHaveText('2 項沒照做'); await chip(p).click();
  await expect(box(p).locator('h2')).toHaveText('2 項沒照做'); await expect(bad(p)).toHaveCount(2); await expect(term(p, '要有奇美博物館')).toContainText('還沒排進去'); await expect(term(p, '吃素')).toContainText('第 3 天午餐「葉家小卷米粉」寫的都是葷的'); await expect(term(p, '帶長輩、膝蓋不好').locator('.dot-ok')).toHaveCount(1); await expect(term(p, '帶長輩、膝蓋不好')).toContainText('站跟站之間都不是用走的'); await expect(term(p, '要有林百貨')).toContainText('第 1 天');
  // 看過說這樣就好：不再提，也跟模型講。反悔在左上角
  await term(p, '吃素').getByRole('button', { name: '這樣就好' }).click(); await expect(bad(p)).toHaveCount(1); await expect(box(p).locator('h2')).toHaveText('1 項沒照做'); await expect(term(p, '吃素')).toContainText('你說這樣就好'); await box(p).getByRole('button', { name: '復原' }).click(); await expect(bad(p)).toHaveCount(2); await term(p, '吃素').getByRole('button', { name: '這樣就好' }).click();
  await box(p).getByRole('button', { name: '請 AI 照條件改' }).click(); await expect(says(p)).toContainText('這幾項沒照我說的條件做，幫我改好：'); await expect(says(p)).toContainText('要有奇美博物館：還沒排進去'); await expect(says(p)).not.toContainText('葉家小卷米粉'); await idle(p); await expect.poll(() => sent.length).toBe(2); expect(sent[1].trip.brief.fine).toHaveLength(3); expect(sent[1].trip.brief.must).toEqual(['林百貨', '奇美博物館']);
  await p.reload(); await tab(p, '行程'); await expect(chip(p)).toHaveText('1 項沒照做'); expect(errors).toEqual([]);
});
test('改條件：聽錯的改得掉；打完才存一次；改了才有按鈕，替他說的只講改了什麼；中途關掉也算數', async ({ page: p }) => {
  const errors = await quiet(p), sent = watch(p); await bring(p, { people: 2, pace: '輕鬆', care: ['吃素'], must: ['林百貨'] }); await expect(chip(p)).toHaveText('1 項沒照做'); await box(p).getByRole('button', { name: '改條件' }).click(); await expect(box(p).locator('h2')).toHaveText('日期和條件');
  const care = box(p).getByLabel('要注意的'), must = box(p).getByLabel('一定要有的'), go = box(p).getByRole('button', { name: '請 AI 照這樣調' }); await expect(care).toHaveValue('吃素'); await expect(must).toHaveValue('林百貨'); await expect(go).toHaveCount(0);
  await p.evaluate(() => { const w = window as any, set = Storage.prototype.setItem; w.wrote = new Set(); Storage.prototype.setItem = function (k, v) { if (k.startsWith('tpw:trip:')) w.wrote.add(JSON.stringify(JSON.parse(v).trip?.brief)); return set.call(this, k, v); }; });
  await must.click(); await must.press('End'); await must.pressSequentially('、奇美博物館'); await expect(go).toHaveCount(0); await must.press('Enter'); await expect(go).toBeVisible(); expect(await p.evaluate(() => [...(window as any).wrote])).toEqual(['{"people":2,"pace":"輕鬆","must":["林百貨","奇美博物館"],"care":["吃素"]}']);
  await care.fill('不吃牛'); await p.keyboard.press('Escape'); await expect(box(p)).toHaveCount(0); await chip(p).click(); await expect(term(p, '不吃牛')).toContainText('有牛肉'); await expect(term(p, '吃素')).toHaveCount(0); await box(p).getByRole('button', { name: '改條件' }).click();
  await box(p).getByRole('button', { name: '緊湊' }).click(); await go.click(); await expect(says(p)).toHaveText('條件改成步調緊湊，整趟照這樣調一下'); await idle(p); await expect.poll(() => sent.length).toBe(1); expect(sent[0].trip.brief).toEqual({ people: 2, pace: '緊湊', must: ['林百貨', '奇美博物館'], care: ['不吃牛'] }); expect(errors).toEqual([]);
});
test('排好之後又說「不吃牛」「林百貨不去了」：條件跟著改，面板當場重算；有衝突的時候先修衝突，條件一起講', async ({ page: p }) => {
  await quiet(p); await bring(p, { must: ['林百貨'] }); await expect(box(p).locator('h2')).not.toContainText('沒照做'); await done(p); await tab(p, '對話'); await ask(p, '我們不吃牛，林百貨不去了'); await idle(p); await tab(p, '行程'); await chip(p).click(); await expect(term(p, '不吃牛')).toContainText('第 2 天早餐「金土產牛肉湯」有牛肉'); await expect(term(p, '要有林百貨')).toHaveCount(0); await expect(term(p, '不去林百貨')).toContainText('第 1 天'); await done(p);
  await p.getByRole('button', { name: '改日期和條件' }).click(); await box(p).getByLabel('出發日').fill('2027-03-15'); await done(p); await expect(chip(p)).toHaveText(/處衝突$/); await chip(p).click(); await expect(bad(p)).toHaveCount(2); await expect(box(p).locator('.btn.main')).toHaveCount(1); await box(p).getByRole('button', { name: '請 AI 修' }).click(); await expect(says(p)).toContainText(/^幫我把這些衝突修好：[^]*這幾項沒照我說的條件做，幫我改好：\n?- 不吃牛：[^]*- 不去林百貨：/);
});
test('沒講條件就不提；有條件的那份給別人看，條件和檢查都不在裡面', async ({ page: p }) => {
  await quiet(p); await bring(p, {}); await expect(box(p)).not.toContainText('條件'); await done(p); await bring(p, { care: ['懷孕'], must: ['林百貨'] }); await expect(term(p, '懷孕')).toBeVisible(); await done(p); await p.getByRole('button', { name: '分享' }).click(); const [file] = await Promise.all([p.waitForEvent('download'), box(p).getByRole('button', { name: '下載網頁檔' }).click()]); let html = ''; for await (const x of await file.createReadStream()) html += x; expect(html).toContain('林百貨'); expect(html).not.toMatch(/懷孕|brief/);
});
test('手機、電腦、深色、字放到最大，都不會撐破；每一顆都按得到', async ({ browser }) => {
  for (const at of [{ width: 1280, height: 800 }, { width: 320, height: 568 }, { width: 740, height: 360 }]) {
    const { c, p, errors } = await device(browser, HOME, at); await p.emulateMedia({ colorScheme: 'dark' }); await p.locator('#file').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...trip, brief: { pace: '輕鬆', who: ['小孩', '長輩'], care: ['吃素', '怕冷'], must: ['奇美博物館'], budget: '一個人一萬' } })) }); if (at.width < 900) await tab(p, '行程');
    await p.addStyleTag({ content: 'html{font-size:200%!important}' }); await chip(p).click(); await expect(bad(p)).toHaveCount(4); expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(at.width); expect(await box(p).evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0); await box(p).getByRole('button', { name: '改條件' }).click(); await expect(box(p).getByLabel('要注意的')).toHaveValue('吃素、怕冷'); expect(await box(p).evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]); await c.close();
  }
});

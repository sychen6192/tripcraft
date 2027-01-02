import { expect, test, type Page } from '@playwright/test';
import { again, ask, device, done, HOME, idle, mail, plan, quiet, sent, signIn, signUp, stored, tab } from './helpers.ts';

// 沖繩第 2 天，剛吃完午餐。匯率是假的：1 日圓 0.21 元
const NOON = '2027-03-05T14:20:00+08:00', OKINAWA = 'skill/samples/okinawa-4d3n.trip.json', PHONE = { width: 390, height: 780 };
const open = async (p: Page) => { await p.locator('#file').setInputFiles(OKINAWA); await tab(p, '記帳'); };
const add = (p: Page) => p.getByRole('button', { name: '記一筆' }).click(), save = done, rows = (p: Page) => p.locator('.day-c li'), row = (p: Page, s: string) => p.locator('.day-c button', { hasText: s });
const sums = (p: Page) => p.locator('.sums'), amount = (p: Page, n: number) => p.getByLabel('金額').fill(String(n)), item = (p: Page, s: string) => p.getByLabel('項目').fill(s);

test('手動記：只要打金額，其他照行程先帶好；分帳、結清、預算、改和刪', async ({ browser }) => {
  const { p, c, errors } = await device(browser, HOME, PHONE, NOON); await open(p); await expect(p.locator('.none')).toBeVisible(); await add(p); await expect(p.getByLabel('項目')).toHaveValue('岸本食堂 本店'); await expect(p.getByLabel('幣別')).toHaveValue('JPY'); await expect(p.getByLabel('分類')).toHaveValue('food');
  await save(p); await expect(p.locator('.sheet .bad')).toHaveText('先填金額'); await amount(p, 5400); await expect(p.locator('.sheet .hint').first()).toContainText('約 NT$1,134'); await p.getByRole('button', { name: '記下來' }).click(); await expect(rows(p)).toHaveCount(1); await expect(row(p, '岸本食堂')).toContainText('¥5,400'); await expect(sums(p)).toContainText('NT$1,134');
  // 加了人，之前自己的那筆改成大家分
  await p.getByRole('button', { name: '加人' }).click(); await p.getByLabel('一起分帳的人的名字').fill('阿美'); await p.getByRole('button', { name: '加入' }).click(); await expect(row(p, '岸本食堂')).toContainText('自己的'); await row(p, '岸本食堂').click(); await p.getByRole('button', { name: '一起分' }).click(); await save(p); await expect(row(p, '岸本食堂')).toContainText('你付，2 人分'); await expect(sums(p)).toContainText('NT$567');
  await add(p); await amount(p, 1000); await item(p, '高速公路過路費'); await expect(p.getByLabel('分類')).toHaveValue('ride'); await p.getByLabel('誰付的').selectOption({ label: '阿美' }); await expect(p.locator('.fr .v', { hasText: 'NT$105' })).toHaveCount(2); await p.getByLabel('每個人不一樣').check(); await p.getByLabel('你出多少').fill('300'); await save(p); await expect(row(p, '過路費')).toContainText('阿美付，2 人各自不同');
  await expect(p.locator('.moves')).toContainText('阿美你NT$504'); await p.getByRole('button', { name: '給了' }).click(); await expect(p.locator('.money')).toContainText('現在誰都不欠誰'); await expect(row(p, '阿美給你')).toBeVisible(); await row(p, '阿美給你').click(); await p.getByRole('button', { name: '刪掉這筆' }).click(); await expect(p.locator('.moves')).toContainText('NT$504');
  await sums(p).getByRole('button', { name: '你花了' }).click(); await p.getByRole('button', { name: '用 AI 估的每人 NT$24,000' }).click(); await save(p); await expect(sums(p)).toContainText('還剩 NT$23,370');
  await row(p, '過路費').click(); await p.getByRole('button', { name: '刪掉這筆' }).click(); await expect(rows(p)).toHaveCount(1); await p.locator('.toast').getByRole('button', { name: '復原' }).click(); await expect(row(p, '過路費')).toContainText('2 人各自不同'); await row(p, '過路費').click(); await p.getByRole('button', { name: '刪掉這筆' }).click(); await expect(rows(p)).toHaveCount(1);
  // 自己換錢的匯率，之前記的也一起改
  await p.getByRole('button', { name: '改', exact: true }).click(); await p.getByLabel('¥1 等於幾元台幣').fill('0.22'); await p.getByLabel('之前記的 1 筆').check(); await save(p); await expect(row(p, '岸本食堂')).toContainText('NT$1,188'); expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await again(p); await p.locator('.home .open', { hasText: '沖繩' }).first().click(); await tab(p, '記帳'); await expect(rows(p)).toHaveCount(1); await expect(p.locator('.rates')).toContainText('你填的'); expect(errors).toEqual([]); await c.close();
});
test('每個人不一樣，後來只剩一個人分：記得下來，不會說加起來還差，又沒有格子可以填', async ({ browser }) => {
  const { p, c, errors } = await device(browser, HOME, PHONE, NOON), who = (s: string) => p.locator('.ck', { hasText: s }); await open(p); await p.getByRole('button', { name: '加人' }).click(); await p.getByLabel('一起分帳的人的名字').fill('阿美'); await p.getByRole('button', { name: '加入' }).click();
  await add(p); await amount(p, 1000); await item(p, '門票'); await p.getByLabel('每個人不一樣').check(); await p.getByLabel('你出多少').fill('300'); await p.getByLabel('阿美出多少').fill('700');
  // 勾回來，填過的還在；真的差多少照樣擋
  await who('你').click(); await expect(p.locator('.sheet input.part')).toHaveCount(0); await who('你').click(); await expect(p.getByLabel('你出多少')).toHaveValue('300'); await p.getByLabel('阿美出多少').fill('600'); await save(p); await expect(p.locator('.sheet .bad')).toHaveText('加起來還差 ¥100');
  await who('你').click(); await save(p); await expect(row(p, '門票')).toContainText('幫阿美付'); expect(errors).toEqual([]); await c.close();
});
test('用講的記：秀出記了什麼，能復原；問花了多少，答案是算的', async ({ page }) => {
  const errors = await quiet(page); await page.goto(HOME); await plan(page, '台南三天兩夜'); await idle(page); await ask(page, '晚餐 1200 我付'); await idle(page); const card = page.locator('.did.cost'); await expect(card).toContainText('記好了：晚餐 NT$1,200'); await expect(page.locator('.did')).toHaveCount(2); await card.getByRole('button', { name: '看帳' }).click(); await expect(rows(page)).toHaveCount(1);
  await tab(page, '對話'); await ask(page, '剛剛那筆改成 900'); await idle(page); await expect(card.last()).toContainText('改好了：晚餐 NT$900'); await ask(page, '花了多少'); await idle(page); await expect(card.last()).toContainText('你花了 NT$900'); await expect(card.last().getByRole('button', { name: '復原' })).toHaveCount(0);
  await card.nth(1).getByRole('button', { name: '復原' }).click(); await expect(card.nth(1)).toContainText('已復原：晚餐 NT$900'); await tab(page, '記帳'); await expect(row(page, '晚餐')).toContainText('NT$1,200'); await tab(page, '對話'); await card.first().getByRole('button', { name: '復原' }).click(); await tab(page, '記帳'); await expect(rows(page)).toHaveCount(0);
  // 記了帳之後，第一次排的行程就不能整份復原，免得帳跟著不見
  await tab(page, '對話'); await ask(page, '飲料 65'); await idle(page); await page.locator('.did:not(.cost)').getByRole('button', { name: '復原' }).click(); await expect(page.locator('.toast')).toContainText('已經記了帳'); await again(page); await page.locator('.home .open', { hasText: '台南' }).first().click(); await expect(page.locator('.did.cost').last()).toContainText('飲料 NT$65'); expect(errors).toEqual([]);
});
test('同一台開兩個分頁：兩邊記的都在，刪掉的不會又跑回來', async ({ browser }) => {
  const { p, c } = await device(browser, HOME, PHONE, NOON); await open(p); await add(p); await amount(p, 500); await item(p, '冰'); await save(p);
  const q = await c.newPage(); await q.goto(HOME); await q.locator('.home .open', { hasText: '沖繩' }).first().click(); await tab(q, '記帳'); await expect(rows(q)).toHaveCount(1); await add(q); await amount(q, 800); await item(q, '茶'); await save(q); await expect(rows(p)).toHaveCount(2);
  await row(p, '冰').click(); await p.getByRole('button', { name: '刪掉這筆' }).click(); await expect(rows(q)).toHaveCount(1); await add(q); await amount(q, 90); await item(q, '糖'); await save(q); await expect(rows(p)).toHaveCount(2);
  await again(p); await p.locator('.home .open', { hasText: '沖繩' }).first().click(); await tab(p, '記帳'); await expect(rows(p)).toHaveCount(2); await expect(row(p, '冰')).toHaveCount(0); await c.close();
});
test('一起記：看得到對方記的，看不到對方自己的；沒網路先記著；分享頁沒有帳', async ({ browser }) => {
  const a = await device(browser, HOME, { width: 1280, height: 800 }, NOON); await a.p.locator('#file').setInputFiles(OKINAWA); await tab(a.p, '記帳'); await add(a.p); await amount(a.p, 900); await item(a.p, '偷偷買的禮物'); await save(a.p); await signUpLate(a.p, '小明'); await expect(row(a.p, '偷偷買')).toBeVisible(); await sent(a.p);
  await a.p.getByRole('tab', { name: '行程' }).click(); await a.p.getByRole('button', { name: '分享', exact: true }).click(); await a.p.getByRole('button', { name: '產生邀請連結' }).click(); const inv = await a.p.getByLabel('一起編輯的連結').inputValue(); await a.p.getByRole('button', { name: '產生連結' }).click(); const view = await a.p.getByLabel('給別人看的連結').inputValue(); await a.p.keyboard.press('Escape'); await tab(a.p, '記帳');
  const b = await device(browser, inv, PHONE, NOON); await signUp(b.p, '阿美'); await expect(b.p.locator('.toast')).toContainText('加入「沖繩'); await expect(a.p.locator('.crew')).toContainText('阿美');
  await add(a.p); await amount(a.p, 12600); await item(a.p, '和牛燒肉'); await save(a.p); await expect(b.p.locator('.toast')).toContainText('小明記了「和牛燒肉」'); await expect(b.p.getByRole('tab', { name: '記帳' }).locator('.dot')).toBeVisible(); await tab(b.p, '記帳'); await expect(row(b.p, '和牛燒肉')).toContainText('小明付，2 人分'); await expect(b.p.locator('.money')).not.toContainText('偷偷買'); await expect(sums(b.p)).toContainText('你要給別人NT$1,323');
  await add(b.p); await amount(b.p, 4980); await item(b.p, '化妝水'); await b.p.getByRole('button', { name: '自己的' }).click(); await save(b.p); await sent(b.p); await b.c.setOffline(true); await add(b.p); await amount(b.p, 2000); await item(b.p, '計程車'); await save(b.p); await expect(rows(b.p)).toHaveCount(3); await expect(rows(a.p)).toHaveCount(2); await b.c.setOffline(false); await expect(row(a.p, '計程車')).toContainText('阿美付'); await expect(a.p.locator('.money')).not.toContainText('化妝水');
  const g = await device(browser, view); await expect(g.p.locator('.stop').first()).toBeVisible(); for (const s of ['和牛燒肉', '化妝水', '偷偷買的禮物']) expect(await g.p.content()).not.toContain(s); expect(a.errors).toEqual([]); for (const x of [a, b, g]) await x.c.close();
});
test('手動加的名字後來有帳號了：問一次，帳接過去；換裝置也看得到自己的帳', async ({ browser }) => {
  const a = await device(browser, HOME, PHONE, NOON), email = await signUp(a.p, '小明'); await open(a.p); await a.p.getByRole('button', { name: '加人' }).click(); await a.p.getByLabel('一起分帳的人的名字').fill('阿美'); await a.p.getByRole('button', { name: '加入' }).click(); await add(a.p); await amount(a.p, 3000); await item(a.p, '門票'); await save(a.p); await sent(a.p);
  await tab(a.p, '行程'); await a.p.getByRole('button', { name: '分享', exact: true }).click(); await a.p.getByRole('button', { name: '產生邀請連結' }).click(); const inv = await a.p.getByLabel('一起編輯的連結').inputValue(); await a.p.keyboard.press('Escape'); await tab(a.p, '記帳'); const b = await device(browser, inv, PHONE, NOON); await signUp(b.p, '阿美');
  await expect(a.p.locator('.ask')).toContainText('是同一個人嗎'); await a.p.getByRole('button', { name: '是同一個人' }).click(); await expect(a.p.locator('.ask')).toHaveCount(0); await expect(a.p.locator('.crew .t')).toHaveText(['你', '阿美', '加人']); await tab(b.p, '記帳'); await expect(sums(b.p)).toContainText('你要給別人NT$315');
  const c = await device(browser); await signIn(c.p, email); await expect(c.p.getByRole('heading', { name: '我的行程' })).toBeVisible(); await c.p.locator('.home .open', { hasText: '沖繩' }).first().click(); await tab(c.p, '記帳'); await expect(row(c.p, '門票')).toContainText('你付，2 人分'); expect(a.errors).toEqual([]); for (const x of [a, b, c]) await x.c.close();
});
/** 已經排好、記過帳才登入。整個走畫面，行程一直開著 */
async function signUpLate(p: Page, name: string) {
  const email = `late${Date.now()}@example.com`; await p.getByRole('button', { name: '分享', exact: true }).click(); await p.getByRole('button', { name: '登入後產生連結' }).click(); await p.getByLabel('信箱').fill(email); await p.getByLabel('信箱').press('Enter');
  await p.getByLabel('或輸入信裡的 6 位數').fill((await mail(email)).code); await expect(p.getByRole('dialog', { name: '去收信' })).toHaveCount(0); await expect(p.getByRole('dialog', { name: '分享' })).toBeVisible(); await p.keyboard.press('Escape'); await expect(p.getByRole('dialog')).toHaveCount(0); await stored(p);
  expect((await p.request.post(HOME + 'api/me', { data: { name }, headers: { origin: HOME.slice(0, -1) } })).ok()).toBe(true);
}

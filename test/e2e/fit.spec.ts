// 小手機、系統字調大、只用鍵盤：數字和名字不會被切掉，按一下就有反應，焦點不會不見
import { expect, test, type Locator, type Page } from '@playwright/test';
import { device, done, HOME, idle, plan, ready, signUp, stored, tab, trip } from './helpers.ts';

const PHONE = { width: 375, height: 740 }, WIDE = { width: 1280, height: 800 };
const open = async (p: Page, x: unknown = trip) => { await p.locator('#file').setInputFiles({ name: 'trip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(x)) }); await expect(p.locator('.toast')).toHaveText('匯入好了'); };
const hand = (p: Page) => p.getByRole('button', { name: '自己排' }).first().click(), big = (p: Page) => p.evaluate(() => { document.documentElement.style.fontSize = '28px'; });
const friend = async (p: Page, name: string) => { await p.getByRole('button', { name: '加人' }).click(); await p.getByLabel('一起分帳的人的名字').fill(name); await p.getByRole('button', { name: '加入' }).click(); };
/** 每一個的字都在一行裡，也沒有超出自己的格子 */
const whole = (l: Locator) => l.evaluateAll(a => a.flatMap(e => { const r = document.createRange(); r.selectNodeContents(e); const s = r.getBoundingClientRect(), b = (e.closest('li,.sums>*,.fr') ?? e).getBoundingClientRect(), high = parseFloat(getComputedStyle(e).fontSize) * 1.9; return s.width && s.height < high && s.left >= b.left - 1 && s.right <= b.right + 1 ? [] : [`${e.textContent}（${Math.round(s.width)}×${Math.round(s.height)}，格子 ${Math.round(b.width)}）`]; }));
/** 現在焦點在哪 */
const at = (p: Page) => p.evaluate(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return e && e !== document.body ? e.getAttribute('aria-label') || e.id || e.textContent!.trim().slice(0, 20) : ''; });

test('記帳的總額再大也不會從數字中間斷開；窄螢幕、字調大也一樣', async ({ browser }) => {
  const { c, p } = await device(browser, HOME, PHONE); await open(p); await tab(p, '記帳'); await friend(p, '阿美'); await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill('12345678'); await p.getByLabel('項目').fill('包車'); await done(p); await expect(p.locator('.sums b').first()).toHaveText('NT$6,172,839');
  for (const width of [375, 360, 320]) { await p.setViewportSize({ width, height: 740 }); expect(await whole(p.locator('.sums b')), `${width}`).toEqual([]); expect(await whole(p.locator('.moves b')), `結清 ${width}`).toEqual([]); }
  await big(p); expect(await whole(p.locator('.sums b')), '字調大').toEqual([]); expect(await whole(p.locator('.moves b')), '結清 字調大').toEqual([]); expect(await whole(p.locator('.moves .btn')), '給了 字調大').toEqual([]); expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320); await c.close();
});
test('分帳的人名字很長：不會從字中間斷開，金額和按鈕、選單的箭頭還排在一起，換到第二行也不貼著邊', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, PHONE), mid = (l: Locator) => l.evaluate(e => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }); await open(p); await tab(p, '記帳'); await friend(p, 'Alexander Montgomery'); await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill('5000'); await p.getByLabel('誰付的').selectOption({ label: 'Alexander Montgomery' });
  /** 「Montgomery」佔了幾行 */ const lines = (l: Locator) => l.evaluate(e => { const t = document.createTreeWalker(e, 4); for (let n; (n = t.nextNode()); ) { const i = n.textContent!.indexOf('Montgomery'); if (i < 0) continue; const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 10); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; } return 0; });
  const who = p.locator('.sheet .fr').filter({ hasText: '誰付的' }), v = who.locator('.v');
  for (const width of [375, 320]) { await p.setViewportSize({ width, height: 740 }); expect(await lines(v), `${width}`).toBe(1); expect(Math.abs((await mid(v)) - (await mid(v.locator('.i')))), `箭頭 ${width}`).toBeLessThan(3); expect(await lines(p.locator('.sheet .ck').last()), `誰要分 ${width}`).toBe(1); }
  await big(p); expect(await who.evaluate(e => e.getBoundingClientRect().bottom - e.querySelector('.v')!.getBoundingClientRect().bottom), '字調大，換到第二行').toBeGreaterThan(3); await p.evaluate(() => { document.documentElement.style.fontSize = ''; }); await done(p);
  const row = p.locator('.moves li'); for (const width of [375, 320]) { await p.setViewportSize({ width, height: 740 }); expect(await lines(row), `結清 ${width}`).toBe(1); expect(Math.abs((await mid(row.locator('b'))) - (await mid(row.locator('.btn')))), `給了 ${width}`).toBeLessThan(3); } expect(errors).toEqual([]); await c.close();
});
test('字調大又是小手機：預算的總額、一起分的人的名字都看得完', async ({ browser }) => {
  const { c, p } = await device(browser, HOME, { width: 320, height: 700 }); await open(p); await big(p); await tab(p, '行程');
  const cut = await p.locator('#p-trip').evaluate(t => [...t.querySelector('div>div')!.shadowRoot!.querySelectorAll('.budget li')].flatMap(e => { const r = document.createRange(); r.selectNodeContents(e); const a = r.getBoundingClientRect(), b = e.getBoundingClientRect(); return a.right > b.right + 1 ? [e.textContent] : []; })); expect(cut).toEqual([]);
  await tab(p, '記帳'); await friend(p, '林美美的表妹小安安'); await p.getByRole('button', { name: '記一筆' }).click(); await expect(p.locator('.sheet .ck').first()).toBeVisible(); expect(await p.locator('.sheet .ck').evaluateAll(a => a.filter(e => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > e.closest('.rows')!.getBoundingClientRect().right).map(e => e.textContent))).toEqual([]); await c.close();
});
test('自己排：名稱改完直接按同一站的別顆，按一下就有反應，那一站還開著', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, WIDE); await open(p); await hand(p); const row = p.locator('.stops .row').first(), what = row.locator('.what'); await what.click(); await p.getByLabel('名稱').fill('赤崁樓的後院'); await p.locator('.fields textarea').click(); await expect(p.locator('.fields textarea')).toBeFocused(); await expect(what).toHaveAttribute('aria-expanded', 'true'); await expect(what).toContainText('赤崁樓的後院');
  await p.getByLabel('名稱').fill('赤崁樓'); await row.locator('.icon').first().click(); await expect(p.locator('.stops .row')).toHaveCount(2); expect(errors).toEqual([]); await c.close();
});
test('只用鍵盤：拿掉一站、開始排、產生連結、按頁裡的連結之後，焦點都還在旁邊', async ({ browser }) => {
  const { c, p } = await device(browser, HOME, WIDE); await signUp(p, '小明'); await plan(p); await expect.poll(() => at(p)).toBe('輸入訊息'); await idle(p); await stored(p);
  await hand(p); await p.getByRole('button', { name: '拿掉「赤崁樓」' }).press('Enter'); await expect.poll(() => at(p)).toBe('拿掉「林百貨」'); for (const x of ['林百貨', '阿堂鹹粥']) { const b = p.getByRole('button', { name: `拿掉「${x}」` }); if (await b.count()) await b.press('Enter'); } await expect.poll(() => at(p)).not.toBe(''); await p.keyboard.press('Escape');
  await p.getByRole('button', { name: '分享', exact: true }).click(); await expect(p.getByRole('button', { name: '產生連結' })).toBeEnabled(); await p.getByRole('button', { name: '產生連結' }).press('Enter'); await expect(p.getByLabel('給別人看的連結')).toBeVisible(); await expect.poll(() => at(p)).toMatch(/複製好了|傳出去/); await p.getByRole('button', { name: '收回連結' }).press('Enter'); await p.getByRole('button', { name: '確定收回' }).press('Enter'); await expect.poll(() => at(p)).toBe('產生連結'); await p.keyboard.press('Escape');
  const link = p.locator('.ov a[href="#day-2"]').first(); await link.press('Enter'); await expect.poll(() => p.evaluate(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return e?.id; })).toBe('day-2'); await c.close();
});
test('機器忙，畫面晚幾格才換好：按掉的那顆不見之後，焦點還是到旁邊那顆', async ({ browser }) => {
  const { c, p } = await device(browser, HOME, WIDE); await p.addInitScript(() => { const post = MessagePort.prototype.postMessage; MessagePort.prototype.postMessage = function (...x: any) { const go = () => post.apply(this, x); if ((window as any).slow) setTimeout(go, 80); else go(); }; }); await p.reload(); // React 靠它排下一次畫
  await signUp(p, '小明'); await plan(p); await idle(p); await stored(p); await p.getByRole('button', { name: '分享', exact: true }).click(); await expect(p.getByRole('button', { name: '產生連結' })).toBeEnabled(); await p.evaluate(() => { (window as any).slow = true; });
  for (const [name, next] of [['產生連結', /複製好了|傳出去/], ['產生邀請連結', /複製好了|傳出去/]] as const) { await p.getByRole('button', { name }).press('Enter'); await expect(p.getByRole('button', { name })).toHaveCount(0); await expect.poll(() => at(p)).toMatch(next); }
  for (const back of ['產生連結', '產生邀請連結']) { await p.getByRole('button', { name: '收回連結' }).first().press('Enter'); await p.getByRole('button', { name: '確定收回' }).press('Enter'); await expect(p.getByRole('button', { name: back })).toBeVisible(); await expect.poll(() => at(p)).toBe(back); }
  await p.getByRole('button', { name: '產生連結' }).press('Enter'); await p.getByRole('button', { name: '完成' }).focus(); await expect(p.getByLabel('給別人看的連結')).toBeVisible(); await p.waitForTimeout(600); expect(await at(p), '自己移開了就不要拉回來').toBe('完成'); await c.close();
});
test('出發日用打的：打到一半的年份不會存進去，打完才算；用選的馬上算', async ({ browser }) => {
  const { c, p } = await device(browser, HOME, WIDE); await p.addInitScript(() => { const set = Storage.prototype.setItem, seen: Set<string> = ((window as any).seen = new Set<string>()); Storage.prototype.setItem = function (k, v) { if (k.startsWith('tpw:trip:')) seen.add(JSON.parse(v).trip.startDate); set.call(this, k, v); }; }); await p.reload(); await open(p); await p.getByRole('button', { name: '改日期、人數、步調' }).click(); const day = p.getByLabel('出發日'); await day.focus(); await p.keyboard.type('04052028'); await expect(p.locator('.hero__dates')).toContainText('2028'); const back = p.getByRole('button', { name: '完成' }); await back.click();
  await expect(p.locator('.hero__dates')).toContainText('4/5'); await p.getByRole('button', { name: '改日期、人數、步調' }).click(); await day.fill('2028-05-01'); await expect(p.locator('.hero__dates')).toContainText('5/1'); expect(await p.evaluate(() => [...(window as any).seen])).toEqual(['2027-03-12', '2028-04-05', '2028-05-01']); await c.close();
});
test('二十天的行程：打開第 18 天，上面那排看得到第 18 天', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, PHONE), days = Array.from({ length: 20 }, (_, i) => ({ ...trip.days[i % 3], date: undefined })); await open(p, { ...trip, days }); await tab(p, '行程'); await p.getByRole('button', { name: '自己排' }).nth(17).click(); await expect(p.locator('.days [aria-pressed=true]')).toHaveText('第 18 天'); await expect(p.locator('.days [aria-pressed=true]')).toBeInViewport({ ratio: 1 }); expect(errors).toEqual([]); await c.close();
});

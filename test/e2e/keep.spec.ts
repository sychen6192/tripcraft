// 修改不會不見：雲端存不下、回應掉在路上、離線改了很多、登入在別台被登出
import { expect, test, type Page } from '@playwright/test';
import { again, cards, days, device, fresh, HOME, idle, mail, plan, signUp, stored, tab } from './helpers.ts';

const edit = async (p: Page, ...gone: string[]) => { await p.getByRole('button', { name: '自己排' }).first().click(); for (const x of gone) await p.getByRole('button', { name: `拿掉「${x}」` }).click(); await p.getByRole('button', { name: '完成' }).click(); };
const online = (p: Page) => p.evaluate(() => dispatchEvent(new Event('online')));
/** 雲端現在那一份 */
const cloud = (p: Page) => p.evaluate(async () => { const id = Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!.slice(9); return (await (await fetch('./api/trips/' + id)).json()).trip as { title: string; days: { slots: { name: string }[] }[] }; });
/** 直接改這台存著的那份，假裝是上次關掉時的樣子 */
const patch = (p: Page, f: (r: any, x: any) => any, x?: unknown) => p.evaluate(([src, x]) => { const k = Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!; localStorage[k] = JSON.stringify(new Function('return ' + src)()(JSON.parse(localStorage[k]), x)); }, [String(f), x] as const);
const ready = async (b: Parameters<typeof device>[0]) => { const a = await device(b), email = await signUp(a.p, '小明'); await plan(a.p); await idle(a.p); await tab(a.p, '行程'); await stored(a.p); return { ...a, email }; };

test('雲端存滿了：原因一直掛著，修改留在這台；有空間了自己補上去', async ({ browser }) => {
  const { c, p, errors } = await ready(browser), say = '雲端存滿了，新的修改只留在這台裝置上。刪掉用不到的行程，就會補存上去。'; await p.route('**/api/trips/*/ops', r => r.fulfill({ status: 413, json: { error: say } }));
  await edit(p, '赤崁樓'); await expect(p.locator('.banner')).toHaveText(say); await expect(p.getByRole('alert')).toHaveText(say); await expect(cards(p)).toHaveCount(8); await again(p); await p.locator('.home .open', { hasText: '台南' }).first().click(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(8); await expect(p.locator('.banner')).toHaveText(say); await fresh(p); await expect(p.locator('.home .banner, .chat > .banner')).toHaveText(say);
  expect((await cloud(p)).days[0].slots).toHaveLength(3); await p.unroute('**/api/trips/*/ops'); await online(p); await expect(p.locator('.banner')).toHaveCount(0); await stored(p); expect((await cloud(p)).days[0].slots).toHaveLength(2); expect(errors.filter(e => !/413/.test(e))).toEqual([]); await c.close();
});
test('送到了、回應掉在路上，又改了別的：兩個都存上去，一個也沒重複', async ({ browser }) => {
  const { c, p } = await ready(browser), keys: string[] = []; let lost = 0; await p.route('**/api/trips/*/ops', async r => { keys.push(r.request().postDataJSON().key); if (lost++) return r.continue(); await r.fetch(); await r.abort(); });
  await edit(p, '赤崁樓'); await expect.poll(() => lost).toBe(1); await edit(p, '林百貨'); await online(p); await stored(p); expect(keys[1]).toBe(keys[0]); expect(new Set(keys).size).toBe(2); expect((await cloud(p)).days[0].slots).toHaveLength(1); await expect(cards(p)).toHaveCount(7); await c.close();
});
test('多一天的修改還沒送就關掉：重新打開不會變成兩天，送上去也只多一天', async ({ browser }) => {
  const { c, p } = await ready(browser); await fresh(p); await p.route('**/api/trips/*/ops', r => r.abort()); await patch(p, (r, day) => { const op = { insert: 'day', n: 1, value: { ...day, title: '多出來的' } }; r.trip.days.unshift(op.value); return { ...r, pending: [op] }; }, days[0]);
  for (let i = 0; i < 2; i++) { await again(p); await p.locator('.home .open', { hasText: '台南' }).first().click(); await tab(p, '行程'); await expect(p.locator('.day')).toHaveCount(4); await expect(cards(p)).toHaveCount(12); }
  await p.unroute('**/api/trips/*/ops'); await online(p); await stored(p); const t = await cloud(p); expect(t.days).toHaveLength(4); await expect(p.locator('.day')).toHaveCount(4); await c.close();
});
test('離線改了三百次：分批補上去，一個都沒少', async ({ browser }) => {
  const { c, p } = await ready(browser), size: number[] = []; await fresh(p); await p.route('**/api/trips/*/ops', async r => { size.push(r.request().postDataJSON().ops.length); await r.continue(); });
  await patch(p, r => ({ ...r, trip: { ...r.trip, title: '台南第 300 版' }, pending: Array.from({ length: 300 }, (_, i) => ({ set: 'title', value: `台南第 ${i + 1} 版` })) })); await again(p); await stored(p); expect(size).toEqual([100, 100, 100]); expect((await cloud(p)).title).toBe('台南第 300 版'); await c.close();
});
test('在別台按了登出所有裝置：這台馬上知道，改的東西留著，再登入就補上去', async ({ browser }) => {
  const { c, p, email } = await ready(browser), b = await device(browser), menu = () => b.p.getByRole('button', { name: /^帳號/ }).click(); const code = (await mail(email)).code; await b.p.getByRole('button', { name: '登入', exact: true }).click(); await b.p.getByLabel('信箱').fill(email); await b.p.getByLabel('信箱').press('Enter'); await b.p.getByLabel('或輸入信裡的 6 位數').fill(code); await expect(b.p.locator('#list .open', { hasText: '台南' })).toBeVisible();
  await menu(); await b.p.getByRole('button', { name: '登出所有裝置' }).click(); await expect(b.p.locator('.toast')).toHaveText('每一台裝置都登出了'); await expect(b.p.getByRole('button', { name: '登入', exact: true })).toBeVisible(); await expect(b.p.locator('#list')).toHaveCount(0); await b.c.close();
  await p.getByRole('button', { name: '自己排' }).first().click(); await p.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); await expect(p.locator('.sheet .lead')).toHaveText('登入過期了，再登入一次，新的修改才存得上去。'); await p.getByRole('button', { name: '取消' }).click(); await p.getByRole('button', { name: '完成' }).click(); await edit(p, '林百貨'); await expect(cards(p)).toHaveCount(7); await fresh(p);
  await p.getByRole('button', { name: '登入', exact: true }).click(); await p.getByLabel('信箱').fill(email); await p.getByLabel('信箱').press('Enter'); await p.getByLabel('或輸入信裡的 6 位數').fill(code); await expect(p.locator('.toast')).toHaveText('已登入'); await stored(p); expect((await cloud(p)).days[0].slots).toHaveLength(1); await c.close();
});

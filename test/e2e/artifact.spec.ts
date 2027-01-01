import { expect, test, type Page } from '@playwright/test';
import { again, ask, cards, days, done, fresh, idle, ops, plan, quiet, tab, trip } from './helpers.ts';

type Reply = { text?: string; cut?: boolean; code?: string; sources?: { url: string; title: string }[]; ms?: number };
/** 模擬 artifact 裡的 window.claude：照劇本串流回覆，存檔放在記憶體 */
function fakeClaude(old: object) {
  const w = window as any, docs = new Map<string, any>(Object.entries(JSON.parse(sessionStorage.docs || JSON.stringify({ told: old }))));
  w.calls = []; w.saved = []; w.script = [];
  const sample: any = (input: any, o: any = {}) => new Promise((ok, no) => {
    w.calls.push({ last: input.at(-1).content, web: !!o.webSearch }); const s = w.script.shift() ?? { text: '（劇本用完了）' };
    if (s.code) return setTimeout(() => no({ code: s.code, message: '' }), 30);
    let i = 0; const t = setInterval(() => {
      if (o.signal?.aborted) { clearInterval(t); return no({ code: 'cancelled' }); }
      i += 400; o.onText?.({ text: s.text.slice(0, i) }); if (i >= s.text.length) { clearInterval(t); ok({ text: s.text, truncated: !!s.cut, ...(o.webSearch && { sources: s.sources ?? [] }) }); }
    }, s.ms ?? 10);
  });
  sample.limits = async () => ({ webSearch: {} });
  const keep = () => { sessionStorage.docs = JSON.stringify(Object.fromEntries(docs)); };
  const col = { get: async () => ({ docs: [...docs.values()].map(v => ({ data: () => v })), metadata: { fromCache: false } }), doc: (id: string) => ({ set: async (d: any) => { docs.set(id, JSON.parse(JSON.stringify(d))); keep(); }, delete: async () => { docs.delete(id); keep(); } }) };
  const ns: any = { sample, db: { collection: () => col }, user: { id: async () => 'u1' }, downloads: { save: async (f: any) => { w.saved.push(f); } } };
  w.claude = { use: async (n: string) => ns[n] ?? null };
}
const script = (p: Page, ...s: Reply[]) => p.evaluate(s => { const w = window as any; w.script = s; w.calls.length = 0; }, s);
const calls = (p: Page) => p.evaluate(() => (window as any).calls as { last: string; web: boolean }[]);
const old = { id: 'told', updatedAt: 5, trip, chat: [{ role: 'user', text: '舊的對話', pick: '第 2 天' }, { role: 'assistant', text: '好的', did: '第 2 天' }], chips: [] };
const full = '先抓 3/12（五）出發。\n' + ops({ set: 'title', value: trip.title }, { set: 'destination', value: trip.destination }, { set: 'startDate', value: trip.startDate }, { set: 'theme', value: 'sunset' }, { set: 'dayCount', value: 3 }, ...days.map((value: any, i: number) => ({ set: 'day', n: i + 1, value })), ...['preTrip', 'transport', 'hotelAreas', 'budget', 'reminders', 'tips'].map(k => ({ set: k, value: trip[k] })), { chips: ['第二天鬆一點'] });

let errors: string[];
test.beforeEach(async ({ page }) => { errors = await quiet(page); await page.addInitScript(fakeClaude, old); await page.goto('http://127.0.0.1:8898/'); });
test.afterEach(() => { expect(errors).toEqual([]); });

test('排行程：截斷會續寫、來源只留 http、不用外部地圖', async ({ page }) => {
  const at = full.indexOf('"n":3') + 300;
  await script(page, { text: full.slice(0, at), cut: true, sources: [{ url: 'https://example.com', title: '官網' }, { url: 'javascript:alert(1)', title: 'x' }] }, { text: '<trip-ops>\n' + full.slice(full.lastIndexOf('\n', at) + 1) });
  await plan(page, '台南三天兩夜'); await idle(page);
  expect((await calls(page)).map(c => c.web)).toEqual([true, false]); await expect(page.locator('.did')).toContainText('3 天、9 站');
  await expect(page.locator('.src a')).toHaveCount(1); await expect(page.locator('.log')).not.toContainText('trip-ops');
  await tab(page, '行程'); await expect(cards(page)).toHaveCount(9); await expect(page.locator('.leaflet-container')).toHaveCount(0); await expect(page.locator('.map-sketch')).toBeVisible(); await expect(page.locator('.map-note')).not.toContainText('可縮放');
});
test('要換成別的地方，結果一天都沒寫出來：原本的行程還在，重新打開也在', async ({ page }) => {
  await page.locator('#list .open').first().click(); await tab(page, '對話'); await script(page, { text: '換成京都。\n' + ops({ reset: true }, { set: 'title', value: '京都 2 天' }) }); await ask(page, '換成去京都'); await idle(page);
  await expect(page.locator('.log')).toContainText('AI 沒有寫出新的行程，原本的還在。再試一次。'); await tab(page, '行程'); await expect(cards(page)).toHaveCount(9); await expect(page.locator('.hero__title')).toHaveText(trip.title);
  await again(page); await expect(page.locator('#list .open')).toHaveCount(1); await page.locator('#list .open').first().click(); await tab(page, '行程'); await expect(cards(page)).toHaveCount(9);
});
test('改行程：衝突自動修，畫面捲到改過的那天', async ({ page }) => {
  await page.locator('.home .open').first().click(); await expect(page.locator('.log')).toContainText('（針對第 2 天）舊的對話'); await tab(page, '對話'); // 第一版的存檔格式也要讀得進來
  const bad = structuredClone(days[1]); bad.slots[0].closedDays = '週六休';
  await script(page, { text: '換好了。' + ops({ set: 'day', n: 2, value: bad }) }, { text: '那間週六公休，改回來了。' + ops({ set: 'day', n: 2, value: days[1] }) });
  await ask(page, '換一間'); await idle(page); await expect(page.locator('.log')).toContainText('改回來了'); expect((await calls(page))[1].last).toContain('公休'); await expect(page.locator('.pic')).toHaveCount(1); await expect(page.locator('.log .bot').last().locator('.pic .no')).toHaveText(['1', '2', '3']); // 只改一天，就只畫那一天的路線
  await tab(page, '行程'); await expect(page.locator('.day.flash')).toContainText('Day 2'); await expect(page.locator('.day').nth(1)).toBeInViewport();
});
test('出錯可以重試、可以停止、惡意內容不會執行', async ({ page }) => {
  await script(page, { code: 'rate_limited' }, { text: '這次好了。' }); await ask(page, 'x'); await expect(page.locator('.bad')).toContainText('太頻繁');
  await page.getByRole('button', { name: '再試一次' }).click(); await expect(page.locator('.log')).toContainText('這次好了'); await expect(page.locator('.bad')).toHaveCount(0);
  await script(page, { text: full, ms: 200 }); await ask(page, 'y'); await page.waitForTimeout(500); await page.getByRole('button', { name: '停止' }).click(); await idle(page); await expect(page.locator('.bad')).toHaveCount(0);
  const evil = structuredClone(days[0]); evil.slots[0].name = '<img src=x onerror=window.pwned=1>';
  await script(page, { text: '<b onclick=1>hi</b> [x](javascript:alert(1))' + ops({ set: 'title', value: '</script><img src=x onerror=window.pwned=1>' }, { set: 'day', n: 1, value: evil }) }); await ask(page, 'z'); await idle(page); await page.waitForTimeout(200);
  expect(await page.evaluate(() => (window as any).pwned)).toBeUndefined();
});
test('排到一半去看別份：在背後寫完；頁面被關掉的話說沒寫完，按一下就接著排', async ({ page }) => {
  const first = page.locator('.home .open').first(), start = async () => { await script(page, { text: full, ms: 120 }); await plan(page, '台南三天兩夜'); await expect(page.locator('.grow .done').first()).toContainText('赤崁樓'); }, whole = async () => { await tab(page, '行程'); await expect(cards(page)).toHaveCount(9); };
  await start(); await fresh(page); await expect(first).toContainText('正在寫'); await first.click(); await expect(page.locator('.wait')).toBeVisible(); await idle(page); await whole();
  await fresh(page); await start(); await fresh(page); await expect(page.locator('.toast')).toHaveText('「台南 3 天 2 夜」寫好了'); await expect(first).not.toContainText('正在寫'); await first.click(); await expect(page.locator('.did')).toContainText('排好了，3 天、9 站'); await whole();
  await fresh(page); await start(); await page.reload(); await expect(page.locator('.log .user').first()).toHaveText('台南三天兩夜'); await expect(page.locator('.bad')).toHaveText('剛才那句沒寫完。'); await expect(page.getByRole('button', { name: '再試一次' })).toHaveCount(0); await script(page, { text: full }); await page.getByRole('button', { name: /^把剩下的 [12] 天寫完$/ }).click(); await idle(page); await expect(page.locator('.bad')).toHaveCount(0); await expect(page.locator('.did')).toContainText('排好了，3 天、9 站'); await whole();
});
test('自己加一站：這裡查不到座標，說的是「要補」不是「衝突」，按一下就請 AI 補', async ({ page }) => {
  await page.locator('.home .open').first().click(); await tab(page, '行程'); await expect(page.locator('.act.ok')).toContainText('沒有衝突'); await expect(page.locator('.src')).toHaveCount(0); await page.locator('.act.ok').click(); await expect(page.locator('.sheet')).toContainText('營業時間是 AI 寫的，去之前先確認'); await done(page); await page.getByRole('button', { name: '自己排' }).first().click();
  await page.getByLabel('加一站').fill('神農街'); await page.getByRole('button', { name: '加進來' }).click(); await expect(page.locator('li.row')).toHaveCount(4); await done(page);
  await page.getByRole('button', { name: '1 處要補' }).click(); await expect(page.locator('.says li')).toHaveText(['第 1 天「神農街」還沒有地圖位置']);
  await script(page, { text: '補好了。' }); await page.getByRole('button', { name: '請 AI 補' }).click(); await idle(page); expect((await calls(page))[0].last).toContain('「神農街」還沒有地圖位置');
});
test('記帳：存在自己的雲端，換裝置還在；外幣自己填匯率；用講的也行', async ({ page }) => {
  await page.locator('.home .open').first().click(); await tab(page, '記帳'); const row = (t: string) => page.locator('.day-c button', { hasText: t }), save = () => done(page);
  await page.getByRole('button', { name: '記一筆' }).click(); await page.getByLabel('金額').fill('120'); await page.getByLabel('項目').fill('碗粿'); await save(); await expect(row('碗粿')).toContainText('NT$120');
  await page.getByRole('button', { name: '記一筆' }).click(); await page.getByLabel('幣別').selectOption('JPY'); await page.getByLabel('金額').fill('1000'); await page.getByLabel('項目').fill('拉麵'); await expect(page.locator('.sheet .hint').first()).toContainText('還沒有匯率'); await save(); await expect(row('拉麵')).toContainText('還沒有匯率'); await page.getByRole('button', { name: '填匯率' }).click(); await page.getByLabel('¥1 等於幾元台幣').fill('0.21'); await save(); await expect(row('拉麵')).toContainText('NT$210');
  await tab(page, '對話'); await script(page, { text: '{"add":[{"name":"牛肉湯","amount":150,"currency":"台幣"}]}' }); await ask(page, '牛肉湯 150 台幣'); await idle(page); await expect(page.locator('.did.cost')).toContainText('記好了：牛肉湯 NT$150'); expect((await calls(page))[0].last).not.toContain('<trip-ops>');
  // 排行程的那位也認得是在講帳，會轉過去記
  await script(page, { text: '好。\n<trip-ops>\n{"ledger":"飲料那個也算進去，剛才說的 65"}\n</trip-ops>' }, { text: '{"add":[{"name":"飲料","amount":65}]}' }); await ask(page, '飲料那個也算進去'); await idle(page); await expect(page.locator('.did.cost').last()).toContainText('飲料 NT$65', { timeout: 5000 }); expect((await calls(page)).length).toBe(2);
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.docs)['money-told']?.cards.length)).toBe(6); await page.evaluate(() => localStorage.clear()); await again(page); await page.locator('.home .open').first().click(); await tab(page, '記帳'); await expect(page.locator('.day-c li')).toHaveCount(4); await row('碗粿').click(); await page.getByRole('button', { name: '刪掉這筆' }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.docs)['money-told'].cards.filter((c: any) => c.gone).length)).toBe(1); await again(page); await page.locator('.home .open').first().click(); await tab(page, '記帳'); await expect(page.locator('.day-c li')).toHaveCount(3); await expect(page.locator('.home .open')).toHaveCount(0);
});

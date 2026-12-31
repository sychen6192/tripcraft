// 一眼看得懂、對得到：路線圖、地圖、接下來去哪，還有清單怎麼動。為什麼要這樣，寫在 DESIGN.md。
import { expect, test, type Page } from '@playwright/test';
import { ask, cards, device, done, fresh, HOME, idle, plan, quiet, tab, trip } from './helpers.ts';

const WIDE = { width: 1280, height: 800 }, DAY2 = '2027-03-13T';
const open = async (p: Page, x: unknown = trip) => { await p.locator('#file').setInputFiles({ name: 'trip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(x)) }); await expect(p.locator('.toast')).toHaveText('匯入好了'); };
/** 過了一陣子再回來看：時間換掉，畫面自己要跟著換 */
const later = async (p: Page, time: string) => { await p.clock.setFixedTime(new Date(`${DAY2}${time}:00+08:00`)); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); };
const map = (p: Page) => p.getByRole('dialog', { name: '地圖' }), pins = '.leaflet-marker-icon';

test('首頁認得出是哪一趟：每一份都有自己的路線；旅途中最上面那份寫著接下來去哪，時間過了自己會換', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, undefined, DAY2 + '14:00:00+08:00'); await open(p); await fresh(p); await open(p, { title: '還沒查位置的 1 天', startDate: '2027-05-01', days: [{ slots: [{ name: '某個地方', time: '10:00–11:00' }, { name: '另一個地方', time: '12:00–13:00' }] }] }); await fresh(p);
  const [now, next] = [0, 1].map(i => p.locator('#list .open').nth(i)); await expect(now).toContainText('台南 3 天 2 夜'); await expect(now.locator('small').first()).toHaveText('旅途第 2 天・3/12（五）・3 天'); await expect(now.locator('small.next')).toHaveText('接下來 18:00　花園夜市');
  await expect(now.locator('.way .pt')).toHaveCount(3); await expect(now.locator('.way .halo')).toHaveCount(1); // 旅途中只畫今天的，接下來那一站大一點
  await expect(next.locator('.tile svg')).toHaveCount(1); await expect(next.locator('.way')).toHaveCount(0); // 沒有一站知道位置，放圖示，不是一張空的圖
  await later(p, '21:00'); await expect(now.locator('small.next')).toHaveText('明天 10:00　臺南國家美術館（原南美館 2 館）'); await expect(now.locator('.way .pt')).toHaveCount(9);
  await p.getByRole('button', { name: '編輯' }).click(); await expect(p.locator('#list span.tile')).toHaveCount(2); expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390); expect(errors).toEqual([]); await c.close();
});
test('在對話裡看著路線長出來；排好留一張圖，按圖也打得開行程；往上看舊的，按一下就回到最後一句', async ({ page }) => {
  const errors = await quiet(page); await page.goto(HOME); await plan(page); await expect(page.locator('.grow .way .pt')).not.toHaveCount(0); await idle(page);
  const pic = page.locator('.did .pic'); await expect(pic.locator('.way .pt')).toHaveCount(9); await expect(pic.locator('.way text').first()).toHaveText('赤崁樓'); await pic.click(); await expect(cards(page)).toHaveCount(9); await tab(page, '對話');
  await ask(page, '第二天鬆一點'); await idle(page); await expect(pic).toHaveCount(1); // 沒有改到行程，圖還在上次改的那一則
  const end = page.getByRole('button', { name: '回到最後一句' }), left = () => page.locator('.chat .scroll-y').evaluate(b => Math.round(b.scrollHeight - b.scrollTop - b.clientHeight)); await expect(end).toHaveCount(0); await page.setViewportSize({ width: 390, height: 480 }); await expect.poll(left).toBeLessThan(4); await page.locator('.chat .scroll-y').evaluate(b => { b.scrollTop = 0; });
  await end.click(); await expect.poll(left).toBeLessThan(4); await expect(end).toHaveCount(0); expect(errors).toEqual([]);
});
test('天數多的，小手機上也一直看得到路線和正在寫的那一天；後面還沒輪到的併成一列', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, { width: 320, height: 568 }), li = p.locator('.grow li'), days = () => li.locator('b').allTextContents(); await plan(p, '環島十天'); await expect(li.last()).toHaveText(/^第 \d+ 到 10 天$/);
  /** 圖整張在、正在寫的那一天在圖的下面、沒有被擠到底下 */ const seen = () => p.locator('.chat .scroll-y').evaluate(b => { const [box, way, on] = [b, ...['.way', '.on'].map(s => b.querySelector('.grow ' + s)!)].map(e => e.getBoundingClientRect()); return way.top > box.top - 1 && on.top > way.bottom - 1 && on.bottom < box.bottom + 1; });
  await expect(p.locator('.grow .done')).toHaveCount(6, { timeout: 20_000 }); expect((await days()).slice(-2)).toEqual(['第 7 天', '第 8 到 10 天']); await expect.poll(seen).toBe(true);
  await expect(p.locator('.grow .done')).toHaveCount(8); expect((await days()).slice(-2)).toEqual(['第 9 天', '第 10 天']); await expect.poll(seen).toBe(true); // 剩兩天就不用併了
  await idle(p); const names = await p.locator('.did .pic text').allTextContents(); expect(names.length).toBeGreaterThan(5); expect(new Set(names.map(x => x.slice(0, 2))).size, '疊成一點的只寫一個名字').toBe(names.length); expect(errors).toEqual([]); await c.close();
});
test('排到一半按停止：一行講清楚排到第幾天，圖還在；按一下就接著排，一樣看著它長', async ({ page }) => {
  const errors = await quiet(page), did = page.locator('.did'), more = page.getByRole('button', { name: /^把剩下的/ }); await page.goto(HOME); await plan(page, '環島十天'); await expect(page.locator('.grow .done')).toHaveCount(6, { timeout: 20_000 }); await page.getByRole('button', { name: '停止' }).click(); await idle(page);
  const said = /^排到第 (\d+) 天，還差 (\d+) 天$/.exec(await did.locator('>span').first().innerText())!, [have, left] = [+said[1], +said[2]]; expect(have + left).toBe(10); await expect(did.locator('.pic .pt')).toHaveCount(have * 3); await expect(more).toHaveText(`把剩下的 ${left} 天寫完`);
  await page.reload(); await expect(did).toContainText(`還差 ${left} 天`); await more.click(); await expect(page.locator('.grow .done')).toHaveCount(have + 1); await expect(page.locator('.grow .way .pt')).toHaveCount(have * 3 + 3); // 重新打開也在；已經排好的也畫進去
  await idle(page); const end = did.filter({ hasText: '排好了，10 天、30 站' }); await expect(end).toHaveCount(1); await expect(more).toHaveCount(0);
  await end.getByRole('button', { name: '復原' }).click(); await tab(page, '行程'); await expect(page.locator('.day')).toHaveCount(have); expect(errors).toEqual([]);
});
test('第一天還沒寫好就按停止：說得清楚，按「開始排」照剛才選的重來', async ({ page }) => {
  const sent: any[] = []; page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/chat')) sent.push(r.postDataJSON()); }); await page.goto(HOME); await page.route('**/api/chat', async r => { await new Promise(f => setTimeout(f, 1500)); await r.continue().catch(() => {}); });
  await ask(page, '台南三天兩夜，兩個人'); await page.getByRole('button', { name: '開始排' }).click(); await page.getByRole('button', { name: '停止' }).click(); await idle(page); await page.unroute('**/api/chat'); await expect(page.locator('.did')).toHaveCount(0); await page.getByRole('button', { name: '開始排' }).click(); await idle(page);
  await expect(page.locator('.did')).toContainText('排好了，3 天、9 站'); expect(sent.at(-1).trip.brief).toEqual(expect.objectContaining({ days: 3, people: 2 })); expect(sent.at(-1).trip.startDate).toBe(sent[0].trip.startDate);
});
test('等第一天的時候，行程頁先擺出它會長成的樣子；排好就收掉', async ({ page }) => {
  await page.goto(HOME); await plan(page); await tab(page, '行程'); const wait = page.locator('.soon.on'); await expect(wait).toContainText('正在排'); await expect(wait.locator('.bone')).toHaveCount(3); await expect(cards(page)).not.toHaveCount(0); await expect(page.locator('.disclaimer')).toBeAttached();
  await idle(page); await expect(cards(page)).toHaveCount(9); await expect(page.locator('.soon')).toHaveCount(0);
});
test('自己排：圖照現在的順序畫；拿掉一站、換一天，面板和上面那排都不會跳', async ({ browser }) => {
  for (const at of [undefined, WIDE]) {
    const { c, p, errors } = await device(browser, HOME, at); await open(p); if (!at) await tab(p, '行程'); await p.getByRole('button', { name: '自己排' }).nth(1).click(); await p.locator('dialog.sheet').evaluate(e => Promise.all(e.getAnimations().map(a => a.finished)).then(() => 0)); // 等面板停好再量
    const fixed = () => p.locator('dialog.sheet').evaluate(e => [e, e.querySelector('.days')!].map(x => Math.round(x.getBoundingClientRect().top))), was = await fixed(), nums = () => p.locator('.lay .way .no').evaluateAll(a => Object.fromEntries(a.map(e => [(e as SVGElement).style.transform, e.textContent])));
    const first = await nums(); expect(Object.values(first)).toEqual(['1', '2', '3']); await p.locator('.grip').first().press('ArrowDown'); const [a, b, d] = Object.keys(first); expect(await nums()).toEqual({ [a]: '2', [b]: '1', [d]: '3' });
    await p.getByRole('button', { name: '拿掉「花園夜市」' }).click(); await expect(p.locator('.stops .row')).toHaveCount(2); await expect(p.locator('.lay .way .no')).toHaveCount(2); expect(await fixed()).toEqual(was);
    await p.locator('.days').getByRole('button', { name: '第 3 天' }).click(); await expect(p.locator('.stops .row')).toHaveCount(3); expect(await fixed()).toEqual(was); await done(p); await expect(cards(p)).toHaveCount(8); expect(errors).toEqual([]); await c.close();
  }
});
test('站跟站只差幾十公尺、或在同一棟樓：每個號碼都在自己的圓圈正中間，也分得開', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME), day = (...a: [string, number, number][]) => ({ slots: a.map(([name, lat, lng], i) => ({ name, lat, lng, time: `${10 + i}:00–${10 + i}:50` })) });
  await open(p, { title: '走路逛的 2 天', startDate: '2027-05-01', days: [day(['西門紅樓', 25.04205, 121.50672], ['電影主題公園', 25.04442, 121.50462], ['武昌街', 25.04447, 121.50466], ['峨眉街', 25.04331, 121.50758]), day(['一樓', 25.0339, 121.5645], ['二樓', 25.0339, 121.5645], ['三樓', 25.03392, 121.56452])] });
  await tab(p, '行程'); await p.getByRole('button', { name: '自己排' }).first().click();
  for (const [n, many] of [[1, 4], [2, 3]]) {
    await p.locator('.days').getByRole('button', { name: `第 ${n} 天` }).click(); await expect(p.locator('.lay .no')).toHaveCount(many);
    const [no, dot] = await p.locator('.lay').evaluate(e => ['.no', '.pt'].map(s => [...e.querySelectorAll<SVGGraphicsElement>(s)].map(x => { const m = x.getScreenCTM()!, d = /^M(-?[\d.]+) (-?[\d.]+)/.exec(x.getAttribute('d') ?? 'M0 0')!; return [m.a * +d[1] + m.e, m.d * +d[2] + m.f]; })));
    for (const [i, [x, y]] of no.entries()) { expect(Math.hypot(x - dot[i][0], y - dot[i][1]), `第 ${n} 天的 ${i + 1}`).toBeLessThan(1); for (const [a, b] of no.slice(i + 1)) expect(Math.hypot(x - a, y - b)).toBeGreaterThan(22); }
  }
  expect(errors).toEqual([]); await c.close();
});
test('電腦上行程和地圖並排：按哪一站的號碼，地圖就打開哪一站；游標移到哪一站，哪一個圖釘變大', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, WIDE); await open(p); await expect(p.locator(pins)).toHaveCount(9); const [days, box] = [(await p.locator('.trip__days').boundingBox())!, (await p.locator('.map-box').boundingBox())!]; expect(days.x + days.width).toBeLessThanOrEqual(box.x); await expect(p.getByRole('button', { name: '打開地圖' })).toHaveCount(0);
  const no = p.getByRole('button', { name: '在地圖上看「花園夜市」' }); await no.click(); await expect(p.locator('.leaflet-popup')).toContainText('花園夜市'); await expect(p.locator(pins)).toHaveCount(3); await expect(p.locator('.map-days [aria-pressed=true]')).toHaveText(/Day 2/); await expect(no).toBeInViewport();
  // 小視窗整個看得到，沒有被推到地圖外面
  await expect.poll(() => p.locator('#map').evaluate(m => { const a = m.getBoundingClientRect(), b = m.querySelector('.leaflet-popup-content-wrapper')!.getBoundingClientRect(); return b.left >= a.left && b.right <= a.right && b.top >= a.top; })).toBe(true);
  await p.locator('#s2-1').hover(); await expect(p.locator('.route-pin__num.hot')).toHaveText('4'); await p.locator('.top').hover(); await expect(p.locator('.route-pin__num.hot')).toHaveCount(0);
  await p.locator('.leaflet-popup').getByRole('link', { name: '行程說明' }).click(); await expect(p.locator('#s2-3')).toBeFocused(); expect(errors).toEqual([]); await c.close();
});
test('手機讀到哪一天，地圖就打開哪一天；按「行程說明」回到那一站；圖磚載不到也看得到路線', async ({ page }) => {
  const errors = await quiet(page); await page.goto(HOME); await open(page); await tab(page, '行程'); const far = page.getByRole('button', { name: '打開地圖' }), sheet = map(page), day = (name: string) => sheet.getByRole('button', { name, exact: true });
  await page.locator('.ov__day a').nth(2).click(); await far.click(); await expect(day('第 3 天')).toHaveAttribute('aria-pressed', 'true'); await expect(sheet.locator(pins)).toHaveCount(3); await day('全部').click(); await expect(sheet.locator(pins)).toHaveCount(9);
  const high = await sheet.evaluate(e => e.getBoundingClientRect().height / innerHeight); expect(high).toBeGreaterThan(0.85); await page.keyboard.press('Escape'); await expect(sheet).toHaveCount(0); await expect(far).toBeFocused(); await expect(page.locator('#day-3')).toBeInViewport();
  await page.getByRole('button', { name: '在地圖上看「花園夜市」' }).click(); await expect(day('第 2 天')).toHaveAttribute('aria-pressed', 'true'); await expect(sheet.locator('.leaflet-popup')).toContainText('花園夜市'); await expect(sheet.locator('.leaflet-control-zoom')).toBeHidden(); // 不要蓋住站名
  expect(await sheet.locator('.leaflet-popup-content').evaluate(e => { const x = e.getBoundingClientRect().left, a = [...e.querySelectorAll('a')].map(n => n.getBoundingClientRect()); return a.filter((r, i) => !i || r.top > a[i - 1].top + 9).map(r => Math.round(r.left - x)); }), '每一行都從最左邊開始').toEqual([0, 0]); await sheet.getByRole('link', { name: '行程說明' }).click(); await expect(sheet).toHaveCount(0); await expect(page.locator('#s2-3')).toBeInViewport(); await expect(page.locator('#s2-3')).toBeFocused();
  // 安平古堡和安平樹屋幾乎疊在一起：打開哪一站，它的號碼就在最上面。關掉小視窗，地圖還在
  const top = () => sheet.locator(pins).evaluateAll(a => (a as HTMLElement[]).sort((x, y) => +y.style.zIndex - +x.style.zIndex)[0].textContent); await page.getByRole('button', { name: '在地圖上看「安平樹屋・德記洋行」' }).click(); await expect(sheet.locator('.leaflet-popup')).toContainText('安平樹屋'); expect(await top()).toBe('5');
  await sheet.getByRole('button', { name: '關閉' }).click(); await expect(sheet.locator('.leaflet-popup')).toHaveCount(0); expect(await top()).toBe('4'); await expect(sheet.locator('.route-pin:focus')).toHaveText('5'); await expect(sheet.getByRole('button', { name: '放大' })).toBeVisible(); await page.keyboard.press('Escape'); await expect(sheet).toHaveCount(0);
  // 頁面上那張看得到的時候，不用再放一顆；讀預算用不到，也不要蓋住金額
  for (const name of ['地圖', '預算']) { await page.getByRole('navigation', { name: '跳到' }).getByRole('button', { name, exact: true }).click(); await expect(far).toHaveCount(0); await page.getByRole('navigation', { name: '跳到' }).getByRole('button', { name: 'Day 2' }).click(); await expect(far).toBeVisible(); } expect(errors).toEqual([]);
  await page.route(/tile\.openstreetmap\.org|wmts\.nlsc\.gov\.tw|cyberjapandata\.gsi\.go\.jp/, r => r.abort()); await page.reload(); await tab(page, '行程'); await page.getByRole('button', { name: '在地圖上看「安平古堡」' }).click(); await expect(sheet.getByText('地圖載不到，先看路線')).toBeVisible(); await expect(sheet.locator('.way .no')).toHaveText(['4', '5', '6']);
});
test('旅途中底下寫著接下來去哪、還有多久：按下去捲到那一站，導航直接打開，地圖打開的就是那一站；時間過了自己換，走完換成明天第一站', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, undefined, DAY2 + '17:20:00+08:00'); await open(p); await tab(p, '行程'); const bar = p.getByRole('region', { name: '接下來' }), go = bar.getByRole('button').first(); await expect(go).toHaveText('接下來・還有 40 分鐘18:00花園夜市');
  await go.click(); await expect(p.locator('#s2-3')).toBeInViewport(); await expect(p.locator('#s2-3')).toHaveClass(/flash/); await expect(bar.getByRole('link', { name: '導航' })).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/.+23\.0/);
  // 地圖就在這一條裡，不再另外浮一顆蓋住正在讀的字
  await expect(p.getByRole('button', { name: '打開地圖' })).toHaveCount(1); const look = bar.getByRole('button', { name: '打開地圖' }); await look.click(); await expect(map(p).getByRole('button', { name: '第 2 天', exact: true })).toHaveAttribute('aria-pressed', 'true'); await expect(map(p).locator('.leaflet-popup')).toContainText('花園夜市'); await p.keyboard.press('Escape'); await expect(map(p)).toHaveCount(0); await expect(look).toBeFocused();
  await later(p, '10:30'); await expect(go).toHaveText('現在在安平古堡，到 11:1511:25安平樹屋・德記洋行'); await later(p, '19:00'); await expect(go).toHaveText('現在在花園夜市，到 20:30明天 10:00臺南國家美術館（原南美館 2 館）'); await later(p, '21:30'); await expect(go).toHaveText('明天第一站10:00臺南國家美術館（原南美館 2 館）');
  expect(errors).toEqual([]); await c.close(); const b = await device(browser, HOME, undefined, '2027-03-20T10:00:00+08:00'); await open(b.p); await tab(b.p, '行程'); await expect(cards(b.p)).toHaveCount(9); await expect(b.p.locator('.going')).toHaveCount(0); await b.c.close(); // 回來了就不用再講
});
test('用鍵盤走一遍行程頁：停在哪裡都看得到，不會被「地圖」、別的圖釘蓋住；上面那排只露一半的會整個捲出來', async ({ browser }) => {
  const { c, p, errors } = await device(browser, HOME, { width: 320, height: 568 }); await open(p); await tab(p, '行程'); const go = (name: string) => p.locator('.jump').getByRole('button', { name, exact: true }).click();
  await go('地圖'); await expect(p.locator(pins)).toHaveCount(9); await go('總覽'); await expect(p.getByRole('button', { name: '打開地圖' })).toBeVisible(); await expect(p.locator('.toast')).toHaveCount(0, { timeout: 12_000 }); await p.locator('.jump button').first().focus(); const hid: string[] = []; let steps = 0;
  for (; steps < 220; steps++) {
    const now = await p.evaluate(() => {
      const deep = (r: Document | ShadowRoot, f: (r: Document | ShadowRoot) => Element | null): Element | null => { const e = f(r), s = e?.shadowRoot; return (s && deep(s, f)) || e; }, e = deep(document, r => r.activeElement)!, b = e.getBoundingClientRect(); if (e === document.body) return null; // 走完了
      return [(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 20), Math.round(b.top), [0.15, 0.5, 0.85].every(x => { const t = deep(document, r => r.elementFromPoint(b.left + b.width * x, b.top + b.height / 2)); return !!t && (e.contains(t) || t.contains(e)); })] as const;
    }); if (!now) break; if (!now[2]) hid.push(`${now[0]}@${now[1]}`); await p.keyboard.press('Tab');
  }
  expect(hid).toEqual([]); expect(steps).toBeGreaterThan(100); expect(errors).toEqual([]); await c.close();
});
test('清單多一列、少一列，其他的滑過去，不是用跳的；開了減少動態就直接換好', async ({ browser }) => {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    const c = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, reducedMotion }), p = await c.newPage(), errors = await quiet(p), moves = reducedMotion === 'no-preference'; await p.goto(HOME); for (const title of ['第一份', '第二份', '第三份']) { await open(p, { ...trip, title }); await fresh(p); }
    /** 按下去，看下一格有幾列正在滑 */
    const press = (sel: string) => p.evaluate(sel => { document.querySelector<HTMLElement>(sel)!.click(); return new Promise<number>(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(document.getAnimations().filter(a => a.id === 'flow').length)))); }, sel), rest = () => expect.poll(() => p.evaluate(() => document.getAnimations().filter(a => a.id === 'flow').length + document.querySelectorAll('[data-flow]').length)).toBe(0);
    await p.getByRole('button', { name: '編輯' }).click(); await rest(); await expect(p.locator('#list .minus')).toHaveCount(3); expect((await press('#list .minus')) > 0, '刪掉第一份').toBe(moves); await expect(p.locator('#list .minus')).toHaveCount(2); await rest();
    expect((await press('.toast button')) > 0, '復原').toBe(moves); await expect(p.locator('#list .minus')).toHaveCount(3); await rest(); await p.getByRole('button', { name: '完成' }).click(); await p.locator('#list .open').first().click(); await tab(p, '行程'); await p.getByRole('button', { name: '自己排' }).first().click(); await expect.poll(() => p.evaluate(() => document.querySelector('dialog.sheet')?.getAnimations().length)).toBe(0); // 等面板滑完
    expect((await press('.stops .card>.icon')) > 0, '拿掉第一站').toBe(moves); await expect(p.locator('.stops .row')).toHaveCount(2); await rest(); expect(errors).toEqual([]); await c.close();
  }
});

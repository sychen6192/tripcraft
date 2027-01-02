// 不順的時候：匯入壞掉的檔案、開兩個分頁、登入過期、主機剛好壞掉、沒有網路、次數用完、這台存不下
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { again, ask, cards, cloud, deaf, device, done, dozy, edit, fresh, HOME, idle, mail, plan, quiet, ready, sent, signIn, signUp, stored, tab, trip } from './helpers.ts';

const put = (p: Page, x: unknown) => p.locator('#file').setInputFiles({ name: 'trip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(x)) });
const list = (p: Page) => p.locator('#list .open'), sums = (p: Page) => p.locator('.sums'), note = (p: Page) => p.locator('.sheet .lead'), shut = (p: Page) => p.getByRole('button', { name: '取消' }).click();
const spend = async (p: Page, n: number, what: string) => { await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill(String(n)); await p.getByLabel('項目').fill(what); await done(p); await expect(p.locator('.day-c button', { hasText: what })).toBeVisible(); };
/** 旁邊再開一個分頁，同一份行程 */
const beside = async (c: BrowserContext, p: Page) => { const q = await c.newPage(); await quiet(q); await q.goto(p.url()); return q; };
/** 雲端那份：每天幾站、對話幾句 */
const above = (p: Page) => p.evaluate(async () => { const x = await (await fetch('./api/trips/' + Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!.slice(9))).json() as { trip?: { days: { slots: unknown[] }[] }; messages?: unknown[] }; return `${x.trip?.days.map(d => d.slots.length).join('/')}，${x.messages?.length} 句`; });
const hide = (p: Page) => p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
const EXPIRED = '登入過期了，再登入一次，新的修改才存得上去。', LOCAL = '登入過期了，新的修改只留在這台裝置上。';

test('匯入壞掉的檔案：欄位改得過來就改，首頁照樣打得開；裡面沒有行程的就說找不到', async ({ browser }) => {
  const { c, p, errors } = await device(browser), toast = p.locator('.toast'); await put(p, { ...trip, startDate: 20270312, title: { zh: '台南' } }); await expect(toast).toHaveText('匯入好了'); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); await fresh(p); await expect(list(p)).toHaveCount(1);
  for (const x of [{ days: [1, null] }, { days: [] }, { trips: [{ trip: { days: [3] } }] }]) { await put(p, x); await expect(toast).toContainText('找不到行程資料'); } await put(p, { trips: [{ trip: { ...trip, startDate: {} } }, { trip }] }); await expect(toast).toHaveText('匯入了 2 份行程'); await expect(list(p)).toHaveCount(3);
  // 改版之前就存進來的壞檔，重新打開也要看得到、刪得掉
  await p.evaluate(t => { localStorage['tpw:trip:old'] = JSON.stringify({ id: 'old', updatedAt: 1, trip: { ...t, startDate: 5, title: {} }, messages: {}, chips: 'x' }); }, trip); await again(p); await expect(list(p)).toHaveCount(4); await list(p).last().click(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); expect(errors).toEqual([]); await c.close();
});
test('離線時改的，連上的那一刻主機剛好壞掉：過一會兒自己補上去，不用再打開那一份', async ({ browser }) => {
  const { c, p } = await ready(browser); await p.clock.install(); await c.setOffline(true); await edit(p, '赤崁樓'); await fresh(p); let bad = 0; await p.route('**/api/**', r => { bad++; return r.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502</h1>' }); });
  await c.setOffline(false); await expect.poll(() => bad).toBeGreaterThan(0); await p.unroute('**/api/**'); // 撥快三十秒，還在路上的會當成等太久。所以隔一下再撥，讓回應先回來
  const owed = () => p.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('tpw:trip:') && JSON.parse(localStorage[k]).pending?.length)); await expect.poll(async () => { await p.clock.fastForward(30_000); return [(await cloud(p)).days[0].slots.length, await owed()]; }, { intervals: [2000], timeout: 30_000 }).toEqual([2, false]); await c.close();
});
test('換一台登入，跟雲端拿行程那一次剛好沒拿到：講一聲、過一會兒自己再拿；從連結打開的那份不能說成刪掉了', async ({ browser }) => {
  const a = await ready(browser), url = a.p.url(), b = await device(browser), note = b.p.getByText('雲端的還沒拿到，等一下會再試。'), WHY = '查太快了，等一分鐘再來'; let bad = true; await b.c.route('**/api/trips/sync', r => (bad ? r.fulfill({ status: 429, json: { error: WHY } }) : r.fallback()));
  await signIn(b.p, a.email); await expect(note).toBeVisible(); await expect(list(b.p)).toHaveCount(0); const q = await b.c.newPage(); await quiet(q); await q.clock.install(); await q.goto(url); await expect(q.locator('.toast')).toHaveText(WHY); await expect(q.locator('.home')).toBeVisible(); expect(q.url()).toBe(url);
  bad = false; await expect.poll(async () => { await q.clock.fastForward(21_000); return cards(q).count(); }, { intervals: [1500], timeout: 30_000 }).toBe(9); expect(q.url()).toBe(url); await expect(list(b.p)).toHaveCount(1); await expect(note).toHaveCount(0); await a.c.close(); await b.c.close();
});
test('這一頁改了、聊了、記了，還沒送出去就被關掉；旁邊的分頁還沒聽到，剛好也存了一次：三樣都不能被它蓋掉', async ({ browser }) => {
  const { c, p, email } = await ready(browser), b = await device(browser), names = async (x: Page) => (await cloud(x)).days[0].slots.map(s => s.name); await signIn(b.p, email); await list(b.p).click(); const q = await c.newPage(); await quiet(q); await dozy(q); await q.goto(p.url()); await tab(q, '行程'); await expect(cards(q)).toHaveCount(9); await tab(q, '記帳');
  // 這一頁：修改、對話、帳都送不出去
  await deaf(q); for (const x of ['ops', 'chat', 'money']) await p.route(`**/api/trips/*/${x}`, r => (r.request().method() === 'GET' ? r.fallback() : r.abort())); await tab(p, '對話'); await ask(p, '早餐吃什麼'); await idle(p); await tab(p, '行程'); await edit(p, '赤崁樓'); await tab(p, '記帳'); await spend(p, 60, '這頁記的');
  // 另一台也改、也記、也聊。還沒聽到的那頁從主機聽到，跟著存
  await tab(b.p, '記帳'); await spend(b.p, 70, '別台記的'); await tab(b.p, '對話'); await ask(b.p, '晚餐吃什麼'); await idle(b.p); await tab(b.p, '行程'); await edit(b.p, '林百貨'); await stored(b.p); await sent(b.p);
  await expect(q.locator('.day-c button', { hasText: '別台記的' })).toBeVisible(); await tab(q, '行程'); await expect(q.locator('.stop__name', { hasText: '林百貨' })).toHaveCount(0); await q.evaluate(() => dispatchEvent(new Event('online'))); await expect.poll(() => q.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('tpw:chat:') && localStorage[k].includes('晚餐吃什麼')))).toBe(true); await p.close();
  // 都關掉再打開：三樣都在，也都送上去了
  await q.close(); const r = await c.newPage(); await quiet(r); await r.goto(b.p.url()); await stored(r); await sent(r); await expect.poll(() => names(r)).toEqual(['大東夜市']); await tab(r, '記帳'); for (const x of ['這頁記的', '別台記的']) await expect(r.locator('.day-c button', { hasText: x })).toHaveCount(1); await tab(r, '對話'); for (const x of ['早餐吃什麼', '晚餐吃什麼']) await expect(r.locator('.log .user', { hasText: x })).toHaveCount(1); await c.close(); await b.c.close();
});
test('兩個分頁同一刻存，後寫的蓋掉先寫的：回到首頁的那一頁也會自己補回去，登出會先問，連上就送得出去', async ({ browser }) => {
  const { c, p } = await ready(browser), q = await c.newPage(); await quiet(q); await q.goto(HOME); await expect(list(q)).toHaveCount(1); await tab(p, '記帳'); await spend(p, 50, '車票'); await sent(p); await stored(p);
  const old = await p.evaluate(() => Object.entries(localStorage).filter(([k]) => /^tpw:(trip|chat|money):/.test(k))); expect(old).toHaveLength(3); for (const x of ['ops', 'chat', 'money']) await c.route(`**/api/trips/*/${x}`, r => (r.request().method() === 'GET' ? r.fallback() : r.abort()));
  await spend(p, 60, '這頁記的'); await tab(p, '對話'); await ask(p, '早餐吃什麼'); await idle(p); await tab(p, '行程'); await edit(p, '赤崁樓'); await fresh(p); await q.evaluate(x => { for (const [k, v] of x) localStorage.setItem(k, v); }, old);
  const kept = () => q.evaluate(() => { const at = (x: string) => JSON.parse(localStorage[Object.keys(localStorage).find(k => k.startsWith(x))!]), t = at('tpw:trip:'), m = at('tpw:money:'); return { 站: t.trip.days[0].slots.map((s: any) => s.name).join(), 還沒送: t.pending?.length ?? 0, 聊了: JSON.stringify(at('tpw:chat:').messages).includes('早餐吃什麼'), 帳: m.cards.filter((x: any) => x.k === 'cost').map((x: any) => x.name).sort().join(), 帳沒送: m.dirty.length }; }); await expect.poll(kept).toEqual({ 站: '林百貨,大東夜市', 還沒送: 1, 聊了: true, 帳: '車票,這頁記的', 帳沒送: 1 });
  await p.getByRole('button', { name: /^帳號/ }).click(); await p.getByRole('button', { name: '登出', exact: true }).click(); const sure = p.getByRole('alertdialog', { name: '登出？' }); await expect(sure).toContainText('有修改還沒存上雲端，登出就不見了。'); await sure.getByRole('button', { name: '取消' }).click();
  for (const x of ['ops', 'chat', 'money']) await c.unroute(`**/api/trips/*/${x}`); await p.evaluate(() => dispatchEvent(new Event('online'))); await stored(p); await sent(p); expect((await cloud(p)).days[0].slots).toHaveLength(2); await c.close();
});
test('兩個分頁手上的差很多、都還沒送，帳本裡又有壞掉的一筆：換成同一份就停，不會一直互相改寫', async ({ browser }) => {
  const { c, p } = await ready(browser), q = await c.newPage(); await quiet(q); await c.route('**/api/trips/**', r => r.abort()); await q.goto(p.url()); await tab(q, '記帳'); await tab(p, '記帳'); await spend(p, 50, '車票'); await expect(q.locator('.day-c button', { hasText: '車票' })).toBeVisible();
  // 兩邊各自聊滿六十則、一句都不一樣；帳上標著有一筆沒送，可是沒有那一筆
  const write = (x: Page, who: string) => x.evaluate(who => { const at = (k: string) => Object.keys(localStorage).find(x => x.startsWith(k))!, chat = JSON.parse(localStorage[at('tpw:chat:')]), book = JSON.parse(localStorage[at('tpw:money:')]); localStorage.setItem(at('tpw:chat:'), JSON.stringify({ ...chat, owe: true, messages: Array.from({ length: 60 }, (_, i) => ({ id: who + i, role: i % 2 ? 'assistant' : 'user', parts: [{ type: 'text', text: who + i }] })) })); localStorage.setItem(at('tpw:money:'), JSON.stringify({ ...book, dirty: [...new Set([...book.dirty, 'c_lost'])] })); }, who); await write(q, '甲'); await expect(p.locator('.log .user', { hasText: '甲58' })).toHaveCount(1); await write(p, '乙'); await expect(q.locator('.log .user', { hasText: '乙58' })).toHaveCount(1);
  const count = (x: Page) => x.evaluate(async () => { let n = 0; const f = (e: StorageEvent) => { if (/^tpw:(trip|chat|money):/.test(e.key ?? '')) n++; }; addEventListener('storage', f); await new Promise(ok => setTimeout(ok, 1500)); removeEventListener('storage', f); return n; }); expect(Math.max(...(await Promise.all([count(p), count(q)])))).toBeLessThan(5); await c.close();
});
test('登入過期，隔天打開繼續記帳、改行程：再登入就補上去，帳上還是一個人，不會欠自己錢', async ({ browser }) => {
  const { c, p, email } = await ready(browser), code = (await mail(email)).code; await tab(p, '記帳'); await spend(p, 100, '車票'); await sent(p);
  await c.clearCookies(); await p.reload(); await expect(note(p)).toHaveText(EXPIRED); await shut(p); await expect(p.locator('.banner')).toContainText(LOCAL); await p.reload(); await expect(p.locator('.banner')).toContainText(LOCAL); await tab(p, '行程'); await edit(p, '赤崁樓'); await tab(p, '記帳'); await expect(sums(p)).toContainText('NT$100'); await spend(p, 350, '牛肉湯'); await expect(sums(p)).toContainText('你花了NT$450'); await expect(p.locator('.crew li')).toHaveCount(2);
  await p.locator('.banner').getByRole('button', { name: '登入' }).click(); await p.getByLabel('信箱').fill(email); await p.getByLabel('信箱').press('Enter'); await p.getByLabel('或輸入信裡的 6 位數').fill(code); await expect(p.locator('.toast')).toHaveText('已登入'); await expect(p.locator('.banner')).toHaveCount(0); await stored(p); expect((await cloud(p)).days[0].slots).toHaveLength(2);
  await expect(sums(p)).toContainText('你花了NT$450'); await expect(sums(p)).not.toContainText('你要給別人'); await expect(p.locator('.crew li')).toHaveCount(2);
  const rows = () => p.evaluate(async () => { const id = Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!.slice(9); return (await (await fetch(`./api/trips/${id}/money?since=0`)).json()).rows as { k: string; by?: string; id: string }[]; }); await expect.poll(async () => (await rows()).filter(r => r.k === 'cost').length).toBe(2); expect((await rows()).filter(r => r.k === 'who')).toHaveLength(1); expect(new Set((await rows()).filter(r => r.k === 'cost').map(r => r.by)).size).toBe(1); await c.close();
});
test('舊版登入過期時記的帳，自己還叫 me：打開就接回同一個人', async ({ browser }) => {
  const { c, p } = await ready(browser); await tab(p, '記帳'); await spend(p, 100, '車票'); await sent(p); await fresh(p);
  await p.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith('tpw:money:'))!, b = JSON.parse(localStorage[k]), m = Date.now(); b.cards.push({ k: 'who', id: 'me', name: '我', m }, { k: 'cost', id: 'c_old', name: '牛肉湯', amt: 350, cur: 'TWD', rate: 1, date: '2027-03-12', at: m, by: 'me', to: ['me'], cat: 'food', m }); b.dirty.push('me', 'c_old'); localStorage[k] = JSON.stringify(b); });
  await again(p); await list(p).first().click(); await tab(p, '記帳'); await expect(sums(p)).toContainText('你花了NT$450'); await expect(p.locator('.crew li')).toHaveCount(2); await expect(sums(p)).not.toContainText('你要給別人'); await c.close();
});
test('沒登入、開兩個分頁：一邊在寫，另一邊跟著長；在另一邊改，兩邊都在，不會蓋掉', async ({ browser }) => {
  const { c, p, errors } = await device(browser); await plan(p); await expect(p.locator('.grow .done').first()).toBeVisible({ timeout: 20_000 }); const q = await beside(c, p); await expect(q.locator('.banner')).toContainText('另一個分頁正在請 AI 改行程'); await idle(p); await tab(q, '行程'); await expect(q.locator('.day')).toHaveCount(3); await expect(q.locator('.banner')).toHaveCount(0);
  await p.bringToFront(); await tab(p, '行程'); await tab(p, '對話'); const trips = p.getByRole('tab', { name: '行程' }); await expect(trips).not.toContainText('有更新');
  await q.bringToFront(); await edit(q, '赤崁樓'); await expect(cards(q)).toHaveCount(8); await p.bringToFront(); await expect(trips).toContainText('有更新'); await tab(p, '行程'); await expect(cards(p)).toHaveCount(8); await edit(p, '林百貨'); await expect(cards(q)).toHaveCount(7); for (const x of [p, q]) { await x.reload(); await expect(cards(x)).toHaveCount(7); await expect(x.locator('.day')).toHaveCount(3); }
  // 一邊刪掉，另一邊的清單也不見
  await p.bringToFront(); await fresh(p); await p.getByRole('button', { name: '編輯' }).click(); await p.locator('#list .minus').first().click(); await hide(p); /* 人走開就真的刪 */ await expect(q.locator('.home')).toBeVisible(); await expect(q.locator('.toast')).toHaveText('這份行程在另一個分頁刪掉了'); await expect(list(q)).toHaveCount(0); expect(errors).toEqual([]); await c.close();
});
test('開兩個分頁，正在寫的那一頁被關掉：另一頁接著收完', async ({ browser }) => {
  const { c, p } = await device(browser); await plan(p); await expect(p.locator('.grow .done').first()).toBeVisible({ timeout: 20_000 }); const q = await beside(c, p); await expect(q.locator('.banner')).toContainText('另一個分頁'); await p.close(); await expect(q.locator('.banner')).toHaveCount(0); await idle(q); await expect(q.locator('.did')).toContainText('排好了'); await expect(q.locator('.bad')).toHaveCount(0);
  await tab(q, '行程'); await expect(q.locator('.day')).toHaveCount(3); await expect(cards(q)).toHaveCount(9); await q.reload(); await expect(cards(q)).toHaveCount(9); await tab(q, '對話'); await expect(q.locator('.bad')).toHaveCount(0); await c.close();
});
test('開兩個分頁，旁邊的比開始寫的那一頁還早排到：一樣由開始寫的收，旁邊從頭等到尾，不會兩邊一起收', async ({ browser }) => {
  // 瀏覽器不保證誰先排到，機器忙的時候差得更多：開始寫的晚一點才去排，旁邊的拿到了晚一點才放
  const locks = (x: Page, ask: number, free: number) => x.addInitScript(([ask, free]) => { const nap = (ms: number) => new Promise(ok => setTimeout(ok, ms)), real = navigator.locks.request.bind(navigator.locks) as any; (navigator.locks as any).request = async (...a: any[]) => { const f = a.pop(); await nap(ask); return real(...a, async (l: Lock | null) => { const r = await f(l); if (l) await nap(free); return r; }); }; }, [ask, free] as const);
  const { c, p } = await device(browser), got: string[] = []; await locks(p, 150, 0); await p.reload(); await plan(p); await idle(p); const q = await c.newPage(); await quiet(q); await locks(q, 0, 300); await q.goto(p.url()); await expect(q.locator('.day')).toHaveCount(3); c.on('request', r => { if (/\/api\/chat/.test(r.url())) got.push(r.frame().page() === p ? '開始寫的' : '旁邊的'); });
  await q.evaluate(() => { const w = window as any; w.seen = []; setInterval(() => { const x = document.querySelector('.banner') ? '等' : '不用等'; if (w.seen.at(-1) !== x) w.seen.push(x); }, 5); }); await p.bringToFront(); await tab(p, '對話'); await ask(p, '再加一天'); await expect(q.locator('.banner')).toContainText('另一個分頁'); await idle(p); await expect(q.locator('.banner')).toHaveCount(0);
  for (const x of [p, q]) { await tab(x, '行程'); await expect(x.locator('.day')).toHaveCount(4); } expect(await q.evaluate(() => (window as any).seen)).toEqual(['不用等', '等', '不用等']); expect(got).toEqual(['開始寫的']); await c.close();
});
test('登入了、開兩個分頁，寫到一半重新整理：接得回去，兩邊和雲端都是同一份，不會多出幾天，也不會說沒寫完', async ({ browser }) => {
  const { c, p } = await device(browser); await signUp(p, '小明'); await plan(p); await expect(p.locator('.grow .done').first()).toBeVisible({ timeout: 20_000 }); const q = await beside(c, p); await p.bringToFront(); await p.reload(); for (const x of [p, q]) { await expect(x.locator('.banner')).toHaveCount(0, { timeout: 20_000 }); await idle(x); }
  await stored(p); await expect.poll(() => above(p)).toBe('3/3/3，4 句'); for (const x of [p, q]) { await x.bringToFront(); await x.reload(); await tab(x, '行程'); await expect(x.locator('.day')).toHaveCount(3); await expect(cards(x)).toHaveCount(9); await tab(x, '對話'); await expect(x.locator('.did')).toContainText('排好了'); await expect(x.locator('.bad')).toHaveCount(0); } await c.close();
});
test('登入了，寫到一半又開一個分頁看首頁：半成品不會先傳上去，寫完的整份都在', async ({ browser }) => {
  const { c, p } = await device(browser), up: string[] = []; c.on('request', r => { if (r.method() === 'PUT' && /trips\/\w+$/.test(r.url())) up.push(r.frame().page() === p ? '寫的那頁' : '首頁那頁'); }); await signUp(p, '小明'); await plan(p); await expect(p.locator('.grow .done').first()).toBeVisible({ timeout: 20_000 });
  const q = await c.newPage(); await quiet(q); await q.goto(HOME); await expect(q.locator('.home')).toBeVisible(); await p.bringToFront(); await idle(p); await stored(p); await expect.poll(() => above(p)).toBe('3/3/3，4 句'); expect(up).toEqual(['寫的那頁']); await p.reload(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); await c.close();
});
test('第一次上傳很慢，還沒傳完又改了一次：雲端最後跟畫面一樣，對話也是', async ({ browser }) => {
  const { c, p } = await device(browser); await signUp(p, '小明'); let go = () => {}; const slow = new Promise<void>(ok => { go = ok; }); await p.route(/\/api\/trips\/\w+$/, async r => { if (r.request().method() === 'PUT') await slow; await r.continue(); });
  await plan(p); await idle(p); await tab(p, '行程'); await edit(p, '赤崁樓'); await tab(p, '對話'); await ask(p, '你會做什麼'); await idle(p); go(); await stored(p); await expect.poll(() => above(p)).toBe('2/3/3，6 句'); await p.reload(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(8); await c.close();
});
test('第一次上傳失敗，等它再試的時候又加了一天：只會多一天，不會多兩天', async ({ browser }) => {
  const { c, p } = await device(browser); await signUp(p, '小明'); let go = () => {}, n = 0; const slow = new Promise<void>(ok => { go = ok; }); await p.route(/\/api\/trips\/\w+$/, async r => { if (r.request().method() !== 'PUT' || n++) return r.continue(); await slow; await r.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502</h1>' }); });
  await plan(p); await idle(p); await ask(p, '再加一天'); await idle(p); await p.clock.install(); go(); await expect.poll(async () => { await p.clock.fastForward(16_000); return n; }).toBe(2); await stored(p); await expect.poll(() => above(p)).toBe('3/3/3/1，6 句'); await p.reload(); await tab(p, '行程'); await expect(p.locator('.day')).toHaveCount(4); await c.close();
});
test('登入了、開兩個分頁，正在改的那一頁還沒把修改送出去就被關掉：另一頁接著收，那個修改也在', async ({ browser }) => {
  const { c, p } = await ready(browser), q = await beside(c, p); await expect(q.locator('.day')).toHaveCount(3); await p.bringToFront(); await p.route('**/ops', r => r.abort()); await tab(p, '對話'); await ask(p, '再加一天'); await expect.poll(() => p.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('tpw:run:') && JSON.parse(localStorage[k]).n >= 1))).toBe(true); await p.close();
  await expect(q.locator('.banner')).toHaveCount(0); await idle(q); await expect(q.locator('.day')).toHaveCount(4); await stored(q); await expect.poll(() => above(q)).toBe('3/3/3/1，6 句'); await q.reload(); await tab(q, '行程'); await expect(cards(q)).toHaveCount(10); await c.close();
});
test('開兩個分頁，修改卡在路上的時候旁邊那頁重新整理：兩邊都會送，主機只算一次，舊的也不會蓋掉新的', async ({ browser }) => {
  const { c, p } = await ready(browser), q = await beside(c, p); await p.route('**/ops', r => r.abort()); await p.bringToFront(); await edit(p, '赤崁樓'); await tab(p, '對話'); await ask(p, '再加一天'); await idle(p); await q.bringToFront(); await q.reload(); await expect.poll(() => above(q)).toBe('2/3/3/1，6 句');
  await p.bringToFront(); await tab(p, '行程'); await expect(p.locator('.day')).toHaveCount(4); await edit(p, '林百貨'); await p.unroute('**/ops'); await p.evaluate(() => dispatchEvent(new Event('online'))); await stored(p); expect(await above(p)).toBe('1/3/3/1，6 句'); for (const x of [p, q]) { await x.bringToFront(); await tab(x, '行程'); await expect(x.locator('.day')).toHaveCount(4); await expect(cards(x)).toHaveCount(8); } await c.close();
});
test('沒有網路、開兩個分頁：一邊改了，另一邊馬上看得到；改的那頁關掉，連上之後另一頁幫它補上去', async ({ browser }) => {
  const { c, p } = await ready(browser), q = await beside(c, p); await expect(cards(q)).toHaveCount(9); await p.bringToFront(); await c.setOffline(true); await edit(p, '赤崁樓'); await expect(cards(q)).toHaveCount(8); await p.close(); await q.bringToFront(); await edit(q, '林百貨'); await c.setOffline(false); await stored(q); await expect.poll(() => above(q)).toBe('1/3/3，4 句'); await c.close();
});
test('主機收了、還沒回答，分頁就被手機關掉：再打開會再送一次，也不會多一天', async ({ browser }) => {
  const { c, p } = await ready(browser); let took = false; await p.route('**/ops', async r => { if (took || !r.request().postData()!.includes('"insert"')) return r.continue(); await r.fetch(); took = true; }); // 加一天的那次，回答永遠到不了
  await tab(p, '對話'); await ask(p, '再加一天'); await idle(p); await expect.poll(() => took).toBe(true); const url = p.url(), q = await c.newPage(); await p.close(); await quiet(q); await q.goto(url); await stored(q); await expect.poll(() => above(q)).toBe('3/3/3/1，6 句'); await tab(q, '行程'); await expect(q.locator('.day')).toHaveCount(4); await c.close();
});
test('同一刻別台也改了：兩邊的都在，「復原」收起來，不然會把別台的一起退掉', async ({ browser }) => {
  const { c, p, email } = await ready(browser), b = await device(browser); await signIn(b.p, email); await b.p.goto(p.url()); await b.p.reload(); await tab(b.p, '行程'); await expect(cards(b.p)).toHaveCount(9); let go = () => {}; const hold = new Promise<void>(ok => { go = ok; }); await p.route('**/ops', async r => { await hold; await r.continue(); });
  await p.getByRole('button', { name: '自己排' }).first().click(); await p.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); const undo = p.locator('dialog.sheet').getByRole('button', { name: '復原' }); await expect(undo).toBeEnabled();
  await b.p.getByRole('button', { name: '自己排' }).nth(1).click(); await b.p.getByRole('button', { name: `拿掉「${trip.days[1].slots[0].name}」` }).click(); await stored(b.p); go(); await expect(undo).toBeDisabled(); await stored(p); await p.getByRole('button', { name: '完成' }).click(); await expect(cards(p)).toHaveCount(7); expect((await cloud(p)).days.map(d => d.slots.length)).toEqual([2, 2, 3]); await c.close(); await b.c.close();
});
test('回應掉在路上，別台又接著改同一天：拿回來的整份裡已經有我改的，不會再拿舊的蓋一次', async ({ browser }) => {
  const { c, p, email } = await ready(browser), b = await device(browser); await signIn(b.p, email); await b.p.goto(p.url()); await b.p.reload(); await tab(b.p, '行程'); await expect(cards(b.p)).toHaveCount(9); let n = 0; await p.route('**/ops', async r => { if (!n++) await r.fetch(); await r.abort(); }); // 第一次主機收了，之後都送不到
  await edit(p, '赤崁樓'); await expect(cards(b.p)).toHaveCount(8); await edit(b.p, '林百貨'); await expect(cards(p)).toHaveCount(7); await stored(p); await p.unroute('**/ops'); await edit(p, trip.days[0].slots[2].name); await stored(p); expect((await cloud(p)).days.map(d => d.slots.length)).toEqual([0, 3, 3]); await c.close(); await b.c.close();
});
/** 在第 n 天自己加一站，不用查地圖 */
const plus = async (p: Page, name: string, n = 1) => { await p.getByRole('button', { name: '自己排' }).nth(n - 1).click(); await p.locator('#add-stop').fill(name); await p.getByRole('button', { name: '找地點' }).click(); await p.getByRole('button', { name: `直接加「${name}」` }).click(); await expect(p.locator('.stops .card b', { hasText: name })).toBeVisible(); await p.getByRole('button', { name: '完成' }).click(); await expect(p.locator('dialog.sheet')).toHaveCount(0); };
const stops = async (p: Page) => (await cloud(p)).days.map(d => d.slots.map(s => s.name));
test('兩個人改同一天，一個沒有網路：連上之後兩邊改的都在，不會整天蓋掉對方', async ({ browser }) => {
  const { c, p, email } = await ready(browser), b = await device(browser); await signIn(b.p, email); await b.p.goto(p.url()); await b.p.reload(); await tab(b.p, '行程'); await expect(cards(b.p)).toHaveCount(9); for (const x of [p, b.p]) await x.route('**/api/places?**', r => r.fulfill({ json: [] }));
  await c.setOffline(true); await edit(p, '赤崁樓'); await plus(p, '飛機上想到的'); await expect(cards(p)).toHaveCount(9); await edit(b.p, '林百貨'); await plus(b.p, '旅伴加的'); await stored(b.p); expect((await stops(b.p))[0]).toEqual(['赤崁樓', '大東夜市', '旅伴加的']);
  await c.setOffline(false); await expect.poll(async () => (await stops(b.p))[0]).toEqual(['大東夜市', '旅伴加的', '飛機上想到的']); await stored(p); for (const x of [p, b.p]) { await expect(cards(x)).toHaveCount(9); await expect(x.locator('.stop__name', { hasText: /旅伴加的|飛機上想到的/ })).toHaveCount(2); await expect(x.locator('.stop__name', { hasText: /赤崁樓|林百貨/ })).toHaveCount(0); } expect([...b.errors]).toEqual([]); await c.close(); await b.c.close();
});
test('路線查得慢：關掉「自己排」再打開加一站，之前那次查回來的路線不會把剛加的蓋掉', async ({ browser }) => {
  const { c, p } = await ready(browser); let go = () => {}, asked = 0, back = 0; const slow = new Promise<void>(ok => { go = ok; }); await p.route('**/api/places?**', r => r.fulfill({ json: [] })); await p.route('**/api/route', async r => { const first = !asked++, x = await r.fetch(); if (first) await slow; await r.fulfill({ response: x }); back++; });
  await edit(p, '林百貨'); await expect.poll(() => asked).toBe(1); await expect(p.locator('dialog.sheet')).toHaveCount(0); await plus(p, '剛想到的'); await expect(cards(p)).toHaveCount(9); await expect.poll(() => back).toBe(1); go(); await expect.poll(() => back).toBe(2); await new Promise(ok => setTimeout(ok, 500)); await stored(p); await expect(cards(p)).toHaveCount(9); expect((await stops(p))[0]).toEqual(['赤崁樓', '大東夜市', '剛想到的']); await c.close();
});
test('按了又反悔，主機才回：找地點時改了字，舊的結果不冒出來；「之前的樣子」關掉了就不換', async ({ browser }) => {
  const { c, p } = await ready(browser), hold = async (url: string, json?: unknown) => { let go = () => {}, n = 0; const slow = new Promise<void>(ok => { go = ok; }); await p.route(url, async r => { n++; const x = json ? null : await r.fetch(); await slow; await r.fulfill(x ? { response: x } : { json }); n++; }); return { hit: () => expect.poll(() => n).toBe(1), go: async () => { go(); await expect.poll(() => n).toBe(2); await new Promise(ok => setTimeout(ok, 300)); } }; };
  const find = await hold('**/api/places?**', [{ name: '老的結果', address: '台南', lat: 23, lng: 120.2 }]); await p.getByRole('button', { name: '自己排' }).first().click(); await p.locator('#add-stop').fill('老街'); await p.getByRole('button', { name: '找地點' }).click(); await find.hit(); await p.locator('#add-stop').fill('老街溪'); await find.go(); await expect(p.getByText('老的結果')).toHaveCount(0); await expect(p.getByRole('button', { name: '找地點' })).toBeEnabled();
  await p.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); await p.getByRole('button', { name: '完成' }).click(); await expect(cards(p)).toHaveCount(8); await stored(p); const past = await hold('**/past/*'); await p.getByRole('button', { name: '改日期和條件' }).click(); await p.getByRole('button', { name: '之前的樣子' }).click(); const box = p.getByRole('dialog', { name: '之前的樣子' }); await box.locator('.open').first().click(); await past.hit(); await p.keyboard.press('Escape'); await expect(box).toHaveCount(0); await past.go(); await expect(cards(p)).toHaveCount(8); await c.close();
});
test('拖著一站的時候旅伴加了一站：放手只換順序，旅伴加的還在', async ({ browser }) => {
  const { c, p, email } = await ready(browser), b = await device(browser); await signIn(b.p, email); await b.p.goto(p.url()); await b.p.reload(); await tab(b.p, '行程'); await expect(cards(b.p)).toHaveCount(9); await b.p.route('**/api/places?**', r => r.fulfill({ json: [] }));
  await p.getByRole('button', { name: '自己排' }).first().click(); const grip = p.locator('.stops .grip'), at = async (i: number) => { const x = (await grip.nth(i).boundingBox())!; return [x.x + x.width / 2, x.y + x.height / 2] as const; }; await expect(p.locator('dialog.sheet')).toHaveCSS('transform', 'none'); const [x, y] = await at(0), [, to] = await at(1); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x, y + 10); await p.mouse.move(x, to + 12, { steps: 4 });
  await plus(b.p, '旅伴加的'); await expect(p.locator('.stops .card b', { hasText: '旅伴加的' })).toBeVisible(); await p.mouse.up(); await stored(p); expect((await stops(p))[0]).toEqual(['林百貨', '赤崁樓', '大東夜市', '旅伴加的']); await c.close(); await b.c.close();
});
test('沒有網路時改了又按復原，旅伴這段時間改了別天：連上之後旅伴的還在', async ({ browser }) => {
  const { c, p, email } = await ready(browser), b = await device(browser); await signIn(b.p, email); await b.p.goto(p.url()); await b.p.reload(); await tab(b.p, '行程'); await expect(cards(b.p)).toHaveCount(9); await b.p.route('**/api/places?**', r => r.fulfill({ json: [] }));
  await c.setOffline(true); await p.getByRole('button', { name: '自己排' }).first().click(); await p.getByRole('button', { name: '拿掉「赤崁樓」' }).click(); await expect(p.locator('.stops .row')).toHaveCount(2); await p.getByRole('button', { name: '復原', exact: true }).click(); await expect(p.locator('.stops .row')).toHaveCount(3); await p.getByRole('button', { name: '完成' }).click();
  await plus(b.p, '旅伴加的', 3); await stored(b.p); await c.setOffline(false); await stored(p); await expect(p.locator('.stop__name', { hasText: '旅伴加的' })).toHaveCount(1); expect((await stops(p))[2]).toContain('旅伴加的'); expect(await stops(b.p)).toEqual(await stops(p)); await c.close(); await b.c.close();
});
for (const who of ['登入了', '沒登入']) test(`${who}，要換成別的地方，第一天還沒寫好就按停止：行程、對話、帳都還在；AI 把每一天都拿掉也一樣`, async ({ browser }) => {
  const { c, p } = who === '登入了' ? await ready(browser) : await device(browser), left = () => p.evaluate(() => JSON.parse(localStorage[Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!]).trip.days.length); if (who === '沒登入') { await plan(p); await idle(p); }
  const all = async () => { await tab(p, '行程'); await expect(cards(p)).toHaveCount(9); await tab(p, '記帳'); await expect(p.locator('.day-c button', { hasText: '車票' })).toBeVisible(); await tab(p, '對話'); await expect(p.locator('.log .user').first()).toContainText('台南'); expect(await left()).toBe(3); };
  await tab(p, '記帳'); await spend(p, 100, '車票'); await tab(p, '對話'); await ask(p, '換成去京都兩天'); await expect(p.locator('.wait')).toContainText('正在想下一步'); expect(await left()).toBe(3); if (who === '登入了') expect((await cloud(p)).days).toHaveLength(3); await p.getByRole('button', { name: '停止' }).click(); await idle(p); await all();
  await ask(p, '把每一天都拿掉'); await expect(p.locator('.log')).toContainText('AI 沒有寫出新的行程，原本的還在。再試一次。'); await all(); if (who === '登入了') { await stored(p); expect((await cloud(p)).days).toHaveLength(3); } await p.reload(); await all();
  // 讓它寫完就真的換過去
  await ask(p, '換成去京都兩天'); await idle(p); await tab(p, '行程'); await expect(cards(p)).toHaveCount(2); await expect(p.locator('.hero__title')).toHaveText('京都 2 天 1 夜'); await c.close();
});
test('改壞了、重新打開才發現：換回之前的樣子，換錯了再換回來；旅伴看不到；整份被清空也換得回來', async ({ browser }) => {
  const { c, p, errors } = await ready(browser), look = (p: Page) => p.getByRole('button', { name: '改日期和條件' }).click(), past = async () => { await look(p); await p.getByRole('button', { name: '換回之前的樣子' }).click(); }, rows = p.locator('.sheet .rows li'), back = p.locator('.toast').getByRole('button', { name: '復原' });
  await past(); await expect(p.locator('.sheet .lead')).toContainText('還沒有'); await done(p); await tab(p, '對話'); await ask(p, '換成去京都兩天'); await idle(p); await stored(p); await p.reload(); await tab(p, '行程'); await expect(cards(p)).toHaveCount(2);
  await past(); await expect(rows).toHaveCount(1); await expect(rows).toHaveText(/^(今天|昨天) \d\d:\d\dAI 改之前　3 天、9 站$/); await rows.getByRole('button').click(); await expect(p.locator('.sheet')).toHaveCount(0); await expect(cards(p)).toHaveCount(9); await stored(p); expect((await cloud(p)).days).toHaveLength(3);
  await past(); await expect(rows.first()).toContainText('你改之前　2 天、2 站'); await rows.first().getByRole('button').click(); await expect(cards(p)).toHaveCount(2); await back.click(); await expect(cards(p)).toHaveCount(9); await stored(p); expect((await cloud(p)).days).toHaveLength(3);
  const b = await device(browser), api = (p: Page, path: string, body: object) => p.evaluate(async ([path, body]) => { const id = Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!.slice(9); return (await fetch(`./api/trips/${id}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(); }, [path, body] as const);
  await signUp(b.p, '小美'); await b.p.goto(`${HOME}?join=${(await api(p, 'share', { role: 'edit' })).links.edit.token}`); await tab(b.p, '行程'); await expect(cards(b.p)).toHaveCount(9); await look(b.p); await expect(b.p.locator('.sheet .dots')).toBeVisible(); await expect(b.p.getByRole('button', { name: '換回之前的樣子' })).toHaveCount(0); await done(b.p);
  await api(b.p, 'ops', { base: 0, cid: 'old', ops: [{ reset: true, k: 'old-page' }] }); await expect(cards(p)).toHaveCount(0); await expect(b.p.locator('.empty', { hasText: '還沒有行程' })).toBeVisible(); await expect(b.p.locator('.before')).toHaveCount(0);
  await p.locator('.before .rows li').first().getByRole('button').click(); for (const x of [p, b.p]) await expect(cards(x)).toHaveCount(9); expect([...errors, ...b.errors]).toEqual([]); await c.close(); await b.c.close();
});
test('底圖還沒載到就改了行程：舊的地圖收乾淨，十秒後不會又跑出來報錯，新的照樣載得進來', async ({ browser }) => {
  const { c, p, errors } = await ready(browser), map = p.locator('.leaflet-container'); await p.route(/wmts\.nlsc\.gov\.tw/, () => {}); await p.clock.install(); await edit(p, '赤崁樓'); await expect(cards(p)).toHaveCount(8); await expect(() => p.locator('.map-wrap').scrollIntoViewIfNeeded({ timeout: 500 })).toPass(); await expect(map).toHaveCount(1); await edit(p, '林百貨'); await expect(cards(p)).toHaveCount(7); await expect(map).toHaveCount(1); await p.clock.fastForward(11_000); await expect(p.locator('.map-wrap.is-live')).toHaveCount(1); expect(errors).toEqual([]); await c.close();
});
test('第一次上傳還沒傳完就把行程刪掉：雲端也不會留一份，過一會兒又跑回來', async ({ browser }) => {
  const { c, p } = await device(browser); await signUp(p, '小明'); let go = () => {}; const slow = new Promise<void>(ok => { go = ok; }); await p.route(/\/api\/trips\/\w+$/, async r => { if (r.request().method() === 'PUT') await slow; await r.continue(); });
  await plan(p); await idle(p); await fresh(p); await p.getByRole('button', { name: '編輯' }).click(); await p.locator('#list .minus').first().click(); await hide(p); await expect(list(p)).toHaveCount(0); go();
  await expect.poll(() => p.evaluate(async () => (await (await fetch('./api/trips/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"known":{}}' })).json()).list.length)).toBe(0); await p.waitForTimeout(300); await p.reload(); await expect(p.locator('.home')).toBeVisible(); await expect(list(p)).toHaveCount(0); expect(await p.evaluate(() => Object.keys(localStorage).filter(k => /^tpw:(trip|chat|run|gone)/.test(k)))).toEqual([]); await c.close();
});
test('在一個分頁登出：另一個分頁開著的行程也收掉，這台不留', async ({ browser }) => {
  const { c, p } = await ready(browser), q = await beside(c, p); await expect(q.locator('.day')).toHaveCount(3); await p.bringToFront(); await fresh(p); await p.getByRole('button', { name: /^帳號/ }).click(); await p.getByRole('button', { name: '登出', exact: true }).click(); await expect(p.getByRole('button', { name: '登入' })).toBeVisible();
  await expect(q.locator('.home')).toBeVisible(); await expect(q.getByRole('button', { name: '登入' })).toBeVisible(); await expect(list(q)).toHaveCount(0); await expect(q.locator('.banner')).toHaveCount(0); expect(await q.evaluate(() => Object.keys(localStorage).filter(k => /^tpw:(trip|chat|money|run|me|was)/.test(k)))).toEqual([]); await c.close();
});
test('登入過期、先不登入：要分享、請 AI 的時候會再問，不會只丟一句「先登入」', async ({ browser }) => {
  const { c, p } = await ready(browser); await p.route('**/api/config', async r => { const x = await r.fetch(), j = await x.json(); j.login.required = true; await r.fulfill({ response: x, json: j }); }); await p.route('**/api/chat', r => r.fulfill({ status: 401, json: { error: '先登入才能用' } })); await p.reload(); await tab(p, '對話'); await c.clearCookies();
  await ask(p, '第三天多排一間咖啡廳'); await expect(note(p)).toHaveText(EXPIRED); await shut(p); await p.getByRole('button', { name: '再試一次' }).click(); await expect(note(p)).toHaveText('登入才能請 AI 排行程。'); await shut(p);
  await p.getByRole('button', { name: '分享', exact: true }).click(); await p.getByRole('button', { name: '登入後產生連結' }).click(); await expect(note(p)).toHaveText('登入後就能分享。'); await c.close();
});
test('分享面板開著的時候登入過期：按下去就打開登入', async ({ browser }) => {
  const { c, p } = await ready(browser); await p.getByRole('button', { name: '分享', exact: true }).click(); await expect(p.getByRole('button', { name: '產生連結' })).toBeEnabled(); await c.clearCookies(); await p.getByRole('button', { name: '產生連結' }).click(); await expect(note(p)).toHaveText(EXPIRED); await c.close();
});
test('第一句就被擋下來（今天的次數用完）：重新整理還在、能直接再試；回首頁的話，那句話還在輸入框', async ({ browser }) => {
  const { c, p, errors } = await device(browser), no = '今天的次數用完了，明天再來'; await p.route('**/api/chat', r => r.fulfill({ status: 429, json: { error: no } })); await plan(p, '台南三天兩夜，想吃小吃'); await expect(p.locator('.bad')).toHaveText(no);
  await p.reload(); await expect(p.locator('.log .user').first()).toHaveText('台南三天兩夜，想吃小吃'); await expect(p.getByRole('button', { name: '再試一次' })).toBeVisible(); await fresh(p); await expect(p.locator('#msg')).toHaveValue(/^去台南，3\/12/); await p.goForward(); await expect(p.getByRole('button', { name: '再試一次' })).toBeVisible();
  await p.unroute('**/api/chat'); await p.getByRole('button', { name: '再試一次' }).click(); await idle(p); await tab(p, '行程'); await expect(p.locator('.day')).toHaveCount(3); await expect(p.locator('.hero__dates')).toContainText('2027'); await fresh(p); await expect(p.locator('#msg')).toHaveValue(''); await expect(list(p)).toHaveCount(1); expect(errors.filter(e => !/429/.test(e))).toEqual([]); await c.close();
});
test('沒有網路就送出：說的是沒有網路，連上就自己送出去', async ({ browser }) => {
  const { c, p } = await device(browser); await plan(p); await idle(p); await c.setOffline(true); await ask(p, '第二天鬆一點'); await expect(p.locator('.wait')).toContainText('沒有網路'); await c.setOffline(false); await idle(p); await expect(p.locator('.bad')).toHaveCount(0); await c.close();
});
test('這台存不下：匯入、記帳都講清楚，不會說存好了', async ({ browser }) => {
  const { c, p } = await device(browser), full = '這台裝置存不下了，新的東西離開就會不見。先匯出，或刪掉用不到的行程。'; await p.addInitScript(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if ((window as any).full !== false && /^tpw:(trip|money):/.test(k)) throw new DOMException('滿了', 'QuotaExceededError'); set.call(this, k, v); }; }); await p.reload();
  await put(p, trip); await expect(p.locator('.toast')).toHaveText('打開了，但這台裝置存不下'); await expect(p.locator('.banner')).toHaveText(full); await fresh(p); await expect(p.locator('.banner')).toHaveText(full); await p.evaluate(() => { (window as any).full = false; }); await list(p).first().click(); await tab(p, '記帳'); await spend(p, 100, '車票'); await expect(p.locator('.banner')).toHaveCount(0);
  await p.evaluate(() => { (window as any).full = true; }); await spend(p, 200, '午餐'); await expect(p.locator('.banner')).toHaveText(full); await c.close();
});
test('這台存不下的那份只在這一頁裡：開了第二個分頁也不會不見，有空間了連對話一起存好', async ({ browser }) => {
  const { c, p } = await device(browser); await p.addInitScript(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if ((window as any).full !== false && /^tpw:trip:/.test(k)) throw new DOMException('滿了', 'QuotaExceededError'); set.call(this, k, v); }; }); await p.reload(); await plan(p); await idle(p); await tab(p, '行程'); await expect(cards(p)).toHaveCount(9);
  const q = await c.newPage(); await quiet(q); await q.goto(HOME); await expect(q.locator('.home')).toBeVisible(); await new Promise(ok => setTimeout(ok, 500)); await expect(cards(p)).toHaveCount(9); await expect(p.locator('.home')).toHaveCount(0);
  await p.evaluate(() => { (window as any).full = false; }); await tab(p, '記帳'); await spend(p, 100, '車票'); await expect(p.locator('.banner')).toHaveCount(0); await q.reload(); await list(q).click(); await tab(q, '行程'); await expect(cards(q)).toHaveCount(9); await tab(q, '對話'); await expect(q.locator('.log .user').first()).toContainText('台南'); await c.close();
});
test('畫面整個壞掉：給一條路回來，代號跟主機記的是同一個；送出去的沒有行程內容', async ({ browser }) => {
  const { c, p } = await ready(browser); await p.evaluate(() => { const real = Array.prototype.filter; Array.prototype.filter = function (...a: any) { if (/\/assets\//.test(new Error().stack!)) throw new TypeError('壞在 "台南 3 天 2 夜"'); return real.apply(this, a) as any; }; });
  // 旁邊在跑的也會跟著壞、也會回報，所以照畫面上的代號去找是哪一筆
  const all: { status: number; sent: string }[] = []; p.on('response', r => { if (r.url().endsWith('/api/oops')) all.push({ status: r.status(), sent: r.request().postData()! }); }); await p.getByRole('tab', { name: '記帳' }).click(); await expect(p.getByRole('heading', { name: '畫面出錯了' })).toBeVisible(); const say = p.locator('.broken p'); await expect(say).toHaveText(/^行程都有存著，回首頁再打開就好。還是不行的話，把代號 [0-9A-F]{4} 給管理的人。$/);
  const code = /代號 (\w{4})/.exec((await say.textContent())!)![1], hit = all.find(x => JSON.parse(x.sent).code === code)!, x = JSON.parse(hit.sent); expect(hit.status).toBe(200); expect(x.what).toBe('TypeError: …'); expect(x.at[0]).toMatch(/^index-[\w-]+\.js:\d+:\d+$/); for (const { sent } of all) expect(sent).not.toMatch(/台南|trip=/);
  await p.getByRole('button', { name: '回首頁' }).click(); await expect(p.locator('#list .open')).toHaveCount(1); let n = 0; p.on('request', r => { if (r.url().endsWith('/api/oops')) n++; });
  // 回報的那段自己也壞掉：安靜地算了，不要一直重來
  await p.evaluate(async () => { Array.from = Set.prototype.has = () => { throw new Error('連回報都壞了'); }; dispatchEvent(new ErrorEvent('error', { error: Object.assign(new Error('x'), { stack: 'at f (http://x/assets/a.js:1:2)' }) })); await new Promise(ok => setTimeout(ok, 300)); }); expect(n).toBe(0); await c.close();
});
test('開著沒關的舊頁面：離開半小時再回來就換成新版，在哪一份、打到一半的字都還在；換過就不會一直重來', async ({ browser }) => {
  const { c, p } = await ready(browser); let asked = 0; await p.route(HOME, r => (r.request().isNavigationRequest() ? r.continue() : (asked++, r.fulfill({ contentType: 'text/html', body: '<script type="module" crossorigin src="./assets/index-NEW.js"></script>' }))));
  await p.addInitScript(() => { let h = false, more = 0; const now = Date.now; Date.now = () => now() + more; Object.defineProperty(document, 'hidden', { get: () => h }); (window as any).away = (min: number) => { h = true; document.dispatchEvent(new Event('visibilitychange')); more += min * 60_000; h = false; document.dispatchEvent(new Event('visibilitychange')); }; });
  await p.reload(); await tab(p, '對話'); await p.locator('#msg').fill('第二天想'); const away = (min: number) => p.evaluate(min => { (window as any).old = 1; (window as any).away(min); }, min), old = () => p.evaluate(() => (window as any).old ?? 0).catch(() => -1);
  await away(20); await p.waitForTimeout(500); expect([asked, await old()], '才離開二十分鐘').toEqual([0, 1]); await away(31); await expect.poll(old).toBe(0); expect(asked).toBe(1);
  await expect(p.locator('#msg')).toHaveValue('第二天想'); await expect(p.getByRole('tab', { name: '對話' })).toHaveAttribute('aria-selected', 'true'); await away(31); await expect.poll(() => asked).toBe(2); await p.waitForTimeout(500); expect(await old(), '剛換過').toBe(1); await c.close();
});

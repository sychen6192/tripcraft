import { expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { connect, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Mail } from '../mailbox.ts';
import { sample } from '../mock-llm.ts';

/** 擋掉外網、收集錯誤。圖磚給一張假圖 */
export async function quiet(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.stack ?? String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_(FAILED|BLOCKED)/.test(m.text())) errors.push(m.text()); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.route(/tile\.openstreetmap\.org|wmts\.nlsc\.gov\.tw|cyberjapandata\.gsi\.go\.jp/, r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e8eef0"/></svg>' }));
  return errors;
}
export const tab = (p: Page, name: '對話' | '行程' | '記帳') => p.getByRole('tab', { name }).click();
/** 回首頁 */
export async function fresh(p: Page) { await p.getByRole('button', { name: '回首頁' }).click(); await expect(p.locator('.home')).toBeVisible(); }
/** 重新整理，再從首頁開始（平常會回到剛才那一份） */
export async function again(p: Page) { await p.reload(); const back = p.getByRole('button', { name: '回首頁' }); await expect(p.locator('.home').or(back)).toBeVisible(); if (await back.isVisible()) await fresh(p); }
/** 首頁的清單按「編輯」，把第 n 份刪掉 */
export async function erase(p: Page, n = 0) { await p.getByRole('button', { name: '編輯' }).click(); await p.locator('#list .minus').nth(n).click(); }
export async function setDate(p: Page, d: string) { await p.getByRole('button', { name: '改日期和條件' }).click(); await p.locator('.sheet').getByLabel('出發日').fill(d); await p.keyboard.press('Escape'); }
/** 送出一句，等它出現在對話裡：換頁有動畫，晚一點才會到 */
export async function ask(p: Page, text: string) { await p.locator('#msg').fill(text); await p.locator('.go').click(); await expect(p.locator('.log .user').last()).toContainText(text); }
/** 排一趟新的：畫面會先問，日子挑範例那天，其他不選 */
export async function plan(p: Page, text = '台南') { await ask(p, text); await p.locator('.quiz input[type=date]').fill('2027-03-12'); await p.getByRole('button', { name: '開始排' }).click(); }
/** 假裝是 iPhone 的 Safari，要在打開頁面之前裝。鍵盤是蓋上來的，網頁不會變矮；整頁往上推多少，看游標進去「那一刻」那一格在哪。
    日期欄位只要沒關掉系統外觀，就被改成 content-box，再寬 100% 就凸出去了 */
export const iphone = (p: Page) => p.addInitScript(() => {
  const KB = 336, v = Object.assign(new EventTarget(), { width: innerWidth, height: innerHeight, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 }), text = 'textarea,input:not([type=checkbox],[type=date],[type=time],[type=file])'; Object.defineProperty(window, 'visualViewport', { value: v }); let t = 0;
  const to = (height: number, offsetTop: number) => { Object.assign(v, { height, offsetTop }); v.dispatchEvent(new Event('resize')); v.dispatchEvent(new Event('scroll')); };
  document.addEventListener('focusin', e => { const n = e.target as Element; if (!n.matches(text)) return; const r = n.getBoundingClientRect(), see = innerHeight - KB; clearTimeout(t); t = window.setTimeout(() => to(see, Math.max(0, Math.min(KB, r.top + r.height / 2 - see / 2))), 250); }, true);
  document.addEventListener('focusout', () => { clearTimeout(t); t = window.setTimeout(() => { if (!document.activeElement?.matches(text)) to(innerHeight, 0); }, 60); }, true);
  new MutationObserver(() => document.querySelectorAll<HTMLElement>('input[type=date],input[type=time]').forEach(e => { if (getComputedStyle(e).appearance !== 'none') { e.style.setProperty('box-sizing', 'content-box', 'important'); e.style.setProperty('min-width', '8.2em', 'important'); } })).observe(document, { childList: true, subtree: true });
});
/** 那一格在 iPhone 的螢幕上看不看得到：鍵盤上面、沒有被推出去 */
export const seen = (p: Page, sel: string) => p.locator(sel).evaluate(e => { const r = e.getBoundingClientRect(), v = visualViewport!; return r.top >= v.offsetTop - 1 && r.bottom <= v.offsetTop + v.height + 1; });
export const cards = (p: Page) => p.locator('.stop');
/** 面板右上角那顆：完成、記下來 */
export const done = (p: Page) => p.locator('dialog.sheet header .r button').last().click();
export const idle = (p: Page) => expect(p.locator('.wait')).toHaveCount(0, { timeout: 40_000 });

export const trip = sample();
export const days = trip.days.map(({ date, ...d }: any) => d);
/** 十天的行程，那三天輪著用 */
export const ten = { ...trip, title: '台南 10 天 9 夜', days: Array.from({ length: 10 }, (_, i) => structuredClone(days[i % 3])) };
/** 橫著捲的那一排裡，這一顆是不是整顆露出來。兩邊淡出去的那一截不算看得到 */
export const whole = (row: Locator, name: string) => row.locator('a,button').filter({ hasText: new RegExp(`^${name}$`) }).evaluate(n => { const a = n.getBoundingClientRect(), r = n.parentElement!.getBoundingClientRect(); return a.left >= r.left + 9 && a.right <= r.right - 31; });
export const ops = (...o: object[]) => '<trip-ops>\n' + o.map(x => JSON.stringify(x)).join('\n') + '\n</trip-ops>';

export const HOME = 'http://127.0.0.1:8899/'; let n = 0;
/** 主機前面隔一條會斷的線。cut 之後舊的連線全斷、新的連不上，mend 才恢復 */
export async function wobbly() {
  const all = new Set<Socket>(); let down = false;
  const srv = createServer(a => { if (down) return void a.destroy(); const b = connect(8899, '127.0.0.1'); for (const [x, y] of [[a, b], [b, a]]) { all.add(x); x.pipe(y); x.on('error', () => {}); x.on('close', () => { all.delete(x); y.destroy(); }); } });
  await new Promise<void>(ok => srv.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(srv.address() as { port: number }).port}/`, cut() { down = true; all.forEach(s => s.destroy()); }, mend() { down = false; }, close() { all.forEach(s => s.destroy()); srv.close(); } };
}
/** 自己開一台主機，可以停掉再開。資料放在 dir */
export async function host(dir: string, port: number) {
  const url = `http://127.0.0.1:${port}/`, p = spawn(process.execPath, ['scripts/demo.ts'], { env: { ...process.env, PORT: String(port), BASIC_AUTH: '', DATA_DIR: dir, OSRM_URL: 'http://127.0.0.1:8897/{profile}', NOMINATIM_URL: 'http://127.0.0.1:8897', RATES_URL: 'http://127.0.0.1:8897', MAIL_HOST: '127.0.0.1:8895', MAIL_USER: 'trip@example.com', MAIL_PASS: 'x' }, stdio: 'ignore' }), over = new Promise<void>(ok => p.on('exit', () => ok())); process.once('exit', () => p.kill()); // 測試中途壞掉，也不要留著佔住 port
  await expect.poll(() => fetch(url + 'healthz').then(r => r.ok, () => false), { timeout: 20_000 }).toBe(true); return { url, stop: () => { p.kill(); return over; } };
}
/** 同上，但會壞掉：save 是每天做的那份備份，back 是停掉、照 README 換成備份、再開 */
export async function frail() {
  const dir = mkdtempSync(join(tmpdir(), 'back-')), at = (x: string) => join(dir, x), port = 8896; let h = await host(dir, port);
  return {
    url: h.url, stop: () => h.stop(), save: () => execFileSync(process.execPath, ['--input-type=module', '-e', "const m = await import('./server/db.ts'), d = m.openDB(process.argv[1]); await m.backup(d, process.argv[1], { day: '2026-12-01' }); d.close();", dir]),
    async back() { await h.stop(); for (const x of ['-wal', '-shm']) rmSync(at('tripcraft.db' + x), { force: true }); copyFileSync(at('backup/tripcraft-2026-12-01.db'), at('tripcraft.db')); h = await host(dir, port); },
  };
}
/** 旁邊的分頁剛存的，這一頁晚 ms 毫秒才讀得到、才收到通知。瀏覽器本來就不保證馬上同步，機器忙的時候真的會慢幾毫秒，只是抓不準哪一次 */
export const tardy = (p: Page, ms: number, only = '') => p.addInitScript(([ms, only]) => {
  const { getItem, setItem, removeItem } = Storage.prototype, log = new Map<string, [number, string | null][]>(), all = () => Object.keys(localStorage), own = (k: string, v: string | null) => log.set(k, [[0, v]]); for (const k of all()) own(k, getItem.call(localStorage, k));
  /** 一筆一筆排隊，時間到了才看得到 */
  const look = (k: string) => { if (!k.startsWith(only)) return getItem.call(localStorage, k); const v = getItem.call(localStorage, k), q = log.get(k) ?? [[0, null]]; if (q.at(-1)![1] !== v) q.push([Date.now() + ms, v]); while (q.length > 1 && q[1][0] <= Date.now()) q.shift(); log.set(k, q); return q[0][1]; }; setInterval(() => { for (const k of new Set([...log.keys(), ...all()])) look(k); }, 10);
  Storage.prototype.getItem = function (k) { return this === localStorage ? look(k) : getItem.call(this, k); }; // 自己寫的馬上看得到
  Storage.prototype.setItem = function (k, v) { setItem.call(this, k, v); if (this === localStorage) own(k, String(v)); }; Storage.prototype.removeItem = function (k) { removeItem.call(this, k); if (this === localStorage) own(k, null); };
  addEventListener('storage', e => { if (!e.isTrusted || !e.key?.startsWith(only)) return; e.stopImmediatePropagation(); const { key, oldValue, newValue } = e; setTimeout(() => dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue })), ms + 20); }, true);
}, [ms, only] as const);
/** 手機會把背景的分頁凍住：別的分頁的通知、睡之前排好的計時器、還在路上的回應都先扣著，醒來才一次收到。不扣的話，打開行程 0.8 秒後去對觀光署的那一次會把它叫醒。睡著之後才排的，是人在上面動了才有的，照常跑。打開頁面之前先裝 */
export const dozy = (p: Page) => p.addInitScript(() => {
  const told: StorageEvent[] = [], held: (() => void)[] = [], off = new Set<number>(), { setTimeout: later, clearTimeout: cut, fetch: net } = window; let on = false, naps = 0;
  addEventListener('storage', e => { if (on) { e.stopImmediatePropagation(); told.push(e); } }, true);
  window.setTimeout = ((f: (...a: unknown[]) => void, ms?: number, ...a: unknown[]) => { const n = naps, id = later(() => { if (on && n < naps) held.push(() => { if (!off.has(id)) f(...a); }); else f(...a); }, ms); return id; }) as typeof setTimeout; window.clearTimeout = id => { off.add(id as number); cut(id); };
  window.fetch = (...a) => { const n = naps; return net(...a).finally(() => (on && n < naps ? new Promise<void>(ok => held.push(ok)) : undefined)); };
  Object.assign(window, { sleep(whole: boolean) { on = true; if (whole) naps++; }, wake() { on = false; for (const { key, oldValue, newValue } of told.splice(0)) dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue })); for (const f of held.splice(0)) f(); } });
});
export const sleep = (p: Page) => p.evaluate(() => (window as any).sleep(true)), /** 醒著，只是還沒聽到旁邊的分頁說了什麼。自己的照常跑，也聽得到主機 */ deaf = (p: Page) => p.evaluate(() => (window as any).sleep(false)), wake = (p: Page) => p.evaluate(() => (window as any).wake());
/** 各有各的位址：同一個位址一分鐘內只能登入幾次。整套跑完會用到好幾百個，只在最後一格數會變成不合法的，大家就又共用一個 */
const spot = () => `10.${7 + (process.pid % 200)}.${++n >> 8}.${n & 255}`;
/** LAG=300 npm run test:e2e：假裝網路慢，送出去的最多晚這麼多毫秒，回來的再晚 60 到 560，順序就會跟平常不一樣。真的沒網路的時候照樣斷 */
async function lag(c: BrowserContext, most: number) {
  let off = false; const real = c.setOffline.bind(c), nap = (n: number) => new Promise(ok => setTimeout(ok, n)); c.setOffline = async v => { off = v; await real(v); };
  await c.route(u => u.hostname === '127.0.0.1' && u.pathname.startsWith('/api/') && !/\/(live|chat)/.test(u.pathname), async r => { const cut = () => r.abort('internetdisconnected').catch(() => {}); try { await nap(Math.random() * most); if (off) return await cut(); const x = await r.fetch({ maxRedirects: 0 }); await nap(60 + Math.random() * 500); if (off) return await cut(); await r.fulfill({ response: x }); } catch { await cut(); } });
}
/** 一台新的裝置 */
export async function device(b: Browser, url = HOME, at = { width: 390, height: 780 }, /** 假裝現在是這個時間 */ when = '') { const c = await b.newContext({ viewport: at, hasTouch: at.width < 900, isMobile: at.width < 900, extraHTTPHeaders: { 'x-forwarded-for': spot() }, permissions: ['clipboard-read', 'clipboard-write'] }); if (process.env.LAG) await lag(c, Number(process.env.LAG)); const p = await c.newPage(), errors = await quiet(p); if (when) await p.clock.setFixedTime(new Date(when)); await p.goto(url); return { c, p, errors }; }
/** 一根手指滑過去，停一下再放開，不會甩出去 */
export async function swipe(p: Page, x: number, y: number, dx: number, dy: number) {
  const cdp = await p.context().newCDPSession(p), at = (type: 'touchStart' | 'touchMove' | 'touchEnd', t?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: t === undefined ? [] : [{ x: x + dx * t, y: y + dy * t }] });
  await at('touchStart', 0); for (let i = 1; i <= 12; i++) { await at('touchMove', i / 12); await p.waitForTimeout(16); } await p.waitForTimeout(80); await at('touchEnd'); await p.waitForTimeout(100); await cdp.detach();
}
/** 最後寄給他的那封登入信 */
export const mail = async (to: string): Promise<Mail> => { let m: Mail | null = null; await expect.poll(async () => (m = await (await fetch('http://127.0.0.1:8897/mail?to=' + encodeURIComponent(to))).json())).not.toBeNull(); return m!; };
const post = (p: Page, path: string, body: object, cookie = '') => fetch(new URL('/api/' + path, p.url()), { method: 'POST', headers: { 'content-type': 'application/json', origin: new URL(p.url()).origin, 'x-forwarded-for': spot(), cookie }, body: JSON.stringify(body) });
/** 不走畫面，直接登入成這個人，再重新整理。登入畫面自己有一條測試 */
export async function signIn(p: Page, email: string, name = '') {
  const r = await post(p, 'auth/mail-in', { email, code: (await mail(email)).code }); if (!r.ok) throw new Error('登入不了：' + (await r.text())); const [key, value] = r.headers.get('set-cookie')!.split(';')[0].split(/=(.*)/s); if (name) await post(p, 'me', { name }, `${key}=${value}`);
  await p.context().addCookies([{ name: key, value, url: HOME }]); await p.reload(); await expect.poll(() => p.evaluate(() => !!localStorage['tpw:me'])).toBe(true); // 主機說了他是誰，才算登入好
}
export async function signUp(p: Page, name: string) { const email = `u${Date.now()}-${process.pid}-${++n}@example.com`; /* 好幾個程序一起跑，同一毫秒開始的會撞在一起 */ await post(p, 'login', { email }); await signIn(p, email, name); return email; }
/** 登入了、排好一份、也存上雲端了，正在看行程 */
export const ready = async (b: Browser, at?: { width: number; height: number }) => { const a = await device(b, HOME, at), email = await signUp(a.p, '小明'); await plan(a.p); await idle(a.p); await tab(a.p, '行程'); await stored(a.p); return { ...a, email }; };
/** 自己排：第一天拿掉這幾站 */
export const edit = async (p: Page, ...gone: string[]) => { await p.getByRole('button', { name: '自己排' }).first().click(); for (const x of gone) await p.getByRole('button', { name: `拿掉「${x}」` }).click(); await p.getByRole('button', { name: '完成' }).click(); };
/** 雲端現在那一份 */
export const cloud = (p: Page) => p.evaluate(async () => { const id = Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!.slice(9); return (await (await fetch('./api/trips/' + id)).json()).trip as { title: string; startDate: string; days: { slots: { name: string }[] }[] }; });
/** 帳真的送上雲端了 */
export const sent = (p: Page) => expect.poll(() => p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:money:')).every(k => { const b = JSON.parse(localStorage[k]); return b.n > 0 && !b.dirty.length; }))).toBe(true);
/** 等這份行程真的存上雲端 */
export const stored = (p: Page) => expect.poll(() => p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:trip:')).every(k => { const r = JSON.parse(localStorage[k]), chat = JSON.parse(localStorage[k.replace('trip', 'chat')] ?? '{}'); return r.rev && !r.pending?.length && !chat.owe; }))).toBe(true);

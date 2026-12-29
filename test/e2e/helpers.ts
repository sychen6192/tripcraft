import { expect, type Browser, type Page } from '@playwright/test';
import { connect, createServer, type Socket } from 'node:net';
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
export async function erase(p: Page, n = 0) { await p.getByRole('button', { name: '編輯' }).click(); await p.locator('#list .sure').nth(n).click(); }
export async function setDate(p: Page, d: string) { await p.getByRole('button', { name: '改日期、人數、步調' }).click(); await p.locator('.sheet').getByLabel('出發日').fill(d); await p.keyboard.press('Escape'); }
export async function ask(p: Page, text: string) { await p.locator('#msg').fill(text); await p.locator('.go').click(); }
/** 排一趟新的：畫面會先問，日子挑範例那天，其他不選 */
export async function plan(p: Page, text = '台南') { await ask(p, text); await p.locator('.quiz').getByLabel('出發日').fill('2027-03-12'); await p.getByRole('button', { name: '開始排' }).click(); }
export const cards = (p: Page) => p.locator('.stop');
export const idle = (p: Page) => expect(p.locator('.wait')).toHaveCount(0, { timeout: 40_000 });

export const trip = sample();
export const days = trip.days.map(({ date, ...d }: any) => d);
export const ops = (...o: object[]) => '<trip-ops>\n' + o.map(x => JSON.stringify(x)).join('\n') + '\n</trip-ops>';

export const HOME = 'http://127.0.0.1:8899/'; let n = 0;
/** 主機前面隔一條會斷的線。cut 之後舊的連線全斷、新的連不上，mend 才恢復 */
export async function wobbly() {
  const all = new Set<Socket>(); let down = false;
  const srv = createServer(a => { if (down) return void a.destroy(); const b = connect(8899, '127.0.0.1'); for (const [x, y] of [[a, b], [b, a]]) { all.add(x); x.pipe(y); x.on('error', () => {}); x.on('close', () => { all.delete(x); y.destroy(); }); } });
  await new Promise<void>(ok => srv.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(srv.address() as { port: number }).port}/`, cut() { down = true; all.forEach(s => s.destroy()); }, mend() { down = false; }, close() { all.forEach(s => s.destroy()); srv.close(); } };
}
/** 一台新的裝置，各有各的位址：同一個位址一分鐘內只能開幾個帳號 */
export async function device(b: Browser, url = HOME, at = { width: 390, height: 780 }, /** 假裝現在是這個時間 */ when = '') { const c = await b.newContext({ viewport: at, hasTouch: at.width < 900, isMobile: at.width < 900, extraHTTPHeaders: { 'x-forwarded-for': `10.7.${process.pid % 250}.${++n}` }, permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage(), errors = await quiet(p); if (when) await p.clock.setFixedTime(new Date(when)); await p.goto(url); return { c, p, errors }; }
/** 最後寄給他的那封登入信 */
export const mail = async (to: string): Promise<Mail> => { let m: Mail | null = null; await expect.poll(async () => (m = await (await fetch('http://127.0.0.1:8897/mail?to=' + encodeURIComponent(to))).json())).not.toBeNull(); return m!; };
const post = (path: string, body: object, cookie = '') => fetch(HOME + 'api/' + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: HOME.slice(0, -1), 'x-forwarded-for': `10.8.${process.pid % 250}.${++n}`, cookie }, body: JSON.stringify(body) });
/** 不走畫面，直接登入成這個人，再重新整理。登入畫面自己有一條測試 */
export async function signIn(p: Page, email: string, name = '') {
  const r = await post('auth/mail-in', { email, code: (await mail(email)).code }), [key, value] = r.headers.get('set-cookie')!.split(';')[0].split(/=(.*)/s); if (name) await post('me', { name }, `${key}=${value}`);
  await p.context().addCookies([{ name: key, value, url: HOME }]); await p.reload(); await expect(p.getByRole('button', { name: '登入', exact: true })).toHaveCount(0);
}
export async function signUp(p: Page, name: string) { const email = `u${Date.now()}${++n}@example.com`; await post('login', { email }); await signIn(p, email, name); return email; }
/** 等這份行程真的存上雲端 */
export const stored = (p: Page) => expect.poll(() => p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:trip:')).every(k => { const r = JSON.parse(localStorage[k]); return r.rev && !r.pending?.length; }))).toBe(true);

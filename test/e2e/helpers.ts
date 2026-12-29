import { expect, type Browser, type Page } from '@playwright/test';
import { sample } from '../mock-llm.ts';

/** 擋掉外網、收集錯誤。圖磚給一張假圖 */
export async function quiet(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_(FAILED|BLOCKED)/.test(m.text())) errors.push(m.text()); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.route(/tile\.openstreetmap\.org|wmts\.nlsc\.gov\.tw|cyberjapandata\.gsi\.go\.jp/, r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e8eef0"/></svg>' }));
  return errors;
}
export const tab = (p: Page, name: '對話' | '行程' | '記帳') => p.getByRole('tab', { name }).click();
export async function ask(p: Page, text: string) { await p.locator('#msg').fill(text); await p.locator('.go').click(); }
export const cards = (p: Page) => p.locator('.stop');
export const idle = (p: Page) => expect(p.locator('.wait')).toHaveCount(0, { timeout: 40_000 });

export const trip = sample();
export const days = trip.days.map(({ date, ...d }: any) => d);
export const ops = (...o: object[]) => '<trip-ops>\n' + o.map(x => JSON.stringify(x)).join('\n') + '\n</trip-ops>';

export const HOME = 'http://127.0.0.1:8899/'; let n = 0;
/** 一台新的裝置，各有各的位址：同一個位址一分鐘內只能開幾個帳號 */
export async function device(b: Browser, url = HOME, at = { width: 390, height: 780 }, /** 假裝現在是這個時間 */ when = '') { const c = await b.newContext({ viewport: at, hasTouch: at.width < 900, isMobile: at.width < 900, extraHTTPHeaders: { 'x-forwarded-for': `10.7.${process.pid % 250}.${++n}` }, permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage(), errors = await quiet(p); if (when) await p.clock.setFixedTime(new Date(when)); await p.goto(url); return { c, p, errors }; }
export async function signUp(p: Page, name: string, open = true) {
  const email = `${name.length}${Date.now()}${++n}@example.com`; if (open) { await p.getByRole('button', { name: '登入', exact: true }).click(); await p.getByRole('button', { name: '還沒有帳號' }).click(); }
  await p.getByLabel('怎麼稱呼你').fill(name); await p.getByLabel('信箱').fill(email); await p.getByLabel('密碼').fill('correct horse'); await p.getByRole('button', { name: '開帳號' }).click(); await expect(p.getByRole('dialog')).toHaveCount(0); return email;
}
export async function signIn(p: Page, email: string) { await p.getByRole('button', { name: '登入', exact: true }).click(); await p.getByLabel('信箱').fill(email); await p.getByLabel('密碼').fill('correct horse'); await p.locator('.sheet .btn.red').click(); await expect(p.getByRole('dialog')).toHaveCount(0); }
/** 等這份行程真的存上雲端 */
export const stored = (p: Page) => expect.poll(() => p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tpw:trip:')).every(k => { const r = JSON.parse(localStorage[k]); return r.rev && !r.pending?.length; }))).toBe(true);

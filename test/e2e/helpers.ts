import { expect, type Page } from '@playwright/test';
import { sample } from '../mock-llm.ts';

/** 擋掉外網、收集錯誤。圖磚給一張假圖 */
export async function quiet(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_(FAILED|BLOCKED)/.test(m.text())) errors.push(m.text()); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.route(/tile\.openstreetmap\.org|wmts\.nlsc\.gov\.tw/, r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e8eef0"/></svg>' }));
  return errors;
}
export const tab = (p: Page, name: '對話' | '行程') => p.getByRole('tab', { name }).click();
export async function ask(p: Page, text: string) { await p.locator('#msg').fill(text); await p.locator('.go').click(); }
export const cards = (p: Page) => p.locator('.stop');
export const idle = (p: Page) => expect(p.locator('.wait')).toHaveCount(0, { timeout: 40_000 });

export const trip = sample();
export const days = trip.days.map(({ date, ...d }: any) => d);
export const ops = (...o: object[]) => '<trip-ops>\n' + o.map(x => JSON.stringify(x)).join('\n') + '\n</trip-ops>';

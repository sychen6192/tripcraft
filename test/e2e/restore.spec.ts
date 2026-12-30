// 主機壞掉、從備份還原：備份那天以後的東西只剩在大家的裝置上，不能跟著不見。真的停掉、照 README 換檔、再開
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ask, cards, device, done, edit, erase, frail, fresh, idle, plan, sent, signIn, signUp, stored, tab } from './helpers.ts';

/** 走信裡的數字再登入一次 */
async function comeBack(p: Page, email: string) { const at = new URL(p.url()); await fetch(new URL('/api/login', at), { method: 'POST', headers: { 'content-type': 'application/json', origin: at.origin }, body: JSON.stringify({ email }) }); await signIn(p, email); }
const pay = async (p: Page, name: string, n: number, mine = false) => { await tab(p, '記帳'); await expect(p.locator('.crew li').nth(2)).toBeVisible(); /* 名單載到了才知道跟誰分 */ await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill(String(n)); await p.getByLabel('項目').fill(name); if (mine) await p.getByRole('button', { name: '自己的' }).click(); await done(p); await sent(p); };
const strike = async (p: Page, name: string) => { await p.locator('.day-c button', { hasText: name }).click(); await p.getByRole('button', { name: '刪掉這筆' }).click(); await expect(p.locator('.day-c button', { hasText: name })).toHaveCount(0); await sent(p); };
/** 主機上現在有的：每一份的每天幾站、這個人看得到的帳、他的最後一句 */
const kept = (p: Page) => p.evaluate(async () => {
  const get = async (path: string, body?: object) => (await fetch('./api/trips/' + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(), { recs, list } = await get('sync', { known: {} });
  return Promise.all(recs.map(async (r: any) => ({ role: list.find((x: any) => x.id === r.id).role, days: r.trip.days.map((d: any) => d.slots.length).join(), money: ((await get(r.id + '/money')).rows ?? []).filter((x: any) => x.k === 'cost').map((x: any) => x.name).sort().join(), said: r.messages.filter((m: any) => m.role === 'user').at(-1)?.parts[0].text })));
}) as Promise<{ role: string; days: string; money: string; said: string }[]>;

const api = (p: Page, path: string, body: object) => p.evaluate(async ([path, body]) => { const id = Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!.slice(9); return (await fetch(`./api/trips/${id}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(); }, [path, body] as const);
/** 小明排好一份，產生邀請連結；回傳別人怎麼加入 */
async function invite(p: Page, url: string) { const { links } = await api(p, 'share', { role: 'edit' }); return async (q: Page) => { await q.goto(`${url}?join=${links.edit.token}`); await tab(q, '行程'); await expect(cards(q).first()).toBeVisible(); }; }
const one = async (browser: Browser, url: string, name: string) => { const d = await device(browser, url), email = await signUp(d.p, name); return { ...d, email }; }, list = (p: Page) => p.locator('#list .open');

test('備份之後改的、記的、聊的、才加入的、才開帳號的，還原之後都補得回去', async ({ browser }) => {
  test.setTimeout(120_000); const h = await frail(), ming = await one(browser, h.url, '小明'); await plan(ming.p); await idle(ming.p); await stored(ming.p); const join = await invite(ming.p, h.url), mei = await one(browser, h.url, '小美'); await join(mei.p); await pay(ming.p, '備份前記的', 100); await pay(ming.p, '備份後刪掉的', 150); h.save(); await strike(ming.p, '備份後刪掉的');
  await tab(ming.p, '行程'); await edit(ming.p, '赤崁樓'); await pay(ming.p, '備份後記的', 200); await pay(mei.p, '自己的藥', 300, true); await tab(ming.p, '對話'); await ask(ming.p, '再加一天'); await idle(ming.p); await stored(ming.p);
  const jie = await one(browser, h.url, '阿傑'); await join(jie.p); await pay(jie.p, '阿傑記的', 400); await fresh(jie.p); await plan(jie.p); await idle(jie.p); await stored(jie.p); await fresh(jie.p); await expect(list(jie.p)).toHaveCount(2);
  await h.back();
  // 頁面一直開著：不用做什麼就補回去。自己的帳只有自己看得到
  const now = { days: '2,3,3,1', money: '備份前記的,備份後記的,阿傑記的' }; await expect.poll(() => kept(ming.p).catch(() => null), { timeout: 40_000 }).toEqual([{ role: 'owner', ...now, said: '再加一天' }]); await expect.poll(() => kept(mei.p)).toEqual([{ role: 'edit', ...now, money: '備份前記的,備份後記的,自己的藥,阿傑記的', said: undefined }]);
  for (const x of [ming, mei]) { await tab(x.p, '行程'); await expect(x.p.locator('.day')).toHaveCount(4); expect(x.errors.filter(e => !/^Failed to load/.test(e))).toEqual([]); }
  // 帳號也不見了：用同一個信箱再登入，自己的重新傳，跟別人一起編的留一份變成自己的
  await jie.p.reload(); await expect(jie.p.locator('.sheet')).toContainText('登入過期了'); await expect(list(jie.p)).toHaveCount(2); await comeBack(jie.p, jie.email); await expect.poll(async () => (await kept(jie.p)).map(x => [x.role, x.days, x.money].join('｜')).sort(), { timeout: 20_000 }).toEqual(['owner｜2,3,3,1｜備份前記的,備份後記的,阿傑記的', 'owner｜3,3,3｜']); await expect(list(jie.p)).toHaveCount(2); await expect(jie.p.locator('#list')).not.toContainText('小明');
  expect((await kept(ming.p)).length).toBe(1); await h.stop(); for (const x of [ming, mei, jie]) await x.c.close();
});
for (const [how, say] of [['行程也改過', '再加一天'], ['只多聊了一句', '第一天會不會太趕？']]) test(`還原之後，同一個人的另一台先聊了：這台在備份之後聊的還在（${how}）`, async ({ browser }) => {
  test.setTimeout(120_000); const h = await frail(), a = await one(browser, h.url, '小明'), all = (p: Page) => p.evaluate(async () => (await (await fetch('./api/trips/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"known":{}}' })).json()).recs[0].messages.filter((m: any) => m.role === 'user').map((m: any) => m.parts[0].text)) as Promise<string[]>;
  await plan(a.p); await idle(a.p); await stored(a.p); const b = await device(browser, h.url); await comeBack(b.p, a.email); await expect(list(b.p)).toHaveCount(1); await b.p.goto('about:blank'); h.save(); await tab(a.p, '對話'); await ask(a.p, say); await idle(a.p); await stored(a.p); await a.c.setOffline(true); await h.back();
  await b.p.goto(h.url); await list(b.p).click(); await tab(b.p, '對話'); await ask(b.p, '第二天鬆一點'); await idle(b.p); await stored(b.p); expect(await all(b.p)).not.toContain(say); await a.c.setOffline(false);
  await expect.poll(async () => (await all(b.p)).slice(2).sort(), { timeout: 20_000 }).toEqual([say, '第二天鬆一點'].sort()); for (const x of [say, '第二天鬆一點']) await expect(a.p.locator('.log .user', { hasText: x })).toHaveCount(1); await h.stop(); await a.c.close(); await b.c.close();
});
test('還原之後：備份前就刪掉的不會跑回來；過期的那台換別人登入，拿不到上一個人的', async ({ browser }) => {
  test.setTimeout(120_000); const h = await frail(), jie = await one(browser, h.url, '阿傑'); await plan(jie.p); await idle(jie.p); await stored(jie.p);
  // 另一台拿到之後就收起來，不知道那份後來刪掉了
  const old = await device(browser, h.url); await comeBack(old.p, jie.email); await expect(list(old.p)).toHaveCount(1); await old.p.goto('about:blank'); await fresh(jie.p); await erase(jie.p); await expect.poll(() => kept(jie.p), { timeout: 15_000 }).toEqual([]); h.save();
  const hua = await one(browser, h.url, '小華'); await plan(hua.p); await idle(hua.p); await stored(hua.p); await h.back();
  await old.p.goto(h.url); await expect(old.p.getByRole('button', { name: /^帳號/ })).toBeVisible(); await expect(list(old.p)).toHaveCount(0); expect(await kept(old.p)).toEqual([]);
  await hua.p.reload(); await expect(hua.p.locator('.sheet')).toContainText('登入過期了'); await comeBack(hua.p, jie.email); await expect.poll(() => hua.p.evaluate(() => Object.keys(localStorage).filter(k => /^tpw:(trip|chat|money):/.test(k)))).toEqual([]); expect(await kept(hua.p)).toEqual([]);
  await h.stop(); for (const x of [jie, old, hua]) await x.c.close();
});

// 亂數測試：兩台裝置、三個分頁改同一份行程的同兩天，隨機加站、拿掉站、改出發日、記帳、刪帳、斷線、重新整理、直接關掉、回應掉在路上、請 AI 加一天、背景的分頁睡著、登出又登入；有一半的輪次，中途主機壞掉、換回早一點的備份。最後加的都剛好在一次，拿掉的都不在，講過的每一句、記過的每一筆也都剛好在一次；待辦寫的日子跟著最後那個出發日，每一台、雲端都一樣。
// 另一種只亂「第一次登入、還在傳」那幾秒：沒登入就排好，開兩個分頁，登入，上傳變慢、斷掉、回應掉在路上，這時候兩個分頁都有人改。
// 平常不跑。加上 LAG=300 會連回應的順序一起打亂。動到同步（web/cloud.ts、web/store.ts、server/trips.ts、server/mend.ts）才跑：npm run test:chaos，SEED 是第一個種子、N 跑幾個、SECS 一個亂幾秒。時間差每次不同，同一個種子不一定會重演
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ask, device, done, dozy, frail, fresh, HOME, idle, plan, quiet, signIn, signUp, sleep, stored, tab, wake } from './helpers.ts';

/** 現在能不能動手：AI 沒有在寫，也沒有在等另一個分頁 */
const free = async (p: Page) => !(await p.locator('.wait').count()) && !(await p.locator('.banner', { hasText: '等' }).count());
const SECS = +(process.env.SECS ?? 25), SEED = +(process.env.SEED ?? Date.now() % 100_000), nap = (ms: number) => new Promise(ok => setTimeout(ok, ms));
/** 改出發日。AI 剛好開始寫，那一格是鎖著的，就算了。回改成哪一天 */
const leave = async (p: Page, rnd: () => number) => { const d = ['2027-03-12', '2027-03-19', '2027-03-31', '2027-04-16', '2027-07-09'][Math.floor(rnd() * 5)]; await tab(p, '行程'); await p.getByRole('button', { name: '改日期和條件' }).click(); const ok = await p.locator('.sheet').getByLabel('出發日').fill(d, { timeout: 2000 }).then(() => true, () => false); await done(p); await expect(p.locator('dialog.sheet')).toHaveCount(0); return ok ? d : ''; };
/** 出發日、每一天、待辦、記著沒跟上的那幾句，這台和雲端要一樣，待辦寫的也要是去程、回程那兩天：加了一天、拿掉一天，回程都是最後一天。不對就回兩邊各是什麼 */
const agree = ([mine, cloud]: any[]) => { const say = (t: any) => [t.startDate, t.days.map((d: any) => d.date).join(), t.reminders.map((r: any) => r.item).join(), JSON.stringify(t.drift)], md = (i: number) => `${+mine.days[i].date.slice(5, 7)}/${+mine.days[i].date.slice(8)}`; if (!cloud) return '雲端沒有'; return (JSON.stringify(say(mine)) === JSON.stringify(say(cloud)) && mine.startDate === mine.days[0].date && mine.reminders.some((r: any) => r.item === `高鐵 ${md(0)} 去程、${md(mine.days.length - 1)} 回程（早鳥票限量）`)) || [say(mine), say(cloud)]; };
for (let k = 0; k < +(process.env.N ?? 3); k++) test(`種子 ${SEED + k}`, async ({ browser }) => {
  test.setTimeout(SECS * 1000 + 240_000); let s = SEED + k; const h = await frail(), rnd = () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, start = Date.now(), log: string[] = [], note = (x: string) => log.push(`${((Date.now() - start) / 1000).toFixed(1)} ${x}`);
  const errors: string[] = [], hear = (p: Page) => { p.on('pageerror', e => errors.push(e.stack ?? String(e))); p.setDefaultTimeout(6000); }, shown = (p: Page) => expect(p.getByRole('tab', { name: '行程' })).toBeVisible();
  const a = await device(browser, h.url), email = await signUp(a.p, '小明'); await plan(a.p); await idle(a.p); await stored(a.p); const url = a.p.url(), id = await a.p.evaluate(() => Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!.slice(9));
  const open = async () => { const p = await a.c.newPage(); hear(p); await quiet(p); await dozy(p); await p.goto(url); await shown(p); return p; }; let beside = await open(); await dozy(a.p); await a.p.reload(); const b = await device(browser, h.url); await signIn(b.p, email); await b.p.goto(url); await b.p.reload(); [a.p, b.p].forEach(hear); for (const p of [a.p, b.p]) await shown(p);
  let calm = false; const page = { A: a.p, B: b.p }, dev = { A: a.c, B: b.c }, off = { A: false, B: false }, want = [new Set<string>(), new Set<string>()], gone = new Set<string>(), paid = new Set<string>(); let days = 3, stops = 0, bills = 0, rounds = 0, moves = 0, hurt = '';
  const rough = (c: BrowserContext, n: string) => c.route(/\/api\/trips\/\w+\/(ops|chat|money)$/, async r => {
    const x = calm ? 1 : rnd(), b = r.request().postDataJSON() ?? {}, what = `${n} ${r.request().url().split('/').pop()} ${(b.ops ?? []).map((o: any) => o.k)}${(b.rows ?? []).map((r: any) => r.name ?? r.id)}`;
    if (x < .12) { note(what + ' 沒送到'); return r.abort(); } if (x < .32) { note(what + ' 主機收了，回應掉了'); await r.fetch().catch(() => {}); return r.abort(); } if (x < .42) { note(what + ' 502'); return r.fulfill({ status: 502, contentType: 'text/html', body: '502' }); }
    if (x < .6) await nap(rnd() * 900); note(what + ' 送出'); return r.continue().catch(() => {});
  });
  for (const n of ['A', 'B'] as const) { await rough(dev[n], n); await dev[n].route('**/api/places?**', r => r.fulfill({ json: [{ name: new URL(r.request().url()).searchParams.get('q')!.split(' ')[0], address: '台南', lat: 22.99 + rnd() / 50, lng: 120.2 + rnd() / 50 }] })); }
  /** 在前兩天隨便挑一天，加一站，或拿掉之前加的一站（不管是哪一台加的，看得到就拿） */
  const change = async (n: 'A' | 'B') => {
    const p = page[n]; if (!(await free(p))) return; await p.bringToFront(); await tab(p, '行程'); const i = rnd() < .5 ? 0 : 1, name = `${n}站${++stops}`, sheet = p.locator('dialog.sheet'), box = p.locator('#add-stop'), shut = async () => { await p.getByRole('button', { name: '完成' }).click(); await expect(sheet).toHaveCount(0); };
    await p.getByRole('button', { name: '自己排' }).nth(i).click(); await expect(box.or(sheet.locator('.lead', { hasText: 'AI 正在改' }))).toBeVisible(); if (!(await box.count())) { note(n + ' 正忙'); return shut(); }
    if (rnd() < .3) { const all = (await p.locator('.stops .card b').allTextContents()).filter(x => /站\d/.test(x)), x = all[Math.floor(rnd() * all.length)]; if (x) { const it = p.locator('.stops .card b').getByText(x, { exact: true }); if (!(await p.getByRole('button', { name: `拿掉「${x}」`, exact: true }).click({ timeout: 3000 }).then(() => true, () => false))) { await expect(it).toHaveCount(0); return shut(); } /* 正要按，另一台剛好拿掉了 */ await expect(it).toHaveCount(0); want[i].delete(x); gone.add(x); note(`${n} 拿掉 ${x}${off[n] ? '（沒有網路）' : ''}`); } return shut(); }
    await box.fill(name); await p.getByRole('button', { name: '找地點' }).click(); /* 有位置的才會去查路線，查回來又會改一次 */ await (rnd() < .5 ? p.locator('.hits .open').first() : p.getByRole('button', { name: `直接加「${name}」` })).click(); await expect(p.locator('.stops .card b', { hasText: name })).toBeVisible(); want[i].add(name); note(`第 ${i + 1} 天加了 ${name}${off[n] ? '（沒有網路）' : ''}`); await shut();
  };
  const move = async (n: 'A' | 'B') => { const p = page[n]; if (!(await free(p))) return; await p.bringToFront(); const d = await leave(p, rnd); if (d) { moves++; note(`${n} 改成 ${d} 出發${off[n] ? '（沒有網路）' : ''}`); } };
  /** 記一筆，或刪掉之前記的一筆 */
  const bill = async (n: 'A' | 'B') => {
    const p = page[n], rows = p.locator('.day-c button'); await p.bringToFront(); await tab(p, '記帳'); const where = off[n] ? '（沒有網路）' : '';
    if (rnd() < .35) { const all = (await rows.allTextContents()).map(x => /帳\d+號/.exec(x)?.[0]).filter(x => x) as string[], x = all[Math.floor(rnd() * all.length)]; if (x) { const row = rows.filter({ hasText: x }); if (!(await row.click({ timeout: 3000 }).then(() => true, () => false))) return void (await expect(row).toHaveCount(0)); /* 正要按，另一台剛好刪掉了 */ await p.getByRole('button', { name: '刪掉這筆' }).click(); await expect(rows.filter({ hasText: x })).toHaveCount(0); paid.delete(x); gone.add(x); note(`${n} 刪掉 ${x}${where}`); } return; }
    const name = `帳${++bills}號`; await p.getByRole('button', { name: '記一筆' }).click(); await p.getByLabel('金額').fill(String(bills)); await p.getByLabel('項目').fill(name); await done(p); await expect(rows.filter({ hasText: name })).toHaveCount(1); paid.add(name); note(`${n} 記了 ${name}${where}`);
  };
  /** 睡著的分頁、登出時被送回首頁的分頁：要用之前先叫醒、打開那一份 */
  let ins = 0, naps = 0; const back = new Set<Page>(), list = (p: Page) => p.locator('#list .open'), rise = async (p: Page) => { await wake(p); if (!back.delete(p)) return; await expect(p.locator('.home')).toBeVisible(); await expect(list(p)).toHaveCount(1); await list(p).click(); await shown(p); };
  /** 登出又登入，旁邊那個分頁這時候可能正睡著。有沒送上去的會先問，那就算了 */
  const relog = async () => {
    const p = page.A; await p.bringToFront(); await fresh(p); back.add(p); await p.getByRole('button', { name: /^帳號/ }).click(); await p.getByRole('button', { name: '登出', exact: true }).click(); const no = p.getByRole('button', { name: '取消' }), out = p.getByRole('button', { name: '登入', exact: true }).first(); await expect(no.or(out)).toBeVisible({ timeout: 10_000 });
    if (await no.isVisible()) { note('A 還有沒送上去的，不登出'); await no.click(); await done(p); } else { note('A 登出'); back.add(beside); await nap(rnd() * 800); await expect.poll(() => p.evaluate(() => !!localStorage['tpw:bye'])).toBe(false); /* 主機聽到登出了才登入：signIn 不走畫面，不會幫忙拿掉這個 */ await signIn(p, email); note('A 又登入'); ins++; } await rise(p);
  };
  const see = async (p: Page) => { const { trips, ...x } = await p.evaluate(async id => { const f = (t: any) => t.days.map((d: any) => d.slots.map((s: any) => s.name).filter((n: string) => /站\d/.test(n)).sort().join(',')).join(' / ') + ` 共 ${t.days.length} 天`, say = (x: any) => x.messages.filter((m: any) => m.role === 'user').flatMap((m: any) => m.parts.map((p: any) => /第 \d+ 次/.exec(p.text ?? '')?.[0] ?? [])).flat().sort().join(), r = JSON.parse(localStorage['tpw:trip:' + id]), talk = JSON.parse(localStorage['tpw:chat:' + id]), c = await (await fetch('./api/trips/' + id)).json(), book = JSON.parse(localStorage['tpw:money:' + id] ?? '{}'), costs = (x: any[]) => x.filter(c => c.k === 'cost').map(c => c.name).sort().join(), m = await (await fetch(`./api/trips/${id}/money`)).json(); return { 這台的帳: costs(book.cards ?? []), 雲端的帳: costs(m.rows ?? []), 這台: f(r.trip), 雲端: f(c.trip), trips: [r.trip, c.trip], 還沒送: (r.pending?.length ?? 0) + (talk.owe ? 1 : 0) + (book.dirty?.length ?? 0), 這台的對話: say(talk), 雲端的對話: say(c) }; }, id); return { ...x, 日子: agree(trips) }; }; let last: unknown;
  try {
    let copy = 6 + rnd() * SECS * .4, fall = SECS * (.5 + rnd() * .4), outs = 0; if (rnd() < .5) copy = fall = Infinity;
    while (Date.now() - start < SECS * 1000 + 6000) {
      const t = (Date.now() - start) / 1000; if (t > copy) { copy = Infinity; h.save(); note('備份'); }
      if (t > fall && copy === Infinity && (await free(page.A)) && (await free(page.B))) { fall = Infinity; note('主機壞了，換成備份'); await h.back(); hurt = '，中途換回過備份'; note('主機好了'); } // AI 寫到一半的不算，主機一停就沒了
      const n = rnd() < .5 ? 'A' : 'B', x = rnd(); if (rnd() < .5) { [page.A, beside] = [beside, page.A]; await rise(page.A); } if (rnd() < .2) { await sleep(beside); naps++; note('A 旁邊的分頁睡著'); }
      if (outs < 2 && !off.A && (copy !== Infinity || fall === Infinity) && rnd() < .15 && (await free(page.A)) && (await free(beside))) { outs++; await relog(); } // 備份之後才登入的，換回備份就登入過期了，不混在一起
      else if (x < .33) await change(n);
      else if (x < .42) await move(n);
      else if (x < .55) await bill(n);
      else if (x < .7) { off[n] = !off[n]; await dev[n].setOffline(off[n]); note(`${n} ${off[n] ? '斷線' : '連上'}`); }
      else if (x < .8) { if (off[n]) continue; await page[n].bringToFront(); await page[n].reload(); await shown(page[n]); note(n + ' 重新整理'); }
      else if (x < .9) { if (off.A) continue; await page.A.close(); note('A 直接關掉'); await nap(rnd() * 1500); page.A = await open(); note('A 又打開'); }
      else if (rounds < 4 && !off[n] && (await free(page[n]))) { rounds++; const p = page[n], here = await p.evaluate(id => JSON.parse(localStorage['tpw:trip:' + id]).trip.days.length, id), cut = days > 3 && here === days && rnd() < .4; /* 別台加的那天還沒到，這台看不到第四天，不會有人說要拿掉 */ await p.bringToFront(); await tab(p, '對話'); await ask(p, `${cut ? '拿掉第四天' : '再加一天'}，第 ${rounds} 次`); days += cut ? -1 : 1; note(`${n} 請 AI ${cut ? '拿掉' : '加'}一天，第 ${rounds} 次`); }
      await nap(rnd() * 500);
    }
    calm = true; for (const n of ['A', 'B'] as const) await dev[n].setOffline(false); note('都連上了'); const all = [page.A, beside, page.B]; await rise(beside); const good = [...want.map(x => [...x].sort().join(',')), ...Array(days - 2).fill('')].join(' / ') + ` 共 ${days} 天`, said = Array.from({ length: rounds }, (_, i) => `第 ${i + 1} 次`).join(), money = [...paid].sort().join(); for (const p of all) { await p.bringToFront(); await idle(p); }
    await expect(async () => { last = [await see(page.A), await see(page.B)]; expect(last).toEqual(Array(2).fill({ 這台的帳: money, 雲端的帳: money, 這台: good, 雲端: good, 日子: true, 還沒送: 0, 這台的對話: expect.any(String), 雲端的對話: said })); }).toPass({ timeout: 45_000, intervals: [1000] });
    for (const p of all) { await p.bringToFront(); await p.reload(); /* 別台聊的不會即時傳過來，重新打開才對 */ await tab(p, '對話'); for (let i = 1; i <= rounds; i++) await expect(p.locator('.log .user', { hasText: `第 ${i} 次` })).toHaveCount(1, { timeout: 75_000 }); /* 對雲端一個人一分鐘最多三十次，這裡開開關關會超過，等它自己再對 */ await tab(p, '記帳'); expect((await p.locator('.day-c button').allTextContents()).flatMap(x => /帳\d+號/.exec(x)?.[0] ?? []).sort().join()).toBe(money); await tab(p, '行程'); await expect(p.locator('.day')).toHaveCount(days); for (const [list, n] of [[want.flatMap(x => [...x]), 1], [[...gone], 0]] as const) for (const x of list) await expect(p.locator('.stop__name', { hasText: new RegExp(`^\\s*${x}\\s*$`) })).toHaveCount(n); } expect(errors).toEqual([]);
  } catch (e) { console.log(`種子 ${SEED + k} 壞了\n${JSON.stringify(last)}\n${errors.join('\n')}\n${log.join('\n')}`); throw e; }
  console.log(`種子 ${SEED + k} 沒問題：改出發日 ${moves} 次，分頁睡著 ${naps} 次，登出又登入 ${ins} 次${hurt}`); await a.c.close(); await b.c.close(); await h.stop();
});
for (let k = 0; k < +(process.env.N ?? 3); k++) test(`第一次登入，還在傳的時候 種子 ${SEED + k}`, async ({ browser }) => {
  test.setTimeout(300_000); let s = SEED + k; const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, one = <T,>(x: T[]) => x[Math.floor(rnd() * x.length)], did = { 改: 0, 出發日: 0, AI: 0, 少一天: 0, 傳的時候: 0 };
  for (let round = 1; round <= 3; round++) {
    const { c, p } = await device(browser), start = Date.now(), log: string[] = [], note = (x: string) => log.push(`${((Date.now() - start) / 1000).toFixed(1)} ${x}`), errors: string[] = [], email = `first${start}-${SEED + k}-${round}@example.com`; await dozy(p); await p.reload(); await plan(p); await idle(p); const url = p.url(), id = await p.evaluate(() => Object.keys(localStorage).find(k => k.startsWith('tpw:trip:'))!.slice(9));
    let calm = false, up = 0; await c.route('**/api/places?**', r => r.fulfill({ json: [] })); await c.route(/\/api\/trips\/\w+(\/ops|\/chat|\/money)?$/, async r => {
      const put = r.request().method() === 'PUT' && !/chat$/.test(r.request().url()), x = calm ? 1 : rnd(), what = `${r.request().method()} ${r.request().url().split('/').slice(6).join('/') || '整份'} ${((r.request().postDataJSON() ?? {}).ops ?? []).map((o: any) => Object.keys(o)[0] + ':' + o.k)}`; if (put) up++;
      try { if (x < .1) { note(what + ' 沒送到'); return await r.abort(); } if (x < .25) { note(what + ' 主機收了，回應掉了'); await r.fetch(); await nap(rnd() * 800); return await r.abort(); } if (x < .85) await nap(rnd() * (put ? 3000 : 700)); const back = await r.fetch(); if (x < .85) await nap(rnd() * (put ? 2000 : 500)); note(`${what} ${back.status()}`); await r.fulfill({ response: back }); } catch { /* 分頁關掉了 */ } finally { if (put) up--; }
    });
    const open = async (to: string) => { const x = await c.newPage(); x.on('pageerror', e => errors.push(e.stack ?? String(e))); x.setDefaultTimeout(8000); await quiet(x); await dozy(x); await x.goto(to); return x; }, tabs = { 甲: p, 乙: await open(rnd() < .5 ? HOME : url) }; p.setDefaultTimeout(8000);
    const want = [new Set<string>(), new Set<string>()], gone = new Set<string>(); let days = 3, n = 0; await fetch(HOME + 'api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
    /** 壞掉的時候看得出畫面停在哪 */
    const face = (x: Page) => x.evaluate(() => ({ 說過: [...document.querySelectorAll('.log .user')].map(e => e.textContent!.slice(0, 12)), 在等: document.querySelector('.wait')?.textContent ?? '', 上面: document.querySelector('.banner')?.textContent ?? '', 提示: document.querySelector('.toast')?.textContent ?? '', 打到一半: document.querySelector<HTMLTextAreaElement>('#msg')?.value ?? '' }));
    /** 要用哪個分頁，就切過去、叫醒、打開那一份 */
    const rise = async (x: Page) => { await x.bringToFront(); await wake(x); const list = x.locator('#list .open'), here = x.getByRole('tab', { name: '行程' }); await expect(list.first().or(here)).toBeVisible(); if (await here.isVisible()) return; await list.first().click(); await expect(here).toBeVisible(); };
    const who = one(['甲', '乙'] as const); if (rnd() < .5) { await sleep(tabs[who === '甲' ? '乙' : '甲']); note('另一個睡著'); } await tabs[who].bringToFront(); await signIn(tabs[who], email); note(who + ' 登入');
    try {
      for (const end = Date.now() + 9000; Date.now() < end; await nap(rnd() * 300)) {
        const name = one(['甲', '乙'] as const), x = tabs[name], other = tabs[name === '甲' ? '乙' : '甲'], roll = rnd(); await rise(x); if (!(await free(x))) continue; if (up) did.傳的時候++;
        if (roll < .55) {
          await tab(x, '行程'); const i = rnd() < .5 ? 0 : 1, box = x.locator('#add-stop'), sheet = x.locator('dialog.sheet'); await x.getByRole('button', { name: '自己排' }).nth(i).click(); await expect(box.or(sheet.locator('.lead', { hasText: 'AI 正在改' }))).toBeVisible();
          if (await box.count()) { const all = (await x.locator('.stops .card b').allTextContents()).filter(t => /站\d/.test(t)), old = rnd() < .3 && one(all); did.改++; if (old) { await x.getByRole('button', { name: `拿掉「${old}」`, exact: true }).click(); want[i].delete(old); gone.add(old); note(`${name} 拿掉 ${old}`); } else { const t = `${name}站${++n}`; await box.fill(t); await x.getByRole('button', { name: '找地點' }).click(); await x.getByRole('button', { name: `直接加「${t}」` }).click(); await expect(x.locator('.stops .card b', { hasText: t })).toBeVisible(); want[i].add(t); note(`${name} 第 ${i + 1} 天加了 ${t}`); } }
          await x.getByRole('button', { name: '完成' }).click(); await expect(sheet).toHaveCount(0);
        } else if (roll < .7 && days < 5) { const cut = days > 3 && rnd() < .5; await tab(x, '對話'); did.AI++; await ask(x, `${cut ? '拿掉第四天' : '再加一天'}，第 ${did.AI} 次`).catch(async e => { note(`${name} 那句沒送出去 ${JSON.stringify(await Promise.all(Object.values(tabs).map(face)))}`); throw e; }); days += cut ? -1 : 1; did.少一天 += +cut; note(`${name} 請 AI ${cut ? '拿掉' : '加'}一天`); if (rnd() < .5) await idle(x); }
        else if (roll < .84) { const d = await leave(x, rnd); if (d) { did.出發日++; note(`${name} 改成 ${d} 出發`); } }
        else if (roll < .93) { await x.reload(); await expect(x.getByRole('tab', { name: '行程' })).toBeVisible(); note(name + ' 重新整理'); }
        else { await sleep(other); note((name === '甲' ? '乙' : '甲') + ' 睡著'); }
      }
      calm = true; note('網路好了'); for (const x of Object.values(tabs)) { await rise(x); await idle(x); } const good = [...want.map(x => [...x].sort().join(',')), ...Array(days - 2).fill('')].join(' / ') + ` 共 ${days} 天`; let last: unknown;
      const see = async () => { const { trips, ...x } = await p.evaluate(async id => { const f = (t: any) => t.days.map((d: any) => d.slots.map((s: any) => s.name).filter((n: string) => /站\d/.test(n)).sort().join(',')).join(' / ') + ` 共 ${t.days.length} 天`, r = JSON.parse(localStorage['tpw:trip:' + id]), c = await (await fetch('./api/trips/' + id)).json(), all = await (await fetch('./api/trips/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"known":{}}' })).json(); return { 這台: f(r.trip), 雲端: c.trip ? f(c.trip) : c.error, trips: [r.trip, c.trip], 還沒送: r.pending?.length ?? 0, 雲端幾份: all.list.length }; }, id); return { ...x, 日子: agree(trips) }; };
      try { await expect(async () => { last = await see(); expect(last).toEqual({ 這台: good, 雲端: good, 日子: true, 還沒送: 0, 雲端幾份: 1 }); }).toPass({ timeout: 40_000, intervals: [1000] }); } catch (e) { note(`要 ${good}\n有 ${JSON.stringify(last)}`); throw e; }
      for (const x of Object.values(tabs)) { await x.bringToFront(); await tab(x, '行程'); await expect(x.locator('.day')).toHaveCount(days); for (const [list, n] of [[want.flatMap(x => [...x]), 1], [[...gone], 0]] as const) for (const t of list) await expect(x.locator('.stop__name', { hasText: new RegExp(`^\\s*${t}\\s*$`) })).toHaveCount(n); } expect(errors).toEqual([]);
    } catch (e) { console.log(`種子 ${SEED + k} 第 ${round} 輪壞了\n${errors.join('\n')}\n${log.join('\n')}`); throw e; } await c.close();
  }
  console.log(`種子 ${SEED + k} 沒問題：改了 ${did.改} 次，改出發日 ${did.出發日} 次，請 AI 改了 ${did.AI} 次天數（${did.少一天} 次是拿掉），其中 ${did.傳的時候} 次動手的時候還在傳`);
});

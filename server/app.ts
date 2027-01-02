import { serveStatic } from '@hono/node-server/serve-static';
import type { LanguageModel } from 'ai';
import { Hono, type Context } from 'hono';
import { basicAuth } from 'hono/basic-auth';
import { bodyLimit } from 'hono/body-limit';
import type { HTTPException } from 'hono/http-exception';
import { compress } from 'hono/compress';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { textOf, type Msg } from '../shared/chat.ts';
import { fit, word } from '../shared/fit.ts';
import { aboutMoney, readScene } from '../shared/money-talk.ts';
import { bare } from '../shared/brief.ts';
import { bald, readOops } from '../shared/oops.ts';
import { readAsks } from '../shared/proof.ts';
import { readCells } from '../shared/sky.ts';
import { asTrip, DAY, isObj, todayISO, Turn, validISO, type Day, type Trip } from '../shared/trip.ts';
import { down, runAgent } from './agent.ts';
import { makeAuth, type User } from './auth.ts';
import { canSearch, config, hosted, isHome } from './config.ts';
import { openDB, sick, type DB } from './db.ts';
import { ALL, dry, makeGate, makeLimit, netOf, OVER, refund, spend, take, tally } from './gate.ts';
import { privacyPage, termsPage } from './legal.ts';
import { canMail, nobody, sendLogin, whyNot } from './mail.ts';
import { counted, getModel, listModels, pickModel } from './model.ts';
import { BUSY, CSP, etag, GONE, homePage, hrefOf, makeShelf, NONE, tripPage } from './page.ts';
import { locate, type Spot } from './places.ts';
import { rateOf } from './rates.ts';
import { timed } from './route.ts';
import { makeRuns, type Run } from './runs.ts';
import { forWhom } from './shops.ts';
import { joined, sightAt, tourOn } from './tour.ts';
import { makeTrips } from './trips.ts';
import { checker, officials } from './verify.ts';
import { forecast, fresh, resting } from './weather.ts';

/** 使用者在瀏覽器上看到的網址。經過 Tailscale、Cloudflare 時要看它們轉達的，不是自己聽的那個埠 */
const seenAt = (c: Context) => `${c.req.header('x-forwarded-proto')?.split(',')[0] ?? new URL(c.req.url).protocol.slice(0, -1)}://${c.req.header('x-forwarded-host') ?? c.req.header('host') ?? new URL(c.req.url).host}`;
const originOf = (c: Context) => config.publicUrl ?? seenAt(c);
/** 登入信裡的連結要開在哪。沒設 PUBLIC_URL 時，網址是連進來的人說的，亂填的話連結會把人帶去別的網站，所以只信家裡的 */
const linkable = (c: Context) => config.publicUrl ?? (isHome(new URL(seenAt(c)).hostname) ? seenAt(c) : '');
const OPEN = /^\/api\/auth\/(mail-in|sign-in\/social|callback\/\w+|sign-out|error)$/;
/** 誰連進來的，算次數用。轉達的位址只信同一台上的反向代理（TRUST_PROXY 開了，內網來的也信），而且只看它自己加的最後一個，前面的都可能是假的 */
const ipOf = (c: Context) => { const peer: string = c.env?.incoming?.socket?.remoteAddress ?? '::1', near = /^(::1$|(::ffff:)?127\.)/.test(peer) || (config.trustProxy && isHome(peer.replace(/^::ffff:/, ''))); return netOf((near && c.req.header('x-forwarded-for')?.split(',').at(-1)!.trim()) || peer); };

/** app 自己的頁面：程式只跑自己的，不能被別的網站框進去。圖磚、大頭貼、照片從各處來，所以圖片放寬 */
const OWN = ["default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", `img-src 'self' https: data: blob:${config.tiles ? ' ' + new URL(config.tiles.url.replace(/\{\w+\}/g, 'x')).origin : ''}`, "font-src 'self' data:", "connect-src 'self'", "manifest-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
/** 一句話最多幾個字、行程最多多大。沒有上限的話，塞一份超長的進來，一次就能燒掉好幾百次的錢。貼一整份排好的行程、排滿四十天都還夠 */
const LONG = 20_000, BIG = 250_000;
/** 公用的天氣站一天只給一萬次，留一半給 AI 排行程的時候用。付費的、自己架的不用管 */
const SKY = 5000, /** 一個人一天最多幾格：幾趟一起排、一天看好幾次都夠。沒登入的只看得出位址，可能是好幾個人 */ MY_SKY = [400, 1000], shared = !config.weather?.url && !config.weather?.key;
/** 分享頁會用到的檔案。公開的網址只開 /t，所以也要從這裡拿得到 */
const FILES = new Set(['sw.js', 'cover.png', 'icon-192.png', 'apple-touch-icon.png']);

export async function createApp({ resolve = getModel, db = openDB(config.dataDir), dir = config.dataDir }: { resolve?: (id: string) => LanguageModel; db?: DB; dir?: string } = {}) {
  const app = new Hono(), on = config.login !== 'off';
  let trips: ReturnType<typeof makeTrips> | undefined;
  const auth = on ? await makeAuth(db, dir, t => !!trips?.link(t, 'edit')) : null; trips = on ? makeTrips(db) : undefined;
  /** 是誰送來的。畫面會說它以為自己是誰（x-me）：旁邊的分頁換人登入了、它還不知道的話，不能拿新的這個人的身分去改、去刪 */
  const who = async (c: Context): Promise<User | null> => { const u = (await auth?.who(c.req.raw.headers))?.user ?? null, as = c.req.header('x-me') ?? c.req.query('me'); return u && as && as !== u.id ? null : u; };
  const enter = makeGate(config.concurrency), runs = makeRuns(), often = makeLimit(), shelf = makeShelf(); let closing = false, told = '';
  // 一層包一層幾千層的，拆得開、存不了。是他送的東西怪，不是主機壞了，不用記
  app.onError((e, c) => { if (e instanceof RangeError && /call stack/i.test(e.message)) return c.json({ error: '格式不對' }, 400); if (c.req.raw.signal?.aborted) return c.body(null, 400); /* 他送到一半斷線了 */ if ('getResponse' in e) return (e as HTTPException).getResponse(); console.error(e); return c.json({ error: '伺服器出錯了，等一下再試' }, 500); });
  // 沒有加 HSTS：它管的是整個主機名，同一台上別的埠還在用 http 的服務會打不開。要加就加在反向代理
  app.use('*', async (c, next) => {
    await next(); const h = c.res.headers, add = (k: string, v: string) => { if (!h.has(k)) c.header(k, v); };
    add('x-content-type-options', 'nosniff'); add('referrer-policy', 'strict-origin-when-cross-origin'); // 圖磚的網站要看得到是哪個網站來拿的，不能整個藏起來
    if (h.get('content-type')?.startsWith('text/html')) add('content-security-policy', OWN); if (c.req.path.startsWith('/api/')) add('cache-control', 'no-store');
  });
  // 公開出去的網址只給看分享頁。反向代理那邊本來就只開 /t，這裡再擋一次，設錯了也不會整個 app 都露出去
  const pub = config.shareUrl && config.shareUrl !== config.publicUrl ? new URL(config.shareUrl).host : '';
  app.use('*', async (c, next) => { if (!c.req.path.startsWith('/t/') && (c.req.header('tailscale-funnel-request') || (pub && new URL(seenAt(c)).host === pub))) return c.html(GONE, 404); await next(); });
  // 給監控的服務定時來看。資料庫讀不到、硬碟快滿了，行程都會存不進去，不能還說沒事
  const well = (c: Context, more = '') => { const bad = sick(db, dir); if (bad) console.error('[healthz]', bad); return c.text(bad ? 'bad' : more ? 'bad: ' + more : 'ok', bad || more ? 503 : 200); };
  app.get('/healthz', c => well(c));
  // 這個多看客人一定要用到的：登入信連續三封寄不出去、AI 連續三次沒寫出半個字、今天整個網站的額度用完了。分兩個，因為重開主機救不了它們，照 /healthz 決定要不要重開的地方不能跟著紅
  const miss = { mail: 0, ai: 0 }, beat = (k: keyof typeof miss, ok: boolean) => { miss[k] = ok ? 0 : miss[k] + 1; };
  app.get('/healthz/all', c => well(c, miss.mail > 2 ? 'mail' : miss.ai > 2 ? 'ai' : dry(db, config.dailyTotal, config.dailyTokens) ? 'quota' : ''));

  // —— 分享出去的頁面：放在密碼前面，有連結就能看 ——
  if (trips) {
    app.use('/t/*', compress());
    app.on(['GET', 'HEAD'], '/t/:token', c => {
      const token = c.req.param('token'); if (FILES.has(token)) return serveStatic({ path: './dist/' + token })(c, async () => {}) as Promise<Response>;
      const r = trips!.link(token, 'view'); if (!r) return c.html(GONE, 404);
      const tag = etag(r.rev), at = config.shareUrl ?? originOf(c);
      const h = { etag: tag, 'cache-control': 'no-cache', 'content-security-policy': CSP, 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' };
      if (c.req.method === 'HEAD' || c.req.header('if-none-match')?.replace('W/', '') === tag) return c.body(null, c.req.method === 'HEAD' ? 200 : 304, h);
      trips!.seen(token);
      // 從公開網址進來的人連不到 app 本身，就不要給他按了沒反應的按鈕。後面那一段見 web/platform.ts 的 OUTSIDE
      const copy = new URL(seenAt(c)).host === pub ? undefined : `/?copy=${token}&openExternalBrowser=1`, key = [token, tag, at, copy].join(' '), had = shelf.get(key); if (had !== undefined) return c.html(had, 200, h);
      // 只算要重做的，越大份的算越多次。同一份再多人看都不算。做的人頭上也算一份：不然拿自己的大行程一直改、換著位址來開，整台主機都在幫他排版
      const n = Math.ceil(r.data.length / 20_000); if (often('page:' + ipOf(c), 40, 60, n) || often('page:' + r.owner, 150, 60, n)) return c.html(BUSY, 429);
      return c.html(shelf.put(key, tripPage(JSON.parse(r.data) as Trip, { rev: r.rev, url: `${at}/t/${token}`, cover: `${at}/t/cover.png`, copy, reach: config.reach })), 200, h);
    });
  }
  if (config.basicAuth) { const i = config.basicAuth.indexOf(':'); app.use('*', basicAuth({ username: config.basicAuth.slice(0, i), password: config.basicAuth.slice(i + 1) })); }

  // 別的網站不能借你的登入狀態改東西
  app.use('/api/*', async (c, next) => {
    const from = c.req.header('origin'); if (!['GET', 'HEAD'].includes(c.req.method) && from && from !== originOf(c) && from !== seenAt(c)) return c.json({ error: '不接受別的網站送來的要求' }, 403);
    await next();
  });
  app.get('/api/config', async c => c.json({ models: await listModels(), model: await pickModel(), search: canSearch, mode: config.mode, login: on ? { required: config.login === 'required', mail: canMail, google: !!config.google, line: !!config.line, link: !!linkable(c), url: config.publicUrl ?? null, share: config.shareUrl ?? null } : null, hosted, ...(hrefOf(config.reach) && { reach: hrefOf(config.reach) }), ...(config.tiles && { tiles: config.tiles }), ...(config.nominatim && { hours: true }), ...(config.weather && { sky: true }), ...(config.tour && { gov: true }) }));
  // 客人的畫面出錯了（web/oops.ts）。沒登入也會出錯，所以誰都能送；一天記三百行就夠了，不讓人拿來塞滿紀錄
  app.post('/api/oops', bodyLimit({ maxSize: 4096 }), async c => {
    const x = readOops(await c.req.json().catch(() => null)); if (!x || often('oops:' + ipOf(c), 10, 3600) || often('oops', 300, 86400)) return c.body(null, 204);
    console.error(`[page] ${x.code} ${x.what}　${x.at.join(' < ') || '看不出是哪一行'}　${bald(c.req.header('user-agent') ?? '')}`); return c.json({ ok: true });
  });
  app.get('/privacy', c => c.html(privacyPage())); app.get('/terms', c => c.html(termsPage()));

  if (auth && trips) {
    // 登入的細節 Better Auth 有一整套，這裡只開用得到的
    app.on(['GET', 'POST'], '/api/auth/*', async c => { const u = new URL(c.req.url); if (!OPEN.test(u.pathname)) return c.json({ error: '沒有這個功能' }, 404);
      if (u.pathname.endsWith('/sign-out') && !/session_token=[^;]/.test(c.req.header('cookie') ?? '')) return c.json({ success: true }); // 本來就沒登入，不用回「把 cookie 清掉」：這個回應晚到的話，清到的是剛登入的那一個
      const r = new Request(seenAt(c) + u.pathname + u.search, c.req.raw); r.headers.set('x-forwarded-for', ipOf(c)); const got = await auth.handler(r); if (got.ok && u.pathname.endsWith('/mail-in')) often.undo('ip:' + ipOf(c)); return got; });
    app.get('/api/me', async c => { const w = await auth.who(c.req.raw.headers); return c.json(w ?? { user: null }); });
    app.post('/api/me', bodyLimit({ maxSize: 4096 }), async c => {
      const me = await who(c), name = word(((await c.req.json().catch(() => null)) as { name?: unknown } | null)?.name).trim().slice(0, 40); if (!me) return c.json({ error: '先登入' }, 401); if (!name) return c.json({ error: '名字不能空白' }, 400); if (often('name:' + me.id, 20, 60)) return c.json({ error: '改太快了，等一分鐘再改' }, 429);
      await auth.rename(me.id, name); trips!.renamed(me.id, name); return c.json({ ok: true });
    });
    app.post('/api/me/out', async c => { const me = await who(c); if (!me) return c.json({ error: '先登入' }, 401); auth.leave(me.id); return c.json({ ok: true }); });
    app.delete('/api/me', async c => { const me = await who(c); if (!me) return c.json({ error: '先登入' }, 401); runs.wipe(me.id); trips!.erase(me.id); auth.erase(me); return c.json({ ok: true }); });
    // 帶走自己的資料。這個檔在畫面上按「匯入行程檔」就放得回去，見 web/money.ts 的 restore
    app.get('/api/me/data', async c => {
      const me = await who(c), at = new Date().toISOString(); if (!me) return c.json({ error: '先登入' }, 401); if (often('data:' + me.id, 10, 3600)) return c.json({ error: '下載太多次了，一小時後再來' }, 429);
      const head = JSON.stringify({ app: 'TripCraft', at, me: { id: me.id, name: me.name, email: me.email, since: auth.since(me.id) } }), all = trips!.takeout(me.id), enc = new TextEncoder(); let n = 0;
      const file = new ReadableStream<Uint8Array>({ start(f) { f.enqueue(enc.encode(head.slice(0, -1) + ',"trips":[')); }, pull(f) { const x = all.next(); f.enqueue(enc.encode(x.done ? '\n]}\n' : (n++ ? ',\n' : '\n') + JSON.stringify(x.value))); if (x.done) f.close(); } });
      return c.body(file, 200, { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="tripcraft-${at.slice(0, 10)}.json"` });
    });
    // 寄登入信。能不能開帳號在寄之前就看好，免得信都收到了才說不行
    app.post('/api/login', bodyLimit({ maxSize: 4096 }), async c => {
      const b = ((await c.req.json().catch(() => null)) ?? {}) as { email?: unknown; code?: unknown; join?: unknown }, email = word(b.email).trim().toLowerCase(), code = word(b.code).trim(), join = word(b.join);
      if (!/^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/.test(email) || email.length > 200 || email.endsWith('.invalid')) return c.json({ error: '信箱格式不對' }, 400);
      if (!canMail) return c.json({ error: '這裡還不能寄信。請管理員給你登入連結' }, 503);
      // 手機網路、辦公室、活動現場，很多人共用一個位址。真的登入了就還回去（下面的 mail-in），累積下來的是一直要信、又沒登入的
      if (often('ip:' + ipOf(c), 40, 3600)) return c.json({ error: '從你這個網路要登入信的人太多了，晚一點再來，或換一個網路' }, 429);
      if (auth.out(email)) return c.json({ code: 'BLOCKED', error: `這個帳號停用了。${config.reach && `有問題就聯絡 ${config.reach}`}` }, 403);
      const guest = !!join && !!trips!.link(join, 'edit'), had = await auth.known(email); if (config.signupCode && code !== config.signupCode && !guest && !had) return c.json({ code: 'NEED_CODE', error: code ? '註冊碼不對' : '第一次登入要填註冊碼' }, 403);
      // 剛寄過就不用再寄，信箱裡那封還能用。換一台裝置登入多半是這樣
      const wait = often('to:' + email, 1, 30); if (wait) return c.json({ wait });
      // 同一個地方來要的另外算：不認識的人拿他的信箱一直要，用掉的是自己的份，他本人還登得進來
      const day = ['day:' + email, `day:${email} ${ipOf(c)}`]; if (often(day[1], 10, 86400) || often(day[0], 50, 86400)) { often.undo('to:' + email); return c.json({ error: '今天寄太多次了，明天再來' }, 429); } // 這次沒寄，不能讓他本人接著來要的時候以為剛寄過
      // 拿一堆假信箱來灌，寄信的額度用光，老客人也收不到登入信。所以新的人另外算，不佔到他們的
      if (!had && config.dailySignups && often('new', config.dailySignups, 86400)) { often.undo('to:' + email); return c.json({ error: '今天新加入的人太多了，明天再來' }, 429); }
      const t = auth.tickets.give(email), at = linkable(c);
      // 不說的話，管理的人只會覺得信壞了
      if (!at) console.warn(`[mail] 這封登入信只有數字，沒有連結：不能確定 ${new URL(seenAt(c)).host} 是不是你的網址。在 .env 填 PUBLIC_URL=https://你的網址，再重新啟動`);
      try { await sendLogin(email, t.code, at && `${at}/${guest ? `?join=${join}` : ''}#in=${t.token}`); beat('mail', true); } catch (e) { ['to:' + email, ...day].forEach(often.undo); if (!had) often.undo('new'); if (nobody(e)) { console.warn('[mail] 對方說沒有這個信箱：' + whyNot(e)); return c.json({ error: '這個信箱收不到信，看一下有沒有打錯' }, 400); } beat('mail', false); console.error('[mail]', whyNot(e)); return c.json({ error: '信寄不出去，等一下再試' }, 502); }
      return c.json({ wait: 30 });
    });
    // 登入連結是誰的，畫面問過再登入。不問的話，有人把「他自己的」登入連結傳給你，按下去就變成他的帳號，之後排的行程都存到他那邊
    app.post('/api/whose', bodyLimit({ maxSize: 1024 }), async c => {
      if (often('whose:' + ipOf(c), 60, 60)) return c.json({ error: '試太多次了，等一分鐘再來' }, 429);
      const email = auth.tickets.whose(word(((await c.req.json().catch(() => null)) as { token?: unknown } | null)?.token)); return email ? c.json({ email }) : c.json({ code: 'LINK_OLD', error: '登入連結過期了，再寄一次' }, 400);
    });
    // 還沒登入的人拿著邀請連結來，先讓他知道是誰邀的、哪一份
    app.get('/api/join/:token', c => { const r = trips!.invite(c.req.param('token')); return r ? c.json(r) : c.json({ error: '這個邀請連結不能用了，跟他要一個新的' }, 404); });
    app.post('/api/join/:token', async c => { const me = await who(c); if (!me) return c.json({ error: '先登入' }, 401); const id = trips!.join(c.req.param('token'), me); return id ? c.json({ id }) : c.json({ error: '這個邀請連結不能用了，跟他要一個新的' }, 404); });
    app.get('/api/copy/:token', c => { if (often('copy:' + ipOf(c), 30, 60)) return c.json({ error: '複製太多次了，等一分鐘再來' }, 429); const r = trips!.link(c.req.param('token'), 'view'); return r ? c.json({ trip: bare(JSON.parse(r.data)) }) : c.json({ error: '這個連結不能用了' }, 404); });
    app.route('/api/trips', trips.routes(who, often));
  }

  /** 要登入才能用的時候，沒登入的擋在外面 */
  const allowed = async (c: Context) => { const me = await who(c); return config.login === 'required' && !me ? null : { me }; };
  const login = (c: Context) => c.json({ error: '先登入才能用' }, 401);
  /** 次數算在誰頭上 */
  const tag = (me: User | null, c: Context) => me?.id ?? 'ip:' + ipOf(c);
  /** 查詢服務大家排同一條隊，一個人狂按，別人的行程就卡住 */
  const refuse = async (c: Context) => { const ok = await allowed(c); return !ok ? login(c) : often('look:' + tag(ok.me, c), 30, 60) ? c.json({ error: '查太快了，等一分鐘再來' }, 429) : null; };
  app.get('/api/places', async c => {
    const no = await refuse(c); if (no) return no; const q = (c.req.query('q') ?? '').trim().slice(0, 80), on = c.req.query('on'); if (!q) return c.json([]);
    let down = false; const list = joined(await locate(q, c.req.raw.signal, undefined, true).catch((): Spot[] => { down = true; return []; }), sightAt(q), validISO(on) ? on : undefined); return down && !list.length ? c.json({ error: '地點查詢現在沒有回應，等一下再試' }, 502) : c.json(list);
  });
  app.get('/api/rate/:cur', async c => { const no = await refuse(c); if (no) return no; const cur = c.req.param('cur'); if (!/^[A-Z]{3}$/.test(cur)) return c.json({ error: '格式不對' }, 400); return c.json((await rateOf(cur)) ?? {}); });
  // 手動改過順序之後，把步行、開車時間換成真的
  app.post('/api/route', bodyLimit({ maxSize: 65_536 }), async c => {
    const no = await refuse(c); if (no) return no; const day = fit(((await c.req.json().catch(() => null)) as any)?.day, DAY) as Day | undefined; if (!Array.isArray(day?.slots) || day.slots.length > 25) return c.json({ error: '格式不對' }, 400);
    return c.json({ day: (await timed(day, c.req.raw.signal, true))?.day ?? null });
  });
  // 以前排的、自己加的那幾處，幾點開去地圖上查一次。次數照幾處算，不是照送幾次；排在正在寫的行程後面
  app.post('/api/proof', bodyLimit({ maxSize: 8192 }), async c => {
    const ok = await allowed(c); if (!ok) return login(c); const b = (await c.req.json().catch(() => null)) as { city?: unknown; list?: unknown } | null, list = readAsks(b?.list); if (!list) return c.json({ error: '格式不對' }, 400);
    if (often('proof:' + tag(ok.me, c), 120, 600, list.length)) return c.json({ error: '查太多了，等十分鐘再查' }, 429);
    const atlas = checker(new Turn({ destination: word(b!.city).slice(0, 60), days: [] })); try { return c.json({ proof: await forWhom(tag(ok.me, c), () => atlas.lookup(list.map(({ lat, lng, ...x }) => ({ ...x, ...(lat !== undefined && { at: { lat, lng: lng! } }) })), c.req.raw.signal)) }); } finally { atlas.close(); }
  });
  // 打開行程、換了哪幾站，就看觀光署有沒有寫著暫停開放。只看主機上那一份，不連外；也不寫進行程：再查就有的東西，不值得跟別人的修改搶
  app.post('/api/tour', bodyLimit({ maxSize: 65_536 }), async c => {
    const ok = await allowed(c); if (!ok) return login(c); const t = asTrip(await c.req.json().catch(() => null)); if (!t) return c.json({ error: '格式不對' }, 400);
    const n = t.days.reduce((n, d) => n + d.slots.length, 0); if (often('tour:' + tag(ok.me, c), 600, 600, 1 + (n >> 4))) return c.json({ error: '查太多了，晚點再查' }, 429); return c.json(tourOn() ? { proof: officials(t) } : {});
  });
  // 出發前十六天，打開行程就拿新的預報。送來的是哪幾格（五公里一格），去同一帶的人共用一份；次數只算真的要打出去的。拿不到的就不寫，他手上那份還留著
  app.post('/api/sky', bodyLimit({ maxSize: 1024 }), async c => {
    const ok = await allowed(c); if (!ok) return login(c); if (!config.weather) return c.json({ sky: {} }); const list = readCells(((await c.req.json().catch(() => null)) as { at?: unknown } | null)?.at); if (!list) return c.json({ error: '格式不對' }, 400);
    // 那邊剛才沒回應的，不會打出去，也就不算次數
    const miss = resting() ? 0 : list.filter(x => !fresh(x)).length, by = tag(ok.me, c); if (miss && (often('sky:' + by, 120, 600, miss) || (shared && often('sky-day:' + by, MY_SKY[ok.me ? 0 : 1], 86400, miss)))) return c.json({ error: '查太多了，晚點再查' }, 429);
    const full = shared && miss > 0 && often('sky', SKY, 86400, miss) > 0, got = await Promise.all(list.filter(x => !full || fresh(x)).map(x => forecast(x).then(s => [[x, s]], () => []))); return c.json({ now: Date.now(), sky: Object.fromEntries(got.flat()) });
  });

  app.post('/api/chat', bodyLimit({ maxSize: 1024 * 1024, onError: c => c.json({ error: '太長了，AI 讀不完。分幾次送。' }, 413) }), async c => {
    // 只收 JSON：瀏覽器跨站送 JSON 會先被擋，別的網站就不能偷用你的模型
    if (!c.req.header('content-type')?.startsWith('application/json')) return c.json({ error: '只收 application/json' }, 415);
    const ok = await allowed(c); if (!ok) return login(c); const by = tag(ok.me, c), sent = await take(c.req, n => often('ask:' + by, 60, 60, n)); if (sent === OVER) return c.json({ error: '送太快了，等一分鐘再送。' }, 429);
    const b = sent as { messages?: Msg[]; trip?: Trip; model?: string; id?: string; run?: string; money?: unknown } | null;
    if (!b || !Array.isArray(b.messages) || !b.messages.length || !b.messages.every(m => Array.isArray(m?.parts) && m.parts.every(p => typeof p?.type === 'string' && (p.type !== 'text' || typeof p.text === 'string')))) return c.json({ error: '格式不對' }, 400);
    // 手機沒收到回應會再送一次，同一個代號就接著收，不要寫兩份
    const mine = ok.me?.id ?? '', named = /^[\w-]{16,64}$/.test(b.run ?? ''), had = named && runs.get(b.run!, mine); if (had) return runs.listen(had);
    if (closing) return c.json({ error: '正在更新，等一分鐘再送。' }, 503);
    const messages = b.messages, said = textOf(messages.at(-1)!), trip = isObj(b.trip) && Array.isArray(b.trip.days) ? b.trip : null, money = readScene(b.money);
    if (said.length > LONG) return c.json({ error: `這段有 ${said.length} 個字，一次最多 ${LONG} 個，分幾次貼。` }, 413);
    if (trip && JSON.stringify(trip).length > BIG) return c.json({ error: '這份行程太大，AI 讀不完。拆成兩份再試。' }, 413);
    const id = await pickModel(b.model);
    if (!id) { beat('ai', false); console.error(`[chat] 連不到 ${config.baseURL}，也沒有設定 LLM_MODEL`); return c.json({ error: down() }, 503); }
    // 一個人別把隊伍排滿。沒登入的只看得出 IP，一家人可能是同一個，放寬一點
    if (runs.busy(by) >= (ok.me ? 3 : 8)) return c.json({ error: '還有好幾份沒寫完，等寫好一份再送。' }, 429);
    if (enter.full()) return c.json({ error: '現在排隊的人太多，過幾分鐘再送。' }, 503);
    const day = todayISO(); if (dry(db, config.dailyTotal, config.dailyTokens, day)) { if (told !== day) console.warn(`[chat] 今天整個網站的額度用完了（DAILY_TOTAL、DAILY_TOKENS），明天才會再開`); told = day; return c.json({ error: '今天整個網站的額度用完了，明天再來。' }, 429); }
    if (!spend(db, by, config.dailyLimit, day)) return c.json({ error: `今天的 ${config.dailyLimit} 次用完了，明天再來。` }, 429); spend(db, ALL, 0, day);
    // 一起編輯的人要看得到「誰正在請 AI 改」，免得同時改同一天
    const room = !(money && aboutMoney(said)) && ok.me && typeof b.id === 'string' && trips?.role(trips.get(b.id), ok.me.id) ? b.id : '', busy = (x: boolean) => { if (room) trips!.tell(room, 'busy', { id: ok.me!.id, name: ok.me!.name, on: x }); };
    // 沒寫出東西就不算一次：AI 連不上、還在排隊就按了停止。已經輪到了才按的要算，不然一直送一直停也是在花錢
    let began = false; const over = (r: Run, cut: boolean) => { if (r.gave) beat('ai', true); else if (began && !cut && !r.stop.signal.aborted) beat('ai', false); if (cut || (!r.gave && !(began && r.stop.signal.aborted))) refund(db, by, day); };
    const run = runs.start(named && !runs.has(b.run!) ? b.run! : randomBytes(18).toString('base64url'), mine, signal => forWhom(by, () => runAgent({ model: counted(resolve(id), (read, wrote) => tally(db, by, day, read, wrote)), messages, trip, money, signal, enter: async tell => { const leave = await enter(n => tell(`前面還有 ${n} 份，輪到你會自動開始`), signal); began = true; busy(true); return () => { leave(); busy(false); }; } })), by, over);
    if (!named) c.req.raw.signal.addEventListener('abort', () => run.stop.abort()); // 沒給代號的接不回來，人走了就別寫了
    return runs.listen(run);
  });
  // 斷線回來接著收、問寫好了沒、按停止。連線斷了不會停，只有按停止才會
  const theirs = async (c: Context) => runs.get(c.req.param('run') ?? '', (await who(c))?.id ?? ''), lost = (c: Context) => c.json({ error: '主機重開過，剛才那句沒寫完。' }, 404);
  app.get('/api/chat/:run', async c => { const r = await theirs(c); return r ? runs.listen(r, Math.max(0, Number(c.req.query('from')) || 0)) : lost(c); });
  app.get('/api/chat/:run/state', async c => { const r = await theirs(c); return r ? c.json({ done: r.done }) : lost(c); });
  app.delete('/api/chat/:run', async c => { const r = await theirs(c); r?.stop.abort(); return c.json({ ok: !!r }); });
  const { publicUrl } = config, index = './dist/index.html'; if (publicUrl && existsSync(index)) app.get('/', c => c.html(homePage(readFileSync(index, 'utf8'), publicUrl, trips?.invite(c.req.query('join') ?? '')), 200, { 'cache-control': 'no-cache' }));
  // 檔名有雜湊的可以一直快取；首頁和 sw.js 不行，不然更新後會去抓已經不存在的檔案
  app.use('*', serveStatic({ root: './dist', precompressed: true, onFound: (path, c) => { c.header('cache-control', path.includes('assets') ? 'public, max-age=31536000, immutable' : 'no-cache'); } }));
  app.notFound(c => (c.req.header('accept')?.includes('text/html') ? c.html(NONE, 404) : c.text('404 Not Found', 404)));
  return Object.assign(app, { /** 要關機了：不收新的，等正在寫的寫完，最多等這麼久（毫秒）。回來的是被切斷的有幾份，那幾份不算次數 */ rest: (most: number) => { closing = true; return runs.rest(most); } });
}

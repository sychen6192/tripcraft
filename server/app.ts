import { serveStatic } from '@hono/node-server/serve-static';
import { createUIMessageStreamResponse, type LanguageModel } from 'ai';
import { Hono, type Context } from 'hono';
import { basicAuth } from 'hono/basic-auth';
import { bodyLimit } from 'hono/body-limit';
import { textOf, type Msg } from '../shared/chat.ts';
import { fit } from '../shared/fit.ts';
import { aboutMoney, readScene } from '../shared/money-talk.ts';
import { DAY, isObj, type Day, type Trip } from '../shared/trip.ts';
import { runAgent } from './agent.ts';
import { makeAuth, type User } from './auth.ts';
import { canSearch, config } from './config.ts';
import { openDB, type DB } from './db.ts';
import { makeGate, spend } from './gate.ts';
import { getModel, listModels, pickModel } from './model.ts';
import { CSP, etag, GONE, tripPage } from './page.ts';
import { searchPlace } from './places.ts';
import { rateOf } from './rates.ts';
import { timed } from './route.ts';
import { makeTrips } from './trips.ts';

/** 使用者在瀏覽器上看到的網址。經過 Tailscale、Cloudflare 時要看它們轉達的，不是自己聽的那個埠 */
const seenAt = (c: Context) => `${c.req.header('x-forwarded-proto')?.split(',')[0] ?? new URL(c.req.url).protocol.slice(0, -1)}://${c.req.header('x-forwarded-host') ?? c.req.header('host') ?? new URL(c.req.url).host}`;
const originOf = (c: Context) => config.publicUrl ?? seenAt(c);
/** 誰連進來的，算次數用。轉達的位址只信同一台上的反向代理，而且只看它自己加的最後一個，前面的都可能是假的 */
const ipOf = (c: Context) => { const peer: string = c.env?.incoming?.socket?.remoteAddress ?? '::1'; return (/^(::1$|(::ffff:)?127\.)/.test(peer) && c.req.header('x-forwarded-for')?.split(',').at(-1)!.trim()) || peer; };

/** 分享頁會用到的檔案。公開的網址只開 /t，所以也要從這裡拿得到 */
const FILES = new Set(['sw.js', 'cover.png', 'icon-192.png', 'apple-touch-icon.png']);

export async function createApp({ resolve = getModel, db = openDB(config.dataDir), dir = config.dataDir }: { resolve?: (id: string) => LanguageModel; db?: DB; dir?: string } = {}) {
  const app = new Hono(), on = config.login !== 'off';
  let trips: ReturnType<typeof makeTrips> | undefined;
  const auth = on ? await makeAuth(db, dir, t => !!trips?.link(t, 'edit')) : null; trips = on ? makeTrips(db) : undefined;
  const who = async (c: Context): Promise<User | null> => (await auth?.who(c.req.raw.headers))?.user ?? null;
  const enter = makeGate(config.concurrency);
  // 公開出去的網址只給看分享頁。反向代理那邊本來就只開 /t，這裡再擋一次，設錯了也不會整個 app 都露出去
  const pub = config.shareUrl && config.shareUrl !== config.publicUrl ? new URL(config.shareUrl).host : '';
  app.use('*', async (c, next) => { if (!c.req.path.startsWith('/t/') && (c.req.header('tailscale-funnel-request') || (pub && new URL(seenAt(c)).host === pub))) return c.html(GONE, 404); await next(); });
  app.get('/healthz', c => c.text('ok'));

  // —— 分享出去的頁面：放在密碼前面，有連結就能看 ——
  if (trips) {
    app.on(['GET', 'HEAD'], '/t/:token', c => {
      const token = c.req.param('token'); if (FILES.has(token)) return serveStatic({ path: './dist/' + token })(c, async () => {}) as Promise<Response>;
      const r = trips!.link(token, 'view'); if (!r) return c.html(GONE, 404);
      const tag = etag(r.rev), at = config.shareUrl ?? originOf(c);
      const h = { etag: tag, 'cache-control': 'no-cache', 'content-security-policy': CSP, 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' };
      if (c.req.method === 'HEAD' || c.req.header('if-none-match')?.replace('W/', '') === tag) return c.body(null, c.req.method === 'HEAD' ? 200 : 304, h);
      trips!.seen(token);
      // 從公開網址進來的人連不到 app 本身，就不要給他按了沒反應的按鈕
      return c.html(tripPage(JSON.parse(r.data) as Trip, { rev: r.rev, url: `${at}/t/${token}`, cover: `${at}/t/cover.png`, copy: new URL(seenAt(c)).host === pub ? undefined : `/?copy=${token}` }), 200, h);
    });
  }
  if (config.basicAuth) { const i = config.basicAuth.indexOf(':'); app.use('*', basicAuth({ username: config.basicAuth.slice(0, i), password: config.basicAuth.slice(i + 1) })); }

  // 別的網站不能借你的登入狀態改東西
  app.use('/api/*', async (c, next) => {
    const from = c.req.header('origin'); if (!['GET', 'HEAD'].includes(c.req.method) && from && from !== originOf(c) && from !== seenAt(c)) return c.json({ error: '不接受別的網站送來的要求' }, 403);
    await next();
  });
  app.get('/api/config', async c => c.json({ models: await listModels(), model: await pickModel(), search: canSearch, mode: config.mode, login: on ? { required: config.login === 'required', code: !!config.signupCode, google: !!config.google, line: !!config.line, url: config.publicUrl ?? null, share: config.shareUrl ?? null } : null }));

  if (auth && trips) {
    app.on(['GET', 'POST'], '/api/auth/*', c => { const u = new URL(c.req.url), r = new Request(seenAt(c) + u.pathname + u.search, c.req.raw); r.headers.set('x-forwarded-for', ipOf(c)); return auth.handler(r); });
    app.get('/api/me', async c => { const w = await auth.who(c.req.raw.headers); return c.json(w ? { user: w.user, auto: w.auto, password: await auth.hasPassword(w.user.id) } : { user: null }); });
    app.post('/api/me/password', bodyLimit({ maxSize: 4096 }), async c => {
      const me = await who(c), b = (await c.req.json().catch(() => ({}))) as { next?: string; old?: string }; if (!me) return c.json({ error: '先登入' }, 401);
      const bad = await auth.setPassword(me.id, String(b.next ?? ''), b.old); return bad ? c.json({ error: bad }, 400) : c.json({ ok: true });
    });
    app.post('/api/join/:token', async c => { const me = await who(c); if (!me) return c.json({ error: '先登入' }, 401); const id = trips!.join(c.req.param('token'), me); return id ? c.json({ id }) : c.json({ error: '這個邀請連結不能用了，跟他要一個新的' }, 404); });
    app.get('/api/copy/:token', c => { const r = trips!.link(c.req.param('token'), 'view'); return r ? c.json({ trip: JSON.parse(r.data) }) : c.json({ error: '這個連結不能用了' }, 404); });
    app.route('/api/trips', trips.routes(who));
  }

  /** 要登入才能用的時候，沒登入的擋在外面 */
  const allowed = async (c: Context) => { const me = await who(c); return config.login === 'required' && !me ? null : { me }; };
  const login = (c: Context) => c.json({ error: '先登入才能用' }, 401);
  app.get('/api/places', async c => {
    if (!(await allowed(c))) return login(c); const q = (c.req.query('q') ?? '').trim().slice(0, 80); if (!q) return c.json([]);
    try { return c.json(await searchPlace(q, c.req.raw.signal)); } catch { return c.json({ error: '地點查詢現在沒有回應，等一下再試' }, 502); }
  });
  app.get('/api/rate/:cur', async c => { if (!(await allowed(c))) return login(c); const cur = c.req.param('cur'); if (!/^[A-Z]{3}$/.test(cur)) return c.json({ error: '格式不對' }, 400); return c.json((await rateOf(cur)) ?? {}); });
  // 手動改過順序之後，把步行、開車時間換成真的
  app.post('/api/route', bodyLimit({ maxSize: 65_536 }), async c => {
    if (!(await allowed(c))) return login(c); const day = fit(((await c.req.json().catch(() => null)) as any)?.day, DAY) as Day | undefined; if (!Array.isArray(day?.slots) || day.slots.length > 25) return c.json({ error: '格式不對' }, 400);
    return c.json({ day: (await timed(day, c.req.raw.signal, true))?.day ?? null });
  });

  app.post('/api/chat', bodyLimit({ maxSize: 1024 * 1024 }), async c => {
    // 只收 JSON：瀏覽器跨站送 JSON 會先被擋，別的網站就不能偷用你的模型
    if (!c.req.header('content-type')?.startsWith('application/json')) return c.json({ error: '只收 application/json' }, 415);
    const ok = await allowed(c); if (!ok) return login(c);
    const b = (await c.req.json().catch(() => null)) as { messages?: Msg[]; trip?: Trip; model?: string; id?: string; money?: unknown } | null;
    if (!b || !Array.isArray(b.messages) || !b.messages.length || !b.messages.every(m => Array.isArray(m?.parts))) return c.json({ error: '格式不對' }, 400);
    const id = await pickModel(b.model);
    if (!id) return c.json({ error: `連不到模型端點 ${config.baseURL}，也沒有設定 LLM_MODEL。` }, 503);
    if (!spend(db, ok.me?.id ?? 'ip:' + ipOf(c), config.dailyLimit)) return c.json({ error: `今天的 ${config.dailyLimit} 次用完了，明天再來。` }, 429);
    const trip = isObj(b.trip) && Array.isArray(b.trip.days) ? b.trip : null, money = readScene(b.money);
    // 一起編輯的人要看得到「誰正在請 AI 改」，免得同時改同一天
    const room = !(money && aboutMoney(textOf(b.messages.at(-1)!))) && ok.me && typeof b.id === 'string' && trips?.role(trips.get(b.id), ok.me.id) ? b.id : '', busy = (x: boolean) => { if (room) trips!.tell(room, 'busy', { id: ok.me!.id, name: ok.me!.name, on: x }); };
    return createUIMessageStreamResponse({
      stream: runAgent({ model: resolve(id), messages: b.messages, trip, money, signal: c.req.raw.signal, enter: async tell => { const leave = await enter(n => tell(`前面還有 ${n} 個人在用，輪到你會自動開始`), c.req.raw.signal); busy(true); return () => { leave(); busy(false); }; } }),
      headers: { 'x-accel-buffering': 'no' },
    });
  });
  // 檔名有雜湊的可以一直快取；首頁和 sw.js 不行，不然更新後會去抓已經不存在的檔案
  app.use('*', serveStatic({ root: './dist', onFound: (path, c) => { c.header('cache-control', path.includes('assets') ? 'public, max-age=31536000, immutable' : 'no-cache'); } }));
  return app;
}

import { serveStatic } from '@hono/node-server/serve-static';
import { createUIMessageStreamResponse, type LanguageModel } from 'ai';
import { Hono } from 'hono';
import { basicAuth } from 'hono/basic-auth';
import { bodyLimit } from 'hono/body-limit';
import type { Msg } from '../shared/chat.ts';
import { isObj, type Trip } from '../shared/trip.ts';
import { runAgent } from './agent.ts';
import { canSearch, config } from './config.ts';
import { getModel, listModels, pickModel } from './model.ts';

export function createApp(resolve: (id: string) => LanguageModel = getModel) {
  const app = new Hono();
  app.get('/healthz', c => c.text('ok'));
  if (config.basicAuth) { const i = config.basicAuth.indexOf(':'); app.use('*', basicAuth({ username: config.basicAuth.slice(0, i), password: config.basicAuth.slice(i + 1) })); }
  app.get('/api/config', async c => c.json({ models: await listModels(), model: await pickModel(), search: canSearch, mode: config.mode }));
  app.post('/api/chat', bodyLimit({ maxSize: 1024 * 1024 }), async c => {
    // 只收 JSON：瀏覽器跨站送 JSON 會先被擋，別的網站就不能偷用你的模型
    if (!c.req.header('content-type')?.startsWith('application/json')) return c.json({ error: '只收 application/json' }, 415);
    const b = (await c.req.json().catch(() => null)) as { messages?: Msg[]; trip?: Trip; model?: string } | null;
    if (!b || !Array.isArray(b.messages) || !b.messages.length || !b.messages.every(m => Array.isArray(m?.parts))) return c.json({ error: '格式不對' }, 400);
    const id = await pickModel(b.model);
    if (!id) return c.json({ error: `連不到模型端點 ${config.baseURL}，也沒有設定 LLM_MODEL。` }, 503);
    const trip = isObj(b.trip) && Array.isArray(b.trip.days) ? b.trip : null;
    return createUIMessageStreamResponse({ stream: runAgent({ model: resolve(id), messages: b.messages, trip, signal: c.req.raw.signal }), headers: { 'x-accel-buffering': 'no' } });
  });
  // 檔名有雜湊的可以一直快取；首頁不行，不然更新後會去抓已經不存在的檔案
  app.use('*', serveStatic({ root: './dist', onFound: (path, c) => { c.header('cache-control', path.includes('assets') ? 'public, max-age=31536000, immutable' : 'no-cache'); } }));
  return app;
}

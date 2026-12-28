import { serve } from '@hono/node-server';
import { existsSync } from 'node:fs';
import { createApp } from './app.ts';
import { canSearch, config } from './config.ts';

serve({ fetch: createApp().fetch, port: config.port, hostname: config.host }, i => {
  console.log(`TripCraft 跑在 http://${config.host}:${i.port}`);
  console.log(`  模型端點 ${config.baseURL}（${config.model || '自動挑第一個'}）・模式 ${config.mode}・上網查證 ${canSearch ? '有' : '沒有'}`);
  if (!existsSync('dist/index.html')) console.log('  還沒有前端畫面：先跑 npm run build（開發時用 npm run dev）');
});

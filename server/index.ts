import { serve } from '@hono/node-server';
import { existsSync } from 'node:fs';
import { createApp } from './app.ts';
import { canSearch, config } from './config.ts';
import { backup, openDB } from './db.ts';

const db = openDB(config.dataDir), save = () => { try { backup(db, config.dataDir); } catch (e) { console.error('[backup]', e); } };
save(); setInterval(save, 3600_000).unref();
serve({ fetch: (await createApp({ db })).fetch, port: config.port, hostname: config.host }, i => {
  console.log(`TripCraft 跑在 http://${config.host}:${i.port}`);
  console.log(`  模型端點 ${config.baseURL}（${config.model || '自動挑第一個'}）・模式 ${config.mode}・上網查證 ${canSearch ? '有' : '沒有'}`);
  console.log(`  帳號 ${{ off: '關閉', optional: '選用', required: '要登入才能用' }[config.login]}${config.trustTailscale ? '，Tailscale 自動登入' : ''}・資料放在 ${config.dataDir}`);
  if (!existsSync('dist/index.html')) console.log('  還沒有前端畫面：先跑 npm run build（開發時用 npm run dev）');
});

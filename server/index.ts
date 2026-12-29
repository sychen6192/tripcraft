import { serve } from '@hono/node-server';
import { existsSync } from 'node:fs';
import { createApp } from './app.ts';
import { canSearch, config } from './config.ts';
import { backup, openDB } from './db.ts';
import { fade } from './gate.ts';

const db = openDB(config.dataDir), save = () => { try { fade(db); backup(db, config.dataDir); } catch (e) { console.error('[backup]', e); } };
save(); setInterval(save, 3600_000).unref();
// 關掉時把還在 -wal 裡的寫回主檔。搬家的人只複製 tripcraft.db，也不會少東西
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => { try { db.close(); } catch { /* 已經關了 */ } process.exit(0); });
serve({ fetch: (await createApp({ db })).fetch, port: config.port, hostname: config.host }, i => {
  console.log(`TripCraft 跑在 http://${config.host}:${i.port}`);
  console.log(`  模型端點 ${config.baseURL}（${config.model || '自動挑第一個'}）・模式 ${config.mode}・上網查證 ${canSearch ? '有' : '沒有'}`);
  console.log(`  帳號 ${{ off: '關閉', optional: '選用', required: '要登入才能用' }[config.login]}${config.trustTailscale ? '，Tailscale 自動登入' : ''}・資料放在 ${config.dataDir}`);
  if (config.login !== 'off' && !config.mail && !config.google && !config.line && !config.trustTailscale) console.log('  還不能寄登入信：在 .env 填 MAIL_USER、MAIL_PASS，或用 npm run user -- link 信箱 產生登入連結');
  if (config.login !== 'off' && config.mail && !config.publicUrl) console.log('  還沒設 PUBLIC_URL：從公開網址登入的人，信裡只有數字、沒有連結。在 .env 填 PUBLIC_URL=https://你的網址');
  if (!existsSync('dist/index.html')) console.log('  還沒有前端畫面：先跑 npm run build（開發時用 npm run dev）');
});

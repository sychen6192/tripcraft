import { serve } from '@hono/node-server';
import { existsSync } from 'node:fs';
import { createApp } from './app.ts';
import { canSearch, config } from './config.ts';
import { backup, openDB } from './db.ts';
import { fade } from './gate.ts';
import { openShops, warm } from './shops.ts';
import { openTour } from './tour.ts';

/** 更新、重開的時候，等正在寫的行程寫完，最多等這麼久。systemd、Docker 要比這個晚才強制關掉，見 install.sh 和 compose.yaml */
const WAIT = 120_000;
const db = openDB(config.dataDir), app = await createApp({ db });
const save = async () => { try { fade(db); await backup(db, config.dataDir, { also: config.backupDir }); } catch (e) { console.error('[backup] 今天的備份沒做成，一小時後再試：', e instanceof Error ? e.message : e); } };
if (config.shops) { openShops(config.shops, config.dataDir, config.shopsMB); warm(); } if (config.tour) openTour(config.tour, config.dataDir);
let saving = save(); setInterval(() => { saving = save(); }, 3600_000).unref();
// 關掉時把還在 -wal 裡的寫回主檔。搬家的人只複製 tripcraft.db，也不會少東西
const bye = () => { try { db.close(); } catch { /* 已經關了 */ } process.exit(0); };
/** 備份抄到一半就關，資料庫會關不乾淨，-wal 和半份備份都留在那裡。等它抄完，最多 20 秒 */
const calm = () => Promise.race([saving, new Promise(ok => setTimeout(ok, 20_000))]).then(bye);
process.once('SIGINT', () => { process.once('SIGINT', bye); void calm(); }); process.once('SIGTERM', () => {
  process.once('SIGTERM', bye); console.log('準備關掉，等正在寫的寫完'); void app.rest(WAIT).then(n => { if (n) console.log(`${n} 份沒等到，不算他們的次數`); return calm(); });
});
// 漏接的錯誤記下來就好。整個倒掉的話，大家正在寫的都會斷
process.on('unhandledRejection', e => console.error('[server]', e));
serve({ fetch: app.fetch, port: config.port, hostname: config.host }, i => {
  console.log(`TripCraft 跑在 http://${config.host}:${i.port}`);
  console.log(`  模型端點 ${config.baseURL}（${config.model || '自動挑第一個'}）・模式 ${config.mode}・上網查證 ${canSearch ? '有' : '沒有'}`);
  console.log(`  帳號 ${{ off: '關閉', optional: '選用', required: '要登入才能用' }[config.login]}${config.trustTailscale ? '，Tailscale 自動登入' : ''}・資料放在 ${config.dataDir}`);
  if (config.login !== 'off' && !config.mail && !config.google && !config.line && !config.trustTailscale) console.log('  還不能寄登入信：在 .env 填 MAIL_USER、MAIL_PASS，或用 npm run user -- link 信箱 產生登入連結');
  if (config.login !== 'off' && config.mail && !config.publicUrl) console.log('  還沒設 PUBLIC_URL：從公開網址登入的人，信裡只有數字、沒有連結。在 .env 填 PUBLIC_URL=https://你的網址');
  if (!existsSync('dist/index.html')) console.log('  還沒有前端畫面：先跑 npm run build（開發時用 npm run dev）');
});

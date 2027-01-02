import { chromium, defineConfig, type BrowserContextOptions } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ahead, turn } from './test/today.ts';

// 每一個分頁也是同一天
const launch = chromium.launch.bind(chromium);
chromium.launch = async o => { const b = await launch(o), open = b.newContext.bind(b); return Object.assign(b, { newContext: async (o?: BrowserContextOptions) => { const c = await open(o); await c.addInitScript(turn, ahead); return c; } }); };

// npm run test:e2e：真的開瀏覽器，把兩種部署各走一遍。先 npm run build 和 npm run build:artifact。
// 不想下載 Chromium 就用系統的 Chrome：PW_CHANNEL=chrome npm run test:e2e
export default defineConfig({
  testDir: 'test/e2e', testIgnore: process.env.npm_lifecycle_event === 'test:chaos' ? undefined : '**/chaos.spec.ts', timeout: 60_000, reporter: 'list', fullyParallel: false, workers: 1,
  use: { channel: process.env.PW_CHANNEL, viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, timezoneId: 'Asia/Taipei', // 「現在在哪一站」看的是手機的時間
    contextOptions: { reducedMotion: 'reduce' }, // 面板不用等它滑完；動畫自己有一條測試，在 ui.spec.ts
    // 系統沒設語系時，Chrome 會把中文檔名換成 download
    launchOptions: { env: { ...process.env as Record<string, string>, LC_ALL: 'C.UTF-8' } } },
  webServer: [
    { command: 'node test/e2e/osm.ts', url: 'http://127.0.0.1:8897/search' }, // 先開：主機一開就會去抓店家清單的目錄、觀光署的景點
    { command: 'node scripts/demo.ts', url: 'http://127.0.0.1:8899/healthz', env: { PORT: '8899', BASIC_AUTH: '', DATA_DIR: mkdtempSync(join(tmpdir(), 'tripcraft-')), OSRM_URL: 'http://127.0.0.1:8897/{profile}', NOMINATIM_URL: 'http://127.0.0.1:8897', SHOPS_URL: 'http://127.0.0.1:8894', TOUR_URL: 'http://127.0.0.1:8893', RATES_URL: 'http://127.0.0.1:8897', WEATHER_URL: 'http://127.0.0.1:8897', MAIL_HOST: '127.0.0.1:8895', MAIL_USER: 'trip@example.com', MAIL_PASS: 'x' } },
    { command: 'node test/e2e/static.ts', url: 'http://127.0.0.1:8898/' },
  ],
});

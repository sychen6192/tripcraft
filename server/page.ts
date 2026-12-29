// 分享出去的行程頁：skill 原本的成品，資料每次都讀最新的。不用登入，有連結就能看。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { engine } from '../shared/engine.ts';
import { bigger, dress, ROOT } from '../shared/look.ts';
import type { Trip } from '../shared/trip.ts';

const read = (f: string) => readFileSync(new URL('../skill/' + f, import.meta.url), 'utf8');
const LOOK = readFileSync(new URL('../shared/look.css', import.meta.url), 'utf8');
export const TEMPLATE = dress(read('assets/template.html'), LOOK), SCRIPT = read('assets/map.js') + '\n' + read('assets/page.js'), VERSION = read('VERSION').split(' ')[0];
/** 樣子改了，開著的分享頁也要知道有新的 */
const LOOKS = createHash('sha1').update(TEMPLATE + SCRIPT).digest('hex').slice(0, 8);
export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const etag = (rev: number) => `"${createHash('sha1').update(LOOKS + ':' + rev).digest('hex').slice(0, 16)}"`;

/** 頁面自己會載地圖套件和圖磚，其他一律不准 */
export const CSP = ["default-src 'none'", "script-src 'self' 'unsafe-inline' https://unpkg.com https://cdn.jsdelivr.net", "style-src 'unsafe-inline' https://unpkg.com https://cdn.jsdelivr.net https://fonts.googleapis.com", 'font-src https: data:', "img-src 'self' https: data: blob:", "connect-src 'self' https:", 'worker-src \'self\' blob:', "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');

const BAR = `<style>.tc{position:sticky;bottom:0;z-index:9;display:flex;gap:10px;justify-content:center;padding:0 16px calc(16px + env(safe-area-inset-bottom,0px));margin-top:-20px;pointer-events:none}.tc a,.tc button{pointer-events:auto;display:inline-flex;align-items:center;min-height:48px;padding:0 24px;border:0;border-radius:999px;background:#0071e3;color:#fff;font:inherit;font-weight:600;text-decoration:none;cursor:pointer;box-shadow:0 4px 18px rgb(0 0 0 / .22)}.tc button{background:var(--text);color:var(--bg)}.tc [hidden]{display:none}@media print{.tc{display:none}}</style>`;
// 開著的時候每分鐘看一次有沒有改版；離線時由 sw.js 給上次看到的那份
const WATCH = (tag: string) => `<script>(function(){var bar=document.getElementById('tc-go');function look(){if(document.hidden)return;fetch(location.href,{method:'HEAD',cache:'no-store'}).then(function(r){var t=r.headers.get('etag');if(r.ok&&t&&t.replace('W/','')!==${JSON.stringify(tag)})bar.hidden=false}).catch(function(){})}
setInterval(look,60000);document.addEventListener('visibilitychange',look);document.getElementById('tc-go').onclick=function(){location.reload()};
if('serviceWorker' in navigator)navigator.serviceWorker.register('/t/sw.js').catch(function(){})})()</script>`;

export function tripPage(t: Trip, o: { rev: number; url: string; cover: string; copy?: string }): string {
  // 標題和說明樣板自己有，這裡補上傳到 LINE、FB 時要用的圖和網址
  const head = `<meta name="robots" content="noindex"><meta property="og:url" content="${esc(o.url)}"><meta property="og:image" content="${esc(o.cover)}"><meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/t/icon-192.png"><link rel="apple-touch-icon" href="/t/apple-touch-icon.png">`;
  const foot = `${BAR}<aside class="tc" aria-label="TripCraft"><button type="button" id="tc-go" hidden>有更新，看最新的</button>${o.copy ? `<a href="${esc(o.copy)}">複製一份來改</a>` : ''}</aside>${WATCH(etag(o.rev))}`;
  return engine.buildHTML(TEMPLATE, t, SCRIPT, VERSION).replace(/<link rel="icon"[^>]*>\n?/, '').replace('</head>', () => head + '\n</head>').replace(/<\/body>(?![\s\S]*<\/body>)/, () => foot + '\n</body>');
}
/** 首頁的連結（邀請連結也是）貼到 LINE、FB 時要有圖。圖得是完整的網址，所以寫不死在 index.html，知道網址的人才補得上 */
export const homePage = (html: string, at: string) => html.replace('</title>', () => `</title>\n<meta property="og:image" content="${esc(at)}/home.png"><meta name="twitter:card" content="summary_large_image">`);
/** 只有字的頁面。顏色跟 web/styles.css 同一組，字的大小跟著系統 */
export const plain = (title: string, body: string, css = '') => `<!DOCTYPE html><html lang="zh-Hant-TW"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${ROOT}:root{color-scheme:light dark;--more:calc(clamp(17px,1rem,28px) - 17px)}${bigger(`body{margin:0 auto;padding:0 24px;font:400 17px/1.6 -apple-system,BlinkMacSystemFont,"PingFang TC","Segoe UI","Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif;background:#fff;color:#1d1d1f}h1{margin:0;font-size:28px;line-height:1.3}p{margin:10px 0 0}a{color:#06c}.dim{color:#68686d}@media(prefers-color-scheme:dark){body{background:#000;color:#f5f5f7}a{color:#4aa8ff}.dim{color:#a1a1a6}}${css}`)}</style>${body}</html>`;
export const GONE = plain('這個連結不能用了', '<h1>這個連結不能用了</h1><p class="dim">分享的人可能收回了連結，或刪掉了行程。跟他要一個新的。</p>', 'body{max-width:26em;margin-top:24vh;text-align:center}').replace('<title>', '<meta name="robots" content="noindex"><title>');

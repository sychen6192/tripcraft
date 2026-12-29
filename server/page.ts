// 分享出去的行程頁：skill 原本的成品，資料每次都讀最新的。不用登入，有連結就能看。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { engine } from '../shared/engine.ts';
import type { Trip } from '../shared/trip.ts';

const read = (f: string) => readFileSync(new URL('../skill/' + f, import.meta.url), 'utf8');
const TEMPLATE = read('assets/template.html'), SCRIPT = read('assets/map.js') + '\n' + read('assets/page.js'), VERSION = read('VERSION').split(' ')[0];
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const etag = (rev: number) => `"${createHash('sha1').update(VERSION + ':' + rev).digest('hex').slice(0, 16)}"`;

/** 頁面自己會載地圖套件和圖磚，其他一律不准 */
export const CSP = ["default-src 'none'", "script-src 'self' 'unsafe-inline' https://unpkg.com https://cdn.jsdelivr.net", "style-src 'unsafe-inline' https://unpkg.com https://cdn.jsdelivr.net https://fonts.googleapis.com", 'font-src https: data:', 'img-src https: data: blob:', "connect-src 'self' https:", 'worker-src \'self\' blob:', "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');

const BAR = `<style>.tc{position:sticky;bottom:0;z-index:9;display:flex;gap:8px;justify-content:center;align-items:center;flex-wrap:wrap;padding:10px 16px;background:#1d1c24;color:#fff;font:700 15px/1.4 system-ui,sans-serif}.tc a,.tc button{color:#1d1c24;background:#fff;border:0;border-radius:10px;padding:9px 14px;font:inherit;text-decoration:none;cursor:pointer}.tc[hidden]{display:none}@media print{.tc{display:none}}</style>`;
// 開著的時候每分鐘看一次有沒有改版；離線時由 sw.js 給上次看到的那份
const WATCH = (tag: string) => `<script>(function(){var bar=document.getElementById('tc-new');function look(){if(document.hidden)return;fetch(location.href,{method:'HEAD',cache:'no-store'}).then(function(r){var t=r.headers.get('etag');if(r.ok&&t&&t.replace('W/','')!==${JSON.stringify(tag)})bar.hidden=false}).catch(function(){})}
setInterval(look,60000);document.addEventListener('visibilitychange',look);document.getElementById('tc-go').onclick=function(){location.reload()};
if('serviceWorker' in navigator)navigator.serviceWorker.register('/t/sw.js').catch(function(){})})()</script>`;

export function tripPage(t: Trip, o: { rev: number; url: string; cover: string; copy?: string }): string {
  const when = t.startDate ? t.startDate.replace(/-/g, '/') + ' 出發，' : '', about = `${when}${t.days.length} 天、${t.days.reduce((a, d) => a + d.slots.length, 0)} 個點`, title = esc(t.title || '旅遊行程');
  const head = `<meta name="robots" content="noindex"><meta property="og:type" content="article"><meta property="og:title" content="${title}"><meta property="og:description" content="${esc(about)}"><meta property="og:url" content="${esc(o.url)}"><meta property="og:image" content="${esc(o.cover)}"><meta name="twitter:card" content="summary_large_image">`;
  const foot = `${BAR}${o.copy ? `<div class="tc"><span>用 TripCraft 排的</span><a href="${esc(o.copy)}">複製一份來改</a></div>` : ''}<div class="tc" id="tc-new" hidden><span>行程有更新</span><button type="button" id="tc-go">看最新的</button></div>${WATCH(etag(o.rev))}`;
  return engine.buildHTML(TEMPLATE, t, SCRIPT, VERSION).replace('</head>', () => head + '\n</head>').replace(/<\/body>(?![\s\S]*<\/body>)/, () => foot + '\n</body>');
}
export const GONE = `<!DOCTYPE html><html lang="zh-Hant-TW"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>這個連結不能用了</title><body style="font:16px/1.7 system-ui,sans-serif;max-width:28em;margin:20vh auto;padding:0 20px"><h1 style="font-size:26px">這個連結不能用了</h1><p>分享的人可能收回了連結，或刪掉了行程。跟他要一個新的。</p></body></html>`;

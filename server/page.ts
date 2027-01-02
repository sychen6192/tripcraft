// 分享出去的行程頁：skill 原本的成品，資料每次都讀最新的。不用登入，有連結就能看。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { engine } from '../shared/engine.ts';
import { bigger, dress, FEEL, PAN, ROOT, ROW } from '../shared/look.ts';
import type { Trip } from '../shared/trip.ts';

const read = (f: string) => readFileSync(new URL('../skill/' + f, import.meta.url), 'utf8');
const LOOK = readFileSync(new URL('../shared/look.css', import.meta.url), 'utf8');
export const TEMPLATE = dress(read('assets/template.html'), LOOK), SCRIPT = [read('assets/map.js'), read('assets/page.js'), PAN, ROW, FEEL].join('\n'), VERSION = read('VERSION').split(' ')[0];
/** 樣子改了，開著的分享頁也要知道有新的 */
const LOOKS = createHash('sha1').update(TEMPLATE + SCRIPT).digest('hex').slice(0, 8);
export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const etag = (rev: number) => `"${createHash('sha1').update(LOOKS + ':' + rev).digest('hex').slice(0, 16)}"`;

// 開著的時候每分鐘看一次有沒有改版；離線時由 sw.js 給上次看到的那份。手上是哪一版寫在按鈕上，程式本身每一份都一樣
const WATCH = `(function(){var bar=document.getElementById('tc-go');function look(){if(document.hidden)return;fetch(location.href,{method:'HEAD',cache:'no-store'}).then(function(r){var t=r.headers.get('etag');if(r.ok&&t&&t.replace('W/','')!==bar.dataset.tag)bar.hidden=false}).catch(function(){})}
setInterval(look,60000);document.addEventListener('visibilitychange',look);bar.onclick=function(){location.reload()};
if('serviceWorker' in navigator)navigator.serviceWorker.register('/t/sw.js').catch(function(){})})()`;
/** 頁面會跑哪些程式：自己的那兩段、圖片載不到時的那一句，和固定版本的地圖套件。跟行程內容無關，每一份都一樣，所以先算好指紋；
    行程裡就算混進了程式碼，瀏覽器對不上就不會跑。都從 skill 的原檔找出來，它換版本這裡會跟著換 */
const RUNS = (() => {
  const h = engine.buildHTML(TEMPLATE, { title: 'a', startDate: '2027-01-01', days: [{ slots: [{ name: 'a', photo: 'https://a.b/c.jpg' }] }] }, SCRIPT, VERSION), sum = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
  const own = [...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]), on = new Set([...h.matchAll(/<\w[^<>]*\son[a-z]+="([^"]*)"/g)].map(m => m[1])), cdn = [.../var CDN = \[([^\]]*)\]/.exec(SCRIPT)![1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const lib = (kind: string) => [...new Set([...SCRIPT.matchAll(/'((?:@[\w.-]+\/)?[\w.-]+@\d[\w.-]*\/[\w./-]+)'/g)].map(m => m[1]))].filter(f => f.endsWith('.' + kind)).flatMap(f => cdn.map(at => at + f)).join(' ');
  return { js: `${[...own, WATCH].map(sum).join(' ')} 'unsafe-hashes' ${[...on].map(sum).join(' ')} ${lib('js')}`, css: lib('css') };
})();
/** 頁面自己會載地圖套件和圖磚，其他一律不准 */
export const CSP = ["default-src 'none'", `script-src ${RUNS.js}`, `style-src 'unsafe-inline' ${RUNS.css} https://fonts.googleapis.com`, 'font-src https: data:', "img-src 'self' https: data: blob:", "connect-src 'self' https:", 'worker-src \'self\' blob:', "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');

const BAR = `<style>.tc{position:sticky;bottom:0;z-index:9;display:flex;gap:10px;justify-content:center;padding:0 16px calc(16px + env(safe-area-inset-bottom,0px));margin-top:-20px;pointer-events:none}.tc a,.tc button{pointer-events:auto;display:inline-flex;align-items:center;min-height:48px;padding:0 24px;border:0;border-radius:999px;background:#006ff5;color:#fff;font:inherit;font-weight:600;text-decoration:none;cursor:pointer;box-shadow:0 4px 18px rgb(0 0 0 / .22)}.tc button{background:var(--text);color:var(--bg)}.tc [hidden]{display:none}.tc-say{margin-top:-32px!important;padding-top:0!important}@media print{.tc,.tc-say{display:none}}</style>`;

/** 聯絡方式按下去會去哪：網址和信箱有地方去，LINE 帳號、電話沒有，照樣寫出來就好 */
export const hrefOf = (reach: string) => (/^https?:\/\//.test(reach) ? reach : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reach) ? 'mailto:' + reach : '');
/** 分享頁最下面那行小字。頁面是使用者自己寫的，不認識的人打開要知道找誰反應 */
const REPORT = (reach: string, url: string) => { const to = hrefOf(reach), more = to.startsWith('mailto:') ? `?subject=${encodeURIComponent('檢舉分享頁')}&body=${encodeURIComponent(url + '\n\n')}` : ''; return `<p class="foot tc-say">${to ? `<a href="${esc(to + more)}" rel="noopener">檢舉這一頁</a>` : `要檢舉這一頁，找 ${esc(reach)}`}</p>`; };

export function tripPage(t: Trip, o: { rev: number; url: string; cover: string; copy?: string; /** 要檢舉找誰，信箱或網址 */ reach?: string }): string {
  // 標題和說明樣板自己有，這裡補上傳到 LINE、FB 時要用的圖和網址
  const head = `<meta name="robots" content="noindex"><meta property="og:url" content="${esc(o.url)}"><meta property="og:image" content="${esc(o.cover)}"><meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/t/icon-192.png"><link rel="apple-touch-icon" href="/t/apple-touch-icon.png">`;
  const foot = `${BAR}${o.reach ? REPORT(o.reach, o.url) : ''}<aside class="tc" aria-label="TripCraft"><button type="button" id="tc-go" data-tag="${esc(etag(o.rev))}" hidden>有更新，看最新的</button>${o.copy ? `<a href="${esc(o.copy)}">複製一份來改</a>` : ''}</aside><script>${WATCH}</script>`;
  return engine.buildHTML(TEMPLATE, t, SCRIPT, VERSION).replace(/<link rel="icon"[^>]*>\n?/, '').replace('</head>', () => head + '\n</head>').replace(/<\/body>(?![\s\S]*<\/body>)/, () => foot + '\n</body>');
}
/** 做好的頁面先留著，內容沒變就不用重做：很多人同時打開、有人一直重新整理，主機才不會忙著排版。most 是總共留幾個字，滿了先丟最久沒人看的 */
export function makeShelf(most = 16_000_000) {
  const all = new Map<string, string>(); let size = 0;
  return {
    get(key: string) { const had = all.get(key); if (had !== undefined) { all.delete(key); all.set(key, had); } return had; },
    put(key: string, html: string) { if (html.length <= most / 2 && !all.has(key)) { all.set(key, html); size += html.length; for (const [k, v] of all) { if (size <= most) break; all.delete(k); size -= v.length; } } return html; },
  };
}
/** 首頁的連結（邀請連結也是）貼到 LINE、FB 時要有圖。圖得是完整的網址，所以寫不死在 index.html，知道網址的人才補得上 */
export const homePage = (html: string, at: string, /** 邀請連結：預覽寫是誰邀的、哪一份，朋友才敢點 */ invite?: { by: string; title: string } | null) => html
  .replace('</title>', () => `</title>\n<meta property="og:image" content="${esc(at)}/home.png"><meta name="twitter:card" content="summary_large_image">`)
  .replace(/(<meta property="og:title" content=")[^"]*/, (all, head) => (invite ? head + esc(`${invite.by}邀你一起排「${invite.title}」`) : all));
/** 只有字的頁面。顏色跟 web/styles.css 同一組，字的大小跟著系統 */
export const plain = (title: string, body: string, css = '') => `<!DOCTYPE html><html lang="zh-Hant-TW"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${ROOT}:root{color-scheme:light dark;--more:calc(clamp(17px,1rem,28px) - 17px)}${bigger(`body{margin:0 auto;padding:0 24px;font:400 17px/1.6 -apple-system,BlinkMacSystemFont,"PingFang TC","Segoe UI","Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif;background:#fff;color:#000}h1{margin:0;font-size:28px;line-height:1.3}p{margin:10px 0 0}a{color:#0062eb}.dim{color:#6c6c70}@media(prefers-color-scheme:dark){body{background:#000;color:#fff}a{color:#409cff}.dim{color:#98989f}}${css}`)}</style><main>${body}</main></html>`;
const short = (title: string, say: string) => plain(title, `<h1>${title}</h1><p class="dim">${say}</p>`, 'body{max-width:26em;margin-top:24vh;text-align:center}').replace('<title>', '<meta name="robots" content="noindex"><title>');
export const GONE = short('這個連結不能用了', '分享的人可能收回了連結，或刪掉了行程。跟他要一個新的。'), BUSY = short('等一下再開', '你這邊一分鐘內開了太多份。過一分鐘重新整理就好。'), /** 打錯網址 */ NONE = short('沒有這一頁', '網址可能打錯了。<a href="/">回 TripCraft</a>');

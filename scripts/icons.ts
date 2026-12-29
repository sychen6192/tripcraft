// npm run icons：從這裡的圖形產生所有尺寸的圖示和分享時的封面圖。改了圖示才需要跑，產出的檔案要一起 commit。
// 圖案是茄芷袋的格子加一根圖釘，圖釘中間是行李吊牌的扣眼，跟首頁同一套。
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const RED = '#cf2f45', BLUE = '#1a4c96', GREEN = '#1a8a5a', RING = '#e6d3b0';
/** 直的實色，橫的疊上去變深 */
const STRIPES: [string, number][] = [[RED, 84], ['', 18], [BLUE, 62], ['', 18], [GREEN, 40], ['', 18]];
function plaid() {
  let at = -40, v = '', h = '';
  for (let k = 0; at < 512; k++) { const [c, w] = STRIPES[k % STRIPES.length]; if (c && at + w > 0) { v += `<path fill="${c}" d="M${at} 0h${w}v512h-${w}z"/>`; h += `<path fill="${c}" d="M0 ${at}h512v${w}H0z"/>`; } at += w; }
  return `<path fill="#fff" d="M0 0h512v512H0z"/>${v}<g opacity=".62" style="mix-blend-mode:multiply">${h}</g>`;
}
/** 圓加兩條切線收到尖端 */
function pin(cx: number, cy: number, r: number, tip: number, round = 10) {
  const d = tip - cy, a = Math.acos(r / d), x = r * Math.sin(a), y = r * Math.cos(a), k = round / Math.hypot(x, d - y), f = (n: number) => +n.toFixed(1);
  return `M${f(cx - x)} ${f(cy + y)}A${r} ${r} 0 1 1 ${f(cx + x)} ${f(cy + y)}L${f(cx + x * k)} ${f(tip - (d - y) * k)}Q${cx} ${f(tip + 3.5)} ${f(cx - x * k)} ${f(tip - (d - y) * k)}Z`;
}
const P = pin(256, 218, 138, 436);
const icon = (corner: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${corner ? `<clipPath id="c"><rect width="512" height="512" rx="${corner}"/></clipPath>` : ''}<g${corner ? ' clip-path="url(#c)"' : ''}>${plaid()}<path d="${P}" fill="#0a1430" opacity=".28" transform="translate(0 16)"/><path d="${P}" fill="#fff"/><circle cx="256" cy="218" r="66" fill="${RING}"/><circle cx="256" cy="218" r="46" fill="${BLUE}"/></g></svg>`;

const out = new URL('../web/public/', import.meta.url).pathname, uri = (s: string) => 'data:image/svg+xml,' + encodeURIComponent(s).replace(/%20/g, ' ').replace(/%3D/g, '=').replace(/%3A/g, ':').replace(/%2F/g, '/').replace(/%22/g, "'");
writeFileSync(out + 'icon.svg', icon(116));
// 首頁的 favicon 直接寫在 HTML 裡：artifact 版只有一個檔，不能另外載
const page = new URL('../web/index.html', import.meta.url); writeFileSync(page, readFileSync(page, 'utf8').replace(/(<link rel="icon" href=")[^"]*/, (_, a) => a + uri(icon(116))));

const b = await chromium.launch({ channel: process.env.PW_CHANNEL }), p = await b.newPage();
const shot = async (w: number, h: number, html: string, file: string, clear = false) => { await p.setViewportSize({ width: w, height: h }); await p.setContent(`<body style="margin:0">${html}`); await p.screenshot({ path: out + file, omitBackground: clear }); };
const at = (n: number, corner: number) => icon(corner).replace('<svg ', `<svg width="${n}" height="${n}" style="display:block" `);
await shot(192, 192, at(192, 116), 'icon-192.png', true); await shot(512, 512, at(512, 116), 'icon-512.png', true);
// 系統會自己裁形狀的，要給滿版
await shot(512, 512, at(512, 0), 'icon-mask.png'); await shot(180, 180, at(180, 0), 'apple-touch-icon.png');
const bag = plaid().replaceAll('512', '1260');
await shot(1200, 630, `<div style="position:relative;width:1200px;height:630px;overflow:hidden;font-family:'Noto Sans CJK TC','Noto Sans TC',sans-serif"><svg viewBox="0 0 512 269" width="1200" height="630" style="position:absolute">${bag}</svg>
<div style="position:absolute;inset:0;display:grid;place-items:center"><div style="position:relative;background:#fff;border-radius:28px 56px 56px 28px;padding:62px 90px 64px 156px;box-shadow:0 18px 40px #0a143055"><i style="position:absolute;left:54px;top:50%;width:46px;height:46px;margin-top:-23px;border-radius:50%;background:${BLUE};box-shadow:0 0 0 14px ${RING}"></i><b style="display:block;font-size:104px;line-height:1.1;color:#1d1c24;font-weight:900">行程排好了</b><span style="display:block;margin-top:18px;font-size:42px;color:#625f6b">點進來看每天怎麼走</span></div></div></div>`, 'cover.png');
await b.close(); console.log('圖示都產生好了');

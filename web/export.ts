import { engine } from '../shared/engine.ts';
import type { Trip } from '../shared/trip.ts';
import { script, skillVersion, template } from './files.ts';

export const fileName = (t: Trip) => (t.title || '旅遊行程').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || '旅遊行程';
/** skill 原本的成品：單檔、互動地圖、文字離線可讀 */
export const tripPage = (t: Trip) => engine.buildHTML(template, t, script, skillVersion);

// artifact 的環境不能載外部圖磚、不能直接下載檔案，根元素的 data-theme 也歸 Claude 的深淺色切換用。
// 所以拿同一份樣板，換掉這三件事；其他完全一樣。skill 改版後換不到就直接丟錯，e2e 會抓到
function swap(s: string, from: string, to: string): string {
  if (!s.includes(from)) throw new Error('skill 的頁面改了，export.ts 要跟著改：' + from);
  return s.replaceAll(from, to);
}
const ICS = `<script>(async () => {
  const b = document.querySelector('.btn--hero'); if (!b) return; b.hidden = true;
  const d = await window.claude?.use('downloads').catch(() => null); if (!d) return; b.hidden = false;
  b.addEventListener('click', e => { e.preventDefault(); d.save({ filename: b.download, data: decodeURIComponent(b.href.split(',').slice(1).join(',')) }).catch(() => {}); });
})();</script>`;
const ABOUT = '<meta name="claude:search" content="一份旅遊行程頁：每日時間軸、示意動線圖、出發前待辦、交通票券、住宿、預算和行前須知。可以勾選待辦、在旅途中打卡。也可以叫行程表、旅遊攻略、itinerary。">';
export function tripArtifact(t: Trip) {
  const page = swap(swap(swap(template, 'data-theme', 'data-trip-theme'), '</title>', '</title>\n' + ABOUT), '</body>', ICS + '\n</body>');
  return engine.buildHTML(page, t, swap(script, 'function start() {', 'function start() { return; // 這裡不能載地圖\n'), skillVersion)
    .replaceAll('<span class="js-only">連上網路會換成可縮放的地圖。</span>', '');
}

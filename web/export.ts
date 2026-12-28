import { engine } from '../shared/engine.ts';
import type { Trip } from '../shared/trip.ts';
import { mapJs, template } from './files.ts';

export const fileName = (t: Trip) => (t.title || '旅遊行程').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || '旅遊行程';
/** skill 原本的成品：單檔、互動地圖、文字離線可讀 */
export const tripPage = (t: Trip) => engine.buildHTML(template, t, mapJs);

// artifact 的環境不能載外部圖磚、不能直接下載檔案，根元素的 data-theme 也歸 Claude 的深淺色切換用。
// 所以拿同一份樣板，換掉這三件事；其他完全一樣。
const ICS = `<script>(async () => {
  const b = document.querySelector('.ics-btn'); if (!b) return; b.hidden = true;
  const d = await window.claude?.use('downloads').catch(() => null); if (!d) return; b.hidden = false;
  b.addEventListener('click', e => { e.preventDefault(); d.save({ filename: b.download, data: decodeURIComponent(b.href.split(',').slice(1).join(',')) }).catch(() => {}); });
})();</script>`;
export function tripArtifact(t: Trip) {
  const page = template.replace(/<link rel="stylesheet" href="https:\/\/unpkg\.com\/leaflet[^>]*>\n?/, '').replace(/<script src="https:\/\/unpkg\.com\/leaflet[^>]*><\/script>\n?/, '')
    .replaceAll('data-theme', 'data-trip-theme').replace('</title>', '</title>\n<meta name="claude:search" content="一份旅遊行程頁：每日時間軸、示意動線圖、出發前待辦、行前須知、交通與住宿、預算。可以勾選待辦、在旅途中打卡。也可以叫行程表、旅遊攻略、itinerary。">')
    .replace('</body>', () => ICS + '\n</body>');
  return engine.buildHTML(page, t, mapJs)
    .replace(/目前離線——這是依座標畫的示意動線[^<]*/, '依座標畫的示意動線，編號對應每日行程；每一站都有 Google 地圖連結。').replace(/點地圖上的編號可開導航[^<]*/, '');
}

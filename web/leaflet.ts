// 自架版的互動地圖。Leaflet 跟著 app 一起打包，不從 CDN 拿，公司網路也能用；怎麼畫歸 skill 的 map.js
import L from 'leaflet';
import css from 'leaflet/dist/leaflet.css?inline';

(globalThis as { L?: unknown }).L = L; // map.js 找的是全域的 L
L.Control.Zoom.mergeOptions({ zoomInTitle: '放大', zoomOutTitle: '縮小' });
export function addStyle(root: ShadowRoot) {
  if (root.querySelector('style[data-leaflet]')) return;
  const s = document.createElement('style'); s.dataset.leaflet = ''; s.textContent = css.replace(/url\([^)]*\)/g, 'none'); root.prepend(s);
}

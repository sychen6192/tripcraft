import L from 'leaflet';
import css from 'leaflet/dist/leaflet.css?inline';

type Pin = { lat: number; lng: number; name: string; time: string };
export function createMap<P extends Pin>(root: ShadowRoot, el: HTMLElement, onClick: (p: P) => void, onFail: () => void) {
  if (!root.querySelector('style[data-leaflet]')) { const s = document.createElement('style'); s.dataset.leaflet = ''; s.textContent = css.replace(/url\([^)]*\)/g, 'none'); root.prepend(s); }
  const map = L.map(el, { scrollWheelZoom: false }), pins = L.layerGroup().addTo(map);
  let bounds: [number, number][] = [], fitted = false, ok = false, bad = 0;
  const fit = () => { if (fitted || !bounds.length || !el.clientWidth) return; fitted = true; map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15, animate: false }); };
  // 手機上地圖常在隱藏的分頁裡建立，那時寬度是 0，對位會全錯；等它真的看得到了再對一次
  const size = new ResizeObserver(() => { if (el.clientWidth) { map.invalidateSize({ animate: false }); fit(); } });
  size.observe(el);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors', maxZoom: 19 }).on('tileload', () => { ok = true; }).on('tileerror', () => { if (!ok && ++bad === 3) onFail(); }).addTo(map);
  return {
    show(on: P[]) {
      pins.clearLayers(); bounds = on.map(p => [p.lat, p.lng]); fitted = false; if (!on.length) return;
      on.forEach((p, i) => L.marker([p.lat, p.lng], { title: p.name, icon: L.divIcon({ className: 'route-pin', html: `<span class="route-pin__num">${i + 1}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }) }).on('click', () => onClick(p)).addTo(pins));
      if (on.length > 1) L.polyline(bounds, { dashArray: '6 8', weight: 2, color: getComputedStyle(el).getPropertyValue('--accent').trim() || '#c33' }).addTo(pins);
      fit();
    },
    remove() { size.disconnect(); map.remove(); },
  };
}

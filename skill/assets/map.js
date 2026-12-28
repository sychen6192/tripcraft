// Leaflet 地圖引擎。純函式（buildNavLink／buildMapAppLinks／routeCoordinates／gcj02ToWgs84）
// 可單元測試；initTravelMap 需瀏覽器 + Leaflet (L)。瀏覽器與 Node 雙用。

// HTML 跳脫，防 XSS。render.js 也有一份，屬刻意重複——兩檔各自獨立，別合併。
function escapeHTML(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 產生跳轉手機地圖導航的連結。
// iOS 不認 geo: scheme，改用 Apple Maps 的 https 通用連結；其餘平台用 geo:。
// ua 可選（瀏覽器傳 navigator.userAgent），不傳則回退 geo:。
function buildNavLink(lat, lng, label, ua) {
  if (ua && /iPhone|iPad|iPod/.test(ua)) {
    return 'https://maps.apple.com/?ll=' + lat + ',' + lng + '&q=' + encodeURIComponent(label);
  }
  return 'geo:' + lat + ',' + lng + '?q=' + lat + ',' + lng + '(' + encodeURIComponent(label) + ')';
}

// 常用地圖 App 的點位連結（免 key 的官方 URI 規範：Google Maps URLs、高德 URI API）。
// 台灣使用者以 Google 地圖為主；點位落在中國時 Google 不可用，高德排前、Google 仍附上備用。
// 輸入座標一律 WGS-84：Google 本身就是 WGS-84，高德 URI 用 coordinate=wgs84 聲明由高德換算。
function buildMapAppLinks(lat, lng, label) {
  var google = {
    label: 'Google 地圖',
    url: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(lat + ',' + lng),
  };
  var amap = {
    label: '高德地圖',
    url: 'https://uri.amap.com/marker?position=' + lng + ',' + lat
      + '&name=' + encodeURIComponent(label)
      + '&coordinate=wgs84&callnative=1&src=travel-plan-tw',
  };
  return isInChinaBBox(lat, lng) ? [amap, google] : [google];
}

// 兩點間路線連結（Google Maps URLs 官方免 key 規範，預設大眾運輸）。
// 跟上面的點位連結同類：只是「打開地圖看路線」，不承載即時資料主張。
function buildDirLink(fromLat, fromLng, toLat, toLng) {
  return 'https://www.google.com/maps/dir/?api=1'
    + '&origin=' + fromLat + ',' + fromLng
    + '&destination=' + toLat + ',' + toLng
    + '&travelmode=transit';
}

// —— GCJ-02 → WGS-84 座標轉換 ——
// 中國的地圖服務（高德／騰訊）與許多中文網路來源給的是 GCJ-02（國測局偏移座標），
// 直接畫在 OSM（WGS-84）圖磚上會偏移一百到幾百公尺。規劃中國行程時，
// 來源可疑的座標先經此函式轉換。中國境外座標原樣回傳（GCJ-02 只在中國境內加偏）。
var GCJ_A = 6378245.0;
var GCJ_EE = 0.00669342162296594323;

// 這個判斷的用途是「Google 地圖在此不可用、圖資為 GCJ-02」的中國大陸範圍。
// 傳統大框（GCJ 演算法慣用）把沖繩、九州、南韓、港澳全掃進去——那些地方用 WGS-84
// 且 Google 正常，必須排除，否則沖繩行程會拿到高德優先的連結、座標還被錯誤平移。
// 範圍框在海上邊界難免有零星誤差（舟山東極島、深圳羅湖貼著香港），影響僅止於連結排序。
function isInChinaBBox(lat, lng) {
  var big = lng >= 72.004 && lng <= 137.8347 && lat >= 0.8293 && lat <= 55.8271;
  if (!big || isInTaiwanBBox(lat, lng)) return false;
  var japan = (lat >= 23.8 && lat <= 46.2 && lng >= 128.5)            // 本土四島西緣（九州、對馬）以東
    || (lat >= 23.8 && lat <= 30.5 && lng >= 122.4 && lng <= 132.0);  // 琉球弧（與那國—沖繩—奄美）
  var korea = lat >= 33.0 && lat <= 38.75 && lng >= 124.6;            // 南韓含濟州；緯度上限避開中國東北
  var hkmo = (lat >= 22.13 && lat <= 22.52 && lng >= 113.82 && lng <= 114.45)  // 香港
    || (lat >= 22.06 && lat <= 22.22 && lng >= 113.52 && lng <= 113.62);       // 澳門
  return !(japan || korea || hkmo);
}

// 台灣用 WGS-84，不屬 GCJ-02 偏移區，也不該在地圖連結裡把高德排前面。
// 拆成三個範圍框（本島＋澎湖、金門、馬祖），避免一個大框把對岸的廈門、福州掃進來。
// 金廈只隔幾公里，範圍框在海峽中線難免有零星誤差，影響僅止於連結排序。
function isInTaiwanBBox(lat, lng) {
  var main = lat >= 21.8 && lat <= 25.4 && lng >= 119.3 && lng <= 122.05;   // 本島＋澎湖＋綠島蘭嶼
  var kinmen = lat >= 24.35 && lat <= 24.62 && lng >= 118.14 && lng <= 118.6; // 金門
  var matsu = lat >= 25.9 && lat <= 26.45 && lng >= 119.87 && lng <= 120.55;  // 馬祖（含東引）
  return main || kinmen || matsu;
}

function gcjTransformLat(x, y) {
  var ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
  ret += (20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin(y / 3.0 * Math.PI)) * 2.0 / 3.0;
  ret += (160.0 * Math.sin(y / 12.0 * Math.PI) + 320.0 * Math.sin(y * Math.PI / 30.0)) * 2.0 / 3.0;
  return ret;
}

function gcjTransformLng(x, y) {
  var ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
  ret += (20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin(x / 3.0 * Math.PI)) * 2.0 / 3.0;
  ret += (150.0 * Math.sin(x / 12.0 * Math.PI) + 300.0 * Math.sin(x / 30.0 * Math.PI)) * 2.0 / 3.0;
  return ret;
}

function gcj02ToWgs84(lat, lng) {
  if (!isInChinaBBox(lat, lng)) return { lat: lat, lng: lng };
  var dLat = gcjTransformLat(lng - 105.0, lat - 35.0);
  var dLng = gcjTransformLng(lng - 105.0, lat - 35.0);
  var radLat = lat / 180.0 * Math.PI;
  var magic = Math.sin(radLat);
  magic = 1 - GCJ_EE * magic * magic;
  var sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / ((GCJ_A * (1 - GCJ_EE)) / (magic * sqrtMagic) * Math.PI);
  dLng = (dLng * 180.0) / (GCJ_A / sqrtMagic * Math.cos(radLat) * Math.PI);
  return { lat: lat - dLat, lng: lng - dLng };
}

// 從有序點位取 [lat,lng] 陣列，畫路線用
function routeCoordinates(points) {
  return points.map(function (p) { return [p.lat, p.lng]; });
}

// 初始化地圖：編號 divIcon 標記、依行程順序虛線、點擊彈出名稱＋時間＋導航連結。
// elementId: 容器 id；points: [{lat, lng, name, time}]（依行程順序，座標須為 WGS-84）
// opts 可選：{ tileUrl, attribution } 替換預設 OSM 圖磚來源。
function initTravelMap(elementId, points, opts) {
  opts = opts || {};
  var map = L.map(elementId);
  L.tileLayer(opts.tileUrl || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: opts.attribution || '© OpenStreetMap contributors',
    maxZoom: 19,
  }).addTo(map);

  var ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  points.forEach(function (p, i) {
    var icon = L.divIcon({
      className: 'route-pin',
      html: '<span class="route-pin__num">' + (i + 1) + '</span>',
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
    var navLinks = [{ label: '導航', url: buildNavLink(p.lat, p.lng, p.name, ua) }]
      .concat(i > 0 ? [{ label: '上一站到這裡', url: buildDirLink(points[i - 1].lat, points[i - 1].lng, p.lat, p.lng) }] : [])
      .concat(buildMapAppLinks(p.lat, p.lng, p.name));
    L.marker([p.lat, p.lng], { icon: icon }).addTo(map).bindPopup(
      '<b>' + (i + 1) + '. ' + escapeHTML(p.name) + '</b><br>'
      + (p.time ? escapeHTML(p.time) + '<br>' : '')
      + navLinks.map(function (l) {
          return '<a href="' + l.url + '" target="_blank" rel="noopener">' + escapeHTML(l.label) + '</a>';
        }).join(' · ')
    );
  });

  var coords = routeCoordinates(points);
  if (coords.length > 1) {
    L.polyline(coords, { dashArray: '6 8', weight: 2 }).addTo(map);
  }
  map.fitBounds(coords.length ? coords : [[0, 0]], { padding: [30, 30] });
  return map;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    escapeHTML: escapeHTML,
    buildNavLink: buildNavLink,
    buildMapAppLinks: buildMapAppLinks,
    buildDirLink: buildDirLink,
    isInChinaBBox: isInChinaBBox,
    isInTaiwanBBox: isInTaiwanBBox,
    routeCoordinates: routeCoordinates,
    gcj02ToWgs84: gcj02ToWgs84,
    initTravelMap: initTravelMap,
  };
}

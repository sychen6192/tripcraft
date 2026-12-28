// 地圖引擎：對外連結、座標系、圖磚供應商、Leaflet 初始化。瀏覽器與 Node 雙用——
// build 會把整支內聯進頁面，所以這裡不能 require 任何東西。除 initTravelMap 外都是純函式。

// HTML 跳脫，防 XSS。render.js 也有一份，屬刻意重複——兩檔各自獨立，別合併。
function escapeHTML(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// —— 對外連結 ——
// 全部用官方公開、免 key 的 https 規範（Google Maps URLs、高德 URI API）：手機有裝 App 就開 App，
// 沒裝就開網頁。不用 geo:——iPad 與桌機點了沒反應。
// 座標一律 WGS-84：Google 本身就是，高德用 coordinate=wgs84 聲明、由高德換算。

var AMAP_TAIL = '&coordinate=wgs84&callnative=1&src=travel-plan-tw';

// 從現在位置導航到這個點
function buildNavLink(lat, lng, label) {
  return isInChina(lat, lng)
    ? 'https://uri.amap.com/navigation?to=' + lng + ',' + lat + ',' + encodeURIComponent(label || '') + AMAP_TAIL
    : 'https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng;
}

// 這個點的地圖頁。query 是「台南 赤崁樓」這種搜尋字串，給了就開店家頁（看得到最新營業時間與評論），
// 沒給就用座標釘一個點。中國境內 Google 打不開，高德排前、Google 仍附上備用。
function buildMapAppLinks(lat, lng, label, query) {
  var google = {
    label: 'Google 地圖',
    url: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query || lat + ',' + lng),
  };
  var amap = {
    label: '高德地圖',
    url: 'https://uri.amap.com/marker?position=' + lng + ',' + lat + '&name=' + encodeURIComponent(label) + AMAP_TAIL,
  };
  return isInChina(lat, lng) ? [amap, google] : [google];
}

// 只知道名字、沒有座標的地方（餐廳、旅館）用名字去搜。near 是同一趟的某一站，拿來判斷該開哪一家地圖
function buildSearchLink(query, near) {
  return near && isInChina(near.lat, near.lng)
    ? 'https://uri.amap.com/search?keyword=' + encodeURIComponent(query) + '&callnative=1&src=travel-plan-tw'
    : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query);
}

// 行程寫的交通方式 → Google 的 travelmode。混搭時取比較「遠」的那種（台鐵＋步行 → transit）；認不得回空字串
function travelModeOf(mode) {
  var s = String(mode || '');
  if (/捷運|地鐵|公車|巴士|客運|火車|台鐵|臺鐵|高鐵|電車|JR|新幹線|單軌|輕軌|接駁|渡輪|纜車|好行|MRT|metro|train|bus/i.test(s)) return 'transit';
  if (/自駕|租車|開車|計程車|叫車|包車|機車|uber|grab|taxi/i.test(s)) return 'driving';
  if (/單車|腳踏車|自行車|bike/i.test(s)) return 'bicycling';
  // 只寫路線名：「銀座線」「京成 Skyliner」。放在自駕後面，「自駕走海線」才不會被當成搭車；海岸線、步行路線不是車
  if (/(?![岸路沿動稜際])[\u4e00-\u9fff]線|特急|快線|快鐵|liner|express|KTX/i.test(s)) return 'transit';
  return /步行|走路|散步|徒步/.test(s) ? 'walking' : '';
}

var AMAP_MODE = { transit: 'bus', driving: 'car', bicycling: 'ride', walking: 'walk' };

// 兩點間路線。沒寫交通方式就不指定，讓地圖 App 用使用者自己的偏好
function buildDirLink(fromLat, fromLng, toLat, toLng, mode) {
  var travel = travelModeOf(mode);
  if (isInChina(fromLat, fromLng) && isInChina(toLat, toLng)) {
    return 'https://uri.amap.com/navigation?from=' + fromLng + ',' + fromLat + '&to=' + toLng + ',' + toLat
      + (travel ? '&mode=' + AMAP_MODE[travel] : '') + AMAP_TAIL;
  }
  return 'https://www.google.com/maps/dir/?api=1'
    + '&origin=' + fromLat + ',' + fromLng
    + '&destination=' + toLat + ',' + toLng
    + (travel ? '&travelmode=' + travel : '');
}

// 一整天的路線。Google 的中途站上限是 9 個，而且大眾運輸模式不收中途站，所以混到大眾運輸就不指定模式。
// 兩站以下用站間連結就夠；中國境內、或超過上限（會默默少掉幾站）回空字串。
function buildDayRoute(points, modes) {
  if (points.length < 3 || points.length > 11) return '';
  if (points.some(function (p) { return isInChina(p.lat, p.lng); })) return '';
  var at = points.map(function (p) { return p.lat + ',' + p.lng; });
  var travel = (modes || []).map(travelModeOf);
  var same = travel.length && travel[0] !== 'transit' && travel.every(function (t) { return t === travel[0]; }) ? travel[0] : '';
  return 'https://www.google.com/maps/dir/?api=1&origin=' + at[0] + '&destination=' + at[at.length - 1]
    + '&waypoints=' + at.slice(1, -1).join('%7C') + (same ? '&travelmode=' + same : '');
}

// —— GCJ-02 → WGS-84 座標轉換 ——
// 中國的地圖服務（高德／騰訊）與許多中文網路來源給的是 GCJ-02（國測局偏移座標），
// 直接畫在 WGS-84 圖磚上會偏移一百到幾百公尺。規劃中國行程時，
// 來源可疑的座標先經此函式轉換。中國境外座標原樣回傳（GCJ-02 只在中國境內加偏）。
var GCJ_A = 6378245.0;
var GCJ_EE = 0.00669342162296594323;

// 中國大陸（含海南）的簡化邊界，緯度、經度交錯，順時針繞一圈。
// 不能用常見的「經緯度大框」：曼谷、河內、新加坡、沖繩都會掉進框裡，導航按鈕就變成打開高德地圖。
// 陸上貼著邊境城市走，誤差幾公里；海上畫得寬一點，才收得進沿海的島。
var CHINA_BORDER = [
  53.4,121.5, 53.6,123.4, 52.9,125.7, 51.7,126.9, 50.3,127.55, 49.6,127.9, 49.4,129.3, 48.9,130.6, 47.7,131, 47.7,132.6,
  48.1,133.6, 48.45,134.4, 48.35,134.75, 47.3,134.2, 46.5,134, 45.8,133.5, 45.2,133, 44.95,131.9, 44.4,131.3, 43.5,131.25,
  42.9,130.95, 42.42,130.62, 42.6,130.5, 42.85,130.25, 43,129.95, 42.4,129.35, 42.05,128.9, 41.95,128.1, 41.38,128.3,
  41.4,127.9, 41.78,126.95, 41.08,126.25, 40.45,125, 40.1,124.42, 39.6,124, 37.3,123, 31,123.3, 29,122.9, 27.3,121.6,
  26,120.6, 25,119.8, 23.6,118, 22.2,115.8, 21.5,113.8, 21.3,112.5, 20.6,111.4, 18.9,111, 18,109.7, 18.1,108.7,
  19.4,108.4, 20.9,108.9, 21.5,108, 21.6,107.4, 21.95,106.7, 22.3,106.55, 22.88,106.65, 22.95,105.85, 23.4,105.33,
  22.85,104.7, 22.8,104.3, 22.5,103.97, 22.6,103.6, 22.75,103.2, 22.4,102.5, 22.45,101.75, 21.6,101.8, 21.15,101.75,
  21.2,101.2, 21.55,101.1, 21.5,100.5, 21.65,100, 22.1,99.4, 22.9,99.25, 23.1,98.9, 23.7,98.82, 24.05,98.2, 23.88,97.6,
  24.5,97.55, 25.3,98.1, 26,98.55, 27.6,98.2, 28.2,98.2, 28.3,97.2, 29.2,96.1, 29.05,95.3, 28.7,94.2, 28.2,93.3,
  27.85,92.2, 27.75,91.7, 28.05,91.2, 28.2,89.7, 27.75,89.2, 27.35,88.98, 27.35,88.85, 28,88.8, 27.9,87, 28.1,86.7,
  27.95,85.95, 28.3,85.7, 28.27,85.3, 28.75,84.4, 29.3,84.1, 29.3,83.5, 30.05,82.2, 30.3,81.45, 30.15,81.1, 31,79.6,
  31.9,78.7, 32.6,79, 33.6,78.95, 34.6,78.4, 35.5,77.9, 35.9,76.5, 36.8,75.4, 37.1,74.6, 38.5,74.6, 38.7,73.9, 39.5,73.6,
  40.4,74.8, 40.4,76.3, 41,77, 41.1,78.1, 41.9,79.9, 42.2,80.2, 43,80.4, 44.2,80.35, 45,79.9, 45.25,82.5, 46,82.4,
  46.8,82.7, 47.2,83.1, 47.05,85.4, 48.4,85.6, 48.6,86.6, 49.15,87.3, 49.1,87.9, 48.1,89, 47.7,90.1, 46.9,91, 45.3,90.8,
  45,93.5, 44.3,95.2, 42.8,96.3, 42.6,101.7, 41.7,105, 42.4,107.4, 42.5,109.5, 43.3,110.6, 43.72,111.95, 44.4,111.5,
  45.1,111.9, 44.8,113.6, 45.7,116.3, 46.4,117.4, 46.7,119.8, 47.2,119.7, 47.7,119, 48,118, 47.7,116.5, 47.8,115.6,
  48.3,115.6, 49.85,116.7, 49.65,117.5, 50.1,119.2, 51.4,119.75, 52.3,120.7, 52.6,120.1, 53.2,120.9,
];

// 「Google 地圖在這裡打不開、圖資是 GCJ-02」的範圍：決定連結給誰、座標要不要轉換
function isInChina(lat, lng) {
  if (isInTaiwanBBox(lat, lng)) return false;
  var hongKong = lat >= 22.13 && lat <= (lng < 113.97 ? 22.44 : 22.52) && lng >= 113.82 && lng <= 114.45;
  var macau = lat >= 22.06 && lat <= 22.22 && lng >= 113.52 && lng <= 113.62;
  if (hongKong || macau) return false;
  // 往東畫一條水平線，穿過邊界奇數次就是在裡面
  for (var i = 0, n = CHINA_BORDER.length, inside = false; i < n; i += 2) {
    var a = CHINA_BORDER[i], b = CHINA_BORDER[(i + 2) % n];
    if ((a > lat) === (b > lat)) continue;
    var x = CHINA_BORDER[i + 1], y = CHINA_BORDER[(i + 3) % n];
    if (lng < x + (lat - a) / (b - a) * (y - x)) inside = !inside;
  }
  return inside;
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

// 日本：琉球弧、九州到本州西端（避開釜山）、本州以東與北海道（避開海參崴）
function isInJapanBBox(lat, lng) {
  if (lng > 146) return false;
  return (lat >= 24 && lat <= 30.5 && lng >= 122.9)
    || (lat > 30.5 && lat <= 34.75 && lng >= 128.6)
    || (lat > 34.75 && lat <= 41.3 && lng >= 130.7)
    || (lat > 41.3 && lat <= 45.6 && lng >= 139.2);
}

function everyPoint(points, test) {
  return points.length > 0 && points.every(function (p) { return test(p.lat, p.lng); });
}

// 整趟都在同一個時區才推得出來；跨國或認不得回空字串，由行程資料的 timezone 明講
function inferTimezone(points) {
  if (everyPoint(points, isInTaiwanBBox)) return 'Asia/Taipei';
  if (everyPoint(points, isInJapanBBox)) return 'Asia/Tokyo';
  if (everyPoint(points, function (a, b) { return a >= 33 && a <= 38.7 && b >= 124.6 && b <= 131 && !isInJapanBBox(a, b); })) return 'Asia/Seoul';
  if (everyPoint(points, function (a, b) { return a >= 22.13 && a <= 22.52 && b >= 113.82 && b <= 114.45; })) return 'Asia/Hong_Kong';
  return '';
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
  if (!isInChina(lat, lng)) return { lat: lat, lng: lng };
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

// —— 從 trip 資料取點位 ——

// 拿去地圖 App 搜尋用的字串：「台南」＋「赤崁樓（夜間點燈）」→「台南 赤崁樓」。
// destination 寫了好幾個城市就不加，免得把別的城市名塞進搜尋
function placeQuery(trip, name) {
  var region = String(trip.destination || '').trim();
  var place = String(name || '').replace(/[（(][^）)]*[）)]/g, '').trim();
  if (!region || !place) return '';
  return /[、,，\/／&＋+]/.test(region) || place.indexOf(region) !== -1 ? place : region + ' ' + place;
}

// 有任何一站不在台灣，就當成出國
function isAbroad(points) {
  return points.some(function (p) { return !isInTaiwanBBox(p.lat, p.lng); });
}

// 依行程順序攤平。day 從 1 起算、slot 是當天第幾個（從 0）、n 是全程編號——總覽、卡片、兩種地圖都用這個號碼
function collectPoints(trip) {
  var pts = [];
  (trip.days || []).forEach(function (d, di) {
    (d.slots || []).forEach(function (s, si) {
      if (typeof s.lat !== 'number' || typeof s.lng !== 'number') return;
      pts.push({
        lat: s.lat, lng: s.lng, name: s.name || '', time: s.time || '', day: di + 1, slot: si, n: pts.length + 1,
        mode: (s.transport && s.transport.mode) || '', query: placeQuery(trip, s.name),
      });
    });
  });
  return pts;
}

// —— 圖磚供應商 ——
// 頁面多半是從手機檔案直接點開（file://），瀏覽器這時不送 Referer，OSM 官方圖磚會整片擋掉、
// CARTO 要金鑰，都不能用。這裡挑的三家都公開免 key、不看 Referer，出處照各家要求標示。
var BASE_LAYERS = {
  nlsc: {
    id: 'nlsc',
    url: 'https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}',
    maxZoom: 19,
    attribution: '<a href="https://maps.nlsc.gov.tw/" target="_blank" rel="noopener">內政部國土測繪中心</a>',
  },
  gsi: {
    id: 'gsi',
    url: 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',
    minZoom: 5,
    maxZoom: 18,
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院</a>',
  },
  openfreemap: {
    id: 'openfreemap',
    style: 'https://tiles.openfreemap.org/styles/liberty', // 向量圖，要另外載 MapLibre 才畫得出來
    maxZoom: 19,
    attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> '
      + '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> '
      + 'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  },
};

// 依行程落點排出要試的供應商，前一家載不到就換下一家
function pickBaseLayers(points) {
  if (everyPoint(points, isInTaiwanBBox)) return [BASE_LAYERS.nlsc, BASE_LAYERS.openfreemap];
  if (everyPoint(points, isInJapanBBox)) return [BASE_LAYERS.gsi, BASE_LAYERS.openfreemap];
  return [BASE_LAYERS.openfreemap];
}

function popupHTML(p, prev) {
  var links = [{ label: '導航', url: buildNavLink(p.lat, p.lng, p.name) }]
    .concat(prev ? [{ label: '從上一站過來', url: buildDirLink(prev.lat, prev.lng, p.lat, p.lng, p.mode) }] : [])
    .concat(buildMapAppLinks(p.lat, p.lng, p.name, p.query));
  return '<b>' + p.n + '. ' + escapeHTML(p.name) + '</b><br>'
    + (p.time ? escapeHTML(p.time) + '<br>' : '')
    + links.map(function (l) {
      return '<a href="' + escapeHTML(l.url) + '" target="_blank" rel="noopener">' + escapeHTML(l.label) + '</a>';
    }).join('　') + '　<a href="#s' + p.day + '-' + (p.slot + 1) + '">行程說明</a>';
}

// 畫出編號點與每日一色的路線，需要瀏覽器與 Leaflet（全域 L）。
// points 就是 collectPoints() 的結果。
// opts.loadVector()：載入 MapLibre 的 Promise；opts.onReady()：第一塊底圖出來了；opts.onFail()：每一家都載不到。
// 回傳 { map, showDay(day) }，day 給 0 是看全部。
function initTravelMap(elementId, points, opts) {
  opts = opts || {};
  var layers = opts.layers || pickBaseLayers(points);
  var map = L.map(elementId, { scrollWheelZoom: false, maxZoom: 19 });
  map.on('click', function () { map.scrollWheelZoom.enable(); }); // 點過地圖才接管滾輪，捲頁面不會卡在地圖上

  var groups = {};
  points.forEach(function (p, i) {
    var g = groups[p.day] = groups[p.day] || { layer: L.layerGroup(), coords: [] };
    var prev = points[i - 1] && points[i - 1].day === p.day ? points[i - 1] : null;
    var cls = 'd' + ((p.day - 1) % 7 + 1);
    if (prev) L.polyline([[prev.lat, prev.lng], [p.lat, p.lng]], { className: 'route-line ' + cls, weight: 4 }).addTo(g.layer);
    L.marker([p.lat, p.lng], {
      icon: L.divIcon({
        className: 'route-pin ' + cls, html: '<span class="route-pin__num">' + p.n + '</span>',
        iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14],
      }),
      title: p.name, alt: p.n + '. ' + p.name,
    }).bindPopup(popupHTML(p, prev)).addTo(g.layer);
    g.coords.push([p.lat, p.lng]);
  });

  function showDay(day) {
    var coords = [];
    Object.keys(groups).forEach(function (d) {
      var on = !day || +d === day;
      if (on) { groups[d].layer.addTo(map); coords = coords.concat(groups[d].coords); } else map.removeLayer(groups[d].layer);
    });
    // 不做縮放動畫：動畫跑到一半地圖被收掉，Leaflet 會丟例外；對怕暈的人也比較好
    if (coords.length) map.fitBounds(coords, { padding: [36, 36], maxZoom: 16, animate: false });
  }

  // 一家一家試：畫面上的圖磚全載完卻沒有一塊成功、向量圖起不來、或十秒沒動靜，都算這家不通
  function tryLayer(i) {
    var spec = layers[i];
    if (!spec) { if (opts.onFail) opts.onFail(); return; }
    var layer = null, settled = false;
    var timer = setTimeout(next, 10000);
    function done() { settled = true; clearTimeout(timer); }
    function ready() { if (!settled) { done(); if (opts.onReady) opts.onReady(spec); } }
    function next() { if (!settled) { done(); if (layer) map.removeLayer(layer); tryLayer(i + 1); } }
    if (spec.style) {
      if (!opts.loadVector) return next();
      opts.loadVector().then(function () {
        if (settled) return;
        layer = L.maplibreGL({ style: spec.style, attributionControl: { customAttribution: spec.attribution } }).addTo(map);
        var gl = layer.getMaplibreMap();
        gl.on('load', ready);
        gl.on('error', function () { if (!gl.isStyleLoaded()) next(); }); // 個別圖磚出錯不算，樣式檔載不到才算
      }).catch(next); // 沒有 WebGL 時 addTo 會丟例外，一樣當成不通
    } else {
      layer = L.tileLayer(spec.url, { attribution: spec.attribution, minZoom: spec.minZoom || 0, maxNativeZoom: spec.maxZoom, maxZoom: 19 });
      layer.on('tileload', ready).on('load', function () { setTimeout(next, 0); }).addTo(map); // 等 Leaflet 收完尾再拆圖層
    }
  }

  showDay(0);
  tryLayer(0);
  return { map: map, showDay: showDay };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    escapeHTML: escapeHTML,
    buildNavLink: buildNavLink,
    buildMapAppLinks: buildMapAppLinks,
    buildSearchLink: buildSearchLink,
    travelModeOf: travelModeOf,
    buildDirLink: buildDirLink,
    buildDayRoute: buildDayRoute,
    isInChina: isInChina,
    isInTaiwanBBox: isInTaiwanBBox,
    isInJapanBBox: isInJapanBBox,
    inferTimezone: inferTimezone,
    gcj02ToWgs84: gcj02ToWgs84,
    placeQuery: placeQuery,
    isAbroad: isAbroad,
    collectPoints: collectPoints,
    pickBaseLayers: pickBaseLayers,
    initTravelMap: initTravelMap,
  };
}

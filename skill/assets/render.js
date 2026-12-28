// trip JSON → 各區塊 HTML。只跑在 Node（build 時預渲染），全部是純字串函式，可單元測試。
// 版面與樣式歸 template.html 的 CSS；這裡只產結構。可選欄位缺席就整塊不渲染，不留空殼。

var parse = require('./parse.js');
var map = require('./map.js');
var icon = require('./icons.js').icon;
var photoOf = require('./photos.js').photoOf;
var buildICS = require('./ics.js').buildICS;
var computeReminders = require('./reminders.js').computeReminders;

function hasCoord(s) { return typeof s.lat === 'number' && typeof s.lng === 'number'; }

// HTML 跳脫。map.js 也有一份，屬刻意重複——兩檔各自獨立，別合併。
function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 金額、時段、時長折在中間很難讀（「NT$2,270–」換行「2,500」），整段包起來不折行。只包得到短字串，窄螢幕也不會撐破
var CURRENCY = '(?:NT\\$|[¥$€£₩฿])', NUMBER = '\\d[\\d,.:]*', DASH = ' ?[–~～-] ?';
var UNIT = new RegExp('(?:約 ?)?(?:'
  + CURRENCY + ' ?' + NUMBER + '(?:' + DASH + CURRENCY + '?' + NUMBER + ')?(?: ?起)?(?:／[人晚床天次位])?'
  + '|' + NUMBER + '(?:' + DASH + NUMBER + '){1,2}(?: ?(?:小時|分鐘|公里|公尺|天))?'
  + '|\\d+ ?(?:小時|分鐘)(?: ?\\d+ ?分鐘?)?)', 'g');
function prose(s) { return esc(s).replace(UNIT, '<span class="nb">$&</span>'); }

// 只放行 http(s) 連結，其他（javascript: 等）一律丟棄
function safeUrl(u) {
  return /^https?:\/\//i.test(String(u || '')) ? String(u) : '';
}

// —— 小零件 ——

function el(tag, cls, html) {
  return html ? '<' + tag + (cls ? ' class="' + cls + '"' : '') + '>' + html + '</' + tag + '>' : '';
}

function text(tag, cls, s) { return el(tag, cls, s ? prose(s) : ''); }

// 對外連結一律開新分頁：頁面可能是從 LINE 或檔案 App 打開的，跳走就回不來
function link(cls, url, label, ico) {
  return safeUrl(url)
    ? '<a class="' + cls + '" href="' + esc(safeUrl(url)) + '" target="_blank" rel="noopener">' + (ico ? icon(ico) : '') + esc(label) + '</a>'
    : '';
}

function actionLink(l) { return l ? link('btn', l.url, l.label || '前往') : ''; }

function section(id, title, html) {
  return html ? '<section class="sec" id="' + id + '"><h2 class="sec__title">' + title + '</h2>' + html + '</section>' : '';
}

// 可勾選的一列。value 就是記憶用的鍵：用內容而不是順序，改過行程後沒動到的項目還是勾著
function checkbox(group, i, key, html) {
  var id = group + '-' + i;
  return '<li class="tick"><input type="checkbox" id="' + id + '" data-check="' + group + '" value="' + esc(key) + '">'
    + '<label for="' + id + '">' + html + '</label></li>';
}

function dayClass(i) { return 'd' + (i % 7 + 1); } // 每日一色，七天一輪
function stopId(day, slot) { return 's' + day + '-' + (slot + 1); }

// —— 日期 ——

function weekdayOf(iso) {
  var w = parse.weekdayIndex(iso);
  return w === null ? '' : parse.DAY_NAME[w];
}

function shortDate(iso) {
  var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? Number(m[1]) + '/' + Number(m[2]) : String(iso || '');
}

// 10/10（六）；withYear 給 2026/10/10（六）
function dateLabel(iso, withYear) {
  var w = weekdayOf(iso);
  return w ? (withYear ? iso.slice(0, 4) + '/' : '') + shortDate(iso) + '（' + w.slice(1) + '）' : String(iso || '');
}

function dateRange(trip) {
  var days = trip.days || [], first = trip.startDate || '', last = days.length ? days[days.length - 1].date : '';
  if (!first) return '';
  return dateLabel(first, true) + (last && last !== first ? '－' + dateLabel(last, last.slice(0, 4) !== first.slice(0, 4)) : '');
}

// 給 <meta description>：在聊天軟體或搜尋結果裡露出的那一行
function describe(trip) {
  var names = map.collectPoints(trip).map(function (p) { return p.name; });
  return [dateRange(trip), names.slice(0, 5).join('、') + (names.length > 5 ? '等 ' + names.length + ' 站' : '')].filter(Boolean).join('｜');
}

// —— 頁首 ——

function renderHeader(trip) {
  var days = trip.days || [], spots = 0;
  days.forEach(function (d) { spots += (d.slots || []).length; });
  var chips = [];
  if (days.length && !/\d\s*[天日]|[一二兩三四五六七八九十]\s*[天日]/.test(trip.title || '')) {
    chips.push(days.length + ' 天' + (days.length > 1 ? ' ' + (days.length - 1) + ' 夜' : ''));
  }
  if (spots) chips.push(spots + ' 個行程點');
  var ics = buildICS(trip);
  var place = trip.destination && String(trip.title || '').indexOf(trip.destination) === -1 ? trip.destination : '';
  return '<header class="hero"><div class="hero__in">'
    + text('p', 'hero__kicker', place)
    + '<h1 class="hero__title">' + esc(trip.title || '未命名行程') + '</h1>'
    + text('p', 'hero__dates', dateRange(trip))
    + el('p', 'hero__meta', chips.map(function (c) { return text('span', '', c); }).join(''))
    + '<div class="now" data-now hidden></div>'
    + (ics ? '<a class="btn btn--hero" download="' + esc(trip.title || '旅遊行程') + '.ics" href="data:text/calendar;charset=utf-8,'
        + encodeURIComponent(ics) + '">' + icon('calendar') + '加入行事曆</a>' : '')
    + '</div></header>';
}

// —— 行程總覽：一天一列，先看懂整趟在幹嘛，點了跳到那天 ——

function renderOverview(trip) {
  var points = map.collectPoints(trip);
  var rows = (trip.days || []).map(function (d, i) {
    var stops = points.filter(function (p) { return p.day === i + 1; }).map(function (p) {
      return '<span class="ov__stop"><b class="no">' + p.n + '</b>' + esc(p.name) + '</span>';
    }).join('');
    return '<li class="ov__day ' + dayClass(i) + '"><a href="#day-' + (i + 1) + '">'
      + '<span class="ov__head"><b class="ov__num">Day ' + (i + 1) + '</b><span class="ov__date">' + esc(dateLabel(d.date)) + '</span>'
      + text('span', 'ov__theme', d.theme) + '</span>'
      + el('span', 'ov__stops', stops) + '</a></li>';
  }).join('');
  return section('overview', '行程總覽', el('ol', 'ov', rows));
}

// —— 出發前待辦 ——

// before 是出發前幾天；旅途中才要做的事（負數）寫成第幾天
function beforeLabel(before) {
  return before > 0 ? '出發前 ' + before + ' 天' : before === 0 ? '出發當天' : before < 0 ? 'Day ' + (1 - before) : '';
}

function renderChecklist(trip) {
  var rows = computeReminders(trip.startDate, trip.reminders).map(function (r, i) {
    return checkbox('todo', i, r.item,
      '<span class="todo__due">' + esc(dateLabel(r.deadline)) + (r.time ? r.time + ' ' : '') + (r.opens ? '開放' : '前') + '</span>'
      + '<span class="tick__text">' + esc(r.item) + '</span>'
      + '<span class="todo__left" data-due="' + r.deadline + '"' + (r.opens ? ' data-opens' : '') + '>'
      + beforeLabel(r.before) + '</span>');
  }).join('');
  return section('todo', '出發前待辦', el('ul', 'ticks', rows));
}

// —— 免責聲明 ——

function renderDisclaimer(trip) {
  if (!trip.disclaimer) return '';
  var when = trip.researchedAt ? '資料整理於 ' + dateLabel(trip.researchedAt, true) + '。' : '';
  return '<aside class="disclaimer" id="disclaimer">' + icon('info') + '<p>' + esc(when + trip.disclaimer) + '</p></aside>';
}

// —— 示意動線圖 ——
// 依座標畫的 SVG，不靠網路也不靠 JS，列印也印得出來；連得上線時才由頁面腳本換成互動地圖。

var SVG_W = 400, SVG_H = 320, PIN = 13;
var PLOT_H = SVG_H - 20; // 最底下一條留給比例尺

// 市區幾個點常擠在一起。把重疊的圖釘彼此推開，再用細線連回真正的位置
function spreadPins(spots) {
  var pins = spots.map(function (p) { return [p[0], p[1]]; }), gap = PIN * 2 + 3;
  for (var round = 0; round < 80; round++) {
    var moved = false;
    for (var i = 0; i < pins.length; i++) for (var j = i + 1; j < pins.length; j++) {
      var dx = pins[j][0] - pins[i][0], dy = pins[j][1] - pins[i][1], d = Math.sqrt(dx * dx + dy * dy);
      if (d >= gap) continue;
      if (d < 0.01) { dx = Math.cos(j * 2.4); dy = Math.sin(j * 2.4); d = 1; } // 同一點：照黃金角散開
      var push = (gap - d) / 2 + 0.1;
      pins[i][0] -= dx / d * push; pins[i][1] -= dy / d * push;
      pins[j][0] += dx / d * push; pins[j][1] += dy / d * push;
      moved = true;
    }
    pins.forEach(function (p) {
      p[0] = Math.min(SVG_W - PIN - 3, Math.max(PIN + 3, p[0]));
      p[1] = Math.min(PLOT_H - PIN - 3, Math.max(PIN + 3, p[1]));
    });
    if (!moved) break;
  }
  return pins;
}

// 比例尺：挑一個整數公里，讓它畫出來在 50–140px 之間
function scaleBar(pxPerKm) {
  var km = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].filter(function (k) { return k * pxPerKm >= 50 && k * pxPerKm <= 140; })[0];
  if (!km) return '';
  var w = (km * pxPerKm).toFixed(0), y = SVG_H - 10;
  return '<path class="map-scale" d="M12 ' + (y - 5) + 'v5h' + w + 'v-5"/><text class="map-scale__t" x="' + (+w + 18) + '" y="' + y + '">'
    + (km < 1 ? km * 1000 + ' 公尺' : km + ' 公里') + '</text>';
}

function renderRouteSvg(points) {
  if (!points.length) return '';
  var pad = 30, rad = Math.PI / 180;
  var lats = points.map(function (p) { return p.lat; }), lngs = points.map(function (p) { return p.lng; });
  var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
  var minLng = Math.min.apply(null, lngs), maxLng = Math.max.apply(null, lngs);
  var kx = Math.cos((minLat + maxLat) / 2 * rad); // 等距圓柱投影，經度按緯度餘弦修正比例
  var w = Math.max((maxLng - minLng) * kx, 1e-6), h = Math.max(maxLat - minLat, 1e-6);
  var scale = Math.min((SVG_W - 2 * pad) / w, (PLOT_H - 2 * pad) / h);
  var ox = (SVG_W - w * scale) / 2, oy = (PLOT_H - h * scale) / 2;
  var spots = points.map(function (p) { return [ox + (p.lng - minLng) * kx * scale, oy + (maxLat - p.lat) * scale]; });
  var pins = spreadPins(spots);
  function at(c) { return c[0].toFixed(1) + ',' + c[1].toFixed(1); }

  var lines = '', leaders = '', marks = '';
  points.forEach(function (p, i) {
    var cls = dayClass(p.day - 1), day = ' data-day="' + p.day + '"', prev = points[i - 1];
    if (prev && prev.day === p.day) lines += '<path class="map-line ' + cls + '"' + day + ' d="M' + at(pins[i - 1]) + 'L' + at(pins[i]) + '"/>';
    var off = Math.abs(spots[i][0] - pins[i][0]) + Math.abs(spots[i][1] - pins[i][1]);
    if (off > 5) leaders += '<g' + day + '><path class="map-lead" d="M' + at(spots[i]) + 'L' + at(pins[i]) + '"/><circle class="map-spot" cx="' + spots[i][0].toFixed(1) + '" cy="' + spots[i][1].toFixed(1) + '" r="2.5"/></g>';
    marks += '<a class="map-pin ' + cls + '"' + day + ' href="#' + stopId(p.day, p.slot) + '" aria-label="' + p.n + ' ' + esc(p.name) + '"><title>' + esc(p.name) + '</title>'
      + '<circle cx="' + pins[i][0].toFixed(1) + '" cy="' + pins[i][1].toFixed(1) + '" r="' + PIN + '"/>'
      + '<text x="' + pins[i][0].toFixed(1) + '" y="' + (pins[i][1] + 4.5).toFixed(1) + '">' + p.n + '</text></a>';
  });
  return '<svg class="map-sketch" viewBox="0 0 ' + SVG_W + ' ' + SVG_H + '" role="group" aria-label="行程動線示意圖">'
    + leaders + lines + marks + (points.length > 1 ? scaleBar(scale / 111.32) : '') + '</svg>';
}

function renderMapSection(trip) {
  var points = map.collectPoints(trip);
  if (!points.length) return '';
  var days = points.map(function (p) { return p.day; }).filter(function (d, i, a) { return a.indexOf(d) === i; });
  var filter = days.length < 2 ? '' : '<div class="map-days js-only" role="group" aria-label="地圖顯示哪一天">'
    + '<button type="button" data-day="0" aria-pressed="true">全部</button>'
    + days.map(function (d) { return '<button type="button" class="' + dayClass(d - 1) + '" data-day="' + d + '" aria-pressed="false">Day ' + d + '</button>'; }).join('') + '</div>';
  return '<div class="map-box" id="map-sec">' + filter
    + '<div class="map-wrap">' + renderRouteSvg(points) + '<div id="map"></div></div>'
    + '<p class="map-note">依座標畫的示意圖，號碼跟行程裡的相同，點號碼跳到那一站。<span class="js-only">連上網路會換成可縮放的地圖。</span></p></div>';
}

// —— 行程點 ——

function photoHTML(s) {
  var p = photoOf(s);
  if (!p) return '';
  var credit = p.credit ? '照片：' + esc(p.credit) : '';
  return '<figure class="photo"><img src="' + esc(p.src) + '" alt="' + esc(s.name || '') + '" loading="lazy" decoding="async" onerror="this.parentNode.hidden=true">'
    + el('figcaption', '', credit && p.page ? '<a href="' + esc(p.page) + '" target="_blank" rel="noopener">' + credit + '</a>' : credit) + '</figure>';
}

function timeHTML(s) {
  var m = /^\s*(\d{1,2}:\d{2})\s*([–—\-~～〜至到].+)$/.exec(s || '');
  return m ? '<b>' + esc(m[1]) + '</b><span>' + esc(m[2]) + '</span>' : s ? '<b>' + esc(s) + '</b>' : '';
}

var PERIOD_LABEL = { morning: '上午', noon: '下午', evening: '晚上' };

function legIcon(mode) {
  var s = String(mode || '');
  if (/飛機|航班|班機/.test(s)) return 'plane';
  if (/渡輪|船/.test(s)) return 'ship';
  if (/纜車/.test(s)) return 'cable';
  if (/公車|巴士|客運|接駁|好行|bus/i.test(s)) return 'bus';
  return { walking: 'walk', driving: 'car', bicycling: 'bike', transit: 'train' }[map.travelModeOf(s)] || 'route';
}

// 怎麼移動到這裡。第一站和住宿沒有 prev，只在有寫交通方式時出現。
// 交通是從上一個行程點算的，中間夾了用餐（ate）就要寫明從哪裡出發，不然讀起來像從餐廳過去。
// 資料自己寫了 from（回飯店休息過再出門）就照它，這時上一站到這裡的路線沒有意義，不給連結
function legHTML(s, prev, ate) {
  var t = s.transport || {};
  var how = [t.mode, t.duration, t.fare].filter(Boolean).join('・');
  var start = t.from || (ate && prev ? prev.name : ''), from = start && !/^從/.test(t.mode || '') ? '從' + start + '過去' : '';
  var route = prev && hasCoord(s) && (!t.from || t.from === prev.name)
    ? link('leg__go', map.buildDirLink(prev.lat, prev.lng, s.lat, s.lng, t.mode), '看路線') : '';
  if (!how && !route) return '';
  return '<li class="leg' + (map.travelModeOf(t.mode) === 'walking' ? ' leg--walk' : '') + '">' + icon(legIcon(t.mode))
    + '<p>' + prose([from, how].filter(Boolean).join('：') || '前往下一站') + route + actionLink(t.actionLink) + '</p></li>';
}

// n 是全程編號，跟地圖上的圖釘同一個號碼；key 是打卡記憶用的鍵
function stopHTML(s, id, n, key, query, range) {
  var always = /無休$/.test(s.closedDays || ''); // 沒有公休就跟營業時間寫同一行，不用掛一個公休圖示
  var facts = [['clock', [s.openingHours, always && s.closedDays].filter(Boolean).join('，')], ['closed', !always && s.closedDays],
    ['ticket', s.ticketPrice], ['season', s.seasonal]]
    .filter(function (f) { return f[1]; })
    .map(function (f) { return '<li>' + icon(f[0]) + '<span>' + prose(f[1]) + '</span></li>'; }).join('');
  var maps = hasCoord(s) ? map.buildMapAppLinks(s.lat, s.lng, s.name || '', query) : [];
  var links = (hasCoord(s) ? link('btn btn--line', map.buildNavLink(s.lat, s.lng, s.name), '導航', 'nav') : '')
    + maps.map(function (l) { return link('btn btn--line', l.url, maps.length > 1 ? l.label : '地圖', 'pin'); }).join('')
    + link('btn btn--line', s.officialUrl, '官網', 'web');
  return '<li class="stop" id="' + id + '"' + (range ? ' data-start="' + range[0] + '" data-end="' + range[1] + '"' : '') + '>'
    + '<b class="stop__no">' + (n || '') + '</b><article class="card">'
    + photoHTML(s)
    + '<div class="stop__top"><div>'
    + '<p class="stop__time">' + (timeHTML(s.time) || '<b>' + (PERIOD_LABEL[s.period] || '') + '</b>') + '</p>'
    + '<h4 class="stop__name">' + esc(s.name || '') + '</h4></div>'
    + '<button class="done-btn js-only" type="button" value="' + esc(key) + '" aria-pressed="false" aria-label="打卡：' + esc(s.name || '') + '">' + icon('check') + '</button></div>'
    + (typeof s.rating === 'number' ? '<p class="rating">' + icon('star') + '<span class="sr">評分 </span>' + s.rating.toFixed(1) + '</p>' : '')
    + text('p', 'stop__review', s.review)
    + (s.needsBooking ? '<p class="badge badge--warn">' + icon('warn') + (s.leadDays > 0 ? '要提前 ' + s.leadDays + ' 天預訂' : '要先預訂') + '</p>' : '')
    + el('ul', 'facts', facts)
    + el('div', 'links', links)
    + '</article></li>';
}

// —— 夾在行程點中間的：餐飲、已訂的班次、今晚住哪 ——

// mapUrl 是這個地方的地圖搜尋，沒有座標也找得到店
function sideHTML(cls, ico, kind, name, mapUrl, more, attrs) {
  return '<li class="side' + (cls ? ' ' + cls : '') + '"' + (attrs || '') + '>' + el('span', 'side__ico', icon(ico)) + '<div class="card card--side">'
    + '<p class="side__kind"><span>' + kind + '</span>' + link('side__map', mapUrl, '地圖') + '</p>'
    + '<h4>' + esc(name || '') + '</h4>' + more + '</div></li>';
}

// 已訂的班次照出發時間排進當天，才不會逛到忘了要去機場
function rideHTML(t, id) {
  var kind = KIND[t.kind] || KIND.other, go = parse.parseRange(t.time);
  return sideHTML('side--ride', kind[0], kind[1] + ' ' + timeHTML(t.time), t.label, '',
    text('p', 'side__note', [t.code, t.note].filter(Boolean).join('・')),
    ' id="' + id + '" data-start="' + go[0] + '" data-end="' + go[1] + '"');
}

function mealHTML(m, mapUrl) {
  var dishes = (m.dishes || []).map(function (d) {
    return '<li><span>' + esc(d.name || '') + '</span>' + text('span', 'price', d.price) + '</li>';
  }).join('');
  return sideHTML('', 'food', esc(m.meal || '用餐') + (m.time ? ' ' + esc(m.time) : ''), m.place, mapUrl,
    text('p', 'side__note', m.hours) + el('ul', 'dishes', dishes) + text('p', 'side__note', m.note));
}

function stayHTML(s, mapUrl) {
  return s ? legHTML(s) + sideHTML('side--stay', 'bed', '今晚住', s.name, mapUrl, text('p', 'side__note', s.note)) : '';
}

var PERIOD_START = { morning: 540, noon: 780, evening: 1080 };

// 把餐飲和已訂的班次插進時間軸：有寫時間照時間，餐飲沒寫就照餐別的常見時間；都沒有就放當天最後
function mergeMeals(slots, meals, rides) {
  var at = 0;
  var stops = slots.map(function (s) {
    var start = parse.parseStart(s.time);
    at = Math.max(at, start === null ? PERIOD_START[s.period] || 0 : start); // 沒寫時間的點不能跑到前一站前面
    return { at: at, slot: s };
  });
  var queue = meals.map(function (m) {
    var range = parse.mealRange(m), win = parse.mealWindow(m.meal);
    return { at: range ? range[0] : win ? win[0] + 60 : Infinity, meal: m };
  }).concat((rides || []).map(function (r) { return { at: parse.parseStart(r.time), ride: r }; })).sort(function (a, b) { return a.at === b.at ? 0 : a.at < b.at ? -1 : 1; });
  var out = [];
  stops.forEach(function (x) {
    while (queue.length && queue[0].at < x.at) out.push(queue.shift());
    out.push(x);
  });
  return out.concat(queue);
}

// —— 單日 ——

function renderDay(trip, index) {
  var day = trip.days[index], slots = day.slots || [];
  var points = map.collectPoints(trip).filter(function (p) { return p.day === index + 1; });
  function pointOf(si) { return points.filter(function (p) { return p.slot === si; })[0]; }

  // 同一個地點全程去兩次以上，打卡的鍵要分得開
  function keyOf(si) {
    var seen = 0;
    trip.days.slice(0, index + 1).forEach(function (d, di) {
      (d.slots || []).forEach(function (s, i) { if (s.name === slots[si].name && (di < index || i <= si)) seen++; });
    });
    return (slots[si].name || '') + (seen > 1 ? '#' + seen : '');
  }

  var tips = (day.tips || []).map(function (t) { return '<li>' + icon('tip') + '<span>' + prose(t) + '</span></li>'; }).join('');
  var alts = (day.alternatives || []).map(function (a) {
    return '<div class="alt">' + text('p', 'alt__label', a.label) + text('p', 'alt__summary', a.summary) + '</div>';
  }).join('');

  // 餐廳和旅館沒有座標，用名字搜；同一天的站（沒有就整趟的第一站）用來判斷該開哪一家地圖
  function mapOf(name) { return name ? map.buildSearchLink(map.placeQuery(trip, name) || name, points[0] || map.collectPoints(trip)[0]) : ''; }

  var rides = ((trip.transport || {}).booked || []).filter(function (t) { return t.date === day.date && parse.parseStart(t.time) !== null; });
  var prev = null, ate = false, ranges = parse.dayRanges(slots);
  var line = mergeMeals(slots, day.dining || [], rides).map(function (x) {
    if (x.meal) { ate = true; return mealHTML(x.meal, mapOf(x.meal.place)); }
    if (x.ride) { prev = null; return rideHTML(x.ride, 'r' + (index + 1) + '-' + (rides.indexOf(x.ride) + 1)); } // 搭完車，下一站就從到站算起
    var si = slots.indexOf(x.slot), p = pointOf(si);
    var html = legHTML(x.slot, prev, ate) + stopHTML(x.slot, stopId(index + 1, si), p && p.n, keyOf(si), p && p.query, ranges[si]);
    if (p) prev = p;
    ate = false;
    return html;
  }).join('') + stayHTML(day.stay, day.stay && mapOf(day.stay.name));

  var route = map.buildDayRoute(points, points.slice(1).map(function (p) { return p.mode; }));
  return '<section class="day ' + dayClass(index) + '" id="day-' + (index + 1) + '" data-date="' + esc(day.date || '') + '">'
    + '<div class="day__head"><p class="day__num">Day ' + (index + 1) + '</p>'
    + '<h3 class="day__date">' + esc(dateLabel(day.date)) + '</h3>'
    + '<p class="day__progress" data-progress hidden></p>'
    + text('p', 'day__theme', day.theme)
    + link('day__route', route, '整天路線', 'route') + '</div>'
    + el('ul', 'day__tips', tips)
    + (alts ? '<div class="alts"><p class="alts__title">也可以這樣排</p>' + alts + '</div>' : '')
    + el('ol', 'line', line) + '</section>';
}

function renderDays(trip) {
  if (!trip.days || !trip.days.length) return '';
  return section('days', '每日行程', '<div class="trip">' + renderMapSection(trip)
    + '<div class="trip__days">' + trip.days.map(function (_, i) { return renderDay(trip, i); }).join('') + '</div></div>');
}

// —— 交通票券 ——

var KIND = {
  flight: ['plane', '航班'], hsr: ['train', '高鐵'], tra: ['train', '台鐵'], train: ['train', '鐵路'],
  bus: ['bus', '客運'], ferry: ['ship', '渡輪'], car: ['car', '租車'], other: ['route', '交通'],
};

function ticketHTML(t, booked) {
  var kind = KIND[t.kind] || KIND.other;
  var brief = /^\s*約?\s*\d{1,2}:\d{2}.{0,10}$/.test(t.time || ''); // 「每半小時一班，末班 21:40」這種整句話，不用大字印
  return '<li class="pass' + (booked ? ' pass--booked' : '') + '"><div class="pass__main">'
    + '<p class="pass__top"><span class="pass__kind">' + icon(kind[0]) + kind[1] + '</span>'
    + (booked ? '<span class="badge badge--ok">已預訂</span>' : '<span class="badge badge--pick">待選・請自行確認</span>') + '</p>'
    + text('p', 'pass__label', t.label)
    + (brief ? el('p', 'pass__time', timeHTML(t.time)) : text('p', 'pass__note', t.time))
    + '</div><div class="pass__stub">'
    + text('p', 'pass__date', t.date ? dateLabel(t.date) : '') + text('p', 'pass__code', t.code) + text('p', 'pass__note', t.note) + actionLink(t.actionLink)
    + '</div></li>';
}

function renderTransport(trip) {
  var tr = trip.transport || {};
  var cards = (tr.booked || []).map(function (t) { return ticketHTML(t, true); })
    .concat((tr.candidates || []).map(function (t) { return ticketHTML(t, false); })).join('');
  return section('transport', '交通票券', el('ul', 'passes', cards));
}

// —— 住宿建議（片區 + 價位） ——

function renderHotels(trip) {
  var html = (trip.hotelAreas || []).map(function (a) {
    var options = (a.options || []).slice().sort(function (x, y) { return (y.booked ? 1 : 0) - (x.booked ? 1 : 0); }).map(function (o) {
      return '<li class="hotel' + (o.booked ? ' hotel--booked' : '') + '"><p class="hotel__top">' + text('span', 'pill', o.tier)
        + (o.booked ? '<span class="badge badge--ok">已預訂</span>' : '') + text('span', 'price', o.priceRange) + '</p>'
        + text('p', 'hotel__name', o.name) + text('p', 'hotel__note', o.note) + actionLink(o.actionLink) + '</li>';
    }).join('');
    return '<div class="area"><h3 class="area__name">' + icon('pin') + esc(a.area || '') + '</h3>'
      + text('p', 'area__reason', a.reason) + el('ul', 'hotels', options) + '</div>';
  }).join('');
  return section('hotels', '住宿建議', html);
}

// —— 預算試算（模型填字串，不自動加總——金額本來就是參考區間） ——

function renderBudget(trip) {
  var b = trip.budget || {};
  var rows = (b.items || []).map(function (x) {
    return '<li><span class="budget__label">' + esc(x.label || '') + '</span>' + text('span', 'price', x.amount) + text('small', '', x.note) + '</li>';
  }).join('');
  if (!rows) return '';
  return section('budget', '預算試算', '<ul class="budget">' + rows
    + (b.total ? '<li class="budget__total"><span class="budget__label">總計</span>' + text('span', 'price', b.total) + '</li>' : '') + '</ul>'
    + text('p', 'fine', b.note));
}

// —— 行前須知 ——

function phoneHTML(x) {
  var tel = String(x.phone || '').replace(/[^\d+*#]/g, '');
  return '<li><span>' + esc(x.name || '') + text('small', '', x.note) + '</span>'
    + (tel ? '<a class="btn btn--line" href="tel:' + tel + '">' + icon('call') + esc(x.phone) + '</a>' : '') + '</li>';
}

function renderPreTrip(trip) {
  var p = trip.preTrip || {}, w = p.weather || {}, abroad = map.isAbroad(map.collectPoints(trip));
  function list(items, fn) { return el('ul', 'plain', (items || []).map(fn).join('')); }
  var packing = Array.isArray(p.packing)
    ? el('ul', 'ticks ticks--plain', p.packing.map(function (x, i) { return checkbox('pack', i, x, '<span class="tick__text">' + esc(x) + '</span>'); }).join(''))
    : text('p', '', p.packing);
  var cards = [
    ['weather', '天氣', text('p', '', w.summary) + text('p', 'alert', w.alerts)],
    ['luggage', '穿搭與打包', packing],
    ['passport', abroad ? '入境與證件' : '證件', text('p', '', p.entry)],
    ['card', abroad ? '支付與換匯' : '付款方式', text('p', '', p.payment)],
    ['phone', '必備 App', list(p.apps, function (a) { return text('li', '', a); })],
    ['alarm', '購票時機', text('p', '', p.ticketTip)],
    ['passes', '交通票券與周遊券', list(p.passes, function (x) {
      return '<li><span>' + esc(x.name || '') + text('small', '', x.note) + '</span>' + text('span', 'price', x.price) + '</li>';
    })],
    ['sos', '緊急聯絡', list(p.emergency, phoneHTML)],
  ].filter(function (c) { return c[2]; }).map(function (c) {
    return '<div class="info"><h3>' + icon(c[0]) + c[1] + '</h3>' + c[2] + '</div>';
  }).join('');
  return section('pretrip', '行前須知', el('div', 'infos', cards));
}

// —— 提醒與來源 ——

function renderTips(trip) {
  return section('tips', '實用提醒', el('ul', 'tips', (trip.tips || []).map(function (t) { return text('li', '', t); }).join('')));
}

// 只在用了第三方官方 skill 時出現
function renderSources(trip) {
  var names = (trip.dataSources || []).filter(function (s) { return s.name; }).map(function (s) {
    return esc(s.name + (s.scope ? '（' + s.scope + '）' : ''));
  });
  return names.length ? '<p class="fine">部分資料來自：' + names.join('、') + '，時效性由各來源負責。</p>' : '';
}

// —— 整頁 ——

function renderNav(trip, parts) {
  var links = parts.map(function (p) {
    if (!p[0] || !p[2]) return '';
    if (p[0] !== 'days') return '<a href="#' + p[0] + '">' + p[1] + '</a>';
    return trip.days.map(function (_, i) { return '<a class="nav__day ' + dayClass(i) + '" href="#day-' + (i + 1) + '">Day ' + (i + 1) + '</a>'; }).join('');
  }).join('');
  return '<nav class="nav" aria-label="頁內導覽"><div class="nav__in">' + links + '</div></nav>';
}

function renderBody(trip) {
  var parts = [
    ['overview', '總覽', renderOverview(trip)],
    ['todo', '待辦', renderChecklist(trip)],
    ['', '', renderDisclaimer(trip)],
    ['days', '', renderDays(trip)],
    ['transport', '交通', renderTransport(trip)],
    ['hotels', '住宿', renderHotels(trip)],
    ['budget', '預算', renderBudget(trip)],
    ['pretrip', '行前', renderPreTrip(trip)],
    ['tips', '提醒', renderTips(trip)],
    ['', '', renderSources(trip)],
  ];
  return '<a class="skip" href="#days">跳到每日行程</a>' + renderHeader(trip) + renderNav(trip, parts)
    + '<main class="wrap">' + parts.map(function (p) { return p[2]; }).join('') + '</main>'
    + '<footer class="foot">此頁由 <a href="https://github.com/sychen6192/travel-plan-tw" target="_blank" rel="noopener">travel-plan-tw</a> 產生。'
    + '內容是 AI 整理的參考資訊，請以官方公告為準。</footer>';
}

module.exports = {
  KIND: KIND,
  esc: esc,
  safeUrl: safeUrl,
  weekdayOf: weekdayOf,
  shortDate: shortDate,
  dateLabel: dateLabel,
  dateRange: dateRange,
  describe: describe,
  renderHeader: renderHeader,
  renderOverview: renderOverview,
  renderChecklist: renderChecklist,
  renderDisclaimer: renderDisclaimer,
  renderRouteSvg: renderRouteSvg,
  renderMapSection: renderMapSection,
  mergeMeals: mergeMeals,
  renderDay: renderDay,
  renderDays: renderDays,
  renderTransport: renderTransport,
  renderHotels: renderHotels,
  renderBudget: renderBudget,
  renderPreTrip: renderPreTrip,
  renderTips: renderTips,
  renderSources: renderSources,
  renderBody: renderBody,
};

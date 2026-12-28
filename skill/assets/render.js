// trip JSON → 各區塊 HTML。只跑在 Node（build 時預渲染），全部是純字串函式，可單元測試。
// 版面與樣式歸 template.html 的 CSS；這裡只產結構。可選欄位缺席就整塊不渲染，不留空殼。

var computeReminders = require('./reminders.js').computeReminders;
var buildDirLink = require('./map.js').buildDirLink;
var icsEngine = require('./ics.js');
var buildICS = icsEngine.buildICS;
// 時間區段解析與 ics.js 共用同一份（同 regex、同「沒寫結束抓一小時」、同跨夜規則）
var timeRangeMinutes = icsEngine.parseRange;

// HTML 跳脫。map.js 也有一份，屬刻意重複——兩檔各自獨立，別合併。
function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 只放行 http(s) 連結，其他（javascript: 等）一律丟棄
function safeUrl(u) {
  return /^https?:\/\//i.test(String(u || '')) ? String(u) : '';
}

var WEEKDAYS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

function weekdayOf(iso) {
  var d = new Date(iso + 'T00:00:00Z');
  return isNaN(d) ? '' : WEEKDAYS[d.getUTCDay()];
}

function shortDate(iso) {
  var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? Number(m[1]) + '/' + Number(m[2]) : String(iso || '');
}

var PERIOD_LABEL = { morning: '上午', noon: '下午', evening: '晚上' };

var KIND_LABEL = {
  flight: '✈️ 航班', hsr: '🚄 高鐵', tra: '🚆 台鐵',
  bus: '🚌 客運', ferry: '⛴️ 渡輪', other: '🚗 交通',
};

function actionLinkHTML(link) {
  if (!link || !safeUrl(link.url)) return '';
  return '<a class="action-btn" href="' + esc(safeUrl(link.url))
    + '" target="_blank" rel="noopener">' + esc(link.label || '前往') + '</a>';
}

// —— 頁首 ——
function renderHeader(trip) {
  var days = trip.days || [];
  var range = '';
  if (trip.startDate && days.length) {
    var last = days[days.length - 1].date || trip.startDate;
    range = esc(shortDate(trip.startDate) + '（' + weekdayOf(trip.startDate).slice(1) + '）－'
      + shortDate(last) + '（' + weekdayOf(last).slice(1) + '）');
  }
  var spots = 0;
  days.forEach(function (d) { spots += (d.slots || []).length; });
  var chips = [];
  if (days.length) chips.push(days.length + ' 天' + (days.length > 1 ? ' ' + (days.length - 1) + ' 夜' : ''));
  if (spots) chips.push(spots + ' 個行程點');
  var ics = buildICS(trip);
  var icsBtn = ics
    ? '<a class="ics-btn" download="' + esc(trip.title || '旅遊行程') + '.ics" href="data:text/calendar;charset=utf-8,'
      + encodeURIComponent(ics) + '">📅 加入行事曆</a>'
    : '';
  return '<header class="hero">'
    + '<p class="hero__kicker">旅遊行程</p>'
    + '<h1 class="hero__title">' + esc(trip.title || '未命名行程') + '</h1>'
    + (range ? '<p class="hero__dates">' + range + '</p>' : '')
    + (chips.length ? '<p class="hero__meta">' + chips.map(function (c) {
        return '<span class="chip">' + esc(c) + '</span>';
      }).join('') + '</p>' : '')
    + icsBtn
    + '</header>';
}

// —— 出發前待辦清單 ——
function renderChecklist(trip) {
  if (!trip.reminders || !trip.reminders.length || !trip.startDate) return '';
  var items = computeReminders(trip.startDate, trip.reminders);
  var lis = items.map(function (r, i) {
    return '<li class="todo__item">'
      + '<input type="checkbox" id="todo-' + i + '" data-todo="' + i + '">'
      + '<label for="todo-' + i + '">'
      + '<span class="todo__deadline">' + esc(shortDate(r.deadline)) + '（' + weekdayOf(r.deadline).slice(1) + '）前</span>'
      + '<span class="todo__label">' + esc(r.item) + '</span>'
      + '<span class="todo__lead">提前 ' + Number(r.leadDays) + ' 天</span>'
      + '</label></li>';
  }).join('');
  return '<section class="sec sec--todo" id="todo"><h2 class="sec__title">出發前待辦</h2>'
    + '<ul class="todo">' + lis + '</ul></section>';
}

// —— 行前須知 ——
function renderPreTrip(trip) {
  var p = trip.preTrip;
  if (!p) return '';
  var cards = [];
  function card(icon, title, bodyHTML) {
    if (!bodyHTML) return;
    cards.push('<div class="info-card"><div class="info-card__head"><span class="info-card__icon">'
      + icon + '</span><h3>' + esc(title) + '</h3></div><div class="info-card__body">' + bodyHTML + '</div></div>');
  }
  if (p.weather) {
    var w = '';
    if (p.weather.summary) w += '<p>' + esc(p.weather.summary) + '</p>';
    if (p.weather.alerts) w += '<p class="info-card__alert">' + esc(p.weather.alerts) + '</p>';
    card('🌤️', '天氣', w);
  }
  if (p.packing) card('🧳', '穿搭與打包', '<p>' + esc(p.packing) + '</p>');
  if (p.entry) card('🛂', '入境與證件', '<p>' + esc(p.entry) + '</p>');
  if (p.payment) card('💳', '支付與換匯', '<p>' + esc(p.payment) + '</p>');
  if (p.apps && p.apps.length) {
    card('📱', '必備 App', '<ul class="plain-list">' + p.apps.map(function (a) {
      return '<li>' + esc(a) + '</li>';
    }).join('') + '</ul>');
  }
  if (p.ticketTip) card('🎟️', '購票時機', '<p>' + esc(p.ticketTip) + '</p>');
  if (p.passes && p.passes.length) {
    card('🎫', '交通票券與周遊券', '<ul class="plain-list">' + p.passes.map(function (x) {
      return '<li>' + esc(x.name || '')
        + (x.price ? '<span class="pass-price">' + esc(x.price) + '</span>' : '')
        + (x.note ? '<br><span class="pass-note">' + esc(x.note) + '</span>' : '') + '</li>';
    }).join('') + '</ul>');
  }
  if (!cards.length) return '';
  return '<section class="sec" id="pretrip"><h2 class="sec__title">行前須知</h2>'
    + '<div class="cards">' + cards.join('') + '</div></section>';
}

// —— 交通票券（航班／高鐵／台鐵／客運…） ——
function transportItemHTML(t, booked) {
  var kind = KIND_LABEL[t.kind] || KIND_LABEL.other;
  return '<div class="tcard' + (booked ? ' tcard--booked' : '') + '">'
    + '<div class="tcard__row"><span class="pill">' + kind + '</span>'
    + (booked
        ? '<span class="badge badge--ok">已預訂</span>'
        : '<span class="badge badge--pick">待選・請自行確認</span>')
    + '</div>'
    + '<p class="tcard__label">' + esc(t.label || '') + '</p>'
    + '<p class="tcard__meta">'
    + (t.code ? '<span>' + esc(t.code) + '</span>' : '')
    + (t.time ? '<span>' + esc(t.time) + '</span>' : '')
    + '</p>'
    + (t.note ? '<p class="tcard__note">' + esc(t.note) + '</p>' : '')
    + actionLinkHTML(t.actionLink)
    + '</div>';
}

function renderTransport(trip) {
  var tr = trip.transport;
  if (!tr || (!(tr.booked || []).length && !(tr.candidates || []).length)) return '';
  var html = '';
  if ((tr.booked || []).length) {
    html += '<div class="cards">' + tr.booked.map(function (t) { return transportItemHTML(t, true); }).join('') + '</div>';
  }
  if ((tr.candidates || []).length) {
    html += '<div class="cards">' + tr.candidates.map(function (t) { return transportItemHTML(t, false); }).join('') + '</div>';
  }
  return '<section class="sec" id="transport"><h2 class="sec__title">交通票券</h2>' + html + '</section>';
}

// —— 住宿建議（片區 + 價位） ——
function renderHotels(trip) {
  var areas = trip.hotelAreas;
  if (!areas || !areas.length) return '';
  var html = areas.map(function (a) {
    var opts = (a.options || []).map(function (o) {
      return '<div class="hotel">'
        + '<div class="tcard__row"><span class="pill pill--tier">' + esc(o.tier || '') + '</span></div>'
        + '<p class="tcard__label">' + esc(o.name || '') + '</p>'
        + (o.priceRange ? '<p class="tcard__meta"><span>' + esc(o.priceRange) + '</span></p>' : '')
        + (o.note ? '<p class="tcard__note">' + esc(o.note) + '</p>' : '')
        + actionLinkHTML(o.actionLink)
        + '</div>';
    }).join('');
    return '<div class="area"><h3 class="area__name">📍 ' + esc(a.area || '') + '</h3>'
      + (a.reason ? '<p class="area__reason">' + esc(a.reason) + '</p>' : '')
      + '<div class="cards">' + opts + '</div></div>';
  }).join('');
  return '<section class="sec" id="hotels"><h2 class="sec__title">住宿建議</h2>' + html + '</section>';
}

// —— 預算試算（模型填字串，不自動加總——金額本來就是參考區間） ——
function renderBudget(trip) {
  var b = trip.budget;
  if (!b || !b.items || !b.items.length) return '';
  var rows = b.items.map(function (x) {
    return '<li class="budget__row"><span class="budget__label">' + esc(x.label || '') + '</span>'
      + (x.note ? '<span class="budget__note">' + esc(x.note) + '</span>' : '')
      + '<span class="budget__amount">' + esc(x.amount || '') + '</span></li>';
  }).join('');
  return '<section class="sec" id="budget"><h2 class="sec__title">預算試算</h2>'
    + '<ul class="budget">' + rows
    + (b.total ? '<li class="budget__row budget__row--total"><span class="budget__label">總計</span>'
        + '<span class="budget__amount">' + esc(b.total) + '</span></li>' : '')
    + '</ul>'
    + (b.note ? '<p class="budget__foot">' + esc(b.note) + '</p>' : '')
    + '</section>';
}

// —— 免責聲明 ——
function renderDisclaimer(trip) {
  if (!trip.disclaimer) return '';
  return '<aside class="disclaimer" id="disclaimer">⚠️ ' + esc(trip.disclaimer) + '</aside>';
}

// —— 離線示意動線圖：座標正規化成 SVG（等距圓柱投影，經度按緯度餘弦修正比例） ——
function renderRouteSvg(points) {
  if (!points.length) return '';
  var W = 600, H = 380, P = 46;
  var rad = Math.PI / 180;
  var lats = points.map(function (p) { return p.lat; });
  var lngs = points.map(function (p) { return p.lng; });
  var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
  var minLng = Math.min.apply(null, lngs), maxLng = Math.max.apply(null, lngs);
  var kx = Math.cos(((minLat + maxLat) / 2) * rad);
  var w = Math.max((maxLng - minLng) * kx, 1e-6), h = Math.max(maxLat - minLat, 1e-6);
  var scale = Math.min((W - 2 * P) / w, (H - 2 * P) / h);
  var ox = (W - w * scale) / 2, oy = (H - h * scale) / 2;
  var xy = points.map(function (p) {
    return [ox + (p.lng - minLng) * kx * scale, oy + (maxLat - p.lat) * scale];
  });
  var path = xy.map(function (c) { return c[0].toFixed(1) + ',' + c[1].toFixed(1); }).join(' ');
  var pins = xy.map(function (c, i) {
    return '<g><title>' + esc(points[i].name || '') + '</title>'
      + '<circle cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="13" fill="var(--accent)" stroke="var(--bg-card)" stroke-width="2"/>'
      + '<text x="' + c[0].toFixed(1) + '" y="' + (c[1] + 4.5).toFixed(1) + '" text-anchor="middle" font-size="12" font-weight="700" fill="var(--accent-ink)">' + (i + 1) + '</text></g>';
  }).join('');
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="行程動線示意圖" xmlns="http://www.w3.org/2000/svg">'
    + (xy.length > 1 ? '<polyline points="' + path + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="6 7" opacity="0.7"/>' : '')
    + pins + '</svg>';
}

function collectPoints(trip) {
  var pts = [];
  (trip.days || []).forEach(function (d) {
    (d.slots || []).forEach(function (s) {
      if (typeof s.lat === 'number' && typeof s.lng === 'number') {
        pts.push({ lat: s.lat, lng: s.lng, name: s.name || '', time: s.time || '' });
      }
    });
  });
  return pts;
}

// —— 互動地圖（容器；初始化在頁面端讀 trip-data 執行，離線退到預渲染的 SVG 示意圖） ——
function renderMapSection(trip) {
  var pts = collectPoints(trip);
  if (!pts.length) return '';
  return '<section class="sec" id="map-sec"><h2 class="sec__title">行程地圖</h2>'
    + '<div class="map-wrap"><div id="map"></div>'
    + '<div class="map-fallback" hidden>' + renderRouteSvg(pts)
    + '<p class="map-fallback__note">目前離線——這是依座標畫的示意動線，編號對應每日行程；連線後重新整理會載入完整地圖。</p></div></div>'
    + '<p class="map-note">點地圖上的編號可開導航與兩點間路線；地圖需連線，離線時顯示示意動線圖。</p></section>';
}

// —— 單一行程點卡片 ——
// id：「日索引-點索引」，給打卡與旅途中模式；prev：上一個有座標的點，給兩點間路線連結
function slotHTML(s, id, prev) {
  var photo = safeUrl(s.photo);
  var kv = [];
  if (s.openingHours) kv.push(['🕐', s.openingHours]);
  if (s.closedDays) kv.push(['🚫', s.closedDays]);
  if (s.ticketPrice) kv.push(['🎫', s.ticketPrice]);
  if (s.transport && s.transport.mode) {
    kv.push(['🚏', [s.transport.mode, s.transport.fare, s.transport.duration]
      .filter(Boolean).join('・')]);
  }
  if (s.seasonal) kv.push(['🌸', s.seasonal]);
  var range = timeRangeMinutes(s.time);
  var dirLink = (prev && typeof s.lat === 'number' && typeof s.lng === 'number')
    ? '<a class="kv-link" href="' + esc(buildDirLink(prev.lat, prev.lng, s.lat, s.lng))
      + '" target="_blank" rel="noopener">🗺️ 上一站到這裡的路線</a>'
    : '';
  return '<article class="slot-card" data-slot="' + esc(id || '') + '"'
    + (range ? ' data-start="' + range[0] + '" data-end="' + range[1] + '"' : '') + '>'
    + '<div class="ph">'
    + '<span class="ph__name">' + esc(s.name || '') + '</span>'
    + (photo ? '<img src="' + esc(photo) + '" alt="' + esc(s.name || '') + '" loading="lazy" onerror="this.style.display=\'none\'">' : '')
    + '</div>'
    + '<div class="slot-card__body">'
    + '<div class="slot-card__head">'
    + '<h4>' + esc(s.name || '') + '</h4>'
    + (typeof s.rating === 'number' ? '<span class="rating">★ ' + esc(s.rating.toFixed(1)) + '</span>' : '')
    + '<button class="done-btn" type="button" data-done="' + esc(id || '') + '" aria-label="打卡：這站完成了" title="打卡：這站完成了">✓</button>'
    + '</div>'
    + (s.time ? '<p class="slot-card__time">' + esc(s.time) + '</p>' : '')
    + (s.review ? '<p class="slot-card__review">' + esc(s.review) + '</p>' : '')
    + (kv.length ? '<ul class="kv">' + kv.map(function (x) {
        return '<li><span class="kv__ico">' + x[0] + '</span>' + esc(x[1]) + '</li>';
      }).join('') + '</ul>' : '')
    + dirLink
    + (s.needsBooking ? '<span class="badge badge--warn">⚠️ 建議提前 ' + Number(s.leadDays || 0) + ' 天預訂</span>' : '')
    + (s.transport ? actionLinkHTML(s.transport.actionLink) : '')
    + '</div></article>';
}

// —— 單日（時間軸 + 當日提醒 + 二選一 + 餐飲） ——
function renderDay(day, index) {
  var head = '<div class="day__head">'
    + '<span class="day__num">Day ' + (index + 1) + '</span>'
    + '<h3 class="day__date">' + esc(shortDate(day.date)) + '（' + weekdayOf(day.date).slice(1) + '）</h3>'
    + '<span class="day__progress" data-progress hidden></span>'
    + (day.theme ? '<p class="day__theme">' + esc(day.theme) + '</p>' : '')
    + '</div>';

  var tips = (day.tips && day.tips.length)
    ? '<div class="day__tips">' + day.tips.map(function (t) {
        return '<p>💡 ' + esc(t) + '</p>';
      }).join('') + '</div>'
    : '';

  var alts = (day.alternatives && day.alternatives.length)
    ? '<div class="alts"><p class="alts__title">當日二選一</p><div class="cards">'
      + day.alternatives.map(function (a) {
          return '<div class="alt"><p class="alt__label">' + esc(a.label || '') + '</p>'
            + (a.summary ? '<p class="alt__summary">' + esc(a.summary) + '</p>' : '') + '</div>';
        }).join('')
      + '</div></div>'
    : '';

  var prevCoord = null;
  var slots = (day.slots || []).map(function (s, si) {
    var html = '<div class="tl__slot">'
      + '<span class="pill pill--period">' + (PERIOD_LABEL[s.period] || '') + '</span>'
      + slotHTML(s, index + '-' + si, prevCoord)
      + '</div>';
    if (typeof s.lat === 'number' && typeof s.lng === 'number') prevCoord = { lat: s.lat, lng: s.lng };
    return html;
  }).join('');

  var dining = (day.dining && day.dining.length)
    ? '<div class="meals">' + day.dining.map(function (m) {
        var dishes = (m.dishes || []).map(function (d) {
          return '<li>' + esc(d.name || '') + (d.price ? '<span class="dish-price">' + esc(d.price) + '</span>' : '') + '</li>';
        }).join('');
        return '<div class="meal"><div class="meal__head"><span class="pill">🍜 ' + esc(m.meal || '餐') + '</span>'
          + '<h4>' + esc(m.place || '') + '</h4></div>'
          + (m.hours ? '<p class="meal__hours">' + esc(m.hours) + '</p>' : '')
          + (dishes ? '<ul class="meal__dishes">' + dishes + '</ul>' : '')
          + '</div>';
      }).join('') + '</div>'
    : '';

  return '<section class="day" data-date="' + esc(day.date || '') + '">' + head + tips + alts
    + (slots ? '<div class="tl">' + slots + '</div>' : '')
    + dining + '</section>';
}

function renderDays(trip) {
  if (!trip.days || !trip.days.length) return '';
  return '<section class="sec" id="days"><h2 class="sec__title">每日行程</h2>'
    + trip.days.map(renderDay).join('') + '</section>';
}

// —— 全程實用提醒 ——
function renderTips(trip) {
  if (!trip.tips || !trip.tips.length) return '';
  return '<section class="sec" id="tips"><h2 class="sec__title">實用提醒</h2>'
    + '<ul class="tips-list">' + trip.tips.map(function (t) {
      return '<li>' + esc(t) + '</li>';
    }).join('') + '</ul></section>';
}

// —— 資料來源註記（只在用了第三方官方 skill 時出現） ——
function renderSources(trip) {
  if (!trip.dataSources || !trip.dataSources.length) return '';
  return '<p class="sources">部分資料來自：' + trip.dataSources.map(function (s) {
    return esc(s.name + (s.scope ? '（' + s.scope + '）' : ''));
  }).join('、') + '，時效性由各來源負責。</p>';
}

function renderBody(trip) {
  return renderHeader(trip)
    + renderChecklist(trip)
    + renderPreTrip(trip)
    + renderTransport(trip)
    + renderHotels(trip)
    + renderBudget(trip)
    + renderDisclaimer(trip)
    + renderMapSection(trip)
    + renderDays(trip)
    + renderTips(trip)
    + renderSources(trip)
    + '<footer class="foot">此頁由 travel-plan-tw 產生・內容為 AI 整理的參考資訊，請以官方公告為準</footer>';
}

module.exports = {
  esc: esc,
  safeUrl: safeUrl,
  weekdayOf: weekdayOf,
  shortDate: shortDate,
  renderHeader: renderHeader,
  renderChecklist: renderChecklist,
  renderPreTrip: renderPreTrip,
  renderTransport: renderTransport,
  renderHotels: renderHotels,
  renderBudget: renderBudget,
  renderDisclaimer: renderDisclaimer,
  renderMapSection: renderMapSection,
  renderRouteSvg: renderRouteSvg,
  collectPoints: collectPoints,
  timeRangeMinutes: timeRangeMinutes,
  renderDay: renderDay,
  renderDays: renderDays,
  renderTips: renderTips,
  renderSources: renderSources,
  renderBody: renderBody,
};

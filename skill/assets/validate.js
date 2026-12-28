// 契約機械檢核：trip 資料結構 + 成品 HTML 是否符合 references/page-contract.md。
// 只驗「機械可判定」的事（欄位缺漏、座標越界／離群、必要區塊標記）；美感與文案不歸它管。
// ERROR 必須修，WARNING 供人工判斷。CLI：node validate.js <成品.html 或 trip.json>

var THEMES = ['tea', 'ocean', 'forest', 'sunset', 'night', 'blossom'];

// —— 行程邏輯檢核的解析器（機械可判定才動手，解析不了就跳過不誤殺） ——

var ZH_DAY_IDX = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };
var ZH_DAY_NAME = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

// 從片段擷取星期集合，支援「週一至週五」這類範圍（循環展開）
function expandDaySeg(seg) {
  var s = String(seg).replace(/週|禮拜|星期|每/g, '');
  s = s.replace(/([一二三四五六日天])\s*[至到\-–~]\s*([一二三四五六日天])/g, function (_, a, b) {
    var ai = ZH_DAY_IDX[a], bi = ZH_DAY_IDX[b], out = [];
    for (var i = ai; ; i = (i + 1) % 7) { out.push('日一二三四五六'[i]); if (i === bi) break; }
    return out.join('');
  });
  var days = [];
  for (var i = 0; i < s.length; i++) {
    if (ZH_DAY_IDX[s[i]] !== undefined && days.indexOf(ZH_DAY_IDX[s[i]]) === -1) days.push(ZH_DAY_IDX[s[i]]);
  }
  return days;
}

// 「週二休」「週一至週三公休」→ {closed:[…]}；「只開週四、六、日」→ {open:[…]}；
// 解析不了（如「除夕休」「全年無休」）回 null。
function parseWeekdaySpec(str) {
  if (!str) return null;
  var s = String(str);
  // 帶限定詞的公休（「12 月第一個週三」「隔週二」「不定休」）語意比「每週」窄，
  // 機械展開成每週必誤殺——照紅線跳過不判。
  if (/第\s*[一二三四五12345]\s*個|隔週|單週|雙週|每月|不定休|國定假日|連假/.test(s)) return null;
  var mo = s.match(/只(?:開|營業)([^。;；]*)/);
  if (mo) {
    var d = expandDaySeg(mo[1]);
    if (d.length) return { open: d };
  }
  var mc = s.match(/([週禮拜星期][^。;；]*?)(?:固定)?(?:公休|休)/);
  if (mc) {
    var d2 = expandDaySeg(mc[1]);
    if (d2.length) return { closed: d2 };
  }
  return null;
}

// 日期星期 vs 公休描述：撞到公休日回衝突訊息，否則 null
function weekdayConflict(dateISO, spec) {
  var d = new Date(dateISO + 'T00:00:00Z');
  if (isNaN(d) || !spec) return null;
  var w = d.getUTCDay();
  if (spec.closed && spec.closed.indexOf(w) !== -1) return ZH_DAY_NAME[w] + '公休';
  if (spec.open && spec.open.indexOf(w) === -1) return ZH_DAY_NAME[w] + '沒有營業';
  return null;
}

// 「08:30–21:30」「05:00–12:30、17:00–22:30」→ [[分,分],…]；跨夜（22:00–02:00）自動 +24h
function parseTimeRanges(str) {
  var out = [], re = /(\d{1,2}):(\d{2})\s*[–\-~〜到至]\s*(\d{1,2}):(\d{2})/g, m;
  while ((m = re.exec(String(str || '')))) {
    var a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
    if (b <= a) b += 1440;
    out.push([a, b]);
  }
  return out;
}

function parseStartMinute(str) {
  var m = /(\d{1,2}):(\d{2})/.exec(String(str || ''));
  return m ? +m[1] * 60 + +m[2] : null;
}

function rangesOverlap(v, o) {
  return v[0] <= o[1] && v[1] >= o[0];
}

function haversineKm(lat1, lng1, lat2, lng2) {
  var R = 6371, rad = Math.PI / 180;
  var dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  var s1 = Math.sin(dLat / 2), s2 = Math.sin(dLng / 2);
  var a = s1 * s1 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * s2 * s2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function validateTrip(trip) {
  var errors = [];
  var warnings = [];
  if (!trip || typeof trip !== 'object') {
    return { errors: ['trip 不是物件'], warnings: [] };
  }
  if (!trip.title) errors.push('缺 trip.title');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trip.startDate || '')) {
    errors.push('trip.startDate 須為 YYYY-MM-DD，目前是：' + trip.startDate);
  }
  if (!trip.disclaimer || String(trip.disclaimer).length < 20) {
    errors.push('缺 trip.disclaimer（要涵蓋全部資訊的免責聲明）');
  }
  if (trip.theme && THEMES.indexOf(trip.theme) === -1) {
    warnings.push('trip.theme「' + trip.theme + '」不在內建主題清單，build 會改用標題雜湊選');
  }
  if (!trip.preTrip) warnings.push('缺 trip.preTrip（行前須知）');
  if (!trip.tips || !trip.tips.length) warnings.push('缺 trip.tips（實用提醒）');
  if (!trip.hotelAreas || !trip.hotelAreas.length) warnings.push('缺 trip.hotelAreas（住宿建議）');
  if (!trip.transport) warnings.push('缺 trip.transport（交通票券）');

  (trip.reminders || []).forEach(function (r, i) {
    if (!r.item || typeof r.leadDays !== 'number') {
      errors.push('reminders[' + i + '] 要有 item 與數字 leadDays');
    }
  });

  if (!Array.isArray(trip.days) || !trip.days.length) {
    errors.push('trip.days 缺漏或是空的');
    return { errors: errors, warnings: warnings };
  }

  var lats = [], lngs = [];
  trip.days.forEach(function (day, di) {
    var dateOk = /^\d{4}-\d{2}-\d{2}$/.test(day.date || '');
    if (!dateOk) errors.push('days[' + di + '].date 須為 YYYY-MM-DD');
    var prevStart = null, prevCoord = null;
    (day.slots || []).forEach(function (s, si) {
      var at = 'days[' + di + '].slots[' + si + ']';
      if (!s.name) errors.push(at + ' 缺 name');

      // 公休日撞期：頁面自己寫「週X休」卻把人排週X去，是自我矛盾 → ERROR
      if (dateOk && s.closedDays) {
        var c = weekdayConflict(day.date, parseWeekdaySpec(s.closedDays));
        if (c) errors.push(at + ' 「' + s.name + '」排在 ' + day.date + '，但 closedDays 寫「' + s.closedDays + '」（當天' + c + '）');
      }

      // 時間軸順序：同一天開始時間必須遞增
      var start = parseStartMinute(s.time);
      if (start !== null) {
        if (prevStart !== null && start < prevStart) {
          errors.push(at + ' 「' + s.name + '」時間 ' + s.time + ' 比前一個行程點還早，時間軸亂了');
        }
        prevStart = start;
      }

      // 營業時間撞期：排訪時段與所有營業時段完全不相交才報（部分重疊不報，保留提早排隊彈性）
      var open = parseTimeRanges(s.openingHours);
      var visit = parseTimeRanges(s.time);
      if (!visit.length && start !== null) visit = [[start, start]];
      if (open.length && visit.length) {
        var hit = open.some(function (o) {
          return visit.some(function (v) {
            return rangesOverlap(v, o) || rangesOverlap([v[0] + 1440, v[1] + 1440], o);
          });
        });
        if (!hit) errors.push(at + ' 「' + s.name + '」排訪 ' + s.time + '，但營業時間是 ' + s.openingHours + '，完全對不上');
      }

      if (typeof s.lat !== 'number' || typeof s.lng !== 'number') {
        errors.push(at + ' 缺數字 lat/lng');
        return;
      }
      // 越界通常是經緯度寫反（例如 lat: 121.5）
      if (s.lat < -90 || s.lat > 90) errors.push(at + ' lat 越界（是不是跟 lng 寫反了？）：' + s.lat);
      if (s.lng < -180 || s.lng > 180) errors.push(at + ' lng 越界：' + s.lng);
      lats.push(s.lat); lngs.push(s.lng);

      // 步行距離合理性：隱含時速 >6 km/h 或無時長但超過 2 公里 → WARNING（啟發式，不是鐵證）
      if (prevCoord && s.transport && /步行|走路/.test(String(s.transport.mode || ''))) {
        var km = haversineKm(prevCoord.lat, prevCoord.lng, s.lat, s.lng);
        var mm = /(\d+)\s*分/.exec(String(s.transport.duration || ''));
        if (mm && km / (+mm[1] / 60) > 6) {
          warnings.push(at + ' 「' + s.name + '」離上一點約 ' + km.toFixed(1) + ' 公里，寫步行 ' + mm[1] + ' 分鐘走不到，請確認交通方式');
        } else if (!mm && km > 2) {
          warnings.push(at + ' 「' + s.name + '」離上一點約 ' + km.toFixed(1) + ' 公里，用步行有點遠，請確認');
        }
      }
      prevCoord = { lat: s.lat, lng: s.lng };

      if (s.needsBooking && typeof s.leadDays !== 'number') {
        errors.push(at + ' needsBooking 是 true 但缺數字 leadDays');
      }
    });
    if (!day.slots || !day.slots.length) warnings.push('days[' + di + '] 沒有任何行程點');

    // 餐廳公休撞期：dining.hours 常寫「…，週二休」
    (day.dining || []).forEach(function (mItem, mi) {
      if (!dateOk || !mItem.hours) return;
      var mc = weekdayConflict(day.date, parseWeekdaySpec(mItem.hours));
      if (mc) errors.push('days[' + di + '].dining[' + mi + '] 「' + mItem.place + '」排在 ' + day.date + '，但營業描述寫「' + mItem.hours + '」（當天' + mc + '）');
    });
  });

  // 離群偵測：跟中位數差超過 3°（約 300 公里）多半是查錯城市或數量級寫錯
  function median(arr) {
    var a = arr.slice().sort(function (x, y) { return x - y; });
    return a[Math.floor(a.length / 2)];
  }
  if (lats.length >= 3) {
    var mLat = median(lats), mLng = median(lngs);
    trip.days.forEach(function (day, di) {
      (day.slots || []).forEach(function (s, si) {
        if (typeof s.lat !== 'number' || typeof s.lng !== 'number') return;
        if (Math.abs(s.lat - mLat) > 3 || Math.abs(s.lng - mLng) > 3) {
          warnings.push('days[' + di + '].slots[' + si + '] 「' + s.name
            + '」座標疑似離群（跟行程中位點差超過 3°），請再確認：' + s.lat + ',' + s.lng);
        }
      });
    });
  }
  return { errors: errors, warnings: warnings };
}

// 從成品 HTML 取出內嵌的 trip JSON（<script id="trip-data" type="application/json">）。
// 迭代修改行程時就是改這塊 JSON 再重跑 build，不要反向解析畫好的 DOM。
function extractTripData(html) {
  var m = String(html).match(/<script[^>]*id="trip-data"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return null; }
}

function validateHTML(html) {
  var errors = [];
  var warnings = [];
  var s = String(html);
  var checks = [
    ['id="trip-data"', '缺內嵌 trip JSON（<script id="trip-data" type="application/json">）'],
    ['initTravelMap', 'map.js 引擎沒內聯進頁面（缺 initTravelMap）'],
    ['data-theme="', '缺 data-theme 主題屬性'],
  ];
  checks.forEach(function (c) {
    if (s.indexOf(c[0]) === -1) errors.push(c[1]);
  });
  if (!/leaflet/i.test(s)) errors.push('沒引入 Leaflet CSS/JS');
  if (s.indexOf('@media') === -1) errors.push('缺響應式 @media 斷點');
  if (s.indexOf('object-fit') === -1) warnings.push('沒看到 object-fit（圖片防變形），請確認');
  if (/<img\s(?![^>]*onerror)/.test(s)) warnings.push('有 <img> 沒掛 onerror 降級，離線或圖掛時會出現破圖');
  if (s.indexOf('trip-data') !== -1 && !extractTripData(s)) {
    errors.push('trip-data 區塊存在但 JSON 解析失敗');
  }
  var trip = extractTripData(s);
  if (trip && trip.disclaimer) {
    // 免責聲明全文要出現在內文（不能只藏在 JSON 裡）：JSON 之外至少再出現一次
    var probe = String(trip.disclaimer).slice(0, 15);
    var first = s.indexOf(probe);
    var second = s.indexOf(probe, first + 1);
    if (second === -1) warnings.push('免責聲明疑似只在 trip-data JSON 裡、沒渲染進內文，請確認');
  }
  return { errors: errors, warnings: warnings };
}

// 一次跑全：HTML 標記 + 內嵌 trip 結構
function validateAll(html) {
  var h = validateHTML(html);
  var trip = extractTripData(html);
  if (trip) {
    var t = validateTrip(trip);
    h.errors = h.errors.concat(t.errors);
    h.warnings = h.warnings.concat(t.warnings);
  }
  return h;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    validateTrip: validateTrip,
    validateHTML: validateHTML,
    extractTripData: extractTripData,
    validateAll: validateAll,
    parseWeekdaySpec: parseWeekdaySpec,
    weekdayConflict: weekdayConflict,
    parseTimeRanges: parseTimeRanges,
    haversineKm: haversineKm,
  };
  // CLI：吃 .html（全驗）或 .json（只驗 trip 結構）
  if (require.main === module) {
    var fs = require('fs');
    var file = process.argv[2];
    if (!file) { console.error('用法：node validate.js <成品.html 或 trip.json>'); process.exit(2); }
    var content = fs.readFileSync(file, 'utf8');
    var out;
    if (/\.json$/i.test(file)) {
      try { out = validateTrip(JSON.parse(content)); }
      catch (e) { out = { errors: ['JSON 解析失敗：' + e.message], warnings: [] }; }
    } else {
      out = validateAll(content);
    }
    out.errors.forEach(function (e) { console.error('✗ ERROR   ' + e); });
    out.warnings.forEach(function (w) { console.warn('! WARNING ' + w); });
    if (!out.errors.length) {
      console.log('✓ 契約檢核通過' + (out.warnings.length ? '（有 ' + out.warnings.length + ' 條 WARNING 請自行判斷）' : ''));
    }
    process.exit(out.errors.length ? 1 : 0);
  }
}

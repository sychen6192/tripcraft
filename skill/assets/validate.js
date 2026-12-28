// 檢核：trip 資料與成品 HTML 是否符合 references/page-contract.md，以及行程自己有沒有打架。
// ERROR＝頁面會壞或自我矛盾，必須修；WARNING＝啟發式提醒，供人判斷。看不懂的字串一律跳過，不誤殺。
// CLI：node validate.js <成品.html 或 trip.json>

var parse = require('./parse.js');
var clock = parse.clock;
var schema = require('./schema.js');
var map = require('./map.js');
var ics = require('./ics.js');
var load = require('./load.js');
var checkWording = require('./wording.js').checkWording;
var photos = require('./photos.js');
var computeReminders = require('./reminders.js').computeReminders;

function haversineKm(lat1, lng1, lat2, lng2) {
  var R = 6371, rad = Math.PI / 180;
  var dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  var s1 = Math.sin(dLat / 2), s2 = Math.sin(dLng / 2);
  var a = s1 * s1 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * s2 * s2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function hasCoord(s) { return typeof s.lat === 'number' && typeof s.lng === 'number'; }

// 走過每個行程點：fn(slot, 位置標示, day, 當天第幾個)
function eachSlot(t, fn) {
  (t.days || []).forEach(function (day, di) {
    (day.slots || []).forEach(function (s, si) {
      fn(s, 'days[' + di + '].slots[' + si + ']「' + (s.name || '') + '」', day, si);
    });
  });
}

// —— 整趟 ——

var ZH_NUM = { '一': 1, '二': 2, '兩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };

// 標題寫的天數；只認「3 天」「三天兩夜」「一日遊」「5 日 4 夜」，「10 月 5 日」是日期不是天數
function titleDays(title) {
  var m = /(\d+|[一二兩三四五六七八九十])\s*(?:天|日遊|日\s*[\d一二兩三四五六七八九]\s*夜)/.exec(title || '');
  return m ? ZH_NUM[m[1]] || +m[1] : null;
}

function checkTrip(t, out, opts) {
  var days = t.days || [];
  if (t.disclaimer && t.disclaimer.length < 20) out.errors.push('disclaimer 太短：要講清楚整頁資訊都是 AI 整理的參考、以官方公告為準');
  if (t.theme && schema.THEMES.indexOf(t.theme) === -1) {
    out.warnings.push('theme「' + t.theme + '」不是內建主題（' + schema.THEMES.join('、') + '），build 會自動挑一個');
  }
  if (!days.length) { out.errors.push('days 是空的，至少要有一天'); return; }

  if (t.startDate && days[0].date && t.startDate !== days[0].date) {
    out.errors.push('startDate 是 ' + t.startDate + '，days[0].date 卻是 ' + days[0].date + '；兩個要同一天，不然待辦截止日整批算錯');
  }
  days.forEach(function (d, i) {
    if (d.timezone && !ics.isTimezone(d.timezone)) badZone('days[' + i + '].timezone', d.timezone);
    var prev = i && days[i - 1].date;
    if (!prev || !d.date) return;
    var gap = parse.daysBetween(prev, d.date);
    if (gap <= 0) out.errors.push('days[' + i + '].date（' + d.date + '）沒有比前一天（' + prev + '）晚');
    else if (gap > 1) out.warnings.push('days[' + i + ']（' + d.date + '）和前一天之間少了 ' + (gap - 1) + ' 天，漏了嗎？');
  });
  function badZone(at, tz) { out.errors.push(at + '「' + tz + '」不是 IANA 時區名稱，要像 Asia/Tokyo、Europe/Paris'); }
  if (t.timezone && !ics.isTimezone(t.timezone)) badZone('timezone', t.timezone);

  var n = titleDays(t.title);
  if (n && n !== days.length) out.warnings.push('標題寫 ' + n + ' 天，days 卻有 ' + days.length + ' 天');
  if (opts.today && t.startDate && t.startDate < opts.today) out.warnings.push('出發日 ' + t.startDate + ' 已經過了，確認年份沒寫錯');

  var abroad = map.isAbroad(map.collectPoints(t));
  if (abroad && !ics.timezoneOf(t, days[0]) && !out.errors.some(function (e) { return e.indexOf('IANA') !== -1; })) {
    out.warnings.push('出國行程沒寫 timezone，匯入行事曆的時間會差幾小時；補上當地的 IANA 時區，例如 "timezone": "Europe/Paris"');
  }
  if (abroad && !(t.preTrip && t.preTrip.entry)) out.warnings.push('出國行程沒寫 preTrip.entry（簽證、入境表單、護照效期）');

  var nights = days.slice(0, -1);
  var slept = nights.every(function (d) { return d.stay; }); // 每晚都有著落（一日遊也算），就不用再推薦住宿
  [['destination', '沒有它，地圖連結只能釘座標，開不到店家頁'],
    ['researchedAt', '讀的人不知道資料是哪天查的'],
    ['preTrip', '行前須知'], ['transport', '怎麼去、怎麼回'], ['tips', '實用提醒']]
    .concat(slept ? [] : [['hotelAreas', '住宿建議；已經訂好的寫在 days[].stay']])
    .forEach(function (x) {
      if (!t[x[0]] || t[x[0]].length === 0) out.warnings.push('沒寫 ' + x[0] + '（' + x[1] + '）');
    });
}

// —— 公休與營業時間 ——

// 日期星期 vs 公休描述：對不上回說明，否則 null
function weekdayConflict(dateISO, spec) {
  var w = parse.weekdayIndex(dateISO);
  if (!spec || w === null) return null;
  var name = parse.DAY_NAME[w];
  if (spec.closed && spec.closed.indexOf(w) !== -1) return name + '公休';
  if (spec.open && spec.open.indexOf(w) === -1) return name + '沒有營業';
  if (spec.listed && spec.listed.indexOf(w) === -1) return '營業資訊沒有列到' + name;
  return null;
}

// 明講那天公休是 ERROR；有國定假日例外、或只是沒列到，留給人判斷
function checkClosed(out, at, date, texts) {
  texts.some(function (text) {
    var spec = parse.parseWeekdaySpec(text), c = weekdayConflict(date, spec);
    if (!c) return false;
    var soft = spec.listed || spec.holidayException;
    out[soft ? 'warnings' : 'errors'].push(at + ' 排在 ' + date + '，但資料寫「' + text + '」（當天' + c + '）'
      + (spec.holidayException ? '；若那天是國定假日可忽略' : soft ? '；確認當天有沒有開' : '。先重查營業日，資料可能過期了；真的沒開就換一天或換一個點'));
    return true;
  });
}

function overlap(a, b) { return a[0] < b[1] && a[1] > b[0]; }

// 排訪時段 vs 當天營業時段：完全對不上是 ERROR，早到半小時以上或待到打烊後是提醒
function checkOpen(out, at, date, time, hours) {
  var visit = parse.parseRange(time);
  var open = parse.hoursOn(hours, parse.weekdayIndex(date)).sort(function (a, b) { return a[0] - b[0]; });
  if (!visit || !open.length) return;
  // 凌晨 00:30 的行程，要跟「18:00–02:00」這種開到隔天的時段比
  if (!open.some(function (o) { return overlap(visit, o); })) visit = [visit[0] + 1440, visit[1] + 1440];
  var hit = open.filter(function (o) { return overlap(visit, o); });
  if (!hit.length) {
    out.errors.push(at + ' 排 ' + time + '，但營業時間是 ' + hours + '，完全對不上。只在外面看看的話拿掉 openingHours，寫進說明');
    return;
  }
  var last = hit[hit.length - 1][1];
  if (visit[0] < hit[0][0] - 30) out.warnings.push(at + ' ' + clock(visit[0]) + ' 就到，但 ' + clock(hit[0][0]) + ' 才開');
  if (visit[1] > last + 5 && parse.parseTimeRanges(time).length) out.warnings.push(at + ' 排到 ' + clock(visit[1]) + '，但 ' + clock(last) + ' 就打烊');
}

// —— 每日時間軸 ——

var PERIOD = { morning: [0, 780], noon: [630, 1110], evening: [960, 1800] };
// 直線距離除以交通時間，超過這個時速就到不了
var MAX_KMH = { walking: 6, bicycling: 25, driving: 110, transit: 320 };

function checkTimeline(t, out) {
  var prev, ranges, booked = (t.transport || {}).booked || [];
  // 兩站中間搭了一段已訂的車或飛機，距離就跟這段交通方式無關
  function rode(day, from, to) {
    return booked.some(function (x) {
      var go = x.date === day.date ? parse.parseStart(x.time) : null;
      return go !== null && from && to && go >= from[0] && go <= to[0];
    });
  }
  eachSlot(t, function (s, at, day, si) {
    if (!si) { prev = null; ranges = parse.dayRanges(day.slots); }
    if (s.period && !PERIOD[s.period]) out.errors.push(at + ' period 要寫 morning、noon 或 evening，現在是「' + s.period + '」');
    if (day.date) {
      checkClosed(out, at, day.date, [s.closedDays, s.openingHours]);
      checkOpen(out, at, day.date, s.time, s.openingHours);
    }

    var range = ranges[si], tr = s.transport || {};
    if (range) {
      var span = PERIOD[s.period];
      if (span && (range[0] < span[0] || range[0] >= span[1])) out.warnings.push(at + ' period 寫 ' + s.period + '，時間卻是 ' + s.time);
      if (prev && prev.range) {
        var need = parse.parseDurationMinutes(tr.duration), gap = range[0] - prev.range[1];
        if (range[0] < prev.range[0]) out.errors.push(at + ' 時間 ' + s.time + ' 比前一個行程點還早，時間軸亂了');
        else if (prev.ends && gap < 0) out.warnings.push(at + ' 和上一站「' + prev.name + '」重疊 ' + -gap + ' 分鐘');
        else if (prev.ends && need !== null && gap < need) out.warnings.push(at + ' 從' + (tr.from || '上一站') + '過來要 ' + need + ' 分鐘，離上一站結束只有 ' + gap + ' 分鐘');
      }
    }

    var elsewhere = tr.from && prev && tr.from !== prev.name; // 從飯店、車站出發的，不是從上一站
    if (prev && prev.coord && hasCoord(s) && !elsewhere && !rode(day, prev.range, range)) {
      var km = haversineKm(prev.coord.lat, prev.coord.lng, s.lat, s.lng);
      var how = map.travelModeOf(tr.mode), min = parse.parseDurationMinutes(tr.duration, true);
      var cant = how === 'walking' ? '走不到' : '到不了';
      if (how && min && km / (min / 60) > MAX_KMH[how]) {
        out.warnings.push(at + ' 離上一站直線約 ' + km.toFixed(1) + ' 公里，寫' + tr.mode + ' ' + min + ' 分鐘' + cant + '，確認交通方式或座標；不是從上一站出發就補上 transport.from');
      } else if (how === 'walking' && !min && km > 2) {
        out.warnings.push(at + ' 離上一站直線約 ' + km.toFixed(1) + ' 公里，用走的有點遠');
      }
    }
    prev = {
      name: s.name, range: range || (prev && prev.range), coord: hasCoord(s) ? s : prev && prev.coord,
      ends: range ? parse.parseTimeRanges(s.time).length > 0 : prev && prev.ends,
    };
  });
}

function checkDining(t, out) {
  (t.days || []).forEach(function (day, di) {
    if (!day.date) return;
    var starts = parse.dayRanges(day.slots || []).filter(Boolean), first = starts.length ? starts[0][0] : null;
    (day.dining || []).forEach(function (m, mi) {
      var at = 'days[' + di + '].dining[' + mi + ']「' + (m.place || '') + '」';
      checkClosed(out, at, day.date, [m.hours]);
      if (m.time) return checkOpen(out, at, day.date, m.time, m.hours);
      var win = parse.mealWindow(m.meal), open = parse.hoursOn(m.hours, parse.weekdayIndex(day.date));
      if (win && open.length && !open.some(function (o) { return overlap(win, o); })) {
        out.warnings.push(at + ' 寫' + m.meal + '，但營業時間是 ' + m.hours);
      } else if (win && win[1] <= 660 && first > 360 && open.length && !open.some(function (o) { return o[0] < first; })) {
        // 沒寫時間的早餐會排在第一站前面（render.js 的 mergeMeals），店要比第一站早開才吃得到
        out.warnings.push(at + ' 寫早餐，但 ' + clock(open[0][0]) + ' 才開，第一站 ' + clock(first) + ' 就開始了');
      }
    });
  });
}

// 已經訂好的班次動不了，行程要讓它：該出發了還排在逛，或還沒到就開始
function checkRides(t, out) {
  ((t.transport || {}).booked || []).forEach(function (x) {
    var go = parse.parseStart(x.time), ride = parse.parseTimeRanges(x.time)[0];
    if (go === null || x.kind === 'car') return;
    eachSlot(t, function (s, at, day) {
      var early = x.kind === 'flight' && !/機場|空港|航廈|airport/i.test(s.name || '') ? 60 : 0; // 起飛前一小時還沒到機場，肯定來不及
      var stop = day.date === x.date && parse.parseRange(s.time);
      // 去程跨過換日線時，當地時間反而比起飛早，沒辦法這樣比
      if (!stop || (day === t.days[0] && ride && ride[1] > 1440)) return;
      var ends = parse.parseTimeRanges(s.time).length ? stop[1] : stop[0];
      if (stop[0] < go && ends > go - early) out.warnings.push(at + ' 排到 ' + clock(ends) + '，但「' + x.label + '」' + clock(go) + ' 就出發');
      else if (ride && ride[1] <= 1440 && stop[0] >= go && stop[0] < ride[1]) out.warnings.push(at + ' ' + clock(stop[0]) + ' 就開始，但「' + x.label + '」' + clock(ride[1]) + ' 才到');
    });
  });
}

// —— 座標、評分、照片 ——

// 只是經過或回去休息的地方，沒有營業時間可查，硬要寫只會逼人亂填
var PASSING = /站$|車站|機場|航廈|碼頭|轉運|飯店|旅館|民宿|酒店|hotel|租車|取車|還車|退房|入住/i;

function decimals(n) { return (String(n).split('.')[1] || '').length; }

function checkPlaces(t, out) {
  var seen = [], noHours = [], noDays = [], noCredit = [], foreign = [];
  function note(list, name) { if (name && list.indexOf(name) === -1) list.push(name); }
  (t.days || []).forEach(function (day) {
    (day.dining || []).forEach(function (m) { if (m.hours && !parse.saysWhichDays(m.hours)) note(noDays, m.place); });
  });
  eachSlot(t, function (s, at) {
    if (s.rating !== undefined && (s.rating < 0 || s.rating > 5)) out.errors.push(at + ' rating 用 5 分制，現在是 ' + s.rating);
    var hours = [s.openingHours, s.closedDays].filter(Boolean).join('，');
    if (!PASSING.test(s.name || '') && !parse.saysWhichDays(hours)) note(hours ? noDays : noHours, s.name);
    if (s.photo && !photos.photoOf(s)) out.errors.push(at + ' photo 要是 https 網址或「File:Commons檔名」，現在是「' + s.photo.slice(0, 40) + '」');
    else if (s.photo && !photos.fileOf(s.photo)) foreign.push(s.name);
    else if (s.photo && !s.photoCredit) noCredit.push(s.name);
    if (!hasCoord(s)) return;
    // 越界通常是經緯度寫反（例如 lat: 121.5）
    if (s.lat < -90 || s.lat > 90) { out.errors.push(at + ' lat 越界（是不是跟 lng 寫反了？）：' + s.lat); return; }
    if (s.lng < -180 || s.lng > 180) { out.errors.push(at + ' lng 越界：' + s.lng); return; }
    if (decimals(s.lat) < 3 && decimals(s.lng) < 3) out.warnings.push(at + ' 座標 ' + s.lat + ',' + s.lng + ' 太粗，可能差到一公里，補到小數四位');
    var twin = seen.filter(function (x) { return x.s.lat === s.lat && x.s.lng === s.lng && x.s.name !== s.name; })[0];
    if (twin) out.warnings.push('「' + twin.s.name + '」和「' + s.name + '」座標一模一樣，其中一個多半抄錯了');
    seen.push({ s: s, at: at });
  });

  // 離群：離行程裡最近的另一點都超過 300 公里，多半是查錯城市。用最近鄰而不是中心點，環島與東京大阪才不會誤報
  if (seen.length >= 3) seen.forEach(function (x, i) {
    var near = Math.min.apply(null, seen.map(function (y, j) {
      return i === j ? Infinity : haversineKm(x.s.lat, x.s.lng, y.s.lat, y.s.lng);
    }));
    if (near > 300) out.warnings.push(x.at + ' 座標離群：離其他點最近也有 ' + Math.round(near) + ' 公里，確認沒查錯城市（' + x.s.lat + ',' + x.s.lng + '）');
  });

  if (noHours.length) out.warnings.push('沒寫 openingHours 或 closedDays：' + noHours.join('、') + '。查一下；真的沒有限制就寫「全天開放」');
  if (noDays.length) out.warnings.push('沒寫哪天公休：' + noDays.join('、') + '。查一下排的那天有沒有開；沒有公休就寫「無休」，查不到就寫「公休待確認」');
  if (noCredit.length) out.warnings.push('Wikimedia 照片沒寫 photoCredit（作者與授權）：' + noCredit.join('、') + '。多數授權要求標示，跑 photos.js 會自動補');
  if (foreign.length) out.warnings.push('照片不是來自 Wikimedia Commons：' + foreign.join('、') + '。確認有授權才能放進頁面');
}

// —— 交通票券與待辦 ——

function checkTickets(t, out) {
  var tr = t.transport || {}, days = t.days || [];
  var first = days.length && days[0].date, last = days.length && days[days.length - 1].date;
  ['booked', 'candidates'].forEach(function (key) {
    (tr[key] || []).forEach(function (x, i) {
      var at = 'transport.' + key + '[' + i + ']「' + (x.label || '') + '」';
      if (schema.KINDS.indexOf(x.kind) === -1) {
        out.warnings.push(at + (x.kind ? ' kind「' + x.kind + '」認不得' : ' 沒寫 kind') + '，頁面只會標「交通」。選一個：' + schema.KINDS.join('、'));
      }
      if (!x.date) {
        if (key === 'booked') out.warnings.push(at + ' 沒寫 date，不會進行事曆');
      } else if (first && last && (x.date < parse.addDays(first, -1) || x.date > parse.addDays(last, 1))) {
        out.warnings.push(at + ' 日期 ' + x.date + ' 不在行程期間（' + first + ' 到 ' + last + '）');
      }
    });
  });
}

// 待辦裡有沒有提到這個地點：名字裡任三個連續的字出現過就算（「首里城正殿」對得上「首里城時段票」）
function mentions(items, name) {
  var n = Math.min(3, name.length);
  for (var i = 0; i + n <= name.length; i++) {
    var bit = name.slice(i, i + n);
    if (items.some(function (r) { return String(r.item || '').indexOf(bit) !== -1; })) return true;
  }
  return false;
}

// 高鐵、台鐵在搭車日的 28 天前開放訂票，但每週五會一次開放到四週後的週日，所以週六、週日的票早一兩天就開賣
function checkRailOpening(r, at, t, out) {
  if (!r.opens || !/高鐵|台鐵|臺鐵/.test(r.item || '')) return;
  if (!r.date && /回程|返程/.test(r.item) && !/去程|來回/.test(r.item) && t.days.length > 1) {
    out.warnings.push(at + ' 是回程票，補上 date（搭車那天），開賣日才不會從出發日算');
    return;
  }
  var ride = r.date || t.startDate, w = parse.weekdayIndex(ride), days = { 6: 29, 0: 30 }[w] || 28;
  if (w === null) return;
  if (r.leadDays !== days) {
    out.warnings.push(at + ' 搭車日 ' + ride + '（' + parse.DAY_NAME[w] + '）的票在 ' + parse.addDays(ride, -days)
      + (days > 28 ? '（週五）就跟週末一起開放' : ' 開放') + '，leadDays 要寫 ' + days + '；連假另有公告就照公告');
  } else if (!r.time) out.warnings.push(at + ' 半夜零點就開賣，補上 "time": "00:00"，行事曆才會在前一晚提醒');
}

function checkTodos(t, out, opts) {
  var items = t.reminders || [], days = t.days || [];
  items.forEach(function (r, i) {
    var at = 'reminders[' + i + ']「' + (r.item || '') + '」';
    if (r.leadDays !== undefined && !(r.leadDays >= 0 && r.leadDays <= 730 && r.leadDays % 1 === 0)) {
      out.errors.push('reminders[' + i + '].leadDays 要是 0 到 730 的整數，現在是 ' + r.leadDays);
    }
    // 「先註冊好會員，隔天零點就開賣」「確認門票哪天開賣」說的不是開賣那一刻，不算
    if (!r.opens && /(開賣|開搶|搶票|開放(訂|預|購).{0,2})$/.test(r.item || '') && !/就開|註冊|會員|哪天|何時|時候|幾點/.test(r.item)) {
      out.warnings.push(at + ' 寫的是開賣日，補上 "opens": true，頁面和行事曆才會說「開放」，不然會變成「最晚這天」');
    }
    if (r.time && parse.parseStart(r.time) === null) out.warnings.push(at + ' time「' + r.time + '」看不懂，要寫成 10:00 這樣的台灣時間');
    if (r.date && days.length && (r.date < parse.addDays(days[0].date, -1) || r.date > parse.addDays(days[days.length - 1].date, 1))) {
      out.warnings.push(at + ' date 寫 ' + r.date + '，不在行程期間。date 是用到那張票的日子，不是要處理的日子');
    } else if (days.length) checkRailOpening(r, at, t, out);
  });
  if (opts.today && t.startDate >= opts.today) computeReminders(t.startDate, items).forEach(function (r) {
    if (!r.opens && r.deadline < opts.today) {
      out.warnings.push('待辦「' + r.item + '」的截止日 ' + r.deadline + ' 已經過了，改成現在還做得到的事，或拿掉並告訴使用者');
    }
  });
  eachSlot(t, function (s, at) {
    if (!s.needsBooking) return;
    if (typeof s.leadDays !== 'number') out.errors.push(at + ' needsBooking 是 true 但缺數字 leadDays');
    if (s.name && !mentions(items, s.name)) out.warnings.push(at + ' 要提前預訂，但 reminders 沒提到它，使用者會漏掉');
  });
}

function checkText(t, out) {
  var hits = checkWording(t);
  if (hits.length) out.warnings.push('用語不是台灣講法：' + hits.map(function (h) { return h.found + '→' + h.use; }).join('、') + '（引用原文名稱可忽略）');
}

// opts.today（YYYY-MM-DD）給了才會檢查「已經過期」的事；CLI 會帶今天
function validateTrip(trip, opts) {
  var shape = schema.checkShape(trip);
  var out = { errors: shape.errors, warnings: shape.warnings };
  [checkTrip, checkTimeline, checkRides, checkDining, checkPlaces, checkTickets, checkTodos, checkText].forEach(function (check) {
    check(shape.clean, out, opts || {});
  });
  return out;
}

// —— 成品 HTML ——

function validateHTML(html) {
  var errors = [], warnings = [], s = String(html);
  [['id="trip-data"', '缺內嵌 trip JSON（<script id="trip-data" type="application/json">）'],
    ['initTravelMap', 'map.js 引擎沒內聯進頁面（缺 initTravelMap）'],
    ['data-theme="', '缺 data-theme 主題屬性'],
    ['@media', '缺響應式 @media 斷點'],
  ].forEach(function (c) { if (s.indexOf(c[0]) === -1) errors.push(c[1]); });
  if (!/leaflet/i.test(s)) errors.push('沒引入 Leaflet');
  if (s.indexOf('object-fit') === -1) warnings.push('沒看到 object-fit（圖片防變形），請確認');
  if (/<img\s(?![^>]*onerror)/.test(s)) warnings.push('有 <img> 沒掛 onerror 降級，離線或圖掛時會出現破圖');
  var trip = load.extractTripData(s);
  if (!trip && s.indexOf('id="trip-data"') !== -1) errors.push('trip-data 區塊存在但 JSON 解析失敗');
  if (trip && trip.disclaimer) {
    // 免責聲明要出現在內文，不能只藏在 JSON 裡：JSON 之外至少再出現一次
    var probe = String(trip.disclaimer).slice(0, 15), first = s.indexOf(probe);
    if (s.indexOf(probe, first + 1) === -1) warnings.push('免責聲明疑似只在 trip-data JSON 裡、沒渲染進內文，請確認');
  }
  return { errors: errors, warnings: warnings };
}

// 一次跑全：HTML 標記 + 內嵌 trip 資料
function validateAll(html, opts) {
  var h = validateHTML(html), trip = load.extractTripData(html);
  if (!trip) return h;
  var t = validateTrip(trip, opts);
  return { errors: h.errors.concat(t.errors), warnings: h.warnings.concat(t.warnings) };
}

// 印出結果，回傳有沒有 ERROR。build.js 也用這支，兩邊的輸出才會一致
function report(out) {
  out.errors.forEach(function (e) { console.error('✗ ERROR   ' + e); });
  out.warnings.forEach(function (w) { console.error('! WARNING ' + w); });
  return out.errors.length > 0;
}

function localToday() {
  var d = new Date();
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}

module.exports = {
  validateTrip: validateTrip,
  validateHTML: validateHTML,
  validateAll: validateAll,
  extractTripData: load.extractTripData,
  weekdayConflict: weekdayConflict,
  haversineKm: haversineKm,
  report: report,
  localToday: localToday,
};

if (require.main === module) {
  var file = process.argv[2];
  if (!file) { console.error('用法：node validate.js <成品.html 或 trip.json>'); process.exit(2); }
  var result, opts = { today: localToday() };
  try {
    result = /\.html?$/i.test(file) && require('fs').existsSync(file)
      ? validateAll(require('fs').readFileSync(file, 'utf8'), opts)
      : validateTrip(load.loadTrip(file), opts);
  } catch (e) { result = { errors: [e.message], warnings: [] }; }
  var failed = report(result);
  if (!failed) console.log('✓ 檢核通過' + (result.warnings.length ? '，另有 ' + result.warnings.length + ' 條 WARNING 要逐條看過' : ''));
  process.exitCode = failed ? 1 : 0;
}

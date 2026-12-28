// 行事曆引擎：trip → RFC 5545 ICS 文字。只跑在 Node（build 時），純函式可測。
// 收四種事件：有時間的行程點、有時間的餐廳、已訂且有日期的交通、出發前待辦。

var crypto = require('crypto');
var parse = require('./parse.js');
var map = require('./map.js');
var computeReminders = require('./reminders.js').computeReminders;

function icsEscape(s) {
  return String(s)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

// RFC 5545 行超過 75 位元組要折行（續行以一個空白開頭）。中文一字 3 位元組，要按位元組算；
// 用 Array.from 逐碼點走，emoji 才不會被切成半個。
function foldLine(line) {
  var out = [], cur = '', curBytes = 0, limit = 73;
  Array.from(line).forEach(function (ch) {
    var b = Buffer.byteLength(ch, 'utf8');
    if (curBytes + b > limit) { out.push(cur); cur = ' '; curBytes = 1; limit = 72; }
    cur += ch; curBytes += b;
  });
  out.push(cur);
  return out.join('\r\n');
}

// —— 時區 ——

function isTimezone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return !!tz; } catch (e) { return false; }
}

// 那一天用的時區：當天寫的 > 全程寫的 > 從座標推。都沒有（或寫錯）回空字串
function timezoneOf(trip, day) {
  var tz = (day && day.timezone) || trip.timezone || map.inferTimezone(map.collectPoints(trip));
  return isTimezone(tz) ? tz : '';
}

// 某個 UTC 時刻在 tz 比 UTC 快幾毫秒
function offsetAt(utcMs, tz) {
  var p = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(utcMs)).forEach(function (x) { p[x.type] = +x.value; });
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utcMs;
}

// 當地日期＋分鐘數 → ICS 時間。有時區就換成 UTC（結尾 Z），各家行事曆才會在當地顯示對的時間；
// 沒時區只好給浮動時間——Google 匯入時會當成行事曆自己的時區，所以 validate 會催著補 timezone。
function toDT(dateISO, minutes, tz) {
  var ms = Date.parse(dateISO + 'T00:00:00Z') + minutes * 60000;
  if (tz) {
    var guess = ms - offsetAt(ms, tz);
    ms -= offsetAt(guess, tz); // 換日光節約的那天，第一次猜的位移可能差一小時，再校一次
  }
  return new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '').replace('Z', tz ? 'Z' : '');
}

function dateOnly(iso) { return iso.replace(/-/g, ''); }

// —— 組事件 ——

function alarm(trigger, text) {
  return ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape(text), 'TRIGGER:' + trigger, 'END:VALARM'];
}

function buildICS(trip) {
  var events = [], seen = {};
  // 取查核日或出發日當 DTSTAMP，同一份資料每次 build 都一樣
  var stamp = toDT([trip.researchedAt, trip.startDate].filter(parse.isISODate)[0] || '1970-01-01', 0) + 'Z';

  // UID 由「哪趟行程的哪件事」決定、不看日期時間：改時間後重新匯入是更新同一筆，兩趟行程也不會互相蓋掉
  function uid(kind, name) {
    var key = [trip.title, trip.startDate, kind, name].join('|');
    seen[key] = (seen[key] || 0) + 1;
    return crypto.createHash('sha1').update(key + '|' + seen[key]).digest('hex').slice(0, 20) + '@travel-plan-tw';
  }
  function add(kind, name, summary, when, more) {
    events.push(['BEGIN:VEVENT', 'UID:' + uid(kind, name), 'DTSTAMP:' + stamp]
      .concat(when, 'SUMMARY:' + icsEscape(summary), more || [], 'END:VEVENT'));
  }
  function timed(dateISO, range, tz) {
    return ['DTSTART:' + toDT(dateISO, range[0], tz), 'DTEND:' + toDT(dateISO, range[1], tz)];
  }
  function allDay(dateISO) {
    return ['DTSTART;VALUE=DATE:' + dateOnly(dateISO), 'DTEND;VALUE=DATE:' + dateOnly(parse.addDays(dateISO, 1)), 'TRANSP:TRANSPARENT'];
  }
  function describe(parts) {
    var text = parts.filter(Boolean).join('\n');
    return text ? ['DESCRIPTION:' + icsEscape(text)] : [];
  }
  function localTime(time, tz) { return tz && tz !== 'Asia/Taipei' ? '當地時間 ' + time : ''; }

  // 開賣搶票，當天早上才提醒就太晚了。知道幾點開賣：排成那個時間的事件，半小時前響（零點開賣的會在前一晚 23:30 響）；
  // 不知道幾點：前一晚九點和當天早上九點各響一次。出發前人在台灣，時間一律當台灣時間
  computeReminders(trip.startDate, trip.reminders).forEach(function (r) {
    if (r.opens && r.time) {
      var open = parse.parseStart(r.time), name = '開放訂票：' + r.item;
      add('todo', r.item, name, timed(r.deadline, [open, open + 15], 'Asia/Taipei'), alarm('-PT30M', name));
      return;
    }
    var text = (r.opens ? '今天開放：' : '最晚今天' + (r.time ? ' ' + r.time : '') + '：') + r.item;
    add('todo', r.item, text, allDay(r.deadline), (r.opens ? alarm('-PT3H', '明天開放：' + r.item) : []).concat(alarm('PT9H', text)));
  });

  ((trip.transport && trip.transport.booked) || []).forEach(function (t) {
    if (!parse.isISODate(t.date)) return;
    var name = [t.label, t.code].filter(Boolean).join(' ');
    var day = (trip.days || []).filter(function (d) { return d.date === t.date; })[0];
    var tz = timezoneOf(trip, day), range = parse.parseRange(t.time);
    // 飛機和船可能跨時區，起訖各是哪裡的時間資料裡沒有；換算錯會害人錯過班機，所以放全日事件、時間原樣寫出來
    var crosses = /^(flight|ferry)$/.test(t.kind) && tz !== 'Asia/Taipei';
    if (range && tz && !crosses) {
      add('ticket', t.label, name, timed(t.date, range, tz), describe([t.note, localTime(t.time, tz)]).concat(alarm('-PT2H', name)));
    } else {
      var label = name + (t.time ? '（' + t.time + (crosses ? ' 各地當地時間' : '') + '）' : '');
      add('ticket', t.label, label, allDay(t.date), describe([t.note]).concat(alarm('-PT4H', label)));
    }
  });

  (trip.days || []).forEach(function (day) {
    if (!parse.isISODate(day.date)) return;
    var tz = timezoneOf(trip, day);
    var ranges = parse.dayRanges(day.slots || []);
    (day.slots || []).forEach(function (s, i) {
      var range = ranges[i];
      if (!range || !s.name) return;
      var hasCoord = typeof s.lat === 'number' && typeof s.lng === 'number';
      var tr = s.transport || {};
      var more = describe([
        s.review, localTime(s.time, tz),
        tr.mode ? '交通：' + (tr.from ? '從' + tr.from + '過去，' : '') + [tr.mode, tr.fare, tr.duration].filter(Boolean).join('・') : '',
        s.ticketPrice ? '門票：' + s.ticketPrice : '',
        hasCoord ? '導航：' + map.buildNavLink(s.lat, s.lng, s.name) : '',
      ]);
      if (hasCoord) more.push('GEO:' + s.lat + ';' + s.lng, 'LOCATION:' + icsEscape(map.placeQuery(trip, s.name) || s.name || ''));
      add('slot', s.name, s.name || '', timed(day.date, range, tz), more);
    });
    (day.dining || []).forEach(function (m) {
      var range = parse.mealRange(m);
      if (!range || !m.place) return;
      add('meal', m.place, (m.meal ? m.meal + '：' : '') + m.place, timed(day.date, range, tz),
        describe([m.note, localTime(m.time, tz)]).concat('LOCATION:' + icsEscape(map.placeQuery(trip, m.place) || m.place || '')));
    });
  });

  if (!events.length) return null;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//travel-plan-tw//ZH-TW', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + icsEscape(trip.title || '旅遊行程')]
    .concat(events.reduce(function (a, b) { return a.concat(b); }, []), 'END:VCALENDAR')
    .map(foldLine).join('\r\n') + '\r\n';
}

module.exports = {
  buildICS: buildICS,
  icsEscape: icsEscape,
  foldLine: foldLine,
  isTimezone: isTimezone,
  timezoneOf: timezoneOf,
};

// 行事曆引擎：trip → RFC 5545 ICS 文字。只跑在 Node（build 時），純函式可測。
// 只收有可解析時間的行程點；用浮動時間（不帶時區），跨國旅行匯入後就是當地時間，最符合直覺。

function icsEscape(s) {
  return String(s)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

// RFC 5545 行超過 75 位元組要折行（續行以一個空白開頭）。中文一字 3 位元組，要按位元組算。
function foldLine(line) {
  var out = [], cur = '', curBytes = 0, limit = 73;
  for (var i = 0; i < line.length; i++) {
    var ch = line[i];
    var b = Buffer.byteLength(ch, 'utf8');
    if (curBytes + b > limit) { out.push(cur); cur = ' '; curBytes = 1; limit = 72; }
    cur += ch; curBytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

function toDT(dateISO, minutes) {
  var h = Math.floor(minutes / 60) % 24, m = minutes % 60;
  var d = new Date(dateISO + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + Math.floor(minutes / 1440)); // 跨夜順延到隔天
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  return '' + d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate())
    + 'T' + pad(h) + pad(m) + '00';
}

function parseRange(str) {
  var m = /(\d{1,2}):(\d{2})(?:\s*[–\-~〜到至]\s*(\d{1,2}):(\d{2}))?/.exec(String(str || ''));
  if (!m) return null;
  var a = +m[1] * 60 + +m[2];
  var b = m[3] ? +m[3] * 60 + +m[4] : a + 60; // 沒寫結束就抓一小時
  if (b <= a) b += 1440;
  return [a, b];
}

// 回傳完整 VCALENDAR 字串；一個有時間的行程點都沒有就回 null
function buildICS(trip) {
  var events = [];
  var stamp = toDT(trip.startDate || '1970-01-01', 0) + 'Z'; // 取出發日當 DTSTAMP，build 結果可重現
  (trip.days || []).forEach(function (day, di) {
    (day.slots || []).forEach(function (s, si) {
      var r = parseRange(s.time);
      if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(day.date || '')) return;
      var desc = [s.review, s.transport && s.transport.mode
        ? '交通：' + [s.transport.mode, s.transport.fare, s.transport.duration].filter(Boolean).join('・') : '',
        s.ticketPrice ? '門票：' + s.ticketPrice : ''].filter(Boolean).join('\n');
      var lines = [
        'BEGIN:VEVENT',
        'UID:' + di + '-' + si + '@travel-plan-tw',
        'DTSTAMP:' + stamp,
        'DTSTART:' + toDT(day.date, r[0]),
        'DTEND:' + toDT(day.date, r[1]),
        'SUMMARY:' + icsEscape(s.name || ''),
      ];
      if (desc) lines.push('DESCRIPTION:' + icsEscape(desc));
      if (typeof s.lat === 'number' && typeof s.lng === 'number') {
        lines.push('GEO:' + s.lat + ';' + s.lng);
        lines.push('LOCATION:' + icsEscape(s.name || ''));
      }
      lines.push('END:VEVENT');
      events.push(lines);
    });
  });
  if (!events.length) return null;
  var all = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//travel-plan-tw//ZH-TW',
    'X-WR-CALNAME:' + icsEscape(trip.title || '旅遊行程')]
    .concat(events.reduce(function (a, b) { return a.concat(b); }, []))
    .concat(['END:VCALENDAR']);
  return all.map(foldLine).join('\r\n') + '\r\n';
}

module.exports = {
  buildICS: buildICS,
  icsEscape: icsEscape,
  foldLine: foldLine,
  parseRange: parseRange,
};

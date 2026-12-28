// trip.json 的欄位與型別——references/page-contract.md 的機器可讀版，兩邊要一起改（test/contract.test.js 會對）。
// 記號：s 字串、n 數字、b 布林、d 日期 YYYY-MM-DD、u http(s) 網址、l 字串或字串陣列；結尾 ! 是必填。
// 陣列寫 [項目規格]，物件照巢狀寫。

var THEMES = ['tea', 'ocean', 'forest', 'sunset', 'night', 'blossom'];

// 票券種類。圖示和叫法在 render.js
var KINDS = ['flight', 'hsr', 'tra', 'train', 'bus', 'ferry', 'car', 'other'];

var LINK = { label: 's', url: 'u!' };

// 怎麼移動：上一站到這站，或晚上回住的地方
var LEG = { from: 's', mode: 's', fare: 's', duration: 's', actionLink: LINK };

var TICKET = { kind: 's', label: 's!', date: 'd', code: 's', time: 's', note: 's', actionLink: LINK };

var SLOT = {
  period: 's!', name: 's!', time: 's', lat: 'n!', lng: 'n!',
  photo: 's', photoCredit: 's', rating: 'n', review: 's',
  openingHours: 's', closedDays: 's', ticketPrice: 's', officialUrl: 'u',
  transport: LEG,
  seasonal: 's', needsBooking: 'b', leadDays: 'n',
};

var TRIP = {
  title: 's!', destination: 's', startDate: 'd!', timezone: 's', theme: 's', researchedAt: 'd',
  preTrip: {
    weather: { summary: 's', alerts: 's' },
    packing: 'l', entry: 's', payment: 's', apps: ['s'], ticketTip: 's',
    passes: [{ name: 's!', price: 's', note: 's' }],
    emergency: [{ name: 's!', phone: 's!', note: 's' }],
  },
  transport: { booked: [TICKET], candidates: [TICKET] },
  hotelAreas: [{
    area: 's!', reason: 's',
    options: [{ tier: 's', name: 's!', priceRange: 's', note: 's', booked: 'b', actionLink: LINK }],
  }],
  budget: { items: [{ label: 's!', amount: 's!', note: 's' }], total: 's', note: 's' },
  disclaimer: 's!',
  dataSources: [{ name: 's!', scope: 's' }],
  tips: ['s'],
  reminders: [{ item: 's!', leadDays: 'n!', date: 'd', time: 's', opens: 'b' }],
  days: [{
    date: 'd!', theme: 's', timezone: 's', tips: ['s'],
    alternatives: [{ label: 's!', summary: 's' }],
    slots: [SLOT],
    dining: [{
      meal: 's', place: 's!', time: 's', hours: 's', note: 's',
      dishes: [{ name: 's!', price: 's' }],
    }],
    stay: { name: 's!', note: 's', transport: LEG },
  }],
};

var isISODate = require('./parse.js').isISODate;

var TYPE = {
  s: { name: '字串', ok: function (v) { return typeof v === 'string'; } },
  n: { name: '數字', ok: function (v) { return typeof v === 'number' && isFinite(v); } },
  b: { name: 'true／false', ok: function (v) { return typeof v === 'boolean'; } },
  d: { name: '存在的日期 YYYY-MM-DD', ok: isISODate },
  u: { name: 'http(s) 網址', ok: function (v) { return typeof v === 'string' && /^https?:\/\/\S+$/i.test(v); } },
  l: { name: '字串或字串陣列', ok: function (v) {
    return typeof v === 'string' || (Array.isArray(v) && v.every(function (x) { return typeof x === 'string'; }));
  } },
};

function brief(v) {
  var s = typeof v === 'string' ? '「' + v + '」' : String(JSON.stringify(v));
  return s.length > 40 ? s.slice(0, 40) + '…' : s;
}

function editDistance(a, b) {
  var row = [];
  for (var j = 0; j <= b.length; j++) row[j] = j;
  for (var i = 1; i <= a.length; i++) {
    var diag = row[0];
    row[0] = i;
    for (j = 1; j <= b.length; j++) {
      var up = row[j];
      row[j] = Math.min(up + 1, row[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return row[b.length];
}

// 意思對、名字不對的常見寫法。同一個字在不同層要對到不同欄位，所以給候選清單，挑那一層有的
var ALIAS = {
  hours: ['openingHours'], openinghours: ['hours'], closed: ['closedDays', 'hours'], closeddays: ['hours'],
  price: ['ticketPrice', 'priceRange', 'amount'], ticket: ['ticketPrice'], image: ['photo'], img: ['photo'],
  description: ['review', 'summary', 'note'], desc: ['review', 'summary', 'note'], note: ['review'], comment: ['review'],
  latitude: ['lat'], longitude: ['lng'], lon: ['lng'], website: ['officialUrl'], url: ['officialUrl'],
  name: ['place', 'label', 'area'], restaurant: ['place'], title: ['name', 'label', 'theme'], tel: ['phone'],
  menu: ['dishes'], hotel: ['stay'], accommodation: ['stay'], meals: ['dining'], food: ['dining'], spots: ['slots'],
};

// 拼錯的欄位（opening_hours、openingHour）不會報錯，只會在頁面上默默消失，所以要猜出原本想寫哪個
function suggest(key, known) {
  var norm = function (k) { return k.toLowerCase().replace(/[_\-\s]/g, ''); };
  var alias = (ALIAS[norm(key)] || []).filter(function (a) { return known.indexOf(a) !== -1; })[0];
  if (alias) return alias;
  var best = null, bestD = Math.max(1, Math.floor(norm(key).length / 3)) + 1;
  known.forEach(function (k) {
    var d = editDistance(norm(key), norm(k));
    if (d < bestD) { best = k; bestD = d; }
  });
  return best;
}

// 邊走邊檢查，回傳只留型別正確欄位的副本；陣列長度不變（壞掉的項目換成空物件），索引才對得上原檔
function walk(v, spec, path, out) {
  if (typeof spec === 'string') {
    var t = TYPE[spec[0]];
    if (t.ok(v)) return v;
    out.errors.push(path + ' 要是' + t.name + '，現在是 ' + brief(v));
    return undefined;
  }
  if (Array.isArray(spec)) {
    if (!Array.isArray(v)) { out.errors.push(path + ' 要是陣列，現在是 ' + brief(v)); return undefined; }
    return v.map(function (x, i) {
      var c = walk(x, spec[0], path + '[' + i + ']', out);
      return c === undefined ? (typeof spec[0] === 'string' ? '' : {}) : c;
    });
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    out.errors.push((path || '最外層') + ' 要是物件 {' + Object.keys(spec).slice(0, 4).join(', ') + '…}，現在是 ' + brief(v));
    return undefined;
  }
  var pre = path ? path + '.' : '', clean = {};
  Object.keys(spec).forEach(function (k) {
    var missing = v[k] === undefined || v[k] === null || v[k] === '';
    if (!missing) {
      var c = walk(v[k], spec[k], pre + k, out);
      if (c !== undefined) clean[k] = c;
    } else if (typeof spec[k] === 'string' && spec[k][1] === '!') {
      out.errors.push('缺 ' + pre + k + (typeof v.name === 'string' && v.name ? '（「' + v.name + '」）' : ''));
    }
  });
  Object.keys(v).forEach(function (k) {
    if (spec[k] !== undefined) return;
    var hint = suggest(k, Object.keys(spec));
    out.warnings.push(pre + k + ' 不在契約裡，頁面不會顯示' + (hint ? '。是不是要寫 ' + hint + '？' : ''));
  });
  return clean;
}

// 回 {errors, warnings, clean}。型別與必填是 ERROR；契約外的欄位是 WARNING（會被忽略，但多半是拼錯）
function checkShape(trip) {
  var out = { errors: [], warnings: [] };
  out.clean = walk(trip, TRIP, '', out) || {};
  return out;
}

module.exports = { TRIP: TRIP, THEMES: THEMES, KINDS: KINDS, checkShape: checkShape, suggest: suggest };

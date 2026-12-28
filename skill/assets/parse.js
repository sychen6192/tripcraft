// 中文時間、公休、時長字串的解析器。純函式、只跑在 Node，ics／render／validate 共用這一份。
// 原則：看得懂才回結果，看不懂就回空。下游拿這些結果擋行程，寧可漏報也不誤殺。

var DAY_IDX = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };
var DAY_NAME = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

// —— 日期（一律用 UTC 運算，避免本地時區造成前後偏一天） ——

function toUTC(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso == null ? '' : iso));
  if (!m) return null;
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  // Date 會把 2/30 進位成 3/2，要反查才知道日期存不存在
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
}

function isISODate(iso) { return toUTC(iso) !== null; }

function addDays(iso, n) {
  var d = toUTC(iso);
  if (!d || !isFinite(n)) return null;
  d.setUTCDate(d.getUTCDate() + n);
  return isNaN(d) ? null : d.toISOString().slice(0, 10); // 天數大到超出日期範圍
}

// 從 a 到 b 幾天，b 比較早就是負數；日期壞掉回 null
function daysBetween(a, b) {
  var x = toUTC(a), y = toUTC(b);
  return x && y ? Math.round((y - x) / 86400000) : null;
}

function weekdayIndex(iso) {
  var d = toUTC(iso);
  return d ? d.getUTCDay() : null;
}

// —— 時間 ——

// 全形轉半形、連接號統一成 –、「下午 5 點半」轉成 17:30
function normalize(str) {
  return String(str == null ? '' : str)
    .replace(/[\uFF10-\uFF19]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
    .replace(/：/g, ':')
    .replace(/[~〜～\-‐‑‒–—―─−－]/g, '–')
    .replace(/(\d{1,2})\s*點半/g, '$1:30')
    .replace(/(\d{1,2})\s*點(?!\s*\d)/g, '$1:00')
    .replace(/(上午|早上|清晨|凌晨|中午|下午|傍晚|晚上|晚間)\s*(\d{1,2}):(\d{2})/g, function (_, w, h, m) {
      return to24(+h, /下午|傍晚|晚/.test(w) ? 'pm' : w === '中午' && +h < 11 ? 'pm' : w === '中午' ? '' : 'am') + ':' + m;
    })
    .replace(/(\d{1,2}):(\d{2})\s*(am|pm)/gi, function (_, h, m, ap) { return to24(+h, ap.toLowerCase()) + ':' + m; })
    .replace(/翌日?|隔[天日]|次日/g, '');
}

function to24(h, half) {
  if (half === 'pm') return h < 12 ? h + 12 : h;
  if (half === 'am') return h === 12 ? 0 : h;
  return h;
}

function minutes(h, m) {
  return +h <= 29 && +m < 60 ? +h * 60 + +m : null; // 29:59 為止：日本店家會寫 26:00 表示隔天兩點
}

function clock(min) {
  return ('0' + Math.floor(min / 60) % 24).slice(-2) + ':' + ('0' + min % 60).slice(-2);
}

// 「08:30–21:30」「05:00–12:30、17:00–22:30」→ [[分,分],…]；跨夜（22:00–02:00）自動 +24h
function parseTimeRanges(str) {
  var out = [], m, re = /(\d{1,2}):(\d{2})\s*[–至到]\s*(\d{1,2}):(\d{2})/g, s = normalize(str);
  while ((m = re.exec(s))) {
    var a = minutes(m[1], m[2]), b = minutes(m[3], m[4]);
    if (a === null || b === null) continue;
    out.push([a, b <= a ? b + 1440 : b]);
  }
  return out;
}

// 字串裡第一個時間點（分鐘），沒有就 null
function parseStart(str) {
  var m = /(\d{1,2}):(\d{2})/.exec(normalize(str));
  return m ? minutes(m[1], m[2]) : null;
}

// 行程點的時間區段：沒寫結束就抓一小時
function parseRange(str) {
  var r = parseTimeRanges(str)[0];
  if (r) return r;
  var a = parseStart(str);
  return a === null ? null : [a, a + 60];
}

// 「約 1 小時 20 分」「40–50 分鐘」「半小時」→ 分鐘。區間預設取下限，longest 為真取上限——
// 判斷「來不來得及」用短的、「走不走得到」用長的，兩邊都站在寬鬆那側。
function parseDurationMinutes(str, longest) {
  var s = normalize(str).replace(/半個?小時/, function (x, i, all) {
    return /\d\s*個?\s*$/.test(all.slice(0, i)) ? x : '30 分';
  });
  var h = /(\d+(?:\.\d+)?)(?:\s*–\s*(\d+(?:\.\d+)?))?\s*(個半)?\s*(?:小時|鐘頭)/.exec(s);
  var m = /(\d+)(?:\s*–\s*(\d+))?\s*分/.exec(s);
  if (!h && !m) return null;
  function pick(x) { return +(longest && x[2] || x[1]); }
  return Math.round((h ? pick(h) * 60 + (h[3] ? 30 : 0) : 0) + (m ? pick(m) : 0));
}

// 餐別 → 大致用餐時段（分鐘）。認不得回 null
var MEALS = [[/早午餐/, 540, 840], [/早餐|早點/, 300, 660], [/午餐|中餐|中午/, 660, 870],
  [/下午茶|點心/, 810, 1080], [/晚餐|晚飯/, 1020, 1260], [/宵夜|消夜/, 1260, 1620]];

function mealWindow(meal) {
  var hit = MEALS.filter(function (m) { return m[0].test(String(meal || '')); })[0];
  return hit ? [hit[1], hit[2]] : null;
}

// 晚上八點以後的下一件事寫 00:30，是隔天凌晨不是倒退
function afterMidnight(range, before) {
  return range && range[0] < 300 && before >= 1200 ? [range[0] + 1440, range[1] + 1440] : range;
}

// 一天裡每個行程點的時段，沒寫時間的是 null
function dayRanges(slots) {
  var last = 0;
  return slots.map(function (s) {
    var r = afterMidnight(parseRange(s.time), last);
    if (r) last = r[0];
    return r;
  });
}

function mealRange(m) {
  var win = mealWindow(m.meal);
  return afterMidnight(parseRange(m.time), win ? win[0] : 0);
}

// —— 公休與營業日 ——

var DAY = '[一二三四五六日天]';
var DAYSET_SRC = '每?週' + DAY + '(?:(?:\\s*(?:[、及和與]|[–至到])\\s*)?(?:每?週)?' + DAY + ')*|平日|週末|例?假日|每[日天]';
var TIME_SRC = '\\d{1,2}:\\d{2}\\s*[–至到]\\s*\\d{1,2}:\\d{2}';
var CLOSE_SRC = '公休|店休|休館|休市|休園|休息|定休|固定休|閉館|閉園|不營業|未營業|沒營業|不開放|沒開|休(?![閒旅憩])';
// 語意比「每週整天」窄的限定詞（每月第幾個、某幾個月、只休晚上、17:00 後休）：機械展開必誤殺，整段跳過
var NARROW = /第\s*[一二三四五1-5]|最後|隔週|單週|雙週|每月|不定|不固定|旺季|淡季|暑假|寒假|\d\s*月|[一二三四五六七八九十]月|早上|上午|中午|午[間休餐]|下午|傍晚|晚[上間餐]|\d:\d{2}\s*以?[前後]/;

function expandDays(token) {
  if (token === '平日') return [1, 2, 3, 4, 5];
  if (/週末|假日/.test(token)) return [6, 0];
  if (/^每[日天]$/.test(token)) return [0, 1, 2, 3, 4, 5, 6];
  var out = [], prev = null, range = false;
  function add(d) { if (out.indexOf(d) === -1) out.push(d); }
  for (var i = 0; i < token.length; i++) {
    var c = token[i];
    if (/[–至到]/.test(c)) { range = true; continue; }
    if (DAY_IDX[c] === undefined) continue;
    var d = DAY_IDX[c];
    if (range && prev !== null) for (var k = prev; k !== d;) { k = (k + 1) % 7; add(k); }
    else add(d);
    prev = d;
    range = false;
  }
  return out;
}

// 把一整句營業描述切成一段一段：{days, ranges, closed, only, open, narrow, partial}。
// 逗號、句號、括號是硬切點；同一段裡出現新的星期組合、而前一組已經講完（後面接過時間或「休」）也切開，
// 這樣「週一至週五 09:00–17:00 週六日休」才不會把平日一起算成公休。
function parseClauses(str) {
  var s = normalize(str)
    .replace(/周(?=[一二三四五六日天末])/g, '週')
    .replace(/(?:星期|禮拜)(?=[一二三四五六日天])/g, '週')
    .replace(/(?:國定|連續)假日|連假|[遇逢]到?例?假日/g, '〔假〕');
  var tokenRe = new RegExp('(' + TIME_SRC + ')|(' + DAYSET_SRC + ')|(無\\S{0,2}休|不休|沒有?公休)|(' + CLOSE_SRC + ')|(營業|開放|開市)', 'g');
  var out = [];
  s.split(/[，,；;。\n\/／|｜()（）【】]/).forEach(function (piece) {
    var cur = null, last = 0, m;
    function open(at) {
      cur = { days: null, ranges: [], closed: false, only: false, open: false, narrow: false, from: at };
      out.push(cur);
    }
    function close(at) {
      if (!cur) return;
      var said = piece.slice(cur.from, at);
      cur.narrow = NARROW.test(said);
      cur.partial = !cur.ranges.length && /\d:\d{2}/.test(said); // 「週五、六至 20:00」只講了一頭
    }
    open(0);
    tokenRe.lastIndex = 0;
    while ((m = tokenRe.exec(piece))) {
      if (m[2]) {
        // 從上一個 token 結尾切，「每月最後一個」這種寫在星期前面的限定詞才會留在它修飾的那段
        if (cur.ranges.length || (cur.days && (cur.closed || cur.open))) { close(last); open(last); }
        cur.days = (cur.days || []).concat(expandDays(m[2]));
        if (/[只僅限](?:有|在|於)?(?:開放|開|營業)?\s*$/.test(piece.slice(0, m.index))) cur.only = true;
      } else if (m[1]) cur.ranges = cur.ranges.concat(parseTimeRanges(m[1]));
      else if (m[3]) out.never = true;
      else if (m[4]) cur.closed = true;
      else if (m[5]) cur.open = true;
      last = tokenRe.lastIndex;
    }
    close(piece.length);
  });
  out.holiday = s.indexOf('〔假〕') !== -1;
  return out;
}

function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }

// 「週二休」→ {closed:[2]}；「只開週四、六、日」→ {open:[4,6,0]}；
// 「週三至週日 11:00–20:00」→ {listed:[…]}（沒明說其他天休，只夠給提醒）；
// 公休但遇假日有例外 → 多帶 holidayException；看不懂（「除夕休」「不定休」）回 null。
function parseWeekdaySpec(str) {
  if (!str) return null;
  var clauses = parseClauses(str), closed = [], only = [], listed = [];
  clauses.forEach(function (c) {
    if (!c.days || c.narrow) return;
    if (c.closed) closed = closed.concat(c.days);
    else if (c.only) only = only.concat(c.days);
    else if (c.ranges.length || c.open || c.partial) listed = listed.concat(c.days);
  });
  if (closed.length) {
    var out = { closed: uniq(closed) };
    if (clauses.holiday) out.holidayException = true;
    return out;
  }
  if (only.length) return { open: uniq(only) };
  if (clauses.never) return null; // 明說「無公休」
  listed = uniq(listed);
  var general = clauses.some(function (c) { return !c.days && c.ranges.length && !c.closed; });
  return listed.length && listed.length < 7 && !general ? { listed: listed } : null;
}

// 有沒有交代哪幾天開：公休、無休、每日、平日、星期幾、全天開放都算。只寫「11:00–20:00」看不出是查過沒有公休，還是忘了查
function saysWhichDays(str) {
  var clauses = parseClauses(str);
  return clauses.never || /全天|全年|年中|24\s*(?:小時|h)|隨時/i.test(normalize(str))
    || clauses.some(function (c) { return c.days || (c.closed && !c.ranges.length); });
}

// 某個星期幾適用的營業時段。有指定那天的寫法就用它，否則用不分日子的；都沒有、或那天另有規定但沒講完整，回 []
function hoursOn(str, weekday) {
  var specific = [], general = [], partial = false;
  parseClauses(str).forEach(function (c) {
    if (c.closed) return; // 「14:00–17:00 休息」是中場休息，不是營業時間
    if (!c.days) general = general.concat(c.ranges);
    else if (c.days.indexOf(weekday) !== -1) { specific = specific.concat(c.ranges); partial = partial || c.partial; }
  });
  return specific.length ? specific : partial ? [] : general;
}

module.exports = {
  DAY_NAME: DAY_NAME,
  isISODate: isISODate,
  addDays: addDays,
  daysBetween: daysBetween,
  weekdayIndex: weekdayIndex,
  normalize: normalize,
  clock: clock,
  parseTimeRanges: parseTimeRanges,
  parseStart: parseStart,
  parseRange: parseRange,
  parseDurationMinutes: parseDurationMinutes,
  mealWindow: mealWindow,
  dayRanges: dayRanges,
  mealRange: mealRange,
  parseWeekdaySpec: parseWeekdaySpec,
  saysWhichDays: saysWhichDays,
  hoursOn: hoursOn,
};

// 讀行程檔：trip.json 或本 skill 產的 HTML（資料內嵌在 <script id="trip-data">）都收，build／validate／extract 共用。

var fs = require('fs');

// 從成品 HTML 取出內嵌的 trip JSON。迭代修改行程就是改這塊資料再重跑 build，不要反向解析畫好的 DOM。
function extractTripData(html) {
  var m = String(html).match(/<script[^>]*id="trip-data"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return null; }
}

// JSON 壞在哪一行。Node 的訊息有的版本給字元位置、有的不給，所以一行一行加長了試：
// 第一個「不是因為還沒寫完」的錯誤，就是壞掉的地方。
function jsonError(text) {
  var lines = text.split('\n'), line = lines.length;
  for (var n = 1; n < lines.length; n++) {
    var head = lines.slice(0, n).join('\n');
    try { JSON.parse(head); } catch (e) {
      var at = /position (\d+)/.exec(e.message);
      if (at ? +at[1] >= head.length : /end of JSON/.test(e.message)) continue;
      line = at ? head.slice(0, +at[1]).split('\n').length : n;
      break;
    }
  }
  return 'JSON 第 ' + line + ' 行附近壞了：' + lines[line - 1].trim().slice(0, 60)
    + '（常見原因：多或少一個逗號、字串裡有沒跳脫的 "、留了 // 註解）';
}

function parseTrip(text, isHTML) {
  var s = String(text).replace(/^\uFEFF/, ''); // Windows 記事本存檔會多一個 BOM
  if (isHTML || /^\s*</.test(s)) {
    var trip = extractTripData(s);
    if (!trip) throw new Error('這份 HTML 裡沒有可用的行程資料，不是本 skill 產的，或資料區塊壞了');
    return trip;
  }
  try { return JSON.parse(s); } catch (e) { throw new Error(jsonError(s)); }
}

function loadTrip(file) {
  var text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    throw new Error(e.code === 'ENOENT' ? '找不到檔案 ' + file : '讀不了 ' + file + '：' + e.message);
  }
  return parseTrip(text, /\.html?$/i.test(file));
}

module.exports = { extractTripData: extractTripData, parseTrip: parseTrip, loadTrip: loadTrip };

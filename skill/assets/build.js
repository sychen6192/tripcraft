// 機械組裝 CLI：樣板 + trip.json → 單檔 HTML 成品。
// 用法：node build.js <trip.json> [-o 輸出.html] [--theme tea|ocean|forest|sunset|night|blossom]
// 生成端不需要 LLM 寫任何 HTML——這正是本 skill 省 token 的核心。

var path = require('path');
var render = require('./render.js');

var THEMES = ['tea', 'ocean', 'forest', 'sunset', 'night', 'blossom'];

// 主題未指定時依標題雜湊輪替，同一趟行程重跑結果穩定
function pickTheme(title) {
  var sum = 0;
  var s = String(title || '');
  for (var i = 0; i < s.length; i++) sum = (sum + s.charCodeAt(i)) % 997;
  return THEMES[sum % THEMES.length];
}

// 純函式，可單元測試。theme 優先序：參數 > trip.theme > 標題雜湊。
function buildHTML(template, trip, mapJsSource, theme) {
  var chosen = theme || trip.theme;
  if (THEMES.indexOf(chosen) === -1) chosen = pickTheme(trip.title);
  // < 跳脫讓 JSON 內的 </script> 或任何 HTML 都無法逃出 script 區塊
  var tripJson = JSON.stringify(trip, null, 1).replace(/</g, '\\u003c');
  return template
    .split('{{TITLE}}').join(render.esc(trip.title || '旅遊行程'))
    .split('{{THEME}}').join(chosen)
    .split('{{BODY}}').join(render.renderBody(trip))
    .split('{{TRIP_JSON}}').join(tripJson)
    .split('{{MAP_JS}}').join(mapJsSource);
}

// 組出「下一步跑 validate」的提示指令。
// 只有當 skill 目錄就在 cwd 底下時才用相對路徑；否則印絕對路徑——
// path.relative 在兩邊分屬不同目錄樹時（cwd 是 /tmp、skill 裝在家目錄）會吐出
// ../home/... 這種能跑但看起來像壞掉的字串。路徑一律加引號，因為預設輸出檔名
// 取自行程標題，中文標題幾乎都帶空格。
function nextStepHint(cwd, skillDir, outPath) {
  var rel = path.relative(cwd, skillDir);
  var dir = (rel && rel.indexOf('..') !== 0) ? rel : skillDir;
  return 'node "' + path.join(dir, 'validate.js') + '" "' + outPath + '"';
}

module.exports = {
  buildHTML: buildHTML,
  pickTheme: pickTheme,
  nextStepHint: nextStepHint,
  THEMES: THEMES,
};

if (typeof require !== 'undefined' && require.main === module) {
  var fs = require('fs');

  var args = process.argv.slice(2);
  var tripPath = null, outPath = null, theme = null;
  for (var i = 0; i < args.length; i++) {
    if (args[i] === '-o') outPath = args[++i];
    else if (args[i] === '--theme') theme = args[++i];
    else tripPath = args[i];
  }
  if (!tripPath) {
    console.error('用法：node build.js <trip.json> [-o 輸出.html] [--theme ' + THEMES.join('|') + ']');
    process.exit(2);
  }
  if (theme && THEMES.indexOf(theme) === -1) {
    console.error('✗ 不認識的主題「' + theme + '」，可用：' + THEMES.join('、'));
    process.exit(2);
  }

  var trip;
  try {
    trip = JSON.parse(fs.readFileSync(tripPath, 'utf8'));
  } catch (e) {
    console.error('✗ 讀不了 ' + tripPath + '：' + e.message);
    process.exit(1);
  }

  var template = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8');
  var mapJs = fs.readFileSync(path.join(__dirname, 'map.js'), 'utf8');
  var html = buildHTML(template, trip, mapJs, theme);

  if (!outPath) {
    var safe = String(trip.title || '旅遊行程').replace(/[\/\\:*?"<>|]/g, '');
    outPath = safe + '.html';
  }
  fs.writeFileSync(outPath, html);
  console.log('✓ 已輸出 ' + outPath + '（主題：' + (theme || trip.theme || pickTheme(trip.title)) + '，'
    + Math.round(html.length / 1024) + ' KB）');
  console.log('  下一步：' + nextStepHint(process.cwd(), __dirname, outPath));
}

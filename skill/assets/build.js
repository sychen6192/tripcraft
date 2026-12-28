// 機械組裝 CLI：樣板 + 行程資料 → 單檔 HTML。生成端不需要 LLM 寫任何 HTML，這正是本 skill 省 token 的核心。
// 用法：node build.js <trip.json 或舊的 HTML> [-o 輸出.html] [--theme 主題] [--ics] [--force]

var fs = require('fs');
var path = require('path');
var render = require('./render.js');
var icons = require('./icons.js');
var schema = require('./schema.js');
var load = require('./load.js');
var validate = require('./validate.js');
var buildICS = require('./ics.js').buildICS;

var THEMES = schema.THEMES;

// 主題未指定時依標題雜湊輪替，同一趟行程重跑結果穩定
function pickTheme(title) {
  var sum = 0, s = String(title || '');
  for (var i = 0; i < s.length; i++) sum = (sum + s.charCodeAt(i)) % 997;
  return THEMES[sum % THEMES.length];
}

// theme 優先序：參數 > trip.theme > 標題雜湊
function resolveTheme(trip, theme) {
  return [theme, trip.theme].filter(function (t) { return THEMES.indexOf(t) !== -1; })[0] || pickTheme(trip.title);
}

// 純函式，可單元測試。佔位符一次掃完、填進去的內容不再掃：行程標題寫 {{SCRIPT}} 也只是普通文字
function buildHTML(template, trip, script, theme, version) {
  var clean = schema.checkShape(trip).clean; // 型別錯的欄位不進畫面；內嵌的 JSON 維持原樣
  var fill = {
    TITLE: render.esc(clean.title || '旅遊行程'),
    DESCRIPTION: render.esc(render.describe(clean)),
    THEME: resolveTheme(trip, theme),
    VERSION: version || '',
    BODY: render.renderBody(clean),
    // < 跳脫讓 JSON 內的 </script> 或任何 HTML 都無法逃出 script 區塊
    TRIP_JSON: JSON.stringify(trip, null, 1).replace(/</g, '\\u003c'),
    // 整行註解不必跟著每一頁出貨
    SCRIPT: String(script).replace(/^[ \t]*\/\/.*\r?\n/gm, ''),
  };
  fill.ICONS = icons.sprite(fill.BODY);
  return template.replace(/\{\{([A-Z_]+)\}\}/g, function (all, key) { return fill[key] === undefined ? all : fill[key]; });
}

// 讀進同資料夾的樣板與頁面腳本，組出整頁。版本號只寫在 SKILL.md，不另外抄一份
function buildPage(trip, theme) {
  function asset(name) { return fs.readFileSync(path.join(__dirname, name), 'utf8'); }
  var version;
  try { version = /^\s*version:\s*"?([\d.]+)/m.exec(asset('../SKILL.md')); } catch (e) { /* 只帶走 assets/ 的人沒有這個檔，頁面照樣要做得出來 */ }
  return buildHTML(asset('template.html'), trip, asset('map.js') + '\n' + asset('page.js'), theme, version && version[1]);
}

// 沒指定 -o 時拿標題當檔名，去掉各系統不收的字元
function fileName(title) {
  return String(title || '').replace(/[\/\\:*?"<>|\u0000-\u001f]/g, '').replace(/^\.+/, '').trim().slice(0, 80) || '旅遊行程';
}

module.exports = {
  buildHTML: buildHTML,
  buildPage: buildPage,
  pickTheme: pickTheme,
  fileName: fileName,
  THEMES: THEMES,
};

function save(file, text) {
  try { fs.writeFileSync(file, text); } catch (e) {
    console.error('✗ 寫不進 ' + path.resolve(file) + '：' + (e.code === 'ENOENT' ? '資料夾不存在' : e.message));
    return false;
  }
  return true;
}

function main(argv) {
  var usage = '用法：node build.js <trip.json 或舊的 HTML> [-o 輸出.html] [--theme ' + THEMES.join('|') + '] [--ics] [--force]\n'
    + '  --ics    另外輸出一份 .ics，直接傳給同行的人就能加入行事曆\n'
    + '  --force  有 ERROR 也照樣輸出，只在確定是檢核誤判時用';
  var input = null, out = null, theme = null, ics = false, force = false;
  for (var i = 0; i < argv.length; i++) {
    if (argv[i] === '-o') out = argv[++i];
    else if (argv[i] === '--theme') theme = argv[++i];
    else if (argv[i] === '--ics') ics = true;
    else if (argv[i] === '--force') force = true;
    else if (argv[i][0] === '-') { console.error('✗ 不認識的參數 ' + argv[i] + '\n' + usage); return 2; }
    else input = argv[i];
  }
  if (!input || out === undefined) { console.error(usage); return 2; }
  if (theme !== null && THEMES.indexOf(theme) === -1) {
    console.error('✗ 不認識的主題「' + theme + '」，可用：' + THEMES.join('、'));
    return 2;
  }

  var trip;
  try { trip = load.loadTrip(input); } catch (e) { console.error('✗ ' + e.message); return 1; }
  var checked = validate.validateTrip(trip, { today: validate.localToday() });
  if (validate.report(checked) && !force) {
    console.error('\n沒有輸出檔案：先修好上面 ' + checked.errors.length + ' 條 ERROR 再跑一次。');
    return 1;
  }

  out = out || fileName(trip && trip.title) + '.html';
  var html = buildPage(trip, theme);
  if (!save(out, html)) return 1;
  console.log('✓ 已輸出 ' + path.resolve(out) + '（' + Math.round(Buffer.byteLength(html) / 1024) + ' KB，主題 ' + resolveTheme(trip, theme) + '）');
  if (ics) {
    var text = buildICS(schema.checkShape(trip).clean), file = out.replace(/\.html?$/i, '') + '.ics';
    if (!text) console.log('  沒有任何帶時間的項目，不輸出 .ics');
    else if (save(file, text)) console.log('✓ 已輸出 ' + path.resolve(file));
    else return 1;
  }
  if (checked.warnings.length) console.log('  上面 ' + checked.warnings.length + ' 條 WARNING 逐條看過：該修的修，確認沒問題的可以留著');
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

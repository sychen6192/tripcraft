// 從本 skill 產的 HTML 取回行程資料，改完再丟給 build.js 重組。
// 用法：node extract.js <成品.html> [-o 行程.trip.json] [--force]

var fs = require('fs');
var path = require('path');
var loadTrip = require('./load.js').loadTrip;

// 一天一行的索引，改行程時不必把整份 JSON 讀進來才知道要動哪裡
function outline(trip) {
  return (Array.isArray(trip.days) ? trip.days : []).map(function (d, i) {
    var names = ((d && d.slots) || []).map(function (s, j) { return '[' + j + '] ' + (s && s.name); });
    return 'days[' + i + '] ' + [d && d.date, d && d.theme].filter(Boolean).join(' ') + '：' + (names.join('、') || '（沒有行程點）');
  });
}

module.exports = { outline: outline };

function main(argv) {
  var input = null, out = null, force = false;
  for (var i = 0; i < argv.length; i++) {
    if (argv[i] === '-o') out = argv[++i];
    else if (argv[i] === '--force') force = true;
    else input = argv[i];
  }
  if (!input) { console.error('用法：node extract.js <成品.html> [-o 行程.trip.json] [--force]'); return 2; }
  var trip;
  try { trip = loadTrip(input); } catch (e) { console.error('✗ ' + e.message); return 1; }
  out = out || path.basename(input).replace(/\.html?$/i, '') + '.trip.json';
  if (fs.existsSync(out) && !force) {
    console.error('✗ ' + out + ' 已經存在，可能是還沒重組的修改。要覆蓋就加 --force，或用 -o 換個檔名');
    return 1;
  }
  fs.writeFileSync(out, JSON.stringify(trip, null, 2) + '\n');
  console.log('✓ 已取出 ' + path.resolve(out));
  outline(trip).forEach(function (l) { console.log('  ' + l); });
  var page = fs.readFileSync(input, 'utf8');
  if (/^\s*</.test(page) && !/<meta name="generator" content="travel-plan-tw/.test(page)) console.log('  這份是舊版（2.0 之前）做的，重組後外觀會變');
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

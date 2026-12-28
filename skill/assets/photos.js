// 景點照片：網址整理、授權標示、到 Wikimedia Commons 找照片。只收 Commons——授權清楚、可以直接引用、不用金鑰。
// 用法：node photos.js <trip.json>            核對已填的照片並補上作者與授權；沒照片的點列出候選
//       node photos.js --search "赤崁樓 台南"  單獨找一個地點

var fs = require('fs');
var http = require('http');
var https = require('https');

var API = 'https://commons.wikimedia.org/w/api.php';
// 維基要自動程式在名稱裡附上聯絡方式，沒附的額度只有二十分之一：https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits
// 放的是這個工具的專案網址，改作的人請換成自己的；不要放使用者的資料
var AGENT = 'itinerary-photo-check/1.0 (https://github.com/sychen6192/travel-plan-tw)';

// 維基只對固定幾種寬度預先做好縮圖，其他寬度會慢、甚至被擋。貼齊到不小於原本要求的那一級
var WIDTHS = [330, 500, 960, 1280, 1920];

// 從各種寫法取出 Commons 檔名：File:x、Special:FilePath/x、upload 直鏈（含縮圖）。不是 Commons 的回空字串
function fileOf(photo) {
  var m = /^(?:https?:\/\/commons\.wikimedia\.org\/wiki\/)?(?:File|檔案):([^?#]+)/i.exec(photo || '')
    || /^https?:\/\/commons\.wikimedia\.org\/wiki\/Special:(?:FilePath|Redirect\/file)\/([^?#]+)/i.exec(photo || '')
    || /^https?:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?\w\/\w\w\/([^\/?#]+)/i.exec(photo || '');
  if (!m) return '';
  try { return decodeURIComponent(m[1]).replace(/_/g, ' ').trim(); } catch (e) { return ''; }
}

function wikiName(file) { return encodeURIComponent(file.replace(/ /g, '_')); }

function urlOf(file, width) {
  var want = Math.min(width || 960, 1920);
  return 'https://commons.wikimedia.org/wiki/Special:FilePath/' + wikiName(file) + '?width=' + WIDTHS.filter(function (w) { return w >= want; })[0];
}

// 頁面要的三件事：圖在哪、授權頁在哪、怎麼標示。沒有可用的照片回 null
function photoOf(slot) {
  var photo = String(slot.photo || ''), file = fileOf(photo);
  if (file) {
    var width = /[?&]width=(\d+)/.exec(photo);
    return {
      src: urlOf(file, width && +width[1]), page: 'https://commons.wikimedia.org/wiki/File:' + wikiName(file),
      credit: slot.photoCredit || 'Wikimedia Commons',
    };
  }
  return /^https?:\/\//i.test(photo) ? { src: photo, page: '', credit: slot.photoCredit || '' } : null;
}

// —— Commons API ——

function plain(html) {
  return String(html || '').replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, function (_, n) { return n <= 0x10FFFF ? String.fromCodePoint(n) : ''; })
    .replace(/&(nbsp|lt|gt|quot|amp);/g, function (_, n) { return { nbsp: ' ', lt: '<', gt: '>', quot: '"', amp: '&' }[n]; })
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}

function shorten(s, n) { return s.length > n ? s.slice(0, n - 1) + '…' : s; }

function describe(page) {
  var info = (page.imageinfo || [])[0], meta = (info && info.extmetadata) || {};
  if (page.missing || !info) return null;
  function get(k) { return plain(meta[k] && meta[k].value); }
  return {
    file: page.title.replace(/^[^:]+:/, ''),
    width: info.width, height: info.height, mime: info.mime,
    credit: [shorten(get('Attribution') || get('Artist') || '作者不詳', 120), get('LicenseShortName')].filter(Boolean).join('／'),
    about: shorten(get('ImageDescription'), 60),
  };
}

function nap(sec) { return new Promise(function (r) { setTimeout(r, sec * 1000); }); }

// 雲端環境和公司網路常要走 HTTPS_PROXY，Node 內建的 fetch 不理這個設定，只好自己跟代理要一條通道
function viaProxy(proxy, url, opts) {
  var p = new URL(/^https?:/.test(proxy) ? proxy : 'http://' + proxy), u = new URL(url), port = u.hostname + ':443';
  var headers = { Host: port };
  if (p.username) headers['Proxy-Authorization'] = 'Basic ' + Buffer.from(decodeURIComponent(p.username + ':' + p.password)).toString('base64');
  return new Promise(function (resolve, reject) {
    (p.protocol === 'https:' ? https : http).request({ host: p.hostname, port: p.port, method: 'CONNECT', path: port, headers: headers, signal: opts.signal })
      .on('connect', function (res, socket) {
        if (res.statusCode !== 200) { socket.destroy(); reject(new Error('代理伺服器回 HTTP ' + res.statusCode)); return; }
        https.get({ host: u.hostname, path: u.pathname + u.search, headers: opts.headers, signal: opts.signal, socket: socket, agent: false }, function (r) {
          var body = [];
          r.on('data', function (d) { body.push(d); }).on('error', reject).on('end', function () {
            socket.destroy();
            resolve({
              ok: r.statusCode < 300, status: r.statusCode, headers: { get: function (k) { return r.headers[k]; } },
              json: async function () { return JSON.parse(Buffer.concat(body).toString()); },
            });
          });
        }).on('error', reject);
      })
      .on('error', reject).end();
  });
}

function request(url, opts) {
  var proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  return proxy ? viaProxy(proxy, url, opts) : fetch(url, opts);
}

function offline(why) {
  var what = /429/.test(why) ? 'Wikimedia 暫時不給查，這個網路位址查太多次了（' : /503|busy|lag|limit/.test(why) ? 'Wikimedia 現在忙不過來（' : '連不到 Wikimedia（';
  return Object.assign(new Error(what + why + '）'), { offline: true });
}

// 雲端環境大家共用網路位址，查得再少也常被請去旁邊等。至少等它說的秒數，而且每次加倍。
// 搜尋忙線時回的是 200 加一段 error，沒看就會誤以為這個地方沒有照片
async function ask(url, fetcher) {
  for (var tries = 0; ; tries++) {
    var res, body, why;
    try {
      res = await (fetcher || request)(url, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(15000) });
      body = res.ok ? await res.json() : null;
    } catch (e) {
      throw offline(/Abort|Timeout/.test(e.name) ? '等了 15 秒沒回應' : (e.cause && (e.cause.code || e.cause.message)) || e.code || e.message);
    }
    if (body && !body.error) return body;
    why = body ? body.error.code : 'HTTP ' + res.status;
    if (tries === 4 || !/HTTP (429|503)|busy|lag|limit/.test(why)) throw offline(why);
    await module.exports.nap(Math.min(Math.max(Number(res.headers && res.headers.get('retry-after')) || 0, Math.pow(2, tries)), 30));
  }
}

async function query(params, fetcher) {
  var q = Object.assign({
    action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'size|mime|extmetadata',
    iiextmetadatafilter: 'Artist|Attribution|LicenseShortName|ImageDescription', iiextmetadatalanguage: 'zh',
  }, params);
  return (await ask(API + '?' + new URLSearchParams(q), fetcher)).query || {};
}

// 橫的、夠大的點陣圖才適合放卡片；照搜尋相關度排
async function search(text, fetcher) {
  var got = await query({ generator: 'search', gsrsearch: 'filetype:bitmap ' + text, gsrnamespace: '6', gsrlimit: '12' }, fetcher);
  return (got.pages || []).sort(function (a, b) { return a.index - b.index; }).map(describe).filter(function (p) {
    return p && /^image\/(jpeg|png|webp)$/.test(p.mime) && p.width >= 960 && p.width >= p.height;
  }).slice(0, 4);
}

// 一次查多個檔名，回 { 查詢用的檔名: 資料或 null }
async function lookup(files, fetcher) {
  var got = await query({ titles: files.map(function (f) { return 'File:' + f; }).join('|'), redirects: '1' }, fetcher);
  var moved = {}, found = {};
  (got.normalized || []).concat(got.redirects || []).forEach(function (r) { moved[r.from] = r.to; });
  (got.pages || []).forEach(function (p) { found[p.title] = describe(p); });
  return files.reduce(function (out, f) {
    var title = 'File:' + f;
    while (moved[title] && moved[title] !== title) { var next = moved[title]; delete moved[title]; title = next; }
    out[f] = found[title] || null;
    return out;
  }, {});
}

function slotsOf(trip) {
  var out = [];
  (trip.days || []).forEach(function (d, di) {
    (d.slots || []).forEach(function (s, si) { out.push({ slot: s, at: 'days[' + di + '].slots[' + si + ']「' + s.name + '」' }); });
  });
  return out;
}

// 已經填了照片的：補上網址與授權，查無此檔就報出來。只改 photo 與 photoCredit 兩欄
async function fill(trip, fetcher) {
  var filled = slotsOf(trip).filter(function (x) { return fileOf(x.slot.photo); }), out = { total: filled.length, changed: 0, missing: [] };
  for (var i = 0; i < filled.length; i += 40) { // API 一次最多 50 個檔名
    var batch = filled.slice(i, i + 40), info = await lookup(batch.map(function (x) { return fileOf(x.slot.photo); }), fetcher);
    batch.forEach(function (x) {
      var file = fileOf(x.slot.photo), got = info[file];
      if (!got) { out.missing.push(x.at + ' ' + file); return; }
      if (x.slot.photo === urlOf(got.file) && x.slot.photoCredit) return;
      x.slot.photo = urlOf(got.file);
      x.slot.photoCredit = x.slot.photoCredit || got.credit;
      out.changed++;
    });
  }
  return out;
}

// 還沒有照片的：找到一站就交給 found 一站，中途斷線時前面的才不會白查
async function suggest(trip, found, fetcher) {
  var bare = slotsOf(trip).filter(function (x) { return !x.slot.photo && x.slot.name; });
  var region = String(trip.destination || '').split(/[、・／\/,，]/)[0];
  for (var i = 0; i < bare.length; i++) { // 維基請大家一個一個來，不要平行打
    var name = bare[i].slot.name.replace(/[（(][^）)]*[）)]/g, '').split(/[・、／]/)[0].trim();
    var hits = await search((region + ' ' + name).trim(), fetcher);
    if (!hits.length && region) hits = await search(name, fetcher);
    found(bare[i].at, hits);
  }
}

module.exports = { fileOf: fileOf, urlOf: urlOf, photoOf: photoOf, search: search, lookup: lookup, fill: fill, suggest: suggest, nap: nap };

function printHits(hits) {
  if (!hits.length) console.log('  （找不到合適的）');
  hits.forEach(function (p) { console.log('  File:' + p.file + '｜' + p.credit + (p.about ? '｜' + p.about : '')); });
}

async function main(argv) {
  if (argv[0] === '--search' && argv[1]) { printHits(await search(argv[1])); return 0; }
  if (!argv[0] || argv[0][0] === '-') { console.error('用法：node photos.js <trip.json>　或　node photos.js --search "赤崁樓 台南"'); return 2; }
  if (/\.html?$/i.test(argv[0])) { console.error('✗ 只能改 trip.json。先用 extract.js 從 HTML 取出來，照片填好再重組'); return 2; }
  var trip = require('./load.js').loadTrip(argv[0]);
  var done = await fill(trip), n = 0, none = 0;
  if (done.changed) {
    fs.writeFileSync(argv[0], JSON.stringify(trip, null, 2) + '\n');
    console.log('✓ ' + done.changed + ' 張照片補好網址與授權標示');
  } else if (done.total > done.missing.length) console.log('✓ 已經填的照片都沒問題');
  done.missing.forEach(function (m) { console.log('✗ Commons 沒有這個檔，拿掉或換一張：' + m); });
  try {
    await suggest(trip, function (at, hits) {
      n++;
      if (!hits.length) none++;
      console.log('\n' + at + ' 還沒有照片，候選：');
      printHits(hits);
    });
  } catch (e) {
    if (!n && !done.total) throw e;
    console.log('\n' + e.message + '，後面的站沒查完。先把找到的填好，再跑一次就會查剩下的');
  }
  if (n > none) console.log('\n挑一張確定是那個地方的，把 "photo": "File:檔名" 寫進 trip.json，再跑一次補授權');
  if (none) console.log('\n國外的地方中文常找不到，用當地文字或英文再找一次：node photos.js --search "美ら海水族館"');
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(function (code) { process.exitCode = code; }, function (e) {
    console.error('✗ ' + e.message + (e.offline ? '。照片是加分項，這次不放也沒關係，頁面不會留空框' : ''));
    process.exitCode = 1;
  });
}

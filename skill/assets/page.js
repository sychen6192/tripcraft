// 頁面端增強：倒數與「現在在哪一站」、勾選記憶、打卡、導覽高亮、互動地圖。build 會接在 map.js 後面內聯進頁面。
// 內文在 build 時已經全部渲染好，這支整個掛掉頁面照樣能讀，所以每一塊各跑各的，一塊出錯不牽連別塊。
(function () {
  var doc = document, trip = {};
  try { trip = JSON.parse(doc.getElementById('trip-data').textContent) || {}; } catch (e) {}
  doc.documentElement.classList.add('js');

  function all(sel, base) { return Array.prototype.slice.call((base || doc).querySelectorAll(sel)); }
  function run(fn) { try { fn(); } catch (e) { if (window.console) console.error('[travel-plan-tw]', e); } }
  function make(tag, text) { var n = doc.createElement(tag); n.textContent = text; return n; }

  // —— 勾選記憶：存在這台裝置的瀏覽器，離線也在。鍵是內容不是順序，改過行程後沒動到的項目還是勾著 ——
  var storeKey = 'travel-plan-tw:' + (trip.title || '') + '|' + (trip.startDate || ''), store = {};
  try { store = JSON.parse(localStorage.getItem(storeKey) || '{}') || {}; } catch (e) {}
  function recall(group, key) { return !!store[group] && Object.prototype.hasOwnProperty.call(store[group], key); }
  function remember(group, key, on) {
    store[group] = store[group] || {};
    if (on) store[group][key] = 1; else delete store[group][key];
    try { localStorage.setItem(storeKey, JSON.stringify(store)); } catch (e) {} // 無痕模式會丟例外，那就只記這次
  }

  run(function () {
    all('input[data-check]').forEach(function (box) {
      box.checked = recall(box.dataset.check, box.value);
      box.addEventListener('change', function () { remember(box.dataset.check, box.value, box.checked); });
    });
  });

  // —— 打卡與每日進度 ——
  run(function () {
    function progress() {
      all('.day').forEach(function (day) {
        var done = all('.is-done', day).length, out = day.querySelector('[data-progress]');
        out.hidden = !done;
        out.textContent = '已打卡 ' + done + '／' + all('.stop', day).length;
      });
    }
    all('.done-btn').forEach(function (btn) {
      function paint(on) {
        btn.setAttribute('aria-pressed', String(on));
        btn.closest('.stop').classList.toggle('is-done', on);
      }
      paint(recall('done', btn.value));
      btn.addEventListener('click', function () {
        var on = btn.getAttribute('aria-pressed') !== 'true';
        remember('done', btn.value, on);
        paint(on);
        progress();
      });
    });
    progress();
  });

  // —— 跟著今天走：出發前倒數、待辦剩幾天；旅途中標出今天、現在這站、下一站 ——
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }

  function tick() {
    var now = new Date(), min = now.getHours() * 60 + now.getMinutes();
    var today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());

    all('[data-due]').forEach(function (n) {
      var left = daysBetween(today, n.dataset.due), opens = 'opens' in n.dataset;
      if (daysBetween(today, trip.startDate) < 0) return; // 出發後就不催了
      n.textContent = left > 0 ? '還有 ' + left + ' 天' : left === 0 ? '就是今天' : opens ? '已開放' : '過了 ' + -left + ' 天';
      n.classList.toggle('is-late', !opens && left <= 7);
    });

    var panel = doc.querySelector('[data-now]'), day = null, index = 0;
    all('.day').forEach(function (d, i) { if (d.dataset.date === today) { day = d; index = i + 1; } });
    all('.is-now').forEach(function (n) { n.classList.remove('is-now'); });
    all('.nav__day').forEach(function (a, i) { a.classList.toggle('is-today', i + 1 === index); });
    panel.textContent = '';

    if (!day) {
      var wait = daysBetween(today, trip.startDate);
      if (wait > 0) panel.appendChild(make('p', '還有 ' + wait + ' 天出發'));
    } else {
      var stops = all('.line > [data-start]', day); // 行程點和已訂的班次
      var here = stops.filter(function (s) { return min >= +s.dataset.start && min <= +s.dataset.end; }).pop();
      var next = stops.filter(function (s) { return +s.dataset.start > min; })[0];
      if (here) here.classList.add('is-now');
      panel.appendChild(make('p', '旅途第 ' + index + ' 天'));
      [['現在', here], ['接下來', next]].forEach(function (x) {
        if (!x[1]) return;
        var a = make('a', x[0] + '：' + x[1].querySelector('.card b').textContent + ' ' + x[1].querySelector('h4').textContent);
        a.href = '#' + x[1].id;
        panel.appendChild(a);
      });
    }
    panel.hidden = !panel.firstChild;
  }
  run(tick);
  setInterval(function () { run(tick); }, 60000);
  doc.addEventListener('visibilitychange', function () { if (!doc.hidden) run(tick); });

  // —— 導覽列標出現在讀到哪 ——
  run(function () {
    if (!('IntersectionObserver' in window)) return;
    var bar = doc.querySelector('.nav__in'), current = null;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        if (current) current.removeAttribute('aria-current');
        current = doc.querySelector('.nav a[href="#' + e.target.id + '"]');
        current.setAttribute('aria-current', 'true');
        bar.scrollLeft = current.offsetLeft - bar.offsetLeft - (bar.clientWidth - current.offsetWidth) / 2;
      });
    }, { rootMargin: '-25% 0px -70% 0px' });
    all('.nav a').forEach(function (a) { var n = doc.querySelector(a.getAttribute('href')); if (n) io.observe(n); });
  });

  // —— 互動地圖：捲到附近、而且連得上線才載入，換掉預先畫好的示意圖；載不到就繼續看示意圖 ——
  run(function () {
    var wrap = doc.querySelector('.map-wrap'), points = collectPoints(trip);
    if (!wrap || !points.length) return;

    // 固定版本加 SRI：CDN 上的檔案被動過手腳，瀏覽器會拒絕執行
    var CDN = ['https://cdn.jsdelivr.net/npm/', 'https://unpkg.com/'];
    var LIB = {
      css: ['leaflet@1.9.4/dist/leaflet.css', 'sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H'],
      js: ['leaflet@1.9.4/dist/leaflet.js', 'sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH'],
      glCss: ['maplibre-gl@5.24.2/dist/maplibre-gl.css', 'sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK'],
      gl: ['maplibre-gl@5.24.2/dist/maplibre-gl.js', 'sha384-X6kbdejl82fAIaiA17OIV7LfhWyT6rQvwuUjE6h1+vcrMM+DMjVkzy6lgHDrNksF'],
      bridge: ['@maplibre/maplibre-gl-leaflet@0.1.4/leaflet-maplibre-gl.js', 'sha384-tXYNKOHx4T02jMP7YYCtBxPIv1B5gaA5mcVPBzqMp6d7VzWzxJgI2aWF/nJLrQdS'],
    };

    function load(lib, nth) {
      nth = nth || 0;
      return new Promise(function (ok, fail) {
        var css = /\.css$/.test(lib[0]), n = doc.createElement(css ? 'link' : 'script');
        var timer = setTimeout(retry, 12000);
        function retry() {
          clearTimeout(timer);
          n.onload = n.onerror = null;
          n.remove();
          if (nth + 1 < CDN.length) load(lib, nth + 1).then(ok, fail); else fail(new Error('載不到 ' + lib[0]));
        }
        n.onload = function () { clearTimeout(timer); ok(); };
        n.onerror = retry;
        n.integrity = lib[1];
        n.crossOrigin = 'anonymous';
        if (css) n.rel = 'stylesheet';
        n[css ? 'href' : 'src'] = CDN[nth] + lib[0];
        doc.head.appendChild(n);
      });
    }

    var live = null, busy = false, pinned = false, day = 0;

    // 只看某一天；0 是全部。互動地圖還沒來就淡化示意圖上其他天的站
    function show(d) {
      day = d;
      all('.map-days button').forEach(function (b) { b.setAttribute('aria-pressed', String(+b.dataset.day === d)); });
      all('.map-sketch [data-day]').forEach(function (n) { n.classList.toggle('is-off', !!d && +n.getAttribute('data-day') !== d); });
      if (live) live.showDay(d);
    }

    function start() {
      if (live || busy) return;
      busy = true;
      Promise.all([load(LIB.css), load(LIB.js)]).then(function () {
        live = initTravelMap('map', points, {
          loadVector: function () {
            return Promise.all([load(LIB.glCss), load(LIB.gl)]).then(function () { return load(LIB.bridge); });
          },
          onReady: function () {
            busy = false;
            wrap.classList.add('is-live');
            doc.querySelector('.map-note').textContent = '點號碼有導航與路線，點一下地圖就能用滾輪縮放。';
            if (day) show(day);
          },
          onFail: function () {
            busy = false;
            try { live.map.remove(); } catch (e) {}
            live = null;
          },
        });
      }).catch(function () { busy = false; });
    }

    all('.map-days button').forEach(function (b) {
      b.addEventListener('click', function () { pinned = true; show(+b.dataset.day); });
    });

    if (!('IntersectionObserver' in window)) { start(); } else {
      new IntersectionObserver(function (e, io) {
        if (e.some(function (x) { return x.isIntersecting; })) { io.disconnect(); start(); }
      }, { rootMargin: '600px 0px' }).observe(wrap);

      // 桌機的地圖停在旁邊不動，讀到哪天就切到哪天；自己按過篩選就聽使用者的
      var side = window.matchMedia('(min-width: 1024px)');
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting && side.matches && !pinned) show(all('.day').indexOf(e.target) + 1);
        });
      }, { rootMargin: '-35% 0px -60% 0px' });
      all('.day').forEach(function (d) { io.observe(d); });
    }
    window.addEventListener('online', start); // 一開始離線、後來連上了，補載一次
  });
})();

// 行程頁的樣子（look.css）怎麼套上去。app 裡、分享頁、匯出檔都從這裡拿同一份。
/** iOS 17.4 以前（iPhone X、8 都停在 16）看不懂 light-dark()，用到它的顏色會整個不見。把那些宣告挑出來，補一份只有淺色的。外殼的 styles.css 由 Vite 打包時處理，不用經過這裡 */
export function withFallback(css: string): string {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap(([, sel, body]) => {
    const own = body.split(';').filter(d => /light-dark\(|color-scheme:\s*light dark/.test(d)).map(d => d.trim().replace(/light-dark\(\s*([^,()]+),[^()]+\)/g, '$1').replace('light dark', 'light'));
    return own.length ? [`${sel.trim()} { ${own.join('; ')}; }`] : [];
  });
  return `${css}\n@supports not (color: light-dark(#fff, #000)) { @media screen {\n${rules.join('\n')}\n} }\n`;
}
/** 系統字調大時跟著變大（--more 在 look.css，沒調就是 0）。圓圈裡、地圖上的號碼不動，會爆出來 */
const FIXED = /\.(no|stop__no|side__ico|map-pin|map-scale|route-pin|leaflet-(bar|control))(?![a-z])/;
export const bigger = (css: string) => css.replace(/([^{};]+)\{([^{}]*)\}/g, (all, sel: string, body: string) => (FIXED.test(sel) ? all : `${sel}{${body.replace(/font-size:\s*([\d.]+px|clamp\([^)]*\))/g, 'font-size: calc($1 + var(--more, 0px))').replace(/font:\s*400 (\d+px)\//, 'font: 400 calc($1 + var(--more, 0px))/')}}`));
const inks = new Map<string, Record<string, string>>();
/** 第幾天是什麼顏色，從 look.css 讀，才不會有兩份要對。前面那個只有淺色的，給看不懂 light-dark() 的舊瀏覽器 */
export function dayInk(css: string, theme: string, day: number): [light: string, both: string] {
  let all = inks.get(theme); const read = (sel: string) => Object.fromEntries([...(css.split(sel + ' {')[1]?.split('}')[0] ?? '').matchAll(/(--[\w-]+):\s*([^;]+)/g)].map(m => [m[1], m[2]]));
  if (!all) inks.set(theme, (all = { ...read('html[data-theme]'), ...read(`html[data-theme="${theme}"]`) }));
  const both = all[/--\w+/.exec(all[`--d${((day - 1) % 7) + 1}`])![0]]; return [/#\w+/.exec(both)![0], both];
}
/** 接在 skill 樣板自己的樣式後面 */
export function dress(template: string, look: string): string {
  if (!template.includes('</style>\n</head>')) throw new Error('skill 的樣板改了，look.ts 要跟著改：找不到樣式的結尾');
  return template.replace(/<style>([\s\S]*?)<\/style>/, (_, css: string) => `<style>${bigger(css)}</style>`).replace('</style>\n</head>', () => `</style>\n<style>\n${ROOT}${withFallback(bigger(look))}</style>\n</head>`);
}
/** 分享頁、匯出檔在手機上往下滑，手指落在地圖上也滑得過去：先點一下地圖，單指才是拖地圖；點別的地方、捲走了就還回去。跟 skill 的滾輪同一個規矩，兩指一直都能縮放。
    夠寬、分成兩欄的地圖在旁邊，不擋路，不用管。app 裡的在 trip-view.ts：那邊點一下就打開大的 */
export const PAN = `(function () {
  var box = document.querySelector('.map-wrap'), slim = window.matchMedia && matchMedia('(pointer: coarse) and (max-width: 1023px)');
  if (!box || !slim || !window.IntersectionObserver) return;
  function rest(v) { box.classList.toggle('is-rest', v); }
  rest(true);
  box.addEventListener('touchstart', function (e) { if (slim.matches && box.classList.contains('is-rest') && e.touches.length === 1) e.stopPropagation(); }, { capture: true, passive: true });
  document.addEventListener('click', function (e) { rest(!box.contains(e.target)); });
  new IntersectionObserver(function (x) { if (!x[x.length - 1].isIntersecting) rest(true); }).observe(box);
})();`;
/** 分享頁、匯出檔天數多的：讀到哪天，地圖上面那排亮著的那一顆自己捲到看得到的地方；用鍵盤走到只露一半的，整顆捲出來。app 裡的是 ui.tsx 的 center、whole */
export const ROW = `(function () {
  var row = document.querySelector('.map-days');
  if (row && window.MutationObserver) new MutationObserver(function () {
    var b = row.querySelector('[aria-pressed="true"]');
    if (b) row.scrollLeft = b.offsetLeft - row.offsetLeft - (row.clientWidth - b.offsetWidth) / 2;
  }).observe(row, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  document.addEventListener('focusin', function (e) {
    try { if (e.target.matches(':focus-visible') && e.target.parentNode.matches('.nav__in, .map-days')) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (x) {}
  });
})();`;
/** 手上震一下，有幾種感覺、各是幾毫秒。一種只有一個意思，app 裡的見 web/feel.tsx */
export const SHAKE = {
  /** 定了一格：勾起來、切開關、打卡、拖過一站、處理掉一件 */ tick: [12],
  /** 抓住了；或滑到這裡，放手就會做 */ hold: [20],
  /** 存好了、寫完了、整張勾完了 */ done: [14, 90, 22],
  /** 沒填好、沒寫完 */ no: [28, 60, 28, 60, 28],
};
/** 分享頁、匯出檔：勾待辦、打卡的時候震一下，最後一個震得不一樣。iPhone 借系統的開關，手指要按在它的 label 上才會震，所以格子讓開、打卡的按鈕裡放一塊。app 裡的在 trip-view.ts */
export const FEEL = `(function () {
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function all(s, b) { return Array.prototype.slice.call((b || document).querySelectorAll(s)); }
  function on(x) { return x.checked || x.getAttribute('aria-pressed') === 'true'; }
  function feel(box, s) { if (navigator.vibrate && !still) navigator.vibrate(all(s, box).every(on) ? ${JSON.stringify(SHAKE.done)} : ${JSON.stringify(SHAKE.tick)}); }
  function knob(x) { x.type = 'checkbox'; x.setAttribute('switch', ''); return x; }
  document.addEventListener('change', function (e) { if (e.target.matches('.tick input')) feel(e.target.closest('ul'), 'input'); });
  document.addEventListener('click', function (e) { var b = e.target.closest('.done-btn'); if (b) feel(b.closest('.day'), '.done-btn'); });
  if (navigator.vibrate || !('switch' in HTMLInputElement.prototype)) return;
  all('.tick input').forEach(function (x) { knob(x).setAttribute('role', 'checkbox'); x.style.pointerEvents = 'none'; });
  if (!still) all('.done-btn').forEach(function (b) {
    var l = b.appendChild(document.createElement('label')), x = l.appendChild(knob(document.createElement('input')));
    l.className = 'feel'; l.setAttribute('aria-hidden', 'true'); x.hidden = true; x.tabIndex = -1;
    x.addEventListener('click', function (e) { e.stopPropagation(); });
  });
})();`;
/** 分享頁、匯出檔自己是整頁，1rem 要自己設成系統的內文大小。app 裡面是外殼的 styles.css 在管 */
export const ROOT = 'html { font-size: 106.25%; }\n@supports (font: -apple-system-body) and (-webkit-touch-callout: none) { html { font: -apple-system-body; } }\n';

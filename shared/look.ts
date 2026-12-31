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
/** 分享頁、匯出檔自己是整頁，1rem 要自己設成系統的內文大小。app 裡面是外殼的 styles.css 在管 */
export const ROOT = 'html { font-size: 106.25%; }\n@supports (font: -apple-system-body) and (-webkit-touch-callout: none) { html { font: -apple-system-body; } }\n';

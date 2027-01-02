import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bigger, dayInk, dress, withFallback } from '../shared/look.ts';
import { engine } from '../shared/engine.ts';

const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const long = (h: string) => (h.length === 4 ? '#' + [...h.slice(1)].map(c => c + c).join('') : h);
/** 半透明的疊在底色上，看起來是什麼顏色 */
const over = (top: string, under: string) => { const a = top.length === 9 ? parseInt(top.slice(7), 16) / 255 : 1; return '#' + [1, 3, 5].map(i => Math.round(parseInt(top.slice(i, i + 2), 16) * a + parseInt(under.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, '0')).join(''); };
/** 一塊樣式裡的顏色，淺色和深色各一份 */
function colors(css: string, sel: string, base: [Record<string, string>, Record<string, string>] = [{}, {}]) {
  const at = css.indexOf(sel + '{') >= 0 ? css.indexOf(sel + '{') : css.indexOf(sel + ' {'); assert.ok(at >= 0, sel); const body = css.slice(at, css.indexOf('}', at)), out = [{ ...base[0] }, { ...base[1] }];
  for (const [, k, v] of body.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) { const two = /^light-dark\(\s*(#\w+)\s*,\s*(#\w+)\s*\)$/.exec(v.trim()), one = /^#\w+$/.exec(v.trim()), ref = /^var\((--[\w-]+)\)$/.exec(v.trim()); for (const i of [0, 1]) { const c = two ? two[i + 1] : one ? one[0] : ref ? out[i][ref[1]] : ''; if (c) out[i][k] = long(c); } }
  return out as [Record<string, string>, Record<string, string>];
}
/** 一對是「字 底」。底寫成 fill/card 就是灰底疊在卡片上 */
const check = (sets: [Record<string, string>, Record<string, string>], pairs: string[], min: number, where: string) => { for (const [i, c] of sets.entries()) for (const p of pairs) { const get = (k: string) => (k[0] === '#' ? k : c['--' + k]), [a, b] = p.split(' '), base = b.split('/').reverse().reduce((under, k) => over(get(k), under), '#ffffff'), r = ratio(over(get(a), base), base); assert.ok(r >= min, `${where}${i ? '深色' : '淺色'} ${p}：${r.toFixed(2)}，要 ${min}`); } };

test('外殼的顏色：字和底的對比都過 WCAG AA，輸入框的邊看得到', () => {
  const css = read('web/styles.css'), root = colors(css, ':root'), sheet = colors(css, '.sheet,.drop', root);
  for (const [set, where] of [[root, '外殼 '], [sheet, '面板 ']] as const) {
    check(set, [...['ground', 'card', 'fill/ground', 'fill/card'].map(b => 'ink ' + b), ...['ink', 'dim', 'link', 'red'].flatMap(a => [`${a} ground`, `${a} card`]), 'dim2 fill/ground', '#ffffff blue', '#ffffff #0066e0'], 4.5, where);
    check(set, ['edge card', 'edge ground'], 3, where);
  }
  // 標題列、對話、分頁列只在外面有；灰底的小按鈕只放在白底和卡片上
  check(root, ['ink bg', 'ink fill/bg', 'dim bg', 'link bg', 'red bg', 'green bg', 'green ground', 'dim soft', 'link soft', 'ink fill/soft', 'dim chrome', 'link chrome', 'link fill/bg', 'link fill/card'], 4.5, '外殼 '); check(root, ['edge bg', ...['food', 'ride', 'stay', 'fun', 'shop', 'other', 'paid'].map(k => '#ffffff c-' + k)], 3, '外殼 ');
  // 設定裡開了「增加對比」就更深
  const [, more, moreSheet] = css.split('prefers-contrast:more'), high = colors(more, ':root', root), highSheet = colors(moreSheet, '.sheet,.drop', sheet); check(high, ['dim ground', 'dim card', 'link ground', 'link card', 'red ground', 'red card'], 7, '增加對比 '); check(highSheet, ['dim ground', 'dim card', 'link card', 'red card'], 7, '增加對比 面板 ');
  // 提示是反過來的：淺色時黑底、深色時白底，上面那顆「復原」也要看得清楚
  const [bg, , on] = [...css.slice(css.indexOf('.toast{')).matchAll(/light-dark\((#\w+),(#\w+)\)/g)].map(m => [long(m[1]), long(m[2])]); for (const i of [0, 1]) assert.ok(ratio(bg[i], on[i]) >= 4.5, `提示上的復原 ${ratio(bg[i], on[i]).toFixed(2)}`);
});
test('系統字調大：行程頁每個字級都跟著變大，圓圈裡和地圖上的號碼不動；列印照原樣', () => {
  const css = /<style>([\s\S]*?)<\/style>/.exec(read('skill/assets/template.html'))![1], big = bigger(css), rest = [...big.matchAll(/([^{};]+)\{[^{}]*font-size:\s*\d+px/g)].map(m => m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim());
  assert.deepEqual(rest, ['.no', '.map-pin text', '.map-scale__t', '.route-pin__num', '.stop__no', '.side__ico']); assert.match(big, /\.hero__title \{ font-size: calc\(clamp\(30px, 8\.4vw, 48px\) \+ var\(--more, 0px\)\)/); assert.match(big, /font: 400 calc\(16px \+ var\(--more, 0px\)\)\/1\.7/);
  assert.equal(big.split('{').length, css.split('{').length); assert.match(big, /body \{ font-size: 11pt; \}/); const look = read('shared/look.css'); assert.ok(look.indexOf('--more:') > look.indexOf('@media screen')); assert.match(dress(read('skill/assets/template.html'), look), /-webkit-touch-callout: none\) \{ html \{ font: -apple-system-body; \} \}/);
});
test('行程頁的顏色：六種主色、每天的號碼，深淺色都過 WCAG AA', () => {
  const css = read('shared/look.css'), base = colors(css, 'html[data-theme]');
  for (const t of engine.THEMES) { const c = colors(css, `html[data-theme="${t}"]`, base); check(c, ['text bg', 'text bg-card', 'text-dim bg', 'text-dim bg-card', 'text fill', 'accent bg', 'accent bg-card', 'accent fill', 'accent-ink accent', 'text lift', 'text-dim lift', 'accent lift', 'ok bg', 'ok bg-card', 'warn bg-card', 'warn warn-soft', 'ok ok-soft', ...[1, 2, 3, 4, 5, 6, 7].map(n => `day-ink d${n}`)], 4.5, t + ' '); assert.equal(new Set([1, 2, 3, 4, 5, 6, 7].map(n => c[0]['--d' + n])).size, 7, t + ' 每天的顏色不能重複'); }
});
test('路線圖：一天一個顏色，跟行程頁的號碼是同一個；畫在哪種底色上都看得清楚', () => {
  const css = read('shared/look.css'), shell = read('web/styles.css'), base = colors(css, 'html[data-theme]'), root = colors(shell, ':root'), sheet = colors(shell, '.sheet,.drop', root), tile = colors(shell, 'span.tile').map(c => c['--at']); assert.ok(tile.every(Boolean), '首頁小方塊的底色換了寫法');
  for (const t of engine.THEMES) { const c = colors(css, `html[data-theme="${t}"]`, base); for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) { const [light, both] = dayInk(css, t, n), [a, b] = [...both.matchAll(/#\w+/g)].map(m => long(m[0])), k = `--d${((n - 1) % 7) + 1}`; assert.deepEqual([a, b, long(light)], [c[0][k], c[1][k], c[0][k]], `${t} 第 ${n} 天`);
    for (const [i, ink] of [a, b].entries()) { for (const under of [tile[i], root[i]['--card'], root[i]['--soft'], sheet[i]['--card']]) assert.ok(ratio(ink, over(under, '#ffffff')) >= 3, `${t} 第 ${n} 天畫在 ${under} 上：${ratio(ink, under).toFixed(2)}`); assert.ok(ratio(ink, ['#ffffff', '#000000'][i]) >= 4.5, '站上的號碼'); } } }
});
/** 一個顏色過了 CSS 濾鏡之後變成什麼，照規格算 */
const lens = (h: string, filter: string) => {
  let v = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  for (const [, name, n] of filter.matchAll(/([\w-]+)\(([\d.]+)/g)) {
    const a = +n, gray = 0.213 * v[0] + 0.715 * v[1] + 0.072 * v[2], tint = (k: number) => (x: number) => gray + k * (x - gray), ways: Record<string, (x: number) => number> = { invert: x => a + x * (1 - 2 * a), brightness: x => x * a, contrast: x => (x - 0.5) * a + 0.5, saturate: tint(a), 'hue-rotate': tint(-1) };
    assert.ok(ways[name] && (name !== 'hue-rotate' || a === 180), `${name}(${n}) 還不會算`); v = v.map(x => Math.min(1, Math.max(0, ways[name](x))));
  }
  return '#' + v.map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
};
test('地圖：深色時底圖也暗下來，每一天的路線、底圖上的路名都看得清楚', () => {
  const css = read('shared/look.css'), base = colors(css, 'html[data-theme]'), dark = /@supports \(color: light-dark\([^{]+\{ @media \(prefers-color-scheme: dark\) \{ \.leaflet-tile-pane \{ filter: ([^;]+);/.exec(css)![1];
  // 國土測繪、地理院、OpenStreetMap 的陸地，再來是公園和水
  for (const under of ['#fbfaf5', '#ffffff', '#f2efe9', '#c8facc', '#aad3df']) for (const [i, land] of [under, lens(under, dark)].entries()) {
    for (const t of engine.THEMES) { const c = colors(css, `html[data-theme="${t}"]`, base)[i]; for (const n of [1, 2, 3, 4, 5, 6, 7]) assert.ok(ratio(c['--d' + n], land) >= 3, `${t} 第 ${n} 天的路線在 ${under}${i ? '（深色）' : ''} 上：${ratio(c['--d' + n], land).toFixed(2)}`); }
    assert.ok(ratio(i ? lens('#222222', dark) : '#222222', land) >= 4.5, `路名在 ${under} 上`);
  }
});
test('去過的那一站不能只是變淡：樣板用半透明，對比只剩 2.4，這裡改成換顏色', () => {
  assert.match(read('skill/assets/template.html'), /\.is-done \.card \{ opacity: 0\.6; \}/, '樣板改了，look.css 那兩條可能用不到了'); assert.match(read('shared/look.css'), /\.is-done \.card \{ opacity: 1; \}\n\.is-done :is\([^)]+\) \{ color: var\(--text-dim\); \}/);
});
test('舊手機看不懂 light-dark() 時，有一份只有淺色的可以用；套不上去要報錯，不能默默變回原樣', () => {
  const css = read('shared/look.css'), all = withFallback(css), old = all.slice(all.indexOf('@supports not')); assert.doesNotMatch(old.slice(60), /light-dark\(/); assert.equal(old.split('{').length, old.split('}').length);
  assert.match(old, /html\[data-theme\] \{ color-scheme: light; --bg: #f2f2f7;/); assert.match(old, /html\[data-theme="tea"\]|--blue: #0062eb/);
  assert.ok(dress(read('skill/assets/template.html'), css).includes('--fill: light-dark(')); assert.throws(() => dress('<html></html>', css), /樣板改了/);
});

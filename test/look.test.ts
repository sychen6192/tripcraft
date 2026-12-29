import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bigger, dress, withFallback } from '../shared/look.ts';
import { engine } from '../shared/engine.ts';

const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const long = (h: string) => (h.length === 4 ? '#' + [...h.slice(1)].map(c => c + c).join('') : h.slice(0, 7));
/** 一塊樣式裡的顏色，淺色和深色各一份 */
function colors(css: string, sel: string, base: [Record<string, string>, Record<string, string>] = [{}, {}]) {
  const at = css.indexOf(sel + '{') >= 0 ? css.indexOf(sel + '{') : css.indexOf(sel + ' {'); assert.ok(at >= 0, sel); const body = css.slice(at, css.indexOf('}', at)), out = [{ ...base[0] }, { ...base[1] }];
  for (const [, k, v] of body.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) { const two = /^light-dark\(\s*(#\w+)\s*,\s*(#\w+)\s*\)$/.exec(v.trim()), one = /^#\w+$/.exec(v.trim()), ref = /^var\((--[\w-]+)\)$/.exec(v.trim()); for (const i of [0, 1]) { const c = two ? two[i + 1] : one ? one[0] : ref ? out[i][ref[1]] : ''; if (c) out[i][k] = long(c); } }
  return out as [Record<string, string>, Record<string, string>];
}
const check = (sets: [Record<string, string>, Record<string, string>], pairs: string[], min: number, where: string) => { for (const [i, c] of sets.entries()) for (const p of pairs) { const [a, b] = p.split(' ').map(k => (k[0] === '#' ? k : c['--' + k])), r = ratio(a, b); assert.ok(r >= min, `${where}${i ? '深色' : '淺色'} ${p}：${r.toFixed(2)}，要 ${min}`); } };

test('外殼的顏色：字和底的對比都過 WCAG AA，輸入框的邊看得到', () => {
  const css = read('web/styles.css'), root = colors(css, ':root'), sheet = colors(css, '.sheet,.drop', root);
  for (const [set, where] of [[root, '外殼 '], [sheet, '面板 ']] as const) {
    check(set, ['ink bg', 'ink ground', 'ink card', 'ink fill', 'dim bg', 'dim ground', 'dim card', 'dim fill', 'link bg', 'link ground', 'link card', 'link fill', 'red bg', 'red ground', 'red card', 'red fill', 'green ground', '#ffffff blue', '#ffffff #0068d1'], 4.5, where);
    check(set, ['edge card', 'edge ground', 'edge bg'], 3, where);
  }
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
  for (const t of engine.THEMES) { const c = colors(css, `html[data-theme="${t}"]`, base); check(c, ['text bg', 'text bg-card', 'text-dim bg', 'text-dim bg-card', 'text fill', 'accent bg', 'accent bg-card', 'accent fill', 'accent-ink accent', 'ok bg', 'warn bg-card', 'warn warn-soft', 'ok ok-soft', ...[1, 2, 3, 4, 5, 6, 7].map(n => `day-ink d${n}`)], 4.5, t + ' '); assert.equal(new Set([1, 2, 3, 4, 5, 6, 7].map(n => c[0]['--d' + n])).size, 7, t + ' 每天的顏色不能重複'); }
});
test('舊手機看不懂 light-dark() 時，有一份只有淺色的可以用；套不上去要報錯，不能默默變回原樣', () => {
  const css = read('shared/look.css'), all = withFallback(css), old = all.slice(all.indexOf('@supports not')); assert.doesNotMatch(old.slice(60), /light-dark\(/); assert.equal(old.split('{').length, old.split('}').length);
  assert.match(old, /html\[data-theme\] \{ color-scheme: light; --bg: #f5f5f7;/); assert.match(old, /html\[data-theme="tea"\]|--blue: #0066cc/);
  assert.ok(dress(read('skill/assets/template.html'), css).includes('--fill: light-dark(')); assert.throws(() => dress('<html></html>', css), /樣板改了/);
});

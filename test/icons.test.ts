import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (f: string) => readFileSync(new URL('../web/' + f, import.meta.url));
const size = (b: Buffer) => { assert.equal(b.subarray(1, 4).toString(), 'PNG'); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };

test('圖示：安裝到主畫面要用的都在、尺寸對；分頁上的和 icon.svg 是同一張（改了圖示要跑 npm run icons）', () => {
  const { icons } = JSON.parse(read('public/manifest.webmanifest').toString()) as { icons: { src: string; sizes: string; purpose?: string }[] };
  for (const i of icons) assert.equal(size(read('public/' + i.src)), i.sizes, i.src);
  assert.ok(icons.some(i => i.purpose === 'maskable')); assert.equal(size(read('public/apple-touch-icon.png')), '180x180'); for (const f of ['cover', 'home']) assert.equal(size(read(`public/${f}.png`)), '1200x630');
  const [, uri] = /<link rel="icon" href="data:image\/svg\+xml,([^"]+)"/.exec(read('index.html').toString())!, same = (s: string) => s.replace(/'/g, '"');
  assert.equal(same(decodeURIComponent(uri)), same(read('public/icon.svg').toString()));
});
test('首頁的連結貼到 LINE 有圖有介紹：圖是完整網址；不寫 og:url，不然邀請連結點進來會掉了後面那串', async () => {
  const { homePage } = await import('../server/page.ts'), html = homePage(read('index.html').toString(), 'https://trip.example.com');
  assert.match(html, /<meta property="og:image" content="https:\/\/trip\.example\.com\/home\.png">/); for (const k of ['og:title', 'og:description']) assert.match(html, new RegExp(`property="${k}" content="[^"]+"`)); assert.doesNotMatch(html, /og:url/);
});

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { closeShops, findShop, around, openShops, ready, shopsOn } from '../server/shops.ts';
import { core, listed } from '../server/names.ts';
import { kindOf } from '../server/kinds.ts';
import { FILE, OSAKA, shopSite, TAINAN } from './shop-site.ts';

let site: Awaited<ReturnType<typeof shopSite>>, dir = '';
const open = (o: { most?: number; again?: boolean } = {}) => { if (!o.again) { dir = mkdtempSync(join(tmpdir(), 'shops-')); dirs.push(dir); } site.asked.length = 0; openShops(site.url, dir, o.most); }, dirs: string[] = [], names = (a: { name: string }[] | null) => (a ?? []).map(s => s.name);
test.before(async () => { site = await shopSite(); for (const k of ['log', 'warn'] as const) mock.method(console, k, () => {}); });
test.afterEach(async () => { await closeShops(); site.releases = ['2026-11-18.0', '2026-12-16.0']; site.broken = 'no'; });
test.after(() => { site.close(); for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

test('沒有開就是沒得找，不會自己連出去', async () => {
  site.asked.length = 0; assert.equal(shopsOn(), false); assert.equal(await findShop(['福泰飯桌'], TAINAN), null); assert.deepEqual(await around(TAINAN, '吃的'), []); assert.equal(await ready(TAINAN), false); assert.equal(site.asked.length, 0);
});
test('只抓要去的那一帶，抓過就不再抓；用最新的那一版', async () => {
  open(); assert.ok(names(await findShop(['福泰飯桌'], TAINAN)).includes('福泰飯桌')); const first = site.asked.length, size = site.asked.filter(a => a.includes('bytes=')).slice(1).reduce((n, a) => { const [, x, y] = /=(\d+)-(\d+)/.exec(a)!; return n + +y - +x + 1; }, 0);
  assert.ok(site.asked.every(a => !a.includes('2026-11-18'))); assert.ok(size < FILE.length, '只抓那一塊要用的幾欄'); await around(TAINAN, '吃的'); await ready({ lat: 22.99, lng: 120.21 }); assert.equal(site.asked.length, first);
  assert.ok(names(await findShop(['美津の'], OSAKA)).includes('美津の')); assert.ok(site.asked.length > first, '去大阪才抓大阪'); assert.equal(await ready({ lat: 0, lng: 0 }), false, '海上什麼都沒有'); assert.deepEqual(await findShop(['福泰飯桌'], { lat: 0, lng: 0 }), []);
  // 關掉再開，抓過的還在
  await closeShops(); open({ again: true }); assert.ok((await around(TAINAN, '吃的')).length); assert.equal(site.asked.length, 0);
});
test('附近的：分種類，近的、靠得住的在前面；連鎖店、關門的、不確定有的、牙醫都不列；名字裡有的字可以挑', async () => {
  open(); const eat = await around(TAINAN, '吃的', { n: 50 }), all = names(eat); assert.ok(all.includes('福泰飯桌')); assert.ok(eat.every(s => s.kind === '吃的' && s.far! <= 800 && s.type)); for (const x of ['麥當勞', '關門大吉食堂', '好像有這家小館', '島入冰店']) assert.ok(!all.includes(x), x);
  assert.equal(await findShop(['關門大吉食堂'], TAINAN).then(a => names(a).includes('關門大吉食堂')), false); assert.ok(names(await around(TAINAN, '咖啡甜點')).includes('島入冰店'));
  const veg = await around(TAINAN, '吃的', { words: ['素食'], within: 2000 }); assert.ok(names(veg).includes('自然熟'), '店名沒寫素食，種類是素食的也算'); assert.ok(veg.every(s => /素/.test(s.name + s.type))); assert.ok(names(await around(TAINAN, '吃的', { words: ['牛肉湯'], within: 2000 })).every(n => n.includes('牛肉湯')));
});
test('名字：繁簡、外文名都找得到；奇怪的網址不收', async () => {
  open(); const [s] = (await findShop(['古早味台灣麵館'], TAINAN))!.filter(x => x.name === '古早味台湾面馆'); assert.ok(s); assert.equal(listed('古早味台灣麵館', s), 2); assert.equal(s.site, 'https://example.com/a'); assert.ok(names(await findShop(['Old Taiwan Noodles'], TAINAN)).includes('古早味台湾面馆'));
});
test('是不是同一家：多寫了街名、分店、少寫幾個字都算；差一個字、只有地名一樣的不算', () => {
  const is = (name: string, shop: string, o: { kind?: '吃的' | '景點' | '住宿'; often?: number } = {}) => Math.max(...[name, ...core(name)].map(x => listed(x, { name: shop, also: [], kind: o.kind ?? '吃的', ...o }, ['台南', '台北'])));
  for (const [a, b] of [['阿堂鹹粥', '阿堂鹹粥'], ['國華街阿松割包', '阿松割包'], ['度小月擔仔麵 中正旗艦店', '度小月擔仔麵'], ['阜杭豆漿', '台北市阜杭豆漿'], ['阿婆滷肉飯', '阿婆魯肉飯'], ['一蘭 渋谷店', '一蘭'], ['阿霞火雞肉飯', '阿霞（芳敏）火雞肉飯店']]) assert.equal(is(a, b), 2, `${a}＝${b}`);
  for (const [a, b] of [['蜷尾家', '蜷尾家甘味處'], ['江水號八寶冰', '江水號'], ['阿村牛肉湯', '阿村第二代牛肉湯']]) assert.equal(is(a, b), 1, `${a}＝${b}`);
  for (const [a, b] of [['阿明牛肉湯', '阿文牛肉湯'], ['陳記鱔魚意麵', '黃記鱔魚意麵'], ['海風老宅咖啡館', '老宅咖啡館'], ['神農街月光酒館', '神農街'], ['赤崁老宅冰室', '赤崁樓']]) assert.equal(is(a, b), 0, `${a}≠${b}`);
  assert.equal(is('七星潭海風民宿', '七星潭海灣民宿', { kind: '住宿' }), 0); assert.equal(is('道頓堀老舖章魚燒', '道頓堀', { often: 20 }), 0, '到處都有的是地名'); assert.equal(is('大安森林早午餐', '大安森林公園', { kind: '景點' }), 0);
});
test('分類：牙醫這種用不到的不收；不知道是什麼的只拿來對名字', () => {
  assert.equal(kindOf('dentist', 'dentist', '微笑牙醫'), null); assert.deepEqual(kindOf(null, null, '神農街'), { kind: '', what: '' }); assert.deepEqual(kindOf('casual_eatery', 'bakery', '舊來發餅舖'), { kind: '咖啡甜點', what: '麵包糕餅' }); assert.deepEqual(kindOf('restaurant', 'chinese_restaurant', '阿好蔬食'), { kind: '吃的', what: '素食' });
});
test('資料站連不上、回怪東西：當作沒得找，先休息，不會每個人都等一次', async () => {
  for (const how of ['down', 'garbage'] as const) { site.broken = how; open(); assert.equal(await findShop(['福泰飯桌'], TAINAN), null, how); const n = site.asked.length; assert.equal(shopsOn(), false); assert.equal(await findShop(['福泰飯桌'], TAINAN), null); assert.equal(site.asked.length, n); await closeShops(); }
});
test('網路上的舊版被拿掉了，換新的一版再抓；看不到新的就先用舊的', async () => {
  open(); await ready(TAINAN); site.releases = ['2027-01-20.0']; assert.ok(names(await findShop(['美津の'], OSAKA)).includes('美津の')); assert.ok(site.asked.some(a => a.includes('2027-01-20'))); assert.ok(names(await findShop(['福泰飯桌'], TAINAN)).includes('福泰飯桌'));
});
test('空間滿了，先丟太久沒人去的地方；要用的再抓回來', async () => {
  open({ most: 0.001 }); await ready(TAINAN); await ready(OSAKA); const n = site.asked.length; assert.ok((await findShop(['美津の'], OSAKA))!.length); assert.equal(site.asked.length, n, '剛抓的還在'); assert.ok(names(await findShop(['福泰飯桌'], TAINAN)).includes('福泰飯桌')); assert.ok(site.asked.length > n, '台南剛才丟了，再抓一次');
});
test('存的檔案壞了，整份丟掉重抓', async () => {
  open(); await ready(TAINAN); await closeShops(); for (const x of ['-wal', '-shm']) rmSync(join(dir, 'shops.db' + x), { force: true }); writeFileSync(join(dir, 'shops.db'), 'x'.repeat(9000)); open({ again: true }); assert.equal(await findShop(['福泰飯桌'], TAINAN), null);
  for (let i = 0; i < 50 && statSync(join(dir, 'shops.db'), { throwIfNoEntry: false }); i++) await new Promise(r => setTimeout(r, 20)); await closeShops(); open({ again: true }); assert.ok(names(await findShop(['福泰飯桌'], TAINAN)).includes('福泰飯桌'));
});

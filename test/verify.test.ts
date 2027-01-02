import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { applyOp, Turn, type Trip } from '../shared/trip.ts';
import { mockLLM, type Step } from './mock-llm.ts';

// 假的地圖：只有這幾個地方。範圍是 [南, 北, 西, 東]
const MAP: Record<string, { at: [number, number]; box?: number[]; also?: Record<string, string>; type?: string; road?: boolean; /** 城市、一區 */ area?: true; /** 只有在那附近找才有 */ near?: true; /** 查這些字的時候，不是它也回它 */ hears?: string; /** 要講到這個城市才找得到 */ asks?: string }> = {
  赤崁樓: { at: [22.9975, 120.2025] }, 臺南孔子廟: { at: [22.9905, 120.2042] }, 花園夜市: { at: [23.0112, 120.2005] }, 花園夜市停車場: { at: [23.0109, 120.1991] }, 神農街: { at: [22.9977, 120.1962] }, 林百貨: { at: [22.9917, 120.2024], also: { 'name:en': 'Hayashi Department Store' } },
  墾丁國家公園: { at: [21.98, 120.79], box: [21.88, 22.08, 120.68, 120.9] }, 度小月: { at: [22.9925, 120.2032] }, 台南大飯店: { at: [22.9956, 120.2065], type: 'hotel' }, 'Tour Eiffel': { at: [48.8583, 2.2945], also: { 'name:zh': '埃菲尔铁塔' } }, 'Siam Paragon': { at: [13.7468, 100.535] }, 國際通: { at: [26.2168, 127.6918], road: true }, 砂卡礑步道: { at: [24.1612, 121.6126] }, 臥佛寺: { at: [13.7465, 100.493] }, 해운대고양이골목길벽화마을: { at: [35.161, 129.162] }, 해운대해수욕장해변: { at: [35.1587, 129.1604] },
  松山文創園區: { at: [25.0438, 121.5606] }, 華山1914文化創意產業園區: { at: [25.044, 121.5294], hears: '華山文創園區' },
  // 同名的：井號後面只是用來分
  '中山公園#台北': { at: [25.0386, 121.56] }, '中山公園#台中': { at: [24.1447, 120.6848] }, 台中車站: { at: [24.1372, 120.6869] }, '春水堂#台北': { at: [25.04, 121.56] }, 鹿港天后宮: { at: [24.0567, 120.4328] }, '天后宮#1': { at: [23.9, 120.58] }, '天后宮#2': { at: [24.2, 120.5] }, '鼎泰豐#信義店': { at: [25.0334, 121.5301] },
  // 真的地圖就是這樣回的：「花蓮 七星潭」找不到；圖書館和博物館在隔壁，名字有六成像；沒有「赤崁蔬食」就拿別家蔬食來回
  七星潭: { at: [24.0258, 121.6323], near: true }, 北投溫泉博物館: { at: [25.1366, 121.5072] }, 臺北市立圖書館北投分館: { at: [25.1364, 121.5063], also: { alt_name: '北投圖書館' } }, 芳珍蔬食: { at: [22.9981, 120.2051], hears: '蔬食' }, 春木蔬食館: { at: [22.9962, 120.2044], hears: '蔬食' },
  沖繩美麗海水族館: { at: [26.6944, 127.878] }, 首里城跡の石材: { at: [26.6921, 127.9283] }, 首里城: { at: [26.217, 127.7195], also: { pref: '沖繩' } },
  景福宮: { at: [37.5798, 126.9767], type: 'castle' }, '景福宮#站': { at: [37.5758, 126.9735], type: 'station' }, '景福宮#餐廳': { at: [37.5206, 126.9909], type: 'restaurant' }, 南山公園: { at: [37.5512, 126.9909] },
  // 「都會公園」附近只找得到高雄的捷運站，寫了台南才找得到台南的；關山也有一間天后宮。武德殿有好幾座，林家古厝別的地方也有一棟
  '都會公園#站': { at: [22.7303, 120.3065], type: 'station' }, 臺南都會公園: { at: [22.9336, 120.2266], asks: '台南' }, '天后宮#關山': { at: [23.0466, 121.1633] }, 臺東天后宮: { at: [22.7553, 121.147], asks: '台東' }, 高雄武德殿: { at: [22.7, 120.28] }, 林家古厝: { at: [23.5, 120.45] }, 周家祖祠: { at: [23.51, 120.43] }, 鹽田生態村: { at: [23.15, 120.1] }, 碧龍宮: { at: [23.14, 120.3] },
  '南庄#中國': { at: [30.2, 115.1], area: true }, 南庄鄉: { at: [24.597, 120.999], area: true }, 高山站: { at: [36.1412, 137.2516], also: { country: '日本' } }, 高山市: { at: [36.1461, 137.2522], also: { country: '日本' }, area: true }, 高山村: { at: [24.9, 121.2], area: true },
};
const WEB: Record<string, string> = { 阿堂鹹粥: '台南早餐吃阿堂鹹粥，西門路上，早上五點開。', 謝宅: '謝宅是台南的老屋民宿，在西市場旁邊。' };
let llm: Awaited<ReturnType<typeof mockLLM>>, asked: { map: URL[]; web: string[]; /** 在背景查幾點開的，框很小 */ hours: string[] } = { map: [], web: [], hours: [] }, down: boolean | number = false, broke = 0; const real = globalThis.fetch; // down 是數字就只斷那幾次
test.before(async () => {
  llm = await mockLLM([], { fallback: body => ({ text: /在地圖上登記的名字/.test(JSON.stringify(body.messages.at(-1))) ? '1. สยามพารากอน｜Siam Paragon\n2. 不知道' : '好' }) }); Object.assign(process.env, { LLM_BASE_URL: llm.url, LLM_POLISH: 'off', OSRM_URL: 'off', NOMINATIM_URL: 'http://map.test', SEARXNG_URL: 'http://searx.test' });
  mock.method(globalThis, 'fetch', async (u: string | URL | Request, init?: RequestInit) => {
    const url = new URL(u instanceof Request ? u.url : u); if (url.hostname === '127.0.0.1') return real(u, init); if (down) { broke++; if (typeof down === 'number') down--; throw new Error('fetch failed'); } const q = url.searchParams.get('q')!;
    if (url.hostname === 'searx.test') { asked.web.push(q); return Response.json({ results: Object.entries(WEB).filter(([k]) => q.includes(k)).map(([title, content]) => ({ title, url: 'https://a.tw', content })) }); }
    const [x0, y1, x1, y0] = url.searchParams.get('viewbox')?.split(',').map(Number) ?? [-180, 90, 180, -90]; if (x1 - x0 < 0.3) asked.hours.push(q); else asked.map.push(url); const bits = [...q.replace(/台南|台北(?!車站)|台中(?!車站)|彰化|台東|\s/g, '')];
    return Response.json(Object.entries(MAP).filter(([k, m]) => (bits.every(c => (k + Object.values(m.also ?? {}).join('')).includes(c)) || (m.hears && q.includes(m.hears))) && (!m.near || x1 - x0 < 9) && (!m.asks || q.includes(m.asks)) && m.at[0] > y0 && m.at[0] < y1 && m.at[1] > x0 && m.at[1] < x1).map(([k, m]) => [k.split('#')[0], m] as const).map(([name, m]) => ({ name, display_name: name + ', 某市', lat: String(m.at[0]), lon: String(m.at[1]), type: m.type ?? 'attraction', category: m.road ? 'highway' : m.area ? 'boundary' : 'tourism', namedetails: { name, ...m.also }, boundingbox: (m.box ?? [m.at[0] - 0.0005, m.at[0] + 0.0005, m.at[1] - 0.0005, m.at[1] + 0.0005]).map(String) })));
  });
});
test.after(() => llm.close());
const at = (name: string, lat?: number, lng?: number) => ({ name, ...(lat !== undefined && { lat, lng }) }), base = (trip: Partial<Trip> = {}): Trip => ({ destination: '台南', startDate: '2027-03-12', days: [], ...trip });
/** 對一天，回哪些位置改了、哪些查不到 */
async function look(slots: object[], o: { dining?: object[]; trip?: Trip; heard?: string; /** 問地圖上登記的名字時，模型回什麼 */ says?: string | Error } = {}) {
  const { checker } = await import('../server/verify.ts'), turn = new Turn(o.trip ?? base()); turn.heard = o.heard ?? ''; turn.apply({ set: 'day', n: 1, value: { slots, ...(o.dining && { dining: o.dining }) } }); asked = { map: [], web: [], hours: [] };
  const c = checker(turn), r = await c.day(turn.trip!.days[0]); if (r.day) turn.apply({ set: 'day', n: 1, value: r.day }); const said: string[] = []; await c.again(async p => { said.push(p); if (o.says instanceof Error) throw o.says; return o.says ?? ''; }); const m = c.mark(); if (m) turn.apply(m); return { turn, c, said, lost: r.lost, moved: !!r.day, slots: turn.trip!.days[0].slots };
}

test('拿去查的只有名字：動作、說明、括號都拿掉；不是地方的不查', async () => {
  const { toFind } = await import('../server/names.ts');
  for (const [name, ...want] of [['赤崁樓', '赤崁樓'], ['抵達台南車站', '台南車站'], ['神農街散步', '神農街'], ['漁光島看夕陽', '漁光島'], ['安平古堡（熱蘭遮城）', '安平古堡'], ['安平老街＋安平樹屋', '安平老街', '安平樹屋'], ['安平老街與安平古堡', '安平老街', '安平古堡'], ['國華街：永樂市場', '國華街', '永樂市場'], ['大東夜市小吃', '大東夜市'], ['安平樹屋・德記洋行', '安平樹屋', '德記洋行'], ['ユニバーサル・スタジオ・ジャパン', 'ユニバーサル・スタジオ・ジャパン'], ['林百貨 Hayashi', '林百貨 Hayashi'], ['阿霞飯店', '阿霞飯店'], ['台南市區', '台南'],
    ['回飯店休息'], ['飯店 Check-in'], ['自由活動'], ['搭高鐵回台北'], ['台北 → 台南'], ['飯店附近散步'], ['藍染體驗'], ['租車'], ['寄放行李']]) assert.deepEqual(toFind(name), want, name);
});
test('是不是同一個地方：少一個字、多個城市名、簡體都算；只有真的一樣才拿來改位置', async () => {
  const { match } = await import('../server/names.ts'), m = (a: string, b: string, also: string[] = []) => match(a, { name: b, also }, ['台南']);
  assert.equal(m('赤崁樓', '赤嵌樓'), 2); assert.equal(m('赤崁樓', '赤崁樓'), 2); assert.equal(m('台南 林百貨', '林百貨'), 2); assert.equal(m('林百貨 Hayashi', '林百貨'), 2); assert.equal(m('伏見稻荷大社', '伏見稲荷大社'), 2); assert.equal(m('艾菲爾鐵塔', 'Tour Eiffel', ['埃菲尔铁塔']), 2);
  assert.equal(m('花園夜市', '花園夜市停車場'), 1); assert.equal(m('文章牛肉湯安平總店', '文章牛肉湯'), 1); assert.equal(m('台北101', '台北市'), 0); assert.equal(m('海風咖啡館', '海安路'), 0); assert.equal(m('林百貨', '林森路百貨公司地下停車場'), 0);
});
test('差一個字的常常是另一個地方，位置、幾點開都不能拿來用；同一個地方的不同寫法才算', async () => {
  const { match, mentions, flat } = await import('../server/names.ts'), m = (a: string, b: string, cities: string) => match(a, { name: b, also: [] }, cities.split('、'));
  for (const [a, b, c] of [['華山文創園區', '松山文創園區', '台北'], ['國立新美術館', '國立西洋美術館', '東京'], ['東大門市場', '南大門市場', '首爾'], ['宜蘭車站', '台北車站', '台北、宜蘭'], ['京都水族館', '大阪水族館', '大阪、京都'], ['大阪城', '京都城', '大阪、京都'], ['台北市立美術館', '新北市立美術館', '台北、新北'], ['中正紀念堂', '中山紀念堂', '台北'], ['桃園國際機場第一航廈', '桃園國際機場第二航廈', '台北'], ['台南市美術館一館', '台南市美術館2館', '台南'], ['象山步道', '虎山步道', '台北'], ['高鐵台南站', '高鐵台中站', '台南、台中'], ['高鐵台南站', '台南車站', '台南'], ['新左營車站', '左營車站', '高雄'], ['中央博物館', '佛教中央博物館', '首爾'],
    ['國立台灣博物館', '國立台灣歷史博物館', '台北'], ['東京車站', '東京車站畫廊', '東京'], ['太魯閣國家公園', '太魯閣國家公園管理處', '花蓮'], ['台南火車站', '台中火車站', '台南'], ['嘉義市立美術館', '嘉義市立美術館(蘭井街)', '嘉義'], ['% Arabica 京都 東山', '東山', '京都'], ['台中港', 'MITSUI OUTLET PARK 台中港', '台中']]) assert.notEqual(m(a, b, c), 2, `${a}≠${b}`);
  for (const [a, b, c] of [['華山文創園區', '華山1914文化創意產業園區', '台北'], ['國立新美術館', '国立新美術館', '東京'], ['台南市美術館一館', '臺南市美術館1館', '台南'], ['台南車站', '臺南火車站', '台南'], ['東京車站', '東京駅', '東京'], ['台南高鐵站', '高鐵臺南站', '台南'], ['國家歌劇院', '臺中國家歌劇院', '台中、南投'], ['京都清水寺', '清水寺', '大阪、京都'], ['士林夜市', '士林觀光夜市', '台北'], ['哲學之道', '哲学の道', '京都'], ['中央博物館', '韓國國立中央博物館', '首爾'], ['台南孔廟', '臺南孔子廟', '台南'], ['高雄市立美術館', '高雄市美術館', '高雄、屏東'], ['故宮博物院', '國立故宮博物院', '台北'], ['濱離宮恩賜庭園', '浜離宮恩賜庭園', '東京'], ['嵐山', '岚山', '京都'],
    ['太魯閣砂卡礑步道', '砂卡礑步道', '花蓮'], ['太魯閣國家公園 燕子口', '燕子口', '花蓮'], ['陽明山國家公園小油坑', '小油坑', '台北']]) assert.equal(m(a, b, c), 2, `${a}＝${b}`); assert.notEqual(m('墾丁國家公園', '太魯閣國家公園', '屏東、花蓮'), 2);
  assert.equal(m('宜蘭車站', '宜蘭', '宜蘭'), 1, '地圖上的車站常常只寫「宜蘭」'); assert.equal(mentions(flat('桃園機場第二航廈整修'), '桃園機場第一航廈'), false); assert.equal(mentions(flat('國立西洋美術館 營業時間'), '國立新美術館'), false); assert.equal(mentions(flat('華山1914文化創意產業園區｜逛展'), '華山文創園區'), true);
  // 先查到的松山，不能拿來當華山
  const r = await look([at('松山文創園區'), at('華山文創園區')], { trip: base({ destination: '台北' }) }); assert.deepEqual(r.slots.map(s => s.lng), [121.5606, 121.5294]); assert.deepEqual(r.lost, []); assert.equal((await look([at('松山文創園區', 25.0438, 121.5606), at('華山文創園區', 25.0478, 121.528)], { trip: base({ destination: '台北' }) })).slots[1].lng, 121.5294);
});
test('位置差太多就換成地圖上的；在範圍裡的大地方、差一點點的不動；沒寫的補上', async () => {
  let r = await look([at('赤崁樓', 22.9977, 120.2028), at('林百貨', 22.97, 120.24), at('神農街')]); assert.deepEqual(r.slots.map(s => [s.lat, s.lng]), [[22.9977, 120.2028], [22.9917, 120.2024], [22.9977, 120.1962]]); assert.deepEqual(r.lost, []); assert.equal(asked.map[0].searchParams.get('bounded'), '1'); assert.equal(asked.map[0].searchParams.get('q'), '赤崁樓');
  r = await look([at('墾丁國家公園', 21.95, 120.8)], { trip: base({ destination: '墾丁' }) }); assert.equal(r.moved, false);
  // 位置整個寫到別的城市去：附近找不到，用城市名再找一次
  r = await look([at('花園夜市', 25.03, 121.56)]); assert.deepEqual([r.slots[0].lat, r.slots[0].lng], [23.0112, 120.2005]); assert.deepEqual(asked.map.map(u => u.searchParams.get('q')), ['花園夜市', '台南 花園夜市']);
  // 一條路在地圖上切成好幾段，寫在另一段也是對的
  assert.equal((await look([at('國際通', 26.216, 127.6863)], { trip: base({ destination: '沖繩' }) })).moved, false);
});
test('寫對的不要搬走：別的城市有同名的、同名的好幾個、別家分店', async () => {
  const same = async (slots: object[], destination: string) => { const r = await look(slots, { trip: base({ destination }) }); assert.equal(r.moved, false, JSON.stringify(slots)); assert.deepEqual(r.lost, []); return r; };
  // 兩天在不同城市，各有一座中山公園：第二天不要用第一天查到的那座
  const { checker } = await import('../server/verify.ts'), days = [[at('中山公園', 25.0386, 121.56)], [at('中山公園', 24.1447, 120.6848)]], turn = new Turn(base({ destination: '台北、台中', days: days.map(slots => ({ slots })) as any })), c = checker(new Turn(base({ destination: '台北、台中' })));
  for (const d of turn.trip!.days) assert.equal((await c.day(d)).day, null);
  await same([at('天后宮', 24.0567, 120.4328)], '彰化'); assert.equal(asked.map.length, 1, '就在寫的位置上，名字多兩個字也是它'); await same([at('天后宮', 24.05, 120.7)], '彰化'); // 附近叫這個名字的不只一座，不知道是哪一座
  await same([at('台中車站', 24.1372, 120.6869), at('春水堂', 24.1477, 120.6736)], '台北'); // 台中那家沒登記，台北有一家
  await same([at('鼎泰豐（南西店）', 25.0525, 121.5205)], '台北');
  // 整天都寫到別的城市去才是真的錯了；沒寫位置的，也不要拿別的城市的來補
  let r = await look([at('赤崁樓', 25.04, 121.51), at('林百貨', 25.05, 121.52)]); assert.deepEqual(r.slots.map(s => s.lat), [22.9975, 22.9917]);
  r = await look([at('台中車站', 24.1372, 120.6869), at('春水堂')], { trip: base({ destination: '台北、台中' }) }); assert.equal(r.slots[1].lat, undefined); assert.deepEqual(r.lost, []);
});
test('別的地方同名的，不能把對的搬過去：附近沒有就用城市名再找；說不準是哪一個、隔一段路的，看跟同一天的其他幾站搭不搭', async () => {
  const pos = async (slots: object[], destination = '台南') => { const r = await look(slots, { trip: base({ destination }) }); assert.deepEqual(r.lost.filter(n => n !== '沒登記的老屋'), []); return r.slots.map(s => [s.lat, s.lng]); }, fort = at('赤崁樓', 22.9975, 120.2025), F = [22.9975, 120.2025];
  assert.deepEqual(await pos([at('都會公園', 22.9339, 120.2268)]), [[22.9339, 120.2268]], '高雄的捷運站不是它'); assert.deepEqual(asked.map.map(u => u.searchParams.get('q')), ['都會公園', '台南 都會公園']); assert.deepEqual(await pos([at('都會公園', 22.9536, 120.2466)]), [[22.9336, 120.2266]], '差兩公里多的照樣改得回來');
  assert.deepEqual(await pos([at('天后宮', 22.7553, 121.148)], '台東'), [[22.7553, 121.148]]); assert.deepEqual(await pos([at('天后宮', 22.77, 121.16)], '台東'), [[22.7553, 121.147]]); assert.deepEqual(await pos([at('武德殿', 22.99, 120.2047)]), [[22.99, 120.2047]], '高雄那座不是它');
  // 名字不是到處都有的，同一個城市裡隔一段路也是它；到別的城市那麼遠，旁邊又有同一天的別站，那是這裡的沒登記；離別站都遠，才是寫錯。只有它一站，就跟那個城市比
  assert.deepEqual(await pos([fort, at('鹽田生態村', 22.9918, 120.2061)]), [F, [23.15, 120.1]], '寫在市中心，其實在二十公里外'); assert.deepEqual(await pos([fort, at('碧龍宮', 22.9918, 120.2061)]), [F, [22.9918, 120.2061]], '宮廟常常有同名的'); assert.deepEqual(await pos([fort, at('碧龍宮', 23.12, 120.28)]), [F, [23.14, 120.3]]); assert.deepEqual(await pos([at('碧龍宮', 22.84, 120.33)]), [[22.84, 120.33]], '一天只有它一站，說不準是哪一座');
  const here = [22.9912, 120.2085], far = [23.4, 120.9], there = [23.5, 120.45]; assert.deepEqual(await pos([fort, at('林家古厝', ...(here as [number, number]))]), [F, here]); assert.deepEqual(await pos([fort, at('林家古厝', ...(far as [number, number]))]), [F, there]); assert.deepEqual(await pos([at('沒登記的老屋', 22.99, 120.21), at('林家古厝', ...(here as [number, number]))]), [[22.99, 120.21], here]); assert.deepEqual(await pos([at('林家古厝', ...(here as [number, number]))]), [here]);
  // 一天裡好幾站都查到同一帶去，是整天寫歪了；名字裡就寫了在哪裡的，再遠也是它
  assert.deepEqual(await pos([at('林家古厝', ...(here as [number, number])), at('周家祖祠', 22.99, 120.21)]), [there, [23.51, 120.43]]); assert.deepEqual(await pos([fort, at('高雄武德殿', 22.99, 120.2047)]), [F, [22.7, 120.28]]);
});
test('名字有一半像的，要它自己查到的才算；店家要一樣才算；一整天都沒寫位置，就到那個城市附近找', async () => {
  let r = await look([at('北投溫泉博物館'), at('北投圖書館')], { trip: base({ destination: '台北' }) }); assert.deepEqual(r.slots.map(s => s.lat), [25.1366, 25.1364], '不能把圖書館搬到隔壁的博物館'); assert.deepEqual(r.lost, []);
  assert.deepEqual((await look([at('赤崁樓', 22.9975, 120.2025)], { dining: [{ place: '赤崁蔬食' }] })).lost, ['赤崁蔬食'], '地圖回的是別家蔬食'); assert.deepEqual((await look([at('赤崁樓', 22.9975, 120.2025)], { dining: [{ place: '春木蔬食' }] })).lost, []);
  // 那一帶只有一塊叫「首里城跡の石材」的牌子，真的首里城在五十公里外。到處都有的名字，說不準是哪一個
  r = await look([at('沖繩美麗海水族館'), at('首里城')], { trip: base({ destination: '沖繩' }) }); assert.deepEqual(r.slots.map(s => [s.lat, s.lng]), [[26.6944, 127.878], [26.217, 127.7195]]); assert.deepEqual(r.c.got('首里城').at && [r.c.got('首里城').at!.lat, r.c.got('首里城').ok], [26.217, true]); r = await look([at('天后宮')], { trip: base({ destination: '彰化' }) }); assert.deepEqual([r.c.got('天后宮').ok, r.c.got('天后宮').at], [true, undefined]);
  // 景福宮有三個：宮、車站、離南山比較近的餐廳。寫的是景點就是那座宮；寫「景福宮站」才是車站
  r = await look([at('南山公園'), at('景福宮')], { trip: base({ destination: '首爾' }) }); assert.deepEqual([r.slots[1].lat, r.c.got('景福宮').at?.lat], [37.5798, 37.5798]); r = await look([at('景福宮', 37.5206, 126.9909)], { trip: base({ destination: '首爾' }) }); assert.equal(r.slots[0].lat, 37.5798);
  r = await look([at('七星潭')], { trip: base({ destination: '花蓮縣' }) }); assert.deepEqual([r.slots[0].lat, r.slots[0].lng, r.lost.length], [24.0258, 121.6323, 0]); assert.deepEqual(asked.map.map(u => [u.searchParams.get('q'), !!u.searchParams.get('viewbox')]), [['花蓮 七星潭', false], ['七星潭', true]], '花蓮在哪查表，不用問');
});
test('城市在哪：常去的查表，地圖會把澎湖找到寮國、台東找到青島；沒列到的先看台灣的，講了國家就看那個國家的；整個國家沒有', async () => {
  const { checker } = await import('../server/verify.ts'), { town, towns } = await import('../server/cities.ts'), where = async (destination: string, q = destination) => { asked = { map: [], web: [], hours: [] }; const p = await checker(new Turn(base({ destination }))).where(q); return p && [p.lat, p.lng]; }, known = (s: string) => { const p = town(s); return p && [p.lat, p.lng]; };
  for (const [s, ...p] of [['澎湖', 23.566, 119.566], ['台灣台東縣', 22.755, 121.15], ['臺東', 22.755, 121.15], ['法國巴黎', 48.86, 2.341], ['胡志明市', 10.775, 106.701], ['濟州島', 33.5, 126.53]] as const) { assert.deepEqual(await where(s), p, s); assert.equal(asked.map.length, 0, s); }
  assert.deepEqual(await where('北海道（札幌、小樽）', '小樽'), known('小樽')); assert.deepEqual(await where('南庄'), [24.597, 120.999]); assert.deepEqual(await where('日本高山'), [36.1461, 137.2522], '車站不算，要那個城市'); assert.equal(asked.map[0].searchParams.get('q'), '日本 高山'); assert.deepEqual(await where('高山'), [24.9, 121.2]);
  for (const s of ['日本', '歐洲', '環島', '法國']) assert.equal(town(s), null, s); assert.equal(town('南庄'), undefined); assert.equal(town('台南赤崁樓'), undefined);
  const all = towns(), home = all.slice(0, all.findIndex(t => t.name === '東京')).filter(t => !['香港', '澳門'].includes(t.name)); assert.ok(home.length > 45); for (const t of home) assert.ok(t.lat > 21.8 && t.lat < 26.5 && t.lng > 118.1 && t.lng < 122.2, t.name); assert.equal(new Set(all.map(t => t.name)).size, all.length); for (const t of all) assert.ok(Math.abs(t.lat) < 70 && Math.abs(t.lng) <= 180 && t.lng, t.name);
});
test('目的地有好幾個城市就都找；和歌山不是「和」歌山', async () => {
  assert.deepEqual((await look([at('海風老宅咖啡館', 34.2, 135.2)], { trip: base({ destination: '日本大阪、和歌山' }) })).lost, ['海風老宅咖啡館']); assert.deepEqual(asked.map.map(u => u.searchParams.get('q')), ['海風老宅咖啡館', '大阪 海風老宅咖啡館', '和歌山 海風老宅咖啡館']); assert.deepEqual(asked.web, ['海風老宅咖啡館 大阪 和歌山']);
});
test('地圖和網路上都沒有的記在行程上；使用者自己講的、原本就有的、不是地方的不懷疑', async () => {
  const fake = at('海風老宅咖啡館', 22.99, 120.2); let r = await look([at('赤崁樓', 22.9975, 120.2025), fake, at('回飯店休息', 22.99, 120.2)], { dining: [{ place: '阿堂鹹粥' }, { place: '巷口沒有這家' }] });
  assert.deepEqual(r.lost, ['海風老宅咖啡館', '巷口沒有這家']); assert.deepEqual(r.turn.trip!.doubt, r.lost); assert.deepEqual(asked.web, ['海風老宅咖啡館 台南', '阿堂鹹粥 台南', '巷口沒有這家 台南']);
  assert.deepEqual((await look([fake], { heard: '我想去海風老宅咖啡館，再排兩站' })).lost, []); assert.deepEqual((await look([fake], { trip: base({ days: [{ slots: [fake] }] }) })).lost, []); assert.equal(asked.map.length, 0, '原本就在的不用再查'); assert.deepEqual(asked.hours, ['海風老宅咖啡館'], '只在背景查一次它幾點開');
  // 換掉就不用再提醒；沒換的留著
  r = await look([fake, at('神農街', 22.9977, 120.1962)]); assert.equal(r.c.mark(), null, '沒有變就不用再送'); assert.equal(applyOp(r.turn.trip, { set: 'title', value: '台南' })!.trip.doubt!.length, 1); assert.equal(applyOp(r.turn.trip, { set: 'day', n: 1, value: { slots: [at('神農街', 22.9977, 120.1962)] } })!.trip.doubt, undefined);
});
test('前面多寫了地區：拆掉再查一次；店名不拆，剩下的到處都對得上', async () => {
  const { drop } = await import('../server/names.ts'); for (const [name, want] of [['太魯閣砂卡礑步道', '砂卡礑步道'], ['祇園八坂神社', '八坂神社'], ['赤崁樓', ''], ['安平古堡', ''], ['海風老宅咖啡館', ''], ['代官山蔦屋書店', ''], ['阿里山神木', '']]) assert.equal(drop(name), want, name);
  const r = await look([at('太魯閣砂卡礑步道', 24.159, 121.61)], { trip: base({ destination: '花蓮' }) }); assert.deepEqual(r.lost, []); assert.equal(r.moved, false, '不是一模一樣的名字，位置不動'); assert.deepEqual(asked.map.map(u => u.searchParams.get('q')), ['太魯閣砂卡礑步道', '砂卡礑步道']);
});
test('整份寫完問一次地圖上登記的名字，再查一次：大景點不會掛著查不到，編出來的還是會提醒', async () => {
  const trip = () => base({ destination: '曼谷' }), slots = [at('暹羅百麗宮', 13.7462, 100.5347), at('月光下的老宅咖啡', 13.75, 100.53)], doubt = async (says?: string | Error) => { const r = await look(slots, { trip: trip(), says }); assert.deepEqual(r.lost, ['暹羅百麗宮', '月光下的老宅咖啡']); assert.match(r.said[0], /曼谷[^]*當地文字｜英文[^]*1\. 暹羅百麗宮\n2\. 月光下的老宅咖啡$/); return r.turn.trip!.doubt; };
  assert.deepEqual(await doubt('1. สยามพารากอน｜Siam Paragon\n2. 不知道'), ['月光下的老宅咖啡']); assert.deepEqual(await doubt('1、สยามพารากอน | Siam Paragon\n2、ร้านกาแฟบ้านเก่า | Old House Cafe under the Moonlight'), ['月光下的老宅咖啡'], '硬翻的名字地圖上也沒有');
  assert.equal((await doubt(new Error('斷線')))!.length, 2, '沒回答就兩個都提醒'); assert.deepEqual((await look([at('赤崁樓', 22.9975, 120.2025)])).said, [], '都查得到就不用問');
  // 編出來的店被硬翻成附近有點像的地方，不能算；景點的正式名稱差一點就算
  const sea = await look([at('海雲貓巷咖啡', 35.16, 129.16), at('海雲台海水浴場', 35.159, 129.161), at('月光海景文旅', 35.16, 129.162)], { trip: base({ destination: '釜山' }), says: '1. 해운대 고양이 골목｜Haeundae Cat Alley\n2. 해운대 해변\n3. 해운대 해변' }); assert.deepEqual(sea.lost, ['海雲貓巷咖啡', '海雲台海水浴場', '月光海景文旅']); assert.deepEqual(sea.turn.trip!.doubt, ['海雲貓巷咖啡', '月光海景文旅']);
  // 在台灣，問來的名字要跟原本的像，不能拿另一家來頂
  const r = await look([at('海風老宅咖啡館', 22.99, 120.2)], { says: '1. 林百貨' }); assert.deepEqual(r.turn.trip!.doubt, ['海風老宅咖啡館']); assert.doesNotMatch(r.said[0], /當地文字/);
});
test('地圖服務沒回應：不知道就不說查不到，也不會每一站都等一次；偶爾出一次錯，再問一次就好', async t => {
  mock.method(console, 'warn', () => {}); down = true; broke = 0; t.after(() => { down = false; }); let r = await look([at('從來沒查過的甲', 22.99, 120.2), at('從來沒查過的乙', 22.98, 120.2), at('從來沒查過的戊', 22.97, 120.2), at('從來沒查過的己', 22.96, 120.2)]); assert.deepEqual(r.lost, []); assert.equal(r.turn.trip!.doubt, undefined); assert.equal(broke, 2);
  down = 1; r = await look([at('從來沒查過的庚', 22.99, 120.2), at('從來沒查過的辛', 22.98, 120.2), at('林百貨', 22.97, 120.24)]); assert.deepEqual(r.lost, ['從來沒查過的庚', '從來沒查過的辛']); assert.equal(r.slots[2].lat, 22.9917);
});
test('地點查詢整批失敗兩次，就叫模型往下寫，不要一查再查', async t => {
  const { makeTools } = await import('../server/tools.ts'), tools = makeTools(new Turn(null), { op() {}, source() {} }) as any, go = (...queries: string[]) => tools.search_places.execute({ queries }, {}); down = true; t.after(() => { down = false; });
  assert.match((await go('從來沒查過的丙')).從來沒查過的丙, /失敗/); assert.match(await go('從來沒查過的丁'), /這一輪不用再查/); down = false; assert.match(await go('赤崁樓'), /這一輪不用再查/);
});

const user = (text: string) => ({ id: 'u', role: 'user' as const, parts: [{ type: 'text' as const, text }] });
async function run(script: Step[], text = '台南一天，直接排', mode?: 'text', trip: Trip | null = null) {
  const { runAgent } = await import('../server/agent.ts'), { getModel } = await import('../server/model.ts'); llm.script = script; llm.seen.length = 0; const chunks: any[] = []; for await (const c of runAgent({ model: getModel('mock-qwen'), messages: [user(text)], trip, ...(mode && { mode }) }) as unknown as AsyncIterable<any>) chunks.push(c);
  const ops = chunks.filter(c => c.type === 'data-op').map(c => c.data); return { ops, trip: ops.reduce<Trip | null>((t, o) => applyOp(t, o)?.trip ?? t, trip)!, doubt: chunks.find(c => c.type === 'data-doubt')?.data };
}
const slot = (name: string, time: string, lat = 22.97, lng = 120.22) => ({ name, time, lat, lng, period: 'morning', openingHours: '全天開放', closedDays: '無休' });
test('用工具寫：當場告訴模型哪個查不到，它換掉就沒事；同一天不會一直唸', async () => {
  const day = (...slots: object[]): Step => ({ calls: [{ name: 'set_day', args: { n: 1, day: { slots } } }] }), start: Step = { calls: [{ name: 'set_trip', args: { title: '台南一天', destination: '台南', startDate: '2027-03-12', dayCount: 1 } }] };
  let r = await run([start, day(slot('海風老宅咖啡館', '09:00–10:00'), slot('赤崁樓', '10:30–11:30')), day(slot('林百貨', '09:00–10:00'), slot('赤崁樓', '10:30–11:30')), { text: '排好了。' }, { text: '好' }, { text: '好' }, { text: '好' }]);
  const told = llm.seen.flatMap(b => b.messages).filter((m: any) => m.role === 'tool').map((m: any) => String(m.content)); assert.ok(told.some(s => s.includes('PLACES') && s.includes('「海風老宅咖啡館」')), '模型要看得到'); assert.equal(r.trip.doubt, undefined); assert.equal(r.doubt, undefined); assert.deepEqual([r.trip.days[0].slots[0].lat, r.trip.days[0].slots[1].lat], [22.9917, 22.9975], '位置也換成地圖上的');
  r = await run([start, day(slot('海風老宅咖啡館', '09:00–10:00')), day(slot('月光老宅咖啡館', '09:00–10:00')), { text: '排好了。' }, { text: '好' }, { text: '好' }, { text: '好' }]); assert.deepEqual(r.trip.doubt, ['月光老宅咖啡館']); assert.deepEqual(r.doubt, ['月光老宅咖啡館']);
  assert.equal(new Set(llm.seen.flatMap(b => b.messages).filter((m: any) => m.role === 'tool' && String(m.content).includes('PLACES')).map((m: any) => m.content)).size, 1);
});
test('寫一天就記一次查不到的，中途按停止才不會漏掉；整份寫完問過正式名稱，查得到的就拿掉。兩種寫法都一樣', async () => {
  const slots = [slot('暹羅百麗宮', '09:00–10:00', 13.7462, 100.5347), slot('月光下的老宅咖啡', '10:30–11:30', 13.75, 100.53)], two = [slot('臥佛寺', '09:00–10:00', 13.7465, 100.493)], head = { title: '曼谷兩天', destination: '曼谷', startDate: '2027-03-12' }, both = ['暹羅百麗宮', '月光下的老宅咖啡'];
  const steps = (r: { ops: any[] }) => r.ops.filter(o => o.set === 'doubt' || o.set === 'day').map(o => (o.set === 'day' ? o.n : o.value));
  let r = await run([{ calls: [{ name: 'set_trip', args: { ...head, dayCount: 2 } }] }, { calls: [{ name: 'set_day', args: { n: 1, day: { slots } } }] }, { calls: [{ name: 'set_day', args: { n: 2, day: { slots: two } } }] }, { text: '排好了。' }], '曼谷兩天，直接排'); assert.deepEqual(steps(r), [1, both, 2, ['月光下的老宅咖啡']]); assert.deepEqual(r.doubt, ['月光下的老宅咖啡']);
  assert.equal(llm.seen.filter(b => /在地圖上登記的名字/.test(JSON.stringify(b.messages))).length, 1, '整份只問一次');
  r = await run([{ text: `排好了。\n<trip-ops>\n${[...Object.entries(head).map(([set, value]) => ({ set, value })), { set: 'day', n: 1, value: { slots } }, { set: 'day', n: 2, value: { slots: two } }].map(o => JSON.stringify(o)).join('\n')}\n</trip-ops>` }], '曼谷兩天，直接排', 'text'); assert.deepEqual(steps(r), [1, 2, both, ['月光下的老宅咖啡']]); assert.deepEqual(r.trip.doubt, ['月光下的老宅咖啡']);
});
test('一次叫兩個工具：查地圖的時候另一個拿掉一天、插了一天，查到的要寫回對的那一天；文字模式改完又拿掉別天，改的那天照樣要對', async () => {
  const day = (name: string, lat = 22.97, lng = 120.22) => ({ slots: [slot(name, '10:00–11:00', lat, lng)] }), trip = base({ title: '台南 4 天 3 夜', goal: 4, days: [day('神農街', 22.9977, 120.1962), day('臺南孔子廟', 22.9905, 120.2042), day('花園夜市', 23.0112, 120.2005), day('赤崁樓', 22.9975, 120.2025)] }), names = (t: Trip) => t.days.map(d => `${d.slots[0].name}@${d.slots[0].lat}`).join(), set = (n: number, name: string) => ({ name: 'set_day', args: { n, day: day(name) } }), end = Array<Step>(4).fill({ text: '改好了。' });
  const A = '神農街@22.9977', B = '臺南孔子廟@22.9905', C = '花園夜市@23.0112', D = '赤崁樓@22.9975', X = '林百貨@22.9917', Y = '台中車站@24.1372', go = async (...calls: { name: string; args: object }[]) => names((await run([{ calls }, ...end], '改一下', undefined, structuredClone(trip))).trip);
  assert.equal(await go(set(4, '林百貨'), { name: 'remove_day', args: { n: 2 } }), [A, C, X].join(), '不會變成兩天'); assert.equal(await go(set(3, '林百貨'), { name: 'remove_day', args: { n: 2 } }), [A, X, D].join(), '後面那天不會被蓋掉'); assert.equal(await go(set(2, '林百貨'), { name: 'remove_day', args: { n: 2 } }), [A, C, D].join(), '拿掉的那天不會又跑回來');
  assert.equal(await go(set(3, '林百貨'), { name: 'insert_day', args: { n: 1, day: day('台中車站', 24.1372, 120.6869) } }), [Y, A, B, X, D].join()); assert.equal(await go(set(2, '林百貨'), set(2, '台中車站')), [A, Y, C, D].join(), '同一天寫兩次，後面那次算數，位置不能是前面那次的');
  const text = async (...ops: object[]) => names((await run([{ text: `改好了。\n<trip-ops>\n${ops.map(o => JSON.stringify(o)).join('\n')}\n</trip-ops>` }, ...end], '改一下', 'text', structuredClone(trip))).trip), put = (n: number) => ({ set: 'day', n, value: day('林百貨') });
  assert.equal(await text(put(4), { remove: 'day', n: 2 }), [A, C, X].join()); assert.equal(await text(put(3), { insert: 'day', n: 2, value: day('台中車站', 24.1372, 120.6869) }), [A, Y, B, X, D].join());
});
test('模型不能自己把查不到的記號拿掉', () => {
  const t = new Turn(base({ days: [{ slots: [at('甲', 1, 1)] }], doubt: ['甲'] })); t.apply(t.guard({ set: 'doubt', value: [] })); assert.deepEqual(t.trip!.doubt, ['甲']);
});
test('推薦的住宿也要對：地圖上有、或網路上有人提過都算；都沒有的跟模型說一次，記在行程上', async () => {
  const hotels = (...names: string[]) => [{ area: '中西區', reason: '走得到', options: names.map(name => ({ tier: '中價位', name })) }], write = (...names: string[]): Step => ({ calls: [{ name: 'set_section', args: { section: 'hotelAreas', value: hotels(...names) } }] });
  const start: Step[] = [{ calls: [{ name: 'set_trip', args: { title: '台南一天', destination: '台南', startDate: '2027-03-12', dayCount: 1 } }] }, { calls: [{ name: 'set_day', args: { n: 1, day: { slots: [slot('赤崁樓', '10:30–11:30')] } } }] }], end = Array<Step>(4).fill({ text: '好' });
  let r = await run([...start, write('台南大飯店', '謝宅', '月光海景文旅'), { text: '排好了。' }, ...end]); assert.deepEqual(r.trip.doubt, ['月光海景文旅']); assert.deepEqual(r.doubt, ['月光海景文旅']);
  assert.ok(llm.seen.flatMap(b => b.messages).some((m: any) => m.role === 'tool' && /PLACES.*「月光海景文旅」/.test(String(m.content))));
  r = await run([...start, write('月光海景文旅'), write('台南大飯店'), { text: '排好了。' }, ...end]); assert.equal(r.trip.doubt, undefined, '換掉就沒事'); assert.equal(r.doubt, undefined);
  // 小模型用文字格式寫的，寫完一起對
  r = await run([{ text: `排好了。\n<trip-ops>\n${[{ set: 'title', value: '台南一天' }, { set: 'destination', value: '台南' }, { set: 'startDate', value: '2027-03-12' }, { set: 'day', n: 1, value: { slots: [slot('赤崁樓', '10:30–11:30')] } }, { set: 'hotelAreas', value: hotels('月光海景文旅', '謝宅') }].map(o => JSON.stringify(o)).join('\n')}\n</trip-ops>` }, ...end], '台南一天，直接排', 'text'); assert.deepEqual(r.trip.doubt, ['月光海景文旅']);
});

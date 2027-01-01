// 名字對名字：AI 寫的這個地方，跟地圖上、店家清單上的是不是同一個。全是看字，不連外。
import { trad } from '../shared/words.ts';
import type { Kind } from './kinds.ts';
import type { Spot } from './places.ts';
import type { Shop } from './shops.ts';

/** 前面的動作、後面的說明，不是名字的一部分 */
const HEAD = /^(?:抵達|到達|前往|參觀|走訪|造訪|漫步|散步|逛逛|逛|遊覽|夜遊|夜訪|步行[至到]|走到|搭車[至到]|回到?(?=飯店|旅館|民宿|家|住))+/;
const TAIL = /(?:散步|漫步|巡禮|走走|逛逛|逛街|閒逛|購物|採買|覓食|小吃|美食|早餐|(?<!早)午餐|晚餐|宵夜|消夜|下午茶|用餐|[看賞等]?(?:夕陽|日落|日出|夜景)|周邊|週邊|附近|一帶|市區|外觀|拍照|打卡|半日遊|一日遊|商圈|自由活動|出發|抵達|集合|搭[車船]|轉[車乘])+$/;
/** 整句都在講做什麼，不是一個地方 */
const IDLE = /^(?:(?:飯店|旅館|民宿|住宿|酒店|青旅|住處|家|休息|睡|入住|退房|check.?(?:in|out)|[寄存放拿領取]+行李|整理行李|打包|自由(?:活動|時間|行程)|租車|還車|取車|加油|集合|解散|[回返][家程]|賦歸|市區|機場接送)+|搭.*|.*(?:體驗|DIY|課程?|教學|導覽|工作坊))$/i;
/** 「抵達台南車站」「安平古堡（熱蘭遮城）」拿去查的名字，最多兩個；不是地方的（回飯店休息）沒有 */
export function toFind(name: string): string[] {
  if (/[→⇒➔]|->/.test(name)) return [];
  const bits = name.replace(/[（(【[][^）)】\]]*[）)】\]]/g, ' ').split(/[＋+／/、，,｜|：:&＆]|\s[-–—]\s|(?<![ァ-ヺー])[・·](?![ァ-ヺー])|(?<=\S{2})與(?=\S{2})/); // 片假名中間的「・」是名字的一部分
  return [...new Set(bits.map(b => b.trim().replace(HEAD, '').replace(TAIL, '').trim()))].filter(b => b.length > 1 && !IDLE.test(b.replace(/\s/g, ''))).slice(0, 2);
}
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, wide = (s: string) => s.match(CJK)?.length ?? 0;
export const flat = (s: string) => trad(s).normalize('NFKC').toLowerCase().replace(/臺/g, '台').replace(/[^\p{L}\p{N}]+/gu, '');
/** 名字裡只有它才有的部分：城市名、隔著空格的英文名、哪一家分店都拿掉。「台南 林百貨 Hayashi」→「林百貨」 */
export function own(s: string, cities: string[] = []): string {
  const cut = (x: string) => { const f = flat(x), y = cities.reduce((a, c) => a.replace(new RegExp(flat(c) + '[市縣]?'), ''), f).replace(/(?:總店|本店|創始店|旗艦店|分店|門市)$/, ''); return y.length > 1 ? y : f; };
  const a = cut(s.split(/\s+/).filter(w => wide(w)).join('')); return wide(a) > 1 ? a : cut(s);
}
/** 像店家、住宿的。編出來的幾乎都是這種，對的時候要嚴一點 */
export const SHOP = /咖啡|茶|酒|食堂|餐廳|小館|冰室|書店|民宿|旅館|旅店|文旅|行館|甜點|麵包|[店屋坊舖鋪]$/;
/** 名字看得出來賣什麼的，先看店家清單，不用去地圖排隊 */
const EAT = /[粥麵飯湯鍋包餃粽粿糕餅冰茶]$|牛肉|羊肉|雞肉|鴨肉|鵝肉|魚丸|蝦仁|豆花|豆漿|肉圓|割包|壽司|拉麵|燒肉|火鍋|早點|早午餐|咖哩|串燒|居酒屋|小吃|飯桌|炒鱔|米糕/, KINDS: [RegExp, Kind][] = [[/飯店|酒店|旅[館店宿]|民宿|文旅|行館|青旅|hotel|hostel/i, '住宿'], [/酒[吧館]|餐酒|居酒|\b(?:bar|pub)\b/i, '酒吧'], [/咖啡|茶|冰|甜|豆花|果汁|麵包|蛋糕|喫茶|caf[eé]|coffee/i, '咖啡甜點'], [/書[店局屋]|市集|百貨|商[店場]|選物|伴手/, '買東西']];
export const kindOf = (name: string): Kind => KINDS.find(([re]) => re.test(name))?.[1] ?? '吃的';
/** 看名字就知道是賣東西、給人住的 */
export const shopish = (name: string) => SHOP.test(name) || EAT.test(name);
/** 「島入冰店（冰品，走過去 130 公尺）」 */
export const label = (s: Shop) => `${s.name}（${s.type}${s.far === undefined ? '' : `，${s.far < 1000 ? `${s.far} 公尺` : `${(s.far / 1000).toFixed(1)} 公里`}`}）`;
/** 講得出名字的吃法，長的先認。國外的招牌不是中文，後面是當地的寫法 */
const DISH = ('牛肉湯 牛肉麵 羊肉爐 羊肉湯 薑母鴨 麻油雞 鴨肉 鵝肉 虱目魚 鱔魚意麵 鍋燒意麵 擔仔麵 陽春麵 意麵 涼麵 米粉 鹹粥 米糕 油飯 滷肉飯 肉燥飯 爌肉飯 火雞肉飯 雞肉飯 排骨飯 便當 碗粿 肉粽 割包 肉圓 潤餅 春捲 棺材板 蚵仔煎 蝦捲 蝦仁飯 臭豆腐 鹽酥雞 雞排 水煎包 小籠包 水餃 鍋貼 餛飩 蔥油餅 蛋餅 飯糰 豆漿 燒餅 熱炒 海鮮 ' +
  '拉麵|ラーメン|らーめん|ramen 烏龍麵|うどん 蕎麥麵|そば|蕎麦 壽司|寿司|鮨|すし|sushi 丼飯|丼 天婦羅|天ぷら|天麩羅 咖哩|カレー|curry 豬排|とんかつ|カツ 鰻魚|うなぎ|鰻 章魚燒|たこ焼き|たこやき 大阪燒|お好み焼|文字燒|もんじゃ 串炸|串かつ|串カツ 燒鳥|焼鳥|焼き鳥|やきとり 燒肉|焼肉|烤肉|갈비|고기|bbq 居酒屋 壽喜燒|すき焼 牛舌|牛タン 和牛 懷石|懐石 炸雞|치킨|からあげ 冷麵|냉면 拌飯|비빔밥 豆腐鍋|순두부 部隊鍋|부대찌개 人蔘雞|삼계탕 辣炒年糕|떡볶이 河粉|phở|pho 法國麵包|bánh_mì 冬蔭|tom_yum 打拋 芒果糯米 飲茶|點心|dim_sum 燒臘|燒味 雲吞麵|雲吞 茶餐廳 麻辣鍋 涮涮鍋|しゃぶ 火鍋|鍋 披薩|pizza 漢堡|burger 牛排|steak ' +
  '早午餐|brunch 豆花 愛玉 仙草 湯圓 芋圓 刨冰|剉冰|かき氷|빙수|冰 冰淇淋|ice_cream|gelato|アイス 甜甜圈|donut 鬆餅|pancake|パンケーキ 蛋糕|cake|ケーキ 麵包|bakery|パン|빵 和菓子 抹茶 咖啡|coffee|cafe|café|珈琲|コーヒー|カフェ|커피|카페 珍珠奶茶|奶茶 酒吧|bar|バー').split(' ').map(w => w.replaceAll('_', ' ').split('|'));
/** 這句話講到哪幾種吃的。「牛肉湯」講過，就不再算「湯」 */
export function dishes(s: string): string[] { const out: string[] = []; let t = s.normalize('NFKC').toLowerCase(); for (const d of [...DISH].sort((a, b) => b[0].length - a[0].length)) { const w = d.find(w => /[^ -~]/.test(w) && t.includes(w)); if (w) { out.push(d[0]); t = t.replaceAll(w, '，'); } } return out; }
/** 找店的時候，一個詞換成招牌上可能的幾種寫法 */
export const spell = (w: string) => DISH.find(d => d.includes(w.toLowerCase())) ?? [w];
const words = new Intl.Segmenter('zh-Hant', { granularity: 'word' });
/** 「太魯閣砂卡礑步道」前面多寫了地區，地圖上只有「砂卡礑步道」。剩下太短的、是店的不拆，「海風老宅咖啡館」拆出來的「老宅咖啡館」到處都對得上 */
export function drop(name: string): string { const first = [...words.segment(name)][0]?.segment ?? '', rest = name.slice(first.length); return first.length > 1 && wide(rest) > 3 && !SHOP.test(rest) ? rest.trim() : ''; }
/** 兩串字照順序有幾個一樣 */
export function same(a: string, b: string): number {
  let row = Array<number>(b.length + 1).fill(0);
  for (const x of a) { const next = [0]; for (let i = 0; i < b.length; i++) next.push(x === b[i] ? row[i] + 1 : Math.max(row[i + 1], next[i])); row = next; }
  return row[b.length];
}
/** 地圖上這個是不是他寫的那個：2 就是，1 應該是，0 不是。只有 2 才拿來改位置，「花園夜市停車場」證明得了有花園夜市，但不是花園夜市 */
export function match(name: string, spot: Pick<Spot, 'name' | 'also'>, cities: string[] = []): 0 | 1 | 2 {
  const a = own(name, cities), least = wide(a) ? 0.5 : 0.6;
  return Math.max(0, ...[spot.name, ...spot.also].map(x => own(x, cities)).filter(Boolean).map(b => { const n = same(a, b), mine = n / a.length, its = n / b.length; return a === b || (a.length > 2 && mine >= 0.8 && its >= 0.65) ? 2 : mine >= least && its >= 0.3 ? 1 : 0; })) as 0 | 1 | 2;
}
/** 地名結尾的不是店：「神農街月光酒館」前面三個字是一條街 */
const AREA = /(?:[街路巷寺宮廟橋城港站園場市閣塔山湖溪島灣前町區里村]|丁目|大學|通り|駅)$/;
/** 同一個字的不同寫法，招牌上都有人用 */
const SAME: Record<string, string> = { 魯: '滷', 担: '擔', 卷: '捲', 舂: '精', 荳: '豆', 粄: '粿', 羮: '羹', 蚝: '蚵', 菓: '果', 餻: '糕' }, even = (s: string) => s.replace(/[魯担卷舂荳粄羮蚝菓餻]/g, c => SAME[c]);
/** 前面多寫了在哪條街、後面多寫了哪家分店：「國華街阿松割包」「度小月擔仔麵 中正旗艦店」。剩下兩個字的（一蘭）要後面真的像分店才拆 */
export function core(name: string): string[] {
  const s = name.trim(), road = /^\S{1,4}?(?:老街|[街路]|夜市|市場|商圈|車站)(?:口|旁|邊|裡)?\s*(\S.{2,})$/.exec(s)?.[1], m = /^(\S.*?)\s+(\S{1,10}(?:[店館]|支店))$/.exec(s), head = m ? flat(m[1]) : '';
  return [road ?? '', m && (head.length > 2 || (head.length > 1 && !/咖啡|茶|酒|餐|食|冰|書|甜|麵|館$/.test(m[2]))) ? m[1] : ''].filter(Boolean);
}
/** 名字裡的英文，到處都有的字不算：「友愛街旅館 U.I.J」跟「U.I.J Hotel & Hostel」是同一家。太短的看不準 */
const latin = (s: string) => { const w = (s.normalize('NFKC').replace(/(?<=\b[A-Za-z])\.(?=[A-Za-z]\b)/g, '').match(/\p{Script=Latin}[\p{Script=Latin}'’]*/gu) ?? []).filter(x => !COMMON.test(x)).join(''); return w.length > 3 || /^[A-Z]{3}$/.test(w) ? w.toLowerCase() : ''; };
const COMMON = /^(?:the|and|of|by|at|in|de|la|le|old|new|big|little|hotel|hostel|motel|inn|house|home|homestay|guesthouse|bnb|resort|stay|cafe|café|coffee|tea|bar|pub|bistro|restaurant|kitchen|food|bakery|dessert|shop|store|studio|book|books|space|taiwan|tainan|taipei|taichung|kaohsiung|hualien|tokyo|osaka|kyoto|japan)$/i;
/** 店家清單上這一家是不是他寫的那家。清單一帶就十幾萬筆，像的一定找得到，所以比地圖嚴：2 是同一家，位置可以用；1 是同一家的別種叫法（「蜷尾家」「蜷尾家甘味處」），只知道真的有。差一個字的不算（「七星潭海風民宿」和「七星潭海灣民宿」是兩家） */
export function listed(name: string, shop: Pick<Shop, 'name' | 'also' | 'kind' | 'often'>, cities: string[] = []): 0 | 1 | 2 {
  const a = even(own(name, cities)), en = latin(name); if (en && [shop.name, ...shop.also].some(x => latin(x) === en)) return 2;
  return Math.max(0, ...[shop.name, ...shop.also].flatMap(x => [x, x.replace(/[（(【[][^）)】\]]*[）)】\]]/g, '')]).map(x => even(own(x, cities))).filter(Boolean).map(b => {
    if (a === b) return 2; const [s, l] = a.length < b.length ? [a, b] : [b, a], head = l.startsWith(s), n = same(a, b); if (s.length < 3 || n < s.length) return 0;
    // 短的那個每個字都在長的裡面。差很多的，要開頭一樣、又不是地名（「道頓堀」在一百多家的店名裡）才算
    if (s.length / l.length >= 0.7 && (head || a.slice(0, 2) === b.slice(0, 2))) return 2; if (!/吃|甜|酒|買/.test(shop.kind) || AREA.test(s) || (shop.often ?? 0) > 8) return 0;
    return head || (s === a && s.length > 3 && a.slice(0, 2) === b.slice(0, 2)) ? 1 : 0;
  })) as 0 | 1 | 2;
}
/** 這段字有沒有提到它：開頭兩個字對得上，後面照順序有七成一樣就算 */
export function mentions(text: string, name: string): boolean {
  const k = own(name); for (let i = text.indexOf(k.slice(0, 2)); i >= 0; i = text.indexOf(k.slice(0, 2), i + 1)) if (same(k, text.slice(i, i + k.length + 3)) >= k.length * 0.7) return true;
  return false;
}

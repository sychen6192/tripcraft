// 名字對名字：AI 寫的這個地方，跟地圖上、店家清單上的是不是同一個。全是看字，不連外。
import { holds, leadOf } from '../shared/spots.ts';
import { same, trad } from '../shared/words.ts';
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
/** 同一個字的別種寫法：日本的漢字（「伏見稲荷大社」）、香港的、招牌上的（「魯肉飯」「担仔麵」）。兩個兩個一組 */
const ODD = new Map([...'沢澤戸戶広廣国國県縣浜濱辺邊桜櫻竜龍滝瀧関關条條伝傳楽樂栄榮静靜学學会會宝寶鉄鐵図圖庁廳湾灣歩步円圓万萬対對当當体體旧舊帰歸斎齋斉齊浅淺塩鹽稲稻芸藝豊豐黒黑横橫発發変變観觀覧覽総總郷鄉仏佛蔵藏満滿徳德桟棧焼燒恵惠軽輕亀龜応應覚覺実實巌巖嶋島峯峰瀬瀨亜亞駆驅団團売賣麦麥戦戰砕碎緑綠礼禮霊靈歴歷恋戀労勞楼樓録錄経經継繼渓溪茎莖薫薰権權厳嚴効效恒恆鉱礦号號済濟雑雜参參蚕蠶残殘児兒写寫釈釋寿壽収收渋澀獣獸縦縱奨獎状狀乗乘浄淨畳疊縄繩穣穰醸釀触觸尽盡粋粹酔醉穂穗随隨数數声聲専專践踐銭錢潜潛繊纖禅禪双雙壮壯捜搜巣巢争爭窓窗荘莊装裝増增属屬続續帯帶滞滯択擇担擔単單弾彈断斷遅遲昼晝虫蟲鋳鑄聴聽鎮鎮転轉点點灯燈闘鬪独獨読讀悩惱脳腦拝拜廃廢髪髮抜拔蛮蠻払拂宮宮薬藥与與誉譽揺搖様樣謡謠来來頼賴両兩猟獵塁壘齢齡炉爐彦彥鶏雞鷄雞氷冰桧檜舘館衞衛麪麵裏裡羣群着著爲為衆眾眞真啓啟綫線鈎鉤牀床粧妝坂阪嵌崁埃艾魯滷卷捲舂精荳豆粄粿羮羹蚝蚵菓果餻糕'].flatMap((c, i, a) => (i % 2 ? [] : [[c, a[i + 1]] as const]))), ODDS = new RegExp(`太魯閣|秘魯|埃[及西]|[${[...ODD.keys()].join('')}]`, 'g');
/** 換成台灣的寫法。「魯肉飯」是滷肉飯，「太魯閣」還是太魯閣：地名換掉就查不到那張表了 */
export const kanji = (s: string) => s.replace(ODDS, c => ODD.get(c) ?? c);
/** 算過的先記著：同一個名字要跟附近一百多家比 */
const kept = <T>(f: (s: string) => T, most = 4000) => { const m = new Map<string, T>(); return (s: string): T => { if (s.length > 80) return f(s); const had = m.get(s); if (had !== undefined) return had; if (m.size >= most) m.clear(); const x = f(s); m.set(s, x); return x; }; };
export const flat = kept((s: string) => kanji(trad(s).normalize('NFKC').toLowerCase().replace(/臺/g, '台')).replace(/[^\p{L}\p{N}]+/gu, ''));

// —— 是不是同一個名字 ——
/** 有寫沒寫都是同一個地方的字拿掉，同一種地方的幾種講法換成一樣的：「國立故宮博物院」「華山1914文化創意產業園區」「東京駅」 */
const calm = (f: string) => f.replace(/國立(?!公園)|恩賜|觀光(?=夜市|工廠|漁市|果園)|國家(?=森林|風景)|(?<=\p{L})(?:1[89]|20)\d\d(?!\d)/gu, '').replace(/文化創意(?:產業)?園區?|文創園(?!區)/g, '文創園區').replace(/(?:火車|車)站|[駅驛]/g, '站').replace(/博物院/g, '博物館').replace(/孔子廟/g, '孔廟').replace(/主教座堂|大?(?:聖堂|教堂)/g, '教堂').replace(/通り/g, '通').replace(/の/g, '之').replace(/第?([一二三四五六七八九])(?=館|航廈|期)/g, (_, n) => String('一二三四五六七八九'.indexOf(n) + 1)).replace(/第(?=\d+(?:館|航廈|期))/g, '');
/** 到處都有的：只剩「車站」「美術館」「牛肉湯」，要講得出是同一個城市才算同一個 */
const ANY = new RegExp(`^(?:國際|中央|第?[一二三四五\\d]|總|老|大|舊|古|新|觀光|高鐵|捷運|轉運|客運|市立|縣立|現代|當代|歷史|科學|自然|文創|藝術|藝文|森林|河濱|海濱|紀念|鐵|電視|展望|觀景|[東西南北])*(?:站|機場|航廈|港|碼頭|市場|夜市|街|商圈|步道|古道|公園|園區|特區|美術館|博物館|水族館|動物園|植物園|圖書館|文學館|紀念館|紀念堂|(?:文化|藝術|購物|遊客)中心|歌劇院|音樂廳|忠烈祠|孔廟|文廟|城隍廟|媽祖廟|天后宮|神社|大社|神宮|寺|廟|宮|教堂|城|塔|台|橋|運河|海灘|浴場|大學|市政府|巨蛋|體育[館場]|遊樂園|纜車|摩天輪|溫泉|瀑布|農場|百貨|書店|飯店|酒店|民宿|旅館)$`);
const common = kept((s: string) => ANY.test(s) || DISH.some(d => d.includes(s))), near = (a: string, b: string) => a === b || holds(a, b) || holds(b, a);
interface Form { s: string; /** 前面拿掉的是哪個城市 */ at: string }
/** 一個名字的幾種講法：原本的，前面的國家、城市、國家公園一層一層拿掉的。英文擺在後面的是翻譯，不用看；「% Arabica 京都 東山」的英文才是店名。店名前面的城市常常是招牌（「杭州小籠湯包」），只拿掉要去的那幾個 */
function forms(name: string, cities: string[], shop: boolean): Form[] {
  const w = name.split(/\s+/), i = w.findIndex(x => wide(x)), zh = w.filter(x => wide(x)).join(''), f = flat(wide(zh) > 1 && w.slice(0, i).every(x => !/\p{L}/u.test(x) || COMMON.test(x)) ? zh : name);
  const out: Form[] = [{ s: cut(f), at: '' }]; for (let n = 0; n < 3; n++) { const { s } = out[n], at = cities.find(c => s.startsWith(c)) ?? (shop ? '' : leadOf(s)), rest = at && s.slice(at.length).replace(/^[市縣都府道省]?立(?!法)|^(?!都[會市]|[市縣]政(?!大[學書])|[市縣]民[廣活中公管會館服農代]|市[場集](?!集)|市長官|府城(?!隍))[市縣都府省]|^國家公園(?=\p{L}{2})/u, ''); if (!rest || (rest.length < 2 && !common(rest))) break; out.push({ s: cut(rest), at }); }
  return out;
}
const cut = kept((x: string) => { const y = calm(x).replace(/^jr(?=\p{Script=Han})/u, '').replace(/^(?:台灣)?(高鐵|台鐵|捷運|地鐵)(.{1,8})站$/, '$2$1站').replace(/(?:總店|本店|創始店|旗艦店|分店|門市|(?<=.{3})店)$/, ''); return y || x; });
const towns = (cities: string[]) => cities.map(flat).map(c => leadOf(c) || c).filter(c => c.length > 1);
/** 兩個名字是不是同一個：拿掉城市之後要一模一樣，差一個字就不算（「華山文創園區」「松山文創園區」）。講的是不同城市就是 null */
function twin(a: string, b: string, cities: string[], shop: boolean): boolean | null {
  const at = towns(cities), one = at.length === 1 ? at[0] : '', x = forms(a, at, shop), y = forms(b, at, shop); if (!x[0].s || !y[0].s) return false; if (x[0].s === y[0].s) return true;
  if (x.some(p => y.some(q => p.s === q.s && (common(p.s) ? !!(p.at || one) && !!(q.at || one) && near(p.at || one, q.at || one) : !p.at || !q.at || near(p.at, q.at))))) return true;
  const p = x.slice(1), q = y.slice(1); return p.length && q.length && !p.some(f => q.some(g => near(f.at, g.at))) ? null : false;
}
/** 一座城市裡就有好幾間的 */
const MANY = /^(?:禮拜堂|天主堂|福德(?:[宮祠廟]|正神廟)|土地(?:公?廟|祠)|關(?:帝|聖帝君)廟|三山國王廟|王爺廟|玉皇[宮殿]|天公[廟壇]|義民廟|觀音[寺宮廟亭]|媽祖宮)$/;
/** 常常有同名的：宮廟、「音樂館」。量過 150 座廟，有 4 座附近查不到，十幾、二十幾公里外卻有一座同名的 */
const OFTEN = /[宮廟寺殿祠堂壇庵]$|^.{1,2}館$/u;
/** 名字一樣的，有多說得準是同一個。3：兩邊都寫了在哪裡（「台中車站」），再遠也是它。2：這個名字多半只有一個。1：常常有同名的，或去台南寫「孔廟」、登記的是「臺南孔廟」。0 說不準：到處都有的（天后宮），或登記的前面多了一個他沒講到的地名（艋舺的也叫龍山寺，不只「淡水龍山寺」），要就在旁邊才能算它 */
export function trust(name: string, spot: Pick<Spot, 'name' | 'also'>, cities: string[] = []): 0 | 1 | 2 | 3 {
  const at = towns(cities), shop = shopish(name), x = forms(name, at, shop), any = (s: string) => common(s) || MANY.test(s), often = (s: string) => (any(s) || OFTEN.test(s) ? 1 : 2), of = (p: Form, q: Form) => (!q.at ? (any(q.s) ? 0 : often(q.s)) : !shop && p.at && near(p.at, q.at) ? 3 : [p.at, ...at].some(c => !!c && near(c, q.at)) ? often(q.s) : 0);
  const all = [spot.name, ...spot.also].flatMap(n => forms(n, at, shop)).flatMap(q => x.filter(p => p.s === q.s).map(p => of(p, q))); return (all.length ? Math.max(...all) : 2) as 0 | 1 | 2 | 3;
}
/** 拿來查表的幾種寫法：原本的，前面的城市拿掉的。表裡的名字和要找的名字各算一次，有一種一樣的再用 match 看是不是 */
export const keys = (name: string, cities: string[] = []) => [...new Set(forms(name, towns(cities), shopish(name)).map(f => f.s))].filter(s => s.length > 1);
/** 到處都有的名字：「中正公園」不算，「美術館」「天后宮」算 */
export const usual = (name: string) => common(forms(name, [], false)[0].s);
/** 名字裡只有它才有的部分：城市名、隔著空格的英文名、哪一家分店都拿掉。「台南 林百貨 Hayashi」→「林百貨」。剩下到處都有的就不拿：「宜蘭車站」不能變成「車站」 */
export const own = (s: string, cities: string[] = []) => forms(s, towns(cities), true).filter((f, i) => !i || !common(f.s)).at(-1)!.s;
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
  '拉麵|ラーメン|らーめん|ramen 烏龍麵|うどん 蕎麥麵|そば|蕎麦 壽司|寿司|鮨|すし|sushi 丼飯|丼 天婦羅|天ぷら|天麩羅 咖哩|カレー|curry 豬排|とんかつ|カツ 鰻魚|うなぎ|鰻 章魚燒|たこ焼き|たこやき 大阪燒|お好み焼|文字燒|もんじゃ 串炸|串かつ|串カツ 燒鳥|焼鳥|焼き鳥|やきとり 燒肉|焼肉|烤肉|갈비|고기|bbq 居酒屋 壽喜燒|すき焼 牛舌|牛タン 和牛 懷石|懐石 炸雞|치킨|からあげ 冷麵|냉면 拌飯|비빔밥 豆腐鍋|순두부 部隊鍋|부대찌개 人蔘雞|人參雞|蔘雞湯|參雞湯|삼계탕 辣炒年糕|떡볶이 河粉|phở|pho 法國麵包|bánh_mì 冬蔭|tom_yum 打拋 芒果糯米 飲茶|點心|dim_sum 燒臘|燒味 雲吞麵|雲吞 茶餐廳 麻辣鍋 涮涮鍋|しゃぶ 火鍋|鍋 披薩|pizza 漢堡|burger 牛排|steak ' +
  '早午餐|brunch 豆花 愛玉 仙草 湯圓 芋圓 刨冰|剉冰|かき氷|빙수|冰 冰淇淋|ice_cream|gelato|アイス 甜甜圈|donut 鬆餅|pancake|パンケーキ 蛋糕|cake|ケーキ 麵包|bakery|パン|빵 和菓子 抹茶 咖啡|coffee|cafe|café|珈琲|コーヒー|カフェ|커피|카페 珍珠奶茶|奶茶 酒吧|bar|バー').split(' ').map(w => w.replaceAll('_', ' ').split('|'));
/** 這句話講到哪幾種吃的。「牛肉湯」講過，就不再算「湯」 */
export function dishes(s: string): string[] { const out: string[] = []; let t = s.normalize('NFKC').toLowerCase(); for (const d of [...DISH].sort((a, b) => b[0].length - a[0].length)) { const w = d.find(w => /[^ -~]/.test(w) && t.includes(w)); if (w) { out.push(d[0]); t = t.replaceAll(w, '，'); } } return out; }
/** 找店的時候，一個詞換成招牌上可能的幾種寫法 */
export const spell = (w: string) => DISH.find(d => d.includes(w.toLowerCase())) ?? [w];
const words = new Intl.Segmenter('zh-Hant', { granularity: 'word' });
/** 「太魯閣砂卡礑步道」前面多寫了地區，地圖上只有「砂卡礑步道」。剩下太短的、是店的不拆，「海風老宅咖啡館」拆出來的「老宅咖啡館」到處都對得上 */
export function drop(name: string): string { const first = [...words.segment(name)][0]?.segment ?? '', rest = name.slice(first.length); return first.length > 1 && wide(rest) > 3 && !SHOP.test(rest) ? rest.trim() : ''; }
/** 地圖上這個是不是他寫的那個：2 就是，1 應該是，0 不是。只有 2 才拿來改位置，「花園夜市停車場」證明得了有花園夜市，但不是花園夜市；差一個字的也常常是另一個地方，「國立新美術館」跟「國立西洋美術館」有八成像 */
export function match(name: string, spot: Pick<Spot, 'name' | 'also'>, cities: string[] = []): 0 | 1 | 2 {
  const shop = shopish(name), a = own(name, cities), whole = a === own(name), least = wide(a) ? 0.5 : 0.6; let out: 0 | 1 = 0;
  for (const x of [spot.name, ...spot.also]) { const is = twin(name, x, cities, shop); if (is) return 2; if (is === null) continue; const b = own(x, whole ? [] : cities), n = same(a, b); if (n / a.length >= least && n / b.length >= 0.3) out = 1; }
  return out;
}
/** 地名結尾的不是店：「神農街月光酒館」前面三個字是一條街 */
const AREA = /(?:[街路巷寺宮廟橋城港站園場市閣塔山湖溪島灣前町區里村]|丁目|大學|通り|駅)$/;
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
  const a = own(name, cities), en = latin(name); if (en && [shop.name, ...shop.also].some(x => latin(x) === en)) return 2;
  return Math.max(0, ...[...new Set([shop.name, ...shop.also].flatMap(x => [x, x.replace(/[（(【[][^）)】\]]*[）)】\]]/g, '')]))].filter(x => flat(x)).map(x => {
    const is = twin(name, x, cities, true); if (is !== false) return is ? 2 : 0; const b = own(x, cities), [s, l] = a.length < b.length ? [a, b] : [b, a], head = l.startsWith(s), n = same(a, b); if (s.length < 3 || n < s.length) return 0;
    // 短的那個每個字都在長的裡面。差很多的，要開頭一樣、又不是地名（「道頓堀」在一百多家的店名裡）才算
    if (s.length / l.length >= 0.7 && (head || a.slice(0, 2) === b.slice(0, 2))) return 2; if (!/吃|甜|酒|買/.test(shop.kind) || AREA.test(s) || (shop.often ?? 0) > 8) return 0;
    return head || (s === a && s.length > 3 && a.slice(0, 2) === b.slice(0, 2)) ? 1 : 0;
  })) as 0 | 1 | 2;
}
const PLAIN = /餐廳|餐館|食堂|小館|料理店?|專賣店|[本總老名]店|咖啡[館廳]?|酒吧|飯店|旅館|民宿|酒店|文旅/g, bare = (s: string, cities: string[]) => { const a = own(s, cities), t = [...DISH.flat()].filter(wide).sort((x, y) => y.length - x.length).reduce((t, w) => t.replaceAll(flat(w), ''), a.replace(PLAIN, '')); return t.length > 1 ? t : ''; };
/** 兩個店名講的是不是同一家，賣什麼、「餐廳」「本店」這種到處都有的字不算，剩下的要有六成一樣：「土俗村參雞湯」跟「土俗村 人蔘雞湯」是，「阿婆牛肉湯」跟「六千牛肉湯」不是。b 可以一次寫好幾個（當地文字｜英文） */
export const akin = (a: string, b: string, cities: string[] = []): boolean => b.split(/[｜|／/（()）]/).some(x => { const en = latin(a), p = bare(a, cities), q = bare(x, cities), n = same(p, q); return (!!en && latin(x) === en) || (p && q ? n > 1 && n / Math.max(p.length, q.length) >= 0.6 : !!own(a, cities) && own(a, cities) === own(x, cities)); });
/** 第幾館、第幾航廈 */
const nth = (s: string) => s.replace(/[^一二三四五六七八九十\d]/g, '');
/** 這段字有沒有提到它：開頭兩個字對得上，後面照順序有七成一樣就算。「第二航廈」不是在講「第一航廈」 */
export function mentions(text: string, name: string): boolean {
  const t = calm(text), f = forms(name, [], true)[0].s, k = f.length > 1 ? f : flat(name), n = nth(k); for (let i = t.indexOf(k.slice(0, 2)); i >= 0; i = t.indexOf(k.slice(0, 2), i + 1)) { const s = t.slice(i, i + k.length + 3); if (same(k, s) >= k.length * 0.7 && same(n, nth(s)) === n.length) return true; }
  return false;
}

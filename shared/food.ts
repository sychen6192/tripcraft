// 他不吃的、會過敏的，看菜名看不看得出來。全是看字：湯頭、醬料、同一鍋油看不出來，所以會過敏的永遠不說「沒有」。
// 直接寫在菜名裡的（花生豬腳）和沒寫、可是通常會有的（潤餅的花生粉）分開講：後面那種只說「多半」。
// 說明裡寫了怎麼避開也不拿掉，把那一句一起講出來，讓他自己看夠不夠。

/** 說明一句一句看：「沒有訂位，花生豬腳是招牌」，前後講的是兩件事 */
export const clauses = (s: string) => s.split(/[，。；！？,;!?\n]/).map(x => x.trim()).filter(Boolean);

const FISH = '魚(?!香|腥)(?!(?<=鮑魚)菇)|鰻|鮭|鮪|鯖|鱈|鯛|鱸|鱔|柴魚|fish|salmon|tuna|eel', SHRIMP = '蝦|蟹|蟳|海鮮|shrimp|prawn|crab|lobster', SHELL = '蛤|蚵|蠔|牡蠣|干貝|扇貝|帆立|九孔|鮑(?!魚?菇)|螺(?!旋|絲)|淡菜|蜆|海瓜子|蚌|oyster|clam|scallop|mussel|abalone';
const SEA = `${FISH}|${SHRIMP}|${SHELL}|花枝|小卷|小管|透抽|軟絲|魷|章魚|烏賊|海膽|海參|壽司|刺身|sashimi|sushi|seafood|squid|octopus`;
const BEEF = '牛(?!奶|乳|軋|油果|蒡|肝菌)|肋眼|沙朗|菲力|beef|steak', PORK = '豬|豚|滷肉|肉燥|控肉|焢肉|爌肉|排骨|叉燒|香腸|培根|火腿|貢丸|肉圓|肉粽|小籠包|[刈割]包|五花|獅子頭|東坡肉|回鍋肉|pork|bacon|\\bham\\b', LAMB = '羊(?!羹)|lamb|mutton';
export const MEAT = new RegExp(`${SEA}|${BEEF}|${PORK}|${LAMB}|雞(?!蛋)|鴨|鵝|肉(?!桂)|chicken|duck|meat`, 'i');
/** 有素的。「素材」「樸素」不是 */
export const VEG = /(?<![元色因要樸平維激毒])素(?![材描質人養樸顏])|蔬食|蔬菜|精進料理|vegetarian|vegan|veggie/i;
/** 「素有台南第一之稱」的素不是吃素；「沒有素食」「素食者不適合」是反過來的 */
const SU = /素(?=有.{0,14}?(?:之稱|美[名譽稱]|盛名|稱號)|以.{1,14}?(?:聞名|著稱|出名|見長|馳名)|來(?!客)|稱|昧)/g, NOVEG = /(?:沒有?|無(?!肉|蛋|奶|葷)|未|不(?:提供|供應|賣|做|是|算|適合)|非)[^、]{0,4}(?:素(?![材描質人養樸顏])|蔬食)|(?:素|蔬食)食?(?:者|的)?[^、]{0,4}(?:不(?:適合|行|能|可|宜|建議|友善|提供)|沒(?:有|得|辦法)|免|避|無)/, plain = (s: string) => clauses(s.replace(SU, ''));
export const green = (note: string) => plain(note).some(c => VEG.test(c) && !NOVEG.test(c)), /** 說明裡寫沒有素的，回那一句 */ dry = (note: string) => (green(note) ? '' : plain(note).find(c => NOVEG.test(c)) ?? '');

export interface Food { /** 他怎麼說 */ hear: RegExp; /** 叫什麼 */ name: string; /** 菜名裡直接寫的 */ sure: RegExp; /** 沒寫，可是通常會有 */ may?: RegExp; /** 肉：寫了素的就不算，寫了別種肉的就不猜 */ flesh: boolean; /** 說明裡交代了這一種 */ told: RegExp; /** 菜名自己寫了沒有：不辣、去豬肉 */ off: RegExp }
const food = (hear: string, name: string, sure: string, may = '', flesh = false): Food => {
  const w = `(?:${hear}|${sure})`, told = [`(?:不(?:含|放|摻|會有|(?:要|用)?加)|無|沒有?(?:加|放|用)?|免|去掉?|拿掉|避開)[^可有附加另的]{0,3}${w}`, `${w}[^有附]{0,6}?(?:可(?:以)?(?:不|去|免|換|拿|分開|另外)|不(?:加|放|要)|去掉|拿掉|先[說講告]|另外放|分開放|別加|換成)`, `不(?:能|敢|太|可以)*吃${w}.{0,8}?(?:可|也|另|換|改|點|先)`].join('|');
  return { hear: new RegExp(hear), name, sure: new RegExp(sure, 'i'), ...(may && { may: new RegExp(may, 'i') }), flesh, told: new RegExp(told, 'i'), off: new RegExp(`(?:不(?:加|放|要|含|會)?|去(?!骨)|免|無|走|沒有?)\\s*${w}`, 'i') };
};
export const FOOD: Food[] = [
  food('牛(?!奶|乳)', '牛肉', BEEF, '漢堡|壽喜燒|すき焼|河粉|phở|\\bpho\\b|burger', true),
  food('豬', '豬肉', PORK, '水餃|煎餃|蒸餃|鍋貼|餛飩|扁食|抄手|雲吞|燒賣|水煎包|生煎|湯包|肉(?:羹|包|丸|鬆|絲|片|末|醬|臊|粿)|絞肉|梅花肉|松[阪坂]|白切肉|黑白切|米腸|大腸|粉腸|油飯|米糕|碗粿|炸醬|拉麵|ラーメン|ramen|gyoza', true),
  food('羊', '羊肉', LAMB, '', true), food('雞(?!蛋)', '雞肉', '雞(?!蛋)|親子丼|chicken', '', true),
  food('海鮮', '海鮮', SEA, '天婦羅|天ぷら|tempura|鍋燒|什錦|關東煮|黑輪|甜不辣|阿給|蘿蔔糕|油飯|碗粿|米糕|肉羹|XO醬|泡菜|kimchi|冬蔭|打拋|木瓜沙拉|叻沙|laksa|大阪燒|お好み|廣島燒|文字燒|もんじゃ|串炸|串カツ|味噌湯|茶碗蒸', true),
  food('(?<!生)魚(?!片)', '魚', `${FISH}|壽司|刺身|sashimi|sushi|海鮮`, '關東煮|黑輪|甜不辣|阿給|肉羹|泡菜|kimchi|冬蔭|打拋|河粉|味噌湯|茶碗蒸|玉子燒|烏龍麵|蕎麥麵|大阪燒|お好み|章魚燒', true),
  food('蝦|蟹|甲殼', '蝦蟹', SHRIMP, '天婦羅|天ぷら|tempura|鍋燒|什錦|蘿蔔糕|油飯|碗粿|XO醬|泡菜|kimchi|冬蔭|木瓜沙拉|叻沙|laksa|大阪燒|お好み|廣島燒|文字燒|もんじゃ|串炸|串カツ|燒賣|雲吞|腸粉', true),
  food('貝|蛤|蚵|牡蠣', '貝類', `${SHELL}|海鮮`, '鍋燒|什錦|XO醬', true),
  food('生食|生魚片|生的', '生食', '生魚片|刺身|壽司|海鮮丼|漬丼|手卷|生蠔|生牛|生拌|韃靼|醉蝦|醉蟹|醬蟹|sashimi|sushi|tartare|carpaccio|ceviche|poke', '炙燒|鮭魚丼|鮪魚丼|鐵火丼|甜蝦丼|海膽|鮭魚卵|明太子|半敲燒|たたき'),
  food('辣', '辣的', '辣|麻婆|泡菜|宮保|打拋|冬蔭|擔擔|担担|椒麻|剁椒|紅油|水煮[魚牛肉]|螺螄|部隊鍋|綠咖哩|叻沙|laksa|kimchi|spicy', '酸菜魚|年糕|四川|重慶|湖南|墨西哥'),
  food('花生', '花生', '花生|沙茶|peanut', '潤餅|春捲|[刈割]包|麻糬|豬血糕|宮保|沙嗲|satay|擔擔|担担|涼麵|牛軋糖|貢糖|木瓜沙拉|pad ?thai|泰式炒'),
  food('堅果|杏仁|核桃|腰果', '堅果', '堅果|杏仁|核桃|胡桃|腰果|開心果|榛果|榛子|松子|夏威夷豆|花生|能多益|\\bnuts?\\b|almond|walnut|cashew|pistachio|hazelnut|nutella', '宮保|沙嗲|satay|牛軋糖|馬卡龍|青醬|pesto|月餅|木瓜沙拉|pad ?thai'),
  food('牛奶|鮮奶|乳糖|[奶乳]製品|奶(?=類|過敏)', '奶製品', '牛奶|鮮奶|牛乳|奶茶|奶蓋|奶昔|奶酪|拿鐵|歐蕾|卡布奇諾|起[司士]|芝士|乳酪|奶油|冰淇淋|霜淇淋|優格|優酪|煉乳|布丁|布蕾|焗|白醬|latte|cheese|milk|butter|cream|yogurt|gelato', '蛋糕|披薩|pizza|提拉米蘇|鬆餅|蛋塔|泡芙|可麗|馬卡龍|可頌|甜甜圈|牛軋糖|千層|濃湯|慕斯|聖代'),
  food('麩質|小麥|麵粉', '小麥', '麵|(?<!蕎)麥|餅|包子|饅頭|餃|餛飩|扁食|抄手|雲吞|燒賣|鍋貼|[刈割肉湯]包|小籠包|水煎包|蛋糕|披薩|吐司|漢堡|三明治|甜甜圈|可頌|鯛魚燒|銅鑼燒|章魚燒|大阪燒|お好み|泡芙|蛋塔|鳳梨酥|可麗|天婦羅|noodle|pasta|pizza|bread|udon|ramen|tempura', '炸|酥|羹|滷|照燒|壽喜燒|咖哩|甜不辣|黑輪|關東煮'),
  food('(?<!皮)蛋(?!奶素|白質)', '蛋', '蛋|布丁|親子丼|玉子|歐姆|茶碗蒸|\\begg|omelet', '美乃滋|大阪燒|お好み|廣島燒|鬆餅|可麗|銅鑼燒|車輪餅|鯛魚燒|馬卡龍|泡芙|提拉米蘇|卡士達|壽喜燒|鍋燒|豬排|とんかつ|カツ|天婦羅|章魚燒|拉麵|炒飯|三明治|鳳梨酥'),
  food('香菜', '香菜', '香菜|芫荽|cilantro|coriander', '潤餅|[刈割]包|肉圓|麵線|豬血糕|貢丸湯|魚丸湯|河粉|法國麵包|越式|墨西哥|taco'),
  food('內臟', '內臟', '內臟|豬肝|豬血|豬肚|豬心|腰子|腰花|大腸|小腸|粉腸|脆腸|腸旺|牛肚|毛肚|牛雜|羊雜|下水|雞心|雞胗|鴨血|米血|四神湯|ホルモン', '黑白切|滷味'),
  food('芝麻', '芝麻', '芝麻|麻油|香油|麻醬|胡麻|ごま|sesame', '涼麵|擔擔|担担|麻糬|湯圓|燒餅|拌飯|拌麵|棒棒雞'), food('蕎麥', '蕎麥', '蕎[麥麦]|(?<!焼き|やき|沖[繩縄])そば|soba', '冷麵|냉면'), food('芒果', '芒果', '芒果|mango', '水果冰'),
  food('[黃大]豆', '黃豆', '豆漿|豆腐|豆花|豆皮|豆[干乾]|味噌|毛豆|[黃大]豆|納豆|tofu|miso|\\bsoy', '醬油|滷|照燒|壽喜燒|關東煮|蒲燒'),
];
/** 表上沒有的（不吃鴨、不吃芋頭）只看菜名有沒有寫到那幾個字 */
export const only = (x: string): Food => { const w = x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return food(w, x, w); };
const ANIMAL = /牛|豬|羊|雞|鴨|鵝|魚|蝦|蟹|蚵|花枝|海鮮/;
/** 這道菜有沒有這一種：2 是寫明的，1 是通常會有，0 是看不出來 */
export const has = (f: Food, dish: string): 0 | 1 | 2 => ((f.flesh && VEG.test(dish)) || f.off.test(dish) ? 0 : f.sure.test(dish) ? 2 : f.may?.test(dish) && !(/^[牛豬]/.test(f.name) && ANIMAL.test(dish)) ? 1 : 0);
/** 店家說明講到過敏要先說 */
const WARN = /過敏.{0,10}?(?:先|告|說|講|可|換|避|不)|(?:先|告|說|講|問).{0,8}?過敏/;
/** 說明裡有沒有交代這一種，有就回那一句：「不含花生」「花生可以不加」「過敏先說」。「沒有訂位」「也有外帶」講的是別的事 */
export const handled = (f: Food, note: string) => clauses(note).find(c => f.told.test(c) || (WARN.test(c) && (f.hear.test(c) || !FOOD.some(o => o.hear.test(c))))) ?? '';
/** 說明裡寫了有別的可以點：「也有雞肉飯」「可換素食」 */
export const instead = (foods: Food[], note: string) => clauses(note).find(c => { const m = /(?:也有|另有|還有|可以?[換改選點]|改點|另點)(.*[飯麵湯菜肉雞鴨鵝魚豬羊牛素蔬粥餐鍋餃丼].*)/.exec(c); return !!m && !foods.some(f => has(f, m[1])); }) ?? '';

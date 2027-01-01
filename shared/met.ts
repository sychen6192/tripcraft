// 他講的條件，排出來有沒有照做：一天幾站、一段走幾分鐘、一站待多久、幾點結束、菜名裡有沒有肉、點名的排進去了沒有。
// 只講程式數得出來的，講的時候把數到什麼一起寫出來；看不出來的（怕冷、省一點）就說看不出來，不猜。
// 分寸要跟寫給模型看的一樣（brief.ts 的 PACE、KID、WALK⋯⋯、CARE），不然 AI 照做了還被說沒做到。
import { CARE, KID, LATE, PACE, purse, RIDE_MAX, WALK, type Brief } from './brief.ts';
import { engine } from './engine.ts';
import { PASSING, shutOn } from './proof.ts';
import type { Day, Trip } from './trip.ts';
import { count, same } from './words.ts';

type Obj = Record<string, any>;
/** 一句看到的事。n 是第幾天，0 是整趟。miss 是沒做到；不是的話就是說不準，要他自己看一下 */
export interface Line { n: number; say: string; miss: boolean }
/** 一個條件。good 是照做了的根據，有沒做到的就不講；lines 是沒做到、說不準的 */
export interface Term { ask: string; good: string; lines: Line[]; /** 是哪一種條件 */ of?: Of; /** 寫出來的都照做了，可是還不能說做到：會過敏的，湯頭、醬料看不出來 */ seems?: string; /** 是哪一頁寫的 */ href?: string }
export type Of = 'pace' | 'must' | 'who' | 'care' | 'like' | 'ride' | 'from' | 'budget';
export interface Met { terms: Term[]; /** 程式看不出來的那幾個條件 */ blind: string[] }

const day = (n: number) => (n ? `第 ${n} 天` : ''), uniq = <T>(a: T[]) => [...new Set(a)], text = (...a: unknown[]) => a.filter(x => typeof x === 'string').join(' ');
const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, long = (m: number) => (m < 60 ? `${m} 分鐘` : `${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ''}`);
const range = (a: number[], unit: string) => { const lo = Math.min(...a), hi = Math.max(...a); return lo === hi ? `${lo} ${unit}` : `${lo} 到 ${hi} ${unit}`; };
/** 列幾個就好，其他的講還有幾個 */
const few = (a: string[], unit: string, by = '', most = 3) => (a.length > most ? `${a.slice(0, most).join(by)}，還有 ${a.length - most} ${unit}` : a.join(by)), quote = (s: string) => `「${s}」`;

// —— 一天裡有什麼 ——
interface Stop { n: number; name: string; /** 這一站寫的每一句 */ all: string; at: [number, number] | null; /** 幾點到幾點都有寫 */ whole: boolean; ride: Obj }
interface Meal { n: number; name: string; meal: string; dishes: string[]; note: string; at: [number, number] | null; whole: boolean }
const whole = (time: unknown) => engine.parseTimeRanges(time).length > 0;
/** 過站、回飯店不算一站，可是走過去的路要算 */
const stopsOf = (d: Day, n: number): (Stop & { pass: boolean })[] => { const at = engine.dayRanges(d.slots); return d.slots.flatMap((s, i) => (s.name ? [{ n, name: s.name, all: text(s.name, s.review, s.seasonal), at: at[i], whole: whole(s.time), ride: s.transport ?? {}, pass: PASSING.test(s.name) }] : [])); };
const mealsOf = (d: Day, n: number): Meal[] => ((d.dining ?? []) as Obj[]).flatMap(m => (m.place ? [{ n, name: m.place, meal: m.meal ?? '', dishes: ((m.dishes ?? []) as Obj[]).map(x => String(x.name ?? '')).filter(Boolean), note: m.note ?? '', at: engine.parseRange(m.time), whole: whole(m.time) }] : []));
interface Look { t: Trip; days: { n: number; stops: ReturnType<typeof stopsOf>; meals: Meal[]; stay: Obj }[] }
const all = <T>(x: Look, f: (d: Look['days'][number]) => T[]) => x.days.flatMap(f);

// —— 一項一項看 ——
/** 一整天都在裡面玩的，站數、待多久都不用管 */
const PARK = /樂園|遊樂|迪士尼|環球影城|動物園|水族館|海洋公園|農場|牧場|親子|兒童|海灘|沙灘|海水浴場|滑雪|水上|world|disney|universal|legoland/i;
function pace(x: Look, k: string): Term {
  const [say, , lo, hi] = PACE[k], n = x.days.map(d => d.stops.filter(s => !s.pass).length), lines: Line[] = [];
  x.days.forEach((d, i) => {
    if (n[i] > hi) lines.push({ n: d.n, say: `排了 ${n[i]} 站`, miss: true }); else if (k === '緊湊' && i && i < n.length - 1 && n[i] < lo && !d.stops.some(s => PARK.test(s.name))) lines.push({ n: d.n, say: `只排了 ${n[i]} 站`, miss: true });
    const first = [...d.stops, ...d.meals].filter(s => s.at).sort((a, b) => a.at![0] - b.at![0])[0]; if (k === '輕鬆' && first && first.at![0] < 510 && !d.stops.some(s => /日出|雲海|曙光/.test(s.all))) lines.push({ n: d.n, say: `早上 ${clock(first.at![0])} 就開始了`, miss: true });
  });
  return { ask: `步調${k}（${say}）`, good: x.days.length > 1 ? `每天 ${range(n, '站')}` : `${n[0]} 站`, lines };
}
/** 每天幾點結束。沒寫到幾點的，看它幾點開始 */
const late = (x: Look): Line[] => x.days.flatMap(d => { const end = Math.max(0, ...[...d.stops, ...d.meals].filter(s => s.at).map(s => (s.whole ? s.at![1] : s.at![0]))); return end > LATE * 60 ? [{ n: d.n, say: `到 ${clock(end)} 才結束`, miss: true }] : []; });
const untimed = (x: Look): Line[] => (all(x, d => d.stops).some(s => s.at) ? [] : [{ n: 0, say: '行程沒寫幾點，看不出來', miss: false }]);
function kids(x: Look): Term {
  const lines = [...untimed(x), ...x.days.flatMap(d => {
    const out: Line[] = [], over = (a: [number, number], b: [number, number]) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0])), eat = d.meals.flatMap(m => (m.at ? [m.at] : []));
    // 在裡面吃飯的時間是坐著的，不算
    for (const s of d.stops) if (s.at && s.whole && !s.pass && !PARK.test(s.name)) { const m = s.at[1] - s.at[0] - eat.reduce((a, e) => a + over(s.at!, e), 0); if (m > KID) out.push({ n: d.n, say: `「${s.name}」一待就是 ${long(m)}`, miss: true }); }
    // 十一點半到三點，有沒有一段 45 分鐘以上不用趕路的：沒排東西，或坐著吃飯
    const busy = d.stops.flatMap(s => (s.at && !PARK.test(s.name) ? [s.at] : [])).sort((a, b) => a[0] - b[0]); let free = 0, at = 690; for (const [a, b] of busy) { free = Math.max(free, Math.min(a, 900) - at); at = Math.max(at, b); } free = Math.max(free, 900 - at, ...eat.map(e => over(e, [690, 900])));
    if (busy.length && free < 45) out.push({ n: d.n, say: '中午沒有空下來休息', miss: true }); return out;
  }), ...late(x)];
  return { ask: '帶小孩', good: lines.length ? '' : `每一站都在 ${long(KID)}以內，中午有空檔，晚上 ${LATE - 12} 點前結束`, lines };
}
/** 名字就看得出要走山路、爬樓梯的；說明裡寫到要爬的。有交代好不好走就不用再提 */
const TRAIL = /步道|古道|登山|健行|[天石階]梯|主峰|[東西南北]峰|山頂|瀑布|溯溪|峽谷|好漢坡/, CLIMB = /樓梯|階梯|石階|台階|陡|上坡|爬(?!蟲|滿|牆)/, EASY = /平緩|平坦|平路|好走|無障礙|電梯|木棧道|坡道|接駁|不用爬|不必爬|免爬|不要爬|不上去|推車|輪椅/;
const steep = (d: Look['days'][number]): Line[] => d.stops.flatMap(s => (s.pass || EASY.test(s.all) ? [] : TRAIL.test(s.name) ? [{ n: d.n, say: `「${s.name}」先看好不好走`, miss: false }] : CLIMB.test(s.all) ? [{ n: d.n, say: `「${s.name}」寫到要爬上去，先看好不好走`, miss: false }] : []));
/** 走路的那幾段 */
const legs = (x: Look) => x.days.flatMap(d => [...d.stops.map(s => ({ n: d.n, to: `走到「${s.name}」`, ride: s.ride })), { n: d.n, to: '走回住的地方', ride: (d.stay.transport ?? {}) as Obj }].filter(l => engine.travelModeOf(l.ride.mode) === 'walking').map(l => ({ ...l, m: engine.parseDurationMinutes(l.ride.duration) })));
function walk(x: Look, ask: string, night: boolean): Term {
  const on = legs(x), known = on.filter(l => l.m !== null), lines: Line[] = known.filter(l => l.m! > WALK).map(l => ({ n: l.n, say: `${l.to}要 ${l.m} 分鐘`, miss: true }));
  lines.push(...x.days.flatMap(steep)); if (known.length < on.length) lines.push({ n: 0, say: `有 ${on.length - known.length} 段沒寫要走多久`, miss: false }); if (night) lines.push(...late(x));
  return { ask, good: [known.length ? `最遠的一段走 ${Math.max(...known.map(l => l.m!))} 分鐘` : on.length ? '' : '站跟站之間不用走很久', night && !lines.some(l => /才結束/.test(l.say)) ? `晚上 ${LATE - 12} 點前結束` : ''].filter(Boolean).join('，'), lines };
}
/** 輪椅、推車進不進得去：地圖上有寫的才講，沒寫的請他先問 */
function wheel(x: Look, ask: string): Term {
  const here = all(x, d => d.stops).filter(s => !s.pass), of = (s: Stop) => (x.t.proof && Object.hasOwn(x.t.proof, s.name) ? x.t.proof[s.name].wheel : undefined), yes = here.filter(s => of(s) === 'yes'), rest = here.filter(s => !of(s));
  return { ask, good: yes.length ? `地圖上寫 ${yes.length} 處輪椅進得去` : '', lines: [...here.flatMap((s): Line[] => (of(s) === 'no' ? [{ n: s.n, say: `「${s.name}」地圖上寫輪椅進不去`, miss: true }] : of(s) === 'limited' ? [{ n: s.n, say: `「${s.name}」地圖上寫輪椅只進得去一部分`, miss: false }] : [])), ...x.days.flatMap(steep), ...(rest.length ? [{ n: 0, say: `${few(rest.map(s => quote(s.name)), '處')}，不知道輪椅進不進得去，去之前先問`, miss: false }] : [])] };
}

// —— 吃的 ——
const SEA = '魚|蝦|蟹|蚵|蠔|牡蠣|蛤|花枝|小卷|小管|透抽|魷|章魚|干貝|扇貝|海膽|鰻|鮭|鮪|鯖|海鮮|壽司|刺身|sashimi|sushi|seafood|fish|shrimp|crab|lobster|oyster', BEEF = '牛(?!奶|乳|軋|油果|蒡|肝菌)|beef|steak', PORK = '豬|豚|滷肉|肉燥|控肉|焢肉|爌肉|排骨|叉燒|香腸|培根|火腿|貢丸|肉圓|肉粽|小籠包|[刈割]包|pork|bacon|\\bham\\b', LAMB = '羊(?!羹)|lamb|mutton';
const MEAT = new RegExp(`${SEA}|${BEEF}|${PORK}|${LAMB}|雞(?!蛋)|鴨|鵝|肉(?!桂)|chicken|duck|meat`, 'i'), VEG = /(?<![元色因要樸平維激毒])素(?![材描質人養樸顏])|蔬食|蔬菜|精進料理|vegetarian|vegan|veggie/i;
/** 他不吃的、會過敏的：[他怎麼說, 叫什麼, 菜名裡有什麼] */
const FOOD: [RegExp, string, RegExp][] = ([['牛(?!奶|乳)', '牛肉', BEEF], ['豬', '豬肉', PORK], ['羊', '羊肉', LAMB], ['海鮮', '海鮮', SEA], ['蝦|蟹', '蝦蟹', '蝦|蟹|海鮮|shrimp|crab|lobster'], ['生食|生魚片', '生食', '生魚片|刺身|壽司|海鮮丼|生蠔|生牛|韃靼|sashimi|sushi'], ['辣', '辣的', '辣|麻婆|泡菜|宮保|打拋|冬蔭|spicy'], ['花生', '花生', '花生|沙茶|peanut'], ['堅果', '堅果', '堅果|杏仁|核桃|腰果|開心果|榛果|花生|\\bnuts?\\b'],
  ['牛奶|乳糖', '奶製品', '牛奶|鮮奶|牛乳|奶茶|拿鐵|起司|乳酪|奶油|冰淇淋|霜淇淋|優格|布丁|latte|cheese|milk'], ['麩質', '麵粉做的', '麵|麥|餅|包子|餃|蛋糕|披薩|吐司|noodle|pasta|pizza|bread'], ['(?<!不吃)蛋(?!奶素)', '蛋', '蛋|布丁|\\begg'], ['香菜', '香菜', '香菜|芫荽']] as const).map(([a, b, c]) => [new RegExp(a), b, new RegExp(c, 'i')]);
/** 說明裡有寫怎麼避開 */
const HANDLED = /不(?:含|加|放|要點|吃)|沒有|可(?:以)?(?:換|改|選|點|去)|另點|另有|也有|還有|別點|避開|先說|先講|告知|過敏/;
const ofMeal = (m: Meal) => `${m.meal}「${m.name}」`;
function veg(x: Look, ask: string): Term {
  const meals = all(x, d => d.meals), proof = (m: Meal) => (x.t.proof && Object.hasOwn(x.t.proof, m.name) ? x.t.proof[m.name].veg : undefined), yes = meals.filter(m => proof(m) === 'yes' || proof(m) === 'only' || (proof(m) !== 'no' && VEG.test(text(m.name, ...m.dishes, m.note))));
  const bad = meals.filter(m => !yes.includes(m) && (proof(m) === 'no' || (m.dishes.length ? m.dishes.every(d => MEAT.test(d)) : MEAT.test(m.name)))), rest = meals.filter(m => !yes.includes(m) && !bad.includes(m));
  if (!meals.length) return { ask, good: '', lines: [{ n: 0, say: '行程還沒寫吃什麼', miss: false }] };
  return { ask, good: yes.length ? (yes.length === meals.length ? `${meals.length} 餐都寫得出素的` : `${meals.length} 餐裡有 ${yes.length} 餐寫得出素的`) : '', lines: [...bad.map(m => ({ n: m.n, say: `${ofMeal(m)}${proof(m) === 'no' ? '地圖上寫沒有素的' : '寫的都是葷的'}`, miss: true })), ...(rest.length ? [{ n: 0, say: `${few(rest.map(m => `${day(m.n)}${ofMeal(m)}`), '餐', '、')}，沒寫有沒有素的，先問`, miss: false }] : [])] };
}
function avoid(x: Look, ask: string, rows: typeof FOOD): Term {
  const meals = all(x, d => d.meals), what = rows.map(r => r[1]).join('、'), sick = /過敏|乳糖|麩質/.test(ask), lines = meals.flatMap((m): Line[] => {
    const is = (s: string) => rows.some(r => r[2].test(s)), dish = m.dishes.filter(is); if (!(dish.length || ((sick || !m.dishes.length) && is(m.name))) || HANDLED.test(m.note)) return [];
    // 還有別的可以點，就講別點哪一道；會過敏的整家都要避開
    return [dish.length && dish.length < m.dishes.length && !sick ? { n: m.n, say: `${ofMeal(m)}別點${dish.join('、')}`, miss: false } : { n: m.n, say: `${ofMeal(m)}有${rows.filter(r => r[2].test(text(m.name, ...m.dishes))).map(r => r[1]).join('、')}${dish[0] ? `：${dish[0]}` : ''}`, miss: true }];
  });
  if (!meals.length) return { ask, good: '', lines: [{ n: 0, say: '行程還沒寫吃什麼', miss: false }] }; const none = !lines.length && !meals.some(m => m.dishes.length), good = none || lines.some(l => l.miss) ? '' : lines.length ? '其他的菜都可以' : `寫出來的菜裡沒有${what}`;
  if (none) lines.push({ n: 0, say: `只寫了去哪裡吃，沒寫點什麼，看不出有沒有${what}`, miss: false });
  // 湯頭、醬料、同一鍋油看不出來。過敏會出事，不能說做到了
  return sick ? { ask, good: '', lines: [...lines, { n: 0, say: `${good ? `${good}，` : ''}點餐前還是要問店家`, miss: false }], ...(good && { seems: good }) } : { ask, good, lines };
}

// —— 坐車、坐船、高的地方 ——
const CAR = /車|巴士|客運|自駕|開車|bus|taxi|uber|drive|grab/i, RAIL = /火車|電車|列車|高鐵|[台臺]鐵|捷運|單軌|纜車|地鐵|新幹線|腳踏車|單車|自行車|youbike|train|metro/i, BOAT = /船|渡輪|快艇|遊艇|ferry|boat/i;
const rides = (x: Look) => x.days.flatMap(d => [...d.stops.map(s => ({ n: d.n, to: `到「${s.name}」`, mode: String(s.ride.mode ?? ''), m: engine.parseDurationMinutes(s.ride.duration) })), { n: d.n, to: '回住的地方', mode: String(d.stay.transport?.mode ?? ''), m: engine.parseDurationMinutes(d.stay.transport?.duration) }]).filter(r => r.mode);
function carsick(x: Look, ask: string): Term { const on = rides(x).filter(r => CAR.test(r.mode) && !RAIL.test(r.mode) && r.m !== null), over = on.filter(r => r.m! > RIDE_MAX); return { ask, good: on.length ? `最久的一段坐 ${long(Math.max(...on.map(r => r.m!)))}` : '沒有要坐很久的車', lines: over.map(r => ({ n: r.n, say: `${r.to}要坐 ${long(r.m!)}的車`, miss: true })) }; }
function seasick(x: Look, ask: string): Term {
  const on = rides(x).filter(r => BOAT.test(r.mode)), trip = all(x, d => d.stops).filter(s => /遊船|賞鯨|遊河|遊湖|竹筏|獨木舟|sup|郵輪|cruise/i.test(s.name)), lines: Line[] = [...trip.map(s => ({ n: s.n, say: `「${s.name}」要坐船`, miss: true })), ...on.map(r => ({ n: r.n, say: `${r.to}要坐${r.m === null ? '' : ` ${long(r.m)}的`}船`, miss: false }))]; return { ask, good: lines.length ? '' : '沒有要坐船的', lines };
}
/** 名字裡看得出來的那幾種地方，去之前先看一下 */
const spot = (x: Look, ask: string, re: RegExp, say: string, none: string): Term => { const a = all(x, d => d.stops).filter(s => re.test(s.name)); return { ask, good: a.length ? '' : none, lines: a.map(s => ({ n: s.n, say: `「${s.name}」${say}`, miss: false })) }; };
const HIGH = /天空步道|吊橋|纜車|摩天輪|展望台|觀景台|瞭望|天梯|玻璃|熱氣球|高空|空中|晴空塔|鐵塔|101|sky/i, HARD = /溫泉|泡湯|湯屋|浮潛|潛水|衝浪|滑雪|雲霄|樂園|迪士尼|環球影城|溯溪|泛舟|飛行傘|滑翔|spa/i;
function ride(x: Look, k: string): Term | null {
  const on = rides(x).filter(r => engine.travelModeOf(r.mode) !== 'walking'), taxi = /計程車|taxi|uber|叫車|包車|grab/i, own = ({ 開車: /自駕|開車|租車|汽車/, 租車: /自駕|開車|租車|汽車/, 機車: /機車|摩托車|騎車/, 包車: /包車|計程車|專車/ } as Record<string, RegExp>)[k], ask = k === '大眾運輸' ? '不開車' : k; if (!on.length || (k !== '大眾運輸' && !own)) return null;
  if (!own) { const self = on.filter(r => /自駕|開車|租車|機車|摩托車/.test(r.mode) && !taxi.test(r.mode)), cab = on.filter(r => taxi.test(r.mode)).length; return { ask, good: self.length ? '' : `沒有要自己開車的${cab ? `，有 ${cab} 段坐計程車` : ''}`, lines: self.map(r => ({ n: r.n, say: `${r.to}寫的是${r.mode}`, miss: true })) }; }
  const n = on.filter(r => own.test(r.mode)).length; return { ask, good: n * 2 >= on.length ? `${on.length} 段車程裡 ${n} 段是${k}` : '', lines: n * 2 >= on.length ? [] : [{ n: 0, say: n ? `${on.length} 段車程裡只有 ${n} 段是${k}` : `沒有一段車程是${k}`, miss: true }] };
}

// —— 整趟的 ——
/** 想多排的：名字、說明、那天的主題裡看得出來就算 */
const SIGHT: Record<string, RegExp> = {
  小吃美食: /夜市|市場|小吃|美食|老店|攤|屋台/, 自然風景: /山|湖|海(?![鮮產膽苔])|溪|瀑布|森林|步道|公園|濕地|峽谷|岬|櫻|楓|花[海園季田]|農場|牧場|庭園|植物園/, 老街古蹟: /老街|古[蹟厝城]|城[門牆堡]?|堡|廟|寺|宮|祠|神社|教堂|故居|洋行|遺址|歷史|老屋|街屋/, 逛街: /百貨|商[圈店場]|購物|市[場集]|outlet|mall|逛|商店街|文創/i,
  咖啡廳: /咖啡|coffee|caf[eé]|珈琲/i, 看展: /美術館|博物館|展|藝術|藝廊|文學館|紀念館|科學館|museum|gallery/i, 夜景: /夜景|展望|觀景|摩天輪|晴空塔|101|點燈|燈會|光雕|百萬/, 海邊: /[看面跨濱臨]海|海[邊灘岸灣濱景崖堤角]|沙灘|灣(?![仔麵])|岬|浮潛|衝浪|潛水|漁港/, 泡湯: /溫泉|泡湯|湯屋|錢湯|冷泉|onsen/i, 樂園: /樂園|遊樂|迪士尼|環球影城|動物園|水族館|disney|universal/i,
};
function like(x: Look, k: string): Term | null {
  // 先看名字，名字都看不出來才看說明：「面海的白色階梯商場」也算海邊，可是有「沙灘」的時候先講沙灘
  const re = SIGHT[k]; if (!re) return null; const find = (say: boolean) => x.days.flatMap(d => uniq([...d.stops.filter(s => re.test(say ? s.all : s.name)).map(s => s.name), ...d.meals.filter(m => re.test(say ? text(m.name, m.note) : m.name)).map(m => m.name), ...(d.stay.name && re.test(text(d.stay.name, say && d.stay.note)) ? [String(d.stay.name)] : [])]).map(name => `${day(d.n)}「${name}」`)), by = find(false), hit = by.length ? by : find(true);
  return { ask: `想多排${k}`, good: hit.length ? few(hit, '處', '、') : '', lines: hit.length ? [] : [{ n: 0, say: '沒看到有排', miss: true }] };
}
/** 同一個地方，大家有兩種以上的叫法 */
const ALSO: [RegExp, string][] = [[/洽圖洽|札都甲|chatuchak|jatujak/g, '恰圖恰'], [/usj|universalstudios(?:japan)?/g, '環球影城'], [/(?:tokyo)?disney(?:land|sea|resort)?|迪斯尼/g, '迪士尼'], [/(?:tokyo)?skytree/g, '晴空塔'], [/鹿苑寺/g, '金閣寺'], [/慈照寺/g, '銀閣寺'], [/lotteworld/g, '樂天世界']];
const flat = (s: unknown) => ALSO.reduce((x, [r, b]) => x.replace(r, b), String(s ?? '').normalize('NFKC').toLowerCase().replace(/臺/g, '台').replace(/[\s・·.,，。「」()（）'’&-]/g, ''));
/** 去掉後面那個種類，剩下的才是它自己的名字：古宇利島、奇美博物館 */
const CORE = /^(?:國立|市立|[台臺]灣)?(.{2,}?)(?:博物館|美術館|文創園區|文化園區|國家公園|大橋|老街|夜市|市場|公園|中心|園區|神社|大社|[古步]道|車站|[館樓堡寺廟宮城塔園街巷山湖海島嶼橋村谷溪港灣])$/;
/** 簡稱：科博館、北美館、傳藝中心，字都照順序在裡面。「台史博」是「台史博館」 */
const short = (a: string, s: string): boolean => /[^館]{2}[博美]$/.test(a) ? short(a + '館', s) : a.length > 2 && a.length < 6 && /[館園心]$/.test(a) && s.length > a.length && /[館園心]\d?館?$/.test(s) && s.includes(a.at(-1)!) && same(a, s) === a.length;
/** 像，可是不敢說就是：差一兩個字的，或是字都在裡面、順序不一樣（南故宮，國立故宮博物院南部院區） */
const nearly = (a: string, s: string) => (a.length > 3 && same(a, s) / Math.max(a.length, s.length) > 0.65) || (s.length > a.length && (a.length > 2 ? [...a].every(c => s.includes(c)) : a.length > 1 && same(a, s) === a.length));
/** 點名的有沒有排進去。名字前面多寫、少寫這趟的地名都算（東京迪士尼、迪士尼）；只有一半像的（古宇利島、古宇利大橋）請他看一下 */
function must(x: Look, k: string): Term {
  const city = flat(x.t.destination), a = flat(k), names = uniq([a, city && a.startsWith(city) && a.length > city.length + 1 ? a.slice(city.length) : a]), has = (s: string) => names.some(n => flat(s).includes(n) || short(n, flat(s))), rev = (s: string) => { const y = flat(s); return y.length > 2 && a.includes(y); };
  const on = x.days.filter(d => d.stops.some(s => has(s.name) || rev(s.name)) || d.meals.some(m => has(text(m.name, ...m.dishes)) || rev(m.name))), near = on.length ? [] : x.days.filter((d, i) => has(text(...d.stops.map(s => s.all), ...d.meals.map(m => m.note), x.t.days[i].theme, d.stay.name))), core = CORE.exec(names.at(-1)!)?.[1], half = on.length ? undefined : all(x, d => [...d.stops, ...d.meals]).find(s => (core && flat(s.name).includes(core)) || names.some(n => nearly(n, flat(s.name)))), /** 寫的是全名，講一下是哪一個 */ full = (d: Look['days'][number]) => { const s = [...d.stops, ...d.meals].find(s => has(s.name)); return s && !names.some(n => flat(s.name).includes(n)) ? `「${s.name}」` : ''; };
  // 整趟都沒開，不排才對
  const p = x.t.proof && Object.hasOwn(x.t.proof, k) ? x.t.proof[k] : undefined, gone = !on.length && x.t.days.every(d => shutOn(p, d.date)) ? p!.shut : undefined; if (gone) return { ask: `要有${k}`, good: '', lines: [{ n: 0, say: `沒有排，網頁上寫「${gone[3]}」`, miss: false }], href: gone[2] };
  return { ask: `要有${k}`, good: on.map(d => day(d.n) + full(d)).join('、'), lines: on.length ? [] : half ? [{ n: half.n, say: `有「${half.name}」，看看是不是這個`, miss: false }] : near.length ? [{ n: near[0].n, say: '有提到，沒有單獨排一站', miss: false }] : [{ n: 0, say: '還沒排進去', miss: true }] };
}
/** 「不去夜市」：名字裡有的就不行 */
const shun = (x: Look, ask: string, k: string): Term => { const a = [...all(x, d => d.stops), ...all(x, d => d.meals)].filter(s => flat(s.name).includes(flat(k))); return { ask, good: a.length ? '' : '都沒排', lines: a.map(s => ({ n: s.n, say: `排了「${s.name}」`, miss: true })) }; };
/** 票是從哪裡搭的。台北、新北、桃園算同一帶；飛機看日期就好，從哪個機場飛都可能 */
const AREAS = ['台北|新北|板橋|基隆|桃園|中壢|松山', '新竹|竹北', '苗栗', '台中|清泉崗', '彰化', '南投', '雲林|斗六', '嘉義', '台南', '高雄|左營|小港', '屏東', '宜蘭|羅東|礁溪', '花蓮', '台東', '澎湖|馬公', '金門', '馬祖'].map(x => new RegExp(x)), area = (s: string) => AREAS.findIndex(r => r.test(s));
function from(x: Look, k: string, own: boolean): Term | null {
  const t = [...(x.t.transport?.booked ?? []), ...(x.t.transport?.candidates ?? [])] as Obj[], ask = `從${k}出發`, both = t.some(r => /來回/.test(text(r.label, r.note))), first = x.t.startDate, last = x.t.days.at(-1)?.date; if (!t.length) return own ? null : { ask, good: '', lines: [{ n: 0, say: '還沒寫怎麼去、怎麼回', miss: true }] };
  const me = area(flat(k)), side = (r: Obj) => { const [a = '', b = ''] = String(r.label ?? '').split(/→|➔|->|⇒|[–—~～-]|到|至|往|飛(?!機|往|到)|回(?!程|到)/).map(flat), near = (s: string) => s.includes(flat(k)) || (me >= 0 && area(s) === me); if (near(a)) return 'go'; if (near(b)) return 'back'; if (r.kind !== 'flight' && me >= 0 && area(a) >= 0 && area(b) >= 0) return ''; return r.date && r.date === last && first !== last ? 'back' : r.date === first ? 'go' : ''; }, go = both || t.some(r => side(r) === 'go'), back = both || t.some(r => side(r) === 'back');
  return { ask, good: go && back ? '去程、回程都寫了' : '', lines: go && back ? [] : [{ n: 0, say: go ? '還沒寫怎麼回來' : back ? '還沒寫怎麼去' : '還沒寫怎麼去、怎麼回', miss: true }] };
}
/** 「一個人五千」「2 萬以內」是多少台幣；看不出來是 null。each 是一個人的還是全部的，沒說就沒有 */
export function sumOf(s: string): { most: number; each?: boolean } | null {
  const x = s.normalize('NFKC').replace(/,/g, ''), each = /一個人|一人|每個?人|[/／]\s*人/.test(x) || (/總共|一共|全部|全家|加起來|[二兩三四五六七八九\d]\s*個?人/.test(x) ? false : undefined), body = x.replace(/[一二兩三四五六七八九十\d]+\s*個?人|每個?人/g, ''), m = /(\d+(?:\.\d+)?)\s*(萬|千|k)?\s*(\d)?(?=\D|$)/i.exec(body), unit = { 萬: 10_000, 千: 1000, k: 1000, 百: 100 } as Record<string, number>; if (/日圓|円|美[元金]|歐元|韓元|泰銖|usd|jpy/i.test(x)) return null;
  if (m) { const u = unit[(m[2] ?? '').toLowerCase()] ?? 1; return { most: +m[1] * u + (m[2] && m[3] ? (+m[3] * u) / 10 : 0), ...(each !== undefined && { each }) }; }
  let n = 0, hit = false, rest = body; for (const [k, v] of [['萬', 10_000], ['千', 1000], ['百', 100]] as const) { const r = new RegExp(`([一二兩三四五六七八九十]+)\\s*${k}`).exec(rest); if (r) { n += count(r[1]) * v; hit = true; rest = rest.slice(r.index + r[0].length); } } const tail = /^([一二三四五六七八九])(?!\S)/.exec(rest); if (hit && tail) n += count(tail[1]) * (/萬/.test(body) && !/千/.test(body) ? 1000 : /千/.test(body) && !/百/.test(body) ? 100 : 10);
  return hit && n > 0 ? { most: n, ...(each !== undefined && { each }) } : null;
}
/** 行程自己寫的總額。最小、最大，和是不是一個人的 */
function total(t: Trip): { lo: number; hi: number; each: boolean; say: string } | null { const say = String(t.budget?.total ?? ''), a = [...say.replace(/,/g, '').matchAll(/(\d+(?:\.\d+)?)\s*(萬)?/g)].map(m => +m[1] * (m[2] ? 10_000 : 1)).filter(n => n >= 100); return a.length && !/[¥￥€£]|日圓|円/.test(say) ? { lo: Math.min(...a), hi: Math.max(...a), each: /每個?人|一個?人|人均|[/／]\s*人/.test(say) || (/人/.test(say) && !/[二兩三四五六七八九十\d]\s*個?人/.test(say)), say: say.replace(/^約\s*/, '') } : null; }
function budget(x: Look, b: Brief): Term | null {
  const want = sumOf(b.budget!), got = total(x.t), ask = purse(b.budget!), look = (say: string, miss = false): Term => ({ ask, good: '', lines: [{ n: 0, say, miss }] }); if (!want) return null; if (!got) return look('行程沒寫總共要多少');
  // 一個說每人、一個說全部，知道幾個人才換得過來。他沒說是哪一種，兩種都算算看：都夠才算夠，照一個人算都不夠才算超過
  const n = b.people ?? 0, one = got.each ? 1 : n ? 1 / n : 0, full = got.each ? n : 1, fit = (by: number) => (!by ? null : got.hi * by <= want.most ? 'ok' : got.lo * by > want.most ? 'over' : 'tight'), a = fit(one), z = fit(full), is = want.each === true ? a : want.each === false ? z : n === 1 || a === z ? a : a === 'over' ? 'over' : z === 'ok' ? 'ok' : undefined;
  return is === 'ok' ? { ask, good: `行程估 ${got.say}`, lines: [] } : look(`行程估 ${got.say}，${is === 'over' ? '超過了' : is === 'tight' ? '抓緊一點才夠' : want.each === undefined ? '看你說的是一個人還是全部' : '一個寫每人、一個寫全部，要知道幾個人才比得出來'}`, is === 'over');
}

/** 一個一個條件看有沒有照做。沒講條件、還沒排，就什麼都沒有 */
export function met(t: Trip | null): Met {
  const b = t?.brief, none: Met = { terms: [], blind: [] }; if (!t?.days.length || !b) return none;
  const x: Look = { t, days: t.days.map((d, i) => ({ n: i + 1, stops: stopsOf(d, i + 1), meals: mealsOf(d, i + 1), stay: (d.stay ?? {}) as Obj })) }, terms: Term[] = [], blind: string[] = [], care = b.care ?? [], put = (of: Of, m: Term | null) => { if (m) terms.push({ ...m, of }); return !!m; }, is = (k: keyof typeof CARE, c: string) => CARE[k][0].test(c);
  if (b.pace) put('pace', pace(x, b.pace)); for (const k of b.must ?? []) put('must', must(x, k)); if (b.who?.includes('小孩')) put('who', kids(x));
  // 長輩、膝蓋不好、懷孕都是少走路，一起講一次
  const old = b.who?.includes('長輩'), slow = care.filter(c => is('walk', c)); if (old || slow.length) put('who', walk(x, [...(old ? ['帶長輩'] : []), ...slow].join('、'), !!old));
  for (const c of care) {
    const food = FOOD.filter(r => r[0].test(c)), no = /^不去(.+)/.exec(c), had = terms.length; if (is('veg', c) && !/不吃素/.test(c)) put('care', veg(x, c)); else if (food.length && /不|過敏|乳糖|麩質/.test(c)) put('care', avoid(x, c, food)); else if (no) put('care', shun(x, c, no[1]));
    if (is('wheel', c)) put('care', wheel(x, c)); if (is('ride', c)) put('care', carsick(x, c)); if (is('boat', c)) put('care', seasick(x, c)); if (is('high', c)) put('care', spot(x, c, HIGH, '在高的地方，先想一下要不要去', '沒有要上高處的')); if (is('baby', c)) { const s = spot(x, c, HARD, '懷孕能不能去，先問過', ''); if (s.lines.length) put('care', s); }
    if (terms.length === had && !is('walk', c)) blind.push(c);
  }
  for (const k of b.like ?? []) if (!put('like', like(x, k))) blind.push(k); if (b.ride && !put('ride', ride(x, b.ride)) && rides(x).length) blind.push(b.ride); if (b.from) put('from', from(x, b.from, /開車|機車|包車/.test(b.ride ?? '')));
  if (b.budget && !put('budget', budget(x, b)) && b.budget !== '一般') blind.push(purse(b.budget));
  // 同一個條件看了兩種的（行動不便：走多遠、輪椅進不進得去）放在一起。他看過說這樣就好的，不再提
  const fine = new Set(b.fine), by = new Map<string, Term>(); for (const m of terms) { const had = by.get(m.ask); by.set(m.ask, { ...m, lines: [...(had?.lines ?? []), ...m.lines.filter(l => !had?.lines.some(h => told(h) === told(l)))], good: uniq([had?.good, m.good].filter(Boolean)).join('，') }); }
  return { terms: [...by.values()].map(m => { const lines = m.lines.filter(l => !fine.has(l.say)); return { ...m, lines, good: lines.some(l => l.miss) ? '' : m.lines.some(l => l.miss) ? '你說這樣就好' : m.good }; }), blind };
}
/** 講一句看到的，前面加上第幾天 */
const told = (l: Line) => `${day(l.n)}${l.say}`;
/** 一句一句講。同一件事好幾天都有，合成一句：「第 1、3 天排了 4 站」 */
export function spoken(lines: Line[]): string[] { const by = new Map<string, number[]>(); for (const { n, say } of lines) by.set(say, [...(by.get(say) ?? []), n]); return [...by].map(([say, a]) => `${a.some(Boolean) ? `第 ${uniq(a.filter(Boolean)).join('、')} 天` : ''}${say}`); }
/** 沒做到的，一個條件一句。給模型看，也給他請 AI 改的時候用。only 有給就只留那幾句 */
export const unmet = (t: Trip | null, only: (l: Line, of: Of) => boolean = () => true): string[] => met(t).terms.flatMap(m => { const a = m.lines.filter(l => l.miss && only(l, m.of!)); return a.length ? [`${m.ask}：${spoken(a).join('；')}`] : []; });

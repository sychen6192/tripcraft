// 他講的條件，排出來有沒有照做：一天幾站、一段走幾分鐘、一站待多久、幾點結束、菜名裡有沒有肉、點名的排進去了沒有。
// 只講程式數得出來的，講的時候把數到什麼一起寫出來；看不出來的（怕冷、省一點）就說看不出來，不猜。
// 分寸要跟寫給模型看的一樣（brief.ts 的 PACE、KID、WALK⋯⋯、CARE），不然 AI 照做了還被說沒做到。
import { CARE, either, KID, LATE, PACE, purse, RIDE_MAX, WALK, type Brief } from './brief.ts';
import { engine } from './engine.ts';
import { clauses, dry, FOOD, green, handled, has as eats, instead, MEAT, only, VEG, type Food } from './food.ts';
import { PASSING, shutOn, TOUR_PAGE } from './proof.ts';
import { headOf, holds, spotsIn } from './spots.ts';
import type { Day, Trip } from './trip.ts';
import { count, same } from './words.ts';

type Obj = Record<string, any>;
/** 一句看到的事。n 是第幾天，0 是整趟。miss 是沒做到；不是的話就是說不準，要他自己看一下 */
export interface Line { n: number; say: string; miss: boolean; /** 沒寫，是照那道菜通常怎麼做猜的。自己排的時候寧可換掉，打分數不能算 */ guess?: true }
/** 一個條件。good 是照做了的根據，有沒做到的就不講；lines 是沒做到、說不準的 */
export interface Term { ask: string; good: string; lines: Line[]; /** 是哪一種條件 */ of?: Of; /** 寫出來的都照做了，可是還不能說做到：會過敏的，湯頭、醬料看不出來 */ seems?: string; /** 是哪一頁寫的 */ href?: string }
export type Of = 'pace' | 'must' | 'who' | 'care' | 'like' | 'ride' | 'from' | 'budget';
export interface Met { terms: Term[]; /** 程式看不出來的那幾個條件 */ blind: string[] }

const day = (n: number) => (n ? `第 ${n} 天` : ''), uniq = <T>(a: T[]) => [...new Set(a)], text = (...a: unknown[]) => a.filter(x => typeof x === 'string').join(' ');
const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, long = (m: number) => (m < 60 ? `${m} 分鐘` : `${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ''}`);
const range = (a: number[], unit: string) => { const lo = Math.min(...a), hi = Math.max(...a); return lo === hi ? `${lo} ${unit}` : `${lo} 到 ${hi} ${unit}`; };
/** 列幾個就好，其他的講還有幾個 */
const few = (a: string[], unit: string, by = '', most = 3) => (a.length > most ? `${a.slice(0, most).join(by)}，還有 ${a.length - most} ${unit}` : a.join(by)), quote = (s: string) => `「${s}」`, /** 把說明裡的那一句引出來，太長的切掉 */ cite = (s: string) => quote(s.length > 24 ? s.slice(0, 23) + '⋯' : s);
/** 「1 到 2 小時」最快、最久各幾分鐘；「兩個半小時」「1 小時半」先換成數字。看不出來是 null */
type Span = [number, number];
const spend = (v: unknown): Span | null => { const s = String(v ?? '').replace(/個?小時半/g, '小時 30 分').replace(/[一二兩三四五六七八九十]{1,3}(?=\s*(?:個半?\s*)?(?:小時|鐘頭|分))/g, x => (x.length === 2 && !/十/.test(x) ? `${count(x[0])}–${count(x[1])} ` : `${count(x)} `)).replace(/個(?=小時|鐘頭)/g, ''), lo = engine.parseDurationMinutes(s); return lo === null ? null : [lo, Math.max(lo, engine.parseDurationMinutes(s, true) ?? lo)]; };
const span = ([lo, hi]: Span) => (lo === hi ? long(lo) : hi < 60 ? `${lo} 到 ${hi} 分鐘` : `${long(lo)}到 ${long(hi)}`);

// —— 一天裡有什麼 ——
interface Stop { n: number; name: string; /** 這一站寫的每一句 */ all: string; /** 名字以外的 */ note: string; at: [number, number] | null; /** 幾點到幾點都有寫 */ whole: boolean; ride: Obj }
interface Meal { n: number; name: string; meal: string; dishes: string[]; note: string; at: [number, number] | null; whole: boolean }
const whole = (time: unknown) => engine.parseTimeRanges(time).length > 0;
/** 過站、回飯店不算一站，可是走過去的路要算 */
const stopsOf = (d: Day, n: number): (Stop & { pass: boolean })[] => { const at = engine.dayRanges(d.slots); return d.slots.flatMap((s, i) => (s.name ? [{ n, name: s.name, all: text(s.name, s.review, s.seasonal), note: [s.review, s.seasonal].filter(x => typeof x === 'string').join('。'), at: at[i], whole: whole(s.time), ride: s.transport ?? {}, pass: PASSING.test(s.name) }] : [])); };
const mealsOf = (d: Day, n: number): Meal[] => ((d.dining ?? []) as Obj[]).flatMap(m => (m.place ? [{ n, name: m.place, meal: m.meal ?? '', dishes: ((m.dishes ?? []) as Obj[]).map(x => String(x.name ?? '')).filter(Boolean), note: m.note ?? '', at: engine.parseRange(m.time), whole: whole(m.time) }] : []));
interface Look { t: Trip; days: { n: number; stops: ReturnType<typeof stopsOf>; meals: Meal[]; stay: Obj }[] }
const all = <T>(x: Look, f: (d: Look['days'][number]) => T[]) => x.days.flatMap(f);

// —— 一項一項看 ——
/** 一整天都在裡面玩的，站數、待多久都不用管 */
const PARK = /樂園|遊樂|迪士尼|環球影城|動物園|水族館|海洋公園|農場|牧場|親子|兒童|海灘|沙灘|海水浴場|滑雪|水上|world|disney|universal|legoland/i;
/** 趕車、在飯店吃早餐，不算出門玩 */
function pace(x: Look, k: string): Term {
  const [say, , lo, hi] = PACE[k], n = x.days.map(d => d.stops.filter(s => !s.pass).length), lines: Line[] = [];
  x.days.forEach((d, i) => {
    if (n[i] > hi) lines.push({ n: d.n, say: `排了 ${n[i]} 站`, miss: true }); else if (k === '緊湊' && i && i < n.length - 1 && n[i] < lo && !d.stops.some(s => PARK.test(s.name))) lines.push({ n: d.n, say: `只排了 ${n[i]} 站`, miss: true });
    const first = [...d.stops.filter(s => !s.pass), ...d.meals.filter(m => !PASSING.test(m.name))].filter(s => s.at).sort((a, b) => a.at![0] - b.at![0])[0]; if (k === '輕鬆' && first && first.at![0] < 510 && !d.stops.some(s => /日出|雲海|曙光/.test(s.all))) lines.push({ n: d.n, say: `早上 ${clock(first.at![0])} 就開始了`, miss: true });
  });
  return { ask: `步調${k}（${say}）`, good: x.days.length > 1 ? `每天 ${range(n, '站')}` : `${n[0]} 站`, lines };
}
/** 每天幾點結束。沒寫到幾點的，看它幾點開始 */
const late = (x: Look): Line[] => x.days.flatMap(d => { const end = Math.max(0, ...[...d.stops, ...d.meals].filter(s => s.at).map(s => (s.whole ? s.at![1] : s.at![0]))); return end > LATE * 60 ? [{ n: d.n, say: `到 ${clock(end)} 才結束`, miss: true }] : []; });
/** 沒寫待到幾點的那幾站：不能說九點前會結束、每一站都不會待太久 */
const open = (x: Look): Line[] => { const a = all(x, d => d.stops).filter(s => !s.pass), n = a.filter(s => !s.whole).length; return !a.some(s => s.at) ? [{ n: 0, say: '行程沒寫幾點，看不出來', miss: false }] : n ? [{ n: 0, say: `有 ${n} 站沒寫待到幾點`, miss: false }] : []; };
function kids(x: Look): Term {
  const play = all(x, d => d.stops).filter(s => !s.pass), still = play.filter(s => !PARK.test(s.name)), lines = [...open(x), ...x.days.flatMap(d => {
    const out: Line[] = [], over = (a: [number, number], b: [number, number]) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0])), eat = d.meals.flatMap(m => (m.at ? [m.at] : []));
    // 在裡面吃飯的時間是坐著的，不算
    for (const s of d.stops) if (s.at && s.whole && !s.pass && !PARK.test(s.name)) { const m = s.at[1] - s.at[0] - eat.reduce((a, e) => a + over(s.at!, e), 0); if (m > KID) out.push({ n: d.n, say: `「${s.name}」一待就是 ${long(m)}`, miss: true }); }
    // 十一點半到三點，有沒有一段 45 分鐘以上不用趕路的：沒排東西，或坐著吃飯
    const busy = d.stops.flatMap(s => (s.at && !PARK.test(s.name) ? [s.at] : [])).sort((a, b) => a[0] - b[0]); let free = 0, at = 690; for (const [a, b] of busy) { free = Math.max(free, Math.min(a, 900) - at); at = Math.max(at, b); } free = Math.max(free, 900 - at, ...eat.map(e => over(e, [690, 900])));
    if (busy.length && free < 45) out.push({ n: d.n, say: '中午沒有空下來休息', miss: true }); return out;
  }), ...late(x)];
  return { ask: '帶小孩', good: lines.length ? '' : [still.length && `${still.length < play.length ? '整天玩的不算，' : ''}每一站都在 ${long(KID)}以內，中午有空檔`, `晚上 ${LATE - 12} 點前結束`].filter(Boolean).join('，'), lines };
}
/** 名字就看得出要走山路、爬樓梯的 */
const TRAIL = /步道|古道|登山|健行|[天石階]梯|主峰|[東西南北]峰|山頂|瀑布|溯溪|峽谷|好漢坡/;
// 說明裡講到路好不好走，一句一句看：「不好走」「沒有電梯」不能因為裡面有「好走」「電梯」就當成好走
const ROUGH = /(?:不太?|不大|不是很|不算|沒那麼|沒有很)(?:好走|平[緩坦])|難走|(?:沒有?|無(?!障礙)|未設|缺|不提供)[^，]{0,4}(?:電梯|無障礙|坡道|接駁)|(?:推車|輪椅|嬰兒車)[^，]{0,6}(?:不(?!用|必)|無法|沒辦法)|不(?:適合|能|方便|便|建議)[^，]{0,3}(?:推車|輪椅|嬰兒車)/;
const CLIMB = /樓梯|階梯|石階|台階|\d\s*階|陡|上坡|爬(?!蟲|滿|牆)/, FREE = /(?:不用|不必|不需要?|不要|不會|免|沒有?|無須?)[^，]{0,3}(?:爬|樓梯|階梯|石階|台階|上坡)|不陡|不上去/, LIFT = /電梯|手扶梯|無障礙|坡道|接駁/, EASY = /好走|平[緩坦路]|木棧道|推車|輪椅/;
/** 2 有別的路上去，1 好走，-1 要爬，-2 明講不好走、沒有電梯，0 沒講到 */
const footing = (c: string) => (ROUGH.test(c) ? -2 : FREE.test(c) ? 2 : CLIMB.test(c) ? (LIFT.test(c) || EASY.test(c) ? 1 : -1) : LIFT.test(c) ? 2 : EASY.test(c) ? 1 : 0);
const steep = (d: Look['days'][number]): Line[] => d.stops.flatMap((s): Line[] => {
  if (s.pass) return []; const a = clauses(s.note).map(c => [c, footing(c)] as const), lift = a.some(x => x[1] === 2), hard = a.filter(x => x[1] === -2 || (x[1] === -1 && !lift)).map(x => x[0]).join('，');
  return hard ? [{ n: d.n, say: `「${s.name}」寫${cite(hard)}，先看好不好走`, miss: false }] : TRAIL.test(s.name) && !a.some(x => x[1] > 0) ? [{ n: d.n, say: `「${s.name}」先看好不好走`, miss: false }] : [];
});
/** 第二站以後沒寫怎麼去的有幾段。沒寫就不能說「都不用走」「沒有要坐車」 */
const mute = (x: Look) => x.days.reduce((n, d) => n + d.stops.filter((s, i) => i && !s.ride.mode).length, 0), muted = (x: Look): Line[] => { const n = mute(x); return n ? [{ n: 0, say: `有 ${n} 段沒寫怎麼去`, miss: false }] : []; };
/** 走路的那幾段 */
const legs = (x: Look) => x.days.flatMap(d => [...d.stops.map(s => ({ n: d.n, to: `走到「${s.name}」`, ride: s.ride })), { n: d.n, to: '走回住的地方', ride: (d.stay.transport ?? {}) as Obj }].filter(l => engine.travelModeOf(l.ride.mode) === 'walking').map(l => ({ ...l, m: spend(l.ride.duration) })));
function walk(x: Look, ask: string, night: boolean): Term {
  const on = legs(x), known = on.flatMap(l => (l.m ? [{ ...l, m: l.m }] : [])), lines: Line[] = known.filter(l => l.m[1] > WALK).map(l => ({ n: l.n, say: `${l.to}要 ${span(l.m)}`, miss: l.m[0] > WALK })), hop = x.days.some(d => d.stops.length > 1);
  lines.push(...x.days.flatMap(steep)); if (known.length < on.length) lines.push({ n: 0, say: `有 ${on.length - known.length} 段沒寫要走多久`, miss: false }); const gap = muted(x); lines.push(...gap); if (night) lines.push(...late(x), ...open(x));
  return { ask, good: [known.some(l => l.m[1] > WALK) ? '' : known.length ? `最遠的一段走 ${span(known.map(l => l.m).sort((a, b) => b[1] - a[1])[0])}` : on.length || gap.length || !hop ? '' : '站跟站之間都不是用走的', night && !lines.some(l => /才結束|待到幾點|沒寫幾點/.test(l.say)) ? `晚上 ${LATE - 12} 點前結束` : ''].filter(Boolean).join('，'), lines };
}
/** 輪椅、推車進不進得去：地圖上有寫、說明裡明講進不去的才算，沒寫的請他先問 */
const NOWHEEL = /(?:推車|輪椅|嬰兒車)[^，]{0,6}(?:不(?:能|行|可|方便|便|適合|好)|無法|沒辦法|[進上走推]不)|不(?:適合|能|方便|便|建議)[^，]{0,3}(?:推車|輪椅|嬰兒車)|沒有?[^，]{0,2}無障礙/;
function wheel(x: Look, ask: string): Term {
  const of = (s: Stop) => (x.t.proof && Object.hasOwn(x.t.proof, s.name) ? x.t.proof[s.name].wheel : undefined), here = all(x, d => d.stops).filter(s => !s.pass).map(s => ({ ...s, map: of(s), no: clauses(s.note).find(c => NOWHEEL.test(c)) ?? '' })), yes = here.filter(s => s.map === 'yes'), rest = here.filter(s => !s.map && !s.no), told = new Set<string>();
  const lines = here.flatMap((s): Line[] => { const line = s.map === 'no' ? `「${s.name}」地圖上寫輪椅進不去` : s.no && s.map !== 'yes' ? `「${s.name}」寫${cite(s.no)}` : s.map === 'limited' ? `「${s.name}」地圖上寫輪椅只進得去一部分` : ''; if (!line) return []; told.add(s.name); return [{ n: s.n, say: line, miss: s.map === 'no' || !!s.no }]; });
  return { ask, good: yes.length ? `地圖上寫 ${yes.length} 處輪椅進得去` : '', lines: [...lines, ...x.days.flatMap(d => steep({ ...d, stops: d.stops.filter(s => !told.has(s.name)) })), ...(rest.length ? [{ n: 0, say: `${few(rest.map(s => quote(s.name)), '處')}，不知道輪椅進不進得去，去之前先問`, miss: false }] : [])] };
}

// —— 吃的 ——
const ofMeal = (m: Meal) => `${m.meal}「${m.name}」`;
function veg(x: Look, ask: string, dawn = false): Term {
  const meals = all(x, d => d.meals).filter(m => !dawn || /^早/.test(m.meal)), unit = dawn ? '頓早餐' : '餐', proof = (m: Meal) => (x.t.proof && Object.hasOwn(x.t.proof, m.name) ? x.t.proof[m.name].veg : undefined), wrote = (m: Meal) => green(m.note) || (!dry(m.note) && VEG.test(text(m.name, ...m.dishes))), yes = meals.filter(m => proof(m) === 'yes' || proof(m) === 'only' || (proof(m) !== 'no' && wrote(m)));
  const why = (m: Meal) => (proof(m) === 'no' ? (wrote(m) ? '寫了素的，地圖上寫沒有，先問' : '地圖上寫沒有素的') : dry(m.note) ? `寫了${cite(dry(m.note))}` : (m.dishes.length ? m.dishes.every(d => MEAT.test(d)) : MEAT.test(m.name)) ? '寫的都是葷的' : ''), left = meals.filter(m => !yes.includes(m)), rest = left.filter(m => !why(m));
  if (!meals.length) return { ask, good: '', lines: [{ n: 0, say: `行程還沒寫${dawn ? '早餐' : ''}吃什麼`, miss: false }] };
  return { ask, good: yes.length ? (yes.length === meals.length ? `${meals.length} ${unit}都寫得出素的` : `${meals.length} ${unit}裡有 ${yes.length} ${unit.slice(0, 1)}寫得出素的`) : '', lines: [...left.filter(why).map(m => ({ n: m.n, say: `${ofMeal(m)}${why(m)}`, miss: !wrote(m) })), ...(rest.length ? [{ n: 0, say: `${few(rest.map(m => `${day(m.n)}${ofMeal(m)}`), '餐', '、')}，沒寫有沒有素的，先問`, miss: false }] : [])] };
}
/** 會出事的：過敏、乳糖不耐、麩質 */
const SICK = /過敏|不耐|乳糖|麩質/;
/** 菜名後面括號裡的多半是說明：「青木瓜沙拉（請店家不要加辣）」「豬肉拌麵（不吃牛的點這個）」。交代這一種的那幾句拿出來，剩下的才是菜名 */
const aside = (d: string, foods: Food[]) => { let told = ''; const name = d.replace(/\s*[（(]([^（(）)]*)[）)]/g, (all, s: string) => { const c = clauses(s), by = c.filter(x => foods.some(f => handled(f, x))); told ||= by[0] ?? ''; const rest = c.filter(x => !by.includes(x)).join('、'); return by.length ? rest && `（${rest}）` : all; }); return { name: name || d, told }; };
/** 不吃的、會過敏的。菜名裡有的直接講；沒寫可是通常會有的說「多半」；店家說明有交代的，把那一句引出來，不當成沒事 */
function avoid(x: Look, ask: string, foods: Food[]): Term {
  const meals = all(x, d => d.meals), what = foods.map(f => f.name).join('、'), sick = SICK.test(ask), of = (s: string, least: 1 | 2) => foods.filter(f => eats(f, s) >= least).map(f => f.name), dish = (a: string[]) => few(uniq(a.map(s => s.replace(/\s*[（(].*$/, '') || s)), '道', '、', 2); let fine = 0, none = 0;
  const lines = meals.flatMap((m): Line[] => {
    const own = new Map(m.dishes.map(d => [d, aside(d, foods)])), /** 那一道自己交代好了。會過敏的還是把那一句引出來 */ safe = m.dishes.filter(d => own.get(d)!.told && of(own.get(d)!.name, 1).length), dishes = m.dishes.filter(d => !safe.includes(d)).map(d => own.get(d)!.name), extra: Line[] = sick ? safe.map(d => ({ n: m.n, say: `${ofMeal(m)}的${dish([own.get(d)!.name])}寫了${cite(own.get(d)!.told)}`, miss: false })) : []; if (!sick) fine += safe.length;
    const sure = dishes.filter(d => of(d, 2).length), may = dishes.filter(d => !sure.includes(d) && of(d, 1).length), rest = dishes.length - sure.length - may.length + (sick ? 0 : safe.length), /** 店名就是賣這個的 */ shop = of(m.name, 2), guess = m.dishes.length || shop.length ? [] : of(m.name, 1); fine += dishes.length - sure.length - may.length;
    const names = uniq([...sure.flatMap(d => of(d, 2)), ...(sick || !m.dishes.length ? shop : [])]).join('、'), may_ = uniq(may.flatMap(d => of(d, 1))).join('、'); if (!names && !may_ && !guess.length) { if (!m.dishes.length) none++; return extra; }
    const note = foods.map(f => handled(f, m.note)).find(Boolean) || (sick ? '' : instead(foods, m.note)), line = (say: string, miss: boolean, tell?: string): Line[] => [{ n: m.n, say: ofMeal(m) + say + (note ? `，寫了${cite(note)}` : tell ?? ''), miss: miss && !note, ...(tell !== undefined && { guess: true as const }) }], also = may.length ? `，${dish(may)}多半也有` : '', ask_ = sick ? '' : '，點之前先問';
    // 還有別的可以點，就講別點哪一道；店名就是賣這個的、會過敏的，整家都要換
    return [...(names && sure.length && rest && !sick && !shop.length ? line(`別點${dish(sure)}${also}`, false) : names ? line(`有${names}${sure.length ? `：${dish(sure)}` : ''}${also}`, true) : may_ ? line(`的${dish(may)}多半有${may_}`, sick, ask_) : line(`多半有${guess.join('、')}`, sick, ask_)), ...extra];
  });
  if (!meals.length) return { ask, good: '', lines: [{ n: 0, say: '行程還沒寫吃什麼', miss: false }] }; const /** 每一道不是沒有，就是交代好了 */ told = !lines.some(l => l.miss || l.guess) && (fine > 0 || lines.length > 0), good = !fine || lines.some(l => l.miss) ? '' : `${lines.length ? '其他的菜名' : '寫出來的菜'}裡沒有${what}`;
  if (none) lines.push({ n: 0, say: none === meals.length ? `只寫了去哪裡吃，沒寫點什麼，看不出有沒有${what}` : `有 ${none} 餐沒寫點什麼`, miss: false });
  // 湯頭、醬料、同一鍋油看不出來。過敏會出事，不能說做到了
  return sick ? { ask, good: '', lines: [...lines, { n: 0, say: `${good ? `${good}，` : ''}點餐前還是要問店家`, miss: false }], ...((good || told) && { seems: good || '寫了怎麼避開' }) } : { ask, good, lines };
}

// —— 坐車、坐船、高的地方 ——
const CAR = /車|巴士|客運|自駕|開車|bus|taxi|uber|drive|grab/i, RAIL = /火車|電車|列車|區間[車快]|自強號?|普悠瑪|太魯閣號|莒光號?|高鐵|[台臺]鐵|捷運|單軌|輕軌|纜車|地鐵|新幹線|特急|腳踏車|單車|自行車|youbike|train|metro|subway|tram|\bmrt\b/gi, BOAT = /水上巴士|船|渡輪|輪渡|小輪|快艇|遊艇|[竹膠]筏|ferry|boat|cruise/gi, has = (r: RegExp, s: string) => s.search(r) >= 0;
const rides = (x: Look) => x.days.flatMap(d => [...d.stops.map(s => ({ n: d.n, to: `到「${s.name}」`, mode: String(s.ride.mode ?? ''), m: spend(s.ride.duration) })), { n: d.n, to: '回住的地方', mode: String(d.stay.transport?.mode ?? ''), m: spend(d.stay.transport?.duration) }]).filter(r => r.mode);
/** 去程、回程、要先訂的票。多久沒寫就拿幾點到幾點來算 */
const tickets = (x: Look) => ([...(x.t.transport?.booked ?? []), ...(x.t.transport?.candidates ?? [])] as Obj[]).filter(r => r.label).map(r => { const s = text(r.label, r.note), [t] = engine.parseTimeRanges(r.time); return { n: x.t.days.findIndex(d => !!d.date && d.date === r.date) + 1, name: cite(String(r.label)), kind: String(r.kind ?? ''), s, m: spend(s) ?? spend(r.time) ?? (t && t[1] > t[0] ? ([t[1] - t[0], t[1] - t[0]] as Span) : null) }; });
/** 拿掉火車、船之後還有沒有要坐車的 */
const road = (s: string) => CAR.test(s.replace(BOAT, '').replace(RAIL, ''));
function carsick(x: Look, ask: string): Term {
  const on = rides(x).filter(r => road(r.mode)), /** 火車轉公車：只知道全部要多久 */ mix = (s: string) => has(RAIL, s) || has(BOAT, s), pure = on.filter(r => !mix(r.mode)), known = pure.flatMap(r => (r.m ? [{ ...r, m: r.m }] : [])), lines: Line[] = on.flatMap((r): Line[] => (!r.m || r.m[1] <= RIDE_MAX ? [] : mix(r.mode) ? [{ n: r.n, say: `${r.to}要 ${span(r.m)}，裡面有坐車的`, miss: false }] : [{ n: r.n, say: `${r.to}要坐 ${span(r.m)}的車`, miss: r.m[0] > RIDE_MAX }]));
  const gap = muted(x), quiet = pure.length - known.length; lines.push(...tickets(x).flatMap((r): Line[] => ((r.kind === 'bus' || road(r.s)) && !['flight', 'hsr', 'tra', 'train'].includes(r.kind) && r.m && r.m[1] > RIDE_MAX ? [{ n: r.n, say: `${r.name}要坐 ${span(r.m)}的車`, miss: false }] : []))); if (quiet) lines.push({ n: 0, say: `有 ${quiet} 段車沒寫要坐多久`, miss: false }); lines.push(...gap);
  return { ask, good: lines.some(l => / 分的車|小時的車|分鐘的車|裡面有坐車的/.test(l.say)) ? '' : known.length ? `最久的一段坐 ${span(known.map(r => r.m).sort((a, b) => b[1] - a[1])[0])}` : on.length || gap.length || !rides(x).length ? '' : '站跟站之間都不用坐車', lines };
}
/** 去玩的就是坐船；後面是碼頭、港的，不一定要上船 */
const SAIL = /遊船|賞[鯨豚]|遊河|遊湖|[竹膠]筏|獨木舟|立槳|(?<![a-z])sup(?![a-z])|郵輪|遊艇|帆船|快艇|出海|海釣|船釣|[搭坐乘]船遊|cruise|kayak/i, DOCK = /(?:碼頭|港口?|站|館|展|廣場|公園|園區|老街|餐廳|飯店|酒店)$/, FERRY = /渡輪|輪渡|小輪|水上巴士|交通船|[搭坐乘]船|ferry/i;
function seasick(x: Look, ask: string): Term {
  const lines = [...all(x, d => d.stops).flatMap((s): Line[] => { if (SAIL.test(s.name) && !DOCK.test(s.name)) return [{ n: s.n, say: `「${s.name}」要坐船`, miss: true }]; if (SAIL.test(s.name) || FERRY.test(s.name)) return [{ n: s.n, say: `「${s.name}」看起來要坐船`, miss: false }]; const c = clauses(s.note).find(c => (SAIL.test(c) || FERRY.test(c)) && !/(?:不用|不必|不需要?|不|免|沒有?)[^，]{0,3}(?:[搭坐乘]|船|渡輪)/.test(c)); return c ? [{ n: s.n, say: `「${s.name}」寫到${cite(c)}`, miss: false }] : []; }),
    ...rides(x).filter(r => has(BOAT, r.mode)).map(r => ({ n: r.n, say: `${r.to}要坐${r.m ? ` ${span(r.m)}的` : ''}船`, miss: false })), ...tickets(x).filter(r => r.kind === 'ferry' || (r.kind !== 'flight' && has(BOAT, r.s))).map(r => ({ n: r.n, say: `${r.name}要坐船`, miss: false })), ...muted(x)];
  return { ask, good: lines.length ? '' : '沒有要坐船的', lines };
}
/** 名字裡看得出來的那幾種地方，去之前先看一下 */
const spot = (x: Look, ask: string, re: RegExp, say: string, none: string): Term => { const a = all(x, d => d.stops).filter(s => re.test(s.name)); return { ask, good: a.length ? '' : none, lines: a.map(s => ({ n: s.n, say: `「${s.name}」${say}`, miss: false })) }; };
const HIGH = /天空步道|吊橋|纜車|摩天輪|展望台|觀景台|瞭望|天梯|玻璃|熱氣球|高空|空中|晴空塔|鐵塔|101|sky/i, HARD = /溫泉|泡湯|湯屋|浮潛|潛水|衝浪|滑雪|雲霄|樂園|迪士尼|環球影城|溯溪|泛舟|飛行傘|滑翔|spa/i;
function ride(x: Look, k: string): Term | null {
  const on = rides(x).filter(r => engine.travelModeOf(r.mode) !== 'walking'), taxi = /計程車|taxi|uber|叫車|包車|grab/i, own = ({ 開車: /自駕|開車|駕車|租車|汽車/, 租車: /自駕|開車|駕車|租車|汽車/, 機車: /機車|摩托車|騎車/, 包車: /包車|計程車|專車/ } as Record<string, RegExp>)[k], ask = k === '大眾運輸' ? '不開車' : k; if (!on.length || (k !== '大眾運輸' && !own)) return null;
  if (!own) { const self = on.filter(r => /自駕|開車|駕車|租車|機車|摩托車/.test(r.mode) && !taxi.test(r.mode)), cab = on.filter(r => taxi.test(r.mode)).length; return { ask, good: self.length ? '' : `沒有要自己開車的${cab ? `，有 ${cab} 段坐計程車` : ''}`, lines: self.map(r => ({ n: r.n, say: `${r.to}寫的是${r.mode}`, miss: true })) }; }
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
/** 大家都這樣叫的簡稱，全名裡一定有的字。字照順序湊得上的太多了（北美館、新北市美術館），認得的才算，其他的請他看一下 */
const NICK: Record<string, string> = { 科博館: '自然科學博物館', 科工館: '科學工藝博物館', 海科館: '海洋科技博物館', 海生館: '海洋生物博物館', 史博館: '國立歷史博物館', 台史博: '台灣歷史博物館', 台史博館: '台灣歷史博物館', 台博館: '台灣博物館', 北美館: '台北美術館', 新美館: '新北美術館', 桃美館: '桃園美術館', 中美館: '台中美術館', 國美館: '台灣美術館', 南美館: '台南美術館', 高美館: '高雄美術館', 奇美館: '奇美博物館', 科教館: '科學教育館', 傳藝中心: '傳統藝術中心|傳藝園區', 傳藝: '傳統藝術中心', 南故宮: '故宮博物院南部院區|故宮南院|故宮南部院區', 故宮南院: '故宮博物院南部院區|故宮南部院區' };
/** 拿掉地名之後只剩這種的，不能當成名字：台中公園剩下「公園」，中央公園也有 */
const KIND = /^(?:動物園|植物園|水族館|美術館|博物館|科學館|圖書館|文學館|海洋館|公園|老街|夜市|觀光夜市|市場|魚市場|古城|城|塔|港|神社|孔廟|遊樂園|摩天輪|車站|火車站|機場|大學|市區|市政府)$/, PLACE = /車站|火車站|機場|大學|港|市/;
/** 「臺北市立動物園」「台南市美術館」大家都說台北動物園、台南美術館 */
const plain = (s: unknown) => { const x = flat(s), h = headOf(x); return h ? h + x.slice(h.length).replace(/^(?:[市縣都府道]立|[市縣](?!場|區|中心|集|民|政|立))/, '') : x; };
/** 簡稱的字都照順序在裡面 */
const short = (a: string, s: string): boolean => a.length > 2 && a.length < 6 && /[館園心博美]$/.test(a) && s.length > a.length && /[館園心]\d?館?$/.test(s) && same(a, s) === a.length;
/** 像，可是不敢說就是：差一兩個字的，或是字都在裡面、順序不一樣（南故宮，國立故宮博物院南部院區） */
const nearly = (a: string, s: string) => (a.length > 3 && same(a, s) / Math.max(a.length, s.length) > 0.65) || (s.length > a.length && (a.length > 2 ? [...a].every(c => s.includes(c)) : a.length > 1 && same(a, s) === a.length));
/** 點名的有沒有排進去。「清水寺或金閣寺」有一個就算 */
function must(x: Look, k: string): Term { const a = either(k), got = a.map(y => one(x, y, a.length > 1)); return { ...(got.find(m => m.good) ?? got.find(m => m.lines.some(l => !l.miss)) ?? got[0]), ask: `要有${k}` }; }
/** 名字前面多寫、少寫這趟的地名都算（東京迪士尼、迪士尼）；只有一半像的（古宇利島、古宇利大橋）請他看一下 */
function one(x: Look, k: string, tell: boolean): Term {
  const a = plain(k), nick = NICK[a]?.split('|') ?? [], head = headOf(nick[0] ?? a), town = [...spotsIn(String(x.t.destination ?? '')).map(plain), plain(x.t.destination)].filter(c => c && a.startsWith(c)).sort((p, q) => q.length - p.length)[0] ?? '', rest = town && a.length > town.length + 1 ? a.slice(town.length) : '', kind = KIND.test(rest) ? rest : '';
  /** 開頭是別的城市的，不是同一個：高雄流行音樂中心、台北流行音樂中心 */
  const else_ = (s: string) => { const h = headOf(s); return !!h && !!(head || town) && !a.includes(h) && !(town || head).includes(h); }, full = [a, ...nick], names = rest && !kind ? [...full, rest] : full;
  const has = (v: string) => { const s = plain(v); return full.some(n => s.includes(n)) || (names.length > full.length && s.includes(rest) && !else_(s)); }, rev = (v: string) => { const s = plain(v); return s.length > 2 && a.includes(s); }, at = (d: Look['days'][number]) => [...d.stops, ...d.meals].find(s => has(s.name) || rev(s.name));
  const /** 怎麼過去寫的也算：天星小輪、貓空纜車 */ by = (d: Look['days'][number]) => [...d.stops.map(s => s.ride.mode), d.stay.transport?.mode].some(v => full.some(n => plain(v).includes(n))), on = x.days.filter(d => at(d) || d.meals.some(m => has(text(m.name, ...m.dishes))) || by(d)), near = on.length ? [] : x.days.filter((d, i) => has(text(...d.stops.map(s => s.all), ...d.meals.map(m => m.note), x.t.days[i].theme, d.stay.name))), c = CORE.exec(names.at(-1)!)?.[1], core = c && headOf(c) !== c && c !== town ? c : '';
  const half = on.length ? undefined : all(x, d => [...d.stops, ...d.meals]).find(v => { const s = plain(v.name); return !else_(s) && ((core && s.includes(core)) || (kind && !PLACE.test(kind) && s.endsWith(kind)) || names.some(n => nearly(n, s) || short(n, s))); }), /** 寫的是全名，講一下是哪一個 */ say = (d: Look['days'][number]) => { const s = at(d); return s && (tell || !names.some(n => !nick.includes(n) && plain(s.name).includes(n))) ? `「${s.name}」` : ''; };
  // 整趟都沒開，不排才對
  const p = x.t.proof && Object.hasOwn(x.t.proof, k) ? x.t.proof[k] : undefined, gone = !on.length && x.t.days.every(d => shutOn(p, d.date)) ? p!.shut : undefined; if (gone) return { ask: '', good: '', lines: [{ n: 0, say: `沒有排，${gone[2] === TOUR_PAGE ? '觀光署的資料' : '網頁上'}寫「${gone[3]}」`, miss: false }], ...(gone[2] !== TOUR_PAGE && { href: gone[2] }) };
  return { ask: '', good: on.map(d => day(d.n) + say(d)).join('、'), lines: on.length ? [] : half ? [{ n: half.n, say: `有「${half.name}」，看看是不是這個`, miss: false }] : near.length ? [{ n: near[0].n, say: '有提到，沒有單獨排一站', miss: false }] : [{ n: 0, say: '還沒排進去', miss: true }] };
}
/** 「不去夜市」：名字裡有的就不行 */
const shun = (x: Look, ask: string, k: string): Term => { const no = either(k).map(flat), a = [...all(x, d => d.stops), ...all(x, d => d.meals)].filter(s => no.some(n => flat(s.name).includes(n))); return { ask, good: a.length ? '' : '都沒排', lines: a.map(s => ({ n: s.n, say: `排了「${s.name}」`, miss: true })) }; };
/** 票是從哪裡搭的。台北、新北、桃園算同一帶；飛機看日期就好，從哪個機場飛都可能 */
const AREAS = ['台北|新北|板橋|基隆|桃園|中壢|松山', '新竹|竹北', '苗栗', '台中|清泉崗', '彰化', '南投', '雲林|斗六', '嘉義', '台南', '高雄|左營|小港', '屏東', '宜蘭|羅東|礁溪', '花蓮', '台東', '澎湖|馬公', '金門', '馬祖'].map(x => new RegExp(x)), area = (s: string) => AREAS.findIndex(r => r.test(s));
function from(x: Look, k: string, own: boolean): Term | null {
  const t = [...(x.t.transport?.booked ?? []), ...(x.t.transport?.candidates ?? [])] as Obj[], ask = `從${k}出發`, both = t.some(r => /來回/.test(text(r.label, r.note))), first = x.t.startDate, last = x.t.days.at(-1)?.date; if (!t.length) return own ? null : { ask, good: '', lines: [{ n: 0, say: '還沒寫怎麼去、怎麼回', miss: true }] };
  const me = area(flat(k)), side = (r: Obj) => { const [a = '', b = ''] = String(r.label ?? '').normalize('NFKC').replace(/\d{4}[-/.年]\s*\d{1,2}[-/.月]\s*\d{1,2}\s*[日號]?|\d{1,2}\s*[-/.月]\s*\d{1,2}\s*[日號]?|\d{1,2}:\d{2}(?:\s*[-–—~～至到]\s*\d{1,2}:\d{2})?|[(（][一二三四五六日][)）]/g, ' ').trim().split(/→|➔|->|⇒|[–—~～-]|到|至|往|飛(?!機|往|到)|回(?!程|到)/).map(flat), near = (s: string) => s.includes(flat(k)) || (me >= 0 && area(s) === me); if (near(a)) return 'go'; if (near(b)) return 'back'; if (r.kind !== 'flight' && me >= 0 && area(a) >= 0 && area(b) >= 0) return ''; return r.date && r.date === last && first !== last ? 'back' : r.date === first ? 'go' : ''; }, go = both || t.some(r => side(r) === 'go'), back = both || t.some(r => side(r) === 'back');
  return { ask, good: go && back ? '去程、回程都寫了' : '', lines: go && back ? [] : [{ n: 0, say: go ? '還沒寫怎麼回來' : back ? '還沒寫怎麼去' : '還沒寫怎麼去、怎麼回', miss: true }] };
}
/** 外幣 */
export const ABROAD = '日[圓幣元]|円|美[元金]|歐元|英鎊|韓[元幣圜]|泰銖|泰幣|港[幣元]|人民幣|越南盾|新幣|usd|jpy|krw|thb|hkd|eur|cny|rmb|(?:us|hk|s|a)\\$|[¥￥€£₩฿₫]';
/** 「一個人五千」「2 萬以內」「3-5 萬」最多是多少台幣；看不出來是 null。each 是一個人的還是全部的，沒說就沒有 */
export function sumOf(s: string): { most: number; each?: boolean } | null {
  const x = s.normalize('NFKC').replace(/,/g, ''), each = /(?<!十)一個?人|每個?人|人均|[/／]\s*人/.test(x) || (/總共|一共|全部|全家|加起來|[二兩三四五六七八九\d]\s*個?人/.test(x) ? false : undefined), body = x.replace(/(?<!十)一個?人|每個?人/g, '|').replace(/[一二兩三四五六七八九十\d]+\s*個?人/g, '|').replace(/[二兩三四五六七八](?=[三四五六七八九]\s*[萬千百])/g, ''); if (new RegExp(ABROAD, 'i').test(x) || /[一每][天日晚]|\/\s*[天日晚]/.test(x)) return null; /* 「一天三千」只講一天的，不知道包不包機票、住哪，不乘 */
  // 「3-5 萬」「一萬五到兩萬」看最多的那一頭
  const most = Math.max(0, ...body.split(/[-–—~～至到]/).map(part)); return most > 0 ? { most, ...(each !== undefined && { each }) } : null;
}
/** 「1 萬 2」「1 萬 2500」「一萬兩千五以內」是多少。最後單獨一個數字是下一位 */
function part(body: string): number {
  const m = /(\d+(?:\.\d+)?)\s*(?:([萬千k])\s*(?:(\d{4})(?!\d)|(\d)\s*千\s*(\d{3}|\d)?(?!\d)|(\d{3}|\d)(?!\d))?)?/i.exec(body), low = (x = '', u: number) => (x.length === 1 ? (+x * u) / 10 : +x); if (m) { const u = m[2] === '萬' ? 10_000 : m[2] ? 1000 : 1; return +m[1] * u + +(m[3] ?? 0) + +(m[4] ?? 0) * 1000 + low(m[5], 1000) + low(m[6], u); }
  let all = 0, some = 0, last = 0, unit = 10; for (const c of /[零一二兩三四五六七八九十]*[百千萬][零一二兩三四五六七八九十百千萬]*/.exec(body.replace(/\s/g, ''))?.[0] ?? '') {
    const d = '零一二三四五六七八九'.indexOf(c === '兩' ? '二' : c), u = { 十: 10, 百: 100, 千: 1000, 萬: 10_000 }[c]; if (!u) { last = d; if (!d) unit = 10; } else { if (c === '萬') { all += (some + last) * u; some = 0; } else some += (last || 1) * u; last = 0; unit = u; }
  }
  return all + some + (last * unit) / 10;
}
/** 一串數字，兩頭共用後面的單位：「1.5–2.2 萬」是一萬五到兩萬二。寫外幣的不算 */
const AMOUNT = new RegExp(`(${ABROAD})?\\s*(?:nt\\$|ntd|twd|\\$)?\\s*(\\d+(?:\\.\\d+)?)\\s*(萬|千)?(?:\\s*元)?(?:\\s*[-–—~～至到]\\s*(?:nt\\$|\\$)?\\s*(\\d+(?:\\.\\d+)?)\\s*(萬|千)?)?\\s*(${ABROAD})?`, 'gi'), amounts = (s: string) => [...s.replace(/(\d+(?:\.\d+)?)\s*萬\s*(\d)\s*千?(?![\d.萬])/g, (_, a, b) => String(a * 10_000 + b * 1000)).matchAll(AMOUNT)].flatMap(([, a, x, u, y, v, b]) => { const by = (k?: string) => (k === '萬' ? 10_000 : k === '千' ? 1000 : 1); return a || b ? [] : [+x * by(u ?? v), ...(y ? [+y * (v ? by(v) : +y < 100 ? by(u) : 1)] : [])]; }).filter(n => n >= 100);
/** 行程自己寫的總額。最小、最大，和是不是一個人的。每人、全部都寫了就看每人的那一段 */
function total(t: Trip): { lo: number; hi: number; each: boolean; say: string } | null {
  const say = String(t.budget?.total ?? ''), raw = say.normalize('NFKC').replace(/(?<=\d),(?=\d{3})/g, ''), per = raw.split(/[,，;；、()（）。]/).find(s => /每個?人|一個?人|人均|[/／]\s*人/.test(s) && amounts(s).length), got = amounts(per ?? raw), a = got.length || /\d/.test(raw) ? got : [sumOf(raw)?.most ?? 0].filter(Boolean);
  return a.length ? { lo: Math.min(...a), hi: Math.max(...a), each: !!per || (/人/.test(raw) && !/[二兩三四五六七八九十\d]\s*個?人/.test(raw)), say: say.replace(/^約\s*/, '') } : null;
}
function budget(x: Look, b: Brief): Term | null {
  const want = sumOf(b.budget!), got = total(x.t), ask = purse(b.budget!), look = (say: string, miss = false): Term => ({ ask, good: '', lines: [{ n: 0, say, miss }] }); if (!want) return null; if (!got) { const s = String(x.t.budget?.total ?? '').trim(); return look(s ? `行程估 ${s}，不是台幣，比不出來` : '行程沒寫總共要多少'); }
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
    const food = FOOD.filter(r => r.hear.test(c)), no = /^不去(.+)/.exec(c), other = food.length ? null : /^不.{0,2}吃(.{1,14})$/.exec(c), had = terms.length; if ((is('veg', c) || is('dawn', c)) && !/不吃素/.test(c)) put('care', veg(x, c, is('dawn', c))); else if (is('moon', c)) blind.push(c); else if (food.length && /不|別|忌|怕|少|過敏|乳糖|麩質/.test(c)) put('care', avoid(x, c, food)); else if (other && !is('veg', c)) { const m = avoid(x, c, [only(other[1])]); /** 蔥蒜菜名多半不寫，沒看到不能說沒有 */ if (!/[蔥蒜薑韭]/.test(c)) put('care', m); else if (m.lines.some(l => l.n)) put('care', { ...m, good: '' }); } else if (no) put('care', shun(x, c, no[1]));
    if (is('wheel', c)) put('care', wheel(x, c)); if (is('ride', c)) put('care', carsick(x, c)); if (is('boat', c)) put('care', seasick(x, c)); if (is('high', c)) put('care', spot(x, c, HIGH, '在高的地方，先想一下要不要去', '沒有要上高處的')); if (is('baby', c)) { const s = spot(x, c, HARD, '懷孕能不能去，先問過', ''); if (s.lines.length) put('care', s); }
    if (terms.length === had && !is('walk', c) && !blind.includes(c)) blind.push(c);
  }
  for (const k of b.like ?? []) if (!put('like', like(x, k))) blind.push(k); if (b.ride && !put('ride', ride(x, b.ride)) && rides(x).length) blind.push(b.ride); if (b.from) put('from', from(x, b.from, /開車|機車|包車/.test(b.ride ?? '')));
  if (b.budget && !put('budget', budget(x, b)) && b.budget !== '一般') blind.push(purse(b.budget));
  // 同一個條件看了兩種的（行動不便：走多遠、輪椅進不進得去）放在一起。他看過說這樣就好的，不再提
  const fine = new Set(b.fine), by = new Map<string, Term>(); for (const m of terms) { const had = by.get(m.ask); by.set(m.ask, { ...m, lines: [...(had?.lines ?? []), ...m.lines.filter(l => !had?.lines.some(h => told(h) === told(l)))], good: uniq([had?.good, m.good].filter(Boolean)).join('，') }); }
  const shown = [...by.values()].map(m => { const lines = m.lines.filter(l => !fine.has(okay(m, l))); return { ...m, lines, good: lines.some(l => l.miss) ? '' : m.lines.some(l => l.miss) ? '你說這樣就好' : m.good }; });
  // 什麼都數不到的，不能打勾，跟看不出來的放在一起
  return { terms: shown.filter(m => m.good || m.lines.length), blind: [...blind, ...shown.filter(m => !m.good && !m.lines.length).map(m => m.ask)] };
}
/** 他看過、說這樣就好的那一句，記在 `brief.fine`。前面有是哪個條件：「林百貨還沒排進去」說好了，奇美博物館沒排還是要提 */
export const okay = (m: Pick<Term, 'ask'>, l: Line) => `${m.ask}：${l.say}`.slice(0, 200);
/** 講一句看到的，前面加上第幾天 */
const told = (l: Line) => `${day(l.n)}${l.say}`;
/** 一句一句講。同一件事好幾天都有，合成一句：「第 1、3 天排了 4 站」 */
export function spoken(lines: Line[]): string[] { const by = new Map<string, number[]>(); for (const { n, say } of lines) by.set(say, [...(by.get(say) ?? []), n]); return [...by].map(([say, a]) => `${a.some(Boolean) ? `第 ${uniq(a.filter(Boolean)).join('、')} 天` : ''}${say}`); }
/** 沒做到的，一個條件一句。給模型看，也給他請 AI 改的時候用。only 有給就只留那幾句 */
export const unmet = (t: Trip | null, only: (l: Line, of: Of) => boolean = () => true): string[] => met(t).terms.flatMap(m => { const a = m.lines.filter(l => l.miss && only(l, m.of!)); return a.length ? [`${m.ask}：${spoken(a).join('；')}`] : []; });

/** 面板上的按鈕替他說的話：開頭一行，下面一行一個，抄檢查的結果、行程上的字。開頭只用這幾句，才認得出哪幾行不是他自己講的 */
export const HEAD = { clash: '幫我把這些衝突修好', lack: '幫我把這些補好', doubt: '幫我把查不到的換成查得到的，其他看看要不要調整', shut: '幫我把可能沒開的換成別的，其他看看要不要調整', look: '幫我看看這些要不要調整', wish: '這幾項沒照我說的條件做，幫我改好', late: '日子改過了，這幾句還照原本的寫，幫我改好' };
export const order = (h: keyof typeof HEAD, a: string[]) => (a.length ? `${HEAD[h]}：\n${a.map(s => '- ' + s).join('\n')}` : '');
/** 換過說法的，以前送出去的也要認得 */
const WAS = ['出發日改過了，這幾句還照原本的日子寫，幫我改好'];
const COPIED = new RegExp(`((?:${[...Object.values(HEAD), ...WAS].join('|')})：)(?:\\n- .*)+`, 'g');
/** 他自己講的。抄過去的那幾行拿掉：「三月比台北少雨」不是他要改去台北，「高鐵票」也不是他說訂好了 */
export const his = (s: string) => s.replace(COPIED, '$1');

const SWITCH = /[改換](?:成|為|去|到|排|玩|走|個|做)*/, ONE_DAY = /第\s*[\d一二兩三四五六七八九十]+\s*[天站晚]|最後一[天晚]|[那隔當]天|[早午晚]餐/, NOT_GO = /(?:不|別|沒)(?:想|要|用|打算)?再?[去排玩]|取消|放棄|跳過|不要了/, OTHER = /(?:別的?|其他|另外?一?個?|一?個)(?:地方|城市|縣市|國家|地點)/;
/** 他要換去別的地方，哪些條件還算數。為那裡點名的、說不去的、看過說這樣就好的，到了別的地方都不算，這次又講到的才留；人、步調、吃的照舊。
 *  還是同一個地方（「整個重排」）就原封不動。said 是他說過的話，一則一個，最後一則是現在這句；只往回看三則 */
export function afresh(t: Trip | null, said: string[]): Brief | undefined {
  const b = t?.brief; if (!t || !b || !(b.must || b.care || b.fine)) return b; const old = flat([t.destination, t.title, ...t.days.flatMap(d => [d.theme, ...(d.slots ?? []).map(s => s.name)])].join(' ')), was = spotsIn(old);
  for (let i = said.length - 1; i >= 0 && i > said.length - 4; i--) {
    const all = said[i].split(/[,，。;；!！?？\n]/).filter(c => !ONE_DAY.test(c)), go = all.flatMap(c => { const [, ...to] = c.split(SWITCH); return to.length ? [...spotsIn(to.join(' ')), ...(OTHER.test(to.join(' ')) || OTHER.test(c) ? ['?'] : [])] : NOT_GO.test(c) ? [] : spotsIn(c); }); if (!go.length) continue;
    if (!go.includes('?') && go.some(p => old.includes(flat(p)) || was.some(q => holds(p, q)))) return b; const now = flat(said.slice(i).join(' ')), named = (k: string) => either(k).some(x => now.includes(flat(x)));
    const { must, care, fine, ...rest } = b, m = must?.filter(named), c = care?.filter(x => { const k = flat(/^不去(.+)$/.exec(x)?.[1]); return !k || KIND.test(k) || !CORE.test(k) || named(k); }); return { ...rest, ...(m?.length && { must: m }), ...(c?.length && { care: c }) };
  }
  return b;
}

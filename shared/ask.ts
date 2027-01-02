// 先問再排。從他說過的話聽出已經講了什麼，沒講的才問；還沒挑日子的，先幫他抓一天。
// 不經過模型：送出去馬上就有題目，模型再小、再慢都一樣。聽漏了也不會少資料，原話照樣給模型看。
import { either, facts, trimBrief, WHO, type Brief } from './brief.ts';
import { engine } from './engine.ts';
import { MOON } from './feasts.ts';
import { ABROAD } from './met.ts';
import { aboutMoney } from './money-talk.ts';
import { CITY, known, SPOT, spotsIn } from './spots.ts';
import type { Op } from './trip.ts';
import { COUNT, count, titled } from './words.ts';

export { known, spotsIn };
/** 還沒排的時候多了去哪、哪天走。start 是挑好的那天；when 是只說了大概（3 月、過年）。where 是空字串代表講了，但認不出地名 */
export interface Heard extends Brief { where?: string; start?: string; when?: string }

const two = (n: number) => String(n).padStart(2, '0'), uniq = (a: string[]) => [...new Set(a)];
/** 0 是週一，6 是週日 */
const dow = (iso: string) => (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7;
/** 3/12（五） */
export const short = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8)}（${'一二三四五六日'[dow(iso)]}）`;
/** 離今天半年以上的加上年份，不然同一個日子會有兩個 */
export const dated = (iso: string, today: string) => (Math.abs(Date.parse(iso) - Date.parse(today)) > 183 * 864e5 ? iso.slice(0, 4) + '/' : '') + short(iso);

// —— 日期 ——
const FEASTS: [string, RegExp, (y: number) => string | undefined][] = [
  ['過年', /過年|農曆年|春節|新年假期/, y => MOON[y]?.[0]], ['端午', /端午/, y => MOON[y]?.[1]], ['中秋', /中秋/, y => MOON[y]?.[2]], ['跨年', /跨年/, () => '12-31'], ['元旦', /元旦/, () => '01-01'], ['228 連假', /228|二二八/, () => '02-28'], ['清明', /清明|兒童節|春假/, () => '04-04'], ['國慶連假', /國慶|雙十/, () => '10-10'], ['聖誕節', /聖誕|耶誕/, () => '12-25'], ['情人節', /情人節/, () => '02-14'],
  ['勞動節', /勞動節|五一(?=連假|假期|去|出)/, () => '05-01'], ['母親節', /母親節/, y => `05-${two(14 - ((dow(`${y}-05-01`) + 7) % 7))}`], ['父親節', /父親節|爸爸節/, () => '08-08'], ['教師節', /教師節/, () => '09-28'], ['光復節', /光復節/, () => '10-25'],
];
/** 今天以後第一次遇到的那天 */
const coming = (at: (y: number) => string | undefined, today: string) => { for (const y of [+today.slice(0, 4), +today.slice(0, 4) + 1]) { const d = at(y), iso = d && `${y}-${d}`; if (iso && iso > today) return iso; } return ''; };
/** 長假裡的那一天，往前挪到連假的第一天 */
const lead = (iso: string) => engine.addDays(iso, [-2, -3, 0, 0, 0, 0, -1][dow(iso)]);

/** 還沒挑日子的先抓一天。五天以內讓最後一天落在星期日，再長就星期六出發。什麼都沒說就抓一個月後，避開過年 */
export function propose(h: Heard, day0: string): string {
  // 「明年 3 月」：從那年開始找
  const [, year, when = ''] = /^(?:(\d{4}) 年 )?(.*)$/.exec(h.when ?? '')!, today = year && `${+year - 1}-12-31` > day0 ? `${+year - 1}-12-31` : day0;
  const end = /週末$/.test(when), n = h.days ?? (end ? 2 : 3), want = n < 3 || n > 5 || (end && n > 3) ? 5 : 7 - n, from = (iso: string) => engine.addDays(iso, (want - dow(iso) + 7) % 7), soon = engine.addDays(today, 3), tomorrow = engine.addDays(today, 1);
  /** 那天以後、那天以前回得來的，第一個合適的日子 */
  const after = (iso: string) => from(iso > today ? iso : tomorrow), before = (iso: string) => [from(engine.addDays(iso, -n - 6)), engine.addDays(iso, -n)].find(d => d > today) ?? tomorrow;
  const near = /^(\d+)\/(\d+) (之後|以前|或)/.exec(when), that = near && coming(() => `${two(+near[1])}-${two(+near[2])}`, today); if (that) return near[3] === '之後' ? after(engine.addDays(that, 1)) : near[3] === '以前' ? before(that) : that;
  const fest = /^(.+?)([前後])?$/.exec(when), feast = FEASTS.find(f => f[0] === fest?.[1]);
  if (feast) {
    const d = coming(feast[2], fest![2] === '後' ? engine.addDays(today, -10) : today), new1 = feast[0] === '過年';
    if (d) return fest![2] === '後' ? after(engine.addDays(d, new1 ? 6 : 1)) : fest![2] === '前' ? before(d) : /^(過年|跨年|聖誕節)$/.test(feast[0]) || lead(d) <= today ? d : lead(d);
  }
  const wk = { 這週: 0, 下週: 7, 下下週: 14 }[when.replace(/末$/, '')]; if (wk !== undefined) { const d = from(engine.addDays(today, wk - dow(today))); return d > today ? d : tomorrow; }
  const m = /^(\d{1,2})(?:、\d+)? 月(初|中|底)?$/.exec(when);
  if (m) { const day = { 初: 1, 中: 11, 底: 21 }[m[2]] ?? 8, now = `${today.slice(0, 4)}-${two(+m[1])}`, base = now === today.slice(0, 7) && `${now}-${two(day)}` < soon && soon.slice(0, 7) === now ? soon : coming(() => `${two(+m[1])}-${two(day)}`, today); if (base) return from(base); }
  const d = from(engine.addDays(today, 28)), eve = MOON[+d.slice(0, 4)]?.[0], new1 = eve ? `${d.slice(0, 4)}-${eve}` : '', off = new1 ? engine.daysBetween(d, new1) : 99;
  return off < n + 2 && off > -6 ? from(engine.addDays(new1, 6)) : d;
}

/** 「哪天出發」可以直接點的：說了幾月就給那個月的幾個日子，短的旅程給下個週末 */
export function quick(h: Heard, today: string): { label: string; start?: string; when?: string }[] {
  const at = (iso: string) => ({ label: short(iso), start: iso }), m = /^(?:\d{4} 年 )?(\d+)(?:、(\d+))? 月/.exec(h.when ?? ''), first = propose(h, today);
  if (m) return [-7, 0, 7, 14].map(d => engine.addDays(first, d)).filter(d => [+m[1], +m[2]].includes(+d.slice(5, 7)) && d > today).slice(0, 3).map(at);
  if (h.when?.includes('或')) return [...h.when.matchAll(/(\d+)\/(\d+)/g)].map(x => coming(() => `${two(+x[1])}-${two(+x[2])}`, today)).filter(Boolean).map(at);
  if (/後$/.test(h.when ?? '')) return [0, 7, 14].map(d => at(engine.addDays(first, d)));
  if (h.when && !/週末$/.test(h.when)) return [at(first)];
  return (h.days ?? 2) > 3 ? [] : [{ label: '下週末', when: '下週末' }];
}

// —— 聽 ——
const N = COUNT, num = count, WK = '(?:週|周|禮拜|星期)';
const re = (s: string, f = 'u') => new RegExp(s, f);
const MON = '(1[0-2]|0?[1-9]|十[一二]?|[一二三四五六七八九])', DAY = '(3[01]|[12]\\d|0?[1-9]|[二三]?十[一二三四五六七八九]?|[一二三四五六七八九])';
const NOON = '(?:早上|上午|中午|下午|傍晚|晚上|下班後?|請假)?', /** 「週三到五」「週六日」後面那一截 */ SPAN = `(?:\\s*${NOON}\\s*(?:-|–|—|~|到|至)\\s*[這本下]?個?${WK}?([一二三四五六日天])(?![天個點月])|(?<=六)\\s*[、跟和]?\\s*${WK}?([日天])(?![本氣空後]))`;
const SOON = re(`(?:大後天|後天|明天|明[早晚])(?!再)|今(?:天|晚)(?=\\s*${NOON}\\s*[就要]?\\s*(?:出發|去|走|飛))`);
/** 數字後面接這些，講的是幾個人、幾天，不是幾號：「3/12 跟 3 個朋友」「3 月 5 天 4 夜」「4 月 2 大 1 小」。「3 月 12 晚上走」「3/12 或 13 名古屋」還是日子 */
const COUNTED = '\\s*(?:天(?![氣母])|晚(?![上點餐班出去走飛])|夜(?![市景宿車間衝遊])|泊|月|個(?!人[旅自行])|人(?![很太超多少數潮山])|位(?![於置子])|名(?![古勝產])|歲|隻|對(?=[夫情父老])|大(?=人|\\s*(?:[\\d一二兩三四五六七八九]|[,、。]|$))|小(?=[孩朋]|\\s*(?:[,、。]|$))|點(?!心)|間|萬(?![華里座])|千(?!葉))|(?<=[二三])十|(?<=十)[一二三四五六七八九]';
/** 「3/12 或 3/19」「3/12、13」 */
const OR = re(`^\\s*(?:或者?是?|or|還是|跟|和|、)\\s*(?:${MON}\\s*[月/]\\s*)?${DAY}\\s*(?:日(?!本)|號|(?![\\d:/]|\\.\\d|${COUNTED}))`);
const NTH = re(`(下個?|這個?|本)?月?\\s*(?<![\\d一二三四五六七八九十月/期週周拜])${DAY}\\s*(?:號(?!公路|線|道)|日(?=\\s*(?:${NOON}\\s*[就要想會]*\\s*(?:去|出發|出門|走|飛|啟程)|(?:-|~|到|至)\\s*\\d))|(?=\\s*(?:-|~|到|至)\\s*${DAY}\\s*號))`), IN = re(`${N}\\s*天[後后]`);
const WEEK = re(`(下下|下|這|本)個?${WK}([一二三四五六日天末])${SPAN}?`), DOW = re(`(?<![每第])()${WK}([一二三四五六日天])(?:${SPAN}(?=\\s*(?:去|出發|玩|想去|要去|到))|(?<=[四五六])${SPAN}(?=\\s*(?:$|[,、。]))|(?=\\s*${NOON}\\s*(?:就|要|想)?\\s*(?:出發|去|走|飛|到(?!${WK}|[一二三四五六日天]))))`);
const LONG = re(`${N}\\s*(?:天(?![氣后後前內])|日(?:遊|游)?(?![本幣圓元出])|d(?:ays?)?\\b(?:\\s*\\d+\\s*n(?:ights?)?\\b)?|d\\d+n\\b)`, 'giu');
const BACK = `\\s*${NOON}\\s*(?:再|才|就|要|會)?\\s*(?:回來|回程|回家|回國|回[台臺北中南高]|返|飛回|搭機回|回(?=\\s*(?:$|[,。、])))`;
const FULL = re(`(20\\d\\d)\\s*[年/.-]\\s*(\\d{1,2})\\s*[月/.-]\\s*(\\d{1,2})(?:\\s*(?:日(?!本)|號)|(?!\\d|${COUNTED}))`), MD = re(`(?<![\\d/.])${MON}\\s*[月/]\\s*${DAY}\\s*(?:日(?!本)|號|(?!\\d|月|天(?![氣母])|個(?!人[旅自行])|(?<=月\\s*[\\d一二三四五六七八九十]+\\s*)(?:${COUNTED})))`);
const TILL = re(`^\\s*(?:\\(?${WK}?[一二三四五六日]\\))?\\s*(?:-|–|—|~|到|至)\\s*(?:(?:20\\d\\d\\s*[年/.-]\\s*)?${MON}\\s*[月/.-]\\s*)?${DAY}\\s*(?:日(?!本)|號|(?![\\d:/]|${COUNTED}))`);
/** 3.12、0312，後面接著要去才算日子 */
const DOT = re(`(?<![\\d.])(?:(0?[1-9]|1[0-2])\\.(0?[1-9]|[12]\\d|3[01])|(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01]))(?![\\d.])(?=\\s*(?:去|出發|到|~|-|\\())(?!\\s*(?:到|至|~|-)\\s*\\d[\\d.]*\\s*(?:萬|千|k|元|塊|個?小時|公[里尺]|km))`, 'gu');
/** 除夕、大年初三、初二到初五 */
const EVE = re('(?:大年)?(除夕|初[一二三四五六])(?:\\s*(?:到|至|-|~)\\s*(?:大年)?初([一二三四五六]))?');
const HOME = re(`(?:(?:20\\d\\d\\s*[年/]\\s*)?${MON}\\s*[月/]\\s*${DAY}\\s*(?:日|號)?|${DAY}\\s*號|(下)?個?${WK}([一二三四五六日天]))${BACK}`);
/** 講到日子的那一句是什麼意思。「3/12 不行」「除了 3/12」「3/20 要考試」不是要那天走；「3/12 之後」「3/20 考完」是那天以後，「下班後出發」不是 */
const CUT = /[,。;!?、]/, GO = /去|出發|出門|啟程|玩|飛|旅/, EVENT = /期[中末]考|考試?(?!慮)|生日|婚禮|喜酒|結婚(?!紀念)|[上加值]班|上課|開會|面試|看?醫生?|[看回]診|開刀|手術|報到|截止|開學|比賽|畢典|畢業典禮|搬家|回娘家|交(?:報告|作業|件)/;
const NOT = /(?:除了|避開|跳過|扣掉|不要|不是|不想|不能|別)\s*[在選挑約]?\s*$/, NOPE = /^\s*(?:(?:[那當這][天週]|連假|假期)\s*)?(?:我們?|他|她)?\s*[就都也是]?\s*(?:不行|不能|不可|不方便|不要|不太|沒空|沒辦法|沒有空|有事|有約|有課|以外|除外|[太很好](?:熱|冷|貴|擠|多人|趕)|人太多)/;
const LATER = /^\s*(?:連假|假期|[那當]天)?\s*(?:[之以過]?後(?![天面來])|[^,]{0,4}?(?:[考忙開辦交比做]完(?:試|會|事|報告|作業)?|結束)|才(?=有空|放假|可以|能))/, EARLIER = /^\s*(?:連假|假期)?\s*(?:[之以]?前(?![往面進])|(?:早上|上午|中午|下午|傍晚|晚上)?[再才就要會得]{0,2}回(?=[來家國程台臺到]))/;
/** 前面有這些字的「一天」是整趟裡的一天 */
const INSIDE = /(?:其中|中間|中途|途中|裡面|剩下?的?|留|抽|挪|空|安?排|有|另外?|最多|至少|大概|大約)\s*[出個的]?\s*$/;
/** 地點也交給我們挑：「地點你推薦」「去哪都可以」 */
const ANY = /(?:地[點方]|目的地|去?哪[裡兒邊]?)\s*(?:都|就|讓|由|請|給)?\s*(?:你|妳|隨便|隨意|可以|行|不限|不拘|沒差|OK)|你?推薦(?:地[點方]|目的地)/i;
/** 開頭的招呼 */
const HI = /^\s*(?:(?:你好|您好|哈[囉嘍]|嗨|安安|早安|午安|晚安|在嗎|請問|hi|hello|hey)(?![a-z])[\s,!.~。啊呀喔?]*)+/i;
/** 不是地名、也不影響排法的字。拿掉之後什麼都沒剩，就是還沒說要去哪 */
const FILL = /我們?|[你您嗎]|今天|時間|日期|日子|所以|因為|好不好|好嗎|可不可以|能(?!登)|謝謝|感謝|感恩|[考忙]完試?|[之以][前後]|有空|才|咱們|自己|他們|她們|[他她]|大家|想要?|打算|準備|計[畫劃]|可以|能不能|麻煩|拜託|請|幫忙?|[排找]個?|規[劃畫]|安排|設計|一[個下趟起次]|[個趟]|行程表?|旅行|旅遊|旅程|自由行|地點|目的地|出[去門國遊]|走[走春]|散[散步心]|玩|[去到的了吧喔啊呢和跟帶要有在是與陪從放搭坐]|大概|大約|左右|第一次|地方|好好|休假|放假|假期|連假|週末|周末|早上|上午|中午|下午|傍晚|晚上|凌晨|火車|高鐵|[台臺]鐵|飛機|客運|班機|隨便|順便|順道|然後|接著|還有|時候|自助|畢業|飯店|民宿|旅館|出差|開會|[上下]班後?|請假|[這那]種|但是?|可是|不過|哪裡?|推薦|差不多|應該|目前|還?沒有?(?:什麼)?(?:想法|頭緒|決定|想好|定)|不知道|不曉得|先|再|會|(?<![京成首故])都|也|就|很|多|點|些|看|吃|買|住|那|好|一/g;
const THEME = /美食|小吃|自然|風景|爬山|登山|健行|看海|海邊|玩水|浮潛|潛水|衝浪|跳島|溫泉|泡湯|賞[櫻楓花雪]|櫻花|楓葉|看雪|滑雪|逛街|購物|看展|夜景|咖啡廳?|老街|古蹟|露營|拍照|美照|烤肉|吃吃喝喝|極光|日出|日落|夕陽|星[空星]|騎?(?:腳踏車|單車|自行車)|螢火蟲|演唱會|球賽/g;
const LIKES: [string, RegExp][] = [
  ['小吃美食', /美食|小吃|夜市|吃貨|吃吃喝喝|好吃的|甜點|想吃/], ['自然風景', /自然|風景|爬山|登山|健行|步道|瀑布|森林|國家公園|賞[櫻楓花雪]|櫻花|楓葉|看雪|滑雪/], ['老街古蹟', /老街|古蹟|歷史|寺廟|神社|城堡/], ['逛街', /逛街|購物|血[拚拼]|outlet|藥妝/i], ['咖啡廳', /咖啡/],
  ['看展', /看展|博物館|美術館|展覽/], ['夜景', /夜景/], ['海邊', /海邊|看海|沙灘|浮潛|潛水|衝浪|玩水|跳島/], ['泡湯', /溫泉|泡湯/], ['樂園', /樂園|迪士尼|環球影城|動物園|水族館/],
];
// 要注意的。「不吃牛跟豬」「對花生、蝦子過敏」一口氣講好幾樣的，整串認下來，再一樣一樣拆開（spell）
const EAT = '(?:[牛豬羊]{1,3}|雞|鴨|鵝|魚|蝦蟹|蝦子?|螃?蟹|海鮮|生食|生魚片|生的|辣的?|香菜|內臟|起司|芋頭|皮蛋|雞?蛋(?![糕餅塔捲])|花生|堅果|芝麻|芒果|蔥蒜?|蒜|韭菜|洋蔥)肉?', ALLERGEN = '(?:海鮮|蝦蟹|蝦子?|螃?蟹|甲殼類?|貝類|魚類?|堅果類?|杏仁|核桃|腰果|花生|牛奶|鮮奶|奶類|乳製品|乳糖|麩質|小麥|麵粉|雞?蛋|黃豆|大豆|芝麻|蕎麥|芒果|奇異果|鳳梨|香菇|花粉|酒精)', PLUS = '\\s*(?:、|和|跟|及|與|還有|或|加)\\s*(?:對)?', VERB = '不太?[敢能會想要]?(?:再)?吃';
/** 初一、十五吃素：講的是哪幾天吃素，不是哪天出發 */
const MOONED = '(?:農曆\\s*)?初一\\s*(?:、|跟|和|及|與|還有)?\\s*十五\\s*(?:都|要|會|有|也|得|才)*\\s*吃素';
const CARE = re(`${MOONED}|早[餐上]\\s*(?:都|要|會|有|也|只|得)*\\s*吃素(?!人)|吃(?:全|蛋奶|鍋邊|五辛|早|方便)?素(?!人)|(?:蛋奶|鍋邊|五辛)素|(?:全|純|早)素(?![食材質顏人])|素食|${VERB}${EAT}(?:${PLUS}(?:${VERB})?${EAT})*|${EAT}(?:都|也)?不太?[敢能會]?吃(?![到完飽虧])|對?${ALLERGEN}(?:${PLUS}${ALLERGEN})*(?:也|都|會|很|有點|嚴重|非常)*過敏|過敏(?:原|的)?(?:是|有|:)+\\s*${ALLERGEN}(?:${PLUS}${ALLERGEN})*|(?:乳糖|麩質)不耐症?|蠶豆症|輪椅|推車|嬰兒車|娃娃車|暈[車船機]|懼高|怕高|(?:膝蓋|腳|腰)(?:不好|不方便|不舒服|受傷|開過?刀|會?痛|無力)|行動不便|走路不方便|不(?:太)?能(?:走太(?:多路?|久|遠)|久走|爬樓梯)|走不(?:遠|久|動)|爬不動|懷孕|孕婦`, 'gu');
/** 同一件事只用一種寫法，檢查的時候才認得 */
const CALL: [RegExp, string][] = [[/^.*初一.*素$/, '初一十五吃素'], [/^早.*素$/, '吃早素'], [/^不.?吃生的$/, '不吃生食'], [/^娃娃車$/, '嬰兒車'], [/^不[想要]?(?:再)?吃/, '不吃'], [/(?<=吃[牛豬羊雞鴨鵝魚])肉$/, ''], [/(?<=吃辣)的$/, ''], [/^蝦子(?=過敏)/, '蝦'], [/(?<=吃蝦)子$/, ''], [/^雞蛋(?=過敏)/, '蛋'], [/不耐症$/, '不耐']], call = (x: string) => CALL.reduce((a, [r, b]) => a.replace(r, b), x);
const spell = (m: string): string[] => {
  if (/過敏/.test(m)) return m.replace(/^過敏(?:原|的)?(?:是|有|:)+\s*|^對|(?:也|都|會|很|有點|嚴重|非常)*過敏$/g, '').split(re(PLUS)).filter(Boolean).map(x => call(x + '過敏'));
  const verb = re(`^${VERB}`).exec(m)?.[0] ?? (/吃$/.test(m) ? '不吃' : ''); if (!verb) return [call(m)];
  return m.replace(re(VERB, 'gu'), '').replace(/(?:都|也)?不太?[敢能會]?吃$/, '').split(re(PLUS)).flatMap(x => (/^[牛豬羊]{2,3}肉?$/.test(x) ? [...x.replace('肉', '')] : [x])).filter(Boolean).map(x => call(verb + x));
};
/** 前面說了沒有：「我們都不」吃素、「沒有人會」暈船、「小孩不用」推車。後面說不用了的也是 */
const NAY = /(?:不(?:會|用|能|需要?|必|是|再|太會)?|沒有?(?:人|誰)?|沒人|免)\s*(?:再|會|在|要|有|是|得)?\s*(?:帶|推|坐|用)?\s*$/, NAH = /^\s*(?:[就也都先]\s*)?(?:不用|不需要?|不必|不帶|不推|免)(?:帶|推|了|吧)*\s*$|^\s*(?:已經|都)?好了\s*$/;
/** 「不一定要素食」「不用特別找素食餐廳」「有一餐想吃素」「素食也可以」「葷素食都行」「素食餐廳太多了」：有也好、沒有也好，不是他的條件；可也不是說他不吃素，前面記的照舊 */
const SPARE = /不一定\s*(?:要|得|會)?\s*吃?\s*$|(?:不(?:想|要|用|必|需要?)|沒有?要|別)\s*(?:再|都|全部?|特別|特地|刻意|硬要?|一直|每[餐天]都?)*\s*(?:找|挑|選|安?排|訂|去)\s*$|(?:[一幾那這某]|有的)\s*[餐頓]\s*(?:想要?|要|可以|會|也|都)*\s*$/, EITHER = /^\s*也\s*(?:可以|行|OK|好|沒關係)|^\s*(?:跟|和|、|或)?\s*葷(?:食|的)?\s*[都也]|^\s*不是(?:必要|必須|必需|一定)|^(?:的|餐廳|店)*\s*太多/i, MEATY = /葷(?:食|的)?\s*(?:跟|和|、|或)?\s*$/;
/** 他說的吃、走、坐車那些。yes 是要注意，no 是說了沒有 */
function needs(s: string): { yes: string[]; no: string[] } {
  const yes: string[] = [], no: string[] = []; for (const m of s.matchAll(CARE)) {
    const pre = s.slice(0, m.index).split(CUT).at(-1)!, post = s.slice(m.index + m[0].length).split(CUT)[0]; if (/(?:會不會|有沒有|是不是|要不要)\s*(?:人|誰)?(?:會|在|要)?\s*$/.test(pre)) continue; if (/^(?:素食|吃素)$/.test(m[0]) && (SPARE.test(pre) || EITHER.test(post) || (MEATY.test(pre) && /^\s*[都也]/.test(post)))) continue;
    (NAY.test(pre) || NAH.test(post) || (/素|推車|輪椅|嬰兒車|娃娃車/.test(m[0]) && /不[想要]\s*(?:再)?(?:帶|推|坐|用)?\s*$/.test(pre)) ? no : yes).push(...spell(m[0]));
  } return { yes: uniq(yes), no: uniq(no) };
}
/** 後來說沒有、說可以吃了，前面記的就拿掉：「其實我們不吃素」「現在可以吃牛了」 */
const SAME = [/素/, /暈車/, /暈船/, /暈機/, /推車|嬰兒車/, /輪椅/, /[懼怕]高/, /懷孕|孕婦/, /膝蓋|腳|腰|行動|走|爬/], ABLE = re(`(?<!不)(?:可以|能|敢|會|開始|又|有在)\\s*吃\\s*(${EAT})`, 'gu'), WELL = /(?:膝蓋|腳|腰)(?:已經|都)?好(?:多)?了/, CLEAR = re(`(${ALLERGEN})\\s*(?:已經|也|都)?\\s*(?:不會?|沒有?)(?:再)?過敏`, 'gu');
function heal(care: string[], c: string): string[] {
  const no = [...needs(c).no, ...[...c.matchAll(CLEAR)].map(m => call(m[1] + '過敏'))], able = [...c.matchAll(ABLE)].map(m => m[1].replace(/[肉子的]$/, '')), bare_ = (x: string) => x.replace(/^不.{0,2}吃|過敏$|不耐$/g, '');
  return care.filter(y => !no.some(n => n === y || bare_(n) === bare_(y) || SAME.some(r => r.test(n) && r.test(y))) && !able.some(f => /^不/.test(y) && y.includes(f)) && !(WELL.test(c) && SAME.at(-1)!.test(y)));
}
const KIN: [string, RegExp][] = [
  ['另一半', /另一半|老公|老婆(?!餅)|太太|先生|[男女]朋?友|未婚[夫妻]|夫妻|情侶|[兩倆]口子?|蜜月|結婚紀念|[週周]年紀念/g], ['小孩', /小孩|孩子|小朋友|兒子|女兒|寶寶|幼兒|嬰兒|親子|(?<![\d一二兩三四五六七八九十])(?:\d|1[0-2]|十[一二]?|[一二兩三四五六七八九])歲/g], ['長輩', /爸爸?媽媽?|父母親?|爸爸|媽媽|(?<=[帶跟和陪]我?)[爸媽]|我[爸媽](?![爸媽]|推薦|介紹|說|家|覺得|叫|問)|老[爸媽](?!推薦|說)|長輩|阿[公嬤]|爺爺|奶奶|外[公婆]|公婆|公公|婆婆(?!媽媽)|岳父母?|岳母|丈人|丈母娘|老人家|長者|(?<!\d)(?:[6-9]\d|1[01]\d)多?歲|[六七八九]十[一二三四五六七八九幾多]?歲/g],
  ['朋友', /(?<![小女男])朋友們?(?!結婚|推薦|介紹|說|家|的)|好友|同學|閨[蜜密]|[姊姐]妹|兄弟|死黨|室友/g], ['同事', /同事|(?<!百貨|航空|租車|客運|貿易)公司|員工旅遊|員旅|部門/g], ['家人', /家人|全家(?!便利|超商)|家族|家庭|(?<=[我咱]們)一家(?!店)|一家(?=[子老大])|親戚|哥哥|[姊姐]{2}|弟弟|妹妹/g],
];

/** 誰不去：「不帶小孩」「爸媽不來了」。「小孩不用推車」「小孩不去博物館」不是。whole 是第一次說：「不帶小孩去台南」講的是整趟 */
const stay = (c: string, whole = false) => { const s = c.replace(/\s+/g, ' '); /* 拿掉「（六）」「素的」留下的空白可能很長，一格一格試會卡住 */ return KIN.filter(([, r]) => re(`(?:(?<![要會想能])不(?:用|會|要|想)?|沒有?要?)\\s*(?:再)?(?:帶|跟|和|找|約|陪)?\\s*(?:我們?)?\\s*(?:${r.source})${whole ? '' : '們?\\s*(?:一起|同行|出門|去|來|玩|了|吧|啦)*\\s*(?=$|[,。;!?、的])'}|(?:${r.source})\\s*(?:們|他們?|她們?)?\\s*(?:都|也|就|先|這次|可能|臨時|突然|後來|說|決定)*\\s*(?:不|沒(?:有|辦法|空)?要?)(?:能|會|想|要|用)?\\s*(?:(?:跟|和)?(?:我們?)?\\s*(?:一起)?\\s*(?:去|來|參加|出門|同行)|跟|一起)(?:玩|了|吧|啦|喔)*\\s*(?=$|[,。;!?、])`).test(s)).map(x => x[0]); };

/** 前面的先看：「不要太趕也不要太鬆」是剛好，「不要太緊湊」是輕鬆，剩下的才是緊湊 */
const PACES: [string, RegExp][] = [
  ['剛好', /不(?:要|想)?太(?:趕|緊湊?|滿).{0,6}不(?:要|想)?太(?:輕?鬆|慢|無聊)|步調(?:剛好|適中|普通|一般|正常|中等)|不快不慢/],
  ['緊湊', /(?<!不(?:要|想|用|能|必|會)?)太(?:輕?鬆|悠?閒|空)|不(?:要|想)太(?:輕?鬆|悠?閒)/],
  ['輕鬆', /不(?:要|想|用|能|必|會)?排?得?太?(?:趕|緊湊?|滿|累|操)|太(?:趕|緊湊?|滿|累|操)|別排?得?太?(?:趕|緊湊?|滿|累)|步調[要想]?放?慢(?:一?點)?|慢(?:慢來?|一點|活|遊|步調)|輕鬆(?:一?點)?|悠[閒哉]|放[鬆空]|鬆一點|睡到自然醒|耍廢|度假|佛系/],
  ['緊湊', /緊湊(?:一?點)?|緊一點|充實|排好?排?滿|[塞排]?滿一點|塞滿|特種兵|多跑幾[個站]|跑好跑滿|越多越好/],
];

/** 「一天兩三站就好」「每天最多 4 個景點」講的是步調，不是一天的旅程。兩個數字就是幾到幾。「每天 10 點多才出門」講的是幾點，所以點的前面一定要有「個」 */
const A = '(\\d{1,2}|[一二兩三四五六七八九十])', PER = re(`([一每])\\s*[天日]\\s*(?:大概|大約|差不多|最多|至多|頂多|至少|最少|不要?超過|只要?|就|想|排|安排|跑|走|逛|玩|去|看|吃|\\s)*${A}\\s*(?:(?:-|~|到|、|或)?\\s*${A})?\\s*(?:個\\s*點(?![鐘心])|[個處]?\\s*(?:景點|地方|行程|站))`), /** 「不要一天排 5 個點」「一天排 6 站太趕」：那個數字是他不要的 */ TOO = [/(?:不要|不想|不用|別|不能|避免)\s*$/, /^\s*(?:[就會都也]|真的|感覺|好像|有點|是不是)*\s*(?:太|好|很)\s*(?:趕|多|累|滿|緊|操)/];
/** 點名要去、要吃的：「一定要去林百貨」「想去迪士尼跟晴空塔」「想吃牛肉湯」。要像地名、菜名才算，「想去安靜一點的地方」不是；聽錯的話會一直說「還沒排進去」，所以寧可漏掉。跟聽得出來的排在一起講的也算：「駁二跟旗津」。「一定要」講得很重，後面只要不是形容詞、不是在講做什麼就算：「一定要去黃大仙」 */
const GOTO = '(?:去|吃|喝|逛|看|爬|搭|坐|玩|拜|到|安?排(?!隊)[進到]?){1,3}\\s*(?:過|一下|一趟)?\\s*(?=[\\p{L}\\d])([^,。;!?]{2,60})', /** 前面有這些就不是想去：不太想、不是很想、沒有一定要 */ UN = '(?<!(?:不(?:太|大|是|怎麼|用|必)?|沒(?:有|那麼|什麼)?|(?<![特分個區])別|勿)\\s*(?:很|那麼|特別|真的|一定|非)?\\s*)', WISH = re(`${UN}(?:((?:一定|務必|必須|必)\\s*(?:要|想|得)?\\s*要?)|(?:最|超|很|真的|特別)\\s*(?:要|想|得)?\\s*要?|[也還]?想要?|[也還]要)\\s*再?\\s*${GOTO}`, 'gu'), SHUN = re(`(?:(?<!想)不(?:太|大|是很|是那麼|怎麼|特別)?想要?|沒(?:有|那麼)?(?:很|特別|那麼)?想要?|(?<!要)不要|(?<![特分個區])別|不用|不必|不准|避開|跳過|(?<![去要想會能])不(?=\\s*[去逛]))\\s*(?:再)?\\s*${GOTO}`, 'gu'), AND = /、|跟|和(?!歌山|平|菓|服|牛(?:$|[燒壽丼蓋]))|還有|以及|與|及|加上|&|\+|(?<=\p{Script=Han})\s+(?=\p{Script=Han})/u;
const NAMED = /(?:館|樓|堡|寺|廟|宮|城|塔|園|街|巷|町|市場|市集|夜市|山|湖|海|潭|池|澤|島|嶼|橋|村|谷|溪|瀑布|濕地|溼地|草原|花海|[步古大車]道|神社|大社|[府堂苑亭碑]|百貨|車站|纜車|小輪|渡輪|港|灣|灘|岬|岸|崖|(?<![熱冷專出開進])門|影城|迪士尼|閣|台|通|堀|101|院|莊|窯|洞|坑|田|林|墓|祠|農場|牧場|商圈|[湯粥麵飯冰餅粿捲鍋茶魚蝦燒丼鴨鵝串糕糖蟹蠔羹丸]|牛肉|豆花|布丁|[麵米]線|壽司|牛排|小籠包|[肉菜]包|河粉|咖哩|披薩|生魚片|海鮮|冰淇淋|豆腐|滷味|鹽水雞|蚵仔煎|羊肉爐)$/, VAGUE = /到[飽撐爽夠瘋累]|^飽|一起|[太那這]麼?多|[那這]麼|好[吃玩看喝]|便宜|推薦|地方|景點|餐廳|東西|什麼|哪|多一?點|一點|休息|放鬆|飯店|民宿|自己|我們|大家|當地|在地|附近|人多/;
const TAIL = /(?:了(?=$)|看看?|吃|喝|玩|逛逛?|拍|走走|走一走|晃晃|打卡|泡|坐|搭|住|(?<!孟)買|騎|的(?![里士])|那(?=[種邊裡個間])|(?<![京成首故])都(?=[可要想行好])|[就也](?=[可要想行好])|再(?=[去來到])|但是?|可是|不過|因為|所以|一下|好了|嗎|吧|啦|喔|耶|時候?$|當[天晚]|附近|旁邊|[\d一二兩三四五六七八九十]+\s*[天日晚夜個次趟]).*$/u;
/** 「一定要⋯⋯」後面的不是名字，是在說要怎樣、做什麼、搭什麼 */
const MANNER = /的(?![里士])|山上|戶外|室內|市區|郊[區外]|鄉下|外面|[那這][裡邊]|拜拜|不[用要會能想太必]|[很超得]|沒有?|喜歡|適合|漂亮|安靜|熱鬧|比較|一點|開心|盡興|過癮|人少|[早午晚三]餐|[宵消]夜|下午茶|素食|蔬食|展覽|表演|清單|參加|體驗|感受|欣賞|享受|嘗試|約會|朋友|小孩|醫[生院]|國[內外]|海外|哪|誰|起床|睡|回|高鐵|火車|飛機|捷運|公車|[台臺]鐵|巴士|客運|計程車|[頭商][等務]艙|靠窗|[\d一二兩三四五六七八九十]+\s*[點:]/;
/** 只講了哪一種地方，沒說是哪一個。「想去看博物館」是愛看展，「一定要去動物園」才算點名 */
const KIND = /^(?:博物館|美術館|(?:遊|主題)?樂園|動物園|水族館|夜市|老街|神社|寺廟?|廟|教堂|市場|市集|百貨|海鮮|海灘|沙灘|公園|步道|瀑布|城堡|古道|草原|花海|港|島)$/;
/** 從「去⋯⋯」後面那一截挑出名字。where 是這趟要去的地方，不算點名。sure 是他說「一定要」；any 是只講了哪一種也算：「不想去夜市」每一個夜市都不去 */
function names(rest: string, where: string, sure = false, any = sure): string[] {
  const cut = (raw: string) => { let x = raw.trim().replace(/^(?:再|去|得[到見]|到|逛|爬|搭|坐|喝|拜|吃(?!茶)|看(?!守|見)|玩(?!具|偶)){1,3}\s*(?=\S{2})/, '').replace(TAIL, '').trim(); const t = x.search(new RegExp(THEME.source)); if (t > 1 && !NAMED.test(x)) x = x.slice(0, t).trim(); return x; };
  const good = (x: string) => x.length > 1 && x.length < 15 && x.replace(/[市縣府都島]$/, '') !== where && !re(`^${CITY}[市縣]?$`).test(x) && !VAGUE.test(x) && !!x.replace(THEME, '').trim() && (NAMED.test(x) || !KIN.some(([, r]) => new RegExp(r.source).test(x)));
  // 「清水寺或金閣寺」有一個就好，記成一個；「大阪或京都」是還沒決定去哪，分開記
  const ok = rest.split(AND).flatMap(raw => { const a = raw.split(/或(?:是|者)?/).map(cut).filter(good), b = a.join('或'); return !a.length ? [] : a.length > 1 && b.length <= 24 && !a.every(x => known(x) === x) ? [{ x: b, raw }] : a.map(x => ({ x, raw })); });
  return ok.some(({ x }) => either(x).some(y => (NAMED.test(y) && (any || !KIND.test(y))) || known(y) === y || /^[A-Za-z][\w .&'’-]{2,}$/.test(y))) || (sure && ok.every(({ raw }) => !MANNER.test(raw))) ? ok.map(o => o.x) : [];
}
const wishes = (s: string, where = '') => uniq([...s.matchAll(WISH)].flatMap(m => names(m[2], where, !!m[1]))).slice(0, 10), /** 點了名的那幾個拿掉：「一定要去科博館」不是愛看展，「去綠島潛水」還是愛潛水 */ unwish = (s: string) => s.replace(WISH, (all, sure, rest) => { const a = names(rest, '', !!sure); return a.length ? a.flatMap(either).reduce((t, x) => t.replace(x, ','), rest) : all; }), /** 「不去夜市也可以」不是不准排；「不想吃海鮮」是不吃，不是不去。「夜市不去」倒過來講的也算 */ shuns = (s: string) => uniq([...[...s.matchAll(SHUN)].map(m => [m[1], /[吃喝]\s*(?:過|一下|一趟)?\s*$/.test(m[0].slice(0, -m[1].length)) ? '不吃' : '不去']), ...[...s.matchAll(OFF)].map(m => [m[1], '不去']), ...[...s.matchAll(BARE)].map(m => [m[1] ?? m[2], '不去'])].flatMap(([x, no]) => (/[也都](?:可以|行|沒關係|沒差|ok)|的話/i.test(x) ? [] : names(x, '', false, true).flatMap(either).filter(y => !re(`^${EAT}$`).test(y) && !(x.length < 12 && known(y) === y && re(`^${CITY}`).test(y))).map(y => no + y)))), OFF = re('(?:^|[,。;!、\\s])([^,。;!?、\\s]{2,12}?)\\s*(?:就|都|也|先)?\\s*不(?:想|要|用)?(?:去|逛)(?:了|吧|啦)*\\s*(?=$|[,。;!])', 'gu'), ONLY = `(?:${KIND.source.slice(1, -1)}|[^,。;!?、\\s]{0,4}(?:迪士尼(?:樂園|海洋)?|環球影城))`, BARE = re(`(?:^|[,。;!、\\s])(?:(?<!要)不要(${ONLY})|(${ONLY})(?:就|都|也|先)?不要)(?:了|吧|啦)*\\s*(?=$|[,。;!、])`, 'gu');
/** 「不想逛街」「不用排那麼多老街」「咖啡廳太多了」「夜市沒興趣」都不是愛那幾種；「不一定要去迪士尼」「夜市不去也可以」是都可以 */
const SORT = `(?:${THEME.source}|夜市|甜點|${LIKES.slice(1).map(x => x[1].source).join('|')}|寺廟|百貨)`, DULL = re(`(?:(?<![要想會])不(?:太|是很|是那麼|怎麼)?(?:想要?|要|用|喜歡|愛|需要|必|准|去|逛)|沒(?:有|那麼|什麼)?(?:很|特別|那麼)?(?:想要?|興趣)|討厭|(?<![特分個區])別|避開|(?<!多)[少減](?:一?[點些])?)\\s*(?:再|去|吃|逛|看|泡|玩|排|安排|跑|到)*\\s*(?:[太那這]麼?多(?:一?點)?(?:個|間|家)?)?的?\\s*${SORT}|${SORT}\\s*(?:[就都也先]|真的|有點|好像|可以|排|安排)*\\s*(?:不(?:想|要|用|必)?\\s*(?:去|逛|看|排|泡|玩)?\\s*(?=了|吧|啦|也|$|[,。;!?、]|太多|那麼多|這麼多)|沒(?:有|什麼)?興趣|不喜歡|不愛|太多|[少減]一?[點些]|少排|免了)|[^,。;!?、]*(?:不|沒有?)一定[^,。;!?、]*`, 'gu');
/** 不想去的地方、不想吃的東西。「不吃牛」不算：說想吃牛肉湯的可能是別人 */
const avoids = (c: string) => c.startsWith('不去') || (c.startsWith('不吃') && !re(`^不吃${EAT}$`).test(c));
/** 後來說的算數：說要去就不用再避開，說不去就不算點名的 */
const settled = <T extends Brief>(x: T, want: string[] = [], no: string[] = []): T => { if (x.care) { x.care = x.care.filter(c => !avoids(c) || !want.some(m => m.includes(c.slice(2)))); if (!x.care.length) delete x.care; } if (x.must) { x.must = x.must.filter(m => !no.some(n => n.includes(m))); if (!x.must.length) delete x.must; } return x; };

/** 從一句話（或好幾句接起來）裡聽出已經講了什麼 */
export function hear(text: string, today: string): Heard {
  // 貼上來的東西可能很長、中間一大段空白，不收短的話比對起來會卡住
  let s = text.slice(0, 3000).normalize('NFKC').trim().replace(/\s*\n\s*/g, ',').replace(/(?<=[去到吃玩逛看])的?(?:景點|地方|店家?|餐廳|東西|清單)?\s*:\s*/g, '').replace(/\s+/g, ' ').replace(HI, '').replace(DOT, (_, a, b, c, d) => `${+(a ?? c)}/${+(b ?? d)}`); const h: Heard = {}, y = +today.slice(0, 4), /** 「不想去夜市 想去林百貨」用空白隔開的，也是兩句 */ whole = s.replace(/(?<=\p{Script=Han})\s+(?=(?:[也還]?[想要]|不[想要用去]|別|一定|務必|我|帶|預算|步調|然後))/gu, ',');
  s = s.replace(re(MOONED, 'gu'), ',').replace(/葷素?(?:食|的)?|素的/g, ' ');
  /** 認得的拿掉，剩下的最後看是不是地名。補一個逗號，前後兩個詞才不會黏在一起 */
  const take = (r: RegExp) => { const m = r.exec(s); if (m) s = `${s.slice(0, m.index)},${s.slice(m.index + m[0].length)}`; return m; };
  const iso = (m: string, d: string, at?: number) => { const x = `-${two(num(m))}-${two(num(d))}`, a = `${at ?? y}${x}`; return engine.isISODate(a) && (at || a >= today) ? a : !at && engine.isISODate(`${y + 1}${x}`) ? `${y + 1}${x}` : ''; };

  // 哪天走：3/12、3 月 12 日到 14 日、下週五、明天、3 月、過年
  const next = /明年/.test(s) ? y + 1 : undefined; take(/明年|今年/);
  /** 說好幾號到幾號的話，一共幾天 */
  let span = 0, near = ''; const cut = (a: number, z: number) => { s = `${s.slice(0, a)},${s.slice(z)}`; }, md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8)}`, days = (a: string, b: string) => (engine.isISODate(a) && engine.isISODate(b) ? engine.daysBetween(a, b) + 1 : 0);
  /** 講到的這段字，跟同一句的前後文。不行的那天、在講別的事的，拿掉之後回 null */
  const sense = (a: number, z: number) => {
    const pre = s.slice(0, a).split(CUT).at(-1)!, post = s.slice(z).split(CUT)[0], late = LATER.exec(post)?.[0] ?? (/(?:工作|上班|上課|忙|出差|實習|考試?)\s*到\s*$/.test(pre) ? '' : undefined), early = late !== undefined ? undefined : EARLIER.exec(post)?.[0] ?? (/最[晚遲]\s*$/.test(pre) ? '' : undefined), not = NOT.exec(pre), nope = NOPE.exec(post);
    if (not || nope) cut(a - (not?.[0].length ?? 0), z + (nope?.[0].length ?? 0)); else if (late === undefined && early === undefined && EVENT.test(pre + post) && !GO.test(pre + post)) s = s.slice(0, a - pre.length) + `${pre},${post}`.replace(new RegExp(EVENT, 'g'), ' ') + s.slice(z + post.length); else return { late, early };
    return null;
  };
  /** 照順序看講到的日子，回要走的那一天。to 說這是哪天；range 是後面還接著「到 3/14」就一起看 */
  const day = (r: RegExp, to: (m: RegExpExecArray) => string, range = false): string => {
    for (let m; (m = r.exec(s)); ) {
      const d = to(m), a = m.index; let z = a + m[0].length; if (!d) return ''; const rest = s.slice(z), t = range ? TILL.exec(rest) : null, or = range && !t ? OR.exec(rest) : null, at = (x: RegExpExecArray) => { const e = iso(x[1] ?? String(+d.slice(5, 7)), x[2], +d.slice(0, 4)); return e && e < d ? iso(x[1] ?? String(+d.slice(5, 7)), x[2], +d.slice(0, 4) + 1) : e; };
      const e = t ? at(t) : or ? at(or) : '', n = e ? days(d, e) : 0, run = !!t && n > 1 && n <= 40, pair = !!or && n === 2 && !/或|or|還/.test(or[0]); if (run || or) z += (t ?? or)![0].length;
      const x = sense(a, z); if (!x) continue;
      if (or && !pair) { near = e ? `${md(d)} 或 ${md(e)}` : ''; cut(a, z); return ''; }
      if (run && /回/.test(x.early ?? '')) { cut(a, z + x.early!.length); span = n; return d; } // 「3/12–3/15 晚上回來」：最後一天就是回來那天，不是 3/12 以前
      if (x.late !== undefined || x.early !== undefined) { near = `${md(d)} ${x.late !== undefined ? '之後' : '以前'}`; cut(a, z + (x.late ?? x.early)!.length); continue; }
      cut(a, z); if (run || pair) span = n; return d;
    }
    return '';
  };
  const month = today.slice(0, 7), later = engine.addDays(`${month}-28`, 5).slice(0, 7), mon = engine.addDays(today, -dow(today));
  let start = day(FULL, m => iso(m[2], m[3], +m[1]), true) || day(MD, m => iso(m[1], m[2], next), true);
  if (!start && !near) start = day(NTH, m => { const d = two(num(m[2])), a = `${month}-${d}`, b = `${later}-${d}`, x = !/^下/.test(m[1] ?? '') && a >= today ? a : b; return engine.isISODate(x) ? x : ''; }, true)
    || day(SOON, m => engine.addDays(today, { 今: 0, 明: 1, 後: 2, 大: 3 }[m[0][0]]!)) || day(IN, m => (num(m[1]) > 0 ? engine.addDays(today, num(m[1])) : ''));
  const lunar = (n: number) => { for (const at of [y, y + 1]) { const d = MOON[at] ? engine.addDays(`${at}-${MOON[at][0]}`, n - 1) : ''; if (d >= today) return d; } return ''; }, nth = (c: string) => (c === '除夕' ? 0 : num(c.replace('初', '')));
  if (!start && !near) start = day(EVE, m => { span = m[2] ? Math.max(0, num(m[2]) - nth(m[1]) + 1) : 0; return lunar(nth(m[1])); });
  if (!start && !near) for (const r of [WEEK, DOW]) start ||= day(r, w => {
    const k0 = '一二三四五六日天末'.indexOf(w[2]), k = k0 === 8 ? 5 : Math.min(k0, 6), d = engine.addDays(mon, k + 7 * ({ 下下: 2, 下: 1 }[w[1]] ?? 0)), sun = w[4] ?? w[6], till = w[3] ?? w[5], to = sun ? 6 : till ? Math.min('一二三四五六日天'.indexOf(till), 6) : -1;
    span = k0 === 8 ? 2 : to >= 0 ? ((to - k + 7) % 7) + 1 : 0; return d < today ? (k0 === 8 && dow(today) === 6 ? today : engine.addDays(d, 7)) : d;
  });
  if (start) h.start = start; else span = 0;
  // 講回來那天，也是在講幾天：3/15 回來、8 號回來、週日回來
  if (start && !span) {
    const b = take(HOME); let end = '';
    if (b?.[2]) { const d = iso(b[1], b[2], +start.slice(0, 4)); end = d < start ? iso(b[1], b[2], +start.slice(0, 4) + 1) : d; }
    else if (b?.[3]) { const d = two(num(b[3])), a = `${start.slice(0, 7)}-${d}`; end = a >= start ? a : `${engine.addDays(`${start.slice(0, 7)}-28`, 5).slice(0, 7)}-${d}`; }
    else if (b) { const k = Math.min('一二三四五六日天'.indexOf(b[5]), 6); end = b[4] ? engine.addDays(today, 7 - dow(today) + k) : engine.addDays(start, (k - dow(start) + 7) % 7); }
    const n = days(start, end); if (n > 0 && n <= 40) span = n;
  }
  // 其他日子（3/14 晚上要上班）不是在講幾晚
  s = s.replace(new RegExp(MD, 'gu'), ',').replace(/\([一二三四五六日]\)/g, ' ');
  if (!start) {
    /** 這個不行、那個太熱，就看下一個 */
    const some = (r: RegExp) => { for (let m; (m = r.exec(s)); ) { const z = m.index + m[0].length, x = sense(m.index, z); if (!x) continue; cut(m.index, z + (x.late ?? x.early ?? '').length); return { m, ...x }; } };
    const now = +today.slice(5, 7), part = (x = '') => ({ 上: '初', 下: '底' })[x[0]] ?? x.slice(0, 1), wk = some(re(`(下下|下|這|本)個?${WK}`)), mo = wk ? undefined : some(re(`(?<![\\d個/])${MON}(?:\\s*月?\\s*[/、,到或~-]\\s*${MON})?\\s*月(?!\\d{1,2}(?!\\d|${COUNTED})|\\d{3})\\s*(初|上旬|中(?!部)旬?|下旬|底)?份?`)), nm = wk || mo ? undefined : some(/(下下個?|下個?|這個?|本)?月(初|上旬|中旬?|下旬|底)|(下下個?|下個?|這個?|本)月/);
    if (near) h.when = near; else if (wk) h.when = `${wk.m[1] === '本' ? '這' : wk.m[1]}週`; else if (mo) h.when = mo.early ? `${num(mo.m[1])}/1 以前` : `${num(mo.m[1])}${mo.m[2] ? `、${num(mo.m[2])}` : ''} 月${part(mo.m[3])}`; else if (nm) h.when = `${((now - 1 + (/^下*/.exec(nm.m[0])![0].length)) % 12) + 1} 月${part(nm.m[2])}`;
    else for (const [name, r] of FEASTS) { const x = some(re(`(?:${r.source})(?:連假|假期)?`)); if (x) { h.when = name + (x.late ? '後' : x.early ? '前' : ''); break; } }
    if (!h.when) { const x = some(/([暑寒])假/); if (x) h.when = x.m[1] === '暑' ? (x.late ? '9 月' : x.early ? '6 月' : now === 7 || now === 8 ? `${now} 月` : '7 月') : x.late ? '2 月底' : x.early ? '1 月' : '1 月底'; }
    if (next && h.when && !near && +propose({ when: h.when }, today).slice(0, 4) < next) h.when = `${next} 年 ${h.when}`;
  } else FEASTS.forEach(e => take(e[1]));

  // 預算要在人數前面：「一個人一萬」說的不是只有一個人去。後面接著「個人」「天」的數字也不是錢：「預算不高 3 個人」「1 萬 2 個人」「兩萬五天四夜」
  const unit = '\\s*(?:個|人(?!均|民)|位|大(?=人|\\s*(?:[\\d一二兩三四五六七八九]|[,。]|$))|小(?=[孩朋]|\\s*(?:[,。]|$))|天|晚|夜|日(?![圓幣元])|泊|週|周|歲|間|點(?!心))', low = `(?:\\s*(?:\\d{3}(?!\\d)|\\d(?![\\d百千萬]|${unit})))?`;
  const sum = `(?:(?!\\d{1,2}${unit})\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*(?:萬(?:\\s*(?:\\d{4}(?!\\d)|\\d\\s*千${low})|${low})|千${low}|k)?|[一二兩三四五六七八九十]+[百千萬](?:零?[一二兩三四五六七八九十]+[百千萬])*(?:[一二三四五六七八九](?:(?=[\\d一二兩三四五六七八九]${unit})|(?![\\d一二兩三四五六七八九十百千萬]|${unit})))?)(?:\\s*(?:元|塊錢?|台幣|${ABROAD}))?`, /** 「3-5 萬」「一萬五到兩萬」整段都要 */ span_ = `(?:(?:${sum}|[一二兩三四五六七八九])\\s*(?:-|–|—|~|到|至)\\s*)?${sum}`;
  /** 「10 萬日圓」「一萬一個人」「3000/天」：哪一國的錢、是不是一個人的、一天的，要一起留著，不然會拿去跟整趟比 */ const cash = `(?:nt\\$?|${ABROAD}|\\$)?\\s*${span_}(?:\\s*(?:以內|以下|左右|上下|內))?(?:\\s?/\\s?[人天日晚]|(?:一個?人|一[天晚]|\\s?每個?人|\\s?每[天日晚])(?=[\\s,、。;!?)/]|$)){0,2}`, about = '(?:大概|大約|約|抓|是|\\s)*';
  const each = take(re(`((?<![我己十])一個?人(?:[一每][天日晚])?的?|(?:(?:每個?人|人均)\\s*(?:[一每][天日晚])?|每[天日晚]|(?<=^|[,。\\s])一[天晚])[的\\s]*)總?預算[是\\s]*(${about}${cash})`, 'iu')), /** 「機票預算一萬」「晚餐預算五百」不是整趟的 */ whole_ = '(?<!(?:票|機加?酒|住宿|飯店|旅館|民宿|餐廳?|吃的|交通|租車|購物|伴手禮)[的費]?)預算';
  const b = each ? ['', `${each[1].replace(/[的\s]+$/, '')}${/^\s*[\da-z$]/i.test(each[2]) ? ' ' : ''}${each[2].trim()}`] : take(re(`${whole_}\\s*((?:大概|大約|約|抓|是|一個人|一人|每個?人|人均|總共|全部|[一每][天日晚]|\\s)*${cash})`, 'iu')) ?? take(re(`((?:一個人|一人|每個?人|總共|一共|總計)\\s*(?:[一每][天日晚]\\s*)?(?:大概|大約|約|抓)?\\s*(?=[^,。]{0,12}?(?:\\d{4}|\\d,\\d{3}|[萬千百k]))${cash})`, 'iu'));
  /** 「預算再多五千」講的是差多少，不是改成五千 */ const c = b ? null : re(`${whole_}([^,。]{1,8}?)(?<![\\d.,零一二兩三四五六七八九十百千萬]|(?:(?<!最|頂|差不)多|加|(?<![最至])少|減|省|差)了?\\s*)(${cash})`, 'iu').exec(s); if (c) s = s.replace(c[0], `,${c[1]},`);
  if (b ?? c) h.budget = (b?.[1] ?? c![2]).replace(/\s+/g, ' ').trim(); else if (take(/省錢|省一點|小資|窮遊|便宜一?點|平價|背包客|預算(?:不多|有限|不高)/)) h.budget = '省一點'; else if (take(/不計預算|預算(?:不是問題|無上限|充足)|奢華|豪華|五星級?|住好一?點|吃好住好/)) h.budget = '吃好住好';

  const spot = re(`${SPOT.source}\\s*$`), per = PER.exec(s), most = per && !TOO[0].test(s.slice(0, per.index)) && !TOO[1].test(s.slice(per.index + per[0].length)) ? num(per[3] ?? per[2]) : 0, /** 「台北一天走三個點」是去一天 */ one = per?.[1] === '一' && spot.test(s.slice(0, per.index)); take(PER);
  // 幾天。第三天、前兩天、三到四天都不是
  s = s.replace(re(`(懷孕|孕期|孕婦|有孕|寶寶|孩子?|兒子|女兒)([^,。;!?\\d一二兩三四五六七八九十]{0,3})${N}\\s*個?(?:多)?(?:週|周|月)大?`, 'gu'), '$1$2 ').replace(re(`(?:第|前|後|每|提前)\\s*${N}\\s*(?:天|日|晚)|${N}\\s*(?:-|~|到|或|、)\\s*${N}\\s*(?:天|日)`, 'gu'), ' ');
  const nights = take(re(`${N}\\s*[天日]\\s*${N}\\s*[夜晚泊]`)), week = nights ? null : take(re(`(?<![下上這第每]|(?<!日)本)${N}\\s*個?${WK}(?![一二三四五六日天末年])`)); let long = nights ? num(nights[1]) : week && num(week[1]) < 6 ? num(week[1]) * 7 : 0;
  if (!long) {
    const all = [...s.matchAll(LONG)].map(m => ({ n: num(m[1]), pre: s.slice(0, m.index).split(CUT).at(-1)!, list: !/,\s*$/.test(s.slice(0, m.index).replace(/[^,、]*$/, '')) })), [first, ...more] = all, sum = more.reduce((a, x) => a + x.n, 0);
    // 「大阪三天、京都兩天」是五天；「其中一天去高雄」「一天三個景點」「五天，大阪三天、京都兩天」都包在前面那個裡面。「東京五天，迪士尼一天」分不出來，就再問他
    const own = !first || (more.length > 1 && sum === first.n) ? [] : more.filter(x => x.n > first.n || (/\p{Script=Han}{2}\s*$/u.test(x.pre) && !INSIDE.test(x.pre))); long = !first || own.some(x => x.n === 1 && first.n > 1 && !x.list) ? 0 : first.n + own.reduce((a, x) => a + x.n, 0); s = s.replace(LONG, ',');
    if (!all.length) { const k = take(re(`${N}\\s*(?:個晚上|晚|夜|泊)`)); if (k) long = num(k[1]) + 1; else if (take(/半[天日]遊?|當[天日]來回/)) long = 1; }
  }
  // 「3/12 到 3/20 之間去三天」：那段是有空的日子，不是要去九天
  if (span && long && long < span) { if (h.start) h.when = `${md(h.start)} 之後`; delete h.start; span = 0; }
  if (span || long) h.days = span || long; else if (one) h.days = 1; else if (take(/週末|周末/)) h.days = 2; if (!(h.days! > 0 && h.days! <= 40)) delete h.days;

  // 幾個人、跟誰
  const who = new Set<string>(); let n: number | undefined;
  // 「有一個人不吃牛」「兩個人吃素」講的是裡面的誰，不是一共幾個人去
  s = s.replace(re(`(?:(?:其中|裡面)?\\s*有\\s*|其中\\s*)?${N}\\s*[個位]\\s*(?:人|朋友|同學|同事|大人|長輩)?\\s*(?=(?:[會是有對也都])?\\s*(?:${CARE.source}))`, 'gu'), ' ');
  const fam = take(re(`${N}\\s*大\\s*${N}\\s*小`)) ?? take(re(`${N}\\s*(?:個|位)?\\s*大人\\s*[、,和跟加+]?\\s*${N}\\s*(?:個|位)?\\s*(?:小孩|孩子|小朋友|幼兒|寶寶|嬰兒)`)), home = fam ? null : take(re(`(?:一家|全家|[我咱]們?家|家裡)\\s*${N}\\s*(?:口|個?人)|${N}\\s*口(?:之家|人)`)), pals = fam ?? home ? null : take(re(`(?:跟|和|與|約|找)\\s*${N}\\s*(?:個|位)\\s*(?=朋友|同學|同事|閨[蜜密]|好友)`)), /** 「四個朋友去大阪」就是四個人 */ gang = fam ?? home ?? pals ? null : take(re(`(?<=^\\s*|[,。;!]\\s*)${N}\\s*(?:個|位)\\s*(?=(?:好?朋友|同學|同事|閨[蜜密]|好友|[姊姐]妹|兄弟)\\s*(?:們|一起|要|想)*\\s*(?:去|到|飛|玩))`));
  if (fam) { n = num(fam[1]) + num(fam[2]); who.add('小孩'); } else if (home) { n = num(home[1] ?? home[2]); who.add('家人'); } else if (pals) n = num(pals[1]) + 1; else if (gang) n = num(gang[1]);
  else if (take(/(?:我?自己|我)?一個人(?!\s*[\d一二兩三四五六七八九十])|獨自|獨旅|(?:我|就)自己(?:去|玩)?|(?<![他她]們?|爸媽?|媽媽?|父母|長輩|小孩|孩子|朋友)自己(?:去|玩)|\bsolo\b/i)) { n = 1; who.add('自己'); }
  else { const p = take(re(`(?<!第)${N}\\s*(?:個|位|名)?\\s*(?:大人|人|[女男]生)(?![房座床份分間出平])|[我咱]們\\s*${N}\\s*[個位](?!\\s*[天月禮人])|(?<!第)${N}\\s*位`)); if (p) n = num(p[1] ?? p[2] ?? p[3]); }
  const kids = n === undefined ? re(`${N}\\s*(?:個|位)\\s*(?:小孩|孩子|小朋友|兒子|女兒|寶寶)`).exec(s) : null;
  const away = stay(s, true); for (const [k, r] of KIN) if (r.test(s)) { if (!away.includes(k)) who.add(k); s = s.replace(r, ' '); } else r.lastIndex = 0;
  if (n === undefined && who.has('另一半') && (who.size === 1 || (kids && who.size === 2))) n = 2 + (kids ? num(kids[1]) : 0); if (n! > 0 && n! < 100) h.people = n; if (who.size) h.who = h.people === 1 ? ['自己'] : WHO.filter(w => who.has(w));

  const pace = PACES.find(p => p[1].test(s)); if (most) h.pace = most > 4 ? '緊湊' : most > 3 ? '剛好' : '輕鬆'; else if (pace) h.pace = pace[0]; for (const p of PACES) s = s.replace(new RegExp(p[1], 'g'), ','); take(/步調/);

  // 從哪出發、怎麼移動
  const out = take(re(`從?\\s*(${CITY})[市縣]?\\s*出發`)) ?? take(re('從\\s*((?!早|下午|晚|今|明|後|週|周|這)[\\p{Script=Han}]{2,8}?)\\s*出發')) ?? take(re(`從\\s*(${CITY})[市縣]?(?=\\s*(?:搭|坐|開|騎|過|去|到|飛|自駕|出))`)); if (out) h.from = out[1]; take(/出發/);
  const rides: [string, RegExp][] = [['大眾運輸', /(?:不(?:會|想|要|用|必|能|需要?|打算)?|沒有?|免)(?:自己)?(?:開車|自駕|租車|車)|大眾(?:運輸|交通)工?具?|公車|捷運|地鐵|電車/], ['機車', /租(?:機車|摩托車)|騎(?:機車|摩托車|車)|機車/], ['租車', /租(?:一?台)?車(?:自駕)?/], ['包車', /包車|計程車|小黃/], ['開車', /(?:自己)?開車|自駕|自己開/]];
  for (const [k, r] of rides) if (!h.ride && take(r)) h.ride = k;

  // 「不想去夜市」是要避開，不是愛吃小吃
  const shun = shuns(whole), glad = unwish(whole.replace(DULL, ',').replace(SHUN, ',')), care = uniq([...needs(whole).yes, ...shun]), like = LIKES.filter(([, r]) => r.test(glad)).map(x => x[0]); if (care.length) h.care = care; if (like.length) h.like = like; s = s.replace(CARE, ' ').replace(THEME, ' '); for (const x of shun) s = s.replace(x.slice(2), ',');

  // 去哪：先看「去…玩」，再看每一句開頭那個詞；都不像地名，但還有認不得的字，就當他講過了
  const stop = '(?=$|[\\s,.。!?、()]|玩|旅|自由行|走[走春]|散[散步心]|放[鬆空]|逛|[度渡]假|騎|泡|賞|看|吃|喝|拍照|過[年夜節]|住|的|跟|和|之旅|行程|但|可是|不過|還沒|出差|開會|找|自駕|嗎|吧|呢|可以|好嗎|好不好|行嗎|安?排|規[劃畫]|大概|大約)', name = `((?!去|不(?!丹)|別|沒|你|您|能(?!登)|謝|行程|到|往|飛|遊|玩|走|逛|看|吃|住|哪|出|旅|度|個|一|我|想|要|幫|請|打算|準備|可|有[沒什人點]|麻煩|跟|帶|和|全|排|找|規|安排|第|大概|的|好|真|超)[\\p{Script=Han}A-Za-z][\\p{Script=Han}A-Za-z·・]{1,11}?)${stop}`;
  const place = [re(`(?:去|到|飛(?!機)|往|遊|玩|排|規[劃畫]|安排|逛)\\s*(?:一?[個趟]|一下)?[\\s,]*的?${name}`, 'gu'), re(`(?:^|[,。;!])[\\s,]*的?${name}`, 'gu')].flatMap(r => [...s.matchAll(r)].map(x => x[1])).find(x => x.replace(FILL, '') && !/機場|車站|飯店|民宿|公司|學校|哪|什麼/.test(x)), left = (x: string) => x.replace(FILL, '').replace(/[^\p{L}]/gu, '').length;
  // 還有別的字沒看懂（大阪三天、京都兩天），就不要只唸其中一個給他聽
  if (place) h.where = left(s.replace(place, ',')) < 2 ? place : ''; else if (left(s) > 1) h.where = '';
  if (h.where === '') h.where = known(s) ?? ''; else if (ANY.test(whole)) h.where ??= '';
  // 「嘉義兩天，想去阿里山看日出」講了兩個地方，點名的那個不是這趟的名字。兩個都是點名的（想去大阪跟京都）就分不出來，再問他
  const named = wishes(whole, h.where), rest = h.where === '' ? spotsIn(whole).filter(x => !named.some(n => n.includes(x))) : []; if (rest.length === 1) h.where = rest[0];
  const must = named.filter(x => x !== h.where && ((h.where && !h.where.includes(x)) || !spotsIn(x).includes(x))); if (must.length) h.must = must; return h;
}

// —— 問 ——
export type Ask = 'where' | 'when' | 'days' | 'who' | 'pace';
/** 還沒說的。只說了幾月，日子還是要問；只說了幾個人，也順便問跟誰 */
export const lack = (h: Heard): Ask[] => ([['where', h.where !== undefined], ['when', !!h.start], ['days', !!h.days], ['who', !!h.people && (h.people === 1 || !!h.who?.length)], ['pace', !!h.pace]] as const).filter(x => !x[1]).map(x => x[0]);
/** 他說不用問，直接排 */
export const rush = (s: string) => RUSH.test(s.normalize('NFKC'));
/** 模型已經用講的問過了，畫面就不要再問一次 */
export const quizzed = (s: string) => /幾天|哪一?天|出發|日期/.test(s) && /幾個?人|跟誰|步調|輕鬆|緊湊/.test(s) && /[？?]|：/.test(s);
/** 看得出來在問問題。「可以幫我排台南三天嗎」「台南三天怎麼排」不算 */
const ASKING = /[？?]|嗎|多少|怎麼|如何|哪|什麼|誰|呢$/, UNSURE = /(?:還沒|沒有?|不知道?|不曉得|不確定)[^，,。]{0,6}(?:決定|想好|想到|想法|哪|什麼|多少)[^，,。]{0,4}/g, PLEASE = /(?:幫|替|給|麻煩|請).{0,8}(?:排|規[劃畫]|安排|設計|計[畫劃])|(?:怎麼|如何)(?:排|規[劃畫]|安排|玩)|推薦.{0,12}(?:行程|玩法|路線)/, RUSH = /直接(?:幫我)?排|(?:直接)?開始(?:排|規[劃畫]|安排|吧)|直接(?:開始|規[劃畫]|安排)|你(?:來)?(?:決定|安排|作主|做主)|隨便(?:排|你)|(?:不用|別|不要)(?:再)?問|(?:^|[\s,，。、])(?:其他|其它|剩下的?|怎樣|怎麼樣)?都(?:可以|行|隨便)|^\s*(?:好[的啊喔]?|ok|可以|沒錯|對|嗯+|排吧|就這樣|開始)[\s!。~]*$/i;
export const asking = (s: string) => ASKING.test(s.replace(UNSURE, '')) && !PLEASE.test(s);
/** 貼上來的現成行程：很長、分好幾天、好幾個時刻 */
const long = (s: string) => s.length > 240 || s.split('\n').filter(x => x.trim()).length > 4 || (s.match(/\d{1,2}[:：]\d{2}/g)?.length ?? 0) > 2, pasted = (s: string) => long(s) || /第\s*[2二]\s*天|day\s*2/i.test(s);
const HELLO = /^(?:你好|您好|哈囉|嗨|安安|早安|午安|晚安|在嗎|謝謝|測試|hi|hello|hey|test)/i, TRAVEL = /去|玩|旅[行遊程]|行程|規[劃畫]|安排|排|自由行|環島|度假|出國|出遊|蜜月|露營|走走|散心|出發|trip|travel|itinerary|days?\b/i;
/** 這句是不是要排一趟新的。看不出來的交給模型，它也會先問 */
export function wants(s: string, h: Heard): boolean {
  const t = s.trim(); if (t.length < 2 || pasted(t) || (HELLO.test(t) && t.length < 12) || asking(t) || (!h.days && !h.start && aboutMoney(t))) return false;
  return !!(h.days || h.start || h.when || h.like || h.pace) || TRAVEL.test(t) || (known(t) !== undefined || (t.match(SPOT)?.length ?? 0) > 1) && !t.replace(SPOT, '').replace(FILL, '').replace(/[^\p{L}]/gu, '');
}
/** 排之前要先問哪幾題。他說不用問，或只差一點小事（幾個人知道了，只是沒說跟誰），就不要打斷他 */
export function need(s: string, h: Heard): Ask[] { const q = lack(h); return rush(s) || (q.length === 1 && q[0] === 'who' && (h.people || h.who)) ? [] : q; }

/** 去哪、哪天、幾天，加上其他條件 */
const about = (h: Heard, day?: string) => [h.where && (day ? `去${h.where}` : h.where), h.start ? short(h.start) + (day ? '出發' : '') : day ? `${h.when ? `${h.when}去` : '日期還沒定'}，先抓 ${short(day)}出發` : h.when, h.days && `${h.days} 天`, ...facts(h)].filter((x): x is string => !!x);
/** 已經聽到的，讓他看一眼有沒有聽錯 */
export const gist = (h: Heard) => about(h);
/** 填完那張卡，替他說出來的那句話。day 是最後要用的出發日 */
export const says = (h: Heard, day: string) => [h.where === undefined && '地點你推薦', ...about(h, day)].filter(Boolean).join('，') + '。' + (h.days && h.people && h.pace ? '' : '其他你決定。');
/** 開始排之前先記進行程的：名稱、條件和出發日。沒挑日子就先抓一天。名稱先照他說的地方和天數取，還沒排好的時候才不會是「未命名行程」，模型之後可以改 */
export function settle(h: Heard, today: string): Op[] { const { where, start, when, guess, ...b } = h; return [...(where ? [{ set: 'title', value: titled(where, h.days) }] : []), { set: 'brief', value: { ...b, ...(!start && { guess: true, ...(when && { when }) }) } }, { set: 'startDate', value: start ?? propose(h, today) }]; }
/** 後來說的蓋過前面說的 */
export function merge(a: Heard, b: Heard): Heard {
  const x: Heard = { ...a, ...b }, both = (k: 'like' | 'care' | 'must') => { if (a[k] && b[k]) x[k] = uniq([...a[k], ...b[k]]); }; both('like'); both('care'); both('must');
  if (!b.where && a.where) x.where = a.where; if (b.start) delete x.when; else if (b.when) delete x.start; return settled(x, b.must, b.care);
}

/** 只動到某一天、某一站、某一餐的話，不是整趟的條件變了 */
const PART = new RegExp(`第\\s*${N}\\s*[天站晚]|day\\s*\\d|[這那哪][天站晚家間]|當天|[今明後昨]天|[今明]晚|早上|上午|中午|下午|傍晚|晚上|[早午晚]餐|「|針對`, 'iu');
// 這一句是不是說 m 不去了：「林百貨不去了」「把林百貨拿掉」「不要去林百貨」「把 A 跟 B 都拿掉」。「林百貨不要拿掉」「林百貨不要排太早」「刪掉林百貨旁邊那站」不是
const DROP = '(?:拿掉|刪掉?|刪除|取消|跳過|換掉|去掉|移除)', DONT = '(?:不要|不用|不必|不能|不可以|(?<![特分個區])別)', TOGETHER = '(?:\\s*(?:跟|和|、|與|或|還有)\\s*[^,]{1,20}?)?', DONE = '(?:了|吧|啦|喔|好了|掉)*\\s*(?:$|(?=換|改|然後|就好|[也都](?:可以|行|沒關係|沒差|ok)))';
const after = re(`^${TOGETHER}\\s*(?:[這那](?:個|站|家|間|邊)?)?\\s*(?:[就也都先]|可以|請|幫我)*\\s*(?:${DROP}${DONE}|算了${DONE}|(?:(?<![要想])不(?:想|要|用|必)?|沒(?:有|什麼)?)\\s*(?:去|吃|喝|逛|看|玩|排|興趣)?${DONE}|(?:換成|改成|改去|改排)\\s*(?!早上|上午|中午|下午|傍晚|晚上|第|最[早後晚]|[前後]面|先|\\d|[週周禮]|[一二三四五六七八九十]+\\s*[點天個小]))`), before = re(`(?:${DROP}|避開|(?:(?<![要想])不(?:太|是很)?想?|(?<!要)不要|不用|不必|(?<![特分個區])別)\\s*再?\\s*(?:去|吃|喝|逛|看|玩|排|安排)+|(?<!要)不要)\\s*(?:[^,]{1,20}(?:跟|和|、|與|還有)\\s*)?$`), last = re(`^(?:的(?:行程|部分|那站|那段))?${TOGETHER}\\s*(?:[這那][個站家])?(?:了|吧|啦|喔|好了)*\\s*$`), kept = [re(`${DONT}\\s*(?:再)?(?:把|將)?\\s*(?:[^,]{1,20}(?:跟|和|、|與|還有)\\s*)?$`), re(`^${TOGETHER}\\s*(?:[就也都先千萬記得]|拜託)*\\s*${DONT}\\s*(?:再)?${DROP}`), re(`${DONT}\\s*(?:再)?${DROP}\\s*(?:[^,]{1,20}(?:跟|和|、|與|還有)\\s*)?$`)];
/** 下一句說改到哪天、幾點：只是搬走 */
const MOVE = re(`^\\s*(?:[就再先]|把它?|幫我)*\\s*(?:改|換|移|挪|排|放)[到成在去]?\\s*(?:第|[一二兩三四五六七八九十\\d]+\\s*[天點:]|早上|上午|中午|下午|傍晚|晚上|[前後隔明最])`);
const gone = (c: string, m: string) => { const i = c.indexOf(m), a = c.slice(0, i), z = c.slice(i + m.length); return i >= 0 && !kept[1].test(z) && !kept[2].test(a) && !(kept[0].test(a) && re(`^${TOGETHER}\\s*(?:都|也)?\\s*${DROP}`).test(z)) && (after.test(z) || (before.test(a) && last.test(z))); };
const MORE = re(`([多加增少減])\\s*[了帶]?\\s*${N}\\s*[個位]\\s*人?`), CHANGE = /整趟|全程|全部|總共|一共|人數|現在|後來|最後|決定|還是|剩下?|只有|[改換變]\s*[成為]?/g;
const TUNE = '整趟照這樣調一下', /** 從面板改的條件有哪些：天數、出發日另外算 */ only = ({ days, guess, when, fine, ...b }: Brief): Brief => b;
/** 在面板上把條件從 was 改成 now，替他說的那一句。沒改就是空的。剩下的條件每一輪都會給模型看，只講改了什麼 */
export function retune(was: Brief, now: Brief): string { const had = facts(only(was)), add = facts(only(now)).filter(x => !had.includes(x)); return add.length ? `條件改成${/^[\dA-Z]/i.test(add[0]) ? ' ' : ''}${add.join('，')}，${TUNE}` : facts(only(now)).length === had.length ? '' : `條件改過了，${TUNE}`; }
/** 這一句是不是在講整趟的條件：「有人吃素」「改成四個人」，或從面板改的 */
export const aboutTerms = (text: string, today: string) => text.includes(TUNE) || !!amend({}, text, today);
/** 排好之後又說「改成四個人」「有人吃素」：條件跟著更新，不然過幾輪模型就忘了。沒變就回 null。一句一句看，整句都在講條件才算：「晚餐改成吃素的」「訂四個人的位子」不是整趟都變了，記錯比漏記麻煩 */
export function amend(b: Brief, text: string, today: string): Brief | null {
  if ((asking(text) && !/[改換變]成|改為/.test(text)) || long(text)) return null; const x: Brief = { ...b };
  const said = text.split(/[,，。;；!！\n]/); for (const [i, c] of said.entries()) {
    if (x.must && !MOVE.test(said[i + 1] ?? '')) { x.must = x.must.flatMap(m => { const a = either(m).filter(o => !gone(c, o)); return a.length ? [a.join('或')] : []; }); if (!x.must.length) delete x.must; } if (PART.test(c)) continue;
    if (x.care) { x.care = heal(x.care, c); if (!x.care.length) delete x.care; } if (x.like) { const bored = (c.match(DULL) ?? []).join(), no = LIKES.filter(([k, r]) => r.test(bored) && (k !== '小吃美食' || /美食|小吃/.test(bored))).map(l => l[0]); x.like = x.like.filter(k => !no.includes(k)); if (!x.like.length) delete x.like; }
    const away = stay(c); if (away.length) { if (x.who?.some(w => away.includes(w))) { x.who = x.who.filter(w => !away.includes(w)); delete x.people; } continue; }
    const want = wishes(c); if (want.length) { x.must = uniq([...(x.must ?? []), ...want]); settled(x, want); continue; } const more = MORE.exec(c), { where, people, who, pace, from, ride, care, like, budget } = hear(c.replace(MORE, ' ').replace(CHANGE, ' '), today), all = /預算|整趟|全程/.test(c);
    if (budget && all) { x.budget = budget; continue; } if (like && /(?<![太那這好很]|麼)多(?![少人久遠貴了])/.test(c)) { x.like = uniq([...(x.like ?? []), ...like]); continue; } if (care?.length && care.every(avoids)) { x.care = uniq([...(x.care ?? []), ...care]); continue; } if (where !== undefined) continue;
    if (pace) x.pace = pace; if (from) x.from = from; if (ride) x.ride = ride; if (care) { x.care = uniq([...(x.care ?? []), ...care]); continue; } // 「有一個人吃素」不是只有一個人去
    // 「我朋友說台南好玩」不是朋友要去。「爸媽也要去」是多了誰，「改成跟朋友去」是換人，「小孩不去了」是少了誰
    if (who?.includes('自己')) { if (/[改換變剩只就]|自己/.test(c)) Object.assign(x, { who, people: 1 }); continue; }
    if (who && (more || /跟|和|與|帶|陪|一起|同行|也|[改換變]|有/.test(c))) { const keep = /[改換變]成?\s*(?:跟|和|與|帶)/.test(c); if (!keep && !more && who.some(w => !x.who?.includes(w))) { if (x.people && /爸爸?媽|父母|公婆|兩老/.test(c)) x.people += 2; else delete x.people; } x.who = WHO.filter(w => w !== '自己' && (who.includes(w) || (!keep && x.who?.includes(w)))); }
    if (people) x.people = people; else if (more && x.people) x.people = Math.max(1, x.people + num(more[2]) * (/[少減]/.test(more[1]) ? -1 : 1));
    if (x.people !== 1 && x.who?.includes('自己')) x.who = x.who.filter(w => w !== '自己');
  }
  const y = trimBrief(x)!; return JSON.stringify(y) === JSON.stringify(trimBrief(b)) ? null : y;
}

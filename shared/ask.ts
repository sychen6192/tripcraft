// 先問再排。從他說過的話聽出已經講了什麼，沒講的才問；還沒挑日子的，先幫他抓一天。
// 不經過模型：送出去馬上就有題目，模型再小、再慢都一樣。聽漏了也不會少資料，原話照樣給模型看。
import { facts, trimBrief, WHO, type Brief } from './brief.ts';
import { engine } from './engine.ts';
import { aboutMoney } from './money-talk.ts';
import type { Op } from './trip.ts';

/** 還沒排的時候多了去哪、哪天走。start 是挑好的那天；when 是只說了大概（3 月、過年）。where 是空字串代表講了，但認不出地名 */
export interface Heard extends Brief { where?: string; start?: string; when?: string }

const two = (n: number) => String(n).padStart(2, '0'), uniq = (a: string[]) => [...new Set(a)];
/** 0 是週一，6 是週日 */
const dow = (iso: string) => (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7;
/** 3/12（五） */
export const short = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8)}（${'一二三四五六日'[dow(iso)]}）`;

// —— 日期 ——
/** 農曆的節日。瀏覽器內建的農曆在新月剛好落在半夜的年份會差一天（2027 年初一），所以寫成表 */
const MOON: Record<number, [過年: string, 端午: string, 中秋: string]> = { 2026: ['02-17', '06-19', '09-25'], 2027: ['02-06', '06-09', '09-15'], 2028: ['01-26', '05-28', '10-03'], 2029: ['02-13', '06-16', '09-22'], 2030: ['02-03', '06-05', '09-12'], 2031: ['01-23', '06-24', '10-01'], 2032: ['02-11', '06-12', '09-19'], 2033: ['01-31', '06-01', '09-08'], 2034: ['02-19', '06-20', '09-27'], 2035: ['02-08', '06-10', '09-16'], 2036: ['01-28', '05-30', '10-04'] };
const FEASTS: [string, RegExp, (y: number) => string | undefined][] = [
  ['過年', /過年|農曆年|春節|新年假期/, y => MOON[y]?.[0]], ['端午', /端午/, y => MOON[y]?.[1]], ['中秋', /中秋/, y => MOON[y]?.[2]], ['跨年', /跨年/, () => '12-31'], ['元旦', /元旦/, () => '01-01'], ['228 連假', /228|二二八/, () => '02-28'], ['清明', /清明|兒童節/, () => '04-04'], ['國慶連假', /國慶|雙十/, () => '10-10'], ['聖誕節', /聖誕|耶誕/, () => '12-25'], ['情人節', /情人節/, () => '02-14'],
];
/** 今天以後第一次遇到的那天 */
const coming = (at: (y: number) => string | undefined, today: string) => { for (const y of [+today.slice(0, 4), +today.slice(0, 4) + 1]) { const d = at(y), iso = d && `${y}-${d}`; if (iso && iso > today) return iso; } return ''; };
/** 長假裡的那一天，往前挪到連假的第一天 */
const lead = (iso: string) => engine.addDays(iso, [-2, -3, 0, 0, 0, 0, -1][dow(iso)]);

/** 還沒挑日子的先抓一天。五天以內讓最後一天落在星期日，再長就星期六出發。什麼都沒說就抓一個月後，避開過年 */
export function propose(h: Heard, today: string): string {
  const end = /週末$/.test(h.when ?? ''), n = h.days ?? (end ? 2 : 3), want = n < 3 || n > 5 || (end && n > 3) ? 5 : 7 - n, from = (iso: string) => engine.addDays(iso, (want - dow(iso) + 7) % 7), soon = engine.addDays(today, 3), feast = FEASTS.find(f => f[0] === h.when);
  if (feast) { const d = coming(feast[2], today); if (d) return /^(過年|跨年|聖誕節)$/.test(feast[0]) || lead(d) <= today ? d : lead(d); }
  const wk = { 這週: 0, 下週: 7, 下下週: 14 }[(h.when ?? '').replace(/末$/, '')]; if (wk !== undefined) { const d = from(engine.addDays(today, wk - dow(today))); return d > today ? d : engine.addDays(today, 1); }
  const m = /^(\d{1,2}) 月(初|中|底)?$/.exec(h.when ?? '');
  if (m) { const day = { 初: 1, 中: 11, 底: 21 }[m[2]] ?? 8, now = `${today.slice(0, 4)}-${two(+m[1])}`, base = now === today.slice(0, 7) && `${now}-${two(day)}` < soon && soon.slice(0, 7) === now ? soon : coming(() => `${two(+m[1])}-${two(day)}`, today); if (base) return from(base); }
  const d = from(engine.addDays(today, 28)), eve = MOON[+d.slice(0, 4)]?.[0], new1 = eve ? `${d.slice(0, 4)}-${eve}` : '', off = new1 ? engine.daysBetween(d, new1) : 99;
  return off < n + 2 && off > -6 ? from(engine.addDays(new1, 6)) : d;
}

/** 「哪天出發」可以直接點的：說了幾月就給那個月的幾個日子，短的旅程給下個週末 */
export function quick(h: Heard, today: string): { label: string; start?: string; when?: string }[] {
  const at = (iso: string) => ({ label: short(iso), start: iso }), m = /^(\d+) 月/.exec(h.when ?? ''), first = propose(h, today);
  if (m) return [-7, 0, 7, 14].map(d => engine.addDays(first, d)).filter(d => +d.slice(5, 7) === +m[1] && d > today).slice(0, 3).map(at);
  if (h.when && !/週末$/.test(h.when)) return [at(first)];
  return (h.days ?? 2) > 3 ? [] : [{ label: '下週末', when: '下週末' }];
}

// —— 聽 ——
const CN = '零一二三四五六七八九', N = '(\\d{1,2}|[一二兩三四五六七八九十]{1,3})', WK = '(?:週|周|禮拜|星期)';
const num = (s: string) => { if (/^\d+$/.test(s)) return +s; const x = s.replace('兩', '二'), i = x.indexOf('十'), a = i < 0 ? '' : x.slice(0, i), b = x.slice(i + 1); return a.length > 1 || b.length > 1 ? NaN : (i < 0 ? 0 : a ? CN.indexOf(a) * 10 : 10) + (b ? CN.indexOf(b) : 0); };
const re = (s: string, f = 'u') => new RegExp(s, f);
const MON = '(1[0-2]|0?[1-9]|十[一二]?|[一二三四五六七八九])', DAY = '(3[01]|[12]\\d|0?[1-9]|[二三]?十[一二三四五六七八九]?|[一二三四五六七八九])';
const NOON = '(?:早上|上午|中午|下午|傍晚|晚上|下班後?|請假)?', /** 「週三到五」「週六日」後面那一截 */ SPAN = `(?:\\s*${NOON}\\s*(?:-|–|—|~|到|至)\\s*(?:這|本)?個?${WK}?([一二三四五六日天])(?![天個點月])|(?<=六)\\s*[、跟和]?\\s*${WK}?([日天])(?![本氣空後]))`;
const BACK = `\\s*${NOON}\\s*(?:再|才|就|要|會)?\\s*(?:回來|回程|回家|回國|回[台臺北中南高]|返|飛回|搭機回|回(?=\\s*(?:$|[,。、])))`;
const FULL = re('(20\\d\\d)\\s*[年/.-]\\s*(\\d{1,2})\\s*[月/.-]\\s*(\\d{1,2})\\s*(?:日(?!本)|號)?'), MD = re(`(?<![\\d/.])${MON}\\s*[月/]\\s*${DAY}\\s*(?:日(?!本)|號|(?![\\d天個月]))`);
const TILL = re(`^\\s*(?:\\(?${WK}?[一二三四五六日]\\))?\\s*(?:-|–|—|~|到|至)\\s*(?:(?:20\\d\\d\\s*[年/.-]\\s*)?${MON}\\s*[月/.-]\\s*)?${DAY}\\s*(?:日(?!本)|號|(?![\\d天個點:人月]))`);
const CITY = '(?:台北|臺北|新北|板橋|基隆|桃園|中壢|新竹|竹北|苗栗|台中|臺中|彰化|南投|雲林|嘉義|台南|臺南|高雄|屏東|宜蘭|花蓮|台東|臺東|澎湖|金門|馬祖|香港|澳門)';
/** 不是地名、也不影響排法的字。拿掉之後什麼都沒剩，就是還沒說要去哪 */
const FILL = /我們?|咱們|自己|他們|她們|[他她]|大家|想要?|打算|準備|計[畫劃]|可以|能不能|麻煩|拜託|請|幫忙?|[排找]個?|規[劃畫]|安排|設計|一[個下趟起次]|[個趟]|行程表?|旅行|旅遊|旅程|自由行|出[去門國遊]|走走|散[散步心]|玩|[去到的了吧喔啊呢和跟帶要有在是與陪從放搭坐]|大概|大約|左右|第一次|地方|好好|休假|放假|假期|連假|週末|周末|早上|上午|中午|下午|傍晚|晚上|凌晨|火車|高鐵|[台臺]鐵|飛機|客運|班機|隨便|順便|順道|然後|接著|還有|時候|自助|畢業|飯店|民宿|旅館|出差|開會|[上下]班後?|請假|[這那]種|但是?|可是|不過|哪裡?|推薦|差不多|應該|目前|還?沒有?(?:什麼)?(?:想法|頭緒|決定|想好)|不知道|不曉得|先|再|會|(?<![京成首故])都|也|就|很|多|點|些|看|吃|買|住|一/g;
const THEME = /美食|小吃|自然|風景|爬山|登山|健行|看海|海邊|玩水|浮潛|潛水|衝浪|跳島|溫泉|泡湯|賞[櫻楓花雪]|櫻花|楓葉|看雪|滑雪|逛街|購物|看展|夜景|咖啡廳?|老街|古蹟|露營|拍照|美照|烤肉|吃吃喝喝|極光|日出|日落|夕陽|星[空星]|騎?(?:腳踏車|單車|自行車)|螢火蟲|演唱會|球賽/g;
const LIKES: [string, RegExp][] = [
  ['小吃美食', /美食|小吃|夜市|吃貨|吃吃喝喝|好吃的|甜點|想吃/], ['自然風景', /自然|風景|爬山|登山|健行|步道|瀑布|森林|國家公園|賞[櫻楓花雪]|櫻花|楓葉|看雪|滑雪/], ['老街古蹟', /老街|古蹟|歷史|寺廟|神社|城堡/], ['逛街', /逛街|購物|血[拚拼]|outlet|藥妝/i], ['咖啡廳', /咖啡/],
  ['看展', /看展|博物館|美術館|展覽/], ['夜景', /夜景/], ['海邊', /海邊|看海|沙灘|浮潛|潛水|衝浪|玩水|跳島/], ['泡湯', /溫泉|泡湯/], ['樂園', /樂園|迪士尼|環球影城|動物園|水族館/],
];
const CARE = /吃(?:全|蛋奶|鍋邊|早|方便)?素(?!人)|素食|不吃(?:牛|豬|羊|辣|海鮮|生食|生魚片|香菜)肉?|不能吃辣|(?:海鮮|蝦蟹?|堅果|花生|牛奶|乳糖|麩質|蛋|花粉)過敏|輪椅|推車|嬰兒車|暈[車船機]|懼高|怕高|(?:膝蓋|腳|腰)(?:不好|不方便|受傷|開刀)|行動不便|不能走太(?:多路|久|遠)|走不(?:遠|久|動)|懷孕|孕婦/g;
const KIN: [string, RegExp][] = [
  ['另一半', /另一半|老公|老婆(?!餅)|太太|先生|[男女]朋?友|未婚[夫妻]|夫妻|情侶|[兩倆]口子?|蜜月|結婚紀念|[週周]年紀念/g], ['小孩', /小孩|孩子|小朋友|兒子|女兒|寶寶|幼兒|嬰兒|親子|(?<!\d)(?:\d|1[0-2]|[一二兩三四五六七八九十])歲/g], ['長輩', /爸爸?媽媽?|父母親?|爸爸|媽媽|(?<=[帶跟和陪]我?)[爸媽]|長輩|阿[公嬤]|爺爺|奶奶|外[公婆]|公婆|岳父母?|岳母|老人家|長者/g],
  ['朋友', /(?<![小女男])朋友們?(?!結婚|推薦|介紹|說|家|的)|好友|同學|閨[蜜密]|[姊姐]妹|兄弟|死黨|室友/g], ['同事', /同事|(?<!百貨|航空|租車|客運|貿易)公司|員工旅遊|員旅|部門/g], ['家人', /家人|全家(?!便利|超商)|家族|家庭|(?<=[我咱]們)一家(?!店)|一家(?=[子老大])|親戚|哥哥|[姊姐]{2}|弟弟|妹妹/g],
];

/** 前面的先看：「不要太趕也不要太鬆」是剛好，「不要太緊湊」是輕鬆，剩下的才是緊湊 */
const PACES: [string, RegExp][] = [
  ['剛好', /不(?:要|想)?太(?:趕|緊湊?|滿).{0,6}不(?:要|想)?太(?:輕?鬆|慢|無聊)|步調(?:剛好|適中|普通|一般|正常|中等)|不快不慢/],
  ['輕鬆', /不(?:要|想|用|能|必|會)?排?得?太?(?:趕|緊湊?|滿|累|操)|別排?得?太?(?:趕|緊湊?|滿|累)|步調[要想]?放?慢(?:一?點)?|慢(?:慢來?|一點|活|遊|步調)|輕鬆(?:一?點)?|悠[閒哉]|放[鬆空]|鬆一點|睡到自然醒|耍廢|度假|佛系/],
  ['緊湊', /緊湊(?:一?點)?|緊一點|充實|排好?排?滿|[塞排]?滿一點|塞滿|特種兵|多跑幾[個站]|跑好跑滿|越多越好/],
];

/** 從一句話（或好幾句接起來）裡聽出已經講了什麼 */
export function hear(text: string, today: string): Heard {
  // 貼上來的東西可能很長、中間一大段空白，不收短的話比對起來會卡住
  let s = text.slice(0, 3000).normalize('NFKC').replace(/\s+/g, ' '); const h: Heard = {}, y = +today.slice(0, 4), whole = s;
  /** 認得的拿掉，剩下的最後看是不是地名。補一個逗號，前後兩個詞才不會黏在一起 */
  const take = (r: RegExp) => { const m = r.exec(s); if (m) s = `${s.slice(0, m.index)},${s.slice(m.index + m[0].length)}`; return m; };
  const iso = (m: string, d: string, at?: number) => { const x = `-${two(num(m))}-${two(num(d))}`, a = `${at ?? y}${x}`; return engine.isISODate(a) && (at || a >= today) ? a : !at && engine.isISODate(`${y + 1}${x}`) ? `${y + 1}${x}` : ''; };

  // 哪天走：3/12、3 月 12 日到 14 日、下週五、明天、3 月、過年
  const next = /明年/.test(s) ? y + 1 : undefined; take(/明年|今年/);
  const f = FULL.exec(s), m = f ?? MD.exec(s), day1 = f ? iso(f[2], f[3], +f[1]) : m ? iso(m[1], m[2], next) : '';
  if (m && day1) {
    const after = s.slice(m.index + m[0].length), t = TILL.exec(after), end = t ? iso(t[1] ?? String(+day1.slice(5, 7)), t[2], +day1.slice(0, 4)) : '', n = end ? engine.daysBetween(day1, end) + 1 : 0;
    h.start = day1; if (n > 1 && n <= 40) h.days = n; s = `${s.slice(0, m.index)},${n > 1 ? after.slice(t![0].length) : after}`;
  }
  if (!h.start) {
    const at = take(re(`(下個?|這個?|本)?月?\\s*(?<![\\d一二三四五六七八九十月])${DAY}\\s*號(?!公路|線|道)`)); if (at) { const d = two(num(at[2])), nxt = engine.addDays(`${today.slice(0, 7)}-28`, 5).slice(0, 7), a = `${today.slice(0, 7)}-${d}`, b = `${nxt}-${d}`, x = !/^下/.test(at[1] ?? '') && a >= today ? a : b; if (engine.isISODate(x)) h.start = x; }
    const r = h.start ? null : take(/(大後天|後天|明天)(?!再)/), late = r || h.start ? null : take(re(`${N}\\s*天[後后]`)); if (r) h.start = engine.addDays(today, { 明天: 1, 後天: 2, 大後天: 3 }[r[1]]!); else if (late && num(late[1]) > 0) h.start = engine.addDays(today, num(late[1]));
    const w = h.start ? null : take(re(`(下下|下|這|本)個?${WK}([一二三四五六日天末])${SPAN}?`)) ?? take(re(`(?<![每第])()${WK}([一二三四五六日天])(?:${SPAN}(?=\\s*(?:去|出發|玩|想去|要去|到))|(?<=[四五六])${SPAN}(?=\\s*(?:$|[,、。]))|(?=\\s*${NOON}\\s*(?:就|要|想)?\\s*(?:出發|去|走|飛|到(?!${WK}|[一二三四五六日天]))))`));
    if (w) {
      const at = '一二三四五六日天末'.indexOf(w[2]), k = at === 8 ? 5 : Math.min(at, 6), mon = engine.addDays(today, -dow(today)), d = engine.addDays(mon, k + 7 * ({ 下下: 2, 下: 1 }[w[1]] ?? 0)), sun = w[4] ?? w[6], till = w[3] ?? w[5], to = sun ? 6 : till ? Math.min('一二三四五六日天'.indexOf(till), 6) : -1;
      h.start = d < today ? (at === 8 && dow(today) === 6 ? today : engine.addDays(d, 7)) : d; if (at === 8) h.days = 2; else if (to >= 0) h.days = ((to - k + 7) % 7) + 1;
    }
  }
  // 講回來那天，也是在講幾天：3/15 回來、8 號回來、週日回來
  if (h.start && !h.days) {
    const day = h.start, b = take(re(`(?:(?:20\\d\\d\\s*[年/]\\s*)?${MON}\\s*[月/]\\s*${DAY}\\s*(?:日|號)?|${DAY}\\s*號|(下)?個?${WK}([一二三四五六日天]))${BACK}`)); let end = '';
    if (b?.[2]) { const d = iso(b[1], b[2], +day.slice(0, 4)); end = d < day ? iso(b[1], b[2], +day.slice(0, 4) + 1) : d; }
    else if (b?.[3]) { const d = two(num(b[3])), a = `${day.slice(0, 7)}-${d}`; end = a >= day ? a : `${engine.addDays(`${day.slice(0, 7)}-28`, 5).slice(0, 7)}-${d}`; }
    else if (b) { const k = Math.min('一二三四五六日天'.indexOf(b[5]), 6); end = b[4] ? engine.addDays(today, 7 - dow(today) + k) : engine.addDays(day, (k - dow(day) + 7) % 7); }
    const n = engine.isISODate(end) ? engine.daysBetween(day, end) + 1 : 0; if (n > 0 && n <= 40) h.days = n;
  }
  if (!h.start) {
    const wk = take(re(`(下下|下|這|本)個?${WK}`)), mo = wk ? null : take(re(`(?<![\\d個/])${MON}(?:\\s*[/、,到~-]\\s*${MON})?\\s*月(?!\\d)\\s*(初|中(?!部)旬?|底)?份?`)), nm = wk || mo ? null : take(/(下個?|這個?|本)?月(初|中旬?|底)|(下個?|這個?|本)月/), now = +today.slice(5, 7), part = (x = '') => x.slice(0, 1);
    if (wk) h.when = `${wk[1] === '本' ? '這' : wk[1]}週`; else if (mo) h.when = `${num(mo[1])} 月${part(mo[3])}`; else if (nm) h.when = `${/^下/.test(nm[0]) ? (now % 12) + 1 : now} 月${part(nm[2])}`;
    else { const e = FEASTS.find(x => x[1].test(s)); if (e) { take(e[1]); h.when = e[0]; } else if (take(/暑假/)) h.when = now === 7 || now === 8 ? `${now} 月` : '7 月'; else if (take(/寒假/)) h.when = '1 月底'; }
  } else FEASTS.forEach(e => take(e[1]));

  // 預算要在人數前面：「一個人一萬」說的不是只有一個人去
  const cash = '(?:\\d[\\d,.]*\\s*(?:萬|千|k)?|[一二兩三四五六七八九十]+[百千萬][一二三四五六七八九百千萬]*)\\s*(?:元|塊|台幣)?\\s*(?:以內|以下|左右|內)?';
  const b = take(re(`預算\\s*((?:大概|大約|約|抓|是|一個人|一人|每個?人|總共|全部|\\s)*${cash})`, 'iu')) ?? take(re(`((?:一個人|一人|每個?人)\\s*(?:大概|大約|約|抓)?\\s*(?:\\d[\\d,.]*\\s*(?:萬|千|k)|\\d{4,}|[一二兩三四五六七八九十]+[百千萬]+)\\s*(?:元|塊|台幣)?\\s*(?:以內|以下|左右|內)?)`, 'iu'));
  const c = b ? null : re(`預算([^,。]{1,8}?)(${cash})`, 'iu').exec(s); if (c) s = s.replace(c[0], `,${c[1]},`);
  if (b ?? c) h.budget = (b?.[1] ?? c![2]).replace(/\s+/g, ' ').trim(); else if (take(/省錢|省一點|小資|窮遊|便宜一?點|平價|背包客|預算(?:不多|有限|不高)/)) h.budget = '省一點'; else if (take(/不計預算|預算(?:不是問題|無上限|充足)|奢華|豪華|五星級?|住好一?點|吃好住好/)) h.budget = '吃好住好';

  // 幾天。第三天、前兩天、三到四天都不是
  s = s.replace(re(`(?:第|前|後|每|提前)\\s*${N}\\s*(?:天|日|晚)|${N}\\s*(?:-|~|到|或|、)\\s*${N}\\s*(?:天|日)`, 'gu'), ' ');
  if (!h.days) {
    const nights = take(re(`${N}\\s*[天日]\\s*${N}\\s*[夜晚泊]`)), wk = nights ? null : take(re(`(?<![下上這本第每])${N}\\s*個?${WK}(?![一二三四五六日天末年])`));
    if (nights) h.days = num(nights[1]); else if (wk) h.days = num(wk[1]) * 7;
    else {
      let sum = 0; for (let k; (k = take(re(`${N}\\s*(?:天(?![氣后後前內])|日(?:遊|游)?(?![本幣圓元出])|d(?:ays?)?\\b(?:\\s*\\d+\\s*n(?:ights?)?\\b)?|d\\d+n\\b)`, 'iu'))); ) sum += num(k[1]);
      if (!sum) { const k = take(re(`${N}\\s*(?:個晚上|晚|夜|泊)`)); if (k) sum = num(k[1]) + 1; } if (!sum && take(/半[天日]遊?|當[天日]來回/)) sum = 1; if (sum) h.days = sum;
    }
    if (!h.days && take(/週末|周末/)) h.days = 2; if (!(h.days! > 0 && h.days! <= 40)) delete h.days;
  }

  // 幾個人、跟誰
  const who = new Set<string>(); let n: number | undefined;
  const fam = take(re(`${N}\\s*大\\s*${N}\\s*小`)) ?? take(re(`${N}\\s*(?:個|位)?\\s*大人\\s*[、,和跟加+]?\\s*${N}\\s*(?:個|位)?\\s*(?:小孩|孩子|小朋友|幼兒|寶寶|嬰兒)`)), home = fam ? null : take(re(`(?:一家|全家|[我咱]們?家|家裡)\\s*${N}\\s*(?:口|個?人)|${N}\\s*口(?:之家|人)`)), pals = fam ?? home ? null : take(re(`(?:跟|和|與|約|找)\\s*${N}\\s*(?:個|位)\\s*(?=朋友|同學|同事|閨[蜜密]|好友)`));
  if (fam) { n = num(fam[1]) + num(fam[2]); who.add('小孩'); } else if (home) { n = num(home[1] ?? home[2]); who.add('家人'); } else if (pals) n = num(pals[1]) + 1;
  else if (take(/(?:我?自己|我)?一個人(?!\s*[\d一二兩三四五六七八九十])|獨自|獨旅|(?:我|就)自己(?:去|玩)?|(?<![他她]們?|爸媽?|媽媽?|父母|長輩|小孩|孩子|朋友)自己(?:去|玩)|\bsolo\b/i)) { n = 1; who.add('自己'); }
  else { const p = take(re(`(?<!第)${N}\\s*(?:個|位|名)?\\s*(?:大人|人|[女男]生)(?![房座床份分間出平])|[我咱]們\\s*${N}\\s*[個位](?!\\s*[天月禮])|(?<!第)${N}\\s*位`)); if (p) n = num(p[1] ?? p[2] ?? p[3]); }
  const kids = n === undefined ? re(`${N}\\s*(?:個|位)\\s*(?:小孩|孩子|小朋友|兒子|女兒|寶寶)`).exec(s) : null;
  for (const [k, r] of KIN) if (r.test(s)) { who.add(k); s = s.replace(r, ' '); } else r.lastIndex = 0;
  if (n === undefined && who.has('另一半') && (who.size === 1 || (kids && who.size === 2))) n = 2 + (kids ? num(kids[1]) : 0); if (n! > 0 && n! < 100) h.people = n; if (who.size) h.who = h.people === 1 ? ['自己'] : WHO.filter(w => who.has(w));

  const pace = PACES.find(p => p[1].test(s)); if (pace) h.pace = pace[0]; for (const p of PACES) s = s.replace(new RegExp(p[1], 'g'), ','); take(/步調/);

  // 從哪出發、怎麼移動
  const out = take(re(`從?\\s*(${CITY})[市縣]?\\s*出發`)) ?? take(re('從\\s*((?!早|下午|晚|今|明|後|週|周|這)[\\p{Script=Han}]{2,8}?)\\s*出發')) ?? take(re(`從\\s*(${CITY})[市縣]?(?=\\s*(?:搭|坐|開|騎|過|去|到|飛|自駕|出))`)); if (out) h.from = out[1]; take(/出發/);
  const rides: [string, RegExp][] = [['大眾運輸', /(?:不(?:會|想|要|用|必|能|需要?|打算)?|沒有?|免)(?:自己)?(?:開車|自駕|租車|車)|大眾(?:運輸|交通)工?具?|公車|捷運|地鐵|電車/], ['機車', /租(?:機車|摩托車)|騎(?:機車|摩托車|車)|機車/], ['租車', /租(?:一?台)?車(?:自駕)?/], ['包車', /包車|計程車|小黃/], ['開車', /(?:自己)?開車|自駕|自己開/]];
  for (const [k, r] of rides) if (!h.ride && take(r)) h.ride = k;

  const care = uniq(whole.match(CARE) ?? []), like = LIKES.filter(([, r]) => r.test(whole)).map(x => x[0]); if (care.length) h.care = care; if (like.length) h.like = like; s = s.replace(CARE, ' ').replace(THEME, ' ');

  // 去哪：先看「去…玩」，再看開頭那個詞；都不像地名，但還有認不得的字，就當他講過了
  const stop = '(?=$|[\\s,.。!?、()]|玩|旅|自由行|走走|散[散步心]|放[鬆空]|逛|[度渡]假|騎|泡|賞|看|吃|喝|拍照|過[年夜節]|住|的|跟|和|之旅|行程|但|可是|不過|還沒|出差|開會|找|自駕)', name = `((?!去|到|往|飛|遊|玩|走|逛|看|吃|住|哪|出|旅|度|個|一|我|想|要|幫|請|打算|準備|可|有[沒什人點]|麻煩|跟|帶|和|全|排|找|規|安排|第|大概|的|好|真|超)[\\p{Script=Han}A-Za-z][\\p{Script=Han}A-Za-z·・]{1,11}?)${stop}`;
  const place = [re(`(?:去|到|飛|往|遊|玩|排|規[劃畫]|安排|逛)\\s*(?:一?[個趟]|一下)?[\\s,]*的?${name}`, 'gu'), re(`^[\\s,]*的?${name}`, 'gu')].flatMap(r => [...s.matchAll(r)].map(x => x[1])).find(x => x.replace(FILL, '') && !/機場|車站|飯店|民宿|公司|學校|哪|什麼/.test(x)), left = (x: string) => x.replace(FILL, '').replace(/[^\p{L}]/gu, '').length;
  // 還有別的字沒看懂（大阪三天、京都兩天），就不要只唸其中一個給他聽
  if (place) h.where = left(s.replace(place, ',')) < 2 ? place : ''; else if (left(s) > 1) h.where = '';
  return h;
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
const pasted = (s: string) => s.length > 240 || s.split('\n').filter(x => x.trim()).length > 4 || /第\s*[2二]\s*天|day\s*2/i.test(s) || (s.match(/\d{1,2}[:：]\d{2}/g)?.length ?? 0) > 2;
const HELLO = /^(?:你好|您好|哈囉|嗨|安安|早安|午安|晚安|在嗎|謝謝|測試|hi|hello|hey|test)/i, TRAVEL = /去|玩|旅[行遊程]|行程|規[劃畫]|安排|排|自由行|環島|度假|出國|出遊|蜜月|露營|走走|散心|出發|trip|travel|itinerary|days?\b/i;
/** 這句是不是要排一趟新的。看不出來的交給模型，它也會先問 */
export function wants(s: string, h: Heard): boolean {
  const t = s.trim(); if (t.length < 2 || pasted(t) || (HELLO.test(t) && t.length < 12) || asking(t) || (!h.days && !h.start && aboutMoney(t))) return false;
  return !!(h.days || h.start || h.when || h.like || h.pace) || TRAVEL.test(t) || (!!h.where && t.length < 15);
}
/** 排之前要先問哪幾題。他說不用問，或只差一點小事（幾個人知道了，只是沒說跟誰），就不要打斷他 */
export function need(s: string, h: Heard): Ask[] { const q = lack(h); return rush(s) || (q.length === 1 && q[0] === 'who' && (h.people || h.who)) ? [] : q; }

/** 去哪、哪天、幾天，加上其他條件 */
const about = (h: Heard, day?: string) => [h.where && (day ? `去${h.where}` : h.where), h.start ? short(h.start) + (day ? '出發' : '') : day ? `${h.when ? `${h.when}去` : '日期還沒定'}，先抓 ${short(day)}出發` : h.when, h.days && `${h.days} 天`, ...facts(h)].filter((x): x is string => !!x);
/** 已經聽到的，讓他看一眼有沒有聽錯 */
export const gist = (h: Heard) => about(h);
/** 填完那張卡，替他說出來的那句話。day 是最後要用的出發日 */
export const says = (h: Heard, day: string) => [h.where === undefined && '地點你推薦', ...about(h, day)].filter(Boolean).join('，') + '。' + (h.days && h.people && h.pace ? '' : '其他你決定。');
/** 開始排之前先記進行程的：條件和出發日。沒挑日子就先抓一天 */
export function settle(h: Heard, today: string): Op[] { const { where, start, when, guess, ...b } = h; return [{ set: 'brief', value: { ...b, ...(!start && { guess: true }) } }, { set: 'startDate', value: start ?? propose(h, today) }]; }
/** 後來說的蓋過前面說的 */
export function merge(a: Heard, b: Heard): Heard {
  const x: Heard = { ...a, ...b }, both = (k: 'like' | 'care') => { if (a[k] && b[k]) x[k] = uniq([...a[k], ...b[k]]); }; both('like'); both('care');
  if (!b.where && a.where) x.where = a.where; if (b.start) delete x.when; else if (b.when) delete x.start; return x;
}

/** 只動到某一天、某一站的話，不是整趟的條件變了 */
const PART = new RegExp(`第\\s*${N}\\s*[天站晚]|day\\s*\\d|這[天站晚]|那[天站晚]|當天|早上|上午|中午|下午|傍晚|晚上|這[家間]|「|針對`, 'iu');
/** 排好之後又說「改成四個人」「有人吃素」：條件跟著更新，不然過幾輪模型就忘了。沒變就回 null */
export function amend(b: Brief, text: string, today: string): Brief | null {
  if ((asking(text) && !/[改換變]成|改為/.test(text)) || pasted(text) || PART.test(text)) return null;
  const { people, who, pace, from, ride, care } = hear(text, today), x: Brief = { ...b, ...(people && { people }), ...(pace && { pace }), ...(from && { from }), ...(ride && { ride }), ...(care && { care: uniq([...(b.care ?? []), ...care]) }) };
  // 「我朋友說台南好玩」不是朋友要去。「爸媽也要去」是多了誰，「改成跟朋友去」是換人
  if (who?.includes('自己')) x.who = who; else if (who && /跟|和|與|帶|陪|加|多|一起|同行|也[要會]?去|改|換|變|有/.test(text)) { const keep = /[改換變]成?\s*(?:跟|和|與|帶)/.test(text) ? [] : b.who ?? []; x.who = WHO.filter(w => w !== '自己' && (who.includes(w) || keep.includes(w))); }
  const y = trimBrief(x)!; return JSON.stringify(y) === JSON.stringify(trimBrief(b)) ? null : y;
}

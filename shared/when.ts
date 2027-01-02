// 句子裡寫到的日子：「3/5 早上八點取車」「3/12（五）」「3 月 12 日到 14 日」。
// 出發日改了，講這一趟的要跟著換，不然照著待辦去訂，就訂錯天了。講外面的事（燈會到 3/21、3/13 停駛）不能換，換了就變成假的。
// 主機和每一台都各自算一次，答案要一樣，所以只看傳進來的行程，不看今天幾號。
import { engine } from './engine.ts';
import type { Op, Trip } from './trip.ts';
import { count, PROSE } from './words.ts';

type Obj = Record<string, any>;
const { addDays, daysBetween, isISODate } = engine, WEEK = '日一二三四五六', EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const num = (x: string) => (/\d/.test(x) ? +x : count(x)), two = (x: string) => String(num(x)).padStart(2, '0'), weekOf = (d: string) => engine.weekdayIndex(d)!, weekAt = (x: string) => WEEK.indexOf(x.replace('天', '日'));

// —— 認出日子 ——
const CN = '[一二三四五六七八九十]', DIGIT = '一二三四五六七八九', zh = (x: number) => (x > 19 ? DIGIT[Math.floor(x / 10) - 1] : '') + (x > 9 ? '十' : '') + (DIGIT[(x % 10) - 1] ?? '');
/** 「12 日」的日。「3/12 日落」「3/12 日本放假」的不是 */
const SUN = '日(?![落圓元幣]|遊(?![行客])|本(?!來)|照(?!常)|出(?![發國門境遊差]))';
/** 3/12、03/12、2027/3/12、2027-03-12、3 月 12 日、三月十二日 */
const DATE = `(?:(\\d{4})(-|/| ?年 ?))?(\\d{1,2}|(?<!${CN})${CN}{1,2})(-|/| ?月 ?)(\\d{1,2}|${CN}{1,3})( ?(?:${SUN}|號))?`;
/** 只寫幾號的：「13 號早上」「15 日回來」「12 號到 14 號」。路名、出口、登機門也寫幾號，後面接得上他那天做什麼才算 */
const SPAN = '[、~～–—到至和跟及或與-]', ONLY = `(?<!\\d ?[日號]? ?${SPAN} ?|[第路街道巷弄段線樓月] ?)(\\d{1,2}|(?<!${CN})${CN}{1,3})( ?(?:${SUN}|號))(?= ?(?:早上|一早|上午|中午|下午|傍晚|晚上|晚間|清晨|凌晨|半夜|當天|那[天晚]|出發|啟程|[去回]程|抵達|入住|退房|[取還領交]車|集合|[（(](?:週|星期|禮拜)?[日天一二三四五六][）)]|[去回](?:$|[^收\\d ])|到(?:$|[^\\d達 ])|搭(?!乘?[處口])[^\\d ]|${SPAN} ?\\d{1,2} ?[日號](?! ?(?:[線碼門館車桌店房出月倉球櫃]|登[機船]|公車|候車))|的(?:[早午晚]餐|行程|票|飯店|住宿|房|班機|高鐵|火車)))`;
const HEAD = new RegExp(`(?<![\\w./:=&?%#-])(?:${DATE}|${ONLY})`, 'g'), NEXT = new RegExp(DATE, 'y');
/** 「3/12、13」「3/12 到 3/14」中間的字 */
const JOIN = / ?(?:[、~～–—-]|[到至和與跟及或]) ?/y;
/** 後面那一個只寫了幾號。「3/12、13 個朋友」「3/12、13 點」不是 */
const LONE = new RegExp(`(\\d{1,2}|[一二三四五六七八九十]{1,3}(?= ?[日號]))( ?${SUN}| ?號(?![線碼門館車桌店房出月])|(?! ?(?:[個位人名間家天張份元塊折成歲樓點時分秒小公度萬千百次場班站件杯碗道條台臺部輛級頁組線路月年大種樣包瓶片層排款]|晚(?![上餐間])|[日號\\d:：/.%‰°℃a-zA-Z])))`, 'y');
/** 日子後面寫的星期幾。沒加括號的要對得上才是在講它，「3/12 週一休」不是 */
const DAY = / ?[（(](?:週|星期|禮拜)?([日天一二三四五六])[）)]| ?[（(](Sun|Mon|Tue|Wed|Thu|Fri|Sat)\.?[）)]| ?(?:是 ?)?(?:週|星期|禮拜)([日天一二三四五六])| ?[（(]([月火水木金土])[）)]/y, JA = '日月火水木金土';
/** 長得像日子，其實是幾號出口、幾分、幾樓、幾成的人，還有 7/11 那家店 */
const ODD = /^ ?(?:號|分(?![店批開頭別])|[折樓倍杯]|價(?![格位錢差])|人份|顆星|路公車|航廈|月台|F\b|日(?:遊(?![行客])|[票券])|的(?:人|機率|機會|比例))/, STORE = /^ ?(?:ibon|門市|超商|便利|分店|店)/i;

/** 一個日子寫在哪裡。年、月、日和它們後面的字照原本的留著，寫回去才會是同一種寫法 */
interface Part { at: number; /** 日子寫到哪裡，後面是星期幾 */ mid: number; end: number; iso: string; y?: string; ya?: string; m?: string; ma?: string; d: string; da: string; /** 寫星期幾的那個字，照 as 那種寫法換 */ w?: { at: number; text: string; i: number; as: string | string[] } }
/** 沒寫年的，就是離 near 最近的那一年。沒有這一天是空字串 */
const dated = (y: string | undefined, m: string, d: string, near: string) => { const [Y, M, D] = near.split('-').map(Number), iso = `${y ?? Y - Math.trunc(((num(m) - M) * 31 + num(d) - D) / 187)}-${two(m)}-${two(d)}`; return isISODate(iso) ? iso : ''; };
/** 只寫幾號的，是出發前一週算起最近的那一個 */
const nth = (d: string, near: string) => { const a = addDays(near, -7); return [a, addDays(a.slice(0, 8) + '28', 7)].map(x => x.slice(0, 8) + two(d)).find(x => isISODate(x) && x >= a) ?? ''; };
const stick = (r: RegExp, s: string, at: number) => { r.lastIndex = at; return r.exec(s); };
function weekday(s: string, p: Omit<Part, 'end'>): Part {
  const m = stick(DAY, s, p.mid), text = m ? m[1] ?? m[2] ?? m[3] ?? m[4] : '', as = m?.[2] ? EN : m?.[4] ? JA : WEEK, i = as === WEEK ? weekAt(text) : as.indexOf(text);
  return !m || (m[3] && i !== weekOf(p.iso)) ? { ...p, end: p.mid } : { ...p, end: p.mid + m[0].length, w: { at: p.mid + m[0].lastIndexOf(text), text, i, as } };
}
function full(s: string, r: RegExpExecArray, near: string): Part | null {
  const [all, y, ya, m, ma, d, da = '', only, unit] = r, mid = r.index + all.length, rest = da + s.slice(mid, mid + 8), cn = /[一二三四五六七八九十]/.test(m + d);
  if (only) { const iso = nth(only, near); return iso ? weekday(s, { at: r.index, mid, iso, d: only, da: unit }) : null; }
  if (/^(?:\d|\.\d|\/| ?日(?:遊(?![行客])|[圓元幣]))/.test(rest) || (cn && (!da || !/月/.test(ma) || /\d/.test(m + d))) || (ma === '-' ? ya !== '-' || m.length + d.length < 4 : ma === '/' ? (y && ya !== '/') || ODD.test(rest) || (!y && +m === 7 && +d === 11 && STORE.test(rest)) : y && !/年/.test(ya))) return null;
  const iso = dated(y, m, d, near); return iso ? weekday(s, { at: r.index, mid, iso, y, ya, m, ma, d, da }) : null;
}
/** 連著寫的算一組：「3/12、13」「3/12 到 3/14」 */
function groups(s: string, near: string): Part[][] {
  const out: Part[][] = []; HEAD.lastIndex = 0;
  for (let r; (r = HEAD.exec(s)); ) {
    const g = [full(s, r, near)!]; if (!g[0]) continue;
    for (let j; (j = stick(JOIN, s, g.at(-1)!.end)); ) {
      const was = g.at(-1)!.iso, at = g.at(-1)!.end + j[0].length, f = stick(NEXT, s, at), l = f ? null : stick(LONE, s, at), iso = l ? dated(was.slice(0, 4), was.slice(5, 7), l[1], was) : '';
      const p = f ? full(s, f, was) : l && iso && (g[0].ma || l[2]) ? weekday(s, { at, mid: at + l[0].length, iso, d: l[1], da: l[2] }) : null; if (!p || p.iso <= was) break; g.push(p);
    }
    HEAD.lastIndex = g.at(-1)!.end; if (!/月/.test(g[0].ma ?? '') || g.some(p => p.da)) out.push(g); // 「3 月 12 人」不是日子
  }
  return out;
}
/** 換成別的幾天，寫法不變。只寫幾號的那一個到了下個月，要補上幾月 */
function write(s: string, g: Part[], days: string[]): string {
  let out = '', at = g[0].at, month = '', sep = '';
  g.forEach((p, i) => {
    const [Y, M, D] = days[i].split('-'), n = (x: string) => (!/\d/.test(p.d) ? zh(+x) : p.ma === '-' || p.d[0] === '0' || p.m?.[0] === '0' ? x : String(+x)), k = weekOf(days[i]), w = p.w; sep = p.ma ?? sep;
    out += s.slice(at, p.at) + (p.y ? Y + p.ya : '') + (p.m || (sep && M !== month) ? n(M) + sep : '') + n(D) + p.da + (w ? s.slice(p.mid, w.at) + (w.i === k ? w.text : w.as[k]) + s.slice(w.at + w.text.length, p.end) : ''); month = M; at = p.end;
  });
  return out;
}
/** 換不了、只認得出來的寫法：「Mar 12」「12 Mar」「03.12」。多半是從訂位信貼過來的 */
const FOREIGN = new RegExp(`\\b(${MON.join('|')})[a-z]{0,6}\\.? ?(\\d{1,2})(?![\\d:])|\\b(\\d{1,2}) ?(${MON.join('|')})|(?<![\\d.])(0\\d)\\.([0-3]\\d)(?![\\d.])`, 'gi');
const abroad = (s: string, near: string) => [...s.matchAll(FOREIGN)].map(([, a, b, c, d, m, e]) => dated(undefined, m ?? String(MON.indexOf((a ?? d).toLowerCase()) + 1), b ?? c ?? e, near)).filter(Boolean);
const STOP = /[，。；！？!?;\n]/;
/** 看一個日子，和那一小句在講什麼（日子的地方是 ＠）、連著寫了哪幾天，回要換成哪天。不換就回 undefined */
type To = (day: string, said: string, all: string[]) => string | undefined;
/** 把句子裡的日子換掉。連著寫的有一個不換，就整組不換：「燈會 3/5–3/21」只換一頭會變成別的意思 */
export function redate(s: string, near: string, to: To): string {
  const list = groups(s, near); let out = '', at = 0;
  list.forEach((g, i) => {
    // 同一小句裡還有別的日子，就各管各的：「3/12 去程、3/13 停駛」
    const end = g.at(-1)!.end, left = s.slice(list[i - 1]?.at(-1)!.end ?? 0, g[0].at), right = s.slice(end, list[i + 1]?.[0].at), a = left.split(STOP).at(-1)!, b = right.split(STOP)[0];
    const claim = g.some(p => p.w && s.slice(p.mid, p.w.at).includes('是')), said = (i && a === left ? a.slice(a.lastIndexOf('、') + 1) : a) + (claim ? '＠是假日' : '＠') + (list[i + 1] && b === right ? b.slice(0, b.lastIndexOf('、') + 1 || undefined) : b), all = g.map(p => p.iso), now = all.map(d => to(d, said, all));
    if (now.every(isISODate)) { out += s.slice(at, g[0].at) + write(s, g, now); at = end; }
  });
  return out + s.slice(at);
}

// —— 講的是這一趟，還是外面的事 ——
/** 日子後面、動作前面會夾的字：「3/5 早上八點」取車、「3/14 18:40 的」高鐵 */
const AMID = '(?:[ 的]|早上|上午|中午|下午|傍晚|晚上|晚間|深夜|半夜|凌晨|清晨|一早|大?約|左右|前後|[那當]天|[是要會就先再在從由搭坐]|(?:\\d{1,2}[:：]\\d{2}|(?:\\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?點(?:半|整|\\d{1,2} ?分)?)(?: ?以?[前後])?)', SINCE = '(?:起(?![飛床用住玩租待搬連])|開始|(?:以?後|之後)(?!再))', NOT = '(?! ?(?:以?前|之前|起(?![飛床])|開始|截止))';
/** 他那天要做的事。日子後面接「前」「起」的是期限，不算 */
const AFTER = new RegExp(`＠${NOT}${AMID}{0,8}(?:[去回]程|出發|啟程|[取還領交]車|入住|退房|登機|起飛|抵達|降落|落地|[入出]境|轉機|報到|集合|[回返][台國家程來]|時段|場次|場(?![所地館])|高鐵|台鐵|火車|[飛客]機|班機|航班|船班|住(?![宿戶民家])|[兩一二三四五六七八九十\\d] ?晚(?![上餐間])|還(?=$|[ ，。；、）)])|check[- ]?(?:in|out))|＠[^＠]*(?:[要先得](?:先|提[前早])?去?(?:訂|預約|搶|買|換|辦|領|寄|收|帶)|如果|的話|萬一|要是)`, 'i');
/** 講得沒那麼死的：「3/13 晚上看夜景」「3/14 中午在名護吃飯」「3/14 的票」。外面有事的那一句不算 */
const ROAM = new RegExp(`＠${NOT}${AMID}{0,8}(?:去(?![的過年世哪])|看(?:夜景|夕陽|日[出落]|海|風景|星星)|吃(?![不得到])|逛|玩(?!具)|參觀(?!人)|泡湯|爬山|賞[花櫻楓鯨鳥月](?![人客名季期])|在[^＠，。；]{1,8}?(?:吃|買|搭|集合|會合|逛|玩|拍照|過夜)|把[^＠，。；]{1,8}?[收寄帶存放充印還])|＠ ?的(?:(?:票|房|住宿|飯店)(?!價)|[早午晚]餐|行程|班機|高鐵)`);
const BEFORE = new RegExp(`(?:(?:[去回]程|出發日?|啟程|[取還領交]車|入住|退房|登機|起飛|抵達|[回返][台國家]|訂|預約|搶|買|住) ?(?:日期?|時間|[是在])?[：:]?|check[- ]?(?:in|out)|(?:第 ?(?:\\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?|最後一|頭一)[天晚] ?[（(：:]?|\\b(?:day|d) ?\\d{1,2} ?[（(：:]?) ?＠${NOT}`, 'i');
const doing = (said: string) => AFTER.test(said) || BEFORE.test(said);
/** 外面的事，不會因為他改天去就跟著改 */
const WORLD = /休[館息業園市假]|[公店]休|停[駛業辦航開班電水]|閉[館園]|封[路街閉山園館橋]|放水|施工|整修|完工|遊行|管制|罷工|颱風|國定假日|補[班假]|連假|黃金週|[寒暑放]假|開學|[燈花]季|燈[會節]|花[期況]|[櫻梅桃荷]花|楓|[滿盛]開|祭|[慶盛]典|典禮|廟會|繞境|市集|[特會個畫書車具漫]展|展[覽出期]|週年慶|演唱會|音樂[會節]|馬拉松|煙火|比賽|開[賣幕放始]|漲價|調[漲整]|優惠|特價|折(?!返)|免(?:費(?!取消|改)|[收手])|補助|截止|剛好|[碰遇][到上]|適逢|月份?的|賣[完光]|完售|售[完罄]|額滿|客滿|訂滿|滿[房座]|只?剩|[漲退滿乾大小]潮|潮[汐位]|日[出落][^＠，。；\d]{0,4}\d|[球決初]賽|[棒籃足]球|表演|舞台劇|話劇|音樂劇|[日月][環全]?食|流星|首映|生日|紀念日|[婚喪典]禮|喜[宴酒]|上[班課]|開會|[考面]試|(?<![季細環關情調禮])節(?![目省約奏能電氣])|元旦|跨年|除夕|過年|清明|端午|中秋|聖誕|[春秋]分/;
/** 說的是那裡那天有什麼、開到幾點，不是他要做什麼：「3/13 晚上公園有露天電影」「3/14 看五月天」 */
const THERE = new RegExp(`(?<!沒)有(?!沒有|[空點事時機]|一[點些起天])|(?<!有)沒(?:開|營業|有(?!安?排|行程|要|訂))|都是|不能|禁止|營業|打烊|＠${AMID}{0,8}看(?!夜景|夕陽|日[出落]|海|風景|星星|天氣|預報|一下)`);
/** 那一天本來就是那樣：「3/13 是週末」「3/13 國際通人很多」。換到星期三就不是了 */
const CLAIM = /人潮|人[會很最比較蠻超]*[多少擠]|塞車|車[會很最比較]*多|擁擠|房價|(?:週末|平日|假日)[^＠，。；]{0,2}＠|＠ ?[是為逢遇]?[到上]? ?(?:週末|平日|[例連]?假日)/;
/** 已經發生的、寫著哪天查的。是哪一天跟他哪天去沒有關係 */
const PAST = /＠ ?查|查[於自證]?＠|確認過|更新|公[布告]|宣[布告]|截至|為止|統計|新開|剛開|開店|搬[到家遷]|改[名版建裝]|啟用|通車/;
const LATER = new RegExp(`＠ ?${SINCE}`);
/** 那幾天的天氣。「下雨的話」是他的打算，不是預報 */
const COLD = /^(?!.*(?:如果|的話|萬一|要是|決定)).*(?:[°℃]|\d ?度(?!假)|預報(?:會|說|是)|會(?:下雨|變天|放晴))/, SKY = /^(?!.*(?:如果|的話|萬一|要是|看天氣|決定)).*(?:天氣|氣溫|[晴雨陰]|[°℃])/;
/** 已經訂好的。要改期得他自己去改，寫的日子不能動。「訂好了再…」是還沒訂 */
const BOOKED = /已經?[訂買約付購預搶劃](?![^，。；]{0,2}[滿完光空])|[訂買約付購搶劃][好到妥]?了(?!就|再|以?後|之後|的話|沒|嗎)/;
/** 他說改好期了，那一小句的日子也不跟著換：「3/13 停駛，已經訂好 3/14 的船票」改的是船票。自己就是訂好的那一句才換：「已經訂好 3/13 的演唱會」 */
const fixed = (said: string) => !BOOKED.test(said) && (WORLD.test(said) || /沒(?:開|營業|有)|不能|禁止|打烊/.test(said));
/** 從去的那天算的：「護照效期要到 2027/9/12 以後」「出發前一週（3/5）再確認」「提早兩週（2/26）訂」 */
const VALID = /效期.{0,3}(?:要|至少|得|須)|出發前[^＠]{0,6}＠|(?:(?:前|提[早前]) ?(?:\d{1,3}|[一二兩三四五六七八九十半]{1,3}) ?(?:天|日|週|個?星期|個?禮拜)|(?:\d{1,3}|[一二兩三四五六七八九十半]{1,3}) ?(?:天|日|週|個?星期|個?禮拜)前)[^＠，。；]{0,3}[（(] ?＠/,
  /** 照月份算的，不是固定幾天：「乘車日前一個月（2/12）開賣」，四月二十一號的票是 3/21 */ MONTHLY = /前 ?(?:\d|[一兩二三四五六]) ?個月|(?:\d|[一兩二三四五六]) ?個月 ?以?前/, /** 出發前要辦好的事：「3/1 前要先填好」 */ DUE = /＠ ?(?:以?前|之前)(?:就|都|一定)?(?:[要先得]|記得|[訂買填辦換領]好)/;
/** 單獨寫的星期幾：「週六下午場」。「每週六」「週一休」「週四到週日」講的是幾點開，不是哪一天去 */
const ALONE = /(?<!(?:週|星期|禮拜)[日天一二三四五六] ?[、和或跟到至~～–-] ?)(?<![每逢]|[\d日號] ?(?:是 ?)?)(週|星期|禮拜)([日天一二三四五六])(?= ?(?:早上|上午|中午|下午|傍晚|晚上|清晨|凌晨|[早午晚][場餐]|\d{1,2} ?[:：點]|[去回]程|出發|[回返][台國家來]|入住|退房|[取還]車|那[天場晚]|的(?:票|位子|場|班次|高鐵|飛機|火車)))/g;
const RULE = /每|[公店]休|休[館息]|固定|營業|打烊|[才都會]開|最|通常|多半|平常/;

/** 一份行程最多看幾個字、幾句、幾個日子。三、四天的兩三千字、一百多句、不到十個日子，排滿一個月也才兩萬字。有人塞滿日子，改一次出發日就要算半秒，主機上的人都在等 */
const CHARS = 50_000, LINES = 3000, DATES = 300;
/** 還能不能看。數的是寫了幾個日子，不是看了幾次：改第二次出發日，每一句要多算一遍，不能因為這樣就漏掉後面幾天 */
const meter = () => { let chars = CHARS, lines = LINES, dates = DATES; const n = (s: string, r: RegExp) => s.match(r)?.length ?? 0; return (s: string) => (chars -= s.length) >= 0 && (lines -= 1 + n(s, /[。\n]/g)) >= 0 && (dates -= n(s, /[\d一二三四五六七八九十] ?[/月-] ?[\d一二三四五六七八九十]|(?<![月/] ?\d{0,2})\d ?[日號]/g)) >= 0; };
/** 這一趟的每一天。還沒排滿的，照說好的天數算 */
const trip = (t: Trip) => Array.from({ length: Math.max(t.days.length, t.goal ?? 1) }, (_, i) => addDays(t.startDate!, i));
/** 一個日子在這一趟之前是 -1、之後是 1，就是這幾天是 0。前一天收行李、半夜才到家的那一天也算在裡面 */
const side = (d: string, [a, ...x]: string[]) => (d < a ? -1 : d > (x.at(-1) ?? a) ? 1 : 0), near = (days: string[]) => { const x = [addDays(days[0], -1), addDays(days.at(-1)!, 1)]; return (d: string) => side(d, x); };
/** 那一天的高鐵、台鐵票哪天開賣：28 天前，週末的跟週五一起。跟 validate.js 的 checkRailOpening 一樣 */
const opening = (d: string) => { const w = weekOf(d); return addDays(d, w === 6 ? -29 : w === 0 ? -30 : -28); };
/** 第幾個月，和 k 個月前的同一天。那個月沒有這一天，就是下個月一號：日本的火車票就是這樣開賣的 */
const nthMonth = (d: string) => +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1, earlier = (d: string, k: number) => { const at = (m: number, day: string) => `${Math.floor(m / 12)}-${two(String((m % 12) + 1))}-${day}`, m = nthMonth(d) - k, x = at(m, d.slice(8)); return isISODate(x) ? x : at(m + 1, '01'); };
/** 查來的：天氣、花季、幾點開、票價。講的是那個時候，日子不能挪 */
const FOUND = new Set(['weather', 'seasonal', 'openingHours', 'closedDays', 'ticketPrice', 'priceRange']);
/** 寫了哪一天的票裡，已經訂好的那幾張。有時候放在待選，說明才寫「已經訂好」 */
const sold = (c: Obj) => isISODate(c.date) && BOOKED.test(c.label + c.note), rides = (t: Trip) => (['booked', 'candidates'] as const).flatMap(k => ((t.transport?.[k] ?? []) as Obj[]).flatMap((c, i) => (c.label && (k === 'booked' ? isISODate(c.date) : sold(c)) ? [{ k, i, c }] : [])));
/** 已經訂好的一張票、一間房，當成一句話來記：「3/12 台北 → 台南」。訂好的票只看它自己寫的哪一天，說明不看 */
const ticket = (c: Obj) => { const d = `${+c.date.slice(5, 7)}/${+c.date.slice(8)}`; return c.label.includes(d) ? c.label : `${d} ${c.label}`; }, bookings = (t: Trip, keep: string[] = []): { s: string; at: string; day?: string }[] => [
  ...(keep.includes('transport') ? [] : rides(t)).map(({ c }) => ({ s: mark(ticket(c)), at: '交通', day: c.date })), ...(keep.includes('hotelAreas') ? [] : t.hotelAreas ?? []).flatMap((a: Obj) => (a.options ?? []).filter((o: Obj) => o.booked === true && o.name).map((o: Obj) => ({ s: mark(o.name), at: '住宿' })))];
/** 一塊行程裡寫給人看的句子，換成 f 說的。found 是查來的那幾格，key 是欄位名，of 是哪一家、哪一項的。說已經訂好的（held）要不要換，它自己看 */
function each(v: Obj, f: (s: string, x: { found: boolean; held: boolean; key: string; of: string }) => string, say = true, found = false, of = ''): void {
  const own = Array.isArray(v) ? of : [v.name, v.label, v.area, v.place].find(x => x && typeof x === 'string') ?? of; for (const [k, x] of Object.entries(v)) {
    const ok = Array.isArray(v) ? say : PROSE.has(k) || FOUND.has(k), old = found || FOUND.has(k);
    if (typeof x === 'string') { if (!ok) continue; const y = f(x, { found: old, held: BOOKED.test(x), key: k, of: own }); if (y !== x) v[k] = y; } else if (x && typeof x === 'object' && x.booked !== true && k !== 'booked') each(x, f, ok, old, own);
  }
}
export const clip = (s: string, n = 40) => { const a = [...s.slice(0, n * 2 + 2)]; return a.length > n ? a.slice(0, n).join('') + '…' : s; };
/** 一句一句看。mark 是那一句的記號：句子本身，太長的只留前面 */
const cut = (s: string) => s.split(/(?<=[。\n])/), mark = (s: string) => clip(s.replace(/[。\s]+$/, '').trimStart(), 120);
const NUM = '(1[0-2]|[1-9]|十[一二]?|[一二三四五六七八九])', PART = '(?:份|[上中下]旬|[初中底末])?';
/** 「三月上旬」「六到九月」「三月底到四月初」。「五月天」「一月一次」「3 月台」不是 */
const MONTH = new RegExp(`(?<![\\d第個])${NUM}(?: ?月${PART})?(?: ?([、和到至~～–-]) ?${NUM})? ?月(?!天|台(?![灣南北中東])|薪|票(?!價)|費|一次| ?(?:\\d{1,2}|${CN}{1,3}) ?[日號])${PART}(?: ?(?:(起(?!價)|才|開始|以?後|之後)|(以?前|之前)))?`, 'g');
/** 一句話講到哪幾個月。since 是「三月起」，until 是「三月底前」 */
const months = (s: string) => [...s.matchAll(MONTH)].map(([, a, j, b, since, until]) => { const x = count(a), y = b ? count(b) : x; return { since: !!since, until: !!until, all: !j || '、和'.includes(j) ? [x, y] : Array.from({ length: ((y - x + 12) % 12) + 1 }, (_, i) => ((x + i - 1) % 12) + 1) }; });
const monthsOf = (days: string[]) => new Set(days.map(d => +d.slice(5, 7)));

/** 日子換過、或有日子沒跟著換的句子，現在寫的 → [照哪一天出發寫的, 原本怎麼寫（沒動就是 null）, 對不上這一趟了嗎]。
 *  對不上的是程式看不出該換還是該拿掉的，要 AI 改寫；他看過說這樣就好，就記成照現在這一天寫的 */
export type Drift = Record<string, [from: string, was: string | null, bad: boolean]>;
/** 還照原本的日子寫的那幾句 */
export const lates = (t: Trip | null): string[] => Object.entries(t?.drift ?? {}).flatMap(([s, [, , bad]]) => (bad ? [s] : []));
/** 那幾句和它們寫在哪裡。只看到「3 月底前無休」，不知道是哪一家。已經訂好的（held）是要去改期，不是把字改掉 */
export function placed(t: Trip | null): { s: string; at: string; held: boolean }[] {
  const left = new Set(lates(t)), out: { s: string; at: string; held: boolean }[] = []; if (!left.size) return out; for (const { s, at } of bookings(t!)) if (left.delete(s)) out.push({ s, at, held: true });
  const see = (v: Obj | undefined, at: string) => { if (v && left.size) each(v, (s, { held, of }) => { for (const x of cut(s)) { const y = mark(x); if (left.delete(y)) out.push({ s: y, at: of ? `${at}「${of}」` : at, held }); } return s; }); };
  for (const [k, v] of Object.entries(blocks(t!))) if (k === 'days') v.forEach((d: Obj, i: number) => see(d, `第 ${i + 1} 天`)); else see(v, WHERE[k]); return out;
}
/** 一句一行，給 AI 看的。預設是要它改的那幾句 */
export const behind = (t: Trip | null, held = false): string[] => placed(t).flatMap(x => (x.held === held ? [`${x.at}：${clip(x.s)}`] : []));
const noted = (t: Trip, s: string) => { const k = t.drift ? mark(s) : ''; return k && Object.hasOwn(t.drift!, k) ? t.drift![k] : undefined; };
/** 照改的時候看的順序：最要緊的在前面，太長看不完的是後面那幾天 */
const WHERE: Record<string, string> = { reminders: '待辦', transport: '交通', preTrip: '行前須知', hotelAreas: '住宿', budget: '預算', tips: '提醒' }, blocks = (t: Trip): Record<string, any> => ({ reminders: t.reminders, transport: t.transport, preTrip: t.preTrip, hotelAreas: t.hotelAreas, budget: t.budget, tips: t.tips, days: t.days });
/** 還在的才留著：改寫過、拿掉的就不用再提醒。太多的留對不上的 */
export function trimDrift(x: unknown, t: Trip): Drift | undefined {
  const had = (x && typeof x === 'object' ? Object.entries(x) : []).filter((e): e is [string, Drift[string]] => { const v = e[1]; return Array.isArray(v) && isISODate(v[0]) && (v[1] === null || (typeof v[1] === 'string' && v[1].length <= 1000)) && typeof v[2] === 'boolean'; }); if (!had.length) return;
  const here = new Set(bookings(t).map(x => x.s)), ok = meter(); let size = 0; each(blocks(t), s => { if (ok(s)) for (const y of cut(s)) here.add(mark(y)); return s; });
  const list = had.filter(([k]) => here.has(k)), keep = new Set([...list].sort((a, b) => +b[1][2] - +a[1][2]).slice(0, DATES).filter(([k, v]) => (size += k.length + (v[1]?.length ?? 0)) < 10_000).map(([k]) => k)); return keep.size ? Object.fromEntries(list.filter(([k]) => keep.has(k)).map(([k, v]) => [k, v.slice(0, 3)])) as Drift : undefined;
}

type Rule = (x: string) => To;
/** 這一句是哪一種：待辦、查來的、已經訂好的，寫在第幾天裡 */
interface How { todo?: boolean; known?: boolean; held?: boolean; day?: number }
const NEVER: Rule = () => () => undefined;
type Lens = ReturnType<typeof lens>;
/** 從 from 出發改成 to 出發，一句話要怎麼換。n 是總共幾天 */
function lens(from: string, to: string, n: number) {
  const by = daysBetween(from, to), move = (d: string) => addDays(d, by), days = Array.from({ length: n }, (_, i) => addDays(from, i)), now = days.map(move), last = days.at(-1)!, at = near(days), old = monthsOf(days), fresh = monthsOf(now), apart = ![...old].some(m => fresh.has(m)), claim = (said: string) => by % 7 !== 0 && CLAIM.test(said), entire = (all: string[]) => all.length > 1 && all[0] === from && all.at(-1) === last;
  /** 「乘車日前一個月（2/12）」：看是哪一天的幾個月前，搬到新的那天的幾個月前 */
  const monthly = (d: string) => { for (const [i, x] of days.entries()) { const k = nthMonth(x) - nthMonth(d); if (k >= 0 && k < 13) for (const n of [k, k + 1]) if (n && earlier(x, n) === d) return earlier(now[i], n); } return undefined; };
  /** 怎麼看都是這一趟的：從出發那天算的、要先辦好的、去程回程的票哪天開賣、「3/14 最後一天」 */
  const sure = (d: string, said: string) => {
    if (d < from && MONTHLY.test(said)) return monthly(d); const x = !/月份?的/.test(said) && /開賣|零點|也就是/.test(said) && [from, last].find(x => opening(x) === d); if (x) return opening(move(x)); if (/開幕|剛開/.test(said)) return;
    const nth = WORLD.test(said) ? null : /＠ ?(?:就?是 ?|[（(] ?)?(?:最後一|第 ?(\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?|day ?(\d{1,2}))([天晚]|(?<=\d)(?!\d))/i.exec(said), no = nth && num(nth[1] ?? nth[2] ?? '0'); return VALID.test(said) || (d < from && DUE.test(said) && !WORLD.test(said)) || (nth && (no ? days[no - 1] === d : d === last || (nth[3] === '晚' && d === days.at(-2)))) ? move(d) : undefined;
  };
  /** 待辦、還沒訂的班次、住哪、預算本來就是為這一趟寫的，講外面的事才不換。due 是這一件的期限、票哪天開賣，換成 next。待辦（errand）的期限到出發前寫的日子，也是要辦的事 */
  const plan = (due = '', next = '', errand = false): Rule => () => (d, said) => {
    if (d === due && !/月份?的/.test(said)) return next; if (claim(said)) return undefined; const act = doing(said), free = ![WORLD, COLD, THERE].some(r => r.test(said));
    return sure(d, said) ?? ((!at(d) && (act || free)) || (errand && d > due && d < from && free && !act && !LATER.test(said)) ? move(d) : undefined);
  };
  /** 其他的要講得出他那天做什麼，才是在講這一趟；同一句的其他幾天跟著換，不要換一半。day 是寫在哪一天裡，寫那一天的就是 */
  const talk = (day = ''): Rule => x => {
    const calm = (d: string, said: string) => !at(d) && !WORLD.test(said) && !SKY.test(said) && !claim(said), does = (said: string) => doing(said) || ROAM.test(said); let mine = false; redate(x, from, (d, said, all) => { mine ||= calm(d, said) && (does(said) || entire(all)); return undefined; });
    return (d, said, all) => sure(d, said) ?? (calm(d, said) && (does(said) || entire(all) || ((mine || d === day) && !RULE.test(said) && !THERE.test(said))) ? move(d) : undefined);
  };
  /** 待辦單獨寫的「週六下午場」。七天以上的行程，星期六不只一個，不猜 */
  const own = by % 7 && n < 8 ? days.map(weekOf) : [], week = (s: string) => (own.length ? s.split(/(?<=[，。；！？\n])/).map(p => (RULE.test(p) ? p : p.replace(ALONE, (all, w, x) => (own.includes(weekAt(x)) ? w + WEEK[(((weekAt(x) + by) % 7) + 7) % 7] : all)))).join('') : s);
  /** 講的是原本那個月。「三月起漲價」往後改還是真的，「三月底前免費」往前改也是 */
  const season = (a: ReturnType<typeof months>) => { const x = apart ? a.filter(m => !(by > 0 ? m.since : m.until)).flatMap(m => m.all) : []; return x.some(m => old.has(m)) && !x.some(m => fresh.has(m)); };
  /** 沒換的那個日子，是不是對不上新的這一趟了。先後不一樣了就對不上：「燈會到 3/21」四月去就看不到了，「3/13 起改收費」過了還是真的。
   *  第一天晚上的煙火，晚一天走就看不到；回來隔天要上班，晚一天走就撞到，這種差一天都算。先後沒變的，講的是他那天、出發前要做的事，一樣對不上：晚一天走，「3/13 中午跟朋友碰面」還在那幾天裡，可是已經不是第二天了。外面的事、查來的（known）沒有關係；寫在第二天（day）裡的「3/13 早上有市集」有，那天不去了。已經訂好的（held）不看講什麼，寫到這一趟的哪一天就要改期：3/13 的演唱會門票，四月去就用不到了 */
  const astray = (d: string, said: string, { known = false, held = false, day = -1 }: How) => {
    const a = at(d), later = LATER.test(said), was = side(d, days), is = side(d, now); if (held) return !a || was !== is; if (!known && d === days[day]) return true; if (was !== is) return !(!was && is < 0 && later); if (a < 0 && /開賣/.test(said)) return !/月份?的/.test(said);
    return a < 1 && !known && !later && ![WORLD, SKY, RULE, CLAIM].some(r => r.test(said)) && (!a || !PAST.test(said));
  };
  /** 換一句。seen 是句子裡有日子、月份，換了沒換都算：「13 號早上」從三月搬到五月，字一樣，日子不一樣。bad 是沒換可是對不上了 */
  const turn = (x: string, rule: Rule, how: How = {}) => {
    const s = how.todo ? week(x) : x, f = rule(s), when = months(s); let seen = when.length > 0 || (!!how.todo && x.search(ALONE) >= 0), bad = season(when), group: string[] = [], whole = true;
    const y = redate(s, from, (d, said, all) => { if (all !== group) { group = all; whole = all.every(a => f(a, said, all)); } seen = true; if (whole) return f(d, said, all); bad ||= by !== 0 && astray(d, said, how); return undefined; });
    if (!how.known) for (const d of abroad(x, from)) if (!at(d)) { seen = true; bad ||= by !== 0; } return { y, seen, bad };
  };
  return { from, days, move, apart, at, plan, talk, turn };
}

/** 出發日要從 t.startDate 改成 to：還沒訂的班次、待辦，和句子裡講這一趟的日子都跟著挪，就地改。已經訂好的不動，讓檢核提醒撞期。
 *  keep 是已經照新的日子寫好的那幾塊：AI 有時候先改待辦、後改出發日。
 *  每一句都從原本的寫法算，記在 t.drift：iPhone 的日期滾輪會一格一格送，經過幾天都要跟一次改到那天一模一樣，改回來也要是原本那一份 */
export function follow(t: Trip, to: string, keep: string[] = []): void {
  const from = t.startDate!, n = trip(t).length, fine = (d: string) => isISODate(addDays(d, n - 1)); if (from === to || !fine(from) || !fine(to)) return;
  const here = lens(from, to, n), ok = meter(), on = (k: string) => (keep.includes(k) ? undefined : t[k]), drift: Drift = {}, made = new Map<string, [Lens, Lens] | null>();
  /** 那天寫的句子，怎麼換成現在這樣、怎麼換到新的那天。一份行程不會從十種日子改過來，再多的就從現在的樣子算 */
  const since = (d: string) => { let x = made.get(d); if (x === undefined && made.size < 10) made.set(d, (x = fine(d) ? [lens(d, from, n), lens(d, to, n)] : null)); return x; };
  /** 這個日子在那時候是哪一天 */
  const back = (d: string, l: Lens) => addDays(d, daysBetween(from, l.from));
  /** 一句一句換。原本的寫法照現在的行程算回來對不上（中間插了一天、那一塊改過），就從現在的樣子算 */
  const go = (s: string, rule: (l: Lens) => Rule, how: How & { sky?: boolean } = {}) => {
    if (!ok(s)) return s; const all = new Map<Lens, Rule>(), by = (l: Lens) => { let r = all.get(l); if (!r) all.set(l, (r = rule(l))); return r; };
    return cut(s).map((x, i) => {
      const e = noted(t, x), ago = e && e[0] !== from && since(e[0]), fits = !!ago && ago[0].turn(e[1] ?? x, by(ago[0]), how).y === x, l = fits ? ago[1] : here, src = fits ? e[1] ?? x : x;
      const { y, seen, bad } = l.turn(src, by(l), how), sky = !!how.sky && !i && !!x.trim(); /* 天氣沒寫日子也要記是哪一天寫的：三月寫的，滾輪經過月底再停到四月，還是三月的天氣 */ if (l.from !== to && (y !== src || seen || sky)) drift[mark(y)] = [l.from, y === src ? null : src, bad || (sky && l.apart)]; return y;
    }).join('');
  };
  if (t.title) t.title = redate(t.title, from, (d, said, all) => (!WORLD.test(said) && (all.length > 1 ? all[0] === from && all.at(-1) === here.days.at(-1) : d === from) ? here.move(d) : undefined));
  for (const r of on('reminders') ?? []) {
    const item: string = r.item ?? ''; if (BOOKED.test(item)) { go(item, () => NEVER, { held: true }); continue; } const ride = r.date ?? from, lead = r.leadDays ?? 0, open = addDays(ride, -lead), rail = !!r.opens && /[高台臺]鐵/.test(item) && open === opening(ride), ago = MONTHLY.test(item) && (r.opens || /開[賣放搶]/.test(item)) ? [1, 2, 3, 4, 5, 6].find(k => Math.abs(daysBetween(earlier(ride, k), open)) < 5) : 0, /* AI 常把一個月寫成 30 天，差幾天的也算 */ due = (d: string) => (ago ? earlier(d, ago) : rail ? opening(d) : addDays(d, -lead)), next = here.move(ride);
    if (item) r.item = go(item, l => { const d = back(ride, l); return l.plan(due(d), due(l.move(d)), true); }, { todo: true }); if (ago || rail) r.leadDays = daysBetween(due(next), next); if (r.date) r.date = next;
  }
  const all = (v: Obj | undefined, rule: (l: Lens) => Rule, day?: number) => { if (v) each(v, (s, { found, held, key }) => go(s, found || held ? () => NEVER : rule, { sky: found && key === 'summary', known: found, held, day })); };
  for (const c of on('transport')?.candidates ?? []) { const d = c.date; if (sold(c)) continue; all(c, l => (d ? l.plan(opening(back(d, l)), opening(l.move(back(d, l)))) : l.plan())); if (d) c.date = here.move(d); }
  all(on('preTrip'), l => l.talk()); all(on('hotelAreas'), l => l.plan()); all(on('budget'), l => l.plan()); all(on('tips'), l => l.talk()); on('days')?.forEach((d: Obj, i: number) => all(d, l => l.talk(l.days[i]), i));
  // 訂好的票和房間：一改就要去改期，改到跟票上寫的同一天就不用。從哪一天改過來的照樣記著，改回去也不用了
  for (const { s, day } of bookings(t, keep)) { const was = noted(t, s)?.[0] ?? from, off = (d: string) => day! < addDays(d, -1) || day! > addDays(d, n); if (was !== to && (!day || !off(was) || off(to))) drift[s] = [was, null, true]; }
  if (Object.keys(drift).length) t.drift = drift; else delete t.drift;
}

/** 訂好的那一筆他說改好期了：票上、句子裡寫的日子跟著挪。day 是挪到哪一天，先寫在按鈕上。旅館沒寫日子，回 null，不再提就好 */
export function rebook(t: Trip, s: string): { day: string; op(): Op | null } | null {
  const e = noted(t, s), to = t.startDate; if (!e || !to || !trip(t).every(isISODate)) return null; const l = lens(e[0], to, trip(t).length), ride = rides(t).find(r => mark(ticket(r.c)) === s);
  let day = ''; const put = (x: string) => redate(x, e[0], (d, said, all) => { if (fixed(said) || all.every(l.at)) return undefined; day ||= l.move(d); return l.move(d); });
  if (ride) { const { k, i, c } = ride; return l.at(c.date) ? null : { day: l.move(c.date), op: () => ({ set: 'transport', value: { ...t.transport, [k]: t.transport[k].map((x: Obj, j: number) => (j === i ? { ...c, date: l.move(c.date), label: put(c.label), ...(c.note && { note: put(c.note) }) } : x)) } }) }; }
  put(s); return !day ? null : { day, op: () => {
    for (const [k, v] of Object.entries(blocks(structuredClone(t)))) for (const [i, x] of (k === 'days' ? v : [v]).entries()) {
      let hit = false; if (x) each(x, (y, { held }) => (held ? cut(y).map(c => { const z = mark(c) === s ? put(c) : c; hit ||= z !== c; return z; }).join('') : y)); if (!hit) continue; const { date, ...value } = x; return k === 'days' ? { set: 'day', n: i + 1, value } : { set: k, value: x };
    }
    return null;
  } };
}

// —— 檢核 ——
const quote = (a: string[], most = 4, n = 24) => a.slice(0, most).map(s => `「${clip(s, n)}」`).join('、') + (a.length > most ? `等 ${a.length} 句` : '');
/** 沒跟上的那幾句，講給模型聽。now 是這一輪才改的出發日，要它動手、跟他說；以前就留著的，畫面上會講，不要每次都提 */
export const lagging = (t: Trip | null, now: boolean): string[] => ([['這幾句還照原本的日子寫', behind(t), now ? '照新的日子改，那幾天才有的事就拿掉' : '畫面上會請他看，他沒提就不用動'], ['這幾個已經訂好，還是原本的日子', behind(t, true), now ? '日子不要改，跟他說要去改期' : '日子不要改，畫面上會提醒他去改期']] as [string, string[], string][]).flatMap(([h, a, then]) => (a.length ? [`出發日改過，${h}：${a.slice(0, 12).join('；')}${a.length > 12 ? `，還有 ${a.length - 12} 句` : ''}。${then}`] : []));
/** 引擎說訂好的票不在行程期間，可是已經列在「要去改期」那邊了，或他說過這樣就好 */
export const listed = (t: Trip, w: string) => { const m = /^transport\.(booked|candidates)\[(\d+)\].*不在行程期間/.exec(w), r = m && rides(t).find(r => r.k === m[1] && r.i === +m[2]); return !!r && !!noted(t, ticket(r.c)); };
/** 內文寫的跟出發日對不上，可是不是這邊改的，是寫的時候就不對：待辦、班次寫的那天不在這一趟，天氣寫的不是這個月份 */
export function stale(t: Trip): string[] {
  const days = t.startDate && t.days.length ? trip(t) : [], from = days[0], out: string[] = []; if (!isISODate(days.at(-1))) return out; const ok = meter(), at = near(days), sky: string = t.preTrip?.weather?.summary ?? '';
  const off = (where: string, list: (string | undefined)[], odd: (d: string, said: string) => boolean) => { const bad = new Set<string>(); if (list.some(s => s && BOOKED.test(s) && cut(s).some(x => noted(t, x)))) return; /* 列在「要去改期」了 */ for (const s of list) if (s && ok(s)) redate(s, from, (d, said) => { if (at(d) && odd(d, said)) bad.add(`${+d.slice(5, 7)}/${+d.slice(8)}`); return undefined; }); if (bad.size) out.push(`${where}「${list[0]}」 內文寫 ${[...bad].join('、')}，不在行程期間。${BOOKED.test(list.join()) ? '已經訂好的不要改，跟他說要改期' : '照現在的日期改'}`); }, act = (d: string, said: string) => doing(said) && !WORLD.test(said);
  // 日期欄位就不對的，引擎講過了
  (t.reminders ?? []).forEach((r: Obj, i: number) => { const due = addDays(r.date ?? from, -(r.leadDays ?? 0)); if (!r.date || !at(r.date)) off(`reminders[${i}]`, [r.item], (d, said) => d !== due && act(d, said)); });
  (t.transport?.candidates ?? []).forEach((c: Obj, i: number) => { if (!c.date || days.includes(c.date)) off(`transport.candidates[${i}]`, [c.label, c.note], act); });
  const e = sky && noted(t, cut(sky)[0]); if (e && (e[2] || e[0] === from)) return out; /* 已經列出來了，或他看過說這樣就好 */ off('天氣', [sky], () => true);
  // 天氣一定是寫這一趟的：它講的月份跟出發的月份對不上，其他講到那個月的也要看
  const here = monthsOf(days), past = new Set(months(sky).filter(m => !m.since && !m.until).flatMap(m => m.all)), list: string[] = []; if (!past.size || [...past].some(m => here.has(m))) return out;
  const more = meter(); each({ preTrip: t.preTrip, ...t }, s => { if (more(s)) for (const x of cut(s)) { const a = months(x).filter(m => !m.since).flatMap(m => m.all); if (a.some(m => past.has(m)) && !a.some(m => here.has(m))) list.push(mark(x)); } return s; });
  out.push(`內文寫的是 ${[...past].join('、')} 月，這趟是 ${[...here].join('、')} 月：${quote([...new Set(list)])}。天氣、花季、價格都會不一樣，照現在的月份改`); return out;
}

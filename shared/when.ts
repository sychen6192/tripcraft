// 句子裡寫到的日子：「3/5 早上八點取車」「3/12（五）」「3 月 12 日到 14 日」。
// 出發日改了，講這一趟的要跟著換，不然照著待辦去訂，就訂錯天了。講外面的事（燈會到 3/21、3/13 停駛）不能換，換了就變成假的。
// 拿掉一天、插進一天也一樣：後面的每一天都早一天、晚一天，「第 3 天」也變成第 2 天。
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
const DAY = / ?[（(](?:週|星期|禮拜)?([日天一二三四五六])[）)]| ?[（(](Sun|Mon|Tue|Wed|Thu|Fri|Sat)\.?[）)]| ?(?:[）)] ?)?(?:是 ?)?(?:週|星期|禮拜)([日天一二三四五六])| ?[（(]([月火水木金土])[）)]/y, JA = '日月火水木金土';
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
/** 換成別的幾天，寫法不變。只寫幾號的那一個到了下個月，要補上幾月。頭尾變成同一天的只寫一次：「3/12–3/15 沖繩」剩一天就是「3/12 沖繩」 */
function write(s: string, g: Part[], days: string[]): string {
  let out = '', at = g[0].at, month = '', sep = '';
  g.forEach((p, i) => {
    if (i && days[i] === days[i - 1]) { at = p.end; return; } const [Y, M, D] = days[i].split('-'), n = (x: string) => (!/\d/.test(p.d) ? zh(+x) : p.ma === '-' || p.d[0] === '0' || p.m?.[0] === '0' ? x : String(+x)), k = weekOf(days[i]), w = p.w; sep = p.ma ?? sep;
    out += s.slice(at, p.at) + (p.y ? Y + p.ya : '') + (p.m || (sep && M !== month) ? n(M) + sep : '') + n(D) + p.da + (w ? s.slice(p.mid, w.at) + (w.i === k ? w.text : w.as[k]) + s.slice(w.at + w.text.length, p.end) : ''); month = M; at = p.end;
  });
  return out;
}
/** 換不了、只認得出來的寫法：「Mar 12」「12 Mar」「03.12」。多半是從訂位信貼過來的 */
const FOREIGN = new RegExp(`\\b(${MON.join('|')})[a-z]{0,6}\\.? ?(\\d{1,2})(?![\\d:])|\\b(\\d{1,2}) ?(${MON.join('|')})|(?<![\\d.])(0\\d)\\.([0-3]\\d)(?![\\d.])`, 'gi');
const abroad = (s: string, near: string) => [...s.matchAll(FOREIGN)].map(([, a, b, c, d, m, e]) => dated(undefined, m ?? String(MON.indexOf((a ?? d).toLowerCase()) + 1), b ?? c ?? e, near)).filter(Boolean);
const STOP = /[，。；！？!?;\n]/;
/** 看一個日子，和那一小句在講什麼（日子的地方是 ＠）、連著寫了哪幾天，回要換成哪天。不換就回 undefined。range 是「3/12 到 3/14」，不是「3/12、3/14」 */
type To = (day: string, said: string, all: string[], range: boolean, /** 這一小句後面、還沒換日子的那幾小句 */ rest: string) => string | undefined;
/** 把句子裡的日子換掉。連著寫的有一個不換，就整組不換：「燈會 3/5–3/21」只換一頭會變成別的意思 */
export function redate(s: string, near: string, to: To): string {
  const list = groups(s, near); let out = '', at = 0;
  list.forEach((g, i) => {
    // 同一小句裡還有別的日子，就各管各的：「3/12 去程、3/13 停駛」
    const end = g.at(-1)!.end, left = s.slice(list[i - 1]?.at(-1)!.end ?? 0, g[0].at), right = s.slice(end, list[i + 1]?.[0].at), a = left.split(STOP).at(-1)!, b = right.split(STOP)[0];
    const claim = g.some(p => p.w && s.slice(p.mid, p.w.at).includes('是')), said = (i && a === left ? a.slice(a.lastIndexOf('、') + 1) : a) + (claim ? '＠是假日' : '＠') + (list[i + 1] && b === right ? b.slice(0, b.lastIndexOf('、') + 1 || undefined) : b), all = g.map(p => p.iso), range = g.length === 2 && !/[、和與跟及或]/.test(s.slice(g[0].end, g[1].at)), rest = b === right ? '' : right.slice(b.length).split(/[。；！？!?;\n]/)[0], now = all.map(d => to(d, said, all, range, rest));
    if (now.every(isISODate)) { out += s.slice(at, g[0].at) + write(s, g, now); at = end; }
  });
  return out + s.slice(at);
}

// —— 講的是這一趟，還是外面的事 ——
/** 日子後面、動作前面會夾的字：「3/5 早上八點」取車、「3/14 18:40 的」高鐵 */
const AMID = '(?:[ 的）)]|(?:早上|上午|中午|下午|傍晚|晚上|晚間|深夜|半夜|凌晨|清晨|一早|天黑|日落)(?:以?前)?|提[早前]|最[晚慢遲]|[那這]班|還?有(?:時間|空)|(?:[\\d.]{1,3}|[一二兩三四]) ?個?半?小時|大?約|左右|前後|[那當]天|[是要會就先再在從由搭坐]|(?:\\d{1,2}[:：]\\d{2}|(?:\\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?點(?:半|整|\\d{1,2} ?分)?)(?: ?以?[前後])?)', SINCE = '(?:起(?![飛床用住玩租待搬連])|開始|(?:以?後|之後)(?!再))', NOT = '(?! ?(?:以?前|之前|起(?![飛床])|開始|截止))';
/** 他那天要做的事。日子後面接「前」「起」的是期限，不算 */
const AFTER = new RegExp(`＠${NOT}${AMID}{0,8}(?:[去回]程|出發|啟程|[取還領交]車|租車(?!行|公司|店)|請(?:[半\\d一兩三四五] ?天)?假|入住|退房|登機|起飛|抵達|降落|落地|[入出]境|轉機|報到|集合|[回返][台國家程來]|時段|場次|場(?![所地館])|高鐵|台鐵|火車|[飛客]機|班機|航班|船班|住(?![宿戶民家])|[兩一二三四五六七八九十\\d] ?晚(?![上餐間])|還(?=$|[ ，。；、）)])|到(?=$|[ ，。；、）)])|[去到往](?=[^，。；＠]{0,6}?(?:機場|航廈|車站|港口|碼頭))|[搭坐轉][^，。；＠]{1,6}?[去到往回進]|離開|記得|別忘|務必|把車還|check[- ]?(?:in|out))|＠ ?(?:以?前|之前)(?:[要得先趕就都]|一定|必須|記得){0,3}(?:[取還領交]車|退房|入住|報到|集合|登機|回?到(?:機場|車站|港口|碼頭))|＠[^＠]*(?:[要先得](?:先|提[前早])?去?(?:訂|預約|搶|買|換|辦|領|寄|收|帶)|如果|的話|萬一|要是)`, 'i');
/** 講得沒那麼死的：「3/13 晚上看夜景」「3/14 中午在名護吃飯」「3/14 的票」。外面有事的那一句不算 */
const ROAM = new RegExp(`＠${NOT}${AMID}{0,8}(?:去(?![的過年世哪])|看(?:夜景|夕陽|日[出落]|海|風景|星星)|吃(?![不得到])|逛|玩(?!具)|參觀(?!人)|泡湯|爬山|賞[花櫻楓鯨鳥月](?![人客名季期])|在[^＠，。；]{1,8}?(?:吃|喝|買|搭|集合|會合|碰面|見面|逛|玩|看|泡|參觀|散步|浮潛|潛水|拍照|過夜|開車|[取還領交]車|入住|退房|轉[機車乘]|報到)|把[^＠，。；]{1,8}?[收寄帶存放充印還]|(?:[兩三四五六]天)?[都也]?要?早起|(?:整理|打包|收)行李|換(?:飯店|旅館|民宿|住宿)|開車[去到往上]|浮潛(?!季)|潛水)|＠ ?的(?:(?:票|房|住宿|飯店)(?!價)|[早午晚]餐|行程|班機|高鐵)`);
const BEFORE = new RegExp(`(?:(?:[去回]程|出發日?|啟程|[取還領交]車|入住|退房|登機|起飛|抵達|[回返][台國家]|訂|預約|搶|買|住|請(?:[半\\d一兩三四五] ?天)?假) ?(?:日期?|時間|[是在])?[：:]?|check[- ]?(?:in|out)|(?:第 ?(?:\\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?|最後一|頭一)[天晚] ?[（(：:]?|\\b(?:day|d) ?\\d{1,2} ?[（(：:]?) ?＠${NOT}`, 'i');
const doing = (said: string) => AFTER.test(said) || BEFORE.test(said);
/** 一定在第一天的、一定在最後一天的。前面少一天，還是第一天出發；後面多一天，就晚一天回來、晚一天還車 */
/** 第一天的是去程，最後一天的是回程：「3/12 早上六點去機場」「3/15 下午三點的飛機」 */
const AIR = /(?:[去到往]|前往|抵達)[^，。；]{0,6}?(?:機場|航廈)|[飛班]機|航班|起飛|登機/;
const OUT = new RegExp(`${AIR.source}|去程|出發|啟程|出境|抵達|降落|落地|進市區|從[^，。；]{0,6}?機場|[才剛]到|到得|[晚早]到(?!底)|到(?=$|[ ，。；、）)])`), BACK = /[回返](?:程|國|家|台(?![南中東]))|(?<!晚上|晚間|再|先)回來(?!飯店|旅館|民宿|[拿領取還再])|＠ ?回(?=$|[ ，。；、）)])/;
const HOME = new RegExp(`${AIR.source}|${BACK.source}|還車|歸還|把車還|[點分早午晚]還(?=$|[ ，。；、）)])`), /** 寫在最後一天裡，後面又多了一天就不對的 */ ENDING = new RegExp(`${HOME.source}|最後一[天晚]`);
/** 頭尾那一天拿掉了，還是要在新的第一天取車、入住，新的最後一天退房。中間那一天拿掉了，前一晚還是住那裡，隔天早上才退房。多了一天就不一定：取車跟著原本那一天，退房要看那一晚住哪裡 */
const OPEN = /[取領]車|入住|check[- ]?in/i, CLOSE = /退房|check[- ]?out/i;
/** 同一句還講了那天要去哪裡：「3/13 退房後去水族館」「3/15 回程前去國際通」。那是跟著那一天走的，不跟著去程、回程、取車、退房搬。去機場、去拿行李、去買交通卡是那一趟路上的事，「出發去沖繩」是講整趟，都不算 */
const BUSY = /(?<!出發|啟程|[回過出進離飛])去(?!程|年|的|過|掉|電|[^，。；去]{0,8}(?:[取領還]車|入住|退房|報到|check|機場|車站|飯店|旅館|民宿|住宿|門市|櫃[台檯]|碼頭|航廈|超商|便利商店|ATM|行李|加油|換[錢匯外現日]|買[^，。；]{0,4}[票卡券]))|(?<!出發|啟程)(?:前往|開[車到往]?[去到往上]|順路到)(?![^，。；去]{0,8}(?:機場|車站|飯店|旅館|民宿|住宿|門市|碼頭))|逛|參觀|泡湯|爬山|浮潛(?!季)|潛水|玩(?!具)|吃(?![不得到完早])|賞[花櫻楓鯨鳥月](?![人客名季期])|看(?:夜景|夕陽|日[出落]|海|風景|星星|展|表演)/i;
/** 寫在某一天裡、從那天算的：「明天（3/15）要還車」 */
const NEXT_DAY = /(?:[今明後昨隔翌][天日早晚]|前一[天晚]) ?[（(:：]? ?＠/;
/** 用到回家那天的：「3/13–3/15 租車」多玩一天就多租一天。「3/12–3/15 wifi 機」整趟都要，前面多一天也要。住哪裡不一定，不算 */
const CAR = /[租用包]車|自駕|車[子輛]?[^，。；]{0,4}[租訂]/, COVER = /[租用包]車|自駕|wi-?fi|網[路卡]|\bsim\b|漫遊|保險|請假|休假|整趟|全程/i, STAY = /住|宿|房|飯店|旅館|晚/;
/** 外面的事，不會因為他改天去就跟著改 */
const WORLD = /休[館息業園市假]|[公店]休|停[駛業辦航開班電水]|閉[館園]|封[路街閉山園館橋]|放水|施工|整修|完工|遊行|管制|罷工|颱風|國定假日|補[班假]|連假|黃金週|[寒暑放]假|開學|[燈花]季|燈[會節]|花[期況]|[櫻梅桃荷]花|楓|[滿盛]開|祭|[慶盛]典|典禮|廟會|繞境|市集|[特會個畫書車具漫]展|展[覽出期]|週年慶|演唱會|音樂[會節]|馬拉松|煙火|比賽|開[賣幕放始]|漲價|調[漲整]|優惠|特價|折(?!返)|免(?:費(?!取消|改)|[收手])|補助|截止|剛好|[碰遇][到上]|適逢|月份?的|賣[完光]|完售|售[完罄]|額滿|客滿|訂滿|滿[房座]|只?剩|[漲退滿乾大小]潮|潮[汐位]|日[出落][^＠，。；\d]{0,4}\d|[球決初]賽|[棒籃足]球|表演|舞台劇|話劇|音樂劇|[日月][環全]?食|流星|首映|生日|紀念日|[婚喪典]禮|喜[宴酒]|上[班課]|開會|[考面]試|(?<![季細環關情調禮])節(?![目省約奏能電氣])|元旦|跨年|除夕|過年|清明|端午|中秋|聖誕|[春秋]分/;
/** 說的是那裡那天有什麼、開到幾點，不是他要做什麼：「3/13 晚上公園有露天電影」「3/14 看五月天」 */
const THERE = new RegExp(`(?<!沒)有(?!沒有|[空點事時機]|一[點些起天])|(?<!有)沒(?:開|營業|有(?!安?排|行程|要|訂))|都是|不能|禁止|營業|打烊|＠${AMID}{0,8}看(?!夜景|夕陽|日[出落]|海|風景|星星|天氣|預報|一下)`);
/** 那一天本來就是那樣：「3/13 是週末」「3/13 國際通人很多」。換到星期三就不是了 */
const CLAIM = /班次[^＠，。；]{0,4}[多少]|人潮|人[會很最比較蠻超]*[多少擠]|塞車|車[會很最比較]*多|擁擠|房價|(?:週末|平日|假日)[^＠，。；]{0,2}＠|＠ ?[是為逢遇]?[到上]? ?(?:週末|平日|[例連]?假日)/;
/** 已經發生的、寫著哪天查的。是哪一天跟他哪天去沒有關係 */
const PAST = /＠ ?查|查[於自證]?＠|確認過|更新|公[布告]|宣[布告]|截至|為止|統計|新開|剛開|開店|搬[到家遷]|改[名版建裝]|啟用|通車/;
const LATER = new RegExp(`＠ ?${SINCE}`);
/** 那幾天的天氣。「下雨的話」是他的打算，不是預報 */
const COLD = /^(?!.*(?:如果|的話|萬一|要是|決定)).*(?:[°℃]|\d ?度(?!假)|預報(?:會|說|是)|會(?:下雨|變天|放晴))/, SKY = /^(?!.*(?:如果|的話|萬一|要是|看天氣|決定)).*(?:天氣|氣溫|[晴雨陰]|[°℃])/;
/** 已經訂好的。要改期得他自己去改，寫的日子不能動。「訂好了再…」是還沒訂 */
const BOOKED = /已經?[訂買約付購預搶劃](?![^，。；]{0,2}[滿完光空])|[訂買約付購搶劃][好到妥]?了(?!就|再|以?後|之後|的話|沒|嗎)/;
/** 他說改好期了，那一小句的日子也不跟著換：「3/13 停駛，已經訂好 3/14 的船票」改的是船票。自己就是訂好的那一句才換：「已經訂好 3/13 的演唱會」 */
const fixed = (said: string) => !BOOKED.test(said) && (WORLD.test(said) || /沒(?:開|營業|有)|不能|禁止|打烊/.test(said));
/** 說的是那一天本來就是那樣：「第 3 天是連假」「第 2 天會下雨」。那天換了日子，就不一定了。看星期幾的（「第 3 天是週末」）回 7：差一個禮拜還是真的 */
const tied = (said: string) => (SKY.test(said) || ONCE.test(said) || (WORLD.test(said) && /＠ ?(?:就?[是有遇逢碰]|剛好)/.test(said)) ? 1 : CLAIM.test(said) ? 7 : 0);
/** 只有那一天才有、才不能去的：「第三天晚上煙火大會」「第 2 天公休」 */
const ONCE = /煙火|花火|演唱會|馬拉松|遊行|典禮|廟會|繞境|祭|晚會|市集|[比球決]賽|表演|[公店]休|休館|停[駛班]|封路|國定假日|連假|補班/;
/** 從去的那天算的：「護照效期要到 2027/9/12 以後」「出發前一週（3/5）再確認」「提早兩週（2/26）訂」 */
const VALID = /效期.{0,3}(?:要|至少|得|須)|出發前[^＠]{0,6}＠|(?:(?:前|提[早前]) ?(?:\d{1,3}|[一二兩三四五六七八九十半]{1,3}) ?(?:天|日|週|個?星期|個?禮拜)|(?:\d{1,3}|[一二兩三四五六七八九十半]{1,3}) ?(?:天|日|週|個?星期|個?禮拜)前)[^＠，。；]{0,3}[（(] ?＠/,
  /** 照月份算的，不是固定幾天：「乘車日前一個月（2/12）開賣」，四月二十一號的票是 3/21 */ MONTHLY = /前 ?(?:\d|[一兩二三四五六]) ?個月|(?:\d|[一兩二三四五六]) ?個月 ?以?前/, /** 出發前要辦好的事：「3/1 前要先填好」 */ DUE = /＠ ?(?:以?前|之前)(?:就|都|一定)?(?:[要先得]|記得|[訂買填辦換領]好)/;
/** 單獨寫的星期幾：「週六下午場」。「每週六」「週一休」「週四到週日」講的是幾點開，不是哪一天去 */
const ALONE = /(?<!(?:週|星期|禮拜)[日天一二三四五六] ?[、和或跟到至~～–-] ?)(?<![每逢]|[\d日號] ?(?:是 ?)?)(週|星期|禮拜)([日天一二三四五六])(?= ?(?:早上|上午|中午|下午|傍晚|晚上|清晨|凌晨|[早午晚][場餐]|\d{1,2} ?[:：點]|[去回]程|出發|[回返][台國家來]|入住|退房|[取還]車|那[天場晚]|的(?:票|位子|場|班次|高鐵|飛機|火車)))/g;
const RULE = /每|[公店]休|休[館息]|固定|營業|打烊|[才都會]開|最|通常|多半|平常/;
/** 外面的事只講到哪天為止：「燈會到 3/21」「3/15 前免費」。提早回家，還是真的。tail 是「燈會 3/12 到 3/21」後面那一個 */
const until = (said: string, tail: boolean) => (tail || /(?:到|至)[^，。；＠]{0,3}＠(?! ?(?:才|起|開始))|＠ ?(?:為?止|截止|結束(?!以?後|之後)|(?:以|之)?前(?![一兩二三\d往去]))/.test(said)) && [WORLD, RULE, THERE].some(r => r.test(said));

/** 一份行程最多看幾個字、幾句、幾個日子（第幾天也算）。三、四天的兩三千字、一百多句、不到十個日子，排滿一個月也才兩萬字。有人塞滿日子，改一次出發日就要算半秒，主機上的人都在等 */
const CHARS = 50_000, LINES = 3000, DATES = 300;
/** 還能不能看。數的是寫了幾個日子，不是看了幾次：改第二次出發日，每一句要多算一遍，不能因為這樣就漏掉後面幾天 */
const meter = () => { let chars = CHARS, lines = LINES, dates = DATES; const n = (s: string, r: RegExp) => s.match(r)?.length ?? 0; return (s: string) => (chars -= s.length) >= 0 && (lines -= 1 + n(s, /[。\n]/g)) >= 0 && (dates -= n(s, /[\d一二三四五六七八九十] ?[/月-] ?[\d一二三四五六七八九十]|(?<![月/] ?\d{0,2})\d ?[日號]|[第前頭後] ?[\d一二兩三四五六七八九十]{1,3} ?[天晚夜日、~～–—到至和與跟及-]|(?<![a-z\d])(?:day ?|d)\d/gi)) >= 0; };
/** 這一趟的每一天。還沒排滿的，照說好的天數算 */
const span = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i)), trip = (t: Trip) => span(t.startDate!, Math.max(t.days.length, t.goal ?? 1));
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
const ticket = (c: Obj) => { const d = `${+c.date.slice(5, 7)}/${+c.date.slice(8)}`; return c.label.includes(d) ? c.label : `${d} ${c.label}`; }, bookings = (t: Trip): { s: string; at: string; c: Obj }[] => [
  ...rides(t).map(({ c }) => ({ s: mark(ticket(c)), at: '交通', c })), ...(t.hotelAreas ?? []).flatMap((a: Obj) => (a.options ?? []).filter((o: Obj) => o.booked === true && o.name).map((o: Obj) => ({ s: mark(o.name), at: '住宿', c: {} })))];
/** 有寫日子的待辦、還沒訂的票。那天拿掉了，就用這一句列出來：「3/13 美麗海水族館門票」 */
const dues = (t: Trip): { s: string; at: string }[] => [...(t.reminders ?? []).filter((r: Obj) => isISODate(r.date) && r.item && !BOOKED.test(r.item)).map((r: Obj) => ({ s: mark(ticket({ date: r.date, label: r.item })), at: '待辦' })), ...(t.transport?.candidates ?? []).filter((c: Obj) => isISODate(c.date) && c.label && !sold(c)).map((c: Obj) => ({ s: mark(ticket(c)), at: '交通' }))];
/** 這間住哪幾晚（從 0 算），看每天寫住哪裡。認不出來，就當作每一晚都住：寧可多講，不要訂好的房間悄悄不對 */
const sleeps = (t: Trip, name: string) => { const x = (s = '') => s.replace(/[\s・·,，()（）-]/g, '').toLowerCase(), a = x(name); return t.days.flatMap((d, i) => { const b = x(d.stay?.name); return b && (a.includes(b) || b.includes(a)) ? [i] : []; }); }, nights = (t: Trip, name: string, n: number) => { const list = sleeps(t, name); return list.length ? list : Array.from({ length: Math.max(1, n - 1) }, (_, i) => i); };
/** 一張票在講去程還是回程。沒寫的看路線：回到去程出發的那裡，或從國外回台灣的就是回程；第一天搭的車、飛機是去程 */
function trips(t: Trip): (c: Obj) => string {
  const TW = /^(?:桃園|松山|台北|高雄|小港|台中|台南)/, ride = (c: Obj) => ['flight', 'hsr', 'tra', 'train', 'bus', 'ferry'].includes(c.kind), leg = (c: Obj) => String(c.label ?? '').replace(/臺/g, '台').split(/→|⇒|➔|➜|->|[>＞往到飛～~—–]/).map(x => x.trim().slice(0, 2)).filter(Boolean), all: Obj[] = [...(t.transport?.booked ?? []), ...(t.transport?.candidates ?? [])], from = new Set(all.filter(c => ride(c) && c.date === t.startDate && leg(c).length > 1).map(c => leg(c)[0]));
  return c => { const l = leg(c), to = l.at(-1)!, text = `${c.label ?? ''}，${c.note ?? ''}`; return BACK.test(c.label ?? '') || (ride(c) && l.length > 1 && (from.has(to) || (c.kind === 'flight' && TW.test(to) && !TW.test(l[0])))) ? '回程' : ride(c) ? `去程，${text}` : text; };
}
/** 一塊行程裡寫給人看的句子，和住哪一帶（「那霸（第一、三晚）」），換成 f 說的。found 是查來的那幾格，key 是欄位名，of 是哪一家、哪一項的。說已經訂好的（held）要不要換，它自己看 */
function each(v: Obj, f: (s: string, x: { found: boolean; held: boolean; key: string; of: string }) => string, say = true, found = false, of = ''): void {
  const own = Array.isArray(v) ? of : [v.name, v.label, v.area, v.place].find(x => x && typeof x === 'string') ?? of; for (const [k, x] of Object.entries(v)) {
    const ok = Array.isArray(v) ? say : PROSE.has(k) || FOUND.has(k) || k === 'area', old = found || FOUND.has(k);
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
 *  對不上的是程式看不出該換還是該拿掉的，要 AI 改寫；他看過說這樣就好，就記成照現在這一天寫的。
 *  拿掉一天、插進一天，後面的等於照早一天、晚一天出發寫的。那天整個拿掉了，就沒有哪一天可以記（GONE） */
export type Drift = Record<string, [from: string, was: string | null, bad: boolean]>;
/** 那天拿掉了，和同一句裡各搬各的、算不出一個日子的。這兩種記著等他看過，之後再改出發日也不用再算 */
const GONE = '', MIXED = '?';
/** 還照原本的日子寫的那幾句 */
export const lates = (t: Trip | null): string[] => Object.entries(t?.drift ?? {}).flatMap(([s, [, , bad]]) => (bad ? [s] : []));
export interface Late { s: string; at: string; held: boolean; gone?: true }
/** 那幾句和它們寫在哪裡。只看到「3 月底前無休」，不知道是哪一家。已經訂好的（held）是要去改期，不是把字改掉。gone 是它講的那天已經拿掉了 */
export function placed(t: Trip | null): Late[] {
  const left = new Set(lates(t)), out: Late[] = []; if (!left.size) return out; const put = (s: string, at: string, held: boolean) => { if (left.delete(s)) out.push({ s, at, held, ...(t!.drift![s][0] === GONE && { gone: true }) }); }; for (const { s, at } of bookings(t!)) put(s, at, true); for (const { s, at } of dues(t!)) put(s, at, false);
  const see = (v: Obj | undefined, at: string) => { if (v && left.size) each(v, (s, { held, of }) => { for (const x of cut(s)) put(mark(x), of && of !== s ? `${at}「${of}」` : at, held); return s; }); };
  for (const [k, v] of Object.entries(blocks(t!))) if (k === 'days') v.forEach((d: Obj, i: number) => see(d, `第 ${i + 1} 天`)); else see(v, WHERE[k]); return out;
}
/** 一句一行，給 AI 看的。預設是要它改的那幾句 */
export const behind = (t: Trip | null, held = false): string[] => placed(t).flatMap(x => (x.held === held ? [`${x.at}：${clip(x.s)}${x.gone ? '（那天拿掉了）' : ''}`] : []));
/** 句子裡有講到哪一天的 */
const TOLD = /\d ?[/月日號-]|[一二三四五六七八九十] ?[月日號]|第 ?[\d一二三四五六七八九十]|\bday ?\d|(?:週|星期|禮拜)[日天一二三四五六]|最後一[天晚]/i;
/** 一塊裡跟日子有關的每一句，和寫了哪一天的待辦、票。k 是哪一塊，一天就是 day。AI 改過以後多出來的，就是它照新的日子寫的 */
export function told(k: string, v: unknown): string[] {
  if (!v || typeof v !== 'object' || (k !== 'day' && !WHERE[k])) return []; const t = { [k]: v } as Trip, ok = meter(), out = new Set([...bookings(t), ...dues(t)].map(x => x.s));
  each(v as Obj, s => { if (ok(s)) for (const x of cut(s)) if (TOLD.test(x)) out.add(mark(x)); return s; }); return [...out];
}
const noted = (t: Trip, s: string) => { const k = t.drift ? mark(s) : ''; return k && Object.hasOwn(t.drift!, k) ? t.drift![k] : undefined; };
/** 照改的時候看的順序：最要緊的在前面，太長看不完的是後面那幾天 */
const WHERE: Record<string, string> = { reminders: '待辦', transport: '交通', preTrip: '行前須知', hotelAreas: '住宿', budget: '預算', tips: '提醒' }, blocks = (t: Trip): Record<string, any> => ({ reminders: t.reminders, transport: t.transport, preTrip: t.preTrip, hotelAreas: t.hotelAreas, budget: t.budget, tips: t.tips, days: t.days });
/** 還在的才留著：改寫過、拿掉的就不用再提醒。太多的留對不上的 */
export function trimDrift(x: unknown, t: Trip): Drift | undefined {
  const had = (x && typeof x === 'object' ? Object.entries(x) : []).filter((e): e is [string, Drift[string]] => { const v = e[1]; return Array.isArray(v) && (isISODate(v[0]) || (v[2] && [GONE, MIXED].includes(v[0]))) && (v[1] === null || (typeof v[1] === 'string' && v[1].length <= 1000)) && typeof v[2] === 'boolean'; }); if (!had.length) return;
  const here = new Set([...bookings(t), ...dues(t)].map(x => x.s)), ok = meter(); let size = 0; each(blocks(t), s => { if (ok(s)) for (const y of cut(s)) here.add(mark(y)); return s; });
  const list = had.filter(([k]) => here.has(k)), keep = new Set([...list].sort((a, b) => +b[1][2] - +a[1][2]).slice(0, DATES).filter(([k, v]) => (size += k.length + (v[1]?.length ?? 0)) < 10_000).map(([k]) => k)); return keep.size ? Object.fromEntries(list.filter(([k]) => keep.has(k)).map(([k, v]) => [k, v.slice(0, 3)])) as Drift : undefined;
}

// —— 第幾天 ——
/** 每一天搬去哪裡：原本 n 天，現在 m 天。at 是原本的第 i 天（從 0 算）現在是第幾天，拿掉的是 -1，超過 m 的也是拿掉了 */
export interface Swap { n: number; m: number; at(i: number): number }
const NO = '(?:\\d{1,2}|[一二三四五六七八九十]{1,3})', TO = ' ?(?:[~～–—-]|[到至]) ?', AND = ` ?(?:[、和與跟及~～–—-]|[到至]) ?`;
/** 「第 3 天」「第一、三晚」「第 2–4 天」「第 1 天到第 3 天」「Day 2」「D1–D3」。「D2 出口」「D3 登機門」不是 */
const NTHS = new RegExp(`(第 ?)(${NO}(?:(?: ?[天晚夜](?=${TO}))?${AND}(?:第 ?)?${NO}){0,9})( ?(?:[天晚夜]|日(?![本圓元])))|(?<![a-z\\d])(day ?|d(?=\\d))(\\d{1,2}(?:${AND}(?:day ?|d)?\\d{1,2}){0,9})(?![\\d:.%a-z]| ?(?:出口|[出入]站|登機|月台|停車|航廈|[區棟館廳號線樓]))`, 'gi'), ITEM = new RegExp(`(${AND})?((?:第 ?|day ?|d)?)(${NO})((?: ?[天晚夜])?)`, 'gi');
/** 「前兩天住那霸」「最後兩天都在北部」是頭尾那幾天。「前兩天先訂位」是提早兩天，不是 */
const ENDS = /(?<![發到程以之提\d])(前|頭|最後) ?(\d{1,2}|[兩三四五六七八九十]) ?([天晚夜])(?:(?= ?[住待])|( ?都)(?= ?(?:[住待在要會是去]|安?排)))/g;
/** 數的不是這一趟：「連住第三晚半價」「入住第二天」「燈會第二天」「倒數第二天」 */
const OTHER = /(?:倒數|[連續]住|入住|住滿|租車?|使用|啟用|有效|開通|[購買]票|抵達|到達|每[月週年季]|[展季賽祭]|燈[會節]|活動|連假|假期|開[幕展賣])[後的之 ]{0,2}$/, DEAL = /^ ?(?:起|開始|以?後|之後|都|就|可以?)?(?:[^，。；、]{0,3}(?:半價|\d ?折|[打減]折|折扣)|(?:免費|優惠|加價|減價|收費|退費))/;
/** 「住山上，第二天看日出」是隔天，不是行程的第 2 天。前面講過第一天的，就是在數這一趟 */
const MORROW = /^(?!.*第 ?[一1] ?[天晚]).*(?:[晚夜先隔完券票卡]|小時|前一天|[當那]天)/s;
/** 換成現在的號碼。一串裡拿掉了幾個就少寫幾個；整個都拿掉的不動，gone 是 true。說的是那一天本來就那樣（「第 3 天是連假」）、或已經訂好的（held），那天換了日子就要講，odd 是哪幾天（從 0 算），seen 是句子裡有這種。
 *  「第 3 天（3/14）」的日子沒跟著換（3/14 退潮），號碼也不換；對不上新的那一趟了，off 是 true。over 是後面多了一天，說不準還對不對：「第 4 天退房」「最後兩天都在北部」。day 是寫在哪一天裡。days、now 是那幾天原本、現在是幾月幾日 */
function recount(s: string, { n, m, at }: Swap, { day = -1, held = false }: { day?: number; held?: boolean }, days: string[] = [], now: string[] = [], fresh: string[] = []) {
  let gone = false, seen = false, off = false, over = false, out = '', p = 0; const odd: number[] = [], soon = (i: number) => { while (i < n && at(i) < 0) i++; const j = i < n ? at(i) + 1 : 0; return j > m ? 0 : j; }, moved = (is: number[], k = 1) => is.filter(i => (!days[i] ? at(i) !== i : !now[i] || (k > 1 ? daysBetween(days[i], now[i])! % k : days[i] !== now[i])));
  for (const r of s.matchAll(NTHS)) {
    const [all, pre, list, unit = '', en, nums] = r, i = r.index, end = i + all.length, left = s.slice(Math.max(0, i - 60), i), right = s.slice(end, end + 40), a = [...(list ?? nums).matchAll(ITEM)].map(([, sep = '', th, x, u]) => ({ sep, th, x, u, v: num(x) })), v1 = a[0].v, night = +/[晚夜]/.test(unit);
    if (a.some(q => !(q.v >= 1 && q.v <= n - night)) || OTHER.test(left) || DEAL.test(right) || (a.length < 2 && a[0].x === '二' && !night && (day >= 0 || MORROW.test(left)))) continue;
    const f = days.length && a.length < 2 && /^ ?[（(] ?/.exec(right), d2 = f ? groups(right.slice(f[0].length), days[0])[0]?.[0] : undefined; 
    const d = a.length < 2 ? days[v1 - 1] : '', w = d ? weekday(s, { at: i, mid: end, iso: d, d: '', da: '' }) : null, wk = w?.w?.i === weekOf(d!) ? w!.w! : null, said = left.split(STOP).at(-1) + (wk && s.slice(end, wk.at).includes('是') ? '＠是假日' : '＠') + right.split(STOP)[0], busy = BUSY.test(said), own = (v: number) => busy || v - 1 === day;
    // 去程那天一定是第一天、回程那天一定是最後一天；寫在那一天自己裡面的，跟著那一天走
    const to = (v: number) => { const j = at(v - 1), cut = j < 0 || j >= m - night, free = !night && !own(v); if (free && v === n && HOME.test(said)) return m; if (free && v === 1 && (OUT.test(said) || (cut && OPEN.test(said)))) return 1; if (night || busy || v < 2 || v > n || !CLOSE.test(said)) return cut ? 0 : j + 1; const k = !cut ? j + 1 : v === n ? m : at(v - 2) < 0 ? 0 : soon(v); return k < 2 ? 0 : k; }, range = a.length === 2 && !/[、和與跟及]/.test(a[1].sep); if (range && a[1].v <= v1) continue;
    if (d2?.at === 0 && d2.iso.slice(5) !== fresh[to(v1) - 1]?.slice(5)) { seen = true; off ||= fresh[v1 - 1]?.slice(5) !== d2.iso.slice(5); continue; }
    const was = range ? Array.from({ length: a[1].v - v1 + 1 }, (_, k) => v1 + k) : a.map(q => q.v), is = was.map(to).filter(Boolean), more = !night && was.includes(n) && at(n - 1) >= 0 && at(n - 1) < m - 1; if (!is.length) { gone = true; continue; }
    over ||= !night && was.some(v => { const j = at(v - 1); return j >= 0 && j < m && ((v === n && more && (CLOSE.test(said) || (own(v) && ENDING.test(said)))) || (v === 1 && j > 0 && own(v) && OUT.test(said) && !(j === m - 1 && HOME.test(said))) || (v > 1 && !j && busy && CLOSE.test(said))); }); if (more && range && COVER.test(said)) { if (held) over = true; else is.push(m); }
    const k = held ? 1 : tied(said); seen ||= k > 0; if (k) odd.push(...moved(was.map(v => v - 1), k));
    const rest = range ? [{ ...a[0], v: is[0] }, ...(is[0] < is.at(-1)! ? [{ ...a[1], v: is.at(-1)! }] : [])] : a.flatMap(q => (to(q.v) ? [{ ...q, v: to(q.v) }] : [])), x = wk && now[v1 - 1];
    out += s.slice(p, i) + (pre ?? en) + rest.map((q, k) => (k ? q.sep + q.th : '') + (/\d/.test(q.x) ? q.v : zh(q.v)) + (k < rest.length - 1 ? q.u : '')).join('') + unit; p = end; if (wk && x && !said.includes('是假日')) { out += s.slice(end, wk.at) + (weekOf(x) === wk.i ? wk.text : wk.as[weekOf(x)]); p = wk.at + wk.text.length; }
  }
  // 頭尾那幾天少了一天就少寫一天，剩一天寫成第一天、最後一天。前面、後面多了一天，就不是頭尾那幾天了，要講
  const y = (out + s.slice(p)).replace(ENDS, (all, w, x, u, too = '') => {
    const v = x === '兩' ? 2 : num(x), night = +/[晚夜]/.test(u), head = w !== '最後', was = Array.from({ length: v }, (_, i) => (head ? i : n - night - 1 - i)), is = was.map(at).filter(j => j >= 0 && j < m - night), k = is.length && Math.max(...is) - Math.min(...is) + 1; if (v < 2 || v > n - night || was.every(i => at(i) === i && m === n)) return all;
    if (!k) { gone = true; return all; } if (head ? Math.min(...is) > 0 : Math.max(...is) < m - night - 1) { over = true; return all; } return k === v ? all : k < 2 ? (head ? '第一' : '最後一') + u : w + (/\d/.test(x) ? k : k === 2 ? '兩' : zh(k)) + u + too;
  });
  return { y, gone, seen: seen || over, odd, off, over };
}

type Rule = (x: string) => To;
/** 這一句是哪一種：待辦、查來的、已經訂好的，寫在第幾天裡（從 0 算）。mine 是寫在那一天裡、AI 這一輪才寫的，只有講它自己那天的要換 */
interface How { todo?: boolean; known?: boolean; held?: boolean; day?: number; mine?: boolean }
const NEVER: Rule = () => () => undefined;
type Lens = ReturnType<typeof lens>;
/** 從 from 出發改成 to 出發，一句話要怎麼換。n 是總共幾天；拿掉一天、插進一天的，swap 講每一天搬去哪裡 */
function lens(from: string, to: string, n: number, swap: Swap = { n, m: n, at: i => i }) {
  const { m, at: go } = swap, by = daysBetween(from, to), days = span(from, n), fresh = span(to, m), now = days.map((_, i) => fresh[go(i)] ?? ''), last = days.at(-1)!, end = fresh.at(-1)!, at = near(days), old = monthsOf(days), then = monthsOf(fresh), apart = ![...old].some(x => then.has(x)), entire = (all: string[]) => all.length > 1 && all[0] === from && all.at(-1) === last, still = m === n && days.every((_, i) => go(i) === i);
  /** 那一天現在是哪一天，拿掉了是空字串。去程一定在第一天、回程一定在最後一天；寫在那一天自己裡面的（own），跟著那一天走 */
  const move = (d: string, said = '', own = false): string => { const busy = BUSY.test(said); own ||= busy; if (!own && d === last && HOME.test(said)) return end; if (!own && d === from && (OUT.test(said) || (!now[0] && OPEN.test(said)))) return to; const i = daysBetween(from, d), j = i < 0 ? addDays(d, by) : i < n ? now[i] : addDays(d, by + m - n); if (i < 1 || i >= n || busy || !CLOSE.test(said)) return j; const k = j || (i === n - 1 ? end : now[i - 1] && (now.slice(i).find(Boolean) ?? '')); return k === to ? '' : k; /* 第一天早上沒有房可以退 */ };
  /** 搬了幾天，拿掉了是 null */
  const gap = (d: string, said = '', own = false) => { const x = move(d, said, own); return x ? daysBetween(d, x) : null; };
  /** 記成哪一天出發寫的：搬了幾天就倒推幾天，以後才算得出它該是哪一天 */
  const born = (gaps: Set<number | null>) => (gaps.has(null) ? GONE : gaps.size > 1 ? MIXED : addDays(to, -([...gaps][0] ?? by)));
  /** 第 i 天晚上搬了幾天。換它變成最後一天，就不用住了 */
  const night = (i: number) => { const j = go(i); return j < 0 || j >= m || (j === m - 1 && i < n - 1) ? null : daysBetween(days[i], fresh[j]); };
  const claim = (d: string, said: string) => { const x = CLAIM.test(said) && gap(d, said); return x === null || (x !== false && x % 7 !== 0); };
  /** 「乘車日前一個月（2/12）」：看是哪一天的幾個月前，搬到新的那天的幾個月前 */
  const monthly = (d: string, said: string) => { for (const x of days) { const k = nthMonth(x) - nthMonth(d); if (k >= 0 && k < 13) for (const n of [k, k + 1]) if (n && earlier(x, n) === d) { const y = move(x, said); return y && earlier(y, n); } } return undefined; };
  /** 怎麼看都是這一趟的：從出發那天算的、要先辦好的、去程回程的票哪天開賣、「3/14 最後一天」 */
  const sure = (d: string, said: string) => {
    if (d < from && MONTHLY.test(said)) return monthly(d, said); const x = !/月份?的/.test(said) && /開賣|零點|也就是/.test(said) && [from, last].find(x => opening(x) === d); if (x) return opening(x === from ? to : end); if (/開幕|剛開/.test(said)) return; if (VALID.test(said) || (d < from && DUE.test(said) && !WORLD.test(said))) return addDays(d, by);
    const nth = WORLD.test(said) ? null : /＠ ?(?:就?是 ?|[（(] ?)?(?:最後一|第 ?(\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?|day ?(\d{1,2}))([天晚]|(?<=\d)(?!\d))/i.exec(said), no = nth && num(nth[1] ?? nth[2] ?? '0'); return !nth ? undefined : no ? (days[no - 1] === d ? move(d, said) : undefined) : d === last ? (BUSY.test(said) ? now[n - 1] : end) : nth[3] === '晚' && d === days.at(-2) ? fresh.at(-2) ?? '' : undefined;
  };
  /** 寫在最後一天裡的「3/15 下午回程」，後面又多了一天：那天不回去了。要 AI 改寫，不是換個日子。「3/15 退房」寫在哪裡都一樣。第一天裡的「3/12 下午抵達」，前面又多了一天也是。「3/13 退房後去水族館」，前一晚拿掉了也是。「3/15 早上泡湯，下午回程」是後面那一小句（rest）才講 */
  const over = (d: string, said: string, own = false, rest = '') => { const busy = BUSY.test(said), i = days.indexOf(d), x = now[i]; own ||= busy; return !!x && ((d === last && x !== end && (CLOSE.test(said) || (own ? ENDING.test(said + rest) : !HOME.test(said) && HOME.test(rest)) || CLOSE.test(rest))) || (!i && own && x !== to && OUT.test(said) && !(x === end && HOME.test(said))) || (i > 0 && busy && x === to && CLOSE.test(said))); };
  /** 用到最後一天的一段：「3/12–3/15 租車」「請假 3/12–3/15」 */
  const reach = (all: string[], said: string, range: boolean) => range && all[1] === last && !STAY.test(said) && (entire(all) || CAR.test(said));
  /** 待辦、還沒訂的班次、住哪、預算本來就是為這一趟寫的，講外面的事才不換。due 是這一件的期限、票哪天開賣，換成 next。待辦（errand）的期限到出發前寫的日子，也是要辦的事 */
  const plan = (due = '', next = '', errand = false): Rule => () => (d, said, _all, _range, rest) => {
    if (d === due && !/月份?的/.test(said)) return next; if (claim(d, said)) return undefined; if (over(d, said, false, rest)) return move(d, '', true); const act = doing(said), free = ![WORLD, COLD, THERE].some(r => r.test(said));
    return sure(d, said) ?? ((!at(d) && (act || free)) || (errand && d > due && d < from && free && !act && !LATER.test(said)) ? move(d, said) : undefined);
  };
  /** 其他的要講得出他那天做什麼，才是在講這一趟；同一句的其他幾天跟著換，不要換一半。day 是寫在哪一天裡，寫那一天的就是 */
  const talk = (day = ''): Rule => x => {
    const calm = (d: string, said: string) => !at(d) && !WORLD.test(said) && !SKY.test(said) && !claim(d, said), does = (said: string) => doing(said) || ROAM.test(said); let his = false; redate(x, from, (d, said, all) => { his ||= calm(d, said) && (does(said) || entire(all)); return undefined; });
    return (d, said, all, _range, rest) => (over(d, said, d === day, rest) ? move(d, '', true) : day && NEXT_DAY.test(said) && move(d, said) !== addDays(move(day, '', true), daysBetween(day, d)) ? undefined : sure(d, said) ?? (calm(d, said) && (does(said) || entire(all) || ((his || d === day) && !RULE.test(said) && !THERE.test(said))) ? move(d, said, d === day) : undefined));
  };
  /** 待辦單獨寫的「週六下午場」。七天以上的行程，星期六不只一個，不猜 */
  const own = n < 8 ? days.map(weekOf) : [], week = (s: string, gaps: Set<number | null>) => s.split(/(?<=[，。；！？\n])/).map(p => (RULE.test(p) ? p : p.replace(ALONE, (all, w, x) => { const i = own.indexOf(weekAt(x)); if (i < 0) return all; const d = move(days[i], p); gaps.add(gap(days[i], p)); return !d || weekOf(d) === own[i] ? all : w + WEEK[weekOf(d)]; }))).join('');
  /** 講的是原本那個月。「三月起漲價」往後改還是真的，「三月底前免費」往前改也是 */
  const season = (a: ReturnType<typeof months>) => { const x = apart ? a.filter(x => !(by > 0 ? x.since : x.until)).flatMap(x => x.all) : []; return x.some(x => old.has(x)) && !x.some(x => then.has(x)); };
  /** 沒換的那個日子，是不是對不上新的這一趟了。先後不一樣了就對不上：「燈會到 3/21」四月去就看不到了，「3/13 起改收費」過了還是真的。
   *  第一天晚上的煙火，晚一天走就看不到；回來隔天要上班，晚一天走就撞到，這種差一天都算。先後沒變的，講的是他那天、出發前要做的事，一樣對不上：晚一天走，「3/13 中午跟朋友碰面」還在那幾天裡，可是已經不是第二天了。外面的事、查來的（known）沒有關係；寫在第二天（day）裡的「3/13 早上有市集」有，那天不去了。已經訂好的（held）不看講什麼，寫到這一趟的哪一天就要改期：3/13 的演唱會門票，四月去就用不到了。
   *  拿掉一天、插進一天，只有日子真的變了的那幾天才算。*/
  const astray = (d: string, said: string, { known = false, held = false, day = -1, mine = false }: How, tail = false) => {
    const own = d === days[day]; if (move(d, said, own) === d || (mine && !own)) return false;
    const a = at(d), later = LATER.test(said), was = side(d, days), is = side(d, fresh); if (held) return !a || was !== is; if (!known && own) return true; if (was !== is) return !!was || (is < 0 ? !later : !until(said, tail)); if (a < 0 && /開賣/.test(said)) return !/月份?的/.test(said);
    return a < 1 && !known && !later && ![WORLD, SKY, RULE, CLAIM].some(r => r.test(said)) && (!a || !PAST.test(said));
  };
  /** 「3/12–3/15 租車」拿掉了頭或尾那一天，縮到剩下的那幾天。一天都不剩是空的 */
  const shrink = ([a, b]: string[], [x, y]: string[]) => { for (let i = days.indexOf(a); !x && days[++i] <= b; ) x = now[i]; for (let i = days.indexOf(b); !y && days[--i] >= a; ) y = now[i]; return x && x <= y ? [x, y] : []; };
  /** 「3/13 取車、3/15 還車」「3/13 入住、3/15 退房」：頭一天拿掉了，後面幾天還是要用，就晚一天取。只住那一晚的就沒有了 */
  const pairs = (s: string) => { const a: [string, boolean][] = [], b: [string, boolean][] = []; if (!now.includes('') || !OPEN.test(s)) return new Map<string, string>(); redate(s, from, (d, said) => { const stay = CLOSE.test(said); if (OPEN.test(said)) { if (!BUSY.test(said)) a.push([d, !/[取領]車/.test(said)]); } else if (stay || HOME.test(said)) b.push([d, stay]); return undefined; });
    return new Map(a.flatMap(([d, stay]) => { const i = daysBetween(from, d), e = b.find(x => x[1] === stay && x[0] > d), k = e && i >= 0 && i < n && !now[i] ? now.findIndex((x, k) => k > i && !!x) : -1; return k > 0 && (stay ? days[k] < e![0] : days[k] <= e![0]) ? [[d, now[k]]] : []; })); };
  /** 換一句。seen 是句子裡有日子、月份，換了沒換都算：「13 號早上」從三月搬到五月，字一樣，日子不一樣。bad 是沒換可是對不上了。from 是記成哪一天出發寫的，num 是換過號碼 */
  const turn = (x: string, rule: Rule, how: How = {}) => {
    const gaps = new Set<number | null>(), s = how.todo ? week(x, gaps) : x, f = rule(s), when = months(s), hop = pairs(s); let seen = when.length > 0 || (!!how.todo && x.search(ALONE) >= 0), bad = season(when) || gaps.has(null), group: string[] = [], next: (string | undefined)[] = [], whole = true, long = false, num = false, more = false;
    let y = redate(s, from, (d, said, all, range, rest) => {
      if (all !== group) { group = all; next = all.map(a => (how.mine && a !== days[how.day!] ? undefined : f(a, said, all, range, rest))); if (next[0] === '' && !all[1] && OPEN.test(said)) next[0] = hop.get(d) ?? ''; long = reach(all, said, range); if (long && !next.includes(undefined)) next = [entire(all) && !(now[0] && CAR.test(said)) ? to : next[0], end]; if (range && next.includes('') && !next.includes(undefined)) next = shrink(all, next as string[]); whole = next.length > 0 && next.every(Boolean); } seen = true;
      const own = d === days[how.day!], extra = (!how.mine || own) && ((!(long && whole) && over(d, said, own, rest)) || (!!how.held && long && !!now[n - 1] && now[n - 1] !== end)), off = extra || (!whole && astray(d, said, how, range && d === all[1])); more ||= extra; if (whole || off || !at(d)) gaps.add(whole && hop.has(d) ? daysBetween(d, next[0]!) : gap(d, said, own)); bad ||= off; return whole ? next[all.indexOf(d)] : undefined;
    });
    if (!how.known) for (const d of abroad(x, from)) if (!at(d)) { seen = true; const g = gap(d); if (g !== 0) { bad = true; gaps.add(g); } }
    // 第幾天：號碼跟著那一天走。訂好的那天換了日子、「第 3 天是連假」換了一天，都要講
    if (!how.known && !how.mine) { const c = recount(y, swap, how, days, now, fresh); num = !still && c.y !== y; y = c.y; seen ||= c.seen; more ||= c.over; bad ||= c.gone || c.off || c.over || c.odd.length > 0; for (const i of c.odd) gaps.add(now[i] ? daysBetween(days[i], now[i]) : null); if (c.gone) gaps.add(null); }
    const base = born(gaps); return { y, seen, bad, num, from: base !== GONE && (more || (bad && base === to)) ? MIXED : base }; /* 後面多了一天、說不準的，等他看過再說 */
  };
  return { from, to, days, move, gap, born, night, apart, at, plan, talk, turn };
}

/** 還不知道哪天出發的，拿掉一天、插進一天就只有「第 3 天」要換 */
function renumber(t: Trip, keep: readonly string[], swap: Swap): void {
  const ok = meter(), own = new Set(keep), drift: Drift = {}, go = (v: Obj | undefined, day?: number) => { if (v) each(v, (s, { found, held }) => (found || !ok(s) ? s : cut(s).map(x => {
    const e = noted(t, x); if (own.has(mark(x))) return x; if (e) { drift[mark(x)] = e; return x; } const { y, gone, odd, off, over } = recount(x, swap, { day, held }); if (gone || off || over || odd.length) drift[mark(gone ? x : y)] = [gone ? GONE : MIXED, null, true]; return gone ? x : y;
  }).join(''))); };
  for (const k of Object.keys(WHERE)) if (!own.has(k)) go(t[k]); t.days.forEach((d, i) => { if (!own.has('days') && swap.at(i) >= 0 && swap.at(i) < swap.m) go(d, i); }); if (Object.keys(drift).length) t.drift = drift; else delete t.drift;
}
/** 出發日要從 t.startDate 改成 to，或拿掉一天、插進一天（swap，先叫這個、再動 t.days）：還沒訂的班次、待辦，和句子裡講這一趟的日子都跟著挪，就地改。已經訂好的不動，讓檢核提醒撞期。
 *  keep 是已經照新的日子寫好的：哪一塊，或哪一句（mark）。AI 有時候先改待辦、後改出發日，不要再挪一次。
 *  每一句都從原本的寫法算，記在 t.drift：iPhone 的日期滾輪會一格一格送，經過幾天都要跟一次改到那天一模一樣，改回來也要是原本那一份 */
export function follow(t: Trip, to = t.startDate, keep: readonly string[] = [], swap?: Swap): void {
  const from = t.startDate!, n = swap?.n ?? trip(t).length, { m, at }: Swap = swap ?? { n, m: n, at: i => i }, own = new Set(keep), on = (k: string) => (own.has(k) ? undefined : t[k]), ok = meter(), drift: Drift = {}; if (m < 1) return;
  if (!isISODate(from)) { if (swap) renumber(t, keep, swap); return; }
  const fine = (d: string) => isISODate(addDays(d, Math.max(n, m) - 1)); if ((from === to && !swap) || !to || !fine(from) || !fine(to)) return;
  const here = lens(from, to, n, swap), made = new Map<string, [Lens, Lens] | null>();
  /** 那天寫的句子，怎麼換成現在這樣、怎麼換到新的那天。一份行程不會從十種日子改過來，再多的就從現在的樣子算 */
  const since = (d: string) => { let x = made.get(d); if (x === undefined && made.size < 10) made.set(d, (x = fine(d) ? [lens(d, from, n), lens(d, to, n, swap)] : null)); return x; };
  /** 這個日子在那時候是哪一天 */
  const back = (d: string, l: Lens) => addDays(d, daysBetween(from, l.from)), /** 那天拿掉了、算不出來的：等他看過，先不動 */ stuck = (e?: Drift[string]) => !!e && !isISODate(e[0]);
  /** 一句一句換。原本的寫法照現在的行程算回來對不上（那一塊改過），就從現在的樣子算 */
  const go = (s: string, rule: (l: Lens) => Rule, how: How & { sky?: boolean } = {}) => {
    if (!ok(s)) return s; const all = new Map<Lens, Rule>(), by = (l: Lens) => { let r = all.get(l); if (!r) all.set(l, (r = rule(l))); return r; };
    return cut(s).map((x, i) => {
      const e = noted(t, x), mine = own.has(mark(x)), kind = mine ? { ...how, mine } : how; if (mine && how.day === undefined) return x; if (stuck(e)) { drift[mark(x)] = e!; return x; }
      const ago = e && e[0] !== from && since(e[0]), fits = !!ago && ago[0].turn(e[1] ?? x, by(ago[0]), kind).y === x, l = fits ? ago[1] : here, src = fits ? e[1] ?? x : x;
      const { y, seen, bad, num, from: born } = l.turn(src, by(l), kind), sky = !!how.sky && !i && !!x.trim(), odd = bad || (sky && l.apart); /* 天氣沒寫日子也要記是哪一天寫的：三月寫的，滾輪經過月底再停到四月，還是三月的天氣 */
      if (odd && born === GONE) { drift[mark(x)] = [GONE, null, true]; return x; } /* 那天拿掉了，整句照原本的留著，不要只換一半 */
      if (odd || (isISODate(born) && born !== to && !num && (y !== src || seen || sky))) drift[mark(y)] = [born, y === src || num || born === MIXED ? null : src, odd]; return y;
    }).join('');
  };
  /** 有寫日子的待辦、還沒訂的票，那天拿掉了：留著，列出來給他看。回 true 就不用再看它的字 */
  const left = (s: string, next: string) => { const e = s ? noted(t, s) : undefined; if (stuck(e)) drift[s] = e!; else if (s && !next) drift[s] = [GONE, null, true]; else return false; return true; }, name = (date: string | undefined, label: string) => (date && label ? mark(ticket({ date, label })) : '');
  if (t.title) t.title = redate(t.title, from, (d, said, all) => (WORLD.test(said) || (all.length > 1 ? all[0] !== from || all.at(-1) !== here.days.at(-1) : d !== from) ? undefined : d === from ? to : here.move(d, '回程')));
  for (const r of on('reminders') ?? []) {
    const item: string = r.item ?? ''; if (BOOKED.test(item)) { go(item, () => NEVER, { held: true }); continue; } const ride = r.date ?? from, s = name(r.date, item), mine = own.has(s), next = mine ? ride : r.date ? here.move(ride, item) : to; if (!mine && left(s, next)) continue;
    const lead = r.leadDays ?? 0, open = addDays(ride, -lead), rail = !!r.opens && /[高台臺]鐵/.test(item) && open === opening(ride), ago = MONTHLY.test(item) && (r.opens || /開[賣放搶]/.test(item)) ? [1, 2, 3, 4, 5, 6].find(k => Math.abs(daysBetween(earlier(ride, k), open)) < 5) : 0, /* AI 常把一個月寫成 30 天，差幾天的也算 */ due = (d: string) => (ago ? earlier(d, ago) : rail ? opening(d) : addDays(d, -lead));
    if (item) r.item = go(item, l => { const d = back(ride, l), x = r.date ? l.move(d, item) : l.to; return l.plan(due(d), x && due(x), true); }, { todo: true }); if (ago || rail) r.leadDays = daysBetween(due(next), next); if (r.date) r.date = next;
  }
  const all = (v: Obj | undefined, rule: (l: Lens) => Rule, day?: number) => { if (v) each(v, (s, { found, held, key }) => go(s, found || held ? () => NEVER : rule, { sky: found && key === 'summary', known: found, held, day })); }, goes = trips(t);
  for (const c of on('transport')?.candidates ?? []) { const d = c.date, said = goes(c); if (sold(c)) continue; const s = name(d, c.label), mine = own.has(s), next = mine ? d : d && here.move(d, said); if (!mine && left(s, next)) continue; all(c, l => { const x = d && back(d, l), y = x && l.move(x, said); return d ? l.plan(opening(x), y && opening(y)) : l.plan(); }); if (d) c.date = next; }
  all(on('preTrip'), l => l.talk()); all(on('hotelAreas'), l => l.plan()); all(on('budget'), l => l.plan()); all(on('tips'), l => l.talk()); on('days')?.forEach((d: Obj, i: number) => { if (at(i) >= 0 && at(i) < m) all(d, l => l.talk(l.days[i]), i); });
  // 訂好的票和房間：日子一動就要去改期，改到跟票上寫的同一天就不用。從哪一天改過來的照樣記著，改回去也不用了
  for (const { s, c } of bookings(t)) {
    const e = noted(t, s); if (own.has(s) || own.has(c.date ? 'transport' : 'hotelAreas')) continue; if (stuck(e)) { drift[s] = e!; continue; } const was = e?.[0] ?? from, l: Lens = was === from ? here : since(was)?.[1] ?? (fine(was) ? lens(was, to, n, swap) : here), day: string | undefined = c.date, born: string = l.born(new Set(day ? [l.gap(day, goes(c))] : nights(t, s, n).map(l.night))), off = (d: string, k: number) => day! < addDays(d, -1) || day! > addDays(d, k);
    if (born !== to && (!day || !off(was, n) || off(to, m))) drift[s] = [born, null, true];
  }
  if (Object.keys(drift).length) t.drift = drift; else delete t.drift;
}

/** 訂好的那一筆他說改好期了：票上、句子裡寫的日子跟著挪。day 是挪到哪一天，先寫在按鈕上。旅館沒寫日子，回 null，不再提就好 */
export function rebook(t: Trip, s: string): { day: string; op(): Op | null } | null {
  const e = noted(t, s), to = t.startDate; if (!e || !isISODate(e[0]) || !to || !trip(t).every(isISODate)) return null; const l = lens(e[0], to, trip(t).length), ride = rides(t).find(r => mark(ticket(r.c)) === s);
  let day = ''; const put = (x: string) => redate(x, e[0], (d, said, all) => { if (fixed(said) || all.every(l.at)) return undefined; day ||= l.move(d); return l.move(d); });
  if (ride) { const { k, i, c } = ride; return l.at(c.date) ? null : { day: l.move(c.date), op: () => ({ set: 'transport', value: { ...t.transport, [k]: t.transport[k].map((x: Obj, j: number) => (j === i ? { ...c, date: l.move(c.date), label: put(c.label), ...(c.note && { note: put(c.note) }) } : x)) } }) }; }
  put(s); return !day ? null : { day, op: () => {
    for (const [k, v] of Object.entries(blocks(structuredClone(t)))) for (const [i, x] of (k === 'days' ? v : [v]).entries()) {
      let hit = false; if (x) each(x, (y, { held }) => (held ? cut(y).map(c => { const z = mark(c) === s ? put(c) : c; hit ||= z !== c; return z; }).join('') : y)); if (!hit) continue; const { date, ...value } = x; return k === 'days' ? { set: 'day', n: i + 1, value } : { set: k, value: x };
    }
    return null;
  } };
}

/** 講的那天拿掉了，這一條也不要了：待辦、票、提醒裡的那一句、那幾晚才住的那一帶。寫在說明、預算裡的，拿掉會少了別的事，回 null。「3/13 取車、3/15 還車」還講到別天，也是。訂好的旅館退掉了，那一帶也沒得選了就一起拿掉；別天還住那裡的是去改幾晚，不是退 */
export function strike(t: Trip, s: string): Op | null {
  if (noted(t, s)?.[0] !== GONE) return null; const is = (date: string | undefined, label: string) => !!date && !!label && mark(ticket({ date, label })) === s, lone = groups(s, t.startDate ?? '2027-01-01').flat().length + [...s.matchAll(NTHS)].length < 2, less = (x: string) => (lone ? cut(x).filter(y => mark(y) !== s).join('').trimEnd() : x);
  const list = (v: any[] | undefined, f: (x: any) => unknown) => v?.flatMap(x => { const y = f(x); return y ? [y] : []; }), rest: Record<string, unknown> = {
    reminders: list(t.reminders, r => { const item = is(r.date, r.item) ? '' : less(r.item ?? ''); return item && { ...r, item }; }), transport: t.transport && { ...t.transport, ...Object.fromEntries(['booked', 'candidates'].flatMap(k => (t.transport[k] ? [[k, list(t.transport[k], c => !is(c.date, c.label) && c)]] : []))) },
    hotelAreas: list(t.hotelAreas, a => { const has = (o: Obj) => o.booked === true && !!o.name, all: Obj[] = a.options ?? [], left = all.filter(o => !has(o) || mark(o.name) !== s || sleeps(t, o.name).length); return left.length < all.length ? (left.length || noted(t, a.area ?? '')?.[0] !== GONE) && { ...a, options: left } : (!lone || mark(a.area ?? '') !== s || all.some(has)) && a; }), tips: list(t.tips, less) };
  for (const [set, value] of Object.entries(rest)) if (value && JSON.stringify(value) !== JSON.stringify(t[set])) return { set, value }; return null;
}

// —— 檢核 ——
const quote = (a: string[], most = 4, n = 24) => a.slice(0, most).map(s => `「${clip(s, n)}」`).join('、') + (a.length > most ? `等 ${a.length} 句` : '');
/** 沒跟上的那幾句，講給模型聽。now 是這一輪才改的日子，要它動手、跟他說；以前就留著的，畫面上會講，不要每次都提 */
export const lagging = (t: Trip | null, now: boolean): string[] => ([['這幾句還照原本的寫', behind(t), now ? '照新的日子改，那幾天才有的事、講拿掉那天的就拿掉' : '畫面上會請他看，他沒提就不用動'], ['這幾個已經訂好，還是原本的日子', behind(t, true), now ? '日子不要改，也不要刪，跟他說要去改期；那天拿掉了的，去退掉或改期' : '不要改、不要刪，畫面上會提醒他去改期']] as [string, string[], string][]).flatMap(([h, a, then]) => (a.length ? [`${LAG}${h}：${a.slice(0, 12).join('；')}${a.length > 12 ? `，還有 ${a.length - 12} 句` : ''}。${then}`] : []));
export const LAG = '日子改過，';
/** 引擎說這張票、這件待辦不在行程期間，可是已經列出來了（要去改期、那天拿掉了），或他說過這樣就好 */
export const listed = (t: Trip, w: string) => { const m = /^(?:transport\.(booked|candidates)|reminders)\[(\d+)\].*不在行程期間/.exec(w), x: Obj | undefined = m && (m[1] ? t.transport?.[m[1]] : t.reminders)?.[+m[2]], label = m?.[1] ? x?.label : x?.item, e = x && label && isISODate(x.date) && noted(t, ticket({ date: x.date, label })); return !!e && (e[2] || e[0] === t.startDate); };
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

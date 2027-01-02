// 句子裡寫到的日子：「3/5 早上八點取車」「3/12（五）」「3 月 12 日到 14 日」。
// 出發日改了，講這一趟的要跟著換，不然照著待辦去訂，就訂錯天了。講外面的事（燈會到 3/21、3/13 停駛）不能換，換了就變成假的。
// 拿掉一天、插進一天也一樣：後面的每一天都早一天、晚一天，「第 3 天」也變成第 2 天。
// 主機和每一台都各自算一次，答案要一樣，所以只看傳進來的行程，不看今天幾號。
import { engine } from './engine.ts';
import type { Op, Trip } from './trip.ts';
import { count, PROSE } from './words.ts';

type Obj = Record<string, any>;
const { addDays, daysBetween, isISODate } = engine, WEEK = '日一二三四五六', EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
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
const JOIN = / ?(?:[、~～–—,&＆+＋-]|[到至和與跟及或]) ?/y, /** 一天一天列的，不是從哪天到哪天 */ EACH = /[、和與跟及或,&＆+＋]/, /** 「租車 3/12 10:00 到 3/15 18:00」中間夾著幾點 */ CLOCK = / ?(?:早上|上午|中午|下午|傍晚|晚上|凌晨|清晨)? ?(?:\d{1,2}[:：]\d\d|(?:\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?點半?) ?(?:[~～–—-]|[到至]) ?/y;
/** 數字後面接這些，數的是別的東西：「13 個朋友」「13 點」「13 大 2 小」。「16 大阪」「16 小樽」「16 名古屋」不是 */
const UNIT = '(?:[個位間份塊折歲點秒次件杯碗輛級頁瓶種樣款年片組]|人(?!吉)|樓|時(?!代)|度(?!假)|萬(?![華里座])|百(?!貨)|場(?!外)|班(?!機)|站(?!前)|條(?!通)|部(?!落)|線(?!西)|月(?!眉)|包(?![車棟場])|層(?!雲)|排(?!隊)|名(?![古護勝])|家(?![樂裡])|天(?![橋神母文空滿草王守])|張(?![家掖])|元(?![町朗箱])|成(?![田都])|分(?!店)|千(?![葉歲鳥])|道(?![頓後])|[台臺](?![北中南東灣場])|路(?!竹)|[大小](?=[時孩人杯碗瓶盤份包塊匹朋])|公(?=[里尺分斤克升噸厘])|(?:km|cm|mm?|mins?|hrs?|[ap]m|F)\\b)';
/** 後面那一個只寫了幾號。「3/12、13 個朋友」「3/12、13 點」不是 */
const LONE = new RegExp(`(\\d{1,2}|[一二三四五六七八九十]{1,3}(?= ?[日號]))( ?${SUN}| ?號(?![線碼門館車桌店房出月公])|(?![a-zA-Z]| ?(?:${UNIT}|晚(?![上餐間])|日(?!本)|[號\\d:：/.%‰°℃])))`, 'y');
/** 後面還接著一個沒看懂的數字：只換前面那個，會變成「3/13-16」 */
const MORE = new RegExp(`^ ?[、~～–—,，&＆+＋/-] ?(\\d{1,2})(?![\\d:：.%]| ?(?:${UNIT}|[號月/] ?\\d?))`), /** 「3月13 早上」沒寫「日」，後面接得上才算 */ BARE = /^ ?(?:早上|一早|上午|中午|下午|傍晚|晚上|清晨|凌晨|[（(](?:週|星期|禮拜)?[日一二三四五六][）)]|[去回]程|出發|入住|退房|[取還]車|\d{1,2}[:：]\d)/;
/** 日子後面寫的星期幾。沒加括號的要對得上才是在講它，「3/12 週一休」不是 */
const DAYS = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)(?![a-z])';
const DAY = new RegExp(` ?[（(【［] ?(?:週|星期|禮拜)?([日天一二三四五六]) ?[）)】］]| ?[（(【［] ?(${DAYS})\\.? ?[）)】］]| ?(?:[）)] ?)?(?:是 ?)?(?:週|星期|禮拜)([日天一二三四五六])| ?[（(]([月火水木金土])[）)]| ?[，,、] ?(?:週|星期|禮拜)([日天一二三四五六])(?= ?[）)])| ([日天一二三四五六])(?=[）)])| ?,? ?(${DAYS})| ?([日天一二三四五六])(?=[ ，。；：:|｜]|$)(?! ?${UNIT})`, 'iy'), JA = '日月火水木金土';
/** 「週六（3/13）」「星期六 3/13」：星期幾寫在前面 */
const AHEAD = /(週|星期|禮拜)([日天一二三四五六]) ?[（(]? ?$/;
/** 長得像日子，其實是幾號出口、幾分、幾樓、幾成的人，還有 7/11 那家店 */
const ODD = /^ ?(?:號|分(?![店批開頭別])|[折樓倍杯]|價(?![格位錢差])|人份|顆星|路公車|航廈|月台|F\b|日(?:遊(?![行客])|[票券])|的(?:人|機率|機會|比例))/, STORE = /^ ?(?:ibon|門市|超商|便利|分店|店)/i;

/** 一個日子寫在哪裡。年、月、日和它們後面的字照原本的留著，寫回去才會是同一種寫法 */
interface Part { at: number; /** 日子寫到哪裡，後面是星期幾 */ mid: number; end: number; iso: string; y?: string; ya?: string; m?: string; ma?: string; d: string; da: string; /** 寫星期幾的那個字，照 as 那種寫法換 */ w?: { at: number; text: string; i: number; as: string | string[] }; /** 寫在日子前面的那個字在哪裡，from 連「週」一起算 */ b?: { from: number; at: number } }
/** 沒寫年的，就是離 near 最近的那一年。沒有這一天是空字串 */
const dated = (y: string | undefined, m: string, d: string, near: string) => { const [Y, M, D] = near.split('-').map(Number), iso = `${y ?? Y - Math.trunc(((num(m) - M) * 31 + num(d) - D) / 187)}-${two(m)}-${two(d)}`; return isISODate(iso) ? iso : ''; };
/** 只寫幾號的，是出發前一週算起最近的那一個 */
const nth = (d: string, near: string) => { const a = addDays(near, -7); return [a, addDays(a.slice(0, 8) + '28', 7)].map(x => x.slice(0, 8) + two(d)).find(x => isISODate(x) && x >= a) ?? ''; };
const stick = (r: RegExp, s: string, at: number) => { r.lastIndex = at; return r.exec(s); };
function weekday(s: string, p: Omit<Part, 'end'>): Part {
  const m = stick(DAY, s, p.mid), en = m?.[2] ?? m?.[7] ?? '', text = m ? m.slice(1).find(Boolean)! : '', /** 照原本的寫法：Sat、SAT、Saturday */ as = en ? EN.map(x => (en.length > 3 ? x : x.slice(0, 3))).map(x => (en === en.toUpperCase() ? x.toUpperCase() : en[0] > 'Z' ? x.toLowerCase() : x)) : m?.[4] ? JA : WEEK, i = en ? EN.findIndex(x => x.slice(0, 3).toLowerCase() === en.slice(0, 3).toLowerCase()) : as === WEEK ? weekAt(text) : as.indexOf(text), a = AHEAD.exec(s.slice(Math.max(0, p.at - 6), p.at)), b = a && weekAt(a[2]) === weekOf(p.iso) ? p.at - a[0].length : -1, q = b < 0 ? p : { ...p, b: { from: b, at: b + a![1].length } };
  return !m || ((m[3] || m[5] || m[6] || m[7] || m[8]) && i !== weekOf(p.iso)) ? { ...q, end: p.mid } : { ...q, end: p.mid + m[0].length, w: { at: p.mid + m[0].lastIndexOf(text), text, i, as } };
}
function full(s: string, r: RegExpExecArray, near: string): Part | null {
  const [all, y, ya, m, ma, d, da = '', only, unit] = r, mid = r.index + all.length, rest = da + s.slice(mid, mid + 8), cn = /[一二三四五六七八九十]/.test(m + d);
  if (only) { const iso = nth(only, near); return iso ? weekday(s, { at: r.index, mid, iso, d: only, da: unit }) : null; }
  if (/^(?:\d|\.\d|\/| ?日(?:遊(?![行客])|[圓元幣]))/.test(rest) || (cn && (!da || !/月/.test(ma))) || (ma === '-' ? ya !== '-' || m.length + d.length < 4 : ma === '/' ? (y && ya !== '/') || ODD.test(rest) || (!y && +m === 7 && +d === 11 && STORE.test(rest)) : y && !/年/.test(ya))) return null;
  const iso = dated(y, m, d, near); return iso ? weekday(s, { at: r.index, mid, iso, y, ya, m, ma, d, da }) : null;
}
/** 連著寫的算一組：「3/12、13」「3/12 到 3/14」 */
function groups(s: string, near: string): Part[][] {
  const out: Part[][] = []; if (!/[-/月] ?[\d一二三四五六七八九十]|[日號]/.test(s)) return out; HEAD.lastIndex = 0;
  for (let r; (r = HEAD.exec(s)); ) {
    const g = [full(s, r, near)!]; if (!g[0]) continue; const clock = () => { const x = g[1] ? null : stick(CLOCK, s, g[0].end); return x && COVER.test(s) ? x : null; };
    for (let j; (j = stick(JOIN, s, g.at(-1)!.end) ?? clock()); ) {
      const was = g.at(-1)!.iso, at = g.at(-1)!.end + j[0].length, f = stick(NEXT, s, at), l = f ? null : stick(LONE, s, at), iso = l ? dated(was.slice(0, 4), was.slice(5, 7), l[1], was) : '';
      const p = f ? full(s, f, was) : l && iso && (g[0].ma || l[2]) ? weekday(s, { at, mid: at + l[0].length, iso, d: l[1], da: l[2] }) : null; if (!p || p.iso <= was) break; g.push(p);
    }
    HEAD.lastIndex = g.at(-1)!.end; if (!/月/.test(g[0].ma ?? '') || g.some(p => p.da) || BARE.test(s.slice(HEAD.lastIndex, HEAD.lastIndex + 9))) out.push(g); // 「3 月 12 人」不是日子
  }
  return out;
}
/** 日子前面那一段。「週六（3/13）」的星期幾也要跟著換 */
const lead = (s: string, at: number, p: Part, d: string) => (!p.b || p.b.from < at || weekOf(d) === weekOf(p.iso) ? s.slice(at, p.at) : s.slice(at, p.b.at) + WEEK[weekOf(d)] + s.slice(p.b.at + 1, p.at));
/** 換成別的幾天，寫法不變。只寫幾號的那一個到了下個月，要補上幾月。頭尾變成同一天的只寫一次：「3/12–3/15 沖繩」剩一天就是「3/12 沖繩」 */
function write(s: string, g: Part[], days: string[]): string {
  let out = '', at = g[0].at, month = '', sep = '';
  g.forEach((p, i) => {
    if (i && days[i] === days[i - 1] && !/\d|點/.test(s.slice(g[i - 1].end, p.at))) { if (!g[i - 1].da && !g[i - 1].w) out += p.da; at = p.end; return; } const [Y, M, D] = days[i].split('-'), n = (x: string) => (!/\d/.test(p.d) ? zh(+x) : p.ma === '-' || p.d[0] === '0' || p.m?.[0] === '0' ? x : String(+x)), k = weekOf(days[i]), w = p.w; sep = p.ma ?? sep;
    out += s.slice(at, p.at) + (p.y ? Y + p.ya : '') + (p.m || (sep && M !== month) ? n(M) + sep : '') + n(D) + p.da + (w ? s.slice(p.mid, w.at) + (w.i === k ? w.text : w.as[k]) + s.slice(w.at + w.text.length, p.end) : ''); month = M; at = p.end;
  });
  return out;
}
/** 換不了、只認得出來的寫法：「Mar 12」「12 Mar」「03.12」「2027.3.12」「３／１２」。多半是從訂位信貼過來的 */
const FOREIGN = new RegExp(`\\b(${MON.join('|')})[a-z]{0,6}\\.? ?(\\d{1,2})(?![\\d:])|\\b(\\d{1,2}) ?(${MON.join('|')})|(?<![\\d.])(?:20\\d\\d\\.(?=\\d{1,2}\\.)|(?=0))(\\d{1,2})\\.([0-3]?\\d)(?![\\d.])`, 'gi'), WIDE = /[０-９]/;
const abroad = (s: string, near: string) => !/[a-z０-９]|\d\.\d/i.test(s) ? [] : [...[...s.matchAll(FOREIGN)].map(([, a, b, c, d, m, e]) => dated(undefined, m ?? String(MON.indexOf((a ?? d).toLowerCase()) + 1), b ?? c ?? e, near)).filter(Boolean), ...(WIDE.test(s) ? groups(s.normalize('NFKC'), near).flatMap(g => g.map(p => p.iso)) : [])];
const STOP = /[，。；！？!?;\n]/;
/** 看一個日子，和那一小句在講什麼（日子的地方是 ＠）、連著寫了哪幾天，回要換成哪天。不換就回 undefined。range 是「3/12 到 3/14」，不是「3/12、3/14」 */
type To = (day: string, said: string, all: string[], range: boolean, /** 這一小句後面、還沒換日子的那幾小句 */ rest: string, /** 這一組寫在哪裡 */ at: number, end: number) => string | undefined;
/** 把句子裡的日子換掉。連著寫的有一個不換，就整組不換：「燈會 3/5–3/21」只換一頭會變成別的意思 */
export function redate(s: string, near: string, to: To): string {
  const list = groups(s, near); let out = '', at = 0;
  list.forEach((g, i) => {
    // 同一小句裡還有別的日子，就各管各的：「3/12 去程、3/13 停駛」
    const end = g.at(-1)!.end, left = s.slice(list[i - 1]?.at(-1)!.end ?? 0, g[0].at), right = s.slice(end, list[i + 1]?.[0].at), a = left.split(STOP).at(-1)!, b = right.split(STOP)[0];
    const claim = g.some(p => p.w && s.slice(p.mid, p.w.at).includes('是')), said = (i && a === left ? a.slice(a.lastIndexOf('、') + 1) : a) + (claim ? '＠是假日' : '＠') + (list[i + 1] && b === right ? b.slice(0, b.lastIndexOf('、') + 1 || undefined) : b), all = g.map(p => p.iso), range = g.length === 2 && !EACH.test(s.slice(g[0].end, g[1].at)), rest = b === right ? '' : right.slice(b.length).split(/[。；！？!?;\n]/)[0], now = all.map(d => to(d, said, all, range, rest, g[0].at, end));
    if (now.some((d, k) => d !== all[k]) && now.every(isISODate)) { out += lead(s, at, g[0], now[0]!) + write(s, g, now as string[]); at = end; }
  });
  return out + s.slice(at);
}

// —— 講的是這一趟，還是外面的事 ——
/** 日子後面、動作前面會夾的字：「3/5 早上八點」取車、「3/14 18:40 的」高鐵 */
const AMID = '(?:[ 的）)（(]|起(?=[住用玩租待搬連]|換[到去住])|連(?=[住用玩待])|(?:早上|上午|中午|下午|傍晚|晚上|晚間|深夜|半夜|凌晨|清晨|一早|天黑|日落)(?:以?前)?|[早午晚]餐|宵夜|提[早前]|最[晚慢遲]|[那這]班|還?有(?:時間|空)|(?:[\\d.]{1,3}|[一二兩三四]) ?個?半?小時|大?約|左右|前後|[那當]天|[是要會就先再在從由搭坐才剛都也得想]|(?:\\d{1,2}[:：]\\d{2}|(?:\\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?點(?:半|整|\\d{1,2} ?分)?)(?: ?以?[前後])?)', SINCE = '(?:起(?![飛床用住玩租待搬連]|換[到去住]| ?(?:\\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?[天晚夜])|開始(?![用住玩租])|(?:以?後|之後)(?!再))', NOT = '(?! ?(?:以?前|之前|起(?![飛床用住玩租待搬連]|換[到去住])|開始(?![用住玩租])|截止))';
/** 他那天要做的事。日子後面接「前」「起」的是期限，不算 */
const AFTER = new RegExp(`＠${NOT}${AMID}{0,8}(?:[去回]程|出發|啟程|出門(?!票)|[取還領交]車|租車(?!行|公司|店)|請(?:[半\\d一兩三四五] ?天)?假|入住|退房|登機|起飛|抵達|降落|落地|[入出]境|轉機|報到|集合|[回返][台國家程來]|時段|場次|場(?![所地館])|高鐵|台鐵|火車|[飛客]機|班機|航班|船班|住(?![宿戶民家])|[兩一二三四五六七八九十\\d] ?晚(?![上餐間])|還(?=$|[ ，。；、）)])|到(?=$|[ ，。；、）)])|[去到往回](?=[^，。；＠]{0,6}?(?:機場|航廈|車站|港口|碼頭)(?!的))|[搭坐轉][^，。；＠]{1,6}?[去到往回進]|離開|記得(?!是|有|那)|別忘|務必|出國|把車還|check[- ]?(?:in|out))|＠ ?(?:以?前|之前)(?:[要得先趕就都]|一定|必須|記得){0,3}(?:[取還領交]車|退房|入住|報到|集合|登機|回?到(?:機場|車站|港口|碼頭))|＠[^＠]*(?:[要先得](?:先|提[前早])?去?(?:訂|預約|搶|買|換|辦|領|寄|收|帶)|如果|的話|萬一|要是|若(?!干)|遇雨|下雨[就再時改]|雨天[就再改]|雨備|備案)`, 'i');
/** 講得沒那麼死的：「3/13 晚上看夜景」「3/14 中午在名護吃飯」「3/14 的票」。外面有事的那一句不算 */
const ROAM = new RegExp(`＠${NOT}${AMID}{0,8}(?:去(?![的過年世哪])|(?:起|開始)[用玩租]|看(?:夜景|夕陽|日[出落]|海|風景|星星)|吃(?![不得到])|逛|玩(?!具)|參觀(?!人)|泡湯|爬山|賞[花櫻楓鯨鳥月](?![人客名季期])|在[^＠，。；]{1,8}?(?:吃|喝|買|搭|集合|會合|碰面|見面|逛|玩|看|泡|參觀|散步|浮潛|潛水|拍照|過夜|開車|[取還領交]車|入住|退房|轉[機車乘]|報到)|把[^＠，。；]{1,8}?[收寄帶存放充印還]|(?:[兩三四五六]天)?[都也]?要?早起|(?:整理|打包|收)行李|換(?:飯店|旅館|民宿|住宿|錢|[日韓美台泰港]幣|現金|[到去住](?=[^，。；＠]{0,8}(?:飯店|旅館|民宿|那[間家])))|開車[去到往上]|浮潛(?!季)|潛水|到(?=[^ ，。；、）)\\d＠期底處時達了貨得])(?!(?:[一二兩三四五六七八九十]{1,3} ?點|早上|上午|中午|下午|傍晚|晚上|半夜|凌晨|深夜|隔天|月底))|睡(?:晚|到|飽)|早點?睡|買(?!一送|[不得到滿])|喝(?![不得到])|滑雪(?!場|季)|散步|拍照|購物|折返|[經路]過|(?:先|稍微?|好好|多|中途|坐下來?)休息|(?:跟|參加)團|[包騎][車腳機單自]|搭(?:纜車|渡輪|遊[船艇]|熱氣球|小火車)(?!免費)|租(?:和服|浴衣|腳踏車|機車)|帶[^，。；＠]{1,6}去(?![的過年世哪])|回(?:飯店|旅館|民宿|房間|住處)|搬[到去](?=[^，。；＠]{0,6}(?:飯店|旅館|民宿|區|市))|從[^，。；＠]{1,6}?(?:搬|移動|換)到|移動日|自由活動|各自(?:逛|玩|吃|行動|活動)|留給|預留|穿(?:正式|舒服|好走|厚|暖|輕便)|排得|行程|那[班場]|泡(?:溫泉|腳)|走(?:[最很]?多路|路)|重頭戲|(?:全|[一整]{1,2}|半)天|利木津|機場(?:快線|巴士))|＠(?! ?起(?![飛床用住玩租待搬連]|換[到去住]))[^＠]*(?:去(?:機場|車站|碼頭)(?!的)|[取領還]車(?![處站點櫃])|入住(?![率人時])|退房(?!時)|集合(?![地時])|接送|報到(?![率處時])|[^\\d\\s¥$,，。；＠] ?(?:→|⇒|➔|➜)|(?<![不沒無未可能以信])用[^，。；＠]{0,8}(?:[券票卡]|pass|ICOCA)|(?<![起高紛])飛(?=[^ ，。；、）)牛機行碟鏢魚鼠龍鳥塵])|(?<!免費)入[園場館](?![費票時券人口])|(?<!有[^，。；＠]{0,6})體驗(?![營館區會日]))|(?:高鐵|[台臺]鐵|火車|新幹線|[飛班]機|航班|[機車船門]票|接送|包車|叫車|計程車|渡輪|住 ?(?:\\d{1,2}|[一二兩三四五六七八九十]) ?[晚天]|(?:[券票卡]|pass)) ?(?:時間|[是在])?[（(：:]? ?＠${NOT}|(?:看|查|留意|注意) ?＠[^，。；]{0,4}(?:天氣|預報)|＠ ?(?:啟用|開通)|(?:[貓狗]|寵物|毛小?孩)[^，。；＠]{0,6}＠|＠ ?門票|＠ ?的(?:(?:票|房|住宿|飯店)(?!價)|[早午晚]餐|餐廳(?![很都多])|位子|[門車機船]票(?!價)|行程|班機|高鐵)`);
const BEFORE = new RegExp(`(?:(?:[去回]程|出發日?|啟程|[取還領交]車|入住|退房|登機|起飛|抵達|[回返][台國家]|訂|預約|搶|買|住|請(?:[半\\d一兩三四五] ?天)?假) ?(?:日期?|時間|[是在改])?[：:]?|check[- ]?(?:in|out)|(?:最後一|頭一)[天晚] ?[（(：:|｜／/–—-]?) ?(?:(?:週|星期|禮拜)[日天一二三四五六] ?[（(]? ?)?＠${NOT}`, 'i');
const doing = (said: string) => AFTER.test(said) || BEFORE.test(said);
/** 一定在第一天的、一定在最後一天的。前面少一天，還是第一天出發；後面多一天，就晚一天回來、晚一天還車 */
/** 第一天的是去程，最後一天的是回程：「3/12 早上六點去機場」「3/15 下午三點的飛機」 */
const AIR = /機場|空港|航廈|[飛班]機|航班|起飛|登機|利木津|關空|桃機|(?<![起高])飛(?=[^ ，。；、）)牛機行碟鏢魚鼠龍鳥塵])/, TW = '(?:桃園|松山|[台臺]北|高雄|小港|[台臺]中|[台臺]南)', ARROW = ' ?(?:→|⇒|➔|➜|->) ?', STOPS = '(?=$|[ ，。；、）)])', HOUR = '(?:[早晚午才就]|(?:早上|上午|中午|下午|傍晚|晚上)? ?(?:\\d{1,2}[:：]\\d\\d|(?:\\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?點半?)?) ?';
const TICKET = '(?:高鐵|[台臺]鐵|(?<!小)火車|客運|[機船]|(?<=[＠ ])車)票|[上下登]船|(?:高鐵|[台臺]鐵|自強號?|普悠瑪) ?\\d', PETS = '(?:[貓狗]|寵物|毛小?孩)';
const OUT = new RegExp(`${AIR.source}|${TICKET}|${PETS}[^，。；＠]{0,4}送|送[^，。；＠]{0,3}${PETS}|去程|出發|啟程|出[境國]|抵達|降落|落地|進市區|[才剛]到|到得|[晚早]到(?!底)|到${STOPS}|＠ ?${HOUR}[去送取領]${STOPS}|(?:車站|高鐵站?|港口|碼頭)[^，。；]{0,4}集合|(?:港|碼頭)[^，。；＠]{0,3}[搭坐]船|船[^，。；＠]{0,12}開(?![放銷到往])|集合[^，。；]{0,4}(?:車站|高鐵|港口|碼頭)|${TW}[^，。；]{0,4}${ARROW}`), BACK = new RegExp(`[回返][到抵]?(?:程|國|家|[台臺](?![南中東]))|(?<!晚上|晚間|再|先)回來(?!飯店|旅館|民宿|[拿領取還再])|＠ ?${HOUR}回${STOPS}|(?:高鐵|[台臺]鐵|火車|自強號?|普悠瑪|客運|船)[^，。；＠]{0,4}回(?![憶味頭])|船[^，。；＠]{0,3}離開|最後一班船|[回飛](?:桃園|松山|小港)`);
const HOME = new RegExp(`${AIR.source}|${BACK.source}|${TICKET}|接回?${PETS}|${PETS}[^，。；＠]{0,5}接|(?<!信用)退卡|退(?:悠遊卡|西瓜卡|押金)|到家(?!樂)|還車|歸還|把車還|[點分早午晚\\d] ?還${STOPS}|＠ ?[還接](?:的|${STOPS})|${ARROW}(?:${TW}|成田|羽田)|回到?(?:高雄|新竹|嘉義|花蓮|宜蘭|屏東|基隆|苗栗|彰化|雲林|南投|新北)|回到[台臺][中南東]`), /** 寫在最後一天裡，後面又多了一天就不對的 */ ENDING = new RegExp(`${HOME.source}|最後(?:一[天晚]|半天|一?個(?:早上|上午|下午|晚上))`), /** 「3/16 是最後一天」「第五天（最後一天）」 */ LAST = /＠ ?(?:就?是 ?|[（(] ?)?最後一天/;
/** 回程前一天為了趕飛機、收東西才做的事。回程那天搬了，這一天也要跟著搬：「3/16 早上六點的飛機，前一晚（3/15）住機場附近」 */
const EVE = /前一?[天晚]|報到|劃位|預辦登機|起(?:就|才)?(?:可以?|能)辦|機場|晚上|深夜|半夜|睡|打包|行李|預約|叫車|2[0-3][:：]\d\d/, /** 住機場附近，是為了隔天一早的飛機 */ NEAR = /(?:住|睡|過夜)[^，。；]{0,5}機場|機場[^，。；]{0,5}(?:過夜|[飯旅][店館]|住)/, PACK = /(?:打包|收拾|整理|收)[^，。；]{0,2}行李|行李[^，。；]{0,3}[寄送][^，。；]{0,6}機場|(?:線上|網路|手機|預先)(?:報到|劃位|選位|check[- ]?in)|預辦登機/i;
/** 回程還是最後那一天，只是前面多了、少了一天：那天晚上住哪裡、吃什麼是跟著那一天走，講得出是為了回程的才跟著回程 */
const RUSH = new RegExp(`${PACK.source}|前一?[天晚] ?[（(:：]? ?＠|劃位|起(?:就|才)?(?:可以?|能)辦|機場|打包|裝箱|行李[^，。；]{0,3}收|早點?睡|鬧鐘|加[滿好]?油|(?:叫|約)[好了]?(?:車|計程車|接送)`, 'i');
/** 頭尾那一天拿掉了，還是要在新的第一天取車、入住，新的最後一天退房。中間那一天拿掉了，前一晚還是住那裡，隔天早上才退房。多了一天就不一定：取車跟著原本那一天，退房要看那一晚住哪裡 */
const OPEN = /[取領]車|入住|(?<!線上 ?|網路 ?|手機 ?)check[- ]?in/i, CLOSE = /退房|check[- ]?out/i;
/** 同一句還講了那天要去哪裡：「3/13 退房後去水族館」「3/15 回程前去國際通」。那是跟著那一天走的，不跟著去程、回程、取車、退房搬。去機場、去拿行李、去買交通卡是那一趟路上的事，「出發去沖繩」是講整趟，都不算 */
const BUSY = /(?<!出發|啟程|[回過出進離飛])去(?!$|[ ，。；、）)]|程|年|的|過|掉|電|[^，。；去]{0,8}(?:[取領還]車|入住|退房|報到|check|機場|車站|飯店|旅館|民宿|住宿|門市|櫃[台檯]|碼頭|航廈|超商|便利商店|ATM|行李|加油|換[錢匯外現日]|買[^，。；]{0,4}[票卡券]))|(?<!出發|啟程)(?:前往|開[車到往]?[去到往上]|順路到)(?![^，。；去]{0,8}(?:機場|車站|飯店|旅館|民宿|住宿|門市|碼頭))|逛|參觀|泡湯|爬山|浮潛(?!季)|潛水|玩(?!具)|吃(?![不得到完早])|賞[花櫻楓鯨鳥月](?![人客名季期])|看(?:夜景|夕陽|日[出落]|海|風景|星星|展|表演)/i;
/** 寫在某一天裡、從那天算的：「明天（3/15）要還車」 */
const NEXT_DAY = /(?:[今明後昨隔翌][天日早晚]|前一[天晚]) ?[（(:：]? ?＠/;
/** 用到回家那天的：「3/13–3/15 租車」多玩一天就多租一天。「3/12–3/15 wifi 機」整趟都要，前面多一天也要。住哪裡不一定，不算 */
const CAR = /[租用包]車|自駕|車[子輛]?[^，。；]{0,4}[租訂]/, PET = new RegExp(PETS), COVER = new RegExp(`[租用包]車|自駕|wi-?fi|網[路卡]|\\be?sim\\b|漫遊|保險|請假|休假|整趟|全程|[平遊便]險|(?:pass|周遊券|[票券卡])(?:(?!只?到)[^，。；＠]){0,6}＠(?! ?以?前)[^，。；＠]{0,5}(?:啟用|開通|[生有]效|起連續)|${PET.source}`, 'i'), STAY = /住|宿|房|飯店|旅館|晚(?![上間餐點飯])/;
/** 店沒開：「公休」「店休」「休息」。「下午回飯店休息」「先休息半天」是他要休息 */
/** 晚上出發、隔天一早才到：「3/12 23:40 起飛，3/13 06:30 抵達」。中間多一天、變成同一天都不對 */
const DUSK = /^ ?(?:[（(][^）)]{1,4}[）)] ?)?(?:晚上|晚間|深夜|半夜|傍晚|跨夜|(?:1[89]|2[0-3]) ?[:：點])/, DAWN = /^ ?(?:[（(][^）)]{1,4}[）)] ?)?(?:早上|一早|清晨|凌晨|上午|(?:0?\d|1[01]) ?[:：點])/, LINER = /[飛航船車]|班機|巴士|渡輪|客運|→|轉機|[A-Z]{2} ?\d{2,4}/;
const SHUT = '(?:(?:公|(?<!飯)店)休|(?<!回[^，。；＠]{1,6}|先|稍微?|好好|可以|中途|多|坐下來?|找[^，。；＠]{0,3}地方)休息)';
/** 外面的事，不會因為他改天去就跟著改 */
const WORLD = new RegExp(`${SHUT}|休[館業園市假]|維修|停修|故障|匯率|發薪|點燈|燈光秀|光雕|夜間(?:特別)?(?:拜觀|參拜|開放)|滿 ?[\\d,]{3,}[^，。；＠]{0,4}[送折減贈抵]|滿[額千百]|回饋|佛日|禁酒|不賣酒|齋[戒月]|停[駛業辦航開班電水]|閉[館園]|封[路街閉山園館橋]|放水|施工|整修|完工|遊行|管制|罷工|颱風|國定假日|補[班假]|連假|黃金週|[寒暑春放收]假|開學|嘉年華|[大普補]選|選舉|投票|改(?:時刻|點(?![餐菜心])|收)|提[早前](?:[開關][門店]|打烊|休息|結束|營業|開放|收攤)|最[晚後][^，。；＠]{0,2}入[場園]|(?:入[場園]|開放|營業)時間|有(?:空位|位子|空房)|[燈花]季|燈[會節]|花[期況]|[櫻梅桃荷]花|楓|[滿盛]開|祭|[慶盛]典|典禮|廟會|繞境|市集|[特會個畫書車具漫]展|展[覽出期]|週年慶|演唱會|音樂[會節]|馬拉松|煙火|比賽|開[賣幕放始]|漲價|調[漲整]|優惠|特[價賣]|拍賣|清倉|折(?!返)|免(?:費(?!取消|改)|[收手])|補助|截止|剛好|[碰遇][到上]|適逢|月份?的|賣[完光]|完售|售[完罄]|額滿|客滿|訂滿|滿[房座]|只?剩|[漲退滿乾大小]潮|潮[汐位]|日[出落][^＠，。；\\d]{0,4}\\d|[球決初]賽|[棒籃足]球|表演|舞台劇|話劇|音樂劇|[日月][環全]?食|流星|首映|生日|紀念日|[婚喪典]禮|喜[宴酒]|上[班課]|開會|[考面]試|[回看門]診|看醫生|看牙|牙醫|手術|繳[房租費錢稅]|房租|[卡學電水話]費|帳單|醫院|疫苗|期[末中]考|交報告|[值輪]班|上[大小]?[早晚夜]班(?![機車次飛船])|[進回]公司|出差|家長[會日]|運動會|校慶|(?<![季細環關情調禮])節(?![目省約奏能電氣])|元旦|跨年|除夕|過年|清明|端午|中秋|聖誕|[春秋]分`);
/** 開好幾個禮拜的：他自己那天要去看的，差幾天還是看得到。「3/14 去哲學之道看櫻花」跟著那一天走；改到下個月就不一定了 */
const SOFT = /點燈|燈光秀|光雕|夜間(?:特別)?(?:拜觀|參拜)|[櫻梅桃荷]花|楓葉?|花[季期]|賞[櫻楓]|[特個書畫漫]?展(?:覽|出)?/g;
/** 日子是定的：演唱會、球賽那天就是那天，他改天去也不會跟著改。「3/14 煙火那天回程」講的還是他的回程 */
const EVENT = /演唱會|音樂[會節]|見面會|[球決初]賽|比賽|[棒籃足]球|馬拉松|煙火|花火|(?<=[^，。；＠])祭(?!品|祀)|遊行|晚會|廟會|繞境|首映|婚禮|喜[宴酒]|生日|慶生|跨年|公演|跟[^，。；＠]{1,6}(?:碰面|見面|碰頭)|跟[^，。；＠]{0,4}(?:朋友|同[事學]|客戶|親戚|學[長姐姊弟妹]|老師|廠商)[^，。；＠]{0,3}[吃喝聚約]|約了?(?:朋友|同學|客戶|親戚)/, RIDE = /[去回]程|出發|啟程|[取還領交]車|入住|退房|飛機|班機|高鐵|[台臺]鐵|機場/;
/** 別人自己的班機、車票：「媽媽 3/13 晚上才到」「爸媽 3/14 先回台灣」。行程怎麼改，他們哪天到不會跟著改 */
const THEM = (() => { const who = '(?<![跟和與陪帶接找約])(?:[爸媽]|父母|公婆|岳[父母]|爺爺|奶奶|阿[公嬤姨姑伯叔婆]|外[公婆]|[姐姊妹弟哥]|朋友|同[事學]|親戚|[他她]們?|老[公婆]|[男女]友)', go = '(?:才[到來加]|先(?:[回走離]|飛[回走])(?!飯店|旅館|民宿|房間|住處)|晚[一兩]?[天點]?[到來]|到(?=$|[，。；、）) ])|抵達|飛[來到]|加入)', gap = '[^，。；＠]'; return new RegExp(`${who}${gap}{0,4}＠${gap}{0,6}?${go}|＠${gap}{0,6}?${who}${gap}{0,4}?${go}`); })();
/** 他自己要做的事，可是前面沒列到的：「3/14 參加免費導覽」「3/14 舞妓表演，先訂位」。同一句還有外面的事，程式看不出來要不要換，就列出來 */
const PLANS = /先(?:買|訂|預|約|搶|報名)|參加|報名|改去|[卡佔搶]位|[安編]?排在|留到/, THEN = /先(?:買|訂|預|約|搶|報名|上網)|[開關]門(?:就|前)[到去排]|[買訂][票位]|預約|集合|報名|起床|[卡佔搶]位|早點(?:出|去|到)|提早|安排|改(?:去|排|搭|走|成|為)|再(?:去|逛|來|排)|(?:點半?|\d{1,2}[:：]\d\d) ?(?:以|之)?前(?:就?要?)?(?:[到去]|出[門發]|抵達|進場|入場)/;
/** 「3/14 環球影城，八點前要到」：只寫了地方，看後面那一小句 */
const MEANT = /^[，；、 ]{0,2}(?:先(?:訂|預約|買票|搶票)|[^，。；]{0,8}前(?:就?要?|得)?(?:到(?!期)|進場|入場|入園|抵達)|記得(?:訂|預約|帶))/;
/** 出發前一天、回來那天跟這一趟有關的。「3/17 回診」「3/17 交報告」不是 */
const AROUND = /行李|打包|收拾|換[錢匯日外]|充電|下載|到家|回到|[還寄領]|機場|早點睡|出發|天氣|前一天|隔天|確認|加油|時差|洗衣|接(?:[回貓狗]|$|[ ，。；、）)])|送去|[才剛]到/;
/** 自己家裡、公司本來就有的事：少玩一天，還是那天要做 */
const LIFE = /上[班課]|上[大小]?[早晚夜]班(?![機車次飛船])|[值輪]班|[進回]公司|出差|收假|家長[會日]|運動會|校慶|畢業典禮|[兒女孩]子?[^，。；＠]{0,3}(?:比賽|表演|發表)|有課|開[會學]|[考面口]試|期[末中]考|醫院|看報告|疫苗|[卡學電水話]費|帳單|[回看門]診|看醫生|看牙|牙醫|手術|繳[房租費錢稅]|房租|交[報作]|學校|婚[禮宴]|喜[宴酒]|聚[餐會]/, /** 也可能是在那裡辦的 */ PARTY = /婚[禮宴]|喜[宴酒]|聚[餐會]/, /** 一段日子只寫了在哪裡：「3/14–16 大阪」 */ STINT = /^(?!.*(?:活動|期[間限]|檔期|預[售報計]|早鳥|限[定量時]|公告|開放|營業))(?:[^＠，。；]{0,3}＠ ?[^＠，。；、\d\s]{2,6}|[^＠，。；、\d\s（(]{2,6} ?[（(：:]? ?＠ ?[）)]?)$/;
/** 說的是那裡那天有什麼、開到幾點，不是他要做什麼：「3/13 晚上公園有露天電影」「3/14 看五月天」 */
const THERE = new RegExp(`(?<!沒)有(?!沒有|[空點事時機效]|一[點些起天])|(?<!有)沒(?:開|營業|有(?!安?排|行程|要|訂))|都是|不能|禁止|營業|打烊|＠${AMID}{0,8}看(?!夜景|夕陽|日[出落]|海|風景|星星|天氣|預報|一下)`);
/** 生日、紀念日那天的安排是為了它排的 */
const BIRTH = /生日|慶生|(?<!和平|228|開國|獨立|建國|行憲|光復)紀念日|求婚/, /** 人的事，日子是定的，那天拿掉了還是那天：「3/13 晚上八點要開會」「媽媽 3/13 才到」 */ STAYS = { test: (said: string) => LIFE.test(said) || THEM.test(said) || BIRTH.test(said) };
/** 講的是別的東西會怎樣，不是他要做什麼：「3/14 超市下午就關」「3/14 山路可能封」。不跟著同一句的其他日子搬 */
const SELF = new RegExp(`＠ ?(?:[（(]?(?:週|星期|禮拜)?[日天一二三四五六][)）]? ?)?(?![我你妳]|大家|行程|走|[早晚]|[中下]午|傍晚|[看等])[^，。；＠ \\d]{2,8}?(?:就(?!好|行|可以|[去到要先])|可能|恐怕|應該|預計|會(?![合面議場員])|很|非常|超(?![市商])|蠻|比較|不太|不(?:賣|開|收|給|供|提供|接|載)|無法|全面|暫[停時])`), /** 還剩幾張、滿了沒，是那一天的。換了一天就不一定 */ FULL = /只?剩(?![下餘])|快要?(?:賣完|賣光|滿|客滿|額滿)|(?:已經?|都)(?:賣完|賣光|滿|客滿|額滿|訂滿)/;
/** 那一天本來就是那樣：「3/13 是週末」「3/13 國際通人很多」。換到星期三就不是了 */
const CLAIM = /(?<!有)沒有?開(?![車始伙]|[^，。；＠]{0,3}(?:就|的話))|[不沒]有?營業|班次[^＠，。；]{0,4}[多少]|減班|加班車|(?:[就都會]|[提較]早|早早|很早|提前)(?:關|打烊)(?![掉上燈機好火窗係於心])|關得早|早關|關門(?!前)|擠[滿爆]|[爆塞]滿|人潮|人[會很最比較蠻超]*[多少擠]|塞車|車[會很最比較]*多|擁擠|房價|(?:週末|平日|假日)[^＠，。；]{0,2}＠|＠ ?[是為逢遇]?[到上]? ?(?:週末|平日|[例連]?假日)/;
/** 已經發生的、寫著哪天查的。是哪一天跟他哪天去沒有關係 */
const PAST = /＠ ?查|查[於自證]?＠|確認過|更新|公[布告]|宣[布告]|截至|為止|統計|新開|剛開|開店|搬[到家遷]|改[名版建裝]|啟用|通車/;
const LATER = new RegExp(`＠ ?${SINCE}`), /** 那天的票、場次到哪天為止、哪天開始搶 */ DEADLINE = /截止|開[賣放搶]|抽籤|公布|發表/, /** 取消、付款的期限是從那天算的。那天換了，期限不知道 */ CANCEL = /＠ ?(?:以?前|之前)[^，。；＠]{0,6}(?:取消|退[費款票改訂]|改期|更改|付[清款])/;
/** 那幾天的天氣。「下雨的話」是他的打算，不是預報 */
const COLD = /^(?!.*(?:如果|的話|萬一|要是|決定)).*(?:[°℃]|\d ?度(?!假)|預報(?:會|說|是)|會(?:下雨|變天|放晴)|轉[雨晴陰涼冷熱]|放晴|變天|變[冷熱]|[積下飄暴大]雪|[風浪](?:很|會|超)?大|強風|濃霧|起霧|結冰|豪雨|寒流|降溫|沙塵暴?|(?:都?是|會是|有)[大小]?(?:[晴雨陰]天|雨(?![具傘衣鞋備])|好天氣))/, SKY = /^(?!.*(?:如果|的話|萬一|要是|若(?!干)|[看查][^，。；]{0,4}(?:天氣|預報)|決定|雨[備具衣傘鞋]|下雨[就再時改]|雨天[備就再改]|備案|遇雨)).*(?:天氣|氣溫|[晴雨陰]|[°℃]|\d ?度(?!假)|轉[雨晴陰涼冷熱]|放晴|變天|變[冷熱]|[積下飄暴大]雪|[風浪](?:很|會|超)?大|強風|濃霧|起霧|結冰|豪雨|寒流|降溫|沙塵暴?)/;
/** 已經訂好的。要改期得他自己去改，寫的日子不能動。「訂好了再…」「預約成功後…」是還沒訂，「沒抽到」也不是 */
const YET = '(?! ?(?:就|再|才|以?後|之後|的話|沒|嗎|率|機率|前|之前))', HELD = new RegExp([`已經?[訂買約付購預搶劃](?![^，。；]{0,2}[滿完光空])`, `[訂買約付購搶劃][好到妥]?了(?!就|再|以?後|之後|的話|沒|嗎)`,
  `(?<![沒未等要][^，。；]{0,5})(?:訂[位房票購]|預[約訂]|[購訂付]款|購票|報名|劃位|候補)(?:已經?)?(?:成功|完成)${YET}`, `(?<![沒未等要][^，。；]{0,3})完成(?:訂[位房票購]|預[約訂]|購票|付款|報名|劃位)${YET}`, `已經?(?:刷卡|開票|出票|取[票得]|領[票取到]|入手|報名|劃位|付款|匯款|結帳|下[訂單]|成立|繳[費錢款]|拿到票|搞定|中籤|抽[中到])${YET}`,
  `已經?(?:跟[^，。；]{1,6})?(?:講好|說好|保留|留位)|已經?候補|候補中|[還正]在候補|(?<![沒未要])有訂[位房](?![的才者制優])|訂[位房票] ?OK`, `[（(](?:已經?)?(?:訂|買|約|付|預約|預訂|確認|搞定)(?:好|完|妥|完成)了?[）)]`, `(?<!(?:營業|開放|有開|公休|官網|時間)[^，。；]{0,12})已確認(?=$|[ ，。；、）)])`, `(?:訂單|訂位|訂房|預約|預訂|確認|訂票)(?:編號|代[號碼]|號碼|番號|碼) ?(?:是|為|[：:])? ?[a-z\\d#-]*\\d`, `確認[信函](?:已經?)?(?:收到|寄[來到]了?|來了)|(?<!沒|還沒|未)收到[^，。；]{0,6}確認[信函]`, `(?<![沒未能要會是若]|如果|萬一|沒有|有沒有)(?:抽[到中]|中籤)(?![^，。；]{0,3}(?:就|再|才|以?後|之後|的話|嗎|率))`].join('|'), 'i'), /** 大部分的句子一個這種字都沒有，先看一眼就好 */ BOOKED = { test: (s: string) => /[已了成完好妥號碼確抽籤候]|有訂|ok/i.test(s) && HELD.test(s) };
/** 他說改好期了，那一小句的日子也不跟著換：「3/13 停駛，已經訂好 3/14 的船票」改的是船票。自己就是訂好的那一句才換：「已經訂好 3/13 的演唱會」 */
const fixed = (said: string) => !BOOKED.test(said) && (WORLD.test(said) || /沒(?:開|營業|有)|不能|禁止|打烊/.test(said));
/** 「第四天週一，美術館休館」：星期幾換了，後面那一句就不對了 */
const DAILY = new RegExp(`${CLAIM.source}|${SHUT}|休[館市業]|[不沒]有?[開營](?!車|放)|平日|[例連]?假日|週末|市集|人[會很最比較蠻超]*[多少擠]`);
/** 說的是那一天本來就是那樣：「第 3 天是連假」「第 2 天會下雨」。出發日換了，就不一定了；只是拿掉一天，第 3 天還是那個日子，這一句還是真的。看星期幾的（「第 3 天是週末」）回 7：差一個禮拜還是真的 */
const fact = (said: string) => WORLD.test(said) && /＠ ?(?:就?[是有遇逢碰]|剛好)/.test(said), tied = (said: string) => (SKY.test(said) || ONCE.test(said) || THEM.test(said) || fact(said) ? 1 : CLAIM.test(said) ? 7 : 0);
/** 他那天的安排是衝著這個去的、繞著這個排的：煙火、退潮、人少、免費、罷工 */
const LURE = new RegExp(`${EVENT.source}|人[會很最比較蠻超]*[多少擠]|人潮|擁擠|塞車|排隊|免費|平日價|[票特半]價|加價|優惠|門票|市集|弘法市|天神市|表演|秀|點燈|祭|[燈雪花]節|典禮|潮|月亮|滿月|流星|[日月][環全]?食|施工|維修|停[駛班電水]|封[路街閉園山]|罷工|管制`);
/** 只在講日曆、天氣、哪裡沒開：「第 3 天是週日，很多店休息」。行程搬走了，第 3 天還是那個日子，這一句還是真的 */
const calmly = (said: string) => !LURE.test(said);
/** 只有那一天才有、才不能去的：「第三天晚上煙火大會」「第 2 天公休」 */
const ONCE = new RegExp(`${EVENT.source}|典禮|祭|市集|表演|(?:公|(?<!飯)店)休|休館|停[駛班電水]|封路|國定假日|連假|補班|罷工|維修|施工|佛日|禁酒|齋[戒月]|燈光秀|點燈|[春秋]分|[夏冬]至|滿月|[大小退漲乾滿]潮|[日月][環全]?食|流星|弘法市|天神市|元旦|除夕|初[一二三](?!次)|情人節|[母父]親節|聖誕|耶誕|萬聖|中秋|端午|清明|紀念日|每月第`);
/** 從去的那天算的：「護照效期要到 2027/9/12 以後」「出發前一週（3/5）再確認」「提早兩週（2/26）訂」 */
const VALID = /效期.{0,3}(?:要|至少|得|須)|出發前[^＠]{0,6}＠|(?:(?:前|提[早前]) ?(?:\d{1,3}|[一二兩三四五六七八九十半]{1,3}) ?(?:天|日|週|個?星期|個?禮拜)|(?:\d{1,3}|[一二兩三四五六七八九十半]{1,3}) ?(?:天|日|週|個?星期|個?禮拜)前)[^＠，。；]{0,3}[（(] ?＠/,
  /** 照月份算的，不是固定幾天：「乘車日前一個月（2/12）開賣」，四月二十一號的票是 3/21 */ MONTHLY = /前 ?(?:\d|[一兩二三四五六]) ?個月|(?:\d|[一兩二三四五六]) ?個月 ?以?前/, /** 出發前要辦好的事：「3/1 前要先填好」 */ DUE = /＠ ?(?:以?前|之前)(?:就|都|一定)?(?:[要先得]|記得|[訂買填辦換領]好)/;
/** 單獨寫的星期幾：「週六下午場」。「每週六」「週一休」「週四到週日」講的是幾點開，不是哪一天去 */
const ALONE = /(?<!(?:週|星期|禮拜)[日天一二三四五六] ?[、和或跟到至~～–-] ?)(?<![每逢]|[\d日號] ?(?:是 ?)?)(週|星期|禮拜)([日天一二三四五六])(?= ?(?:早上|上午|中午|下午|傍晚|晚上|清晨|凌晨|[早午晚][場餐]|\d{1,2} ?[:：點]|[去回]程|出發|[回返][台國家來]|入住|退房|[取還]車|那[天場晚]|的(?:票|位子|場|班次|高鐵|飛機|火車)))/g;
const RULE = new RegExp(`每|${SHUT}|休館|固定|營業|打烊|[才都會]開|最(?:好(?!吃)|適合|美|佳|[便貴冷熱盛]|多(?!路)|漂亮|[晚後終][^，。；＠]{0,2}(?:入|進|收|點餐|受理))|通常|多半|平常`);
/** 這一小句在講他自己要做什麼。rest 是後面那幾小句 */
const acts = (said: string, rest = '') => { const x = said.replace(NTHS, '').replace(/[去到往][^，。；＠]{1,6}的(?=路|捷運|地鐵|電車|公車|巴士|客運|接駁|車|船|班次|高鐵|火車)/g, ''); return doing(x) || ROAM.test(x) || BUSY.test(x) || PLANS.test(x) || THEN.test(rest); };
/** 「四週前（2/14）開賣」「前 14 天（2/28）」是提早幾天。「出發前一週」從出發那天算，不在這裡 */
const early = (said: string) => { const r = /(?<!出發)(?:前|提[早前]) ?(\d{1,3}|[一二兩三四五六七八九十]{1,3}) ?(天|日|週|個?星期|個?禮拜)|(\d{1,3}|[一二兩三四五六七八九十]{1,3}) ?(天|日|週|個?星期|個?禮拜)前/.exec(said); return r ? num(r[1] ?? r[3]) * (/[天日]/.test(r[2] ?? r[4]) ? 1 : 7) : 0; };
const WEEKLY = /[週期拜][日天一二三四五六]/;
/** 沒跟著換的星期幾：「3/13 集合，週六地鐵班次少」。「每週六」「週一休館」是平常就那樣；寫了「明天（週一）」的是隔天 */
const loose = (text: string) => { const out: { w: number; plus: number }[] = []; if (WEEKLY.test(text)) for (const p of text.split(/[，。；！？!?;\n]/)) { let rule: boolean | undefined; if (WEEKLY.test(p)) for (const r of p.matchAll(/(?:週|星期|禮拜)([日天一二三四五六])/g)) { const a = /([今明後昨隔])[天日早晚][^＠]{0,4}$/.exec(p.slice(Math.max(0, r.index - 6), r.index))?.[1]; if (a || !(rule ??= RULE.test(p))) out.push({ w: weekAt(r[1]), plus: a ? { 今: 0, 明: 1, 隔: 1, 後: 2, 昨: -1 }[a]! : 0 }); } } return out; };
/** 外面的事只講到哪天為止：「燈會到 3/21」「3/15 前免費」。提早回家，還是真的。tail 是「燈會 3/12 到 3/21」後面那一個 */
const until = (said: string, tail: boolean) => (tail || /(?:到|至)[^，。；＠]{0,3}＠(?! ?(?:才|起|開始))|＠ ?(?:為?止|截止|結束(?!以?後|之後)|(?:以|之)?前(?![一兩二三\d往去]))/.test(said)) && [WORLD, RULE, THERE].some(r => r.test(said));

/** 一份行程最多看幾個字、幾句、幾個日子（第幾天也算）。三、四天的兩三千字、一百多句、不到十個日子，排滿一個月也才兩萬字。有人塞滿日子，改一次出發日就要算半秒，主機上的人都在等 */
const CHARS = 50_000, LINES = 3000, DATES = 300;
/** 還能不能看。數的是寫了幾個日子，不是看了幾次：改第二次出發日，每一句要多算一遍，不能因為這樣就漏掉後面幾天 */
const meter = () => { let chars = CHARS, lines = LINES, dates = DATES; const n = (s: string, r: RegExp) => s.match(r)?.length ?? 0; return (s: string) => (chars -= s.length) >= 0 && (lines -= 1 + n(s, /[。\n]/g) + n(s, /週|星期|禮拜/g) / 2) >= 0 && (dates -= n(s, /[０-９]/g) + n(s, /[\d一二三四五六七八九十] ?[/月-] ?[\d一二三四五六七八九十]|(?<![月/] ?\d{0,2})\d ?[日號]|[第前頭後] ?[\d一二兩三四五六七八九十]{1,3} ?[天晚夜日、~～–—到至和與跟及-]|(?<![a-z\d])(?:day ?|d)\d/gi)) >= 0; };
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
const ticket = (c: Obj) => { const d = `${+c.date.slice(5, 7)}/${+c.date.slice(8)}`; return c.label.includes(d) ? c.label : `${d} ${c.label}`; }, job = (r: Obj): Obj => ({ date: r.date, label: r.item }), /** 字裡寫了哪一天的，看它自己那一句就好 */ bareDay = (r: Obj) => isISODate(r.date) && !!r.item && !groups(r.item, r.date).length && r.item.search(NTHS) < 0;
interface Booking { s: string; at: string; /** 在哪一塊 */ k: string; c: Obj }
const bookings = (t: Trip): Booking[] => [
  ...rides(t).map(({ c }) => ({ s: mark(ticket(c)), at: '交通', k: 'transport', c })), ...(t.reminders ?? []).filter((r: Obj) => BOOKED.test(r.item ?? '') && bareDay(r)).map((r: Obj) => ({ s: mark(ticket(job(r))), at: '待辦', k: 'reminders', c: job(r) })), ...(t.hotelAreas ?? []).flatMap((a: Obj) => (a.options ?? []).filter((o: Obj) => o.booked === true && o.name).map((o: Obj) => ({ s: mark(o.name), at: '住宿', k: 'hotelAreas', c: {} })))];
/** 有寫日子的待辦、還沒訂的票。那天拿掉了，就用這一句列出來：「3/13 美麗海水族館門票」 */
const dues = (t: Trip): { s: string; at: string }[] => [...(t.reminders ?? []).filter((r: Obj) => isISODate(r.date) && r.item && !BOOKED.test(r.item)).map((r: Obj) => ({ s: mark(ticket(job(r))), at: '待辦' })), ...(t.transport?.candidates ?? []).filter((c: Obj) => isISODate(c.date) && c.label && !sold(c)).map((c: Obj) => ({ s: mark(ticket(c)), at: '交通' }))];
/** 這間住哪幾晚（從 0 算），看每天寫住哪裡。認不出來，就當作每一晚都住：寧可多講，不要訂好的房間悄悄不對 */
const sleeps = (t: Trip, name: string) => { const x = (s = '') => s.replace(/[\s・·,，()（）-]/g, '').toLowerCase(), a = x(name); return t.days.flatMap((d, i) => { const b = x(d.stay?.name); return b && (a.includes(b) || b.includes(a)) ? [i] : []; }); }, nights = (t: Trip, name: string, n: number) => { const list = sleeps(t, name); return list.length ? list : Array.from({ length: Math.max(1, n - 1) }, (_, i) => i); };
/** 一張票在講去程還是回程。沒寫的看路線：回到去程出發的那裡，或從國外回台灣的就是回程；第一天搭的車、飛機是去程 */
function trips(t: Trip): (c: Obj) => string {
  const TW = /^(?:桃園|松山|台北|高雄|小港|台中|台南)/, ride = (c: Obj) => ['flight', 'hsr', 'tra', 'train', 'bus', 'ferry'].includes(c.kind), leg = (c: Obj) => String(c.label ?? '').replace(/臺/g, '台').split(/→|⇒|➔|➜|->|[>＞往到至飛～~—–－]|(?<=[一-鿿）) ])-(?=[ 一-鿿])/).map(x => x.trim().slice(0, 2)).filter(Boolean), all: Obj[] = [...(t.transport?.booked ?? []), ...(t.transport?.candidates ?? [])], from = new Set(all.filter(c => ride(c) && c.date === t.startDate && leg(c).length > 1).map(c => leg(c)[0]));
  return c => { const l = leg(c), to = l.at(-1)!, text = `${c.label ?? ''}，${c.note ?? ''}`; return BACK.test(c.label ?? '') || (ride(c) && l.length > 1 && (from.has(to) || (c.kind === 'flight' && TW.test(to) && !TW.test(l[0])))) ? '回程' : ride(c) ? `去程，${text}` : c.kind === 'car' && !/還/.test(c.label ?? '') ? `取車，${text}` : text; };
}
/** 一塊行程裡寫給人看的句子，和住哪一帶（「那霸（第一、三晚）」），換成 f 說的。found 是查來的那幾格，key 是欄位名，of 是哪一家、哪一項的。說已經訂好的（held）要不要換，它自己看 */
function each(v: Obj, f: (s: string, x: { found: boolean; held: boolean; key: string; of: string }) => string, say = true, found = false, of = ''): void {
  const own = Array.isArray(v) ? of : [v.name, v.label, v.area, v.place].find(x => x && typeof x === 'string') ?? of; for (const [k, x] of Object.entries(v)) {
    const ok = Array.isArray(v) ? say : PROSE.has(k) || FOUND.has(k) || k === 'area', old = found || FOUND.has(k);
    if (typeof x === 'string') { if (!ok) continue; const y = f(x, { found: old, held: BOOKED.test(x), key: k, of: own }); if (y !== x) v[k] = y; } else if (x && typeof x === 'object' && x.booked !== true && k !== 'booked') each(x, f, ok, old, own);
  }
}
export const clip = (s: string, n = 40) => { if (s.length <= n) return s; const a = [...s.slice(0, n * 2 + 2)]; return a.length > n ? a.slice(0, n).join('') + '…' : s; };
/** 一句一句看。mark 是那一句的記號：句子本身，太長的只留前面 */
const cut = (s: string) => s.split(/(?<=[。\n])/), mark = (s: string) => clip(s.replace(/[。\s]+$/, '').trimStart(), 120);
const NUM = '(1[0-2]|[1-9]|十[一二]?|[一二三四五六七八九])', PART = '(?:份|[上中下]旬|[初中底末])?';
/** 「三月上旬」「六到九月」「三月底到四月初」。「五月天」「一月一次」「3 月台」不是 */
const MONTH = new RegExp(`(?<![\\d第個])${NUM}(?: ?月${PART})?(?: ?([、和到至~～–-]) ?${NUM})? ?月(?!天|台(?![灣南北中東])|薪|票(?!價)|費|一次| ?(?:\\d{1,2}(?: ?[~～–—、-] ?\\d{1,2})?|${CN}{1,3}) ?[日號]| ?\\d{1,2}${BARE.source.slice(1)})${PART}(?: ?(?:(起(?!價)|才|開始|以?後|之後)|(以?前|之前)))?`, 'g');
interface Month { since: boolean; until: boolean; all: number[] }
let recent: [string, Month[]] = ['', []];
/** 一句話講到哪幾個月。since 是「三月起」，until 是「三月底前」。換一句要看兩次，記著上一句的 */
const months = (s: string) => (s === recent[0] ? recent[1] : (recent = [s, !s.includes('月') ? [] : [...s.matchAll(MONTH)].map(([, a, j, b, since, until]) => { const x = count(a), y = b ? count(b) : x; return { since: !!since, until: !!until, all: !j || '、和'.includes(j) ? [x, y] : Array.from({ length: ((y - x + 12) % 12) + 1 }, (_, i) => ((x + i - 1) % 12) + 1) }; })])[1]);
const monthsOf = (days: string[]) => new Set(days.map(d => +d.slice(5, 7)));

/** 日子換過、或有日子沒跟著換的句子，現在寫的 → [照哪一天出發寫的, 原本怎麼寫（沒動就是 null）, 對不上這一趟了嗎]。
 *  對不上的是程式看不出該換還是該拿掉的，要 AI 改寫；他看過說這樣就好，就記成照現在這一天寫的。
 *  拿掉一天、插進一天，後面的等於照早一天、晚一天出發寫的。那天整個拿掉了，就沒有哪一天可以記（GONE） */
export type Drift = Record<string, [from: string, was: string | null, bad: boolean, /** 一模一樣的有好幾句，那天拿掉了的是前面這幾句。只有一句的不寫 */ same?: number]>;
/** 那天拿掉了，和同一句裡各搬各的、算不出一個日子的。這兩種記著等他看過，之後再改出發日也不用再算 */
const GONE = '', MIXED = '?';
/** 還照原本的日子寫的那幾句 */
export const lates = (t: Trip | null): string[] => Object.entries(t?.drift ?? {}).flatMap(([s, [, , bad]]) => (bad ? [s] : []));
/** 每一句有幾份。一件待辦、一張票，它自己寫的那一句和「哪一天＋名稱」講的是同一件，只算一份 */
function copies(t: Trip): Map<string, number> {
  const out = new Map<string, number>(), ok = meter(), add = (a: string[]) => { for (const s of new Set(a)) out.set(s, (out.get(s) ?? 0) + 1); }, said = (v: unknown) => { const a: string[] = []; if (v && typeof v === 'object') each(v as Obj, s => { if (ok(s)) for (const x of cut(s)) a.push(mark(x)); return s; }); return a; };
  for (const r of (t.reminders ?? []) as Obj[]) add([...(r.item && isISODate(r.date) ? [mark(ticket(job(r)))] : []), ...said(r)]);
  for (const k of ['booked', 'candidates']) for (const c of (t.transport?.[k] ?? []) as Obj[]) add([...(c.label && isISODate(c.date) ? [mark(ticket(c))] : []), ...said(c)]);
  for (const b of bookings(t)) if (b.k === 'hotelAreas') add([b.s]); const { booked, candidates, ...way } = t.transport ?? {}; for (const [k, v] of Object.entries({ ...blocks(t), transport: way })) if (k !== 'reminders') for (const s of said(v)) add([s]); return out;
}
/** 換掉一塊、換掉一天以後（old 是換之前的）：那天拿掉了的那一句少了幾份，記著的就少幾份，免得剩下的那一句也被當成是拿掉那天的。
 *  還有照舊的日子又寫回來的：AI 手上那份是換日子之前的，照著寫就把換好的蓋回去了。換好的那一句不見、原本的寫法又出現，就是了，照樣列出來 */
export function settle(old: Trip, t: Trip): void {
  const list = Object.entries(t.drift ?? {}), olds = new Map(list.flatMap(([k, [from, was]]) => (was ? [[mark(was), { k, from }] as const] : []))); if (!olds.size && !list.some(([, e]) => e[0] === GONE)) return; const a = copies(old), b = copies(t), fewer = (k: string) => (a.get(k) ?? 0) - (b.get(k) ?? 0), d = t.drift!;
  for (const [k, e] of list) { const n = fewer(k), left = (e[3] ?? 1) - n; if (e[0] !== GONE || n < 1) continue; if (left > 0) d[k] = [GONE, null, true, left]; else delete d[k]; }
  for (const was of olds.keys()) { const back: string[] = []; if (fewer(was) >= 0) continue; for (let x = was, o = olds.get(x); o && !back.includes(x); x = o.k, o = olds.get(x)) { back.push(x); if (fewer(o.k) > 0) { for (const y of back) d[y] = [olds.get(y)!.from, null, true]; break; } } } /* 每天都有一句「幾月幾日早上集合」的，是一整串往前推一天 */
}
/** 記下來的那幾句。那天拿掉了的最要緊：後面那一天的換過來，剛好跟它一字不差，也不能蓋掉它；數好是幾句，拿掉的時候才不會連另外那一句一起拿掉 */
function ledger(t: Trip, m: number) {
  const drift: Drift = {}, seen = new Map<string, number>(); return {
    log(k: string, e: Drift[string]) { const x = drift[k]; if (e[0] === GONE) drift[k] = x?.[0] === GONE ? [GONE, null, true, (x[3] ?? 1) + 1] : [GONE, null, true]; else if (!x || (x[0] !== GONE && (e[2] || !x[2]))) drift[k] = e; },
    /** 那天拿掉了、算不出來的：等他看過，先不動，照樣記著。寫「整趟 5 天」的記著 5：又是五天了就不用看 */
    stuck(k: string) { const e = noted(t, k); if (!e || isISODate(e[0]) || (e[0] === MIXED && e[1] === String(m))) return false; const c = seen.get(k) ?? 0; if (e[0] === GONE && c >= (e[3] ?? 1)) return false; seen.set(k, c + 1); this.log(k, e); return true; },
    done() { if (Object.keys(drift).length) t.drift = drift; else delete t.drift; },
  };
}
export interface Late { s: string; at: string; held: boolean; gone?: true; /** 一模一樣的總共幾句、哪幾句是拿掉那天的 */ of?: [all: number, gone: number] }
/** 那幾句和它們寫在哪裡。只看到「3 月底前無休」，不知道是哪一家。已經訂好的（held）是要去改期，不是把字改掉。gone 是它講的那天已經拿掉了 */
export function placed(t: Trip | null): Late[] {
  const left = new Set(lates(t)), out: Late[] = []; if (!left.size) return out; let all: Map<string, number> | undefined; const put = (s: string, at: string, held: boolean) => { if (!left.delete(s)) return; const [from, , , same = 1] = t!.drift![s], n = from === GONE ? (all ??= copies(t!)).get(s) ?? 1 : 1; out.push({ s, at, held, ...(from === GONE && { gone: true }), ...(n > same && { of: [n, same] }) }); }; for (const { s, at } of bookings(t!)) put(s, at, true); for (const { s, at } of dues(t!)) put(s, at, false);
  const see = (v: Obj | undefined, at: string) => { if (v && left.size) each(v, (s, { held, of }) => { for (const x of cut(s)) put(mark(x), of && of !== s ? `${at}「${of}」` : at, held); return s; }); };
  for (const [k, v] of Object.entries(blocks(t!))) if (k === 'days') v.forEach((d: Obj, i: number) => see(d, `第 ${i + 1} 天`)); else see(v, WHERE[k]); return out;
}
/** 一句一行，給 AI 看的。預設是要它改的那幾句 */
export const behind = (t: Trip | null, held = false): string[] => placed(t).flatMap(x => (x.held === held ? [`${x.at}：${clip(x.s)}${x.gone ? `（那天拿掉了${x.of ? `，一樣的有 ${x.of[0]} 句，只有 ${x.of[1]} 句是` : ''}）` : ''}`] : []));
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
  const here = copies(t); let size = 0;
  const list = had.filter(([k]) => here.has(k)), keep = new Set([...list].sort((a, b) => +b[1][2] - +a[1][2]).slice(0, DATES).filter(([k, v]) => (size += k.length + (v[1]?.length ?? 0)) < 10_000).map(([k]) => k)); return keep.size ? Object.fromEntries(list.filter(([k]) => keep.has(k)).map(([k, v]) => { const n = Math.min(here.get(k)!, v[0] === GONE && Number.isInteger(v[3]) ? v[3]! : 1); return [k, [...v.slice(0, 3), ...(n > 1 ? [n] : [])]]; })) as Drift : undefined;
}

// —— 第幾天 ——
/** 每一天搬去哪裡：原本 n 天，現在 m 天。at 是原本的第 i 天（從 0 算）現在是第幾天，拿掉的是 -1，超過 m 的也是拿掉了 */
export interface Swap { n: number; m: number; at(i: number): number }
const NO = '(?:\\d{1,2}|[一二三四五六七八九十]{1,3})', TO = ' ?(?:[~～–—-]|[到至]) ?', AND = ` ?(?:[、和與跟及~～–—,&＆/-]|[到至]) ?`;
/** 「第 3 天」「第一、三晚」「第 2–4 天」「第 1 天到第 3 天」「Day 2」「D1–D3」。「D2 出口」「D3 登機門」不是 */
const NTHS = new RegExp(`(第 ?)(${NO}(?:(?: ?[天晚夜](?=${TO}))?${AND}(?:第 ?)?${NO}){0,9})( ?(?:[天晚夜]|日(?![本圓元])))|(?<![a-z\\d])(day ?|d(?=\\d))(\\d{1,2}(?:${AND}(?!\\d{1,2} ?[/月] ?\\d)(?:day ?|d)?\\d{1,2}(?! ?${UNIT})){0,9})(?![\\d:.%a-z])`, 'gi'), /** 「D2 出口」「D3 乘車處」「從 D2、D3 出口」「登機門 D3」「維他命 D3」是地方、是東西 */ SPOT = /^(?:(?:[、~～–—,&＆/-]|[和與跟及到至]) ?d ?\d{1,2})* ?(?:[號區] ?)?(?:出口|[出入]站|登機|月台|停車|航廈|公車站|站牌|乘車|上車|候車|[搭坐]車處|櫃[檯台]|座位|窗口|閘門|[區棟館廳號線樓])/i, AFT = /(?:登機門|閘門|出口|月台|座位|維[他生][命素]|車廂|櫃[檯台]|乘車處|停車場|候車[亭區]|房號|包廂|編號)[ ：:]{0,2}(?:d ?\d{1,2} ?[、和與跟及~～–—,&＆/-] ?)*$/i, ITEM = new RegExp(`(${AND})?((?:第 ?|day ?|d)?)(${NO})((?: ?[天晚夜])?)`, 'gi');
/** 「前兩天住那霸」「最後兩天都在北部」「京都車站（前兩晚）」是頭尾那幾天。「前兩天先訂位」「入住前三天免費取消」是提早幾天，不是 */
const ENDS = /(?<=^|[，。；、：:（(\s]|我們|大家|行程|這趟|整趟|最)(前|頭|後) ?(\d{1,2}|[兩三四五六七八九十]) ?([天晚夜])(?:(?= ?[）)（(]| ?[住待在用去玩跑走留排睡是]| ?(?:自駕|租車|包車|安排|行程|集中)|$)|( ?都)(?= ?(?:[住待在要會是去用]|安?排|自駕|租車)))/g;
/** 數的不是這一趟：「連住第三晚半價」「入住第二天」「燈會第二天」「倒數第二天」 */
const OTHER = /(?:倒數|[連續]住|入住|住滿|租車?|使用|啟用|有效|開通|[購買]票|抵達|到達|每[月週年季]|[展季賽祭]|燈[會節]|活動|連假|假期|開[幕展賣])[後的之 ]{0,2}$|(?:時差|TDAC|入境[卡單表])[^，。；]{0,4}$/i, DEAL = /^ ?(?:起|開始|以?後|之後|都|就|可以?|還|也)?(?:[^，。；、]{0,3}(?:半價|[\d一二三四五六七八九半]{1,3} ?折|折扣|降速|限速|斷網|[失過到]期)|(?:免費|優惠|加[價收]|[加再]?送(?:[一兩\d] ?[晚夜天]|[早晚]餐)|減價|收費|退費)|[，, ]?(?:每[天日晚人][^，。；]{0,4}|(?:再|要|只)?[收加付] ?)(?:[¥$＄€]|NT|\d[\d,]* ?[元円塊]|日圓|[收加]))/i,
  /** 票、券、寄物櫃自己在數的：「周遊券第 2 天可以再進場」。「一日券第 2 天用」是他哪一天要用，不是 */ PASS = /(?:[票券證卡櫃]|pass|sim|wi-?fi ?機?|寄物|停車場?)[後的之在 ]{0,2}(?:第 ?[\d一二三四五六七八九十]{1,3} ?天[、和與跟及] ?)*$/i, AGAIN = /^(?:[、和與跟及]? ?第 ?[\d一二三四五六七八九十]{1,3} ?天)* ?(?:可以?再|[也還仍](?:可以?|能|有)|起|開始|以後|之後)/;
/** 「住山上，第二天看日出」是隔天，不是行程的第 2 天。前面講過第一天的，就是在數這一趟 */
const MORROW = /^(?!.*第 ?[一1] ?[天晚]).*(?:[晚夜先隔完券票卡剩冰]|小時|前一天|[當那]天|買回|帶回|打包|外帶)/s;
/** 句子裡的第幾天和這個日子是同一天：「3/15（D4）」「京都（第 1、2 晚，3/12–3/14）」。那個日子講的就是他的行程。days 是原本的每一天 */
const tagged = (s: string, days: string[]) => { const a = /第|d/i.test(s) && /[\d月日號]/.test(s) ? [...s.matchAll(NTHS)].map(r => { const x = [...(r[2] ?? r[5]).matchAll(ITEM)].map(q => num(q[3])); return [x[0] - 1, x.at(-1)! - 1, x.at(-1)! - +!/[晚夜]/.test(r[3] ?? '')]; }) : []; return (all: string[]) => a.some(([p, q, r]) => days[p] === all[0] && (days[q] === all.at(-1) || days[r] === all.at(-1))); };
/** 寫了第幾晚到第幾晚，從 0 算：「第 1、2 晚」「前兩晚」是 [0, 1]。第三個是中間連著的：「第 1–2 晚」。n 是總共幾天 */
const nthNights = (s: string, n: number): [number, number, boolean][] => [...[...s.matchAll(NTHS)].flatMap(r => { const x = /[晚夜]/.test(r[3] ?? '') ? [...r[2].matchAll(ITEM)] : [], sep = x[1]?.[1]; return x.length ? [[num(x[0][3]) - 1, num(x.at(-1)![3]) - 1, x.length === 2 && !!sep && !EACH.test(sep) && !sep.includes('/')] as [number, number, boolean]] : []; }), ...[...s.matchAll(ENDS)].flatMap(([, w, x, u]) => { const v = x === '兩' ? 2 : num(x); return u === '天' ? [] : [(w === '後' ? [n - 1 - v, n - 2, true] : [0, v - 1, true]) as [number, number, boolean]]; })];
/** 一句話裡講到的一天：原本、現在是這一趟的第幾天（從 0 算，出發前一天是 -1）。同一段頭尾的 g 一樣 */
interface Ref { a: number; b: number; g?: unknown; said: string; /** 照日曆算的，沒跟著行程搬 */ kept?: true; /** 只講那天本來怎樣，不是他的安排 */ calm?: boolean }
/** 一段日子寫在哪裡，原本、現在是幾天、幾晚。算不出來的不寫 */
interface Stay { at: number; end: number; days?: [number, number]; nights?: [number, number] }
/** 「共 2 晚」「五天」。「每 2 天」「前 3 天」「第 2 天」「3 天前」「3 天內」不是 */
const TALLY = /(?<![每隔第超滿約早多到半後前頭連續選] ?|超過 ?|[連續]住 ?|[\d.:：/一二兩三四五六七八九十])(\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?([天晚夜])(?![上餐間氣空使堂前內]|以[前內後上]|之[前內後]|後)/g, like = (x: string, v: number) => (/\d/.test(x) ? String(v) : v === 2 ? '兩' : zh(v));
/** 日子、第幾天、頭尾那幾天遮起來，剩下的才是「共 2 晚」「週六地鐵班次少」那種 */
const masked = (s: string, near: string) => { if (!/[\d月日號第前頭後]/.test(s)) return s; let x = s; const hide = (a: number, b: number) => { x = x.slice(0, a) + '＠'.repeat(b - a) + x.slice(b); }; for (const g of near ? groups(s, near) : []) hide(g[0].b?.from ?? g[0].at, g.at(-1)!.end); for (const r of [...s.matchAll(NTHS), ...s.matchAll(ENDS)]) hide(r.index, r.index + r[0].length); return x; };
/** 「四天 NT$8,000」：錢是四天的錢，天數換了就不對。「一天 NT$2,000」還是對的 */
const priced = (s: string) => (s.match(/(?:NT\$?|US\$|[¥$＄€£₩฿]) ?\d[\d,.]*|\d[\d,.]* ?(?:元|圓|塊|日[圓幣元]|韓[元圜幣]|泰銖|港幣|歐元|美[元金])/g) ?? []).length > +/[一每單] ?[天晚日夜]|[/／] ?[天晚日夜]/.test(s);
/** 一段日子變長變短了，旁邊寫的「2 晚」跟著換。看前面最近的那一段，前面沒有就看後面的。odd 是剩不到一晚、算不出來 */
function total(s: string, y: string, from: string, to: string, spans: Stay[]): { y: string; odd: boolean; /** 有寫幾天幾晚的，換過了 */ hit: boolean } {
  const off = (p?: [number, number]) => !!p && p[0] !== p[1]; if (!spans.some(x => off(x.days) || off(x.nights))) return { y, odd: false, hit: false }; const a = [...masked(s, from).matchAll(TALLY)], b = a.length ? [...masked(y, to).matchAll(TALLY)] : []; if (a.length !== b.length) return { y, odd: true, hit: false };
  let out = '', p = 0, odd = false, hit = false; a.forEach((c, i) => { const of = spans.findLast(x => x.end <= c.index) ?? spans.find(x => x.at >= c.index), v = count(c[1]), k = c[2] === '天' || (of?.nights?.[0] !== v && of?.days?.[0] === v) ? of?.days : of?.nights, z = b[i]; if (!k || !off(k) || v !== k[0]) return; if (k[1] < 1) { odd = true; return; } hit = true; out += y.slice(p, z.index) + like(z[1], k[1]); p = z.index + z[1].length; });
  return { y: out + y.slice(p), odd: odd || (hit && priced(s)), hit };
}
/** 換成現在的號碼。一串裡拿掉了幾個就少寫幾個；整個都拿掉的不動，gone 是 true。說的是那一天本來就那樣（「第 3 天是連假」）、或已經訂好的（held），那天換了日子就要講，odd 是哪幾天（從 0 算），seen 是句子裡有這種。
 *  「第 3 天（3/14）」的日子沒跟著換（3/14 退潮），號碼也不換；對不上新的那一趟了，off 是 true。over 是後面多了一天，說不準還對不對：「第 4 天退房」「最後兩天都在北部」。day 是寫在哪一天裡。days、now 是那幾天原本、現在是幾月幾日 */
function recount(s: string, { n, m, at }: Swap, { day = -1, held = false }: { day?: number; held?: boolean } = {}, days: string[] = [], now: string[] = [], fresh: string[] = []) {
  if (!/[第前頭後]|d(?:ay)? ?\d/i.test(s)) return { y: s, gone: false, seen: false, odd: [], off: false, over: false, late: false, hold: false, refs: [], weeks: [] };
  let gone = false, seen = false, off = false, over = false, hold = false, late = false; const odd: number[] = [], refs: Ref[] = [], spans: Stay[] = [], /** 跟著第幾天一起換的星期幾寫在哪裡 */ weeks: number[] = [], edits: [at: number, end: number, text: string][] = [], soon = (i: number) => { while (i < n && at(i) < 0) i++; const j = i < n ? at(i) + 1 : 0; return j > m ? 0 : j; }, moved = (is: number[]) => is.filter(i => (!days[i] ? at(i) !== i : days[i] !== now[i]));
  const list = [...s.matchAll(NTHS)].flatMap(r => {
    const [all, pre, nos, unit = '', en, nums] = r, i = r.index, a = [...(nos ?? nums).matchAll(ITEM)].map(([text, sep = '', th, x, u]) => ({ text, sep, th, x, u, v: num(x) })), night = +/[晚夜]/.test(unit), ok = (v: number) => v >= 1 && v <= n - night; let end = i + all.length;
    while (en && a.length > 1 && /[,&＆/]/.test(a.at(-1)!.sep) && (!ok(a.at(-1)!.v) || a.at(-1)!.v <= a.at(-2)!.v)) end -= a.pop()!.text.length; /* 「Day 2, 10 分鐘」後面那個不是第幾天 */ const left = s.slice(Math.max(0, i - 60), i), right = s.slice(end, end + 60);
    if (!a.every(q => ok(q.v)) || OTHER.test(left) || DEAL.test(right) || (PASS.test(left) && AGAIN.test(right)) || (en && (SPOT.test(right) || AFT.test(left))) || (a.length < 2 && a[0].x === '二' && !night && (MORROW.test(left) || (day >= 0 && !/第 ?[一1] ?[天晚]/.test(left) && !/^ ?[和跟與及到至、~～–-] ?第 ?[三3] ?[天晚]/.test(right))))) return [];
    const d = a.length < 2 ? days[a[0].v - 1] : '', w = d ? weekday(s, { at: i, mid: end, iso: d, d: '', da: '' }) : null, wk = w?.w?.i === weekOf(d!) ? w!.w! : null, b = right.split(STOP)[0], said = left.split(STOP).at(-1) + (wk && s.slice(end, wk.at).includes('是') ? '＠是假日' : '＠') + b, busy = BUSY.test(said); if (wk) weeks.push(wk.at);
    return [{ i, end, a, night, unit, head: pre ?? en, en, left, right, wk, said, busy, /** 這一句後面、還沒講到別天的 */ rest: right.slice(b.length).split(/[。；！？!?;\n]|第 ?[\d一二三四五六七八九十]|(?<![a-z])d(?:ay)? ?\d|\d ?[/月] ?\d/i)[0], own: (v: number) => busy || v - 1 === day }];
  }), home = (x: string) => HOME.test(x) || LAST.test(x), /** 回程那天搬了、前面多了一天，前一晚也要跟著搬 */ eve = n > 1 && (at(n - 1) !== m - 1 || at(n - 2) !== m - 2) && list.some(t => !t.night && t.a.length < 2 && t.a[0].v === n && !t.own(n) && home(t.said));
  for (const { i, end, a, night, unit, head, en, left: before, right, wk, said, busy, rest, own } of list) {
    const v1 = a[0].v, lone = days.length > 0 && a.length < 2, f = lone && /^ ?[（(：:|｜／/–—─・·,，-]? ?(?=[\d一二三四五六七八九十])/.exec(right), g1 = f ? groups(right.slice(f[0].length), days[0])[0] : undefined, g0 = lone && /[\d日號一二三四五六七八九十）)】］] ?[（(：:|｜／/–—─・·,-]? ?(?:就?是 ?)?$/.test(before) ? groups(before, days[0]).at(-1) : undefined, /** 「第 3 天（3/14）」「3/14（D3）」寫的那個日子 */ d2 = (g1?.[0].at === 0 ? g1[0] : g0 && !g0[1] && /^ ?[（(：:|｜／/–—─・·,-]? ?(?:就?是 ?)?$/.test(before.slice(g0[0].end)) ? g0[0] : undefined)?.iso.slice(5);
    // 去程那天一定是第一天、回程那天一定是最後一天；寫在那一天自己裡面的，跟著那一天走
    const to = (v: number) => { const j = at(v - 1), cut = j < 0 || j >= m - night, free = !night && !own(v); if (free && v === n && home(said)) return m; if (free && v === 1 && (OUT.test(said) || (cut && OPEN.test(said)))) return 1; if (eve && v === n - 1 && !busy && (at(n - 1) !== m - 1 ? EVE : RUSH).test(said)) return m - 1; if (night || busy || v < 2 || v > n || !CLOSE.test(said)) return cut ? 0 : j + 1; const k = !cut ? j + 1 : v === n ? m : at(v - 2) < 0 ? 0 : soon(v); return k < 2 ? 0 : k; }, range = a.length === 2 && !EACH.test(a[1].sep) && !a[1].sep.includes('/'); if (range && a[1].v <= v1) continue;
    if (d2 && d2 === days[v1 - 1]?.slice(5) && d2 !== fresh[to(v1) - 1]?.slice(5)) { seen = true; off ||= fresh[v1 - 1]?.slice(5) !== d2; continue; }
    const was = range ? Array.from({ length: a[1].v - v1 + 1 }, (_, k) => v1 + k) : a.map(q => q.v), is = was.map(to).filter(Boolean), more = !night && was.includes(n) && at(n - 1) >= 0 && at(n - 1) < m - 1, k = held ? 1 : tied(said) || (wk && DAILY.test(s.slice(wk.at + 1).split(/[。；！？!?;\n]/)[0]) ? 7 : 0) || (/[那當]天/.test(rest) ? tied(rest.replace(/^.*?[那當]天/, '＠')) : 0), /** 說的是日曆上那一天，不是他的安排 */ calm = k > 0 && !held && calmly(said + rest) && !acts(said, rest) && !was.some(v => v - 1 === day); if (!is.length && !(calm && was.every(v => v <= m - night))) { gone = true; continue; }
    over ||= night ? was.includes(n - 1) && !eve && NEAR.test(said) && at(n - 2) !== m - 2 : was.some(v => { const j = at(v - 1); return j >= 0 && j < m && ((v === n && more && (CLOSE.test(said) || CLOSE.test(rest) || (own(v) ? ENDING.test(said + rest) : !home(said) && HOME.test(rest)))) || (v === 1 && j > 0 && own(v) && OUT.test(said) && !(j === m - 1 && HOME.test(said))) || (v > 1 && !j && busy && CLOSE.test(said))); }); if (more && range && COVER.test(said)) { if (held) over = true; else is.push(m); }
    seen ||= k > 0;
    if (held) odd.push(...moved(was.map(v => v - 1))); else if (k) { /* 號碼不跟著行程搬。他那天排了什麼、寫在那一天自己裡面的，行程搬走了就要看過 */ if (was.some(v => v > m - night)) hold = true; else if (days.length && (k > 1 ? daysBetween(days[0], fresh[0])! % k : days[0] !== fresh[0])) late = true; else if ((!calm && was.some(v => at(v - 1) !== v - 1)) || (d2 && d2 === now[v1 - 1]?.slice(5) && d2 !== fresh[v1 - 1]?.slice(5)) /* 「3/14（第 3 天）是週日」只換了日子 */) hold = true; for (const v of was) refs.push({ a: v - 1, b: v - 1, said, kept: true, calm }); continue; }
    const left = range ? [{ ...a[0], v: is[0] }, ...(is[0] < is.at(-1)! ? [{ ...a[1], v: is.at(-1)! }] : [])] : a.flatMap(q => (to(q.v) ? [{ ...q, v: to(q.v) }] : [])), x = wk && now[v1 - 1], same = left.length === a.length && left.every((q, k) => q.v === a[k].v), size = (p: number[]): [number, number] => (range ? [a[1].v - v1 + 1, is.at(-1)! - is[0] + 1] : [a.length, left.length]).map(k => k + p[0]) as [number, number];
    const alive = was.filter(to); for (const [k, v] of (range ? [alive[0] ?? v1, alive.at(-1) ?? a[1].v] : was).entries()) { const j = range ? (k ? is.at(-1)! : is[0]) : to(v); if (j) refs.push({ a: v - 1, b: j - 1, said, ...(range && { g: a }) }); } spans.push({ at: i, end, ...(night ? { nights: size([0]) } : { days: size([0]), ...(range && { nights: size([-1]) }) }) });
    const u = en && !same && MORE.exec(s.slice(end, end + 12)); if (u && +u[1] <= n && +u[1] > a.at(-1)!.v) hold = true; /* 「Day 2 & 4」只換了前面那個 */
    edits.push([i, end, head + left.map((q, k) => (k ? q.sep + q.th : '') + (/\d/.test(q.x) ? q.v : zh(q.v)) + (k < left.length - 1 ? q.u : '')).join('') + unit]);
    if (wk && x) edits.push([wk.at, wk.at + wk.text.length, wk.as === WEEK && weekOf(x) === weekOf(days[v1 - 1]) ? wk.text : wk.as[weekOf(x)]]);
  }
  // 頭尾那幾天少了一天就少寫一天，剩一天寫成第一天、最後一天。前面、後面多了一天，就不是頭尾那幾天了，要講
  const parts: [head: boolean, v: number, k: number, night: number][] = []; for (const r of s.matchAll(ENDS)) {
    const [all, w, x, u, too = ''] = r, v = x === '兩' ? 2 : num(x), night = +/[晚夜]/.test(u), head = w !== '後', was = Array.from({ length: v }, (_, i) => (head ? i : n - night - 1 - i)), is = was.map(at).filter(j => j >= 0 && j < m - night), k = is.length && Math.max(...is) - Math.min(...is) + 1; if (v < 2 || v > n - night || was.every(i => at(i) === i && m === n)) continue;
    parts.push([head, v, k, night]); if (!k) { gone = true; continue; } if (head ? Math.min(...is) > 0 : Math.max(...is) < m - night - 1) { over = true; continue; } if (k === v) continue; spans.push({ at: r.index, end: r.index + all.length, [night ? 'nights' : 'days']: [v, k] }); edits.push([r.index, r.index + all.length, k < 2 ? (head ? '第一' : s[r.index - 1] === '最' ? '後一' : '最後一') + u : w + like(x, k) + u + too]);
  }
  // 「前兩晚住大阪，後一晚住京都」加起來是整趟。現在湊不滿、多出來，就不知道那一晚住哪裡
  const [front] = parts.filter(p => p[0]); if (front) { const [, v, k, night] = front, tail = parts.find(p => !p[0] && p[3] === night) ?? ((night ? /後 ?[1一] ?[晚夜]/ : /後 ?[1一] ?天/).test(s) ? [false, 1, 1, night] as const : undefined); if (tail && v + tail[1] === n - night && k + tail[2] !== m - night) hold = true; }
  let out = '', p = 0; for (const [i, end, text] of edits.sort((a, b) => a[0] - b[0])) { if (i < p) continue; out += s.slice(p, i) + text; p = end; } out += s.slice(p);
  const sum = total(s, out, days[0] ?? '', fresh[0] ?? '', spans); return { y: sum.y, gone, seen: seen || over || hold, odd, off, over, late, hold: hold || sum.odd, refs, weeks };
}

type Rule = (x: string) => To;
/** 這一句是哪一種：待辦、查來的、已經訂好的，寫在第幾天裡（從 0 算）。mine 是寫在那一天裡、AI 這一輪才寫的，只有講它自己那天的要換 */
interface How { todo?: boolean; known?: boolean; held?: boolean; day?: number; mine?: boolean }
const NEVER: Rule = () => () => undefined;
type Lens = ReturnType<typeof lens>;
/** 從 from 出發改成 to 出發，一句話要怎麼換。n 是總共幾天；拿掉一天、插進一天的，swap 講每一天搬去哪裡 */
function lens(from: string, to: string, n: number, swap: Swap = { n, m: n, at: i => i }) {
  const { m, at: go } = swap, by = daysBetween(from, to), days = span(from, n), fresh = span(to, m), now = days.map((_, i) => fresh[go(i)] ?? ''), last = days.at(-1)!, end = fresh.at(-1)!, at = near(days), old = monthsOf(days), then = monthsOf(fresh), apart = ![...old].some(x => then.has(x)), before = addDays(from, -1), after = addDays(last, 1), entire = (all: string[]) => all.length > 1 && (all[0] === from || all[0] === before) && (all.at(-1) === last || all.at(-1) === after), still = m === n && days.every((_, i) => go(i) === i), nth = new Map(days.map((d, i) => [d, i])), nex = new Map(fresh.map((d, i) => [d, i])), /** 從出發那天算第幾天，從 0 算 */ pos = (d: string) => nth.get(d) ?? daysBetween(from, d)!, apartBy = (d: string, x: string) => { const i = nth.get(d), j = nex.get(x); return i === undefined || j === undefined ? daysBetween(d, x)! : by + j - i; };
  /** 那一天現在是哪一天，拿掉了是空字串。去程一定在第一天、回程一定在最後一天；寫在那一天自己裡面的（own），跟著那一天走 */
  const move = (d: string, said = '', own = false): string => { const busy = BUSY.test(said); own ||= busy; if (!own && d === last && HOME.test(said)) return end; if (!own && d === from && (OUT.test(said) || (COVER.test(said) && !(now[0] && CAR.test(said))) || (!now[0] && OPEN.test(said)))) return to; const i = pos(d), j = i < 0 ? addDays(d, by) : i < n ? now[i] : addDays(d, by + m - n); if (i < 1 || i >= n || busy || !CLOSE.test(said)) return j; const k = j || (i === n - 1 ? end : now[i - 1] && (now.slice(i).find(Boolean) ?? '')); return k === to ? '' : k; /* 第一天早上沒有房可以退 */ };
  /** 搬了幾天，拿掉了是 null */
  const gap = (d: string, said = '', own = false) => { const x = move(d, said, own); return x ? apartBy(d, x) : null; };
  /** 記成哪一天出發寫的：搬了幾天就倒推幾天，以後才算得出它該是哪一天 */
  const prior = addDays(to, -by), born = (gaps: Set<number | null>) => { if (gaps.has(null)) return GONE; if (gaps.size > 1) return MIXED; const [g = by] = gaps; return g === by ? prior : addDays(to, -g!); };
  /** 第 i 天晚上搬了幾天。換它變成最後一天，就不用住了 */
  const night = (i: number) => { const j = go(i); return j < 0 || j >= m || (j === m - 1 && i < n - 1) ? null : daysBetween(days[i], fresh[j]); };
  const claim = (d: string, said: string) => { const x = CLAIM.test(said) && gap(d, said); return x === null || (x !== false && x % 7 !== 0); };
  /** 那天的車票、機票：頭尾那兩天的是去程、回程 */
  const ends = (d: string, said: string) => move(d, /乘車|搭車|車票|機票|船票|新幹線|高鐵|[台臺]鐵|指定席/.test(said) ? (d === from ? '去程' : d === last ? '回程' : said) : said);
  /** 「乘車日前一個月（2/12）」：看是哪一天的幾個月前，搬到新的那天的幾個月前 */
  const monthly = (d: string, said: string) => { for (const x of days) { const k = nthMonth(x) - nthMonth(d); if (k >= 0 && k < 13) for (const n of [k, k + 1]) if (n && earlier(x, n) === d) { const y = ends(x, said); return y && earlier(y, n); } } return undefined; };
  /** 怎麼看都是這一趟的：從出發那天算的、要先辦好的、去程回程的票哪天開賣、「3/14 最後一天」 */
  const sure = (d: string, said: string) => {
    if (d < from && MONTHLY.test(said)) return monthly(d, said); const x = !/月份?的/.test(said) && /開賣|零點|也就是/.test(said) && [from, last].find(x => opening(x) === d); if (x) return opening(x === from ? to : end); if (/開幕|剛開/.test(said)) return; if (VALID.test(said) || (d < from && DUE.test(said) && !WORLD.test(said))) { const k = early(said), of = k ? addDays(d, k) : '', x = days.includes(of) ? ends(of, said) : null; return x === null ? addDays(d, by) : x && addDays(x, -k); } if (WORLD.test(said)) return;
    const tail = /＠ ?(?:就?是 ?|[（(] ?)?最後(?:一個?([天晚])|半[天日]|一個?(?:早上|上午|下午))|最後(?:一個?([天晚])上?|半[天日]|一個?(?:早上|上午|下午)) ?[（(：:]? ?＠/.exec(said), night = tail && (tail[1] ?? tail[2]) === '晚', busy = BUSY.test(said); if (tail && d === (night ? days.at(-2) : last)) return busy ? now[days.indexOf(d)] : fresh.at(night ? -2 : -1) ?? '';
    const nth = /＠ ?(?:就?是 ?|[（(] ?)?(?:第 ?(\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?[天晚]|day ?(\d{1,2}))/i.exec(said); return nth && days[num(nth[1] ?? nth[2]) - 1] === d ? move(d, said) : undefined;
  };
  /** 外面的事。他自己那天要去看的花、展覽開好幾個禮拜，只差幾天就還看得到 */
  const world = (d: string, said: string) => WORLD.test(Math.abs(gap(d, said) ?? 0) < 4 && acts(said) ? said.replace(SOFT, '') : said), /** 演唱會、球賽：那天是定的 */ event = (said: string) => (EVENT.test(said) && !RIDE.test(said)) || THEM.test(said);
  /** 寫在最後一天裡的「3/15 下午回程」，後面又多了一天：那天不回去了。要 AI 改寫，不是換個日子。「3/15 退房」寫在哪裡都一樣。第一天裡的「3/12 下午抵達」，前面又多了一天也是。「3/13 退房後去水族館」，前一晚拿掉了也是。「3/15 早上泡湯，下午回程」是後面那一小句（rest）才講 */
  const over = (d: string, said: string, own = false, rest = '') => { const busy = BUSY.test(said), i = days.indexOf(d), x = now[i]; own ||= busy; return !!x && ((d === last && x !== end && (CLOSE.test(said) || (own ? ENDING.test(said + rest) : !HOME.test(said) && HOME.test(rest)) || CLOSE.test(rest))) || (!i && own && x !== to && OUT.test(said) && !(x === end && HOME.test(said))) || (i > 0 && busy && x === to && CLOSE.test(said)) || (i === n - 2 && x !== fresh.at(-2) && (NEAR.test(said) || (busy && /最後一個?晚/.test(said)) || PACK.test(said) || (/[隔翌明][天日早]/.test(said + rest) && HOME.test(said + rest))))); };
  /** 用到最後一天的一段：「3/12–3/15 租車」「請假 3/12–3/15」 */
  const reach = (all: string[], said: string, range: boolean) => range && (entire(all) || (all[1] === last && CAR.test(said))) && (!STAY.test(said.replace(/[\d一二兩三四五六七八九十] ?天 ?[\d一二兩三四五六七八九十] ?[晚夜]/g, '')) /* 「3/12–3/15 共 4 天 3 晚」講的是整趟 */ || PET.test(said));
  /** 他那天要做的事。在這一趟之前、之後的，本來就有的事不算：「3/17 記得繳房租」 */
  const mine = (d: string, said: string) => doing(said) && !((d < from || d > last) && LIFE.test(said));
  /** 待辦、還沒訂的班次、住哪、預算本來就是為這一趟寫的，講外面的事才不換。due 是這一件的期限、票哪天開賣，換成 next。待辦（errand）的期限到出發前寫的日子，也是要辦的事 */
  const plan = (due = '', next = '', errand = false): Rule => () => (d, said, _all, _range, rest) => {
    if (d === due && !/月份?的/.test(said)) return next; if (claim(d, said) || fact(said) || (!at(d) && event(said) && (move(d, said) || THEM.test(said)))) return undefined; /* 「回程 3/16 是連假最後一天」也是 */ if (over(d, said, false, rest)) return move(d, '', true); const act = mine(d, said), free = !world(d, said) && ![COLD, THERE].some(r => r.test(said));
    return sure(d, said) ?? ((!at(d) && (act || (free && (d <= last || AROUND.test(said) || HOME.test(said) || entire(_all))))) || (errand && d > due && d < from && free && !act && !LATER.test(said)) ? move(d, said) : undefined);
  };
  /** 其他的要講得出他那天做什麼，才是在講這一趟；同一句的其他幾天跟著換，不要換一半。day 是寫在哪一天裡，寫那一天的就是 */
  const talk = (day = ''): Rule => x => {
    const calm = (d: string, said: string) => !at(d) && !world(d, said) && !event(said) && !SKY.test(said) && !claim(d, said), tag = tagged(x, days), does = (d: string, said: string) => mine(d, said) || ((d < from || d > last) && LIFE.test(said) ? false : d > last ? AROUND.test(said) || HOME.test(said) : ROAM.test(said) || (d === last && HOME.test(said)) || (d === from && OUT.test(said))), /** 「3/14–16 大阪」「3/12–3/15 wifi 機」「網卡 3/12 起 5 天」，和寫了第幾天的 */ stays = (d: string, said: string, all: string[], range: boolean) => entire(all) || tag(all) || (all.length > 1 && (STINT.test(said) || COVER.test(said) || (range && STAY.test(said) && /＠[^，。；]{0,8}[\d一二兩三四五六七八九十] ?[晚夜]/.test(said)))) || (d === from && COVER.test(said) && /＠ ?起 ?[\d一二兩三四五六七八九十]/.test(said)); let his = false; redate(x, from, (d, said, all, range) => { his ||= (calm(d, said) && (does(d, said) || stays(d, said, all, range))) || (d < from && (MONTHLY.test(said) || early(said) > 0) && sure(d, said) !== undefined) /* 「3/14 入園，兩個月前（1/14）開賣」是從他那天算的 */; return undefined; });
    return (d, said, all, range, rest) => (over(d, said, d === day, rest) ? move(d, '', true) : day && NEXT_DAY.test(said) && move(d, said) !== addDays(move(day, '', true), daysBetween(day, d)) ? undefined : sure(d, said) ?? (calm(d, said) && (does(d, said) || stays(d, said, all, range) || ((his || d === day || (!at(d) && MEANT.test(rest))) && !RULE.test(said) && !THERE.test(said) && !SELF.test(said))) ? move(d, said, d === day) : undefined));
  };
  /** 待辦單獨寫的「週六下午場」。七天以上的行程，星期六不只一個，不猜 */
  const own = n < 8 ? days.map(weekOf) : [], week = (s: string, gaps: Set<number | null>, /** 「週日早上市集九點開始」：那天才有的，不換 */ pinned: string[]) => s.split(/(?<=[，。；！？\n])/).map(p => (RULE.test(p) ? p : p.replace(ALONE, (all, w, x) => { const i = own.indexOf(weekAt(x)); if (i < 0) return all; const d = move(days[i], p), g = gap(days[i], p); if (WORLD.test(p) || event(p)) { if (g === null || g % 7) pinned.push(p); return all; } gaps.add(g); return !d || weekOf(d) === own[i] ? all : w + WEEK[weekOf(d)]; }))).join('');
  /** 講的是原本那個月。「三月起漲價」往後改還是真的，「三月底前免費」往前改也是 */
  const season = (a: ReturnType<typeof months>) => { const x = apart ? a.filter(x => !(by > 0 ? x.since : x.until)).flatMap(x => x.all) : []; return x.some(x => old.has(x)) && !x.some(x => then.has(x)); };
  /** 沒換的那個日子，是不是對不上新的這一趟了。先後不一樣了就對不上：「燈會到 3/21」四月去就看不到了，「3/13 起改收費」過了還是真的。
   *  第一天晚上的煙火，晚一天走就看不到；回來隔天要上班，晚一天走就撞到，這種差一天都算。先後沒變的，講的是他那天、出發前要做的事，一樣對不上：晚一天走，「3/13 中午跟朋友碰面」還在那幾天裡，可是已經不是第二天了。外面的事、查來的（known）沒有關係；寫在第二天（day）裡的「3/13 早上有市集」有，那天不去了。已經訂好的（held）不看講什麼，寫到這一趟的哪一天就要改期：3/13 的演唱會門票，四月去就用不到了。
   *  拿掉一天、插進一天，只有日子真的變了的那幾天才算。*/
  const astray = (d: string, said: string, { known = false, held = false, day = -1, mine = false }: How, tail = false, rest = '') => {
    const own = d === days[day], is = side(d, fresh); if (!known && !held && !mine && (d === last || d === from) && LIFE.test(said)) { if (!is && d !== (d === last ? end : to)) return true; if (!own && (is > 0 ? !PARTY.test(said) : !is)) return false; } /* 「3/15 晚上要上課」原本是回家那天：多玩一天就撞到，少玩一天沒有關係 */
    if (move(d, said, own) === d || (mine && !own)) return false; const a = at(d), later = LATER.test(said), was = side(d, days); if (held) return !a || was !== is; if (!known && own) return true; if (was !== is) return !!was || (is < 0 ? !later || (apart && SKY.test(said)) : !until(said, tail)); if (a < 0 && /開賣/.test(said)) return !/月份?的/.test(said); if (a > 0 || known || later) return false;
    const his = acts(said, rest) || (!was && STAYS.test(said)) || (d === last && HOME.test(rest)) || (d === from && OUT.test(rest)); if (was && !still && LIFE.test(said)) return false; /* 「3/17 回診」：還是在回來之後，跟少玩一天沒有關係 */ return ((!a && his) || ![WORLD, SKY, RULE, CLAIM].some(r => r.test(said))) && (!a || !PAST.test(said));
  };
  /** 「3/12–3/15 租車」拿掉了頭或尾那一天，縮到剩下的那幾天。一天都不剩是空的 */
  const shrink = ([a, b]: string[], [x, y]: string[]) => { for (let i = days.indexOf(a); !x && days[++i] <= b; ) x = now[i]; for (let i = days.indexOf(b); !y && days[--i] >= a; ) y = now[i]; return x && x <= y ? [x, y] : []; };
  /** 「3/13 取車、3/15 還車」「3/13 入住、3/15 退房」：頭一天拿掉了，後面幾天還是要用，就晚一天取。只住那一晚的就沒有了 */
  const pairs = (s: string) => { const a: [string, boolean][] = [], b: [string, boolean][] = []; if (!now.includes('') || !OPEN.test(s)) return new Map<string, string>(); redate(s, from, (d, said) => { const stay = CLOSE.test(said); if (OPEN.test(said)) { if (!BUSY.test(said)) a.push([d, !/[取領]車/.test(said)]); } else if (stay || HOME.test(said)) b.push([d, stay]); return undefined; });
    return new Map(a.flatMap(([d, stay]) => { const i = daysBetween(from, d), e = b.find(x => x[1] === stay && x[0] > d), k = e && i >= 0 && i < n && !now[i] ? now.findIndex((x, k) => k > i && !!x) : -1; return k > 0 && (stay ? days[k] < e![0] : days[k] <= e![0]) ? [[d, now[k]]] : []; })); };
  /** 換一句。seen 是句子裡有日子、月份，換了沒換都算：「13 號早上」從三月搬到五月，字一樣，日子不一樣。bad 是沒換可是對不上了。from 是記成哪一天出發寫的，num 是換過號碼 */
  const turn = (x: string, rule: Rule, how: How = {}) => {
    const gaps = new Set<number | null>(), pinned: string[] = [], s = how.todo ? week(x, gaps, pinned) : x, f = rule(s), when = months(s), hop = pairs(s), refs: (Ref & { at?: number; end?: number })[] = [], /** 沒換的，還在這一趟裡 */ stays: Ref[] = [], spans: Stay[] = [], /** 換完要看前後兜不兜得起來。查來的、訂好的、AI 照新的日子寫的不用 */ check = !how.known && !how.mine && !how.held;
    let seen = when.length > 0 || (!!how.todo && x.search(ALONE) >= 0), bad = season(when) || gaps.has(null), group: string[] = [], next: (string | undefined)[] = [], whole = true, long = false, num = false, more = false, hold = pinned.length > 0, eve = false, along = false, due = false;
    if (check && n > 1 && (now[n - 1] !== end || now[n - 2] !== fresh.at(-2))) redate(s, from, (d, said) => { eve ||= d === last && HOME.test(said) && !BUSY.test(said); return undefined; });
    /** 句子裡寫的是哪幾晚：「第 1、2 晚」是 [0, 1]，「共 2 晚」是 2 */
    let beds: { nth: [number, number, boolean][]; len: number[] } | undefined; const bed = () => (beds ??= /[晚夜]/.test(s) ? { nth: nthNights(s, n), len: [...masked(s, from).matchAll(TALLY)].flatMap(c => (c[2] === '天' ? [] : [count(c[1])])) } : { nth: [], len: [] });
    /** 「第 1、2 晚（3/12–3/14）」「3/12–3/14 住京都兩晚」：後面那天是退房，看的是那幾晚還在不在，不是退房那天還在不在。只寫「3/12–3/14 住京都」的，3/14 晚上住不住不知道，那天拿掉了就要看過（vague） */
    let vague = -1, split = false; const inn = (all: string[], said: string): string[] | null => {
      const a = pos(all[0]), b = pos(all[1]); if (still || a < 0 || a >= b || b > n) return null; const { nth, len } = bed(), hit = nth.find(x => x[0] === a && x[1] + 1 === b); if (!hit && !len.includes(b - a)) { if (b < n - 1 && !now[b] && STAY.test(said) && !len.includes(b - a + 1)) vague = b; return null; }
      const left = Array.from({ length: b - a }, (_, i) => a + i).filter(i => night(i) !== null); if (hit && !hit[2] && left.length && go(left.at(-1)!) - go(left[0]) >= left.length) split = true; /* 「第 1、3 晚（3/12–3/15）」中間多的那一晚沒人講 */ return left.length ? [now[left[0]], addDays(now[left.at(-1)!], 1)] : ['', ''];
    };
    /** 「只有週末開，排在 3/14」：換到星期一就去不了 */
    const only = () => (/週末|假日|平日/.test(s) ? /(?<=(?:只[有在限]?|僅|限)[^，。；＠\d]{0,4})(?:週末|假日|平日)|(?:週末|假日|平日)(?=[^，。；＠\d]{0,2}才)/.exec(s)?.[0] : undefined), rest7 = (d: string) => weekOf(d) % 6 === 0;
    /** 整組都換了的，記下搬了幾天。後面還有沒看懂的數字、星期幾換了後面那句就不對的，都不要自己換 */
    const note = (all: string[], z: string[], said: string, rest: string, range: boolean, i: number, e: number) => {
      const len = (a: string[]) => daysBetween(a[0], a.at(-1)!)!, end = all.at(-1)!, off = z.some((d, k) => d !== all[k]), u = off && MORE.exec(s.slice(e, e + 12)), d2 = u ? dated(undefined, end.slice(5, 7), u[1], end) : ''; if (d2 > end && !at(d2)) hold = true;
      if (range && z.at(-1) === fresh.at(-1) && end !== last) { const c = /^[^\d＠]{0,12}?(\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?[晚夜]/.exec(s.slice(e, e + 20)); if (c && count(c[1]) === len(all) + 1) hold = true; } /* 「3/12–3/14 住同一間，三晚」：3/14 變成回家那天，晚上不住了 */
      all.forEach((d, k) => refs.push({ a: range && now[pos(d)] === '' && now.includes(z[k]) ? now.indexOf(z[k]) : pos(d), /* 縮到剩下的那幾天，頭尾就是剩下的那兩天 */ b: nex.get(z[k]) ?? daysBetween(to, z[k])!, said, at: i, end: e, ...(range && { g: all }) })); if (range) spans.push({ at: i, end: e, days: [len(all) + 1, len(z) + 1], nights: [len(all), len(z)] }); else if (!all[1] && end === from && z[0] === to && /^ ?起 ?[\d一二兩三四五六七八九十]/.test(s.slice(e, e + 6))) spans.push({ at: i, end: e, days: [n, m], nights: [n - 1, m - 1] });
      if (off && !all[1] && daysBetween(end, z[0])! % 7 && /週|星期|禮拜|[（(【［] ?[日天一二三四五六月火水木金土A-Z]/.test(s.slice(Math.max(0, i - 4), e)) && DAILY.test(said.slice(said.indexOf('＠')) + '，' + rest)) hold = true; if (off && FULL.test(said + '，' + rest)) hold = true; const w = off && only(); if (w && all.some((d, k) => rest7(d) === (w !== '平日') && rest7(z[k]) !== rest7(d))) hold = true;
      const t = range && len(all) !== len(z) && /(\d{1,2}|[一二兩三四五六七八九十]{1,3}) ?[日天] ?(?:[券票]|周遊|乘車|pass)/i.exec(s); if (t && count(t[1]) === len(all) + 1) hold = true; /* 「3/12～3/14 用地鐵三日券」：三日券就是三天 */
    };
    let y = redate(s, from, (d, said, all, range, rest, i, e) => {
      if (all !== group) {
        group = all; next = all.map(a => (how.mine && a !== days[how.day!] ? undefined : f(a, said, all, range, rest, i, e))); along = eve && !all[1] && d === days.at(-2) && next[0] !== undefined && (next[0] && now[n - 1] !== end ? EVE : RUSH).test(said) && !BUSY.test(said) && !(d === from && OUT.test(said)); if (along) next = [end > to ? addDays(end, -1) : '']; if (next[0] === '' && !all[1] && OPEN.test(said)) next[0] = hop.get(d) ?? '';
        long = reach(all, said, range); if (long && !next.includes(undefined)) next = [entire(all) && all[0] === from && !(now[0] && CAR.test(said)) ? to : next[0], all[1] === after ? next[1] : end]; if (range && next.includes('') && !next.includes(undefined)) next = shrink(all, next as string[]); const bedded = range && !long && !next.includes(undefined) ? inn(all, said) : null; if (bedded) next = bedded; whole = next.length > 0 && next.every(Boolean); if (next.includes('')) { bad = true; gaps.add(null); } if (whole && check) note(all, next as string[], said, rest, range, i, e);
      } seen = true;
      const own = d === days[how.day!], extra = (!how.mine || own) && ((!(long && whole) && !along && over(d, said, own, rest)) || (!!how.held && long && !!now[n - 1] && now[n - 1] !== end)), off = extra || (!whole && astray(d, said, how, range && d === all[1], rest)); more ||= extra; if (whole || off || !at(d)) gaps.add(whole && (along || hop.has(d)) ? daysBetween(d, next[0]!) : gap(d, said, own) ?? (whole && range ? daysBetween(d, next[all.indexOf(d)]!) /* 「3/12–3/15 租車」少了一天，不是整段都沒了 */ : !whole && !side(d, fresh) && (STAYS.test(said) || CANCEL.test(said)) ? 0 : null)); bad ||= off; due ||= check && !whole && at(d) <= 0 && (CANCEL.test(said) || (at(d) < 0 ? DEADLINE : THEM).test(said)); if (check && !whole && nex.has(d)) stays.push({ a: pos(d), b: nex.get(d)!, said }); return whole ? next[all.indexOf(d)] : undefined;
    });
    if (split || (vague >= 0 && !refs.some(r => r.a === vague + 1))) hold = true; if (y !== s && (due || refs.some(p => stays.some(q => Math.sign(p.a - q.a) !== Math.sign(p.b - q.b)) || (CANCEL.test(p.said) && refs.some(q => q.b - q.a !== p.b - p.a))))) hold = true; /* 「3/13 停駛，3/14 再去」不能變成「3/13 停駛，3/13 再去」 */ if (!how.known) for (const d of abroad(x, from)) if (!at(d)) { seen = true; const g = gap(d); if (g !== 0) { bad = true; gaps.add(g); } }
    for (const p of refs) { const q = OPEN.test(p.said) && !/[取領]車/.test(p.said) && refs.find(q => q.a > p.a && CLOSE.test(q.said)); if (q) spans.push({ at: p.at!, end: q.end!, nights: [q.a - p.a, q.b - p.b] }); } const head = refs.find(p => !p.g && !p.kept), tail = head && refs.findLast(q => !q.g && !q.kept && q.a > head.a && HOME.test(q.said)); if (tail) spans.push({ at: head.at!, end: tail.end!, days: [tail.a - head.a + 1, tail.b - head.b + 1], nights: [tail.a - head.a, tail.b - head.b] }); /* 「3/12 取、3/15 還，共 4 天」 */ const sum = total(s, y, from, to, spans.sort((a, b) => a.end - b.end)); y = sum.y; hold ||= sum.odd;
    // 第幾天：號碼跟著那一天走。訂好的那天換了日子、「第 3 天是連假」換了一天，都要講
    if (!how.known && !how.mine) {
      const c = recount(y, swap, how, days, now, fresh), weekly = check && /週|星期|禮拜/.test(y); let rest = weekly ? masked(y, to) : ''; if (weekly) for (const i of c.weeks) rest = rest.slice(0, i) + '＠' + rest.slice(i + 1); num = !still && c.y !== y; y = c.y; seen ||= c.seen; more ||= c.over; bad ||= c.gone || c.off || c.over || c.late || c.odd.length > 0; for (const i of c.odd) gaps.add(now[i] ? daysBetween(days[i], now[i]) : null); if (c.gone) gaps.add(null); if (c.late) gaps.add(by);
      if (check) {
        refs.push(...c.refs); hold ||= c.hold; const off = (r: Ref) => (r.b - r.a + by) % 7 !== 0, left = weekly ? loose(rest) : [], own = how.day === undefined ? null : gap(days[how.day], '', true);
        if (y !== s) {
          // 原本隔天的變成同一天、前後顛倒：只住那一晚的是沒得住了，其他的不要自己換。回程那天拿掉了，前一天就是回程那天；早上取車、晚上還車也可以是同一天
          for (const p of refs) for (const q of refs) if (p.a < q.a && p.b >= q.b && !(p.g && p.g === q.g) && !((p.kept || q.kept) && (p.g || q.g))) { const stay = OPEN.test(p.said) && CLOSE.test(q.said) && !/[取領]車/.test(p.said); if (stay) gaps.add(null); if (stay || p.b > q.b || !(HOME.test(q.said) || OUT.test(p.said)) || /[晚夜住睡]/.test(p.said)) hold = true; }
          if (LINER.test(s) && refs.some(p => p.end && DUSK.test(s.slice(p.end, p.end + 12)) && refs.some(q => q.a === p.a + 1 && q.b !== p.b + 1 && q.end! > p.end! && DAWN.test(s.slice(q.end!, q.end! + 12)) && /[到抵飛→]|降落|落地/.test(s.slice(p.end!, q.end! + 14))))) hold = true;
          if (refs.some(off) && ((/請[^，。；]{0,20}假|[休特補]假|特休|補休/.test(s) && refs.length > 1 && !refs.some(r => r.g)) || left.some(l => refs.some(r => off(r) && (weekOf(from) + r.a + 70) % 7 === l.w)))) hold = true; /* 一天一天請的假，換了會請到週末；「週六地鐵班次少」沒跟著換 */
        }
        // 寫在那一天裡、只講星期幾的：「今天是週日，很多店休息」。還有「今天回家」，後面又多了一天
        if (own !== null && left.length) { seen = true; /* 不是講這一天的也要記是哪天寫的：改來改去，哪天剛好又對上了 */ const w = weekOf(days[how.day!]) + 7; if (own % 7 && left.some(l => (w + l.plus) % 7 === l.w)) { bad = true; gaps.add(own); } } if (own !== null && !refs.length && how.day === n - 1 && now[n - 1] !== end && /最後一[天晚]|[今這]天[^，。；]{0,6}(?:回[家國台程]|搭機)/.test(s)) { bad = true; gaps.add(own); } if (own !== null && !refs.length && how.day === 0 && now[0] !== to && /[今這]天[^，。；]{0,6}(?:出發(?![去前])|啟程|搭機|去程|去機場|抵達)/.test(s)) { bad = true; gaps.add(own); }
        // 整趟幾天、幾晚：「五天都住同一間」「NT$2,000 × 4 晚」。只講總共幾天的直接換，還牽涉到錢、住哪裡的要看過
        const whole = /(?:整趟|全程|這趟)[^，。；]{0,2}$/, all = m !== n && !refs.length && !hold ? [...masked(s, from).replace(/(\d{1,2}|[二兩三四五六七八九十]{1,3}) ?日(?=[券票遊]|吃到飽)/g, (a, x) => x + '天'.padEnd(a.length - x.length)).matchAll(TALLY)].filter(c => count(c[1]) > 1 && count(c[1]) === (c[2] === '天' ? n : n - 1) && (how.day === undefined || whole.test(s.slice(0, c.index)))) : [];
        if (all.length) { if (!gaps.size && y === s && all.every(c => /(?:整趟|全程|總共|一共|共|這趟) ?$/.test(s.slice(0, c.index))) && !/[¥$＄€]|NT|元|[×x*] ?\d/.test(s)) { let out = '', p = 0; for (const c of all) { out += s.slice(p, c.index) + like(c[1], m - +(c[2] !== '天')); p = c.index + c[1].length; } return { y: out + s.slice(p), seen: true, bad: false, num: true, from: to, hold: false, size: false }; } return { y: x, seen: true, bad: true, num: false, from: MIXED, hold: true, size: true }; }
      }
    }
    const base = born(gaps); if (hold) return { y: x, seen: true, bad: true, num: false, from: base === GONE ? GONE : still ? from : MIXED, hold, size: false }; return { y, seen, bad, num, from: base !== GONE && (more || (bad && base === to)) ? MIXED : base, hold, size: false }; /* 後面多了一天、說不準的，等他看過再說 */
  };
  /** 「3/14（第 3 天）是週日，很多店沒開」：整句只講日曆上那一天，日子、號碼都寫了。插一天、拿掉一天，那天還是那天，兩個都不換，只跟著出發日挪 */
  const almanac = (x: string, { known, mine, held, day }: How) => {
    if (still || known || mine || held || !/第|d(?:ay)? ?\d/i.test(x) || !(/[週期拜]/.test(x) || tied(x) || DAILY.test(x) || WORLD.test(x))) return false; const dates = groups(x, from); let y = x; for (const g of [...dates].reverse()) y = y.slice(0, g[0].at) + y.slice(g.at(-1)!.mid);
    const a = dates.length ? recount(y.replace(/([（(]) ?[，,、]? ?/g, '$1').replace(/ ?[（(][）)]/g, ''), { n, m: n, at: i => i }, { day }, days, days, days).refs : []; return a.length > 0 && a.every(r => r.calm && r.a < m - +/[晚夜]/.test(r.said)) && dates.flat().every(p => a.some(r => days[r.a] === p.iso));
  };
  return { from, to, days, move, gap, born, night, apart, at, plan, talk, turn, almanac };
}

/** 還不知道哪天出發的，拿掉一天、插進一天就只有「第 3 天」要換 */
function renumber(t: Trip, keep: readonly string[], swap: Swap): void {
  const ok = meter(), own = new Set(keep), book = ledger(t, swap.m), go = (v: Obj | undefined, day?: number) => { if (v) each(v, (s, { found, held }) => (found || !ok(s) ? s : cut(s).map(x => {
    if (own.has(mark(x)) || book.stuck(mark(x))) return x; const { y, gone, odd, off, over, hold } = recount(x, swap, { day, held }), z = gone || hold ? x : y; if (gone || off || over || hold || odd.length) book.log(mark(z), [gone ? GONE : MIXED, null, true]); return z;
  }).join(''))); };
  for (const k of Object.keys(WHERE)) if (!own.has(k)) go(t[k]); t.days.forEach((d, i) => { if (!own.has('days') && swap.at(i) >= 0 && swap.at(i) < swap.m) go(d, i); }); book.done();
}
/** 出發日要從 t.startDate 改成 to，或拿掉一天、插進一天（swap，先叫這個、再動 t.days）：還沒訂的班次、待辦，和句子裡講這一趟的日子都跟著挪，就地改。已經訂好的不動，讓檢核提醒撞期。
 *  keep 是已經照新的日子寫好的：哪一塊，或哪一句（mark）。AI 有時候先改待辦、後改出發日，不要再挪一次。
 *  每一句都從原本的寫法算，記在 t.drift：iPhone 的日期滾輪會一格一格送，經過幾天都要跟一次改到那天一模一樣，改回來也要是原本那一份 */
export function follow(t: Trip, to = t.startDate, keep: readonly string[] = [], swap?: Swap): void {
  const from = t.startDate!, n = swap?.n ?? trip(t).length, { m, at }: Swap = swap ?? { n, m: n, at: i => i }, own = new Set(keep), on = (k: string) => (own.has(k) ? undefined : t[k]), ok = meter(), book = ledger(t, m); if (m < 1) return;
  if (!isISODate(from)) { if (swap) renumber(t, keep, swap); return; }
  const fine = (d: string) => isISODate(addDays(d, Math.max(n, m) - 1)); if ((from === to && !swap) || !to || !fine(from) || !fine(to)) return;
  const here = lens(from, to, n, swap), made = new Map<string, [Lens, Lens] | null>(), flat = new Map<string, Lens>();
  /** 那天寫的句子，怎麼換成現在這樣、怎麼換到新的那天。一份行程不會從十種日子改過來，再多的就從現在的樣子算 */
  const since = (d: string) => { let x = made.get(d); if (x === undefined && made.size < 10) made.set(d, (x = fine(d) ? [lens(d, from, n), lens(d, to, n, swap)] : null)); return x; };
  /** 這個日子在那時候是哪一天 */
  const back = (d: string, l: Lens) => addDays(d, daysBetween(from, l.from));
  /** 一句一句換。原本的寫法照現在的行程算回來對不上（那一塊改過），就從現在的樣子算 */
  const go = (s: string, rule: (l: Lens) => Rule, how: How & { sky?: boolean } = {}) => {
    if (!ok(s)) return s; const all = new Map<Lens, Rule>(), by = (l: Lens) => { let r = all.get(l); if (!r) all.set(l, (r = rule(l))); return r; };
    return cut(s).map((x, i) => {
      const k = mark(x), mine = own.has(k), kind = mine ? { ...how, mine } : how; if ((mine && how.day === undefined) || book.stuck(k)) return x;
      const e = noted(t, x), ago = e && e[0] !== from && since(e[0]), fits = !!ago && ago[0].turn(e[1] ?? x, by(ago[0]), kind).y === x, src = fits ? e[1] ?? x : x; let l = fits ? ago[1] : here;
      if (l.almanac(src, kind)) { const d = l.from; l = flat.get(d) ?? lens(d, to, n); flat.set(d, l); }
      if (e?.[0] === MIXED) return x; const { y, seen, bad, num, from: born, hold, size } = l.turn(src, by(l), kind), sky = !!how.sky && !i && !!x.trim(), odd = bad || (sky && l.apart); /* 天氣沒寫日子也要記是哪一天寫的：三月寫的，滾輪經過月底再停到四月，還是三月的天氣 */
      if (odd && (born === GONE || (hold && !isISODate(born)))) { book.log(k, [born, size ? String(n) : null, true]); return x; } /* 那天拿掉了、換完前後兜不起來，整句照原本的留著，不要只換一半 */
      if (odd || (isISODate(born) && born !== to && !num && (y !== src || seen || sky))) book.log(mark(y), [born, y === src || num || born === MIXED ? null : src, odd]); return y;
    }).join('');
  };
  /** 有寫日子的待辦、還沒訂的票，那天拿掉了：留著，列出來給他看。回 true 就不用再看它的字 */
  const left = (s: string, next: string) => { if (!s || book.stuck(s)) return !!s; if (!next) book.log(s, [GONE, null, true]); return !next; }, name = (date: string | undefined, label: string) => (date && label ? mark(ticket({ date, label })) : '');
  if (t.title) t.title = redate(t.title, from, (d, said, all) => (WORLD.test(said) || (all.length > 1 ? all[0] !== from || all.at(-1) !== here.days.at(-1) : d !== from) ? undefined : d === from ? to : here.move(d, '回程')));
  for (const r of on('reminders') ?? []) {
    const item: string = r.item ?? ''; if (BOOKED.test(item)) { r.item = go(item, () => NEVER, { held: true }); continue; } const ride = r.date ?? from, s = name(r.date, item), mine = own.has(s), next = mine ? ride : r.date ? here.move(ride, item) : to; if (!mine && left(s, next)) continue;
    const lead = r.leadDays ?? 0, open = addDays(ride, -lead), rail = !!r.opens && /[高台臺]鐵/.test(item) && open === opening(ride), ago = MONTHLY.test(item) && (r.opens || /開[賣放搶]/.test(item)) ? [1, 2, 3, 4, 5, 6].find(k => Math.abs(daysBetween(earlier(ride, k), open)) < 5) : 0, /* AI 常把一個月寫成 30 天，差幾天的也算。高鐵寫錯一兩天的，經過對得上的那種日子就照開賣日算，等於替它改對 */ due = (d: string) => (ago ? earlier(d, ago) : rail ? opening(d) : addDays(d, -lead));
    if (item) r.item = go(item, l => { const d = back(ride, l), x = r.date ? l.move(d, item) : l.to; return l.plan(due(d), x && due(x), true); }, { todo: true }); if (ago || rail) r.leadDays = daysBetween(due(next), next); if (r.date) r.date = next;
  }
  const all = (v: Obj | undefined, rule: (l: Lens) => Rule, day?: number) => { if (v) each(v, (s, { found, held, key }) => go(s, found || held ? () => NEVER : rule, { sky: found && key === 'summary', known: found, held, day })); }, goes = trips(t);
  for (const c of on('transport')?.candidates ?? []) { const d = c.date, said = goes(c); if (sold(c)) continue; const s = name(d, c.label), mine = own.has(s), next = mine ? d : d && here.move(d, said); if (!mine && left(s, next)) continue; all(c, l => { const x = d && back(d, l), y = x && l.move(x, said); return d ? l.plan(opening(x), y && opening(y)) : l.plan(); }); if (d) c.date = next; }
  all(on('preTrip'), l => l.talk()); all(on('hotelAreas'), l => l.plan()); all(on('budget'), l => l.plan()); all(on('tips'), l => l.talk()); on('days')?.forEach((d: Obj, i: number) => { if (at(i) >= 0 && at(i) < m) all(d, l => l.talk(l.days[i]), i); });
  // 訂好的票和房間：日子一動就要去改期，改到跟票上寫的同一天就不用。從哪一天改過來的照樣記著，改回去也不用了
  for (const { s, k, c } of bookings(t)) {
    if (own.has(s) || own.has(k) || book.stuck(s)) continue; const e = noted(t, s), was = isISODate(e?.[0]) ? e![0] : from, l: Lens = was === from ? here : since(was)?.[1] ?? (fine(was) ? lens(was, to, n, swap) : here), day: string | undefined = c.date, born: string = l.born(new Set(day ? [l.gap(day, goes(c))] : nights(t, s, n).map(l.night))), off = (d: string, k: number) => day! < addDays(d, -1) || day! > addDays(d, k);
    if (born !== to && (!day || !off(was, n) || off(to, m))) book.log(s, [born, null, true]);
  }
  book.done();
}

/** 訂好的那一筆他說改好期了：票上、句子裡寫的日子跟著挪。day 是挪到哪一天，先寫在按鈕上；same 是句子本身不用換（「結婚紀念日 3/14，訂了餐廳」），換完要另外記成看過了，不然會一直列著。旅館沒寫日子，回 null，不再提就好 */
export function rebook(t: Trip, s: string): { day: string; same?: boolean; op(): Op | null } | null {
  const e = noted(t, s), to = t.startDate; if (!e || !isISODate(e[0]) || !to || !trip(t).every(isISODate)) return null; const l = lens(e[0], to, trip(t).length), ride = rides(t).find(r => mark(ticket(r.c)) === s);
  let day = ''; const put = (x: string) => redate(x, e[0], (d, said, all) => { if (fixed(said) || all.every(l.at)) return undefined; day ||= l.move(d); return l.move(d); }), same = put(s) === s;
  if (ride) { const { k, i, c } = ride; return l.at(c.date) ? null : { day: l.move(c.date), same, op: () => ({ set: 'transport', value: { ...t.transport, [k]: t.transport[k].map((x: Obj, j: number) => (j === i ? { ...c, date: l.move(c.date), label: put(c.label), ...(c.note && { note: put(c.note) }) } : x)) } }) }; }
  // 待辦的日子寫在旁邊那一格，字裡不一定有
  const i = (t.reminders ?? []).findIndex((r: Obj) => BOOKED.test(r.item ?? '') && ((bareDay(r) && mark(ticket(job(r))) === s) || cut(r.item).some(c => mark(c) === s))); if (i >= 0) { const r: Obj = t.reminders[i], own = isISODate(r.date) && !l.at(r.date), item = cut(r.item).map(c => (mark(c) === s ? put(c) : c)).join(''); if (own) day ||= l.move(r.date); return day ? { day, same, op: () => ({ set: 'reminders', value: t.reminders.map((x: Obj, j: number) => (j === i ? { ...r, item, ...(own && { date: l.move(r.date) }) } : x)) }) } : null; }
  return !day ? null : { day, same, op: () => {
    for (const [k, v] of Object.entries(blocks(structuredClone(t)))) for (const [i, x] of (k === 'days' ? v : [v]).entries()) {
      let hit = false; if (x) each(x, (y, { held }) => (held ? cut(y).map(c => { const z = mark(c) === s ? put(c) : c; hit ||= z !== c; return z; }).join('') : y)); if (!hit) continue; const { date, ...value } = x; return k === 'days' ? { set: 'day', n: i + 1, value } : { set: k, value: x };
    }
    return null;
  } };
}

/** 講的那天拿掉了，這一條也不要了：待辦、票、提醒裡的那一句、那幾晚才住的那一帶。寫在說明、預算裡的，拿掉會少了別的事，回 null。「3/13 取車、3/15 還車」還講到別天，也是。訂好的旅館退掉了，那一帶也沒得選了就一起拿掉；別天還住那裡的是去改幾晚，不是退 */
export function strike(t: Trip, s: string): Op | null {
  const e = noted(t, s); if (e?.[0] !== GONE) return null; let n = e[3] ?? 1; /* 一模一樣的，只拿掉拿掉那天的那幾句 */ const take = (x: string) => mark(x) === s && n > 0 && !!n--, is = (date: string | undefined, label: string) => !!date && !!label && take(ticket({ date, label })), lone = groups(s, t.startDate ?? '2027-01-01').flat().length + [...s.matchAll(NTHS)].length < 2, less = (x: string) => (lone ? cut(x).filter(y => !take(y)).join('').trimEnd() : x);
  const list = (v: any[] | undefined, f: (x: any) => unknown) => v?.flatMap(x => { const y = f(x); return y ? [y] : []; }), rest: Record<string, unknown> = {
    reminders: list(t.reminders, r => { const item = is(r.date, r.item) ? '' : less(r.item ?? ''); return item && { ...r, item }; }), transport: t.transport && { ...t.transport, ...Object.fromEntries(['booked', 'candidates'].flatMap(k => (t.transport[k] ? [[k, list(t.transport[k], c => !is(c.date, c.label) && c)]] : []))) },
    hotelAreas: list(t.hotelAreas, a => { const has = (o: Obj) => o.booked === true && !!o.name, all: Obj[] = a.options ?? [], left = all.filter(o => !has(o) || mark(o.name) !== s || sleeps(t, o.name).length); return left.length < all.length ? (left.length || noted(t, a.area ?? '')?.[0] !== GONE) && { ...a, options: left } : (!lone || all.some(has) || !take(a.area ?? '')) && a; }), tips: list(t.tips, less) };
  for (const [set, value] of Object.entries(rest)) if (value && JSON.stringify(value) !== JSON.stringify(t[set])) return { set, value }; return null;
}

// —— 檢核 ——
const quote = (a: string[], most = 4, n = 24) => a.slice(0, most).map(s => `「${clip(s, n)}」`).join('、') + (a.length > most ? `等 ${a.length} 句` : '');
/** 沒跟上的那幾句，講給模型聽。now 是這一輪才改的日子，要它動手、跟他說；以前就留著的，畫面上會講，不要每次都提 */
export const lagging = (t: Trip | null, now: boolean): string[] => ([['這幾句還照原本的寫', behind(t), now ? '照新的日子改，那幾天才有的事、講拿掉那天的就拿掉' : '畫面上會請他看，他沒提就不用動'], ['這幾個已經訂好，還是原本的日子', behind(t, true), now ? '日子不要改，也不要刪，跟他說要去改期；那天拿掉了的，去退掉或改期' : '不要改、不要刪，畫面上會提醒他去改期']] as [string, string[], string][]).flatMap(([h, a, then]) => (a.length ? [`${LAG}${h}：${a.slice(0, 12).join('；')}${a.length > 12 ? `，還有 ${a.length - 12} 句` : ''}。${then}`] : []));
export const LAG = '日子改過，';
/** 引擎說這張票、這件待辦不在行程期間，可是已經列出來了（要去改期、那天拿掉了），或他說過這樣就好 */
export const listed = (t: Trip, w: string) => { const m = /^(?:transport\.(booked|candidates)|reminders)\[(\d+)\].*不在行程期間/.exec(w), x: Obj | undefined = m && (m[1] ? t.transport?.[m[1]] : t.reminders)?.[+m[2]], label = m?.[1] ? x?.label : x?.item, e = x && label && isISODate(x.date) && [ticket({ date: x.date, label }), ...cut(label)].map(y => noted(t, y)).find(Boolean); return !!e && (e[2] || e[0] === t.startDate); };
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

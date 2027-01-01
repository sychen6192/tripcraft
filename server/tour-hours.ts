// 觀光署的景點資料，幾點開是人寫的一句話：「09:00-12:00；13:00-18:00一二公休」「每日8:00-17:00（12:00~13:30休息）」。
// 換成地圖用的縮寫（09:00-12:00,13:00-18:00; Mo,Tu off），哪天開不開就照 shared/hours.ts 同一套算，講給人聽也是同一種講法。
// 整句都看懂才換：有一段在講時間、講休息，可是看不懂，就整句不用。讀錯的話，會跟人說那天沒開。
import { engine } from '../shared/engine.ts';
import { MOON } from '../shared/feasts.ts';
import { trad } from '../shared/words.ts';

const ZH = '日一二三四五六', EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], ALL = [0, 1, 2, 3, 4, 5, 6];
const two = (n: number) => String(n).padStart(2, '0'), clock = (m: number) => `${two(Math.floor(m / 60))}:${two(m % 60)}`;
/** 全形換半形，各種槓都寫成 ~，星期、周都寫成週，換行當作逗號 */
const tidy = (s: string) => trad(s).normalize('NFKC').toLowerCase().trim().replace(/[\r\n]+/g, ',').replace(/[-–—−─〜]+/g, '~').replace(/周(?=[一二三四五六日天末])|星期|禮拜/g, '週').replace(/&nbsp;?/g, ' ').replace(/\((上午|早上|下午|晚上)\)/g, '$1').replace(/([ap])\.?m\.?(?![a-z])/g, '$1m').replace(/\s+/g, '');

// —— 哪幾天 ——
/** 講的是哪幾天。ph 是國定假日，work 是寫「平日」的，nth 是每個月第幾個（一 11 是第一個週一），from、to 是幾月到幾月，feast 是過年、三節那幾天 */
interface When { days: number[]; ph?: true; work?: true; nth: number[]; from?: number; to?: number; feast: [Feast, number, number][] }
/** 過年從初一算（除夕是 -1），其他的是那一天 */
type Feast = '過年' | '清明' | '端午' | '中秋' | '元旦';
/** 星期幾：「週一至週五」「週一、三、四」「週六日」「三四五」。沒有寫「週」的，前後都要是時間或「公休」才算 */
function week(s: string, i: number): [number[], end: number] | null {
  let k = s[i] === '每' ? i + 1 : i; const named = s[k] === '週'; if (named) k++; const at = (j: number) => (s[j] ? ZH.indexOf(s[j] === '天' ? '日' : s[j]) : -1); if (at(k) < 0) return null;
  const days = [at(k++)]; for (;;) { const m = /^(?:([~至到])|[、,/及和與&])?週?(?=[一二三四五六日天])/.exec(s.slice(k, k + 3)), d = m ? at(k + m[0].length) : -1; if (!m || d < 0 || (/^週?$/.test(m[0]) && named && OFF.test(s.slice(k + m[0].length + 1)))) break; k += m[0].length + 1; if (m[1]) for (let x = days.at(-1)!; x !== d; ) days.push((x = (x + 1) % 7)); else days.push(d); }
  return !named && (!/^$|[\d;,()。m息休]$/.test(s.slice(Math.max(0, i - 1), i)) || !/^[:(]?(?:\d|[ap]m|[上下]午|公休|休|及國定)/.test(s.slice(k))) ? null : [[...new Set(days)], k];
}
/** 固定的講法。平日遇到國定假日算假日，所以假日那一條都連國定假日 */
const KNOWN: [RegExp, Partial<When>][] = [[/^(?:週一[~至到]週?日|每[日天]|天天|(?:不分)?平假日|全年(?:皆|都)?無休|全[年日]|(?:皆|目前)?無(?:公休|休館)?[日休]?(?=[,;。()]|$))/, { days: ALL }], [/^(?:非假日|平常日|平日)/, { days: [1, 2, 3, 4, 5], work: true }], [/^國定(?:假日|節日)/, { ph: true }], [/^(?:例?假日|週末|週休二日)(?:\((?:含|及)國定假日\))?/, { days: [6, 0], ph: true }], [/^(?:僅|只有?|唯)?(?:農曆)?(?:大年)?除夕(?:夜|當[日天])?/, { feast: [['過年', -1, -1]] }], [/^(?:農曆)?(?:春節|過年)(?:期間|假期|連假)?/, { feast: [['過年', -1, 1]] }], [/^清明節?/, { feast: [['清明', 0, 0]] }], [/^端午節?/, { feast: [['端午', 0, 0]] }], [/^中秋節?/, { feast: [['中秋', 0, 0]] }], [/^元旦/, { feast: [['元旦', 0, 0]] }], [/^民俗節日(?:\([^()]*\))?/, { feast: [['過年', -1, -1], ['清明', 0, 0], ['端午', 0, 0], ['中秋', 0, 0]] }], [/^(?:選舉|投票)日/, {}]];
/** 一段講日子的：「週六、日及國定假日」「3月至9月」「每月第一個週一」「除夕至初二」 */
function when(s: string, i: number): [When, end: number] | null {
  const out: When = { days: [], nth: [], feast: [] }; let k = i; const month = /^(?:[春夏秋冬](?:季|令)?(?:時間)?\(?)?(\d{1,2})(?:月份?)?[~至到](?:翌年?|隔年|次年)?(\d{1,2})月份?\)?/.exec(s.slice(k)); if (month && +month[1] > 0 && +month[1] < 13 && +month[2] > 0 && +month[2] < 13) { out.from = +month[1]; out.to = +month[2]; k += month[0].length; }
  for (let first = true; ; first = false) {
    const gap = first ? (month ? /^:?/.exec(s.slice(k))![0].length : 0) : /^(?:以及|[、,/及和與&])?/.exec(s.slice(k))![0].length, rest = s.slice(k + gap), nth = /^每個?月的?第([一二三四五1-5])(?:[、及和]第?([一二三四五1-5]))?個?週([一二三四五六日])/.exec(rest), h = nth ? undefined : KNOWN.find(([re]) => re.test(rest)), moon = /^(?:([~至到])|)(?:農曆)?(?:大年)?初([一二三四五])/.exec(rest) ?? (first ? null : /^([~至到])(?:大年)?初([一二三四五])/.exec(s.slice(k)));
    if (nth) { const d = ZH.indexOf(nth[3]); for (const n of [nth[1], nth[2]]) if (n) out.nth.push(d * 10 + (+n || ZH.indexOf(n))); k += gap + nth[0].length; continue; }
    if (moon) { const n = ZH.indexOf(moon[2]) - 1, had = moon[1] && out.feast.at(-1); if (had && had[0] === '過年') had[2] = n; else out.feast.push(['過年', n, n]); k = s.indexOf(moon[0], k) + moon[0].length; continue; }
    if (h) { const m = h[0].exec(rest)!; out.days.push(...(h[1].days ?? [])); if (h[1].ph) out.ph = true; if (h[1].work) out.work = true; out.feast.push(...(h[1].feast ?? []).map(f => [...f] as (typeof out.feast)[number])); k += gap + m[0].length; continue; }
    const w = week(s, k + gap); if (!w) break; out.days.push(...w[0]); k = w[1];
  }
  return k > i ? [{ ...out, days: [...new Set(out.days)] }, k] : null;
}
/** 天天都是，等於沒講是哪幾天 */
const every = (x: When) => x.days.length > 6 && !x.from;

// —— 幾點 ——
const T = '(am|pm|上午|早上|中午|下午|晚上|傍晚)?:?(\\d{1,2})(?::(\\d{2})(?!\\d)|[點時](半|\\d{2}分?)?(?![間段])|(?=am|pm))(am|pm)?', AT = new RegExp('^' + T), PM = /pm|下午|晚上|傍晚/;
/** 「0900~1700」 */
const FOUR = /^([01]\d|2[0-3])([0-5]\d)~([01]\d|2[0-4])([0-5]\d)(?!\d)/;
/** 一段時間：「上午9:00~下午5:00」「8:30am~17:30pm」「下午2:00~4:00」「早上9點至5點半」。odd 是看得出在講幾點，可是不知道從幾點到幾點 */
function hours(s: string, i: number): [[number, number], end: number] | 'odd' | null {
  const f = FOUR.exec(s.slice(i)); if (f) { const a = +f[1] * 60 + +f[2], b = +f[3] * 60 + +f[4]; return b > a ? [[a, b], i + f[0].length] : 'odd'; }
  const a = AT.exec(s.slice(i)); if (!a) return null; const k = i + a[0].length, b = /^[~至到]/.test(s.slice(k)) ? AT.exec(s.slice(k + 1)) : null; if (!b || +a[2] > 24 || +b[2] > 24) return 'odd';
  const late = (m: RegExpExecArray) => PM.test((m[1] ?? '') + (m[5] ?? '')), min = (m: RegExpExecArray, pm: boolean) => (+m[2] + (pm && +m[2] < 12 ? 12 : 0)) * 60 + (m[4] === '半' ? 30 : parseInt(m[3] ?? m[4] ?? '0') || 0), from = min(a, late(a)), end = k + 1 + b[0].length;
  const to = min(b, late(b) || (!b[1] && !b[5] && !!(a[1] ?? a[5]) && +b[2] < 12 && +b[2] * 60 < from)) || 1440; return to > from ? [[from, to], end] : from >= 900 && to <= 360 ? [[from, to + 1440], end] : 'odd';
}

// —— 其他的字 ——
const OFF = /^[:,]?(?:均|皆|為|是|固定|定期|例行|不含|全[天日])*(?:公休|店休|館休|休館|休園|休息|休展|休業|休假|不對?外?開放|[未不](?:營業|開放|開館)|閉館|閉園|例外|除外|休)(?:[日天]|一[日天])?(?:時間)?/;
/** 中午休息的那一段：前面寫、後面寫都有 */
const NOON = /^\(?(?:為|是)?(?:中?午休息?|中午休館|休息|休館|清場)(?:時[間段])?\)?/, NOONS = /^(?:中午休[息館]|中?午休息?|中午)(?:時間)?[:~]?/;
/** 「遇國定假日照常開放」 */
const EVEN = /^(?:但|唯|惟)?(?:如|若|倘|適)?[遇逢]?到?(?:國定|連續|例)*(?:假日|假期|連假)(?:[及或、](?:(?![寒暑])[^,;()。]){0,8})?(?:等|則|仍然?|皆|均|亦|都)*(?:為|是)?(?:照常|正常|不休|無休|開放|開館)(?:對外)?(?:開放|營業|營運|開館|開園|服務|參觀)?/;
/** 「寒暑假不休館」「國定連假、春節及寒暑假期間無休館日」：平常休的那幾天，學校放假也開 */
const TERM = /^(?:但|唯|惟)?(?:如|若|倘|適)?[遇逢]?(?:[^,;。()\d週休]{0,16}[及或、])?寒\/?暑假(?:期間)?,?(?:則|皆|均|仍|都|亦|也)*(?:為|是)?(?:除外|不休[館園]?|無休[館園]?日?|(?:照常|正常)(?:營業|營運|開放|開館|開園)?)/;
/** 順延的不知道延到哪一天，不定期休的不知道是哪一天，「其他時間請預約」的別天也進得去，那天要去就說不準：整句不用 */
const SHIFT = /順延|延後|延至|補休|彈性|隔日休|翌日休|次日休|不定[期時]|其[他它餘](?:時間|時段|日期|日子)[^,;。()]{0,6}(?:預約|電洽|洽)/;
/** 什麼都沒說：「營業時間：」「開放」 */
const LABEL = /^(?:(?:營業|營運|開放|對外開放|開館|開園|參觀|入園|入場|服務|參訪|參香|參拜)(?:時間|時段)?(?:分?為|是)?|時間|全館|全園區?|本[館園](?=\d|週|每)|園區(?=:?\d?\d:)):?/;
/** 24 小時 */
const FULL = /^(?:24(?:小時|hrs?|h)|全[天日]候?(?!無休)|整天|無時間限制)(?:(?:全[天日]候?|24小時)?(?:皆|均|對外)*(?:開放|營業)|無休)?(?:式?空間)?/;
/** 最後幾點可以進去、幾點停止賣票：不影響幾點開 */
const GO = '(?:售票|購票|領票|收客|點餐|入[館園場]|進[場館園])', LAST = new RegExp(`^${T}(?:以?後|前|起|即)?(?:停止|截止|結束|不再|最後|最晚)?${GO}(?:及${GO})?|^(?:最[後晚遲]|停止|截止)${GO}(?:及${GO})?(?:時間)?(?:為|是|至|到)?:?${T}前?|^${GO}(?:時間)?[~至到]:?${T}(?:止|為止)?`);
/** 颱風、整修的時候會關，以哪裡的公告為準：沒有講到平常幾點開 */
const ASIDE = /^(?:僅於)?[「『][^」』]{0,60}[」』](?:時?暫時?(?:封閉|停服務|停開放)|[,將]|公告於|最新消息)*|^(?:僅於|如遇|若遇|如逢|遇|因)[^;。()]{0,14}(?:颱風|天災|天然災害|天候|豪雨|地震)[^;。()]*|^(?:實際|正確|詳細|詳情|確切|最新|相關|其他|其它|其|以上|特殊|特定)*(?:開放|營業|營運|開館|參觀|休館|休園|公休|休假|休)?(?:時間|資訊|日期|訊息|日)?(?:會|將|請|均|仍|則|敬請|另行|另|需|須|逕|再)*(?:依|以|見|詳見|參考|參閱|參照|洽詢|於|另)[^,;。()\d]{0,26}(?:公告|公布|公佈|官網|網站|粉絲專頁|粉專|粉絲團|臉書|fb|facebook|為主|為準|消息)[^,;。()\d]{0,10}/;
/** 特別哪天休、詳細的去哪裡看、導覽怎麼約：沒有動到平常幾點開 */
const WORDY = /^(?![^,;。()]*(?:國定|連假|假日|寒假|暑假|春節|過年|除夕|[春夏秋冬]季|調整|彈性|暫停|封閉|整修|週))(?:[^,;。()\d]*(?:公告|公布|公佈|為準|為主|洽詢|電洽|查詢|導覽|diy|體驗)[^,;。()\d]*|僅(?:接受|開放)?團體預約[^,;。()\d]*|中?午休一小時|中午不休息?)(?=[,;。()]|$)/;
/** 講到時間、日子、休息的字：看不懂又有這些，整句不用 */
const TIMED = /\d|週|[休假季月令暫封閉關節除春夏秋冬夜晚早午]|平日|停止|例外|另有|僅|只|日[出落]|依潮|視潮|未開|不開|不對|場次|梯次|班/;
/** 講的是其中一塊、一項，不是整個地方幾點開 */
const PART = /戶外|室內|外園|外區|內部|外部|外觀|燈塔|遊客中心|餐廳|商店|店家|展[館廳]|點燈|表演|船|電梯|分館|[一二三四五六]樓|區門|院區|場館|館舍|生產線|工廠|酒莊|門市|陳列|圖書|書店|咖啡|書院|步道/;

/** hours 是地圖那種縮寫；some 是只寫了幾點、沒講是哪幾天：海科館只寫「09:00~17:00」，其實週一休，不能當成天天開 */
export interface Said { hours: string; some?: true }
/** 看得懂才有；看不懂、沒寫幾點的都是 undefined。today 是今天：過年、三節休哪幾天，照今年、明年的算 */
export function hoursOf(raw: unknown, today: string): Said | undefined {
  if (typeof raw !== 'string' || raw.length > 400) return; const s = tidy(raw); if (!/\d|全[天日]|整天|無時間限制/.test(s) || SHIFT.test(s)) return;
  const open: Open[] = [], shut: When[] = [], noon: Span[] = []; let /** 正在講哪幾天，沒講就是 null */ on: When | null = null, /** 講了哪幾天，還沒講幾點 */ wait = false, /** 剛講完的那一段時間 */ now = null as Open | null, /** 國定假日照開 */ even = false, /** 寒暑假照開 */ term = false, /** 講了天天都開 */ daily = false, /** 括號從哪裡開始 */ paren = -1, /** 提到店家、其中一塊 */ part = false, i = 0;
  const skip = (m: RegExpExecArray | null) => !!m && m[0].length > 0 && !!(i += m[0].length), add = (x: Span) => { if (now && !wait) now.spans.push(x); else open.push((now = { on, spans: [x] })); wait = false; }, /** 講了某幾天，可是沒講那幾天幾點 */ loose = () => wait && !every(on!);
  while (i < s.length) {
    const rest = s.slice(i), c = rest[0]; if (c === '(') paren = i; if (/[,;。()[\]【】、/:!*※◆．.+&|•☆_]/.test(c)) { if (/[;。]/.test(c) && loose()) return; i++; continue; }
    if (skip(LAST.exec(rest)) || skip(WORDY.exec(rest))) continue; const school = !wait && TERM.exec(rest); if (school) { term = true; even ||= /國定|連假|假日/.test(school[0]); skip(school); continue; } if (!wait && EVEN.test(rest)) { even = true; skip(EVEN.exec(rest)); continue; } if (skip(ASIDE.exec(rest))) continue;
    if (skip(FULL.exec(rest))) { add([0, 1440]); continue; }
    if (NOONS.test(rest)) { skip(NOONS.exec(rest)); const x = hours(s, i); if (!x || x === 'odd') return; noon.push(x[0]); i = x[1]; skip(NOON.exec(s.slice(i))); continue; }
    const t = hours(s, i); if (t === 'odd') return; if (t) { i = t[1]; if (!wait && now?.spans.some(([f, x]) => f < t[0][0] && x > t[0][1]) && NOON.test(s.slice(i))) { noon.push(t[0]); skip(NOON.exec(s.slice(i))); } else add(t[0]); continue; }
    const w = when(s, i); if (w) {
      daily ||= every(w[0]);
      // 「週二至週日（週一休館）09:00~17:00」：夾在中間的公休先記下來，前面那幾天還在等幾點
      const x = OFF.exec(s.slice(w[1])), closed = paren === i - 1 && s[w[1]] === ')'; if (x) { if (every(w[0])) return; shut.push(w[0]); i = w[1] + x[0].length; if (!wait) on = now = null; continue; }
      // 「08:30~17:00（週二~週日）」：括號裡只有日子，講的是前面那一段。「週六、週日（例假日）」是同一件事講兩次
      if (now && !now.on && !wait && closed) { now.on = w[0]; now = on = null; i = w[1]; continue; } if (wait && closed && !w[0].from && !w[0].feast.length) { on = { ...on!, days: [...new Set([...on!.days, ...w[0].days])], ...(w[0].ph && { ph: true as const }) }; i = w[1]; continue; }
      if (loose()) return; [on, i] = w; wait = true; now = null; continue;
    }
    if (OFF.test(rest)) {
      skip(OFF.exec(rest)); if (wait) return; else { const k = i + /^[為是:;,]*/.exec(s.slice(i))![0].length, x = when(s, k); if (!x || every(x[0])) return; shut.push(x[0]); i = x[1]; } wait = false; on = now = null; continue;
    }
    if (skip(LABEL.exec(rest))) continue; const free = /^[^,;。()]+/.exec(rest)![0]; if (TIMED.test(free) || loose()) return; if (PART.test(free) && !/預約|免費/.test(free)) { if (!/公告|為主|為準/.test(free)) return; part = true; } i += free.length;
  }
  // 只講了平日幾點，沒講假日：不是假日沒開
  const days = [...open.flatMap(o => o.on?.days ?? []), ...shut.flatMap(x => x.days)]; if (!open.length || loose() || (open.some(o => o.on?.work) && !days.includes(6) && !days.includes(0))) return; const full = open.some(o => o.spans.some(([f, t]) => t - f > 1439)), out = part && full ? undefined : write(open, shut, noon, even, term, today);
  return out ? { hours: out, ...(!full && !daily && !shut.length && open.every(o => !o.on) && { some: true as const }) } : undefined;
}

// —— 拆好的時間 ——
const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** 有幾個單位另外把時間拆成「星期幾、幾點到幾點、哪段日子」。同一天寫了兩次的、算不出來的就不用 */
export function timesOf(raw: unknown, today: string): Said | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > 12) return; const usual: string[] = [], term: string[] = [], had = new Set<number>(), min = (x: unknown) => { const m = /^(\d{2}):(\d{2})/.exec(String(x)); return m ? +m[1] * 60 + +m[2] : NaN; }, day = (x: unknown) => { const d = String(x ?? '').slice(0, 10); return engine.isISODate(d) ? d : ''; }, say = (d: string) => `${d.slice(0, 4)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(8)}`;
  for (const x of raw as Record<string, unknown>[]) {
    const names = Array.isArray(x?.ServiceDays) ? x.ServiceDays : [], days = ALL.filter(d => names.includes(LONG[d])), a = min(x?.StartTime), b = min(x?.EndTime), from = day(x?.EffectiveDate), to = day(x?.ExpireDate); if (!days.length || !(b > a) || !from !== !to) return; if (to && to < today) continue;
    const when = [list(days), (/假日/.test(String(x.Name)) || names.includes('PublicHolidays')) && days.length < 7 && 'PH'].filter(Boolean).join(','), at = `${days.length < 7 ? when + ' ' : ''}${a < 1 && b > 1438 ? '00:00-24:00' : `${clock(a)}-${clock(b)}`}`; if (from) { term.push(`${say(from)}-${say(to)} ${at}`); continue; }
    if (days.some(d => had.has(d))) return; days.forEach(d => had.add(d)); usual.push(at);
  }
  const out = [...usual, ...term].join('; '); return !usual.length || out.length > 300 ? undefined : { hours: out === '00:00-24:00' ? '24/7' : out };
}

// —— 寫成縮寫 ——
type Span = [number, number]; interface Open { on: When | null; spans: Span[] }
const list = (days: number[]) => { const runs: number[][] = []; for (const d of [1, 2, 3, 4, 5, 6, 0].filter(d => days.includes(d))) { const r = runs.at(-1); if (r && (r.at(-1)! + 1) % 7 === d) r.push(d); else runs.push([d]); } return runs.map(r => (r.length > 2 ? `${EN[r[0]]}-${EN[r.at(-1)!]}` : r.map(d => EN[d]).join(','))).join(','); };
/** 是哪幾天：「Mar-Sep Sa,Su,PH」。天天都是就不寫 */
const which = (x: When) => [x.from && `${MON[x.from - 1]}-${MON[x.to! - 1]}`, x.days.length < 7 && [list(x.days), ...x.nth.map(n => `${EN[Math.floor(n / 10)]}[${n % 10}]`), x.ph && 'PH'].filter(Boolean).join(',')].filter(Boolean).join(' ');
/** 過年、三節是哪幾天，今天以後的 */
function dates(x: When, today: string): string[] {
  const y = +today.slice(0, 4), say = (d: string) => `${d.slice(0, 4)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(8)}`;
  return [y, y + 1].flatMap(n => (MOON[n] ? x.feast.map(([k, a, b]): [string, string] => { const s = n % 100, md = k === '過年' ? MOON[n][0] : k === '端午' ? MOON[n][1] : k === '中秋' ? MOON[n][2] : k === '元旦' ? '01-01' : `04-0${Math.floor(s * 0.2422 + 4.81) - Math.floor(s / 4)}`; return [engine.addDays(`${n}-${md}`, a), engine.addDays(`${n}-${md}`, b)]; }) : [])).filter(([, b]) => b >= today).map(([a, b]) => (a === b ? say(a) : `${say(a)}-${say(b)}`));
}
function write(open: Open[], shut: When[], noon: Span[], even: boolean, term: boolean, today: string): string | undefined {
  const cut = (a: Span[]) => noon.reduce<Span[]>((l, [x, y]) => l.flatMap(([f, t]): Span[] => (x > f && y < t ? [[f, x], [y, t]] : [[f, t]])), a), times = (a: Span[]) => cut([...a].sort((x, y) => x[0] - y[0])).map(([f, t]) => `${clock(f)}-${clock(t)}`).join(','), only = (x: When | null) => !!x?.feast.length && !x.days.length && !x.ph && !x.nth.length && !x.from;
  // 同一段裡兩個時間疊在一起、天天都是的又寫了兩種：多半是分開講兩個地方
  if (open.some(o => o.spans.some(([f, t], k) => o.spans.some(([g, u], j) => j !== k && f < u && g < t))) || open.filter(o => !only(o.on) && (!o.on || every(o.on))).length > 1) return;
  // 後面的蓋掉前面的：天天的、星期幾的、公休的、國定假日的、哪一天的。時間一樣的那幾天併在一起
  const by = new Map<string, { on: When; say: string }>(), fest: string[] = []; for (const { on, spans } of open) {
    if (only(on)) continue; const x: When = on ?? { days: ALL, nth: [], feast: [] }, say = times(spans), key = `${x.from}~${x.to} ${say}`, had = by.get(key); if (x.ph) fest.push(`${which({ ...x, days: [], nth: [] })} ${say}`);
    if (x.days.length || x.nth.length || !x.ph) by.set(key, { say, on: { ...x, ph: undefined, days: [...new Set([...(had?.on.days ?? []), ...(x.days.length || x.nth.length ? x.days : ALL)])], nth: [...(had?.on.nth ?? []), ...x.nth] } });
  }
  const rows = [...by.values()].sort((a, b) => +!every(a.on) - +!every(b.on)), off = [...new Set(shut.flatMap(x => x.days))], nth = shut.flatMap(x => x.nth), phOff = shut.some(x => x.ph), plain = rows.length === 1 && every(rows[0].on) && !off.length && !nth.length; if (!rows.length && !fest.length) return;
  // 寒暑假照開的那幾天，要知道平常是幾點
  const school = term && off.length ? rows.flatMap(r => { const d = off.filter(x => r.on.days.includes(x)); return d.length ? [`SH ${list(d)} ${r.say}`] : []; }) : []; if (term && (nth.length || rows.some(r => r.on.from) || ALL.some(d => !rows.some(r => r.on.days.includes(d))))) return;
  const out = [...rows.map(r => `${which(r.on)} ${r.say}`.trim()), ...(off.length || nth.length ? [`${which({ days: off, nth, feast: [] })} off`] : []), ...school, ...(phOff ? ['PH off'] : plain ? [] : fest.length ? fest : even ? [`PH ${rows[0].say}`] : []), ...open.filter(o => only(o.on)).flatMap(o => dates(o.on!, today).map(d => `${d} ${times(o.spans)}`)), ...shut.flatMap(x => dates(x, today).map(d => `${d} off`))].join('; ');
  return out === '00:00-24:00' ? '24/7' : out.length > 300 ? undefined : out;
}

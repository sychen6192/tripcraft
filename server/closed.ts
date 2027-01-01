// 整修、閉館：地圖上寫的是平常幾點開，不會寫「從 11 月整修到明年 10 月」。搜尋到的網頁講得出哪天沒開的，就拿來對要去的那天。
// 寧可漏掉也不要冤枉：標題就在講這個地方、日子緊接著寫「閉館」才算；只講一個展廳、停車場的，展覽的檔期，都不算。講給人聽的那一句（said）照它寫的日子寫，不自己算出一個。
import { moon } from '../shared/feasts.ts';
import { engine } from '../shared/engine.ts';
import { shutOn } from '../shared/proof.ts';
import { count, trad } from '../shared/words.ts';
import { kanji, toFind } from './names.ts';
import type { Hit } from './search.ts';

/** 從哪天到哪天（to 是空的：沒寫到什麼時候）、哪一頁寫的、怎麼寫的 */
export type Closed = [from: string, to: string, url: string, said: string];

// —— 字 ——
/** 報紙寫的「二〇二七年三月一日」 */
const HAN = /(二[〇零][〇零一二三四五六七八九]{2})年(?:([一二三四五六七八九十]{1,2})月(?:([一二三四五六七八九十]{1,3})日)?)?/g, COUNT = '零一二三四五六七八九十';
const norm = (s: string) => kanji(trad(s).normalize('NFKC').replace(/臺/g, '台').replace(/〜/g, '~')).replace(/\((\d{2,4})\)\s*年/g, '$1年').replace(HAN, (_, y: string, m?: string, d?: string) => `${[...y].map(c => Math.max(0, COUNT.indexOf(c))).join('')}年${m ? `${count(m)}月` : ''}${d ? `${count(d)}日` : ''}`);
const two = (n: number) => String(n).padStart(2, '0');

// —— 日子 ——
const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), EN = `(?:${MON.join('|')})[a-z]*\\.?`, BIT = '上旬|初旬|中旬|下旬|初|底|末';
/** 2026/11/9、2026年11月9日、民國115年11月9日、令和8年3月、11/9、2027/10、2027年10月下旬 */
const NUM = new RegExp(`(?:(?:(民國|西元|令和)\\s*(\\d{1,4}|元)\\s*年|(\\d{3,4})\\s*[年년/.-]|(\\d\\d)\\s*年)\\s*)?(\\d{1,2})(?!\\d)(?:\\s*[月월/.-]\\s*(\\d{1,2})(?![\\d:])\\s*[日일號]?|\\s*[月월]\\s*(${BIT})?)?(?:\\s*\\([^()\\d]{1,6}\\))?`, 'y');
/** 2030年、2027年底、2027年秋 */
const YEAR = new RegExp(`(?:(民國|西元|令和)\\s*)?(\\d{1,4})\\s*年\\s*(?:(${BIT})|([春夏秋冬])[季天]?)?(?!\\s*[度\\d])`, 'y');
/** 9 November 2026、Nov 9, 2026、late October 2027、spring 2028、2030 */
const ENG = new RegExp(`(?:(early|mid|late)[ -]+)?(?:(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+)?\\b(${EN})(?:\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d))?(?:,?\\s+(20\\d\\d))?|(?:(spring|summer|fall|autumn|winter)\\s+(?:of\\s+)?)?(20\\d\\d)(?!\\s*(?:[\\d年]|[/.-]\\s*\\d)))`, 'iy');
/** 「3 月 1 日至 15 日」的後半 */
const DAY = /(\d{1,2})\s*[日일](?:\s*\([^()\d]{1,6}\))?/y;
const TO = /\s*(?:起|開始)?\s*(?:至|到|~|-|–|—|から|부터|\bto\b|\bthrough\b|\btill\b|\buntil\b)\s*/iy;
interface When { y?: number; m?: number; d?: number; bit?: string; end: number }
const at = (re: RegExp, s: string, i: number) => { re.lastIndex = i; return re.exec(s); };
/** 一個日子可能從這個字開始：不是數字、時間（09:00）、英文字的中間 */
const head = (s: string, i: number) => (/\d/.test(s[i]) ? !/\d[:/.-]?$/.test(s.slice(Math.max(0, i - 2), i)) : /[a-z民西令]/i.test(s[i]) && !/[a-z]/i.test(s[i - 1] ?? ''));
function when(s: string, i: number): When | null {
  const e = at(ENG, s, i); if (e) { const bit = e[1] && { early: '上旬', mid: '中旬', late: '下旬' }[e[1].toLowerCase()], y = +(e[5] ?? e[7] ?? 0) || undefined, end = i + e[0].length; if (e[3]) return { y, m: MON.indexOf(e[3].slice(0, 3).toLowerCase()) + 1, d: e[2] || e[4] ? +(e[2] ?? e[4]) : undefined, bit, end }; return { y, bit: e[6] ? { s: /^sp/i.test(e[6]) ? '春' : '夏', f: '秋', a: '秋', w: '冬' }[e[6][0].toLowerCase()] : e[1] && { early: '初', mid: '中', late: '底' }[e[1].toLowerCase()], end }; }
  const full = (era: string | undefined, n: string) => { const y = n === '元' ? 1 : +n; return era === '令和' ? 2018 + y : y < 200 && (era === '民國' || y > 99) ? 1911 + y : y > 19 && y < 46 ? 2000 + y : y; }, ok = (y?: number) => y === undefined || (y > 1999 && y < 2100), Y = at(YEAR, s, i), m = at(NUM, s, i), n = m?.[2] ?? m?.[3] ?? m?.[4];
  if (m && +m[5] > 0 && +m[5] < 13 && (n || m[6] || /[月월]/.test(m[0]))) { const y = n ? full(m[1], n) : undefined; return ok(y) ? { y, m: +m[5], d: m[6] ? +m[6] : undefined, bit: m[7]?.replace('初旬', '上旬').replace('末', '底'), end: i + m[0].length } : null; }
  if (!Y || (!Y[1] && Y[2].length < 3)) return null; const y = full(Y[1], Y[2]); return ok(y) ? { y, bit: Y[3]?.replace(/旬$/, '').replace(/末/, '底') ?? Y[4], end: i + Y[0].length } : null;
}
const last = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(), SEASON: Record<string, [number, number]> = { 春: [3, 5], 夏: [6, 8], 秋: [9, 11], 冬: [12, 12], 初: [1, 3], 中: [5, 8], 底: [10, 12] };
/** 只寫幾月、上旬、年底的，最早、最晚可能是哪天 */
function span(y: number, { m, d, bit }: When): [string, string] | null {
  const [a, b] = m ? [m, m] : SEASON[bit ?? ''] ?? [1, 12], [x, z] = d ? [d, d] : !m || !bit ? [1, last(y, b)] : /上|初/.test(bit) ? [1, 10] : bit === '中旬' ? [11, 20] : [21, last(y, b)], out = [`${y}-${two(a)}-${two(x)}`, `${y}-${two(b)}-${two(z)}`] as [string, string]; return out.every(s => engine.isISODate(s)) ? out : null;
}
/** 照它寫的講：寫到幾月就講到幾月 */
const say = (y: number, { m, d, bit }: When, from?: number) => { const Y = y === from ? '' : d ? `${y}/` : `${y} 年`, b = bit ?? ''; return d ? `${Y}${m}/${d}` : m ? `${Y && `${Y} `}${m} 月${b}` : `${y} 年${/[春夏秋冬]/.test(b) ? `${b}天` : b}`; };

// —— 講的是不是閉館 ——
/** 一聽就是整個地方沒開 */
const WHOLE = '(?:閉館|休館|休園|閉園|封館|封園|휴관|휴궁|휴원)';
/** 要看講的是哪裡：「二樓暫停開放」「三希堂休業」 */
const SOME = '(?:(?:(?:暫停|停止)(?:對外)?(?:開放|營業|營運|服務)|不(?:對外)?開放)(?:參觀|入園|入場|(?:民眾|遊客)(?:參觀|進入|入園))?|休業|停業|歇業|封閉|關閉|閉鎖|休止|停駛|運休|\\bclos(?:ed?|es|ing|ures?)\\b)';
/** 「休館日」「閉館時間」「週一休館」講的是平常 */
const NOT = '(?!\\s*(?:日|時間|時刻|前|後|[:(]?\\s*(?:無|なし|不休|照常)|to the\\b|time|hours?|at\\b|on \\w+days)|\\s*[:(]?\\s*\\d{1,2}\\s*[:時点點]|\\s*[:(]?\\s*(?:每|逢|毎)?(?:[週周]|星期|禮拜|[月火水木金土日祝](?:曜|[,、・)]|$)|(?:mon|tues?|wednes|thurs?|fri|satur|sun)days?\\b))', WEEK = '(?<!(?:[週周]|星期|禮拜)[一二三四五六日天、,及和至到~-]{1,9}\\s*|曜日?\\s*|days\\s+)';
const OPEN = '(?:(?:重新|恢復|再度?)(?:對外)?(?:開館|開放|開園|營業|營運|開幕|開門|亮相)|復館|復駛|再開(?:館|園)?|(?:リニューアル|グランド)?オープン|re-?open(?:s|ed|ing)?)';
/** 「預計 10 月底前開放」「2027 年 10 月完工」：前面講過哪天起沒開，這就是開回來的時候 */
const READY = '(?:前|以前)?(?:FILL)*(?:全面|正式|對外)*(開放|開館|開園|營運|啟用|完工|竣工)';
/** 不會再開了 */
const GONE = '(?:(?:正式|全面)?(?:結束(?:營業|營運)|永久(?:停業|歇業|關閉|閉館|閉園|停止營業|停止營運)|吹?熄燈)|閉店|[営營]業を?終了|\\bpermanently closed\\b)';
/** 日子和「閉館」中間可以夾的字。「2027/1/1–6/30 每週一休館」中間夾著星期，是展覽的檔期 */
const FILL = `(?:\\s|[「」『』【】()\\[\\]<>:,、·・~-]|期間|日期|時段|工程|計畫|計劃|再利用|公告|通知|訊息|消息|暫時|全面|全館|全園|全區|全線|整體|本館|館方|館舍|本園|園方|園區|場館|當館|自|從|由|於|將|因|為|進行|施工|整修|修復|修繕|整建|改建|翻修|維修|耐震|補強|裝修|更新|升級|檢修|保養|歲修|年度|定期|設備|施設|各種|大規模|大型|大幅|臨時|長期|一時|冬季|春節|農曆|新年|過年|連假|年末年[始初]|作業|故|消毒|清潔|停電|電力|盤點|[換布佈]展|展示替え|館內整理|起|始|止|至|到|直到|已|預計|預定|預期|可望|最快|最晚|要|才會|才能|才|後|左右|完工|工事|改修|改装|リニューアル|のため|による|に伴い|に伴う|まで|と|は|を|が|に|の|へ|より|から|し|間|頃|予定|しています|しております|いたします|します|について|お知らせ|とする|入ります|入る|即日|['’]s\\b|\\b\\w+-(?:month|year|week|day)s?\\b|\\b(?:the|an?|it|which|also|notice|announcement|future|upcoming|is|are|be|was|has|been|will|now|currently|temporarily|temporary|for|from|since|starting|beginning|due|to|of|on|in|by|until|till|through|after|as|early|major|extensive|approximately|approximate|around|renovations?|refurbishment|restoration|maintenance|works?|museum|building|scheduled|expected|set|planned|slated|fully)\\b)`;
const re = (x: string, flags = 'i') => new RegExp(x, flags), B4 = { whole: re(`${WEEK}${WHOLE}日?${FILL}*$`), some: re(`${WEEK}${SOME}${FILL}*$`), open: re(`${OPEN}${FILL}*$`), gone: re(`${WEEK}${GONE}${FILL}*$`) }, AF = { whole: re(`^${FILL}*${WHOLE}${NOT}`), some: re(`^${FILL}*${SOME}${NOT}`), open: re(`^前?${FILL}*${OPEN}`), ready: re(`^${READY.replace('FILL', FILL)}`), gone: re(`^(?:${FILL}*${GONE}|\\s*をもって[,、]?\\s*(?:閉館|閉園|閉店|[営營]業を?終了))${NOT}`) }, FILLS = re(`${FILL}|\\band\\b`, 'gi'), EDGE = /[。;|!?,、…]|\.(?:\.+|\s|$)/;
/** 為什麼關的，後面接的才是哪裡：「配合」「颱風造成」「提升服務品質進行」 */
const CAUSE = /配合|造成|導致|影響|受到?|進行|辦理|執行|實施|啟動|展開|推動|改善|確保|維護|品質|安全|老舊|年久失修/;
/** 講的是哪一種地方、誰的、遇到什麼，不是裡面哪一區的名字 */
const ITSELF = /^(?:[本該全此]|整個|既有|現有|原有)|博物|美術|文學|紀念|圖書|歷史建築|古蹟|建築(?:物|本體)?|主體|[市縣鄉鎮區](?:政府|公所)|地震|颱風|豪雨|大雨|[風水火]災|災害|疫情|防疫/g;
/** 只有一部分沒開 */
const PART = /部[分份]|局部|一部|停車場|駐車場|電梯|電扶梯|手扶梯|エレベーター|エスカレーター|劇場|劇院|表演|ショー|餐廳|咖啡|商店|賣店|レストラン|ショップ|カフェ|展(?:[廳間區室望]|示(?!替))|觀景|瞭望|天守|本丸|御殿|特展|夜間|官網|網站|系統|售票|預約|遊樂設施|アトラクション|parking|elevator|restaurant|gallery|[一二三四五六七八九十\d]\s*(?:樓|階|f\b|號館)/i, ALL = /全館|全面|全園|整館/;
/** 講的是另一個地方：「古生物館休館」 */
const NEAR = /[館院廳室區樓閣塔店堂園庭廟寺宮城站港村街山湖島橋池場所屋社道路線段口]|中心|展/, /** 「因宇內溪園區施工」：關的是裡面那一區。「因本館整修」「因道路施工」不是；「因颱風造成園區受損」「因古蹟園區修復」也不是：只看緊接在園區前面的那個名字 */ INNER = (x: string) => [...x.matchAll(/(?:因應?|為了?|由於|配合)([^,、:]{2,30})/g)].some(m => m[1].split(/園區|遊憩區|戲水區|[館院廳樓]/).slice(0, -1).some(a => bare(a.split(CAUSE).at(-1)!.replace(/^.*(?:[及與暨]|(?<=.{2})和)/, '').replace(ITSELF, '')).replace(/\s/g, '').length > 1)), /** 前一句就在講別的地方：「綠水步道，4/3 起封閉」。哪個單位公告的、為了什麼工程，不算 */ FAR = (x: string) => INNER(x) || NEAR.test(bare(x.replace(re(WHOLE, 'g'), '').replace(/[^,、:\s]{0,10}(?:局|署|管理處|公所|政府|基金會|公司|委員會)/g, '').replace(/(?:因|為|由於|配合)[^,、]{0,20}?(?:施工|工程|整修|維修|作業|搶修|更替|需[要求]|影響|災損|受損|損壞)/g, '').replace(/展[覽示期]?/g, '')));
/** 是工程，不是休一天 */
const WORK = /整修|修繕|修復|改修|改建|整建|翻修|維修|施工|工程|工事|改装|リニューアル|長期|renovat|refurbish|restor|remodel/i;
/** 這一句，前後到句號為止 */
const clause = (s: string, a: number, b: number) => s.slice(Math.max(...['。', ';', '|', '!'].map(c => s.lastIndexOf(c, a - 1))) + 1, a) + s.slice(b).split(/[。;|!]/)[0];
/** 沒有別的字了，講的就是整個地方 */
const bare = (x: string) => x.replace(FILLS, '');
/** 這個日子緊接著（或前面）就在講整個地方沒開 */
function shut(s: string, a: number, b: number, kinds: ('whole' | 'some' | 'gone')[] = ['whole', 'some']): boolean {
  const c = clause(s, a, b); if (PART.test(c) && !ALL.test(c)) return false; const x = s.slice(Math.max(0, a - 60), a), y = s.slice(b, b + 60);
  for (const k of kinds) {
    const whole = k === 'whole', p = B4[k].exec(x), q = p ? null : AF[k].exec(y); if (!p && !q) continue; const i = p ? a - x.length + p.index : a, lead = s.slice(Math.max(0, i - 60), i).split(/[。;|!]/).at(-1)!, near = lead.split(EDGE).at(-1)!, subject = bare(near), rest = q ? y.slice(q[0].length) : ''; if (NEAR.test(subject) || (!/[本全]館|館方|[本全]園|園方/.test(near) && FAR(lead.slice(0, lead.length - near.length)))) continue;
    if (q && /^\s*[:(]?\s*\d/.test(rest) && when(s, b + q[0].length + /^\s*[:(]?\s*/.exec(rest)![0].length)) continue; // 「展期 2026/11/10–2027/1/31（休館：2/5）」
    if (whole || (!subject && (!q || k === 'gone' || !bare(rest.split(/[。;|!?,、\d]/)[0])))) return true;
  }
  return false;
}
/** 「為期約 3 年」「閉館3年」「約7カ月間」「for five years」 */
const LONG = /(?:為期|長達|工期|歷時|大約|約|およそ|閉館|休館|整修|改修)\s*(約)?\s*(\d{1,2}|[一二兩三四五六七八九十]|半)\s*(年半?|個月|個半月|[カヶかヵ]月|週|天|日間)|(?:for\s+(about|approximately|around)?\s*|approximate\s+|\b)(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)[ -](year|month|week)s?\b/gi;
const WORDS = 'zero one two three four five six seven eight nine ten'.split(' ');
function long(s: string): { days: number; said: string } | null {
  const all = [...s.matchAll(LONG)], m = all.find(x => /約|およそ|approx|around|about/i.test(x[0])) ?? all[0]; if (!m) return null; const w = (m[2] ?? m[5]).toLowerCase(), n = w === '半' ? 0.5 : +w || (w === '兩' ? 2 : Math.max(COUNT.indexOf(w), WORDS.indexOf(w))), u = m[3] ?? { year: '年', month: '個月', week: '週' }[m[6].toLowerCase()]!, more = /年半|個半月/.test(u) ? 0.5 : 0, unit = /年/.test(u) ? 365 : /月/.test(u) ? 30 : u === '週' ? 7 : 1; if (!(n > 0)) return null;
  const about = /約|およそ|approx|around|about/i.test(m[0]); return { days: Math.round((n + more) * unit * (about ? 0.9 : 1)), said: `${about ? '約 ' : ''}${w === '半' ? '半' : `${n} `}${/月/.test(u) ? (more ? '個半月' : '個月') : u.replace('日間', '天')}`.replace(/半 /, '半') };
}

interface Shut { from: string; to: string; said: string }
/** 開回來：最早、最晚可能是哪天，怎麼寫的 */
type Back = [from: string, to: string, said: string];
/** 數字後面接中文要空一格 */
const glue = (a: string, b: string) => a + (/\d$/.test(a) ? ' ' : '') + b, shutTill = (a: string, b: string) => `${glue(a, '到')} ${glue(b, '暫停開放')}`;
const EVER = '9999-12-31';
/** 一頁裡講到的：哪幾段沒開、什麼時候重新開 */
function read(s: string, today: string): { shuts: Shut[]; opens: Back[] } {
  const shuts: Shut[] = [], starts: [iso: string, said: string, work: boolean][] = [], ends: [iso: string, said: string][] = [], opens: Back[] = [], over: [iso: string, said: string][] = [];
  for (let i = 0; i < s.length; i++) {
    const a = head(s, i) ? when(s, i) : null; if (!a) continue; const t = at(TO, s, a.end), k = t ? a.end + t[0].length : 0, d = t && at(DAY, s, k), b = t && (when(s, k) ?? (d && a.m ? { m: a.m, d: +d[1], end: k + d[0].length } : null));
    if (a.m && b && (a.y || b.y)) {
      const back = !!b.m && b.m * 50 + (b.d ?? 32) < a.m * 50 + (a.d ?? 1), y = a.y ?? b.y! - +back, z = b.y ?? y + +back, x = span(y, a), w = span(z, b); if (x && w && x[0] <= w[1] && engine.daysBetween(x[0], w[1]) < 3700 && shut(s, i, b.end)) shuts.push({ from: x[0], to: w[1], said: shutTill(say(y, a), say(z, b, y)) }); i = b.end - 1; continue;
    }
    const x = a.y ? span(a.y, a) : null; if (x) {
      const pre = s.slice(Math.max(0, i - 60), i), post = s.slice(a.end, a.end + 60), word = say(a.y!, a), to = /(?:至|到|直到|\b(until|till|through))\s*$/i.exec(pre), till = to ?? /^\s*(?:まで|止|為止)/.exec(post);
      const ready = AF.ready.exec(post); if (B4.open.test(pre) || AF.open.test(post)) { opens.push([...x, glue(word, '重新開放')]); if (to && shut(s, i, i)) ends.push([engine.addDays(x[0], -1), word]); } else if (ready && !bare(post.slice(ready[0].length).split(/[。;|!?,、\d]/)[0])) opens.push([...x, glue(word, ready[1])]);
      else if (shut(s, i, a.end, ['gone'])) over.push([x[1], word]); else if (shut(s, i, a.end)) {
        const from = /^\s*(?:起|より|から|開始)/.test(post) || /(?:自|從|\bfrom|\bsince|\bstarting(?: on| from)?|\bbeginning(?: on| in)?)\s*$/i.test(pre), work = WORK.test(clause(s, i, a.end));
        if (till && !from) ends.push([to && /until|till/i.test(to[0]) && !a.d ? engine.addDays(x[0], -1) : x[1], word]); else if (from || work || !a.d) starts.push([x[0], word, work]); else shuts.push({ from: x[0], to: x[0], said: glue(word, '不開放') });
      }
    }
    i = a.end - 1;
  }
  const how = long(s); for (const [from, word, work] of starts) {
    const end = ends.filter(e => e[0] >= from).sort()[0], back = opens.filter(o => o[0] > from).sort()[0];
    if (end || back) shuts.push({ from, to: end ? end[0] : engine.addDays(back[0], -1), said: end ? shutTill(word, end[1]) : `${glue(word, '起暫停開放')}，${back[2]}` }); else if (how) shuts.push({ from, to: engine.addDays(from, how.days - 1), said: `${glue(word, '起暫停開放')}，${how.said}` }); else if (work) shuts.push({ from, to: '', said: `${glue(word, '起暫停開放')}，沒寫到什麼時候` });
  }
  // 沒寫從哪天：要講的是現在就關著
  if (!starts.length && !/(?:將|即將|預定|預計|予定|\bwill(?: be)?|\bto be)\s*(?:全面|暫時|長期|一時|temporarily)?\s*(?:閉|休|封|暫停|停|clos)/i.test(s)) {
    for (const [to, word] of ends) shuts.push({ from: today, to, said: `暫停開放到 ${word}` }); const back = opens.filter(o => o[0] > today).sort()[0];
    if (back && !ends.length && !PART.test(s) && re(`(?:目前|現正|正在|現在|\\bcurrently|\\bremains?|\\bnow)\\s*(?:${FILL}){0,4}(?:${WHOLE}|${SOME})|(?:閉館|休館|休園|整修)中`).test(s)) shuts.push({ from: today, to: engine.addDays(back[0], -1), said: `暫停開放，${back[2]}` });
  }
  for (const [from, word] of over) shuts.push({ from, to: EVER, said: glue(word, '之後就不開了') });
  return { shuts, opens };
}

// —— 每年都休的 ——
const EVE = '(?:農曆)?(?:除夕|(?:大年)?初[一二三四五六])', REST = '(?:休館|休園|公休|休息|閉館|閉園|不開放|暫停開放)';
/** 「除夕、初一休館」「休館日：每週一、除夕」「年末年始（12/29～1/3）休館」 */
function yearly(s: string, date: string): string {
  const y = +date.slice(0, 4), first = moon(y), n = first ? engine.daysBetween(first, date) + 1 : -99;
  for (const c of s.split(/[。;|!]/)) {
    if (n >= 0 && n < 7) for (const m of c.matchAll(re(`${EVE}(?:\\s*(?:至|到|~|-)\\s*${EVE})?(?=(?:[、,及和與~至到-]|\\s|${EVE}|當日|當天|全日|全天){0,12}${REST}(?!時間))|(?<=(?:休館|休園|公休|休息|閉館)日?\\s*[:為是]?[^照正常開]{0,24})${EVE}(?:\\s*(?:至|到|~|-)\\s*${EVE})?(?![^。;|,、]{0,6}(?:照常|正常|開放|不休))`, 'g'))) { const d = [...m[0].matchAll(/除夕|初(.)/g)].map(x => (x[1] ? COUNT.indexOf(x[1]) : 0)); if (n >= d[0] && n <= d.at(-1)!) return `${m[0].replace(/農曆|\s/g, '')}休息`; }
    const j = /年末年[始初]\s*[:(]?\s*/.exec(c), a = j && when(c, j.index + j[0].length), t = a && at(TO, c, a.end), b = t && when(c, a.end + t[0].length); if (!a?.m || !a.d || !b?.m || !b.d || a.m < b.m || !/休[館園業み]|定休/.test(c) || /休まず|無休|[はも]開館|通常/.test(c)) continue;
    const md = date.slice(5), lo = `${two(a.m)}-${two(a.d)}`, hi = `${two(b.m)}-${two(b.d)}`; if (md >= lo || md <= hi) return `年底年初 ${a.m}/${a.d} 到 ${b.m}/${b.d} 休息`;
  }
  return '';
}

/** 標題就是在講它：名字前後接著別的字的，是另一個地方（「北投」和「北投溫泉博物館」）。前面是這趟的城市、日文的助詞沒關係 */
function about(title: string, name: string, cities: string[]): boolean {
  const i = title.toLowerCase().indexOf(name.toLowerCase()); if (i < 0) return false; const a = title.slice(0, i), b = title.slice(i + name.length);
  return (!a || /[^\p{L}\p{N}]$|[ぁ-ん]$|(?:國立|市立|縣立|都立|公立|私立)$/u.test(a) || cities.some(c => new RegExp(`(?:^|[^\\p{L}\\p{N}])${norm(c).replace(/[^\p{L}\p{N}]/gu, '')}[市縣]?$`, 'u').test(a))) && (!b || /^[^\p{L}\p{N}]|^(?:將|因|自|從|於|在|即|明|今|要|預|宣|也|已|目前|現|全|暫|臨|閉|休[館園]|結束|永久|停業|歇業|吹?熄燈|走入|正式|關閉|封閉|重新|長期|一時|整修|修復|改|大規模|公告|官|開放|營業|園區|最新|進行|耐震|年度|定期|檢修|停駛|が|は|も|に|で)/u.test(b)) && !/(?:[東西南北中]部?院區|分館|分院|分店)/.test(title.replace(name, ''));
}

/** 一輪會拿同樣那幾十頁來對每一天、每一站，整理過的記著 */
const tidied = new WeakMap<Hit, [title: string, all: string]>(), tidy = (h: Hit) => { let a = tidied.get(h); if (!a) { const t = norm(h.title); tidied.set(h, a = [t, `${t}|${norm(h.snippet)}`]); } return a; };
/** 那天是不是沒開：整修、閉館，或過年休息。有一頁說已經重新開了就不算 */
export function closedOn(name: string, date: string, hits: Hit[], today: string, cities: string[] = []): Closed | undefined {
  const [x, more] = toFind(name), names = [x, /[（(]([^（(）)]{4,40})[）)]/.exec(name)?.[1]].flatMap(n => (n ? [norm(n).trim()] : [])).filter(n => n.replace(/\s/g, '').length > 2); if (!x || more || !names.length || !engine.isISODate(date)) return;
  const found: (Shut & { url: string })[] = [], opens: string[] = []; let rest: Closed | undefined;
  for (const h of hits) {
    const [title, whole] = tidy(h), me = names.find(n => about(title, n, cities)); if (!me || !/^https?:\/\/\S+$/i.test(h.url) || h.url.length > 300) continue; const s = whole.replaceAll(me, ' ').slice(0, 600), r = read(s, today), y = yearly(s, date);
    found.push(...r.shuts.map(c => ({ ...c, url: h.url }))); opens.push(...r.opens.map(o => o[1])); if (y) rest ??= [date, date, h.url, y];
  }
  const c = found.map((c): Closed => [c.from, c.to, c.url, c.said]).find(c => shutOn({ shut: c }, date) && !opens.some(o => o > c[0] && o <= date)); return c ?? rest;
}

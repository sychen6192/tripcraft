// 整修、閉館：地圖上寫的是平常幾點開，不會寫「從 11 月整修到明年 10 月」。搜尋到的網頁講得出哪天到哪天的，就拿來對要去的那天。
// 寧可漏掉也不要冤枉：標題就在講這個地方、日子緊接著寫「閉館」才算；只講一個展廳、停車場的，展覽的檔期，沒寫到什麼時候的，都不算。
import { engine } from '../shared/engine.ts';
import { trad } from '../shared/words.ts';
import { toFind } from './names.ts';
import type { Hit } from './search.ts';

/** 從哪天到哪天，哪一頁寫的 */
export type Closed = [from: string, to: string, url: string];

const norm = (s: string) => trad(s).normalize('NFKC').replace(/臺/g, '台').replace(/〜/g, '~'), two = (n: number) => String(n).padStart(2, '0');

// —— 日子 ——
const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
/** 2026/11/9、2026年11月9日、民國115年11月9日、11/9、2027/10、2027年10月 */
const NUM = /(?:(?:民國|西元)\s*)?(?:(\d{3,4})\s*[年년/.-]\s*)?(\d{1,2})(?!\d)(?:\s*[月월/.-]\s*(\d{1,2})(?![\d:])\s*[日일號]?|\s*[月월])?(?:\s*\([^()\d]{1,6}\))?/y;
/** 9 November 2026、Nov 9, 2026、October 2027 */
const ENG = new RegExp(`(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+)?\\b(${MON.join('|')})[a-z]*\\.?(?:\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d))?(?:,?\\s+(20\\d\\d))?`, 'iy');
/** 「3 月 1 日至 15 日」的後半 */
const DAY = /(\d{1,2})\s*[日일](?:\s*\([^()\d]{1,6}\))?/y;
const TO = /\s*(?:起|開始)?\s*(?:至|到|~|-|–|—|から|부터|\bto\b|\bthrough\b|\btill\b|\buntil\b)\s*/iy, NOW = /即日起?\s*(?:至|到|~)\s*/g;
interface When { y?: number; m: number; d?: number; end: number }
const at = (re: RegExp, s: string, i: number) => { re.lastIndex = i; return re.exec(s); };
/** 一個日子可能從這個字開始：不是數字、時間（09:00）、英文字的中間 */
const head = (s: string, i: number) => (/\d/.test(s[i]) ? !/\d[:/.-]?$/.test(s.slice(Math.max(0, i - 2), i)) : /[a-z民西]/i.test(s[i]) && !/[a-z]/i.test(s[i - 1] ?? ''));
function when(s: string, i: number): When | null {
  const e = at(ENG, s, i); if (e) return { y: e[4] ? +e[4] : undefined, m: MON.indexOf(e[2].toLowerCase()) + 1, d: e[1] || e[3] ? +(e[1] ?? e[3]) : undefined, end: i + e[0].length };
  const m = at(NUM, s, i); if (!m) return null; const y = m[1] ? (+m[1] < 200 ? +m[1] + 1911 : +m[1]) : undefined;
  return (y && (y < 2000 || y > 2099)) || +m[2] < 1 || +m[2] > 12 || (!y && !m[3] && !/[月월]/.test(m[0])) ? null : { y, m: +m[2], d: m[3] ? +m[3] : undefined, end: i + m[0].length };
}
const iso = (y: number, { m, d }: When, last: boolean) => { const s = `${y}-${two(m)}-${two(d ?? (last ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 1))}`; return engine.isISODate(s) ? s : ''; };
interface Span { from: string; to: string; /** 寫在哪裡，前後才找得到「閉館」 */ a: number; b: number }
/** 一段字裡的每一個「哪天到哪天」。兩邊都沒寫哪一年的不算 */
function spans(s: string, today: string): Span[] {
  const out: Span[] = []; for (const m of s.matchAll(NOW)) { const b = when(s, m.index + m[0].length), to = b?.y ? iso(b.y, b, true) : ''; if (to) out.push({ from: today, to, a: m.index, b: b!.end }); }
  for (let i = 0; i < s.length; i++) {
    const a = head(s, i) ? when(s, i) : null, t = a && at(TO, s, a.end); if (!a || !t) continue;
    const k = a.end + t[0].length, d = at(DAY, s, k), b = when(s, k) ?? (d ? { m: a.m, d: +d[1], end: k + d[0].length } : null); if (!b || (!a.y && !b.y)) continue; const back = b.m * 50 + (b.d ?? 32) < a.m * 50 + (a.d ?? 1), y = a.y ?? b.y! - +back, from = iso(y, a, false), to = iso(b.y ?? y + +back, b, true);
    if (from && to && from < to && engine.daysBetween(from, to) < 2000) out.push({ from, to, a: i, b: b.end }); i = b.end - 1;
  }
  return out;
}

// —— 講的是不是閉館 ——
const SHUT = '(?:閉館|休館(?!日)|休園(?!日)|閉園|休業(?!日)|歇業|停業|暫停(?:對外)?(?:開放|營業)|停止(?:對外)?(?:開放|營業)|不對?外?開放|封館|封閉|關閉|閉鎖|休止|closed|closure|closing|휴관|휴궁|휴원)';
const OPEN = '(?:(?:重新|恢復|再度?)(?:對外)?(?:開館|開放|開園|營業|開幕)|reopen(?:s|ed|ing)?|再開)';
/** 日子和「閉館」中間可以夾的字。「2027/1/1–6/30 每週一休館」中間夾著星期，是展覽的檔期 */
const FILL = '(?:\\s|[「」『』【】()\\[\\]<>:,、~-]|期間|日期|時間|時段|工程|計畫|計劃|再利用|公告|通知|訊息|暫時|全面|全館|全園|本館|館方|本園|自|從|由|於|將|因|為|進行|施工|整修|修復|整建|改建|翻修|維修|耐震|補強|裝修|更新|工事|改修|改装|リニューアル|のため|による|に伴い|臨時|長期|起|止|まで|は|を|預計|已|\\b(?:for|from|due to|the|is|are|be|will|temporarily|renovations?|refurbishment|maintenance|works?|until|major|museum|on|in)\\b)';
const BEFORE = (w: string) => new RegExp(`${w}${FILL}*$`, 'i'), AFTER = (w: string) => new RegExp(`^${FILL}*${w}`, 'i'), SHUTS = [BEFORE(SHUT), AFTER(SHUT)], OPENS = [BEFORE(OPEN), AFTER(OPEN)];
/** 只有一部分沒開 */
const PART = /部[分份]|局部|一部|停車場|駐車場|電梯|電扶梯|手扶梯|エレベーター|エスカレーター|劇場|劇院|表演|ショー|餐廳|咖啡|商店|賣店|レストラン|ショップ|カフェ|展[廳示間區室]|特展|夜間|官網|網站|系統|售票|預約|遊樂設施|アトラクション|parking|elevator|restaurant|[一二三四五六七八九十\d]\s*(?:樓|階|f\b|號館)/i, WHOLE = /全館|全面|全園|整館/;
const near = (s: string, a: number, b: number, [x, y]: RegExp[]) => x.test(s.slice(Math.max(0, a - 50), a)) || y.test(s.slice(b, b + 50));
/** 這一句，前後到句號為止 */
const clause = (s: string, a: number, b: number) => s.slice(Math.max(...['。', ';', '|', '!'].map(c => s.lastIndexOf(c, a - 1))) + 1, a) + s.slice(b).split(/[。;|!]/)[0];

/** 標題就是在講它：名字前後接著別的字的，是另一個地方（「北投」和「北投溫泉博物館」） */
function about(title: string, name: string): boolean {
  const s = norm(title), x = norm(name), i = s.indexOf(x); if (i < 0) return false; const a = s.slice(0, i), b = s.slice(i + x.length);
  return (!a || /[^\p{L}\p{N}]$|(?:國立|市立|縣立|公立|私立)$/u.test(a)) && (!b || /^[^\p{L}\p{N}]|^(?:將|因|自|全|暫|臨|閉|休館|整修|修復|公告|官|開放|營業|最新|全球|進行|耐震)/u.test(b)) && !/(?:[東西南北中]部?院區|分館|分院|分店)/.test(s.replace(x, ''));
}

/** 那天是不是還在整修、閉館。有一頁說已經重新開了就不算 */
export function closedOn(name: string, date: string, hits: Hit[], today: string): Closed | undefined {
  const [x, more] = toFind(name); if (!x || more || norm(x).replace(/\s/g, '').length < 3 || !engine.isISODate(date)) return; let out: Closed | undefined;
  for (const h of hits) {
    if (!/^https?:\/\/\S+$/i.test(h.url) || h.url.length > 300 || !about(h.title, x)) continue; const s = `${norm(h.title)}|${norm(h.snippet)}`.replaceAll(norm(x), ' ');
    for (const r of spans(s, today)) { const c = clause(s, r.a, r.b); if (!out && r.from <= date && date <= r.to && near(s, r.a, r.b, SHUTS) && (WHOLE.test(c) || !PART.test(c))) out = [r.from, r.to, h.url]; }
    for (let i = 0; i < s.length; i++) { const d = head(s, i) ? when(s, i) : null, day = d?.y ? iso(d.y, d, true) : ''; if (!d) continue; if (day && day <= date && near(s, i, d.end, OPENS)) return; i = d.end - 1; }
  }
  return out;
}

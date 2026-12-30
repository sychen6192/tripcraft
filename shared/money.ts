// 記帳的算法。帳跟行程分開存，所以復原行程、分享行程、把行程給 AI 看，都碰不到帳。
// 一本帳是一堆小卡片（Row）：人、花費、還錢、匯率、預算，各自獨立，最後改的算數。
// 加總、分帳、結清全部在這裡算。AI 只負責聽懂人話（見 money-talk.ts），不經手數字。
import { engine } from './engine.ts';
import { addDays, isObj, todayISO, validISO, type Trip } from './trip.ts';

/** 全部換成台幣來比。錢都用整數，除不盡的零頭算付錢的人 */
export const BASE = 'TWD';
export const CATS = { food: '餐飲', ride: '交通', stay: '住宿', fun: '門票玩樂', shop: '購物', other: '其他' } as const;
export type Cat = keyof typeof CATS;

/** m 是最後改的時間（毫秒），兩邊都改過就留晚的那個 */
interface Card { id: string; m?: number }
export interface Who extends Card { k: 'who'; name: string; /** 之後不一起分了，但以前的帳有他 */ out?: true }
export interface Cost extends Card {
  k: 'cost'; name: string; amt: number; cur: string; /** 1 外幣是幾元台幣，記的當下就定下來；null 是那時候還查不到 */ rate: number | null;
  date: string; cat: Cat; /** 誰付的 */ by: string; /** 哪些人分 */ to: string[]; /** 每個人不一樣時，各自多少（原本的幣別） */ parts?: Record<string, number>; /** 自己的，別人看不到 */ mine?: true; /** 記的時間，排順序用 */ at: number;
}
export interface Paid extends Card { k: 'paid'; from: string; to: string; /** 台幣 */ amt: number; date: string; at: number }
export interface Rate extends Card { k: 'rate'; cur: string; rate: number; date: string; /** 自己填的，不再跟著行情換 */ own?: true }
export interface Cap extends Card { k: 'cap'; amt: number; mine: true }
export type Row = Who | Cost | Paid | Rate | Cap;
export interface Gone extends Card { gone: true }
export const isGone = (x: Row | Gone): x is Gone => 'gone' in x;
export const rateId = (cur: string) => 'rate:' + cur, capId = (who: string) => 'cap:' + who;

// —— 幣別 ——
/** 名稱、符號、小數位數。台灣人出門常去的先列 */
export const CUR: Record<string, [name: string, sign: string, dec: number]> = {
  TWD: ['台幣', 'NT$', 0], JPY: ['日圓', '¥', 0], KRW: ['韓元', '₩', 0], USD: ['美元', 'US$', 2], EUR: ['歐元', '€', 2], HKD: ['港幣', 'HK$', 2], MOP: ['澳門幣', 'MOP$', 2], CNY: ['人民幣', 'CN¥', 2],
  THB: ['泰銖', '฿', 2], VND: ['越南盾', '₫', 0], SGD: ['新加坡幣', 'S$', 2], MYR: ['馬幣', 'RM', 2], PHP: ['菲律賓披索', '₱', 2], IDR: ['印尼盾', 'Rp', 0], KHR: ['柬埔寨瑞爾', '៛', 0], GBP: ['英鎊', '£', 2], CHF: ['瑞士法郎', 'CHF ', 2],
  CZK: ['捷克克朗', 'Kč', 2], HUF: ['匈牙利福林', 'Ft', 0], PLN: ['波蘭茲羅提', 'zł', 2], SEK: ['瑞典克朗', 'SEK ', 2], NOK: ['挪威克朗', 'NOK ', 2], DKK: ['丹麥克朗', 'DKK ', 2], ISK: ['冰島克朗', 'ISK ', 0], TRY: ['土耳其里拉', '₺', 2],
  AUD: ['澳幣', 'A$', 2], NZD: ['紐幣', 'NZ$', 2], CAD: ['加幣', 'C$', 2], INR: ['印度盧比', '₹', 2], AED: ['阿聯迪拉姆', 'AED ', 2], EGP: ['埃及鎊', 'E£', 2], MXN: ['墨西哥披索', 'MX$', 2],
};
const dec = (cur: string) => CUR[cur]?.[2] ?? 2;
const round = (n: number, d: number) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;
export const curName = (cur: string) => CUR[cur]?.[0] ?? cur;
/** ¥12,600、NT$2,646、US$12.50。整數就不寫小數 */
export const cash = (n: number, cur = BASE) => { const d = dec(cur), v = round(Math.abs(n), d); return (n < 0 ? '-' : '') + (CUR[cur]?.[1] ?? cur + ' ') + v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? d : 0, maximumFractionDigits: d }); };
/** 匯率要看得出差別：0.2037、32.5、0.0013 */
export const rateText = (r: number) => (r >= 100 ? r.toFixed(1) : r >= 1 ? r.toFixed(2) : r.toPrecision(3)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

const ZONE: [RegExp, string][] = [[/Taipei/, 'TWD'], [/Tokyo/, 'JPY'], [/Seoul/, 'KRW'], [/Hong_Kong/, 'HKD'], [/Macau/, 'MOP'], [/Shanghai|Urumqi|Chongqing/, 'CNY'], [/Bangkok/, 'THB'], [/Ho_Chi_Minh|Saigon|Hanoi/, 'VND'], [/Singapore/, 'SGD'], [/Kuala_Lumpur|Kuching/, 'MYR'], [/Manila/, 'PHP'], [/Jakarta|Makassar|Jayapura|Pontianak/, 'IDR'], [/Phnom_Penh/, 'KHR'],
  [/London|Belfast/, 'GBP'], [/Zurich/, 'CHF'], [/Prague/, 'CZK'], [/Budapest/, 'HUF'], [/Warsaw/, 'PLN'], [/Stockholm/, 'SEK'], [/Oslo/, 'NOK'], [/Copenhagen/, 'DKK'], [/Reykjavik/, 'ISK'], [/Istanbul/, 'TRY'], [/^Europe\//, 'EUR'],
  [/^Australia\//, 'AUD'], [/Pacific\/Auckland/, 'NZD'], [/Toronto|Vancouver|Montreal|Edmonton|Halifax|Winnipeg|Calgary/, 'CAD'], [/Mexico|Cancun/, 'MXN'], [/^America\/|Honolulu|Guam|Saipan/, 'USD'], [/Kolkata|Calcutta/, 'INR'], [/Dubai/, 'AED'], [/Cairo/, 'EGP']];
/** 那一天的人在哪，用哪一國的錢。看不出來就當台幣 */
export function curOf(t: Trip | null, date = ''): string {
  if (!t?.days.length) return BASE;
  const i = t.days.findIndex(d => d.date === date), points = engine.collectPoints(t), here = i < 0 ? points : points.filter(p => p.day === i + 1);
  // 行程開始之前多半還在台灣付錢
  if (i < 0 && date && t.days[0].date && date < t.days[0].date) return BASE;
  const zone = (i >= 0 && t.days[i].timezone) || engine.inferTimezone(here) || t.timezone || engine.inferTimezone(points);
  return ZONE.find(([re]) => re.test(zone))?.[1] ?? BASE;
}

// —— 收進來的都檢查過 ——
const ID = /^[\w:.-]{1,64}$/, str = (x: unknown, n: number) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const pos = (x: unknown, max = 1e10) => (typeof x === 'number' && isFinite(x) && x > 0 && x <= max ? x : null), code = (x: unknown) => (typeof x === 'string' && /^[A-Z]{3}$/.test(x) ? x : null), day = (x: unknown) => (validISO(x) ? x : null);
/** 別人傳來的、存檔讀回來的都過這一關；缺了要緊的欄位就回 null */
export function clean(x: unknown): Row | null {
  if (!isObj(x) || typeof x.id !== 'string' || !ID.test(x.id)) return null;
  const card = { id: x.id, ...(typeof x.m === 'number' && isFinite(x.m) && { m: x.m }) }, at = typeof x.at === 'number' && isFinite(x.at) ? x.at : 0;
  const amt = pos(x.amt), cur = code(x.cur), date = day(x.date), rate = pos(x.rate, 1e6);
  switch (x.k) {
    case 'who': { const name = str(x.name, 20); return name ? { ...card, k: 'who', name, ...(x.out === true && { out: true as const }) } : null; }
    case 'cost': {
      const to = [...new Set(Array.isArray(x.to) ? x.to.slice(0, 200).filter(i => typeof i === 'string' && ID.test(i)) : [])].slice(0, 40) as string[], by = typeof x.by === 'string' && ID.test(x.by) ? x.by : '';
      const v = amt && cur ? round(amt, dec(cur)) : 0; if (!v || !cur || !date || !by || !to.length) return null;
      const cat = (typeof x.cat === 'string' && Object.hasOwn(CATS, x.cat) ? x.cat : 'other') as Cat, own = x.mine === true;
      const parts = !own && isObj(x.parts) ? Object.fromEntries(to.map(i => [i, typeof x.parts[i] === 'number' && x.parts[i] >= 0 && isFinite(x.parts[i]) ? round(x.parts[i], dec(cur)) : 0])) : null;
      return { ...card, k: 'cost', name: str(x.name, 60) || CATS[cat], amt: v, cur, rate: cur === BASE ? 1 : rate, date, cat, by, to: own ? [by] : to, ...(parts && Object.values(parts).some(n => n > 0) && { parts }), ...(own && { mine: true as const }), at };
    }
    case 'paid': { const v = amt && Math.round(amt); return v && date && typeof x.from === 'string' && ID.test(x.from) && typeof x.to === 'string' && ID.test(x.to) && x.from !== x.to ? { ...card, k: 'paid', from: x.from, to: x.to, amt: v, date, at } : null; }
    case 'rate': return cur && cur !== BASE && rate && date && x.id === rateId(cur) ? { ...card, k: 'rate', cur, rate, date, ...(x.own === true && { own: true as const }) } : null;
    case 'cap': { const v = amt && Math.round(amt); return v && x.id.startsWith('cap:') ? { ...card, k: 'cap', amt: v, mine: true } : null; }
  }
  return null;
}
export const cleanGone = (x: unknown): Gone | null => (isObj(x) && x.gone === true && typeof x.id === 'string' && ID.test(x.id) ? { id: x.id, gone: true, ...(typeof x.m === 'number' && isFinite(x.m) && { m: x.m }) } : null);

// —— 人 ——
export const costs = (rows: Row[]) => rows.filter((r): r is Cost => r.k === 'cost');
/** 一起分帳的人，自己排第一個。還沒記過帳時就只有自己 */
export function people(rows: Row[], me: string): Who[] {
  const all = rows.filter((r): r is Who => r.k === 'who'), mine = all.find(w => w.id === me) ?? { k: 'who' as const, id: me, name: '我' };
  return [mine, ...all.filter(w => w.id !== me)];
}
/** 有沒有哪筆帳提到這個人 */
export const used = (rows: Row[], id: string) => rows.some(r => (r.k === 'cost' && (r.by === id || r.to.includes(id))) || (r.k === 'paid' && (r.from === id || r.to === id)));
/** 帳上的一個人換成另一個：登入後「我」變成帳號，或手動加的名字其實就是後來加入的那個人。回傳有變動的 */
export function rename(rows: Row[], from: string, to: string): (Row | Gone)[] {
  const f = (id: string) => (id === from ? to : id);
  return rows.flatMap((r): (Row | Gone)[] => {
    if (r.k === 'cost' && (r.by === from || r.to.includes(from))) {
      const parts: Record<string, number> = {}; for (const [k, v] of Object.entries(r.parts ?? {})) parts[f(k)] = (parts[f(k)] ?? 0) + v;
      return [{ ...r, by: f(r.by), to: [...new Set(r.to.map(f))], ...(r.parts && { parts }) }];
    }
    if (r.k === 'paid' && (r.from === from || r.to === from)) return f(r.from) === f(r.to) ? [{ id: r.id, gone: true }] : [{ ...r, from: f(r.from), to: f(r.to) }];
    if (r.k === 'cap' && r.id === capId(from)) return [{ id: r.id, gone: true }, { ...r, id: capId(to) }];
    if (r.k === 'who' && r.id === from) return [{ id: from, gone: true }, ...(rows.some(x => x.id === to) ? [] : [{ ...r, id: to }])];
    return [];
  });
}

// —— 算錢 ——
/** 換成台幣。還不知道匯率的是 null */
export const inBase = (c: Cost) => (c.rate === null ? null : Math.round(c.amt * c.rate));
/** 分給幾個人，每個人都是整數，加起來剛好等於總數。零頭先給付錢的人，再給差最多的 */
export function divide(total: number, to: string[], by: string, parts?: Record<string, number>): Map<string, number> {
  const w = to.map(id => (parts ? parts[id] ?? 0 : 1)), sum = w.reduce((a, b) => a + b, 0), raw = w.map(x => (sum ? (total * x) / sum : total / to.length)), out = raw.map(x => Math.floor(x + 1e-9));
  let left = total - out.reduce((a, b) => a + b, 0);
  const turn = to.map((_, i) => i).filter(i => !sum || w[i]).sort((a, b) => Number(to[b] === by) - Number(to[a] === by) || raw[b] - out[b] - (raw[a] - out[a]) || a - b);
  for (let k = 0; left > 0; k++, left--) out[turn[k % turn.length]]++;
  return new Map(to.map((id, i) => [id, out[i]]));
}
/** 這筆錢裡，他自己花了多少（台幣）。別人幫他付的要算，他幫別人付的不算 */
export function shareOf(c: Cost, id: string): number { const t = inBase(c); return t === null ? 0 : divide(t, c.to, c.by, c.parts).get(id) ?? 0; }
/** 每個人多付了多少；負的是還欠多少。加起來一定是零 */
export function balances(rows: Row[]): Map<string, number> {
  const b = new Map<string, number>(), add = (id: string, n: number) => b.set(id, (b.get(id) ?? 0) + n);
  for (const r of rows) {
    if (r.k === 'cost' && !r.mine) { const t = inBase(r); if (t === null) continue; add(r.by, t); divide(t, r.to, r.by, r.parts).forEach((n, id) => add(id, -n)); }
    else if (r.k === 'paid') { add(r.from, r.amt); add(r.to, -r.amt); }
  }
  return b;
}
export interface Move { from: string; to: string; amt: number }
/** 誰要給誰多少，轉帳次數最少。做法是把人拆成越多組「自己結得清」的越好，每組少轉一次 */
export function settle(b: Map<string, number>): Move[] {
  const p = [...b].filter(([, n]) => n !== 0).sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1));
  return (p.length <= 14 ? groups(p) : [p]).flatMap(g => {
    const owe = g.filter(x => x[1] < 0).map(([id, n]) => ({ id, n: -n })), get = g.filter(x => x[1] > 0).map(([id, n]) => ({ id, n })), out: Move[] = [];
    while (owe.length && get.length) {
      owe.sort((x, y) => y.n - x.n); get.sort((x, y) => y.n - x.n);
      const amt = Math.min(owe[0].n, get[0].n); out.push({ from: owe[0].id, to: get[0].id, amt }); owe[0].n -= amt; get[0].n -= amt;
      if (!owe[0].n) owe.shift(); if (!get[0].n) get.shift();
    }
    return out;
  }).sort((x, y) => y.amt - x.amt);
}
function groups(p: [string, number][]): [string, number][][] {
  const full = (1 << p.length) - 1, sum = new Float64Array(full + 1), best = new Int8Array(full + 1), last = new Int8Array(full + 1);
  for (let m = 1; m <= full; m++) {
    const low = 31 - Math.clz32(m & -m); sum[m] = sum[m & (m - 1)] + p[low][1]; let top = -1;
    for (let j = 0; j < p.length; j++) if (m & (1 << j) && best[m ^ (1 << j)] > top) { top = best[m ^ (1 << j)]; last[m] = j; }
    best[m] = top + (sum[m] === 0 ? 1 : 0);
  }
  const out: [string, number][][] = []; let one: [string, number][] = [];
  for (let m = full; m; m ^= 1 << last[m]) { if (sum[m] === 0 && one.length) { out.push(one); one = []; } one.push(p[last[m]]); }
  return one.length ? [...out, one] : out;
}

export interface Filter { from?: string; to?: string; cat?: Cat }
export interface Sum { /** 他自己花的 */ spent: number; /** 大家一起的，全部人加起來 */ all: number; cats: [Cat, number][]; /** 幾筆還沒有匯率 */ blank: number; count: number }
export function sumUp(rows: Row[], id: string, f: Filter = {}): Sum {
  const list = costs(rows).filter(c => (!f.cat || c.cat === f.cat) && (!f.from || c.date >= f.from) && (!f.to || c.date <= f.to)), cats = new Map<Cat, number>(); let spent = 0, all = 0, blank = 0, count = 0;
  for (const c of list) { const t = inBase(c); if (t === null) { blank++; continue; } const n = shareOf(c, id); if (!c.mine) all += t; if (n) { spent += n; count++; cats.set(c.cat, (cats.get(c.cat) ?? 0) + n); } }
  return { spent, all, cats: [...cats].sort((a, b) => b[1] - a[1]), blank, count };
}
export const capOf = (rows: Row[], me: string) => rows.find((r): r is Cap => r.k === 'cap' && r.id === capId(me))?.amt ?? null;
export const rateRow = (rows: Row[], cur: string) => rows.find((r): r is Rate => r.k === 'rate' && r.cur === cur);
/** AI 寫的預算是一段文字。只有講明每人多少的才拿來當建議 */
export function capHint(t: Trip | null): number | null {
  // 「約 NT$18,000–24,000／人」取高的那個，抓鬆一點
  const s = String(t?.budget?.total ?? ''), N = '(?:NT\\$|台幣|新台幣)?\\s*([\\d,]+)(?:\\s*[–~～-]\\s*(?:NT\\$)?\\s*([\\d,]+))?', m = new RegExp(`${N}\\s*元?\\s*[／/]\\s*(?:每?人|位)`).exec(s) ?? new RegExp(`每人\\s*約?\\s*${N}`).exec(s), n = Number((m?.[2] ?? m?.[1] ?? '').replace(/,/g, ''));
  return n >= 100 ? n : null;
}

// —— 照行程先帶好 ——
const GUESS: [RegExp, Cat][] = [
  [/藥妝|伴手禮|紀念品|超商|便利商店|超市|百貨|商店街|outlet|購物|衣服|鞋|公仔|扭蛋|免稅|唐吉|驚安|商場|雜貨/i, 'shop'],
  [/飯店|旅館|民宿|住宿|酒店|旅店|青旅|hotel|hostel|airbnb|溫泉旅|住一晚|房費/i, 'stay'],
  [/機票|車票|船票|車資|高鐵|台鐵|火車|新幹線|地鐵|捷運|電車|巴士|公車|客運|計程車|小黃|uber|taxi|加油|油錢|停車|過路費|租車|機車|渡輪|接駁|悠遊卡|西瓜卡|suica|icoca|pass$/i, 'ride'],
  [/餐|飯|麵|粥|鍋|燒肉|壽司|拉麵|烏龍|丼|咖啡|茶|飲料|酒|啤|冰|甜點|蛋糕|麵包|小吃|夜市|宵夜|食堂|串燒|牛肉湯|碗粿|便當|居酒屋|點心|水果|早點|吃/, 'food'],
  [/門票|入場|樂園|展|館|塔|城|體驗|導覽|表演|演唱會|球賽|溫泉|spa|按摩|纜車|遊船|滑雪|水族/i, 'fun'],
];
export const guess = (name: string): Cat | null => GUESS.find(([re]) => re.test(name))?.[1] ?? null;
export interface Hint { name: string; cat: Cat }
/** 行程上那一天有哪些站、在哪吃，照時間排。at 是幾分開始 */
function planned(t: Trip | null, date: string): (Hint & { from: number | null; to: number | null })[] {
  const d = t?.days.find(x => x.date === date); if (!d) return [];
  const span = (time: unknown) => { const r = engine.parseTimeRanges(time)[0], a = engine.parseStart(time); return r ? { from: r[0], to: r[1] } : { from: a, to: a === null ? null : a + 60 }; };
  return [...d.slots.map(s => ({ name: str(s.name, 30), cat: guess(str(s.name, 30)) ?? 'fun', ...span(s.time) })), ...(d.dining ?? []).map((x: any) => ({ name: str(x.place, 30) || str(x.meal, 30), cat: 'food' as const, ...span(x.time) }))]
    .filter(x => x.name).sort((a, b) => (a.from ?? 1e4) - (b.from ?? 1e4));
}
/** 可以一鍵帶入的名稱：那一天的行程；還沒出發就是預算裡列的那幾項 */
export function hints(t: Trip | null, date: string): Hint[] {
  const list: Hint[] = planned(t, date); const d = t?.days.find(x => x.date === date), stay = str(d?.stay?.name, 30); if (stay) list.push({ name: stay, cat: 'stay' });
  if (!list.length && t?.days[0]?.date && date < t.days[0].date) for (const b of (t.budget?.items ?? []) as any[]) { const name = str(b.label, 30); if (name) list.push({ name, cat: guess(name) ?? 'other' }); }
  return [...new Map(list.map(h => [h.name, { name: h.name, cat: h.cat }])).values()].slice(0, 12);
}
/** 照行程，現在這個時間在哪一站。剛離開一小時內也算（很多人出來才記） */
export function nowAt(t: Trip | null, date = todayISO(), minute = new Date().getHours() * 60 + new Date().getMinutes()): Hint | null {
  const on = planned(t, date).filter(x => x.from !== null && x.from <= minute && minute <= x.to! + 60).at(-1); return on ? { name: on.name, cat: on.cat } : null;
}
/** 第 2 天、出發前、回來後 */
export function whenText(t: Trip | null, date: string): string {
  const a = t?.days[0]?.date, i = t?.days.findIndex(d => d.date === date) ?? -1, md = `${+date.slice(5, 7)}/${+date.slice(8)}`;
  return `${i >= 0 ? `第 ${i + 1} 天` : !a ? '' : date < a ? '出發前' : '回來後'}　${md}`.trim();
}
export const lastDay = (t: Trip | null) => (t?.days[0]?.date ? addDays(t.days[0].date, t.days.length - 1) : '');

// —— 講成一句話 ——
export const nameOf = (rows: Row[], id: string, me: string, self = '你') => (id === me ? self : rows.find((r): r is Who => r.k === 'who' && r.id === id)?.name ?? '別人');
/** 誰付的、怎麼分 */
export function howSplit(rows: Row[], c: Cost, me: string): string {
  if (c.mine) return '自己的'; const by = nameOf(rows, c.by, me), name = (i: string) => nameOf(rows, i, me);
  if (c.to.length === 1) return c.to[0] === c.by ? by + '自己付' : `${by}幫${name(c.to[0])}付`;
  if (c.parts) return `${by}付，${c.to.length} 人各自不同`;
  return `${by}付，${c.to.length > 3 || c.to.length === people(rows, me).filter(w => !w.out).length ? c.to.length + ' 人' : c.to.map(name).join('、')}分`;
}
/** 匯出成 Excel 打得開的表 */
export function toCSV(rows: Row[], me: string): string {
  const q = (x: unknown) => { const s = String(x ?? ''); return /^[=+\-@\t]/.test(s) && !/^-?[\d.]+$/.test(s) ? `"'${s.replace(/"/g, '""')}"` : /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }, who = people(rows, me), name = (id: string) => nameOf(rows, id, me, who[0].name);
  const list = costs(rows).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.at - b.at)), head = ['日期', '項目', '分類', '幣別', '金額', '匯率', '台幣', '誰付的', '怎麼分', ...who.map(w => w.name + '的份')];
  return '\ufeff' + [head, ...list.map(c => [c.date, c.name, CATS[c.cat], c.cur, c.amt, c.rate ?? '', inBase(c) ?? '', name(c.by), c.mine ? '自己的' : c.to.map(name).join('、'), ...who.map(w => shareOf(c, w.id) || '')]),
    ...rows.filter((r): r is Paid => r.k === 'paid').map(r => [r.date, '還錢', '', BASE, r.amt, 1, r.amt, name(r.from), '給 ' + name(r.to)])].map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}

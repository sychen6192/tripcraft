// 每一站幾點開、哪天休，是哪裡查來的、哪天查的。AI 自己寫的不算：要地圖、觀光署、網頁上也這樣寫，或有人確認過，才叫有根據。
// 拿「那一天、那個時間去」跟查到的比。兩邊寫的不一樣就兩邊都講，不悄悄換掉；那天根本沒開才當成衝突，模型看到會換一天。
// 跟著行程一起存、一起同步，可是不算行程：出去之前 brief.ts 的 bare 會拿掉，模型也不能寫（trip.ts 的 guard）。
import { either } from './brief.ts';
import { engine } from './engine.ts';
import { holiday, taiwan } from './feasts.ts';
import { inWords, openOn, type Open, type Span, type Words } from './hours.ts';
import type { Day, Trip } from './trip.ts';

/** 地圖（OpenStreetMap）、觀光署的開放資料、網頁 */
export type From = 'osm' | 'tour' | 'web';
export type Wheel = 'yes' | 'limited' | 'no';
export type Veg = 'yes' | 'only' | 'no';
export interface Proof {
  from?: From; /** 哪天查的。只有這個，就是查過了、沒查到 */ on?: string; /** 後來又去查過，沒有新的：上面那些還是那天查到的 */ again?: string;
  /** 那邊原本怎麼寫；沒有就是查到了這個地方，可是那邊沒寫幾點開。網頁的是它證實了哪一句，行程改了字就不算 */ hours?: string; /** 去哪裡看：地圖上的代號（way/123），或網址 */ ref?: string;
  /** 觀光署的：他們哪天更新這一筆的。some 是只寫了幾點，沒寫哪幾天開 */ upd?: string; some?: true;
  /** 街、公園、海邊，本來就沒有幾點關 */ free?: true;
  /** 輪椅進不進得去、有沒有素的。地圖上有寫、店家清單分得出來才有，拿來看他的條件有沒有照做（met.ts） */ wheel?: Wheel; veg?: Veg;
  /** 整修、閉館：哪天到哪天（to 是空的：沒寫到什麼時候）、哪一頁寫的、怎麼講（server/closed.ts）。跟平常幾點開分開記。null 是後來不寫了 */ shut?: [from: string, to: string, url: string, said: string] | null;
  /** 觀光署的資料寫著沒有開放：他們哪天更新的、怎麼寫。有的早就重新開放了，資料還沒改，所以只提醒，不當成那天沒開。null 是後來不寫了 */ hold?: [on: string, said: string] | null;
  /** 有人確認過：哪天確認的、要去的是哪一天（去兩次就有兩天，用逗號隔開）、那時候寫幾點開、觀光署那時候寫什麼（沒寫就沒有）。換了一天、改了字就要再確認 */ me?: [on: string, day: string, said: string, held?: string];
}
export type Proofs = Record<string, Proof>;
type Obj = Record<string, any>;
/** 觀光署的景點資料（政府資料開放平臺）。公告是從那裡看到的，shut 的哪一頁就寫這個 */
export const TOUR_PAGE = 'https://data.gov.tw/dataset/7777';
/** 只有一部分沒開，或講的是裡面哪一處：「部分路段封閉」「內部整修中」「文化館自 6 月 1 日起閉館」 */
export const part = (said: string) => /部[分份]|局部|[內外]部|[室館]內|戶外|[東西南北]側|路段|登山口|戲水|遊戲|溜滑梯|溫室|(?:(?<!本)館|步道|活動|[區橋路])(?:自|將)/.test(said);

/** 那一句自己講了哪天重新開放的：「預計116年6月1日開放」。沒寫哪一年的，照他們哪天更新算。沒講就是空的 */
export function reopens([on, said]: [on: string, said: string]): string {
  const m = /(?:(\d{2,4}|[今明])\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日(?![^，。,；;\d]{0,9}[暫不停未])[^，。,；;\d]{0,6}(?:開放|開園|開館)/.exec(said); if (!m) return ''; const now = +on.slice(0, 4), y = m[1] === '明' ? now + 1 : !m[1] || m[1] === '今' ? now : +m[1] < 1911 ? +m[1] + 1911 : +m[1], of = (y: number) => `${y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, s = !m[1] && of(y) < on ? of(y + 1) : of(y); return engine.isISODate(s) ? s : '';
}

// —— 存 ——
/** 一份最多記幾個。四十天、一天十幾個地方 */
const MOST = 600, iso = (x: unknown): string | undefined => (engine.isISODate(x) ? x : undefined), text = (x: unknown, max = 400) => (typeof x === 'string' && x.trim() && x.length <= max ? x.trim() : undefined);
/** 收成乾淨的樣子。會跟著行程同步，別人送來的也要過這一關。here 是行程裡還有的地方，拿掉、改名的就不用留 */
export function trimProof(x: unknown, here: ReadonlySet<string>): Proofs | undefined {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return;
  const all = Object.entries(x as Obj).filter(([name, p]) => here.has(name) && p && typeof p === 'object').slice(0, MOST).flatMap(([name, p]: [string, Obj]): [string, Proof][] => {
    const on = iso(p.on), again = on && iso(p.again), from = on && ['osm', 'tour', 'web'].includes(p.from) ? (p.from as From) : undefined, hours = from && text(p.hours), ref = from && text(p.ref, 300), shut = Array.isArray(p.shut) && iso(p.shut[0]) && (p.shut[1] === '' || (iso(p.shut[1]) && p.shut[0] <= p.shut[1])) && /^https?:\/\/\S+$/.test(text(p.shut[2], 300) ?? '') && text(p.shut[3], 60) ? (p.shut.slice(0, 4) as Proof['shut']) : undefined, upd = from === 'tour' && iso(p.upd), hold = Array.isArray(p.hold) && iso(p.hold[0]) && text(p.hold[1], 60) ? (p.hold.slice(0, 2) as [string, string]) : undefined, me = Array.isArray(p.me) && iso(p.me[0]) && typeof p.me[1] === 'string' && typeof p.me[2] === 'string' && p.me[1].length <= 120 && p.me[2].length <= 400 ? (p.me.slice(0, text(p.me[3], 60) ? 4 : 3) as Proof['me']) : undefined;
    const o: Proof = { ...(from && { from }), ...(on && { on }), ...(again && { again }), ...(hours && { hours }), ...(upd && { upd }), ...(from === 'tour' && hours && p.some === true && { some: true as const }), ...(ref && /^(?:(?:node|way|relation)\/\d{1,15}|https?:\/\/\S+)$/.test(ref) && { ref }), ...(from && p.free === true && { free: true as const }), ...(['yes', 'limited', 'no'].includes(p.wheel) && { wheel: p.wheel as Wheel }), ...(['yes', 'only', 'no'].includes(p.veg) && { veg: p.veg as Veg }), ...(shut && { shut }), ...(hold && { hold }), ...(me && { me }) }; return Object.keys(o).length ? [[name, o]] : [];
  });
  return all.length ? Object.fromEntries(all) : undefined;
}
/** 併進去：查到的整組換新的。有人確認過的、輪椅進不進得去、有沒有素的、閉館到什麼時候、官方寫著暫停的另外留著：後來查的那邊沒寫，不是變了。
 *  以前是網頁上查到的，這次在地圖上沒查到幾點開，網頁那份還算數：地圖沒寫，不是網頁寫錯。記下又查過一次，才不會一直要他再查 */
export function mergeProof(old: Proofs | undefined, patch: unknown): Proofs {
  const had = (k: string): Proof => (old && Object.hasOwn(old, k) ? old[k] : {});
  return { ...old, ...Object.fromEntries(Object.entries((patch ?? {}) as Obj).filter(([, p]) => p && typeof p === 'object').map(([k, p]) => { const { me, wheel, veg, shut, hold, ...src } = had(k), { from, on, ref, hours, free, upd, some, ...more } = p as Proof, keep = on && !hours && !free && src.from === 'web', { hold: now, shut: off, ...o }: Proof = { ...((keep || !on) && src), ...(wheel && { wheel }), ...(veg && { veg }), ...(shut && { shut }), ...(hold && { hold }), /** 官方不寫了，之後又寫就要再講一次 */ ...(me && { me: (p as Proof).hold === null ? (me.slice(0, 3) as Proof['me']) : me }), ...(keep ? { ...more, again: on } : p) }; return [k, { ...o, ...(off && { shut: off }), ...(now && { hold: now }) }]; })) };
}
/** 觀光署現在怎麼寫（now 裡只有還寫著的）跟行程上記的差在哪，後來不寫了的是 null。names 是對過的那幾個，沒對過的、網頁上看到的閉館都不動 */
export function news(was: Proofs | undefined, now: Proofs, names: Iterable<string>): Proofs {
  const of = (a: Proofs | undefined, n: string): Proof => (a && Object.hasOwn(a, n) ? a[n] : {}), out = new Map<string, Proof>();
  for (const n of names) { const a = of(was, n), b = of(now, n), hold = b.hold ?? null, shut = b.shut ?? null, p: Proof = { ...(String(hold) !== String(a.hold ?? null) && { hold }), ...((!a.shut || a.shut[2] === TOUR_PAGE) && String(shut) !== String(a.shut ?? null) && { shut }) }; if (Object.keys(p).length) out.set(n, p); }
  return Object.fromEntries(out);
}

// —— 比 ——
/** 只是經過、回去睡覺的地方沒有營業時間，跟 validate.js 的 PASSING 同一組 */
export const PASSING = /站$|車站|機場|航廈|碼頭|轉運|飯店|旅館|民宿|酒店|hotel|租車|取車|還車|退房|入住/i;
/** 沒有門的地方寫「全天開放」，不用查 */
const OUTDOOR = /(?:[街路巷橋山峰湖溪潭灣島岬濱]|公園|廣場|[海河岸][邊灘岸堤]|沙灘|[步綠古]道|越嶺道|瀑布|燈塔|觀景台)$/, ALL_DAY = /全天|全日|24\s*小時|二十四小時/;
/** 寫明只在外面看的，幾點開不用管 */
export const outside = (s: { name?: unknown; review?: unknown }) => /外觀|外拍|路過/.test(String(s.name ?? '')) || /只(?:在|從)外面?(?:看|拍|欣賞)|只(?:看|拍|欣賞)(?:建築)?外觀|(?:看|拍)(?:建築)?外觀就好|(?:^|[，。；,;])不(?:入內|進去)(?:參觀)?(?:$|[，。；,;])/.test(String(s.review ?? ''));
/** 寫了跟沒寫一樣 */
const vague = (s: unknown) => !s || /待確認|待查|不確定|不明|未知/.test(String(s));
const two = (n: number) => String(n).padStart(2, '0'), clock = (m: number) => `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`, over = (a: Span, b: Span) => a[0] < b[1] && a[1] > b[0], sorted = (a: Span[]) => [...a].sort((x, y) => x[0] - y[0]);
const WHERE: Record<From, string> = { osm: '地圖上', tour: '觀光署', web: '網頁上' }, line = (w: Words) => [w.openingHours, w.closedDays].filter(Boolean).join('，');
/** 多半有公休日的地方。官方只寫「09:00~17:00」、沒寫哪天休的，不能當成天天開：海科館就是這樣，週一其實休館 */
const CLOSES = /館|[院廳廠]$|中心|園區|故居|展/;
/** 兩年以上沒更新的，只拿來參考 */
const dusty = (p: Proof) => p.from === 'tour' && !!p.upd && engine.daysBetween(p.upd, p.on!) > 730;
/** 那邊寫的，換成中文。只寫了幾點的不能說成「無休」，not 是拿什麼字代替 */
export const theirs = (p: Proof, name: string, date: string | undefined, not: string): Words => { const w = inWords(p.hours!, date); return p.some ? { openingHours: w.openingHours, ...(CLOSES.test(name) && { closedDays: not }) } : w; };
/** 行程上寫的這一句，那天開不開 */
const mine = (said: string, date: string): Open | null => (ALL_DAY.test(said) ? { off: false, spans: [[0, 1440]], maybe: false } : said ? openOn(said, date) : null);
/** 那天的時間一樣嗎。那邊沒寫幾點的，開不開一樣就算；寫「17:00 起」「到日落」這種算不出來的，要寫得一模一樣才算 */
const flat = (s: string) => s.replace(/\s/g, ''), alike = (said: string, date: string, b: Open, theirs: string) => { if (b.wide) return flat(said) === flat(theirs); const a = mine(said, date); return !!a && a.off === b.off && (b.off || !b.spans.length || String(sorted(a.spans)) === String(sorted(b.spans))); };

/** 一個地方、一天。ok 是查到的跟這裡寫的一樣；differ 是去得了，可是兩邊寫的不一樣；web、me 是網頁、有人確認過；hold 是觀光署的資料寫著沒有開放；none 是沒有根據 */
export interface Row { /** 跟 validate.js 一樣的寫法 */ at: string; name: string; /** 第幾天，從 1 算 */ n: number; /** 這一天的第幾站，從 0 算；吃的是 -1 */ slot: number; date: string; said: string; state: 'ok' | 'differ' | 'web' | 'me' | 'hold' | 'none'; /** 那邊寫的，換成中文 */ theirs: string; /** 那邊的只能參考：很久沒更新、沒寫哪天休 */ weak?: true; p?: Proof; /** 那天沒開、時間完全對不上 */ bad: string; /** 早到、待太晚、說不準 */ soft: string; /** 那天還在整修、閉館：寫在哪一頁 */ page?: string; /** 本來就沒有幾點開的，只是寫著沒開才列出來：不用去查幾點開 */ timeless?: true }
/** 那天還在整修、閉館。沒寫到什麼時候的只信半年，說不定早就開了 */
export const shutOn = (p: Proof | undefined, date = '') => (p?.shut && date >= p.shut[0] && (p.shut[1] ? date <= p.shut[1] : engine.daysBetween(p.shut[0], date) < 184) ? p.shut : undefined);

const ymd = (d: string) => `${+d.slice(0, 4)}/${+d.slice(5, 7)}/${+d.slice(8)}`, onDay = (date: string, fest = '') => `排在 ${date}（週${'日一二三四五六'[engine.weekdayIndex(date)!]}${fest && `，${fest}`}）`;
/** 照查到的，那天那個時間去行不行。分寸跟 validate.js 的 checkOpen 一樣：完全對不上才算衝突，早到半小時以上、待到打烊後只是提醒。fest 是那天的國定假日，lng 是在哪裡：日落幾點只有東亞、東南亞說得準 */
function weigh(h: Open, at: string, date: string, time: unknown, meal: string, said: string, fest: string, lng?: number): Pick<Row, 'bad' | 'soft'> {
  const bad = (s: string) => ({ bad: `${at} ${s}`, soft: '' }), soft = (s: string) => ({ bad: '', soft: `${at} ${s}` }), none = { bad: '', soft: '' };
  if (h.off) { const s = `${onDay(date, fest)}，但${said}`; return h.maybe ? soft(`${s}；先確認那天有沒有開`) : bad(`${s}，那天沒開。換一天，或換一個點`); }
  const open = sorted(h.wide ?? h.spans), go = engine.parseRange(time) as Span | null, win = go || !meal ? null : (engine.mealWindow(meal) as Span | null); if (!open.length) return none;
  if (!go) return win && !open.some(o => over(win, o)) ? soft(`寫${meal}，但${said}，那時候沒開`) : none;
  const v: Span = open.some(o => over(go, o)) ? go : [go[0] + 1440, go[1] + 1440], hit = open.filter(o => over(v, o)); if (!hit.length) return bad(`排 ${time}，但${said}，那時候沒開。改時間，或換一個點`);
  if (h.dark && go[0] >= 1200 && lng && lng > 95 && lng < 150) return soft(`排 ${time}，但${said}，那時候天多半黑了`);
  const end = hit.at(-1)![1]; return v[0] < hit[0][0] - 30 ? soft(`${clock(v[0])} 就到，但${said}，${clock(hit[0][0])} 才開`) : v[1] > end + 5 && engine.parseTimeRanges(time).length ? soft(`排到 ${clock(v[1])}，但${said}，${clock(end)} 就打烊`) : none;
}
/** 整趟有營業時間的每一站、每一餐，各有什麼根據 */
export function rows(t: Trip | null): Row[] {
  const out: Row[] = [], all = t?.proof ?? {};
  const add = (at: string, name: unknown, n: number, slot: number, date = '', time: unknown, said: string, meal = '', here?: { lat?: number; lng?: number }) => {
    if (typeof name !== 'string' || !name) return; const p = Object.hasOwn(all, name) ? all[name] : undefined, back = p?.hold ? reopens(p.hold) : '', hold = back && date >= back ? undefined : p?.hold, row: Row = { at: `${at}「${name}」`, name, n, slot, date, said, state: 'none', theirs: '', ...(p && { p }), bad: '', soft: '' };
    const plain = vague(said) || ALL_DAY.test(said), shut = shutOn(p, date); if (slot < 0 ? !said : plain && !p?.hours && (p?.free || PASSING.test(name) || OUTDOOR.test(name))) { if (!shut && !hold) return; row.timeless = true; }
    if (p?.me && p.me[1].split(',').includes(date) && p.me[2] === said) row.state = 'me'; else if (shut) { row.page = shut[2]; row.theirs = shut[3]; row.bad = `${row.at} ${onDay(date)}，但${row.page === TOUR_PAGE ? '觀光署的資料' : '網頁上'}寫「${row.theirs}」。${t!.days.every(d => shutOn(p, d.date)) ? '換一個點' : '換一天，或換一個點'}`; } else if (p?.from === 'web') { if (p.hours === said) row.state = 'web'; }
    else if (p?.from && p.hours && (row.theirs = line(theirs(p, name, date, '沒寫公休日')))) {
      const fest = date && here && taiwan(here.lat!, here.lng!) ? holiday(date) : '', h = date ? openOn(p.hours, date, !!fest) : null, old = dusty(p), /** 沒寫哪天休的，行程上寫「週一休」不算不一樣：拿有開的那天來比 */ open = p.some && mine(said, date)?.off ? [1, 2, 3, 4, 5, 6].map(k => engine.addDays(date, k)).find(d => mine(said, d)?.off === false) ?? date : date;
      if (old || (p.some && CLOSES.test(name) && !/[休閉]/.test(said.replace(/無休|不休|公休日?待確認/g, '')))) row.weak = true; row.state = h && alike(said, open, h, row.theirs) ? (row.weak ? 'none' : 'ok') : 'differ';
      if (h) { const w = weigh(h, row.at, date, time, meal, `${WHERE[p.from]}寫「${row.theirs}」`, fest, here?.lng); Object.assign(row, old && w.bad ? { soft: w.bad.replace(/。[換改][^。]*$/, '；資料有點舊，先確認') } : w); }
    }
    if (hold && !shut && (row.state !== 'me' || hold[1] !== p!.me![3])) { const s = `觀光署的資料寫「${hold[1]}」`; if (row.bad) row.bad += `；${s}`; else Object.assign(row, { state: 'hold', soft: `${row.at} ${s}（${ymd(hold[0])} 更新），去之前先確認` }); }
    out.push(row);
  };
  t?.days.forEach((d, i) => {
    /** 吃的沒有位置，用那天其他站的 */ const at = (s?: Obj) => (typeof s?.lat === 'number' && typeof s.lng === 'number' ? { lat: s.lat, lng: s.lng } : undefined), near = d.slots?.map(at).find(Boolean);
    d.slots?.forEach((s, k) => void (outside(s) || add(`days[${i}].slots[${k}]`, s.name, i + 1, k, d.date, s.time, [s.openingHours, s.closedDays].filter(Boolean).join('，'), '', at(s) ?? near)));
    (d.dining as Obj[] | undefined)?.forEach((m, k) => add(`days[${i}].dining[${k}]`, m.place, i + 1, -1, d.date, m.time, m.hours ?? '', m.meal ?? '', near));
  });
  return out;
}
/** 行程上寫的說那天沒開，查到的說有開 */
export const OTHER = '這裡寫的營業時間跟查到的不一樣';
/** 點名要去的沒開，拿掉就好不行，要跟他說。只給模型看，畫面上 plain 會拿掉 */
export const TELL = '；他點名要去的，在對話裡跟他說那時候沒開';
/** 官方寫著暫停開放的，也只給模型看：點名要去的留著；這一輪 AI 自己挑的換掉。本來就排在那一天的（OLD）只讓它知道，不能順手動它 */
export const WARN = '；他點名要去的，留著', SWAP = '；你這次才排進去的，換一個點', OLD = '；本來就排在這裡，他沒說要改就不要動';
/** 這一站是誰排的：ai 是這一輪 AI 自己挑的，old 是這一輪開始以前就在那一天。都不是就空著：他講過的、從別天挪過來的 */
export type Whose = 'ai' | 'old' | '';
/** 條件裡點名要去的 */
export const wanted = (t: Trip | null, name: string) => (t?.brief?.must ?? []).flatMap(either).some(k => name.includes(k) || k.includes(name));
/** 寫著沒有開放的，只講其中一塊 */
export const partly = (r: Row) => r.state === 'hold' && part(r.p!.hold![1]);
/** 引擎講的是營業時間的那幾句，講的是哪一站 */
const TOLD = /^(days\[\d+\]\.\w+\[\d+\]).*(?:但資料寫|但營業時間是|才開|就打烊)/, toldOf = (list: string[]) => new Set(list.map(e => TOLD.exec(e)?.[1]));
/** 檢核再加上查到的：那天沒開是 errors，早到、待太晚是 warnings。引擎照行程上寫的已經講過的站，不要再講一次；兩邊說法相反的，給模型看另一邊怎麼寫。whose 是要給模型看的時候才有：本來就排在那裡的不算它的錯 */
export function weighed(t: Trip, own: { errors: string[]; warnings: string[] }, whose?: (r: Row) => Whose): { errors: string[]; warnings: string[] } {
  const bad = toldOf(own.errors), soft = toldOf(own.warnings), errors: string[] = [], warnings: string[] = [];
  for (const r of rows(t)) {
    const id = r.at.slice(0, r.at.indexOf('「')), told = bad.has(id) && !r.page, by = r.bad || r.state === 'hold' ? whose?.(r) : '';
    if (r.bad) { if (!told) (by === 'old' ? warnings : errors).push(r.bad + (by === 'old' ? OLD : r.page && wanted(t, r.name) ? TELL : '')); } else if (r.state === 'hold') warnings.push(r.soft + (wanted(t, r.name) ? WARN : by === 'old' ? OLD : by === 'ai' && !partly(r) ? SWAP : '')); else if (r.state === 'differ' && told && !r.weak) warnings.push(`${r.at} ${OTHER}：${WHERE[r.p!.from!]}寫「${r.theirs}」，照這個那時候有開`);
    else if (r.soft && !soft.has(id)) warnings.push(r.soft);
  }
  return { errors: [...own.errors, ...errors], warnings: [...own.warnings, ...warnings] };
}

// —— 補 ——
/** 沒寫的、寫「待確認」的，照查到的補上。已經寫了的不動：不一樣就兩邊都講，見 credit */
export function filled(d: Day, all: Proofs | undefined): Day | null {
  let hit = false; const get = (name: unknown) => { const p = typeof name === 'string' && all && Object.hasOwn(all, name) ? all[name] : undefined; return p?.from && p.from !== 'web' && p.hours && !dusty(p) ? { w: theirs(p, name as string, d.date, '公休日待確認'), h: d.date ? openOn(p.hours, d.date) : null } : null; };
  const slots = d.slots.map(s => {
    const x = get(s.name); if (!x) return s; const time = vague(s.openingHours) && !!x.w.openingHours, shut = vague(s.closedDays) && !!x.w.closedDays && x.w.closedDays !== s.closedDays && (time || !s.openingHours || (!!x.h && alike(String(s.openingHours), d.date!, x.h, x.w.openingHours ?? ''))); if (!time && !shut) return s;
    hit = true; return { ...s, ...(time && { openingHours: x.w.openingHours }), ...(shut && { closedDays: x.w.closedDays }) };
  }), dining = (d.dining as Obj[] | undefined)?.map(m => { const x = vague(m.hours) ? get(m.place) : null, hours = x && line(x.w); if (!hours || hours === m.hours) return m; hit = true; return { ...m, hours }; });
  return hit ? { ...d, slots, ...(dining && { dining }) } : null;
}
/** 整個照查到的改。那邊沒寫哪天休的，這裡原本寫的留著 */
export function adopt(d: Day, r: Row): Day {
  const w = theirs(r.p!, r.name, r.date, '公休日待確認'), swap = (s: Obj) => { const { openingHours, closedDays, ...rest } = s; return { ...rest, ...w, ...(r.p!.some && !vague(closedDays) && { closedDays }) }; };
  return r.slot < 0 ? { ...d, dining: (d.dining as Obj[]).map(m => (m.place === r.name ? { ...m, hours: line(w) } : m)) } : { ...d, slots: d.slots.map(s => (s.name === r.name ? swap(s) : s)) };
}

// —— 講 ——
const short = (d = '') => `${+d.slice(5, 7)}/${+d.slice(8)}`, PAGE = 'https://www.openstreetmap.org/';
/** 畫面上那一小行。ok 是有根據 */
export function credit(r: Row): { ok: boolean; say: string; href?: string } {
  const { p } = r, upd = p?.upd ? `（${ymd(p.upd)} 更新）` : ''; if (r.page) return { ok: false, say: `${r.page === TOUR_PAGE ? '觀光署的資料' : '網頁上'}寫「${r.theirs}」`, ...(r.page !== TOUR_PAGE && { href: r.page }) }; if (r.state === 'hold') return { ok: false, say: `觀光署的資料寫「${p!.hold![1]}」（${ymd(p!.hold![0])} 更新）` }; const href = p?.ref && p.from ? (/^http/.test(p.ref) ? p.ref : PAGE + p.ref) : undefined, by = href ? { href } : {};
  if (r.state === 'me') return { ok: true, say: `${short(p!.me![0])} 確認過` }; if (r.state === 'ok') return { ok: true, say: p!.from === 'tour' ? `跟觀光署的資料對過${upd}` : `${short(p!.on)} 跟地圖對過`, ...by };
  if (r.state === 'web') return { ok: true, say: `${short(p!.on)} 網頁上查到`, ...by }; if (r.theirs) return { ok: false, say: `${WHERE[p!.from!]}寫 ${r.theirs}${upd || `（${short(p!.on)} 查的）`}`, ...by }; return { ok: false, say: '還沒確認' };
}
export interface Todo { /** 觀光署的資料寫著沒有開放 */ hold: Row[]; /** 沒有根據的 */ none: Row[]; /** 兩邊寫的不一樣，可是那天去得了 */ differ: Row[]; /** 照查到的，那天沒開 */ shut: Row[]; ok: Row[] }
/** 還沒過的那幾天裡，哪些有根據、哪些要他自己看一下。同一天寫了兩次的（一站、一餐）算一個；查不到的地方另外講過了，不再列 */
export function todo(t: Trip | null, today: string): Todo {
  const seen = new Set<string>(), all = rows(t).filter(r => (!r.date || r.date >= today) && !seen.has(r.name + r.date) && !!seen.add(r.name + r.date)), of = (...k: Row['state'][]) => all.filter(r => !r.bad && k.includes(r.state)), lost = new Set(t?.doubt); return { hold: of('hold'), none: of('none').filter(r => !lost.has(r.name)), differ: of('differ'), shut: all.filter(r => r.bad), ok: of('ok', 'web', 'me') };
}
/** 記下「他確認過了」。觀光署那時候怎麼寫也記著，他們換一種寫法才再講：有的機關每天把整批重新存一次，更新的日子天天變 */
export const sure = (r: Row, today: string): Proofs => { const had = r.p?.me, held = r.p?.hold?.[1], days = had?.[2] === r.said && had[3] === held ? had[1].split(',').filter(d => d !== r.date) : []; return { [r.name]: { me: [today, [...days.slice(-9), r.date].join(','), r.said, ...(held ? [held] : [])] as unknown as Proof['me'] } }; };
/** 還可以再去查的：從來沒查過的，或上次查是一個月以前 */
export const stale = (r: Row, today: string) => r.state !== 'me' && old(r.p, today);
/** 沒查過，或上次查是一個月以前 */
export const old = (p: Proof | undefined, today: string) => !p?.on || engine.daysBetween(p.again && p.again > p.on ? p.again : p.on, today) > 30;
export interface Ask { name: string; lat?: number; lng?: number; /** 吃的：位置是那天其他站的，只知道在哪一帶 */ meal?: true }
/** 一次最多查幾處。地圖的公用站一秒只能查一次，一次送太多，還沒查完連線就斷了 */
export const ASK = 8;
/** 主機收到的名單，不對就是 null */
export function readAsks(x: unknown): Ask[] | null {
  const num = (v: unknown, max: number): v is number => typeof v === 'number' && Math.abs(v) <= max; if (!Array.isArray(x) || !x.length || x.length > ASK || !x.every(a => a && typeof a.name === 'string' && a.name.trim() && a.name.length <= 80)) return null;
  return x.map(a => ({ name: a.name, ...(num(a.lat, 90) && num(a.lng, 180) && { lat: a.lat, lng: a.lng }), ...(a.meal === true && { meal: true as const }) }));
}
/** 要去查的那幾處，和它在哪 */
export function asks(t: Trip, today: string): Ask[] {
  const all = new Map<string, Ask>(), num = (x: unknown) => typeof x === 'number';
  for (const r of Object.values(todo(t, today)).flat() as Row[]) if (!r.timeless && stale(r, today) && !all.has(r.name)) { const { slots } = t.days[r.n - 1], here = slots.filter(s => num(s.lat) && num(s.lng)), at = r.slot < 0 ? here[here.length >> 1] : here.find(s => s.name === r.name) ?? here[0]; all.set(r.name, { name: r.name, ...(at && { lat: at.lat as number, lng: at.lng as number }), ...((r.slot < 0 || at?.name !== r.name) && { meal: true as const }) }); }
  return [...all.values()];
}

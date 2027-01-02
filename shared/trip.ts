// 行程狀態的唯一入口。伺服器的 tool、artifact 的文字協定、畫面上的手動修改，全都變成 Op 走同一個 applyOp，
// 所以「AI 看到的行程」和「使用者看到的行程」永遠是同一份。
import { bare, trimBrief, type Brief } from './brief.ts';
import type { Plain } from './chat.ts';
import { byTime } from './edit.ts';
import { engine, type Spec } from './engine.ts';
import { fit } from './fit.ts';
import { inWords } from './hours.ts';
import { asWas, find, flat, isDay, merge, seen, type Was } from './merge.ts';
import { afresh, his, met, unmet } from './met.ts';
import { mergeProof, OLD, SWAP, TELL, trimProof, WARN, weighed, type Proofs, type Row, type Whose } from './proof.ts';
import { sha1 } from './sha1.ts';
import { leadOf } from './spots.ts';
import { behind, follow, lagging, listed, settle, stale, told, trimDrift, type Drift } from './when.ts';
import { COUNT, count, empty, neat, retitle, tw } from './words.ts';

type Obj = Record<string, any>;
export type Slot = Obj & { name?: string; time?: string; lat?: number; lng?: number };
export type Day = Obj & { date?: string; slots: Slot[] };
export type Trip = Obj & { title?: string; startDate?: string; theme?: string; days: Day[]; /** 排之前問來的條件，見 brief.ts */ brief?: Brief; /** AI 寫了、但查不到的地方。伺服器對過才會有，使用者說有就拿掉 */ doubt?: string[]; /** 每個地方的營業時間是哪裡查來的，見 proof.ts */ proof?: Proofs; /** 出發日改過、拿掉過一天，日子換了、沒換的句子原本怎麼寫，見 when.ts */ drift?: Drift; /** 說好總共排幾天。拿掉一天、插進一天都跟著動，不會比排好的少。還差幾天一律從這裡算（due），復原、換一台、旅伴動過才會一致 */ goal?: number };

export type Op =
  | { set: string; value: unknown; n?: number; /** 改一天才有：改之前的樣子，見 merge.ts */ was?: Was; /** 改出發日、改天數才有：AI 這一輪已經照新的日子寫好的那幾塊、那幾句，不要再挪一次，見 when.ts */ keep?: string[] }
  | { insert: 'day'; n: number; value: unknown; keep?: string[] }
  | { remove: 'day'; n: number; was?: Was; keep?: string[] }
  | { reset: true; /** 整份換掉，復原和匯入用。模型寫的 value 會被 guard 拿掉 */ value?: unknown; /** AI 換去別的地方才有：還算數的條件，見 met.ts 的 afresh */ brief?: Brief; /** 復原才有：按下去那一刻的行程（sum）。別人又改過就不算數，不然會把他改的一起退掉 */ on?: string; /** 主機從備份還原過，這台看過更新的第幾版 */ seen?: number; /** 裡面已經有哪幾個修改 */ has?: string[]; /** 還沒送的也算在裡面了，是哪幾個。它們會跟在後面送來 */ with?: string[] }
  | { chips: string[] }
  | { /** 不是改行程：使用者在講帳，把原話轉給 money-talk.ts */ ledger: string };
/** 要送上雲端的修改。k 是它的代號：回應掉在路上再送一次、兩個分頁都送，主機照代號認，同一個只套一次 */
export type Edit = Op & { k: string; /** 已經算在這個代號送的整份裡了，見 mend.ts */ in?: string };

export const SECTIONS = ['preTrip', 'transport', 'hotelAreas', 'budget', 'reminders', 'tips', 'disclaimer'] as const;
/** 可以單獨改的欄位，和它給使用者看的名字；空字串是改了也不用講 */
const LABEL: Record<string, string> = { title: '標題', destination: '目的地', startDate: '出發日', timezone: '時區', theme: '配色', researchedAt: '', preTrip: '行前須知', transport: '交通票券', hotelAreas: '住宿', budget: '預算', reminders: '待辦', tips: '提醒', disclaimer: '' };
const DISCLAIMER = '本頁資訊（交通、住宿、餐廳、票價、營業時間、天氣、評分）由 AI 依公開資料整理，可能有誤或已經變動，出發前請以官方公告為準。';

/** 該真的存在的地方：推薦的住宿；每一站、吃的，再加上住宿 */
export const hotelsOf = (t: Trip | null) => (t?.hotelAreas ?? []).flatMap((a: Obj) => (a.options ?? []).map((o: Obj) => o.name)).filter(Boolean) as string[];
export const placesOf = (t: Trip | null) => new Set([...(t?.days ?? []).flatMap(d => [...d.slots.map(s => s.name), ...(d.dining ?? []).map((m: Obj) => m.place as string)]), ...hotelsOf(t)].filter((x): x is string => !!x));
export const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : typeof x === 'string' && x.trim() && isFinite(+x) ? +x : undefined);
export const { addDays } = engine as { addDays(iso: string, n: number): string }, validISO = (x: unknown): x is string => typeof x === 'string' && !!engine.isISODate(x);
const two = (n: number) => String(n).padStart(2, '0');
export const todayISO = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** 模型不准寫、也不給它看的欄位：沒查證過的照片、官網、訂票連結多半是編的 */
export const UNSEEN: ReadonlySet<string> = new Set(['photo', 'photoCredit', 'officialUrl', 'actionLink', 'dataSources']);
function walk(x: unknown, f: (o: Obj) => void) { if (Array.isArray(x)) x.forEach(y => walk(y, f)); else if (isObj(x)) { f(x); Object.values(x).forEach(y => walk(y, f)); } }
/** 拿掉模型自己寫的；匯入的行程裡同名項目原本就有的留著，不然改一天就會掉照片 */
function carry(v: unknown, old: Trip) {
  const had = new Map<string, Obj>(), id = (o: Obj) => o.name ?? o.label;
  walk(old, o => { if (id(o) && [...UNSEEN].some(k => o[k])) had.set(id(o), o); });
  walk(v, o => { const h = had.get(id(o)); for (const k of UNSEEN) { delete o[k]; if (h?.[k]) o[k] = h[k]; } });
}

/** 一份最多排幾天 */
export const MOST = 40;
/** 上午、下午、晚上各算到幾點（分鐘），跟 validate.js 同一組 */
const SPAN: Record<string, [number, number]> = { morning: [0, 780], noon: [630, 1110], evening: [960, 1800] };
/** 一天的欄位表 */
export const DAY = (engine.TRIP.days as [{ [key: string]: Spec }])[0];

/** 外面拿來的檔案：整理過才能用。不是行程、一天都沒有的回 null */
export const asTrip = (x: unknown): Trip | null => { const t = isObj(x) && Array.isArray(x.days) ? tidy(x as Trip) : null; return t?.days.length ? t : null; };
/** 幾點開始。每改一次整份行程都會問一遍，問過的記著 */
const starts = new Map<unknown, number | null>(), startOf = (time: unknown) => { let at = starts.get(time); if (at === undefined) { if (starts.size > 5000) starts.clear(); starts.set(time, (at = engine.parseStart(time) as number | null)); } return at; };
/** 以前從地圖加進來的站，營業時間存的是給程式看的縮寫（Tu-Su 09:00-17:00; Mo off），換成中文 */
const CODE = /\b(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)\b|^24\/7$/;
function readable(s: Obj, time: string, shut?: string) {
  const w = CODE.test(s[time]) ? inWords(s[time]) : {}; if (!w.openingHours && !w.closedDays) return;
  if (!shut) s[time] = [w.openingHours, w.closedDays].filter(Boolean).join('，'); else { if (w.openingHours) s[time] = w.openingHours; else delete s[time]; if (w.closedDays && (!s[shut] || /待確認/.test(s[shut]))) s[shut] = w.closedDays; }
}
/** 整理成引擎吃得下的樣子，補上推得出來的欄位 */
export function tidy(raw: Trip): Trip {
  const t: Trip = { days: [], ...(fit(bare(raw), engine.TRIP) as Obj | undefined) }, brief = trimBrief(raw.brief); if (brief) t.brief = brief;
  if (!engine.THEMES.includes(t.theme!)) delete t.theme;
  if (!t.disclaimer || t.disclaimer.length < 20) t.disclaimer = DISCLAIMER;
  if (t.reminders) t.reminders = t.reminders.filter((r: Obj) => r.item && r.leadDays >= 0 && r.leadDays <= 730).map((r: Obj) => ({ ...r, leadDays: Math.round(r.leadDays) }));
  t.startDate ??= t.days[0]?.date; if (!t.startDate) delete t.startDate;
  t.days.forEach((d, i) => {
    if (t.startDate) d.date = addDays(t.startDate, i);
    d.slots ??= []; for (const s of d.slots) readable(s, 'openingHours', 'closedDays'); for (const m of d.dining ?? []) readable(m, 'hours');
    // 上午下午寫錯、漏寫，看時間就知道，不用再問模型
    for (const s of d.slots) { const at = startOf(s.time), span = SPAN[s.period]; if (at !== null && !(span && at >= span[0] && at < span[1])) s.period = at < 720 ? 'morning' : at < 1050 ? 'noon' : 'evening'; }
  });
  // 換掉、改名的就不用再提醒
  const here = placesOf(t), doubt = Array.isArray(raw.doubt) ? [...new Set(raw.doubt)].filter(x => typeof x === 'string' && here.has(x)) : [];
  // 他點名要去、沒開所以拿掉的，留著才講得出為什麼沒排
  if (doubt.length) t.doubt = doubt; const proof = trimProof(raw.proof, new Set([...here, ...(t.brief?.must ?? [])])); if (proof) t.proof = proof; if (Number.isInteger(raw.goal) && raw.goal! > 0) t.goal = Math.max(t.days.length, Math.min(raw.goal!, MOST));
  const drift = trimDrift(raw.drift, t); if (drift) t.drift = drift; return t;
}

/** 同一天的行程點依開始時間排好。有換過順序才回 true */
function inOrder(d: Day): boolean { if (!Array.isArray(d.slots)) return false; const old = d.slots; d.slots = byTime(old, s => s); return d.slots.some((s, i) => s !== old[i]); }

/** 整份重排的時候，「改了什麼」的第一項 */
export const ANEW = '全新行程';
/** 排到一半停了，還差幾天。一天都還沒有的不算，那是從頭排 */
export const due = (t: Trip | null) => (t?.goal && t.days.length ? t.goal - t.days.length : 0);
/** 總共要排幾天：說好的；以前的行程沒記，就看條件、看標題寫的「10 天」。都看不出來是 0 */
const planned = (t: Trip) => t.goal ?? Math.min(MOST, [t.brief?.days, count(new RegExp(`(?<!第\\s*)${COUNT}\\s*天`).exec(t.title ?? '')?.[1] ?? '')].find(n => n! >= t.days.length) ?? 0);
/** 排到一半停了，接著排的那句話。畫面上的按鈕送的就是這句，講了還有幾天，AI 才不用猜 */
export const restOf = (n: number) => (n > 0 ? `把剩下的 ${n} 天寫完` : '把剩下的寫完');
/** 輸入框上面那幾句。還差幾天是照現在的行程算的，不是停下來那一刻記的：復原、問了別的、旅伴動過，都還是對的 */
export const offers = (t: Trip | null, said: string[]) => { const n = due(t); return t?.goal ? [...(n ? [restOf(n)] : []), ...said.filter(c => !/^把剩下的 \d/.test(c) && !(n && c === restOf(0)))].slice(0, 4) : said; };
const LEAD = '(?:好[啊的]?|嗯|ok|那就?|請你?|麻煩你?|幫我|幫忙|可以|再|先|繼續|接著)*', LEFT = `(剩下|剩餘|其餘|後面)的?(?:${COUNT}天)?(?:的?(?:行程|部分))?`, TAIL = '(?:它|吧|啦|喔|嗎|一下|就好|好嗎|好不好|謝謝你?|拜託)*$';
const REST = [`把?${LEFT}(?:也|都|全部|一起|一次|再|繼續|接著|幫我|請你?|麻煩你?)*(?:[寫排做弄補][完好滿齊]|補上|[寫排]出來|排一排)`, `[寫排做弄補][完好滿齊]?${LEFT}`].map(x => new RegExp(`^${LEAD}${x}${TAIL}`, 'i')), ON = new RegExp(`^${LEAD}(?:(?:繼續|接著|接下去|往下)[寫排做]?完?(?:下去)?|[寫排]完)${TAIL}`, 'i');
/** 是不是在說接著排；是的話總共要排幾天，看不出來是 0。要有一句整句都在講這件事才算：「把剩下的 2 天排完美一點」是要改。「繼續」「後面的」平常也會講，真的還沒排完才算 */
export function resume(s: string, t: Trip | null): number | null {
  const have = t?.days.length ?? 0; if (!have || s.length > 200) return null; let m: RegExpExecArray | null = null;
  for (const c of s.normalize('NFKC').split(/[,.!?;~、。\n]/)) { const x = c.replace(/\s/g, ''); m ??= REST[0].exec(x) ?? REST[1].exec(x) ?? (due(t) ? ON.exec(x) : null); } if (!m) return null;
  const all = !t!.goal && m[2] ? Math.min(MOST, have + count(m[2])) : planned(t!); return (m[1] === '後面' ? all <= have : all === have && !missing(t!).length) ? null : all;
}
/** 第一次排的行程還缺哪幾塊。每晚都有地方住，就不用再推薦住宿 */
const missing = (t: Trip): string[] => SECTIONS.filter(k => k !== 'disclaimer' && !t[k] && !(k === 'hotelAreas' && t.days.slice(0, -1).every(d => d.stay)));
/** 沒排完的行程，最後面那一列要講的：還差幾天；每天都有了，就是還沒寫的那幾塊。以前的行程不知道總共幾天，只能說還沒排完 */
export const wants = (t: Trip) => { const n = due(t), a = missing(t); return n ? `還有 ${n} 天沒排` : t.goal && a.length ? `${a.map(k => LABEL[k]).join('、')}還沒寫` : '還沒排完'; };
/** 整趟一起排的那一輪排到哪了，chat.ts 的 told 換成人話。total 是總共幾天，不知道就是 0；cut 是中途停的，每天都有了，後面的可能還沒寫 */
export const reach = (t: Trip, total: number, cut = false) => { const have = t.days.length; return total > have || !have || (cut && (!total || missing(t).length)) ? `排到第 ${have} 天` + (total ? `（總共 ${Math.max(total, have)} 天）` : '') : `完整行程（${have} 天、${t.days.reduce((a, d) => a + d.slots.length, 0)} 站）`; };
/** log 是照順序記下來的每一個修改，had 是原本有幾天。拿掉一天、插進一天，後面的號碼都會動，所以從頭走一遍。days 是現在的每一天原本是第幾天，新加的是 0 */
function trace(log: Iterable<string>, had: number) {
  const days = Array.from({ length: had }, (_, i) => i + 1), gone: number[] = [], hit = new Set<number>(), rest = new Set<string>();
  for (const l of [...log].flatMap(x => x.split('、'))) {
    const m = /^(新增|拿掉)?第 (\d+) 天$/.exec(l), i = m ? +m[2] - 1 : 0; if (l === ANEW) { days.length = gone.length = 0; hit.clear(); } if (!m) rest.add(l); else if (m[1] === '拿掉') gone.push(...days.splice(i, 1).filter(Boolean)); else if (m[1] || i >= days.length) days.splice(i, 0, 0); else if (days[i]) hit.add(days[i]);
  }
  return { days, gone, hit, rest };
}
/** 寫過的那幾天，現在是第幾天 */
export const wrote = (log: Iterable<string>, had: number): number[] => { const { days, hit } = trace(log, had); return days.flatMap((x, i) => (!x || hit.has(x) ? [i + 1] : [])); };
/** 改行程的那一輪動了什麼。拿掉的寫原本的號碼（連拿三次第 2 天，拿掉的是第 2 到 4 天），加的、改的寫現在的號碼 */
export function notes(log: Iterable<string>, had: number): string {
  const { days, gone, hit, rest } = trace(log, had), now = (f: (x: number) => boolean, w = '') => days.flatMap((x, i) => (f(x) ? [`${w}第 ${i + 1} 天`] : [])); return [...now(x => !x, '新增'), ...gone.sort((a, b) => a - b).map(x => `拿掉第 ${x} 天`), ...now(x => hit.has(x)), ...rest].join('、');
}
export interface Applied { trip: Trip; label: string | null; expect?: number; sorted?: boolean }

/** 不改動傳入的 trip；認不得、或資料救不回來的 op 回 null。label 是給使用者看的「改了什麼」。 */
export function applyOp(trip: Trip | null, op: Op): Applied | null {
  if ('reset' in op) {
    const v = op.value; if (isObj(v) && Array.isArray(v.days)) return op.on && op.on !== sum(trip) ? null : { trip: tidy(structuredClone(v) as Trip), label: null };
    // 還沒開始排就重來等於沒做；排過的換一趟，人和步調通常一樣，留著
    if (trip && !trip.days.length) return { trip, label: ANEW }; const b = trimBrief(op.brief) ?? trip?.brief, { days, ...rest } = b ?? {}; return { trip: { days: [], ...(b && { brief: rest }) }, label: ANEW };
  }
  if ('chips' in op) return null;
  const t: Trip = trip ? structuredClone(trip) : { days: [] }, days = t.days;
  const n = Math.floor(num((op as Obj).n) ?? 0), v: unknown = structuredClone((op as Obj).value);
  /** 模型給的一天：收斂、依時間排好、補回原本的照片 */
  const day = () => { const d = isObj(v) ? (fit(v, DAY) as Day | undefined) : undefined; if (d) { sorted = inOrder(d); carry(d, t); } return d; };
  let label: string | null = null, expect: number | undefined, sorted = false; const keep = Array.isArray((op as Obj).keep) ? (op as Obj).keep : [], all = planned(t), long = Math.max(days.length, all);
  /** 後面的每一天換了日子，寫到的幾月幾日、第幾天跟著換：要在動 days 之前叫。m 是現在總共幾天。一天都還沒寫的，沒有東西要換；不知道總共幾天的，多寫一天只是還沒寫完 */
  const shift = (m: number, at?: (i: number) => number) => { if (days.length && m !== long && (m < long || at || all)) follow(t, t.startDate, keep, { n: long, m, at: at ?? (i => i) }); };
  if ('set' in op && op.set === 'dayCount') {
    const c = Math.floor(num(v) ?? 0); if (c < 1 || c > MOST) return null; shift(c);
    label = days.splice(c).map((_, i, cut) => `拿掉第 ${c + cut.length - i} 天`).join('、') || null; if (c !== t.goal) expect = t.goal = c; // 早就說好的不算這一輪要排滿的：只是改個標題，順手把天數也寫一次而已
  } else if ('set' in op && op.set === 'day') {
    const d = day(), was = asWas(op.was); if (n < 1 || n > MOST || !d) return null; d.slots ??= [];
    const i = was ? find(days, n - 1, was) : n - 1, now = was && days[i], more = i >= days.length; if (more) shift(Math.max(long, days.length + 1)); days[Math.min(i, days.length)] = now ? merge(now, d, was) : d; if (!more) settle(trip!, t); label = `第 ${i + 1} 天`;
  } else if ('insert' in op) {
    const d = day(); if (op.insert !== 'day' || n < 1 || !d || days.length >= MOST) return null;
    if (n <= days.length) shift(long + 1, i => (i < n - 1 ? i : i + 1)); else shift(Math.max(long, days.length + 1)); if (t.goal && n <= days.length) t.goal++; days.splice(Math.min(n - 1, days.length), 0, d); label = `新增第 ${n} 天`; // 插在中間是多一天，接在後面是把說好的寫出來
  } else if ('remove' in op) {
    const was = asWas(op.was), i = was ? find(days, n - 1, was) : n - 1; if (op.remove !== 'day' || n < 1 || !days[i] || (was && !isDay(days[i], was))) return null;
    shift(long - 1, j => (j === i ? -1 : j < i ? j : j - 1)); days.splice(i, 1); if (t.goal) t.goal--; label = `拿掉第 ${i + 1} 天`;
  } else if ('set' in op && op.set === 'brief') {
    const b = trimBrief(v); if (b) t.brief = b; else delete t.brief; if (!days.length) t.goal = b?.days;
  } else if ('set' in op && op.set === 'doubt') {
    t.doubt = v as string[]; // 對不對由 tidy 看
  } else if ('set' in op && op.set === 'drift') {
    // 只送他剛看過的那幾句，一樣由 tidy 看。按「這樣就好」的時候旅伴剛好又改了出發日，他看的不是現在這一天，不算
    t.drift = { ...t.drift, ...Object.fromEntries(Object.entries(isObj(v) ? v : {}).filter(([, e]) => !Array.isArray(e) || e[2] !== false || (e[0] ?? undefined) === t.startDate)) } as Drift;
  } else if ('set' in op && op.set === 'proof') {
    t.proof = mergeProof(t.proof, v); // 只送這次查到的那幾個，別人同時查的才不會不見
  } else if ('set' in op && Object.hasOwn(LABEL, op.set)) {
    const k = op.set, x = fit(v, engine.TRIP[k]);
    if (v == null) delete t[k]; else if (x === undefined || (k === 'theme' && !engine.THEMES.includes(x))) return null; else { carry(x, t); if (k === 'startDate' && t.startDate) follow(t, x, keep); t[k] = x; }
    if (trip && k !== 'startDate') settle(trip, t);
    label = LABEL[k] || null;
  } else return null;
  const out = tidy(t), size = (x: Trip | null) => x?.goal ?? x?.days.length ?? 0, was = size(trip), now = size(out); if (was && now && was !== now && out.title) out.title = retitle(out.title, was, now);
  if (!out.theme && trip?.title && trip.days.length && out.title !== trip.title) out.theme = engine.pickTheme(trip.title); // 沒挑配色的照標題配一個；標題後來改了，顏色不要跟著變
  return { trip: out, label, expect, sorted };
}

/** 套上去，順便在 op 記下那天原本的樣子。要給別人套的都從這裡走，不然同時改同一天會蓋掉對方。模型自己寫的 was 不算 */
export function act(trip: Trip | null, op: Op): Applied | null {
  const o = op as Obj, n = Math.floor(num(o.n) ?? 0) - 1; delete o.was; const r = applyOp(trip, op), old = trip?.days[n]; if (r && old && (o.set === 'day' || o.remove === 'day')) o.was = o.set ? seen(old, r.trip.days[n]) : seen(old); return r;
}
/** AI 要換成別的旅程時，「清空」先扣著，等新的寫出一天再一起送出去。寫到一半按停止、斷線、出錯，原本那份才不會不見 */
export function defer(trip: Trip | null, send: (op: Op) => void): (op: Op) => void {
  let wait: Op[] | null = null;
  return op => {
    if ('reset' in op && trip?.days.length) wait = []; if (!wait || 'chips' in op) return send(op);
    wait.push(op); if ('insert' in op || ('set' in op && op.set === 'day')) { wait.forEach(send); wait = null; }
  };
}
/** 行程現在的樣子，縮成一小段。條件不算行程。行程改了就是新的物件，所以算過的記著 */
const sums = new WeakMap<Trip, string>();
export function sum(t: Trip | null): string { let s = t && sums.get(t); if (!s) { s = sha1(flat(t && bare(t))).slice(0, 12); if (t) sums.set(t, s); } return s; }

/** 檢核：行程自己有沒有打架（引擎），跟查到的營業時間合不合，內文有沒有還停在舊的日子。給模型看的用 Turn 的 review */
export const check = (t: Trip | null, today = todayISO(), whose?: (r: Row) => Whose): { errors: string[]; warnings: string[] } => { if (!t?.days.length) return { errors: [], warnings: [] }; const { errors, warnings } = weighed(t, engine.validateTrip(t, { today }), whose); return { errors, warnings: [...warnings.filter(w => !listed(t, w)), ...stale(t)] }; };
/** 檢核說的是「少了資料」，不是「互相矛盾」。自己加的站常常還沒有座標，不要當成衝突嚇人 */
export const lacking = (e: string) => e.startsWith('缺 ');

const FIELD: Record<string, string> = { lat: '地圖位置', lng: '地圖位置', name: '名稱', period: '時段', openingHours: '營業時間', closedDays: '公休日', leadDays: '提前天數', timezone: '時區', kind: '種類' };
const LACK: Record<string, string> = { destination: '還沒填目的地，地圖連結可能找不到店', researchedAt: '沒標資料是哪天整理的', preTrip: '還沒有行前須知', transport: '還沒寫怎麼去、怎麼回', hotelAreas: '還沒有住宿建議', tips: '還沒有實用提醒' };
/** 少填了哪一格，給人看的說法。是哪一天、叫什麼名字的，plain 會補在前面 */
const GAP: Record<string, string> = {
  title: '行程還沒取名字', startDate: '還沒填出發日', 'preTrip.passes.name': '有一張票券還沒寫名字', 'preTrip.emergency.name': '有一支緊急電話還沒寫是哪裡的', 'preTrip.emergency.phone': '有一支緊急電話還沒寫號碼', 'transport.booked.label': '有一筆交通還沒寫是哪一班', 'transport.candidates.label': '有一筆交通還沒寫是哪一班',
  'hotelAreas.area': '有一區住宿還沒寫在哪裡', 'hotelAreas.options.name': '有一間住宿還沒寫名字', 'budget.items.label': '預算有一項還沒寫是什麼', 'budget.items.amount': '預算有一項還沒寫多少', 'dataSources.name': '有一筆資料沒寫是哪裡來的',
  'days.stay.name': '還沒寫住哪裡', 'days.dining.place': '有一餐還沒寫吃哪家', 'days.dining.dishes.name': '有一道菜還沒寫名字', 'days.alternatives.label': '有一個備案還沒寫名字',
};
/** validate.js 的訊息帶欄位路徑，給模型看剛好；給使用者看要換成人話 */
export const plain = (s: string) => s
  .replace(TELL, '').replace(WARN, '').replace(SWAP, '').replace(OLD, '').replace(/」 /g, '」').replace(/^缺 ((?:days\[(\d+)\])?[\w.[\]]+?)(?:（「(.+)」）)?$/, (all, path, i, name) => { const x = GAP[path.replace(/\[\d+\]/g, '')]; return x ? (i ? `第 ${+i + 1} 天` : '') + (name ? x.replace(/^有一\S(.+?)還沒/, `$1「${name}」還沒`) : x) : all; }).replace(/^缺 days\[(\d+)\]\.\w+\[\d+\]\.(\w+)(?:（「(.+)」）)?$/, (_, i, k, name) => `第 ${+i + 1} 天${name ? `「${name}」` : '有一站'}還沒有${FIELD[k] ?? k}`)
  .replace(/^沒寫 (\w+)（.+）$/, (all, k) => LACK[k] ?? all).replace(/^沒寫 openingHours 或 closedDays：(.+?)。.*$/, '還沒查營業時間：$1').replace(/^沒寫哪天公休：(.+?)。.*$/, '還沒查哪天公休：$1')
  .replace(/，days 卻有 (\d+) 天$/, '，排了 $1 天').replace(/^(?:days\[(\d+)\]\.)?timezone「(.*)」不是 IANA .*$/, (_, i, z) => `${i ? `第 ${+i + 1} 天的` : ''}時區「${z}」認不得`).replace(/ ?rating 用 5 分制，現在是 (\S+)$/, '的評分寫 $1，要在 0 到 5 之間')
  .replace(/ ?(?:lat|lng) 越界(（.+）)?：\S+$/, (_, x) => `的地圖位置不對${x ? '，經緯度可能寫反了' : ''}`).replace(/ ?photo 要是 https .*?現在是/, '的照片放不上去：').replace(/^Wikimedia 照片沒寫 photoCredit（(.+?)）：(.+)。多數.*$/, '照片還沒標$1：$2')
  .replace(/days\[(\d+)\](?:\.(?:slots|dining)\[\d+\])?/g, (_, i) => `第 ${+i + 1} 天`).replace(/transport\.(?:booked|candidates)\[\d+\]/g, '交通').replace(/reminders\[\d+\]/g, '待辦')
  .replace(/needsBooking 是 true 但缺數字 leadDays/, '要預約，但沒寫要提前幾天').replace(/leadDays 要寫 (\d+)/, '要改成提前 $1 天').replace(/，頁面只會標「交通」。.*$/, '').replace(/，補上 "opens": true.*$/, '，要標成「開放」，不是期限')
  .replace(/，補上 "time": "00:00".*$/, '').replace(/。只在外面看看的話.*$/, '').replace(/；不是從上一站出發就補上.*$/, '').replace(/但 reminders 沒提到它.*$/, '但待辦沒提到它').replace(/出國行程沒寫 preTrip\.entry（(.+)）/, '還沒寫入境要準備什麼（$1）')
  // 後半句是教模型怎麼改的，人只要知道哪裡怪
  .replace(/的截止日 \d+-(\d+)-(\d+) 已經過了.*$/, (_, m, d) => `要在 ${+m}/${+d} 前做，已經過了`).replace(/沒寫 date，/, '還沒寫日期，').replace(/是回程票，補上 date.*$/, '是回程票，還沒寫哪天搭').replace(/time「(.*?)」看不懂.*$/, '的時間「$1」看不懂').replace(/(?:date |內文)寫 (\S+?)，不在行程期間。.*$/, '的日期 $1 不在行程期間').replace(/^(內文寫的是 .+」(?:等 \d+ 句)?)。.*$/, '$1')
  .replace(/座標 \S+ 太粗.*$/, '的位置抓得很粗，可能差到一公里').replace(/座標離群：(.+?)（[-\d.,]+）$/, '$1').replace(/座標一模一樣，其中一個多半抄錯了$/, '標在同一個位置，其中一個多半標錯了')
  .replace(/出國行程沒寫 timezone，(.+?)；.*$/, '還沒填當地時區，$1').replace(/ ?\b(openingHours|closedDays|leadDays|period|timezone|kind)\b/g, (_, k) => FIELD[k]);

/** 使用者說過訂好了、買好了，或講得出班次、時刻，才准把東西標成「已預訂」 */
const BOOKED = /[訂買](好|了|完|到)|已經?[訂買]|[車機船]票|車次|班次|航班|班機|(高鐵|台鐵|自強|普悠瑪|太魯閣|[搭坐]).{0,6}\d{3,4}|\b[A-Z]{2}\s?\d{2,4}|\d{1,2}:\d{2}/;
/** 還沒訂的票不會有座位：「5 車 12A」是契約裡的示範，小模型會抄過來 */
const SEAT = /\d\s*車\s*\d+|^\s*\d+\s*[A-K]\s*$/;
/** 「中西區精選飯店」「車站附近的平價旅館」「旅宿全名」不是哪一間的名字，是它講不出來。「台南大飯店」是真的有，不能算。
    「某某某」「○○○」要一次吃完整串（前面不能又是同一種字），不然四十幾個連在一起，光是怎麼拆就要試好幾秒 */
const VAGUE = /^(?:(?:旅宿|旅館|飯店|民宿|酒店|住宿)(?:全名|名稱|名字)|(?:.{0,8}(?:(?<![城都])市|[縣區鄉鎮]|市中心|附近|周邊|週邊|一帶))?的?(?:精選|平價|優質|舒適|[中高低]價位?|經濟型?|特色|在地|當地|老宅|文青|設計|[一二三四五\d]星級?|(?<!某)某+[家間]?|(?<![XＸOＯ○〇◯])[XＸOＯ○〇◯]{2,}|附近|周邊|週邊)*的?(?:商務|觀光|溫泉|海景|親子|青年)?(?:飯店|旅館|民宿|酒店|旅店|旅宿|青旅|住宿))$/i;

/** 名字裡講是哪一種地方的字 */
const SORT = /國家公園|(?:國家)?(?:森林)?(?:遊樂區|遊憩區)|(?:國家)?風景(?:特定)?區|(?:親山|登山)?[步古綠棧]道|公園|瀑布|吊橋|(?:博物|美術|文化|紀念|文學|故事)館|(?:文創|文化)?園區|老街|夜市|觀光工廠|[農牧]場|漁港|碼頭|海灘|溫泉|燈塔/g;
/** 他講過這個地方。小模型會多寫地區、多寫「步道」，所以有三個字連著一樣就算：「砂卡礑」就是太魯閣砂卡礑步道。寧可當成講過，頂多是少換一個點 */
export function spoke(said: string, name: string): boolean {
  const tidy = (s: string) => s.normalize('NFKC').replace(/臺/g, '台').replace(/[^\p{L}\p{N}]+/gu, ''), h = tidy(said), x = tidy(name.replace(/[（(].*?[）)]/g, '')), core = [x.slice(leadOf(x).length), x].map(s => s.replace(SORT, '')).find(s => s.length > 1) ?? x;
  return !!x && (h.includes(x) || h.includes(core) || [...core].some((_, i) => i + 3 <= core.length && h.includes(core.slice(i, i + 3))));
}

/** 他要這一天、整趟重新排 */
const REDO = /重新?(?:排|來|弄|安排|規劃|想)|(?:全部?|整[天趟]|都)換/;

/** 最後一次講到日子的那句話裡，有沒有這一天。「到 3/14」「3/14 回來」是回程，不算 */
const spoken = (text: string, iso: unknown) => {
  const [, m, d] = /^\d{4}-0?(\d+)-0?(\d+)$/.exec(String(iso)) ?? [], last = text.normalize('NFKC').split('\n').findLast(l => /\d\s*[/月]\s*\d/.test(l)) ?? '';
  return !!m && new RegExp(`(?<![\\d/~–到至-]\\s{0,3})0?${m}\\s*[/月]\\s*0?${d}(?!\\d)(?!\\s{0,3}[日號]?\\s{0,3}(?:回|返|不行|不能|沒空))`).test(last);
};

/** 一輪對話裡累積改了什麼，結尾給一句摘要 */
export class Turn {
  trip: Trip | null; /** 動過什麼，照順序，同一天改兩次就有兩個 */ touched: string[] = []; sorted = false; expect = 0; /** 該排卻只用講的，催過也沒動 */ idle = false; /** 這輪是在記帳，沒動行程也不用催 */ noted = false; /** 這輪查到的座標和天氣，換文字格式接著寫時帶過去 */ facts = new Map<string, string>(); readonly wasNew: boolean; /** 這一輪開始前的樣子 */ readonly start: Trip | null; private today: string;
  constructor(trip: Trip | null, today = todayISO()) { this.trip = this.start = trip; this.wasNew = !trip?.days.length; this.today = today; }
  /** 改日子之前 AI 就寫過的句子，多半是照新的日子寫的。有寫日子、跟原本不一樣的才算：照抄的那幾句是舊的，要跟著挪。before 是上一次改出發日之前寫的，那之後再拿掉一天也算，再改出發日就不算 */
  private ahead = new Set<string>(); private before = new Set<string>();
  /** 整塊都是它寫的，講那一塊就好 */
  private keep(has: (s: string) => boolean): string[] { const t = this.trip!; return [...new Set([...SECTIONS.flatMap(k => { const a = told(k, t[k]), mine = a.filter(has); return a.length && a.length === mine.length ? [k] : mine; }), ...t.days.flatMap(d => told('day', d).filter(has))])]; }
  apply(op: Op) {
    const o = op as Obj, k: string = 'set' in op ? op.set : 'insert' in op || 'remove' in op ? 'day' : '', had = this.trip, n = k === 'day' ? Math.floor(num(o.n) ?? 0) - 1 : -1, off = k === 'startDate', part = (t: Trip | null) => (n < 0 ? told(k, t?.[k]) : told('day', t?.days[n])); delete o.keep;
    if (had?.days.length && (off || k === 'dayCount' || o.insert || o.remove || n >= had.days.length)) { const keep = this.keep(s => this.ahead.has(s) || (!off && this.before.has(s))); if (keep.length) o.keep = keep; }
    const r = act(had, op); if (!r) return false; if ('reset' in op) { this.ahead.clear(); this.before.clear(); } else if (off) { this.ahead.forEach(s => this.before.add(s)); this.ahead.clear(); } else if (!o.remove) { const was = new Set(o.insert ? [] : part(had)); for (const s of part(r.trip)) if (!was.has(s)) this.ahead.add(s); }
    this.trip = r.trip; if (r.label) this.touched.push(r.label); this.expect = r.expect ?? (this.expect || (this.wasNew ? r.trip.goal ?? r.trip.brief?.days ?? 0 : 0)); this.sorted = !!r.sorted; return true;
  }
  /** 還沒排完，但條件都問過了：該動手，不該再問 */
  get told() { return (this.wasNew || this.more) && !!this.start?.brief; }
  /** 使用者到目前為止說過的話，面板抄過去的那幾行不算。said 是原本送來的，一則一個 */
  heard = ''; private said: string[] = [];
  /** 還算數的條件。他說要換去別的地方，為原本那裡點名的就不算了 */
  get brief() { return afresh(this.trip, this.said.map(his)); }
  /** 第一次問模型的時候，程式數到還沒照做的 */
  get wish(): string[] { return this.brief === this.trip?.brief ? unmet(this.trip) : []; }
  /** 這一輪是把上次排到一半的排完：跟第一次一樣，沒寫滿就要催 */
  private more = false;
  /** 接著排，可是總共幾天沒人知道 */
  private get vague() { return this.more && !this.expect; }
  /** 這一輪把條件從頭看一遍：第一次排的、接著排的、他剛改了條件的、拿檢查的結果請 AI 改的 */
  get strict() { return this.wasNew || this.more || this.recheck; }
  private recheck = false;
  /** 聽他說了什麼，now 是這一句，terms 是這一句在講整趟的條件 */
  hear(before: Plain[], now: string, terms = false) { this.recheck ||= terms || unmet(this.start).some(s => now.includes(s)); this.said = [...before.filter(m => m.role === 'user').map(m => m.content), now]; this.heard = this.said.map(his).join('\n'); const all = resume(now, this.start); if (all !== null && !this.more) { this.more = true; this.expect = all; } }
  /** 模型寫的每一個 op 都先過這裡：用字整理好；沒人說訂了卻寫「已預訂」（小模型會照抄契約裡的示範車次），班次改放待選，車次和座位拿掉，住宿拿掉標記 */
  guard(raw: Op): Op {
    if ('reset' in raw) { const b = this.brief; return { reset: true, ...(b !== this.trip?.brief && { brief: b }) }; }
    if ('set' in raw && ['brief', 'doubt', 'drift', 'proof'].includes(raw.set)) return { set: '', value: null }; // 條件是使用者說的，查不查得到、哪裡查的是伺服器對的，模型都不能改
    // 出發日是他自己挑的，小模型偶爾會寫成別天。他的話裡真的有那天，就是前面聽錯了，照模型的
    if ('set' in raw && raw.set === 'startDate' && this.told && !this.start!.brief!.guess && this.start!.startDate && !spoken(this.heard, raw.value)) return { ...raw, value: this.start!.startDate };
    if ('chips' in raw) return { chips: Array.isArray(raw.chips) ? raw.chips.map(c => (typeof c === 'string' ? tw(c) : c)).filter(c => typeof c !== 'string' || !empty(c).length) : raw.chips };
    // 先照欄位表收好再整理，寫錯欄位名的句子才不會漏掉
    const spec = 'insert' in raw || ('set' in raw && raw.set === 'day') ? DAY : 'set' in raw ? engine.TRIP[raw.set] : undefined, v0 = spec && 'value' in raw ? fit(raw.value, spec) : undefined;
    const op = v0 === undefined ? raw : ({ ...raw, value: 'set' in raw && ['title', 'tips'].includes(raw.set) ? neat(v0, 'tips') : neat(v0) } as Op);
    if (!('set' in op) || BOOKED.test(this.heard)) return op;
    const v = op.value as any, list = (x: unknown) => (Array.isArray(x) ? x.filter(isObj) : []);
    if (op.set === 'transport' && !this.trip?.transport?.booked?.length && (list(v?.booked).length || list(v?.candidates).some(c => SEAT.test(c.note)))) return { ...op, value: { ...v, booked: [], candidates: [...list(v.booked).map(({ code, note, ...x }) => x), ...list(v.candidates).map(({ note, ...x }) => (note === undefined || SEAT.test(note) ? x : { ...x, note }))] } };
    if (op.set === 'hotelAreas' && Array.isArray(v)) return { ...op, value: v.map(a => (isObj(a) ? { ...a, options: list(a.options).filter(o => !VAGUE.test(String(o.name ?? '').replace(/[（(][^）)]*[）)]|\s/g, ''))).map(({ booked, ...x }) => x) } : a)) };
    return op;
  }
  /** 第一次有內容時補上整理日期，會印在頁面上。之後的小修改不動它，不然會像是整份都重查過 */
  stamp(): Op | null { if (!this.trip?.days.length || this.trip.researchedAt) return null; const op: Op = { set: 'researchedAt', value: this.today }; this.apply(op); return op; }
  /** 已經寫好哪些，接著寫的時候講給模型聽 */
  get done() { return [...new Set(this.touched)].join('、'); }
  /** 照這一輪的立場檢核。查到那天沒開的，本來就排在那一天的只讓模型知道：他只說第 1 天晚一小時出發，不能順手把第 2 天的博物館換掉。第一次排、接著排、改條件、整趟重排的都管；他說重排哪一天，就管那一天；他把面板上那一句送過來的，就是要改它 */
  get review() { const { errors, warnings } = check(this.trip, this.today, r => this.whose(r)); return { errors, warnings: [...(this.moved ? lagging(this.trip, true) : []), ...warnings] }; }
  private whose(r: Row): Whose {
    const same = (n: unknown) => typeof n === 'string' && !!n && (n.includes(r.name) || r.name.includes(n)), has = (d: Day) => d.slots.some(s => same(s.name)) || ((d.dining ?? []) as Obj[]).some(m => same(m.place)), days = this.start?.days ?? [], now = this.said.at(-1) ?? '', redo = this.touched.includes(ANEW) || (REDO.test(now) && wrote(this.touched, days.length).includes(r.n));
    if (!this.strict && !redo && !now.includes(plain(r.bad || r.soft)) && days.some(d => (d.date ?? '') === r.date && has(d))) return 'old'; return days.some(has) || spoke(this.heard, r.name) ? '' : 'ai';
  }
  /** 還差什麼：說好幾天卻沒寫滿，或是互相衝突。小模型常常設完天數就說排好了 */
  todo(): { missing: string[]; errors: string[] } {
    const have = this.trip?.days.length ?? 0, gap = this.expect - have;
    return { missing: this.vague ? [`總共幾天還沒定，目前有 ${have} 天：看他前面怎麼說，先寫 dayCount，再把還沒有的寫完`] : gap > 0 ? [`總共 ${this.expect} 天，但第 ${have + 1} 天${gap > 1 ? `到第 ${this.expect} 天` : ''}還沒寫進行程`] : [], errors: this.touched.length ? this.review.errors : [] };
  }
  /** 接下來該做什麼。附在每次工具回報後面，小模型查完資料才不會忘了自己還沒寫 */
  get next(): string {
    const have = this.trip?.days.length ?? 0; if (this.vague) return `總共幾天還沒定，目前有 ${have} 天：看他前面怎麼說，先呼叫 set_trip 寫 dayCount，再把還沒有的寫完`;
    if (this.expect > have) return `第 ${have + 1} 天${this.expect > have + 1 ? `到第 ${this.expect} 天` : ''}還沒寫。資料夠了就呼叫 set_day 寫第 ${have + 1} 天，不要寫在對話裡`;
    return this.rest.length ? `每天都寫好了，接著用 set_section 寫 ${this.rest.join('、')}` : '';
  }
  /** 這一輪改了出發日、天數，還照原本的日子寫的那幾句。以前就留著的，他沒提就不叫模型改 */
  get late(): string[] { return this.moved ? behind(this.trip) : []; }
  private get moved() { const a = this.start, b = this.trip; return a?.startDate !== b?.startDate || (!!a?.days.length && ((a.goal ?? a.days.length) !== (b?.goal ?? b?.days.length) || this.touched.some(x => /(?:新增|拿掉)第/.test(x)))); }
  /** 條件還沒照做的，一條一句。n 有給就只看那一天。平常改一小段，他這次講的可能就是要跟原本的條件不一樣，所以只看這次才弄出來的、他不能吃走不動的那幾種；本來就要走 30 分鐘，改成 25 分鐘不算 */
  wishes(n?: number): string[] {
    const key = (s: string) => s.replace(/[\d:]+/g, ''), was = new Set(this.strict ? [] : met(this.start).terms.flatMap(m => m.lines.map(l => key(l.say)))), rest = this.rest;
    return unmet(this.trip, (l, of) => (n === undefined || l.n === n) && (this.strict ? of !== 'from' || !rest.includes('transport') : (of === 'who' || of === 'care') && !was.has(key(l.say))));
  }
  /** 第一次排的行程還缺哪幾塊 */
  get rest(): string[] { return (this.wasNew || this.more) && !this.vague && this.trip?.days.length ? missing(this.trip) : []; }
  /** 跑完還是沒寫滿，要老實跟使用者說 */
  get shortfall(): string {
    const have = this.trip?.days.length ?? 0; if (!have && !this.wasNew) return 'AI 沒有寫出新的行程，原本的還在。再試一次。';
    return !this.idle && this.expect <= have ? '' : have ? `說好 ${this.expect} 天，AI 只寫到第 ${have} 天。` : 'AI 只用講的，沒有真的排進行程。再試一次；常這樣的話，換大一點的模型。';
  }
  get did() {
    if (!this.touched.length || !this.trip?.days.length) return '';
    return this.wasNew || this.more || this.touched.includes(ANEW) ? reach(this.trip, this.expect, this.vague) : notes(this.touched, this.start?.days.length ?? 0);
  }
}

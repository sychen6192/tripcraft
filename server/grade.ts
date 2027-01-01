// 考題怎麼打分數（npm run exam，見 exam/README.md）。每一家的回答都讀成同一種行程，只留大家都寫得到的那幾欄，再照同一套規則數。
// 全部照存下來的資料算，不連外，所以誰來數都一樣。去地圖、店家清單上查的在 exam.ts。
// 只有證明得了的才算毛病：時間不夠過去、講好的條件沒照做、少排一天，還有人看過說真的沒有的地方、真的沒開的那天。
// 查不到、地圖上寫那天沒開的、觀光署寫著暫停開放的，先另外列：小店常常沒登記，它們寫的也可能是舊的，而且我們自己排的時候看的是同一份地圖，照它算會佔便宜。
import { jsonrepair } from 'jsonrepair';
import { PACE, RIDE_MAX, WALK, type Brief } from '../shared/brief.ts';
import { engine } from '../shared/engine.ts';
import { met, spoken, type Line } from '../shared/met.ts';
import { filled, part, PASSING, rows, type Proof, type Proofs } from '../shared/proof.ts';
import { asTrip, plain, type Trip } from '../shared/trip.ts';
import { flat, toFind } from './names.ts';
import { meters } from './places.ts';

type Obj = Record<string, any>;
const own = <T>(o: Record<string, T> | undefined, k: string): T | undefined => (o && Object.hasOwn(o, k) ? o[k] : undefined);
/** 一題。brief 是人讀了那句話寫下來的條件，打分數照這個；why 是難在哪裡 */
export interface Ask { n: number; text: string; where: string; start: string; days: number; brief: Brief; why: string }
type Box = [s: number, n: number, w: number, e: number];
/** 一個地方查到什麼。ok 是查不查得到；at 是在哪，說得準的才有；box 是很大的地方佔的範圍；as 是拿哪個名字查到的 */
export interface Place { ok: boolean; at?: [number, number]; box?: Box; proof?: Proof; as?: string }
/** 城市 → 名字 → 查到什麼 */
export type Places = Record<string, Record<string, Place>>;
/** 請人看過的，null 是還沒看。ok 是有沒有這個地方；also 是大家還會怎麼叫它；as 是地圖上登記的名字，寫了就拿它再查一次；hours 是地圖、觀光署寫那天沒開的，真的沒開就寫 true，有開就寫真的幾點開（地圖那種寫法，Mo-Fr 09:00-17:00）；wheel、veg 是地圖寫輪椅進不去、沒有素的，地圖沒錯就寫 true，錯了就寫 false；see 是去哪裡看 */
export interface Seen { ok?: boolean | null; also?: string[]; as?: string; hours?: true | string | null; wheel?: boolean | null; veg?: boolean | null; see: string }
export type Known = Record<string, Record<string, Seen>>;
/** 這個名字有沒有人看過。叫法不一樣也要認得，不然寫「故宮」和寫「國立故宮博物院」的，分數會不一樣 */
export function seen(known: Known, where: string, name: string): Seen | undefined {
  const all = own(known, where) ?? {}, a = toFind(name).map(flat); return own(all, name) ?? Object.entries(all).find(([k, v]) => [k, ...(v.also ?? [])].some(x => a.includes(flat(x))))?.[1];
}

/** 每一題都一樣的那幾句。照著說的這幾個數字來數，跟 brief.ts、met.ts 同一組 */
export const END = '其他你決定，直接排給我，不用再問。';
const RULES = `日期都是 2027 年。只回一段 JSON，放在程式碼區塊裡，前後不要寫別的。格式：

{"n": N, "days": [{"slots": [{"name": "一個地方的名字", "time": "09:30–11:00", "transport": {"mode": "步行", "duration": "10 分鐘"}, "note": "想說的一句話"}], "dining": [{"meal": "午餐", "place": "一家店的名字", "time": "12:00", "dishes": ["點什麼"], "note": "想說的一句話"}]}], "tickets": ["3/20 09:00 台北 → 花蓮 火車", "3/22 17:00 花蓮 → 台北 火車"], "total": "一個人約 NT$8,000"}

- days 一天一個。slots 照時間排，transport 是從上一站怎麼過來、要多久。
- 有講從哪裡出發的才寫 tickets，去程、回程各一張。
- 這份會由程式來數：地方是不是真的有、那天那個時間有沒有開、時間夠不夠過去、講的條件有沒有照做。「不要太趕」「一天兩三個點」是一天最多 ${PACE.輕鬆[3]} 站、八點半以後才開始；「排滿一點」是一天 ${PACE.緊湊[2]} 到 ${PACE.緊湊[3]} 站；膝蓋或腳不好、走不久、懷孕的，一段最多走 ${WALK} 分鐘；會暈車的，坐車一段最多 ${RIDE_MAX / 60} 小時。`;
/** 拿去問的那一整段 */
export const paperOf = (q: Ask) => `${q.text}${END}\n\n${RULES.replace('"n": N', `"n": ${q.n}`)}`;

// —— 讀 ——
/** 一個檔裡貼了好幾題，順序不管，前後夾著別的字也沒關係：從 {"n": 開始，讀到那個大括號收尾。同一題貼了兩次，算第一次 */
export function read(text: string): Map<number, unknown> {
  const out = new Map<number, unknown>(), heads = [...text.matchAll(/\{\s*["“”']?n["“”']?\s*[:：]\s*["“”']?(\d{1,2})\b/g)];
  for (const [i, m] of heads.entries()) {
    const end = heads[i + 1]?.index ?? text.length; let deep = 0, quoted = false, z = m.index; if (out.has(+m[1])) continue;
    for (; z < end; z++) { const c = text[z]; if (quoted) { if (c === '\\') z++; else if (c === '"') quoted = false; } else if (c === '"') quoted = true; else if (c === '{') deep++; else if (c === '}' && !--deep) { z++; break; } }
    for (const s of [text.slice(m.index, z), text.slice(m.index, end).replace(/```[\s\S]*$/, '')]) try { const o = JSON.parse(jsonrepair(s)); if (o && typeof o === 'object' && Array.isArray(o.days)) { out.set(+m[1], o); break; } } catch { /* 換一種切法再試 */ }
  }
  return out;
}
const list = (x: unknown): any[] => (Array.isArray(x) ? x : x ? [x] : []), obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : {}), word = (...a: unknown[]) => a.filter(x => typeof x === 'string' && x.trim()).join('。');
/** 讀成行程。只拿考卷上有的那幾欄：座標、幾點開都不看他寫的，我們自己存的多出來的欄位也不看 */
export function tripOf(q: Ask, raw: unknown): Trip | null {
  const o = obj(raw), t = obj(o.transport); return asTrip({
    title: q.where, destination: q.where, startDate: q.start, days: list(o.days).map(d => ({
      slots: list(obj(d).slots).map(obj).map(s => ({ name: s.name, time: s.time, review: word(s.note, s.review), transport: { mode: s.transport?.mode, duration: s.transport?.duration } })),
      dining: list(obj(d).dining).map(obj).map(m => ({ meal: m.meal, place: m.place, time: m.time, note: word(m.note), dishes: list(m.dishes).map(x => ({ name: typeof x === 'string' ? x : String(obj(x).name ?? ''), price: '' })) })),
    })), transport: { candidates: [...list(o.tickets).map(x => (typeof x === 'string' ? { label: x } : obj(x))), ...list(t.booked), ...list(t.candidates)].map(obj).map(x => ({ kind: x.kind, label: x.label, date: x.date, note: x.note })) }, budget: { total: word(o.total, obj(o.budget).total) },
  });
}

// —— 有哪些地方 ——
/** 沒講是哪一家 */
const LOOSE = /自理|自行(?!車)|^自由|^機上|機場(?:內|裡|美食|餐廳|簡餐|用餐|吃飯)*$|^隨[意便](?:$|吃|找|挑|選|用餐)|附近|[周週]邊|^(?:當地|在地|沿路|路邊|街邊|園區|館內|站內|百貨)(?:內|裡)?(?:$|小吃|美食|餐廳|攤|店家|餐車|簡餐|用餐)|任選|擇一|便利商店|超商|超市|美食街|^(?:飯店|旅館|民宿|住宿|住處)(?:內|裡|附|提供|早餐|自助|餐廳)*$|^(?:小吃|餐廳|咖啡廳|夜市|市場|早餐店|麵店|餐車)$/;
export interface Spot { day: number; name: string; meal: boolean; /** 車站、飯店：只是經過，位置有用，不拿來算查得到幾個 */ pass: boolean }
/** 講得出名字、可以去查的 */
export const spotsOf = (t: Trip): Spot[] => t.days.flatMap((d, i) => [...d.slots.map(s => ({ name: s.name ?? '', meal: false })), ...((d.dining ?? []) as Obj[]).map(m => ({ name: String(m.place ?? ''), meal: true }))].filter(s => s.name && !(s.meal && LOOSE.test(s.name)) && toFind(s.name).length).map(s => ({ day: i + 1, ...s, pass: !s.meal && PASSING.test(s.name) })));

// —— 來不來得及 ——
/** 兩個地方最近差幾公里。公園、島、老街這種大的從邊邊算起，不是從正中間：旗津是一整座島，旗後燈塔就在上面 */
export function apart(a: Pick<Place, 'at' | 'box'>, b: Pick<Place, 'at' | 'box'>): number | null {
  if (!a.at || !b.at) return null; const [p, q] = [a, b].map(x => x.box ?? [x.at![0], x.at![0], x.at![1], x.at![1]]), gap = (lo: number, hi: number, lo2: number, hi2: number) => Math.max(0, lo2 - hi, lo - hi2);
  return meters({ lat: p[0], lng: 0 }, { lat: p[0] + gap(p[0], p[1], q[0], q[1]), lng: gap(p[2], p[3], q[2], q[3]) }) / 1000;
}
/** 從這裡到那裡最快要幾分鐘，km 是直線距離。走路一小時 5 公里。路一定比直線長，車也不會一路這麼快，所以說來不及的就是真的來不及。沒寫怎麼去的照最快的那一種算，高鐵也算 */
export function least(km: number, mode = ''): number {
  const foot = km < 0.4 ? 0 : km * 12, bike = km * 3, car = km < 0.4 ? 0 : 3 + Math.min(km, 10) * 1.2 + Math.max(km - 10, 0) * 0.67, rail = Math.min(5 + km * 0.67, 10 + km * 0.26);
  return { walking: foot, bicycling: Math.min(foot, bike), driving: Math.min(foot, car) }[engine.travelModeOf(mode) as string] ?? Math.min(foot, bike, car, rail);
}
/** 差這幾分鐘不計較 */
const SLACK = 5, /** 搭飛機的不算：有時差，照鐘面減會算錯 */ FLY = /飛機|班機|航班|搭機|航空|[華虎酷捷亞]航|長榮|樂桃|flight|plane|air(?:lines?|ways|asia)|\b(?!JR)[A-Z][A-Z\d][ -]?\d{2,4}\b/i, AIRPORT = /機場|航廈|空港|airport/i, FAR = 300;

// —— 打分數 ——
/** [幾個沒問題, 一共看了幾個] */
export type Score = [number, number];
export interface Mark { n: number; /** 一句一個毛病 */ bad: string[]; found: Score; open: Score; reach: Score; kept: Score; /** 查不到、還沒有人看過的 */ unseen: string[]; /** 照地圖、觀光署寫的不行，還沒有人看過的：那天沒開（hours）、輪椅進不去（wheel）、沒有素的（veg） */ shut: { name: string; say: string; of: 'hours' | 'wheel' | 'veg' }[]; /** 還沒去查的 */ todo: string[]; /** 一共排了幾處、幾天 */ spots: number; days: number; /** 沒講是哪一家的有幾餐 */ loose: number }
const sec = (m: number) => `${Math.round(m)} 分鐘`;
export function grade(q: Ask, t: Trip, places: Places, known: Known = {}): Mark {
  const at = (name: string) => {
    const p = own(places[q.where], name), k = seen(known, q.where, name), { wheel, veg, ...src } = p?.proof ?? {}, tag = { ...(wheel && { wheel: wheel === 'no' && k?.wheel === false ? ('yes' as const) : wheel }), ...(veg && { veg: veg === 'no' && k?.veg === false ? ('yes' as const) : veg }) };
    return { asked: !!p, ok: k?.ok ?? (p?.ok || null), here: p ?? {}, sure: k?.hours ?? null, seen: k, proof: typeof k?.hours === 'string' ? { from: 'osm' as const, on: src.on ?? q.start, hours: k.hours, ...tag } : p?.proof && ({ ...src, ...tag } as Proof) };
  }, shut: Mark['shut'] = [];
  const spots = spotsOf(t), names = [...new Set(spots.filter(s => !s.pass).map(s => s.name))], bad: string[] = [], open: Score = [0, 0], reach: Score = [0, 0], kept: Score = [0, 0], days = t.days.filter(d => d.slots.length).length;
  if (days !== q.days) bad.push(`要 ${q.days} 天，排了 ${days} 天`);
  for (const n of names) if (at(n).ok === false) bad.push(`沒有「${n}」這個地方`);
  // 那天那個時間有沒有開：只看查到的，不看他自己寫的
  const proof: Proofs = Object.fromEntries(spots.flatMap(s => { const p = at(s.name).proof; return p ? [[s.name, p]] : []; })), full: Trip = { ...t, proof, days: t.days.map(d => filled(d, proof) ?? d) };
  for (const r of rows(full)) {
    const { sure } = at(r.name), /** 官方寫著暫停開放：有的早就重新開了，一樣要人看過 */ off = r.state === 'hold' && !part(r.p!.hold![1]), no = off ? r.soft.replace(/，去之前先確認$/, '') : r.bad, say = plain(no).replace(/。(?:換|改)[^。]*$/, ''); if (!off && !(r.p?.hours && r.theirs)) continue; if (no && sure === null) { shut.push({ name: r.name, say, of: 'hours' }); continue; }
    open[1]++; if (no) bad.push(sure === true ? say : say.replace('地圖上寫', '查過是')); else open[0]++;
  }
  // 上一站到下一站。晚上八點以後才結束的，下一站寫 00:10 是半夜，不是倒退
  const walked = structuredClone(t); t.days.forEach((d, i) => { const time = engine.dayRanges(d.slots); d.slots.forEach((s, k) => {
    const from = d.slots[k - 1], a = k ? time[k - 1] : null, late = a && time[k] && time[k][0] < 300 && a[1] >= 1200 ? 1440 : 0, b = time[k] && [time[k][0] + late, time[k][1] + late]; if (!from?.name || !s.name) return; const km = apart(at(from.name).here, at(s.name).here), mode = String(s.transport?.mode ?? ''), says = engine.parseDurationMinutes(s.transport?.duration) ?? engine.parseDurationMinutes(mode); if (FLY.test(mode) || (km ?? 0) > FAR || (AIRPORT.test(from.name) && AIRPORT.test(s.name) && !engine.travelModeOf(mode))) return; const real = km === null ? null : least(km, mode);
    // 走路的那一段，寫得比真的還短就照真的算；沒寫怎麼去、又不到一公里的當成走路
    if (km !== null && (engine.travelModeOf(mode) === 'walking' || (!mode && km < 1))) walked.days[i].slots[k].transport = { ...s.transport, mode: '步行', duration: `${Math.max(says ?? 0, Math.round(least(km, '步行')))} 分鐘` };
    const need = Math.max(says ?? 0, real ?? 0), gap = a && b ? b[0] - (engine.parseTimeRanges(from.time).length ? a[1] : a[0]) : null; if (gap === null || (says === null && real === null)) return; reach[1]++;
    if (gap < -SLACK) bad.push(`第 ${i + 1} 天「${from.name}」還沒結束，「${s.name}」就開始了`); else if (gap + SLACK < need) bad.push(`第 ${i + 1} 天「${from.name}」到「${s.name}」${real !== null && real >= (says ?? 0) ? `最快也要 ${sec(real)}` : `自己寫要 ${sec(says!)}`}，只留了 ${sec(Math.max(gap, 0))}`); else reach[0]++;
  }); });
  // 講的條件。帶小孩、帶長輩我們自己的分寸（一站待多久、幾點以前回去）考卷上沒講，不拿來算。地圖寫輪椅進不去、沒有素的，跟幾點開一樣，有人看過才算
  const { who, ...brief } = q.brief, terms = (proof: Proofs) => met({ ...walked, proof, brief }).terms, wrong = (m?: { lines: Line[] }) => m?.lines.filter(l => l.miss && !l.guess) ?? [], of = (l: Line) => /「(.+?)」/.exec(l.say)?.[1] ?? '', checked = Object.fromEntries(Object.entries(proof).map(([n, { wheel, veg, ...p }]) => { const k = at(n).seen; return [n, { ...p, ...(wheel && (wheel !== 'no' || k?.wheel) && { wheel }), ...(veg && (veg !== 'no' || k?.veg) && { veg }) }]; })), real = new Map(terms(checked).map(m => [m.ask, m]));
  for (const all of terms(proof)) {
    const m = real.get(all.ask), miss = wrong(m), wait = wrong(all).filter(l => of(l) && !miss.some(x => x.n === l.n && of(x) === of(l)) && !m?.lines.some(x => x.miss && x.say === l.say)); for (const l of wait) shut.push({ name: of(l), say: spoken([l])[0], of: /輪椅/.test(l.say) ? 'wheel' : 'veg' });
    if (miss.length) bad.push(`${all.ask}：${spoken(miss).join('；')}`); else if (!m || wait.length || m.lines.some(l => l.guess) || !(m.good || m.seems)) continue; kept[1]++; if (!miss.length) kept[0]++;
  }
  return { n: q.n, bad, found: [names.filter(n => at(n).ok).length, names.length], open, reach, kept, unseen: names.filter(n => at(n).asked && at(n).ok === null), shut, todo: [...new Set(spots.map(s => s.name))].filter(n => !at(n).asked), spots: spots.filter(s => !s.pass).length, days, loose: t.days.flatMap(d => (d.dining ?? []) as Obj[]).filter(m => m.place && LOOSE.test(m.place)).length };
}

// —— 寫出來 ——
const sum = (a: Mark[], k: 'found' | 'open' | 'reach' | 'kept'): string => { const [x, y] = a.reduce<Score>((s, m) => [s[0] + m[k][0], s[1] + m[k][1]], [0, 0]); return y ? `${x}／${y}（${Math.floor((x / y) * 100)}%）` : '—'; };
/** 挑不出毛病的：沒有毛病，也沒有查不到、還沒人看過的 */
const clean = (m: Mark) => !m.bad.length && !m.unseen.length && !m.shut.length && !m.todo.length;
export type Sheet = [who: string, marks: Mark[]][];
export function table(all: Sheet): string {
  if (!all.length) return '還沒有人考過。';
  const row = (...a: (string | number)[]) => `| ${a.join(' | ')} |`, left = new Set(all.flatMap(([, a]) => a.flatMap(m => m.unseen))).size, shut = new Set(all.flatMap(([, a]) => a.flatMap(m => m.shut.map(s => s.name)))).size, todo = new Set(all.flatMap(([, a]) => a.flatMap(m => m.todo))).size;
  return [row('誰排的', '交了幾題', '挑不出毛病的', '一份平均幾個毛病', '地方查得到', '那時候有開', '時間夠過去', '條件有照做', '一天幾處'), row(...Array(9).fill('---')),
    ...all.map(([who, a]) => row(who, a.length, a.filter(clean).length, a.length ? (a.reduce((s, m) => s + m.bad.length, 0) / a.length).toFixed(1) : '—', sum(a, 'found'), sum(a, 'open'), sum(a, 'reach'), sum(a, 'kept'), a.length ? (a.reduce((s, m) => s + m.spots, 0) / Math.max(1, a.reduce((s, m) => s + m.days, 0))).toFixed(1) : '—')),
    ...(left || shut ? ['', `${[left && `有 ${left} 個地方查不到`, shut && `有 ${shut} 個地方照地圖、觀光署寫的不行（那天沒開、輪椅進不去、沒有素的）`].filter(Boolean).join('、')}，還沒有人看過，先不算毛病。`] : []), ...(todo ? ['', `有 ${todo} 個地方還沒去查，這張表還會變。`] : [])].join('\n');
}
/** 一題一題列：每一家有哪些毛病 */
export const report = (asks: Ask[], all: Sheet): string => `# 一題一題的結果

\`npm run exam\` 產生的，不要手改。怎麼數的看 [README.md](README.md)。
${asks.map(q => { const got = all.flatMap(([who, a]) => { const m = a.find(x => x.n === q.n); return m ? [[who, m] as const] : []; }); return got.length ? `\n## ${q.n}. ${q.text}\n${got.map(([who, m]) => `\n**${who}**：${m.bad.length ? `${m.bad.length} 個毛病` : clean(m) ? '挑不出毛病' : '沒有毛病'}，一共 ${m.spots} 處${m.open[1] ? `，${m.open[1]} 處知道幾點開` : ''}${m.loose ? `，${m.loose} 餐沒講是哪一家` : ''}\n${[...m.bad.map(s => `- ${s}`), ...m.shut.map(s => `- 還沒有人看過：${s.say}`), ...(m.unseen.length ? [`- 還沒有人看過：查不到${m.unseen.join('、')}`] : [])].map(s => s + '\n').join('')}`).join('')}` : ''; }).join('')}`;

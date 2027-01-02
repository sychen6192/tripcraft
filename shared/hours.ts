// 地圖上的營業時間是給程式看的縮寫（Tu-Su 09:00-17:00; Mo off），人看不懂，檢核也不知道哪天公休。
// 這裡換成中文；給了日期，就算得出那一天開不開、開幾點。寫法見 https://wiki.openstreetmap.org/wiki/Key:opening_hours/specification
// 有一個字看不懂就整串不用：猜錯會叫人在公休日白跑一趟。
import { engine } from './engine.ts';

/** 起訖，分鐘。開到半夜以後的超過 1440 */
export type Span = [number, number];
/** 幾月幾日到幾月幾日（3 月 5 日是 305），y、z 是起訖的年份，沒寫就是每年 */
interface Dates { from: number; to: number; y?: number; z?: number }
/** 一條規則。後面的蓋掉前面的；add 是接在前面的後面，or 是前面都沒講到才算 */
interface Rule { add: boolean; or: boolean; dates: Dates[]; days: number[]; nth: [day: number, which: number][]; /** 也包含國定假日 */ ph: boolean; /** 只有國定假日、學校放假的時候才算 */ only: '' | 'ph' | 'sh'; spans: Span[]; say: string[]; /** 只寫「日落」「幾點起」，算不出幾點關 */ loose: boolean; /** 算不出來的，最早到最晚可能是幾點。dark 是開到日落 */ wide: Span[]; dark: boolean; off: boolean; open: boolean }
type Hit = Pick<Rule, 'off' | 'spans' | 'say' | 'loose' | 'wide' | 'dark'>;

const WD = ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'], ZH = '日一二三四五六', MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const SUN: Record<string, string> = { sunrise: '日出', sunset: '日落', dawn: '天亮', dusk: '天黑' };
const day = '(mo(?:n(?:day)?)?|tu(?:e(?:s(?:day)?)?)?|we(?:d(?:nesday)?)?|th(?:u(?:r(?:s(?:day)?)?)?)?|fr(?:i(?:day)?)?|sa(?:t(?:urday)?)?|su(?:n(?:day)?)?)(?![a-z])', mon = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?', to = '\\s*[-–—~〜]\\s*';
const time = '(\\d{1,2}:\\d{2}|\\(?(?:sunrise|sunset|dawn|dusk)(?:\\s*[+-]\\s*\\d{1,2}:\\d{2}\\))?)';
const TOKEN = new RegExp([
  '\\s+', '"[^"]*"', '(24/7)', `${time}(?:${to}${time}(\\+)?|(\\+))`, `${day}(?:${to}${day}|(\\[[\\s\\d,-]+\\]))?`, '(ph|sh)(?![a-z])',
  `(?:(\\d{4})\\s+)?${mon}(?:\\s+(\\d{1,2})(?!\\d|:\\d))?(?:${to}(?:(?:(\\d{4})\\s+)?${mon})?(?:\\s*(\\d{1,2})(?!\\d|:\\d))?)?`, '(off|closed|open)(?![a-z])', '(\\|\\||[;,:])',
].join('|'), 'iy');

/** 一天裡的時間：26:00 是隔天兩點 */
const clock = (m: number) => `${String(Math.floor(m / 60) % 24 || (m === 1440 ? 24 : 0)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const known = new Map<string, Rule[] | null>();
/** 拆成一條一條的規則；看不懂回 null */
function read(raw: string): Rule[] | null {
  const had = known.get(raw); if (had !== undefined) return had; if (known.size > 3000) known.clear();
  const out = raw.length > 400 ? null : parse(raw); known.set(raw, out); return out;
}
function parse(raw: string): Rule[] | null {
  const rules: Rule[] = []; let sep = ';', r = null as Rule | null, note = false, hol = ''; TOKEN.lastIndex = 0;
  const body = (x: Rule) => x.say.length > 0 || x.off || x.open, fresh = () => { r = { add: !!rules.length && sep !== ';' && sep !== '||', or: sep === '||', dates: [], days: [], nth: [], ph: false, only: '', spans: [], say: [], loose: false, wide: [], dark: false, off: false, open: false }; rules.push(r); return r; };
  /** 講到哪幾天：前一段已經講完時間了，就是新的一條 */ const pick = () => (r && !body(r) ? r : fresh()), at = () => r ?? fresh();
  while (TOKEN.lastIndex < raw.length) {
    const m = TOKEN.exec(raw); if (!m) return null; const [all, full, a, b, more, plus, d1, d2, nth, rest, y, m1, n1, z, m2, n2, state, mark] = m;
    if (full) Object.assign(at(), { spans: [[0, 1440]], say: ['全天開放'] });
    else if (a) {
      const x = at(), min = (s: string) => { const [h, n] = s.split(':').map(Number); return h <= 48 && n < 60 ? h * 60 + n : -1; }, word = (s: string) => { const k = SUN[/[a-z]+/i.exec(s)?.[0].toLowerCase() ?? ''], o = k && /([+-])\s*(\d{1,2}):(\d{2})/.exec(s); return o ? `${k}${o[1] === '+' ? '後' : '前'}${[+o[2] && ` ${+o[2]} 小時`, +o[3] && ` ${+o[3]} 分鐘`].filter(Boolean).join('')}` : k; }; if (x.off) return null;
      if (!word(a) && min(a) < 0) return null; if (b && !word(b) && min(b) < 0) return null;
      if (!b || more || word(a) || word(b)) {
        const from = !word(a) ? min(a) : /set|dusk/i.test(a) ? 930 : 0, till = !b || more ? 1800 : word(b) ? (/set|dusk/i.test(b) ? 1440 : 1860) : min(b) <= from ? min(b) + 1440 : min(b); x.loose = true; x.wide.push([from, till]); x.dark ||= !!b && !more && /^(?:sunset|dusk)$/i.test(b);
        const [f, t] = [a, b ?? ''].map(k => word(k) ?? (k && clock(min(k)))); x.say.push(!b || more ? `${f} 起` : `${f}到${t}`.replace(/(\d)到/, '$1 到').replace(/到(\d)/, '到 $1')); continue; }
      const s = min(a), e = min(b); if (s >= 1440) return null; const end = e <= s ? e + 1440 : e; x.spans.push([s, end]); x.wide.push([s, end]); x.say.push(s === 0 && end === 1440 ? '全天開放' : `${clock(s)}–${clock(end)}`);
    } else if (d1) {
      const x = pick(), i = WD.indexOf(d1.slice(0, 2).toLowerCase()); if (hol) { x.only = hol as 'ph' | 'sh'; x.ph = false; } if (nth) { const list = nth.match(/-?\d/g)!.map(Number); if (/\d\s*-\s*\d/.test(nth)) for (let k = list[0]; k <= Math.abs(list.at(-1)!); k++) x.nth.push([i, k]); else x.nth.push(...list.map(k => [i, k] as [number, number])); }
      else for (let k = i, last = d2 ? WD.indexOf(d2.slice(0, 2).toLowerCase()) : i; ; k = (k + 1) % 7) { x.days.push(k); if (k === last) break; }
    } else if (rest) { if (/ph/i.test(rest)) pick().ph = true; else if (!r || body(r) || !r.days.length) pick().only = 'sh'; hol = rest.toLowerCase(); continue; } // 「SH Mo-Fr」是放假期間的週一到週五，「Mo-Fr,SH」是再加上放假
    else if (m1) {
      const x = pick(), i = MON.indexOf(m1.toLowerCase()) + 1, j = m2 ? MON.indexOf(m2.toLowerCase()) + 1 : i, range = /[-–—~〜]/.test(all); if (range && !m2 && !n2) return null;
      const from = i * 100 + +(n1 ?? 1), ends = (k: number) => (k === 2 ? 29 : DIM[k - 1]), last = range ? +(n2 ?? ends(j)) : +(n1 ?? ends(i)); x.dates.push({ from, to: j * 100 + last, ...(y && { y: +y, z: +(z ?? y) }) });
    } else if (state) { const x = at(); if (/open/i.test(state)) x.open = true; else if (x.say.length) return null; else x.off = true; }
    else if (mark && mark !== ':') { if (mark !== ',') r = null; sep = mark; } else if (all[0] === '"') note = true;
    if (all.trim()) hol = ''; if (rules.length > 40) return null;
  }
  // 只有引號裡的一句話（「請先預約」）不算知道幾點開；只寫了哪幾天、沒寫幾點，就是那幾天都開
  const out = rules.filter(x => body(x) || x.days.length || x.dates.length || x.ph || x.only); if (note && out.some(x => !body(x))) return null; for (const x of out) if (!body(x)) x.open = true;
  return out.length ? out : null;
}

/** 某一天照規則是什麼樣子。w 是星期幾，ph 是當作國定假日，sh 是當作學校放假。y 是哪一年，沒給就不看寫了年份的；dim 是那個月有幾天，沒給就不看「第幾個星期幾」 */
function look(rules: Rule[], md: number, w: number, ph: boolean, sh: boolean, y = 0, dim = 0): Hit | null {
  let hit: Hit | null = null; const d = md % 100, year = (x: Dates) => { if (x.y === undefined) return x.from <= x.to ? md >= x.from && md <= x.to : md >= x.from || md <= x.to; const n = y * 10000 + md; return n >= x.y * 10000 + x.from && n <= x.z! * 10000 + x.to; };
  const nth = ([x, k]: [number, number]) => x === w && !!dim && (k > 0 ? Math.ceil(d / 7) === k : Math.ceil((dim - d + 1) / 7) === -k);
  for (const r of rules) {
    if ((r.only === 'sh' && !sh) || (r.only === 'ph' && !ph) || (r.dates.length && !r.dates.some(year)) || (r.or && hit)) continue;
    if ((r.days.length || r.nth.length || r.ph) && !(r.days.includes(w) || (ph && r.ph) || r.nth.some(nth))) continue;
    hit = r.add && hit && !hit.off && !r.off ? { off: false, spans: [...hit.spans, ...r.spans], say: [...hit.say, ...r.say], loose: hit.loose || r.loose, wide: [...hit.wide, ...r.wide], dark: hit.dark || r.dark } : r;
  }
  return hit;
}

/** 七、八月學校都在放暑假；寒假、春假每個地方不一樣，不當作放假，只說說不準 */
const vacation = (m: number) => m === 7 || m === 8;
export interface Open { off: boolean; /** 沒寫幾點的是空的 */ spans: Span[]; /** 說不準：國定假日、學校放假就不一樣，或只寫了別天有開 */ maybe: boolean; /** 寫「17:00 起」「到日落」的：最早到最晚可能是幾點。這個範圍外面一定沒開 */ wide?: Span[]; /** 開到日落 */ dark?: true }
/** 那一天開不開、開幾點。看不懂回 null。地圖的縮寫和中文（觀光署的資料）都吃。fest 是知道那天是國定假日 */
export function openOn(raw: string, iso: string, fest = false): Open | null {
  const w = engine.weekdayIndex(iso), rules = read(raw) ?? (/[\u4e00-\u9fff]/.test(raw) ? null : read(raw.replace(/[、，]/g, ',').replace(/；/g, ';'))); if (w === null) return null;
  if (!rules) {
    if (!/[\u4e00-\u9fff]/.test(raw)) return null; const spec = engine.parseWeekdaySpec(raw), spans = engine.hoursOn(raw, w);
    const off = !!spec && (spec.closed ? spec.closed.includes(w) : !(spec.open ?? spec.listed)!.includes(w)); return spec || spans.length ? { off, spans: off ? [] : spans, maybe: off && !!(spec!.holidayException || spec!.listed) } : null;
  }
  const [y, m, d] = iso.split('-').map(Number), on = (ph: boolean, sh = vacation(m)) => look(rules, m * 100 + d, w, ph, sh, y, new Date(Date.UTC(y, m, 0)).getUTCDate()), hit = on(fest);
  // 整串只寫了哪天休，沒講到的日子不能當成沒開
  if (!hit && rules.every(r => r.off)) return { off: false, spans: [], maybe: false };
  const off = !hit || hit.off; return { off, spans: off || hit!.loose ? [] : hit!.spans, maybe: off && [on(!fest), on(fest, !vacation(m))].some(h => h && !h.off), ...(!off && hit!.loose && { wide: hit!.wide, ...(hit!.dark && { dark: true as const }) }) };
}

/** 星期幾連成一串：三天以上寫「週一到週五」 */
function days(a: number[]) {
  const runs: number[][] = []; for (const w of [1, 2, 3, 4, 5, 6, 0].filter(x => a.includes(x))) { const last = runs.at(-1); if (last && (last.at(-1)! + 1) % 7 === w) last.push(w); else runs.push([w]); }
  return runs.flatMap(r => (r.length > 2 ? [`週${ZH[r[0]]}到週${ZH[r.at(-1)!]}`] : r.map(w => `週${ZH[w]}`))).join('、');
}
/** 幾月幾日到幾月幾日：整個月的寫「3 月到 5 月」 */
function during(from: number, to: number) {
  const [a, b, c, d] = [Math.floor(from / 100), from % 100, Math.floor(to / 100), to % 100]; if (b === 1 && d >= DIM[c - 1]) return a === c ? `${a} 月` : `${a} 月到 ${c} 月`; return from === to ? `${a}/${b}` : `${a}/${b}–${c}/${d}`;
}
/** 「3 月休」「12/31–1/3 休」：數字後面才空一格 */
const off = (when: string) => `${when}${/\d$/.test(when) ? ' ' : ''}休`;
const WHICH: Record<number, string> = { 1: '第一個', 2: '第二個', 3: '第三個', 4: '第四個', 5: '第五個', [-1]: '最後一個', [-2]: '倒數第二個' };
const SHUT = '休', ALL = '整天', WHOLE = Array(7).fill(SHUT).join('|'), YEAR = DIM.flatMap((n, i) => Array.from({ length: n }, (_, d) => (i + 1) * 100 + d + 1));
/** 一段日子裡，每個星期幾的樣子都一樣 */
interface Run { from: number; to: number; n: number; key: string }

export interface Words { openingHours?: string; closedDays?: string }
const said = new Map<string, Words>();
/** 換成中文：openingHours 是幾點開，closedDays 是哪天休。分季節的，給了日期就只講那一季。看不懂就都沒有；本來就是中文的照原樣 */
export function inWords(raw: unknown, iso = ''): Words {
  const text = typeof raw === 'string' ? raw.trim() : ''; if (!text) return {}; const key = text + iso, had = said.get(key); if (had) return had; if (said.size > 3000) said.clear();
  const rules = read(text), out = rules ? words(rules, iso) : /[\u4e00-\u9fff]/.test(text) && !/\b(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/.test(text) && text.length <= 120 ? { openingHours: text } : {}; said.set(key, out); return out;
}
function words(rules: Rule[], iso: string): Words {
  const y = +iso.slice(0, 4), now = +iso.slice(5, 7) * 100 + +iso.slice(8), only = rules.every(r => r.off);
  const row = (md: number, ph = false, year = 0) => [0, 1, 2, 3, 4, 5, 6].map(w => { const h = look(rules, md, w, ph, !!year && vacation(Math.floor(md / 100)), year); return !h ? (only ? '' : SHUT) : h.off ? SHUT : h.say.join('、') || '有開'; });
  // 只有規則裡提到的日子前後會變，從那裡切開；樣子一樣的接回去，年底接得上年初就算同一段
  const at = (md: number) => Math.max(0, YEAR.findLastIndex(x => x <= md)), cuts = [...new Set([0, ...rules.flatMap(r => r.dates.filter(d => !d.y).flatMap(d => [at(d.from), at(d.to) + 1]))])].filter(i => i < YEAR.length).sort((a, b) => a - b);
  const join = (a: Run[]) => { const out: Run[] = []; for (const r of a) { const last = out.at(-1); if (last?.key === r.key) { last.to = r.to; last.n += r.n; } else out.push({ ...r }); } if (out.length > 1 && out[0].key === out.at(-1)!.key) { const tail = out.pop()!; out[0].from = tail.from; out[0].n += tail.n; } return out; };
  const runs = join(cuts.map((c, i) => { const end = (cuts[i + 1] ?? YEAR.length) - 1; return { from: YEAR[c], to: YEAR[end], n: end - c + 1, key: row(YEAR[c]).join('|') }; }));
  // 過年、整修這種短短一陣子的另外講，不要把一年切得零零碎碎
  const gap = (r: Run) => r.key === WHOLE && r.n <= 45, inside = (r: Run) => (r.from <= r.to ? now >= r.from && now <= r.to : now >= r.from || now <= r.to), hole = iso ? runs.find(r => r.key === WHOLE && inside(r)) : undefined;
  // 寫了哪一年的（整修、臨時改時間）只有那段日子才算，不當成季節
  const real = iso ? row(now, false, y).join('|') : '', fix = real === WHOLE && !hole && rules.flatMap(r => (r.off ? r.dates : [])).find(d => d.y && y * 10000 + now >= d.y * 10000 + d.from && y * 10000 + now <= d.z! * 10000 + d.to), full = (md: number, yy: number) => `${yy}/${Math.floor(md / 100)}/${md % 100}`;
  if (fix) return { closedDays: off(`${full(fix.from, fix.y!)}–${full(fix.to, fix.z!)}`) }; if (runs.every(r => r.key === WHOLE)) return { closedDays: '目前沒開' }; if (hole) return { closedDays: off(during(hole.from, hole.to)) };
  const terms = join(runs.filter(r => !gap(r))), keys = [...new Set(terms.map(t => t.key))], mine = iso && terms.find(inside), many = keys.length > 1;
  const some = rules.flatMap(r => (r.off ? [] : r.nth.map(x => x[0]))), all = (mine ? [real] : keys).map(key => {
    const by = new Map<string, number[]>(), when = many ? terms.filter(t => t.key === key).map(t => during(t.from, t.to)).join('、') : ''; for (const w of [1, 2, 3, 4, 5, 6, 0]) { const c = key.split('|')[w]; if (c) by.set(c, [...(by.get(c) ?? []), w]); }
    const shut = key === WHOLE ? ALL : days((by.get(SHUT) ?? []).filter(w => !some.includes(w))); by.delete(SHUT); return { when, shut, open: [...by].filter(([c]) => c !== '有開' || by.size > 1).map(([c, w]) => (by.size > 1 ? `${days(w)} ${c}` : c)).join('，') };
  });
  // 每月第幾個星期幾
  const odd = rules.flatMap(r => (r.nth.length ? [{ off: r.off, text: [...new Set(r.nth.map(x => x[0]))].map(w => `每月${r.nth.filter(x => x[0] === w).map(x => WHICH[x[1]] ?? `第 ${x[1]} 個`).join('、')}週${ZH[w]}`).join('、') + (r.off ? '休' : ` ${r.say.join('、')}`) }] : []));
  // 國定假日。平常公休、放假照開的寫在公休那邊，檢核看到才會說「那天是國定假日可忽略」；放假也休的寫在時間那邊，不然檢核會以為是例外
  const md = iso ? now : terms[0].from, norm = row(md), fest = row(md, true), moved = fest.filter((c, w) => c !== norm[w]), ph = !moved.length ? '' : fest.every(c => c === SHUT) ? '休' : norm.some((c, w) => c === SHUT && fest[w] !== SHUT) ? '照開' : ` ${[...new Set(moved)].join('、')}`;
  const label = (when: string, x: string) => (!x || !when ? x : mine ? `${x}（${when}）` : `${when} ${x}`), same = all.every(x => x.shut === all[0].shut);
  const open = [all.map(x => label(x.when, x.open)).filter(Boolean).join('；'), ...odd.filter(x => !x.off).map(x => x.text), ph && ph !== '照開' && `國定假日${ph}`].filter(Boolean).join('，');
  const shut = [same ? all[0].shut && `${all[0].shut}休` : all.map(x => x.shut && (x.shut === ALL ? off(x.when) : `${x.when} ${x.shut}休`)).filter(Boolean).join('，'), ...odd.filter(x => x.off).map(x => x.text), ...runs.filter(gap).map(g => off(during(g.from, g.to))), ph === '照開' && '國定假日照開'].filter(Boolean).join('，') || (only ? '' : ph === '休' ? '平常無休' : '無休');
  return { ...(open && { openingHours: open }), ...(shut && { closedDays: shut }) };
}

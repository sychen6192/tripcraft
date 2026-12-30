// 模型漏欄位、給錯型別、拼錯名字是常態。這裡照 skill 的欄位表收斂：改得過來就改，改不過來的拿掉，畫面才不會炸。
// 欄位表跟著 sync:skill 更新，這裡不用另外列一份欄位。
import { engine, type Spec } from './engine.ts';

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const scalar = (x: unknown) => typeof x === 'string' || typeof x === 'number';

/** 一格最多幾個字、一個網址最長、一串最多幾項（一個物件最多看兩倍的欄位）。真的行程最長的一格不到一百字。沒有上限的話，有人塞一格四萬字的進來，排版和檢核會越算越久，整台主機的人都要等他 */
export const SHORT = 200, LONG = 1000;
const LINK = 2000, MANY = 60;
/** 引擎會拆開來看的短欄位：名字、時間、價錢。沒列到的都當成一段話，契約加了新欄位不用來這裡補 */
const BRIEF = new Set('name place area label title destination theme timezone period time hours openingHours closedDays meal tier kind code mode from fare duration price priceRange ticketPrice amount total phone photoCredit'.split(' '));
const cut = (k: string, v: any, spec: Spec): any => {
  if (Array.isArray(v)) return typeof v[0] === 'string' ? v.map(x => cut(k, x, 's')) : v; if (typeof v !== 'string' || v.length <= SHORT) return v;
  if (spec[0] === 'u' || k === 'photo') return v.length > LINK ? undefined : v; // 網址切一半就打不開了
  return sound(v.slice(0, BRIEF.has(k) ? SHORT : LONG));
};

/** 別人送來的，當成字、當成整數之前先過這裡。直接 String(x)、Number(x)，遇到 {"toString":1} 會整個出錯 */
export const word = (x: unknown) => (scalar(x) ? String(x) : ''), int = (x: unknown) => (scalar(x) ? Math.floor(Number(x)) || 0 : 0);
/** 半個表情符號拿掉。它放不進網址，留著的話整頁都畫不出來 */
const sound = (s: string) => s.replace(/[\ud800-\udfff]/gu, '');

const TO: Record<string, (v: unknown) => unknown> = {
  s: v => (scalar(v) ? sound(String(v)) : Array.isArray(v) && v.length && v.every(scalar) ? sound(v.join('、')) : undefined),
  // 「14 天」「22.99° N」這種只有一個數字的也收
  n: v => { const x = typeof v === 'string' ? Number(/^[^\d-]*(-?\d+(?:\.\d+)?)[^\d]*$/.exec(v)?.[1] ?? NaN) : v; return typeof x === 'number' && isFinite(x) ? x : undefined; },
  b: v => (typeof v === 'boolean' ? v : /^(true|false)$/i.test(word(v)) ? /^true$/i.test(word(v)) : undefined),
  d: v => { const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(word(v)), iso = m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''; return engine.isISODate(iso) ? iso : undefined; },
  u: v => (typeof v === 'string' && v.length <= LINK && /^https?:\/\/\S+$/i.test(v) ? v : undefined),
  l: v => (typeof v === 'string' ? sound(v) : Array.isArray(v) ? v.filter(scalar).slice(0, MANY).map(x => sound(String(x))) : undefined),
};

/** 這個欄位名多半是想寫哪一個。叫 constructor 的不能拿去問：上游的對照表是普通的物件，會查到物件自己的東西而出錯。太長的不是拼錯，比起來又很慢 */
const meant = (k: string, keys: string[]) => (k.length > 40 || k.toLowerCase().replace(/[_\-\s]/g, '') in {} ? null : engine.suggest(k, keys));
/** 收斂成欄位表要的樣子；整個救不回來就回 undefined */
export function fit(v: unknown, spec: Spec): any {
  if (v === null || v === undefined) return undefined;
  if (typeof spec === 'string') return TO[spec[0]](v);
  if (Array.isArray(spec)) return (Array.isArray(v) ? v.slice(0, MANY) : [v]).map(x => fit(x, spec[0])).filter(x => x !== undefined && x !== '');
  const keys = Object.keys(spec);
  if (!isObj(v)) {
    // 該給物件卻只給一句話：放進最主要的那一格，例如 transport: "步行"、dishes: ["虱目魚粥"]
    const main = ['name', ...keys].find(k => spec[k] === 's!') ?? ['mode', 'summary'].find(k => k in spec);
    const y = typeof v === 'string' && main ? cut(main, fit(v, spec[main]), spec[main]) : ''; return y && main ? { [main]: y } : undefined;
  }
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v).slice(0, MANY * 2)) {
    const x = v[k], guess = Object.hasOwn(spec, k) ? k : meant(k, keys), key = guess && (guess === k || !(guess in v)) ? guess : '', y = key ? cut(key, fit(x, spec[key]), spec[key]) : undefined;
    if (y !== undefined && y !== '' && !(key in out)) out[key] = y;
  }
  return Object.keys(out).length ? out : undefined;
}

const HINT: Record<string, string> = {
  time: '24 小時制，起訖都寫，例如 09:00–10:30', lat: 'WGS-84，小數四位', review: '一兩句：到了看什麼、吃什麼、要注意什麼。不寫「必訪」「充滿氣息」這種空話',
  openingHours: '例如 08:30–17:30；沒有限制寫 全天開放', closedDays: '例如 週一休；查過沒有公休寫 無休，沒查到寫 公休待確認',
  hours: '營業時間和公休，例如 11:00–20:00，週二休', stay: '今晚住哪，還沒訂就寫片區', slots: '依時間先後。幾個看步調，沒說就 3 到 4 個',
};
/** 欄位表 → 工具參數的 JSON Schema。skip 是不讓模型寫的欄位 */
export function toSchema(spec: Spec, skip: ReadonlySet<string>): object {
  if (typeof spec === 'string') return { s: { type: 'string' }, u: { type: 'string' }, n: { type: 'number' }, b: { type: 'boolean' }, d: { type: 'string', description: 'YYYY-MM-DD' }, l: { type: 'array', items: { type: 'string' } } }[spec[0]]!;
  if (Array.isArray(spec)) return { type: 'array', items: toSchema(spec[0], skip) };
  const keys = Object.keys(spec).filter(k => !skip.has(k)), required = keys.filter(k => typeof spec[k] === 'string' && spec[k].endsWith('!'));
  return {
    type: 'object', ...(required.length && { required }),
    properties: Object.fromEntries(keys.map(k => [k, { ...toSchema(spec[k], skip), ...(k === 'period' && { enum: ['morning', 'noon', 'evening'] }), ...(HINT[k] && { description: HINT[k] }) }])),
  };
}

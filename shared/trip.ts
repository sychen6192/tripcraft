// 行程狀態的唯一入口。伺服器的 tool、artifact 的文字協定、畫面上的手動修改，全都變成 Op 走同一個 applyOp，
// 所以「AI 看到的行程」和「使用者看到的行程」永遠是同一份。
import { engine } from './engine.ts';

type Obj = Record<string, any>;
export type Slot = Obj & { name?: string; time?: string; lat?: number; lng?: number };
export type Day = Obj & { date?: string; slots: Slot[] };
export type Trip = Obj & { title?: string; startDate?: string; theme?: string; days: Day[] };

export type Op =
  | { set: string; value: unknown; n?: number }
  | { insert: 'day'; n: number; value: unknown }
  | { remove: 'day'; n: number }
  | { reset: true }
  | { chips: string[] };

export const SECTIONS = ['preTrip', 'transport', 'hotelAreas', 'budget', 'reminders', 'tips', 'disclaimer'] as const;
const LABEL: Obj = { title: '標題', startDate: '出發日', theme: '配色', preTrip: '行前須知', transport: '交通票券', hotelAreas: '住宿', budget: '預算', reminders: '待辦', tips: '提醒', disclaimer: '' };
const DISCLAIMER = '本頁所有資訊（天氣、交通、住宿、餐廳、景點、票價、營業時間、評分、活動）都是 AI 依公開資料整理的參考，可能不準確或已過時。出發前請到官方網站、訂票訂房平台或地圖 App 再確認一次。';

export const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : typeof x === 'string' && x.trim() && isFinite(+x) ? +x : undefined);
const objs = (a: unknown): Obj[] => (Array.isArray(a) ? a.filter(isObj) : []);
const strs = (a: unknown): string[] => (Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string' && !!x) : typeof a === 'string' && a ? [a] : []);
export const validISO = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(+new Date(s + 'T00:00:00Z')) && addDays(s, 0) === s; // 2 月 31 日會被 Date 默默換成 3 月 3 日
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// 模型給的行動連結和照片網址一律不收：沒有官方來源背書，多半是編的
function strip<T>(x: T): T {
  if (Array.isArray(x)) x.forEach(strip);
  else if (isObj(x)) { delete x.actionLink; delete x.photo; Object.values(x).forEach(strip); }
  return x;
}

// 整理成引擎吃得下的樣子。模型漏欄位、給錯型別是常態，這裡收斂掉，畫面才不會炸
export function tidy(t: Trip): Trip {
  if (t.title != null) t.title = String(t.title);
  if (!validISO(t.startDate)) delete t.startDate;
  if (t.theme && !engine.THEMES.includes(t.theme)) delete t.theme;
  if (!t.disclaimer || String(t.disclaimer).length < 20) t.disclaimer = DISCLAIMER;
  for (const k of ['preTrip', 'transport', 'budget']) if (t[k] != null && !isObj(t[k])) delete t[k];
  if (t.preTrip) {
    t.preTrip.apps = strs(t.preTrip.apps); t.preTrip.passes = objs(t.preTrip.passes);
    if (t.preTrip.weather && !isObj(t.preTrip.weather)) t.preTrip.weather = { summary: String(t.preTrip.weather) };
  }
  if (t.transport) { t.transport.booked = objs(t.transport.booked); t.transport.candidates = objs(t.transport.candidates); }
  if (t.budget) t.budget.items = objs(t.budget.items);
  if (t.hotelAreas) t.hotelAreas = objs(t.hotelAreas).map(a => ({ ...a, options: objs(a.options) }));
  if (t.tips) t.tips = strs(t.tips);
  if (t.reminders) t.reminders = objs(t.reminders).map(r => ({ ...r, leadDays: num(r.leadDays) })).filter((r: Obj) => r.item && r.leadDays >= 0 && r.leadDays < 1000);
  t.days = objs(t.days) as Day[];
  t.days.forEach((d, i) => {
    if (t.startDate) d.date = addDays(t.startDate, i);
    d.tips = strs(d.tips); d.alternatives = objs(d.alternatives); d.slots = objs(d.slots);
    d.dining = objs(d.dining).map(m => ({ ...m, dishes: Array.isArray(m.dishes) ? m.dishes.map((x: unknown) => (isObj(x) ? x : { name: String(x) })) : [] }));
    for (const s of d.slots) {
      for (const k of ['lat', 'lng', 'rating', 'leadDays']) { const v = num(s[k]); if (v === undefined) delete s[k]; else s[k] = v; }
      if (s.transport && !isObj(s.transport)) s.transport = { mode: String(s.transport) };
    }
  });
  return t;
}

/** 同一天的行程點依開始時間排好。只是順序寫反的話不用再問模型一次；凌晨的點可能是跨夜，就不動 */
function byTime(d: Day): boolean {
  if (!Array.isArray(d.slots)) return false;
  const at = d.slots.map(s => { const m = /(\d{1,2}):(\d{2})/.exec(String(s?.time ?? '')); return m ? +m[1] * 60 + +m[2] : NaN; });
  if (at.some(x => isNaN(x) || x < 300) || at.every((x, i) => !i || x >= at[i - 1])) return false;
  d.slots = d.slots.map((s, i) => [s, at[i]] as const).sort((a, b) => a[1] - b[1]).map(x => x[0]); return true;
}

export interface Applied { trip: Trip; label: string | null; expect?: number; sorted?: boolean }

/** 不改動傳入的 trip；認不得的 op 回 null。label 是給使用者看的「改了什麼」。 */
export function applyOp(trip: Trip | null, op: Op): Applied | null {
  if ('reset' in op) return { trip: { days: [] }, label: '全新行程' };
  if ('chips' in op) return null;
  const t: Trip = trip ? structuredClone(trip) : { days: [] }, days = t.days;
  const n = num((op as Obj).n) ?? 0, v: any = strip(structuredClone((op as Obj).value));
  let label: string | null = null, expect: number | undefined, sorted = false;
  if ('set' in op && op.set === 'dayCount') {
    const c = num(v) ?? 0; if (c < 1 || c > 40) return null;
    if (days.length > c) { days.length = c; label = '天數'; } expect = c;
  } else if ('set' in op && op.set === 'day') {
    if (n < 1 || n > 40 || !isObj(v)) return null;
    sorted = byTime(v as Day); days[Math.min(n - 1, days.length)] = v as Day; label = `第 ${n} 天`;
  } else if ('insert' in op) {
    if (op.insert !== 'day' || n < 1 || !isObj(v)) return null;
    sorted = byTime(v as Day); days.splice(Math.min(n - 1, days.length), 0, v as Day); label = `新增第 ${n} 天`;
  } else if ('remove' in op) {
    if (op.remove !== 'day' || n < 1 || n > days.length) return null;
    days.splice(n - 1, 1); label = `拿掉第 ${n} 天`;
  } else if ('set' in op && Object.hasOwn(LABEL, op.set)) {
    if (v == null) delete t[op.set]; else t[op.set] = v; label = LABEL[op.set] || null;
  } else return null;
  return { trip: tidy(t), label, expect, sorted };
}

export const check = (t: Trip | null) => (t?.days.length ? engine.validateTrip(t) : { errors: [], warnings: [] });

/** validate.js 的訊息帶欄位路徑，給模型看剛好；給使用者看要換成人話 */
export const plain = (s: string) => s
  .replace(/days\[(\d+)\]\.(?:slots|dining)\[\d+\]\s*/g, (_, i) => `第 ${+i + 1} 天`).replace(/days\[(\d+)\]/g, (_, i) => `第 ${+i + 1} 天`)
  .replace(/但 closedDays 寫/g, '但店家資訊寫').replace(/缺數字 lat\/lng/, '有一站缺座標').replace(/缺 trip\.\w+（(.+?)）/, '還沒有$1');

/** 一輪對話裡累積改了什麼，結尾給一句摘要 */
export class Turn {
  trip: Trip | null; touched = new Set<string>(); sorted = false; private wasNew: boolean; private expect = 0;
  constructor(trip: Trip | null) { this.trip = trip; this.wasNew = !trip?.days.length; }
  apply(op: Op) { const r = applyOp(this.trip, op); if (!r) return false; this.trip = r.trip; if (r.label) this.touched.add(r.label); if (r.expect) this.expect = r.expect; this.sorted = !!r.sorted; return true; }
  /** 還差什麼：說好幾天卻沒寫滿，或是互相衝突。小模型常常設完天數就說排好了 */
  todo(): { missing: string[]; errors: string[] } {
    const have = this.trip?.days.length ?? 0, gap = this.expect - have;
    return { missing: gap > 0 ? [`總共 ${this.expect} 天，但第 ${have + 1} 天${gap > 1 ? `到第 ${this.expect} 天` : ''}還沒寫進行程`] : [], errors: this.touched.size ? check(this.trip).errors : [] };
  }
  get did() {
    if (!this.touched.size || !this.trip) return '';
    return this.wasNew ? `完整行程（${this.trip.days.length} 天、${this.trip.days.reduce((a, d) => a + d.slots.length, 0)} 個點）` : [...this.touched].join('、');
  }
}

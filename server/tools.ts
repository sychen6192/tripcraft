import { jsonSchema, tool } from 'ai';
import { jsonrepair } from 'jsonrepair';
import { z } from 'zod';
import { check, isObj, SECTIONS, validISO, type Op, type Turn } from '../shared/trip.ts';
import { canSearch } from './config.ts';
import { searchPlace } from './places.ts';
import { webSearch } from './search.ts';
import { getWeather } from './weather.ts';

// 小模型常把巢狀物件寫成字串（"day": "{...}"），括號還可能寫壞；數字、布林也常寫成字串。先修好再驗，少一輪重試。
// 數字只動這幾個欄位，標題剛好是 "101" 才不會被改成數字；選填欄位給 null 就當沒寫
const NUM = new Set(['n', 'lat', 'lng', 'rating', 'leadDays', 'dayCount', 'days']), BOOL = new Set(['needsBooking', 'startOver']), LIST = new Set(['queries', 'replies']);
const parse = (s: string): unknown => { try { return JSON.parse(s); } catch { return undefined; } };
const repair = (s: string): unknown => { try { return JSON.parse(jsonrepair(s)); } catch { return undefined; } };
export function loosen(v: unknown, key = ''): unknown {
  if (typeof v === 'string') {
    const s = v.trim();
    if (/^[{[]/.test(s)) {
      const quoted = LIST.has(key) && parse(s) === undefined ? [...s.matchAll(/"([^"]+)"/g)].map(m => m[1]) : [];
      if (quoted.length) return quoted;
      const o = parse(s) ?? repair(s); return o === undefined ? v : loosen(o, key);
    }
    if (LIST.has(key) && s) return [s];
    if (NUM.has(key) && s && isFinite(+s)) return +s;
    if (BOOL.has(key) && /^(true|false)$/i.test(s)) return /^true$/i.test(s);
    return v;
  }
  if (Array.isArray(v)) return v.map(x => loosen(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== null || k === 'value').map(([k, x]) => [k, loosen(x, k)]));
  return v;
}
function lenient<T extends z.ZodType>(schema: T) {
  const { $schema, ...js } = z.toJSONSchema(schema) as Record<string, unknown>;
  return jsonSchema<z.infer<T>>(js as any, { validate: v => { const r = schema.safeParse(loosen(v)); return r.success ? { success: true, value: r.data } : { success: false, error: new Error(z.prettifyError(r.error)) }; } });
}

const slot = z.looseObject({
  name: z.string(), period: z.enum(['morning', 'noon', 'evening']), time: z.string().describe('例如 09:00–10:30'),
  lat: z.number(), lng: z.number(), review: z.string().describe('一句話，講這個點的記憶點'),
  openingHours: z.string().optional(), closedDays: z.string().optional().describe('例如 週二休、只開週四六日'), ticketPrice: z.string().optional(),
  transport: z.looseObject({ mode: z.string(), fare: z.string().optional(), duration: z.string().optional() }).optional().describe('怎麼到這個點'),
  seasonal: z.string().optional(), needsBooking: z.boolean().optional(), leadDays: z.number().optional(), rating: z.number().optional(),
});
const day = z.looseObject({
  theme: z.string().optional(), slots: z.array(slot).describe('2 到 4 個，依時間排序'), tips: z.array(z.string()).optional(),
  dining: z.array(z.looseObject({ meal: z.string(), place: z.string(), hours: z.string().optional(), dishes: z.array(z.looseObject({ name: z.string(), price: z.string().optional() })).optional() })).optional(),
  alternatives: z.array(z.looseObject({ label: z.string(), summary: z.string().optional() })).optional(),
});
const n = z.number().int().min(1).max(40);
const date = z.string().refine(validISO, '不是真實存在的日期，格式要 YYYY-MM-DD').describe('YYYY-MM-DD');
// 每一塊該是什麼形狀。清單只給一個時幫它包起來，其他不對的就請模型重給，不能默默丟掉
const SHAPE: Record<string, 'object' | 'list' | 'text'> = { preTrip: 'object', transport: 'object', budget: 'object', hotelAreas: 'list', reminders: 'list', tips: 'list', disclaimer: 'text' };
function shaped(section: string, v: unknown): unknown {
  const want = SHAPE[section];
  if (v === null || (want === 'object' && isObj(v)) || (want === 'text' && typeof v === 'string')) return v;
  if (want === 'list') { if (Array.isArray(v)) return v; if (isObj(v) || (section === 'tips' && typeof v === 'string')) return [v]; }
  throw new Error(`${section} 的 value 格式不對，要是${{ object: '一個物件', list: '一個陣列', text: '一段文字' }[want]}，不要包成字串。照資料契約再給一次`);
}

const MAX_SEARCH = 8;

export function makeTools(turn: Turn, emit: { op(op: Op): void; source(url: string, title: string): void }) {
  let searched = 0;
  /** 套用、通知畫面，然後把檢核結果直接還給模型，讓它自己接著修 */
  const run = (...ops: Op[]) => {
    // 還沒輪到的區塊先不提醒，免得小模型寫到一半跑去補別的
    const later = !ops.some(o => 'set' in o && (SECTIONS as readonly string[]).includes(o.set));
    let sorted = false;
    for (const op of ops) { if (!turn.apply(op)) throw new Error('這個修改沒有套用，檢查 n 和資料格式：' + JSON.stringify(op).slice(0, 200)); emit.op(op); sorted ||= turn.sorted; }
    const { errors, warnings: all } = check(turn.trip), warnings = later ? all.filter(w => !w.startsWith('缺 trip.')) : all;
    return { ok: true, days: turn.trip!.days.length, ...(sorted && { NOTE: '行程點已經依時間重新排好，交通方式如果因此不對再改' }), ...(errors.length && { ERROR: errors }), ...(warnings.length && { WARNING: warnings.slice(0, 6) }) };
  };
  return {
    set_trip: tool({
      description: '設定行程的基本資料。只寫要改的欄位。',
      inputSchema: lenient(z.object({ title: z.string().optional(), startDate: date.optional(), dayCount: n.optional().describe('總天數，變小會砍掉後面的天'), theme: z.enum(['tea', 'ocean', 'forest', 'sunset', 'night', 'blossom']).optional(), startOver: z.boolean().optional().describe('換成完全不同的旅程時設 true，會清掉現有行程') })),
      execute: ({ startOver, ...o }) => run(...(startOver ? [{ reset: true } as Op] : []), ...Object.entries(o).filter(([, v]) => v !== undefined).map(([set, value]) => ({ set, value }) as Op)),
    }),
    set_day: tool({ description: '寫入或取代第 n 天（從 1 開始）。會整天覆蓋，沒變的點也要寫回去。', inputSchema: lenient(z.object({ n, day })), execute: ({ n, day }) => run({ set: 'day', n, value: day }) }),
    insert_day: tool({ description: '在第 n 天的位置插入新的一天，後面往後推。', inputSchema: lenient(z.object({ n, day })), execute: ({ n, day }) => run({ insert: 'day', n, value: day }) }),
    remove_day: tool({ description: '刪掉第 n 天。', inputSchema: lenient(z.object({ n })), execute: ({ n }) => run({ remove: 'day', n }) }),
    set_section: tool({
      description: '寫入行程的其中一塊，格式照資料契約。preTrip 行前須知、transport 交通票券、hotelAreas 住宿、budget 預算、reminders 待辦、tips 提醒、disclaimer 免責聲明。value 給 null 會刪掉。',
      inputSchema: lenient(z.object({ section: z.enum(SECTIONS), value: z.union([z.looseObject({}), z.array(z.any()), z.string(), z.null()]) })),
      execute: ({ section, value }) => run({ set: section, value: shaped(section, value) }),
    }),
    search_places: tool({
      description: '查地點的正確座標和地址（OpenStreetMap）。一次把同一天的點都放進來。店名加上城市比較準，例如「赤崁樓 台南」。',
      inputSchema: lenient(z.object({ queries: z.array(z.string()).min(1).max(12) })),
      execute: async ({ queries }, { abortSignal }) => {
        const out: Record<string, unknown> = {};
        for (const q of queries) { if (abortSignal?.aborted) break; out[q] = await searchPlace(q, abortSignal).then(r => (r.length ? r : '查不到'), e => '查詢失敗：' + (e as Error).message); }
        return out;
      },
    }),
    get_weather: tool({
      description: '查某地某段日期的天氣。太遠的日期會回去年同期紀錄。',
      inputSchema: lenient(z.object({ lat: z.number(), lng: z.number(), startDate: date, days: z.number().int().min(1).max(16) })),
      execute: ({ lat, lng, startDate, days }) => getWeather(lat, lng, startDate, days),
    }),
    suggest_replies: tool({
      description: '給使用者可以一鍵送出的下一句話。', inputSchema: lenient(z.object({ replies: z.array(z.string()).min(1).max(4).describe('每個 12 字內') })),
      execute: ({ replies }) => { emit.op({ chips: replies }); return { ok: true }; },
    }),
    ...(canSearch && {
      web_search: tool({
        description: '上網搜尋，回傳標題、網址和摘要。查營業時間、公休、停業、預約、當季活動。', inputSchema: lenient(z.object({ query: z.string() })),
        execute: async ({ query }, { abortSignal }) => { if (++searched > MAX_SEARCH) return `這一輪已經查了 ${MAX_SEARCH} 次，先用手上的資料把行程寫完。沒查到的在對話裡提醒使用者出發前確認。`; const hits = await webSearch(query, abortSignal); hits.filter(h => /^https?:\/\//i.test(h.url)).slice(0, 3).forEach(h => emit.source(h.url, h.title)); return hits; },
      }),
    }),
  };
}

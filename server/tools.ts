import { jsonSchema, tool } from 'ai';
import { jsonrepair } from 'jsonrepair';
import { z } from 'zod';
import { engine, type Spec } from '../shared/engine.ts';
import { fit, toSchema } from '../shared/fit.ts';
import { find, isDay, merge, seen as marks } from '../shared/merge.ts';
import { salvageDay, where } from '../shared/salvage.ts';
import { part } from '../shared/proof.ts';
import { DAY, isObj, SECTIONS, UNSEEN, validISO, type Day, type Op, type Turn } from '../shared/trip.ts';
import { canSearch, config } from './config.ts';
import { KINDS } from './kinds.ts';
import { label } from './names.ts';
import { locate, type Spot } from './places.ts';
import { timed } from './route.ts';
import { webSearch } from './search.ts';
import { shopsOn } from './shops.ts';
import { checker } from './verify.ts';
import { getWeather } from './weather.ts';

// 小模型常把巢狀物件寫成字串（"day": "{...}"），括號還可能寫壞；數字、布林也常寫成字串。先修好再驗，少一輪重試。
// 數字只動這幾個欄位，標題剛好是 "101" 才不會被改成數字；選填欄位給 null 就當沒寫
const NUM = new Set(['n', 'lat', 'lng', 'dayCount', 'days']), BOOL = new Set(['startOver']), LIST = new Set(['queries', 'replies']);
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

const n = z.number().int().min(1).max(40);
const date = z.string().refine(validISO, '不是真實存在的日期，格式要 YYYY-MM-DD').describe('YYYY-MM-DD');

// 一天的格式直接從 skill 的欄位表產生。日期由 app 推算，不讓模型寫。
// 少了必填欄位也先收下：畫面先長出來，檢核會告訴模型缺哪一格
const daySchema = { ...toSchema(DAY, new Set([...UNSEEN, 'date', 'timezone'])), required: ['slots'] };
const dayInput = jsonSchema<{ n: number; day: Day }>({ type: 'object', properties: { n: { type: 'integer', minimum: 1, maximum: 40, description: '第幾天，從 1 開始' }, day: daySchema }, required: ['n', 'day'] } as any, {
  validate: v => {
    const { n: at, ...rest } = isObj(v) ? v : {}, no = Number(at);
    if (!n.safeParse(no).success) return { success: false, error: new Error('n 要是 1 到 40 的整數') };
    // 照說是放在 day；也有模型放在別的名字底下，或直接攤在外面
    for (const x of [rest.day, rest, ...Object.values(rest)]) { const day = readDay(x); if (day) return { success: true, value: { n: no, day } }; }
    const s = Object.values(rest).find((x): x is string => typeof x === 'string' && x.includes('slots'));
    return { success: false, error: new Error(`${s ? `day 的 JSON 壞了，${where(s)}` : 'day 要是一個物件，裡面要有 slots 陣列'}。字串裡不要用雙引號，每個括號都要收尾。樣子像這樣：${EXAMPLE}`) };
  },
});
const EXAMPLE = '{"n":1,"day":{"theme":"老城散步","slots":[{"name":"赤崁樓","time":"10:00–11:30","lat":22.9975,"lng":120.2025,"closedDays":"公休待確認"}]}}';
/** 讀出一天的資料。JSON 有傷就修；修完還是怪怪的（行程點變成一串字），就只撿完整的部分 */
function readDay(x: unknown): Day | undefined {
  const whole = (o: unknown) => isObj(o) && Array.isArray(o.slots) && o.slots.every(isObj);
  const o = typeof x === 'string' ? parse(x) ?? [repair(x)].find(whole) ?? salvageDay(x) : x;
  if (!isObj(o)) return;
  // slots 自己也可能是一串字
  const day = typeof o.slots === 'string' ? { ...o, slots: parse(o.slots) ?? salvageDay(`"slots":${o.slots}`)?.slots } : o;
  return Array.isArray(fit(day, DAY)?.slots) ? (loosen(day) as Day) : undefined;
}
const shapeOf = (s: Spec) => (typeof s === 'string' ? '一段文字' : Array.isArray(s) ? '一個陣列' : '一個物件');
const PLAIN = '你不熟的店只寫它賣什麼，不要編招牌菜、年份和排隊';
const MAX_SEARCH = 8, AGAIN = '剛才查過了，結果在前面，不用再查。接著用工具把行程寫下去。', NO_MAP = '地點查詢現在連不上，這一輪不用再查。座標先用你知道的值，接著用工具把行程寫下去。', NO_SKY = '天氣現在查不到，這一輪不用再查。先照那個月份平常的氣候排，接著用工具把行程寫下去。';

export function makeTools(turn: Turn, emit: { op(op: Op): void; source(url: string, title: string): void; /** 有帳本才有：把他講帳的原話交出去記，回傳有沒有聽懂 */ money?: (text: string) => Promise<boolean> }, atlas = checker(turn)) {
  let searched = 0, broke = 0, dark = false; const told = new Set<string>(), asked = new Set<string>(), hinted = new Set<number | string>();
  // 小模型常常同一個關鍵字一查再查。查過的直接擋掉；失敗的不算，可以重試
  const key = (q: string) => q.replace(/\s+/g, '').toLowerCase(), fresh = (q: string) => !asked.has(q) && !!asked.add(q);
  /** 工具回報後面附上接下來該做什麼 */
  const nudge = (r: object) => { const next = ('ERROR' in r ? '先把上面的 ERROR 修好。' : '') + turn.next; return next ? { ...(Array.isArray(r) ? { results: r } : r), NEXT: next } : r; };
  /** 套用、通知畫面，然後把檢核結果直接還給模型，讓它自己接著修 */
  const run = (...raw: Op[]) => settle(put(...raw), raw);
  const record = () => { const mark = atlas.mark(); for (const o of [...(mark ? [mark] : []), ...atlas.proven()]) if (turn.apply(o)) emit.op(o); };
  /** 查不到的跟模型說，附上可以換成什麼。同一天、同一塊只提醒一次，不然小模型會一直換來換去 */
  const unsure = async (at: number | string, lost: string[]) => {
    if (!lost.length || hinted.has(at)) return {}; hinted.add(at); const near = typeof at === 'number' ? turn.trip?.days[at - 1] : undefined, more: string[] = []; for (const x of lost.slice(0, 3)) { const s = await atlas.instead(x, near); if (s) more.push(`「${x}」${s}`); }
    return { PLACES: `查不到${lost.map(x => `「${x}」`).join('')}。名字寫錯就改正；可能只是前面多寫了地區，或國外的譯名不同，換成地圖上的名字再查一次；連你也不確定有沒有這個地方，就換成${more.length ? '下面真的有的，名字照抄' : '查得到的'}；確定有就留著，app 會請使用者先確認${more.length ? `。${more.join('。')}。${PLAIN}` : ''}` };
  };
  /** 寫一天：地點拿去地圖上對過，站跟站之間的步行、開車時間換成查到的，再檢核 */
  const day = async (op: Op & { n: number }, signal?: AbortSignal) => {
    const sorted = put(op); let n = Math.min(op.n, turn.trip!.days.length), old = turn.trip!.days[n - 1]; const seen = await atlas.day(old, signal); n = back(n, old, seen.day);
    record(); old = turn.trip!.days[n - 1]; const fix = old && (await timed(old, signal)); if (old) n = back(n, old, fix?.day); if (!n) return settle(sorted, [op]);
    const wish = turn.wishes(n).filter(s => !told.has(s)); wish.forEach(s => told.add(s)); // 他講的條件，這一天哪裡沒照做。同一句只講一次
    return { ...(await unsure(n, seen.lost)), ...(fix?.notes.length && { ROUTE: fix.notes }), ...(wish.length && { CONDITION: wish }), ...settle(sorted, [op]) };
  };
  /** 查到的寫回去。一次叫兩個工具，等的時候另一個可能插了一天、拿掉一天，所以先找它現在是第幾天，只換查到的那幾格。回它現在是第幾天，不在了是 0 */
  const back = (n: number, old: Day, now?: Day | null): number => {
    const was = marks(old, now ?? old), days = turn.trip!.days, i = find(days, n - 1, was); if (!isDay(days[i], was)) return 0; if (now) put({ set: 'day', n: i + 1, value: merge(days[i], now, was) }); return i + 1;
  };
  const put = (...raw: Op[]) => {
    let sorted = false;
    for (const op of raw.map(op => turn.guard(op))) { if (!turn.apply(op)) throw new Error('這個修改沒有套用，檢查 n 和資料格式：' + JSON.stringify(op).slice(0, 200)); emit.op(op); sorted ||= turn.sorted; }
    return sorted;
  };
  const settle = (sorted: boolean, ops: Op[]) => {
    const stamp = turn.stamp(); if (stamp) emit.op(stamp);
    const { errors, warnings: all } = turn.review;
    // 還沒輪到的先不提醒，免得小模型寫到一半跑去補別的
    const early = !ops.some(o => 'set' in o && (SECTIONS as readonly string[]).includes(o.set)) || turn.expect > (turn.trip?.days.length ?? 0);
    // 同一句提醒只講一次，不然小模型會一直回頭重寫同一天。錯誤每次都講
    const warnings = all.filter(w => !told.has(w) && !(early && /^沒寫 (?!openingHours)|^標題寫 \d|沒寫 preTrip\.entry|reminders 沒提到/.test(w))).slice(0, 6); warnings.forEach(w => told.add(w));
    const note = [sorted && '行程點已經依時間重新排好，交通方式如果因此不對再改', ops.some(o => 'insert' in o || 'remove' in o) && '後面幾天、待辦、還沒訂的票寫的日子和第幾天，已經一起換好了，不用再改一次'].filter(Boolean).join('。');
    return nudge({ ok: true, days: turn.trip!.days.length, ...(note && { NOTE: note }), ...(errors.length && { ERROR: errors }), ...(warnings.length && { WARNING: warnings }) });
  };
  return {
    set_trip: tool({
      description: '設定行程的基本資料。只寫要改的欄位。',
      inputSchema: lenient(z.object({
        title: z.string().optional().describe('地點和天數就好，例如 台南 3 天 2 夜'), destination: z.string().optional().describe('只寫地名，例如 台南'), startDate: date.optional(), dayCount: n.optional().describe('總天數，變小會砍掉後面的天'),
        timezone: z.string().optional().describe('出國才寫，IANA 名稱，例如 Europe/Paris。日本、韓國、香港可以省略'), theme: z.enum(engine.THEMES as [string, ...string[]]).optional(),
        startOver: z.boolean().optional().describe('換成完全不同的旅程時設 true，會清掉現有行程'),
      })),
      execute: ({ startOver, ...o }) => { if (o.destination) setTimeout(() => void atlas.warm().catch(() => {})); return run(...(startOver ? [{ reset: true } as Op] : []), ...Object.entries(o).filter(([, v]) => v !== undefined).map(([set, value]) => ({ set, value }) as Op)); },
    }),
    set_day: tool({ description: '寫入或取代第 n 天（從 1 開始）。會整天覆蓋，沒變的點也要寫回去。寫完會拿每個點的名字去地圖上對，步行、開車的時間也會換成查到的。', inputSchema: dayInput, execute: ({ n, day: value }, o) => day({ set: 'day', n, value }, o?.abortSignal) }),
    insert_day: tool({ description: '在第 n 天的位置插入新的一天，後面往後推，寫到的日子和第幾天會跟著換。', inputSchema: dayInput, execute: ({ n, day: value }, o) => day({ insert: 'day', n, value }, o?.abortSignal) }),
    remove_day: tool({ description: '刪掉第 n 天，後面往前遞補，寫到的日子和第幾天會跟著換。', inputSchema: lenient(z.object({ n })), execute: ({ n }) => run({ remove: 'day', n }) }),
    set_section: tool({
      description: '寫入行程的其中一塊，格式照資料契約。preTrip 行前須知、transport 交通票券、hotelAreas 住宿、budget 預算、reminders 待辦、tips 提醒、disclaimer 免責聲明。value 給 null 會刪掉。',
      inputSchema: lenient(z.object({ section: z.enum(SECTIONS), value: z.union([z.looseObject({}), z.array(z.any()), z.string(), z.null()]) })),
      execute: async ({ section, value }, o) => {
        // 救不回來就請模型重給，不能默默丟掉還回報成功
        if (value !== null && fit(value, engine.TRIP[section]) === undefined) throw new Error(`${section} 的 value 格式不對，要是${shapeOf(engine.TRIP[section])}，不要包成字串。照資料契約再給一次`);
        const r = run({ set: section, value }); if (section !== 'hotelAreas' || !value) return r;
        const lost = await atlas.hotels(o?.abortSignal); record(); return { ...(await unsure(section, lost)), ...r };
      },
    }),
    search_places: tool({
      description: '查地點的正確座標和地址（OpenStreetMap）。一次把同一天的點都放進來。前面加上城市比較準，例如「台南 赤崁樓」；國外的用當地文字查，例如「東京スカイツリー」「Siam Paragon」。',
      inputSchema: lenient(z.object({ queries: z.array(z.string()).min(1).max(12) })),
      execute: async ({ queries }, { abortSignal }) => {
        if (!config.nominatim || broke > 1) return NO_MAP; const out: Record<string, unknown> = {}; let ok = 0;
        for (const q of queries) {
          if (abortSignal?.aborted) break;
          const k = 'p:' + key(q); if (!fresh(k)) continue;
          const shop = await atlas.shop(q, abortSignal); if (shop) { ok++; turn.facts.set(q, `${shop.name} ${shop.lat},${shop.lng}`); out[q] = [{ name: shop.name, address: shop.address, lat: shop.lat, lng: shop.lng, type: shop.type }]; continue; }
          let why = ''; const all = atlas.tell(q, await locate(q, abortSignal).then(r => { ok++; return r; }, (e): Spot[] => { why = (e as Error).message; return []; })); if (all.length) { turn.facts.set(q, `${all[0].name} ${all[0].lat},${all[0].lng}`); out[q] = all.map(({ proof, ...x }) => ({ ...x, ...(proof?.hold && { NOTE: `觀光署的資料寫「${proof.hold[1]}」${part(proof.hold[1]) ? '' : '，他沒點名就別排'}` }) })); }
          else if (why) { asked.delete(k); out[q] = '查詢失敗：' + why; } else out[q] = '查不到。只放城市加地名，例如「台南 赤崁樓」，不要加營業時間這類的字；小店查不到就用同一條街上的地標';
        }
        // 小模型看到失敗會一查再查，慢的機器一次要好幾分鐘。整批失敗兩次就叫它往下寫
        if (!Object.keys(out).length) return AGAIN; broke = ok ? 0 : broke + 1; return broke > 1 ? NO_MAP : nudge(out);
      },
    }),
    ...(shopsOn() && { nearby_shops: tool({
      description: '從真的店家清單裡挑：某個地方附近的餐廳、咖啡甜點、酒吧、商店、住宿。店名沒把握、要換一家、他吃素或指定要吃什麼，就用它。只知道店真的有、在哪裡、賣哪一類，不知道好不好吃。',
      inputSchema: lenient(z.object({ near: z.string().describe('附近的地標，例如 赤崁樓'), kind: z.enum(KINDS), words: z.string().optional().describe('店名或種類裡要有的字，例如 牛肉湯、素食') })),
      execute: async ({ near, kind, words }, { abortSignal }) => {
        if (!fresh(`n:${key(near)}:${kind}:${key(words ?? '')}`)) return AGAIN; const at = await atlas.where(near, abortSignal); if (!at) return nudge({ NOTE: `找不到「${near}」在哪裡，換一個附近的景點再查` });
        const list = await atlas.near(at, kind, words); return nudge(list.length ? { shops: list.map(label), NOTE: PLAIN } : { NOTE: words ? `附近沒有店名或種類寫「${words}」的，換個字，或不要寫 words` : '附近沒有這一種' });
      },
    }) }),
    ...(config.weather && { get_weather: tool({
      description: '查某地某段日期的天氣。太遠的日期會回去年同期紀錄。',
      inputSchema: lenient(z.object({ lat: z.number(), lng: z.number(), startDate: date, days: z.number().int().min(1).max(16) })),
      execute: async ({ lat, lng, startDate, days }) => { const w = dark ? null : await getWeather(lat, lng, startDate, days).catch(e => { console.warn('[weather] ' + (e as Error).message); return null; }); if (!w) { dark = true; return NO_SKY; } turn.facts.set('天氣', w.summary); return nudge(w); },
    }) }),
    ...(emit.money && { ledger: tool({
      description: '記帳。使用者說他付了多少、要分帳，或問花了多少、誰欠誰的時候用，text 放他說的原話，不要改寫。行程的預算和票價不算。', inputSchema: lenient(z.object({ text: z.string().min(1).max(300) })),
      execute: async ({ text }) => ((await emit.money!(text)) ? { ok: true, NOTE: '已經記好，結果顯示在畫面上了。不用再說一次金額' } : { ok: false, NOTE: '沒聽懂。請他換個說法，或到記帳頁按「記一筆」' }),
    }) }),
    suggest_replies: tool({
      description: '給使用者可以一鍵送出的下一句話。', inputSchema: lenient(z.object({ replies: z.array(z.string()).min(1).max(4).describe('每個 12 字內') })),
      execute: ({ replies }) => { emit.op(turn.guard({ chips: replies })); return { ok: true }; },
    }),
    ...(canSearch && {
      web_search: tool({
        description: '上網搜尋，回傳標題、網址和摘要。查營業時間、公休、停業、預約、當季活動。', inputSchema: lenient(z.object({ query: z.string() })),
        execute: async ({ query }, { abortSignal }) => {
          const k = 'w:' + key(query); if (!fresh(k)) return AGAIN;
          if (++searched > MAX_SEARCH) return `這一輪已經查了 ${MAX_SEARCH} 次，先用手上的資料把行程寫完。沒查到的在對話裡提醒使用者出發前確認。`;
          const hits = await webSearch(query, abortSignal).catch(e => { asked.delete(k); throw e; });
          atlas.learn(hits); hits.filter(h => /^https?:\/\//i.test(h.url)).slice(0, 3).forEach(h => emit.source(h.url, h.title)); return nudge(hits);
        },
      }),
    }),
  };
}

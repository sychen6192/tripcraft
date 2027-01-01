import { config } from './config.ts';
import { spaced } from './polite.ts';
import { engine } from '../shared/engine.ts';
import { inWords } from '../shared/hours.ts';
import type { Proof, Veg, Wheel } from '../shared/proof.ts';
import { todayISO } from '../shared/trip.ts';

export interface Place { name: string; address: string; lat: number; lng: number; type: string; openingHours?: string; closedDays?: string }
/** 對名字用的，多帶幾樣：其他叫法（英文、舊名），它佔的範圍 [南, 北, 西, 東]，是不是一條路，是不是一個城市、一區這種地名，地圖上原本怎麼寫營業時間，是地圖上的哪一個（way/123），是不是沒有門的地方，輪椅進不進得去、有沒有素的，哪天查的 */
export interface Spot extends Omit<Place, 'openingHours' | 'closedDays'> { also: string[]; box?: [number, number, number, number]; road?: true; area?: true; hours?: string; ref?: string; free?: true; wheel?: Wheel; veg?: Veg; on?: string }
export interface Pt { lat: number; lng: number }
const UA = `tripcraft/0.1 (${config.contact})`;
/** 查過的先記著，也記哪天查的：地圖會改，一個禮拜以前的再查一次；畫面上「3/5 跟地圖對過」寫的是真的去查的那天，不是從這裡拿出來的那天 */
const cache = new Map<string, { on: string; spots: Spot[] }>(), FRESH = 7;
/** 測試用：忘掉查過的 */
export const forget = () => cache.clear();
// Nominatim 公用站的規矩：每秒最多一次、要帶可辨識的 User-Agent
const turn = spaced(config.nominatim);

// 小模型常把「營業時間」「必吃」一起丟進來，地點資料庫裡當然找不到
const NOISE = /營業時間|開賣時間|公休日?|菜單|門票|票價|必吃|推薦|美食|小吃|20\d\d年?/g;
const M = 111_320;
/** 兩個地方差幾公尺 */
export const meters = (a: Pt, b: Pt) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * M;
/** 寫的位置在那個地方的範圍裡（外面多留三百公尺）就算對。公園、老街、湖這種大地方才不會被搬到正中央；一條路在地圖上切成好幾段，留到一公里 */
export const inside = (p: Pt, { box, lat, lng, road }: Spot) => { const [s, n, w, e] = box ?? [lat, lat, lng, lng], out = road ? 0.01 : 0.003; return p.lat > s - out && p.lat < n + out && p.lng > w - out && p.lng < e + out; };
/** 借了旁邊那個地方的名字：站牌、停車場、租腳踏車的。腳踏車站也叫「國立臺灣美術館」，寫著 24 小時 */
export const BORROWED = /^(?:bus_stop|platform|stop_position|subway_entrance|bicycle_(?:rental|parking)|motorcycle_parking|parking(?:_\w+)?|toilets|taxi|charging_station|car_rental|atm|vending_machine|board)$/;
/** 街、山、海邊、公園，本來就沒有幾點關。公車站、山洞、溫泉不算 */
const OPEN = /^(?:highway\/(?:pedestrian|living_street|residential|unclassified|service|primary|secondary|tertiary|trunk|road|footway|path|track|steps|cycleway)|natural\/(?!cave|hot_spring)\w+|waterway\/\w+|place\/(?!house)\w+|boundary\/\w+|bridge\/\w+|leisure\/(?:park|nature_reserve|playground)|tourism\/(?:viewpoint|artwork)|man_made\/(?:bridge|pier|breakwater))$/;
/** 地圖上寫的輪椅、素食。「專用」也是進得去；全素的店，吃蛋奶素的也能吃。沒寫、寫別的就當不知道 */
const access = (x: Record<string, unknown> = {}): { wheel?: Wheel; veg?: Veg } => {
  const w = String(x.wheelchair ?? ''), green = (k: string) => String(x[`diet:${k}`] ?? ''), wheel = w === 'designated' ? 'yes' : ['yes', 'limited', 'no'].find(k => k === w), veg = ['vegetarian', 'vegan'].some(k => green(k) === 'only') ? 'only' : ['vegetarian', 'vegan'].some(k => green(k) === 'yes') ? 'yes' : green('vegetarian') === 'no' ? 'no' : undefined;
  return { ...(wheel && { wheel: wheel as Wheel }), ...(veg && { veg }) };
};
/** near 有給就只找那附近，名字後面不用再加城市。wide 是往外幾度：平常三十幾公里，知道在哪的時候兩公里就夠。later 是可以排在後面的 */
export async function locate(raw: string, signal?: AbortSignal, near?: Pt, later = false, wide = 0.35): Promise<Spot[]> {
  if (!config.nominatim) return [];
  const q = raw.replace(NOISE, ' ').replace(/\s+/g, ' ').trim() || raw.trim(), unit = wide < 0.1 ? 100 : 10, at = near && [near.lat, near.lng].map(x => Math.round(x * unit) / unit), key = q.toLowerCase() + (at ? `@${at}~${wide}` : ''), had = cache.get(key), on = todayISO();
  if (had && Math.abs(engine.daysBetween(had.on, on)) < FRESH) return had.spots;
  return turn(async () => {
    const box = at && { viewbox: [at[1] - wide, at[0] + wide, at[1] + wide, at[0] - wide].map(x => x.toFixed(2)).join(','), bounded: '1' };
    const u = `${config.nominatim}/search?` + new URLSearchParams({ q, format: 'jsonv2', limit: '3', extratags: '1', namedetails: '1', 'accept-language': 'zh-TW,zh,en', ...box });
    const timeout = AbortSignal.timeout(10_000);
    const r = await fetch(u, { headers: { 'user-agent': UA }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!r.ok) throw new Error('地點查詢失敗 HTTP ' + r.status);
    const out = ((await r.json()) as any[]).map((p): Spot => ({
      name: p.name || String(p.display_name).split(',')[0], address: p.display_name, lat: +(+p.lat).toFixed(5), lng: +(+p.lon).toFixed(5), type: p.type,
      ...(p.extratags?.opening_hours ? { hours: String(p.extratags.opening_hours) } : OPEN.test(`${p.category}/${p.type}`) && { free: true as const }), ...(/^(?:node|way|relation)$/.test(p.osm_type) && Number.isInteger(p.osm_id) && { ref: `${p.osm_type}/${p.osm_id}` }),
      also: [...new Set(Object.values(p.namedetails ?? {}).flatMap(x => String(x).split(/\s*[;；]\s*/)).filter(Boolean))], ...(p.boundingbox?.length === 4 && { box: p.boundingbox.map(Number) }), ...(p.category === 'highway' && { road: true as const }), ...(/^(?:place|boundary)$/.test(p.category) && { area: true as const }), ...access(p.extratags ?? undefined), on,
    }));
    if (cache.size > 2000) cache.clear();
    cache.set(key, { on, spots: out });
    return out;
  }, signal, later);
}
/** 給模型和畫面看的：不用帶那幾樣，營業時間換成中文。on 是哪天要去，分季節的只講那一季 */
export const lean = ({ also, box, road, area, hours, ref, free, wheel, veg, on: _, ...p }: Spot, on?: string): Place => ({ ...p, ...inWords(hours, on) });
/** 營業時間是從哪裡看來的，記在行程上，見 shared/proof.ts。看不懂的寫法當作沒寫 */
export const proofOf = ({ hours, ref, free, wheel, veg, on = todayISO() }: Spot): Proof | undefined => { const w = inWords(hours); return ref ? { from: 'osm', on, ...((w.openingHours || w.closedDays) && { hours: hours!.trim() }), ref, ...(free && { free }), ...(wheel && { wheel }), ...(veg && { veg }) } : undefined; };
/** 使用者在畫面上自己查的 */
export const searchPlace = async (raw: string, signal?: AbortSignal, on?: string): Promise<(Place & { proof?: Proof })[]> => (await locate(raw, signal, undefined, true)).map(p => { const proof = proofOf(p); return { ...lean(p, on), ...(proof && { proof }) }; });

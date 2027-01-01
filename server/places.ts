import { config } from './config.ts';
import { spaced } from './polite.ts';
import { inWords } from '../shared/hours.ts';

export interface Place { name: string; address: string; lat: number; lng: number; type: string; openingHours?: string; closedDays?: string }
/** 對名字用的，多帶幾樣：其他叫法（英文、舊名），它佔的範圍 [南, 北, 西, 東]，是不是一條路，地圖上原本怎麼寫營業時間 */
export interface Spot extends Omit<Place, 'openingHours' | 'closedDays'> { also: string[]; box?: [number, number, number, number]; road?: true; hours?: string }
export interface Pt { lat: number; lng: number }
const UA = `tripcraft/0.1 (${config.contact})`;
const cache = new Map<string, Spot[]>();
// Nominatim 公用站的規矩：每秒最多一次、要帶可辨識的 User-Agent
const turn = spaced(config.nominatim);

// 小模型常把「營業時間」「必吃」一起丟進來，地點資料庫裡當然找不到
const NOISE = /營業時間|開賣時間|公休日?|菜單|門票|票價|必吃|推薦|美食|小吃|20\d\d年?/g;
/** near 有給就只找那附近（三十幾公里內），名字後面不用再加城市。later 是可以排在後面的 */
export async function locate(raw: string, signal?: AbortSignal, near?: Pt, later = false): Promise<Spot[]> {
  if (!config.nominatim) return [];
  const q = raw.replace(NOISE, ' ').replace(/\s+/g, ' ').trim() || raw.trim(), at = near && [near.lat, near.lng].map(x => Math.round(x * 10) / 10), key = q.toLowerCase() + (at ? '@' + at : ''), hit = cache.get(key);
  if (hit) return hit;
  return turn(async () => {
    const box = at && { viewbox: [at[1] - 0.35, at[0] + 0.35, at[1] + 0.35, at[0] - 0.35].map(x => x.toFixed(2)).join(','), bounded: '1' };
    const u = `${config.nominatim}/search?` + new URLSearchParams({ q, format: 'jsonv2', limit: '3', extratags: '1', namedetails: '1', 'accept-language': 'zh-TW,zh,en', ...box });
    const timeout = AbortSignal.timeout(10_000);
    const r = await fetch(u, { headers: { 'user-agent': UA }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!r.ok) throw new Error('地點查詢失敗 HTTP ' + r.status);
    const out = ((await r.json()) as any[]).map((p): Spot => ({
      name: p.name || String(p.display_name).split(',')[0], address: p.display_name, lat: +(+p.lat).toFixed(5), lng: +(+p.lon).toFixed(5), type: p.type,
      ...(p.extratags?.opening_hours && { hours: String(p.extratags.opening_hours) }),
      also: [...new Set(Object.values(p.namedetails ?? {}).map(String))], ...(p.boundingbox?.length === 4 && { box: p.boundingbox.map(Number) }), ...(p.category === 'highway' && { road: true as const }),
    }));
    if (cache.size > 2000) cache.clear();
    cache.set(key, out);
    return out;
  }, signal, later);
}
/** 給模型和畫面看的：不用帶那幾樣，營業時間換成中文。on 是哪天要去，分季節的只講那一季 */
export const lean = ({ also, box, road, hours, ...p }: Spot, on?: string): Place => ({ ...p, ...inWords(hours, on) });
/** 使用者在畫面上自己查的 */
export const searchPlace = async (raw: string, signal?: AbortSignal, on?: string) => (await locate(raw, signal, undefined, true)).map(p => lean(p, on));

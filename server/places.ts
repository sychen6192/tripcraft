import { config } from './config.ts';

export interface Place { name: string; address: string; lat: number; lng: number; type: string; openingHours?: string }
const UA = `tripcraft/0.1 (${config.contact})`;
const cache = new Map<string, Place[]>();
let gate: Promise<unknown> = Promise.resolve();
// Nominatim 公用站的規矩：每秒最多一次、要帶可辨識的 User-Agent。自架的站也照走，慢一點但不會被擋
const turn = <T>(f: () => Promise<T>): Promise<T> => { const p = gate.then(f, f); gate = p.catch(() => {}).then(() => new Promise(r => setTimeout(r, 1100))); return p; };

// 小模型常把「營業時間」「必吃」一起丟進來，地點資料庫裡當然找不到
const NOISE = /營業時間|開賣時間|公休日?|菜單|門票|票價|必吃|推薦|美食|小吃|20\d\d年?/g;
export async function searchPlace(raw: string, signal?: AbortSignal): Promise<Place[]> {
  const q = raw.replace(NOISE, ' ').replace(/\s+/g, ' ').trim() || raw.trim(), key = q.toLowerCase(), hit = cache.get(key);
  if (hit) return hit;
  return turn(async () => {
    const u = `${config.nominatim}/search?` + new URLSearchParams({ q, format: 'jsonv2', limit: '3', extratags: '1', 'accept-language': 'zh-TW,zh,en' });
    const timeout = AbortSignal.timeout(10_000);
    const r = await fetch(u, { headers: { 'user-agent': UA }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!r.ok) throw new Error('地點查詢失敗 HTTP ' + r.status);
    const out = ((await r.json()) as any[]).map(p => ({
      name: p.name || String(p.display_name).split(',')[0], address: p.display_name, lat: +(+p.lat).toFixed(5), lng: +(+p.lon).toFixed(5), type: p.type,
      ...(p.extratags?.opening_hours && { openingHours: p.extratags.opening_hours }),
    }));
    if (cache.size > 2000) cache.clear();
    cache.set(key, out);
    return out;
  });
}

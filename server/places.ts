import { config } from './config.ts';

export interface Place { name: string; address: string; lat: number; lng: number; type: string; openingHours?: string }
const UA = `tripcraft/0.1 (${config.contact})`;
const cache = new Map<string, Place[]>();
let gate: Promise<unknown> = Promise.resolve();
// Nominatim 公用站的規矩：每秒最多一次、要帶可辨識的 User-Agent。自架的站也照走，慢一點但不會被擋
const turn = <T>(f: () => Promise<T>): Promise<T> => { const p = gate.then(f, f); gate = p.catch(() => {}).then(() => new Promise(r => setTimeout(r, 1100))); return p; };

export async function searchPlace(q: string, signal?: AbortSignal): Promise<Place[]> {
  const key = q.trim().toLowerCase(), hit = cache.get(key);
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

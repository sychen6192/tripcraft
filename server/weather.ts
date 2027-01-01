import { cellOf, wetOf, type Sky, type SkyDay } from '../shared/sky.ts';
import { addDays } from '../shared/trip.ts';
import { config } from './config.ts';

type At = typeof config.weather;
/** 問天氣服務（Open-Meteo）。付費版的網址前面多了 customer-，自架的兩種都在同一台 */
async function ask(how: 'forecast' | 'archive', cell: string, q: Record<string, string>, at: At): Promise<SkyDay[]> {
  const [latitude, longitude] = cell.split(','), host = `${at?.url ?? `https://${at?.key ? 'customer-' : ''}${how === 'forecast' ? 'api' : 'archive-api'}.open-meteo.com`}/v1/${how}`;
  const r = await fetch(`${host}?` + new URLSearchParams({ latitude, longitude, timezone: 'auto', ...q, ...(at?.key && { apikey: at.key }) }), { signal: AbortSignal.timeout(10_000) }); if (!r.ok) throw new Error('天氣查詢失敗 HTTP ' + r.status);
  const j = (await r.json()) as any, d = j.daily, num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  // 那邊的機率寫在一個小時的尾巴：15:00 那一格講的是兩點到三點
  const hours = new Map<string, number | null>(((j.hourly?.time ?? []) as string[]).map((t, i) => [t, num(j.hourly.precipitation_probability?.[i])])), rain = (date: string, h: number) => hours.get(h < 23 ? `${date}T${String(h + 1).padStart(2, '0')}:00` : `${addDays(date, 1)}T00:00`) ?? null;
  return (d.time as string[]).flatMap((date, i) => { const hi = num(d.temperature_2m_max[i]), lo = num(d.temperature_2m_min[i]); return hi === null || lo === null ? [] : [{ date, hi: Math.round(hi), lo: Math.round(lo), mm: num(d.precipitation_sum?.[i]) ?? 0, rain: hours.size ? Array.from({ length: 24 }, (_, h) => rain(date, h)) : [], gust: num(d.wind_gusts_10m_max?.[i]) }]; });
}

const DAILY = 'temperature_2m_max,temperature_2m_min,precipitation_sum';
/** 預報三個小時內問過就用剛才的；連不上就先休息五分鐘。時鐘調過的，往前往後都算 */
const FRESH = 3 * 3600_000, REST = 300_000, held = new Map<string, { at: number; got: Promise<Sky> }>(); let broke = -Infinity;
/** 剛才沒有回應，先不打出去 */
export const resting = (now = Date.now()) => Math.abs(now - broke) < REST;
/** 這一格剛問過，不用再打出去 */
export const fresh = (cell: string, now = Date.now()) => Math.abs(now - (held.get(cell)?.at ?? -Infinity)) < FRESH;
/** 一格十六天的預報。沒得查就丟錯 */
export function forecast(cell: string, now = Date.now(), at: At = config.weather): Promise<Sky> {
  const had = held.get(cell); if (had && fresh(cell, now)) return had.got; if (resting(now)) return Promise.reject(new Error('天氣服務剛才沒有回應'));
  const got = ask('forecast', cell, { forecast_days: '16', daily: DAILY + ',wind_gusts_10m_max', hourly: 'precipitation_probability' }, at).then(days => ({ at: now, days }));
  held.delete(cell); held.set(cell, { at: now, got }); if (held.size > 2000) held.delete(held.keys().next().value!);
  got.catch(() => { broke = now; if (held.get(cell)?.got === got) held.delete(cell); }); return got;
}

const avg = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
/** 給 AI 排行程用的。十六天內是預報，更遠就給去年同期的實際紀錄當參考 */
export async function getWeather(lat: number, lng: number, start: string, days: number, today = new Date().toISOString().slice(0, 10), at: At = config.weather) {
  const end = addDays(start, days - 1), near = end <= addDays(today, 15) && start >= today, cell = cellOf(lat, lng);
  const list = near ? (await forecast(cell, undefined, at)).days.filter(d => d.date >= start && d.date <= end) : (await ask('archive', cell, { start_date: addDays(start, -364), end_date: addDays(end, -364), daily: DAILY }, at)).map(d => ({ ...d, date: addDays(d.date, 364) })); if (!list.length) throw new Error('天氣服務沒有那幾天');
  return {
    kind: near ? '天氣預報' : '去年同期紀錄，僅供參考', summary: `高溫約 ${avg(list.map(d => d.hi))}°C、低溫約 ${avg(list.map(d => d.lo))}°C，${list.length} 天裡 ${list.filter(d => d.mm >= 1).length} 天有雨`,
    daily: list.map(d => ({ date: d.date, high: d.hi, low: d.lo, rainMm: d.mm, ...(wetOf(d) && { rain: wetOf(d) }) })),
  };
}

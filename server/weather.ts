import { addDays } from '../shared/trip.ts';
import { config } from './config.ts';

const DAILY = 'temperature_2m_max,temperature_2m_min,precipitation_sum';
const avg = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
/** 16 天內給預報，更遠就給去年同期的實際紀錄當參考。Open-Meteo 的付費版網址前面多了 customer-，自架的兩種都在同一台 */
export async function getWeather(lat: number, lng: number, start: string, days: number, today = new Date().toISOString().slice(0, 10), at = config.weather) {
  const end = addDays(start, days - 1), forecast = end <= addDays(today, 15) && start >= today;
  const [a, b] = forecast ? [start, end] : [addDays(start, -364), addDays(end, -364)];
  const host = `${at?.url ?? `https://${at?.key ? 'customer-' : ''}${forecast ? 'api' : 'archive-api'}.open-meteo.com`}/v1/${forecast ? 'forecast' : 'archive'}`;
  const r = await fetch(`${host}?` + new URLSearchParams({ latitude: String(lat), longitude: String(lng), start_date: a, end_date: b, daily: DAILY, timezone: 'auto', ...(at?.key && { apikey: at.key }) }), { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error('天氣查詢失敗 HTTP ' + r.status);
  const d = ((await r.json()) as any).daily, hi = d.temperature_2m_max as number[], lo = d.temperature_2m_min as number[], rain = d.precipitation_sum as number[];
  return {
    kind: forecast ? '天氣預報' : '去年同期紀錄，僅供參考', summary: `高溫約 ${avg(hi)}°C、低溫約 ${avg(lo)}°C，${days} 天裡 ${rain.filter(x => x >= 1).length} 天有雨`,
    daily: hi.map((h, i) => ({ date: addDays(start, i), high: Math.round(h), low: Math.round(lo[i]), rainMm: rain[i] })),
  };
}

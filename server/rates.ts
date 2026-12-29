// 匯率：Frankfurter，免費、不用金鑰，彙整各國央行每天公布的參考價。只送出幣別，不送金額。
import { BASE } from '../shared/money.ts';
import { config } from './config.ts';

export interface Quote { rate: number; /** 是哪一天的 */ date: string }
const cache = new Map<string, Quote & { day: string }>(), asking = new Map<string, Promise<Quote | null>>();
let rest = 0;
/** 1 外幣是幾元台幣。一天問一次；問不到就給上次的，都沒有才是 null */
export function rateOf(cur: string): Promise<Quote | null> {
  const day = new Date().toISOString().slice(0, 10), had = cache.get(cur); if (had?.day === day || !config.rates || Date.now() < rest) return Promise.resolve(had ?? null);
  const now = asking.get(cur) ?? (async () => {
    const r = await fetch(`${config.rates}/v2/rate/${cur}/${BASE}`, { headers: { 'user-agent': `tripcraft/1.0 (${config.contact})` }, signal: AbortSignal.timeout(6000) });
    if (r.status === 422 || r.status === 404) return null; // 沒有這個幣別
    const j = (await r.json()) as { rate?: number; date?: string }; if (!r.ok || typeof j.rate !== 'number' || !(j.rate > 0)) throw new Error('HTTP ' + r.status);
    const q = { rate: j.rate, date: String(j.date ?? day), day }; cache.set(cur, q); return q;
  })().catch(e => { rest = Date.now() + 60_000; console.warn('[rate] 匯率查詢沒有回應：' + (e as Error).message); return had ?? null; }).finally(() => asking.delete(cur));
  asking.set(cur, now); return now;
}

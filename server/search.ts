import { config } from './config.ts';

export interface Hit { title: string; url: string; snippet: string }
// 查到的東西整輪都留在 context 裡，一次 1K token 上下，32K 的模型才查得了好幾次
const cut = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);
const hit = (x: any): Hit => ({ title: cut(x.title, 120), url: x.url, snippet: cut(x.content, 300) });
/** 地端模型沒有內建搜尋，這裡補上：自架 SearXNG（免費）或 Tavily。兩個都沒設就不會出現這個工具 */
export async function webSearch(q: string, signal?: AbortSignal): Promise<Hit[]> {
  const timeout = AbortSignal.timeout(15_000), sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
  if (config.searxng) {
    const r = await fetch(`${config.searxng}/search?` + new URLSearchParams({ q, format: 'json', language: 'zh-TW' }), { signal: sig });
    if (!r.ok) throw new Error(r.status === 403 ? 'SearXNG 沒有開放 JSON 格式，settings.yml 的 search.formats 要加 json' : 'SearXNG HTTP ' + r.status);
    return (((await r.json()) as any).results ?? []).slice(0, 5).map(hit);
  }
  const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + config.tavily }, body: JSON.stringify({ query: q, max_results: 5 }), signal: sig });
  if (!r.ok) throw new Error('Tavily HTTP ' + r.status);
  return (((await r.json()) as any).results ?? []).slice(0, 5).map(hit);
}

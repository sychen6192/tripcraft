// 假的店家資料站：清單和檔案的樣子跟真的一樣，只是檔案只有台南一塊、大阪一塊（真的資料挑出來的，見 THIRD_PARTY_NOTICES.md）。
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export const FILE = readFileSync(new URL('./fixtures/places.parquet', import.meta.url)), TAINAN = { lat: 22.9975, lng: 120.2025 }, OSAKA = { lat: 34.6687, lng: 135.5013 };
const KEY = (v: string) => `release/${v}/theme=places/type=place/part-00000.parquet`;
export async function shopSite(port = 0) {
  const site = { url: '', releases: ['2026-11-18.0', '2026-12-16.0'], broken: 'no' as 'no' | 'down' | 'garbage', asked: [] as string[], /** 一塊要等幾毫秒 */ wait: 0, now: 0, /** 同時最多抓幾塊 */ most: 0, close: () => void server.close() };
  const server = createServer(async (q, r) => {
    const u = new URL(q.url!, 'http://x'), prefix = u.searchParams.get('prefix'), key = decodeURIComponent(u.pathname.slice(1)); site.asked.push(prefix ?? `${key} ${q.headers.range}`); if (site.broken === 'down') return void r.writeHead(503).end();
    if (q.headers.range && site.wait) { site.most = Math.max(site.most, ++site.now); await new Promise(ok => setTimeout(ok, site.wait)); site.now--; }
    if (prefix !== null) return void r.end(u.searchParams.has('delimiter') ? `<X><Prefix>release/</Prefix>${site.releases.map(v => `<CommonPrefixes><Prefix>release/${v}/</Prefix></CommonPrefixes>`).join('')}</X>` : `<X>${site.releases.filter(v => prefix.includes(v)).map(v => `<Contents><Key>${KEY(v)}</Key><LastModified>x</LastModified><Size>${FILE.length}</Size></Contents>`).join('')}</X>`);
    if (!site.releases.some(v => key === KEY(v))) return void r.writeHead(404).end(); const [, a, b] = /bytes=(\d+)-(\d+)/.exec(q.headers.range ?? '') ?? [, 0, FILE.length - 1]; r.writeHead(206).end(site.broken === 'garbage' ? Buffer.alloc(+b! - +a! + 1, 7) : FILE.subarray(+a!, +b! + 1));
  });
  await new Promise<void>(ok => server.listen(port, '127.0.0.1', ok)); site.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; return site;
}

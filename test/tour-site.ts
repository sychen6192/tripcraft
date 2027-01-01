// 假的觀光署資料站：壓縮檔的樣子、欄位跟真的一樣，裡面只有測試要的那幾個景點。
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crc32, deflateRawSync } from 'node:zlib';

/** 一筆景點，照官方的欄位 */
export const spot = (AttractionName: string, [PositionLat, PositionLon]: [number, number], more: Record<string, unknown> = {}) => ({ AttractionID: 'Attraction_315080000H_' + AttractionName, AttractionName, AlternateNames: [], PositionLat, PositionLon, PostalAddress: { City: '臺南市', Town: '中西區' }, ServiceTimeInfo: '', ServiceStatus: 1, Remarks: '', Description: '', WebsiteURL: '', UpdateTime: '2026-12-30T10:00:00+08:00', ...more });
/** 壓成 zip */
export function zipped(files: Record<string, string>): Buffer {
  const body: Buffer[] = [], list: Buffer[] = []; let at = 0; for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), n = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46), sum = crc32(raw); h.writeUInt32LE(0x04034b50, 0); c.writeUInt32LE(0x02014b50, 0);
    for (const [b, k] of [[h, 4], [c, 6]] as const) { b.writeUInt16LE(20, k); b.writeUInt16LE(8, k + 4); b.writeUInt32LE(sum, k + 10); b.writeUInt32LE(data.length, k + 14); b.writeUInt32LE(raw.length, k + 18); b.writeUInt16LE(n.length, k + 22); } c.writeUInt32LE(at, 42); body.push(h, n, data); list.push(c, n); at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22), count = Object.keys(files).length; end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16); return Buffer.concat([...body, dir, end]);
}
export async function tourSite(rows: object[] = [], port = 0) {
  const site = { url: '', rows, times: [] as object[], /** 什麼時候出的 */ when: 'Wed, 30 Dec 2026 06:30:17 GMT', broken: '' as '' | 'down' | 'garbage' | 'other', /** 每次問的時候說手上那份是什麼時候的 */ asked: [] as (string | undefined)[], close: () => void server.close() };
  const server = createServer((q, r) => {
    site.asked.push(q.headers['if-modified-since'] as string | undefined); if (site.broken === 'down') return void r.writeHead(503).end(); if (site.broken === 'garbage') return void r.end('<html>系統維護中</html>'); if (site.broken === 'other') return void r.end(zipped({ 'AttractionList.json': '{"Attractions":[]}', 'AttractionServiceTimeList.json': '{"AttractionServiceTimes":[]}' }));
    if (q.headers['if-modified-since'] === site.when) return void r.writeHead(304).end();
    r.writeHead(200, { 'last-modified': site.when }).end(zipped({ 'AttractionList.json': '\uFEFF' + JSON.stringify({ UpdateTime: site.when, Attractions: site.rows }), 'AttractionServiceTimeList.json': '\uFEFF' + JSON.stringify({ AttractionServiceTimes: site.times }), 'AttractionList.csv': 'x' }));
  });
  await new Promise<void>(ok => server.listen(port, '127.0.0.1', ok)); site.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/Attraction-json.zip`; return site;
}

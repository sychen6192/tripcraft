// 自己架的模型多半一次只能服務一個人。後面的排隊，並且告訴他前面還有幾個；每人每天的次數上限也在這裡。
import type { HonoRequest } from 'hono';
import { todayISO } from '../shared/trip.ts';
import type { DB } from './db.ts';

/** most：最多幾個人在後面等。再排下去也要等上半小時，不如請他晚點來 */
export function makeGate(size: number, most = size * 10) {
  let on = 0; const line: { go(): void; tell(ahead: number): void }[] = [];
  const next = () => { while (on < size && line.length) { on++; line.shift()!.go(); } line.forEach((x, i) => x.tell(i + 1)); };
  /** 輪到了才回來，回傳的函式是「我好了」。中途取消就離開隊伍 */
  return Object.assign(async (tell: (ahead: number) => void, signal?: AbortSignal): Promise<() => void> => {
    let done = false; const leave = () => { if (!done) { done = true; on--; next(); } };
    if (!size) return () => {};
    if (on < size && !line.length) { on++; return leave; }
    await new Promise<void>((ok, no) => {
      const me = { go: () => { signal?.removeEventListener('abort', quit); ok(); }, tell };
      const quit = () => { const i = line.indexOf(me); if (i >= 0) line.splice(i, 1); line.forEach((x, k) => x.tell(k + 1)); no(new Error('aborted')); };
      if (signal?.aborted) return no(new Error('aborted'));
      signal?.addEventListener('abort', quit, { once: true }); line.push(me); tell(line.length);
    });
    return leave;
  }, { full: () => size > 0 && line.length >= most });
}
/** 刪掉帳號再開一個，今天用掉的次數要接著算，不然刪一次就多一份。刪的時候記在信箱的指紋底下（auth.ts 的 boxOf），過了今天就刪 */
export function moveUse(db: DB, from: string, to: string, day = todayISO()) { db.prepare('update or ignore used set who=? where who=? and day=?').run(to, from, day); db.prepare('delete from used where who=?').run(from); }
/** 用不到的就不留：沒登入的人記的是 IP、刪掉帳號的記的是信箱的指紋，過了那天就刪；登入的人留一年；登入信過期了，信箱也不用留；刪掉的行程只剩代號，一年多沒打開的裝置才用得到 */
export function fade(db: DB, day = todayISO()) { db.prepare("delete from used where (day<?1 and (who like 'ip:%' or who like 'box:%')) or day<date(?1,'-1 year')").run(day); db.prepare('delete from login where until<?').run(Date.now()); db.prepare('delete from gone where at<?').run(Date.now() - 400 * 86400_000); }
/** 今天還有沒有額度；有的話順便記一次。limit 是 0 就不限制，但還是會記 */
export function spend(db: DB, who: string, limit: number, day = todayISO()): boolean {
  const had = Number(db.prepare('select n from used where who=? and day=?').get(who, day)?.n ?? 0); if (limit && had >= limit) return false;
  db.prepare('insert into used (who, day, n) values (?,?,1) on conflict do update set n=n+1').run(who, day); return true;
}
/** 整個網站加起來的，也記在同一張表，名字用這個 */
export const ALL = 'all';
/** 整個網站今天的額度用完了沒。次數和 token 哪個先到都算，0 是不限制 */
export function dry(db: DB, total: number, tokens: number, day = todayISO()): boolean {
  const x = db.prepare('select n, read+wrote as t from used where who=? and day=?').get(ALL, day); return !!x && ((total > 0 && Number(x.n) >= total) || (tokens > 0 && Number(x.t) >= tokens));
}
/** 沒寫出東西就不算他用掉一次 */
export function refund(db: DB, who: string, day: string) { for (const x of [who, ALL]) db.prepare('update used set n=n-1 where who=? and day=? and n>0').run(x, day); }
/** 用掉多少 token。雲端模型照這個收錢 */
export function tally(db: DB, who: string, day: string, read: number, wrote: number) { for (const x of [who, ALL]) db.prepare('update used set read=read+?, wrote=wrote+? where who=? and day=?').run(read, wrote, x, day); }
/** 一戶的 IPv6 是一整段，常常有兩百多個 /64，換個尾巴、換一段又是一個新的，所以只看前 56 位；IPv4 照原樣 */
export function netOf(ip: string): string {
  const v4 = /(?:^|:)(\d+(?:\.\d+){3})$/.exec(ip)?.[1]; if (v4 || !ip.includes(':')) return v4 ?? ip;
  const [a, b] = ip.split('%')[0].split('::'), head = a ? a.split(':') : [], tail = b ? b.split(':') : [], gap = b === undefined ? 0 : 8 - head.length - tail.length;
  return [...head, ...Array<string>(Math.max(0, gap)).fill('0'), ...tail].slice(0, 4).map((x, i) => ((parseInt(x, 16) || 0) & (i === 3 ? 0xff00 : 0xffff)).toString(16)).join(':') + '::';
}
/** 送來的東西有多重：五萬個字算一次。拆開一份 1 MB 的垃圾要幾十毫秒，只數次數的話，幾個人一直送就能把主機佔滿 */
export const heft = (size: number) => Math.max(1, Math.ceil(size / 50_000) || 1);
/** 送太多了 */
export const OVER = Symbol('送太多了');
/** 收下送來的 JSON，讀不成就是 null。count 記幾次，回大於 0 就是太多了。沒說多大的（有的反向代理會拿掉那一行）先算一次，收完再照真的補：一律當成最重的，用那種代理的人一分鐘只講得了一句話 */
export async function take(r: HonoRequest, count: (n: number) => number): Promise<unknown> {
  const said = r.header('content-length'); if (count(heft(Number(said)))) return OVER; const text = await r.text().catch(() => ''), rest = said === undefined ? heft(text.length) - 1 : 0;
  if (rest && count(rest)) return OVER; try { return JSON.parse(text); } catch { return null; }
}
/** 一段時間（秒）內最多幾次。還可以就回 0 並記 n 次，超過就回還要等幾秒。記太多了就忘掉最久沒來的，不能整批忘掉 */
export function makeLimit(room = 20_000) {
  const all = new Map<string, number[]>();
  return Object.assign((key: string, max: number, per: number, n = 1): number => {
    const now = Date.now(), had = (all.get(key) ?? []).filter(t => Math.abs(now - t) < per * 1000), over = had.length > 0 && had.length + n > max; all.delete(key); all.set(key, over ? had : [...had, ...Array<number>(n).fill(now)]); if (all.size > room) all.delete(all.keys().next().value!);
    return over ? Math.ceil((had[0] + per * 1000 - now) / 1000) : 0;
  }, { /** 沒做成，最近這一次不算 */ undo: (key: string) => void all.get(key)?.pop() });
}

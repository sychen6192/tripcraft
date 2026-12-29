// 自己架的模型多半一次只能服務一個人。後面的排隊，並且告訴他前面還有幾個；每人每天的次數上限也在這裡。
import type { DB } from './db.ts';

export function makeGate(size: number) {
  let on = 0; const line: { go(): void; tell(ahead: number): void }[] = [];
  const next = () => { while (on < size && line.length) { on++; line.shift()!.go(); } line.forEach((x, i) => x.tell(i + 1)); };
  /** 輪到了才回來，回傳的函式是「我好了」。中途取消就離開隊伍 */
  return async (tell: (ahead: number) => void, signal?: AbortSignal): Promise<() => void> => {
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
  };
}
/** 用不到的就不留：沒登入的人記的是 IP，過了那天就刪；登入信過期了，信箱也不用留 */
export function fade(db: DB, day = new Date().toISOString().slice(0, 10)) { db.prepare("delete from used where day<? and who like 'ip:%'").run(day); db.prepare('delete from login where until<?').run(Date.now()); }
/** 今天還有沒有額度；有的話順便記一次。limit 是 0 就不限制，但還是會記 */
export function spend(db: DB, who: string, limit: number, day = new Date().toISOString().slice(0, 10)): boolean {
  const had = Number(db.prepare('select n from used where who=? and day=?').get(who, day)?.n ?? 0); if (limit && had >= limit) return false;
  db.prepare('insert into used (who, day, n) values (?,?,1) on conflict do update set n=n+1').run(who, day); return true;
}
/** 一段時間（秒）內最多幾次。還可以就回 0 並記一次，超過就回還要等幾秒 */
export function makeLimit() {
  const all = new Map<string, number[]>();
  return Object.assign((key: string, max: number, per: number): number => {
    const now = Date.now(), had = (all.get(key) ?? []).filter(t => now - t < per * 1000); if (all.size > 5000) all.clear();
    if (had.length >= max) return Math.ceil((had[0] + per * 1000 - now) / 1000); all.set(key, [...had, now]); return 0;
  }, { /** 沒做成，最近這一次不算 */ undo: (key: string) => void all.get(key)?.pop() });
}

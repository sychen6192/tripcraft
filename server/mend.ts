// 從備份還原之後，大家手上比較新的怎麼補回來。
// 例如備份停在第 30 版，有人的手機看過第 33 版。他一連上，主機先不收修改，請他把整份送回來；還原之後別人改的，再一個一個疊上去。
// 比較新的那台可能過好幾天才打開，所以還原之後改的都要記著，記到有人把整份換掉為止。
import { applyOp, isObj, sum, type Edit, type Op, type Trip } from '../shared/trip.ts';

/** 還原之後的版號從那一刻的時間往上加，一輪最多 TURN 版。照原本的接著加會撞在一起：手機看過 33，還原後別人改了三次也是 33，號碼一樣、內容不同，兩邊都以為對好了 */
const TURN = 2 ** 20, begun = (rev: number) => rev - (rev % TURN);
export const turn = () => Math.floor(Date.now() / 1000) * TURN;

/** back 是還原之前的第幾版，有人補回比較新的就跟著往上；redo 是還原之後改的 */
export interface At { rev: number; back: number; redo: string }
/** 他看過的第 n 版，是不是比這裡新。還原之前的跟 back 比 */
export const newer = (r: Pick<At, 'rev' | 'back'>, n: number) => n > (n < begun(r.rev) ? r.back : r.rev);
/** 還原之後改的最多記多少。記不下就以主機這份為準，之前的不收了 */
const MOST = 300_000;

export function mending(r: At) {
  const from = begun(r.rev); let { rev, back } = r, log: { /** 改之前的樣子 */ at: string; op: Op & Partial<Edit> }[] = r.redo ? JSON.parse(r.redo) : [];
  return {
    /** 還原之後改的，記下來 */
    note(was: Trip, op: Op & Partial<Edit>, now: Trip) {
      if (back >= from) return;
      // 復原就退到那一步。找不到那一步、或是整份換掉的，以後就以這份為準
      if ('reset' in op) { const to = sum(now), i = op.on ? log.findLastIndex(x => x.at === to) : -1; if (i < 0) back = from; else log.length = i; return; }
      // 沒有 was 的是新的一天。記成插入，疊上去才不會蓋掉別人的那一天
      log.push({ at: sum(was), op: 'set' in op && op.set === 'day' && !op.was ? { insert: 'day', n: op.n ?? 1, value: op.value, k: op.k } : op });
    },
    /** 收下他送回來的整份，has 是裡面已經有的。已經有更新的就不收 */
    take(v: unknown, seen: number, has: string[]): Trip | null {
      if (!isObj(v) || !Array.isArray(v.days) || !newer({ rev, back }, seen)) return null; let trip = applyOp(null, { reset: true, value: v })!.trip;
      if (seen < from) back = seen; else { rev = Math.max(rev, Math.min(seen, turn())); back = Math.max(back, begun(rev)); } // 不是用備份檔還原的，主機不知道自己回到以前了，照他的號碼接下去
      log = log.map(({ op }) => { const at = sum(trip); if (!has.includes(op.k ?? '')) trip = applyOp(trip, op)?.trip ?? trip; return { at, op }; }); return trip;
    },
    get now(): At { const redo = back < from && log.length ? JSON.stringify(log) : ''; return redo.length > MOST ? { rev, back: from, redo: '' } : { rev, back, redo }; },
  };
}

// 登入信裡的連結和數字，一個信箱一組。有效期間內重寄還是同一組，先寄到的那封也能用。
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { DB } from './db.ts';

export interface Ticket { email: string; token: string; code: string; until: number; tries: number; used: number }
export const FRESH = 15 * 60_000;
/** 數字最多猜錯幾次；同一組最多登入幾次（連結在電腦按一次、手機再按一次都可以） */
const TRIES = 5, USES = 10;

export function makeTickets(db: DB) {
  const by = (k: 'email' | 'token', v: string) => { const t = db.prepare(`select * from login where ${k}=?`).get(v) as unknown as Ticket | undefined; return t && t.until > Date.now() && t.used < USES ? t : undefined; };
  const use = (t: Ticket) => { db.prepare('update login set used=used+1 where email=?').run(t.email); return t.email; };
  return {
    give(email: string, keep = FRESH): Ticket {
      db.prepare('delete from login where until<?').run(Date.now()); const old = by('email', email), until = Date.now() + keep;
      const t: Ticket = old && old.tries < TRIES ? { ...old, until: Math.max(old.until, until) } : { email, token: randomBytes(24).toString('base64url'), code: String(randomInt(1e6)).padStart(6, '0'), until, tries: 0, used: 0 };
      db.prepare('insert or replace into login (email, token, code, until, tries, used) values (?,?,?,?,?,?)').run(t.email, t.token, t.code, t.until, t.tries, t.used); return t;
    },
    /** 這張連結是誰的，只看不用。過期了回空的 */
    whose: (token: string) => by('token', token)?.email ?? '',
    /** 用連結登入。回信箱，過期了回空的 */
    byLink(token: string) { const t = by('token', token); return t ? use(t) : ''; },
    /** 用數字登入。猜錯太多次，這一組就作廢 */
    byCode(email: string, code: string): { email: string } | { bad: 'CODE_OLD' | 'CODE_BAD' } {
      const t = by('email', email); if (!t || t.tries >= TRIES) return { bad: 'CODE_OLD' };
      const a = Buffer.from(code), b = Buffer.from(t.code); if (a.length === b.length && timingSafeEqual(a, b)) return { email: use(t) }; // 比的是位元組：全形的數字也是六個字，長度不一樣會丟錯
      db.prepare('update login set tries=tries+1 where email=?').run(email); return { bad: 'CODE_BAD' };
    },
  };
}
export type Tickets = ReturnType<typeof makeTickets>;

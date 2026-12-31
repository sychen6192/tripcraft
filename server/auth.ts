// 誰在用。用信箱收登入信，或 Google、LINE，登入之後交給 Better Auth 管；從 Tailscale 連進來的，直接用 Tailscale 告訴我們的身分，不用再登入一次。
import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { getMigrations } from 'better-auth/db/migration';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { config } from './config.ts';
import type { DB } from './db.ts';
import { moveUse } from './gate.ts';
import { makeTickets, type Tickets } from './ticket.ts';

export interface User { id: string; name: string; email: string; image?: string | null }
type Heads = { get(k: string): string | null };

/** 簽 cookie 用的密鑰。第一次啟動時產生，存在資料夾裡；換掉的話大家要重新登入 */
function secret(dir: string): string {
  if (dir === ':memory:') return randomBytes(32).toString('hex');
  const f = join(dir, 'secret'); if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600 });
  return readFileSync(f, 'utf8').trim();
}
/** Tailscale 的名字有中文時會編碼成 =?utf-8?q?=E9=99=B3?= */
export const unQ = (s: string) => s.replace(/=\?utf-8\?q\?([^?]*)\?=\s*/gi, (_, x: string) => { try { return decodeURIComponent(x.replace(/%/g, '%25').replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, '%$1')); } catch { return x; } });
const cookie = (h: Heads, k: string) => decodeURIComponent(new RegExp(`(?:^|;\\s*)${k}=([^;]*)`).exec(h.get('cookie') ?? '')?.[1] ?? '');

/** 停用的人登入時收到的。畫面上的說法在 web/cloud.ts 的 SAY */
const barred = () => new APIError('FORBIDDEN', { code: 'BLOCKED', message: '這個帳號停用了' });
/** 按了信裡的連結、或輸入信裡的數字之後，在這裡真的登入。沒有帳號就順便開一個：信寄得出去就代表已經准他進來了 */
const mailIn = (tickets: Tickets) => ({ id: 'mail-in', endpoints: { mailIn: createAuthEndpoint('/mail-in', { method: 'POST', body: z.object({ token: z.string().max(80).optional(), email: z.string().max(200).optional(), code: z.string().max(12).optional() }) }, async ctx => {
  const { token, email = '', code = '' } = ctx.body, got = token ? { email: tickets.byLink(token) } : tickets.byCode(email.trim().toLowerCase(), code.trim());
  if ('bad' in got || !got.email) throw new APIError('BAD_REQUEST', { code: 'bad' in got ? got.bad : 'LINK_OLD' });
  const a = ctx.context.internalAdapter; let user = (await a.findUserByEmail(got.email))?.user;
  if (user && !user.emailVerified) user = await prove(a, user.id);
  user ??= await a.createUser({ email: got.email, name: got.email.split('@')[0], emailVerified: true }, { method: 'mail' } as never);
  await setSessionCookie(ctx, { session: await a.createSession(user!.id), user: user! }); return ctx.json({ ok: true });
}) } }) satisfies BetterAuthPlugin;
type Inner = Awaited<ReturnType<typeof betterAuth>['$context']>['internalAdapter'];
/** Better Auth 會記下登入時的 IP 和瀏覽器種類。這邊用不到，就不要留 */
const BLANK = { ipAddress: '', userAgent: '' };
/** 有人先用這個信箱開過帳號，但沒證明過信箱是他的。現在本人來了，之前的登入全部作廢 */
async function prove(a: Inner, id: string) { await a.deleteUserSessions(id); await a.deleteAccounts(id); return a.updateUser(id, { emailVerified: true }); }

/** invited：手上這張邀請連結是不是真的，是的話不用註冊碼也能開帳號 */
export async function makeAuth(db: DB, dir: string, invited: (token: string) => boolean) {
  const key = secret(dir), /** 信箱的指紋。加了這台自己的密鑰，拿一堆信箱來比也對不出是誰 */ boxOf = (email: string) => 'box:' + createHmac('sha256', key).update(email.toLowerCase()).digest('hex').slice(0, 24);
  const tickets = makeTickets(db), isOut = db.prepare('select 1 from blocked where email=?'), out = (email: string) => !!isOut.get(email.toLowerCase());
  const auth = betterAuth({
    database: db, secret: key, basePath: '/api/auth', telemetry: { enabled: false },
    plugins: [mailIn(tickets)],
    socialProviders: { ...(config.google && { google: config.google }), // LINE 的信箱要另外申請權限，很多人的 LINE 也沒填。沒有就用他的 LINE 代號頂著，才不會登不進來
      ...(config.line && { line: { ...config.line, mapProfileToUser: (p: { sub: string; email?: string }) => (p.email ? {} : { email: `${p.sub.toLowerCase()}@line.invalid` }) } }) },
    session: { expiresIn: 90 * 86400, updateAge: 86400 },
    rateLimit: { enabled: true, window: 60, max: 100, customRules: { '/mail-in': { window: 60, max: 40 } } },
    advanced: { cookiePrefix: 'tripcraft', useSecureCookies: !!config.publicUrl?.startsWith('https:') },
    logger: { level: 'error', log: (_, m) => { if (!/Invalid origin|User not found/i.test(m)) console.error('[login]', m); } },
    // 用 Google、LINE 開帳號的在這裡擋；用信箱的在寄信之前就擋掉了，見 app.ts 的 /api/login
    databaseHooks: { session: { create: { before: async s => { if (out(String(db.prepare('select email from "user" where id=?').get(s.userId)?.email ?? ''))) throw barred(); return { data: BLANK }; } } }, user: { create: { before: async (u, c) => {
      if (out(u.email)) throw barred();
      const code = c ? cookie(c.headers ?? new Headers(), 'signup_code') : '';
      if (c && c.path !== '/mail-in' && config.signupCode && code !== config.signupCode && !invited(code)) throw new APIError('FORBIDDEN', { code: 'NEED_CODE', message: '要有註冊碼才能開帳號' });
    }, after: async u => { moveUse(db, boxOf(u.email), u.id); } } } },
  });
  await (await getMigrations(auth.options)).runMigrations();
  // 以前用密碼登入，現在不用了，密碼不要留著。以前記下的 IP 和瀏覽器也是
  db.exec("delete from account where providerId='credential'; update session set ipAddress='', userAgent='' where ipAddress<>'' or userAgent<>''");
  const inner = (await auth.$context).internalAdapter, seen = new Map<string, User>();
  const pick = (u: any): User => ({ id: u.id, name: u.name, email: u.email, image: u.image });

  async function fromTailscale(login: string, name: string, image: string | null): Promise<User> {
    const had = seen.get(login); if (had && db.prepare('select 1 from "user" where id=?').get(had.id)) return had; // 可能在終端機被刪了，那是另一個程式，這邊不會知道
    const old = (await inner.findUserByEmail(login.toLowerCase()))?.user;
    if (old && !old.emailVerified) await prove(inner, old.id);
    const u = pick(old ?? (await inner.createUser({ email: login.toLowerCase(), name: name || login.split('@')[0], image, emailVerified: true }, { method: 'tailscale' } as any)));
    seen.set(login, u); return u;
  }
  return {
    handler: auth.handler,
    /** on 是哪一次登入：同一次的每個分頁拿到的都一樣，登出再登入就換一個 */
    async who(h: Headers): Promise<{ user: User; auto: boolean; on?: string } | null> {
      const s = await auth.api.getSession({ headers: h }).catch(() => null); if (s) return out(s.user.email) ? null : { user: pick(s.user), auto: false, on: +new Date(s.session.createdAt) + '' };
      // Tailscale Serve 會先清掉外面自己塞的同名標頭才加上去；從 Cloudflare 進來的沒有人幫忙清，不能信
      const login = config.trustTailscale && !h.get('cf-ray') ? h.get('tailscale-user-login') : null;
      return login && !out(login) ? { user: await fromTailscale(login, unQ(h.get('tailscale-user-name') ?? ''), h.get('tailscale-user-profile-pic')), auto: true, on: 'auto' } : null;
    },
    tickets, /** 停用了沒 */ out,
    /** 每一台裝置都登出。手機掉了的時候用 */
    leave: (id: string) => void db.prepare('delete from session where userId=?').run(id),
    known: async (email: string) => !!(await inner.findUserByEmail(email)),
    async rename(id: string, name: string) { await inner.updateUser(id, { name }); seen.clear(); },
    /** 哪天加入的 */
    since: (id: string) => String(db.prepare('select createdAt from "user" where id=?').get(id)?.createdAt ?? '').slice(0, 10),
    /** 刪掉帳號，登入和綁定的 Google、LINE 會跟著不見。他的行程要先用 trips.erase 處理好 */
    erase(u: Pick<User, 'id' | 'email'>) { db.prepare('delete from "user" where id=?').run(u.id); db.prepare('delete from login where email=?').run(u.email); moveUse(db, u.id, boxOf(u.email)); seen.clear(); },
  };
}
export type Auth = Awaited<ReturnType<typeof makeAuth>>;

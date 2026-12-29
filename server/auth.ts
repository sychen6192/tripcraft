// 誰在用。帳號密碼、Google、LINE 交給 Better Auth；從 Tailscale 連進來的，直接用 Tailscale 告訴我們的身分，不用再登入一次。
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { getMigrations } from 'better-auth/db/migration';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.ts';
import type { DB } from './db.ts';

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

/** invited：手上這張邀請連結是不是真的，是的話不用註冊碼也能開帳號 */
export async function makeAuth(db: DB, dir: string, invited: (token: string) => boolean) {
  const auth = betterAuth({
    database: db, secret: secret(dir), basePath: '/api/auth', telemetry: { enabled: false },
    // 沒有寄信的功能，所以不驗證信箱；忘記密碼請管理的人跑 npm run user -- reset <信箱>
    emailAndPassword: { enabled: true, minPasswordLength: 8 },
    socialProviders: { ...(config.google && { google: config.google }), // LINE 的信箱要另外申請權限，很多人的 LINE 也沒填。沒有就用他的 LINE 代號頂著，才不會登不進來
      ...(config.line && { line: { ...config.line, mapProfileToUser: (p: { sub: string; email?: string }) => (p.email ? {} : { email: `${p.sub.toLowerCase()}@line.invalid` }) } }) },
    session: { expiresIn: 90 * 86400, updateAge: 86400 },
    rateLimit: { enabled: true, window: 60, max: 100, customRules: { '/sign-in/email': { window: 60, max: 10 }, '/sign-up/email': { window: 60, max: 10 } } },
    advanced: { cookiePrefix: 'tripcraft', useSecureCookies: !!config.publicUrl?.startsWith('https:') },
    logger: { level: 'error', log: (_, m) => { if (!/Invalid (password|origin)|User not found/i.test(m)) console.error('[login]', m); } },
    databaseHooks: { user: { create: { before: async (_, c) => {
      const code = c ? cookie(c.headers ?? new Headers(), 'signup_code') : '';
      if (c && config.signupCode && code !== config.signupCode && !invited(code)) throw new APIError('FORBIDDEN', { code: 'NEED_CODE', message: '要有註冊碼才能開帳號' });
    } } } },
  });
  await (await getMigrations(auth.options)).runMigrations();
  const inner = (await auth.$context).internalAdapter, seen = new Map<string, User>();
  const pick = (u: any): User => ({ id: u.id, name: u.name, email: u.email, image: u.image });

  async function fromTailscale(login: string, name: string, image: string | null): Promise<User> {
    const had = seen.get(login); if (had) return had;
    const old = (await inner.findUserByEmail(login.toLowerCase()))?.user;
    // 有人先用這個信箱註冊過，但沒證明過信箱是他的。Tailscale 說了算，之前那組密碼和登入都作廢
    if (old && !old.emailVerified) { await inner.deleteUserSessions(old.id); await inner.deleteAccounts(old.id); await inner.updateUser(old.id, { emailVerified: true }); }
    const u = pick(old ?? (await inner.createUser({ email: login.toLowerCase(), name: name || login.split('@')[0], image, emailVerified: true }, { method: 'tailscale' } as any)));
    seen.set(login, u); return u;
  }
  return {
    handler: auth.handler,
    async who(h: Headers): Promise<{ user: User; auto: boolean } | null> {
      const s = await auth.api.getSession({ headers: h }).catch(() => null); if (s) return { user: pick(s.user), auto: false };
      // Tailscale Serve 會先清掉外面自己塞的同名標頭才加上去；從 Cloudflare 進來的沒有人幫忙清，不能信
      const login = config.trustTailscale && !h.get('cf-ray') ? h.get('tailscale-user-login') : null;
      return login ? { user: await fromTailscale(login, unQ(h.get('tailscale-user-name') ?? ''), h.get('tailscale-user-profile-pic')), auto: true } : null;
    },
    /** 幫自己設一組密碼：平常用 Tailscale 或 Google 進來的人，在外面才有辦法登入。原本就有密碼的要先給舊的 */
    async setPassword(id: string, next: string, old?: string, force = false): Promise<string> {
      if (next.length < 8 || next.length > 128) return '密碼要 8 個字以上';
      const { password } = await auth.$context, had = await inner.findCredentialAccount(id);
      if (had?.password && !force && !(old && (await password.verify({ hash: had.password, password: old })))) return '目前的密碼不對';
      const hash = await password.hash(next);
      if (had) await inner.updatePassword(id, hash); else await inner.linkAccount({ userId: id, providerId: 'credential', accountId: id, password: hash } as any);
      return '';
    },
    hasPassword: async (id: string) => !!(await inner.findCredentialAccount(id))?.password,
    forget: () => seen.clear(),
  };
}
export type Auth = Awaited<ReturnType<typeof makeAuth>>;

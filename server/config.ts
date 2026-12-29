import { existsSync } from 'node:fs';
import type { Mode } from '../shared/prompt.ts';

const env = process.env;
// 跑測試時不讀 .env，免得你自己的設定影響結果
if (!env.NODE_TEST_CONTEXT && existsSync('.env')) process.loadEnvFile('.env');
const json = (s: string | undefined, name: string) => { if (!s) return undefined; try { return JSON.parse(s) as Record<string, unknown>; } catch { throw new Error(`${name} 不是合法的 JSON：${s}`); } };
const url = (s: string | undefined) => s?.replace(/\/+$/, '') || undefined;

const pair = (clientId?: string, clientSecret?: string) => (clientId && clientSecret ? { clientId, clientSecret } : undefined);
/** 寄登入信用的信箱。Google 給的應用程式密碼中間有空格，貼上來就好，不用自己拿掉 */
const mailbox = (user?: string, pass?: string, at = env.MAIL_HOST || 'smtp.gmail.com') => { if (!user || !pass) return undefined; const [host, port] = at.split(':'); return { host, port: Number(port || 465), user, pass: /gmail|google/.test(host) ? pass.replace(/\s/g, '') : pass, from: env.MAIL_FROM || `TripCraft <${user}>` }; };
const count = (s: string | undefined, or: number) => { const n = Number(s); return s && Number.isInteger(n) && n >= 0 ? n : or; };

export const config = {
  port: Number(env.PORT || 8787),
  host: env.HOST || '127.0.0.1',
  baseURL: url(env.LLM_BASE_URL) ?? 'http://localhost:11434/v1',
  apiKey: env.LLM_API_KEY || undefined,
  model: env.LLM_MODEL || '',
  models: (env.LLM_MODELS || '').split(',').map(s => s.trim()).filter(Boolean),
  mode: (env.AGENT_MODE === 'text' ? 'text' : 'tools') as Mode,
  maxSteps: Number(env.AGENT_MAX_STEPS || 40),
  maxOutputTokens: Number(env.LLM_MAX_OUTPUT_TOKENS || 16384) || undefined, // 0 是不限制
  extraBody: json(env.LLM_EXTRA_BODY, 'LLM_EXTRA_BODY'),
  thinkPrefilled: env.LLM_THINK_PREFILLED === '1',
  polish: env.LLM_POLISH !== 'off',
  searxng: url(env.SEARXNG_URL),
  tavily: env.TAVILY_API_KEY || undefined,
  nominatim: env.NOMINATIM_URL === 'off' ? undefined : url(env.NOMINATIM_URL) ?? 'https://nominatim.openstreetmap.org',
  contact: env.GEOCODER_CONTACT || 'https://github.com/sychen6192/tripcraft',
  basicAuth: env.BASIC_AUTH || undefined, // 帳號:密碼

  dataDir: env.DATA_DIR || 'data',
  login: (['off', 'required'].includes(env.LOGIN ?? '') ? env.LOGIN : 'optional') as 'off' | 'optional' | 'required',
  signupCode: env.SIGNUP_CODE || undefined,
  mail: mailbox(env.MAIL_USER, env.MAIL_PASS),
  google: pair(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET),
  line: pair(env.LINE_CLIENT_ID, env.LINE_CLIENT_SECRET),
  // 別台機器連得到這個埠的話，標頭誰都能假造，所以只在聽本機的時候信
  trustTailscale: env.TRUST_TAILSCALE === '1' && /^(127\.|localhost$|::1$)/.test(env.HOST || '127.0.0.1'),
  publicUrl: url(env.PUBLIC_URL), // 使用者看到的網址。不填就看他從哪裡連進來
  shareUrl: url(env.SHARE_URL), // 分享連結的網址，跟上面不同才要填
  concurrency: count(env.LLM_CONCURRENCY, 1),
  dailyLimit: count(env.DAILY_LIMIT, 0), // 0 是不限制
  rates: env.RATES_URL === 'off' ? undefined : url(env.RATES_URL) ?? 'https://api.frankfurter.dev',
  osrm: env.OSRM_URL === 'off' ? undefined : url(env.OSRM_URL) ?? 'https://routing.openstreetmap.de/routed-{profile}',
};
export const canSearch = !!(config.searxng || config.tavily);

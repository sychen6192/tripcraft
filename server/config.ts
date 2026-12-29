import { existsSync } from 'node:fs';
import type { Mode } from '../shared/prompt.ts';

const env = process.env;
// 跑測試時不讀 .env，免得你自己的設定影響結果
if (!env.NODE_TEST_CONTEXT && existsSync('.env')) process.loadEnvFile('.env');
const json = (s: string | undefined, name: string) => { if (!s) return undefined; try { return JSON.parse(s) as Record<string, unknown>; } catch { throw new Error(`${name} 不是合法的 JSON：${s}`); } };
const url = (s: string | undefined) => s?.replace(/\/+$/, '') || undefined;
/** 自己家裡的位址：localhost、內網、Tailscale 的 IP，或沒有網域的主機名 */
export const isHome = (host: string) => /^(localhost|\[::1\]|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])(\.\d+){2}|[a-z][\w-]*(\.(local|lan|home))?)$/.test(host);
/** 給人打開的網址。漏寫 https:// 就補上，不然放進信裡的連結按了沒反應 */
export function site(s: string | undefined, name: string) {
  const u = url(s?.trim()); if (!u) return undefined; const full = /^https?:\/\//i.test(u) ? u : `https://${u}`;
  if (!URL.canParse(full)) throw new Error(`${name} 不是網址：${s}`);
  return full !== u && isHome(new URL(full).hostname) ? `http://${u}` : full;
}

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
  trustProxy: env.TRUST_PROXY === '1', // 前面的反向代理在別台、別的容器，信它轉達的來訪者位址
  publicUrl: site(env.PUBLIC_URL, 'PUBLIC_URL'), // 使用者看到的網址。不填就看他從哪裡連進來，但登入信裡放不了連結（見 app.ts 的 linkable）
  shareUrl: site(env.SHARE_URL, 'SHARE_URL'), // 分享連結的網址，跟上面不同才要填
  concurrency: count(env.LLM_CONCURRENCY, 1),
  dailyLimit: count(env.DAILY_LIMIT, 0), // 0 是不限制
  rates: env.RATES_URL === 'off' ? undefined : url(env.RATES_URL) ?? 'https://api.frankfurter.dev',
  osrm: env.OSRM_URL === 'off' ? undefined : url(env.OSRM_URL) ?? 'https://routing.openstreetmap.de/routed-{profile}',
  // Open-Meteo 的免費站只給非商業用。收費的網站填付費版的金鑰，或自己架一台填網址
  weather: env.WEATHER_URL === 'off' ? undefined : { url: url(env.WEATHER_URL), key: env.WEATHER_KEY || undefined },
  tiles: env.TILES_URL ? { url: env.TILES_URL, credit: env.TILES_CREDIT || '' } : undefined,
  owner: env.SITE_OWNER || '', reach: env.SITE_CONTACT || '', // 誰在經營、怎麼聯絡，寫在隱私權和條款頁
};
export const canSearch = !!(config.searxng || config.tavily);

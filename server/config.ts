import { existsSync } from 'node:fs';
import type { Mode } from '../shared/prompt.ts';

const env = process.env;
// 跑測試時不讀 .env，免得你自己的設定影響結果
if (!env.NODE_TEST_CONTEXT && existsSync('.env')) process.loadEnvFile('.env');
// Docker 和多數雲端主機的時區是 UTC，台灣早上八點前那裡還是昨天：AI 會把今天算錯一天，每天的次數也要到八點才重算。自己設了 TZ 就照他的
if (!env.TZ && /^(UTC|Etc\/|GMT)/.test(Intl.DateTimeFormat().resolvedOptions().timeZone)) env.TZ = 'Asia/Taipei';
const json = (s: string | undefined, name: string) => { if (!s) return undefined; try { return JSON.parse(s) as Record<string, unknown>; } catch { throw new Error(`${name} 不是合法的 JSON：${s}`); } };
const url = (s: string | undefined) => s?.replace(/\/+$/, '') || undefined;
/** 自己家裡的位址：localhost、內網、Tailscale 的 IP，或沒有網域的主機名 */
export const isHome = (host: string) => /^(localhost|\[::1\]|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])(\.\d+){2}|[a-z][\w-]*(\.(local|lan|home))?)$/.test(host);
/** 給人打開的網址。漏寫 https:// 就補上，不然放進信裡的連結按了沒反應 */
export function site(s: string | undefined, name: string) {
  const u = url(s?.trim()); if (!u) return undefined; const full = /^https?:\/\//i.test(u) ? u : `https://${u}`;
  if (/^https?:?$/i.test(u) || !URL.canParse(full)) throw new Error(`${name} 不是網址：${s}`);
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
  timeout: count(env.LLM_TIMEOUT, 1800) * 1000, // 模型多久完全沒動靜就放棄，不然一個卡住，後面排隊的全都等不到。0 是一直等
  polish: env.LLM_POLISH !== 'off',
  searxng: url(env.SEARXNG_URL),
  tavily: env.TAVILY_API_KEY || undefined,
  nominatim: env.NOMINATIM_URL === 'off' ? undefined : url(env.NOMINATIM_URL) ?? 'https://nominatim.openstreetmap.org',
  contact: env.GEOCODER_CONTACT || 'https://github.com/sychen6192/tripcraft',
  basicAuth: env.BASIC_AUTH || undefined, // 帳號:密碼

  dataDir: env.DATA_DIR || 'data',
  backupDir: env.BACKUP_DIR || undefined, // 備份多放一份到這裡，要是別顆硬碟
  login: (['off', 'required'].includes(env.LOGIN ?? '') ? env.LOGIN : 'optional') as 'off' | 'optional' | 'required',
  signupCode: env.SIGNUP_CODE || undefined,
  dailySignups: count(env.DAILY_SIGNUPS, 0), // 一天最多寄幾封登入信給還沒有帳號的人，0 是不限制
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
  // 整個網站一天加起來最多幾次、最多幾個 token，哪個先到就停。帳號可以一直開，只有這兩個擋得住帳單
  dailyTotal: count(env.DAILY_TOTAL, 0), dailyTokens: count(env.DAILY_TOKENS, 0),
  rates: env.RATES_URL === 'off' ? undefined : url(env.RATES_URL) ?? 'https://api.frankfurter.dev',
  // 真的店家清單，見 shops.ts。跑測試沒有特別指定就不開，免得真的去抓
  shops: env.SHOPS_URL === 'off' || (env.NODE_TEST_CONTEXT && !env.SHOPS_URL) ? undefined : url(env.SHOPS_URL) ?? 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com', shopsMB: count(env.SHOPS_MB, 800),
  // 觀光署的景點資料，見 tour.ts
  tour: env.TOUR_URL === 'off' || (env.NODE_TEST_CONTEXT && !env.TOUR_URL) ? undefined : url(env.TOUR_URL) ?? 'https://media.taiwan.net.tw/XMLReleaseAll_public/v2.0/Zh_tw/Attraction-json.zip',
  osrm: env.OSRM_URL === 'off' ? undefined : url(env.OSRM_URL) ?? 'https://routing.openstreetmap.de/routed-{profile}',
  // Open-Meteo 的免費站只給非商業用。收費的網站填付費版的金鑰，或自己架一台填網址
  weather: env.WEATHER_URL === 'off' ? undefined : { url: url(env.WEATHER_URL), key: env.WEATHER_KEY || undefined },
  tiles: env.TILES_URL ? { url: env.TILES_URL, credit: env.TILES_CREDIT || '' } : undefined,
  owner: env.SITE_OWNER || '', reach: env.SITE_CONTACT || '', // 誰在經營、怎麼聯絡，寫在隱私權和條款頁
};
export const canSearch = !!(config.searxng || config.tavily);
/** 開給別人用的。這時候畫面上不講主機怎麼設，那是講給管理的人聽的 */
export const hosted = !!config.owner || config.login === 'required';

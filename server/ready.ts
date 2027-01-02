// npm run ready：要給不認識的人用、要收費之前，還差什麼。只看設定和這台主機，不問模型（那是 npm run doctor），幾秒就好。
import { Resolver } from 'node:dns/promises';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { addDays, todayISO } from '../shared/trip.ts';
import { config, isHome } from './config.ts';
import { LOW, room, saved, spots } from './db.ts';
import { near } from './legal.ts';
import { hrefOf } from './page.ts';

/** true 沒問題，false 一定要處理，null 自己看一下 */
export type Row = [ok: boolean | null, name: string, note: string];
export interface Seen { /** 資料那顆硬碟還剩幾個位元組 */ left: number; /** 最後一份備份是哪天 */ last?: string; /** 第二份備份跟資料在同一顆硬碟 */ same?: boolean; /** 從公開網址連回來怎麼了，空的是連得到 */ out: string; /** 寄件的網域上少了哪幾筆，見 lacks */ lack?: string[]; today: string }
const size = (n: number) => (n === Infinity ? '看不出來還有多少' : n < 1024 ** 3 ? `還有 ${Math.round(n / 1024 ** 2)} MB` : `還有 ${Math.round(n / 1024 ** 3)} GB`);

/** 寄件人的網域 */
const domain = (from = '') => /@([\w.-]+)>?\s*$/.exec(from)?.[1]?.toLowerCase() ?? '';
/** 寄件的網域上少了 SPF、DMARC 哪一筆。少了的話信照樣寄得出去，收的那邊當成垃圾信，這台看不出來。DMARC 可以寫在上一層。問不到 DNS 就不講；連網域都說沒有，也是這台問不到外面 */
export async function lacks(from: string, ask: (name: string) => Promise<string[][]>): Promise<string[] | undefined> {
  const at = domain(from), up = at.split('.').map((_, i, a) => a.slice(i)).filter(a => a.length > 1).map(a => a.join('.')); if (!up.length) return;
  const has = async (names: string[], head: RegExp) => { for (const n of names) try { if ((await ask(n)).some(x => head.test(x.join('')))) return true; } catch (e) { const { code } = e as { code?: string }; if (code !== 'ENODATA' && !(code === 'ENOTFOUND' && n !== at)) throw e; } return false; };
  try { const [spf, dmarc] = await Promise.all([has([at], /^v=spf1\b/i), has(up.map(n => '_dmarc.' + n), /^v=dmarc1\b/i)]); return [...(spf ? [] : ['SPF']), ...(dmarc ? [] : ['DMARC'])]; } catch { return; }
}

export function ready(c: typeof config, x: Seen): { title: string; rows: Row[] }[] {
  const web = c.publicUrl && !isHome(new URL(c.publicUrl).hostname) ? c.publicUrl : '', gmail = /gmail|google/.test(c.mail?.host ?? ''), alone = /^(127\.|localhost$|::1$)/.test(c.host), llm = new URL(c.baseURL).hostname;
  return [
    { title: '擋得住人、帳單有上限', rows: [
      [c.login === 'required', '登入', c.login === 'required' ? '登入才能請 AI 排' : '沒登入也能請 AI 排，有人亂用時擋不掉。設 LOGIN=required'],
      [c.dailyLimit > 0, '每人每天', c.dailyLimit ? `${c.dailyLimit} 次` : '沒有上限。設 DAILY_LIMIT'],
      [c.dailyTotal + c.dailyTokens > 0, '整個網站一天', [c.dailyTotal && `${c.dailyTotal} 次`, c.dailyTokens && `${c.dailyTokens} 個 token`].filter(Boolean).join('、') || '沒有上限。帳號可以一直開，只有這個擋得住帳單。設 DAILY_TOTAL 或 DAILY_TOKENS'],
      ...(near(llm) ? [] : [[null, '模型的帳單', `在 ${llm}。到他們的後台設每月上限，金鑰外流的時候這裡擋不到`] as Row]),
      ...(c.timeout ? [] : [[null, '模型卡住', 'LLM_TIMEOUT=0，一個卡住，後面排隊的全都等不到'] as Row]),
      ...(alone ? [] : [[c.trustProxy || null, '看得出誰連進來', c.trustProxy ? '照反向代理說的算。這個埠只能讓它連，別人直接連進來可以亂報' : '前面有反向代理就要設 TRUST_PROXY=1，不然所有人會算成同一個，一個人超量大家都被擋'] as Row]),
    ] },
    { title: '客人進得來、找得到你', rows: [
      [!!web && web.startsWith('https:') && (x.out ? null : true), '網址', !web ? '沒設 PUBLIC_URL，或只有家裡連得到。登入信裡不會有連結' : !web.startsWith('https:') ? `${web} 不是 https，登入的資料在路上看得到` : x.out ? `從這台連不到 ${web}（${x.out}）。拿手機關掉 Wi-Fi 打開看看` : `${web} 連得到`],
      [!!(c.mail || c.google || c.line) && (gmail ? null : true), '怎麼登入', !(c.mail || c.google || c.line) ? '沒有地方登入。設 MAIL_USER、MAIL_PASS，或 Google、LINE' : [c.mail && `登入信從 ${c.mail.user} 寄${gmail ? '。一般的 Gmail 一天最多 500 封，人多就換成寄信服務' : ''}`, c.google && 'Google', c.line && 'LINE'].filter(Boolean).join('、')],
      ...(c.mail && /^(gmail|googlemail)\.com$/.test(domain(c.mail.from)) && !gmail ? [[null, '登入信進得了信箱', `寄件人是 Gmail，卻從 ${c.mail.host} 寄，會被當成冒名的。MAIL_FROM 換成自己網域的信箱`] as Row] : c.mail && x.lack ? [[x.lack.length ? null : true, '登入信進得了信箱', x.lack.length ? `${domain(c.mail.from)} 上沒有 ${x.lack.join('、')}，可能會被當成垃圾信，這台看不出來。照寄信服務的說明把 SPF、DKIM、DMARC 設好，再寄一封到 Gmail 看看` : `${domain(c.mail.from)} 有 SPF 和 DMARC`] as Row] : []),
      ...(c.mail && !c.signupCode ? [[c.dailySignups > 0 || null, '一天幾個新的人', c.dailySignups ? `最多寄 ${c.dailySignups} 封給還沒有帳號的人` : '沒有上限。有人拿一堆假信箱來灌，寄信的額度會用光，老客人也登不進來。設 DAILY_SIGNUPS'] as Row] : []),
      [!!c.owner && !!hrefOf(c.reach), '誰在經營', !c.owner ? '沒設 SITE_OWNER。隱私權和條款上要寫是誰' : !c.reach ? '沒設 SITE_CONTACT，客人找不到你，分享頁也沒辦法檢舉' : !hrefOf(c.reach) ? `SITE_CONTACT=${c.reach} 按下去沒反應，填信箱或 https 網址` : `${c.owner}，${c.reach}`],
    ] },
    { title: '資料不會不見', rows: [
      [x.left < LOW ? false : x.left < LOW * 10 ? null : true, '硬碟', size(x.left) + (x.left < LOW ? '，快滿了，行程會存不進去' : '')],
      [!x.last ? null : x.last >= addDays(x.today, -1), '備份', !x.last ? '還沒有。服務跑起來就會做第一份' : x.last >= addDays(x.today, -1) ? `最後一份是 ${x.last}` : `停在 ${x.last}，看一下紀錄裡的 [backup]`],
      [c.backupDir ? !x.same || null : null, '第二份備份', !c.backupDir ? '沒有。硬碟壞了，資料和備份會一起不見。設 BACKUP_DIR 放到別的地方' : x.same ? `${c.backupDir} 跟資料在同一顆硬碟，壞了會一起不見` : c.backupDir],
    ] },
    { title: '要收費的話，免費的公用服務要換掉', rows: [
      [!c.weather || !!(c.weather.key || c.weather.url), '天氣', !c.weather ? '關掉了' : c.weather.url ? new URL(c.weather.url).hostname : c.weather.key ? 'Open-Meteo 付費版' : 'Open-Meteo 的免費站只給非商業用。設 WEATHER_KEY 或 WEATHER_URL，不查就 WEATHER_URL=off'],
      [!c.nominatim || !/openstreetmap\.org/.test(c.nominatim) || null, '地點', !c.nominatim ? '關掉了' : /openstreetmap\.org/.test(c.nominatim) ? '用公用的，整個網站每秒只能查一次。自架就設 NOMINATIM_URL' : new URL(c.nominatim).hostname],
      [!!c.shops || null, '店家', c.shops ? 'Overture Maps 的開放資料，可以商用' : '關掉了。AI 編的店和真的小店會分不出來'],
      [!!c.tour || null, '台灣的景點', c.tour ? '觀光署的開放資料，可以商用' : '關掉了。地圖沒寫幾點開的會查不到，也看不出哪裡暫停開放'],
      [!c.osrm || !/openstreetmap\.de/.test(c.osrm) || null, '路線', !c.osrm ? '關掉了' : /openstreetmap\.de/.test(c.osrm) ? '用公用的，上線前先看它的規定。自架就設 OSRM_URL' : new URL(c.osrm.replace('{profile}', 'foot')).hostname],
      [!!c.tiles || null, '地圖圖片', c.tiles ? new URL(c.tiles.url.replace(/\{\w+\}/g, 'x')).hostname : '台灣、日本以外用公用的，用量大會被擋。設 TILES_URL'],
    ] },
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // 資料夾還沒建立時，看它會建在哪一顆硬碟
  const disk = (dir: string) => { for (const d of [dir, '.']) try { return { left: room(d), id: statSync(d).dev }; } catch { /* 還沒有 */ } return { left: Infinity, id: -1 }; }, a = disk(config.dataDir);
  const out = !config.publicUrl ? '' : await fetch(config.publicUrl + '/healthz', { signal: AbortSignal.timeout(10_000) }).then(async r => (r.ok && (await r.text()) === 'ok' ? '' : `回了 ${r.status}`), e => (e?.name === 'TimeoutError' ? '等了 10 秒沒回應' : String(e?.cause?.code ?? e?.message)));
  const dns = new Resolver({ timeout: 2000, tries: 1 }), lack = config.mail && (await lacks(config.mail.from, n => dns.resolveTxt(n)));
  const all = ready(config, { lack, left: a.left, last: saved(spots(config.dataDir)[0]).at(-1), same: !!config.backupDir && disk(config.backupDir).id === a.id, out, today: todayISO() });
  for (const { title, rows } of all) { console.log(`\n${title}`); for (const [ok, name, note] of rows) console.log(`  ${ok ? '✓' : ok === null ? '！' : '✗'} ${name}　${note}`); }
  const count = (x: boolean | null) => all.flatMap(g => g.rows).filter(r => r[0] === x).length, bad = count(false), look = count(null);
  console.log(`\n${bad ? `✗ 的 ${bad} 項要先處理。改 .env，重新啟動，再跑一次` : look ? `沒有一定要處理的。！ 的 ${look} 項自己看過一次` : '都好了'}\n付款、退費、發票這些要自己決定的，寫在 README 的「給外人用、要收費之前」`); process.exit(bad ? 1 : 0);
}

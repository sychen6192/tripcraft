// 觀光署的一筆景點資料，整理成用得到的幾樣：叫什麼、在哪裡、幾點開、有沒有寫暫停開放。全是看字，不連外。
// 名字是各縣市自己填的，寫法很亂：「彰化：緞帶王觀光工廠」「東門_景福門」「草山行館(目前暫停開放)」，拆開才對得到。
import { engine } from '../shared/engine.ts';
import { keys } from './names.ts';
import type { Pt } from './places.ts';
import { hoursOf, timesOf } from './tour-hours.ts';

/** 一個景點。on 是他們哪天更新這一筆的 */
export interface Sight extends Pt {
  name: string; /** 其他叫法 */ also: string[]; /** 拿來找它的幾種寫法，見 names.ts 的 keys */ keys: string[]; town: string; on: string; /** 幾點開，地圖那種縮寫 */ hours?: string; /** 只寫了幾點，沒寫哪幾天 */ some?: true;
  /** 寫著沒有開放：照它的字 */ hold?: string; /** 講哪天到哪天沒開的那幾句，交給 closed.ts 讀 */ notice?: string; url?: string;
}
/** 兩年沒更新的，寫著暫停也不算：河樂廣場的停在 2024 年 1 月，後來早就辦過活動了 */
export const AGED = 730;

const text = (x: unknown) => (typeof x === 'string' ? x.normalize('NFC').replace(/&nbsp;?/g, ' ').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim() : '');
const HAS = /暫停|暫不|暫時|封閉|閉館|閉園|休館|休園|整修|施工|關閉|停止|停業|歇業|不對?外?開放|未開放|未修復/;

// —— 叫什麼 ——
/** 有寫沒寫都是同一個地方：「布洛灣遊憩區」就是布洛灣，「三仙台風景區」就是三仙台 */
export const AREA = /(?<=\S{2})(?:遊憩區|風景(?:特定)?區)$/;
/** 括號裡的是另一個叫法。「原日本海軍…」是以前的，「含遊客中心」「桂花巷、康濟吊橋」是裡面有什麼，「竹縣段」「暫停開放」也不是 */
const alias = (x: string) => x.length > 1 && !/^[原含\d]|[、，,;；/及]|段$|^[總本]館$/.test(x) && !HAS.test(x);
/** 名字和其他叫法，第一個拿來講給人聽。行銷文案（「【二林｜和平公園】登上星球…」）不是地名，沒有 */
export function namesOf(raw: unknown, more: unknown): string[] {
  const s = text(raw).replace(/^(?:國定|直轄市定|市定|縣定)古蹟[-\s]?/, '').replace(/^\p{Script=Han}{2}[:：]/u, ''); if (!s || /^[^\p{L}\p{N}]*【/u.test(s)) return [];
  const [body, ...rest] = s.split(/\s*[│｜|〡]\s*/), aka = rest.slice(0, 1);
  // 夾在中間的是換個寫法：「錫口(彩虹)碼頭」也叫彩虹碼頭。在最後面的才是別名：「安平老街(延平老街)」
  const base = body.replace(/\s*[（(]([^（()）]*)[）)](\s*)/g, (m: string, x: string, gap: string, i: number) => { const tail = body.slice(i + m.length).replace(/[（(][^（()）]*[）)]/g, '').trim(), a = x.trim().replace(/^俗稱/, ''); if (alias(a)) aka.push(/^[\p{L}\p{N}]/u.test(tail) ? a + tail : a); return gap; }).trim();
  // 「東門_景福門」兩個都是它；「大屯山系_中正山步道」只有後面那個是，前面的是它在哪裡
  const low = base.split(/\s*_\s*/).filter(Boolean), twins = low.length > 1 && low.every(x => x.length < 6 && /[門街路橋寺廟宮山湖谷]$/.test(x)), end = low.at(-1) ?? '', name = low.length < 2 ? base : twins || /(?:協會|公司)$/.test(end) ? low[0] : end.length > 2 ? end : low.join('');
  const parts = [...(twins ? low : []), low.join(' '), ...name.split(/\s*[、，,/／&＆]\s*|\s+[-–—－]\s+/), name.split(/(?<![A-Za-z\d])[-–—－]|[-–—－](?![A-Za-z\d])/).at(-1)!, /公司(\S{4,})$/.exec(name)?.[1] ?? '', name.replace(/親山步道$/, '步道'), name.replace(AREA, '')];
  const named = (Array.isArray(more) ? more : []).map(x => text(x).replace(/\s*[（(].*$/, '')).filter(x => !/[局處府署會司]$/.test(x)); return [...new Set([name, ...parts, ...aka, ...named].map(x => x.trim()))].filter((x, i) => x.length > 1 && x.length <= 40 && (!i || !/^\d/.test(x))).slice(0, 8);
}

// —— 有沒有開 ——
/** 遇到颱風才關的，不是現在關著 */
const IF = /颱風(?:等|天|警報|來|期間)|天災|天然災害|天候|氣候|豪雨|濃霧|[遇倘若]|視(?:天|現場|情|狀|工|實)|僅於|如有|時將/;
const neat = (s: string) => s.replace(/^[\s*※■＊「『【[(（-]+|(?:公告)?[\s」』】\])）。，,；;]*$/g, '').replace(/^(?:目前|現正|現在|(?:自|從|故?於)(?=\d))+/, '').replace(/起起/g, '起').trim();
/** 幾點開那一格，一看就是現在沒開的：「暫不對外開放」「115年4月1日起整修」「內部整修中」 */
const NOW = /^(?:目前|現正|現在|全?[館園]區?|本[館園]|場館|內部|室內)*(?:暫(?:時|予|不|停|止)+|未)(?:對外)?(?:開放|營業|營運|參觀|休館|休園)|月(?:\d+日)?起+(?:整修|休館|閉館|封閉|暫停)|(?:整修|施工|封閉|維修|閉館|休館)中/, NEVER = /^不對外開放/, MINOR = /電梯|停車場|餐廳/;
const CLOSE = '(?:休館|閉館|休園|閉園|封閉|暫停(?:對外)?(?:開放|營業|營運)|暫不(?:對外)?開放|停止開放)', FROM = new RegExp(`(?:(\\d{2,4}|[今明])\\s*年\\s*)?(\\d{1,2})\\s*月\\s*(\\d{1,2})\\s*日(?:起?[，,])?(?:[^，。,；;\\d]{0,12}施工，[^，。]{0,10}?|[^，。,；;\\d]{0,24}?)${CLOSE}[^，。,；;（(\\d]{0,6}`), DAY = /(?:(\d{2,4}|[今明])\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日/g;
/** 幾年幾月幾日。沒寫年份的、「今年」都是他們更新這一筆的那一年 */
const iso = (y: string | undefined, m: string, d: string, on: string) => { const now = +on.slice(0, 4), n = y === '明' ? now + 1 : !y || y === '今' ? now : +y < 1911 ? +y + 1911 : +y, s = `${n}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; return engine.isISODate(s) ? s : ''; };
/** 一句最多留幾個字 */
const MAX = 50;
/** 說明裡寫「115年3月1日起暫時休園整理」，沒寫到哪天、或還沒到的，就是現在還關著。因為裡面哪一區施工才關的，看不出關的是哪裡，不算 */
function since(all: string[], on: string, today: string): string {
  for (const s of all) {
    const m = FROM.exec(s), from = m && iso(m[1], m[2], m[3], on); if (!m || !from || /* 寫了到哪天的，closed.ts 照日子看 */ /(?:至|到|[~～–—-])\s*$/.test(s.slice(0, m.index)) || from > today || engine.daysBetween(from, today) > AGED || IF.test(s) || /因[^，]{2,16}(?:園區|遊憩區)|除夕|農曆|每[年月週]|固定|定期/.test(s)) continue;
    const rest = s.slice(s.indexOf('日', m.index) + 1), long = /(\d{1,2})\s*個月/.exec(rest); if ([...rest.matchAll(DAY)].some(d => iso(d[1], d[2], d[3], on) < today) || (long && engine.addDays(from, +long[1] * 31) < today)) continue;
    const at = Math.max(...[...'，。：:；;「'].map(c => s.lastIndexOf(c, m.index))) + 1, end = m.index + m[0].length, a = s.slice(at, end), b = a.length < MAX ? a : m[0], more = /^，\s*[^，。（(]{0,6}\d[^，。（(]{0,12}(?:開放|開園|開館)[^，。（(]{0,4}/.exec(s.slice(end))?.[0] ?? ''; return neat((b + more).length < MAX ? b + more : b);
  }
  return '';
}
/** 現在寫著沒有開放，照它的字：狀態欄（3 暫停、0 停止），或名字、幾點開那一格、說明裡寫的 */
export function holdOf(name: string, hours: string, status: unknown, all: string[], on: string, today: string): string {
  const tag = [...name.matchAll(/[（(]([^（()）]+)[）)]/g)].map(m => m[1]).find(x => HAS.test(x) && !IF.test(x)) ?? '', bits = hours.split(/[。;；]/).filter(s => !IF.test(s)).flatMap(s => s.split(/[，,()（）]/)).map(neat).filter(x => x.length < 25 && HAS.test(x) && !MINOR.test(x.replace(/^.*?起+/, '')));
  const flag = +String(status) === 3 ? '暫停開放' : +String(status) === 0 ? '停止開放' : ''; return neat(tag) || (flag && bits[0]) || (NEVER.test(neat(hours)) ? bits[0] : bits.find(x => NOW.test(x))) || since(all, on, today) || flag;
}
/** 講哪天起、到哪天沒開的那幾句 */
const noticesOf = (all: string[]) => [...new Set(all.flatMap(s => s.split(/[。！!※;；■▪*]/)).map(x => x.trim()).filter(x => x.length < 200 && /\d{1,2}\s*月|\d{3,4}[./]\d{1,2}[./]\d{1,2}/.test(x) && new RegExp(CLOSE).test(x)))];
/** 日子都補上年份，closed.ts 才知道是哪一年 */
const dated = (s: string, on: string) => s.replace(/([今明])年(?=\s*\d{1,2}\s*月)/g, (_, y) => `${+on.slice(0, 4) + +(y === '明')}年`).replace(/(?<![\d年月至到~～-]\s*|農曆)(?=\d{1,2}\s*月\s*\d{1,2}\s*日)/g, `${on.slice(0, 4)}年`);

/** 哪些單位的「拆好的時間」可以用。林業署的森林遊樂區沒寫文字，只填這一份，跟官網一樣；南投、基隆、屏東的跟他們自己寫的文字對不起來（圖書館寫成每天 08:00 開，24 小時寫成 01:00–12:59） */
const TRUSTED = /_345040000G_/;
type Raw = Record<string, any>;
/** 收成一個景點；位置不在台灣、名字不能用的沒有 */
export function sightOf(x: Raw, times: unknown, today: string): Sight | undefined {
  const [name, ...also] = namesOf(x?.AttractionName, x?.AlternateNames), lat = +(+x?.PositionLat).toFixed(5), lng = +(+x?.PositionLon).toFixed(5), on = String(x?.UpdateTime ?? '').slice(0, 10); if (!name || !(lat > 21.8 && lat < 26.5 && lng > 118.1 && lng < 122.2) || !engine.isISODate(on)) return;
  const when = text(x.ServiceTimeInfo), /** 「成功坑道/成功海灘」寫的時間不知道是哪一個的 */ many = /[、，,/／&＆]/.test(name), said = many ? undefined : when ? hoursOf(x.ServiceTimeInfo, today) : TRUSTED.test(String(x.AttractionID)) ? timesOf(times, today) : undefined;
  const fresh = engine.daysBetween(on, today) < AGED, words = [when, text(x.Remarks), text(x.Description)], news = fresh ? noticesOf(words) : [], hold = fresh ? holdOf(text(x.AttractionName), when, x.ServiceStatus, news, on, today).slice(0, MAX) : '', notice = news.map(s => dated(s, on)).join('。').slice(0, 300), url = text(x.WebsiteURL);
  return { name, also, keys: [...new Set([name, ...also].flatMap(n => keys(n)))], lat, lng, town: text(x.PostalAddress?.City) + text(x.PostalAddress?.Town), on, ...said, ...(hold && { hold }), ...(notice && { notice }), ...(/^https?:\/\/(?!goo\.gl\/)[^\s"'<>]{4,290}$/i.test(url) && { url }) };
}

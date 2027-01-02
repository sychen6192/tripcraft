// 用講的記帳。模型只負責把人話變成 JSON：買了什麼、多少、誰付、誰分。
// 加總、換匯、分帳、回答「花了多少」都由程式算，模型說的數字還會跟原話對一次。
// 不用 tool calling，也不帶行程和排行程的規則，所以小模型也做得來、回得快。自架和 artifact 共用。
import type { Plain } from './chat.ts';
import { balances, BASE, capOf, cash, CATS, costs, CUR, curName, curOf, guess, howSplit, nameOf, nowAt, people, rateRow, settle, sumUp, whenText, type Cat, type Cost, type Paid, type Row, type Who } from './money.ts';
import { int, word } from './fit.ts';
import { closing } from './salvage.ts';
import { addDays, isObj, todayISO, validISO, type Trip } from './trip.ts';

/** 給模型看的現況。人用名字、帳用編號，都不給真的代號 */
export interface Scene { today: string; when: string; now: string; cur: string; /** 第一個是說話的人 */ names: string[]; recent: { i: number; line: string }[] }
export interface Draft { name?: string; amount?: number; times?: number; /** 說的是一個人多少，幾個人分就乘幾 */ each?: true; cur?: string; payer?: string; /** 誰分；own 是自己的 */ split?: string[] | 'own' | Record<string, number>; cat?: Cat; date?: string }
export interface Ask { what: 'total' | 'settle' | 'budget'; cat?: Cat; date?: string; who?: string }
export interface Talk { add: Draft[]; edit: (Draft & { i: number })[]; drop: number[]; ask: Ask | null; /** 不是在講帳 */ other: boolean }

/** 看起來是在講帳，先走這條比較快；不確定的交給排行程的那位判斷 */
const NUM = /\d|[一二兩三四五六七八九十百千萬]{2,}/, MONEY = '(?:元|塊錢?|円|圓|日[圓幣]|台幣|臺幣|韓[元幣圜]|美[元金]|歐元|港幣|泰銖|人民幣|yen|won|usd|jpy|krw|eur|ntd?\\$?)';
const SPEND = new RegExp(`(?:我|你|他|她|們|\\p{Script=Han}{1,4})\\s*先?(?:付|墊|刷卡?|請客|請的)(?:了|的|錢|過)?|記(?:一筆|帳|下來?|個)|(?:花|刷|付|買)了|(?:[兩二三四五六七八九十\\d]\\s*(?:個)?人|大家|平均|對半|一起)\\s*(?:平?分|出)|平分|均分|\\bAA\\b|各付各|自己的`, 'iu');
/** 「晚餐 1200」「7-11 飲料 65」「早餐 100 午餐 200」 */
const PRICE = `(?:NT\\$|US\\$|[$¥￥₩€฿£])?\\s*\\d[\\d,]*(?:\\.\\d+)?\\s*${MONEY}?`, SHORT = new RegExp(`^(?:\\d{1,3}[\\p{Script=Han}A-Za-z-]\\S*\\s+[^\\d\\n]{0,14}?|[^\\d\\n]{1,14}?)\\s*${PRICE}\\s*[^\\d\\n]{0,10}$|^(?:[^\\d\\n]{0,9}?[\\p{Script=Han}A-Za-z]\\s*${PRICE}[\\s、，,。和]*){2,8}$`, 'iu');
const ASKING = /花了?多少|用了?多少(錢)?|(誰|我|你|他|她)?(還|該|要)?欠(誰|我|他|她|多少)|誰(要|該|還)?給誰|結清|結帳|分帳|怎麼分錢|(預算|錢)(還|剩|夠|超)|還剩(多少|幾)(錢|塊|元|預算)?|超支|總共花/, FIX = /(剛剛|剛才|上一筆|最後一筆|那筆|這筆|前面那).{0,12}(改|刪|拿掉|取消|不是|記錯|錯了|不要|應該)|(刪掉?|拿掉|取消).{0,8}(那|這|一)筆/;
/** 「咖啡 120」算一樣 */
const ITEM = new RegExp(`[\\p{Script=Han}A-Za-z]\\s*${PRICE}`, 'giu');
/** 這些字多半是在排行程，不是在記帳 */
const PLAN = /以下|以內|以上|左右就好|內的|便宜一?點|改成.{0,12}(點|天|站)|換成|推薦|找(一|間|家)|想(要|去|吃|住)|排(一|進|在)|安排|幫我(排|找|更新|調整|改)|改(住|搭|去|吃|到)|評[分價]|加(一|一?站|間|家)|預算.{0,5}\d/;
/** 這些數字不是錢：3 天、2 個人、9 點、10:30、3/12、第 3 次、20 公斤、CI 104 */
const COUNT = /\d{1,2}[:：]\d{2}|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}|\d+(?:\.\d+)?\s*(?:天|晚|夜|泊|點|分鐘|小時|公里|樓|號|車次|次|趟|班|路|線|月|日(?![圓幣元])|年|間|家|站|位|個?人|個|公斤|kg|公分|歲|度|折|星|%)|(?!NT|US|HK)[A-Z]{2}\s?\d{2,4}(?!\d)/g;
export function aboutMoney(s: string): boolean {
  if (s.length >= 200) return false; if (ASKING.test(s) || FIX.test(s)) return true; const rest = s.replace(COUNT, ' ').trim();
  return NUM.test(rest) && (SPEND.test(s) || SHORT.test(rest)) && !PLAN.test(s);
}

const line = (rows: Row[], c: Cost, me: string) => `${c.date.slice(5)} ${c.name} ${c.cur} ${c.amt} ${howSplit(rows, c, me).replace(/你/g, '我')}`;
/** 送出去之前把現況整理好；ids 留在自己這邊，回來時用編號對回去 */
export function sceneOf(rows: Row[], trip: Trip | null, me: string, date = todayISO()): { scene: Scene; ids: string[] } {
  const list = costs(rows).sort((a, b) => a.at - b.at).slice(-12), last = list.filter(c => c.date === date).at(-1);
  return { ids: list.map(c => c.id), scene: { today: date, when: whenText(trip, date), now: nowAt(trip, date)?.name ?? '', cur: last?.cur ?? curOf(trip, date), names: people(rows, me).filter(w => !w.out).map(w => (w.id === me ? '我' : w.name)), recent: list.map((c, k) => ({ i: k + 1, line: line(rows, c, me) })) } };
}

const rules = (today: string) => `你負責聽懂使用者要記的帳，轉成一個 JSON 物件。只輸出 JSON，不要解釋，不要自己算錢。他沒說的欄位就不要寫。

記帳：{"add":[{"name":"晚餐","amount":1200,"payer":"我","split":["我","小林"],"category":"餐飲"}]}
- name：買了什麼，幾個字就好。
- amount：他說的數字，「一萬二」寫 12000。
- times：說的是一人、一張、一杯多少時，總共幾份。不要自己乘。
- currency：有說是哪一國的錢才寫代碼，像 JPY、KRW、USD。只說「元」「塊」不要寫。
- payer：誰付的。
- split：哪些人分。「三個人分」「平分」「大家」就寫全部的人。每個人金額不同寫 {"我":500,"小林":700}。自己買自己的寫 "自己"。「小林請客」是不用還他，payer 和 split 都只寫小林。
- category：餐飲、交通、住宿、門票玩樂、購物、其他，選一個。
- date：有說是哪一天才寫。昨天是 ${addDays(today, -1)}，前天是 ${addDays(today, -2)}。
- 一次說好幾筆就放好幾個。

改以前記的：{"edit":[{"i":2,"amount":900}]}，i 是下面的編號，只寫要改的欄位。「剛剛那筆」是最後一筆。
刪掉：{"remove":[2]}
問花了多少、誰要給誰、預算剩多少：{"ask":{"what":"total"}}，what 是 total、settle 或 budget。有指定就加 "category"、"date"、"who"。
不是在講帳（例如要改行程、問景點）：{"other":true}

例子：
「船票每人 1200，兩個人，小林付的」→ {"add":[{"name":"船票","amount":1200,"times":2,"payer":"小林","category":"交通"}]}
「面膜 990 日幣，我自己買的」→ {"add":[{"name":"面膜","amount":990,"currency":"JPY","payer":"我","split":"自己","category":"購物"}]}
「小林還我 300」→ {"add":[{"name":"還錢","amount":300,"payer":"小林","split":["我"]}]}
「我們怎麼結清」→ {"ask":{"what":"settle"}}`;
export function talkPrompt(s: Scene, text: string): Plain[] {
  return [{ role: 'user', content: `${rules(s.today)}\n\n【現況】\n今天 ${s.today}${s.when ? `，${s.when}` : ''}。${s.now ? `照行程現在在「${s.now}」。` : ''}\n一起的人：${s.names.join('、')}。說話的是「我」。\n${s.recent.length ? `已經記的：\n${s.recent.map(r => `${r.i}. ${r.line}`).join('\n')}` : '還沒有記過帳。'}\n\n【使用者說】\n${text}` }];
}

const CATEGORY = new Map((Object.entries(CATS) as [Cat, string][]).flatMap(([k, v]) => [[k, k], [v, k]] as [string, Cat][]));
/** 每種錢在話裡會怎麼說：中文和符號、英文。英文前後不能接別的字母，免得 bus 也算 */
const SAY: Record<string, [string, string?]> = { TWD: ['[台臺]幣', 'NTD?|TWD'], JPY: ['日[圓幣元]|[円¥￥]', 'JPY|YEN'], KRW: ['韓[元幣圜]|₩', 'KRW|WON'], USD: ['美[元金]', 'USD|US(?=\\s*\\$)'], EUR: ['歐元|€', 'EURO?'], HKD: ['港[幣元]', 'HKD|HK(?=\\s*\\$)'], CNY: ['人民幣|[¥￥]', 'CNY|RMB'], THB: ['泰[銖幣]|฿', 'THB'], SGD: ['新幣|坡幣'], CHF: ['瑞郎'], VND: ['₫'], GBP: ['£'] };
const SAID = Object.keys(CUR).map(k => [k, new RegExp(`${[curName(k), ...(SAY[k] ?? []).slice(0, 1)].join('|')}|(?:^|[^A-Za-z])(?:${SAY[k]?.[1] ?? k})(?![A-Za-z])`, SAY[k]?.[1] ? 'i' : '')] as const);
const named = (s: string) => SAID.filter(([, re]) => re.test(s)).map(([k]) => k);
const toCur = (x: unknown) => { const s = typeof x === 'string' ? x.trim() : ''; return Object.hasOwn(CUR, s.toUpperCase()) ? s.toUpperCase() : named(s)[0]; };
const toNumber = (x: unknown) => { const n = typeof x === 'number' ? x : typeof x === 'string' ? Number(x.normalize('NFKC').replace(/[^\d.]/g, '') || NaN) : NaN; return isFinite(n) && n > 0 ? n : undefined; };
/** 模型寫的數字要在原話裡找得到。用國字、「1.2 萬」「3k」說的對不了，就相信它 */
const heard = (n: number, text: string) => { const s = text.normalize('NFKC').replace(/[,\s]/g, ''); return [...s.matchAll(/\d+(?:\.\d+)?/g)].some(m => Number(m[0]) === n) || /[一二兩三四五六七八九十百千萬]{2,}|[一二兩三四五六七八九半]\s*[百千萬]|\d(\.\d+)?[百千萬kK]/.test(s); };
// 小模型常漏掉的幾件事，話裡講得很明白的由程式自己認：單價、哪一國的錢、是不是自己的、在問什麼
const UNIT = /(?:每|一|1)\s*個?\s*[人位張杯份晚間盒碗件瓶包台輛次趟天粒顆條支雙套組]|(?:每|一|1)\s*個\s*(?:NT\$|[$¥￥])?\s*\d|單價|[x×*乘]\s*\d|\d\s*\/\s*個?\s*[人位張杯份晚間盒碗件瓶包]/i;
const EACH = /(?:每|一|1)\s*個?\s*[人位]\s*(?:各|是|要|付|出|票)?\s*(?:NT\$?|US\$|[$¥￥€₩])?\s*(?=[\d一二兩三四五六七八九十百千萬])|(\d\s*(?:元|塊錢?|円|日[圓幣])?\s*)(?:\/\s*個?\s*人|[一每]\s*[人位](?![吃喝去住用買玩]))/;
const OWN = /自己的|自己(?:買|花|付|吃|喝|用)|我個人/;
const asking = (s: string): Ask['what'] | null => (/預算|剩|超支|夠不夠/.test(s) ? 'budget' : /誰.{0,4}誰|結清|結帳|欠|怎麼分|[還給].{1,4}多少/.test(s) ? 'settle' : null);
function draft(x: Record<string, any>, raw: string, /** 這句話只講了一筆 */ solo: boolean): Draft {
  const text = raw.normalize('NFKC'), said = named(raw), wrote = toCur(x.currency), cur = wrote && said.includes(wrote) ? wrote : solo && said.length === 1 ? said[0] : undefined;
  const s = x.split, cat = CATEGORY.get(word(x.category).trim()), amount = toNumber(x.amount), unit = UNIT.test(text), str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const split = s === '自己' || s === 'own' ? 'own' as const : typeof s === 'string' && s.trim() ? s.split(/[、,，\s]+/).filter(Boolean) : Array.isArray(s) ? s.filter((v): v is string => typeof v === 'string' && !!v.trim()).map(v => v.trim()) : isObj(s) ? Object.fromEntries(Object.entries(s).flatMap(([k, v]) => { const n = toNumber(v); return n ? [[k.trim(), n]] : []; })) : undefined;
  // 說的是單價，模型卻自己乘好了：數字對得回去就收，不再乘一次
  const ok = !!amount && heard(amount, text), done = !!amount && !ok && unit && [...text.replace(/,/g, '').matchAll(/\d+(?:\.\d+)?/g)].some(m => { const k = amount / Number(m[0]); return Number.isInteger(k) && k > 1 && k <= 40; });
  const n = Number(x.times), each = ok && solo && EACH.test(text), many = !ok || !unit ? 0 : Number.isInteger(n) && n > 1 && n <= 40 ? n : solo && /\d\s*[x×*乘]\s*\d{1,2}(?!\d)/i.test(text) ? Number(/[x×*乘]\s*(\d{1,2})(?!\d)/i.exec(text)![1]) : each ? heads(text.replace(EACH, '$1 '), true) : 0, payer = str(x.payer, 20);
  const mine = solo && OWN.test(text) && /^(?:我|自己|本人)?$/.test(payer), has = split && (split === 'own' || (Array.isArray(split) ? split.length : Object.keys(split).length));
  return { ...(str(x.name, 40) && { name: str(x.name, 40) }), ...((ok || done) && { amount }), ...(many > 1 ? { times: many } : each && !many && { each: true as const }), ...(cur && { cur }), ...(payer && { payer }), ...(mine ? { split: 'own' as const } : has && { split }), ...(cat && { cat }), ...(validISO(x.date) && { date: x.date }) };
}
/** 從回覆裡找出 JSON。前後有廢話、包在程式碼區塊、多一個逗號都沒關係；一筆一個、add 寫了兩次、第二筆忘了左括號，也接得起來。
    模型有時會卡在同一個字一直寫，左括號找五百個就夠了 */
function pieces(raw: string): Record<string, any>[] {
  const s = raw.replace(/^[\s\S]*<\/think>/, '');
  const parse = (t: string): Record<string, any> | null => {
    const seen: Record<string, number> = {}, u = t.replace(/"(add|edit|remove)"\s*:/g, (_, k) => `"${k}${(seen[k] = (seen[k] ?? 0) + 1) > 1 ? seen[k] : ''}":`);
    for (const v of [u, u.replace(/,\s*([}\]])/g, '$1').replace(/[\n\r\t]+/g, ' ')]) try { const o = JSON.parse(v); if (isObj(o)) return o; } catch { /* 換下一種 */ }
    return null;
  };
  const scan = (t: string, ok: (o: Record<string, any>) => boolean) => { const out: Record<string, any>[] = []; for (let i = t.indexOf('{'), left = 100; i >= 0 && left--;) { const e = closing(t, i), o = e < 0 ? null : parse(t.slice(i, e)), hit = !!o && ok(o); if (hit) out.push(o!); i = t.indexOf('{', hit ? e : i + 1); } return out; };
  const whole = (o: object) => ['add', 'edit', 'remove', 'ask', 'other'].some(k => k in o), mend = s.replace(/\}\s*,\s*(?="(?:name|amount|i)"\s*:)/g, '},{');
  for (const [t, ok] of [[s, whole], [mend, whole], [s, (o: object) => 'amount' in o]] as const) { const out = scan(t, ok); if (out.length) return out; }
  return s.includes('{') ? scan(s, () => true).slice(0, 1) : [];
}
export function readTalk(raw: string, text: string): Talk | null {
  const found = pieces(raw); if (!found.length) return null; const index = (v: unknown) => { const n = Number(isObj(v) ? v.i : v); return Number.isInteger(n) && n > 0 ? n : 0; };
  const all = (key: string) => found.flatMap(o => Object.entries(o).flatMap(([k, v]): unknown[] => (k.replace(/\d+$/, '') !== key ? [] : Array.isArray(v) ? v : [v]))), bare = found.filter(o => 'amount' in o); // 少包一層 add 也認得
  const adds = [...all('add').filter(isObj), ...bare.filter(o => !index(o.i))], edits = [...all('edit').filter(isObj), ...bare].filter(index), solo = adds.length + edits.length === 1;
  const add = adds.map(x => draft(x, text, solo)), edit = edits.map(x => ({ ...draft(x, text, solo), i: index(x) })), drop = all('remove').map(index).filter(Boolean);
  const q = all('ask').find(x => isObj(x) || typeof x === 'string'), a: Record<string, any> | null = isObj(q) ? q : q ? { what: q } : null, cat = CATEGORY.get(word(a?.category).trim());
  const ask: Ask | null = a && { what: asking(text) ?? (['total', 'settle', 'budget'].includes(a.what) ? a.what : 'total'), ...(cat && { cat }), ...(validISO(a.date) && { date: a.date }), ...(typeof a.who === 'string' && a.who.trim() && { who: a.who.trim() }) };
  return { add, edit, drop, ask, other: !(add.length + edit.length + drop.length) && !ask };
}
/** 瀏覽器送來的現況，檢查過才用 */
export function readScene(x: unknown): Scene | undefined {
  if (!isObj(x) || !validISO(x.today) || !Array.isArray(x.names) || !Array.isArray(x.recent)) return; const s = (v: unknown, n: number) => word(v).replace(/\s+/g, ' ').slice(0, n);
  return { today: x.today, when: s(x.when, 20), now: s(x.now, 40), cur: toCur(x.cur) ?? BASE, names: x.names.slice(0, 40).map(v => s(v, 20)), recent: x.recent.filter(isObj).slice(-12).map((r, k) => ({ i: int(r.i) || k + 1, line: s(r.line, 160) })) };
}
export type Speak = (messages: Plain[]) => Promise<string>;
/** 問一次模型。聽不懂回 null */
export async function talk(speak: Speak, scene: Scene, text: string): Promise<Talk | null> { return readTalk(await speak(talkPrompt(scene, text)), text); }

// —— 聽懂之後：對回帳上的人和帳，寫成卡片。畫面這邊跑 ——
export interface Outcome { /** 要寫進帳本的 */ put: (Cost | Who | Paid)[]; drop: string[]; /** 一句一行，給人看 */ says: string[]; /** 說了但缺金額，要請他補 */ blank: Draft | null; ask: Ask | null }
/** 「我」「阿美」「小陳」對到人；大小寫、稱謂差一點也認得。對不到回空字串 */
function find(rows: Row[], me: string, name: string): string {
  const s = name.trim().toLowerCase(); if (/^(我|自己|本人|me)$/.test(s)) return me; const all = people(rows, me).filter(w => w.id !== me || w.name !== '我'), low = (w: Who) => w.name.toLowerCase();
  return (all.find(w => low(w) === s) ?? all.find(w => low(w).includes(s) || s.includes(low(w))))?.id ?? '';
}
const ALL = /^(大家|全部|所有人|全員|全部的人|每個人|我們)$/, HEADS = '零一二三四五六七八九十';
const toCount = (s: string) => (/^\d+$/.test(s) ? +s : s === '兩' ? 2 : Math.max(0, HEADS.indexOf(s)));
/** 「三個人分」說的是幾個人。any：後面沒接「分」也算 */
function heads(text: string, any = false): number { const m = (any ? /([\d一二兩三四五六七八九十]+)\s*個?[人位]/ : /([\d一二兩三四五六七八九十]+)\s*個?人\s*(?:平?分|出)/).exec(text.normalize('NFKC'))?.[1]; return m ? toCount(m) : 0; }
/** 話裡提到的日子：昨天、第 2 天、3/5。沒提到就是空的 */
function daysIn(text: string, today: string, trip: Trip | null): string[] {
  const s = text.normalize('NFKC'), out: string[] = [], back = (re: RegExp, n: number) => { if (re.test(s)) out.push(addDays(today, -n)); };
  back(/今[天晚早日]/, 0); back(/昨[天晚日]/, 1); back(/(^|[^大之以])前[天晚](?!氣)/, 2); back(/大前[天晚]/, 3);
  for (const m of s.matchAll(/第\s*([\d一二兩三四五六七八九十]+)\s*天/g)) { const d = trip?.days[toCount(m[1]) - 1]?.date; if (d) out.push(d); }
  for (const m of s.replace(/[出付各分佔的]\s*\d\/\d(?!\d)/g, ' ').matchAll(/(?:^|[^\d])(\d{1,2})\s*[/月]\s*(\d{1,2})(?!\d)/g)) { const y = +today.slice(0, 4), near = [y - 1, y, y + 1].map(v => `${v}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`).filter(validISO).sort((a, b) => Math.abs(Date.parse(a) - Date.parse(today)) - Math.abs(Date.parse(b) - Date.parse(today)))[0]; if (near) out.push(near); }
  return out;
}
/** 問的是哪一類。照話裡的字，不聽模型的 */
const TOPIC: [RegExp, Cat][] = [[/住|飯店|旅館|房/, 'stay'], [/[吃喝餐飯]/, 'food'], [/車|交通|油錢|機票/, 'ride'], [/玩|門票/, 'fun'], [/買|購物|逛/, 'shop']];
export function resolve(t: Talk, o: { rows: Row[]; me: string; trip: Trip | null; scene: Scene; ids: string[]; /** 原話 */ text: string; newId(kind: 'c' | 'p'): string; now?: number }): Outcome {
  const { me, scene, text } = o, out: Outcome = { put: [], drop: [], says: [], blank: null, ask: null }; let rows = o.rows;
  // 「第 2 筆」「剛剛那筆」「藥妝那筆」說的是哪一筆，話裡看得出來就不用模型給的編號
  const nth = /第\s*([\d一二兩三四五六七八九十]+)\s*筆/.exec(text.normalize('NFKC'))?.[1], hit = costs(rows).filter(c => o.ids.includes(c.id) && text.includes(c.name)), spot = nth ? toCount(nth) : /(?:剛|上一|最後|前一)[剛才那這的一記]*筆/.test(text) ? o.ids.length : hit.length === 1 ? o.ids.indexOf(hit[0].id) + 1 : 0;
  if (spot && t.add.length === 1 && !t.edit.length && !t.drop.length && /筆.{0,8}(?:改|應該|其實|不是|記錯)/.test(text)) t = { ...t, add: [], edit: [{ ...t.add[0], i: spot }] };
  if (spot && !t.add.length && t.edit.length + t.drop.length === 1) t = { ...t, edit: t.edit.map(d => ({ ...d, i: spot })), drop: t.drop.map(() => spot) };
  // 日子也一樣：沒提到就不改，提到一個就照那個；提到好幾個、或說的是星期幾，才看模型寫的
  const said = daysIn(text, scene.today, o.trip), solo = t.add.length + t.edit.length <= 1, dayOf = (wrote: string | undefined, none: string) => (wrote && (said.includes(wrote) || /[週周]|禮拜|星期/.test(text)) ? wrote : solo && said.length ? said[0] : none);
  // 話裡提到、名單上沒有的人，順手加進去；模型自己編的名字不理它
  const who = (n: string) => { if (!n) return ''; const id = find(rows, me, n), name = n.trim().slice(0, 20); if (id || !name || ALL.test(name) || !text.includes(name)) return id; const w: Who = { k: 'who', id: o.newId('p'), name }; rows = [...rows, w]; out.put.push(w); out.says.push(`把「${name}」加進分帳的名單了`); return w.id; };
  for (const d of [...t.add, ...t.edit]) for (const n of [d.payer, ...(Array.isArray(d.split) ? d.split : isObj(d.split) ? Object.keys(d.split) : [])]) if (n) who(n);
  const crew = people(rows, me).filter(w => !w.out).map(w => w.id), group = crew.length > 1, own = { to: [me], mine: true as const };
  const share = (s: Draft['split'], by: string, amt: number): Pick<Cost, 'to' | 'parts' | 'mine'> | null => {
    if (!group || s === 'own') return own; if (!s) return null;
    if (Array.isArray(s)) { const to = [...new Set(s.flatMap(n => (ALL.test(n) ? crew : [who(n)])))].filter(Boolean); return !to.length ? null : to.length === 1 && to[0] === me && by === me ? own : { to }; }
    const parts = Object.fromEntries(Object.entries(s).map(([n, v]) => [who(n), v] as const).filter(([id]) => id)), to = Object.keys(parts), sum = Object.values(parts).reduce((a, b) => a + b, 0);
    return !to.length ? null : Math.abs(sum - amt) < 0.01 ? { to, parts } : { to };
  };
  // 「我還阿美 500」「小陳請客」的句型很固定，誰對誰直接從話裡看
  const names = ['我', ...people(rows, me).slice(1).map(w => w.name)].map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), gave = `(${names})\\s*(?:已經|剛剛|剛才|剛|先|把錢|昨天|今天)*\\s*[還給轉匯](?:了|給|錢|帳|款)*\\s*`;
  const pair = solo ? new RegExp(`${gave}(${names})[\\s，,]*(?:了|錢|NT|[$¥￥\\d一二兩三四五六七八九十])`).exec(text) ?? new RegExp(`${gave}[^\\d，,]{0,4}[\\d,]+\\s*[元塊]?錢?\\s*給了?\\s*(${names})`).exec(text) : null;
  const treat = solo ? new RegExp(`(${names})\\s*請(?:客|的|大家|我們?|${names})(?!\\s*[先幫付代墊])`).exec(text)?.[1] : '';
  // 「我吃 2000、阿美吃 3000」：加起來對得上才算
  const bits = solo ? Object.fromEntries([...text.normalize('NFKC').matchAll(new RegExp(`(${names})\\s*(?:的|吃了?|喝了?|點了?|算|分)?\\s*(?:NT\\$|[$¥])?\\s*(\\d[\\d,]*(?:\\.\\d+)?)`, 'g'))].map(m => [m[1], Number(m[2].replace(/,/g, ''))])) : {}, total = Object.values(bits).reduce((a, b) => a + b, 0), parted = Object.keys(bits).length > 1;
  const tell = (c: Cost, how: string, times = 1) => out.says.push(`${how}${c.name} ${cash(c.amt, c.cur)}${times > 1 ? `（${cash(c.amt / times, c.cur)} × ${times}）` : ''}${group ? '，' + howSplit(rows, c, me) : ''}${c.date === scene.today ? '' : `（${whenText(o.trip, c.date).replace('　', ' ')}）`}`);
  for (const x of t.add) {
    const d: Draft = parted && (!x.amount || x.amount === total || Object.values(bits).includes(x.amount)) ? { ...x, amount: total, split: bits, times: undefined, each: undefined } : x;
    const one = d.amount ?? (isObj(d.split) ? Object.values(d.split).reduce((a, b) => a + b, 0) : 0), name = d.name || (d.cat && d.cat !== guess(scene.now) ? CATS[d.cat] : scene.now) || '花費'; if (!one) { out.blank ??= { ...d, name }; continue; }
    const by = who(treat || pair?.[1] || d.payer || '') || me, cat = guess(name) ?? d.cat ?? (name === scene.now ? 'fun' : 'other'), cur = d.cur ?? scene.cur, date = dayOf(d.date, scene.today), at = (o.now ?? Date.now()) + out.put.length;
    // 沒說怎麼分：吃的、坐車、住的、玩的多半是一起的，買東西多半是自己的
    const split = share(treat ? [treat] : pair ? [pair[2]] : d.split, by, one * (d.times ?? 1)) ?? (cat === 'shop' && by === me ? own : { to: crew }), times = d.times ?? (d.each ? split.to.length : 1), amt = one * times, to = split.to[0];
    // 還錢不是花費，記成誰給了誰。結清的金額是台幣，沒說哪一國的錢就當台幣
    if (to !== by && (pair || (split.to.length === 1 && /^[還給匯轉]|[錢款]$/.test(name) && /[還給匯轉]/.test(text)))) {
      const rate = !d.cur || d.cur === BASE ? 1 : rateRow(rows, d.cur)?.rate; if (!rate) { out.says.push(`還不知道${curName(d.cur!)}的匯率，換成台幣再說一次`); continue; }
      const p: Paid = { k: 'paid', id: o.newId('c'), from: by, to, amt: Math.max(1, Math.round(amt * rate)), date, at }; out.put.push(p); out.says.push(`記好了：${nameOf(rows, by, me)}給${nameOf(rows, to, me)} ${cash(p.amt)}`); continue;
    }
    const c: Cost = { k: 'cost', id: o.newId('c'), name, amt, cur, rate: cur === BASE ? 1 : null, date, cat, by, ...split, at };
    if (c.mine) c.by = me; out.put.push(c); tell(c, '記好了：', times);
    const n = t.add.length === 1 ? heads(text) || (EACH.test(text) ? heads(text.replace(EACH, '$1 '), true) : 0) : 0; if (n > 1 && n !== c.to.length) out.says.push(c.mine ? `你說 ${n} 個人分，但名單上只有你，先記成你自己的。到記帳頁加上名字再改` : `你說 ${n} 個人分，名單上是 ${c.to.length} 個人，先照名單算`);
  }
  // 說了好幾樣，模型卻只寫一樣：講一聲，不要默默漏掉
  if (t.add.length && !parted && !UNIT.test(text) && (text.normalize('NFKC').replace(COUNT, ' ').match(ITEM)?.length ?? 0) > t.add.length) out.says.push('好像還有沒聽到的，有漏的話再說一次');
  for (const d of t.edit) {
    const old = costs(rows).find(c => c.id === o.ids[d.i - 1]); if (!old) continue; const amt = d.amount ? d.amount * (d.times ?? (d.each ? old.to.length : 1)) : old.amt, by = (d.payer && who(d.payer)) || old.by, { parts, mine, ...rest } = old, cur = d.cur ?? old.cur;
    // 金額變了，原本各自多少就不準了；自己的帳換別人付，就變成一起的
    const s = d.split ? share(d.split, by, amt) : null, c: Cost = { ...rest, amt, by, cur, rate: cur === old.cur ? old.rate : cur === BASE ? 1 : null, ...(d.name && { name: d.name }), ...(d.cat && { cat: d.cat }), date: dayOf(d.date, old.date), ...(s ?? (mine ? (by === me ? own : { to: crew }) : amt === old.amt && parts ? { parts } : {})) };
    if (c.mine) c.by = me; out.put.push(c); tell(c, '改好了：');
  }
  for (const i of t.drop) { const old = costs(rows).find(c => c.id === o.ids[i - 1]); if (old) { out.drop.push(old.id); out.says.push(`刪掉了：${old.name} ${cash(old.amt, old.cur)}`); } }
  if (t.ask) { const cat = TOPIC.find(([re]) => re.test(text))?.[1], date = dayOf(t.ask.date, ''), name = t.ask.who && text.includes(t.ask.who) ? t.ask.who : people(rows, me).slice(1).find(w => text.includes(w.name) && !/我(?!們)/.test(text))?.name; out.ask = { what: t.ask.what, ...(cat && { cat }), ...(date && { date }), ...(name && { who: name }) }; }
  return out;
}
/** 回答「花了多少」「誰要給誰」。數字都是算出來的 */
export function answer(rows: Row[], me: string, a: Ask, trip: Trip | null, today = todayISO()): string {
  const id = a.who ? find(rows, me, a.who) || me : me, you = nameOf(rows, id, me), f = { ...(a.cat && { cat: a.cat }), ...(a.date && { from: a.date, to: a.date }) }, s = sumUp(rows, id, f), group = people(rows, me).length > 1;
  const when = !a.date ? '' : a.date === today ? '今天' : a.date === addDays(today, -1) ? '昨天' : whenText(trip, a.date).replace('　', '（') + '）', on = a.cat ? CATS[a.cat] : '', blank = s.blank ? `另外有 ${s.blank} 筆還沒有匯率，沒算進去。` : '';
  if (!costs(rows).length) return '還沒有記過帳。';
  if (a.what === 'settle') { const m = settle(balances(rows)); return !group ? '現在只有你一個人，沒有要結清的。' : !m.length ? '現在誰都不欠誰。' : m.map(x => `${nameOf(rows, x.from, me)}要給${nameOf(rows, x.to, me)} ${cash(x.amt)}`).join('；') + '。' + blank; }
  if (a.what === 'budget') { const cap = capOf(rows, me), all = sumUp(rows, me).spent; return cap === null ? `你花了 ${cash(all)}。還沒設預算，到記帳頁點「設預算」就能看還剩多少。` : `預算 ${cash(cap)}，花了 ${cash(all)}，${all > cap ? `超過 ${cash(all - cap)}` : `還剩 ${cash(cap - all)}`}。${blank}`; }
  const lead = `${when}${you}${on && '在' + on}花了 ${cash(s.spent)}`; return `${lead}${group && s.all ? `，大家一起的總共 ${cash(s.all)}` : ''}。${!on && s.cats.length > 1 ? `最多的是${s.cats.slice(0, 2).map(([k, v]) => `${CATS[k]} ${cash(v)}`).join('、')}。` : ''}${blank}`;
}

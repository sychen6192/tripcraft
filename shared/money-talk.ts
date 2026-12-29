// 用講的記帳。模型只負責把人話變成 JSON：買了什麼、多少、誰付、誰分。
// 加總、換匯、分帳、回答「花了多少」都由程式算，模型說的數字還會跟原話對一次。
// 不用 tool calling，也不帶行程和排行程的規則，所以小模型也做得來、回得快。自架和 artifact 共用。
import type { Plain } from './chat.ts';
import { balances, BASE, capOf, cash, CATS, costs, CUR, curName, curOf, guess, howSplit, nameOf, nowAt, people, settle, sumUp, whenText, type Cat, type Cost, type Row, type Who } from './money.ts';
import { closing } from './salvage.ts';
import { addDays, isObj, todayISO, validISO, type Trip } from './trip.ts';

/** 給模型看的現況。人用名字、帳用編號，都不給真的代號 */
export interface Scene { today: string; when: string; now: string; cur: string; /** 第一個是說話的人 */ names: string[]; recent: { i: number; line: string }[] }
export interface Draft { name?: string; amount?: number; times?: number; cur?: string; payer?: string; /** 誰分；own 是自己的 */ split?: string[] | 'own' | Record<string, number>; cat?: Cat; date?: string }
export interface Ask { what: 'total' | 'settle' | 'budget'; cat?: Cat; date?: string; who?: string }
export interface Talk { add: Draft[]; edit: (Draft & { i: number })[]; drop: number[]; ask: Ask | null; /** 不是在講帳 */ other: boolean }

/** 看起來是在講帳，先走這條比較快；不確定的交給排行程的那位判斷 */
const NUM = /\d|[一二兩三四五六七八九十百千萬]{2,}/, MONEY = '(?:元|塊錢?|円|圓|日[圓幣]|台幣|臺幣|韓[元幣圜]|美[元金]|歐元|港幣|泰銖|人民幣|yen|won|usd|jpy|krw|eur|ntd?\\$?)';
const SPEND = new RegExp(`(?:我|你|他|她|們|\\p{Script=Han}{1,4})\\s*先?(?:付|墊|刷卡?|請客?)(?:了|的|錢|過)?|記(?:一筆|帳|下來?|個)|(?:花|刷|付|買)了|(?:[兩二三四五六七八九十\\d]\\s*(?:個)?人|大家|平均|對半|一起)\\s*(?:平?分|出)|平分|均分|\\bAA\\b|各付各|自己的`, 'iu');
const SHORT = new RegExp(`^[^\\d\\n]{1,14}?\\s*(?:NT\\$|US\\$|[$¥￥₩€฿£])?\\s*\\d[\\d,]*(?:\\.\\d+)?\\s*${MONEY}?\\s*[^\\d\\n]{0,10}$`, 'iu');
const ASKING = /花了?多少|用了?多少(錢)?|(誰|我|你|他|她)?(還|該|要)?欠(誰|我|他|她|多少)|誰(要|該|還)?給誰|結清|結帳|分帳|怎麼分錢|(預算|錢)(還|剩|夠|超)|還剩(多少|幾)(錢|塊|元|預算)?|超支|總共花/, FIX = /(剛剛|剛才|上一筆|最後一筆|那筆|這筆|前面那).{0,12}(改|刪|拿掉|取消|不是|記錯|錯了|不要|應該)|(刪掉?|拿掉|取消).{0,8}(那|這|一)筆/;
/** 這些字多半是在排行程，不是在記帳 */
const PLAN = /以下|以內|以上|左右就好|內的|便宜一?點|改成.{0,12}(點|天|站)|換成|推薦|找(一|間|家)|想(要|去|吃|住)|排(一|進|在)|安排|加(一|一?站|間|家)|預算\s*(約|大概|抓|是|改)?\s*\d|\d\s*(天|晚|夜|泊|點|分鐘|小時|公里|樓|號|車次|班|路|線|月|日(?![圓幣元])|年|位|間|家|站|人(?!\s*平?分)|個(?!人\s*平?分))/;
export const aboutMoney = (s: string) => s.length < 200 && (ASKING.test(s) || FIX.test(s) || (NUM.test(s) && (SPEND.test(s) || SHORT.test(s.trim())) && !PLAN.test(s)));

const line = (rows: Row[], c: Cost, me: string) => `${c.date.slice(5)} ${c.name} ${c.cur} ${c.amt} ${howSplit(rows, c, me).replace(/你/g, '我')}`;
/** 送出去之前把現況整理好；ids 留在自己這邊，回來時用編號對回去 */
export function sceneOf(rows: Row[], trip: Trip | null, me: string, date = todayISO()): { scene: Scene; ids: string[] } {
  const list = costs(rows).sort((a, b) => a.at - b.at).slice(-12), last = list.filter(c => c.date === date).at(-1);
  return { ids: list.map(c => c.id), scene: { today: date, when: whenText(trip, date), now: nowAt(trip, date)?.name ?? '', cur: last?.cur ?? curOf(trip, date), names: people(rows, me).filter(w => !w.out).map(w => (w.id === me ? '我' : w.name)), recent: list.map((c, k) => ({ i: k + 1, line: line(rows, c, me) })) } };
}

const RULES = `你負責聽懂使用者要記的帳，轉成一個 JSON 物件。只輸出 JSON，不要解釋，不要自己算錢。

記帳：{"add":[{"name":"晚餐","amount":1200,"currency":"TWD","payer":"我","split":["我","阿美"],"category":"餐飲","date":"2027-03-05"}]}
- name：買了什麼，幾個字就好。沒說就不要寫。
- amount：他說的數字，「一萬二」寫 12000。「一人 500，三個人」寫 "amount":500,"times":3，不要自己乘。
- currency：代碼，像 TWD、JPY、KRW、USD、EUR。沒說是哪一國的錢，或只說「元」「塊」，就不要寫。
- payer：誰付的，沒說就不要寫。
- split：哪些人分。「三個人分」「平分」「大家」就寫全部的人。每個人金額不同寫 {"我":500,"阿美":700}。自己買自己的寫 "自己"。「阿美請客」是不用還她，payer 和 split 都只寫阿美。沒說怎麼分就不要寫。
- category：餐飲、交通、住宿、門票玩樂、購物、其他，選一個。
- date：沒說就不要寫，昨天、前天照今天往回推。
- 一次說好幾筆就放好幾個。

改以前記的：{"edit":[{"i":2,"amount":900}]}，i 是下面的編號，只寫要改的欄位。「剛剛那筆」是最後一筆。
刪掉：{"remove":[2]}
問花了多少、誰要給誰、預算剩多少：{"ask":{"what":"total"}}，what 是 total、settle 或 budget。有指定就加 "category"、"date"、"who"。
不是在講帳（例如要改行程、問景點）：{"other":true}`;
export function talkPrompt(s: Scene, text: string): Plain[] {
  return [{ role: 'user', content: `${RULES}\n\n【現況】\n今天 ${s.today}${s.when ? `，${s.when}` : ''}。${s.now ? `照行程現在在「${s.now}」。` : ''}\n一起的人：${s.names.join('、')}。說話的是「我」。\n${s.recent.length ? `已經記的：\n${s.recent.map(r => `${r.i}. ${r.line}`).join('\n')}` : '還沒有記過帳。'}\n\n【使用者說】\n${text}` }];
}

const CATEGORY = new Map((Object.entries(CATS) as [Cat, string][]).flatMap(([k, v]) => [[k, k], [v, k]] as [string, Cat][])), ALIAS: [RegExp, string][] = [[/^(NT\$?|NTD|臺幣|新台幣|新臺幣)$/i, 'TWD'], [/^(日幣|円|YEN|日元)$/i, 'JPY'], [/^(韓幣|韓圜|WON)$/i, 'KRW'], [/^(美金|USD\$?|US\$)$/i, 'USD'], [/^(EURO)$/i, 'EUR'], [/^(RMB)$/i, 'CNY'], [/^泰幣$/, 'THB']];
const toCur = (x: unknown) => { const s = typeof x === 'string' ? x.trim() : ''; if (Object.hasOwn(CUR, s.toUpperCase())) return s.toUpperCase(); return ALIAS.find(([re]) => re.test(s))?.[1] ?? Object.keys(CUR).find(k => curName(k) === s); };
const toNumber = (x: unknown) => { const n = typeof x === 'number' ? x : typeof x === 'string' ? Number(x.normalize('NFKC').replace(/[^\d.]/g, '') || NaN) : NaN; return isFinite(n) && n > 0 ? n : undefined; };
/** 模型寫的數字要在原話裡找得到。用國字、「1.2 萬」「3k」說的對不了，就相信它 */
const heard = (n: number, text: string) => { const s = text.normalize('NFKC').replace(/[,\s]/g, ''); return [...s.matchAll(/\d+(?:\.\d+)?/g)].some(m => Number(m[0]) === n) || /[一二兩三四五六七八九十百千萬]{2,}|[一二兩三四五六七八九半]\s*[百千萬]|\d(\.\d+)?[百千萬kK]/.test(s); };
function draft(x: Record<string, any>, text: string): Draft {
  const s = x.split, cat = CATEGORY.get(String(x.category ?? '').trim()), amount = toNumber(x.amount), times = Number(x.times), cur = toCur(x.currency), str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const split = s === '自己' || s === 'own' ? 'own' as const : typeof s === 'string' && s.trim() ? s.split(/[、,，\s]+/).filter(Boolean) : Array.isArray(s) ? s.filter((v): v is string => typeof v === 'string' && !!v.trim()).map(v => v.trim()) : isObj(s) ? Object.fromEntries(Object.entries(s).flatMap(([k, v]) => { const n = toNumber(v); return n ? [[k.trim(), n]] : []; })) : undefined;
  return { ...(str(x.name, 40) && { name: str(x.name, 40) }), ...(amount && heard(amount, text) && { amount }), ...(Number.isInteger(times) && times > 1 && times <= 40 && { times }), ...(cur && { cur }), ...(str(x.payer, 20) && { payer: str(x.payer, 20) }), ...(split && (split === 'own' || (Array.isArray(split) ? split.length : Object.keys(split).length)) && { split }), ...(cat && { cat }), ...(validISO(x.date) && { date: x.date }) };
}
/** 從回覆裡找出 JSON。前後有廢話、包在程式碼區塊、少逗號都沒關係 */
export function readTalk(raw: string, text: string): Talk | null {
  const s = raw.replace(/^[\s\S]*<\/think>/, ''); let o: any = null;
  for (let i = s.indexOf('{'); i >= 0 && !o; i = s.indexOf('{', i + 1)) { const e = closing(s, i); if (e < 0) continue; const src = s.slice(i, e); for (const t of [src, src.replace(/,\s*([}\]])/g, '$1').replace(/[\n\r\t]+/g, ' ')]) try { o ??= JSON.parse(t); } catch { /* 換下一種 */ } }
  if (!isObj(o)) return null; const list = (v: unknown) => (Array.isArray(v) ? v : isObj(v) ? [v] : []).filter(isObj), index = (v: unknown) => { const n = Number(isObj(v) ? v.i : v); return Number.isInteger(n) && n > 0 ? n : 0; };
  // 少包一層 add 也認得
  const add = list(o.add ?? (o.amount !== undefined ? o : [])).map(x => draft(x, text)), edit = list(o.edit).filter(index).map(x => ({ ...draft(x, text), i: index(x) })), drop = (Array.isArray(o.remove) ? o.remove : o.remove !== undefined ? [o.remove] : []).map(index).filter(Boolean);
  const a: Record<string, any> | null = isObj(o.ask) ? o.ask : typeof o.ask === 'string' ? { what: o.ask } : null, cat = CATEGORY.get(String(a?.category ?? '').trim());
  const ask: Ask | null = a && { what: ['total', 'settle', 'budget'].includes(a.what) ? a.what : 'total', ...(cat && { cat }), ...(validISO(a.date) && { date: a.date }), ...(typeof a.who === 'string' && a.who.trim() && { who: a.who.trim() }) };
  const t: Talk = { add, edit, drop, ask, other: false };
  return { ...t, other: !(add.length + edit.length + drop.length) && !t.ask };
}
/** 瀏覽器送來的現況，檢查過才用 */
export function readScene(x: unknown): Scene | undefined {
  if (!isObj(x) || !validISO(x.today) || !Array.isArray(x.names) || !Array.isArray(x.recent)) return; const s = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').slice(0, n);
  return { today: x.today, when: s(x.when, 20), now: s(x.now, 40), cur: toCur(x.cur) ?? BASE, names: x.names.slice(0, 40).map(v => s(v, 20)), recent: x.recent.filter(isObj).slice(-12).map((r, k) => ({ i: Number(r.i) || k + 1, line: s(r.line, 160) })) };
}
export type Speak = (messages: Plain[]) => Promise<string>;
/** 問一次模型。聽不懂回 null */
export async function talk(speak: Speak, scene: Scene, text: string): Promise<Talk | null> { return readTalk(await speak(talkPrompt(scene, text)), text); }

// —— 聽懂之後：對回帳上的人和帳，寫成卡片。畫面這邊跑 ——
export interface Outcome { /** 要寫進帳本的 */ put: (Cost | Who)[]; drop: string[]; /** 一句一行，給人看 */ says: string[]; /** 說了但缺金額，要請他補 */ blank: Draft | null }
/** 「我」「阿美」「小陳」對到人；大小寫、稱謂差一點也認得。對不到回空字串 */
function find(rows: Row[], me: string, name: string): string {
  const s = name.trim().toLowerCase(); if (/^(我|自己|本人|me)$/.test(s)) return me; const all = people(rows, me).filter(w => w.id !== me || w.name !== '我'), low = (w: Who) => w.name.toLowerCase();
  return (all.find(w => low(w) === s) ?? all.find(w => low(w).includes(s) || s.includes(low(w))))?.id ?? '';
}
const ALL = /^(大家|全部|所有人|全員|全部的人|每個人|我們)$/, HEADS = '零一二三四五六七八九十';
/** 「三個人分」說的是幾個人 */
function heads(text: string): number { const m = /([\d一二兩三四五六七八九十]+)\s*個?人\s*(?:平?分|出)/.exec(text.normalize('NFKC'))?.[1]; return !m ? 0 : /^\d+$/.test(m) ? +m : m === '兩' ? 2 : Math.max(0, HEADS.indexOf(m)); }
export function resolve(t: Talk, o: { rows: Row[]; me: string; trip: Trip | null; scene: Scene; ids: string[]; /** 原話 */ text: string; newId(kind: 'c' | 'p'): string; now?: number }): Outcome {
  const { me, scene, text } = o, out: Outcome = { put: [], drop: [], says: [], blank: null }; let rows = o.rows;
  // 話裡提到、名單上沒有的人，順手加進去；模型自己編的名字不理它
  const who = (n: string) => { const id = find(rows, me, n), name = n.trim().slice(0, 20); if (id || !name || ALL.test(name) || !text.includes(name)) return id; const w: Who = { k: 'who', id: o.newId('p'), name }; rows = [...rows, w]; out.put.push(w); out.says.push(`把「${name}」加進分帳的名單了`); return w.id; };
  for (const d of [...t.add, ...t.edit]) for (const n of [d.payer, ...(Array.isArray(d.split) ? d.split : isObj(d.split) ? Object.keys(d.split) : [])]) if (n) who(n);
  const crew = people(rows, me).filter(w => !w.out).map(w => w.id), group = crew.length > 1, own = { to: [me], mine: true as const };
  const share = (s: Draft['split'], by: string, amt: number): Pick<Cost, 'to' | 'parts' | 'mine'> | null => {
    if (!group || s === 'own') return own; if (!s) return null;
    if (Array.isArray(s)) { const to = [...new Set(s.flatMap(n => (ALL.test(n) ? crew : [who(n)])))].filter(Boolean); return !to.length ? null : to.length === 1 && to[0] === me && by === me ? own : { to }; }
    const parts = Object.fromEntries(Object.entries(s).map(([n, v]) => [who(n), v] as const).filter(([id]) => id)), to = Object.keys(parts), sum = Object.values(parts).reduce((a, b) => a + b, 0);
    return !to.length ? null : Math.abs(sum - amt) < 0.01 ? { to, parts } : { to };
  };
  const tell = (c: Cost, how: string) => out.says.push(`${how}${c.name} ${cash(c.amt, c.cur)}${group ? '，' + howSplit(rows, c, me) : ''}${c.date === scene.today ? '' : `（${whenText(o.trip, c.date).replace('　', ' ')}）`}`);
  for (const d of t.add) {
    const amt = (d.amount ?? (isObj(d.split) ? Object.values(d.split).reduce((a, b) => a + b, 0) : 0)) * (d.times ?? 1), name = d.name || (d.cat && d.cat !== guess(scene.now) ? CATS[d.cat] : scene.now) || '花費'; if (!amt) { out.blank ??= { ...d, name }; continue; }
    const by = (d.payer && who(d.payer)) || me, cat = guess(name) ?? d.cat ?? (name === scene.now ? 'fun' : 'other'), cur = d.cur ?? scene.cur;
    // 沒說怎麼分：吃的、坐車、住的、玩的多半是一起的，買東西多半是自己的
    const c: Cost = { k: 'cost', id: o.newId('c'), name, amt, cur, rate: cur === BASE ? 1 : null, date: d.date ?? scene.today, cat, by, to: crew, at: (o.now ?? Date.now()) + out.put.length, ...(share(d.split, by, amt) ?? (cat === 'shop' && by === me ? own : {})) };
    if (c.mine) c.by = me; out.put.push(c); tell(c, '記好了：');
    const n = t.add.length === 1 ? heads(text) : 0; if (n > 1 && n !== c.to.length) out.says.push(c.mine ? `你說 ${n} 個人分，但名單上只有你，先記成你自己的。到記帳頁加上名字再改` : `你說 ${n} 個人分，名單上是 ${c.to.length} 個人，先照名單算`);
  }
  for (const d of t.edit) {
    const old = costs(rows).find(c => c.id === o.ids[d.i - 1]); if (!old) continue; const amt = d.amount ? d.amount * (d.times ?? 1) : old.amt, by = (d.payer && who(d.payer)) || old.by, { parts, mine, ...rest } = old, cur = d.cur ?? old.cur;
    // 金額變了，原本各自多少就不準了；自己的帳換別人付，就變成一起的
    const s = d.split ? share(d.split, by, amt) : null, c: Cost = { ...rest, amt, by, cur, rate: cur === old.cur ? old.rate : cur === BASE ? 1 : null, ...(d.name && { name: d.name }), ...(d.cat && { cat: d.cat }), ...(d.date && { date: d.date }), ...(s ?? (mine ? (by === me ? own : { to: crew }) : amt === old.amt && parts ? { parts } : {})) };
    if (c.mine) c.by = me; out.put.push(c); tell(c, '改好了：');
  }
  for (const i of t.drop) { const old = costs(rows).find(c => c.id === o.ids[i - 1]); if (old) { out.drop.push(old.id); out.says.push(`刪掉了：${old.name} ${cash(old.amt, old.cur)}`); } }
  return out;
}
/** 回答「花了多少」「誰要給誰」。數字都是算出來的 */
export function answer(rows: Row[], me: string, a: Ask, trip: Trip | null, today = todayISO()): string {
  const id = a.who ? find(rows, me, a.who) || me : me, you = nameOf(rows, id, me), f = { ...(a.cat && { cat: a.cat }), ...(a.date && { from: a.date, to: a.date }) }, s = sumUp(rows, id, f), group = people(rows, me).length > 1;
  const when = !a.date ? '' : a.date === today ? '今天' : a.date === addDays(today, -1) ? '昨天' : whenText(trip, a.date).replace('　', '（') + '）', on = a.cat ? CATS[a.cat] : '', blank = s.blank ? `另外有 ${s.blank} 筆還沒有匯率，沒算進去。` : '';
  if (!costs(rows).length) return '還沒有記過帳。';
  if (a.what === 'settle') { const m = settle(balances(rows)); return !group ? '現在只有你一個人，沒有要結清的。' : !m.length ? '目前互不相欠。' : m.map(x => `${nameOf(rows, x.from, me)}要給${nameOf(rows, x.to, me)} ${cash(x.amt)}`).join('；') + '。' + blank; }
  if (a.what === 'budget') { const cap = capOf(rows, me), all = sumUp(rows, me).spent; return cap === null ? `你花了 ${cash(all)}。還沒設預算，到記帳頁點「設預算」就能看還剩多少。` : `預算 ${cash(cap)}，花了 ${cash(all)}，${all > cap ? `超過 ${cash(all - cap)}` : `還剩 ${cash(cap - all)}`}。${blank}`; }
  const lead = `${when}${you}${on && '在' + on}花了 ${cash(s.spent)}`; return `${lead}${group && s.all ? `，大家一起的總共 ${cash(s.all)}` : ''}。${!on && s.cats.length > 1 ? `最多的是${s.cats.slice(0, 2).map(([k, v]) => `${CATS[k]} ${cash(v)}`).join('、')}。` : ''}${blank}`;
}

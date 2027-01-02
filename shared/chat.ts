import type { UIMessage } from 'ai';
import type { Ask } from './ask.ts';
import type { Talk } from './money-talk.ts';
import type { Op } from './trip.ts';
import { chat } from './words.ts';

/** 串流裡自訂的資料：op 和 status 是過場，不進訊息紀錄；did 是這輪改了什麼；pass 是自動檢核後又跑了一次的分界；money 是聽懂的帳（過場），cost 是畫面記好後寫上去的那幾行；ask 是排之前畫面問了哪幾題；doubt 是這輪新寫、但查不到的地方；swap 是查不到、換成附近真的有的那幾家 */
export type Data = { op: Op; status: string; /** 連線斷了，正在重接（過場，畫面這邊自己加的） */ lost: boolean; did: string; pass: number; money: Talk; cost: string; ask: Ask[]; doubt: string[]; swap: [string, string][] };
export type Msg = UIMessage<never, Data>;

/** 思考內容偶爾會混進回覆，而且只看得到結尾的標籤：整段拿掉，只留後面真正要說的 */
export const unthink = (s: string) => s.replace(/^[\s\S]*<\/think>\s*/, '');
/** 工具呼叫寫壞或推論伺服器沒認出來時，會變成一段標記漏在回覆裡 */
const LEAK = /<tool_call>[\s\S]*?(<\/tool_call>|$)|<function=[\s\S]*?(<\/function>|$)|\[TOOL_CALLS\][\s\S]*$|(```\w*\s*)?\{\s*"name"\s*:\s*"(set_|insert_day|remove_day|search_places|get_weather|web_search|suggest_|ledger)[\s\S]*$/g;
export const leaked = (s: string) => s.search(LEAK) >= 0;
const clean = (s: string) => unthink(s).replace(LEAK, '').trim();
/** 真正要說的話。工具呼叫之間的「讓我再查一下」是過程，每一次只留最後那段 */
export function textOf(m: Msg): string {
  const says: string[] = ['']; let fresh = true;
  for (const p of m.parts) {
    if (p.type === 'data-pass') { says.push(''); fresh = true; }
    else if (p.type.startsWith('tool-') || p.type === 'dynamic-tool') fresh = false;
    else if (p.type === 'text') { const t = clean(p.text); if (!t) continue; says[says.length - 1] = fresh && says.at(-1) ? says.at(-1) + '\n\n' + t : t; fresh = true; }
  }
  const all = says.filter(Boolean).join('\n\n'); return m.role === 'assistant' ? chat(all) : all;
}
/** 給讀螢幕的軟體唸的：markdown 記號拿掉，一行一句，沒有標點收尾的才補句號 */
export const aloud = (says: (string | false)[]) => says.filter(Boolean).join('\n').split('\n').map(s => s.replace(/^\s*(?:#{1,6}\s+|[-・]\s*|\*(?!\*)\s*)/, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[([^\]]+)\]\(https:\/\/[^\s)]+\)/g, '$1').trim()).filter(Boolean).reduce((all, s) => all + (all && !/[。！？!?，、；：:⋯…]$/.test(all) ? '。' : '') + s, '');
export const didOf = (m: Msg) => { const p = m.parts.find(p => p.type === 'data-did'); return p?.type === 'data-did' ? p.data : ''; };
/** 這一輪改了什麼，寫給人看。整趟排好是「排好了，3 天、9 站」，排到一半停了是「排到第 6 天，還差 4 天」，其他是「加了第 4 天，改了第 1 到 3 天、預算」 */
export function told(did: string): string {
  const half = /^排到第 (\d+) 天(?:（總共 (\d+) 天）)?$/.exec(did); if (half) { const [n, all] = [+half[1], +(half[2] ?? 0)]; return !n ? '第 1 天還沒排好就停了' : !all ? `排到第 ${n} 天就停了` : all > n ? `排到第 ${n} 天，還差 ${all - n} 天` : '每天都排好了，其他的還沒寫完'; }
  const whole = /^完整行程（(.+)）$/.exec(did); if (whole) return `排好了，${whole[1]}`; const all = did.split('、').filter(Boolean);
  /** 連著三天以上的併成一段 */ const list = (a: string[]) => { const out: string[] = []; for (let i = 0; i < a.length; ) { const n = (k: number) => Number(/^第 (\d+) 天$/.exec(a[k] ?? '')?.[1]); let j = i; while (n(j + 1) === n(j) + 1) j++; if (j - i > 1) out.push(`第 ${n(i)} 到 ${n(j)} 天`); else out.push(...a.slice(i, j + 1)); i = j + 1; } return out.join('、'); };
  const by = (w: string) => all.filter(x => x.startsWith(w)).map(x => x.slice(w.length)), add = by('新增'), drop = by('拿掉'), rest = all.filter(x => !/^(新增|拿掉)/.test(x) && !add.includes(x));
  return [add.length && '加了' + list(add), drop.length && '拿掉' + list(drop), rest.length && '改了' + list(rest)].filter(Boolean).join('，');
}
export const costOf = (m: Msg) => { const p = m.parts.find(p => p.type === 'data-cost'); return p?.type === 'data-cost' ? p.data : ''; };
export const doubtOf = (m: Msg) => { const p = m.parts.find(p => p.type === 'data-doubt'); return p?.type === 'data-doubt' && Array.isArray(p.data) ? p.data : []; };
/** 「查不到「甲」，換成附近真的有的「乙」」 */
export const swapOf = (m: Msg) => { const p = m.parts.find(p => p.type === 'data-swap'), a = p?.type === 'data-swap' && Array.isArray(p.data) ? p.data : []; return !a.length ? '' : a.length === 1 ? `查不到「${a[0][0]}」，換成附近真的有的「${a[0][1]}」。` : `查不到的 ${a.length} 家，換成附近真的有的：${a.map(([x, y]) => `「${x}」換成「${y}」`).join('，')}。`; };
export const askOf = (m: Msg) => { const p = m.parts.find(p => p.type === 'data-ask'); return p?.type === 'data-ask' && Array.isArray(p.data) ? p.data : null; };

/** 一份行程的對話最多留幾則 */
export const TALK = 60;
/** 兩台同時都在聊：那邊的在前，這邊新講的（兩邊都有的最後一句之後）接在後面。同一句兩邊都有的，用這邊的。
 *  更前面、那邊沒有的，放回原本的位置：那邊可能真的沒有；要是太長了早就丟掉的舊話，存的時候會再從前面切掉。按「再試一次」換掉的那個回答不放回來。
 *  一句都對不上、那邊又滿了，就是別台已經聊了很久，只接最後這一來一回 */
export function both(theirs: Msg[], mine: Msg[]): Msg[] {
  const my = new Map(mine.map(m => [m.id, m])), at = new Map(theirs.map((m, i) => [m.id, i])), i = mine.findLastIndex(m => at.has(m.id)), back = new Map<string, Msg[]>([['', []]]); let after = '';
  mine.slice(0, Math.max(i, 0)).forEach((m, j) => { if (at.has(m.id)) return void back.set((after = m.id), []); const n = at.get(mine[j - 1]?.id); if (m.role !== 'assistant' || n === undefined || theirs[n + 1]?.role !== 'assistant') back.get(after)!.push(m); });
  return [...back.get('')!, ...theirs.flatMap(m => [my.get(m.id) ?? m, ...(back.get(m.id) ?? [])]), ...mine.slice(i >= 0 ? i + 1 : theirs.length < TALK ? 0 : -2)];
}
/** 照畫面上的存之前先看一眼：這台存著的有幾句是畫面還沒有的（旁邊的分頁剛從別台拿到的），一起留著。按「再試一次」換掉的那個回答不算 */
export function fold(had: Msg[], mine: Msg[]): Msg[] { const my = new Set(mine.map(m => m.id)), news = had.filter((m, i) => my.has(m.id) || m.role !== 'assistant' || !my.has(had[i - 1]?.id)); return news.every(m => my.has(m.id)) ? mine : both(news, mine); }
/** 兩個分頁同一刻存，後寫的那邊還不知道這邊剛講了什麼：接在它後面。一句都對不上、它又滿了的，是隔很久了，照它的；它換過的那個回答也不放回來。跟 both 不一樣，只多接最後那幾句，兩邊各做一次就會一樣，不會一直互相改寫 */
export function stitch(theirs: Msg[], mine: Msg[]): Msg[] {
  const at = new Map(theirs.map((m, i) => [m.id, i])), i = mine.findLastIndex(m => at.has(m.id)), more = i < 0 && theirs.length >= TALK ? [] : mine.slice(i + 1); if (more[0]?.role === 'assistant' && i >= 0 && theirs[at.get(mine[i].id)! + 1]?.role === 'assistant') more.shift(); return more.length ? [...theirs, ...more] : theirs;
}
/** 匯入的檔案裡的對話。檔案誰都能改，認得的才收 */
export function asChat(raw: unknown): Msg[] {
  const text = (x: unknown) => typeof x === 'string', part = (p: any): Msg['parts'] => {
    if (p?.type === 'text' && text(p.text)) return [{ type: 'text', text: p.text.slice(0, 20_000) }]; if ((p?.type === 'data-did' || p?.type === 'data-cost') && text(p.data)) return [{ type: p.type, data: p.data.slice(0, 2000) }];
    if (p?.type === 'data-ask' && Array.isArray(p.data)) return [{ type: 'data-ask', data: p.data.filter((x: unknown) => text(x) && Object.hasOwn(ASKED, x as string)) }]; if (p?.type === 'data-doubt' && Array.isArray(p.data)) return [{ type: 'data-doubt', data: p.data.filter(text).slice(0, 40) }];
    if (p?.type === 'data-swap' && Array.isArray(p.data)) return [{ type: 'data-swap', data: p.data.filter((x: unknown) => Array.isArray(x) && x.length === 2 && x.every(text)).slice(0, 8) }];
    return p?.type === 'source-url' && text(p.url) && /^https?:\/\//.test(p.url) ? [{ type: 'source-url', sourceId: p.url, url: p.url, ...(text(p.title) && { title: p.title.slice(0, 200) }) }] : [];
  };
  return (Array.isArray(raw) ? raw : []).slice(-TALK).flatMap((m: any, i): Msg[] => { const parts = (m?.role === 'user' || m?.role === 'assistant') && Array.isArray(m.parts) ? m.parts.slice(0, 50).flatMap(part) : []; return parts.length ? [{ id: `old-${i}`, role: m.role, parts }] : []; });
}

/** 存檔和送出時只留人看得到的東西。tool 的輸入輸出很大，行程本身已經包含結果 */
export const slim = (ms: Msg[], keep = TALK): Msg[] => ms.slice(-keep).map(m => {
  const text = textOf(m);
  return { id: m.id, role: m.role, parts: [...(text ? [{ type: 'text' as const, text }] : []), ...m.parts.filter(p => p.type === 'data-did' || p.type === 'data-ask' || p.type === 'data-doubt' || p.type === 'data-swap' || (p.type === 'data-cost' && p.data) || p.type === 'source-url')] };
});

const ASKED: Record<Ask, string> = { where: '去哪', when: '哪天出發', days: '幾天', who: '幾個人、跟誰去', pace: '步調' };
export type Plain = { role: 'user' | 'assistant'; content: string };
/** 給模型看的歷史：純文字，舊的行程版本不重送 */
export function history(ms: Msg[], keep = 16): Plain[] {
  return ms.slice(-keep).flatMap(m => {
    const t = textOf(m).slice(0, 6000), d = didOf(m), c = costOf(m).slice(0, 500), a = askOf(m)?.map(q => ASKED[q]).filter(Boolean).join('、');
    return m.role === 'system' || !(t || d || c) ? [] : [{ role: m.role, content: t + (d ? `\n［系統記錄：這則回覆已更新 ${d}］` : '') + (c ? `\n［系統記錄：帳本 ${c.replace(/\n/g, '；')}］` : '') + (a ? `\n［系統記錄：畫面上已經問了${a}，他會在畫面上回答，不用再問］` : '') }];
  });
}

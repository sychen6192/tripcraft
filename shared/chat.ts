import type { UIMessage } from 'ai';
import type { Ask } from './ask.ts';
import type { Talk } from './money-talk.ts';
import type { Op } from './trip.ts';
import { chat } from './words.ts';

/** 串流裡自訂的資料：op 和 status 是過場，不進訊息紀錄；did 是這輪改了什麼；pass 是自動檢核後又跑了一次的分界；money 是聽懂的帳（過場），cost 是畫面記好後寫上去的那幾行；ask 是排之前畫面問了哪幾題；doubt 是這輪新寫、但查不到的地方 */
export type Data = { op: Op; status: string; /** 連線斷了，正在重接（過場，畫面這邊自己加的） */ lost: boolean; did: string; pass: number; money: Talk; cost: string; ask: Ask[]; doubt: string[] };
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
export const costOf = (m: Msg) => { const p = m.parts.find(p => p.type === 'data-cost'); return p?.type === 'data-cost' ? p.data : ''; };
export const doubtOf = (m: Msg) => { const p = m.parts.find(p => p.type === 'data-doubt'); return p?.type === 'data-doubt' && Array.isArray(p.data) ? p.data : []; };
export const askOf = (m: Msg) => { const p = m.parts.find(p => p.type === 'data-ask'); return p?.type === 'data-ask' && Array.isArray(p.data) ? p.data : null; };

/** 兩台同時都在聊：那邊的在前，這邊多的接在後面。同一句兩邊都有的，用這邊的 */
export function both(theirs: Msg[], mine: Msg[]): Msg[] { const my = new Map(mine.map(m => [m.id, m])), had = new Set(theirs.map(m => m.id)); return [...theirs.map(m => my.get(m.id) ?? m), ...mine.filter(m => !had.has(m.id))]; }
/** 匯入的檔案裡的對話。檔案誰都能改，認得的才收 */
export function asChat(raw: unknown): Msg[] {
  const text = (x: unknown) => typeof x === 'string', part = (p: any): Msg['parts'] => {
    if (p?.type === 'text' && text(p.text)) return [{ type: 'text', text: p.text.slice(0, 20_000) }]; if ((p?.type === 'data-did' || p?.type === 'data-cost') && text(p.data)) return [{ type: p.type, data: p.data.slice(0, 2000) }];
    if (p?.type === 'data-ask' && Array.isArray(p.data)) return [{ type: 'data-ask', data: p.data.filter((x: unknown) => text(x) && Object.hasOwn(ASKED, x as string)) }]; if (p?.type === 'data-doubt' && Array.isArray(p.data)) return [{ type: 'data-doubt', data: p.data.filter(text).slice(0, 40) }];
    return p?.type === 'source-url' && text(p.url) && /^https?:\/\//.test(p.url) ? [{ type: 'source-url', sourceId: p.url, url: p.url, ...(text(p.title) && { title: p.title.slice(0, 200) }) }] : [];
  };
  return (Array.isArray(raw) ? raw : []).slice(-60).flatMap((m: any, i): Msg[] => { const parts = (m?.role === 'user' || m?.role === 'assistant') && Array.isArray(m.parts) ? m.parts.slice(0, 50).flatMap(part) : []; return parts.length ? [{ id: `old-${i}`, role: m.role, parts }] : []; });
}

/** 存檔和送出時只留人看得到的東西。tool 的輸入輸出很大，行程本身已經包含結果 */
export const slim = (ms: Msg[], keep = 60): Msg[] => ms.slice(-keep).map(m => {
  const text = textOf(m);
  return { id: m.id, role: m.role, parts: [...(text ? [{ type: 'text' as const, text }] : []), ...m.parts.filter(p => p.type === 'data-did' || p.type === 'data-ask' || p.type === 'data-doubt' || (p.type === 'data-cost' && p.data) || p.type === 'source-url')] };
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

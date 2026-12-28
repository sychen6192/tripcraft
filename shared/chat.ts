import type { UIMessage } from 'ai';
import type { Op } from './trip.ts';

/** 串流裡自訂的資料：op 和 status 是過場，不進訊息紀錄；did 會留下來，之後看得到這輪改了什麼 */
export type Data = { op: Op; status: string; did: string };
export type Msg = UIMessage<never, Data>;

/** 思考內容偶爾會混進回覆，而且只看得到結尾的標籤：整段拿掉，只留後面真正要說的 */
export const unthink = (s: string) => s.replace(/^[\s\S]*<\/think>\s*/, '');
export const textOf = (m: Msg) => m.parts.flatMap(p => (p.type === 'text' ? [unthink(p.text)] : [])).join('\n\n').trim();
export const didOf = (m: Msg) => { const p = m.parts.find(p => p.type === 'data-did'); return p?.type === 'data-did' ? p.data : ''; };

/** 存檔和送出時只留人看得到的東西。tool 的輸入輸出很大，行程本身已經包含結果 */
export const slim = (ms: Msg[], keep = 60): Msg[] => ms.slice(-keep).map(m => ({ id: m.id, role: m.role, parts: m.parts.filter(p => p.type === 'text' || p.type === 'data-did' || p.type === 'source-url') }));

export type Plain = { role: 'user' | 'assistant'; content: string };
/** 給模型看的歷史：純文字，舊的行程版本不重送 */
export function history(ms: Msg[], keep = 16): Plain[] {
  return ms.slice(-keep).flatMap(m => {
    const t = textOf(m).slice(0, 6000), d = didOf(m);
    return m.role === 'system' || !(t || d) ? [] : [{ role: m.role, content: t + (d ? `\n［系統記錄：這則回覆已更新 ${d}］` : '') }];
  });
}

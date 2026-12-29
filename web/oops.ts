// 客人的畫面出錯了，跟主機說一聲，不然沒有人知道。只講錯在哪一行，不帶行程（shared/oops.ts）。artifact 版沒有主機可以講。
import { bald, lines } from '../shared/oops.ts';

const told = new Set<string>();
/** 回代號，主機記下來了才有。同一件只講一次，打開一次最多講五件。always：畫面整個壞掉，看不出是哪一行也要講 */
export async function oops(e: unknown, always = false): Promise<string> {
  // 這裡自己也可能壞。丟出去的話，外面又會當成一個新的錯，沒完沒了
  try {
    const x = (e ?? {}) as { name?: string; message?: string; stack?: string; status?: number }, at = lines(String(x.stack ?? '')), what = bald(`${x.name ?? 'Error'}: ${x.message ?? ''}`), key = what + at[0];
    // 連不上、按了取消不是程式壞了
    if (__ARTIFACT__ || typeof x.status === 'number' || /abort|timeout/i.test(x.name ?? '') || /fetch|load failed|network/i.test(x.message ?? '') || !(at.length || always) || told.has(key) || told.size >= 5) return '';
    told.add(key); const code = crypto.getRandomValues(new Uint16Array(1))[0].toString(16).padStart(4, '0').toUpperCase();
    return (await fetch('./api/oops', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, what, at }) })).status === 200 ? code : '';
  } catch { return ''; }
}

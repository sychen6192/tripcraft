// 兩種部署的差別集中在這裡和 transport.ts
import type { Collection } from './claude.d.ts';

/** 能不能存檔到裝置。自架版用瀏覽器下載；artifact 要透過 Claude 的下載能力，沒有就藏起按鈕 */
const downloads = __ARTIFACT__ ? window.claude?.use('downloads').catch(() => null) ?? Promise.resolve(null) : null;
export const canSave: Promise<boolean> = downloads ? downloads.then(d => !!d) : Promise.resolve(true);

export async function saveFile(filename: string, data: string): Promise<string> {
  if (!downloads) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: { ics: 'text/calendar', csv: 'text/csv' }[filename.split('.').pop()!] ?? 'text/html' }));
    a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); return '已下載';
  }
  try { await (await downloads)!.save({ filename, data }); return '已存檔'; }
  catch (e: any) { return e?.code === 'declined' ? '' : e?.code === 'host_unavailable' ? '這個 App 不能存檔，用瀏覽器打開再試' : '沒有存成功，等一下再試'; }
}

/** LINE 看到網址後面有這一段，會改用手機原本的瀏覽器打開。別的地方看到也不會怎樣 */
export const OUTSIDE = 'openExternalBrowser=1';
/** 開在別的 App 裡面。Google 不讓人在裡面登入，存在裡面的行程換到平常用的瀏覽器也看不到。line：換得出去；app：換不出去（LINE 換過了還在裡面也算） */
export const inside = /\bLine\//.test(navigator.userAgent) && !location.search.includes(OUTSIDE) ? 'line' : /\bLine\/|FBAN|FBAV|FB_IAB|Instagram|Barcelona|MicroMessenger|; wv\)/.test(navigator.userAgent) ? 'app' : '';

/** 裝在主畫面，當成 app 打開的 */
export const installed = matchMedia('(display-mode:standalone)').matches || !!(navigator as { standalone?: boolean }).standalone;
/** Safari（iPhone 上的瀏覽器都是）一個禮拜沒來，就把網站存在這台的東西清掉。裝在主畫面的不會 */
export const fades = !__ARTIFACT__ && !installed && /AppleWebKit/.test(navigator.userAgent) && !/Chrom|Edg\//.test(navigator.userAgent);

/** 主機換了新版，開著沒關的這一頁還是舊的：重新載入，修好的才拿得到。十分鐘內不載第二次，網路慢到又拿到舊的，也不會一直重來 */
export async function refresh() {
  const mine = document.querySelector<HTMLScriptElement>('script[type=module][src]')?.src, KEY = 'tpw:new'; if (__ARTIFACT__ || !mine) return;
  const now = /<script type="module"[^>]* src="\.\/([^"]+)"/.exec(await fetch('./', { cache: 'no-cache' }).then(r => (r.ok ? r.text() : ''), () => ''))?.[1]; if (!now || mine.endsWith(now)) return;
  try { if (Date.now() - Number(sessionStorage.getItem(KEY)) < 600_000) return; sessionStorage.setItem(KEY, String(Date.now())); } catch { return; } location.reload();
}

/** 使用者自己的雲端空間；只有 artifact 而且有登入才有，其他情況回 null，資料就留在瀏覽器 */
export async function openCloud(): Promise<Collection | null> {
  if (!__ARTIFACT__ || !window.claude) return null;
  const [db, user] = await Promise.all([window.claude.use('db').catch(() => null), window.claude.use('user').catch(() => null)]);
  const uid = db && user ? await user.id().catch(() => null) : null;
  return uid ? db!.collection('data/users/' + uid) : null;
}

// 開著哪一份寫在網址上（#trip=代號）：上一頁回得到首頁，重新整理、存書籤、開兩個分頁都回得到同一份。
// artifact 在別人的框裡，網址不是它的，不去碰。
/** 自己退了一步、瀏覽器還沒退完。這段時間又打開別份的話，先記著，退完再寫 */
let going = 0, next = '';
const done = () => { clearTimeout(going); going = 0; const id = next; next = ''; if (id) where.open(id); };
export const where = {
  get: () => (__ARTIFACT__ ? '' : new URLSearchParams(location.hash.slice(1)).get('trip') ?? ''),
  /** 打開一份。底下墊著首頁，按上一頁就回去；網址後面還有邀請、登入信帶進來的東西時，不要把它留在底下 */
  open(id: string) {
    if (__ARTIFACT__) return; if (going) { next = id; return; } if (where.get() === id) return; const to = '#trip=' + encodeURIComponent(id);
    if (location.hash || location.search) history.replaceState(history.state, '', to); else history.pushState({ home: true }, '', to);
  },
  /** 回首頁。首頁就在底下的話退一步，不然按上一頁會又跳回行程 */
  home() {
    if (__ARTIFACT__) return; if (going) { next = ''; return; } if (!where.get()) return;
    if (history.state?.home) { going = window.setTimeout(done, 800); history.back(); } else history.replaceState(null, '', location.pathname + location.search);
  },
  /** 把別的地方帶進來的（邀請、登入信）拿掉，開著哪一份留著 */
  tidy(search = '') { if (!__ARTIFACT__) history.replaceState(history.state, '', location.pathname + search + (where.get() ? location.hash : '')); },
  /** 按了上一頁、下一頁，或自己改了網址。上面那一步不算 */
  watch(f: () => void) { const g = () => (going ? done() : f()); addEventListener('popstate', g); return () => removeEventListener('popstate', g); },
};

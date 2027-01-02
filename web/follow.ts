// 跟著主機正在寫的那份工作收。手機切出去、鎖螢幕、換網路，連線會斷，但主機還在寫；回來從斷掉的地方接著收，畫面不會知道斷過。
import type { UIMessageChunk } from 'ai/ui';

/** 會改到行程或帳本的那幾種。重新打開頁面時整份重收，之前已經套用過的要跳過 */
const ACTS = new Set(['data-op', 'data-money']);
/** 從 Tailscale 或家裡的位址連進來的。連不到多半是 Tailscale 沒開；公開的網址跟客人講這個，他不知道那是什麼 */
export const tailnet = /\.ts\.net$|^(10|100|127|172|192)\.[\d.]+$|^[\w-]+(\.(local|lan|home))?$/.test(location.hostname);
/** 主機每 20 秒會出一次聲，這麼久沒動靜就當作斷了 */
const QUIET = 50_000;
const LOCK = 'tpw-run-';
export const newRun = () => [...crypto.getRandomValues(new Uint8Array(20))].map(b => (b % 36).toString(36)).join('');
const at = (run: string, more = '') => `./api/chat/${run}${more}`;
/** 只有按停止、刪掉行程才會真的停。離開畫面不用 */
export const halt = (run: string) => void fetch(at(run), { method: 'DELETE' }).catch(() => {});
/** 人離開之後，主機那邊寫得怎樣了。lost 是主機重開過 */
export async function progress(run: string): Promise<'busy' | 'done' | 'lost'> { const r = await fetch(at(run, '/state')).catch(() => null), x = (await r?.json().catch(() => null)) as { done?: boolean; error?: string } | null; return r?.status === 404 && x?.error ? 'lost' : x?.done ? 'done' : 'busy'; }

/** 同一份工作只讓一個分頁收，不然同一個修改會套兩次。回 null 就是別的分頁正在收。mine 是自己剛開始的：旁邊的分頁聽到了就來排隊，瀏覽器不保證先後，它可能還比這裡早，所以排在它後面等，不能拿不到就算了 */
export const hold = (run: string, mine = false) => new Promise<(() => void) | null>(ok => {
  if (!navigator.locks) return ok(() => {});
  void navigator.locks.request(LOCK + run, mine ? {} : { ifAvailable: true }, l => { if (!l) return void ok(null); return new Promise<void>(free => ok(free)); });
});

/** 等收的那個分頁放手：寫完了，或那一頁被關掉。多等一下，它最後存的那筆才傳得到這邊。等完又有人拿著，是剛才來得太早、它還沒拿到：再等一次，不然兩邊會一起收 */
export async function turn(run: string, signal: AbortSignal) {
  const nap = (ms: number) => new Promise(ok => setTimeout(ok, ms)), taken = async () => !!(await navigator.locks?.query?.().catch(() => null))?.held?.some(l => l.name === LOCK + run);
  do { await (navigator.locks ? navigator.locks.request(LOCK + run, { signal }, () => {}).catch(() => {}) : nap(90_000)); await nap(600); } while (!signal.aborted && (await taken()));
}

async function* events(body: ReadableStream<Uint8Array>, cut: AbortSignal) {
  const r = body.getReader(), dec = new TextDecoder(); let buf = ''; cut.addEventListener('abort', () => void r.cancel().catch(() => {}));
  for (;;) { const { done, value } = await r.read(); if (done) return; buf += dec.decode(value, { stream: true }); const all = buf.split('\n\n'); buf = all.pop()!; for (const e of all) if (e.startsWith('data: ')) yield e.slice(6); }
}
/** 等到畫面看得到、也有網路 */
const ready = (signal?: AbortSignal) => new Promise<void>(ok => {
  const off = () => { document.removeEventListener('visibilitychange', look); removeEventListener('online', look); signal?.removeEventListener('abort', off); ok(); }, look = () => { if (!document.hidden && navigator.onLine) off(); };
  document.addEventListener('visibilitychange', look); addEventListener('online', look); signal?.addEventListener('abort', off); if (signal?.aborted) off(); else look();
});

const said = async (r: Response) => ((await r.json().catch(() => null)) as { error?: string } | null)?.error;
/** send 是把話送出去；沒給就是主機已經在寫了，從頭收。skip 是已經套用過幾個修改 */
export function follow(run: string, o: { send?(signal: AbortSignal): Promise<Response>; signal?: AbortSignal; skip?: number }): ReadableStream<UIMessageChunk> {
  let n = 0, acts = 0, send = o.send, lost = false;
  return new ReadableStream<UIMessageChunk>({ async start(c) {
    const put = (x: object) => { try { c.enqueue(x as UIMessageChunk); } catch { /* 已經停了 */ } }, net = (x: boolean) => { if (lost !== x) { lost = x; put({ type: 'data-lost', data: x, transient: true }); } }, end = (error?: string) => { if (error) put({ type: 'error', errorText: error }); try { c.close(); } catch { /* 已經關了 */ } };
    for (let tries = 0; !o.signal?.aborted; tries++) {
      const cut = new AbortController(), quit = () => cut.abort(); let hid = 0, watch = 0;
      // iPhone 切出去再回來，連線常常是死的卻不會報錯。離開過就直接重接一次
      const seen = () => { if (document.hidden) hid = Date.now(); else if (hid && Date.now() - hid > 3000) quit(); }, alive = () => { clearTimeout(watch); watch = window.setTimeout(quit, QUIET); };
      o.signal?.addEventListener('abort', quit); document.addEventListener('visibilitychange', seen); addEventListener('online', quit); alive();
      try {
        // 同一個代號送兩次，主機只會寫一次，所以沒收到回應就再送
        const r = await (send ? send(cut.signal) : fetch(at(run, `?from=${n}`), { signal: cut.signal })), why = r.ok ? '' : await said(r);
        if (send && !r.ok) return end(why ?? '伺服器出錯了，等一下再試'); if (r.status === 404 && why) return end(why);
        if (!r.ok || !r.body || !r.headers.get('content-type')?.includes('event-stream')) throw new Error(String(r.status)); send = undefined; // 飯店登入頁那種網頁，不是主機回的，當作沒連上
        for await (const e of events(r.body, cut.signal)) { if (e === '[DONE]') return end(); n++; tries = 0; alive(); net(false); const x = JSON.parse(e) as { type: string }; if (!(ACTS.has(x.type) && acts++ < (o.skip ?? 0))) put(x); }
      } catch { /* 下面會重接 */ } finally { clearTimeout(watch); o.signal?.removeEventListener('abort', quit); document.removeEventListener('visibilitychange', seen); removeEventListener('online', quit); }
      if (o.signal?.aborted) break;
      if (send && tries > 3) return end(`連不到主機，看一下網路${tailnet ? '或 Tailscale' : ''}。`);
      if (tries || !navigator.onLine) net(true); if (tries) { await new Promise(ok => setTimeout(ok, Math.min(tries * 1000, 8000))); }
      await ready(o.signal);
    }
    end();
  } });
}

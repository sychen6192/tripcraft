// 正在寫的工作。手機切出去、鎖螢幕、換頁，連線都會斷，但模型繼續寫；人回來再從斷掉的地方接著收。
// 只放在記憶體：主機重開就沒了，畫面會請他再送一次。
export interface Run { key: string; /** 誰的。沒登入是空的，那就認代號：代號猜不到，拿得出來就是本人，寫到一半才登入也接得回來 */ who: string; /** 算在誰頭上：帳號，沒登入是 IP */ by: string; parts: string[]; /** 總共幾個字 */ size: number; /** 有沒有寫出東西：說了話、改了行程、記了帳 */ gave: boolean; done: boolean; at: number; stop: AbortController; more: Set<() => void>; /** 寫完了、或主機要關了（cut），跟叫他開始的人說一聲 */ end(cut: boolean): void }
const GAVE = new Set(['text-delta', 'data-op', 'data-money']);
/** 寫好的留一天。加起來最多幾個字，滿了先丟最早寫好的：看份數的話，忙的時候剛寫好的那份，還沒回來收就被擠掉了 */
const KEEP = 24 * 3600_000, ROOM = 40_000_000;

export function makeRuns(room = ROOM) {
  const all = new Map<string, Run>();
  const tidy = () => { let size = 0; for (const r of all.values()) size += r.size; for (const r of [...all.values()].filter(r => r.done).sort((a, b) => a.at - b.at)) if (size > room || Date.now() - r.at > KEEP) { all.delete(r.key); size -= r.size; } };
  setInterval(tidy, 3600_000).unref();
  return {
    /** 開始寫，沒有人在聽也會寫完 */
    start(key: string, who: string, make: (signal: AbortSignal) => ReadableStream<unknown>, by = who, end: (r: Run, cut: boolean) => void = () => {}): Run {
      tidy(); const r: Run = { key, who, by, parts: [], size: 0, gave: false, done: false, at: Date.now(), stop: new AbortController(), more: new Set(), end: cut => { r.end = () => {}; end(r, cut); } }, wake = () => { const f = [...r.more]; r.more.clear(); f.forEach(x => x()); }; all.set(key, r);
      const add = (x: unknown) => { r.gave ||= GAVE.has((x as { type?: string } | null)?.type ?? ''); const s = JSON.stringify(x); r.parts.push(s); r.size += s.length; wake(); };
      void (async () => { try { for await (const x of make(r.stop.signal)) add(x); } catch (e) { add({ type: 'error', errorText: e instanceof Error ? e.message : String(e) }); } r.done = true; r.at = Date.now(); wake(); r.end(false); })();
      return r;
    },
    get(key: string, who: string) { const r = all.get(key); return r && (!r.who || r.who === who) ? r : undefined; },
    has: (key: string) => all.has(key),
    /** 他有幾份還沒寫完 */
    busy: (by: string) => [...all.values()].filter(r => !r.done && r.by === by).length,
    /** 主機要關了：等正在寫的寫完，最多等這麼久（毫秒）。等不到的回來有幾份 */
    async rest(most: number): Promise<number> {
      const left = () => [...all.values()].filter(r => !r.done), until = Date.now() + most, nap = (ms: number) => new Promise(ok => setTimeout(ok, ms)); if (!left().length) return 0;
      while (left().length && Date.now() < until) await nap(200); const cut = left(); cut.forEach(r => r.end(true)); await nap(500); return cut.length; // 最後那幾段還在路上，等它送到手機
    },
    /** 帳號刪掉了：正在寫的停掉，寫好的也不留 */
    wipe(who: string) { for (const r of all.values()) if (r.who === who) { r.stop.abort(); all.delete(r.key); } },
    /** 從第 from 段開始收。寫完會多送一句 [DONE]，沒收到就代表是斷線 */
    listen(r: Run, from = 0): Response {
      const enc = new TextEncoder(); let n = from, over = false;
      const body = new ReadableStream<Uint8Array>({
        start(c) { c.enqueue(enc.encode(': ok\n\n')); }, // 馬上回一句，手機才知道主機收到了
        async pull(c) {
          while (n >= r.parts.length && !r.done && !over) await new Promise<void>(ok => r.more.add(ok));
          if (over) return; const some = r.parts.slice(n, n + 500); n += some.length;
          c.enqueue(enc.encode(some.map(x => `data: ${x}\n\n`).join('') + (r.done && n >= r.parts.length ? 'data: [DONE]\n\n' : ''))); if (r.done && n >= r.parts.length) { over = true; c.close(); }
        },
        cancel() { over = true; },
      });
      return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no', connection: 'keep-alive' } });
    },
  };
}

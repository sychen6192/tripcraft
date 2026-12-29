/** 公用的免費服務都規定一秒最多一次。同一個服務的請求排成一列，中間隔開；自己架的只排隊，不用等。
 *  等到一半不要了就離開隊伍，不佔時間。later 是使用者自己在畫面上查的：排在 AI 寫到一半要查的後面，一個人連按，別人的行程才不會卡住 */
export function spaced(url = '') {
  const ms = /openstreetmap\.(org|de)/.test(url) ? 1100 : 0, line: { go(): Promise<unknown>; later: boolean }[] = []; let on = false;
  const next = async (): Promise<void> => { if (on) return; const job = line.shift(); if (!job) return; on = true; await job.go(); if (ms) await new Promise(r => setTimeout(r, ms)); on = false; void next(); };
  return <T>(f: () => Promise<T>, signal?: AbortSignal, later = false): Promise<T> => new Promise<T>((ok, no) => {
    const quit = () => { const i = line.indexOf(job); if (i >= 0) { line.splice(i, 1); no(signal!.reason); } }, job = { later, go: () => { signal?.removeEventListener('abort', quit); return Promise.resolve().then(f).then(ok, no); } };
    if (signal?.aborted) return no(signal.reason); signal?.addEventListener('abort', quit, { once: true });
    const i = later ? -1 : line.findIndex(j => j.later); if (i < 0) line.push(job); else line.splice(i, 0, job); void next();
  });
}

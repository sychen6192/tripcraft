/** 公用的免費服務都規定一秒最多一次。同一個服務的請求排成一列，中間隔開；自己架的只排隊，不用等 */
export function spaced(url = '') {
  const ms = /openstreetmap\.(org|de)/.test(url) ? 1100 : 0;
  let gate: Promise<unknown> = Promise.resolve();
  return <T>(f: () => Promise<T>): Promise<T> => { const p = gate.then(f, f); gate = p.catch(() => {}).then(() => new Promise(r => setTimeout(r, ms))); return p; };
}

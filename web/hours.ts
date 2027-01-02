// 「去地圖上查」：以前排的、自己加的、AI 寫的時候沒查到的那幾處，幾點開去地圖上查一次（主機的 /api/proof）。
// 一次只送幾處：公用的地圖一秒只能查一個，送太多的話還沒查完連線就斷了，也看不到進度。查到就先記，中途停下來也不會白查。
import { asks, filled, type Proofs } from '../shared/proof.ts';
import { todayISO, type Op, type Trip } from '../shared/trip.ts';
import { api } from './cloud.ts';

const SOME = 4;
/** 回要講的話，空的就是沒事 */
export async function lookUp(o: { now(): Trip | null; /** 離開這一份了、AI 開始改了 */ stop(): boolean; put(op: Op): void; step(done: number, all: number): void }): Promise<string> {
  const t = o.now(), list = t ? asks(t, todayISO()) : []; let got = 0;
  for (let i = 0; i < list.length && !o.stop(); i += SOME) {
    o.step(i, list.length); let proof: Proofs; try { ({ proof = {} } = await api<{ proof?: Proofs }>('proof', 'POST', { city: o.now()?.destination ?? '', list: list.slice(i, i + SOME) })); } catch (e) { return (e as Error).message; }
    if (o.stop()) return ''; const n = Object.keys(proof).length; if (!n) continue; got += n; o.put({ set: 'proof', value: proof });
    // 沒寫的、寫「待確認」的，照查到的補上，跟 AI 排的時候一樣
    o.now()?.days.forEach((d, k) => { const day = filled(d, proof); if (!day) return; const { date, ...value } = day; o.put({ set: 'day', n: k + 1, value }); });
  }
  return got || o.stop() ? '' : '地圖現在沒有回應，等一下再查';
}

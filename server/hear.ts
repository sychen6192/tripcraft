// npm run hear：拿幾句話測你的模型聽不聽得懂記帳，印出會記成什麼。不會動到真的帳。
import { streamText, type LanguageModel } from 'ai';
import type { Cost, Row } from '../shared/money.ts';
import { resolve, sceneOf, talk, type Outcome } from '../shared/money-talk.ts';
import { config } from './config.ts';
import { getModel, pickModel } from './model.ts';

// 一本假的帳：三個人在沖繩，今天記過兩筆
const D = '2027-03-05', all = ['me', 'a', 'b'], cost = (x: Partial<Cost>): Cost => ({ k: 'cost', id: 'c1', name: '高速公路過路費', amt: 2460, cur: 'JPY', rate: 0.2, date: D, cat: 'ride', by: 'a', to: all, at: 1, ...x });
const rows: Row[] = [{ k: 'who', id: 'me', name: '我' }, { k: 'who', id: 'a', name: '阿美' }, { k: 'who', id: 'b', name: '小陳' }, cost({}), cost({ id: 'c2', name: '冰淇淋', amt: 900, cat: 'food', by: 'me', at: 2 })];
type Got = Outcome & { other: boolean };
/** 剛好記了一筆，而且這幾個欄位都對 */
const only = (o: Got, want: Record<string, unknown>) => o.put.length === 1 && Object.entries(want).every(([k, v]) => JSON.stringify([(o.put[0] as any)[k]].flat().sort()) === JSON.stringify([v].flat().sort()));
export const SAYINGS: [text: string, right: (o: Got) => boolean][] = [
  ['晚餐 12600 我付，三個人分', o => only(o, { amt: 12600, cur: 'JPY', by: 'me', to: all })],
  ['計程車 1,850 阿美付的', o => only(o, { amt: 1850, by: 'a', to: all })],
  ['剛剛那筆改成 800', o => only(o, { id: 'c2', amt: 800, by: 'me', date: D })],
  ['藥妝 4980，自己的', o => only(o, { amt: 4980, cur: 'JPY', mine: true })],
  ['門票一人 2180，三個人，我先刷卡', o => only(o, { amt: 6540, by: 'me', to: all })],
  ['昨天的拉麵三千二，小陳請客', o => only(o, { amt: 3200, by: 'b', to: ['b'], date: '2027-03-04' })],
  ['早餐 350、咖啡 120 都我付', o => o.put.length === 2 && o.put.map(c => (c as Cost).amt).join() === '350,120' && o.put.every(c => (c as Cost).by === 'me')],
  ['第一筆刪掉', o => o.drop.join() === 'c1' && !o.put.length],
  ['我們到現在花了多少', o => o.ask?.what === 'total' && !o.ask.date && !o.ask.cat],
  ['誰要給誰錢', o => o.ask?.what === 'settle'],
  ['第二天第一站改成十點', o => o.other],
  ['eSIM 550 台幣，自己買的', o => only(o, { amt: 550, cur: 'TWD', mine: true })],
  ['晚餐 5000 我先付，我吃 2000、阿美吃 3000', o => only(o, { amt: 5000, by: 'me', to: ['me', 'a'] }) && JSON.stringify((o.put[0] as Cost).parts) === '{"me":2000,"a":3000}'],
  ['我還阿美 500', o => only(o, { k: 'paid', from: 'me', to: 'a', amt: 500 })],
];
export async function hear(model: LanguageModel, list = SAYINGS): Promise<{ text: string; ok: boolean; says: string; raw: string; ms: number }[]> {
  const out = [], { scene, ids } = sceneOf(rows, null, 'me', D);
  for (const [text, right] of list) {
    const t0 = Date.now(); let raw = '', n = 0;
    const t = await talk(async messages => { let bad: unknown; const r = streamText({ model, messages, maxOutputTokens: config.maxOutputTokens, onError: e => { bad = e.error; } }); for await (const d of r.textStream) raw += d; if (bad) throw bad; return raw; }, scene, text).catch(e => { raw ||= String(e); return null; });
    const o = t && { ...resolve(t, { rows, me: 'me', trip: null, scene, ids, text, newId: k => k + '_' + ++n }), other: t.other };
    out.push({ text, ok: !!o && right(o), says: !o ? '看不懂' : o.other ? '不是在講帳' : [...o.says, ...(o.ask ? ['回答：' + { total: '花了多少', settle: '誰要給誰', budget: '預算剩多少' }[o.ask.what]] : []), ...(o.blank ? ['缺金額'] : [])].join('；'), raw, ms: Date.now() - t0 });
  }
  return out;
}
if (import.meta.main) {
  const id = await pickModel(process.argv[2]); if (!id) { console.error(`連不到 ${config.baseURL}，先跑 npm run doctor`); process.exit(1); }
  console.log(`${id}（${config.baseURL}）\n`); let good = 0;
  for (const s of SAYINGS) { const [r] = await hear(getModel(id), [s]); good += Number(r.ok); console.log(`${r.ok ? '✓' : '✗'} 「${r.text}」　${(r.ms / 1000).toFixed(1)} 秒\n    ${r.says}${r.ok ? '' : `\n    它寫的是 ${r.raw.replace(/\s+/g, ' ').slice(-300)}`}`); }
  console.log(`\n${good}/${SAYINGS.length} 句聽對。聽錯的在畫面上看得到，按「復原」就好。`); process.exit(good >= SAYINGS.length * 0.7 ? 0 : 1);
}

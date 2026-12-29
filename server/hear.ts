// npm run hear：拿幾句話測你的模型聽不聽得懂記帳，印出它聽成什麼。不會動到真的帳。
import { streamText, type LanguageModel } from 'ai';
import { talk, type Scene, type Talk } from '../shared/money-talk.ts';
import { config } from './config.ts';
import { getModel, pickModel } from './model.ts';

const scene: Scene = { today: '2027-03-05', when: '第 2 天　3/5', now: '岸本食堂 本店', cur: 'JPY', names: ['我', '阿美', '小陳'], recent: [{ i: 1, line: '03-05 高速公路過路費 JPY 2460 阿美付，3 人分' }, { i: 2, line: '03-05 冰淇淋 JPY 900 我付，3 人分' }] };
const all = (s: unknown) => Array.isArray(s) && (s.length === 3 || s.includes('大家')), one = (t: Talk) => (t.add.length === 1 ? t.add[0] : {}), me = (p?: string) => !p || p === '我';
export const SAYINGS: [text: string, right: (t: Talk) => boolean][] = [
  ['晚餐 12600 我付，三個人分', t => { const d = one(t); return d.amount === 12600 && me(d.payer) && all(d.split); }],
  ['計程車 1,850 阿美付的', t => { const d = one(t); return d.amount === 1850 && d.payer === '阿美'; }],
  ['剛剛那筆改成 800', t => t.edit.length === 1 && t.edit[0].i === 2 && t.edit[0].amount === 800],
  ['藥妝 4980，自己的', t => { const d = one(t); return d.amount === 4980 && (d.split === 'own' || (Array.isArray(d.split) && d.split.join() === '我')); }],
  ['門票一人 2180，三個人，我先刷卡', t => { const d = one(t); return d.amount === 2180 && d.times === 3 && me(d.payer); }],
  ['昨天的拉麵三千二，小陳請客', t => { const d = one(t); return d.amount === 3200 && d.payer === '小陳' && d.date === '2027-03-04'; }],
  ['早餐 350、咖啡 120 都我付', t => t.add.length === 2 && t.add.map(d => d.amount).join() === '350,120'],
  ['第一筆刪掉', t => t.drop.join() === '1' && !t.add.length],
  ['我們到現在花了多少', t => t.ask?.what === 'total'],
  ['誰要給誰錢', t => t.ask?.what === 'settle'],
  ['第二天第一站改成十點', t => t.other],
];
export async function hear(model: LanguageModel, list = SAYINGS): Promise<{ text: string; ok: boolean; got: Talk | null; raw: string; ms: number }[]> {
  const out = [];
  for (const [text, right] of list) {
    const t0 = Date.now(); let raw = '';
    const got = await talk(async messages => { let bad: unknown; const r = streamText({ model, messages, maxOutputTokens: config.maxOutputTokens, onError: e => { bad = e.error; } }); for await (const d of r.textStream) raw += d; if (bad) throw bad; return raw; }, scene, text).catch(e => { raw ||= String(e); return null; });
    out.push({ text, ok: !!got && right(got), got, raw, ms: Date.now() - t0 });
  }
  return out;
}
if (import.meta.main) {
  const id = await pickModel(process.argv[2]); if (!id) { console.error(`連不到 ${config.baseURL}，先跑 npm run doctor`); process.exit(1); }
  console.log(`${id}（${config.baseURL}）\n`); let good = 0;
  for (const s of SAYINGS) { const [r] = await hear(getModel(id), [s]); good += Number(r.ok); console.log(`${r.ok ? '✓' : '✗'} ${r.text}　${(r.ms / 1000).toFixed(1)} 秒${r.ok ? '' : `\n    它寫的是 ${r.raw.replace(/\s+/g, ' ').slice(-300)}`}`); }
  console.log(`\n${good}/${SAYINGS.length} 句聽對。聽錯的在畫面上看得到，按「復原」就好。`); process.exit(good >= SAYINGS.length * 0.7 ? 0 : 1);
}

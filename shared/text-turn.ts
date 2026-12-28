// 文字協定的一輪：問 → 截斷就接著寫 → 有衝突就修一次。artifact（Claude）和伺服器（地端模型）共用。
import { OpsStream } from './ops-stream.ts';
import { buildTurn, turnContinue, turnFix } from './prompt.ts';
import { check, Turn, type Op, type Trip } from './trip.ts';
import type { Plain } from './chat.ts';

export interface Answer { text: string; truncated: boolean; sources?: { url: string; title?: string }[] }
export type Call = (messages: Plain[], o: { web: boolean; onText: (full: string) => void }) => Promise<Answer>;
export interface Out {
  text(full: string): void;             // 目前這則對話文字的全文
  op(op: Op): void;
  status(s: string): void;
  source(url: string, title: string): void;
}

export async function textTurn(o: { call: Call; rules: string; past: Plain[]; text: string; trip: Trip | null; web: boolean; today: string; out: Out; aborted?: () => boolean }): Promise<Turn> {
  const turn = new Turn(o.trip), { out } = o;
  const ask = async (past: Plain[], text: string, web: boolean, show: (prose: string) => void) => {
    const c = check(turn.trip);
    const ops = new OpsStream(op => { if ('chips' in op || turn.apply(op)) out.op(op); });
    const content = buildTurn({ today: o.today, web, trip: turn.trip?.days.length ? turn.trip : null, ...c, text, mode: 'text' });
    const r = await o.call([{ role: 'user', content: o.rules }, ...past, { role: 'user', content }], {
      web, onText: full => { show(ops.feed(full)); if (ops.inside) out.status([...turn.touched].at(-1) ? `正在更新行程：${[...turn.touched].at(-1)}` : '正在寫行程'); },
    });
    const prose = ops.feed(r.text, true); show(prose);
    r.sources?.forEach(s => /^https?:\/\//i.test(s.url) && out.source(s.url, s.title || s.url));
    return { prose, cut: r.truncated || ops.inside, count: ops.count };
  };
  let r = await ask(o.past, o.text, o.web, out.text);
  const said = r.prose, past: Plain[] = [...o.past, { role: 'user', content: o.text }];
  for (let k = 0; r.cut && r.count && k < 3 && !o.aborted?.(); k++) { out.status('行程比較長，接著寫完'); r = await ask(past, turnContinue([...turn.touched].join('、')), false, () => {}); }
  const errs = turn.touched.size && !o.aborted?.() ? check(turn.trip).errors : [];
  if (errs.length) {
    out.status(`檢核抓到 ${errs.length} 個衝突，正在修`);
    await ask(past, turnFix(errs, 'text'), false, p => { if (p) out.text(said + '\n\n' + p); });
  }
  return turn;
}

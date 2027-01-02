// 文字協定的一輪。artifact（Claude）和伺服器（地端模型）共用。
import { aboutTerms } from './ask.ts';
import { unthink, type Plain } from './chat.ts';
import { OpsStream } from './ops-stream.ts';
import { buildTurn, claims, turnContinue, turnFix, turnNudge, unwritten } from './prompt.ts';
import { Turn, type Op, type Trip } from './trip.ts';

export interface Answer { text: string; truncated: boolean; sources?: { url: string; title?: string }[] }
export type Call = (messages: Plain[], o: { web: boolean; onText: (full: string) => void }) => Promise<Answer>;
export interface Out {
  text(full: string): void;             // 目前這則對話文字的全文
  op(op: Op): void;
  status(s: string): void;
  source(url: string, title: string): void;
}

export interface Left { missing: string[]; errors: string[]; rest: string[]; /** 條件沒照做的 */ wish: string[]; /** 改了出發日、天數，還照原本的日子寫的 */ late: string[] }
/** 收尾：還沒寫完、有衝突、條件沒照做、日子改了內文沒跟上、只說沒做、或只顧著想沒有回答，就再叫模型一次。有進展才繼續，最多三次；條件和內文只提一次，有的本來就湊不出來、不用改。facts 是每天都寫了之後，先去對地點和營業時間：那天沒開的也算衝突 */
export async function finish(turn: Turn, asked: string, said: () => string, again: (kind: 'nudge' | Left, status: string) => Promise<boolean>, all = false, facts?: () => Promise<void>) {
  const mute = !said().trim(), has = !!turn.trip?.days.length, told = turn.told; turn.idle = false; if (turn.noted && !turn.touched.length) return;
  if (!turn.touched.length && (mute || claims(said(), asked, has, told)) && !(await again('nudge', mute ? 'AI 沒有回答，再問一次' : '行程還沒真的更新，再做一次'))) return;
  if (!turn.touched.length) { turn.idle = !has && unwritten(said(), asked, told); return; }
  for (let k = 0, seen = '', once = false; k < 3; k++) {
    if (facts && !turn.todo().missing.length) await facts();
    // 缺的區塊等每天都寫完再提；只有一步步呼叫工具的才需要提，一次寫完整份的不會漏
    const todo = turn.todo(), left: Left = { ...todo, rest: all && !todo.missing.length ? turn.rest : [], wish: once || todo.missing.length ? [] : turn.wishes(), late: once || todo.missing.length ? [] : turn.late }, asks = left.wish.length + left.late.length, mark = `${turn.trip?.days.length}|${left.errors.length}|${left.rest.length}`;
    if (!(left.missing.length + left.errors.length + left.rest.length + asks) || (mark === seen && !asks)) return;
    seen = mark; once ||= asks > 0;
    if (!(await again(left, left.missing.length ? '還有幾天沒寫，接著寫' : left.errors.length ? `檢查到 ${left.errors.length} 個衝突，正在修` : left.rest.length ? '每天都排好了，把剩下的補完' : left.wish.length ? `有 ${left.wish.length} 項條件沒照做，正在改` : `內文還有 ${left.late.length} 句是舊的日子，正在改`))) return;
  }
}

export async function textTurn(o: { call: Call; rules: string; past: Plain[]; text: string; trip: Trip | null; /** 接著做到一半的；這時 text 是系統提醒，asked 才是使用者說的 */ turn?: Turn; asked?: string; web: boolean; today: string; out: Out; aborted?: () => boolean; /** 他在講帳：把原話交出去記 */ money?: (text: string) => Promise<unknown>; /** 真的有的店、可能沒開的景點，見 prompt.ts */ shops?: string; off?: string[]; /** 寫完就去對地點和營業時間，見 finish。artifact 沒有 */ facts?: () => Promise<void> }): Promise<Turn> {
  const turn = o.turn ?? new Turn(o.trip, o.today.slice(0, 10)), { out } = o;
  turn.hear(o.past, o.asked ?? o.text, aboutTerms(o.asked ?? o.text, o.today.slice(0, 10)));
  const ask = async (past: Plain[], text: string, web: boolean, show: (prose: string) => void) => {
    const notes: string[] = [], ops = new OpsStream(raw => { if ('ledger' in raw) { if (o.money && notes.length < 3) notes.push(String(raw.ledger)); return; } const op = turn.guard(raw); if ('chips' in op || turn.apply(op)) out.op(op); const s = turn.stamp(); if (s) out.op(s); });
    const content = buildTurn({ today: o.today, web, trip: turn.trip, brief: turn.brief, ...turn.review, ...(text === o.text && !o.turn?.touched.length && { wish: turn.wish, now: turn.strict }), text, mode: 'text', shops: o.shops, off: o.off });
    const r = await o.call([{ role: 'user', content: o.rules }, ...past, { role: 'user', content }], {
      web, onText: full => { show(ops.feed(full)); const last = turn.touched.at(-1); if (ops.inside) out.status('正在寫行程' + (last ? `（${last}好了）` : '')); },
    });
    const prose = ops.feed(r.text, true); show(prose);
    for (const t of notes) if (await o.money!(t)) turn.noted = true;
    r.sources?.forEach(s => /^https?:\/\//i.test(s.url) && out.source(s.url, s.title || s.url));
    return { prose, cut: r.truncated || ops.inside, count: ops.count };
  };
  let r = await ask(o.past, o.text, o.web, out.text), said = r.prose;
  // 後面幾次都要帶著使用者原本的要求，不然模型不知道缺的那幾天該排什麼
  const past = (): Plain[] => [...o.past, { role: 'user', content: o.text }, { role: 'assistant', content: unthink(said).slice(0, 2000) || '（行程更新到一半）' }];
  for (let k = 0; r.cut && r.count && k < 3 && !o.aborted?.(); k++) { out.status('行程比較長，接著寫完'); r = await ask(past(), turnContinue(turn.done), false, () => {}); }
  await finish(turn, o.asked ?? o.text, () => unthink(said), async (kind, status) => {
    if (o.aborted?.()) return false;
    out.status(status); const before = said;
    const next = await ask(past(), kind === 'nudge' ? turnNudge('text', turn.told) : turnFix(kind, 'text'), false, p => { if (p) out.text((said = before + '\n\n' + p)); });
    return !next.cut || next.count > 0;
  }, false, o.facts);
  return turn;
}

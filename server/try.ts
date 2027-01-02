// npm run try -- "台南兩天一夜，想吃小吃"：不開網頁，直接用你的模型排一趟，看它每一步做了什麼。
// 畫面會先問日期、人數、步調，這裡沒有人可以回答，沒講到的當成「你決定」。加 --ask 就照原話送，看模型自己會不會先問。
// 排好的行程存成 trip.html，瀏覽器直接打開。
import { writeFileSync } from 'node:fs';
import { hear, settle } from '../shared/ask.ts';
import type { Msg } from '../shared/chat.ts';
import { engine } from '../shared/engine.ts';
import { applyOp, check, plain, todayISO, type Trip } from '../shared/trip.ts';
import { hollow } from '../shared/words.ts';
import { runAgent } from './agent.ts';
import { config } from './config.ts';
import { getModel, pickModel } from './model.ts';
import { SCRIPT, TEMPLATE, VERSION } from './page.ts';
import { openShops } from './shops.ts';
import { openTour, tourReady } from './tour.ts';

const words = process.argv.slice(2), raw = words.includes('--ask'), ask = words.filter(w => w !== '--ask').join(' ') || '台南兩天一夜，想吃小吃，兩個人', id = await pickModel();
if (!id) { console.error(`連不到 ${config.baseURL}，先跑 npm run doctor`); process.exit(1); }
console.log(`${id}（${config.baseURL}，${config.mode}）\n> ${ask}\n`);
if (config.shops) openShops(config.shops, config.dataDir, config.shopsMB); if (config.tour) { openTour(config.tour, config.dataDir); await tourReady(30_000); }
const t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} 秒  `, short = (x: unknown) => { const s = JSON.stringify(x) ?? ''; return s.length > 150 ? s.slice(0, 150) + '…' : s; };
let trip: Trip | null = raw ? null : settle(hear(ask, todayISO()), todayISO()).reduce<Trip | null>((t, op) => applyOp(t, op)?.trip ?? t, null), failed = false, fresh = true, got = 0, beats = 0;
// 文字邊收邊印，模型卡住或停不下來時一眼就看得出來
const say = (s: string) => { process.stdout.write((fresh ? at() : '') + s); fresh = false; }, line = (...x: unknown[]) => { if (!fresh) console.log(); fresh = true; got = beats = 0; console.log(...x); };
const messages = [{ id: 'u', role: 'user', parts: [{ type: 'text', text: ask }] }] as Msg[];
for await (const c of runAgent({ model: getModel(id), messages, trip }) as unknown as AsyncIterable<any>) {
  if (c.type === 'tool-input-available') line(at() + c.toolName, short(c.input));
  else if (c.type === 'tool-output-available') line('         →', short(c.output));
  else if (c.type === 'tool-input-error' || c.type === 'tool-output-error') { line('         ✗', c.errorText); if (c.input !== undefined) line('           它寫的是', typeof c.input === 'string' ? c.input : JSON.stringify(c.input)); }
  else if (c.type === 'data-op') { const r = applyOp(trip, c.data); if (r) trip = r.trip; if (config.mode === 'text') line(at() + short(c.data)); }
  else if (c.type === 'data-status' && c.data) line(at() + c.data);
  else if (c.type === 'data-status') { if (++beats % 3 === 0) { const n = got; line(at() + `還在等模型（這一分鐘收到 ${n} 字）`); } }
  else if (c.type === 'text-delta') { got += c.delta.length; say(c.delta); }
  else if (c.type === 'reasoning-delta' || c.type === 'tool-input-delta') got += (c.delta ?? c.inputTextDelta ?? '').length;
  else if (c.type === 'error') { failed = true; line(at() + '✗ ' + c.errorText); }
}
line(`\n── ${at().trim()}`);
const done = trip as Trip | null, days = done?.days ?? [];
if (!done || !days.length) { console.log('沒有排出行程'); process.exit(1); }
for (const [i, d] of days.entries()) console.log(`第 ${i + 1} 天 ${d.date ?? ''}  ${d.slots.map(s => `${s.time ?? ''} ${s.name}`).join('｜')}`);
const { errors, warnings } = check(done);
console.log(errors.length ? `\n檢核還有 ${errors.length} 個衝突：\n` + errors.map(e => '- ' + plain(e)).join('\n') : `\n檢核通過${warnings.length ? `，${warnings.length} 個提醒` : ''}`);
if (done.doubt?.length) console.log('查不到的地方：' + done.doubt.join('、'));
const dull = hollow(done); if (dull.length) console.log(`還有 ${dull.length} 句寫得太空：\n` + dull.map(s => '- ' + s).join('\n'));
writeFileSync('trip.html', engine.buildHTML(TEMPLATE, done, SCRIPT, VERSION));
console.log('已存成 trip.html');
process.exit(failed ? 1 : 0);

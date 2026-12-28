// npm run try -- "台南兩天一夜，想吃小吃"：不開網頁，直接用你的模型排一趟，看它每一步做了什麼。
// 排好的行程存成 trip.html，瀏覽器直接打開。
import { readFileSync, writeFileSync } from 'node:fs';
import { unthink, type Msg } from '../shared/chat.ts';
import { engine } from '../shared/engine.ts';
import { applyOp, check, plain, type Trip } from '../shared/trip.ts';
import { runAgent } from './agent.ts';
import { config } from './config.ts';
import { getModel, pickModel } from './model.ts';

const ask = process.argv.slice(2).join(' ') || '台南兩天一夜，想吃小吃，兩個人', id = await pickModel();
if (!id) { console.error(`連不到 ${config.baseURL}，先跑 npm run doctor`); process.exit(1); }
console.log(`${id}（${config.baseURL}，${config.mode}）\n> ${ask}\n`);
const t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} 秒  `, short = (x: unknown) => { const s = JSON.stringify(x) ?? ''; return s.length > 150 ? s.slice(0, 150) + '…' : s; };
let trip: Trip | null = null, failed = false; const said: string[] = [];
const messages = [{ id: 'u', role: 'user', parts: [{ type: 'text', text: ask }] }] as Msg[];
for await (const c of runAgent({ model: getModel(id), messages, trip: null }) as unknown as AsyncIterable<any>) {
  if (c.type === 'tool-input-available') console.log(at() + c.toolName, short(c.input));
  else if (c.type === 'tool-output-available') console.log('         →', short(c.output));
  else if (c.type === 'tool-input-error' || c.type === 'tool-output-error') console.log('         ✗', c.errorText);
  else if (c.type === 'data-op') { const r = applyOp(trip, c.data); if (r) trip = r.trip; if (config.mode === 'text') console.log(at() + short(c.data)); }
  else if (c.type === 'data-status' && c.data) console.log(at() + c.data);
  else if (c.type === 'text-start') said.push('');
  else if (c.type === 'text-delta') said[said.length - 1] += c.delta;
  else if (c.type === 'error') { failed = true; console.log(at() + '✗ ' + c.errorText); }
}
console.log(`\n${said.map(s => unthink(s).trim()).filter(Boolean).join('\n\n')}\n\n── ${at().trim()}`);
const done = trip as Trip | null, days = done?.days ?? [];
if (!done || !days.length) { console.log('沒有排出行程'); process.exit(1); }
for (const [i, d] of days.entries()) console.log(`第 ${i + 1} 天 ${d.date ?? ''}  ${d.slots.map(s => `${s.time ?? ''} ${s.name}`).join('｜')}`);
const { errors, warnings } = check(done);
console.log(errors.length ? `\n檢核還有 ${errors.length} 個衝突：\n` + errors.map(e => '- ' + plain(e)).join('\n') : `\n檢核通過${warnings.length ? `，${warnings.length} 個提醒` : ''}`);
const asset = (f: string) => readFileSync(new URL('../skill/assets/' + f, import.meta.url), 'utf8');
writeFileSync('trip.html', engine.buildHTML(asset('template.html'), done, asset('map.js')));
console.log('已存成 trip.html');
process.exit(failed ? 1 : 0);

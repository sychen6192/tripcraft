// npm run exam：同樣 20 句話，每一家各排一次，由程式來數。怎麼考、怎麼數、怎麼看，寫在 exam/README.md。
//   npm run exam -- ask tripcraft   用你的模型、走我們整套流程排。取別的名字，就是把考卷直接拿去問那個模型。後面可以加題號，答過的不會再問
//   npm run exam -- look            每一家寫的地方，拿去地圖、店家清單上查，查過的記在 exam/places.json
//   npm run exam                    照查到的數，寫進 exam/README.md、exam/results.md。這一步不連外，誰來數都一樣
import { accessSync, appendFileSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wrapLanguageModel, type LanguageModel } from 'ai';
import { hear, settle } from '../shared/ask.ts';
import { bare } from '../shared/brief.ts';
import type { Msg } from '../shared/chat.ts';
import { applyOp, todayISO, Turn, type Trip } from '../shared/trip.ts';
import { itsOwn, runAgent } from './agent.ts';
import { config } from './config.ts';
import { END, grade, paperOf, read, report, seen, spotsOf, table, tripOf, type Ask, type Known, type Places, type Seen, type Sheet } from './grade.ts';
import { getModel, pickModel, quick } from './model.ts';
import { closeShops, openShops, ready, shopsOn } from './shops.ts';
import { closeTour, openTour, tourReady } from './tour.ts';
import { checker } from './verify.ts';

export const EXAM = fileURLToPath(new URL('../exam', import.meta.url));
/** 考卷出好的那天。「3/12」是哪一年，照這天算 */
export const DAY = '2027-01-10';
/** 走我們整套流程的那一份 */
const OURS = 'tripcraft';

const json = <T>(file: string, none: T): T => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : none);
/** 一個地方一行，改了哪一個一眼就看得到 */
const save = (file: string, o: Record<string, Record<string, unknown>>) => writeFileSync(file, `{\n${Object.entries(o).filter(([, v]) => Object.keys(v).length).map(([k, v]) => `${JSON.stringify(k)}: {\n${Object.entries(v).map(([n, x]) => `  ${JSON.stringify(n)}: ${JSON.stringify(x)}`).join(',\n')}\n}`).join(',\n')}\n}\n`);
export interface Exam { asks: Ask[]; places: Places; known: Known; /** 名字 → 幾題的回答 */ answers: [who: string, trips: Map<number, Trip>][] }
/** 有誰考過、考了什麼、查過什麼 */
export function open(dir: string): Exam {
  const asks = json<Ask[]>(join(dir, 'asks.json'), []), at = join(dir, 'answers'), who = existsSync(at) ? readdirSync(at).filter(f => f.endsWith('.txt')).map(f => f.slice(0, -4)).sort((a, b) => +(b === OURS) - +(a === OURS) || a.localeCompare(b)) : [];
  return { asks, places: json(join(dir, 'places.json'), {}), known: json(join(dir, 'known.json'), {}), answers: who.map(w => { const got = read(readFileSync(join(at, w + '.txt'), 'utf8')); return [w, new Map(asks.flatMap(q => { const t = tripOf(q, got.get(q.n)); return t ? [[q.n, t] as const] : []; }))]; }) };
}

// —— 數 ——
export const paper = (asks: Ask[]) => `# 考卷

一題開一個新的對話，整段貼過去，只問一次。回答整段貼進 \`exam/answers/<名字>.txt\`，一題接一題，順序不管。
${asks.map(q => `\n## ${q.n}. ${q.where}，${q.days} 天\n\n\`\`\`text\n${paperOf(q)}\n\`\`\`\n`).join('')}`;
const MARK = /(<!-- 結果 -->\n)[\s\S]*?(\n<!-- 結果完 -->)/;
export const mark = ({ asks, answers, places, known }: Exam): Sheet => answers.map(([who, a]) => [who, asks.flatMap(q => (a.has(q.n) ? [grade(q, a.get(q.n)!, places, known)] : []))]);
/** 檔名 → 內容。README 只換中間那張表 */
export function pages(x: Exam, readme: string): Record<string, string> { const all = mark(x); return { 'paper.md': paper(x.asks), 'results.md': report(x.asks, all), 'README.md': readme.replace(MARK, (_, a, b) => a + table(all) + b) }; }

// —— 查 ——
/** 地圖上登記的是別的名字，有人看過寫下來的 */
const alias = (q: Ask, known: Known) => (n = '') => seen(known, q.where, n)?.as;
/** 還沒查過的；後來才寫下別的名字的，要再查一次 */
const todo = (q: Ask, t: Trip, places: Places, known: Known) => { const had = places[q.where] ?? {}, as = alias(q, known); return [...new Set(spotsOf(t).map(s => s.name))].filter(n => !Object.hasOwn(had, n) || had[n].as !== as(n)); };
/** 五百公尺以上的才記範圍：公園、島、老街，從邊邊算起 */
const wideOf = (b?: number[]) => !!b && Math.max(b[1] - b[0], b[3] - b[2]) > 0.005;
/** 一份回答裡還沒查過的，拿去查，記進 places。跟排行程的時候同一套查法，只是不趕時間。回還有幾個沒查成（地圖沒回應、店家清單還沒抓好） */
export async function seek(q: Ask, t: Trip, places: Places, known: Known = {}): Promise<number> {
  const had = (places[q.where] ??= {}), as = alias(q, known), on = (n?: string) => !!n && Object.hasOwn(had, n) && had[n].as === as(n), left = todo(q, t, places, known); if (!left.length) return 0;
  // 查過的先擺好位置，才知道沒查過的在哪一帶；查過、不知道在哪的就先拿掉
  const days = t.days.map(d => ({ ...d, slots: d.slots.filter(s => !on(s.name) || had[s.name!].at).map(s => { const at = on(s.name) ? had[s.name!].at : undefined; return { name: as(s.name) ?? s.name, ...(at && { lat: at[0], lng: at[1] }) }; }), dining: ((d.dining ?? []) as { place?: string }[]).filter(m => !on(m.place)).map(m => ({ place: as(m.place) ?? m.place })) })), old = Object.keys(had).map(name => ({ name }));
  const turn = new Turn({ destination: q.where, days: [{ slots: old }] }, todayISO()); turn.trip = { ...t, days, proof: Object.fromEntries(old.map(o => [o.name, { on: todayISO() }])) };
  const c = checker(turn, { maps: 9999, webs: 0, more: 9999, shut: 0 }); for (const d of days) { const now = (await c.day(d)).day; if (now) d.slots = now.slots as typeof d.slots; }
  await c.settled(5 * 60_000); for (const n of left) { const { ok, at, proof } = c.got(as(n) ?? n); if (ok !== undefined) had[n] = { ok, ...(ok && at && { at: [at.lat, at.lng], ...(wideOf(at.box) && { box: at.box }) }), ...((proof?.from || proof?.hold) && { proof }), ...(as(n) && { as: as(n) }) }; }
  return left.filter(n => !on(n)).length;
}
/** 要請人看過的，還沒看的寫成 null：查不到的、地圖寫那天沒開的、觀光署寫著暫停開放的、地圖寫輪椅進不去和沒有素的 */
export function doubts(x: Exam): { known: Known; lost: string[]; shut: string[]; tags: string[] } {
  const known = structuredClone(x.known), lost = new Set<string>(), shut = new Set<string>(), tags = new Set<string>(); for (const [, a] of mark(x)) for (const m of a) {
    const city = x.asks.find(q => q.n === m.n)!.where, ask = (n: string, blank: Partial<Seen>) => { const all = (known[city] ??= {}), k = (all[n] = { ...blank, ...all[n], see: all[n]?.see ?? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${city} ${n}`) }); return k.see; };
    for (const n of m.unseen) lost.add(`${city}「${n}」 ${ask(n, { ok: null })}`); for (const s of m.shut) (s.of === 'hours' ? shut : tags).add(`${city} ${s.say.replace(/^第 \d+ 天/, '')}${s.of === 'hours' ? '' : `（${s.of}）`} ${ask(s.name, { [s.of]: null })}`);
  }
  return { known, lost: [...lost], shut: [...shut], tags: [...tags] };
}

// —— 考 ——
/** 店家清單和觀光署的資料開起來 */
const start = async () => { if (config.shops) openShops(config.shops, config.dataDir, config.shopsMB); if (config.tour) { openTour(config.tour, config.dataDir); await tourReady(60_000); } };
/** 問過的：讀得懂的，和我們記了「第 3 題，⋯⋯問的」的。讀不懂也是它的答案，不能再給一次機會 */
const answered = (s: string) => new Set([...read(s).keys(), ...[...s.matchAll(/^第 (\d+) 題，/gm)].map(m => +m[1])]);
/** 打給模型的哪一次是連線、伺服器的問題，記下來 */
const watched = (model: LanguageModel, fail: (e: unknown) => void) => wrapLanguageModel({ model: model as Parameters<typeof wrapLanguageModel>[0]['model'], middleware: { wrapStream: async ({ doStream }) => {
  const r = await Promise.resolve(doStream()).catch((e: unknown) => { fail(e); throw e; }), from = r.stream.getReader(), stream: typeof r.stream = new ReadableStream({ pull: async c => { try { const { done, value } = await from.read(); if (done) return c.close(); if (value.type === 'error') fail(value.error); c.enqueue(value); } catch (e) { fail(e); c.error(e); } }, cancel: why => from.cancel(why) }); return { ...r, stream };
} } });
/** 走我們整套流程排一題，跟網頁上第一次排一樣。沒講到的當成「你決定」。只問一次：模型沒寫完、沒寫好，就是這一題的答案；沒排完又是連線斷掉的，才算沒問成，跟別家一樣 */
async function plan(id: string, q: Ask, say: (s: string) => void): Promise<string> {
  const text = q.text + END; let trip = settle(hear(text, DAY), DAY).reduce<Trip | null>((t, op) => applyOp(t, op)?.trip ?? t, null), broke: unknown;
  for await (const c of runAgent({ model: watched(getModel(id), e => { if (!itsOwn(e)) broke = e; }), messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text }] }] as Msg[], trip }) as unknown as AsyncIterable<any>) { if (c.type === 'data-op') trip = applyOp(trip, c.data)?.trip ?? trip; else if (c.type === 'data-status' && c.data) say(String(c.data)); else if (c.type === 'error') say(String(c.errorText)); }
  if (broke && (trip?.days.length ?? 0) < q.days) throw broke; return JSON.stringify({ n: q.n, ...(trip?.days.length ? bare(trip) : { days: [] }) });
}

export async function main(dir: string, [what, ...rest]: string[]): Promise<number> {
  const file = (f: string) => join(dir, f), x = open(dir), say = (s: string) => console.log('   ' + s); if (!x.asks.length) { console.error(`找不到考題：${file('asks.json')}`); return 1; } try { accessSync(dir, constants.W_OK); } catch { console.error(`寫不進 ${dir}。用 Docker 掛進來的話，在主機上跑 sudo chown -R ${process.getuid?.() ?? 1000} exam`); return 1; }
  if (what === 'ask') {
    const [who = '', ...only] = rest, out = file(join('answers', who + '.txt')), id = await pickModel(); if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,40}$/u.test(who)) { console.error('要寫是誰考的，例如 npm run exam -- ask tripcraft'); return 1; } if (!id) { console.error('連不到模型，先跑 npm run doctor'); return 1; }
    const had = answered(existsSync(out) ? readFileSync(out, 'utf8') : ''), list = x.asks.filter(q => (!only.length || only.includes(String(q.n))) && !had.has(q.n)); mkdirSync(file('answers'), { recursive: true }); if (who === OURS) await start();
    if (!list.length) console.log('這幾題都問過了。一題只問一次，讀不懂、沒排完的也算'); for (const q of list) {
      console.log(`${q.n}. ${q.text}`); const t0 = Date.now(); try { const text = who === OURS ? await plan(id, q, say) : await quick(getModel(id), [{ role: 'user', content: paperOf(q) }], undefined, false); appendFileSync(out, `第 ${q.n} 題，${todayISO()} 問的，${id}，${Math.round((Date.now() - t0) / 1000)} 秒\n${text.trim()}\n\n`); say(read(text).has(q.n) ? '好了' : '回答看不懂，記成沒交'); }
      catch (e) { console.error(`沒問成：${(e as Error).message}\n再跑一次，會從這一題接著問`); return 1; }
    }
    console.log('接著跑 npm run exam -- look，再跑 npm run exam'); return 0;
  }
  if (what === 'look') {
    if (!config.shops || !config.nominatim) { console.error('店家清單和地圖都要開著才查得準，看一下 SHOPS_URL、NOMINATIM_URL'); return 1; } await start(); let left = 0;
    for (const q of x.asks) for (const [who, a] of x.answers) { const t = a.get(q.n); if (!t) continue; const n = todo(q, t, x.places, x.known).length; if (!n) continue; console.log(`${q.n}. ${who}：查 ${n} 處`);
      const c = checker(new Turn({ destination: q.where, days: [] })), at = await c.where(q.where); await ready(at, 180_000); let miss = 0; for (let i = 0; i < 3; i++) { miss = await seek(q, t, x.places, x.known); save(file('places.json'), x.places); if (!miss || !shopsOn()) break; } left += miss; if (miss) say(`有 ${miss} 處沒查成`); }
    const { known, lost, shut, tags } = doubts(x); save(file('known.json'), known);
    if (lost.length) console.log(`\n這 ${lost.length} 個查不到，可能是小店沒登記。點開看一下，真的有就把 known.json 裡的 ok 改成 true，沒有就改成 false：\n${lost.join('\n')}`);
    if (shut.length) console.log(`\n這 ${shut.length} 個照地圖、觀光署寫的那天沒開，可是也可能是舊的。點開看一下，真的沒開就把 known.json 裡的 hours 改成 true，有開就寫真的幾點開，例如 "Mo-We,Fr-Su 07:00-17:00"，沒有門的寫 "24/7"：\n${shut.join('\n')}`);
    if (tags.length) console.log(`\n這 ${tags.length} 個地圖上寫輪椅進不去（wheel）、沒有素的（veg），也可能是舊的。看一下，地圖沒錯就把 known.json 裡的 wheel、veg 改成 true，錯了改成 false：\n${tags.join('\n')}`);
    if (left) { console.error(`\n有 ${left} 處沒查成，晚點再跑一次，查過的都記好了`); return 1; }
  }
  const now = open(dir); for (const [f, s] of Object.entries(pages(now, readFileSync(file('README.md'), 'utf8')))) writeFileSync(file(f), s); console.log('\n' + table(mark(now))); return 0;
}
if (import.meta.main) { const code = await main(EXAM, process.argv.slice(2)); await closeShops(); await closeTour(); process.exit(code); }

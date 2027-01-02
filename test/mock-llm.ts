// 假的 OpenAI 相容端點：照劇本回覆，逐段串流。給測試和 npm run demo 用，不需要模型。
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { short } from '../shared/ask.ts';
import { engine } from '../shared/engine.ts';

export interface Step { text?: string; think?: string; calls?: { name: string; args: unknown; raw?: string }[]; finish?: string; status?: number; /** 舊版 vLLM 的錯誤格式：message 在最外層 */ flat?: boolean; /** 串流到一半才報錯 */ broken?: string; /** 收了不回，模擬卡住 */ hang?: boolean; /** 先停這麼久才開始回 */ wait?: number; /** 寫到一半斷線 */ drop?: boolean; /** 用掉幾個 token：讀、寫。對方有問才報 */ usage?: [number, number] }
export interface Mock { server: Server; url: string; seen: any[]; script: Step[]; /** 回到一半被對方切斷的次數 */ cut: number; close(): Promise<void> }

export async function mockLLM(script: Step[] = [], o: { port?: number; delay?: number; fallback?: (body: any) => Step } = {}): Promise<Mock> {
  const seen: any[] = [];
  const m = { script, cut: 0 } as Mock;
  const server = createServer(async (q, s) => {
    if (q.url?.endsWith('/models')) { s.writeHead(200, { 'content-type': 'application/json' }); return s.end(JSON.stringify({ data: [{ id: 'mock-qwen' }, { id: 'nomic-embed' }] })); }
    let raw = ''; for await (const c of q) raw += c;
    const body = JSON.parse(raw); seen.push(body);
    const step = m.script.shift() ?? o.fallback?.(body) ?? { text: '（劇本用完了）' };
    if (step.status) { s.writeHead(step.status, { 'content-type': 'application/json' }); return s.end(JSON.stringify(step.flat ? { object: 'error', message: step.text, code: step.status } : { error: { message: step.text } })); }
    if (step.hang) return; if (step.wait) await new Promise(r => setTimeout(r, step.wait));
    s.writeHead(200, { 'content-type': 'text/event-stream' });
    let done = false; s.on('close', () => { if (!done) m.cut++; });
    const send = async (delta: object, finish: string | null = null) => { if (s.destroyed) return; s.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`); if (o.delay) await new Promise(r => setTimeout(r, o.delay)); };
    const parts = (t: string, n = 60) => t.match(new RegExp(`[\\s\\S]{1,${n}}`, 'g')) ?? [];
    if (step.think) for (const p of parts(step.think)) await send({ reasoning_content: p });
    for (const p of parts(step.text ?? '')) await send({ content: p });
    for (const [i, c] of (step.calls ?? []).entries()) {
      const id = 'call_' + seen.length + '_' + i;
      await send({ tool_calls: [{ index: i, id, type: 'function', function: { name: c.name, arguments: '' } }] });
      for (const p of parts(c.raw ?? JSON.stringify(c.args), 200)) await send({ tool_calls: [{ index: i, function: { arguments: p } }] });
    }
    if (step.drop) { done = true; await new Promise(r => setTimeout(r, 30)); return s.destroy(); }
    if (step.broken) { s.write(`data: ${JSON.stringify({ error: { message: step.broken, type: 'api_error' } })}\n\n`); done = true; return s.end(); }
    await send({}, step.finish ?? (step.calls ? 'tool_calls' : 'stop'));
    if (step.usage && body.stream_options?.include_usage) { const [a, b] = step.usage; s.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [], usage: { prompt_tokens: a, completion_tokens: b, total_tokens: a + b } })}\n\n`); }
    done = true; s.end('data: [DONE]\n\n');
  });
  await new Promise<void>(r => server.listen(o.port ?? 0, '127.0.0.1', r));
  return Object.assign(m, { server, seen, url: `http://127.0.0.1:${(server.address() as any).port}/v1`, close: () => new Promise<void>(r => { server.closeAllConnections(); server.close(() => r()); }) });
}

/** 示範用：不管打什麼都演一次台南三天兩夜，日期照畫面上挑的。不記狀態，看這一輪走了幾步就演第幾步，中途被停止或好幾個人同時開都不會亂 */
export function demoLLM(o: { port?: number; delay?: number } = {}) {
  return mockLLM([], { ...o, fallback: body => {
    const swap = String(body.messages.at(-1)?.content ?? ''); if (/^這趟行程裡有幾家/.test(swap)) return { text: swap.split('\n').filter(l => /^\d+\. /.test(l)).map(l => (l.includes('沒有這家小館') ? l.replace(/^(\d+\. ).*?）：(.*?)（.*$/, '$1$2') : l.replace(/^(\d+\. ).*$/, '$1留著'))).join('\n') };
    const book = demoMoney(String(body.messages.at(-1)?.content ?? '')); if (book) return { text: book };
    if (/會做什麼/.test(String(body.messages.at(-1)?.content ?? ''))) return { text: '排行程、改行程、記帳。先說要去哪、幾天。' };
    const at = body.messages.findLastIndex((m: any) => m.role === 'user'), step = body.messages.slice(at + 1).filter((m: any) => m.role === 'assistant').length;
    if (/【使用者說】\n再加一天(，第 \d+ 次)?\n/.test(String(body.messages[at].content))) return step ? { wait: 1200, text: '加好了，第 4 天早上去孔廟。' } : { calls: [{ name: 'insert_day', args: { n: 4, day: { title: '孔廟', slots: [{ name: '臺南孔廟', period: 'morning', time: '09:30–11:00', lat: 22.9905, lng: 120.2043 }] } } }] };
    if (/【使用者說】\n把每一天都拿掉/.test(String(body.messages[at].content))) return step ? { text: '都拿掉了。' } : { calls: [1, 1, 1].map(n => ({ name: 'remove_day', args: { n } })) };
    if (/【使用者說】\n拿掉第四天(，第 \d+ 次)?\n/.test(String(body.messages[at].content))) return step ? { wait: 600, text: '拿掉了，回程那天也往前一天。' } : { calls: [{ name: 'remove_day', args: { n: 4 } }] };
    if (/【使用者說】\n第二天不去了/.test(String(body.messages[at].content))) return step ? { text: '拿掉了，剩下的都往前一天。' } : { calls: [{ name: 'remove_day', args: { n: 2 } }] };
    if (/【使用者說】\n這不是使用者說的，是自動檢核。日子改了，這幾句還照原本的寫：/.test(String(body.messages[at].content))) return { text: '那天的票和住宿，看你們要不要留。' };
    if (/【使用者說】\n換成去京都/.test(String(body.messages[at].content))) return kyoto[step] ?? { text: '換成京都了，兩天都在東山和伏見。' };
    const now = String(body.messages[at].content); if (/他講過的條件，這幾項沒照做：/.test(now)) return step ? { text: '走比較遠的都改成坐車了。' } : /走[到回]/.test(now) ? { calls: easy } : { text: '這幾項先留著，想換再跟我說。' };
    if (/日子改過了，這幾句還照原本的寫，幫我改好：[^]*三月海水浴場還沒開/.test(now)) return step ? { text: '天氣、門票和海水浴場那三句改好了。' } : { calls: april };
    const half = /說好總共 (\d+) 天，只排到第 (\d+) 天/.exec(now); if (half && /【使用者說】\n(請?把剩下的.*[寫排]完|繼續)/.test(now)) return island.slice(+half[2] - +half[1])[step] ?? { text: '剩下的都排好了。' };
    if (/【使用者說】\n把剩下的寫完/.test(now)) return step ? { text: '預算、待辦那些也寫好了。' } : tainanScript().find(s => s.calls?.some(c => c.name === 'set_section'))!;
    if (/【使用者說】\n第\s?二天改去/.test(now)) return step ? { text: '改好了。' } : { calls: [{ name: 'set_day', args: { n: 2, day: { theme: '奇美', slots: [{ name: '奇美博物館', period: 'morning', time: '10:00–12:00', lat: 22.9345, lng: 120.2262 }] } } }] };
    if (body.messages.some((m: any) => m.role === 'user' && /【使用者說】\n去環島/.test(String(m.content))) && step < island.length) return island[step];
    if (!String(body.messages[at].content).includes('目前還沒有行程')) return { text: '這是示範模式，沒有真的模型。在 .env 設定 LLM_BASE_URL，再用 npm start 就能真的改行程。' };
    const said = String(body.messages[at].content), told = (re: RegExp) => body.messages.some((m: any) => m.role === 'user' && re.test(String(m.content))); return tainanScript(/^- 出發日：(\d{4}-\d\d-\d\d)/m.exec(said)?.[1], told(/亂編/), told(/亂編兩家/))[step] ?? { text: '好了。' };
  } });
}

/** 有人走不遠：把走路的都改成坐車，其他不動 */
const easy = (JSON.parse(readFileSync(new URL('../skill/samples/tainan-3d2n.trip.json', import.meta.url), 'utf8')).days as any[]).map(({ date, ...d }, i) => ({ name: 'set_day', args: { n: i + 1, day: { ...d, slots: d.slots.map((s: any) => (/步行/.test(s.transport?.mode) ? { ...s, transport: { ...s.transport, mode: '計程車', fare: '約 NT$100' } } : s)) } } }));
/** 沖繩的範例改到四月去：六句舊的改三句，剩下的留給畫面講 */
const april = (({ preTrip: p, tips }: any) => [{ section: 'preTrip', value: { ...p, weather: { ...p.weather, summary: '四月中旬白天約 24°C、早晚 19°C，偶爾下雨' }, ticketTip: '首里城正殿要訂時段，四月的票兩個月前開賣' } }, { section: 'tips', value: [...tips.slice(0, -1), '海水浴場陸續開放，去之前先查哪幾個開了'] }].map(args => ({ name: 'set_section', args })))(JSON.parse(readFileSync(new URL('../skill/samples/okinawa-4d3n.trip.json', import.meta.url), 'utf8')));
/** 換成別的旅程：先清掉再寫，第一天慢慢來 */
const kyoto: Step[] = [
  { calls: [{ name: 'set_trip', args: { startOver: true, title: '京都 2 天 1 夜', destination: '京都', startDate: '2027-04-02', dayCount: 2 } }] },
  { wait: 4000, calls: [{ name: 'set_day', args: { n: 1, day: { theme: '東山', slots: [{ name: '清水寺', period: 'morning', time: '09:00–11:00', lat: 34.9949, lng: 135.785 }] } } }] },
  { calls: [{ name: 'set_day', args: { n: 2, day: { theme: '伏見', slots: [{ name: '伏見稻荷大社', period: 'morning', time: '09:00–11:00', lat: 34.9671, lng: 135.7727 }] } } }] },
];

/** 天數多的：繞台灣一圈，十天。後面幾天慢慢寫，才來得及看長到一半的樣子 */
const island: Step[] = [
  { calls: [{ name: 'set_trip', args: { title: '環島 10 天 9 夜', destination: '台灣', startDate: '2027-04-02', dayCount: 10 } }] },
  ...([['台北', 25.05, 121.52], ['宜蘭', 24.75, 121.75], ['花蓮', 23.99, 121.6], ['玉里', 23.33, 121.31], ['台東', 22.75, 121.15], ['墾丁', 21.95, 120.8], ['高雄', 22.63, 120.3], ['台南', 22.99, 120.2], ['嘉義', 23.48, 120.44], ['台中', 24.15, 120.67]] as const).map(([city, lat, lng], d): Step => ({ wait: d < 5 ? 0 : 1200, calls: [{ name: 'set_day', args: { n: d + 1, day: { theme: city, slots: ['車站', '老街', '夜市'].map((x, i) => ({ name: city + x, period: 'morning', time: `${10 + i * 3}:00–${11 + i * 3}:00`, lat: lat + [0, 0.05, -0.03][i], lng: lng + [0, 0.02, 0.06][i] })) } } }] })),
];

/** 示範模式也聽得懂最基本的記帳：「晚餐 1200 我付，三個人分」「剛剛那筆改成 900」「花了多少」 */
function demoMoney(prompt: string): string | null {
  if (!prompt.startsWith('你負責聽懂')) return null; const text = prompt.split('【使用者說】\n')[1] ?? '', say = JSON.stringify;
  const amount = Number(/\d[\d,]*/.exec(text)?.[0].replace(/,/g, '')), names = /一起的人：(.+?)。/.exec(prompt)![1].split('、'), payer = names.find(n => text.includes(n + '付')), last = [...prompt.matchAll(/^(\d+)\. /gm)].length;
  if (!amount && /多少|誰|結清|剩/.test(text)) return say({ ask: { what: /誰|結清|欠/.test(text) ? 'settle' : /預算|剩/.test(text) ? 'budget' : 'total' } });
  if (/剛剛|剛才|那筆/.test(text) && last) return say(/刪|取消/.test(text) ? { remove: [last] } : { edit: [{ i: last, ...(amount && { amount }), ...(payer && { payer }) }] });
  return amount ? say({ add: [{ name: text.replace(/[\d¥$].*$/, '').trim(), amount, ...(payer && { payer }), ...(/人分|平分|大家/.test(text) && { split: names }), ...(/自己/.test(text) && { split: '自己' }) }] }) : '{"other":true}';
}

export const sample = (f = 'tainan-3d2n') => JSON.parse(readFileSync(new URL(`../skill/samples/${f}.trip.json`, import.meta.url), 'utf8'));
/** 把範例行程拆成 agent 會做的一連串工具呼叫。odd 是第一天混進一家不存在的店，two 再多一家吃的，最後一天慢慢寫，才來得及看寫到一半的樣子 */
export function tainanScript(start?: string, odd = false, two = false): Step[] {
  const s = sample(), late = start ? engine.daysBetween(s.startDate, start) : 0, t = late ? JSON.parse(JSON.stringify(s).replace(/"(\d{4}-\d\d-\d\d)"/g, (_, d) => `"${engine.addDays(d, late)}"`)) : s, days = t.days.map(({ date, ...d }: any) => d); if (odd) days[0].slots[1].name = '沒有這間咖啡館'; if (two) days[0].dining[0] = { ...days[0].dining[0], place: '沒有這家小館', note: '開了五十年' };
  return [
    { think: '使用者要台南三天兩夜。', text: '先查一下幾個點的位置。', calls: [{ name: 'set_trip', args: { title: t.title, destination: t.destination, startDate: t.startDate, dayCount: 3, theme: t.theme } }] },
    ...days.map((day: any, i: number) => ({ ...(odd && i === days.length - 1 && { wait: 2500 }), calls: [{ name: 'set_day', args: { n: i + 1, day } }] })),
    { calls: ['preTrip', 'transport', 'hotelAreas', 'budget', 'reminders', 'tips'].map(section => ({ name: 'set_section', args: { section, value: t[section] } })) },
    { calls: [{ name: 'suggest_replies', args: { replies: ['第二天鬆一點', '加一間咖啡廳'] } }] },
    { text: `${short(t.startDate)}出發。\n- 第 1 天：赤崁樓、林百貨、大東夜市\n- 第 2 天：安平、花園夜市\n- 第 3 天：美術館、神農街、藍晒圖\n\n最急的是高鐵早鳥票，${+engine.addDays(t.startDate, -28).slice(5, 7)}/${+engine.addDays(t.startDate, -28).slice(8)} 零點開賣。` },
  ];
}

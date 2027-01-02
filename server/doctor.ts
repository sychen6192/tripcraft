// npm run doctor [模型名]：檢查你的模型端點撐不撐得起這個 agent，並建議 AGENT_MODE。
// 全部走串流，跟 app 實際的用法一樣：有些推論伺服器非串流正常，一串流 tool call 就壞。
import { isStepCount, streamText, tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { down, explain, rules } from './agent.ts';
import { canSearch, config, hosted } from './config.ts';
import { addDays, todayISO } from '../shared/trip.ts';
import { hear, SAYINGS } from './hear.ts';
import { canMail, tryMail } from './mail.ts';
import { getModel, listModels, pickModel } from './model.ts';
import { searchPlace } from './places.ts';
import { rateOf } from './rates.ts';
import { legs } from './route.ts';
import { closeShops, findShop, openShops } from './shops.ts';
import { closeTour, openTour, sights, tourReady } from './tour.ts';
import { webSearch } from './search.ts';
import { getWeather } from './weather.ts';

const line = (ok: boolean | null, name: string, note = '') => console.log(`${ok === null ? '－' : ok ? '✓' : '✗'} ${name}${note ? '　' + note : ''}`);
console.error = () => {}; // 錯誤下面會用人話講
const human = (e: unknown) => { const s = explain(e, true); return s === down(true) ? '問到一半斷線。看推論伺服器的紀錄' : s; };

console.log(`端點 ${config.baseURL}`);
const ids = await listModels(), id = await pickModel(process.argv[2]);
if (ids.length) console.log(`可用模型 ${ids.slice(0, 8).join('、')}`);
if (!id) { line(false, '連線', '端點連不到，或沒有 /models。確認推論伺服器有開，必要時手動設 LLM_MODEL'); process.exit(1); }
if (process.argv[2] && process.argv[2] !== id) console.log(`端點上沒有 ${process.argv[2]}，改測下面這個`);
console.log(`測試模型 ${id}\n`);
const model = getModel(id);

async function ask(prompt: string, tools?: ToolSet) {
  const t = Date.now(); let first = 0, text = '', failed: unknown;
  const r = streamText({ model, prompt, tools, stopWhen: isStepCount(2), maxOutputTokens: config.maxOutputTokens, maxRetries: 0, onError: ({ error }) => { failed = error; } });
  for await (const p of r.stream) { if (p.type === 'text-delta' || p.type === 'reasoning-delta') first ||= Date.now() - t; if (p.type === 'text-delta') text += p.text; }
  if (failed) throw failed;
  return { text, first, all: Date.now() - t };
}

let leak = false;
try {
  const r = await ask('用一句話介紹台南。'); if (!r.text) throw new Error('沒有收到文字');
  line(true, '串流', `首字 ${(r.first / 1000).toFixed(1)} 秒，全部 ${(r.all / 1000).toFixed(1)} 秒`);
  leak = r.text.includes('</think>');
  if (leak) line(false, '思考內容', '混在回覆裡。app 看過一次就會藏起來，但第一次還是看得到；在 .env 加 LLM_THINK_PREFILLED=1 就乾淨了');
} catch (e) { line(false, '串流', human(e)); process.exit(1); }

// 巢狀資料的 tool call：這個 app 最吃的能力
let good = 0, why = ''; const N = 3;
for (let i = 0; i < N; i++) try {
  let got: any;
  await ask('用 set_day 工具寫入第 2 天，放兩個台南的景點，附座標。', { set_day: tool({
    description: '寫入第 n 天', inputSchema: z.object({ n: z.number(), day: z.object({ slots: z.array(z.object({ name: z.string(), lat: z.number(), lng: z.number() })) }) }), execute: x => { got = x; return { ok: true }; } }) });
  if (got?.n === 2 && got.day.slots.length === 2) good++; else why ||= got ? '內容不對' : '沒有呼叫工具，或參數格式不對';
} catch (e) { why ||= human(e); }
line(good === N, 'tool calling', `${good}/${N} 次正確${why && '，' + why}`);

// 規則加行程會吃掉一萬多 token。context 開太小時，推論伺服器常常默默砍掉開頭，表面上看不出來
let ctx = false;
console.log('… 長 context 測試中，機器慢的話要等幾分鐘');
try {
  ctx = (await ask(`通關密語是「鳳梨酥 7788」。\n\n${rules('tools').repeat(2)}\n\n最前面說的通關密語是什麼？只回答密語。`)).text.includes('7788');
  line(ctx, '長 context', ctx ? '開頭的內容還記得' : '開頭可能被截掉了。把 context 調到 32K 以上（Ollama 是 OLLAMA_CONTEXT_LENGTH=32768）');
} catch (e) { line(false, '長 context', human(e)); }
const got = await hear(model, SAYINGS.slice(0, 3)), right = got.filter(x => x.ok).length; line(right === 3, '用講的記帳', `${right}/3 句聽對${right < 3 ? '。跑 npm run hear 看它聽成什麼；手動記不受影響' : ''}`);
if (!canSearch) line(null, '上網查證', '沒設 SEARXNG_URL 或 TAVILY_API_KEY，營業時間不會上網核對，也看不出哪裡在整修');
else try {
  const n = (await webSearch('台南 旅遊')).length;
  line(n > 0, '上網查證', n ? '查得到東西' : '連得到，但一筆都查不到，可能是搜尋引擎擋了這台。過一陣子再試，或改用 Tavily');
} catch (e) {
  const why = (e as Error).message;
  line(false, '上網查證', '查詢失敗：' + (why === 'fetch failed' ? `${config.searxng || 'Tavily'} 沒有回應` : why));
}

if (!config.nominatim) line(null, '地點查詢', '關掉了，AI 寫的地點不會拿去對地圖');
else { const n = await searchPlace('赤崁樓 台南').then(r => r.length, () => -1); line(n > 0, '地點查詢', n > 0 ? '查得到' : n ? `${new URL(config.nominatim).host} 沒有回應，AI 寫的地點不會拿去對地圖` : '連得到，但查不到赤崁樓。自架的話，看一下有沒有匯入台灣的圖資'); }
if (!config.shops) line(null, '店家清單', '關掉了，AI 編的店和真的小店分不出來');
else { const warn = console.warn; console.warn = () => {}; openShops(config.shops, config.dataDir, config.shopsMB); let n = null; for (const end = Date.now() + 90_000; n === null && Date.now() < end; ) { n = await findShop(['度小月擔仔麵'], { lat: 22.9925, lng: 120.2032 }); if (n === null) await new Promise(r => setTimeout(r, 2000)); } await closeShops(); console.warn = warn; line(!!n?.length, '店家清單', n?.length ? '查得到' : n ? '連得到，但查不到度小月' : `${new URL(config.shops).host} 沒有回應。小店還是會被說查不到`); }
if (!config.tour) line(null, '觀光署的景點', '關掉了，地圖沒寫幾點開的景點查不到，也看不出哪裡暫停開放');
else { const warn = console.warn; console.warn = () => {}; openTour(config.tour, config.dataDir); const ok = await tourReady(60_000), n = sights('赤崁樓', { lat: 22.9975, lng: 120.2025 }).length; await closeTour(); console.warn = warn; line(n > 0, '觀光署的景點', n ? '查得到' : ok ? '抓得到，但查不到赤崁樓' : `${new URL(config.tour).host} 沒有回應。地圖沒寫幾點開的景點會查不到`); }
if (!config.weather) line(null, '天氣', '關掉了');
else { const [near, far] = await Promise.all([3, 60].map(n => getWeather(22.99, 120.2, addDays(todayISO(), n), 1).then(() => true, () => false))); line(near && far, '天氣', near && far ? '查得到' : near ? '只查得到 16 天內的。更遠的要看去年同期，Open-Meteo 的付費版要 Professional 以上才有' : '查不到，AI 會照那個月份的氣候排'); }
if (!config.osrm) line(null, '路線時間', '關掉了，步行和開車時間由 AI 估');
else { console.warn = () => {}; const [leg] = await legs([{ lat: 22.9974, lng: 120.2025 }, { lat: 22.9918, lng: 120.2045 }], 'foot'); line(!!leg, '路線時間', leg ? '查得到' : '查不到，步行和開車時間先由 AI 估'); }
if (!config.rates) line(null, '匯率', '關掉了，外幣要自己填匯率'); else { console.warn = () => {}; const q = await rateOf('JPY'); line(!!q, '匯率', q ? `查得到，1 日圓約 ${q.rate} 元台幣` : '查不到，外幣先自己填匯率'); }
if (config.login !== 'off') { const why = canMail ? await tryMail() : ''; line(canMail ? !why : null, '寄登入信', !canMail ? '沒設 MAIL_USER、MAIL_PASS，沒辦法用信箱登入' : why || `用 ${config.mail!.user} 寄`); if (canMail) line(config.publicUrl ? true : null, '登入信的連結', config.publicUrl ? `開在 ${config.publicUrl}` : '沒設 PUBLIC_URL。從公開網址登入的人，信裡只有數字、沒有連結'); }

console.log(`\n建議 AGENT_MODE=${good === N ? 'tools' : 'text'}${good && good < N ? '（tool calling 不穩，text 模式比較可靠）' : ''}`);
console.log('接著可以跑 npm run try -- "台南兩天一夜"，看它實際排出來的樣子');
if (hosted || config.publicUrl) console.log('要給外人用的話，再跑 npm run ready');
process.exit(ctx ? 0 : 1);

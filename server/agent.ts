import { createUIMessageStream, generateId, isStepCount, streamText, ToolLoopAgent, toUIMessageStream, type LanguageModel } from 'ai';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { history, leaked, textOf, unthink, type Msg, type Plain } from '../shared/chat.ts';
import { aboutMoney, talk, type Scene } from '../shared/money-talk.ts';
import { buildRules, buildTurn, todayLabel, turnFix, turnNudge, turnResume, withFacts, type Mode } from '../shared/prompt.ts';
import { aboutTerms } from '../shared/ask.ts';
import { finish, textTurn, type Call } from '../shared/text-turn.ts';
import { check, defer, tidy, Turn, wrote, type Day, type Op, type Trip } from '../shared/trip.ts';
import { polish } from '../shared/words.ts';
import { canSearch, config, hosted } from './config.ts';
import { quick, reason } from './model.ts';
import { timed } from './route.ts';
import { shopsOn } from './shops.ts';
import { makeTools } from './tools.ts';
import { checker, type Checker } from './verify.ts';

const ref = (f: string) => readFileSync(new URL('../skill/references/' + f, import.meta.url), 'utf8');
const RULES = { contract: ref('page-contract.md'), guide: ref('research-guide.md') };
export const rules = (mode: Mode) => buildRules(mode, RULES.contract, RULES.guide);

export interface RunInput { model: LanguageModel; messages: Msg[]; trip: Trip | null; signal?: AbortSignal; mode?: Mode; today?: string; /** 帳本的現況。沒有就是還不能記帳 */ money?: Scene; /** 排隊：輪到了才回來，回傳的函式是「我好了」 */ enter?: (tell: (s: string) => void) => Promise<() => void> }

/** 試過才知道不支援 tool calling 的模型，記下來，之後直接走文字模式 */
const textOnly = new Set<string>();
/** 推論伺服器自己解析工具呼叫失敗：是模型寫壞，不是連線問題，換文字格式接著寫就好 */
const GARBLED = /XML syntax|pars(e|ing).{0,40}tool|tool.{0,20}call.{0,40}(pars|malform)/i;
/** 最近三步的工具參數全部寫壞。再試下去多半一樣，慢的機器一次要好幾分鐘 */
const stuck = (steps: { toolCalls: { invalid?: boolean }[] }[]) => steps.length >= 3 && steps.slice(-3).every(s => s.toolCalls.length > 0 && s.toolCalls.every(c => c.invalid));
const NO_TOOLS = /does not support tools|tools? (is|are) not supported|tool.?choice|--jinja|tool-call-parser/i;

/** 模型自己的問題：不會叫工具、工具呼叫寫壞。不是連線斷了 */
export const itsOwn = (e: unknown) => { const why = reason(e); return NO_TOOLS.test(why) || GARBLED.test(why); };

/** 跑一輪對話，回傳 UI message stream：文字、工具進度，加上 data-op（畫面照著改行程） */
export function runAgent({ model, messages, trip: raw, signal, mode = config.mode, today = todayLabel(), enter, money }: RunInput) {
  const trip = raw ? tidy(raw) : null, last = messages.at(-1), text = last ? textOf(last) : '', past = history(messages.slice(0, -1));
  const id = typeof model === 'string' ? model : model.modelId;
  return createUIMessageStream<Msg>({
    onError: e => explain(e),
    execute: async ({ writer }) => {
      const op = defer(trip, data => writer.write({ type: 'data-op', data, transient: true }));
      let shown = ''; const status = (data: string) => { if (data && data === shown) return; shown = data || shown; writer.write({ type: 'data-status', data, transient: true }); }; // 空的是心跳，照送
      let spoke = false, errored = false, atlas: Checker | undefined, seen = { at: 0, had: trip?.days.length ?? 0 }; const upTo = (t: Turn) => void (seen = { at: t.touched.length, had: t.trip?.days.length ?? 0 }); // 這輪有沒有說出半個字、有沒有報過錯；地圖上對過什麼、對到 touched 的第幾個、那時候有幾天
      /** 對過的記在行程上：查不到的、營業時間是哪裡查的 */
      const jot = (t: Turn) => { for (const o of atlas ? [atlas.mark(), ...atlas.proven()] : []) if (o && t.apply(o)) op(o); };
      /** 營業時間有的在背景查，等它們回來再檢核 */
      const wait = async (t: Turn) => { if (atlas?.waiting() && !signal?.aborted) { status('正在對營業時間'); await atlas.settled(8000); } jot(t); };
      /** 文字模式寫的時候沒辦法查，寫完再一起對地點、路線、營業時間。用工具寫的當場就對過了 */
      const verify = async (t: Turn) => {
        if (signal?.aborted || !atlas) return; const fresh = t.touched.slice(seen.at), days = wrote(fresh, seen.had).filter(n => t.trip?.days[n - 1]); if (days.length) status('正在對地點和路線');
        for (const n of days) for (const fix of [(d: Day) => atlas!.day(d, signal), (d: Day) => timed(d, signal)]) { const got = await fix(t.trip!.days[n - 1]), o: Op | null = got?.day ? { set: 'day', n, value: got.day } : null; if (o && t.apply(o)) op(o); jot(t); }
        if (t.trip && fresh.includes('住宿')) await atlas.hotels(signal); await wait(t); upTo(t);
      };
      const source = (url: string, title: string) => writer.write({ type: 'source-url', sourceId: url, url, title });

      /** 聽懂了就交給畫面去寫 */
      const book = money && (async (said: string) => {
        status('正在記帳'); const r = await talk(ms => quick(model, ms, signal), money, said); if (!r || r.other) return false;
        writer.write({ type: 'data-money', data: r, transient: true }); writer.write({ type: 'data-cost', data: '' }); return true;
      });

      /** tool calling：模型一步步呼叫工具。回傳 null 代表這個模型用不了工具 */
      const withTools = async (): Promise<Turn | null> => {
        const turn = new Turn(trip, today.slice(0, 10)); turn.hear(past, text, aboutTerms(text, today.slice(0, 10))); atlas = checker(turn); void atlas.warm(text, signal).catch(() => {}); // 他還在想的時候先去抓
        const agent = new ToolLoopAgent({ model, instructions: rules('tools'), tools: makeTools(turn, { op, source, ...(book && { money: async t => (await book(t)) && (turn.noted = true) }) }, atlas), stopWhen: [isStepCount(config.maxSteps), ({ steps }) => stuck(steps)], maxOutputTokens: config.maxOutputTokens, onError: () => {} /* 下面的 explain 會記 */ });
        let said = '';
        const pass = async (t: string, before: Plain[] = past): Promise<'ok' | 'failed' | 'no-tools' | 'garbled'> => {
          const content = buildTurn({ today, web: canSearch, trip: turn.trip, brief: turn.brief, ...check(turn.trip), ...(t === text && { wish: turn.wish, now: turn.strict }), text: t, mode: 'tools', off: atlas!.shutNow(text) });
          const r = await agent.stream({ messages: [...before, { role: 'user', content }], abortSignal: signal });
          // onError 連工具參數寫壞都會叫到，那種模型自己會補救；只有 error 這種 chunk 才是整輪失敗
          let latest: unknown, failed = false;
          for await (const chunk of toUIMessageStream({ stream: r.stream, sendStart: false, sendFinish: false, onError: e => explain((latest = e)) })) {
            if (chunk.type === 'error') {
              const why = reason(latest); if (!turn.touched.length && NO_TOOLS.test(why)) return 'no-tools'; if (GARBLED.test(why)) return 'garbled';
              failed = errored = true;
            }
            if (chunk.type === 'text-start') said += '\n'; else if (chunk.type === 'text-delta') { said += chunk.delta; spoke ||= !!unthink(said).trim(); }
            writer.write(chunk as any);
          }
          if (!failed && (await Promise.resolve(r.finishReason).catch(() => '')) === 'length') console.warn(`[agent] 寫到輸出上限被切掉了（LLM_MAX_OUTPUT_TOKENS=${config.maxOutputTokens ?? '沒設'}）。通常是模型停不下來；內容正常就把上限調高`);
          return failed ? 'failed' : stuck(await Promise.resolve(r.steps).catch(() => [])) ? 'garbled' : 'ok';
        };
        const first = await pass(text);
        if (first === 'no-tools') return null;
        // 偶爾才漏一次的模型不少，所以只有這輪換文字模式，下一輪照樣先試工具
        if (first === 'ok' && !turn.touched.length && leaked(unthink(said))) { console.warn(`[agent] ${id} 的工具呼叫變成文字漏出來了，這輪改走文字模式。常發生的話，檢查推論伺服器的 tool-call parser`); return withText(); }
        // 後面幾次都要帶著使用者原本的要求，不然模型不知道缺的那幾天該排什麼
        if (first === 'ok') await finish(turn, text, () => unthink(said), async (kind, note) => {
          if (signal?.aborted) return false;
          status(note); writer.write({ type: 'data-pass', data: 1 }); said += '\n';
          return (await pass(kind === 'nudge' ? turnNudge('tools', turn.told) : turnFix(kind, 'tools'), [...past, { role: 'user', content: text }, { role: 'assistant', content: unthink(said).trim().slice(0, 2000) || '（行程更新到一半）' }])) === 'ok';
        }, true, () => wait(turn)); upTo(turn);
        // 工具呼叫一直寫壞，或講了半天還是沒寫進行程：這個模型叫不動工具。剩下的改用文字格式請它寫，剛才講過、查過的都帶著
        const left = turn.todo().missing;
        if (!signal?.aborted && (first === 'garbled' || (first === 'ok' && (turn.idle || left.length)))) {
          console.warn(`[agent] ${id} ${first === 'garbled' ? '的工具呼叫寫壞了' : '沒有用工具把行程寫完'}，剩下的改走文字模式`);
          status('換個方式把剩下的寫完'); writer.write({ type: 'data-pass', data: 1 });
          const again = first === 'garbled' ? turnResume(turn.done, left) : turn.idle ? turnNudge('text', turn.told) : turnFix(turn.todo(), 'text');
          return withText({ turn, asked: text, text: withFacts(again, turn.facts), past: [...past, { role: 'user', content: text }, { role: 'assistant', content: unthink(said).trim().slice(0, 4000) || '（行程更新到一半）' }] });
        }
        return turn;
      };

      /** 文字協定：模型在回覆後面附 JSON，不需要 tool calling，但也就不會查資料 */
      const withText = async (half?: { turn: Turn; past: Plain[]; text: string; asked: string }): Promise<Turn> => {
        const call: Call = async ([first, ...rest], { onText }) => {
          let full = '', error: unknown;
          const r = streamText({ model, instructions: first.content, messages: rest, abortSignal: signal, maxOutputTokens: config.maxOutputTokens, onError: e => { error = e.error; } });
          for await (const d of r.textStream) { full += d; onText(full); }
          if (error) throw error;
          return { text: full, truncated: !signal?.aborted && (await r.finishReason) === 'length' };
        };
        const fresh = half?.turn ?? new Turn(trip, today.slice(0, 10)); if (!half) atlas = checker(fresh); if (shopsOn()) status('正在找附近真的有的店'); const shops = await atlas!.menu(half?.asked ?? text, signal).catch(() => ''); if (shown) status('正在想');
        const block = generateId(); let sent = ''; told = true;
        writer.write({ type: 'text-start', id: block });
        const turn = await textTurn({ call, rules: rules('text'), past, text, turn: fresh, shops, off: atlas!.shutNow(half?.asked ?? text), ...half, trip, facts: () => verify(fresh), web: false, today, ...(book && { money: book }), aborted: () => !!signal?.aborted, out: {
          op, status, source, text: full => { spoke ||= !!full.trim(); if (full.startsWith(sent) && full.length > sent.length) { writer.write({ type: 'text-delta', id: block, delta: full.slice(sent.length) }); sent = full; } },
        } });
        writer.write({ type: 'text-end', id: block });
        return turn;
      };

      writer.write({ type: 'start' });
      // 地端模型讀長 prompt 時會安靜很久，Cloudflare Tunnel 這類代理 100 秒沒動靜就斷線
      const beat = setInterval(() => status(''), 20_000); let leave = () => {}, told = false;
      try {
        leave = (await enter?.(status)) ?? leave; if (shown) status('正在想'); // 輪到了就把排隊那句換掉，不然寫完之前都掛著
        if (book && aboutMoney(text) && (await book(text))) return void writer.write({ type: 'finish' });
        let turn = mode === 'tools' && !textOnly.has(id) ? await withTools() : null;
        if (!turn) {
          if (mode === 'tools' && !textOnly.has(id)) { textOnly.add(id); console.warn(`[agent] ${id} 用不了 tool calling，改走文字模式`); }
          turn = await withText();
        }
        const put = (o: Op | null) => { if (o && turn!.apply(o)) op(o); };
        if (told) await verify(turn);
        if (atlas) { await atlas.again(prompt => { status('正在對地點'); return quick(model, [{ role: 'user', content: prompt }], signal); }, signal); jot(turn); }
        // 還是查不到的店，換成附近真的有的。換過的那幾天，走路的時間重算
        const swap = await atlas?.swap(prompt => { status('把查不到的店換成真的有的'); return quick(model, [{ role: 'user', content: prompt }], signal); }, signal);
        if (swap?.ops.length && !signal?.aborted) { for (const o of swap.ops) put(o); for (const o of swap.ops) { const n = 'set' in o && o.set === 'day' ? o.n! : 0, fix = n ? await timed(turn.trip!.days[n - 1], signal) : null; if (fix) put({ set: 'day', n, value: fix.day }); } await wait(turn); }
        if (config.polish) await polish(turn, prompt => quick(model, [{ role: 'user', content: prompt }], signal), { op, status }, () => !!signal?.aborted);
        if (turn.did) writer.write({ type: 'data-did', data: turn.did }); if (swap?.pairs.length && !signal?.aborted) writer.write({ type: 'data-swap', data: swap.pairs }); const lost = atlas?.lost(); if (lost?.length) writer.write({ type: 'data-doubt', data: lost });
        const bad = !spoke && !turn.touched.length && !turn.noted ? 'AI 只顧著想，沒有回答，再送一次。' + (hosted ? '' : '常這樣的話，在主機的 LLM_EXTRA_BODY 把思考關掉。') : turn.shortfall;
        if (bad && !signal?.aborted && !errored) writer.write({ type: 'error', errorText: bad });
        writer.write({ type: 'finish' });
      } finally { atlas?.close(); clearInterval(beat); leave(); }
    },
  });
}

/** 連不上的時候講的話。inside 是講給管主機的人聽的，多一句去哪裡看原因 */
export const down = (inside = !hosted) => 'AI 連不上，等一下再試。' + (inside ? '在主機上跑 npm run doctor 看得到原因。' : '');
/** 出了什麼事。guest 是用的人看得懂、做得到的；admin 是管主機的人要去弄的，沒有就是兩邊看一樣的 */
function blame(m: string, status = 0): { guest: string; admin?: string } {
  const off = 'AI 現在不能用，等一下再試。';
  if (/timeout|timed out/i.test(m)) return { guest: 'AI 太久沒有回應，等一下再試。' };
  if (/ECONNREFUSED|fetch failed|ENOTFOUND|Cannot connect/i.test(m)) return { guest: down(false), admin: down(true) };
  if (/ECONNRESET|socket hang up|other side closed|terminated|Failed to process successful response/i.test(m)) return { guest: 'AI 寫到一半斷線了，再送一次。' };
  if (status === 401 || status === 403 || /(invalid|incorrect).{0,12}api.?key|unauthorized/i.test(m)) return { guest: off, admin: '端點不收這組金鑰，看一下 .env 的 LLM_API_KEY。' };
  if (status === 402 || /insufficient_quota|exceeded your current quota|(credit|insufficient) balance|insufficient (funds|credits)/i.test(m)) return { guest: off, admin: '模型那邊的額度用完了，去儲值或調高上限。' };
  if (status === 429 || /rate.?limit|too many requests|overloaded/i.test(m)) return { guest: 'AI 現在太忙，等一分鐘再試。' };
  if (NO_TOOLS.test(m)) return { guest: off, admin: '推論伺服器沒有開 tool calling，或模型不支援。vLLM 要加 --enable-auto-tool-choice 和 --tool-call-parser，舊版 llama.cpp 要加 --jinja。' };
  if (/context|too long|maximum.*tokens/i.test(m)) return { guest: '行程加上對話太長，AI 讀不完。開一個新行程再試。', admin: '行程加上對話太長，模型讀不完。開一個新行程，或把主機的 context 調到 32K 以上。' };
  if (/not found|404/i.test(m)) return { guest: off, admin: '端點上找不到這個模型。跑 npm run doctor 看有哪些可用。' };
  return { guest: 'AI 出錯了，等一下再試。', admin: '模型回應出錯：' + m.slice(0, 200) };
}
/** 錯誤換成人話。開給別人用的網站不把主機的事講給客人聽，只給一個代號；完整的原因在紀錄裡，用代號找得到 */
export function explain(e: unknown, inside = !hosted): string {
  const m = reason(e), x = e as { statusCode?: number; lastError?: { statusCode?: number } } | null;
  if (/abort/i.test(m)) return '已停止。';
  // 工具參數寫壞是小模型的日常，它看得到原因、會自己重來，記一行就好
  if (/^Invalid input for tool/.test(m)) { const s = '工具參數格式不對：' + (/Error message: ([\s\S]*)/.exec(m)?.[1] ?? m).replace(/\s+/g, ' ').slice(0, 200); console.warn('[agent]', s); return s; }
  const { guest, admin } = blame(m, x?.statusCode ?? x?.lastError?.statusCode), tag = !inside && admin ? randomBytes(2).toString('hex').toUpperCase() : '';
  console.error('[agent]', ...(tag ? [tag] : []), ...(guest === down(false) ? [`連不到 ${config.baseURL}`] : []), m); return inside ? admin ?? guest : tag ? `${guest}還是不行的話，把代號 ${tag} 給管理的人。` : guest;
}

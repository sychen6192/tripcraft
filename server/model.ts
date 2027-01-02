import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { extractReasoningMiddleware, streamText, wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from 'ai';
import { Agent, fetch as undici } from 'undici';
import { unthink, type Plain } from '../shared/chat.ts';
import { config } from './config.ts';

// Node 內建的 fetch 等五分鐘沒收到第一個位元組就斷線。模型大、機器慢的時候，光讀完 prompt 就可能超過，所以等久一點。
// 但也不能一直等：一個卡住，後面排隊的全都輪不到。要停就按停止，那會真的切斷連線
const patient = new Agent({ headersTimeout: config.timeout, bodyTimeout: config.timeout });
const slowFetch = (async (url: string, init?: RequestInit) => {
  try { return await undici(url, { ...(init as object), dispatcher: patient }); }
  // SDK 會把這個當成斷線，自己再試兩次，又多等兩輪。換成一般的錯誤它就不試了
  catch (e) { if ((e as { cause?: { code?: string } }).cause?.code === 'UND_ERR_HEADERS_TIMEOUT') throw new Error('model timed out'); throw e; }
}) as unknown as typeof fetch;
/** 這個端點看不懂 stream_options，之後就不送。那就數不到 token */
let uncounted = false;

// 只要會講 OpenAI Chat Completions 就能接：Ollama、vLLM、llama.cpp、LiteLLM、公司 gateway、OpenRouter…
const provider = createOpenAICompatible({
  name: 'local', baseURL: config.baseURL, apiKey: config.apiKey, fetch: slowFetch, includeUsage: true,
  transformRequestBody: body => ({ ...body, ...(uncounted && { stream_options: undefined }), ...config.extraBody }),
});

/** 錯誤的完整說法。有些伺服器（舊版 vLLM）的格式 SDK 認不得，只給「Bad Request」，真正的原因在 responseBody；寫到一半斷線的，原因包在 cause 裡 */
export function reason(e: unknown): string {
  const says: string[] = []; for (let x = e as { message?: string; responseBody?: string; cause?: unknown } | null, n = 0; x && n < 4; x = x.cause as typeof x, n++) for (const s of [x instanceof Error ? x.message : typeof x === 'string' ? x : '', x.responseBody]) if (s && !says.some(y => y.includes(s) || s.includes(y))) says.push(s);
  return says.join(' ') || String(e);
}
/** 包一層，數這一輪用了多少 token。端點沒報、或中途按了停止，就數不到 */
export const counted = (model: LanguageModel, add: (read: number, wrote: number) => void) => wrapLanguageModel({ model: model as Parameters<typeof wrapLanguageModel>[0]['model'], middleware: { wrapStream: async ({ doStream }) => {
  const r = await doStream(); return { ...r, stream: r.stream.pipeThrough(new TransformStream({ transform(p, c) { if (p.type === 'finish') add(p.usage.inputTokens.total ?? 0, p.usage.outputTokens.total ?? 0); c.enqueue(p); } })) };
} } satisfies LanguageModelMiddleware });

let cache: { at: number; ids: string[] } | undefined;
/** 可選的模型：有設 LLM_MODELS 就照設定，沒設就問端點的 /models */
export async function listModels(): Promise<string[]> {
  if (config.models.length) return config.models;
  if (cache && Date.now() - cache.at < 60_000) return cache.ids;
  try {
    const r = await fetch(config.baseURL + '/models', { headers: config.apiKey ? { authorization: 'Bearer ' + config.apiKey } : {}, signal: AbortSignal.timeout(4000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const ids = ((await r.json()) as { data?: { id: string }[] }).data?.map(m => m.id).filter(id => !/embed|rerank/i.test(id)) ?? [];
    cache = { at: Date.now(), ids };
    return ids;
  } catch { return config.model ? [config.model] : []; }
}
export async function pickModel(asked?: string) {
  const ids = await listModels();
  if (asked && ids.includes(asked)) return asked;
  return config.model || ids[0] || '';
}
// 有些推論伺服器把思考過程混在內文的 <think> 裡，要拆出來，免得漏進對話。
// 更麻煩的是模板已經幫模型開好 <think> 的，輸出只看得到 </think>：看到一次就記住這個模型，之後開頭就當思考處理。
// 想要第一次就乾淨，設 LLM_THINK_PREFILLED=1
const thinksFirst = new Set<string>();
export function getModel(id: string) {
  const extract = () => extractReasoningMiddleware({ tagName: 'think', startWithReasoning: config.thinkPrefilled || thinksFirst.has(id) });
  return wrapLanguageModel({ model: provider(id), middleware: {
    wrapGenerate: o => extract().wrapGenerate!(o),
    wrapStream: async o => {
      // vLLM 這類伺服器會先算「prompt＋輸出上限」放不放得進 context，放不下就整個拒絕。那就不帶上限再問一次，讓它用剩下的空間
      const doStream = async () => {
        try { return await o.doStream(); } catch (e) {
          const why = reason(e), { temperature, maxOutputTokens } = o.params;
          if (!uncounted && /stream_options/i.test(why)) { uncounted = true; return o.doStream(); }
          if (temperature !== undefined && /temperature/i.test(why)) return o.model.doStream({ ...o.params, temperature: undefined }); // 有些雲端的思考模型不給調
          if (!maxOutputTokens || !/max_(completion_)?tokens|context|maximum.*tokens/i.test(why)) throw e;
          return o.model.doStream({ ...o.params, maxOutputTokens: undefined });
        }
      };
      const r = await extract().wrapStream!({ ...o, doStream }); let tail = '';
      return { ...r, stream: r.stream.pipeThrough(new TransformStream({ transform(part, c) {
        if (part.type === 'text-delta' && !thinksFirst.has(id)) { tail = (tail + part.delta).slice(-400); if (tail.includes('</think>')) thinksFirst.add(id); }
        c.enqueue(part);
      } })) };
    },
  } });
}
/** 另外問模型一件小事，不帶行程和規則：提示很短，小模型也聽得懂，回得也快。聽帳、改句子要照規矩做，溫度調到 0，同一句每次答得一樣；考題不調，跟排行程的時候一樣 */
export async function quick(model: LanguageModel, messages: Plain[], signal?: AbortSignal, cool = true): Promise<string> {
  let full = '', error: unknown; const s = streamText({ model, messages, abortSignal: signal, ...(cool && { temperature: 0 }), maxOutputTokens: config.maxOutputTokens, onError: e => { error = e.error; } });
  for await (const d of s.textStream) full += d; if (error) throw error; return unthink(full);
}

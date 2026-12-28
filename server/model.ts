import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { extractReasoningMiddleware, wrapLanguageModel } from 'ai';
import { Agent, fetch as undici } from 'undici';
import { config } from './config.ts';

// Node 內建的 fetch 等五分鐘沒收到第一個位元組就斷線。模型大、機器慢的時候，光讀完 prompt 就可能超過，
// 所以這裡不設時限；要停就按停止，那會真的切斷連線
const patient = new Agent({ headersTimeout: 0, bodyTimeout: 0 });
const slowFetch = ((url: string, init?: RequestInit) => undici(url, { ...(init as object), dispatcher: patient })) as unknown as typeof fetch;

// 只要會講 OpenAI Chat Completions 就能接：Ollama、vLLM、llama.cpp、LiteLLM、公司 gateway、OpenRouter…
const provider = createOpenAICompatible({
  name: 'local', baseURL: config.baseURL, apiKey: config.apiKey, fetch: slowFetch,
  transformRequestBody: body => ({ ...body, ...config.extraBody }),
});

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
      const r = await extract().wrapStream!(o); let tail = '';
      return { ...r, stream: r.stream.pipeThrough(new TransformStream({ transform(part, c) {
        if (part.type === 'text-delta' && !thinksFirst.has(id)) { tail = (tail + part.delta).slice(-400); if (tail.includes('</think>')) thinksFirst.add(id); }
        c.enqueue(part);
      } })) };
    },
  } });
}

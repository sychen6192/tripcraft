import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { extractReasoningMiddleware, wrapLanguageModel } from 'ai';
import { config } from './config.ts';

// 只要會講 OpenAI Chat Completions 就能接：Ollama、vLLM、llama.cpp、LiteLLM、公司 gateway、OpenRouter…
const provider = createOpenAICompatible({
  name: 'local', baseURL: config.baseURL, apiKey: config.apiKey,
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
// 有些推論伺服器把思考過程混在內文的 <think> 裡，先拆出來，免得漏進對話。
// 模板已經幫模型開好 <think> 的，輸出只看得到 </think>，要設 LLM_THINK_PREFILLED=1（doctor 會提醒）
export const getModel = (id: string) => wrapLanguageModel({ model: provider(id), middleware: extractReasoningMiddleware({ tagName: 'think', startWithReasoning: config.thinkPrefilled }) });

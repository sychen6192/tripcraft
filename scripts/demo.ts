// npm run demo：沒有模型也能看整個流程。用假的端點演一次「台南三天兩夜」，其他要求只會回固定的話。
import { mockLLM, tainanScript } from '../test/mock-llm.ts';

const script = tainanScript();
const llm = await mockLLM([], { delay: 25, fallback: body => {
  // 不記狀態，看這一輪已經走了幾步就演第幾步；中途被停止或好幾個人同時開都不會亂
  const at = body.messages.findLastIndex((m: any) => m.role === 'user'), step = body.messages.slice(at + 1).filter((m: any) => m.role === 'assistant').length;
  if (!String(body.messages[at].content).includes('目前還沒有行程')) return { text: '這是示範模式，沒有真的模型。在 .env 設定 LLM_BASE_URL，再用 npm start 就能真的改行程。' };
  return script[step] ?? { text: '好了。' };
} });
Object.assign(process.env, { LLM_BASE_URL: llm.url, LLM_MODEL: '', LLM_MODELS: '', LLM_API_KEY: '', LLM_EXTRA_BODY: '', AGENT_MODE: 'tools' });
console.log('示範模式：不管打什麼都會排台南');
await import('../server/index.ts');

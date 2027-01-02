// npm run demo：沒有模型也能看整個流程。用假的端點演一次「台南三天兩夜」，其他要求只會回固定的話。
import { demoLLM } from '../test/mock-llm.ts';

const llm = await demoLLM({ delay: 25 });
Object.assign(process.env, { LLM_BASE_URL: llm.url, LLM_MODEL: '', LLM_MODELS: '', LLM_API_KEY: '', LLM_EXTRA_BODY: '', AGENT_MODE: 'tools' }); process.env.SHOPS_URL ||= 'off'; process.env.TOUR_URL ||= 'off'; // 演的都是真的店、真的景點，不用抓清單來對
console.log('示範模式：不管打什麼都會排台南');
await import('../server/index.ts');

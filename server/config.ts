import { existsSync } from 'node:fs';
import type { Mode } from '../shared/prompt.ts';

const env = process.env;
// 跑測試時不讀 .env，免得你自己的設定影響結果
if (!env.NODE_TEST_CONTEXT && existsSync('.env')) process.loadEnvFile('.env');
const json = (s: string | undefined, name: string) => { if (!s) return undefined; try { return JSON.parse(s) as Record<string, unknown>; } catch { throw new Error(`${name} 不是合法的 JSON：${s}`); } };
const url = (s: string | undefined) => s?.replace(/\/+$/, '') || undefined;

export const config = {
  port: Number(env.PORT || 8787),
  host: env.HOST || '127.0.0.1',
  baseURL: url(env.LLM_BASE_URL) ?? 'http://localhost:11434/v1',
  apiKey: env.LLM_API_KEY || undefined,
  model: env.LLM_MODEL || '',
  models: (env.LLM_MODELS || '').split(',').map(s => s.trim()).filter(Boolean),
  mode: (env.AGENT_MODE === 'text' ? 'text' : 'tools') as Mode,
  maxSteps: Number(env.AGENT_MAX_STEPS || 40),
  maxOutputTokens: env.LLM_MAX_OUTPUT_TOKENS ? Number(env.LLM_MAX_OUTPUT_TOKENS) : undefined,
  extraBody: json(env.LLM_EXTRA_BODY, 'LLM_EXTRA_BODY'),
  thinkPrefilled: env.LLM_THINK_PREFILLED === '1',
  searxng: url(env.SEARXNG_URL),
  tavily: env.TAVILY_API_KEY || undefined,
  nominatim: url(env.NOMINATIM_URL) ?? 'https://nominatim.openstreetmap.org',
  contact: env.GEOCODER_CONTACT || 'https://github.com/sychen6192/tripcraft',
  basicAuth: env.BASIC_AUTH || undefined, // 帳號:密碼
};
export const canSearch = !!(config.searxng || config.tavily);

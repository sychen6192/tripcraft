import { DefaultChatTransport, generateId, type ChatTransport, type UIMessageChunk } from 'ai/ui';
import { history, slim, textOf, type Msg } from '../shared/chat.ts';
import { aboutMoney, talk, type Scene } from '../shared/money-talk.ts';
import { buildRules, todayLabel } from '../shared/prompt.ts';
import { textTurn } from '../shared/text-turn.ts';
import type { Trip } from '../shared/trip.ts';
import { contract, guide } from './files.ts';

export interface Live { id: string; trip: Trip | null; model: string; web: boolean; /** 帳本的現況；還沒有行程就還不能記 */ money: Scene | null }
export const samplePromise = __ARTIFACT__ ? window.claude?.use('sample').catch(() => null) ?? Promise.resolve(null) : Promise.resolve(null);

const ERR: Record<string, string> = {
  not_granted: '要你允許這個頁面使用 Claude 才能對話。重新整理頁面再送一次，會再問你一次。', sampling_disabled: '你的帳號目前不能在這裡使用 Claude。', not_declared: '這個頁面目前不能使用 Claude。',
  rate_limited: '問得太頻繁了，等一下再送。', session_expired: '登入過期了，重新登入 Claude 再回來。', refused: '這個要求 Claude 沒辦法處理，換個說法試試。',
  prompt_too_large: '內容太長了，把貼上的行程分段再試。', empty_completion: 'Claude 這次沒有回答，換個說法再送一次。',
};

/** artifact 版的「後端」：直接問瀏覽者自己的 Claude，轉成跟伺服器一樣的串流，畫面完全不用知道差別 */
class ArtifactTransport implements ChatTransport<Msg> {
  private live: () => Live;
  constructor(live: () => Live) { this.live = live; }
  async sendMessages({ messages, abortSignal }: Parameters<ChatTransport<Msg>['sendMessages']>[0]) {
    const { trip, web, money } = this.live();
    return new ReadableStream<UIMessageChunk>({
      start: async c => {
        const put = (x: object) => { try { c.enqueue(x as UIMessageChunk); } catch { /* 已經停止 */ } };
        put({ type: 'start' });
        try {
          const sample = await samplePromise;
          if (!sample) throw { message: '要在 Claude 裡登入後打開這個頁面才能對話。範例和匯入的行程一樣可以看。' };
          let id = '', sent = ''; const asked = textOf(messages.at(-1)!);
          const book = money && (async (said: string) => { put({ type: 'data-status', data: '正在記帳', transient: true }); const r = await talk(async ms => (await sample(ms, { cache: false, signal: abortSignal })).text, money, said); if (!r || r.other) return false; put({ type: 'data-money', data: r, transient: true }); put({ type: 'data-cost', data: '' }); return true; });
          if (book && aboutMoney(asked) && (await book(asked))) { put({ type: 'finish' }); c.close(); return; }
          const turn = await textTurn({
            rules: buildRules('text', contract, guide), past: history(messages.slice(0, -1)), text: asked, ...(book && { money: book }), trip, web, today: todayLabel(),
            call: (ms, o) => sample(ms, { cache: false, signal: abortSignal, ...(o.web && { webSearch: true }), onText: u => o.onText(u.text) }),
            out: {
              text: full => {
                if (full === sent) return;
                // 前面顯示過的文字被改寫（少見）就另起一段，不回頭改
                if (!id || !full.startsWith(sent)) { if (id) put({ type: 'text-end', id }); put({ type: 'text-start', id: (id = generateId()) }); sent = ''; }
                put({ type: 'text-delta', id, delta: full.slice(sent.length) }); sent = full;
              },
              op: data => put({ type: 'data-op', data, transient: true }), status: data => put({ type: 'data-status', data, transient: true }),
              source: (url, title) => put({ type: 'source-url', sourceId: url, url, title }),
            },
          });
          if (id) put({ type: 'text-end', id });
          if (turn.did) put({ type: 'data-did', data: turn.did });
          if (turn.shortfall) put({ type: 'error', errorText: turn.shortfall });
          put({ type: 'finish' });
        } catch (e: any) { put(e?.code === 'cancelled' ? { type: 'abort' } : { type: 'error', errorText: ERR[e?.code] ?? e?.message ?? '連線中斷了，再送一次試試。' }); }
        try { c.close(); } catch { /* 已經關了 */ }
      },
    });
  }
  async reconnectToStream() { return null; }
}

export const makeTransport = (live: () => Live): ChatTransport<Msg> => __ARTIFACT__ ? new ArtifactTransport(live)
  : new DefaultChatTransport<Msg>({ api: './api/chat', prepareSendMessagesRequest: ({ messages }) => { const { id, trip, model, money } = live(); return { body: { messages: slim(messages, 17), id, trip, model, money } }; }, fetch: async (u, o) => {
    const r = await fetch(u, o).catch(e => { if (o?.signal?.aborted) throw e; throw new Error('連不到主機。看一下網路或 Tailscale，連上後按「再試一次」。'); }); if (r.ok) return r; const j = await r.json().catch(() => null); throw new Error(j?.error ?? '伺服器出錯了，等一下再試。');
  } });

import { generateId, type ChatTransport, type UIMessageChunk } from 'ai/ui';
import { history, slim, textOf, type Msg } from '../shared/chat.ts';
import { aboutMoney, talk, type Scene } from '../shared/money-talk.ts';
import { buildRules, todayLabel } from '../shared/prompt.ts';
import { textTurn } from '../shared/text-turn.ts';
import { defer, type Trip } from '../shared/trip.ts';
import { polish } from '../shared/words.ts';
import { cloud, hello } from './cloud.ts';
import { contract, guide } from './files.ts';
import { follow } from './follow.ts';

export interface Live { id: string; trip: Trip | null; model: string; web: boolean; /** 帳本的現況；還沒有行程就還不能記 */ money: Scene | null; /** 這份工作在主機上的代號，和已經套用過幾個修改 */ run: { id: string; n: number } | null }
export const samplePromise = __ARTIFACT__ ? window.claude?.use('sample').catch(() => null) ?? Promise.resolve(null) : Promise.resolve(null);

const ERR: Record<string, string> = {
  not_granted: '你還沒允許這個頁面用 Claude。重新整理再送一次，它會再問你。', sampling_disabled: '你的帳號目前不能在這裡使用 Claude。', not_declared: '這個頁面目前不能使用 Claude。',
  rate_limited: '問得太頻繁了，等一下再送。', session_expired: '登入過期了，重新登入 Claude 再回來。', refused: '這個要求 Claude 沒辦法處理，換個說法試試。',
  prompt_too_large: '內容太長了，把貼上的行程分段再試。', empty_completion: 'Claude 這次沒有回答，換個說法再送一次。',
};

/** artifact 版的「後端」：直接問瀏覽者自己的 Claude，轉成跟伺服器一樣的串流，畫面完全不用知道差別 */
class ArtifactTransport implements ChatTransport<Msg> {
  private live: () => Live; private sent: (m: Msg[]) => void;
  constructor(live: () => Live, sent: (m: Msg[]) => void) { this.live = live; this.sent = sent; }
  async sendMessages({ messages, abortSignal }: Parameters<ChatTransport<Msg>['sendMessages']>[0]) {
    const { trip, web, money } = this.live(); this.sent(messages);
    return new ReadableStream<UIMessageChunk>({
      start: async c => {
        const put = (x: object) => { try { c.enqueue(x as UIMessageChunk); } catch { /* 已經停止 */ } };
        put({ type: 'start' });
        try {
          const sample = await samplePromise;
          if (!sample) throw { message: '先登入 Claude 再打開這個頁面，才能對話。範例和匯入的行程照樣看得到。' };
          let id = '', sent = ''; const asked = textOf(messages.at(-1)!), op = defer(trip, data => put({ type: 'data-op', data, transient: true }));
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
              op, status: data => put({ type: 'data-status', data, transient: true }),
              source: (url, title) => put({ type: 'source-url', sourceId: url, url, title }),
            },
          });
          if (id) put({ type: 'text-end', id });
          await polish(turn, async prompt => (await sample([{ role: 'user', content: prompt }], { cache: false, signal: abortSignal })).text, { op, status: data => put({ type: 'data-status', data, transient: true }) }, () => !!abortSignal?.aborted);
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

/** 自架版：請主機寫，自己只負責收。連線斷了主機還在寫，follow 會接回去。sent：送出去的那一刻，把問了什麼記下來 */
class HostTransport implements ChatTransport<Msg> {
  private live: () => Live; private sent: (m: Msg[]) => void; private left: () => Live['run'];
  constructor(live: () => Live, sent: (m: Msg[]) => void, left: () => Live['run']) { this.live = live; this.sent = sent; this.left = left; }
  async sendMessages({ messages, abortSignal: signal }: Parameters<ChatTransport<Msg>['sendMessages']>[0]) {
    const { id, trip, model, money, run } = this.live(); this.sent(messages);
    const body = JSON.stringify({ messages: slim(messages, 17), id, trip, model, money, run: run!.id });
    return follow(run!.id, { signal, send: signal => fetch('./api/chat', { method: 'POST', headers: { 'content-type': 'application/json', ...(cloud.me && { 'x-me': cloud.me.id }) }, body, signal }).then(r => { if (r.status === 401 && cloud.conf) void hello(cloud.conf); return r; }) });
  }
  async reconnectToStream({ abortSignal: signal }: Parameters<ChatTransport<Msg>['reconnectToStream']>[0]) { const run = this.left(); return run && follow(run.id, { signal, skip: run.n }); }
}
export const makeTransport = (live: () => Live, /** 送出去的那一刻 */ sent: (m: Msg[]) => void, /** 還沒收完的那一輪 */ left: () => Live['run']): ChatTransport<Msg> => (__ARTIFACT__ ? new ArtifactTransport(live, sent) : new HostTransport(live, sent, left));

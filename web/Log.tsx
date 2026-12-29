import { getToolName, isToolUIPart } from 'ai/ui';
import { useEffect, useRef, useState } from 'react';
import { costOf, didOf, textOf, type Msg } from '../shared/chat.ts';
import { Markdown } from './ui.tsx';

const SECTION: Record<string, string> = { preTrip: '行前須知', transport: '交通票券', hotelAreas: '住宿', budget: '預算', reminders: '待辦', tips: '提醒' };
/** 從最後一個 part 看 agent 現在在做什麼 */
function doing(m: Msg | undefined, status: string): string {
  const p = m?.role === 'assistant' ? m.parts.at(-1) : undefined;
  if (p && isToolUIPart(p)) {
    const i = (p.input ?? {}) as any, name = getToolName(p);
    if (p.state === 'output-available' || p.state === 'output-error') return status || '想下一步';
    if (name === 'set_day' || name === 'insert_day') return i.n ? `正在寫第 ${i.n} 天` : '正在寫行程';
    if (name === 'set_section') return `正在整理${SECTION[i.section] ?? '行程'}`;
    if (name === 'search_places') return `正在查 ${i.queries?.length || ''} 個地點的位置`;
    if (name === 'get_weather') return '正在查天氣';
    if (name === 'web_search') return `上網查：${i.query ?? ''}`;
    if (name === 'ledger') return '正在記帳';
    return '正在更新行程';
  }
  return status || '正在想';
}
function Waiting({ label }: { label: string }) {
  const [s, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set(x => x + 1), 1000); return () => clearInterval(t); }, []);
  return <div className="wait"><i /><span>{label}{s > 4 ? `（${s} 秒）` : ''}</span></div>;
}

export function Log(p: { messages: Msg[]; busy: boolean; status: string; error?: string; intro?: string; wide: boolean; undoable: Set<string>; onUndo(id: string): void; onSeeTrip(): void; onRetry(): void; /** 記帳那幾則，哪些還能復原 */ unbook: Set<string>; onUnbook(id: string): void; onSeeMoney(): void }) {
  const box = useRef<HTMLOListElement>(null), stick = useRef(true);
  const n = p.messages.length;
  useEffect(() => { stick.current = true; }, [n]);
  useEffect(() => { const b = box.current!; if (stick.current) b.scrollTop = b.scrollHeight; });
  const last = p.messages.at(-1);
  return <ol className="log scroll-y" ref={box} aria-live="polite" onScroll={e => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 90; }}>
    {p.intro && !n && <li className="bot"><div className="txt"><p>{p.intro}</p></div></li>}
    {p.messages.map(m => {
      const text = textOf(m), did = didOf(m), cost = costOf(m), src = m.parts.filter(x => x.type === 'source-url').filter(s => /^https?:\/\//i.test(s.url));
      if (m.role === 'user') return <li key={m.id} className="user"><div className="txt">{text}</div></li>;
      return <li key={m.id} className="bot">
        {text && <div className="txt"><Markdown text={text} /></div>}
        {did && <div className="did"><span>行程已更新：{did}</span>{!p.wide && <button type="button" onClick={p.onSeeTrip}>看行程</button>}{p.undoable.has(m.id) && !p.busy && <button type="button" onClick={() => p.onUndo(m.id)}>復原</button>}</div>}
        {cost && <div className="did cost"><span>{cost.split('\n').map((s, i) => <span key={i}>{s}</span>)}</span><button type="button" onClick={p.onSeeMoney}>看帳</button>{p.unbook.has(m.id) && !p.busy && <button type="button" onClick={() => p.onUnbook(m.id)}>復原</button>}</div>}
        {src.length > 0 && <details className="src"><summary>查了 {src.length} 個網頁</summary><ul>{src.map(s => <li key={s.sourceId}><a href={s.url} target="_blank" rel="noopener">{s.title || s.url}</a></li>)}</ul></details>}
      </li>;
    })}
    {p.busy && <li className="bot"><Waiting label={doing(last, p.status)} /></li>}
    {p.error && <li className="bot"><p className="bad">{p.error}</p><div className="did"><span>剛才那句還沒處理完</span><button type="button" onClick={p.onRetry}>再試一次</button></div></li>}
  </ol>;
}

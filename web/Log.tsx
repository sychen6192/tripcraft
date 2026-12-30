import { getToolName, isToolUIPart } from 'ai/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { aloud, costOf, didOf, doubtOf, textOf, type Msg } from '../shared/chat.ts';
import type { Trip } from '../shared/trip.ts';
import { Icon, Markdown, Spin } from './ui.tsx';

const SECTION: Record<string, string> = { preTrip: '行前須知', transport: '交通票券', hotelAreas: '住宿', budget: '預算', reminders: '待辦', tips: '提醒' };
/** 從最後一個 part 看 agent 現在在做什麼 */
function doing(m: Msg | undefined, status: string): string {
  const p = m?.role === 'assistant' ? m.parts.at(-1) : undefined;
  if (p && isToolUIPart(p)) {
    const i = (p.input ?? {}) as any, name = getToolName(p);
    if (p.state === 'output-available' || p.state === 'output-error') return status || '正在想下一步';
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
/** 這一輪改了什麼：第一次是「排好了，3 天、9 站」，之後是「改了第 2 天、預算」 */
const tell = (did: string) => did && (/^完整行程/.test(did) ? did.replace(/^完整行程（(.+)）$/, '排好了，$1') : `改了${did}`);
function Waiting({ label }: { label: string }) {
  const [s, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set(x => x + 1), 1000); return () => clearInterval(t); }, []);
  return <div className="wait"><Spin /><span>{label}{s > 4 && <small>{s} 秒</small>}</span></div>;
}
/** 第一次排的時候，手機看不到旁邊的行程頁，在這裡看它一天一天長出來 */
function Growing({ trip, total }: { trip: Trip; total: number }) {
  return <ol className="grow">{Array.from({ length: total }, (_, i) => { const d = trip.days[i]; return <li key={i} className={d ? 'done' : i === trip.days.length ? 'on' : ''}><span className="n">{d ? <Icon n="check" /> : i + 1}</span><span className="t"><b>第 {i + 1} 天</b>{d && <small>{d.slots.map(s => s.name).filter(Boolean).join('、')}</small>}</span></li>; })}</ol>;
}

export function Log(p: { messages: Msg[]; busy: boolean; status: string; /** 連線斷了，正在重接 */ lost: boolean; error?: string; intro?: string; wide: boolean; /** 正在排的那份，和總共要排幾天 */ growing: { trip: Trip; total: number } | null; undoable: Set<string>; onUndo(id: string): void; onSeeTrip(): void; onRetry(): void; /** 排之前先問的那張卡 */ quiz?: ReactNode; /** 行程裡還查不到、也還沒確認過的地方 */ doubt: string[]; onSwap(names: string[]): void; /** 記帳那幾則，哪些還能復原 */ unbook: Set<string>; onUnbook(id: string): void; onSeeMoney(): void }) {
  const box = useRef<HTMLDivElement>(null), stick = useRef(true);
  const n = p.messages.length;
  useEffect(() => { stick.current = true; }, [n]);
  // 有新的字、輸入框長高、鍵盤跳出來，都要看得到最後一句。人自己往上捲了就不要拉回來；在問問題的時候也不拉，不然選了一題就跳到最底下
  const asks = !!p.quiz, still = useRef(asks); still.current = asks;
  const down = () => { const b = box.current; if (b && stick.current && !still.current) b.scrollTop = b.scrollHeight; };
  // 卡片比較高：從題目開頭看，不要一出來就捲到最底下
  useEffect(() => { if (!asks) return; const b = box.current!, top = b.querySelector('.quiz')!.closest('li')!.previousElementSibling ?? b; b.scrollTop += top.getBoundingClientRect().top - b.getBoundingClientRect().top - 14; if (matchMedia('(pointer:coarse)').matches) (document.activeElement as HTMLElement | null)?.blur(); }, [asks, n]);
  useEffect(down); useEffect(() => { const o = new ResizeObserver(down); o.observe(box.current!); return () => o.disconnect(); }, []);
  const last = p.messages.at(-1), label = p.lost ? (navigator.onLine ? '連線斷了，正在接回來' : '沒有網路，連上就接著寫') : doing(last, p.status);
  // 讀螢幕的軟體：等的時候唸進度，寫完才唸回答。邊寫邊唸會一直被打斷
  const gone = (m: Msg) => doubtOf(m).filter(x => p.doubt.includes(x)), warn = (a: string[]) => a.length > 0 && `查不到${a.map(x => `「${x}」`).join('')}。可能是小店沒登記，也可能是 AI 記錯，去之前先確認。`;
  const loud = p.busy ? label : last?.role === 'assistant' ? aloud([textOf(last), tell(didOf(last)), costOf(last), warn(gone(last))]) : '';
  return <div className="scroll-y" ref={box} onScroll={e => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 90; }}><ol className="log">
    {p.intro && !n && <li className="bot"><div className="txt"><p>{p.intro}</p></div></li>}
    {p.messages.map(m => {
      const text = textOf(m), did = didOf(m), cost = costOf(m), src = m.parts.filter(x => x.type === 'source-url').filter(s => /^https?:\/\//i.test(s.url));
      if (m.role === 'user') return <li key={m.id} className="user"><div className="txt">{text}</div></li>;
      return <li key={m.id} className="bot">
        {text && <div className="txt"><Markdown text={text} /></div>}
        {did && <div className="did"><span>{tell(did)}</span>{!p.wide && <button type="button" className={m === last ? 'see' : ''} onClick={p.onSeeTrip}>看行程</button>}{p.undoable.has(m.id) && !p.busy && <button type="button" onClick={() => p.onUndo(m.id)}>復原</button>}</div>}
        {gone(m).length > 0 && <div className="did"><span>{warn(gone(m))}</span>{!p.busy && <button type="button" onClick={() => p.onSwap(gone(m))}>請 AI 換掉</button>}</div>}
        {cost && <div className="did cost"><span>{cost.split('\n').map((s, i) => <span key={i}>{s}</span>)}</span><button type="button" onClick={p.onSeeMoney}>看帳</button>{p.unbook.has(m.id) && !p.busy && <button type="button" onClick={() => p.onUnbook(m.id)}>復原</button>}</div>}
        {src.length > 0 && <details className="src"><summary>查了 {src.length} 個網頁</summary><ul>{src.map(s => <li key={s.sourceId}><a href={s.url} target="_blank" rel="noopener">{s.title || s.url}</a></li>)}</ul></details>}
      </li>;
    })}
    {p.quiz && <li className="bot">{p.quiz}</li>}
    {p.busy && <li className="bot">{p.growing && <Growing {...p.growing} />}<Waiting label={label} /></li>}
    {p.error && <li className="bot"><p className="bad" role="alert">{p.error}</p><button className="btn retry" type="button" onClick={p.onRetry}>再試一次</button></li>}
  </ol><p className="sr" role="status">{loud}</p></div>;
}

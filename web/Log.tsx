import { getToolName, isToolUIPart } from 'ai/ui';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { aloud, costOf, didOf, doubtOf, swapOf, textOf, told, type Msg } from '../shared/chat.ts';
import type { Trip } from '../shared/trip.ts';
import { keeper } from './keep.ts';
import { drawable, Route } from './Route.tsx';
import { calm, Icon, land, main, Markdown, Spin, useRise } from './ui.tsx';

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
function Waiting({ label }: { label: string }) {
  const [s, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set(x => x + 1), 1000); return () => clearInterval(t); }, []);
  return <div className="wait"><Spin /><span>{label}{s > 4 && <small> {s} 秒</small>}</span></div>;
}
/** 第一次排的時候，手機看不到旁邊的行程頁，在這裡看它一天一天長出來。後面還有很多天就併成一列：一天佔一列的話，小手機上正在寫的那一天會被擠出畫面 */
function Growing({ trip, total }: { trip: Trip; total: number }) {
  const now = trip.days.length, rest = total - now - 1, many = rest > 2;
  return <div className="grow">{drawable(trip) && <Route trip={trip} />}<ol>{Array.from({ length: many ? now + 1 : total }, (_, i) => { const d = trip.days[i]; return <li key={i} className={d ? 'done' : i === now ? 'on' : ''}><span className="n">{d ? <Icon n="check" /> : i + 1}</span><span className="t"><b>第 {i + 1} 天</b>{d && <small>{d.slots.map(s => s.name).filter(Boolean).join('、')}</small>}</span></li>; })}
    {many && <li><span className="n"><Icon n="other" /></span><span className="t"><b>第 {now + 2} 到 {total} 天</b></span></li>}</ol></div>;
}
/** 最後改的那一次，手機上直接看得到路線：只改一天就看那一天，整趟排好、改了好幾天就看全部 */
function Picture({ did, trip, onOpen }: { did: string; trip: Trip | null; onOpen(): void }) {
  const n = [...did.matchAll(/(拿掉)?第 (\d+) 天/g)], all = /^(完整行程|排到)/.test(did) || n.length > 1, day = !all && n.length && !n[0][1] ? +n[0][2] : undefined;
  return trip && (all || day) && drawable(trip, day) ? <button type="button" className="pic" tabIndex={-1} aria-hidden="true" onClick={onOpen}><Route trip={trip} day={day} nums={day ? 'day' : undefined} /></button> : null;
}

export function Log(p: { messages: Msg[]; trip: Trip | null; busy: boolean; status: string; /** 連線斷了，正在重接 */ lost: boolean; error?: string; intro?: string; wide: boolean; /** 正在排的那份，和總共要排幾天 */ growing: { trip: Trip; total: number } | null; /** 能復原的那一則。只有最後改過的：復原是整份換回去，按更前面的，後來改的也會一起不見 */ undoable: string; onUndo(id: string): void; onSeeTrip(): void; /** 排到一半的不重來，下面有接著排的那顆 */ onRetry?(): void; /** 排之前先問的那張卡 */ quiz?: ReactNode; /** 行程裡還查不到、也還沒確認過的地方 */ doubt: string[]; onSwap(names: string[]): void; /** 記帳那幾則，哪些還能復原 */ unbook: Set<string>; onUnbook(id: string): void; onSeeMoney(): void }) {
  const box = useRef<HTMLDivElement>(null), stick = useRef(true), tall = useRef(0), /** 上次捲到哪 */ at = useRef(0), /** 按了「回到最後一句」，正在滑下去 */ home = useRef(false), [up, setUp] = useState(false), rise = useRise();
  const n = p.messages.length, said = p.messages.filter(m => m.role === 'user').length;
  useLayoutEffect(() => { stick.current = true; }, [said]); // 自己送了一句才回到最底下。等的時候往上看，AI 開口了不要把他拉走
  // 有新的字、輸入框長高、鍵盤跳出來，都要看得到最後一句。人自己往上捲了就不要拉回來；在問問題的時候也不拉，不然選了一題就跳到最底下
  const asks = !!p.quiz, still = useRef(asks); still.current = asks;
  const far = () => { const b = box.current!; return b.scrollHeight - b.scrollTop - b.clientHeight; }, /** 記下看到哪，遠了就放「回到最後一句」。人沒動、底下長出新的也算 */ mark = () => { at.current = box.current!.scrollTop; setUp(!stick.current && far() > 260); };
  const down = () => {
    const b = box.current; if (!b) return; if (b.scrollTop < at.current - 90 && far() >= 90) stick.current = home.current = false; // 他剛往上捲，瀏覽器還沒說：這一刻畫面重畫、變高變矮，也不能拉回去。不是他捲的，往回走一定是到底了
    tall.current = b.clientHeight; if (!stick.current) hold.current?.(true); else if (!still.current) { if (home.current) b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' }); else b.scrollTop = b.scrollHeight; } mark();
  };
  // 鍵盤剛跳出來、手機剛轉橫的那一格，離底下遠可能是因為變矮了：往回走了才是他自己往上捲
  const roll = () => { const b = box.current!, near = far() < 90, back = b.scrollTop < at.current; if (near || back) home.current = false; if (near || back || b.clientHeight === tall.current) stick.current = near || home.current; mark(); hold.current?.(); };
  /** 滑下去的途中他伸手按住、自己捲：停在那裡 */ const halt = () => { if (home.current) { home.current = false; roll(); } };
  // 卡片比較高：從題目開頭看，不要一出來就捲到最底下
  useEffect(() => { if (!asks) return; const b = box.current!, top = b.querySelector('.quiz')!.closest('li')!.previousElementSibling ?? b; b.scrollTop += top.getBoundingClientRect().top - b.getBoundingClientRect().top - 14; if (matchMedia('(pointer:coarse)').matches) (document.activeElement as HTMLElement | null)?.blur(); }, [asks, n]);
  /** 在讀前面的，轉橫了還在讀的那一則 */
  const hold = useRef<(fresh?: boolean) => void>(null); useLayoutEffect(down); useEffect(() => { const b = box.current!, keep = (hold.current = keeper(b, () => b)), o = new ResizeObserver(() => { keep(true); keep(); down(); }); o.observe(b); return () => o.disconnect(); }, []);
  const last = p.messages.at(-1), label = p.lost ? (navigator.onLine ? '連線斷了，正在接回來' : '沒有網路，連上就接著寫') : doing(last, p.status);
  // 讀螢幕的軟體：等的時候唸進度，寫完才唸回答。邊寫邊唸會一直被打斷
  const gone = (m: Msg) => doubtOf(m).filter(x => p.doubt.includes(x)), warn = (a: string[]) => a.length > 0 && `查不到${a.map(x => `「${x}」`).join('')}。可能是小店沒登記，也可能是 AI 記錯，去之前先確認。`;
  const loud = p.busy ? label : last?.role === 'assistant' ? aloud([textOf(last), told(didOf(last)), swapOf(last), costOf(last), warn(gone(last))]) : '';
  const latest = p.wide ? undefined : p.messages.findLast(m => didOf(m)), end = () => { stick.current = true; home.current = !calm(); down(); land(main); };
  return <><div className="scroll-y" ref={box} onScroll={roll} onWheel={halt} onPointerDown={halt} tabIndex={0} role="region" aria-label="對話紀錄">{/* 排的時候裡面沒有按鈕，要停得到這裡才能用鍵盤捲 */}<ol className="log">
    {p.intro && !n && <li className="bot"><div className="txt"><p>{p.intro}</p></div></li>}
    {p.messages.map(m => {
      const text = textOf(m), did = didOf(m), cost = costOf(m), src = m.parts.filter(x => x.type === 'source-url').filter(s => /^https?:\/\//i.test(s.url));
      if (m.role === 'user') return <li key={m.id} className="user" ref={rise}><div className="txt">{text}</div></li>;
      return <li key={m.id} className="bot">
        {text && <div className="txt"><Markdown text={text} /></div>}
        {did && <div className="did" ref={rise}>{m === latest && <Picture did={did} trip={p.trip} onOpen={p.onSeeTrip} />}<span>{told(did)}</span><span className="acts">{!p.wide && !/^排到第 0 天/.test(did) && <button type="button" className={m === last ? 'see' : ''} onClick={p.onSeeTrip}>看行程</button>}{p.undoable === m.id && !p.busy && <button type="button" onClick={() => p.onUndo(m.id)}>復原</button>}</span></div>}
        {swapOf(m) && <div className="did" ref={rise}><span>{swapOf(m)}</span></div>}
        {gone(m).length > 0 && <div className="did" ref={rise}><span>{warn(gone(m))}</span>{!p.busy && <button type="button" onClick={() => p.onSwap(gone(m))}>請 AI 換掉</button>}</div>}
        {cost && <div className="did cost" ref={rise}><span>{cost.split('\n').map((s, i) => <span key={i}>{s}</span>)}</span><button type="button" onClick={p.onSeeMoney}>看帳</button>{p.unbook.has(m.id) && !p.busy && <button type="button" onClick={() => p.onUnbook(m.id)}>復原</button>}</div>}
        {src.length > 0 && <details className="src" onToggle={roll}><summary>查了 {src.length} 個網頁</summary><ul>{src.map(s => <li key={s.sourceId}><a href={s.url} target="_blank" rel="noopener">{s.title || s.url}</a></li>)}</ul></details>}
      </li>;
    })}
    {p.quiz && <li className="bot" ref={rise}>{p.quiz}</li>}
    {p.busy && <li className="bot">{p.growing && <Growing {...p.growing} />}<Waiting label={label} /></li>}
    {p.error && <li className="bot" ref={rise}><p className="bad" role="alert">{p.error}</p>{p.onRetry && <button className="btn retry" type="button" onClick={p.onRetry}>再試一次</button>}</li>}
  </ol><p className="sr" role="status">{loud}</p></div>
    {up && !asks && <div className="end"><button type="button" aria-label="回到最後一句" title="回到最後一句" onClick={end}><Icon n="more" /></button></div>}</>;
}

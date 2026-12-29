import { useEffect, useRef } from 'react';
import { Icon } from './ui.tsx';

export interface ComposerProps {
  value: string; onChange(v: string): void; onSend(v: string): void; onStop?(): void; busy: boolean; placeholder: string;
  chips?: string[]; pick?: string | null; onUnpick?(): void; focusKey?: number;
  web?: { on: boolean; toggle(): void } | null; models?: { list: string[]; value: string; set(m: string): void } | null;
}
export function Composer(p: ComposerProps) {
  const ta = useRef<HTMLTextAreaElement>(null);
  // 跟著字數長高。分頁藏著的時候量不到，等它露出來（寬度變了）再量一次
  const grow = () => { const t = ta.current; if (!t) return; t.style.height = 'auto'; if (t.scrollHeight) t.style.height = Math.min(t.scrollHeight, 180) + 'px'; };
  useEffect(grow, [p.value]);
  useEffect(() => { let w = 0; const o = new ResizeObserver(([e]) => { if (e.contentRect.width !== w) { w = e.contentRect.width; grow(); } }); o.observe(ta.current!); return () => o.disconnect(); }, []);
  useEffect(() => { if (p.focusKey) { const t = ta.current!; t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, [p.focusKey]);
  const models = p.models && p.models.list.length > 1 ? p.models : null;
  const send = () => { if (p.busy) p.onStop?.(); else if (p.value.trim()) p.onSend(p.value.trim()); };
  return <div className="dock">
    {!!p.chips?.length && <div className="chips">{p.chips.map(c => <button key={c} type="button" onClick={() => p.onSend(c)}>{c}</button>)}</div>}
    <form className={p.web || models ? 'box' : 'box solo'} onSubmit={e => { e.preventDefault(); send(); }}>
      {p.pick && <div className="pick"><span>{p.pick}</span><button type="button" aria-label="取消指定" onClick={p.onUnpick}><Icon n="x" /></button></div>}
      <textarea id="msg" ref={ta} rows={1} aria-label="輸入訊息" placeholder={p.placeholder} value={p.value} onChange={e => p.onChange(e.target.value)}
        // 注音、拼音選字時的 Enter 不能送出；手機的 Enter 是換行
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229 && matchMedia('(pointer:fine)').matches) { e.preventDefault(); if (!p.busy) send(); } }} />
      <div className="r">
        {p.web && <button type="button" className="tog" aria-pressed={p.web.on} onClick={p.web.toggle}><Icon n="globe" />上網查證</button>}
        {models && <select className="pick-model" aria-label="模型" value={models.value} onChange={e => models.set(e.target.value)}>{models.list.map(m => <option key={m}>{m}</option>)}</select>}
        <button className="go" aria-label={p.busy ? '停止' : '送出'} disabled={!p.busy && !p.value.trim()}><span><Icon n={p.busy ? 'stop' : 'send'} /></span></button>
      </div>
    </form>
  </div>;
}

import { useContext, useEffect, useRef, type ReactNode } from 'react';
import { Icon, Said } from './ui.tsx';

/** 面板。手機從底下滑上來；電腦上預設在正中間，corner 的貼在右上角，像從按鈕長出來的。
    go：手機鍵盤會蓋住表單最下面的按鈕，標題旁邊再放一顆。side：標題旁邊其他要一直按得到的東西 */
export function Sheet(p: { title: string; onClose(): void; children: ReactNode; wide?: boolean; corner?: boolean; go?: { form: string; label: string }; side?: ReactNode }) {
  const d = useRef<HTMLDialogElement>(null), said = useContext(Said);
  useEffect(() => { d.current!.showModal(); (d.current!.querySelector<HTMLElement>('[data-first]') ?? d.current!.querySelector('h2'))?.focus(); }, []);
  return <dialog className={`sheet${p.wide ? ' wide' : ''}${p.corner ? ' corner' : ''}`} ref={d} onClose={p.onClose} onClick={e => e.target === d.current && p.onClose()} aria-label={p.title}><div className="in">
    <header><h2 tabIndex={-1}>{p.title}</h2>{p.side}{p.go && <button className="link quick" type="submit" form={p.go.form}>{p.go.label}</button>}<button className="close" type="button" aria-label="關閉" onClick={p.onClose}><Icon n="x" /></button></header>{p.children}
  </div><p className="sr" role="status">{said}</p></dialog>;
}

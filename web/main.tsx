import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { oops } from './oops.ts';
import { store } from './store.ts';
import './styles.css';

/** 萬一哪裡壞了，給一條路回來，不要整頁空白。行程每輪都有存。回首頁，不要回到剛才那一頁：壞的要是那一份，打開又是一樣 */
const back = () => { for (const s of ['sessionStorage', 'localStorage'] as const) try { window[s].removeItem('tpw:at'); } catch { /* 瀏覽器不給用 */ } if (!__ARTIFACT__) history.replaceState(null, '', location.pathname); location.reload(); };
class Guard extends Component<{ children: ReactNode }, { broken: boolean; code: string }> {
  state = { broken: false, code: '' };
  static getDerivedStateFromError() { return { broken: true }; }
  /** 收掉的時候又壞一次的話，給他看第一個代號，那個才是原因 */
  componentDidCatch(e: unknown) { void oops(e, true).then(code => this.setState(s => ({ code: s.code || code }))); }
  render() { return this.state.broken ? <main className="broken"><h1>畫面出錯了</h1><p>行程都有存著，回首頁再打開就好。{this.state.code && `還是不行的話，把代號 ${this.state.code} 給管理的人。`}</p><button className="btn main" type="button" onClick={back}>回首頁</button></main> : this.props.children; }
}
function boot(resume: any) { void store.load().catch(e => console.error('cloud', e?.code ?? e)); createRoot(document.getElementById('root')!).render(<Guard><App resume={resume ?? {}} /></Guard>); }
// 按了沒反應的那種，畫面上看不出來，也跟主機說
if (!__ARTIFACT__) { addEventListener('error', e => void oops(e.error)); addEventListener('unhandledrejection', e => void oops(e.reason)); }
// 裝成 app、離線也打得開。要 https（或 localhost）瀏覽器才給用
if (!__ARTIFACT__ && !import.meta.env.DEV) addEventListener('load', () => void navigator.serviceWorker?.register('./sw.js').catch(() => {}));
// artifact 發新版時頁面會重載，把開著的行程和打到一半的字接回來
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(boot); else boot(hot?.data);

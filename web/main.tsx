import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { store } from './store.ts';
import './styles.css';

// 標題字型用程式掛上去，才不會擋住畫面：公司內網連不到 Google Fonts 時，直接用系統字型
document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@500;700;900&display=swap' }));

/** 萬一哪裡壞了，給一條路回來，不要整頁空白。行程每輪都有存，重新整理就在 */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() { return this.state.broken ? <main className="broken"><h1>畫面出錯了</h1><p>行程都有存著，重新整理就能接著用。</p><button className="btn red" type="button" onClick={() => location.reload()}>重新整理</button></main> : this.props.children; }
}
function boot(resume: any) { void store.load().catch(e => console.error('cloud', e?.code ?? e)); createRoot(document.getElementById('root')!).render(<Guard><App resume={resume ?? {}} /></Guard>); }
// 裝成 app、離線也打得開。要 https（或 localhost）瀏覽器才給用
if (!__ARTIFACT__ && !import.meta.env.DEV) addEventListener('load', () => void navigator.serviceWorker?.register('./sw.js').catch(() => {}));
// artifact 發新版時頁面會重載，把開著的行程和打到一半的字接回來
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(boot); else boot(hot?.data);

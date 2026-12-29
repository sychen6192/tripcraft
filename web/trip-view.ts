// 行程頁：版面、內文、頁面腳本都直接用 skill 的原檔，關在 shadow root 裡，跟外殼互不干擾。
import runPage from '../skill/assets/page.js?page';
import { engine, type Point } from '../shared/engine.ts';
import type { Trip } from '../shared/trip.ts';
import { template } from './files.ts';
import { ls, PAGE_KEY } from './store.ts';

export interface ViewOpts { id: string; busy: boolean; expect: number; example: boolean; onPick(what: string): void; onHand(day: number): void; onIcs: (() => void) | null }
export interface Section { label: string; sel: string }

const EXTRA = `
.cq{container:trip/inline-size;background:var(--bg);min-height:100%}
.nav,.skip,.foot{display:none}
.hero{padding-top:26px;padding-bottom:32px}
.map-box{top:16px}
.day,.sec,.stop,.map-box{scroll-margin-top:14px}
.ed{font-size:15px;font-weight:700;line-height:1.3;color:var(--accent);background:var(--accent-soft);border-radius:999px;min-height:42px;padding:4px 14px}
.day__date{flex-grow:1}.eds{display:flex;gap:6px}.eds .ed{font-size:14px;padding:4px 12px}.day__progress{margin-left:0}
.flash{outline:3px solid transparent;outline-offset:8px;border-radius:var(--radius);animation:flash 2.2s ease-out}
@keyframes flash{0%,45%{outline-color:var(--accent)}100%{outline-color:transparent}}
.soon{border:2px dashed var(--border);border-radius:var(--radius);padding:18px 16px;color:var(--text-dim);margin-top:20px;font-weight:700}
.eg{background:var(--accent-soft);border-radius:var(--radius);padding:10px 14px;font-size:14px;margin-top:20px}
.broken{padding:24px 16px}`;
// 樣板是給整頁用的：html、body 換成這裡的外框，看視窗寬度的改成看行程欄的寬度
const scope = (css: string) => css
  .replace(/:root\s*\{/g, ':host{').replace(/html\[data-theme="(\w+)"\]/g, ':host([data-theme="$1"])').replace(/html\[data-theme\]/g, ':host').replace(/html:not\(\.js\)/g, ':host(:not(.js))')
  .replace(/(^|[\s}])html\s*\{/g, '$1:host{').replace(/(^|[\s}])body\s*\{/g, '$1.body{')
  .replace(/@media\s*\(min-width:/g, '@container trip (min-width:');
const WIDE = 1024; // 樣板切成左右兩欄的寬度

// skill 挑的圖磚載不到（或那一帶要向量圖，這裡沒帶）時的退路
const OSM = { id: 'osm', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' };

const make = (tag: string, cls: string, text = '', click?: () => void) => { const n = document.createElement(tag); n.className = cls; n.textContent = text; if (tag === 'button') (n as HTMLButtonElement).type = 'button'; if (click) n.addEventListener('click', click); return n; };

export class TripView {
  private root: ShadowRoot; private host: HTMLElement; private stop: () => void = () => {}; private onIcs: ViewOpts['onIcs'] = null;
  constructor(host: HTMLElement) {
    this.host = host; this.root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${scope(/<style>([\s\S]*?)<\/style>/.exec(template)![1])}${EXTRA}</style><div class="cq"><div class="body"></div></div>`;
    // 頁內連結要自己捲：瀏覽器找不到 shadow root 裡的錨點
    this.root.addEventListener('click', e => {
      const a = (e.target as Element).closest('a'), to = a?.getAttribute('href') ?? '';
      if (to[0] === '#') { e.preventDefault(); this.root.getElementById(to.slice(1))?.scrollIntoView({ block: 'start' }); }
      else if (a?.classList.contains('btn--hero')) { e.preventDefault(); this.onIcs?.(); }
    });
  }
  private q<T extends Element = HTMLElement>(s: string) { return this.root.querySelector<T>(s); }
  private qa(s: string) { return [...this.root.querySelectorAll<HTMLElement>(s)]; }
  clear() { this.stop(); this.q('.body')!.innerHTML = ''; }
  go(sel: string) { this.q(sel)?.scrollIntoView({ block: 'start' }); }
  /** 頁面上有哪些區塊可以跳，照頁內導覽的順序 */
  sections(): Section[] {
    const all = [{ label: '頁首', sel: '.hero' }, ...this.qa('.nav a').map(a => ({ label: a.textContent!, sel: a.getAttribute('href')! }))], day = all.findIndex(s => s.sel === '#day-1');
    if (this.q('#map-sec') && day > 0) all.splice(day, 0, { label: '地圖', sel: '#map-sec' });
    return all.slice(1);
  }
  /** 捲到剛改過的地方並框一下，讓人一眼看到 AI 動了哪裡 */
  flash(sel: string, i = 0) {
    const el = this.qa(sel)[i]; if (!el) return;
    const box = this.host.parentElement!.getBoundingClientRect(), y = el.getBoundingClientRect().top;
    if (y < box.top || y > box.bottom - 160) el.scrollIntoView({ block: 'start' });
    el.classList.add('flash');
  }

  render(t: Trip, o: ViewOpts) {
    const body = this.q('.body')!, scroller = this.host.parentElement!, top = scroller.getBoundingClientRect().top;
    // 記住正在看哪一天，上方長出新區塊時畫面才不會跳
    const at = this.qa('.day').map((d, i) => [i, d.getBoundingClientRect().top - top]).filter(([, y]) => y < 200).at(-1);
    this.host.dataset.theme = t.theme || engine.pickTheme(t.title); this.onIcs = o.onIcs; this.stop();
    try { body.innerHTML = engine.pageBody(t); } catch (e) { console.error(e); body.replaceChildren(make('p', 'broken', '這份行程有欄位壞掉，畫不出來。跟 AI 說「重新整理行程資料」試試。')); return; }
    const wrap = this.q('.wrap')!, ics = this.q('.btn--hero'); if (ics) ics.hidden = !o.onIcs;
    if (o.example) wrap.prepend(make('p', 'eg', '範例行程，內容是示範用的，不要直接照著走。'));
    if (__ARTIFACT__) this.qa('.photo, .map-note .js-only').forEach(n => n.remove()); // 這裡不能載外部圖片和圖磚
    if (o.busy && o.expect > t.days.length) {
      const box = this.q('.trip__days') ?? wrap.appendChild(make('section', 'sec'));
      for (let i = t.days.length; i < o.expect; i++) box.append(make('div', 'soon', `Day ${i + 1}${i === t.days.length ? '　正在排' : ''}`));
    }
    this.qa('.day').forEach((d, i) => {
      const name = `第 ${i + 1} 天`;
      const two = make('div', 'eds'); two.append(make('button', 'ed', '改這天', () => o.onPick(name)), ...(o.busy ? [] : [make('button', 'ed', '自己排', () => o.onHand(i + 1))])); d.querySelector('.day__date')?.after(two);
      d.querySelectorAll('.stop .links').forEach((b, j) => b.append(make('button', 'ed', '改這站', () => o.onPick(`${name}的「${t.days[i].slots[j]?.name || '這一站'}」`))));
    });
    this.script(t, o);
    if (at) { const d = this.qa('.day')[at[0]]; if (d) scroller.scrollTop += d.getBoundingClientRect().top - top - at[1]; }
  }

  /** 跑 skill 的頁面腳本：勾選、打卡、倒數、現在在哪一站、地圖。它以為自己是整頁，這裡給它一個只看得到行程頁的 document，重畫時整組收掉 */
  private script(t: Trip, o: ViewOpts) {
    const { root, host } = this, scroller = host.parentElement!, cq = this.q('.cq')!, off = new AbortController(), signal = off.signal, key = PAGE_KEY + o.id;
    const undo: (() => void)[] = [() => off.abort()]; this.stop = () => { undo.splice(0).forEach(f => f()); };
    class Watch extends IntersectionObserver { constructor(f: IntersectionObserverCallback, opt?: IntersectionObserverInit) { super(f, { root: scroller, ...opt }); undo.push(() => this.disconnect()); } }
    // 它要從 CDN 載地圖套件時攔下來，換成打包好的 Leaflet。還在寫的時候先不載，免得每寫一天就重來一次
    const load = (n: HTMLScriptElement & HTMLLinkElement) => {
      if (__ARTIFACT__ || o.busy) return;
      if (!/\/leaflet@/.test(n.src || n.href)) return void queueMicrotask(() => n.onerror?.(new Event('error')));
      import('./leaflet.ts').then(m => { m.addStyle(root); n.onload?.(new Event('load')); }, () => n.onerror?.(new Event('error')));
    };
    const doc = {
      documentElement: host, head: { appendChild: load }, createElement: (s: string) => document.createElement(s), get hidden() { return document.hidden; },
      getElementById: (id: string) => (id === 'trip-data' ? { textContent: JSON.stringify(t) } : root.getElementById(id)),
      querySelector: (s: string) => root.querySelector(s), querySelectorAll: (s: string) => root.querySelectorAll(s),
      addEventListener: (k: string, f: () => void) => document.addEventListener(k, f, { signal }),
    };
    const win = { console, IntersectionObserver: Watch, matchMedia: () => ({ get matches() { return cq.clientWidth >= WIDE; } }), addEventListener: (k: string, f: () => void) => window.addEventListener(k, f, { signal }) };
    runPage(doc, win, { getItem: () => ls.get(key), setItem: (_: string, v: string) => ls.set(key, v) }, Watch,
      (f: () => void, ms: number) => { const id = setInterval(f, ms); undo.push(() => clearInterval(id)); }, engine.collectPoints,
      (_: string, p: Point[], opt: object) => { const m = engine.initTravelMap(this.q('#map')!, p, { ...opt, layers: [...engine.pickBaseLayers(p), OSM] }); undo.push(() => { try { m.map.remove(); } catch { /* 載不到圖磚時它自己收掉了 */ } }); return m; });
  }
}

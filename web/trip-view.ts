// 行程頁：版面、內文、頁面腳本都直接用 skill 的原檔，關在 shadow root 裡，跟外殼互不干擾。
import runPage from '../skill/assets/page.js?page';
import { engine, type Point } from '../shared/engine.ts';
import { bigger, withFallback } from '../shared/look.ts';
import { todayISO, type Trip } from '../shared/trip.ts';
import { look, template } from './files.ts';
import { ls, PAGE_KEY, stow } from './store.ts';

export interface ViewOpts { id: string; busy: boolean; expect: number; example: boolean; onPick(what: string): void; onHand(day: number): void; /** 查不到的那個地方，他說真的有 */ onSure(name: string): void; /** 改日期、人數、步調 */ onLook(): void; onIcs: (() => void) | null }
export interface Section { label: string; sel: string; /** 旅途中的今天 */ today?: boolean }

/** 打的勾是一整份一起存的。旁邊的分頁也勾過的話，照這一頁的存就把它的蓋掉了：只把這次動的那幾格改進去。had 是這一頁原本知道的 */
function ticked(now: string | null, had: string | null, to: string): string {
  if (now === had) return to; const [all, a, b] = [now, had, to].map((s): Record<string, Record<string, 1>> => { try { return JSON.parse(s ?? '{}') ?? {}; } catch { return {}; } }), keys = (g: string) => new Set([...Object.keys(a[g] ?? {}), ...Object.keys(b[g] ?? {})]), on = (x: typeof all, g: string, k: string) => Object.hasOwn(x[g] ?? {}, k);
  for (const g of new Set([...Object.keys(a), ...Object.keys(b)])) for (const k of keys(g)) if (on(a, g, k) !== on(b, g, k)) { if (on(b, g, k)) (all[g] ??= {})[k] = 1; else delete all[g]?.[k]; } return JSON.stringify(all);
}

const EXTRA = `
:host([data-theme]){color-scheme:inherit}
.cq{container:trip/inline-size;background:var(--bg);min-height:100%}
.nav,.skip,.foot{display:none}
.hero,.wrap{padding-left:var(--pl);padding-right:var(--pr)}.hero{padding-top:22px}.wrap{padding-bottom:48px}
.map-box{top:16px}
.day,.sec,.stop,.map-box{scroll-margin-top:12px}
.acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}.acts .btn{margin-top:0;background:var(--bg-card)}
.ed{min-height:44px;padding:4px 15px;border-radius:999px;background:var(--bg-card);color:var(--accent);font-size:15px;font-weight:600;line-height:1.3}.links .ed{background:var(--fill)}
@media (hover:hover){.ed:hover{filter:brightness(.94)}}.ed:active,.btn:active{opacity:.55}
.day__date{flex-grow:1}.eds{order:1;display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.eds .day__route{padding:4px 15px;border-radius:999px;background:var(--bg-card)}.day__progress{margin-left:0}
@container trip (min-width:560px){.eds{order:0;margin-top:0}}
.flash{border-radius:var(--radius);animation:flash 1.8s ease-out}
@keyframes flash{0%,40%{background:color-mix(in srgb,var(--accent) 16%,transparent);box-shadow:0 0 0 8px color-mix(in srgb,var(--accent) 16%,transparent)}100%{background:transparent;box-shadow:0 0 0 8px transparent}}
@media (prefers-reduced-motion:reduce){.flash{animation:none;outline:2px solid var(--accent);outline-offset:6px}}
.unsure{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin-top:10px}.unsure .badge{margin:0}.unsure .ed{background:none;padding-inline:0}
.soon{margin-top:20px;padding:16px;border-radius:var(--radius);background:var(--bg-card);color:var(--text-dim);font-weight:600}
.eg{margin-top:18px;color:var(--text-dim);font-size:15px}
.broken{padding:24px 16px}`;
// 樣板是給整頁用的：html、body 換成這裡的外框，看視窗寬度的改成看行程欄的寬度
const scope = (css: string) => css
  .replace(/:root\s*\{/g, ':host{').replace(/html\[data-theme="(\w+)"\]/g, ':host([data-theme="$1"])').replace(/html\[data-theme\]/g, ':host').replace(/html:not\(\.js\)/g, ':host(:not(.js))')
  .replace(/(^|[\s}])html\s*\{/g, '$1:host{').replace(/(^|[\s}])body\s*\{/g, '$1.body{')
  .replace(/@media\s*\(min-width:/g, '@container trip (min-width:');
// 樣板裡每種配色的寫法比較具體，這份要一樣具體才蓋得過去
const LOOK = scope(withFallback(bigger(look)).replace(/html\[data-theme\]/g, ':host([data-theme])'));
const WIDE = 1024; // 樣板切成左右兩欄的寬度

// skill 挑的圖磚載不到（或那一帶要向量圖，這裡沒帶）時的退路
const OSM = { id: 'osm', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }, FREE = OSM.attribution;
/** 主機換了別家的圖磚，見 .env.example 的 TILES_URL */
export function tilesFrom(t: { url: string; credit: string }) { const b = document.createElement('b'); b.textContent = t.credit; OSM.url = t.url; OSM.attribution = t.credit ? `© ${b.innerHTML} ${FREE}` : FREE; }

const make = (tag: string, cls: string, text = '', click?: () => void) => { const n = document.createElement(tag); n.className = cls; n.textContent = text; if (tag === 'button') (n as HTMLButtonElement).type = 'button'; if (click) n.addEventListener('click', click); return n; };

export class TripView {
  private root: ShadowRoot; private host: HTMLElement; private stop: () => void = () => {}; private onIcs: ViewOpts['onIcs'] = null; /** 上次寫完時標著「查不到」的 */ private lost: string[] = [];
  constructor(host: HTMLElement) {
    this.host = host; this.root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${scope(bigger(/<style>([\s\S]*?)<\/style>/.exec(template)![1]))}${LOOK}${bigger(EXTRA)}</style><div class="cq"><div class="body"></div></div>`;
    // 頁內連結要自己捲：瀏覽器找不到 shadow root 裡的錨點
    this.root.addEventListener('click', e => {
      const a = (e.target as Element).closest('a'), to = a?.getAttribute('href') ?? '';
      if (to[0] === '#') { e.preventDefault(); const n = this.root.getElementById(to.slice(1)); if (!n) return; n.scrollIntoView({ block: 'start' }); if (n.tabIndex < 0) n.tabIndex = -1; n.focus({ preventScroll: true }); }
      else if (a?.classList.contains('btn--hero')) { e.preventDefault(); this.onIcs?.(); }
    });
  }
  private q<T extends Element = HTMLElement>(s: string) { return this.root.querySelector<T>(s); }
  private qa(s: string) { return [...this.root.querySelectorAll<HTMLElement>(s)]; }
  clear() { this.stop(); this.q('.body')!.innerHTML = ''; }
  go(sel: string) { this.q(sel)?.scrollIntoView({ block: 'start' }); }
  /** 頁面上有哪些區塊可以跳，照頁內導覽的順序 */
  sections(): Section[] {
    const today = todayISO(), all: Section[] = [{ label: '頁首', sel: '.hero' }, ...this.qa('.nav a').map(a => { const sel = a.getAttribute('href')!, on = this.q(sel)?.dataset.date === today; return { label: a.textContent!, sel, ...(on && { today: true }) }; })], day = all.findIndex(s => s.sel === '#day-1');
    if (this.q('#map-sec') && day > 0) all.splice(day, 0, { label: '地圖', sel: '#map-sec' });
    return all.slice(1);
  }
  /** 現在讀到哪一塊 */
  at(list: Section[]): string {
    const box = this.host.parentElement!, top = box.getBoundingClientRect().top + 72; if (!box.clientHeight) return list[0]?.sel ?? ''; if (box.scrollTop && box.scrollTop + box.clientHeight >= box.scrollHeight - 4) return list.at(-1)?.sel ?? '';
    return list.findLast(s => { const n = this.q(s.sel); return n && n.getBoundingClientRect().top <= top; })?.sel ?? list[0]?.sel ?? '';
  }
  /** 這一塊是不是整個捲到上面去了 */
  passed(sel: string) { const n = this.q(sel), box = this.host.parentElement!; return !!n && !!box.clientHeight && n.getBoundingClientRect().bottom <= box.getBoundingClientRect().top + 4; }
  /** 捲到剛改過的地方並標一下，讓人一眼看到 AI 動了哪裡 */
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
    try { body.innerHTML = engine.pageBody(t).replace(/<main\b/, '<div').replace('</main>', '</div>'); /* 一頁只能有一個 main，外殼已經有了 */ } catch (e) { console.error(e); body.replaceChildren(make('p', 'broken', '這份行程有欄位壞掉，畫不出來。跟 AI 說「重新整理行程資料」試試。')); return; }
    const wrap = this.q('.wrap')!, ics = this.q('.btn--hero'), acts = make('div', 'acts'); if (ics) ics.hidden = !o.onIcs;
    if (ics) acts.append(ics); if (!o.busy) acts.append(make('button', 'btn', '改日期、人數、步調', () => o.onLook())); this.q('.hero__in')?.append(acts);
    if (o.example) wrap.prepend(make('p', 'eg', '範例行程，內容是示範用的，不要直接照著走。'));
    if (__ARTIFACT__) this.qa('.photo, .map-note .js-only').forEach(n => n.remove()); // 這裡不能載外部圖片和圖磚
    if (o.busy && o.expect > t.days.length) {
      const box = this.q('.trip__days') ?? wrap.appendChild(make('section', 'sec'));
      for (let i = t.days.length; i < o.expect; i++) box.append(make('div', 'soon', `Day ${i + 1}${i === t.days.length ? '　正在排' : ''}`));
    }
    this.qa('.day').forEach((d, i) => {
      const name = `第 ${i + 1} 天`;
      const two = make('div', 'eds'); two.append(make('button', 'ed', '請 AI 改', () => o.onPick(name)), ...(o.busy ? [] : [make('button', 'ed', '自己排', () => o.onHand(i + 1))])); const way = d.querySelector('.day__route'); if (way) two.prepend(way); d.querySelector('.day__date')?.after(two);
      d.querySelectorAll('.stop .links').forEach((b, j) => b.append(make('button', 'ed', '請 AI 改', () => o.onPick(`${name}的「${t.days[i].slots[j]?.name || '這一站'}」`))));
    });
    // 正在寫的時候不標新的：名字寫得跟地圖上不一樣很常見，等整份寫完、問過正式名稱才算數。中途按停止就照已經知道的標
    const lost = (t.doubt ?? []).filter(x => !o.busy || this.lost.includes(x)); if (!o.busy) this.lost = lost;
    if (lost.length) this.qa('.day .stop__name, .day .side:not(.side--ride):not(.side--stay) h4, .hotel__name').forEach(h => {
      const it = h.textContent!, inn = h.closest('.hotel'); if (!lost.includes(it)) return; const box = make('div', 'unsure'); box.append(make('p', 'badge badge--warn', inn ? '查不到這間，訂之前先確認' : '查不到這個地方，去之前先確認'), ...(o.busy ? [] : [make('button', 'ed', '真的有', () => o.onSure(it))]));
      if (inn) inn.append(box); else { const card = h.closest('.card')!; card.insertBefore(box, card.querySelector('.facts, .links')); }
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
    let had: string | null = null; /* 這一頁知道的勾 */ runPage(doc, win, { getItem: () => (had = ls.get(key)), setItem: (_: string, v: string) => { if (stow(key, ticked(ls.get(key), had, v))) had = v; } }, Watch,
      (f: () => void, ms: number) => { const id = setInterval(f, ms); undo.push(() => clearInterval(id)); }, engine.collectPoints,
      (_: string, p: Point[], opt: { onFail(): void }) => {
        if (signal.aborted) throw new Error('換頁了'); // 地圖套件還在載，行程就改了：別把舊的畫到新的那一頁上。它自己會接住
        const layers = [...engine.pickBaseLayers(p), OSM], m = engine.initTravelMap(this.q('#map')!, p, { ...opt, layers, onFail: () => { if (!signal.aborted) opt.onFail(); } });
        undo.push(() => { layers.length = 0; /* 十秒載不到它會換下一家，收掉之後就不要再換了 */ try { m.map.remove(); } catch { /* 載不到圖磚時它自己收掉了 */ } }); return m;
      });
  }
}

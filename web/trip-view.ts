// 行程頁：版面直接用 skill 的 template 和 render.js，關在 shadow root 裡，跟外殼互不干擾。
import { engine } from '../shared/engine.ts';
import type { Trip } from '../shared/trip.ts';
import { template } from './files.ts';
import { ls } from './store.ts';

export interface ViewOpts { id: string; busy: boolean; expect: number; example: boolean; onPick(what: string): void; onIcs: (() => void) | null }
type Pin = { lat: number; lng: number; name: string; time: string; i: number; j: number };

const EXTRA = `
.cq{container:trip/inline-size;background:var(--bg);min-height:100%}
.ph,.ics-btn[hidden],.map-fallback__note{display:none}
.map-fallback[hidden],#map[hidden]{display:none}
#map{position:relative;z-index:0;isolation:isolate}
.tw{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 12px}
.tw button{min-height:38px;padding:0 14px;border-radius:19px;border:1.5px solid var(--border);background:var(--bg-card);color:var(--text);font:inherit;font-size:14px;font-weight:700;cursor:pointer}
.tw button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.stops{list-style:none;display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:12px;padding:0}
.stops button{all:unset;cursor:pointer;min-height:36px;display:inline-flex;align-items:center;gap:6px;font-size:14px}
.stops button:focus-visible{outline:2px solid var(--accent)}
.stops b{background:var(--accent);color:var(--accent-ink);border-radius:50%;width:22px;height:22px;display:grid;place-items:center;font-size:12px;flex:none}
.gmap{display:inline-block;margin-top:8px;font-weight:700;font-size:14px;padding:6px 0}
.gmap[hidden]{display:none}
.map-fallback svg g{cursor:pointer}
.ed{font:inherit;font-size:13.5px;font-weight:700;color:var(--accent);background:var(--accent-soft);border:0;border-radius:18px;min-height:36px;padding:0 14px;cursor:pointer;margin-top:10px}
.day__head .ed{margin-top:0}
.done-btn{width:32px;height:32px}
.day,.sec{scroll-margin-top:14px}
.sec__title{border-left:0;padding-left:0;font-size:21px}
.wrap{padding-top:12px}
.flash{outline:3px solid transparent;outline-offset:8px;border-radius:var(--radius);animation:flash 2.2s ease-out}
@keyframes flash{0%,45%{outline-color:var(--accent)}100%{outline-color:transparent}}
.soon{border:2px dashed var(--border);border-radius:var(--radius);padding:18px 16px;color:var(--text-dim);margin-top:20px;font-weight:700}
.eg{background:var(--accent-soft);border-radius:var(--radius);padding:10px 14px;font-size:14px}`;
const scope = (css: string) => css
  .replace(/:root\s*\{/g, ':host{').replace(/html\[data-theme="(\w+)"\]/g, ':host([data-theme="$1"])').replace(/html\[data-theme\]/g, ':host')
  .replace(/(^|[\s}])html\s*\{/g, '$1:host{').replace(/(^|[\s}])body\s*\{/g, '$1.body{')
  .replace(/@media\s*\(min-width:\s*768px\)/g, '@container trip (min-width:700px)');

const make = (tag: string, cls: string, text = '', click?: () => void) => { const n = document.createElement(tag); n.className = cls; n.textContent = text; if (tag === 'button') (n as HTMLButtonElement).type = 'button'; if (click) n.addEventListener('click', click); return n; };

export class TripView {
  private root: ShadowRoot; private host: HTMLElement; private day = -1; private map: { show(p: Pin[]): void; remove(): void } | null = null; private run = 0;
  constructor(host: HTMLElement) {
    this.host = host; this.root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${scope(/<style>([\s\S]*?)<\/style>/.exec(template)![1])}${EXTRA}</style><div class="cq"><div class="body"><div class="wrap"></div></div></div>`;
  }
  private q<T extends Element = HTMLElement>(s: string) { return this.root.querySelector<T>(s); }
  private qa(s: string) { return [...this.root.querySelectorAll<HTMLElement>(s)]; }
  clear() { this.map?.remove(); this.map = null; this.run++; this.q('.wrap')!.innerHTML = ''; }
  go(sel: string, i = 0) { this.qa(sel)[i]?.scrollIntoView({ block: 'start' }); }
  /** 捲到剛改過的地方並框一下，讓人一眼看到 AI 動了哪裡 */
  flash(sel: string, i = 0) {
    const el = this.qa(sel)[i]; if (!el) return;
    const box = this.host.parentElement!.getBoundingClientRect(), y = el.getBoundingClientRect().top;
    if (y < box.top || y > box.bottom - 160) el.scrollIntoView({ block: 'start' });
    el.classList.add('flash');
  }

  render(t: Trip, o: ViewOpts) {
    const wrap = this.q('.wrap')!, scroller = this.host.parentElement!, top = scroller.getBoundingClientRect().top;
    // 記住正在看哪一天，上方長出新區塊時畫面才不會跳
    const at = this.qa('.day').map((d, i) => [i, d.getBoundingClientRect().top - top]).filter(([, y]) => y < 200).at(-1);
    this.host.dataset.theme = t.theme || engine.pickTheme(t.title);
    this.map?.remove(); this.map = null; this.run++;
    try { wrap.innerHTML = engine.renderBody(t); } catch (e) { console.error(e); wrap.textContent = '這份行程有欄位壞掉，畫不出來。跟 AI 說「重新整理行程資料」試試。'; return; }
    if (o.example) wrap.prepend(make('p', 'eg', '範例行程，內容是示範用的，不要直接照著走。'));
    const ics = this.q<HTMLAnchorElement>('.ics-btn');
    if (ics) { ics.hidden = !o.onIcs; ics.removeAttribute('download'); ics.href = '#'; ics.onclick = e => { e.preventDefault(); o.onIcs?.(); }; }
    if (o.busy && o.expect > t.days.length) {
      const box = this.q('#days') ?? wrap.appendChild(make('section', 'sec'));
      for (let i = t.days.length; i < o.expect; i++) box.append(make('div', 'soon', `第 ${i + 1} 天${i === t.days.length ? '　正在排' : ''}`));
    }
    this.qa('.day').forEach((d, i) => {
      const name = `第 ${i + 1} 天`;
      d.querySelector('.day__head')?.insertBefore(make('button', 'ed', '改這天', () => o.onPick(name)), d.querySelector('.day__progress'));
      d.querySelectorAll('.slot-card__body').forEach((b, j) => { const w = make('div', ''); w.append(make('button', 'ed', '改這站', () => o.onPick(`${name}的「${t.days[i].slots[j]?.name || '這一站'}」`))); b.append(w); });
    });
    this.maps(t, o); this.marks(t, o.id);
    if (at) { const d = this.qa('.day')[at[0]]; if (d) scroller.scrollTop += d.getBoundingClientRect().top - top - at[1]; }
  }

  private maps(t: Trip, o: ViewOpts) {
    const svg = this.q('.map-fallback'), live = this.q('#map'); if (!svg || !live) return;
    if (this.day >= t.days.length) this.day = -1;
    const pins: Pin[] = t.days.flatMap((d, i) => d.slots.flatMap((s, j) => (typeof s.lat === 'number' && typeof s.lng === 'number' ? [{ lat: s.lat, lng: s.lng, name: s.name || '', time: s.time || '', i, j }] : [])));
    const tabs = make('div', 'tw'), list = make('ol', 'stops'), link = make('a', 'gmap') as HTMLAnchorElement; link.target = '_blank'; link.rel = 'noopener';
    const jump = (p: Pin) => this.q(`[data-slot="${p.i}-${p.j}"]`)?.scrollIntoView({ block: 'center' });
    const draw = () => {
      const on = this.day < 0 ? pins : pins.filter(p => p.i === this.day), pos = (p: Pin) => p.lat + ',' + p.lng;
      svg.innerHTML = engine.renderRouteSvg(on); svg.querySelectorAll('g').forEach((g, k) => g.addEventListener('click', () => jump(on[k])));
      this.map?.show(on);
      list.replaceChildren(...on.map((p, k) => { const li = make('li', ''), b = make('button', '', '', () => jump(p)), num = document.createElement('b'); num.textContent = String(k + 1); b.append(num, p.name); li.append(b); return li; }));
      link.hidden = this.day < 0 || on.length < 2;
      if (!link.hidden) { const mid = on.slice(1, -1).slice(0, 8).map(pos).join('|'); link.href = `https://www.google.com/maps/dir/?api=1&origin=${pos(on[0])}&destination=${pos(on.at(-1)!)}${mid && '&waypoints=' + encodeURIComponent(mid)}`; link.textContent = `用 Google 地圖看第 ${this.day + 1} 天的路線`; }
      [...tabs.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k - 1 === this.day)));
    };
    [-1, ...t.days.keys()].forEach(i => tabs.append(make('button', '', i < 0 ? '全部' : `第 ${i + 1} 天`, () => { this.day = i; draw(); })));
    this.q('.map-wrap')!.before(tabs); this.q('.map-note')?.replaceWith(list, link);
    const showSvg = (yes: boolean) => { svg.hidden = !yes; live.hidden = yes; };
    showSvg(true); draw();
    // 自架版換成真的地圖；還在寫的時候先用示意圖，免得每寫一天就重載一次圖磚。圖磚載不到（公司網路、離線）會退回來
    if (!__ARTIFACT__ && !o.busy) { const run = this.run; void import('./map.ts').then(m => { if (run !== this.run) return; showSvg(false); this.map = m.createMap(this.root, live, jump, () => { this.map?.remove(); this.map = null; showSvg(true); }); draw(); }).catch(() => showSvg(true)); }
  }

  /** 待辦勾選、打卡、今天高亮：行為跟 skill 的成品頁一致 */
  private marks(t: Trip, id: string) {
    const mem = (k: string) => { const key = `tpw:${k}:${id}`; let m: Record<string, boolean> = {}; try { m = JSON.parse(ls.get(key) || '{}'); } catch { /* 壞了就重來 */ } return [m, () => ls.set(key, JSON.stringify(m))] as const; };
    const [todo, saveTodo] = mem('todo'), [done, saveDone] = mem('done');
    this.qa('.todo__item').forEach(li => { const b = li.querySelector('input')!, k = li.querySelector('.todo__label')!.textContent!; b.checked = !!todo[k]; b.onchange = () => { todo[k] = b.checked; saveTodo(); }; });
    const count = () => this.qa('.day').forEach(d => { const p = d.querySelector<HTMLElement>('[data-progress]'), n = d.querySelectorAll('.slot-card--done').length; if (p) { p.hidden = !n; p.textContent = `打卡 ${n}/${d.querySelectorAll('.slot-card').length}`; } });
    this.qa('.done-btn').forEach(b => { const card = b.closest('.slot-card')!, [i, j] = b.dataset.done!.split('-').map(Number), k = t.days[i].slots[j].name || b.dataset.done!; if (done[k]) card.classList.add('slot-card--done'); b.onclick = () => { done[k] = card.classList.toggle('slot-card--done'); saveDone(); count(); }; });
    count();
    const now = new Date(), min = now.getHours() * 60 + now.getMinutes(), p = (n: number) => String(n).padStart(2, '0'), iso = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
    this.qa('.day').forEach(d => { if (d.dataset.date !== iso) return; d.classList.add('day--today'); d.querySelectorAll<HTMLElement>('.slot-card[data-start]').forEach(c => c.classList.toggle('slot-card--now', min >= +c.dataset.start! && min <= +c.dataset.end!)); });
  }
}

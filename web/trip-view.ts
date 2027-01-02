// 行程頁：版面、內文、頁面腳本都直接用 skill 的原檔，關在 shadow root 裡，跟外殼互不干擾。
import runPage from '../skill/assets/page.js?page';
import { engine, type Layer, type Point, type TravelMap } from '../shared/engine.ts';
import { bigger, withFallback } from '../shared/look.ts';
import { credit, rows } from '../shared/proof.ts';
import { dodge, skyAll, skyLine, type Outlook } from '../shared/sky.ts';
import { clockOf } from '../shared/today.ts';
import { due, todayISO, wants, type Trip } from '../shared/trip.ts';
import { arm, feel } from './feel.tsx';
import { look, template } from './files.ts';
import { keeper, LINE } from './keep.ts';
import { ls, PAGE_KEY, stow } from './store.ts';
import { center, whole } from './ui.tsx';

export interface ViewOpts { id: string; busy: boolean; expect: number; example: boolean; onPick(what: string): void; onHand(day: number): void; /** 查不到的那個地方，他說真的有 */ onSure(name: string): void; /** 改日期和條件 */ onLook(): void; /** 這一處的營業時間還沒確認：打開檢查的面板，先看它 */ onCheck(at: string): void; /** 看得到預報的那幾天；那天的雨，還沒請 AI 避開過的才有得按 */ sky: Outlook[]; canDodge(o: Outlook): boolean; onDodge(o: Outlook): void; /** 沒排完，可以接著排。按了接著排；不排了，就這幾天 */ rest: boolean; onRest(): void; onEnough(): void; onIcs: (() => void) | null; /** 另外打開大張的地圖：先看哪一天（0 是全部）、先打開哪一站 */ onMap(day: number, pin?: Point): void }
export interface Section { label: string; sel: string; /** 旅途中的今天 */ today?: boolean }

/** 打的勾是一整份一起存的。旁邊的分頁也勾過的話，照這一頁的存就把它的蓋掉了：只把這次動的那幾格改進去。had 是這一頁原本知道的 */
function ticked(now: string | null, had: string | null, to: string): string {
  if (now === had) return to; const [all, a, b] = [now, had, to].map((s): Record<string, Record<string, 1>> => { try { return JSON.parse(s ?? '{}') ?? {}; } catch { return {}; } }), keys = (g: string) => new Set([...Object.keys(a[g] ?? {}), ...Object.keys(b[g] ?? {})]), on = (x: typeof all, g: string, k: string) => Object.hasOwn(x[g] ?? {}, k);
  for (const g of new Set([...Object.keys(a), ...Object.keys(b)])) for (const k of keys(g)) if (on(a, g, k) !== on(b, g, k)) { if (on(b, g, k)) (all[g] ??= {})[k] = 1; else delete all[g]?.[k]; } return JSON.stringify(all);
}

/** 這麼寬就分成兩欄，地圖停在右邊。樣板是整頁用的，要 1024 才分；這裡左邊還有對話，一般筆電只剩八百多 */
const WIDE = 820;
const EXTRA = `
:host([data-theme]){color-scheme:inherit}
.cq{container:trip/inline-size;background:var(--bg);min-height:100%}
.nav,.skip,.foot{display:none}
.hero,.wrap{padding-left:var(--pl);padding-right:var(--pr)}.hero{padding-top:22px}.wrap{padding-bottom:88px}
.day,.sec,.stop,.map-box{scroll-margin-top:12px}
@container trip (min-width:${WIDE}px){.wrap{max-width:1240px;padding-bottom:48px;column-gap:28px}.hero__in{max-width:1208px}.trip{grid-template-columns:minmax(0,1.3fr) minmax(320px,1fr);gap:28px}.map-box{top:16px;display:flex;flex-direction:column;height:max(150px,calc(var(--see) - 32px))}.map-days{flex:none}.map-wrap{flex:1;height:auto;min-height:0}}
/* 手機上頁面裡這張只是看個大概，放大縮小在大的那張上面。打開一站的時候讓開，不要蓋住站名 */
:host([data-peek]) .map-box .leaflet-control-zoom,.full{display:none}@media screen{:host([data-peek]) .full{display:grid}}
.full{position:absolute;z-index:1001;top:10px;right:10px;width:44px;height:44px;place-items:center;border-radius:12px;background:var(--lift);color:var(--text);box-shadow:0 1px 6px rgb(0 0 0 / .2)}.full:active{opacity:.55}.full svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.map-wrap:has(.leaflet-popup) .full{visibility:hidden}
/* 讀到沒有一站知道位置的那天，示意圖不要整張都淡掉 */
.map-sketch:not(:has([data-day]:not(.is-off))) .is-off{opacity:1}
/* 站的號碼按下去就在地圖上找到它 */
button.stop__no{padding:0;cursor:pointer;line-height:1}button.stop__no::after{content:"";position:absolute;inset:-8px}button.stop__no:active{opacity:.55}
.route-pin__num{transition:transform .2s cubic-bezier(.32,.72,0,1)}.route-pin__num.hot{transform:scale(1.4)}.route-pin:is(:focus-visible,:has(.hot)){z-index:9999!important}
@media (hover:hover){button.stop__no:hover{transform:scale(1.12)}}
.acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}.acts .btn{margin-top:0;background:var(--bg-card)}
.ed{min-height:44px;padding:4px 15px;border-radius:999px;background:var(--bg-card);color:var(--text);font-size:15px;font-weight:600;line-height:1.3}.links .ed{background:var(--fill)}
@media (hover:hover){.ed:hover{filter:brightness(.94)}}.ed:active,.btn:active{opacity:.55}
.day__date{flex-grow:1}.eds{order:1;display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.eds .day__route{padding:4px 15px;border-radius:999px;background:var(--bg-card);color:var(--text)}.day__progress{margin-left:0}
.trip__days{container:days/inline-size}@container days (min-width:540px){.eds{order:0;margin-top:0}}
.flash{border-radius:var(--radius);animation:flash 1.8s ease-out}
@keyframes flash{0%,40%{background:color-mix(in srgb,var(--accent) 16%,transparent);box-shadow:0 0 0 8px color-mix(in srgb,var(--accent) 16%,transparent)}100%{background:transparent;box-shadow:0 0 0 8px transparent}}
@media (prefers-reduced-motion:reduce){.flash{animation:none;outline:2px solid var(--accent);outline-offset:6px}}
.sky{margin-top:8px}.sky>p{display:flex;gap:8px}.sky>p .ico{margin-top:5px;color:var(--text-dim)}.sky .one{white-space:nowrap}.sky .in{padding-left:28px;color:var(--text-dim);font-size:15px}.sky .ed{margin:8px 0 0 28px}.info .sky{margin:0}.info .was{margin-top:10px;color:var(--text-dim);font-size:14px}
.unsure{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin-top:10px}.unsure .badge{margin:0}.unsure .ed{background:none;padding-inline:0;color:var(--accent)}
/* 營業時間是哪裡查來的。對過的接在後面，兩邊寫的不一樣就另起一行 */
.gap{word-spacing:5px}.src{position:relative;padding:0;color:var(--text-dim);font-size:14px;white-space:nowrap;text-decoration:none}.src::after{content:"";position:absolute;inset:-12px -6px}:is(a,button).src:active{opacity:.55}@media (hover:hover){:is(a,button).src:hover{text-decoration:underline;text-underline-offset:3px}}
.src .ico{width:14px;height:14px;margin:0 3px 0 0;color:var(--ok);stroke-width:2.8;vertical-align:-2px}.src.off{display:block;margin-top:2px;color:var(--warn);text-align:left;white-space:normal}
/* 還沒排到的天。正在寫的那一天先擺出它會長成的樣子；停下來了就講還差幾天 */
.soon{margin-top:20px;padding:16px;border-radius:var(--radius);background:var(--bg-card);color:var(--text-dim);font-weight:600}
.soon.on{margin-top:52px;padding:0;background:none}.soon.on p{font-size:24px;font-weight:700;line-height:1.3}.trip__days>.soon.on:first-child{margin-top:0}
.left{display:flex;flex-wrap:wrap;align-items:center;gap:12px 16px;margin-top:52px;padding:16px;border-radius:var(--radius);background:var(--bg-card)}.left p{flex:1 1 9em;font-size:17px;font-weight:600;text-wrap:balance}.left div{display:flex;flex-wrap:wrap;gap:8px}.left .ed{background:var(--fill)}.left .ed:first-child{color:var(--accent)}
.bone{position:relative;margin:16px 0 0 42px;padding:20px 16px;border-radius:var(--radius);background:var(--bg-card);animation:bone 1.6s ease-in-out infinite}.bone::before{content:"";position:absolute;left:-42px;top:16px;width:28px;height:28px;border-radius:50%;background:var(--rail)}
.bone i{display:block;width:82%;height:14px;margin-top:12px;border-radius:7px;background:var(--fill)}.bone i:first-child{width:26%;margin-top:0}.bone i:nth-child(2){width:44%;height:20px;border-radius:10px}.bone:nth-of-type(2){animation-delay:.2s}.bone:nth-of-type(3){animation-delay:.4s}
@keyframes bone{50%{opacity:.5}}@media (prefers-reduced-motion:reduce){.bone{animation:none}}
.eg{margin-top:18px;color:var(--text-dim);font-size:15px}
.broken{padding:24px 16px}`;
// 樣板是給整頁用的：html、body 換成這裡的外框，看視窗寬度的改成看行程欄的寬度
const scope = (css: string) => css
  .replace(/:root\s*\{/g, ':host{').replace(/html\[data-theme="(\w+)"\]/g, ':host([data-theme="$1"])').replace(/html\[data-theme\]/g, ':host').replace(/html:not\(\.js\)/g, ':host(:not(.js))')
  .replace(/(^|[\s}])html\s*\{/g, '$1:host{').replace(/(^|[\s}])body\s*\{/g, '$1.body{')
  .replace(/@media\s*\(min-width:\s*1024px/g, `@container trip (min-width:${WIDE}px`).replace(/@media\s*\(min-width:/g, '@container trip (min-width:');
// 樣板裡每種配色的寫法比較具體，這份要一樣具體才蓋得過去
const LOOK = scope(withFallback(bigger(look)).replace(/html\[data-theme\]/g, ':host([data-theme])'));
/** 行程頁的樣式，地圖面板也用這一份 */
export const dressed = () => `${scope(bigger(/<style>([\s\S]*?)<\/style>/.exec(template)![1]))}${LOOK}${bigger(EXTRA)}`;

// skill 挑的圖磚載不到（或那一帶要向量圖，這裡沒帶）時的退路
const OSM = { id: 'osm', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }, FREE = OSM.attribution;
/** 主機換了別家的圖磚，見 .env.example 的 TILES_URL */
export function tilesFrom(t: { url: string; credit: string }) { const b = document.createElement('b'); b.textContent = t.credit; OSM.url = t.url; OSM.attribution = t.credit ? `© ${b.innerHTML} ${FREE}` : FREE; }

/** 依序試的圖磚。收掉地圖的時候清空它：十秒載不到會換下一家，收掉之後就不要再換了 */
export const layersOf = (p: Point[]) => [...engine.pickBaseLayers(p), OSM];
const alt = (p: Point) => `${p.n}. ${p.name}`;
/** 用手指的，不是滑鼠 */
const touch = () => matchMedia('(pointer:coarse)').matches;
/** 畫地圖。打開哪一站，那一站的號碼就浮到最上面：旁邊的常常疊在一起，不然小視窗看起來指著別站。
    換一天、框變了（轉橫、視窗拉大、藏著的時候變的）都重新擺好，開著的小視窗要整個看得到；他自己拖過、放大過，就留在他看的那裡 */
export function drawMap(el: HTMLElement, p: Point[], o: { layers: object[]; onReady?(): void; onFail(): void; /** 手指點在地圖上，旁邊沒有哪一站 */ onBlank?(): void }): TravelMap {
  const m = engine.initTravelMap(el, p, o), { map, showDay } = m, days = new Set(p.map(x => x.day)); let top: Layer | undefined, day = 0, ours = false, his = false;
  el.setAttribute('role', 'region'); el.setAttribute('aria-label', touch() ? '地圖' : '地圖，方向鍵移動、加減號縮放'); // 它停得到游標，要說得出自己是什麼
  map.on('popupopen', () => { map.eachLayer(l => { if (l.isPopupOpen?.()) top = l; }); top?.setZIndexOffset?.(9999); el.querySelectorAll('.leaflet-popup-close-button').forEach(x => x.setAttribute('aria-label', '關閉')); });
  // 游標在小視窗裡，關掉就回到那一站，不要掉到整頁最前面
  map.on('popupclose', () => { top?.setZIndexOffset?.(0); if ((el.getRootNode() as ShadowRoot).activeElement?.closest('.leaflet-popup')) top?.getElement?.()?.focus({ preventScroll: true }); });
  map.on('dragstart', () => { his = true; }); map.on('zoomstart', () => { if (!ours) his = true; });
  // 圖釘只有 30 寬，手指常常偏一點：點在旁邊就算最近的那一站。小視窗開著的時候，點地圖是要收掉它
  let had = false; map.on('preclick', () => { had = !!top?.isPopupOpen?.(); });
  map.on('click', ({ originalEvent: { clientX: x, clientY: y } }) => {
    if (!touch()) return; const all: [number, Layer][] = []; map.eachLayer(l => { const r = l.options?.alt ? l.getElement?.()?.getBoundingClientRect() : undefined; if (r) all.push([Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y), l]); });
    const [far, near] = all.sort((a, b) => a[0] - b[0])[0] ?? [Infinity]; if (near && far < 26) { if (!had || near !== top) near.openPopup?.(); } else if (!had) o.onBlank?.();
  });
  const whole = () => { if (top?.isPopupOpen?.()) top.getPopup?.()?.update(); }, fit = () => { ours = true; showDay(day); ours = false; whole(); };
  m.showDay = d => { day = days.has(d) ? d : 0; his = false; fit(); }; // 那天沒有一站知道位置，就看全部，不要只剩一張空的
  const size = new ResizeObserver(() => { const { x, y } = map.getSize(); if (!el.clientWidth || (x === el.clientWidth && y === el.clientHeight)) return; map.invalidateSize({ pan: his }); if (his) whole(); else fit(); });
  size.observe(el); map.on('unload', () => size.disconnect()); return m;
}
/** 打開地圖上那一站的小視窗 */
export const openPin = (m: TravelMap, p: Point) => m.map.eachLayer(l => { if (l.options?.alt === alt(p)) l.openPopup?.(); });
/** 現在開著哪一站 */
export const pinOf = (m: TravelMap, all: Point[]): Point | undefined => { let at: string | undefined; m.map.eachLayer(l => { if (l.isPopupOpen?.()) at = l.options?.alt; }); return all.find(p => alt(p) === at); };

const make = (tag: string, cls: string, text = '', click?: () => void) => { const n = document.createElement(tag); n.className = cls; n.textContent = text; if (tag === 'button') (n as HTMLButtonElement).type = 'button'; if (click) n.addEventListener('click', click); return n; };

export class TripView {
  private root: ShadowRoot; private host: HTMLElement; private stop: () => void = () => {}; private onIcs: ViewOpts['onIcs'] = null; private map: TravelMap | null = null; private trip: Trip | null = null; private hold: (fresh?: boolean) => void; private see = 0; private was = 0; /** 他自己按過地圖上面那排，看的是他要的那一天 */ private chose = false; /** 上次寫完時標著「查不到」的 */ private lost: string[] = [];
  constructor(host: HTMLElement) {
    this.host = host; this.root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${dressed()}</style><div class="cq"><div class="body"></div></div>`; this.hold = keeper(host.parentElement!, () => this.q('.body')!, '.map-box');
    // 頁內連結要自己捲：瀏覽器找不到 shadow root 裡的錨點
    this.root.addEventListener('click', e => {
      const a = (e.target as Element).closest('a'), to = a?.getAttribute('href') ?? '';
      if (to[0] === '#') { e.preventDefault(); this.show(to); }
      else if (a?.classList.contains('btn--hero')) { e.preventDefault(); this.onIcs?.(); }
      const b = (e.target as Element).closest('.done-btn'); if (b) this.pulse(b.closest('.day')!, '.done-btn', x => x.getAttribute('aria-pressed') === 'true');
    });
    this.root.addEventListener('change', e => { const x = e.target as HTMLInputElement; if (x.matches('.tick input')) this.pulse(x.closest('ul')!, 'input', y => (y as HTMLInputElement).checked); });
    // 地圖上面那排：讀到哪天就亮哪天，天數多的，亮著的那一顆要自己捲到看得到的地方
    this.root.addEventListener('focusin', whole); new MutationObserver(all => { if (all.some(m => (m.target as Element).matches('.map-days [aria-pressed=true]'))) center(this.q('.map-days'), true); }).observe(this.root, { subtree: true, attributeFilter: ['aria-pressed'] });
  }
  private q<T extends Element = HTMLElement>(s: string) { return this.root.querySelector<T>(s); }
  private qa(s: string) { return [...this.root.querySelectorAll<HTMLElement>(s)]; }
  /** 勾了一項待辦、一站打了卡。剛好是最後一個，震得不一樣 */
  private pulse(box: Element, sel: string, on: (x: Element) => boolean) { feel([...box.querySelectorAll(sel)].every(on) ? 'done' : 'tick'); }
  clear() { this.stop(); this.q('.body')!.innerHTML = ''; }
  go(sel: string) { this.q(sel)?.scrollIntoView({ block: 'start' }); }
  /** 翻到這一塊，游標也過去。是一站的話標一下，才知道是哪一張 */
  show(sel: string) { const n = this.root.getElementById(sel.slice(1)); if (!n) return; n.scrollIntoView({ block: 'start' }); if (n.tabIndex < 0) n.tabIndex = -1; n.focus({ preventScroll: true }); if (/^#[sr]\d/.test(sel)) this.mark(n); }
  /** 夠寬就分成兩欄，地圖停在右邊 */
  get wide() { return (this.q('.cq')?.clientWidth ?? 0) >= WIDE; }
  /** 頁面上的地圖現在看不看得到。分成兩欄的時候一直停在旁邊 */
  seesMap(): boolean { const n = this.q('.map-wrap'), box = this.host.parentElement!.getBoundingClientRect(); if (!n || this.wide) return true; const r = n.getBoundingClientRect(); return r.bottom > box.top + 60 && r.top < box.bottom - 60; }
  /** 捲動、重畫、大小變了都叫它：記住正在讀哪一塊，寬度變了就捲回那一塊；旁邊那張地圖照看得到的高度 */
  keep() {
    const { clientHeight: see, clientWidth: wide } = this.host.parentElement!; if (!see) return; // 藏著的時候量不到
    if (this.see !== see || this.was !== wide) {
      if (this.was >= WIDE && wide < WIDE && !this.chose) this.only(0); // 並排的時候跟著讀到哪換，轉回來就看全部
      this.host.style.setProperty('--see', see + 'px'); this.see = see; this.was = wide; this.grip();
    }
    this.hold();
  }
  /** 手機上，頁面裡那張跟螢幕一樣寬（橫著拿就在右手拇指底下），往下滑躲不掉它：單指留給捲頁面，點一下打開大的。平板、電腦旁邊有地方好好放一張，就直接在上面拖 */
  private grip() { const peek = touch() && (this.was < WIDE || this.see < 400), d = this.map?.map.dragging; this.host.toggleAttribute('data-peek', peek); if (peek) d?.disable(); else d?.enable(); }
  /** 頁面裡那張現在看第幾天 */
  private get day() { return +(this.q('.map-days [aria-pressed=true]')?.dataset.day ?? 0); }
  /** 頁面上那張地圖只看第幾天，0 是全部 */
  private only(d: number) { this.map?.showDay(d); this.lit(d); }
  private lit(d: number) { this.qa('.map-days button').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.day! === d))); }
  /** 站的號碼跟地圖對得起來：滑鼠移到那一站，地圖上的號碼放大；按號碼就打開它 */
  private pins(points: Point[], o: ViewOpts) {
    const hot = (n: number) => this.qa('.route-pin__num').forEach(x => x.classList.toggle('hot', x.textContent === String(n)));
    for (const p of points) {
      const s = this.q(`#s${p.day}-${p.slot + 1}`), no = s?.querySelector('.stop__no'); if (!s || !no) continue;
      const b = make('button', 'stop__no', no.textContent!, () => { const m = this.map; if (!m || !this.wide || !this.q('.map-wrap.is-live')) return o.onMap(p.day, p); /* 旁邊那張還沒載好，打開了也看不到 */ this.only(p.day); openPin(m, p); }); b.setAttribute('aria-label', `第 ${p.n} 站，在地圖上看「${p.name}」`); no.replaceWith(b);
      s.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hot(p.n); }); s.addEventListener('pointerleave', () => hot(0));
    }
  }
  /** 每一處的營業時間後面寫是哪裡查來的。過了的那幾天不用講；查不到的地方上面已經講了 */
  private proofs(t: Trip, o: ViewOpts) {
    const today = todayISO(clockOf(t)), lost = new Set(t.doubt), svg = (d: string) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
    for (const r of rows(t)) {
      if ((r.date && r.date < today) || lost.has(r.name)) continue; const { ok, say, href } = credit(r), card = r.slot < 0 ? this.qa(`#day-${r.n} .side:not(.side--ride,.side--stay) .card`).find(n => n.querySelector('h4')?.textContent === r.name) : this.q(`#s${r.n}-${r.slot + 1} .card`); if (!card || card.querySelector('.src')) continue;
      const /** 要他看一下的，按了到面板的那一列；寫著閉館的那一頁看得到，就直接去那一頁 */ tap = (r.state === 'none' || r.state === 'hold') && !(r.page && href), n = make(href && !tap ? 'a' : tap ? 'button' : 'span', 'src', say, tap ? () => o.onCheck(r.at) : undefined); if (ok) n.insertAdjacentHTML('afterbegin', svg('<path d="M20 6 9 17l-5-5"/>')); else if (r.state !== 'none' || r.page) n.classList.add('off'); if (href && !tap) Object.assign(n, { href, target: '_blank', rel: 'noopener' });
      const line = r.slot < 0 ? card.querySelector('.side__note') : r.said ? card.querySelector('.facts li span') : null; if (line) { line.append(make('span', 'gap', ' '), n); continue; } // 空格放在外面：這一行放不下、整段換到下一行的時候，前面才不會空一格
      const li = make('li', ''), box = card.querySelector('.facts') ?? make('ul', 'facts'); li.innerHTML = svg('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>') + '<span></span>'; if (r.state === 'none' && !r.theirs) n.textContent = '幾點開還沒確認'; li.lastElementChild!.append(n); box.prepend(li); if (!box.isConnected) card.insertBefore(box, card.querySelector('.links'));
    }
  }
  /** 新的預報：每天標題下面一行，行前須知的天氣換成新的。晚一點才到的話只畫這幾行，不用整頁重來 */
  skies(o: Pick<ViewOpts, 'busy' | 'sky' | 'canDodge' | 'onDodge'>) {
    this.qa('.sky').forEach(n => n.remove()); const at = (x: Outlook) => { const a = make('a', 'src', `${todayISO(new Date(x.at)).replace(/^\d+-0?(\d+)-0?(\d+)$/, '$1/$2')} 更新`) as HTMLAnchorElement; Object.assign(a, { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }); a.setAttribute('aria-label', a.textContent + '，資料來自 Open-Meteo'); return a; };
    for (const x of o.sky) {
      const head = this.q(`#day-${x.n} .day__head`), box = make('div', 'sky'), line = make('p', ''), say = make('span', ''), some = x.under.slice(0, 3).join('、'), rain = !x.far && x.wet.length > 0; if (!head) continue;
      for (const s of skyLine(x).split(/(降雨機率 \d+%)/)) say.append(make('span', s.startsWith('降') ? 'one' : '', s)); say.append(make('span', 'gap', ' '), at(x)); line.innerHTML = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${rain ? '<path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/>' : '<path d="M12 2v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="M20 12h2"/><path d="m19.07 4.93-1.41 1.41"/><path d="M15.95 12.65a4 4 0 0 0-5.93-4.13"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6"/>'}</svg>`; line.append(say); box.append(line);
      if (some) box.append(make('p', 'in', `那時候在${some}${x.under.length > 3 ? `等 ${x.under.length} 站` : ''}`)); if (!o.busy && dodge(x) && o.canDodge(x)) box.append(make('button', 'ed', '請 AI 避開下雨', () => o.onDodge(x))); head.after(box);
    }
    const all = skyAll(o.sky), card = this.qa('#pretrip .info').find(n => n.querySelector('h3')?.textContent === '天氣'); if (all && card) { const p = make('p', 'sky', all); p.append(make('span', 'gap', ' '), at(o.sky[0])); card.querySelector('h3')!.after(p, make('p', 'sky was', '排行程的時候寫的')); } this.hold(true);
  }
  /** 頁面上有哪些區塊可以跳，照頁內導覽的順序 */
  sections(): Section[] {
    const today = todayISO(this.trip ? clockOf(this.trip) : undefined), all: Section[] = [{ label: '頁首', sel: '.hero' }, ...this.qa('.nav a').map(a => { const sel = a.getAttribute('href')!, on = this.q(sel)?.dataset.date === today; return { label: a.textContent!, sel, ...(on && { today: true }) }; })], day = all.findIndex(s => s.sel === '#day-1');
    if (this.q('#map-sec') && day > 0) all.splice(day, 0, { label: '地圖', sel: '#map-sec' });
    return all.slice(1);
  }
  /** 現在讀到哪一塊 */
  at(list: Section[]): string {
    const box = this.host.parentElement!, top = box.getBoundingClientRect().top + LINE; if (!box.clientHeight) return list[0]?.sel ?? ''; if (box.scrollTop && box.scrollTop + box.clientHeight >= box.scrollHeight - 4) return list.at(-1)?.sel ?? '';
    return list.findLast(s => { const n = this.q(s.sel); return n && n.getBoundingClientRect().top <= top; })?.sel ?? list[0]?.sel ?? '';
  }
  /** 這一塊是不是整個捲到上面去了 */
  passed(sel: string) { const n = this.q(sel), box = this.host.parentElement!; return !!n && !!box.clientHeight && n.getBoundingClientRect().bottom <= box.getBoundingClientRect().top + 4; }
  /** 捲到剛改過的地方並標一下，讓人一眼看到 AI 動了哪裡 */
  flash(sel: string, i = 0) {
    const el = this.qa(sel)[i]; if (!el) return;
    const box = this.host.parentElement!.getBoundingClientRect(), y = el.getBoundingClientRect().top;
    if (y < box.top || y > box.bottom - 160) el.scrollIntoView({ block: 'start' });
    this.mark(el);
  }
  /** 連著標兩次也要重新亮一次 */
  private mark(el: HTMLElement) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }

  render(t: Trip, o: ViewOpts) {
    const body = this.q('.body')!, scroller = this.host.parentElement!, top = scroller.getBoundingClientRect().top, on = this.root.activeElement, row = !!on?.closest('.left'), own = on?.closest('[id]:not(#days)')?.id, says = (n: Element) => n.getAttribute('aria-label') ?? n.textContent, days = this.q('.map-days')?.scrollLeft;
    // 記住正在看哪一天，上方長出新區塊時畫面才不會跳
    const at = this.qa('.day').map((d, i) => [i, d.getBoundingClientRect().top - top]).filter(([, y]) => y < 200).at(-1);
    this.host.dataset.theme = t.theme || engine.pickTheme(t.title); this.onIcs = o.onIcs; this.trip = t; this.stop();
    try { body.innerHTML = engine.pageBody(t).replace(/<main\b/, '<div').replace('</main>', '</div>'); /* 一頁只能有一個 main，外殼已經有了 */ } catch (e) { console.error(e); body.replaceChildren(make('p', 'broken', '這份行程有欄位壞掉，畫不出來。跟 AI 說「重新整理行程資料」試試。')); return; }
    const wrap = this.q('.wrap')!, ics = this.q('.btn--hero'), acts = make('div', 'acts'); if (ics) ics.hidden = !o.onIcs;
    if (ics) acts.append(ics); if (!o.busy) acts.append(make('button', 'btn', '改日期和條件', () => o.onLook())); this.q('.hero__in')?.append(acts);
    if (o.example) wrap.prepend(make('p', 'eg', '範例行程，內容是示範用的，不要直接照著走。'));
    if (__ARTIFACT__) this.qa('.photo, .map-note .js-only').forEach(n => n.remove()); // 這裡不能載外部圖片和圖磚
    const have = t.days.length; if (!have) this.q('.disclaimer')?.remove(); // 一天都還沒有，沒有東西要他先確認
    if (o.busy && (o.expect > have || !have)) {
      const box = this.q('.trip__days') ?? wrap.appendChild(make('section', 'sec')), bone = () => { const b = make('div', 'bone'); b.append(make('i', ''), make('i', ''), make('i', '')); return b; }, on = make('div', 'soon on');
      on.append(make('p', '', `Day ${have + 1}　正在排`), bone(), bone(), bone()); box.append(on); for (let i = have + 2; i <= o.expect; i++) box.append(make('div', 'soon', `Day ${i}`));
    }
    if (o.rest && !o.busy) { const box = make('div', 'left'), two = make('div', ''), lack = wants(t); two.append(make('button', 'ed', /還沒寫$/.test(lack) ? '接著寫' : '接著排', () => o.onRest())); if (due(t)) two.append(make('button', 'ed', `就排 ${have} 天`, () => o.onEnough())); box.append(make('p', '', lack), two); this.q('.trip__days')?.append(box); }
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
    if (!__ARTIFACT__ && !o.busy && !o.example) this.proofs(t, o); this.skies(o);
    if (!__ARTIFACT__ && !o.busy) {
      this.pins(engine.collectPoints(t), o); const full = make('button', 'full', '', () => o.onMap(this.day)); full.setAttribute('aria-label', '打開大張地圖'); full.setAttribute('aria-haspopup', 'dialog'); full.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7"/></svg>';
      this.q('.map-wrap')?.prepend(full); this.q('.map-sketch')?.addEventListener('click', () => { if (touch()) o.onMap(this.day); }); // 圖磚還沒載到、載不到的，點示意圖也一樣
    }
    const strip = this.q('.map-days'); if (strip && days) strip.scrollLeft = days; this.chose = false; strip?.addEventListener('click', () => { this.chose = true; }); this.script(t, o); arm(this.qa('.done-btn'), this.qa('.tick input'));
    if (at) { const d = this.qa('.day')[at[0]]; if (d) scroller.scrollTop += d.getBoundingClientRect().top - top - at[1]; }
    // 整頁換過了，游標要回到原來那一顆。那顆按完就不見的（「真的有」「就排 6 天」），放在它那一塊、或正在讀的那一天
    if (on) { const box = row ? this.q('.left') : own ? this.root.getElementById(own) : null, to = (box?.matches('input') ? box : null) ?? [...(box ?? body).querySelectorAll<HTMLElement>('a,button')].find(n => says(n) === says(on)) ?? box ?? this.qa('.day')[at?.[0] ?? 0]; if (to && !to.matches('a,button,input')) to.tabIndex = -1; to?.focus({ preventScroll: true }); }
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
        const layers = layersOf(p), m = drawMap(this.q('#map')!, p, { ...opt, layers, onBlank: () => { if (this.host.hasAttribute('data-peek')) o.onMap(this.day); }, onFail: () => { if (!signal.aborted) { this.map = null; opt.onFail(); } } }), { showDay } = m; let on = 0; this.map = m; this.grip();
        m.showDay = d => { if (d === on && this.q('.leaflet-popup')) return; on = d; showDay(d); if (!p.some(x => x.day === d)) this.lit(0); }; // 捲著讀的時候會一直說「還在這一天」。正開著小視窗就不要再擺一次，會晃
        undo.push(() => { this.map = null; layers.length = 0; try { m.map.remove(); } catch { /* 載不到圖磚時它自己收掉了 */ } }); return m;
      }, Object.assign(function () { return clockOf(t); }, { parse: Date.parse })); // 過了半夜，昨晚的還沒走完就算昨天
  }
}

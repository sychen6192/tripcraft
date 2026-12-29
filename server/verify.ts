// AI 寫的地方是不是真的有。小模型會編店家，座標也常常差好幾公里，所以寫完一天就拿名字去地圖上對：
// 對到了，位置差太多就換成地圖上的（同名的有好幾個、或在別的城市，就不動它）；對不到，看網路上有沒有人提過（有接搜尋才有）；都沒有就記在行程上，請使用者去之前先確認。
// 查不到不等於沒有，小店常常沒登記，所以只提醒，不替他刪。
import { hotelsOf, placesOf, type Day, type Op, type Slot, type Trip, type Turn } from '../shared/trip.ts';
import { trad } from '../shared/words.ts';
import { canSearch, config } from './config.ts';
import { locate, type Pt, type Spot } from './places.ts';
import { webSearch, type Hit } from './search.ts';

// —— 名字 ——
/** 前面的動作、後面的說明，不是名字的一部分 */
const HEAD = /^(?:抵達|到達|前往|參觀|走訪|造訪|漫步|散步|逛逛|逛|遊覽|夜遊|夜訪|步行[至到]|走到|搭車[至到]|回到?(?=飯店|旅館|民宿|家|住))+/;
const TAIL = /(?:散步|漫步|巡禮|走走|逛逛|逛街|閒逛|購物|採買|覓食|小吃|美食|早餐|午餐|晚餐|宵夜|消夜|下午茶|用餐|[看賞等]?(?:夕陽|日落|日出|夜景)|周邊|週邊|附近|一帶|市區|外觀|拍照|打卡|半日遊|一日遊|自由活動|出發|抵達|集合|搭[車船]|轉[車乘])+$/;
/** 整句都在講做什麼，不是一個地方 */
const IDLE = /^(?:(?:飯店|旅館|民宿|住宿|酒店|青旅|住處|家|休息|睡|入住|退房|check.?(?:in|out)|[寄存放拿領取]+行李|整理行李|打包|自由(?:活動|時間|行程)|租車|還車|取車|加油|集合|解散|[回返][家程]|賦歸|市區|機場接送)+|搭.*|.*(?:體驗|DIY|課程?|教學|導覽|工作坊))$/i;
/** 「抵達台南車站」「安平古堡（熱蘭遮城）」拿去查的名字，最多兩個；不是地方的（回飯店休息）沒有 */
export function toFind(name: string): string[] {
  if (/[→⇒➔]|->/.test(name)) return [];
  const bits = name.replace(/[（(【[][^）)】\]]*[）)】\]]/g, ' ').split(/[＋+／/、，,｜|：:&＆]|\s[-–—]\s|(?<![ァ-ヺー])[・·](?![ァ-ヺー])|(?<=\S{2})與(?=\S{2})/); // 片假名中間的「・」是名字的一部分
  return [...new Set(bits.map(b => b.trim().replace(HEAD, '').replace(TAIL, '').trim()))].filter(b => b.length > 1 && !IDLE.test(b.replace(/\s/g, ''))).slice(0, 2);
}
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, wide = (s: string) => s.match(CJK)?.length ?? 0;
const flat = (s: string) => trad(s).normalize('NFKC').toLowerCase().replace(/臺/g, '台').replace(/[^\p{L}\p{N}]+/gu, '');
/** 名字裡只有它才有的部分：城市名、隔著空格的英文名、哪一家分店都拿掉。「台南 林百貨 Hayashi」→「林百貨」 */
function own(s: string, cities: string[] = []): string {
  const cut = (x: string) => { const f = flat(x), y = cities.reduce((a, c) => a.replace(flat(c), ''), f).replace(/(?:總店|本店|創始店|旗艦店|分店|門市)$/, ''); return y.length > 1 ? y : f; };
  const a = cut(s.split(/\s+/).filter(w => wide(w)).join('')); return wide(a) > 1 ? a : cut(s);
}
/** 兩串字照順序有幾個一樣 */
function same(a: string, b: string): number {
  let row = Array<number>(b.length + 1).fill(0);
  for (const x of a) { const next = [0]; for (let i = 0; i < b.length; i++) next.push(x === b[i] ? row[i] + 1 : Math.max(row[i + 1], next[i])); row = next; }
  return row[b.length];
}
/** 地圖上這個是不是他寫的那個：2 就是，1 應該是，0 不是。只有 2 才拿來改位置，「花園夜市停車場」證明得了有花園夜市，但不是花園夜市 */
export function match(name: string, spot: Pick<Spot, 'name' | 'also'>, cities: string[] = []): 0 | 1 | 2 {
  const a = own(name, cities), least = wide(a) ? 0.5 : 0.6;
  return Math.max(0, ...[spot.name, ...spot.also].map(x => own(x, cities)).filter(Boolean).map(b => { const n = same(a, b), mine = n / a.length, its = n / b.length; return a === b || (a.length > 2 && mine >= 0.8 && its >= 0.65) ? 2 : mine >= least && its >= 0.3 ? 1 : 0; })) as 0 | 1 | 2;
}
/** 這段字有沒有提到它：開頭兩個字對得上，後面照順序有七成一樣就算 */
function mentions(text: string, name: string): boolean {
  const k = own(name); for (let i = text.indexOf(k.slice(0, 2)); i >= 0; i = text.indexOf(k.slice(0, 2), i + 1)) if (same(k, text.slice(i, i + k.length + 3)) >= k.length * 0.7) return true;
  return false;
}

// —— 位置 ——
const has = (s: Slot): s is Slot & Pt => typeof s.lat === 'number' && typeof s.lng === 'number', off = (a: Pt, b: Pt) => Math.abs(a.lat - b.lat) + Math.abs(a.lng - b.lng), middle = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1], mid = (a: Pt[]): Pt | undefined => (a.length ? { lat: middle(a.map(s => s.lat)), lng: middle(a.map(s => s.lng)) } : undefined);
/** 同一帶。跟 places.ts 找附近的範圍一樣大 */
const close = (a: Pt, b: Pt) => Math.abs(a.lat - b.lat) < 0.35 && Math.abs(a.lng - b.lng) < 0.35;
/** 寫的位置在那個地方的範圍裡（外面多留三百公尺）就算對。公園、老街、湖這種大地方才不會被搬到正中央 */
const inside = (p: Pt, { box, lat, lng }: Spot) => { const [s, n, w, e] = box ?? [lat, lat, lng, lng]; return p.lat > s - 0.003 && p.lat < n + 0.003 && p.lng > w - 0.003 && p.lng < e + 0.003; };

/** 「日本東京」「台南市」查的時候只要「東京」「台南」；「大阪、京都」兩個都要 */
const citiesOf = (t: Trip | null) => [...new Set(String(t?.destination ?? '').split(/[、，,／/＋+&]|(?<![A-Za-z])\s+|\s+(?![A-Za-z])|[與及]|和(?!歌山)/).map(x => x.replace(/^(?:日本|韓國|南韓|泰國|越南|台灣|臺灣)(?=.{2})/, '').replace(/(?<=.{2})[市縣]$/, '').slice(0, 24)).filter(x => x.length > 1 && !/\d/.test(x)))].slice(0, 3);

/** 一輪用一個，查過什麼都記著。原本就在行程裡的、使用者自己講的，不懷疑 */
export function checker(turn: Turn) {
  const old = placesOf(turn.start), spots: Spot[] = [], real = new Map<string, boolean>(); let read = '', maps = 40, webs = 6, down = false;
  const note = (list: Spot[]) => void spots.push(...list), learn = (hits: Hit[]) => { read = (read + '\n' + hits.map(h => flat(h.title + ' ' + h.snippet)).join('\n')).slice(-60_000); };

  /** 地圖上有沒有。p 是他寫的位置，rest 是同一天其他站在哪。at 是該改到哪，沒有就是不用改；far 是附近沒有、別的地方有一個。null 是找過了沒有；undefined 是沒得找（不是地名、服務沒回應），不能算查不到 */
  async function onMap(name: string, p?: Pt, rest?: Pt, signal?: AbortSignal): Promise<{ at?: Spot; far?: Spot } | null | undefined> {
    const all = toFind(name), cities = citiesOf(turn.trip), by = p ?? rest, shop = /[（(\s]([^（(）)\s]{2,8}[店館])[）)]?$/.exec(name)?.[1];
    const like = (list: Spot[]) => all.flatMap(x => list.map(s => ({ s, how: match(x, s, cities) }))).filter(x => x.how).sort((a, b) => b.how - a.how || (by ? off(by, a.s) - off(by, b.s) : 0)), around = () => like(spots.filter(s => !by || close(s, by))), there = (h: { s: Spot }[]) => !!p && h.some(x => inside(p, x.s));
    /** 就在寫的位置上、同名的有好幾個、寫了哪家分店卻對不上的，都不動它 */
    const pick = (h: ReturnType<typeof like>): { at?: Spot } => { if (!p) return { at: h[0].s }; const same = h.filter(x => x.how === 2 && (!shop || [x.s.name, x.s.address, ...x.s.also].some(y => flat(y).includes(flat(shop).slice(0, 2))))); return !same.length || there(h) || same.some(x => off(x.s, same[0].s) > 0.01) ? {} : { at: same[0].s }; };
    let hits = around(); if (hits.length && (!p || there(hits))) return pick(hits); if (!all.length || down || !config.nominatim || !(by || cities.length)) return hits.length ? {} : undefined;
    try {
      // 先找他寫的位置附近；附近沒有，再用城市名找一次
      if (by) for (const x of all) { if (maps-- <= 0) return undefined; note(await locate(x, signal, by)); hits = around(); if (hits.length) return pick(hits); }
      for (const c of cities) for (const x of all) { if (maps-- <= 0) return undefined; const got = await locate(x.includes(c) ? x : `${x} ${c}`, signal); note(got); hits = like(got); if (!hits.length) continue; const { at } = pick(hits); return at && by && !close(at, by) ? { far: at } : { at }; }
      return null;
    } catch (e) { if (!signal?.aborted) { down = true; console.warn('[verify] 地點查詢沒有回應，這輪不對了：' + (e as Error).message); } return undefined; }
  }
  /** 網路上有沒有人提過。null 是沒得找 */
  async function onWeb(name: string, signal?: AbortSignal): Promise<boolean | null> {
    const all = toFind(name), said = () => all.some(x => mentions(read, x)); if (!all.length) return null; if (said()) return true; if (!canSearch || webs-- <= 0) return null;
    try { learn(await webSearch([all[0], ...citiesOf(turn.trip)].join(' '), signal)); return said(); } catch { return null; }
  }
  /** 記下來；查不到的放進 gone。原本就在行程裡的、使用者自己講的，不懷疑 */
  const judge = (name: string, ok: boolean, gone: string[]) => { if (!ok && (old.has(name) || toFind(name).some(x => flat(turn.heard).includes(flat(x))))) return; real.set(name, ok); if (!ok) gone.push(name); };
  /** 小吃店、民宿在地圖上常常沒登記，光憑地圖會冤枉它，上得了網才對 */
  const small = async (list: (string | undefined)[], gone: string[], at?: Pt, signal?: AbortSignal) => { if (canSearch) for (const name of list) { if (!name || signal?.aborted || old.has(name) || real.has(name)) continue; const ok = !!(await onMap(name, undefined, at, signal)) || (await onWeb(name, signal)); if (ok !== null) judge(name, ok, gone); } };
  const lost = () => { const now = placesOf(turn.trip); return [...real].filter(([n, ok]) => !ok && now.has(n)).map(([n]) => n); };

  return {
    /** 模型自己查到的也算，不用再查一次 */
    note, learn, /** 這輪新寫、又查不到的 */ lost,
    /** 對一天。位置有改就回改好的那天；lost 是這一天查不到的 */
    async day(day: Day, signal?: AbortSignal): Promise<{ day: Day | null; lost: string[] }> {
      const slots = [...day.slots], gone: string[] = [], sure: Pt[] = [], far: [number, Spot][] = []; let moved = false; const move = (i: number, { lat, lng }: Spot) => { slots[i] = { ...slots[i], lat, lng }; moved = true; };
      for (const [i, s] of day.slots.entries()) {
        if (!s.name || signal?.aborted || (old.has(s.name) && has(s))) continue; const p = has(s) ? s : undefined;
        const hit = await onMap(s.name, p, mid(slots.filter((x, k) => k !== i).filter(has)), signal); if (hit === undefined) continue; if (!hit) { judge(s.name, (await onWeb(s.name, signal)) === true, gone); continue; }
        judge(s.name, true, gone); if (hit.far) { far.push([i, hit.far]); continue; } if (hit.at) move(i, hit.at); const now = slots[i]; if (has(now)) sure.push(now);
      }
      // 附近沒有、別的城市有一家同名的：多半是那家沒登記，不是寫錯。跟對過的那幾站在一起的，才是真的位置；都沒對到就看是不是只去一個地方
      const ref = sure.length >= far.length ? mid(sure) : undefined, one = citiesOf(turn.trip).length === 1; for (const [i, s] of far) { const p = day.slots[i]; if (ref ? (has(p) ? off(s, ref) < off(p, ref) : close(s, ref)) : one) move(i, s); }
      await small(((day.dining ?? []) as { place?: string }[]).map(m => m.place), gone, mid(slots.filter(has)), signal);
      return { day: moved ? { ...day, slots } : null, lost: gone };
    },
    /** 對推薦的住宿，回查不到的 */
    async hotels(signal?: AbortSignal): Promise<string[]> { const gone: string[] = []; await small(hotelsOf(turn.trip), gone, undefined, signal); return gone; },
    /** 行程上記的跟現在知道的不一樣，就回一個 Op 把它改對 */
    mark(): Op | null {
      const was = turn.trip?.doubt ?? [], value = [...new Set([...was.filter(n => !real.get(n)), ...lost()])]; return value.length === was.length && value.every((n, i) => n === was[i]) ? null : { set: 'doubt', value };
    },
  };
}
export type Checker = ReturnType<typeof checker>;

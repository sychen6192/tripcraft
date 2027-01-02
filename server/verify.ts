// AI 寫的地方是不是真的有。小模型會編店家，座標也常常差好幾公里，所以寫完一天就拿名字去對：店家先看店家清單（shops.ts，小店幾乎都有），景點先看地圖，沒有再看觀光署的資料（tour.ts）、換另一邊。
// 對到了，位置差太多就換成查到的（同名的有好幾個、說不準是不是它、或在別的城市，就不動它）；對不到，看網路上有沒有人提過（有接搜尋才有）；都沒有就記在行程上，請使用者去之前先確認。
// 查不到不等於沒有，所以只提醒，不替他刪。名字寫得跟地圖上不一樣也很常見（多寫地區、譯名不同），所以整份寫完還要問一次正式名稱、再查一次（again），還是沒有才提醒。
import { either, PARTLY } from '../shared/brief.ts';
import { filled, mergeProof, news, old as aged, rows, TOUR_PAGE, type Proof, type Proofs } from '../shared/proof.ts';
import { spotsIn } from '../shared/spots.ts';
import { green as vegan } from '../shared/food.ts';
import { hear } from '../shared/ask.ts';
import { hotelsOf, placesOf, SECTIONS, todayISO, type Day, type Op, type Slot, type Trip, type Turn } from '../shared/trip.ts';
import { town } from './cities.ts';
import { closedOn } from './closed.ts';
import { canSearch, config } from './config.ts';
import type { Kind } from './kinds.ts';
import { akin, core, dishes, drop, flat, kindOf, label, listed, match, mentions, own, SHOP, shopish, spell, toFind, trust } from './names.ts';
import { COUNT, count, same } from '../shared/words.ts';
import { BORROWED, inside, locate, meters, type Pt, type Spot } from './places.ts';
import { backed, proofIn } from './proof.ts';
import { webSearch, type Hit } from './search.ts';
import { around as nearby, findShop, ready, shopsOn, type Shop } from './shops.ts';
import type { Sight } from './sights.ts';
import { held, holdFor, joined, sightAt, sights, spotOf, tourOn, withTour, type Found } from './tour.ts';

// —— 位置 ——
const has = (s: Slot): s is Slot & Pt => typeof s.lat === 'number' && typeof s.lng === 'number', off = (a: Pt, b: Pt) => Math.abs(a.lat - b.lat) + Math.abs(a.lng - b.lng), middle = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1], mid = (a: Pt[]): Pt | undefined => (a.length ? { lat: middle(a.map(s => s.lat)), lng: middle(a.map(s => s.lng)) } : undefined);
/** 隔得夠遠的才分開找，一天裡的幾站多半在同一帶 */
const apart = (list: (Pt | undefined)[]) => list.reduce<Pt[]>((a, p) => (p && a.length < 4 && !a.some(x => Math.abs(x.lat - p.lat) < 0.08 && Math.abs(x.lng - p.lng) < 0.08) ? [...a, p] : a), []);
/** 同一帶。跟 places.ts 找附近的範圍一樣大 */
const close = (a: Pt, b: Pt) => Math.abs(a.lat - b.lat) < 0.35 && Math.abs(a.lng - b.lng) < 0.35;
/** 地圖上的這幾種，多半是借用旁邊那個地方的名字 */
const SIDE = /^(?:restaurant|cafe|fast_food|food_court|bar|pub|bus_station|station|stop|halt|bank|pharmacy|hotel|hostel|guest_house|motel|convenience|supermarket)$/;
/** 車站、銀行、超商的名字多半是借來的：台南沒登記「都會公園」，地圖會給高雄的捷運站 */
const LENT = /^(?:bus_station|station|stop|halt|bank|pharmacy|convenience|supermarket)$/;
/** 名字對得上，可是說不準是不是它：同名的別處也有，或只是借它的名字 */
const loose = (name: string, s: Spot, cities: string[], shop = false) => !trust(name, s, cities) || (!shop && !/站$/.test(name) && !shopish(name) && (LENT.test(s.type) || BORROWED.test(s.type)));
/** 隔多遠就不直接搬過去，先看跟同一天的其他幾站搭不搭：常常有同名的（宮廟）八公里；多半只有一個的，要到別的城市那麼遠，因為小模型常把十幾公里外的景點寫在市中心。名字裡就寫了在哪裡的（「台中車站」）不用看 */
const FAR = 8000, sureOf = (name: string, at: Spot, cities: string[]) => Math.max(...toFind(name).map(x => trust(x, at, cities))), distant = (name: string, at: Spot, p: Pt, cities: string[]) => { const sure = sureOf(name, at, cities); return sure < 3 && (sure === 2 ? !close(p, at) : meters(p, at) > FAR); };
/** 在台灣。這裡的中文名就是本名，問來的正式名稱要跟原本的像，不能換成另一家 */
const home = (p?: Pt) => !!p && p.lat > 21.8 && p.lat < 26.5 && p.lng > 118.1 && p.lng < 122.2;
const LAND = '(日本|南?韓國?|泰國|越南|[台臺]灣|中國|新加坡|馬來西亞|印尼|菲律賓|柬埔寨|土耳其|法國|英國|德國|義大利|西班牙|葡萄牙|瑞士|奧地利|捷克|匈牙利|荷蘭|希臘|美國|加拿大|澳洲|紐西蘭)', LED = new RegExp(`^${LAND}(?=.{2})`);
/** 「日本東京」「台南市」「北海道（札幌）」查的時候只要「東京」「台南」「札幌」；「大阪、京都」兩個都要 */
const citiesOf = (t: Trip | null) => namesOf(String(t?.destination ?? '')).slice(0, 3);
const namesOf = (s: string) => [...new Set(s.split(/[、，,／/＋+&（）()・·]|(?<![A-Za-z])\s+|\s+(?![A-Za-z])|[與及]|和(?!歌山)/).map(x => x.replace(LED, '').replace(/(?<=.{2})[市縣]$/, '').slice(0, 24)).filter(x => x.length > 1 && !/\d/.test(x)))];

/** 觀光署的資料裡的這個地方，只有在台灣的才看 */
const book = (t: Trip | null) => (name: string, at?: Pt, within?: number): Sight[] => (!tourOn() || (at && !home(at)) ? [] : sights(name, at, citiesOf(t), within));
const newsOf = (list: Sight[]): Hit[] => list.flatMap(s => (s.notice ? [{ title: s.name, url: TOUR_PAGE, snippet: s.notice }] : []));
/** 每一站觀光署現在怎麼寫：寫著暫停開放的（hold），公告寫了哪天到哪天、要去的那天又在裡面的（shut）。沒寫的就沒有。只看主機上那一份，不連外 */
export function officials(t: Trip, find = book(t)): Proofs {
  const out = new Map<string, Proof>(), cities = citiesOf(t), done = new Set<string>();
  for (const d of tourOn() ? t.days : []) {
    const rest = mid(d.slots.filter(has)); for (const s of d.slots) {
      const k = s.name + '｜' + d.date; if (done.has(k)) continue; done.add(k); // 一天寫了兩次的看一次就好
      const list = !s.name ? [] : has(s) ? find(s.name, s) : find(s.name, rest, 35_000); if (!list.length) continue; const had = out.get(s.name!), hold = had?.hold ?? holdFor(list), shut = had?.shut ?? (d.date ? closedOn(s.name!, d.date, newsOf(list), todayISO(), cities) : undefined); if (hold || shut) out.set(s.name!, { ...(hold && { hold }), ...(shut && { shut }) });
    }
  }
  return Object.fromEntries(out);
}

/** 國內、國外分開講：混在一起，小模型會照抄原本的名字。like 是店家清單上名字像的 */
const askName = (list: string[], city: string, abroad: boolean, like: (name: string) => string[]) => `下面是旅遊行程裡的地方${city && `（${city}）`}，照現在的名字在地圖上查不到，多半是前面多寫了地區，或${abroad ? '中文譯名跟當地的不一樣' : '名字寫得不完全對'}。寫出它在地圖上登記的名字。

- 一行一個，不要寫別的。${abroad ? '格式是「編號. 當地文字｜英文」。例如「晴空塔」寫「東京スカイツリー｜Tokyo Skytree」，「淺草雷門」寫「雷門｜Kaminarimon」，「大皇宮」寫「พระบรมมหาราชวัง｜Grand Palace」。' : '格式是「編號. 名字」。例如「太魯閣砂卡礑步道」寫「砂卡礑步道」。'}
- 要是同一個地方，不要換成別的。不認得、或不確定有沒有這個地方，就寫「編號. 不知道」。${list.some(n => like(n).length) ? '\n- 後面括號裡是附近真的有、名字像的。是同一家才照抄那個名字。' : ''}

${list.map((n, i) => `${i + 1}. ${n}${like(n).length ? `（${like(n).join('、')}）` : ''}`).join('\n')}`;

/** 反過來問一次，不說原本的名字：真的是那一家，它會講出一樣的 */
const askBack = (list: string[]) => `下面是幾家店登記的名字。寫出台灣人平常怎麼叫它。

- 一行一個，格式是「編號. 中文名字」，不要寫別的。例如「토속촌삼계탕」寫「土俗村參雞湯」。
- 不認得就寫「編號. 不知道」。

${list.map((n, i) => `${i + 1}. ${n}`).join('\n')}`;

/** 「1. 名字」一行一個 */
const LINE = /^\s*(\d{1,2})\s*[.．、)）:：]\s*(\S.*?)\s*$/gm;
const askSwap = (rows: { name: string; at: string; list: Shop[] }[], care?: string[]) => `這趟行程裡有幾家，地圖和店家清單上都找不到，可能是名字記錯，也可能沒有這家。後面列的是附近真的有的。

- 你確定真的有那一家，寫「編號. 留著」。
- 不確定，就從後面挑一家最適合的，店名照抄，寫「編號. 店名」。一家只能用一次。${care?.length ? `\n- 他要注意：${care.join('、')}。` : ''}
- 一行一個，不要解釋。

${rows.map((r, i) => `${i + 1}. ${r.name}（${r.at}）：${r.list.map(label).join('、')}`).join('\n')}`;
/** 這句話講到哪幾天：「第三天」「最後一天」「Day 2」「3/17」 */
const daysIn = (s: string, t: Trip): Day[] => [...new Set([...s.normalize('NFKC').matchAll(new RegExp(`(?<!倒數)第\\s*${COUNT}\\s*天|\\bday\\s*(\\d{1,2})|(最後[一1那]?天)|(?<![\\d/])(\\d{1,2})/(\\d{1,2})(?![\\d/])`, 'gi'))].map(m => (m[3] ? t.days.at(-1) : m[4] ? t.days.find(d => d.date?.endsWith(`-${m[4].padStart(2, '0')}-${m[5].padStart(2, '0')}`)) : t.days[(m[1] ? count(m[1]) : +m[2]) - 1])).filter(d => d !== undefined))];
const mealsOf = (d: Day) => (d.dining ?? []) as { meal?: string; place?: string }[];
/** 換成另一家。那一項原本寫的招牌菜、幾點開、多少錢都是講原本那家的，全部拿掉，只寫賣什麼、在哪裡；別的地方提到它的，名字跟著換 */
function trade(x: unknown, from: string, to: Shop): unknown {
  if (typeof x === 'string') return x === from || (from.length > 3 && x.includes(from)) ? x.replaceAll(from, to.name) : x; const what = [to.type, home(to) && /[A-Za-z]{3}/.test(to.address) ? '' : to.address].filter(Boolean).join('，').slice(0, 60);
  if (Array.isArray(x)) { const a = x.map(y => trade(y, from, to)); return a.some((y, i) => y !== x[i]) ? a : x; } if (!x || typeof x !== 'object') return x; const o = x as Record<string, unknown>;
  if (o.place === from) return { ...(o.meal !== undefined && { meal: o.meal }), ...(o.time !== undefined && { time: o.time }), place: to.name, note: what };
  if (o.name === from && 'slots' in o === false) return 'tier' in o || 'priceRange' in o ? { ...(o.tier !== undefined && { tier: o.tier }), name: to.name, note: what } : { period: o.period, name: to.name, ...(o.time !== undefined && { time: o.time }), lat: to.lat, lng: to.lng, review: what, closedDays: '公休待確認', ...(o.transport !== undefined && { transport: o.transport }) };
  let hit = false; const out = Object.fromEntries(Object.entries(o).map(([k, v]) => { const y = trade(v, from, to); hit ||= y !== v; return [k, y]; })); return hit ? out : x;
}

/** 一輪用一個，查過什麼都記著。原本就在行程裡的、使用者自己講的，不懷疑。most 是最多去地圖、網頁上找幾次，more 是背景查營業時間的，shut 是上網看有沒有在整修的；對考題的時候不趕時間，放寬（exam.ts） */
export function checker(turn: Turn, most = { maps: 40, webs: 6, more: 30, shut: 4 }) {
  const old = placesOf(turn.start), spots: Spot[] = [], real = new Map<string, boolean>(), /** 在地圖上用名字找過的 */ sought = new Set<string>(), /** 吃的、住的在哪，多半是店家清單給的 */ sites = new Map<string, Pt>(), /** 一模一樣的只有一個地方叫這個名字，才說得準它在哪；連鎖店、到處都有的名字是 undefined */ only = new Map<string, (Pt & Pick<Spot, 'box'>) | undefined>(), pages: Hit[] = []; let read = '', { maps, webs, more } = most, down = false; /** 查不到的，清單上有誰名字跟它像 */ const alike = new Map<string, Shop[]>();
  /** 公用站忙的時候會擋一下（真的回過 HTTP 629），等幾秒再問多半就好；連兩次都不行才當它斷了 */
  const find: typeof locate = (...a) => locate(...a).catch(async e => { if (/openstreetmap/.test(config.nominatim ?? '')) await new Promise(r => setTimeout(r, 4000)); if (a[1]?.aborted) throw e; return locate(...a); });
  const note = (list: Spot[]) => void spots.push(...list), learn = (hits: Hit[]) => { pages.push(...hits); pages.splice(0, pages.length - 80); read = (read + '\n' + hits.map(h => flat(h.title + ' ' + h.snippet)).join('\n')).slice(-60_000); };

  /** 景點的名字常常也是旁邊的車站、餐廳的名字：首爾的「景福宮」有宮、有站、還有一家餐廳。寫的不是店、不是站，就先看別種的 */
  const main = <T extends Spot>(name: string, h: { s: T; how: number }[]) => { const a = /站$/.test(name) || shopish(name) ? [] : h.filter(x => !SIDE.test(x.s.type) && !BORROWED.test(x.s.type)); return a.some(x => x.how === 2) ? a : h; };
  /** 對上的裡面挑一個來改位置。就在寫的位置上、同名的有好幾個、寫了哪家分店卻對不上的，都不動它 */
  const pick = <T extends Spot>(name: string, all: { s: T; how: number }[], p?: Pt): { at?: T } => {
    const h = main(name, all), exact = h.filter(x => x.how === 2); if (exact.length) only.set(name, exact.every(x => off(x.s, exact[0].s) < 0.012) ? exact[0].s : undefined); if (!p) return { at: exact[0]?.s }; const shop = /[（(\s]([^（(）)\s]{2,8}[店館])[）)]?$/.exec(name)?.[1], same = h.filter(x => x.how === 2 && (!shop || [x.s.name, x.s.address, ...x.s.also].some(y => flat(y).includes(flat(shop).slice(0, 2)))));
    return !same.length || h.some(x => inside(p, x.s)) || same.some(x => off(x.s, same[0].s) > 0.01) ? {} : { at: same[0].s };
  };
  /** 地圖上有沒有。p 是他寫的位置，rest 是同一天其他站在哪。at 是該改到哪，沒有就是不用改、或說不準；far 是附近沒有、隔一段路有一個。null 是找過了沒有；undefined 是沒得找（不是地名、服務沒回應），不能算查不到。least 是要多像才算，見 match。shop 是店：地圖會拿「芳珍蔬食」來回「赤崁蔬食」，只有一半像的不算 */
  async function onMap(name: string, p?: Pt, rest?: Pt, signal?: AbortSignal, least: 1 | 2 = 1, shop = false): Promise<{ at?: Spot; far?: Spot } | null | undefined> {
    const all = toFind(name), cities = citiesOf(turn.trip), by = p ?? rest, is = (x: string, s: Spot) => { const how = match(x, s, cities); return shop && how < 2 ? listed(x, { ...s, kind: '' }, cities) : how; };
    let twin = false; /** 說不準是不是它的（loose），要就在旁邊才算。沒寫位置的，看同一天其他站、或那個城市（mid）的附近 */ const fits = (x: string, s: Spot, mid?: Pt) => { if (!loose(x, s, cities, shop)) return true; const c = rest ?? mid, ok = p ? inside(p, s) || meters(p, s) < 1000 : !!c && meters(c, s) < FAR; twin ||= !ok; return ok; };
    const like = (list: Spot[], mid?: Pt) => all.flatMap(x => list.map(s => ({ s, how: is(x, s), x }))).filter(x => x.how >= least && (x.how < 2 || fits(x.x, x.s, mid))).sort((a, b) => b.how - a.how || (by ? off(by, a.s) - off(by, b.s) : 0)), near = (list: Spot[]) => like(list.filter(s => !by || close(s, by)));
    /** 隔一段路的先記著，再用城市名找找看有沒有更近的：「都會公園」附近只找得到高雄的，「台南 都會公園」才找得到台南的 */ let away: Spot | undefined; const far = ({ at }: { at?: Spot }) => !!at && (p ? distant(name, at, p, cities) : !!by && !close(at, by)) && ((away ??= at), true);
    // 查別的名字時看到的，要一模一樣才算它：「北投圖書館」跟「北投溫泉博物館」有六成像
    let hits = near(spots).filter(x => x.how === 2), /** 找到名字像的，可是沒寫位置就不知道是不是它：「首里城」在美麗海那邊會找到「首里城跡の石材」。再找找看有沒有一樣的 */ some = false; const done = () => hits.length > 0 && (!!p || hits[0].how === 2 || ((some = true), false));
    if (hits.length && (!p || hits.some(x => inside(p, x.s)))) return pick(name, hits, p); if (!all.length || down || !config.nominatim || !(by || cities.length)) return hits.length ? {} : undefined;
    try {
      // 先找他寫的位置附近；附近沒有，再用城市名找一次。城市要寫前面：「東京 晴空塔」找得到「東京晴空塔」，倒過來找不到
      if (by) for (const x of all) { if (maps-- <= 0) return undefined; const got = await find(x, signal, by); note(got); sought.add(x); hits = near([...got, ...hits.map(h => h.s)]); if (!done()) continue; const r = pick(name, hits, p); if (!far(r)) return r; break; }
      if (by && !away && !twin) for (const x of all.map(drop).filter(Boolean)) { if (maps-- <= 0) return undefined; const got = await find(x, signal, by); note(got); if (got.some(s => match(x, s, cities) === 2)) return {}; }
      for (const c of cities) for (const x of all) { if (maps-- <= 0) return undefined; const got = await find(x.includes(c) ? x : `${c} ${x}`, signal); note(got); hits = like(got); if (!done()) continue; const r = pick(name, hits, p); if (!far(r)) return r; }
      if (away) return { far: away };
      // 一整天都沒寫位置，城市名加在前面又找不到的（「花蓮 七星潭」），到那個城市附近找
      if (!by) for (const c of cities) { const mid = await cityAt(c, signal); if (mid) for (const x of all) { if (maps-- <= 0) return undefined; const got = await find(x, signal, mid); note(got); hits = like(got, mid); if (done()) return pick(name, hits, p); } }
      return some || twin ? {} : null;
    } catch (e) { if (!signal?.aborted) { down = true; console.warn('[verify] 地點查詢連續兩次沒有回應，這輪不對了：' + (e as Error).message); } return undefined; }
  }
  /** 店家清單上有沒有。by 是可能在哪幾帶，先看寫的位置附近。hit 是找到了，at 是該改到哪；like 是名字像、但不是同一家的。undefined 是沒得找 */
  async function onList(name: string, by: (Pt | undefined)[], p?: Pt): Promise<{ hit: boolean; at?: Shop; like: Shop[] } | undefined> {
    const names = [...new Set(toFind(name).flatMap(x => [x, ...core(x), drop(x)]))].filter(Boolean), cities = citiesOf(turn.trip), like = new Map<Shop, number>(); let asked = false;
    for (const at of names.length && shopsOn() ? apart(by) : []) {
      const got = await findShop(names, at); if (!got) return undefined; asked = true; const h = got.flatMap(s => names.map(x => ({ s, how: listed(x, s, cities) }))).filter(x => x.how).sort((a, b) => b.how - a.how || off(at, a.s) - off(at, b.s));
      if (h.length) { const r = pick(name, h, p), one = only.get(name); if (one && h.some(x => off(x.s, one) > 0.012 && flat(x.s.name).startsWith(flat(name)))) only.set(name, undefined); return { hit: true, ...r, like: [] }; }
      for (const s of got) for (const x of names) { const a = own(x, cities), b = own(s.name, cities), n = same(a, b) / Math.max(a.length, b.length); if (s.kind && n >= 0.5) like.set(s, Math.max(n, like.get(s) ?? 0)); }
    }
    return asked ? { hit: false, like: [...like].sort((a, b) => b[1] - a[1]).map(x => x[0]).filter((s, i, a) => a.findIndex(x => x.name === s.name) === i).slice(0, 3) } : undefined;
  }
  /** 網路上有沒有人提過。null 是沒得找 */
  async function onWeb(name: string, signal?: AbortSignal): Promise<boolean | null> {
    const all = toFind(name), said = () => all.some(x => mentions(read, x)); if (!all.length) return null; if (said()) return true; if (!canSearch || webs-- <= 0) return null;
    try { learn(await webSearch([all[0], ...citiesOf(turn.trip)].join(' '), signal)); return said(); } catch { return null; }
  }
  /** 觀光署的資料裡的這個地方，最近更新的在前面。整趟會看很多次，看過的記著 */
  const books = new Map<string, Sight[]>(), official = (name: string, at?: Pt, within?: number): Sight[] => {
    const k = [name, at?.lat.toFixed(3), at?.lng.toFixed(3), within, ...citiesOf(turn.trip)].join('｜'); let a = books.get(k); if (!a) books.set(k, (a = book(turn.trip)(name, at, within))); return a;
  };
  /** 記下來；查不到的放進 gone。原本就在行程裡的、使用者自己講的，不懷疑 */
  const judge = (name: string, ok: boolean, gone: string[]) => { if (!ok && (old.has(name) || toFind(name).some(x => flat(turn.heard).includes(flat(x))))) return; real.set(name, ok); if (!ok) gone.push(name); };
  /** 一個地方真的有嗎。店家先看清單，景點先看地圖，沒有再看觀光署的、換另一邊。ok 是 undefined 的時候不知道，不能說查不到。small 是餐廳、住宿：地圖上常常沒登記，要清單或網路找過才算找過 */
  async function look(name: string, by: (Pt | undefined)[], p?: Pt, rest?: Pt, signal?: AbortSignal, small = false): Promise<{ ok?: boolean; at?: Spot; far?: Spot }> {
    const shop = small || shopish(name), list = () => onList(name, by, p), a = shop ? await list() : undefined; if (a?.hit) return { ok: true, at: a.at };
    if (small && !a && !canSearch) return {}; const m = await onMap(name, p, rest, signal, 1, shop); if (m && !m.far) return { ok: true, ...m };
    const s = official(name, p ?? rest, 35_000)[0]; if (s) { const { at } = pick(name, [{ s: spotOf(s), how: 2 }], p); return { ok: true, ...(at && p && distant(name, at, p, citiesOf(turn.trip)) ? { far: at } : { at }) }; } if (m) return { ok: true, ...m }; // 象山步道：地圖上只有一段一段的路，沒有這個名字
    const b = shop ? a : await list(); if (b?.hit) return { ok: true, at: b.at }; if (b) alike.set(name, b.like);
    const w = m === null || b || small ? await onWeb(name, signal) : null, searched = small ? b || w === false : m === null || (shop && b); return { ok: w || (searched ? false : undefined) };
  }
  /** 餐廳和住宿 */
  const small = async (list: (string | undefined)[], gone: string[], by: (Pt | undefined)[], rest?: Pt, signal?: AbortSignal) => { for (const name of list) { if (!name || signal?.aborted || old.has(name) || real.has(name)) continue; const { ok, at } = await look(name, by, undefined, rest, signal, true); if (at) sites.set(name, at); if (ok !== undefined) judge(name, ok, gone); } };
  /** 行程裡有寫位置的每一站 */
  const all = () => (turn.trip?.days ?? []).flatMap(d => d.slots).filter(has);
  /** 整趟的中間。分開在好幾個地方玩的沒有中間，大阪那幾天不能拿台南的店來換 */
  const heart = (): Pt | undefined => { const a = all(), m = mid(a), far = citiesOf(turn.trip).length > 1 ? 0.15 : 0.35; return m && a.every(s => Math.abs(s.lat - m.lat) < far && Math.abs(s.lng - m.lng) < far) ? m : undefined; };
  /** 推薦的這家住宿在哪一帶：寫了哪個城市、提到行程裡的哪幾站，就在那裡；都沒講就是整趟的中間。說不準就沒有，不換 */
  const quarter = (name: string): Pt | undefined => {
    const a = ((turn.trip?.hotelAreas ?? []) as { area?: string; reason?: string; options?: { name?: string; note?: string }[] }[]).find(a => a.options?.some(o => o.name === name)), area = String(a?.area ?? ''), c = spots.find(s => area && match(area, s, citiesOf(turn.trip)) === 2) ?? spotsIn(area).map(town).find(Boolean);
    const said = [area, a?.reason, ...(a?.options ?? []).map(o => o.note)].join(' '), by = all().filter(s => s.name && said.includes(s.name)); if (c) { const near = (a: Pt[]) => mid(a.filter(s => meters(s, c) < 5000)); return near(by) ?? near(all()) ?? c; } return mid(by) ?? heart();
  };
  /** 一個城市熱鬧的那一帶在哪。常去的查表，沒列到的問地圖：同名的很多，講了國家就加上去，沒講就先看台灣的。國家太大，沒有 */
  async function cityAt(c: string, signal?: AbortSignal): Promise<Pt | undefined> {
    const had = town(c); if (had !== undefined || down || !config.nominatim) return had ?? undefined;
    const land = new RegExp(LAND).exec(turn.trip?.destination ?? '')?.[1] ?? '', list = (await find(`${land} ${c}`.trim(), signal)).filter(s => [s.name, ...s.also].some(x => [flat(x), flat(x).replace(/[市縣鄉鎮區村町]$/, '')].includes(flat(c)))); return list.find(s => s.area && home(s)) ?? list.find(s => s.area) ?? list[0] ?? spotsIn(c).map(town).find(Boolean) ?? undefined;
  }
  /** 要去的那個城市在哪。q 裡有講到哪一個就是那一個 */
  const center = async (q = '', signal?: AbortSignal): Promise<Pt | undefined> => { const all = citiesOf(turn.trip), c = all.find(x => q.includes(x)) ?? all[0] ?? spotsIn(q).find(town); return c ? cityAt(c, signal).catch(() => undefined) : undefined; };
  /** 接下來多半在哪一帶：剛才查過的、最後排的那天、整趟的中間 */
  const here = () => apart([spots.at(-1), mid((turn.trip?.days.at(-1)?.slots ?? []).filter(has)), mid(all())]);
  /** 附近真的有的這一種 */
  const near = (at: Pt, kind: Kind, words = '') => nearby(at, kind, { words: words.split(/[\s、,，/]+/).filter(Boolean).flatMap(spell), within: kind === '住宿' ? 1500 : words ? 2000 : 800, n: 15 });
  /** 他吃素，吃的就只列素的。「天氣因素」「日式元素」「我們都不吃素」不是 */
  const veg = (said = '') => { const s = said.replace(/有沒有/g, '有'); return [...(turn.trip?.brief?.care ?? []), ...(hear(said, todayISO()).care ?? [])].some(c => vegan(c) && !PARTLY.test(c)) || (vegan(s) && !PARTLY.test(s) && !/[不沒別免][^，。！？、,!?\n]{0,5}素/.test(s)) ? '素食' : ''; };
  /** 一家可以換成哪幾家：名字像的；附近賣一樣東西的、附近同一類的。行程裡已經有的不列，名字像、可是在好幾公里外的也不列 */
  async function options(name: string, day?: Day, kind: Kind = kindOf(name)): Promise<{ like: Shop[]; some: Shop[] }> {
    const slots = (day?.slots ?? []).filter(has), at = slots.find(s => s.name === name) ?? mid(slots) ?? (day ? heart() : quarter(name)), used = new Set([...placesOf(turn.trip)].map(flat)), eat = kind === '吃的' ? veg() : '', want = eat ? [] : dishes(name);
    if (!at) return { like: [], some: [] }; const like = (eat ? [] : alike.get(name) ?? []).map(s => ({ ...s, far: Math.round(meters(at, s) / 10) * 10 })).filter(s => s.far < 3000 && !used.has(flat(s.name)));
    for (const s of like) used.add(flat(s.name)); return { like, some: [...(want.length ? (await near(at, kind, want.join(' '))).slice(0, 5) : []), ...(await near(at, kind, eat))].filter(s => !used.has(flat(s.name)) && !!used.add(flat(s.name))).slice(0, 10 - like.length) };
  }

  // —— 營業時間是哪裡查來的，見 proof.ts ——
  const found = new Map<string, Proof>(), /** 店家清單說是吃素的店 */ green = new Set<string>(), leafy = (name: string, at?: Pt) => { if (at && (at as Spot).type === '素食') green.add(name); }, /** 這輪碰過的 */ met = new Set<string>(), jobs = new Set<Promise<void>>(), stop = new AbortController();
  /** 一個地方登記的營業時間。這輪在地圖上找過的直接用；沒找過的（店多半是對店家清單）排到別人後面去查，AI 不用等它。at 是它在哪，sure 是位置對過了。一個月內查過的不用再查 */
  const prove = (name: string | undefined, at?: Pt, sure = false, signal?: AbortSignal) => {
    const all = turn.trip?.proof, had = name && all && Object.hasOwn(all, name) ? all[name] : undefined; if (!name) return; met.add(name); if (found.has(name) || !aged(had, todayISO())) return;
    const [x, two] = toFind(name), cities = citiesOf(turn.trip), p = proofIn(name, spots, at, sure, cities), gov = official(name, at), put = (p?: Proof) => void found.set(name, withTour(name, p ?? { on: todayISO() }, gov)!), /** 地圖問不到的，只看官方的 */ alone = () => { const p = withTour(name, undefined, gov); if (p) found.set(name, p); }; if (p || !x || two || sought.has(x)) return put(p);
    if (!at || down || !config.nominatim || stop.signal.aborted || more-- <= 0) return alone();
    const job: Promise<void> = locate(x, signal ? AbortSignal.any([signal, stop.signal]) : stop.signal, at, true, sure ? 0.02 : 0.06).then(got => put(proofIn(name, got, at, sure, cities)), alone).finally(() => jobs.delete(job)); jobs.add(job);
  };
  /** 吃的那幾餐只寫了店名。同名的有好幾家，不知道他要去哪一家，最近的那家幾點開不能拿來用 */
  const proveMeal = (name: string, here?: Pt, signal?: AbortSignal) => { const one = only.get(name); if (only.has(name) && !one) { met.add(name); if (!found.has(name) && !turn.trip?.proof?.[name]?.from) found.set(name, { on: todayISO() }); } else prove(name, one ?? here, !!one, signal); };
  /** 會不會剛好在整修：地圖只寫平常幾點開，要上網看。他點名要去的、官方寫著暫停開放的先看，再來是館、樂園、城、纜車、步道，一關常常就是好幾個月。AI 自己查到的也會看（proven） */
  const asked = new Set<string>(); let { shut } = most;
  const closing = (name: string, at?: Pt, signal?: AbortSignal) => {
    const [x, two] = toFind(name), t = turn.trip; if (!canSearch || !x || two || asked.has(x) || asked.size > 7 || !t?.startDate || stop.signal.aborted) return;
    if (!t.brief?.must?.flatMap(either).some(m => mentions(flat(name), m)) && !holdFor(official(name, at)) && (!/(?:館|[樂物]園|[城宮塔]|纜車|步道|吊橋|遊樂區|國家公園)$/.test(x) || shopish(x) || shut-- <= 0)) return; asked.add(x);
    const job: Promise<void> = webSearch(`${x} 休館 整修 暫停開放 ${t.startDate.slice(0, 4)}`, signal ? AbortSignal.any([signal, stop.signal]) : stop.signal).then(learn, () => {}).finally(() => jobs.delete(job)); jobs.add(job);
  };
  /** 等背景查的回來，最多等這麼久（毫秒） */
  const settled = async (ms: number) => { if (!jobs.size) return; let t: NodeJS.Timeout | undefined; await Promise.race([Promise.allSettled([...jobs]), new Promise(r => { t = setTimeout(r, ms); })]); clearTimeout(t); };

  const lost = () => { const now = placesOf(turn.trip); return [...real].filter(([n, ok]) => !ok && now.has(n)).map(([n]) => n); };

  return {
    /** 模型自己查到的也算，不用再查一次 */
    note, learn, /** 這輪新寫、又查不到的 */ lost,
    /** 對一天。位置有改就回改好的那天；lost 是這一天查不到的 */
    async day(day: Day, signal?: AbortSignal): Promise<{ day: Day | null; lost: string[] }> {
      const slots = [...day.slots], gone: string[] = [], sure: Pt[] = [], far: [number, Spot][] = []; let moved = false; const move = (i: number, { lat, lng }: Spot) => { slots[i] = { ...slots[i], lat, lng }; moved = true; };
      for (const [i, s] of day.slots.entries()) {
        if (!s.name || signal?.aborted || (old.has(s.name) && has(s))) continue; const p = has(s) ? s : undefined, rest = mid(slots.filter((x, k) => k !== i).filter(has)), hit = await look(s.name, [p, rest], p, rest, signal);
        if (hit.ok === undefined) continue; judge(s.name, hit.ok, gone); if (!hit.ok) continue; if (hit.far) { far.push([i, hit.far]); continue; } if (hit.at) move(i, hit.at); const now = slots[i]; if (has(now)) sure.push(now);
      }
      // 附近沒有、隔一段路有一個同名的：多半是那裡沒登記，不是寫錯。寫的位置離同一天的其他幾站都遠、查到的比較近，才是寫錯；別站都沒有位置，就跟那個城市比，常常有同名的不比（彰化的天后宮在鹿港也有）。一天裡好幾站都查到同一帶去，是整天寫歪了，一起搬。沒寫位置的景點，在同一個城市裡遠一點也是它（沖繩的首里城和美麗海），店可能是另一家分店
      const cities = citiesOf(turn.trip), one = cities.length === 1, ref = sure.length >= far.length ? mid(sure) : undefined, core = mid(far.map(f => f[1])), herd = far.length > 1 && far.length > sure.length && far.every(([, s]) => meters(s, core!) < 2 * FAR);
      const rest = slots.filter((x, k): x is Slot & Pt => has(x) && !far.some(f => f[0] === k)), city = one ? town(cities[0]) : undefined;
      for (const [i, s] of far) { const p = day.slots[i], only = sureOf(p.name ?? '', s, cities) > 1, by = rest.length ? rest : city && only ? [city] : [], gap = (a: Pt) => Math.min(...by.map(o => meters(a, o))); if (herd || (has(p) ? (by.length ? gap(p) > FAR && gap(s) < gap(p) : one && only) : ref ? close(s, ref) || (one && !shopish(p.name ?? '')) : one)) move(i, s); }
      const here = mid(slots.filter(has)); await small(((day.dining ?? []) as { place?: string }[]).map(m => m.place), gone, [here, ...slots.filter(has)], here, signal);
      for (const s of slots) if (s.name && !old.has(s.name)) closing(s.name, has(s) ? s : here, signal); const need = new Set(rows(turn.trip).map(r => r.name)); for (const s of slots) if (need.has(s.name!)) prove(s.name, has(s) ? s : here, real.get(s.name!) === true, signal); for (const { place } of mealsOf(day)) if (place) { leafy(place, sites.get(place)); proveMeal(place, here, signal); }
      return { day: moved ? { ...day, slots } : null, lost: gone };
    },
    /** 對推薦的住宿，回查不到的 */
    async hotels(signal?: AbortSignal): Promise<string[]> { const gone: string[] = []; await small(hotelsOf(turn.trip), gone, (turn.trip?.days ?? []).map(d => mid(d.slots.filter(has))), undefined, signal); return gone; },
    /** 查不到的可以換成什麼，講給模型聽。day 是它在的那一天 */
    async instead(name: string, day?: Day): Promise<string> {
      const { like, some } = shopish(name) || alike.has(name) ? await options(name, day) : { like: [], some: [] };
      return [like.length && `名字像的有${like.map(label).join('、')}`, shopish(name) && some.length && `附近真的有的：${some.map(label).join('、')}`].filter(Boolean).join('；');
    },
    /** 整份寫完還是查不到的店，請模型從附近真的有的裡面換一家；他確定有的就留著。景點不換：地圖漏掉的比編出來的多。換上去的只寫查得到的事。回換了哪幾個、要套用的修改 */
    async swap(ask: (prompt: string) => Promise<string>, signal?: AbortSignal): Promise<{ pairs: [string, string][]; ops: Op[] }> {
      const t = turn.trip, rows: { name: string; at: string; list: Shop[] }[] = [], none = { pairs: [], ops: [] }; if (!t || !shopsOn()) return none;
      for (const name of lost()) {
        const i = t.days.findIndex(d => d.slots.some(s => s.name === name) || mealsOf(d).some(m => m.place === name)), d = t.days[i], meal = d && mealsOf(d).find(m => m.place === name); if (signal?.aborted) return none; if (rows.length > 7 || (d && !meal && !shopish(name))) continue;
        const { like, some } = await options(name, d, d ? undefined : '住宿'), list = [...like, ...some]; if (list.length) rows.push({ name, at: d ? `第 ${i + 1} 天${meal?.meal ?? ''}` : '推薦的住宿', list });
      }
      if (!rows.length) return none; const said = await ask(askSwap(rows, t.brief?.care)).catch(() => ''), pairs = new Map<string, Shop>();
      for (const [, i, now] of said.matchAll(LINE)) { const r = rows[+i - 1], k = flat(now), to = r && !/留著|不知道|不確定/.test(now) && r.list.filter(s => k.startsWith(flat(s.name))).sort((a, b) => b.name.length - a.name.length)[0]; if (to && !pairs.has(r.name) && ![...pairs.values()].some(s => s.name === to.name)) pairs.set(r.name, to); }
      // 換上去的是清單上的這一家，地址也寫了，所以位置說得準
      const ops: Op[] = []; let now: unknown = t; for (const [from, to] of pairs) { real.set(to.name, true); note([to]); sites.set(to.name, to); only.set(to.name, to); leafy(to.name, to); prove(to.name, to, true, signal); now = trade(now, from, to); } const after = now as Trip;
      t.days.forEach((d, i) => { if (after.days[i] !== d) ops.push({ set: 'day', n: i + 1, value: after.days[i] }); }); for (const k of SECTIONS) if (after[k] !== t[k]) ops.push({ set: k, value: after[k] }); return { pairs: [...pairs].map(([a, b]) => [a, b.name]), ops };
    },
    /** 清單上就是這一家。q 前面可能有城市名 */
    async shop(q: string, signal?: AbortSignal): Promise<Shop | undefined> {
      if (!shopsOn() || !shopish(q)) return; const cities = citiesOf(turn.trip), by = cities.length > 1 || !here().length ? [await center(q, signal)] : here(), hit = await onList(cities.reduce((a, c) => a.replace(c, ''), q).trim() || q, by); if (hit?.at) note([hit.at]); return hit?.at;
    },
    /** 一個地方在哪：行程裡有的、剛才查過的先用，再去清單、地圖上找 */
    async where(name: string, signal?: AbortSignal): Promise<Pt | undefined> {
      const cities = citiesOf(turn.trip), known = all().find(s => s.name && flat(s.name).includes(flat(name))) ?? spots.find(s => match(name, s, cities) === 2); if (known) return known;
      const city = cities.some(c => name.includes(c)) || !all().length ? await center(name, signal) : undefined, by = city ? [city] : here(); if (city && namesOf(name).every(c => cities.includes(c))) return city; // 問的就是那個城市
      return (await onList(name, by))?.at ?? (await onMap(name, undefined, by[0], signal))?.at ?? official(name, by[0], 35_000)[0] ?? (cities.some(c => name.includes(c)) ? city : undefined);
    },
    /** 知道要去哪了，先把那一帶的清單抓好 */
    async warm(said = '', signal?: AbortSignal) { if (shopsOn()) await ready(mid(all()) ?? (await center(said, signal)), 20_000); },
    /** 文字模式寫的時候查不了，先把真的有的店列給它挑。還沒有行程就列要去的那一兩個城市市中心的；有了就列他講到的那幾站、那幾天附近的，沒講到吃的、店就不用 */
    async menu(said: string, signal?: AbortSignal): Promise<string> {
      if (!shopsOn()) return ''; const t = turn.trip, eat = veg(said), want = eat ? [] : dishes(said).slice(0, 3), out: string[] = [], add = (title: string, a: Shop[]) => { if (a.length) out.push(`${title}：${a.map(label).join('、')}`); };
      if (!t?.days.length) {
        const all = citiesOf(t), go = (all.length ? all : spotsIn(said)).filter(c => town(c) !== null).slice(0, 2); for (const c of go) {
          const at = await center(c, signal), by = go.length > 1 ? c : ''; if (!at || !(await ready(at, 20_000))) continue; for (const w of want) add(by + w, await nearby(at, kindOf(w), { within: 3000, n: 6, words: spell(w) }));
          add(`${by}吃的`, await nearby(at, '吃的', { within: 3000, n: go.length > 1 ? 14 : 24, words: eat ? [eat] : [] })); add(`${by}咖啡甜點`, await nearby(at, '咖啡甜點', { within: 2500, n: go.length > 1 ? 7 : 12 }));
        }
        return out.join('\n');
      }
      const have = new Set([...placesOf(t)].map(flat)), fresh = (a: Shop[]) => a.filter(s => !have.has(flat(s.name))), around = async (title: string, at: Pt, kind: Kind) => { for (const w of want) add(title + w, fresh(await near(at, kindOf(w), w)).slice(0, 8)); if (!want.length) add(title + kind, fresh(await near(at, kind, kind === '吃的' ? eat : '')).slice(0, 12)); };
      const named = t.days.flatMap(d => [...d.slots, ...mealsOf(d).map(m => ({ name: m.place }))].filter(s => s.name && said.includes(s.name)).map(s => ({ name: s.name!, at: has(s) ? s : mid(d.slots.filter(has)) })));
      for (const { name, at } of named.slice(0, 3)) if (at) await around(`「${name}」附近的`, at, kindOf(name)); if (out.length || !/吃|餐|店|咖啡|喝|買|逛|住|酒|素|甜|冰/.test(said)) return out.join('\n');
      const days = daysIn(said, t).slice(0, 2);
      for (const d of days.length ? days : [undefined]) { const at = d ? mid(d.slots.filter(has)) : heart(), by = d ? `第 ${t.days.indexOf(d) + 1} 天附近的` : '附近的'; if (at) for (const k of want.length ? (['吃的'] as const) : (['吃的', '咖啡甜點'] as const)) await around(by, at, k); } return out.join('\n');
    },
    near,
    /** 要去的那一帶，官方寫著暫停開放的景點。還沒有行程就看他要去的那幾個城市 */
    shutNow(said = ''): string[] { if (!tourOn()) return []; const at = apart(all()), go = at.length ? at : [...new Set([...citiesOf(turn.trip), ...spotsIn(said)])].slice(0, 3).map(town); return held(go.filter((p): p is Pt => !!p && home(p)), turn.trip?.startDate || undefined); },
    /** 模型在地圖上找的。加上官方怎麼寫：地圖上沒有的、沒寫幾點開的補上 */
    tell(q: string, list: Spot[]): Found[] { const s = sightAt(q, here()[0], citiesOf(turn.trip)); note([...list, ...(s ? [spotOf(s)] : [])]); return joined(list, s, turn.trip?.startDate); },
    /** 這個名字查到什麼。ok 是 undefined 就是沒查成，不能說沒有；at 是說得準在哪的才有 */
    got: (name: string) => { const at = only.get(name), hold = at && holdFor(official(name, at)), proof = found.get(name); return { ok: real.get(name), at, proof: hold ? { ...proof, hold } : proof }; },
    /** 整份寫完，把查不到的一起問模型：地圖上登記的名字是什麼（「暹羅百麗宮」是 Siam Paragon），拿去再查一次。店家要一樣的才算：小模型會把編出來的店硬翻成附近真的地方。模型沒回答就照原本的 */
    async again(ask: (prompt: string) => Promise<string>, signal?: AbortSignal): Promise<void> {
      const list = lost().slice(0, 12); if (!list.length || signal?.aborted) return; maps = Math.max(maps, 24);
      const slots = all(), rest = mid(slots), cities = citiesOf(turn.trip), said = await ask(askName(list, cities.join('、'), !home(rest), n => (alike.get(n) ?? []).map(s => s.name))).catch(() => ''), odd: { name: string; now: string; p?: Pt }[] = [];
      const yes = ({ name, now, p }: { name: string; now: string; p?: Pt }) => { real.set(name, true); const q = toFind(now).map(x => proofIn(x, spots, p ?? rest, false, cities)).find(Boolean); if (q) found.set(name, q); };
      for (const [, i, now] of said.matchAll(LINE)) {
        const name = list[+i - 1], p = slots.find(s => s.name === name), here = home(p ?? rest), shop = !p || shopish(name); if (!name || signal?.aborted || /不知道|不確定/.test(now)) continue;
        // 店要講得出是同一家：小模型會把編出來的店硬翻成附近真的一家。國外的名字本來就不一樣（토속촌삼계탕），先記著，等一下反過來問
        const kin = shop ? akin(name, now, cities) : !here || !!match(name, { name: now, also: [] }); if (!kin && here) continue;
        if ((await onList(now, [p, rest], p))?.hit || (await onMap(now, p, rest, signal, SHOP.test(name) ? 2 : 1, shopish(name))) || (await onWeb(now, signal))) { if (kin) yes({ name, now, p }); else odd.push({ name, now, p }); }
      }
      if (odd.length && !signal?.aborted) for (const [, i, zh] of (await ask(askBack(odd.map(o => o.now))).catch(() => '')).matchAll(LINE)) { const o = odd[+i - 1]; if (o && akin(o.name, zh, cities)) yes(o); }
    },
    /** 行程上記的跟現在知道的不一樣，就回一個 Op 把它改對。寫一天就記一次，中途按停止才不會漏掉；問過正式名稱之前還不算數，畫面等寫完才標（web/trip-view.ts） */
    mark(): Op | null {
      const was = turn.trip?.doubt ?? [], value = [...new Set([...was.filter(n => !real.get(n)), ...lost()])]; return value.length === was.length && value.every((n, i) => n === was[i]) ? null : { set: 'doubt', value };
    },
    /** 還有幾家在背景查 */ waiting: () => jobs.size, settled, /** 這輪做完了，還在排隊的不用再查 */ close: () => stop.abort(),
    /** 查到的營業時間記在行程上；這輪碰過的那幾站沒寫、或寫「待確認」的，照查到的補上。背景查的晚一點才到，所以寫一天、整份寫完都要再拿一次 */
    proven(): Op[] {
      const t = turn.trip; if (!t) return []; const here = placesOf(t), had = (n: string): Proof | undefined => (t.proof && Object.hasOwn(t.proof, n) ? t.proof[n] : undefined), patch: Proofs = {}, same = (a: Proof, b?: Proof) => !!b && ('on' in a ? (['from', 'on', 'hours', 'ref', 'free'] as const).every(k => a[k] === b[k]) : true) && (['wheel', 'veg'] as const).every(k => !a[k] || a[k] === b[k]) && (!a.shut || String(a.shut) === String(b.shut)) && (a.hold === undefined || String(a.hold) === String(b.hold)), can = (p?: Proof): Proof => ({ ...(p?.wheel && { wheel: p.wheel }), ...(p?.veg && { veg: p.veg }) });
      for (const [n, p] of found) if (here.has(n)) { if (p.hours || p.free || !had(n)?.from) patch[n] = p; else if (p.wheel || p.veg) patch[n] = can(p); } for (const n of green) if (here.has(n)) patch[n] = { ...patch[n], veg: 'only' };
      // 網頁上也是這樣寫的：地圖沒寫、或地圖寫的不一樣，就以它為準。官網、新聞通常比地圖新
      if (pages.length) for (const r of rows({ ...t, proof: mergeProof(t.proof, patch) })) { const h = r.state === 'none' || r.state === 'differ' ? backed(r, pages) : undefined; if (h) patch[r.name] = { ...can(patch[r.name]), from: 'web', on: todayISO(), hours: r.said, ref: h.url }; }
      // 官方寫著暫停開放的：整趟都看，以前排的、沒動到的那幾天也要講。後來不寫了就拿掉。他只是問一句、行程沒動的時候不寫：畫面自己會去對（web/gov.ts），寫進去的話，旅伴那邊會跳「他改了行程」
      const gov = tourOn() && turn.touched.length > 0, mids = t.days.map(d => mid(d.slots.filter(has))); if (gov) for (const [n, p] of Object.entries(news(t.proof, officials(t, official), t.days.flatMap(d => d.slots.flatMap(s => s.name || []))))) patch[n] = { ...patch[n], ...p };
      // 那天還在整修：平常幾點開照記，這個另外記。網頁上看到的、官方的公告都算。點名要去、因為沒開才沒排的也記，不然看條件的會叫模型把它排回去
      const must = (t.brief?.must ?? []).flatMap(either).filter(k => !shopish(k));
      if (pages.length || gov) t.days.forEach((d, i) => { for (const [n, at] of new Map<string | undefined, Pt | undefined>([...must.map(n => [n, undefined] as const), ...mealsOf(d).map(m => [m.place, mids[i]] as const), ...d.slots.map(s => [s.name, has(s) ? s : mids[i]] as const)])) { if (!n || !d.date || patch[n]?.shut) continue; const hits = [...pages, ...(gov ? newsOf(official(n, at)) : [])], s = hits.length ? closedOn(n, d.date, hits, todayISO(), citiesOf(t)) : undefined; if (s) patch[n] = { ...patch[n], shut: s }; } });
      for (const n of Object.keys(patch)) if (same(patch[n], had(n))) delete patch[n]; const all = mergeProof(t.proof, patch), mine = Object.fromEntries(Object.entries(all).filter(([n]) => met.has(n)));
      return [...(Object.keys(patch).length ? [{ set: 'proof', value: patch } as Op] : []), ...t.days.flatMap((d, i) => { const value = filled(d, mine); return value ? [{ set: 'day', n: i + 1, value } as Op] : []; })];
    },
    /** 只查營業時間，行程不動：以前排的、自己加的，他按了才查。服務沒回應的那幾個就沒有 */
    async lookup(list: { name: string; at?: Pt; /** 吃的：只知道在哪一帶 */ meal?: boolean }[], signal?: AbortSignal): Promise<Proofs> {
      await Promise.all(list.map(async ({ name, at, meal }) => { const s = at && (meal || shopish(name)) ? await onList(name, [at], meal ? undefined : at) : undefined; leafy(name, s?.at); if (meal) proveMeal(name, at, signal); else prove(name, s?.at ?? at, !!s?.at, signal); })); await settled(25_000); for (const n of green) { const p = found.get(n); if (p) found.set(n, { ...p, veg: 'only' }); } if (tourOn()) for (const { name, at, meal } of list) { const hold = meal ? undefined : holdFor(official(name, at)); if (hold || found.has(name)) found.set(name, { ...found.get(name), hold: hold ?? null }); } return Object.fromEntries(found);
    },
  };
}
export type Checker = ReturnType<typeof checker>;

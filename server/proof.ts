// 營業時間去哪裡查：這一輪在地圖上查過的先看，沒有就在它附近再查一次（verify.ts 的 prove）；搜尋到的網頁剛好也這樣寫的也算。
// 同名的別家、別的分店不能算，寧可說沒查到。查到的跟行程上寫的怎麼比、怎麼講，在 shared/proof.ts。
import { engine } from '../shared/engine.ts';
import type { Proof, Row } from '../shared/proof.ts';
import { flat, listed, match, mentions, toFind, trust } from './names.ts';
import { BORROWED, inside, meters, proofOf, type Pt, type Spot } from './places.ts';
import type { Hit } from './search.ts';

/** 有門的。同一個名字在地圖上常常有兩個：「國立故宮博物院南部院區」的園區是 24 小時，博物館不是，有館就只看館 */
const INDOOR = /^(?:museum|gallery|arts_centre|theatre|library|aquarium|zoo|theme_park|place_of_worship|castle|restaurant|cafe|attraction)$/;
/** 查過的這幾個裡面，哪一個就是它。sure 是位置對過了，只看旁邊的；不確定位置的，附近要只有一個地方叫這個名字才算，連鎖店每一家的時間不一樣 */
export function proofIn(name: string, spots: Spot[], at: Pt | undefined, sure: boolean, cities: string[] = []): Proof | undefined {
  const [x, two] = toFind(name); if (!x || two || !at) return;
  const all = spots.filter(s => s.ref && !BORROWED.test(s.type) && (match(x, s, cities) === 2 || listed(x, { ...s, kind: '' }, cities) === 2)).sort((a, b) => meters(at, a) - meters(at, b)), by = all.filter(s => inside(at, s) || meters(at, s) < 300);
  if (!by.length && !sure) { const near = all.filter(s => meters(at, s) < (trust(x, s, cities) > 1 ? 6000 : 1000)); if (near.every(s => meters(s, near[0]) < 300)) by.push(...near); }
  const real = by.filter(s => INDOOR.test(s.type)), list = (real.length ? real : by).map(s => proofOf(s)!); return list.find(p => p.hours) ?? list.find(p => p.free) ?? list[0];
}

const ZH = ['[日天]', '一', '二', '三', '四', '五', '六'], JP = '日月火水木金土', EN = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], DAY = '(?:[週周]|星期|禮拜)[一二三四五六日天、,，和及與]*', GAP = '[^。.;；|\\d]{0,8}';
/** 這段字有沒有說星期幾沒開 */
const SHUT = ZH.map((z, d) => new RegExp([`${DAY}${z}${GAP}(?:休|不營業|closed)`, `(?:公休|休館|店休|休息|定休)日?${GAP}(?:${DAY}${z}|${JP[d]}曜)`, `${JP[d]}曜日?${GAP}休`, `closed[^.;|\\d]{0,24}\\b${EN[d]}`, `\\b${EN[d]}[a-z]*${GAP}closed`].join('|'), 'i'));
const DAILY = /無休|每日|每天|天天|全年|年中|daily|every ?day|7 days/i;
/** 裡面寫到的幾點幾分 */
const clocks = (s: string) => new Set([...s.matchAll(/(上午|早上|中午|下午|晚上)?\s*(?<!\d)(\d{1,2})(?::([0-5]\d)(?!\d)|\s*[點点时時](半)?)\s*([ap]\.?m)?/gi)].map(m => { const h = +m[2], late = /下午|晚上|p/i.test((m[1] ?? '') + (m[5] ?? '')) && h < 12; return (h + (late ? 12 : 0)) * 60 + (m[4] ? 30 : +(m[3] ?? 0)); }));
/** 搜尋到的網頁，有沒有一頁也是這樣寫的：標題就是在講它，寫的每個時間都在裡面，公休也一樣，而且沒說要去的那天休 */
export function backed(r: Row, hits: Hit[]): Hit | undefined {
  const [x, two] = toFind(r.name), times = [...clocks(r.said.normalize('NFKC'))], spec = engine.parseWeekdaySpec(r.said) as { closed?: number[]; open?: number[]; listed?: number[] } | null, go = engine.weekdayIndex(r.date), on = spec?.open ?? spec?.listed;
  const shut = spec?.closed ?? (on ? [0, 1, 2, 3, 4, 5, 6].filter(d => !on.includes(d)) : []); if (!x || two || times.length < 2 || go === null || go === undefined) return;
  return hits.find(h => {
    const s = `${h.title}｜${h.snippet}`.normalize('NFKC'), at = clocks(s), off = SHUT.flatMap((re, d) => (re.test(s) ? [d] : [])); if (!/^https?:\/\/\S+$/i.test(h.url) || h.url.length > 300 || !mentions(flat(h.title), x) || off.includes(go) || !times.every(t => at.has(t) || at.has(t % 1440))) return false;
    return shut.length ? shut.every(d => off.includes(d)) : /無休/.test(r.said) ? DAILY.test(s) && !off.length : DAILY.test(s) || off.length > 0;
  });
}

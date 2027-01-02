import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bare } from '../shared/brief.ts';
import { engine } from '../shared/engine.ts';
import { inWords, openOn } from '../shared/hours.ts';
import { adopt, asks, credit, filled, mergeProof, OTHER, part, partly, readAsks, rows, stale, sure, todo, TOUR_PAGE, trimProof, type Proof, type Proofs, type Whose } from '../shared/proof.ts';
import { applyOp, check, plain, spoke, sum, tidy, Turn, type Trip } from '../shared/trip.ts';

const MON = '2027-03-15', ON = '2027-01-01';
/** 一天一站的行程，那天是週一 */
const trip = (name: string, slot: object, proof?: Proofs, more: object = {}): Trip => tidy({ title: '台北', startDate: MON, days: [{ slots: [{ name, time: '10:00–12:00', lat: 25.1023, lng: 121.5485, ...slot }], ...more }], proof } as unknown as Trip);
const osm = (hours?: string, more: object = {}) => ({ from: 'osm' as const, on: ON, ...(hours && { hours }), ref: 'way/123', ...more });

test('那天沒開，就算 AI 寫的看起來沒問題，也是衝突；模型看得到要換一天', () => {
  const t = trip('故宮', { openingHours: '09:00–17:00', closedDays: '無休' }, { 故宮: osm('Tu-Su 09:00-17:00') }), { errors } = check(t); assert.equal(errors.length, 1);
  assert.equal(errors[0], 'days[0].slots[0]「故宮」 排在 2027-03-15（週一），但地圖上寫「09:00–17:00，週一休」，那天沒開。換一天，或換一個點'); assert.equal(plain(errors[0]), '第 1 天「故宮」排在 2027-03-15（週一），但地圖上寫「09:00–17:00，週一休」，那天沒開。換一天，或換一個點');
  assert.equal(check({ ...t, proof: undefined } as Trip).errors.length, 0, '沒查過的時候，只看得到 AI 自己寫的');
  // 換到週二就沒事，而且跟地圖寫的對得上
  const tue = applyOp(t, { set: 'startDate', value: '2027-03-16' })!.trip; assert.deepEqual(check(tue).errors, []); assert.equal(rows(tue)[0].state, 'ok'); assert.deepEqual(credit(rows(tue)[0]), { ok: true, say: '1/1 跟地圖對過', href: 'https://www.openstreetmap.org/way/123' });
});
test('時間完全對不上是衝突，早到、待太晚只是提醒；說不準的也只是提醒', () => {
  const at = (time: string, hours: string, meal?: string) => { const t = meal ? trip('甲', {}, { 乙: osm(hours) }, { dining: [{ meal, place: '乙', hours: '還不知道', ...(time && { time }) }] }) : trip('乙', { time, openingHours: '整天' }, { 乙: osm(hours) }), r = rows(t).find(r => r.name === '乙')!; return [r.bad && '衝突', r.soft].filter(Boolean).join() || '可以'; };
  assert.equal(at('10:00–12:00', 'Mo-Su 17:00-24:00'), '衝突'); assert.equal(at('10:00–12:00', 'Mo-Su 10:00-18:00'), '可以'); assert.equal(at('10:00–12:00', 'Mo-Su 10:30-18:00'), '可以', '早到半小時內不吵');
  assert.match(at('10:00–12:00', 'Mo-Su 11:00-18:00'), /10:00 就到，但地圖上寫「11:00–18:00，無休」，11:00 才開/); assert.match(at('16:00–18:30', 'Mo-Su 10:00-18:00'), /排到 18:30.*18:00 就打烊/); assert.equal(at('17:30', 'Mo-Su 10:00-18:00'), '可以', '沒寫待到幾點，就不說他待太晚');
  assert.equal(at('00:30–01:30', 'Mo-Su 18:00-02:00'), '可以', '開到半夜的'); assert.match(at('10:00–12:00', 'Tu-Su 09:00-17:00; PH 09:00-17:00'), /先確認那天有沒有開/); assert.equal(at('10:00–12:00', 'sunrise-sunset'), '可以');
  // 吃的沒寫幾點，就看是哪一餐
  assert.match(at('', 'Mo-Su 05:00-10:00', '晚餐'), /寫晚餐，但地圖上寫「05:00–10:00，無休」，那時候沒開/); assert.equal(at('', 'Mo-Su 11:00-20:00', '午餐'), '可以'); assert.equal(at('', 'Tu-Su 11:00-20:00', '午餐'), '衝突');
});
test('地圖只寫「幾點起」「到日落」，也要對：範圍外面就是沒開，寫得不一樣就不能說對過', () => {
  const go = (hours: string, slot: object, date = '2027-03-12') => { const t = trip('乙', slot, { 乙: osm(hours) }), r = rows(applyOp(t, { set: 'startDate', value: date })!.trip)[0]; return [r.state, r.bad ? '衝突' : r.soft.replace(/^.*」 /, '')]; }, paris = { lat: 48.85, lng: 2.35 };
  assert.deepEqual(go('Mo-Sa 17:00+', { time: '12:00–13:00', openingHours: '11:00–22:00' }), ['differ', '衝突']); assert.deepEqual(go('Mo-Sa 17:00+', { time: '18:00–19:00', openingHours: '17:00–22:00' }), ['differ', '']); assert.deepEqual(go('Mo-Sa 17:00+', { time: '18:00–19:00', openingHours: '17:00 起', closedDays: '週日休' }), ['ok', '']);
  const night = { time: '20:00–21:00', openingHours: '06:00–22:00' }; assert.deepEqual(go('06:00-sunset', night), ['differ', '排 20:00–21:00，但地圖上寫「06:00 到日落，無休」，那時候天多半黑了']); assert.deepEqual(go('06:00-sunset', { ...night, ...paris }), ['differ', ''], '歐洲夏天九點多才天黑'); assert.equal(go('06:00-sunset', { time: '04:00–05:00' })[1], '衝突');
  // 國定假日：在台灣才知道是哪一天
  const day = { time: '10:00–11:00', openingHours: '09:00–17:00' }; assert.deepEqual(go('Mo-Su 09:00-17:00; PH off', day, '2027-10-10'), ['differ', '排在 2027-10-10（週日，國慶日），但地圖上寫「09:00–17:00，國定假日休，平常無休」；先確認那天有沒有開']); assert.deepEqual(go('Mo-Su 09:00-17:00; PH off', { ...day, lat: 35.68, lng: 139.7 }, '2027-10-10'), ['ok', '']); assert.deepEqual(go('Tu-Su 09:00-17:00; PH 09:00-17:00', day, '2027-04-05'), ['ok', ''], '清明連假的週一，那邊寫放假照開'); assert.deepEqual(go('Tu-Su 09:00-17:00; SH Mo-Su 09:00-17:00', day, '2027-08-02'), ['ok', ''], '暑假的週一');
});
test('查到的跟引擎照同一份時間算的，結論要一樣', () => {
  let x = 11; const rnd = (n: number) => (x = (x * 48271) % 2147483647) % n, pick = <T>(a: T[]) => a[rnd(a.length)], D = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], two = (n: number) => String(n).padStart(2, '0');
  const time = () => { const a = 6 + rnd(8); return `${two(a)}:${pick(['00', '30'])}-${two(a + 2 + rnd(11))}:00`; }, set = () => pick([() => `${pick(D)}-${pick(D)}`, () => pick(D), () => `${pick(D)},${pick(D)}`, () => ''])(); const n = { bad: 0, soft: 0, fine: 0 };
  for (let i = 0; i < 3000; i++) {
    const raw = [`${set()} ${time()}${rnd(3) ? '' : ',' + time()}`, ...(rnd(2) ? [`${pick(D)} off`] : [])].map(s => s.trim()).join('; '), iso = engine.addDays('2027-01-01', rnd(364)), a = rnd(3) ? 7 + rnd(14) : rnd(24), go = `${two(a)}:${pick(['00', '30'])}${rnd(4) ? `–${two((a + 1 + rnd(3)) % 24)}:00` : ''}`, w = inWords(raw, iso); if (w.closedDays === '目前沒開') continue; // 引擎不認得這句，由我們擋
    const on = (slot: object, proof?: Proofs) => tidy({ startDate: iso, days: [{ slots: [{ name: '乙', time: go, lat: 25.1023, lng: 121.5485, ...slot }] }], proof } as unknown as Trip), kind = (t: Trip) => { const c = check(t), of = (l: string[]) => l.some(e => e.includes('「乙」 排') || /「乙」 \d\d:\d\d 就到/.test(e)); return of(c.errors) ? 'bad' : of(c.warnings) ? 'soft' : 'fine'; };
    const theirs = kind(on(w)), ours = kind(on({}, { 乙: osm(raw) })); assert.equal(ours, theirs, `${raw} 在 ${iso} ${go}：${JSON.stringify(w)}`); n[ours]++;
  }
  assert.ok(n.bad > 500 && n.soft > 100 && n.fine > 500, JSON.stringify(n));
});
test('引擎講過的不再講一次；它照 AI 寫的說沒開、查到的卻有開，兩邊都給模型看', () => {
  const both = check(trip('故宮', { openingHours: '09:00–17:00', closedDays: '週一休' }, { 故宮: osm('Tu-Su 09:00-17:00') })); assert.equal(both.errors.length, 1); assert.match(both.errors[0], /資料寫/);
  const early = check(trip('乙', { openingHours: '11:00–18:00', closedDays: '無休' }, { 乙: osm('Mo-Su 11:00-18:00') })).warnings.filter(w => /才開/.test(w)); assert.equal(early.length, 1, early.join());
  // 趕不上車的那一句，講的不是營業時間
  const ride = trip('乙', { openingHours: '', time: '10:00–19:00' }, { 乙: osm('Mo-Su 09:00-18:00') }); ride.transport = { booked: [{ kind: 'train', label: '高鐵', date: MON, time: '18:30' }] }; assert.equal(check(ride).warnings.filter(w => /就打烊|就出發/.test(w)).length, 2);
  const other = check(trip('故宮', { openingHours: '09:00–17:00', closedDays: '週一休' }, { 故宮: osm('We-Mo 09:00-17:00') })); assert.equal(other.errors.length, 1); assert.ok(other.warnings.some(w => w.includes(OTHER) && /這裡寫的營業時間跟查到的不一樣：地圖上寫「09:00–17:00，週二休」，照這個那時候有開/.test(w)), other.warnings.join());
});
test('每一站有什麼根據：對過的、不一樣的、網頁有寫的、他確認過的、只有 AI 說的', () => {
  const one = (slot: object, p?: Proofs[string]) => { const r = rows(trip('乙', slot, p && { 乙: p }))[0]; return r && [r.state, credit(r).say]; };
  assert.deepEqual(one({ openingHours: '09:00–17:00', closedDays: '週三休' }, osm('Mo-Tu,Th-Su 09:00-17:00')), ['ok', '1/1 跟地圖對過']); assert.deepEqual(one({ openingHours: '09:00–17:00' }, osm('Mo-Su 10:00-18:00')), ['differ', '地圖上寫 10:00–18:00，無休（1/1 查的）']);
  assert.equal(one({ openingHours: '09:00–17:00', closedDays: '無休' }, osm('Mo-Sa 09:00-17:00'))![0], 'ok', '那天一樣就好，週日不一樣不關這趟的事'); assert.equal(one({ openingHours: '全天開放' }, osm('24/7'))![0], 'ok'); assert.equal(one({ openingHours: '週一至週五 9:00-17:00' }, osm('Mo-Fr 09:00-17:00'))![0], 'ok', '寫法不一樣，時間一樣');
  assert.deepEqual(one({ openingHours: '09:00–17:00' }), ['none', '還沒確認']); assert.deepEqual(one({ openingHours: '09:00–17:00' }, { on: ON }), ['none', '還沒確認']); assert.deepEqual(one({ openingHours: '09:00–17:00' }, osm()), ['none', '還沒確認'], '地圖上有這個地方，可是沒寫幾點開'); assert.deepEqual(one({}, osm('Mo-Su 10:00-18:00')), ['differ', '地圖上寫 10:00–18:00，無休（1/1 查的）'], '這裡沒寫，就講地圖上怎麼寫');
  // 網頁證實的是那一句，行程改了字就不算
  const web = { from: 'web' as const, on: ON, hours: '09:00–17:00', ref: 'https://example.com/a' }; assert.deepEqual(one({ openingHours: '09:00–17:00' }, web), ['web', '1/1 網頁上查到']); assert.equal(one({ openingHours: '09:00–18:00' }, web)![0], 'none');
  // 他確認的是「這一天、寫的這個時間」。換了一天、改了字，就要再確認
  const me = { ...osm('Tu-Su 09:00-17:00'), me: [ON, MON, '09:00–17:00'] as [string, string, string] }, t = trip('乙', { openingHours: '09:00–17:00' }, { 乙: me }); assert.deepEqual(one({ openingHours: '09:00–17:00' }, me), ['me', '1/1 確認過']); assert.deepEqual(check(t).errors, [], '他說有開，就不再擋');
  assert.equal(one({ openingHours: '09:00–18:00' }, me)![0], 'differ'); assert.equal(check(applyOp(t, { set: 'startDate', value: '2027-03-22' })!.trip).errors.length, 1, '換到下一個週一，還是要擋');
});
test('沒有門的、只是經過的，不用問他幾點開', () => {
  const has = (name: string, slot: object, p?: Proofs[string]) => rows(trip(name, slot, p && { [name]: p })).length;
  for (const n of ['神農街', '台南車站', '安平漁人碼頭', '晶英酒店', '鹿耳門溪', '成大校園廣場', '墾丁沙灘']) { assert.equal(has(n, {}), 0, n); assert.equal(has(n, { openingHours: '全天開放' }), 0, n); } assert.equal(has('某某園', { openingHours: '全天開放' }, osm(undefined, { free: true })), 0, '地圖上是公園');
  assert.equal(has('某某園', { openingHours: '全天開放' }), 1); assert.equal(has('四草綠色隧道碼頭', { openingHours: '08:30–16:00' }), 1, '寫了幾點開，就要有根據'); assert.equal(has('新宿御苑', {}), 1);
  // 吃的沒寫幾點開就不算；跟引擎用同一組字
  assert.equal(rows(trip('乙', { openingHours: '10:00–18:00' }, undefined, { dining: [{ meal: '午餐', place: '丙' }, { meal: '晚餐', place: '丁', hours: '17:00–21:00' }] })).length, 2); assert.ok(readFileSync(new URL('../shared/proof.ts', import.meta.url), 'utf8').includes(/var PASSING = (\/.+\/i);/.exec(readFileSync(new URL('../skill/assets/validate.js', import.meta.url), 'utf8'))![1]), 'skill 換了這一組，proof.ts 也要換');
});
test('同一個地方去兩天，兩天都確認過才算；改了幾點開，兩天都要再確認', () => {
  const s = { name: '乙', openingHours: '09:00–17:00', time: '11:00', lat: 25.1, lng: 121.5 }; let t = tidy({ startDate: MON, days: [{ slots: [s] }, { slots: [s] }, { slots: [s] }] } as unknown as Trip); const say = (n: number, hours = '') => { const value = sure(rows(t)[n], ON); t = applyOp(t, { set: 'proof', value })!.trip; if (hours) t = applyOp(t, { set: 'day', n: n + 1, value: { slots: [{ ...s, openingHours: hours }] } })!.trip; return rows(t).map(r => r.state).join(); };
  assert.equal(say(0), 'me,none,none'); assert.equal(say(2), 'me,none,me'); assert.equal(say(2), 'me,none,me', '再按一次還是一樣'); assert.equal(t.proof!.乙.me![1], '2027-03-15,2027-03-17'); assert.equal(say(0, '10:00–17:00'), 'none,none,me');
  // 他看過新的寫法，說對：舊的那幾天是照舊的寫法確認的，不能一起算
  assert.equal(say(0), 'me,none,none'); assert.equal(t.proof!.乙.me![1], '2027-03-15');
});
test('還要去查的：一處只查一次，吃的用那天的位置；查過的、確認過的、查不到的地方不用再查', () => {
  const at = (name: string, lat: number, more: object = {}) => ({ name, lat, lng: 120.2, openingHours: '09:00–17:00', time: '11:00', ...more }), t = tidy({ startDate: MON, doubt: ['假的店'], days: [{ slots: [at('甲', 23.1), at('假的店', 23.2), at('乙', 23.3)], dining: [{ meal: '午餐', place: '丙', hours: '11:00–20:00' }] }, { slots: [at('甲', 23.1), { name: '沒位置的', openingHours: '10:00–12:00' }, at('丁', 23.5), at('戊', 23.6), at('神農街', 23.7, { openingHours: '全天開放' })] }], proof: { 丁: osm('Mo-Su 09:00-17:00'), 戊: { me: [ON, '2027-03-16', '09:00–17:00'] } } } as unknown as Trip);
  assert.deepEqual(asks(t, ON), [{ name: '甲', lat: 23.1, lng: 120.2 }, { name: '乙', lat: 23.3, lng: 120.2 }, { name: '丙', lat: 23.2, lng: 120.2, meal: true }, { name: '沒位置的', lat: 23.1, lng: 120.2, meal: true }]); assert.deepEqual(asks(t, '2027-03-16').map(a => a.name), ['甲', '沒位置的', '丁'], '過了的那一天不用查，一個多月以前查的再查一次'); assert.deepEqual(asks(tidy({ days: [{ slots: [{ name: '甲', openingHours: '09:00–17:00' }] }] } as unknown as Trip), ON), [{ name: '甲', meal: true }]);
  // 主機收的時候：格式怪的整份不收，位置怪的就當作不知道在哪
  for (const x of [null, {}, [], [null], [{}], [{ name: 3 }], [{ name: ' ' }], [{ name: 'x'.repeat(81) }], Array(9).fill({ name: '甲' })]) assert.equal(readAsks(x), null, JSON.stringify(x)?.slice(0, 40)); assert.deepEqual(readAsks([{ name: '甲', lat: 23, lng: 120, meal: true, x: 1 }, { name: '乙', lat: 'a', lng: 120, meal: 1 }, { name: '丙', lat: 91, lng: 0 }, { name: '丁', lat: 23 }]), [{ name: '甲', lat: 23, lng: 120, meal: true }, { name: '乙' }, { name: '丙' }, { name: '丁' }]);
});
test('寫明只在外面看的，幾點開不用管；只是提到外觀、裡面的，照樣要管', () => {
  const at = (name: string, review = '') => rows(trip(name, { name, review, openingHours: '09:00–17:00' }, { [name]: osm('Tu-Su 09:00-17:00') })).length; for (const a of [['北投溫泉博物館（外觀）'], ['總統府外觀'], ['甲', '整修到 10 月，只在外面看建築'], ['甲', '週一休館，只看外觀'], ['甲', '拍外觀就好'], ['甲', '不入內參觀，拍張照就走']]) assert.equal(at(...(a as [string, string])), 0, a.join()); for (const a of [['甲', '外觀很漂亮，裡面更好看'], ['甲', '不用進去排隊，線上先買票'], ['甲', '外面看得到海'], ['甲', '']]) assert.equal(at(...(a as [string, string])), 1, a.join());
});
test('要他看一下的：過去的不算，同一天寫兩次的算一個，衝突的另外講', () => {
  const t = tidy({ startDate: MON, days: [{ slots: [{ name: '甲', openingHours: '09:00–17:00', time: '09:00' }, { name: '乙', openingHours: '09:00–17:00', time: '11:00' }], dining: [{ meal: '午餐', place: '乙', hours: '09:00–17:00' }] }, { slots: [{ name: '乙', openingHours: '09:00–17:00', time: '11:00' }, { name: '丙', openingHours: '09:00–17:00', time: '13:00' }, { name: '丁', openingHours: '09:00–17:00', time: '15:00' }] }], proof: { 丙: osm('Mo-Su 10:00-18:00'), 丁: osm('We-Su 09:00-17:00') } } as unknown as Trip);
  const a = todo(t, ON); assert.deepEqual([a.none.map(r => `${r.n}${r.name}`), a.differ.map(r => r.name), a.shut.map(r => r.name), a.ok.length], [['1甲', '1乙', '2乙'], ['丙'], ['丁'], 0]); assert.deepEqual(todo({ ...t, doubt: ['甲'] }, ON).none.map(r => r.name), ['乙', '乙'], '查不到的地方另外講過了'); assert.deepEqual(check(t).errors.filter(e => !e.startsWith('缺')).map(e => /「(.)」/.exec(e)![1]), ['丁'], '那天沒開，是衝突'); assert.deepEqual(todo(t, '2027-03-16').none.map(r => `${r.n}${r.name}`), ['2乙']); assert.equal(todo(t, '2027-04-01').none.length, 0);
  // 一個月以前查的、沒查過的，可以再查一次
  const [b] = todo(t, ON).differ; assert.equal(stale(b, '2027-01-20'), false); assert.equal(stale(b, '2027-02-20'), true); assert.equal(stale(a.none[0], ON), true);
  // 他確認了一個，別的還在
  const u = applyOp(t, { set: 'proof', value: sure(a.none[1], ON) })!.trip; assert.deepEqual(todo(u, ON).none.map(r => `${r.n}${r.name}`), ['1甲', '2乙'], '同一家第二天再去，要另外確認');
});
test('沒寫的、寫待確認的照查到的補；寫了的不動。按了「用地圖的」才整個換', () => {
  const day = (slot: object, hours: string) => filled(trip('乙', slot).days[0], { 乙: osm(hours) })?.slots[0], pick = (s: any) => s && [s.openingHours, s.closedDays];
  assert.deepEqual(pick(day({}, 'Tu-Su 09:00-17:00')), ['09:00–17:00', '週一休']); assert.deepEqual(pick(day({ closedDays: '公休待確認' }, 'We-Mo 09:00-17:00')), ['09:00–17:00', '週二休']); assert.deepEqual(pick(day({ openingHours: '09:00–17:00', closedDays: '公休待確認' }, 'We-Mo 09:00-17:00')), ['09:00–17:00', '週二休'], '時間一樣，公休就補得上');
  assert.equal(day({ openingHours: '08:00–21:00', closedDays: '公休待確認' }, 'We-Mo 09:00-17:00'), undefined, '時間不一樣，是不是同一份不知道，不要混著寫'); assert.equal(day({ openingHours: '08:00–21:00', closedDays: '無休' }, 'We-Mo 09:00-17:00'), undefined);
  const t = trip('乙', { openingHours: '08:00–21:00' }, { 乙: osm('We-Mo 09:00-17:00'), 丙: osm('Mo-Su 11:00-14:00') }, { dining: [{ meal: '午餐', place: '丙', note: '湯' }] }); assert.equal((filled(t.days[0], t.proof)!.dining as any)[0].hours, '11:00–14:00，無休');
  const d = adopt(t.days[0], rows(t)[0]); assert.deepEqual(pick(d.slots[0]), ['09:00–17:00', '週二休']); assert.equal(rows({ ...t, days: [d] })[0].state, 'ok');
  const m = trip('甲', {}, { 丙: osm('Mo-Su 11:00-14:00') }, { dining: [{ meal: '午餐', place: '丙', hours: '10:00–15:00' }] }), r = rows(m).find(r => r.name === '丙')!; assert.equal((adopt(m.days[0], r).dining as any)[0].hours, '11:00–14:00，無休');
});
test('記的方式：只送查到的那幾個，併在一起；別人確認過的留著；拿掉的站不留', () => {
  const t = trip('乙', { openingHours: '09:00–17:00' }, undefined, { dining: [{ meal: '午餐', place: '丙', hours: '11:00–14:00' }] }), put = (t: Trip, value: unknown) => applyOp(t, { set: 'proof', value })!.trip;
  let u = put(t, { 乙: osm('Mo-Su 10:00-18:00'), 沒有這站: osm('24/7') }); u = put(u, { 丙: { on: ON } }); u = put(u, { 乙: { me: [ON, MON, '09:00–17:00'] } }); assert.deepEqual(u.proof, { 乙: { ...osm('Mo-Su 10:00-18:00'), me: [ON, MON, '09:00–17:00'] }, 丙: { on: ON } });
  assert.deepEqual(put(u, { 乙: { on: '2027-02-01' } }).proof!.乙, { on: '2027-02-01', me: [ON, MON, '09:00–17:00'] }, '再查一次沒查到，舊的那份就不能再用'); assert.deepEqual(put(u, { 乙: { me: null } }).proof!.乙, osm('Mo-Su 10:00-18:00'));
  // 網頁上查到的，一個月後再去地圖查，地圖沒有它：網頁那份還在，寫的還是那天；又查過一次就不再叫他查。地圖有寫就換成地圖的
  const web = { from: 'web', on: '2026-11-20', hours: '09:00–17:00', ref: 'https://a.tw/x' } as const, w = put(t, { 乙: web }), [r] = rows(w), v = put(w, { 乙: { on: ON } }), x = put(w, { 乙: { from: 'osm', on: ON, ref: 'way/5', wheel: 'yes' } }); assert.equal(r.state, 'web'); assert.equal(stale(r, ON), true); assert.deepEqual(v.proof!.乙, { ...web, again: ON }); assert.deepEqual(x.proof!.乙, { ...web, again: ON, wheel: 'yes' });
  assert.equal(credit(rows(v)[0]).say, '11/20 網頁上查到'); assert.equal(stale(rows(v)[0], ON), false); assert.equal(stale(rows(v)[0], '2027-03-01'), true); assert.deepEqual(put(v, { 乙: osm('Mo-Su 10:00-18:00') }).proof!.乙, osm('Mo-Su 10:00-18:00')); assert.deepEqual(trimProof({ 乙: { again: ON } }, new Set(['乙'])), undefined);
  const { slots, ...d } = u.days[0]; assert.deepEqual(Object.keys(applyOp(u, { set: 'day', n: 1, value: { ...d, slots: [{ ...slots[0], name: '別的' }] } })!.trip.proof!), ['丙']);
  // 不算行程：復原、分享、匯出、複製都看不到它
  assert.equal(sum(t), sum(u)); assert.equal('proof' in bare(u), false); assert.deepEqual(tidy(u), u); assert.equal(engine.buildHTML('<script id="trip-data">__TRIP_DATA__</script>', u, '').includes('way/123'), false);
});
test('那天還在整修：平常開著也算沒開，講哪一頁寫的；他說確認過有開就不再講，再去查幾點開也不會把它蓋掉', () => {
  const page = 'https://a.tw/x', said = '2026/11/9 到 2027 年 10 月暫停開放', shut = ['2026-11-09', '2027-10-31', page, said], t = trip('乙博物館', { openingHours: '09:00–17:00' }, { 乙博物館: { ...osm('Mo-Su 09:00-17:00'), shut } } as unknown as Proofs), [r] = rows(t);
  assert.equal(plain(r.bad), '第 1 天「乙博物館」排在 2027-03-15（週一），但網頁上寫「2026/11/9 到 2027 年 10 月暫停開放」。換一個點'); assert.deepEqual(check(t).errors, [r.bad]); assert.deepEqual(credit(r), { ok: false, say: '網頁上寫「2026/11/9 到 2027 年 10 月暫停開放」', href: page }); assert.equal(todo(t, ON).shut.length, 1);
  const on = (startDate: string, p: object = {}) => rows({ ...t, startDate, days: [{ ...t.days[0], date: startDate }], proof: mergeProof(t.proof, { 乙博物館: p }) } as Trip)[0]; assert.equal(on('2027-11-01').state, 'ok', '那時候已經重新開了'); assert.equal(on('2027-11-01').bad, '');
  assert.ok(on(MON, osm('Mo-Su 10:00-18:00')).bad.includes('暫停開放')); assert.equal(on(MON, { shut: null }).state, 'ok'); const sureOf = applyOp(t, { set: 'proof', value: sure(r, ON) })!.trip; assert.equal(rows(sureOf)[0].state, 'me'); assert.deepEqual(check(sureOf).errors, []);
  const near = trip('乙', { openingHours: '09:00–17:00' }, { 乙: { shut: ['2027-03-01', '2027-03-20', page, '2027/3/1 到 3/20 暫停開放'] } } as unknown as Proofs); assert.match(rows(near)[0].bad, /網頁上寫「2027\/3\/1 到 3\/20 暫停開放」/, '只知道在整修，還沒查到平常幾點開'); assert.match(rows(trip('大安森林公園', { openingHours: '全天開放' }, { 大安森林公園: { shut } } as unknown as Proofs))[0].bad, /暫停開放/, '公園也會封園');
  // 只有其中一天沒開，換一天就好；沒寫到什麼時候的只信半年；點名要去的，叫模型跟他說，這句不給人看
  const both = { ...near, days: [...near.days, { slots: [] }], startDate: '2027-03-20' } as Trip, open = (startDate: string) => rows(tidy({ ...near, startDate, proof: { 乙: { shut: ['2027-01-01', '', page, '2027/1/1 起暫停開放，沒寫到什麼時候'] } } } as unknown as Trip))[0].bad; assert.match(rows(tidy(both))[0].bad, /。換一天，或換一個點$/); assert.ok(open(MON)); assert.equal(open('2027-08-01'), '');
  const asked = check({ ...t, brief: { must: ['乙博物館'] } }).errors; assert.match(asked[0], /換一個點；他點名要去的，在對話裡跟他說那時候沒開$/); assert.equal(plain(asked[0]), plain(r.bad));
  // 平常就公休的那天，兩件事都要講：只看到公休，AI 會把它換到別天
  assert.equal(check(trip('乙', { openingHours: '09:00–17:00', closedDays: '週一休' }, { 乙: { shut } } as unknown as Proofs)).errors.length, 2);
  const here = new Set(['甲']); assert.deepEqual(trimProof({ 甲: { shut: [...shut, '多的'] } }, here), { 甲: { shut } }); for (const x of [['2026-11-09', '2027-10-31', page], ['2027-10-31', '2026-11-09', page, said], ['昨天', '今天', page, said], ['2026-11-09', '2027-10-31', 'javascript:alert(1)', said], ['2026-11-09', '2027-10-31', page, '長'.repeat(61)], 'x', [1, 2, 3, 4]]) assert.equal(trimProof({ 甲: { shut: x } }, here), undefined, JSON.stringify(x));
});
/** 觀光署的資料：他們 2026-12-20 更新的 */
const gov = (hours: string, more: object = {}): Proof => ({ from: 'tour', on: ON, upd: '2026-12-20', hours, ...more });
test('觀光署的資料：一樣就寫跟他們對過、哪天更新的；只寫幾點的不說無休，也不算對過；兩年沒更新的只拿來參考', () => {
  const at = (name: string, slot: object, p: Proof) => rows(trip(name, slot, { [name]: p }))[0], one = (...a: Parameters<typeof at>) => { const r = at(...a); return [r.state, credit(r).say]; };
  assert.deepEqual(one('某觀光工廠', { openingHours: '09:00–17:00', closedDays: '週三休' }, gov('Mo-Tu,Th-Su 09:00-17:00')), ['ok', '跟觀光署的資料對過（2026/12/20 更新）']); assert.match(at('某觀光工廠', { openingHours: '09:00–17:00' }, gov('Tu-Su 09:00-17:00')).bad, /但觀光署寫「09:00–17:00，週一休」，那天沒開/);
  // 海科館就是這樣：官方只寫 09:00~17:00，週一其實休館
  const some = gov('09:00-17:00', { some: true }); assert.deepEqual(one('某海洋館', { openingHours: '09:00–17:00' }, some), ['none', '觀光署寫 09:00–17:00，沒寫公休日（2026/12/20 更新）']); assert.deepEqual(one('某老街', { openingHours: '09:00–17:00' }, some), ['ok', '跟觀光署的資料對過（2026/12/20 更新）']); assert.equal(one('某海洋館', { openingHours: '09:00–17:00', closedDays: '週二休' }, some)[0], 'ok'); assert.equal(one('某海洋館', { openingHours: '10:00–18:00' }, some)[0], 'differ');
  const d = (name: string, slot: object, p: Proof) => { const s = filled(trip(name, slot).days[0], { [name]: p })?.slots[0]; return s && [s.openingHours, s.closedDays]; }; assert.deepEqual(d('某海洋館', {}, some), ['09:00–17:00', '公休日待確認']); assert.deepEqual(d('某老街', {}, some), ['09:00–17:00', undefined]); const r = at('某海洋館', { openingHours: '10:00–18:00', closedDays: '週二休' }, some); assert.equal(adopt(trip('某海洋館', { openingHours: '10:00–18:00', closedDays: '週二休' }).days[0], r).slots[0].closedDays, '週二休', '他們沒寫哪天休，這裡寫的留著');
  const old = gov('Tu-Su 09:00-17:00', { upd: '2023-06-30' }), o = at('某觀光工廠', { openingHours: '09:00–17:00' }, old); assert.equal(o.bad, ''); assert.match(o.soft, /那天沒開；資料有點舊，先確認$/); assert.equal(d('某觀光工廠', {}, old), undefined, '太舊的不拿來補'); assert.equal(one('某觀光工廠', { openingHours: '09:00–17:00', closedDays: '週三休' }, gov('Mo-Tu,Th-Su 09:00-17:00', { upd: '2023-06-30' }))[0], 'none');
});
test('觀光署寫著暫停開放：只提醒，不說那天沒開；他確認過就不再講，之後又更新成暫停才再講。模型自己挑的才換', () => {
  const name = '某步道', hold: [string, string] = ['2026-08-25', '暫停開放'], t = trip(name, {}, { [name]: { on: ON, hold } }), [r] = rows(t); assert.equal(r.state, 'hold', '步道沒有幾點開，還是要講'); assert.deepEqual(credit(r), { ok: false, say: '觀光署的資料寫「暫停開放」（2026/8/25 更新）' }); assert.deepEqual([todo(t, ON).hold.length, todo(t, ON).shut.length], [1, 0]);
  const c = check(t); assert.deepEqual(c.errors, []); const say = 'days[0].slots[0]「某步道」 觀光署的資料寫「暫停開放」（2026/8/25 更新），去之前先確認', by = (x: Whose, more: object = {}) => check({ ...t, ...more } as Trip, ON, () => x).warnings.filter(w => w.includes('觀光署')); assert.deepEqual(c.warnings.filter(w => w.includes('觀光署')), [say], '不知道是誰排的，就只講怎麼寫'); assert.deepEqual([by('ai'), by('old'), by(''), by('ai', { brief: { must: [name] } })], [[say + '；你這次才排進去的，換一個點'], [say + '；本來就排在這裡，他沒說要改就不要動'], [say], [say + '；他點名要去的，留著']]);
  for (const x of [by('ai'), by('old'), by('ai', { brief: { must: [name] } })]) assert.equal(plain(x[0]), '第 1 天「某步道」觀光署的資料寫「暫停開放」（2026/8/25 更新），去之前先確認', '叫模型做的那半句不給人看');
  const ok = applyOp(t, { set: 'proof', value: sure(r, ON) })!.trip; assert.equal(rows(ok)[0].state, 'me'); assert.deepEqual(check(ok).warnings.filter(w => w.includes('觀光署')), []); const later = (from: Trip, x: unknown) => applyOp(from, { set: 'proof', value: { [name]: { hold: x } } })!.trip;
  // 有的機關每天把整批重新存一次，更新的日子天天變：寫的一樣就不用再確認。換一種寫法，或開了又關，才再講
  assert.equal(rows(later(ok, ['2027-02-01', '暫停開放']))[0].state, 'me'); assert.equal(rows(later(ok, ['2027-02-01', '整修中，不對外開放']))[0].state, 'hold'); assert.equal(rows(later(later(ok, null), ['2027-02-01', '暫停開放']))[0].state, 'hold'); const before = applyOp(trip(name, {}), { set: 'proof', value: sure({ ...r, p: undefined }, ON) })!.trip; assert.equal(rows(later(before, hold))[0].state, 'hold', '他確認的時候還沒寫');
  // 另外查幾點開，不會把它蓋掉；官方後來不寫了才拿掉
  const more = mergeProof(t.proof, { [name]: osm('24/7') }); assert.deepEqual(more[name].hold, hold); const gone = applyOp(t, { set: 'proof', value: { [name]: { hold: null } } })!.trip; assert.equal(gone.proof?.[name]?.hold, undefined); assert.deepEqual(rows(gone), []);
  // 那天本來就沒開的，兩件事寫在一起；出去之前一樣拿掉
  const both = trip('某館', { openingHours: '09:00–17:00' }, { 某館: { ...osm('Tu-Su 09:00-17:00'), hold } }); assert.match(rows(both)[0].bad, /週一休」，那天沒開.*；觀光署的資料寫「暫停開放」$/); assert.equal('proof' in bare(t), false);
  const here = new Set(['甲']); assert.deepEqual(trimProof({ 甲: { hold: [...hold, 1] } }, here), { 甲: { hold } }); const me = [ON, MON, '']; assert.deepEqual([[...me, '暫停開放', 1], [...me, '長'.repeat(61)], [...me, 5], me].map(x => trimProof({ 甲: { me: x } }, here)!.甲.me), [[...me, '暫停開放'], me, me, me]); for (const x of [['昨天', 'x'], ['2026-08-25'], ['2026-08-25', '長'.repeat(61)], 'x', [1, 2], null]) assert.equal(trimProof({ 甲: { hold: x } }, here), undefined, JSON.stringify(x)); assert.deepEqual(trimProof({ 甲: { from: 'osm', on: ON, hours: '24/7', upd: '2026-01-01', some: true } }, here), { 甲: { from: 'osm', on: ON, hours: '24/7' } }, '哪天更新的、只寫幾點，是觀光署的才有');
});
test('只有一部分沒開的不叫模型換掉，也不列給它看', () => {
  for (const s of ['部分路段封閉', '內部整修中', '太空教育館戶外溜滑梯遊憩區整修中', '龍潭大池戲水區115年8月3日起暫停開放', '115年11月23日起公園南側及遊戲場旁部分區域封閉施工', '參觀及乘坐大王蓮活動將於115年11月1日起休園整理', '五號登山口暫停開放', '文化館自今年6月1日起暫時閉館', '內部空間暫停開放']) assert.equal(part(s), true, s);
  for (const s of ['暫停開放', '停止開放', '115年3月1日起暫時休園整理', '本館將於5月1日起暫停開放參觀', '不對外開放', '11月17日施工，工程期間將進行封閉， 預計116年6月1日開放', '暫時關閉', '封閉中']) assert.equal(part(s), false, s);
  const t = trip('某館', {}, { 某館: { on: ON, hold: ['2026-12-01', '部分路段封閉'] } }); assert.doesNotMatch(check(t, ON, () => 'ai').warnings.join(), /換一個點/); assert.equal(rows(t)[0].state, 'hold'); assert.equal(partly(rows(t)[0]), true); assert.equal(partly(rows(trip('某館', {}, { 某館: { on: ON, hold: ['2026-12-01', '暫停開放'] } }))[0]), false);
});
test('AI 只管這次動的：本來就排在那一天的，查到沒開也只讓它知道，不順手換掉；自己挑的才換。他把面板上那一句送過來、換了日子、第一次排的，整趟都要改', () => {
  const S = (name: string, more: object = {}) => ({ name, time: '10:00–12:00', lat: 25.1, lng: 121.5, openingHours: '全天開放', ...more }), closed = { on: ON, hold: ['2026-08-25', '暫停開放'] as [string, string] };
  const start = tidy({ title: '台北', startDate: '2027-03-14', days: [{ slots: [S('西門町')] }, { slots: [S('故宮', { openingHours: '09:00–17:00', closedDays: '無休' }), S('老步道', { time: '14:00–15:00' })] }], proof: { 故宮: osm('Tu-Su 09:00-17:00'), 老步道: closed } } as unknown as Trip);
  const go = (said: string, slots = [S('西門町', { time: '11:00–13:00' })], from: Trip | null = start, more: Proofs = {}) => { const t = new Turn(from, ON); t.hear([], said); if (!from) t.apply({ reset: true, value: { ...start, days: [] } } as never); t.apply({ set: 'day', n: 1, value: { slots } }); if (Object.keys(more).length) t.apply({ set: 'proof', value: more }); return t; }, lines = (t: Turn) => t.review.warnings.filter(w => /觀光署|那天沒開/.test(w)).map(w => w.replace(/^days\[\d+\]\.slots\[\d+\]「(.+?)」.*(?:；|(?<=，)去)/, '$1：'));
  const a = go('第 1 天晚一小時出發'); assert.deepEqual([a.review.errors, a.todo().errors], [[], []]); assert.deepEqual(lines(a), ['故宮：本來就排在這裡，他沒說要改就不要動', '老步道：本來就排在這裡，他沒說要改就不要動']);
  // 這次才挑的要換；他講過名字的（多寫了地區、步道也算）只提醒
  const more = { 新步道: closed, 太魯閣砂卡礑步道: closed }, pick = (said: string, name: string) => lines(go(said, [S('西門町'), S(name, { time: '14:00–15:00' })], start, more))[0]; assert.equal(pick('第 1 天下午多排一個地方', '新步道'), '新步道：你這次才排進去的，換一個點'); assert.equal(pick('第 1 天下午加砂卡礑，我一定要去', '太魯閣砂卡礑步道'), '太魯閣砂卡礑步道：之前先確認');
  // 說要重排的那一天、整趟重排的，就不是「本來就在」
  const again = (said: string, n: number, reset = false) => { const t = new Turn(start, ON); t.hear([], said); if (reset) { t.apply({ reset: true }); t.apply({ set: 'startDate', value: '2027-03-14' }); start.days.forEach((value, i) => t.apply({ set: 'day', n: i + 1, value })); t.apply({ set: 'proof', value: start.proof }); } else t.apply({ set: 'day', n, value: start.days[n - 1] }); return t.todo().errors.filter(e => e.includes('那天沒開')).length; }; assert.deepEqual([again('第 2 天幫我重排一下', 2), again('第 1 天重新安排', 1), again('第 2 天下午鬆一點', 2), again('再給我另一個版本', 0, true)], [1, 0, 0, 1]);
  // 他就是要改這一處；出發日一換，原本開的變成沒開，也是這次弄出來的；第一次排的都是 AI 挑的
  const bad = plain(check(start, ON).errors[0]); assert.match(bad, /故宮.*那天沒開/); assert.equal(go(`幫我把這些衝突修好：\n- ${bad}`).todo().errors.length, 1); assert.equal(go('晚一個禮拜出發').todo().errors.length, 0); const moved = go('晚一個禮拜出發'); moved.apply({ set: 'startDate', value: '2027-03-21' }); assert.equal(moved.todo().errors.length, 1);
  const first = go('台北兩天，直接排', undefined, null); first.apply({ set: 'day', n: 2, value: start.days[1] }); first.apply({ set: 'proof', value: start.proof }); assert.equal(first.todo().errors.length, 1); assert.equal(lines(first)[0], '老步道：你這次才排進去的，換一個點');
  for (const [said, name, yes] of [['第 2 天加燕子口', '燕子口步道', true], ['想去砂卡礑', '太魯閣砂卡礑步道', true], ['想去臺北１０１', '台北101', true], ['想去太魯閣', '太魯閣燕子口', false], ['想走步道', '砂卡礑步道', false], ['想逛國家公園', '陽明山國家公園', false], ['花蓮三天', '花蓮七星潭', false], ['', '老步道', false]] as const) assert.equal(spoke(said, name), yes, `${said}／${name}`);
});
test('觀光署公告寫了哪天到哪天的：那天就是沒開，講是觀光署寫的；那裡沒有單獨一頁可以看，就不放連結', () => {
  const t = trip('乙博物館', { openingHours: '09:00–17:00' }, { 乙博物館: { shut: ['2026-11-09', '2027-10-31', TOUR_PAGE, '2026/11/9 到 2027 年 10 月暫停開放'] } } as unknown as Proofs), [r] = rows(t); assert.equal(plain(r.bad), '第 1 天「乙博物館」排在 2027-03-15（週一），但觀光署的資料寫「2026/11/9 到 2027 年 10 月暫停開放」。換一個點'); assert.deepEqual(credit(r), { ok: false, say: '觀光署的資料寫「2026/11/9 到 2027 年 10 月暫停開放」' });
});
test('外面送來的亂寫，收不進去；模型也不能自己說查過了', () => {
  const here = new Set(['甲', '__proto__', 'constructor']); assert.equal(trimProof('x', here), undefined); assert.equal(trimProof([1], here), undefined); assert.equal(trimProof({ 甲: 1, 乙: osm('24/7') }, here), undefined); assert.equal(trimProof({ 甲: { from: 'osm' } }, here), undefined, '沒有日期不算');
  assert.deepEqual(trimProof({ 甲: { from: 'me', on: '今天', hours: 1, ref: 'javascript:alert(1)', free: 1, me: [1, 2, 3], x: 1 } }, here), undefined); assert.deepEqual(trimProof({ 甲: { from: 'osm', on: ON, hours: 'x'.repeat(500), ref: 'javascript:alert(1)', free: 'yes' } }, here), { 甲: { from: 'osm', on: ON } });
  const odd = JSON.parse('{"__proto__":{"from":"osm","on":"2027-01-01","hours":"24/7"},"constructor":{"on":"2027-01-01"}}'), got = trimProof(odd, here)!; assert.deepEqual(Object.keys(got), ['__proto__', 'constructor']); assert.equal(Object.getPrototypeOf(got), Object.prototype); assert.equal(Object.getPrototypeOf(mergeProof(got, odd)), Object.prototype); assert.equal(({} as any).from, undefined);
  const turn = new Turn(trip('乙', { openingHours: '09:00–17:00' })); assert.equal(turn.apply(turn.guard({ set: 'proof', value: { 乙: osm('Mo-Su 09:00-17:00') } })), false); assert.equal(turn.trip!.proof, undefined);
  assert.equal(openOn('x'.repeat(390), MON), null);
});

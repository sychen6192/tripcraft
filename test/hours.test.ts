import assert from 'node:assert/strict';
import test from 'node:test';
import { engine } from '../shared/engine.ts';
import { holiday, taiwan } from '../shared/feasts.ts';
import { inWords, openOn } from '../shared/hours.ts';
import { check, tidy } from '../shared/trip.ts';

const say = (s: string, on?: string) => { const w = inWords(s, on); return [w.openingHours ?? '', w.closedDays ?? '']; };
// 前面這些是真的從 OpenStreetMap 抄來的
test('地圖上的營業時間換成中文', () => {
  for (const [raw, ...want] of [
    ['Tu-Su 09:00-17:00', '09:00–17:00', '週一休'], // 故宮
    ['Mo-Su 11:00-21:00', '11:00–21:00', '無休'], // 林百貨
    ['Th-Tu 09:30-17:30', '09:30–17:30', '週三休'], // 奇美博物館
    ['We-Mo 05:00-12:00', '05:00–12:00', '週二休'], // 阿堂鹹粥
    ['Mo-Fr 11:00-26:00; Sa-Su 10:30-26:00', '週一到週五 11:00–02:00，週六、週日 10:30–02:00', '無休'], // 文章牛肉湯
    ['Mo, We-Th 09:30-17:00; Fr-Su 09:30-20:00', '週一、週三、週四 09:30–17:00，週五到週日 09:30–20:00', '週二休'], // 東京國立博物館
    ['09:00-22:00', '09:00–22:00', '無休'], // 阿倍野海闊天空
    ['Oct-Feb Mo-Su 08:30-18:30; Mar-Sep Mo-Su 08:30-20:00', '10 月到 2 月 08:30–18:30；3 月到 9 月 08:30–20:00', '無休'], // 美麗海水族館
    ['Jan-Feb,Nov-Dec 09:00-17:00; Mar-May,Sep-Oct 09:00-18:00; Jun-Aug 09:00-18:30', '11 月到 2 月 09:00–17:00；3 月到 5 月、9 月到 10 月 09:00–18:00；6 月到 8 月 09:00–18:30', '無休'], // 景福宮
    ['We,Sa 10:00-21:00; Su-Tu,Th-Fr 10:00-18:00', '週一、週二、週四、週五、週日 10:00–18:00，週三、週六 10:00–21:00', '無休'], // 國立中央博物館
    ['Mo-Fr 11:30-14:00,17:00-22:30; Sa 11:30-22:30; Su 11:30-22:00', '週一到週五 11:30–14:00、17:00–22:30，週六 11:30–22:30，週日 11:30–22:00', '無休'], // 築地壽司好
    ['Tu-Su 09:00-17:00; Mo off', '09:00–17:00', '週一休'], ['24/7', '全天開放', '無休'], ['Mo-Su 00:00-24:00', '全天開放', '無休'], ['Mo-Su 17:00-02:00', '17:00–02:00', '無休'], ['Mo-Fr 08:00-12:00, 13:00-17:00', '08:00–12:00、13:00–17:00', '週六、週日休'],
    ['sunrise-sunset', '日出到日落', '無休'], ['Mo-Su 06:00-sunset', '06:00 到日落', '無休'], ['Mo-Su 10:00+', '10:00 起', '無休'], ['Mon-Fri 9:00-17:00; Sat 10:00 - 14:00', '週一到週五 09:00–17:00，週六 10:00–14:00', '週日休'],
    // 國定假日：平常休、放假照開的寫在公休那邊，檢核才知道說不準；放假也休的寫在時間那邊
    ['Tu-Su 09:00-17:00; Mo off; PH 09:00-17:00', '09:00–17:00', '週一休，國定假日照開'], ['Mo-Fr 09:00-18:00; PH off', '09:00–18:00，國定假日休', '週六、週日休'], ['Mo-Su,PH 09:00-17:00', '09:00–17:00', '無休'],
    // 每月第幾個、過年、季節、整修
    ['Mo-Su 10:00-18:00; We[-1] off; Dec 31-Jan 3 off', '10:00–18:00', '每月最後一個週三休，12/31–1/3 休'], ['10:00-19:00; Mo[1,3] off', '10:00–19:00', '每月第一個、第三個週一休'], ['Mo-Su 09:00-17:00; Jan 1,Dec 25 off', '09:00–17:00', '1/1 休，12/25 休'],
    ['Apr 15-Oct 15 Mo-Su 09:00-18:00; Oct 16-Apr 14 Tu-Su 10:00-16:00', '10/16–4/14 10:00–16:00；4/15–10/15 09:00–18:00', '10/16–4/14 週一休'], ['Nov-Mar off; Apr-Oct 09:00-17:00', '4 月到 10 月 09:00–17:00', '11 月到 3 月休'], ['Mar 20-Sep 30: 08:30-18:00; Oct 1-Mar 19: 08:30-17:00', '10/1–3/19 08:30–17:00；3/20–9/30 08:30–18:00', '無休'],
    // 學校放假才加開的不算；只寫哪天休的，不要當成其他天都沒開
    ['Tu-Su 08:30-17:30; SH Mo-Su 08:30-17:30', '08:30–17:30', '週一休'], ['We off', '', '週三休'], ['off', '', '目前沒開'], ['Mo-Fr', '', '週六、週日休'],
  ]) assert.deepEqual(say(raw), want, raw);
  // 給了日期就只講那一季
  assert.deepEqual(say('Oct-Feb Mo-Su 08:30-18:30; Mar-Sep Mo-Su 08:30-20:00', '2027-03-12'), ['08:30–20:00（3 月到 9 月）', '無休']); assert.deepEqual(say('Nov-Mar off; Apr-Oct 09:00-17:00', '2027-03-12'), ['', '11 月到 3 月休']);
  assert.deepEqual(say('Tu-Su 10:00-18:00; 2026 Mar 01-2027 Apr 30 off', '2027-03-12'), ['', '2026/3/1–2027/4/30 休'], '整修中'); assert.deepEqual(say('Tu-Su 10:00-18:00; 2026 Mar 01-2027 Apr 30 off', '2027-05-12'), ['10:00–18:00', '週一休']);
});
test('看不懂的整串不用，不要猜；中文的照原樣', () => {
  for (const x of ['lunch only', '"by appointment"', 'Mo-Su "預約制"', 'week 1-20 Mo 10:00-12:00', 'easter off; Mo-Su 10:00-12:00', '10am-6pm', 'Mo-Su 25:99-30:00', 'unknown', '', 'Mo-Fr 09:00-17:00; ???', '('.repeat(300), 'Mo-Su 09:00-17:00;'.repeat(60)]) { assert.deepEqual(inWords(x), {}, x.slice(0, 40)); assert.equal(openOn(x, '2027-03-15'), null, x.slice(0, 40)); }
  assert.deepEqual(inWords('週二至週日 09:00–17:00'), { openingHours: '週二至週日 09:00–17:00' }); assert.deepEqual(inWords(null), {}); assert.deepEqual(inWords({ a: 1 }), {});
});
test('給了日期，就算得出那一天開不開、開幾點', () => {
  const on = (raw: string, iso: string) => { const r = openOn(raw, iso); return r && (r.off ? (r.maybe ? '可能休' : '休') : r.spans.map(s => s.join('-')).join(' ') || '有開'); }, mon = '2027-03-15', tue = '2027-03-16';
  assert.equal(engine.weekdayIndex(mon), 1);
  assert.equal(on('Tu-Su 09:00-17:00', mon), '休'); assert.equal(on('Tu-Su 09:00-17:00', tue), '540-1020'); assert.equal(on('Tu-Su 09:00-17:00; PH 09:00-17:00', mon), '可能休'); assert.equal(on('Mo-Fr 11:00-26:00', mon), '660-1560'); assert.equal(on('sunrise-sunset', mon), '有開'); assert.equal(on('We off', mon), '有開');
  // 2027 年 3 月 15 日是第三個週一，29 日是最後一個；2028 年的二月有 29 天
  assert.equal(on('10:00-19:00; Mo[1,3] off', mon), '休'); assert.equal(on('10:00-19:00; Mo[1,3] off', '2027-03-08'), '600-1140'); assert.equal(on('10:00-19:00; Mo[-1] off', '2027-03-29'), '休'); assert.equal(on('10:00-19:00; Tu[-1] off', '2028-02-29'), '休'); assert.equal(on('10:00-19:00; Tu[-1] off', '2028-02-22'), '600-1140');
  assert.equal(on('Mo-Su 09:00-17:00; Dec 31-Jan 3 off', '2028-01-02'), '休'); assert.equal(on('Tu-Su 10:00-18:00; 2026 Mar 01-2027 Apr 30 off', tue), '休'); assert.equal(on('Tu-Su 10:00-18:00; 2026 Mar 01-2027 Apr 30 off', '2027-05-04'), '600-1080');
  // 觀光署的資料是中文
  assert.equal(on('09:00–17:00，週一休館', mon), '休'); assert.equal(on('09:00–17:00，週一休館（遇國定假日照常開放）', mon), '可能休'); assert.equal(on('週二至週日 09:00–17:00', mon), '可能休'); assert.equal(on('週二至週日 09:00–17:00', tue), '540-1020'); assert.equal(on('請洽各店家', mon), null); assert.equal(on('Tu-Su 09:00-17:00', '不是日期'), null);
});
test('只寫「幾點起」「到日落」的，最早最晚的範圍外面就是沒開；學校放假、國定假日另外算', () => {
  const wide = (raw: string) => { const r = openOn(raw, '2027-03-15')!; return [r.spans.length, String(r.wide ?? ''), !!r.dark]; };
  assert.deepEqual(wide('Mo-Sa 17:00+'), [0, '1020,1800', false]); assert.deepEqual(wide('06:00-sunset'), [0, '360,1440', true]); assert.deepEqual(wide('sunset-02:00'), [0, '930,1560', false]); assert.deepEqual(wide('11:00-14:00, 17:00+'), [0, '660,840,1020,1800', false]); assert.deepEqual(wide('sunrise-(sunset-00:30)'), [0, '0,1440', false]); assert.deepEqual(wide('09:00-17:00'), [1, '', false]);
  for (const [raw, want] of [['sunrise-(sunset-00:30)', '日出到日落前 30 分鐘'], ['(sunrise+01:00)-sunset', '日出後 1 小時到日落'], ['sunset-02:00', '日落到 02:00'], ['11:00-14:00, 17:00+', '11:00–14:00、17:00 起']]) assert.equal(inWords(raw).openingHours, want);
  // 放假也休的，不能又說「無休」；那天是國定假日，說不準
  assert.deepEqual(inWords('Mo-Su 09:00-17:00; PH off'), { openingHours: '09:00–17:00，國定假日休', closedDays: '平常無休' }); const fest = (raw: string, on: boolean) => { const r = openOn(raw, '2027-04-05', on)!; return [r.off, r.maybe]; };
  assert.deepEqual(fest('Mo-Su 09:00-17:00; PH off', true), [true, true]); assert.deepEqual(fest('Mo-Su 09:00-17:00; PH off', false), [false, false]); assert.deepEqual(fest('Tu-Su 09:00-17:00; PH 09:00-17:00', true), [false, false]); assert.deepEqual(fest('Tu-Su 09:00-17:00; PH 09:00-17:00', false), [true, true]); assert.deepEqual(fest('Tu-Su 09:00-17:00', true), [true, false], '沒講到假日，就照星期幾');
  // 暑假照放假的算；寒假、春假每個地方不一樣，只說說不準
  const sh = 'Tu-Su 08:30-17:30; SH Mo-Su 08:30-17:30', at = (iso: string) => { const r = openOn(sh, iso)!; return [r.off, r.maybe]; }; assert.deepEqual(at('2027-07-05'), [false, false]); assert.deepEqual(at('2027-02-01'), [true, true]); assert.deepEqual(inWords(sh, '2027-07-05'), { openingHours: '08:30–17:30', closedDays: '無休' }); assert.deepEqual(inWords(sh, '2027-02-01'), { openingHours: '08:30–17:30', closedDays: '週一休' });
  // 二月 29 日也在「到二月」裡面；寫到 28 日的就是 28 日
  const leap = (raw: string) => { const r = openOn(raw, '2028-02-29'); return r && (r.off ? '休' : String(r.spans)); }; assert.equal(leap('Nov-Feb 10:00-16:00; Mar-Oct 09:00-18:00'), '600,960'); assert.equal(leap('09:00-18:00; Feb off'), '休'); assert.equal(leap('09:00-18:00; Feb 1-28 off'), '540,1080');
  assert.deepEqual(openOn('11:00–14:00、17:00–21:00', '2027-03-15'), { off: false, spans: [[660, 840], [1020, 1260]], maybe: false }, 'AI 常用頓號，又沒寫哪幾天');
});
test('哪天是國定假日；哪裡算台灣', () => {
  assert.equal(['2027-02-03', '2027-02-04', '2027-02-08', '2027-02-09', '2027-01-01', '2027-02-28', '2027-04-05', '2027-06-09', '2027-09-15', '2027-10-10', '2027-10-11', '2040-02-12'].map(holiday).join(), ',過年,過年,,元旦,228,清明連假,端午節,中秋節,國慶日,,');
  for (const [name, lat, lng, want] of [['台北', 25.03, 121.5, true], ['馬公', 23.57, 119.58, true], ['金門', 24.43, 118.32, true], ['馬祖', 26.16, 119.95, true], ['東引', 26.37, 120.49, true], ['蘭嶼', 22.05, 121.55, true], ['廈門', 24.48, 118.09, false], ['泉州', 24.9, 118.6, false], ['福州', 26.08, 119.3, false], ['平潭', 25.5, 119.79, false], ['石垣島', 24.34, 124.16, false]] as const) assert.equal(taiwan(lat, lng), want, name);
});
test('換成中文之後，引擎讀到的要跟直接算的一樣', () => {
  let x = 7; const rnd = (n: number) => (x = (x * 48271) % 2147483647) % n, pick = <T>(a: T[]) => a[rnd(a.length)], D = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], two = (n: number) => String(n).padStart(2, '0');
  const time = () => { const a = 6 + rnd(8); return `${two(a)}:${pick(['00', '30'])}-${two(a + 2 + rnd(11))}:00`; }, set = () => pick([() => `${pick(D)}-${pick(D)}`, () => pick(D), () => `${pick(D)},${pick(D)}`, () => `${pick(D)},${pick(D)}-${pick(D)}`, () => ''])();
  let off = 0, open = 0; for (let i = 0; i < 4000; i++) {
    const raw = [`${set()} ${time()}${rnd(3) ? '' : ',' + time()}`, ...(rnd(2) ? [`${pick(D)} off`] : []), ...(rnd(3) ? [] : [`${set()} ${time()}`]), ...(rnd(4) ? [] : [pick(['PH off', 'PH 10:00-16:00', 'Jun-Aug off', 'Jan 1 off', 'Nov-Feb 10:00-15:00'])])].map(s => s.trim()).join('; ');
    const iso = engine.addDays('2027-01-01', rnd(364)), w = inWords(raw, iso), real = openOn(raw, iso)!, day = engine.weekdayIndex(iso)!; assert.ok(real, raw);
    const shut = [w.openingHours, w.closedDays].some(t => engine.parseWeekdaySpec(t)?.closed?.includes(day)); if (/月|目前/.test(w.closedDays ?? '') || (real.off && /\d休|\d 休/.test(w.closedDays ?? ''))) continue; // 幾月休、哪天休，引擎本來就不看，由 openOn 擋
    assert.equal(shut, real.off, `${raw} 在 ${iso}（${day}）：${JSON.stringify(w)}`); if (real.off) { off++; continue; } open++;
    const got = engine.hoursOn(w.openingHours, day); for (const s of real.spans) assert.ok(got.some(g => g[0] === s[0] && g[1] === s[1]), `${raw} 在 ${iso}：${JSON.stringify(w)} ${JSON.stringify(got)} ${JSON.stringify(real)}`);
  }
  assert.ok(off > 500 && open > 1000, `${off} ${open}`);
});
test('以前存的縮寫，打開就是中文；公休那天會擋', () => {
  const t = (name: string, o: object) => tidy({ startDate: '2027-03-15', days: [{ slots: [{ name, time: '10:00–12:00', lat: 25.1, lng: 121.5, ...o }], dining: [{ meal: '午餐', place: '甲', hours: 'Tu-Su 11:00-20:00' }] }] } as any);
  const a = t('故宮', { openingHours: 'Tu-Su 09:00-17:00; Mo off', closedDays: '公休待確認' }), s = a.days[0].slots[0]; assert.deepEqual([s.openingHours, s.closedDays, a.days[0].dining[0].hours], ['09:00–17:00', '週一休', '11:00–20:00，週一休']);
  assert.ok(check(a).errors.some(e => e.includes('故宮') && e.includes('週一休')), JSON.stringify(check(a))); assert.deepEqual(tidy(a), a, '再整理一次不會變');
  // AI 自己寫了公休就不蓋掉；看不懂的留著
  const b = t('甲', { openingHours: 'Mo-Su 09:00-17:00', closedDays: '週三休' }).days[0].slots[0]; assert.deepEqual([b.openingHours, b.closedDays], ['09:00–17:00', '週三休']); assert.equal(t('乙', { openingHours: 'Mo by appointment' }).days[0].slots[0].openingHours, 'Mo by appointment');
});
test('有人塞很長、很怪的字串，也要馬上算完', () => {
  const at = performance.now(); for (let i = 0; i < 300; i++) { const raw = Array.from({ length: 12 }, (_, k) => `${['Jan', 'Mar', 'May', 'Jul'][k % 4]} ${1 + ((i + k) % 28)}-${['Feb', 'Apr', 'Jun', 'Aug'][k % 4]} ${1 + ((i * 3 + k) % 28)} 09:0${k % 10}-17:00`).join('; '); inWords(raw); openOn(raw, '2027-03-15'); } assert.ok(performance.now() - at < 1500, String(performance.now() - at));
});

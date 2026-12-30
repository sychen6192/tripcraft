// 有人故意塞怪東西進來：不能讓整台主機的人都在等他，也不能在分享頁上跑程式
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { sample } from './mock-llm.ts';

Object.assign(process.env, { OSRM_URL: 'off', NOMINATIM_URL: 'off', LLM_MODELS: 'm', LOGIN: 'optional' });
const { act, applyOp, check, DAY, MOST, plain, tidy, Turn } = await import('../shared/trip.ts'), { fit } = await import('../shared/fit.ts'), { readTalk } = await import('../shared/money-talk.ts'), { CSP, makeShelf, tripPage } = await import('../server/page.ts'), { engine } = await import('../shared/engine.ts');
type Trip = import('../shared/trip.ts').Trip;
/** 花了多少毫秒的 CPU。看時鐘的話，機器忙的時候會誤判 */
const ms = (f: () => unknown) => { const t = process.cpuUsage(); f(); const x = process.cpuUsage(t); return (x.user + x.system) / 1000; }, page = (t: Trip, rev = 1) => tripPage(t, { rev, url: 'https://a.b/t/x', cover: 'https://a.b/t/cover.png', copy: '/?copy=x', reach: 'hi@example.com' });
const odd = (n: number) => ({ ...sample(), days: [{ slots: [{ name: '('.repeat(n), time: '09:00–10:00', lat: 23, lng: 120, openingHours: '每日'.repeat(n), closedDays: '每日'.repeat(n), review: '好'.repeat(n) }], dining: [{ place: '（'.repeat(n), hours: '每日'.repeat(n) }] }] }) as unknown as Trip;

test('一格塞四萬個字：先切短，檢核和分享頁照樣一下就好', () => {
  const t = tidy(odd(40_000)), s = t.days[0].slots[0]; assert.equal(s.name!.length, 200); assert.equal(s.openingHours.length, 200); assert.equal(s.review.length, 1000); page(tidy(sample())); assert.ok(ms(() => { check(t); page(t); }) < 1500);
  assert.deepEqual(tidy(t), t, '切過的再整理一次不會變'); assert.equal(tidy({ ...sample(), title: '😀'.repeat(200) }).title, '😀'.repeat(100), '表情符號不會切成一半'); assert.equal((fit({ slots: [{ name: 'a'.repeat(199) + '😀' }] }, DAY)).slots[0].name.length, 199);
});
test('隨便弄壞的行程：套得上、檢核得了、畫得出來、匯得出去；存下來的沒有壞掉的字，也沒有太長的', () => {
  let s = 11; const rnd = (n: number) => (s = (s * 48271) % 2147483647) % n, pick = <T>(a: T[]) => a[rnd(a.length)], T = sample() as any;
  const BAD: unknown[] = [null, true, 0, -1, 1.5, 1e308, '', ' ', '\ud83d', '好\udc00', '25:99', '週八休', '__proto__', [], [null], {}, { toString: 1, valueOf: 1 }, '字'.repeat(3000), '😀'.repeat(600), Array(300).fill('09:00'), '\u0000', '%ff', 'https://', 'Mars/Base', 181];
  const hurt = (v: any, p: number): any => (!rnd(p) ? pick(BAD) : Array.isArray(v) ? v.map(x => hurt(x, p + 4)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(() => rnd(20)).map(([k, x]) => [rnd(40) ? k : pick(['constructor', 'toString', k + 's', '']), hurt(x, p + 4)])) : v);
  const wrong = (x: unknown): boolean => (typeof x === 'string' ? /[\ud800-\udfff]/u.test(x) || (x.length > 1000 && !/^https?:/.test(x)) : !!x && typeof x === 'object' && Object.values(x).some(wrong));
  for (let i = 0, t = tidy(sample()); i < 160; i++) {
    const day = () => hurt(pick(T.days), 9), k = pick(['preTrip', 'transport', 'hotelAreas', 'budget', 'reminders', 'tips', 'title', 'destination', 'startDate', 'timezone', 'theme', 'brief', 'doubt', 'dayCount']), op = pick<() => any>([() => ({ reset: true, value: hurt(T, 9) }), () => ({ set: 'day', n: pick([1, 2, 3, 1.5]), value: day() }), () => ({ insert: 'day', n: 1 + rnd(4), value: day() }), () => ({ set: k, value: hurt(T[k] ?? pick(BAD), 4) })])();
    const why = JSON.stringify(op).slice(0, 300), r = act(t, op); if (!r) continue; assert.ok(!wrong(r.trip), why); try { const { errors, warnings } = check(r.trip, '2027-03-10'); [...errors, ...warnings].map(plain); engine.pageBody(r.trip); engine.buildICS(r.trip); page(r.trip); } catch (e) { assert.fail(`${e} ← ${why}`); } t = rnd(5) ? r.trip : tidy(sample());
  }
  assert.equal(fit({ slots: [{ name: 'a', transport: '走'.repeat(3000) }] }, DAY).slots[0].transport.mode.length, 200, '該給一組卻只給一句話的，那句一樣要切'); assert.equal(applyOp(tidy(sample()), { set: 'dayCount', value: 2.5 } as any)!.trip.days.length, 2);
});
test('正常的長度一個字都不會少：說明、網址、照片', () => {
  const link = 'https://example.com/' + 'a'.repeat(1500), day = fit({ slots: [{ name: '國立故宮博物院南部院區（嘉義太保）', review: '看'.repeat(900), officialUrl: link, photo: link }], tips: ['提'.repeat(900)] }, DAY); assert.equal(day.slots[0].review.length, 900); assert.equal(day.slots[0].officialUrl, link); assert.equal(day.slots[0].photo, link); assert.equal(day.tips[0].length, 900);
  assert.deepEqual(Object.keys(fit({ slots: [{ name: 'a', officialUrl: link + 'b'.repeat(900), photo: link + 'b'.repeat(900) }] }, DAY).slots[0]), ['name'], '太長的網址切了也打不開，整個不要');
});
test('很多項、很多天、幾十萬個認不得的欄位：都有上限', () => {
  assert.equal(fit({ slots: Array.from({ length: 5000 }, () => ({ name: 'a' })) }, DAY).slots.length, 60); const junk = Object.fromEntries(Array.from({ length: 200_000 }, (_, i) => ['k' + i, 1])); assert.ok(ms(() => fit({ slots: [{ name: 'a', ...junk }], ...junk }, DAY)) < 1500);
  let t: Trip = { days: [] }; for (let i = 0; i < MOST; i++) t = applyOp(t, { insert: 'day', n: 1, value: { theme: 'a' + i, slots: [] } })!.trip; assert.equal(t.days.length, MOST); assert.equal(applyOp(t, { insert: 'day', n: 1, value: { slots: [] } }), null);
});
test('手動加的站：打得下的字都存得下', async () => { const { SHORT, LONG } = await import('../shared/fit.ts'); const s = fit({ slots: [{ name: '站'.repeat(SHORT), review: '說'.repeat(LONG) }] }, DAY).slots[0]; assert.equal(s.name.length, SHORT); assert.equal(s.review.length, LONG); });
test('分不出是哪間旅館的名字：連著四十幾個「某」「○」也馬上看得出來', () => {
  const guard = (name: string) => { const x = new Turn(null, '2027-03-12'); return (x.guard({ set: 'hotelAreas', value: [{ area: '中西區', options: [{ name }, { name: '台南大飯店' }] }] }) as any).value[0].options.map((o: any) => o.name); };
  assert.ok(ms(() => { for (const c of ['某', '○', 'X', '某家', '精選']) guard(c.repeat(60)); }) < 500); for (const x of ['某某飯店', '某家飯店', '○○○飯店', 'XX 民宿', '市區某間平價旅館', '某某○○飯店', '中西區精選飯店']) assert.deepEqual(guard(x), ['台南大飯店'], x);
});
test('AI 卡住、一直寫左括號：記帳聽不懂就算了，不會卡住', () => { for (const x of ['{', '{"', '{"a":']) assert.ok(ms(() => readTalk(x.repeat(20_000), '晚餐 100')) < 1500, x); assert.equal(readTalk('{"add":[{"name":"晚餐","amount":100}]}', '晚餐 100')?.add[0].amount, 100); });

test('分享頁只准跑自己那幾段程式：內容不一樣也對得上，混進來的對不上', () => {
  const allowed = new Set([...CSP.matchAll(/'(sha256-[^']+)'/g)].map(m => m[1])), sum = (s: string) => 'sha256-' + createHash('sha256').update(s).digest('base64'), evil = '<script>alert(1)</script><img src=x onerror=alert(1)>';
  const okinawa = { ...sample(), title: evil, destination: evil, days: [{ slots: [{ name: evil, review: evil, photo: 'https://a.b/c.jpg"onerror="alert(1)', lat: 26, lng: 127 }] }] } as unknown as Trip;
  for (const [t, rev] of [[sample(), 1], [okinawa, 77]] as const) {
    const h = page(tidy(t), rev), own = [...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]), on = [...h.matchAll(/<\w[^<>]*\son[a-z]+="([^"]*)"/g)].map(m => m[1]); assert.equal(own.length, 2); for (const x of [...own, ...on]) assert.ok(allowed.has(sum(x)), x.slice(0, 60)); assert.ok(!allowed.has(sum('alert(1)')));
  }
  assert.doesNotMatch(/script-src[^;]*/.exec(CSP)![0], /'self'|'unsafe-inline'|unpkg\.com(\s|$)|jsdelivr\.net(\s|$)/); for (const f of ['leaflet.js', 'maplibre-gl.js', 'leaflet-maplibre-gl.js']) assert.match(CSP, new RegExp(`https://unpkg\\.com/[^ ]+/${f}`)); assert.match(CSP, /style-src[^;]*https:\/\/cdn\.jsdelivr\.net\/npm\/leaflet@[\d.]+\/dist\/leaflet\.css/); assert.ok(engine.extractTripData(page(tidy(sample()))), '資料還在頁面裡');
});
test('做好的分享頁先留著：沒變就不用重做，滿了先丟最久沒人看的，太大的不留', () => {
  const s = makeShelf(100); s.put('a', 'x'.repeat(40)); s.put('b', 'y'.repeat(40)); assert.equal(s.get('a')?.length, 40); s.put('c', 'z'.repeat(40)); assert.equal(s.get('b'), undefined); assert.ok(s.get('a') && s.get('c')); assert.equal(s.put('d', 'w'.repeat(60)).length, 60); assert.equal(s.get('d'), undefined);
});

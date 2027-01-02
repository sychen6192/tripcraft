// 這趟的條件：幾個人、跟誰、步調。排之前問來的，跟著行程一起存、一起同步，每一輪都給模型看。
// app 自己加的，不在 skill 的契約裡：模型不能寫，不給檢核看，也不進分享頁和匯出檔（裡面可能有誰懷孕、誰膝蓋不好）。

/** 有這一塊就代表該問的問過了，空的也算 */
export interface Brief { /** 說好要幾天。排好之後看行程本身，不看這個 */ days?: number; /** 出發日是先幫他抓的，不是他說的 */ guess?: true; /** 他只說了大概：3 月、過年後 */ when?: string; people?: number; who?: string[]; pace?: string; from?: string; ride?: string; budget?: string; like?: string[]; /** 點名要去、要吃的：林百貨、牛肉湯 */ must?: string[]; /** 要注意的：吃素、膝蓋不好 */ care?: string[]; /** 沒照做，可是他看過說這樣就好的那幾句，見 met.ts */ fine?: string[] }

/** 拿掉條件、查不到的記號、說好要排幾天、營業時間是哪裡查的，剩下的才是行程。給檢核看、給別人看的都先過這裡 */
export const bare = <T extends object>(t: T): T => { const { brief, doubt, drift, goal, proof, ...rest } = t as T & Record<'brief' | 'doubt' | 'drift' | 'goal' | 'proof', unknown>; return rest as T; };

/** 步調：[畫面上寫的, 給模型看的, 最少, 最多]。小模型光看到「輕鬆」不知道要怎麼排，所以講到幾個點、幾點出門 */
export const PACE: Record<string, [string, string, number, number]> = {
  輕鬆: ['一天 2、3 站', '一天 2 到 3 個點，十點左右才出門，下午留一段空的，晚上不趕', 2, 3],
  剛好: ['一天 3、4 站', '一天 3 到 4 個點，中間留時間坐下來吃喝', 3, 4],
  緊湊: ['一天 5、6 站', '一天 5 到 6 個點，早上八點出門，晚上也排，路線不走回頭路', 5, 6],
};
// 排完由程式照這幾個數字檢查（met.ts），所以要跟下面寫給模型看的一樣：帶小孩一站最多待幾分鐘，走不遠的一段最多走幾分鐘，會暈車的一段最多坐幾分鐘，幾點以前結束
export const KID = 90, WALK = 15, RIDE_MAX = 60, LATE = 21;
/** 只有早上、只有初一十五才吃素的，不是每一餐都要素的。在畫面上自己打的也要認得，寫法不一定跟 ask.ts 收的一樣 */
const DAWN = /早素|早[餐上].{0,4}素/, MOON = /(?:初一|十五).*素/;
export const PARTLY = new RegExp(`${DAWN.source}|${MOON.source}`);
/** 要注意的事裡，程式看得懂的幾種：他怎麼說、要跟模型怎麼講。排完怎麼檢查在 met.ts，認法要用這裡的 */
export const CARE = {
  veg: [new RegExp(`^(?!.*(?:${PARTLY.source})).*(?:素|蔬食)`), '每一餐都要有素的可以吃，寫出是哪一道；全是葷的店不要排'],
  dawn: [DAWN, '早餐要有素的可以吃，寫出是哪一道；午餐、晚餐照常'],
  moon: [MOON, '碰到農曆初一、十五那天，每一餐都要有素的；其他天照常'],
  walk: [/膝蓋|腳|腰(?!果)|行動不便|走路不方便|不太?能(?:走|久走|爬)|走不|爬不動|拐杖|懷孕|孕婦/, `一段路走 ${WALK} 分鐘以內，再遠就搭車；步道、樓梯多的地方寫清楚好不好走`],
  wheel: [/輪椅|推車|嬰兒車|行動不便/, '挑有坡道、電梯的，沒有就寫清楚；步道、樓梯多的地方不要排'],
  ride: [/暈車/, `一段車不要超過 ${RIDE_MAX / 60} 小時，要更久就分開坐`],
  boat: [/暈船/, '不要排遊船、賞鯨，非搭船不可就寫出要坐多久'],
  high: [/[懼怕]高/, '不要排天空步道、吊橋、摩天輪'],
  baby: [/懷孕|孕婦/, '不要排泡湯、浮潛和刺激的遊樂設施'],
  sick: [/過敏|不耐|乳糖|麩質/, '菜裡寫明有的、通常會有的（潤餅的花生粉、天婦羅的蝦、鍋貼的麵粉）都換掉；店家可以不加的，在 note 寫清楚要怎麼跟他說'],
} as const satisfies Record<string, [RegExp, string]>;
export const WHO = ['自己', '另一半', '朋友', '家人', '小孩', '長輩', '同事'], RIDE = ['大眾運輸', '開車', '租車', '機車', '包車'], BUDGET = ['省一點', '一般', '吃好住好'], LIKE = ['小吃美食', '自然風景', '老街古蹟', '逛街', '咖啡廳', '看展', '夜景', '海邊', '泡湯', '樂園'];

/** 「清水寺或金閣寺」有一個就好 */
export const either = (k: string): string[] => { const a = k.split(/\s*或(?:是|者)?\s*/).filter(Boolean); return a.length ? a : [k]; };

/** 收成乾淨的樣子。會跟著行程同步，別人送來的也要過這一關 */
export function trimBrief(x: unknown): Brief | undefined {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return; const b = x as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 24) : undefined), n = (v: unknown, max: number) => (Number.isInteger(v) && (v as number) > 0 && (v as number) <= max ? (v as number) : undefined);
  const l = (v: unknown, only?: string[]) => { const a = Array.isArray(v) ? [...new Set(v.map(s))].filter((y): y is string => !!y && (!only || only.includes(y))).slice(0, 10) : []; return a.length ? a : undefined; };
  const o: Brief = { days: n(b.days, 40), guess: b.guess === true || undefined, when: b.guess === true ? s(b.when) : undefined, people: n(b.people, 99), who: l(b.who, WHO), pace: typeof b.pace === 'string' && Object.hasOwn(PACE, b.pace) ? b.pace : undefined, from: s(b.from), ride: s(b.ride), budget: s(b.budget), like: l(b.like), must: l(b.must), care: l(b.care), fine: Array.isArray(b.fine) ? [...new Set(b.fine)].filter((x): x is string => typeof x === 'string' && !!x && x.length <= 200).slice(-60) : undefined };
  if (!o.fine?.length) delete o.fine;
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

/** 幾個人、跟誰：「3 個人，跟另一半，帶小孩」 */
function crowd({ people, who = [] }: Brief): string[] {
  const go = who.filter(x => ['另一半', '朋友', '家人', '同事'].includes(x)), bring = who.filter(x => ['小孩', '長輩'].includes(x));
  return [people === 1 || who.includes('自己') ? '一個人去' : people ? `${people} 個人` : '', go.length ? `跟${go.join('、')}` : '', bring.length ? `帶${bring.join('、')}` : ''].filter(Boolean);
}
/** 「預算 2 萬」「預算一個人五千」 */
export const purse = (s: string) => `預算${/^[\dA-Z$]/i.test(s) ? ' ' : ''}${s}`;
const said = (a: (string | false | 0 | undefined)[]) => a.filter((x): x is string => !!x);
/** 給人看的一串短句 */
export const facts = (b: Brief) => said([...crowd(b), b.pace && `步調${b.pace}`, b.from && `從${b.from}出發`, b.ride, b.budget && (b.budget === '一般' ? '預算一般' : BUDGET.includes(b.budget) ? b.budget : purse(b.budget)), b.like?.length && `想多排${b.like.join('、')}`, b.must?.length && `要有${b.must.join('、')}`, b.care?.join('、')]);
/** 給模型看的，每一條都講到要怎麼排 */
export const terms = (b: Brief) => said([
  crowd(b).join('，'), b.pace && `步調${b.pace}：${PACE[b.pace][1]}`,
  b.who?.includes('小孩') && `有小孩：一站不要超過一個半小時，中午前後留休息，晚上 ${LATE - 12} 點前結束，挑有廁所、推車走得動的`, b.who?.includes('長輩') && `有長輩：一段路走 ${WALK} 分鐘以內，再遠就搭車；少爬樓梯，寫出有沒有電梯；晚上 ${LATE - 12} 點前結束`,
  b.from && `從${b.from}出發，去程和回程寫進 transport`, b.ride && `在當地的交通：${b.ride}`, b.budget && `預算：${b.budget}`, b.like?.length && `想多排：${b.like.join('、')}`, b.must?.length && `他點名的，都要排進去：${b.must.join('、')}`, b.care?.length && `一定要注意：${b.care.join('、')}。餐廳和景點都要避開，或寫清楚怎麼處理`,
  ...Object.values(CARE).map(([hear, tell]) => { const a = b.care?.filter(x => hear.test(x)) ?? []; return a.length > 0 && `${a.join('、')}：${tell}`; }),
  b.fine?.length && `他看過、說這樣就好的，不用改：${b.fine.slice(-10).join('；')}`,
]);

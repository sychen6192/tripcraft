// 這趟的條件：幾個人、跟誰、步調。排之前問來的，跟著行程一起存、一起同步，每一輪都給模型看。
// app 自己加的，不在 skill 的契約裡：模型不能寫，不給檢核看，也不進分享頁和匯出檔（裡面可能有誰懷孕、誰膝蓋不好）。

/** 有這一塊就代表該問的問過了，空的也算 */
export interface Brief { /** 說好要幾天。排好之後看行程本身，不看這個 */ days?: number; /** 出發日是先幫他抓的，不是他說的 */ guess?: true; /** 他只說了大概：3 月、過年後 */ when?: string; people?: number; who?: string[]; pace?: string; from?: string; ride?: string; budget?: string; like?: string[]; /** 要注意的：吃素、膝蓋不好 */ care?: string[] }

/** 拿掉條件、查不到的記號、說好要排幾天、營業時間是哪裡查的，剩下的才是行程。給檢核看、給別人看的都先過這裡 */
export const bare = <T extends object>(t: T): T => { const { brief, doubt, goal, proof, ...rest } = t as T & Record<'brief' | 'doubt' | 'goal' | 'proof', unknown>; return rest as T; };

/** 步調：[畫面上寫的, 給模型看的]。小模型光看到「輕鬆」不知道要怎麼排，所以講到幾個點、幾點出門 */
export const PACE: Record<string, [string, string]> = {
  輕鬆: ['一天 2、3 站', '一天 2 到 3 個點，十點左右才出門，下午留一段空的，晚上不趕'],
  剛好: ['一天 3、4 站', '一天 3 到 4 個點，中間留時間坐下來吃喝'],
  緊湊: ['一天 5、6 站', '一天 5 到 6 個點，早上八點出門，晚上也排，路線不走回頭路'],
};
export const WHO = ['自己', '另一半', '朋友', '家人', '小孩', '長輩', '同事'], RIDE = ['大眾運輸', '開車', '租車', '機車', '包車'], BUDGET = ['省一點', '一般', '吃好住好'], LIKE = ['小吃美食', '自然風景', '老街古蹟', '逛街', '咖啡廳', '看展', '夜景', '海邊', '泡湯', '樂園'];

/** 收成乾淨的樣子。會跟著行程同步，別人送來的也要過這一關 */
export function trimBrief(x: unknown): Brief | undefined {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return; const b = x as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 24) : undefined), n = (v: unknown, max: number) => (Number.isInteger(v) && (v as number) > 0 && (v as number) <= max ? (v as number) : undefined);
  const l = (v: unknown, only?: string[]) => { const a = Array.isArray(v) ? [...new Set(v.map(s))].filter((y): y is string => !!y && (!only || only.includes(y))).slice(0, 10) : []; return a.length ? a : undefined; };
  const o: Brief = { days: n(b.days, 40), guess: b.guess === true || undefined, when: b.guess === true ? s(b.when) : undefined, people: n(b.people, 99), who: l(b.who, WHO), pace: typeof b.pace === 'string' && Object.hasOwn(PACE, b.pace) ? b.pace : undefined, from: s(b.from), ride: s(b.ride), budget: s(b.budget), like: l(b.like), care: l(b.care) };
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

/** 幾個人、跟誰：「3 個人，跟另一半，帶小孩」 */
function crowd({ people, who = [] }: Brief): string[] {
  const go = who.filter(x => ['另一半', '朋友', '家人', '同事'].includes(x)), bring = who.filter(x => ['小孩', '長輩'].includes(x));
  return [people === 1 || who.includes('自己') ? '一個人去' : people ? `${people} 個人` : '', go.length ? `跟${go.join('、')}` : '', bring.length ? `帶${bring.join('、')}` : ''].filter(Boolean);
}
const said = (a: (string | false | 0 | undefined)[]) => a.filter((x): x is string => !!x);
/** 給人看的一串短句 */
export const facts = (b: Brief) => said([...crowd(b), b.pace && `步調${b.pace}`, b.from && `從${b.from}出發`, b.ride, b.budget && (b.budget === '一般' ? '預算一般' : BUDGET.includes(b.budget) ? b.budget : `預算${b.budget}`), b.like?.length && `想多排${b.like.join('、')}`, b.care?.join('、')]);
/** 給模型看的，每一條都講到要怎麼排 */
export const terms = (b: Brief) => said([
  crowd(b).join('，'), b.pace && `步調${b.pace}：${PACE[b.pace][1]}`,
  b.who?.includes('小孩') && '有小孩：一站不要超過一個半小時，中午前後留休息，挑有廁所、推車走得動的', b.who?.includes('長輩') && '有長輩：少走路、少爬樓梯，寫出要走多久、有沒有電梯，晚上早點回去',
  b.from && `從${b.from}出發，去程和回程寫進 transport`, b.ride && `在當地的交通：${b.ride}`, b.budget && `預算：${b.budget}`, b.like?.length && `想多排：${b.like.join('、')}`, b.care?.length && `一定要注意：${b.care.join('、')}。餐廳和景點都要避開，或寫清楚怎麼處理`,
]);

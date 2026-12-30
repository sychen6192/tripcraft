// 客人的畫面出錯時，瀏覽器跟主機講錯在程式的哪一行（web/oops.ts 送、server/app.ts 記）。
// 行程和名字不能跟著出去，主機這邊也不能信送來的東西，所以兩邊都過這一份。
export interface Oops { /** 給客人的四碼代號，紀錄裡用它找 */ code: string; what: string; at: string[] }
/** 瀏覽器的錯誤訊息會引用當時的資料，例如 JSON 讀壞了會印出前幾個字。引號裡的只留像變數名稱的，英文以外的都拿掉 */
export const bald = (s: string) => s.slice(0, 2000).replace(/\?args\S*/, '').replace(/["'`][\s\S]*["'`]/, q => (/^(["'`])[\w$.[\]]{1,60}\1$/.test(q) ? q : '…')).replace(/[^\x21-\x7e…]+/g, ' ').trim().slice(0, 200);
/** 走到哪幾行。只認自己的檔案，瀏覽器的擴充功能出錯不是我們的事 */
export const lines = (stack: string) => [...stack.slice(0, 20_000).matchAll(/\/assets\/([\w.-]{1,60}\.js:\d{1,9}:\d{1,9})/g)].map(m => m[1]).slice(0, 6);
/** 送來的誰都能亂寫，不像的就不收 */
export function readOops(x: any): Oops | null {
  if (!/^[0-9A-F]{4}$/.test(x?.code) || typeof x.what !== 'string' || !Array.isArray(x.at)) return null;
  return { code: x.code, what: bald(x.what), at: lines(x.at.slice(0, 6).map((l: unknown) => '/assets/' + l).join('\n')) };
}

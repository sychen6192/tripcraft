// 測試裡的今天固定是這一刻。範例行程、節日、「出發前 15 天」都寫死在 2027 年 3 月前後，照真的日子跑，過了那幾天就會什麼都沒改也壞掉。
// npm test、瀏覽器測試都先載這一份，測試開起來的主機、分頁也是同一天；只換日期，時間照走，計時器照常。想看別天過不過：TODAY=2027-08-01T10:00+08:00 npm test
const env = process.env;
/** 跟真的差幾毫秒。第一個開起來的算好，後面的照用，才不會各差一點 */
export const ahead = +(env.TODAY_AHEAD ??= String(Date.parse(env.TODAY ?? '2027-01-02T10:00+08:00') - Date.now()));
/** 瀏覽器也拿這一段去跑，所以不能用到外面的東西 */
export const turn = (ahead: number) => {
  const Real = Date, now = Real.now.bind(Real); if ((Real as any).turned) return;
  Real.now = () => now() + ahead; const Today = new Proxy(Real, { construct: (T, a, N) => Reflect.construct(T, a.length ? a : [now() + ahead], N), apply: () => new Real(now() + ahead).toString() });
  Object.assign(Real, { turned: true }); Real.prototype.constructor = Today; globalThis.Date = Today;
};
turn(ahead); if (!env.NODE_OPTIONS?.includes(import.meta.url)) env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --import=${import.meta.url}`.trim();

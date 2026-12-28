// 出發前待辦的日期計算。只跑在 Node（build 時）；渲染歸 render.js。

var parse = require('./parse.js');

// startDateISO: 'YYYY-MM-DD'；items: [{item, leadDays, date, time, opens}]
// 從 date 那天往前數 leadDays 天，沒寫 date 就從出發日數。回程票和場次票的開賣日要從用的那天算，才不會早好幾天。
// 回傳依先後排好的 [{item, opens, deadline, time, before}]。time 是台灣時間 HH:MM，看不懂就是空字串；
// before 是出發前幾天（旅途中才要做的是負數）。
// opens 是「這天才開放」（高鐵早鳥開賣），沒寫就是「這天以前要辦完」——兩者講反了會害人撲空。
function computeReminders(startDateISO, items) {
  return (items || [])
    .map(function (it) {
      var deadline = parse.addDays(it.date || startDateISO, -it.leadDays), at = parse.parseStart(it.time);
      return {
        item: it.item, opens: !!it.opens, deadline: deadline, time: at === null ? '' : parse.clock(at),
        before: parse.daysBetween(deadline, startDateISO),
      };
    })
    .filter(function (r) { return r.item && r.deadline; })
    .sort(function (a, b) {
      var x = a.deadline + a.time, y = b.deadline + b.time;
      return x < y ? -1 : x > y ? 1 : 0;
    });
}

module.exports = { computeReminders: computeReminders };

// 出發前提醒：截止日計算。跑在 Node（build 時）與瀏覽器皆可。
// 渲染歸 render.js，這裡只算日期。

// startDateISO: 'YYYY-MM-DD'；items: [{item, leadDays}]
// 回傳依 deadline 升冪的 [{item, leadDays, deadline}]，deadline 為 'YYYY-MM-DD'。
// 用 UTC 做日期運算，避免本地時區造成前後偏一天。
function computeReminders(startDateISO, items) {
  return (items || [])
    .map(function (it) {
      var d = new Date(startDateISO + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() - it.leadDays);
      return { item: it.item, leadDays: it.leadDays, deadline: d.toISOString().slice(0, 10) };
    })
    .sort(function (a, b) {
      return a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : 0;
    });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { computeReminders: computeReminders };
}

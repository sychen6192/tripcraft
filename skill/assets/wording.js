// 用語檢查：抓模型順手寫出來的中國用語與簡體字。頁面給台灣人看，一個「打車」就出戲。
// 只收「在台灣幾乎不會這樣講」的詞；有歧義的（酒店、攻略、地鐵、大巴→大巴黎）不收，免得誤報店名地名。

var TERMS = {
  '視頻': '影片', '信息': '資訊', '軟件': '軟體', '網絡': '網路', '屏幕': '螢幕', '短信': '簡訊',
  '默認': '預設', '鏈接': '連結', '搜索': '搜尋', '二維碼': 'QR code', '充電寶': '行動電源', '移動支付': '行動支付',
  '打車': '叫車', '網約車': '叫車', '出租車': '計程車', '公交': '公車', '站台': '月台', '值機': '報到', '登機牌': '登機證',
  '早高峰': '早上尖峰', '晚高峰': '下班尖峰', '高峰期': '尖峰時段',
  '衛生間': '洗手間', '充值': '儲值', '人均消費': '每人平均', '自助遊': '自由行',
  '三文魚': '鮭魚', '金槍魚': '鮪魚', '冰激凌': '冰淇淋', '方便麵': '泡麵',
  '性價比': 'CP 值', '質量': '品質', '靠譜': '可靠', '貓膩': '內情', '酸奶': '優格', '西紅柿': '番茄',
};

// 簡體→繁體，一對一。刻意不收日文漢字也這樣寫的字（国、会、区、楼、灯、点、号、来、学、机），
// 「国際通」「港区」才不會被誤報。
var PAIRS = '这這们們时時说說对對开開关關东東车車门門间間问問题題现現业業务務员員图圖书書馆館网網页頁头頭买買卖賣'
  + '饭飯鱼魚鸡雞汤湯优優铁鐵发發价價费費钱錢购購银銀样樣还還边邊进進过過远遠连連运運达達选選递遞铺鋪镇鎮闻聞'
  + '际際陆陸阳陽阴陰队隊难難预預约約订訂厅廳厕廁营營园園岛島桥橋热熱电電话話个個为為从從让讓给給见見觉覺亲親'
  + '单單线線场場飞飛风風爱愛乐樂观觀龙龍历歷钟鐘';

function collectStrings(v, out) {
  if (typeof v === 'string') { if (!/^https?:\/\//.test(v)) out.push(v); }
  else if (Array.isArray(v)) v.forEach(function (x) { collectStrings(x, out); });
  else if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { collectStrings(v[k], out); });
  return out;
}

// 回 [{found, use}]，同一個詞只回一次
function checkWording(trip) {
  var text = collectStrings(trip, []).join('\n'), hits = [];
  Object.keys(TERMS).forEach(function (t) {
    if (text.indexOf(t) !== -1) hits.push({ found: t, use: TERMS[t] });
  });
  for (var i = 0; i < PAIRS.length; i += 2) {
    if (text.indexOf(PAIRS[i]) !== -1) hits.push({ found: PAIRS[i], use: PAIRS[i + 1] });
  }
  return hits;
}

module.exports = { checkWording: checkWording, TERMS: TERMS, PAIRS: PAIRS };

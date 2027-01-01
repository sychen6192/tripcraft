// 隱私權和使用條款。照這台實際的設定寫：沒開的功能、沒接的服務不會出現，換了服務也不用回來改字。
// 是給人看得懂的底稿，不是法律意見。要收費的話，退費、發票、消保法那些要自己補，見 README。
import { canSearch, config, isHome } from './config.ts';
import { KEEP } from './db.ts';
import { PAST } from './trips.ts';
import { esc, hrefOf, plain } from './page.ts';

/** 哪天開始適用。改了內容就換 */
const SINCE = '2027 年 1 月 2 日';
const on = config.login !== 'off', host = (u: string) => new URL(u.replace('{profile}', 'foot')).hostname;
/** 自己機器上的服務，資料沒有離開 */
export const near = (h: string) => isHome(h) || /\.(ts\.net|internal)$/.test(h);
const list = (...a: (string | false | undefined)[]) => `<ul>${a.filter(Boolean).map(x => `<li>${x}</li>`).join('')}</ul>`;
const who = config.owner ? esc(config.owner) : '';
const reach = hrefOf(config.reach) ? `<a href="${esc(hrefOf(config.reach))}">${esc(config.reach)}</a>` : esc(config.reach);
const ASK = reach ? `有問題就聯絡 ${reach}。` : '有問題就找給你這個網址的人。', RUN = who ? `這個網站由${who}經營。${ASK}` : `這是架在私人主機上的 TripCraft。${ASK}`;

const sheet = (title: string, body: string) => plain(`${title}・TripCraft`, `<p><a href="./">回 TripCraft</a></p><h1>${title}</h1><p class="dim">${SINCE}起適用</p>${body}`, 'body{max-width:680px;padding-block:20px 64px}h1{margin-top:24px;font-size:34px}h2{margin:36px 0 0;font-size:20px;line-height:1.3}ul{margin:10px 0 0;padding-left:1.3em}li+li{margin-top:8px}p>a:only-child{display:inline-flex;align-items:center;min-height:44px}');

function sentTo() {
  const llm = host(config.baseURL), asks = ([
    [config.nominatim, '地點名稱', '對照地圖'], [config.shops, '要去哪一帶', '抓那裡的店家清單'], [config.osrm, '每一站的座標', '查走路、開車要多久'], [config.weather && (config.weather.url ?? 'https://open-meteo.com'), '大概在哪一帶、哪幾天', '查天氣'], [config.rates, '幣別', '查匯率'],
  ] as const).flatMap(([u, what, why]) => (u && !near(host(u)) ? [`${what}送到 ${host(u)}，${why}`] : [])).concat(canSearch ? `行程裡的地點名稱、AI 想查的關鍵字送到${config.searxng ? '搜尋引擎' : ' Tavily'}，核對營業時間、有沒有在整修` : []);
  return list(
    `你打的字、目前的行程、這趟的條件（例如誰吃素、誰不能走太久），會交給 AI 模型。${on ? '用講的記帳時，還有帳上的名字和最近 12 筆。' : ''}${near(llm) ? '模型是自己架的，沒有交給別的公司。' : `模型在 ${llm}。`}`,
    asks.length > 0 && `查資料的時候：${asks.join('；')}。這些查詢不帶你的名字和信箱。`,
    `地圖的圖片是你的瀏覽器直接去拿的，提供的網站看得到你的 IP：國土測繪中心、日本國土地理院、${config.tiles ? host(config.tiles.url.replace(/\{\w+\}/g, 'x')) : 'OpenStreetMap'}。${on ? '分享出去的頁面還會用到 jsDelivr、unpkg 和 OpenFreeMap。' : ''}`,
    on && config.mail && !near(config.mail.host) && `登入信從 ${config.mail.host} 寄出，它看得到你的信箱。`,
    '你的資料存在這台主機上，上面這些服務有的在國外。',
    '不賣資料，不放廣告，也不用追蹤的工具。',
  );
}

export const privacyPage = () => sheet('隱私權', `<p>${RUN}</p>
<h2>存了什麼，拿來做什麼</h2>${list(
  on && `帳號：信箱和名字${config.google || config.line ? `。用 ${[config.google && 'Google', config.line && 'LINE'].filter(Boolean).join('、')} 登入的話還有大頭貼` : ''}。只拿來認出是你、寄登入信。`,
  on && '行程、你跟 AI 的對話、記的帳：讓你換裝置接著看，也能跟別人一起編。',
  on && `行程改過之後，之前的樣子也留著，一份行程最多 ${PAST} 份：改壞了換得回來。只有建立那份行程的人看得到，行程刪掉就一起刪。`,
  on && '登入狀態：瀏覽器裡登入用的 cookie，90 天沒來就失效。',
  on && '登入之後，用過的裝置也會留一份，沒有網路才打得開。借別人的電腦用，走之前按「登出」，那一份就會清掉；登入過期不會自己清。同一台換別的帳號登入也會清掉，還沒存上雲端的修改先收在那台裡，90 天內用原本的帳號登入會補上去，過了就刪掉。',
  `${on ? '沒登入的話，' : ''}行程、對話和帳只存在你的瀏覽器，Safari 一個禮拜沒打開可能會自己清掉。請 AI 排的時候，主機會收到那句話和目前的行程，寫好的回覆留一天，斷線了才接得回來。${config.tour ? '打開行程的時候，主機會收到每一站的名稱、位置和日期，看觀光署有沒有寫著暫停開放，看完不留。' : ''}`,
  `每天用了幾次 AI、用掉多少 token，拿來算上限和費用${on ? '，留一年。沒登入的人記的是 IP，隔天刪掉' : '。記的是 IP，隔天刪掉'}。`,
  '畫面壞掉的時候，瀏覽器會跟主機說錯在程式的哪一行、你用的是哪種瀏覽器，才修得到。不帶行程內容，也不記是誰。',
  on && '違反使用條款被停用的信箱，不然他馬上又能開一個。',
)}
<h2>會送到哪裡</h2>${sentTo()}
${on ? `<h2>誰看得到</h2>${list(
  '一起編輯的人：你的名字、整份行程、這趟的條件、大家的帳。你跟 AI 的對話、標成「自己的」帳，只有你看得到。',
  '拿到分享連結的人：只看得到行程。帳、對話、這趟的條件都不在裡面。',
  '管主機的人：資料存在他的主機上，他有辦法看到。',
)}
<h2>留多久</h2><p>留到你刪掉為止。主機每天備份一次${config.backupDir ? '，放在兩個地方，各' : '，'}只留最近 ${KEEP} 份，所以刪掉的東西會在備份裡多留一陣子。刪掉或退出的行程會留一個代號，一年多以後清掉，你別的裝置打開時才知道要跟著刪。帳號刪掉之後，當天用了幾次會記到隔天，記的是一串看不出信箱的代號。</p>
<h2>你可以</h2>${list(
  '查和改：行程、對話、帳打開就看得到，隨時能改。名字按右上角的頭像改。',
  '帶走：按右上角的頭像，再按「下載我的資料」，會拿到一個檔案，裡面有你的行程、對話和帳，之後也匯得回來。',
  '刪掉：按右上角的頭像，再按「刪除帳號」。跟別人一起編的行程會留給他們；帳上提到你的地方也會留著名字，不然別人算不出誰欠誰。',
  '登出別台：手機掉了，在別台登入後按右上角的頭像，再按「登出所有裝置」。已經存在那支手機裡的行程刪不到。',
  `登不進來要查、要刪，或想請我們停止使用你的資料：${reach ? `聯絡 ${reach}` : '找給你這個網址的人'}。`,
  config.login === 'optional' && '不給信箱：不登入也能排行程，只是不能換裝置接著看，也不能分享和一起編輯。',
)}` : ''}`);

export const termsPage = () => sheet('使用條款', `<p>${RUN}</p>
<h2>這是什麼</h2><p>TripCraft 用 AI 幫你排行程。它不賣票、不代訂，也不是旅行社。</p>
<h2>AI 會寫錯</h2><p>營業時間、票價、班次、簽證規定都可能過時或寫錯。出發前請向店家或官方再確認一次，標著「查不到」的地方尤其要。照著走而撲空或多花的錢，要自己承擔；法律規定不能免除的責任不在此限。</p>
${on ? '<h2>帳號</h2><p>收得到登入信的人就能登入，請顧好你的信箱。</p>\n' : ''}${config.dailyLimit ? `<h2>一天的上限</h2><p>每人每天最多請 AI ${config.dailyLimit} 次${config.dailyTotal || config.dailyTokens ? '，整個網站加起來也有上限' : ''}。用完了就等隔天，自己改行程、記帳不受影響。</p>\n` : ''}<h2>你的內容</h2><p>行程、對話和帳都是你的，我們只用來提供你在用的功能。</p>
<h2>請不要</h2>${list('用程式大量呼叫，讓別人排不到。', '放違法、或侵犯別人權利的內容。', '想辦法看別人的行程、進別人的帳號。')}<p>有這些情況，帳號可能會被停用，分享的連結也會收回。${on && reach ? '看到別人分享的頁面有問題，按那一頁最下面的「檢舉這一頁」。' : ''}</p>
<h2>服務會變</h2><p>功能可能調整、暫停或結束。重要的行程請下載一份留著。這兩頁改過的話，最上面的日期會跟著換。</p>
<h2>用到的開放原始碼</h2><p><a href="./licenses.txt">套件名稱和授權</a></p>`);

// 行程和對話裡寫給人看的句子，出手前先過這一關。做法和用語對照取自 speak-human-tw（說人話，MIT，© 2026 Raymond Hou）：先保事實，再去 AI 味。
// 三件事：把中國用語、簡體字、半形標點換掉（tw），認出空話（empty），再請模型把有空話的句子重寫（polish）。
// 名字、時間、價格、網址一律不動。規則改了跑 npm test；提示詞改了，拿真的模型跑 npm run try。
import type { Op, Trip, Turn } from './trip.ts';

// —— 數字 ——
const CN = '零一二三四五六七八九';
/** 兩位數以內的數字，國字也算。給正規式用 */
export const COUNT = '(\\d{1,2}|[一二兩三四五六七八九十]{1,3})';
/** 「12」「十二」「兩」都是數字。看不懂是 NaN */
export const count = (s: string) => { if (/^\d+$/.test(s)) return +s; const x = s.replace('兩', '二'), i = x.indexOf('十'), a = i < 0 ? '' : x.slice(0, i), b = x.slice(i + 1); return a.length > 1 || b.length > 1 ? NaN : (i < 0 ? 0 : a ? CN.indexOf(a) * 10 : 10) + (b ? CN.indexOf(b) : 0); };

// —— 用字 ——
/** 台灣不會寫的簡體字，一對一換得回來的才收（對照取自 OpenCC，Apache-2.0）。小模型寫著寫著常會漏幾個出來 */
const SIMP = '国为这个来会时学说们发对长过业经门动进区开产军还种现机体与当两实关从内没将员东头间无见战点场数样问万级应资务气汉总电声设义统处马儿领队计别权话报给变书华议称决张导术结师达题条规县风运组听济党论强黄选记却职号类传带农边据联广质阳难历专认车举线团备争众连调转该尔让较际亲单红价约亚则属积图极装许参观鱼办复远构随势热网语铁断爱纪况证编满觉双乐标确织项飞节龙响药轻击请离显罗营视护创兴虽费试宝识维宫环乡责严桥仅胜杀围态杨负层须续状银终钱赛独细冲获习医尽脸弹楼艺陆协镇检写苏验紧劳户优财养适陈卫伤绝阶刘刚亿闻审压监敌兰温园树词岛预继执谁惊画辑剑谈礼愿乱讲临挥欧叶简担岁荆贵辖帮块额错剧欢够孙阵销坚练脚读测吴宁换异顾顺鲜败货矿归买险评吗厂遗笔输渐顶训录毕献爷纳钟脑饭扩齐赶诉诗础届静盘卖湾减灵杂泽侧庆妈馆补旧轮妇载怀软枪墙恶顿稳诸绿荣针宽库罢谢页拥圣戏奖币圆烧讨烟误疗闭脱寻岗丽横驻纸夺灯坏丝径购阴择宪鲁庙舰课奥虚隐粮络摇潜庄厅赵访韦吨扬纵纷贸汇灭仪缓盖迹释润岭虑钢码坛损税综伦挂韩竞乌铺脉纯谋剂谓频壮骑鸡虫绍铜摆签缩废订绩盐萨贴触莲抢闹纺讯誉梦峡残闪贼倾贫麦诺泪辈镜贡缘贝骂饮奋跃赞启阁劲晋锋沟胆凭闯汤迁叹储贯彻凤辽赏询毁净弃亩伟览龄绕浓绪蓝荡阅鸿惯鸟辞穷键递隶厉闲袭灾涨湿郑译邓肠诏册锅阔趋锦颜悬诚晓蒋摄罚辆腾绘扑颁违贷饰滚迟辅烦盗凉冈驾肃抚炼纲忧扫暂渔宾寿猪邻劝践顷赋莱拟贤愤轰陕腊犹辉颇浅丧惨驱涂牵详纤档岂绣吓赖卢颗邮凯帅锁帐胶壳脏弯挡筹肿债贾谱夹尘钻丛贺扰锡炉纹亏鉴齿兽碍辩拨恒励鸣偿拦胁纽烂尝艰乔轴喷轨畅雾丢窝洁飘肤砖赢挤狮诊篮唤侠枢栏纠链恋惧笼弥叙剥骗猎俩缝携滩祸驰狱纬踪浑绳颈遥忆阀逻恼贪疯侦鹰驶斩鹤赐闷轿辐伪抛侨饱吕玛碱冯仓钦庞祯舱坝艳聪瑶谦卧猫衔苍浆铸惩迈锐颤滨饿缠怜撑肾胀谨鹅镑兑贞诞禀饼狭赔绵诱顽摊账鸭虾馒饺卤鲑鲷鳗馄饨馅酱焖烩鲍鲨蛎粤厕厨妆娱悦钥铃缆泻崭巅蝉萤鹭鸥鲸闸驿缤绚缀耸慑赁贩谒伞袜裤鲫鱿鳕锣垫枣蚕柠芦荞糁饵馍酿骏鹦鹉鸽龟坞窑珑璎玺';
const TRAD = '國為這個來會時學說們發對長過業經門動進區開產軍還種現機體與當兩實關從內沒將員東頭間無見戰點場數樣問萬級應資務氣漢總電聲設義統處馬兒領隊計別權話報給變書華議稱決張導術結師達題條規縣風運組聽濟黨論強黃選記卻職號類傳帶農邊據聯廣質陽難歷專認車舉線團備爭眾連調轉該爾讓較際親單紅價約亞則屬積圖極裝許參觀魚辦復遠構隨勢熱網語鐵斷愛紀況證編滿覺雙樂標確織項飛節龍響藥輕擊請離顯羅營視護創興雖費試寶識維宮環鄉責嚴橋僅勝殺圍態楊負層須續狀銀終錢賽獨細沖獲習醫盡臉彈樓藝陸協鎮檢寫蘇驗緊勞戶優財養適陳衛傷絕階劉剛億聞審壓監敵蘭溫園樹詞島預繼執誰驚畫輯劍談禮願亂講臨揮歐葉簡擔歲荊貴轄幫塊額錯劇歡夠孫陣銷堅練腳讀測吳寧換異顧順鮮敗貨礦歸買險評嗎廠遺筆輸漸頂訓錄畢獻爺納鐘腦飯擴齊趕訴詩礎屆靜盤賣灣減靈雜澤側慶媽館補舊輪婦載懷軟槍牆惡頓穩諸綠榮針寬庫罷謝頁擁聖戲獎幣圓燒討煙誤療閉脫尋崗麗橫駐紙奪燈壞絲徑購陰擇憲魯廟艦課奧虛隱糧絡搖潛莊廳趙訪韋噸揚縱紛貿匯滅儀緩蓋跡釋潤嶺慮鋼碼壇損稅綜倫掛韓競烏鋪脈純謀劑謂頻壯騎雞蟲紹銅擺簽縮廢訂績鹽薩貼觸蓮搶鬧紡訊譽夢峽殘閃賊傾貧麥諾淚輩鏡貢緣貝罵飲奮躍讚啟閣勁晉鋒溝膽憑闖湯遷嘆儲貫徹鳳遼賞詢毀淨棄畝偉覽齡繞濃緒藍蕩閱鴻慣鳥辭窮鍵遞隸厲閒襲災漲濕鄭譯鄧腸詔冊鍋闊趨錦顏懸誠曉蔣攝罰輛騰繪撲頒違貸飾滾遲輔煩盜涼岡駕肅撫煉綱憂掃暫漁賓壽豬鄰勸踐頃賦萊擬賢憤轟陝臘猶輝頗淺喪慘驅塗牽詳纖檔豈繡嚇賴盧顆郵凱帥鎖帳膠殼髒彎擋籌腫債賈譜夾塵鑽叢賀擾錫爐紋虧鑑齒獸礙辯撥恆勵鳴償攔脅紐爛嚐艱喬軸噴軌暢霧丟窩潔飄膚磚贏擠獅診籃喚俠樞欄糾鏈戀懼籠彌敘剝騙獵倆縫攜灘禍馳獄緯蹤渾繩頸遙憶閥邏惱貪瘋偵鷹駛斬鶴賜悶轎輻偽拋僑飽呂瑪鹼馮倉欽龐禎艙壩艷聰瑤謙臥貓銜蒼漿鑄懲邁銳顫濱餓纏憐撐腎脹謹鵝鎊兌貞誕稟餅狹賠綿誘頑攤帳鴨蝦饅餃滷鮭鯛鰻餛飩餡醬燜燴鮑鯊蠣粵廁廚妝娛悅鑰鈴纜瀉嶄巔蟬螢鷺鷗鯨閘驛繽絢綴聳懾賃販謁傘襪褲鯽魷鱈鑼墊棗蠶檸蘆蕎糝餌饃釀駿鸚鵡鴿龜塢窯瓏瓔璽';
const MAP = new Map([...SIMP].map((c, i) => [c, [...TRAD][i]]));
/** 一個字對好幾個的，看前後文才知道。整句真的有簡體字時才動，本來就是繁體的句子不要碰。這裡寫的是上面換過之後的樣子 */
const CONTEXT: [RegExp, string][] = [
  [/(?<![皇天太王影歌])后(?![土里豐冠])/g, '後'], [/(?<=[這那哪城店家園屋心夜手院館場巷車廳山海市區鎮街村])里(?![程長民])|里(?=[面頭])/g, '裡'], [/几/g, '幾'], [/于/g, '於'], [/云/g, '雲'], [/合并/g, '合併'], [/并/g, '並'], [/仿佛/g, '彷彿'],
  [/頭發/g, '頭髮'], [/理發(?=[店廳師])/g, '理髮'], [/(?<=[拉湯肉泡意仔涼龍麥沾炒乾油])面(?![積對向前臨部板貌子])|面(?=[包粉店館線條攤])/g, '麵'], [/干(?=[淨燥])|(?<=[餅肉豆果])干/g, '乾'], [/台風/g, '颱風'], [/咸(?=[粥蛋酥水豬肉味魚])/g, '鹹'],
  [/關系/g, '關係'], [/聯系/g, '聯絡'], [/(?<=[輕放肉])松|松(?=[餅軟])/g, '鬆'], [/剩余/g, '剩餘'], [/制(?=[作造])|(?<=[自工特秘])制/g, '製'], [/復(?=[雜製])|(?<=重)復/g, '複'], [/(?<=[日農])歷/g, '曆'],
  [/盡(?=[量早快管])/g, '儘'], [/沖(?=[浪突擊])/g, '衝'], [/准(?=[備時確])|(?<=[標精])准/g, '準'], [/采(?=[購買摘])/g, '採'], [/(?<=飯)團/g, '糰'], [/(?<=[旅郊春])游|游(?=[客覽樂玩記])/g, '遊'],
  [/心髒/g, '心臟'], [/嚐試/g, '嘗試'], [/(?<=[蛋花春])卷/g, '捲'], [/范(?=圍)|(?<=[示規模])范/g, '範'], [/丰(?=[富盛收滿])/g, '豐'], [/朴(?=[素實])/g, '樸'], [/(?<=建)筑|筑(?=物)/g, '築'], [/(?<=[計規策])划/g, '劃'], [/(?<=[象特])征/g, '徵'], [/(?<=[防日曝])晒/g, '曬'],
];
/** 中國用語 → 台灣用語。只收換了一定對的；「水平」「支持」「通過」這種要看上下文的，交給提示詞去管 */
const TERMS: [RegExp, string][] = [
  [/(?<=[什怎這那多])么/g, '麼'], [/短視頻/g, '短影片'], [/視頻通話/g, '視訊通話'], [/視頻/g, '影片'], [/高質量/g, '高品質'], [/質量/g, '品質'], [/信息/g, '資訊'], [/網絡/g, '網路'], [/軟件/g, '軟體'], [/硬件/g, '硬體'], [/屏幕/g, '螢幕'], [/默認/g, '預設'], [/人工智能/g, '人工智慧'], [/智能手機/g, '智慧型手機'],
  [/性價比/g, 'CP 值'], [/(?<!滴滴)打車(?![窗門身])/g, '叫車'], [/出租車/g, '計程車'], [/公交車?站/g, '公車站'], [/公交車?/g, '公車'], [/堵車/g, '塞車'], [/早高峰/g, '早上尖峰'], [/晚高峰/g, '傍晚尖峰'], [/高峰期/g, '尖峰時段'], [/自駕遊(?![玩客])/g, '自駕'], [/大巴車?(?!黎)/g, '遊覽車'],
  [/充電寶/g, '行動電源'], [/二維碼/g, 'QR code'], [/短信/g, '簡訊'], [/移動支付/g, '行動支付'], [/方便面|方便麵/g, '泡麵'], [/三文魚/g, '鮭魚'], [/西紅柿/g, '番茄'], [/菠蘿(?!麵?包|油)/g, '鳳梨'], [/酸奶/g, '優格'], [/(?<!美團)外賣/g, '外送'], [/衛生間/g, '洗手間'], [/(?<!風)景區/g, '景點'],
  [/立馬/g, '馬上'], [/靠譜/g, '可靠'], [/接地氣/g, '親切'], [/小夥伴們?/g, '朋友'], [/(入住|回到?|返回|訂|住|這[間家]|[一哪][間家])酒店/g, '$1飯店'], [/周(?=[一二三四五六日末])/g, '週'],
];
const re = (s: string) => new RegExp(s.replaceAll('@', '\\u3400-\\u9fff'), 'g');
/** 中文句子裡的半形標點換成全形，破折號換成逗號。英文、數字、時間裡的不動 */
const MARKS: [RegExp, string][] = [
  [re('(?<=[@）」』》〉])\\s*,\\s*(?=[@「『《〈（\\dA-Za-z])'), '，'], [re('(?<=[\\dA-Za-z%])\\s*,\\s*(?=[@「『《〈])'), '，'], [re('(?<=[@）」』])\\s*:\\s*(?=[@「『《\\dA-Z])'), '：'], [re('(?<=[@）」』\\d])\\s*;\\s*(?=[@「『\\d])'), '；'],
  [re('(?<=[@）」』])!+(?=$|\\s|[@「『）])'), '！'], [re('(?<=[@）」』])\\?+(?=$|\\s|[@「『）])'), '？'], [re('(?<=[@）」』])\\.{3,}'), '⋯⋯'], [re('(?<=[@）」』])\\.(?=$|\\s|[@「『])'), '。'],
  [re('\\(([^()]*[@][^()]*)\\)'), '（$1）'], [re('“([^“”]*[@][^“”]*)”'), '「$1」'], [re('(?<=[@）」』\\d])\\s*(?:—+|–{2,}|-{2,})\\s*(?=[@「『])'), '，'],
];
const EMOJI = /(?![©®™‼⁉ℹ\u2190-\u21ff\u25a0-\u25ff])\p{Extended_Pictographic}[\ufe0f\u200d\u{1f3fb}-\u{1f3ff}\p{Extended_Pictographic}]*|[\u{1f1e6}-\u{1f1ff}]{2}/gu;
/** 簡體字換成繁體。有假名的是日文，不碰 */
export function trad(s: string): string {
  if (/[\u3041-\u30fa]/.test(s) || ![...s].some(c => MAP.has(c))) return s;
  return CONTEXT.reduce((t, [a, b]) => t.replace(a, b), [...s].map(c => MAP.get(c) ?? c).join(''));
}
/** 一段給人看的文字：台灣用字、全形標點、不要表情符號。網址原封不動 */
export function tw(s: string): string {
  const bare = s.replace(/[^\S\n]*➡\ufe0f?[^\S\n]*/g, ' → ').replace(EMOJI, ''), clean = bare === s ? s : bare.replace(/([^\S\n])[^\S\n]+/g, '$1').replace(/^[^\S\n]+(?=\S)(?![-*])|[^\S\n]+$/gm, '');
  return clean.split(/(https?:\/\/[^\s）」]+)/).map((x, i) => (i % 2 ? x : [...TERMS, ...MARKS].reduce((t, [a, b]) => t.replace(a, b), trad(x)))).join('');
}
/** 對話開頭的客套話：答應一聲、稱讚、預告。「沒問題」「當然可以」有時就是答案，後面接著說他做了什麼才拿掉；預告裡有講到內容的也留著 */
const HI = new RegExp('^(?:\\s*(?:' + [
  '(?:好的|收到|了解)[，！。～~]+', '(?:沒問題|當然可以|當然)[，！。～~]+(?=\\s*(?:我(?:已經|已|就|會|先|來|把|幫|替|馬上)|以下|這就|馬上|已經(?:幫|把|為|替|改|排|換|加|調)))',
  '太[棒好讚]了[，！。～~]+(?:[^，。！？\\n]{0,16}是(?:一?個)?(?:很|非常|超)?(?:棒|好|不錯|完美|理想)的?(?:選擇|主意|想法|目的地|地方|決定)[，！。～~]+)?', '(?:這是(?:一?個)?)?(?:很)?好問題[，！。]+',
  '(?:以下|這)(?:就)?是我?(?:[為幫替][你您]|[你您]的)[^，。！？：\\n]{0,24}(?:行程|規劃|安排|計畫|旅程|版本|建議|重點|內容)(?:表|如下)?(?:[！。：～~]+|，(?=希望|祝))',
  '[根依照按][據照]?[你您](?:的|提供的|給的)(?:需求|條件|要求|喜好|想法|偏好)，?我?(?:已經|已)?[為幫替][你您](?:安排|規劃|設計|整理|準備|排)(?:了|好了?|出)?(?:(?:以下|下面|這|一)[^，。！？：\\n]{0,20}|[^，。！？：\\n]{0,12}天[^，。！？：\\n]{0,8})(?:行程|規劃|安排|計畫|旅程|版本)(?:表|如下)?[！。：～~]+',
].join('|') + '))+\\s*');
/** 對話收尾的客套話，整句拿掉 */
const BYE = /(?<=^|[。！？!?\n])[^\S\n]*(?:祝(?:你|您|大家|兩位)?[^。！？!?\n]{0,24}(?:愉快|順利|開心|平安|回憶)|希望(?:這|能|對|你|您)[^。！？!?\n]{0,30}(?:幫助|喜歡|愉快|開心|回憶)|期待(?:你|您)[^。！？!?\n]{0,24}(?:旅程|旅行|旅途|之旅)|(?:如果)?(?:你|您)?(?:還)?有(?:任何|其他|什麼)[^。！？!?\n]{0,16}(?:問題|需要|需求|想法|想調整)[^。！？!?\n]{0,24}(?:說|我|問|提出|詢問)|(?:隨時)[^。！？!?\n]{0,12}(?:告訴我|跟我說|問我|找我))[^。！？!?\n]{0,6}[。！？!?～~]*/g;
export const chat = (s: string) => { const t = tw(s); return t.replace(HI, '').replace(BYE, '').replace(/\n{3,}/g, '\n\n').trim() || t.trim(); };

// —— 空話 ——
/** 跟模型說不准寫的。排行程和重寫的提示詞都用這一串，下面的 EMPTY 要抓得到裡面每一個 */
export const CLICHE = '必訪、不容錯過、流連忘返、充滿⋯⋯氣息、感受⋯⋯魅力、完美結合、絕佳去處、不僅⋯⋯更⋯⋯、⋯⋯之旅、歷史悠久、令人難忘、值得一提的是、這意味著、深受⋯⋯喜愛、廣受好評、展現了⋯⋯、體現了⋯⋯、一探究竟、盡收眼底、一覽無遺、心曠神怡、古色古香、大快朵頤、細細品味、別有一番風味、新舊交融、為⋯⋯揭開序幕、增添色彩、靈魂所在、打卡聖地';
/** 換到哪個景點都說得通的話。有這種句子就請模型重寫 */
const EMPTY: RegExp[] = [
  /必[訪遊去逛]|不[容可]錯過|不能錯過|千萬別錯過|絕對值得|值得一[遊去訪看]|流連忘返|美不勝收|目不暇給|應有盡有|名不虛傳|歷久不衰|遠近馳名|聞名遐邇|享譽(?:全球|國際|盛名)|首屈一指|當之無愧/g,
  /(?:充滿|瀰漫|散發|洋溢|蘊含|承載|見證)(?:著|了)?[^，。；！？\n]{0,14}(?:氣息|氛圍|風情|魅力|韻味|記憶|風華|歲月|故事|活力|歷史|文化)/g,
  /(?:感受|體驗|體會|領略|沉浸[於在]?|探索|品味)(?:到|著)?[^，。；！？\n]{0,14}(?:氣息|氛圍|風情|魅力|韻味|底蘊|之美|脈動|溫度|風土人情|人文風貌|在地文化|當地文化|文化內涵|日常風景)/g,
  /(?:獨特|濃厚|濃濃|深厚|獨一無二|無與倫比|令人(?:難忘|驚豔|讚嘆|陶醉|心動)|難以忘懷|難忘)的?(?:的)?[^，。；！？\n]{0,6}(?:氣息|氛圍|風情|魅力|韻味|體驗|回憶|風景|美景|時光|旅程|底蘊|文化|感受)/g,
  /完美(?:的)?(?:結合|融合|體驗|詮釋|呈現|句點|收尾|結束|選擇|組合)|(?:絕佳|最佳|理想|不二)(?:的)?(?:選擇|去處|地點|之選|景點|體驗|場所)|好去處|不二之選/g,
  /不[僅只](?:僅|是)?[^。！？\n]{1,30}[，,]?(?:更|還能|也能|同時)|無論[^。！？\n]{1,24}都(?:能|可以|適合|會)|既[^，。！？\n]{1,14}又[^，。！？\n]{1,14}/g,
  /(?:文化|歷史|美食|味蕾|視覺|心靈|知性|感官|時光|深度)(?:的)?(?:之旅|饗宴|盛宴|洗禮|旅程)|時光(?:隧道|倒流|機)|穿越時[空光]|彷彿(?:置身|回到|穿越)|(?:畫|劃)下(?:完美|圓滿|美好)?(?:的)?句點|放鬆身心|洗滌心靈|身心靈/g,
  /(?:知名|著名|熱門|人氣)(?:的)?(?:景點|地標|打卡(?:點|地|景點|勝地))|打卡[聖勝]地|歷史悠久|底蘊深厚|人文薈萃|別具(?:一格|特色|風味)|獨具(?:特色|匠心)|各具特色|豐富多[彩元樣]|多元(?:豐富|文化)|生態豐富/g,
  /讓(?:你|您|人|旅客|遊客)[^，。；！？\n]{0,10}(?:難忘|驚豔|驚艷|放鬆|陶醉|感動|忘卻|回味|著迷)|留下(?:美好|深刻|難忘)|一(?:次|站)滿足|(?:盡情|好好)享受|享受[^，。；！？\n]{0,8}(?:時光|氛圍|寧靜|悠閒)|令人(?:難忘|驚豔|讚嘆|陶醉|心動)/g,
  /值得一提的是|這(?:也|就)?意味著|[深廣備]受[^，。；！？\n]{0,14}(?:喜愛|歡迎|青睞|好評)|(?:展現|體現)(?:了|出)(?![^，。；！？\n]*\d)|增添了?[^，。；！？\n]{0,8}色彩|靈魂所在|(?<!因)為(?!期)[^，。；！？\n\d]{1,16}揭開序幕/g,
  /一探究竟|盡收眼底|一覽無[遺餘]|心曠神怡|古色古香|大快朵頤|細細品味|別有一番(?:風味|滋味|風情|韻味)|新舊(?:交融|融合|交織)/g,
];
/** 拿掉之後，後面那句還是好好的 */
const LEAD = /(?:值得一提的是|這(?:也|就)?意味著)[，：]?/g;
/** 句子裡有哪些空話 */
export const empty = (s: string): string[] => [...new Set(EMPTY.flatMap(r => s.match(r) ?? []))];

// —— 潤稿 ——
/** 行程裡寫給人看的欄位。名字、時間、價格、營業時間不在這裡 */
const PROSE = new Set(['review', 'theme', 'summary', 'note', 'tips', 'reason', 'alerts', 'entry', 'payment', 'ticketTip', 'seasonal', 'packing', 'item', 'label', 'apps']);
/** 一兩個詞的，照樣換成台灣的說法。「打車」不換的話，地圖也認不得是開車 */
const WORDS = new Set(['mode']);
/** 必填的，太空也不能整格拿掉 */
const KEEP = new Set(['theme', 'item', 'label']);
const RAW = new Set(['url', 'photo', 'photoCredit', 'code', 'phone', 'kind', 'period', 'date', 'timezone']);
/** 模型寫的一塊行程：句子照上面的規則整理，名字和營業時間只換簡體字 */
export function neat(v: unknown, key = ''): unknown {
  // 車票的「台北—台南」是起訖，不是破折號
  if (typeof v === 'string') return RAW.has(key) ? v : WORDS.has(key) || (PROSE.has(key) && !(key === 'label' && /^[^—]+—[^—]+$/.test(v))) ? tw(v) : trad(v).replace(/周(?=[一二三四五六日末])/g, '週');
  if (Array.isArray(v)) return v.map(x => neat(x, key));
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, neat(x, k)])) : v;
}

type Path = (string | number)[];
interface Line { /** 哪一塊：第幾天，或 preTrip 這種區塊名 */ block: number | string; path: Path; key: string; about: string; text: string }
function lines(t: Trip | null): Line[] {
  const out: Line[] = [];
  const walk = (block: Line['block'], v: any, path: Path, key: string, about: string) => {
    if (typeof v === 'string') { if (PROSE.has(key)) out.push({ block, path, key, about, text: v }); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(block, x, [...path, i], key, about));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(block, x, [...path, k], k, v.name ?? v.place ?? v.area ?? v.label ?? about);
  };
  t?.days.forEach((d, i) => walk(i + 1, d, [], '', `第 ${i + 1} 天`));
  for (const k of ['preTrip', 'transport', 'hotelAreas', 'budget', 'reminders', 'tips']) if (t?.[k]) walk(k, t[k], [], k, '');
  return out;
}
/** 整份行程裡還有哪些句子是空話 */
export const hollow = (t: Trip | null) => [t?.title ?? '', ...lines(t).map(l => l.text)].filter(s => empty(s).length);
/** 最樸素的標題：台南 3 天 2 夜 */
export const titled = (where: string, days?: number) => where + (days ? ` ${days} 天${days > 1 ? ` ${days - 1} 夜` : ''}` : '');
const LONG = new RegExp(`(?<!第\\s*)(?<![\\d一二兩三四五六七八九十])\\s*${COUNT}\\s*天(?:\\s*${COUNT}\\s*夜)?`);
/** 天數變了，標題裡的「10 天 9 夜」跟著換。本來寫的就不是那個天數，就是他自己取的名字，不動 */
export const retitle = (title: string, was: number, now: number) => title.replace(LONG, (all, d, n) => (count(d) !== was || (n && count(n) !== was - 1) ? all : n ? titled('', now) : ` ${now} 天`)).trim();
const nums = (s: string): string[] => s.match(/\d+(?:[.,:]\d+)*/g) ?? [], han = (s: string) => [...s].filter(c => /[\u3400-\u9fff]/.test(c)), bare = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '');
/** 重寫的句子能不能用。數字一個不能少也不能多，引號裡的要在，不能越寫越長，講的要是同一件事，也不能換成另一句空話 */
function fair(l: Line, raw: string): string | null {
  const now = tw(raw).replace(/^（[^）]*）\s*/, '').replace(/^「([^「」]*)」$/, '$1').trim(), a = nums(l.text), b = nums(now), cs = han(now), had = new Set(l.text + l.about);
  if (cs.length < 3 || now.length > l.text.length * 1.4 + 8 || empty(now).length) return null;
  if (a.some(x => !b.includes(x)) || b.some(x => !a.includes(x)) || (l.text.match(/「[^」]+」/g) ?? []).some(q => !now.includes(q))) return null;
  return cs.filter(c => had.has(c)).length >= cs.length * 0.35 ? now : null;
}
/** 空話拿掉之後還講到別的事：有數字、講得到什麼風景，或還剩好幾個字 */
const solid = (s: string) => nums(s).length > 0 || /盡收眼底|一覽無/.test(s) || han(EMPTY.reduce((x, r) => x.replace(r, ''), s)).filter(c => !'的是在了讓人你您這裡此處地方景點一個可以能'.includes(c)).length >= 7;
/** 模型沒改好時的退路：空話那幾小句拿掉，剩下的留著。整句都是空話就回空字串；空話跟事實寫在同一小句、拆不開，就回 null（不動） */
export function drop(s: string): string | null {
  const now = s.replace(LEAD, ''), parts = now.split(/(?<=[，。；！？])/), dull = parts.filter(p => empty(p).length), same = now === s ? null : now;
  if (!dull.length || dull.some(solid)) return same;
  const t = parts.filter(p => !dull.includes(p)).join('').replace(/[，；]$/, '').replace(/^(?:不僅|不只|而且|更|也|還)/, '');
  return han(t).length >= 6 ? t : solid(now) ? same : han(t).length >= 3 ? t : '';
}
export const polishPrompt = (list: { about: string; text: string }[]) => `下面是旅遊行程裡的句子，寫得太空。把每一句改成懂玩的朋友會跟你說的話。

- 店名、地名、數字、時間、價格照抄，一個字都不要改。原句沒有的事不要加。
- 拿掉空話：${CLICHE}。剩下的事實站得住就好，句子變短沒關係。
- 講看得到、吃得到、會遇到的事。整句都是空話、改不出東西，就只回「略」。
- 台灣用語、全形標點，不用破折號、驚嘆號、表情符號。

一行一句，格式是「編號. 改好的句子」，不要寫別的。

${list.map((l, i) => `${i + 1}. ${l.about ? `（${l.about}）` : ''}${l.text}`).join('\n')}`;

/** 這一輪新寫的句子裡有空話，就請模型只重寫那幾句，查過沒改壞才換上去；標題只有幾個字，直接換成地點和天數。他自己打的字、原本就在行程裡的不碰。回傳改了幾句 */
export async function polish(turn: Turn, ask: (prompt: string) => Promise<string>, out: { op(op: Op): void; status(s: string): void }, aborted = () => false): Promise<number> {
  const was = new Set(lines(turn.start).map(l => l.text)), said = bare(turn.heard), t = turn.trip, title = t?.title ?? ''; let n = 0;
  if (!t || aborted()) return 0;
  // 他有講到標題的話，就照他要的
  if (t.destination && t.days.length && title !== turn.start?.title && empty(title).length && !said.includes(bare(title)) && !/標題|名稱|取名/.test(turn.heard)) { const op: Op = { set: 'title', value: titled(t.destination, Math.max(turn.expect, t.days.length)) }; if (turn.apply(op)) { out.op(op); n++; } }
  const bad = lines(turn.trip).filter(l => empty(l.text).length && !was.has(l.text) && !said.includes(bare(l.text))).slice(0, 30); if (!bad.length) return n;
  out.status(`有 ${bad.length} 句寫得太空，正在重寫`);
  const got = new Map<number, string>(); try { for (const m of (await ask(polishPrompt(bad))).matchAll(/^\s*(\d{1,2})\s*[.．、)）:：]\s*(\S.*?)\s*$/gm)) got.set(+m[1] - 1, m[2]); } catch { /* 模型這時候斷線，就用拿掉空話的退路 */ }
  if (aborted()) return n;
  const todo = new Map<Line['block'], [Line, string][]>();
  bad.forEach((l, i) => { const raw = got.get(i), now = (raw && raw !== '略' && fair(l, raw)) || drop(l.text); if (now === null || (!now && KEEP.has(l.key))) return; n++; todo.set(l.block, [...(todo.get(l.block) ?? []), [l, now]]); });
  for (const [block, list] of todo) {
    const { date, ...v } = structuredClone(typeof block === 'number' ? turn.trip!.days[block - 1] : { value: turn.trip![block] }) as any, root = typeof block === 'number' ? v : v.value;
    // 整句拿掉的，陣列裡從後面拿，前面的位置才不會跑掉
    for (const [l, now] of [...list].reverse()) { const at = l.path.slice(0, -1).reduce((o: any, k) => o[k], root), k = l.path.at(-1)!; if (now) at[k] = now; else if (Array.isArray(at)) at.splice(k as number, 1); else delete at[k]; }
    const op: Op = typeof block === 'number' ? { set: 'day', n: block, value: root } : { set: block, value: root }; if (turn.apply(op)) out.op(op);
  }
  return n;
}
/** 兩串字照順序有幾個一樣：「恰圖恰市集」和「洽圖洽市集」有三個 */
export function same(a: string, b: string): number {
  let row = Array<number>(b.length + 1).fill(0);
  for (const x of a) { const next = [0]; for (let i = 0; i < b.length; i++) next.push(x === b[i] ? row[i] + 1 : Math.max(row[i + 1], next[i])); row = next; }
  return row[b.length];
}

<img src="web/public/icon-192.png" width="76" align="right" alt="">

# TripCraft

跟 AI 說想去哪，行程就在旁邊一天一天長出來。哪一站不滿意直接講，畫面跟著改。也能自己拖拉、傳連結給朋友看、拉人一起排，路上花的錢順手記、順手分。

AI 可以是**你自己的地端模型**，也可以整個打包成 **artifact**，讓別人用自己的 Claude 開。

![桌面版：左邊對話，右邊行程](docs/desktop.png)

<details><summary>手機長這樣</summary>

![手機版：首頁、行程頁、自己排](docs/phone.png)

</details>

## 跑起來

需要 Node 22.19 以上（建議 24）。

```bash
git clone https://github.com/sychen6192/tripcraft && cd tripcraft
npm install
npm run demo        # 還沒接模型也能看：用假模型演一次台南三天兩夜
```

打開 http://localhost:8787 。

### 裝成常駐服務（Linux 一行搞定）

在跑模型的那台機器上：

```bash
curl -fsSL https://raw.githubusercontent.com/sychen6192/tripcraft/main/scripts/install.sh | bash
```

會裝到 `~/tripcraft`、自己找這台上的模型、開機自動啟動。有 Tailscale 就再開一個只有你的裝置連得到的 https 網址，手機打開就是登入好的，加到主畫面就像一個 app。重跑一次就是更新，你改過的 `.env` 和排好的行程都會留著。

模型在別台機器（例如裝在 Proxmox 的 VM 裡）就把網址寫在 `bash` 前面：`curl … | LLM_BASE_URL=http://模型主機:8080/v1 bash`。

| 接在最後面 | 會怎樣 |
| :-- | :-- |
| `-s -- --search` | 用 Docker 多跑一個 SearXNG，讓它上網核對營業時間 |
| `-s -- --public` | 讓分享頁在 Tailscale 以外也打得開（用 Tailscale Funnel）。app 本身和你的模型還是只有你的裝置連得到 |
| `-s -- --remove` | 停掉服務、收回網址，資料夾和行程留著 |

## 接你的模型

端點只要會講 OpenAI Chat Completions 就能接。

```bash
cp .env.example .env       # 改 LLM_BASE_URL，例如 http://你的主機:8080/v1
npm run doctor             # 檢查串流、tool calling、context 夠不夠，告訴你怎麼設
npm run try -- "台南兩天一夜，想吃小吃"   # 不開網頁，先看它排得怎樣
npm run build && npm start
```

或用 Docker：`cp .env.example .env`，改好之後 `docker compose up -d --build`。

**context 要開到 32K 以上，tool calling 要打開**，這兩個最常漏：

| 推論伺服器 | 啟動時要加 |
| :-- | :-- |
| llama.cpp | `-c 32768`，舊版還要 `--jinja` |
| vLLM | `--max-model-len 32768 --enable-auto-tool-choice --tool-call-parser <依模型選>` |
| Ollama | 環境變數 `OLLAMA_CONTEXT_LENGTH=32768` |
| Strata | `--context 32768`，或安裝時就選大一點。tool calling 預設就是開的 |

模型大小會決定內容可不可信：實測 4B 的小模型跑得完整個流程，但會亂編店家和營業時間。真的要拿來排，用大一點的模型，並把上網查證打開。

context 不夠時，伺服器常常默默砍掉開頭，模型就忘了格式，表面上只會覺得它變笨。`npm run doctor` 會測這件事。

會思考的模型每一步都要想一輪，覺得慢就在 `.env` 把思考調低或關掉，寫法在 `.env.example`。

## 它會做什麼

- **先問再排**：說「我想去台南玩」，它會先問哪天出發、幾天、幾個人、跟誰、要輕鬆還是緊湊，點一點就好，用打字回答也行。講過的不會再問，不想選就直接按「開始排」。日期、人數、步調排好之後都能改。
- **一天一天寫**：寫完一天畫面就更新一天，不用等整份跑完。改行程時會捲到改過的地方。
- **離開也會寫完**：手機切出去、鎖螢幕、換到別份行程，主機都會把那一輪寫完，回來從斷掉的地方接著看。按停止才會停。網頁被手機收掉再打開，也會回到剛才那一頁，打到一半的字還在。
- **自己檢查**：每次修改都檢核公休日、時間順序、營業時間、交通來不來得及。有衝突直接回報給模型，要它當場修。
- **每一站都對過地圖**：寫完一天，就拿每一站的名字去 OpenStreetMap 找，位置差太多就換成地圖上的。中文譯名對不上的，會再用當地的名字查一次。還是查不到的會標出來，請你去之前先確認。有打開上網查證的話，餐廳、住宿也會對。
- **上網查證（選填）**：接自架的 SearXNG 或 Tavily，查營業時間和公休日。
- **步行、開車時間也用查的**：問 OpenStreetMap 的路線服務，AI 猜得太離譜就換掉。大眾運輸查不到，維持 AI 寫的。
- **寫得像人話**：簡體字、中國用語、半形標點、表情符號，寫進行程前都會換掉。「必訪」「充滿⋯⋯氣息」這種空話會請模型重寫一次，不想多花那幾秒就設 `LLM_POLISH=off`。
- 每一天、每一站都有「請 AI 改」，按了再說要改什麼，它就只動那裡。改錯可以復原。
- **不想用講的就自己來**：按「自己排」拖拉順序、改時間、搬到別天、加減景點，後面的時間會跟著挪。
- 可以貼上現成行程，或匯入之前的檔案接著改。
- 行程頁跟 travel-plan-tw 做出來的是同一套：每日時間軸、地圖、待辦倒數、打卡，旅途中會顯示現在和下一站。
- 可以下載成單檔網頁（文字離線可讀）和 `.ics` 行事曆。
- 裝到手機主畫面，沒有網路也能打開看、自己改、記帳，連上再補存；請 AI 改和地圖要有網路。
- 用起來跟 iPhone 自己的 app 一樣：分頁在最下面，從左邊緣滑回上一頁，面板往下拉就關，清單往左滑可以刪，刪錯有幾秒可以復原。字的大小、深淺色、增加對比都跟著手機的設定。

地端模型常見的狀況也先擋掉了：

- 不支援 tool calling：自動改成文字模式，只是不會查天氣，地點和路線等寫完再一起對。
- 只說「排好了」但沒寫、只寫一半、或只顧著想沒回答：會再叫它一次；還是不用工具，剩下的就改用文字格式請它寫。真的寫不出來會直接告訴你。
- 思考內容或工具呼叫漏進對話：自動清掉。
- 參數的 JSON 壞了一角：把完整的部分撿回來，不用整天重寫。一直寫壞就改用文字格式接著寫，查到的座標會帶過去。
- 地點查詢連不上：不會一查再查，先用模型知道的位置寫完。
- 讀 prompt 很慢的大模型：不設時限，按停止會真的切斷推論。
- 停不下來、一直重複：每一步有輸出上限（`LLM_MAX_OUTPUT_TOKENS`），切掉後會接著寫；同樣的東西也不會一查再查。

## 記帳

對話、行程旁邊的第三個分頁。

![手機版：在對話裡說一句就記好、記帳分頁、記一筆](docs/ledger.png)

- **自己按最快**：「記一筆」只要打金額，日期、幣別、項目照行程先帶好，沒網路也能記。
- **也能用講的**：「晚餐 12600 我付，三個人分」「剛剛那筆改成 800」「阿美還我 500」「花了多少」。記了什麼會秀出來，聽錯就按「復原」。AI 只負責聽懂，加總、換匯、分帳都是程式算的。
- **分帳**：加上名字就能分，對方不用有帳號；一起編輯的人會自動在名單裡，也看得到、記得了。最後算出誰要給誰，轉帳次數最少。
- **自己的**：標成「自己的」，別人看不到，也不算進分帳。
- **外幣**：當天的參考匯率在記的時候就定下來，之後不會跟著變。你換錢的匯率不一樣，可以改成自己的。
- **預算**：設好就看得到還剩多少。整本帳可以匯出成表格。

帳跟行程分開存：復原行程不會動到帳，分享給別人看的連結裡也沒有帳。

`npm run hear` 會拿 14 句話考你的模型，看它聽不聽得懂。匯率查 [Frankfurter](https://frankfurter.dev)，免費、不用金鑰，只送出幣別；不想連出去就設 `RATES_URL=off`，自己填。

## 帳號、分享、一起編輯

不登入也能用，行程存在瀏覽器裡。登入之後：

- **換裝置接著看**：手機、電腦是同一批行程。
- **給別人看**：一個連結，不用登入，打開就是最新的；不想給看了就收回。
- **一起編輯**：朋友點邀請連結加入，誰在看、誰改了什麼、誰記了一筆，馬上看得到。跟 AI 的對話是各人自己的。
- **資料是自己的**：按右上角的頭像，可以下載全部的行程、對話和帳，也可以刪帳號。下載的檔案之後匯得回來。

| 怎麼登入 | 要設什麼 |
| :-- | :-- |
| 從 Tailscale 網址進來 | 安裝腳本會設好，打開就是登入的 |
| 信箱 | 填信箱，按信裡的連結就登入，沒有密碼。要先給它一個寄信的信箱，見下面 |
| Google、LINE | 到它們的開發者後台申請，把 ID 和密鑰填進 `.env` |

**寄登入信**用你自己的信箱就行。Gmail 的話，先開兩步驟驗證，到 [應用程式密碼](https://myaccount.google.com/apppasswords) 產生一組 16 碼的，填進 `.env` 再重新啟動：

```bash
MAIL_USER=你的帳號@gmail.com
MAIL_PASS=xxxx xxxx xxxx xxxx
```

`npm run doctor` 會試著登入那個信箱，不會真的寄信。別家信箱多填一個 `MAIL_HOST`。

從公開網址（自己的網域、`*.ts.net`）打開的話，`PUBLIC_URL` 也要填，信裡才會有連結。沒填就只寄 6 位數：網址是連進來的人說的，不能確定是你的，照著放進信裡會被拿來騙登入。

信裡還有一組 6 位數。裝在 iPhone 主畫面的 app 跟 Safari 的登入是分開的，連結會開到 Safari 去，這時候輸入數字就好。不想設定寄信，跑 `npm run user -- link 信箱` 印出一個登入連結，自己傳給他。

**放到公開網址**（例如 Cloudflare Tunnel）讓朋友也能用，`.env` 至少要設這幾個，不然誰都能用你的模型：

```bash
LOGIN=required            # 登入才能請 AI 排
SIGNUP_CODE=自己想一個     # 第一次登入要填，拿邀請連結來的人不用
DAILY_LIMIT=30            # 每人每天請 AI 幾次
PUBLIC_URL=https://你的網址 # 沒填的話登入信裡沒有連結，首頁和邀請連結貼到 LINE 也沒有圖
# MAIL_USER、MAIL_PASS 也要填，朋友才收得到登入信
# 用 Docker 跑的話再加 TRUST_PROXY=1，不然每個人的次數會算在一起
```

同一時間只寫一份，後面的會看到前面還有幾份在排。模型撐得住就調高 `LLM_CONCURRENCY`。一個人最多同時排三份，在畫面上查地點、匯率、路線一分鐘最多 30 次，免得一個人把大家卡住。

**資料都在 `data/`**（Docker 是名叫 `data` 的 volume），一個 SQLite 檔，每天自動備份、留 14 份。要還原：

```bash
systemctl --user stop tripcraft && cd ~/tripcraft/data
rm -f tripcraft.db-wal tripcraft.db-shm && cp backup/tripcraft-日期.db tripcraft.db
systemctl --user start tripcraft
```

## 給外人用、要收費之前

自己和朋友用，上面設好就夠了。要開放給不認識的人，還有兩件事。

**填上你是誰**。`/privacy`（隱私權）和 `/terms`（使用條款）會照你實際接的服務自動寫好，首頁和登入畫面都有連結。Google 登入送審也要填隱私權的網址。

```bash
SITE_OWNER=你或公司的名字
SITE_CONTACT=聯絡信箱或網址
```

這兩頁是底稿，不是律師寫的。要收費的話，付款、退費、發票和消費者保護法要求的內容得自己補，補在 `server/legal.ts`。

**把免費的公用服務換掉**。預設接的都是別人免費提供的，自己用沒問題，拿來營業有的不允許、有的會被擋：

| 查什麼 | 預設用誰的 | 限制 | 換掉要設 |
| :-- | :-- | :-- | :-- |
| 天氣 | Open-Meteo 免費站 | [只給非商業用](https://open-meteo.com/en/terms) | `WEATHER_KEY` 填付費版的金鑰，或自架填 `WEATHER_URL`。太遠的日子是看去年同期，付費版要 Professional 以上才有 |
| 地點 | OpenStreetMap 的 Nominatim | [整個網站每秒一次](https://operations.osmfoundation.org/policies/nominatim/) | 自架，填 `NOMINATIM_URL` |
| 走路、開車時間 | OpenStreetMap 德國分會的 OSRM | 社群出錢維持的，[上線前先看使用規定](https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/)（德文） | 自架，填 `OSRM_URL` |
| 台日以外的地圖圖片 | OpenStreetMap | [用量大會被擋，不會先通知](https://operations.osmfoundation.org/policies/tiles/) | `TILES_URL`、`TILES_CREDIT` 填別家的 |

換好跑 `npm run doctor`，天氣、地點、路線會各查一次給你看。

## 部署成 artifact

`npm run build:artifact` 產出一個 HTML，丟給 Claude 發布。不用主機，打開的人用自己的 Claude。

做法和跟自架版的差別見 [ARTIFACT.md](ARTIFACT.md)。不想自己 build，[每次 CI](../../actions/workflows/ci.yml) 都有附打包好的檔案。

## 架構

```
             web/（React + useChat）
   ┌──────────────┬───────────────────────────┐
   │     對話      │   行程頁（skill 的版面引擎）    │
   └──────┬───────┴─────────────▲─────────────┘
          │ transport.ts        │ Op：改了什麼
          │                     │
   自架    ├─► server/ agent ────┤   set_day、search_places、get_weather…
          │      └─► 你的模型     │
          │                     │
 artifact └─► shared/text-turn ─┘
                 └─► 瀏覽者自己的 Claude
```

**行程只有一份。** 模型呼叫工具、模型吐出文字格式、你在畫面上拖拉，全部變成同一種 `Op`，走同一個 `applyOp`（`shared/trip.ts`）。所以 AI 看到的和你看到的永遠一樣，兩種部署也能共用同一套畫面。

**同步和一起編輯也是它。** 瀏覽器先套用再把 `Op` 送上去，伺服器照收到的順序套在最新那份、版號加一，再廣播給其他開著的人（`web/cloud.ts`、`server/trips.ts`）。

**寫的是主機，手機只是在看。** 一輪對話開始後就跟連線脫鉤，寫出來的東西先記在主機（`server/runs.ts`），手機斷線、重新整理，都從收到的那一段接著拿（`web/follow.ts`）。主機重開就沒了，畫面會請你再試一次。

**帳是另外一份。** 一筆一張卡片，兩邊都改過就留晚改的那張，不走 `Op`（`shared/money.ts`、`server/money.ts`）。所以復原行程、分享行程、把行程給 AI 看，都碰不到帳。

| 目錄 | 內容 |
| :-- | :-- |
| `shared/` | 行程狀態、檢核、記帳的算法、給模型的規則、文字協定。純函式，前後端共用。工具參數的格式從 skill 的欄位表產生，不另外列 |
| `server/` | Hono 後端、agent、工具、帳號和行程（Node 內建的 SQLite），寄登入信，還有 `doctor`、`try`、`hear`、`user` |
| `web/` | React 前端。兩種部署的差別在 `transport.ts`、`platform.ts`，還有只給自架版的 `follow.ts`、`cloud.ts` |
| `skill/` | [travel-plan-tw](https://github.com/sychen6192/travel-plan-tw) 的原檔：版面、頁面腳本、檢核、行事曆、資料契約。用 `npm run sync:skill` 更新，不要手改 |

## 參考了哪些專案

星數是 2026 年 10 到 11 月、下載量是 12 月底查到的約略值。

| 專案 | 規模 | 拿了什麼 |
| :-- | :-- | :-- |
| [Vercel AI SDK](https://github.com/vercel/ai) | 27.5k 星，npm 每週約 4,700 萬次下載 | 直接用：agent 迴圈、串流、`useChat`，加一個自訂 transport 讓 artifact 共用畫面 |
| [CopilotKit](https://github.com/CopilotKit/CopilotKit) | 38.3k 星 | 借「共享狀態」的做法：agent 和畫面讀寫同一份。沒用它的套件，artifact 裡沒有後端，自己接一層比較單純 |
| [Better Auth](https://github.com/better-auth/better-auth) | 27.8k 星（4 月） | 直接用：帳號、登入、Google 和 LINE |
| [TREK](https://github.com/mauriceboe/TREK) | 15.4k 星 | 自架行程規劃裡查到星數最高的。借它的地圖與天氣來源、AI 改完可以復原。它是 AGPL，這裡沒有用到它的程式碼 |

**該不該直接用 TREK？** 要打包清單、旅行日誌就用它，它也能接 OpenAI 相容的端點。TripCraft 小很多，有的是台灣在地的規則（公休撞期、高鐵早鳥、夜市開市日）、單檔離線行程頁，還有 artifact 版。

## 還沒有的

- 不查即時票價、不代訂，也沒有接大眾運輸的時刻表。
- 記帳不能拍收據，也不接信用卡和電子發票。
- 地點和路線都用公用的免費服務，整台主機每秒只能查一次。很多人一起用請自架，設 `NOMINATIM_URL`、`OSRM_URL`，就沒有這個限制。
- 沒有收費、訂閱，也沒有管理後台。帳號用 `npm run user` 管。
- 地圖上沒登記的小店，跟 AI 編出來的店分不出來，都會說查不到。

## 開發

```bash
npm run dev           # http://localhost:5173，前後端改了都會自動更新
npm test              # 用假的 OpenAI 端點跑完整的 agent 迴圈，不需要模型
npm run test:e2e      # 開瀏覽器把兩種部署各走一遍（先 build 和 build:artifact）
```

想用真的模型驗一次，到 Actions 手動跑 `live`：它會用 Ollama 的小模型和真的查詢服務，聽幾句記帳、排一趟。

## 授權

MIT。引擎來自 travel-plan-tw，改作自 [travel-plan-viz](https://github.com/zexuanw958-svg/travel-plan-viz)。行程頁的圖示是 Lucide（ISC），授權全文在 [skill/THIRD_PARTY_NOTICES.md](skill/THIRD_PARTY_NOTICES.md)。用字的規矩來自 speak-human-tw（MIT），簡繁對照來自 OpenCC（Apache-2.0），見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。畫面的顏色、字級和元件寫在 [DESIGN.md](DESIGN.md)。

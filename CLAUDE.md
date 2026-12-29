# CLAUDE.md

給維護這個 repo 的 AI。使用說明見 `README.md`，artifact 部署見 `ARTIFACT.md`。

## 守住這幾條

- **行程只有一份**：任何修改（工具、文字協定、畫面操作）都要變成 `Op` 走 `shared/trip.ts` 的 `applyOp`，別另開一條路直接改 state。
- **先問再排**：去哪、哪天出發、幾天、幾個人跟誰、步調，沒講到的由畫面先問（`shared/ask.ts` 聽、`web/Ask.tsx` 問），不靠模型記得要問。只問一次、講過的不問、隨時可以直接排。
- **問來的條件是 `trip.brief`**：走 `Op`，每一輪都給模型看，模型不能改。它不算行程，裡面可能有誰懷孕、誰膝蓋不好，所以檢核、分享頁、匯出、複製都要先過 `brief.ts` 的 `bare`。
- **模型不寫 HTML**：模型只給資料。行程頁的版面、內文、行為都是 skill 的原檔（`template.html`、`render.js`、`page.js`），這邊不另外寫一份。
- **`skill/` 不手改**：它是 [travel-plan-tw](https://github.com/sychen6192/travel-plan-tw) 的原檔，`npm run sync:skill` 會整批蓋掉。要改版面、檢核規則、資料契約，去那個 repo 改完再同步回來；這邊特有的行為包在外面。
- **不綁模型**：只靠 OpenAI Chat Completions。`text` 模式要一直能用，它是小模型和 artifact 的退路。
- **兩種部署的差別集中在三個檔**：`web/transport.ts`、`web/platform.ts`，還有只給自架版的 `web/cloud.ts`、`web/follow.ts`。artifact 版必須是單檔、不載外部圖磚、不打外部網址，`test/e2e/static.ts` 用同樣嚴的 CSP 把關。
- **同步就是重播 Op**：畫面先套用，`cloud.ts` 的 `Live` 再把 Op 整批送上去；伺服器照到達順序套用、`rev` 加一、廣播。所以 `applyOp` 在兩邊的結果一定要一樣，不能看時間、亂數或瀏覽器狀態。
- **`/t/<token>` 有連結就能看，其他都不行**：分享頁放在密碼和登入前面，從 `SHARE_URL` 進來的只給這一種頁面。別在 `/t/` 底下放別的東西。那一頁的 CSP 只認得自己那幾段程式的雜湊（`page.ts` 的 `RUNS`），所以裡面的程式要每一份都一樣，會變的寫在 `data-` 裡。
- **帳跟行程分開**：帳本是一堆各自獨立的小卡片（`shared/money.ts` 的 `Row`），同一張兩邊都改過就留 `m` 大的。不走 `Op`、不進行程的復原、不進 `/t/`、不塞進排行程的提示詞。
- **「自己的」由伺服器擋**：`mine` 的卡片只有本人拿得到，過濾在 `server/money.ts` 的 `pull`。即時廣播也要經過它，別把別人的卡片送到前端再藏起來。
- **AI 不算錢**：`shared/money-talk.ts` 只讓模型把人話變成 JSON，加總、換匯、分帳、回答「花了多少」都在 `money.ts`。金額、幣別、日期在原話裡找不到就不收；單價、自己的、請客、誰還誰這種句型固定的，程式直接看原話。改了提示詞就拿真的模型跑 `npm run hear`。
- **模型的輸出一律當成壞的**：`shared/fit.ts` 照 skill 的欄位表（`schema.js`）收斂型別、改正拼錯的欄位名。工具參數也從同一張表產生，所以契約加欄位不用在這邊補；`trip.ts` 的 `UNSEEN` 是不讓模型寫的欄位。一格幾個字、一串幾項也在這裡切（`SHORT`、`LONG`、`MANY`），使用者改的也會經過：不切的話，有人塞幾萬字進來，檢核和排版會讓整台主機卡住。畫面上能打字的地方，`maxLength` 用同一個數字。
- **AI 寫的地點要對過**：`server/verify.ts` 拿名字去地圖上找，位置差太多就換掉；同名的有好幾個、只在別的城市找到，就不動它，寧可不改也不要改錯。查不到的記在 `trip.doubt`，畫面請使用者確認。只提醒、不刪，也不能說「沒有這個地方」，小店常常沒登記。名字寫得跟地圖上不一樣很常見（「太魯閣砂卡礑步道」多寫了地區、「暹羅百麗宮」登記的是 Siam Paragon），所以整份寫完還要問模型一次正式名稱、再查一次（`again`）。`doubt` 是寫一天記一次，中途按停止才不會漏掉；畫面等寫完才標，不要讓真的大景點先被說「查不到」。沒得查（服務沒回應、不是地名）就不提。
- **外部來的字串都是文字**：React 節點或 `textContent`，不進 `innerHTML`；連結只放行 http(s)。行程頁的 HTML 由引擎跳脫。
- **連線斷了，主機照寫**：一輪對話是 `server/runs.ts` 裡的一份工作，有自己的代號和停止開關，跟 HTTP 連線無關。只有 `DELETE /api/chat/<代號>` 會停。同一個代號送兩次只寫一次。前端每套用一個修改就把進度記在 `Rec.run`（跟行程分開存在 `tpw:run:`，只有正在收的那個分頁會寫），重新打開時整份重收、跳過套用過的。加新的「會改東西」的資料種類，`follow.ts` 的 `ACTS` 要跟著加，不然重開後會套兩次。
- **帳單要有上限**：請 AI 的路都要經過 `gate.ts`：先看 `dry`（整個網站）和 `spend`（一個人），沒寫出東西就 `refund`，用掉的 token 記進 `tally`。多開一條會花錢的路，這幾步要一起接。
- **客人看不到主機的事**：給人用的網站（`config.ts` 的 `hosted`），錯誤只講一句話和代號，原因寫在紀錄裡（`agent.ts` 的 `explain`）。端點網址、模型名稱、設定的名字都不能出現在畫面上。
- **隱私權頁要跟程式一致**：`server/legal.ts` 照設定產生。多接一個外部服務、多存一種資料，那兩頁就要跟著改，`SINCE` 換成改的那天。用不到的個人資料不要存。
- **沒有密碼**：登入只靠信裡的連結和數字（`server/ticket.ts`），或 Tailscale、Google、LINE。能不能開帳號在寄信之前就要看好。信裡的連結只能指向 `PUBLIC_URL` 或自己家裡的位址，不能用別人送來的網址。登入連結不是這台要的，先問「用誰登入」（`/api/whose`），不然別人傳一個他自己的連結來，按下去就變成他的帳號。放不了連結的時候，畫面、紀錄和 `doctor` 都要講出來，不要悄悄只寄數字。
- 介面和文件用繁體中文、台灣用語、全形標點，講人話。提示能不寫就不寫：按鈕看得懂的，旁邊不要再解釋一次。
- **畫面照 `DESIGN.md`**：它是 ui-ux-pro-max 的 Apple Native Experience 對到這個 app 的做法，要加畫面先看那張對照表，用現成的零件（`.rows`、`.fr`、`Pick`、`PickWhen`、`Toggle`、`Sheet`、`Drop`、`Empty`），不要另外畫一種。顏色只用 `web/styles.css` 開頭那幾個變數；行程頁的外觀在 `shared/look.css`，蓋在 skill 的樣板上，不改樣板。
- **AI 寫的字也要過濾**：進行程的都經過 `shared/words.ts`（簡轉繁、台灣用語、標點、空話），對話開頭和收尾的客套話也在那裡拿掉。寫作的規矩在 `shared/prompt.ts`，兩邊要一致：不准寫的空話只列在 `CLICHE`，兩份提示詞共用，多加一個就要讓 `EMPTY` 抓得到，測試會對。模型改不出來的時候，寧可留著空話，也不要把同一句裡的事實一起刪掉。

## 容易踩到的

- `web/trip-view.ts` 把樣板放進 shadow root，再給 `page.js` 一個只看得到行程頁的 `document`、`window`，讓它以為自己是整頁。它新用到什麼瀏覽器功能，這裡的假物件就要補。
- `sync:skill` 之後先看 `npm test` 的「skill 的頁面還有這個 app 掛東西的地方」：哪個 class 或字串不見了，`trip-view.ts`、`export.ts` 就要跟著改。再跑 e2e。
- 引擎只有檢核訊息是給模型看的，畫面上要經過 `plain()` 換成人話。上游加了新訊息，看一下有沒有露出欄位名稱。
- 改 `ask.ts` 的聽法，在 `test/ask.test.ts` 加一句真的有人會講的話。聽不準就當作沒講、再問一次，聽錯比多問一題麻煩。農曆節日是寫死的表（瀏覽器算的會差一天），只到 2036 年。
- `useChat` 的回呼要讀「現在」的行程，用 `Workspace.tsx` 裡的 ref，不要讀 React state。
- 伺服器的 `.ts` 由 Node 直接執行，只能用可抹除的型別語法（沒有 enum、參數屬性）。
- 多一個 `.env` 的設定，`.env.example` 要寫；跟開給外人用有關的，`server/ready.ts` 也要檢查得到。
- 改資料表：在 `server/db.ts` 的 `STEPS` 後面加一步，不要改舊的。帳號那幾張表是 Better Auth 自己管的。
- 登入信的連結、數字在瀏覽器測試裡從 `test/mailbox.ts`（假的寄信主機）拿。
- 同一個修改可能會送來好幾次：回應掉在路上會再送，兩個分頁也都會送。所以每一個都有自己的代號 `k`，主機照它認，只套一次（`trip.took` 留最近五百個，跟行程寫在同一筆，重開也記得）。新增送修改的地方要經過 `cloud.ts` 的 `edit` 帶上 `k`。
- 還沒送的修改疊在主機那份上面看，前提是主機真的還沒有它。整天的內容是整個換掉的，舊的再疊一次會蓋掉後來改的，所以主機給整份的時候一定要連 `took` 一起給，收的那邊先扣掉。
- `k` 會廣播給一起編輯的人，裡面不要放拿得出來就能用的東西（AI 那一輪的代號只放前八個字）。
- `web/money.ts` 靠 `cloud.ts` 的 `books` 和 `store.ts` 的 `hooks` 掛進同步，只能由它去 import 那兩個，反過來會繞成一圈。
- 行程、對話、帳、打過的勾，存在這台只走 `store.ts` 的 `stow`。存不下的它會留著再試，畫面最上面也會講；自己呼叫 `ls.set` 的話，滿了就悄悄不見。
- 同一台會開兩個分頁：行程靠 `store.ts` 的 `heed`，帳靠 `money.ts`，登入登出靠 `cloud.ts`，都是聽 `storage`。AI 的回覆一次只有一個分頁在收，其他的等它（`Workspace.tsx` 的 `wait`），它被關掉就換人接。一份行程分三筆存（行程、對話、寫到哪），就是為了各寫各動過的；多存一種東西，先想另一個分頁會不會把它蓋掉。
- 正在寫的行程（`Rec.run`）只有正在收的那個分頁能傳上雲端，寫完才傳。別的分頁先傳的話，半成品會蓋掉寫完的，少掉一天。上傳要時間，傳完要再看一次有沒有又變了、是不是已經刪了（`cloud.ts` 的 `upload`、`saved`）。
- 登入過期不是登出：`cloud.was` 記得是誰，行程留著，帳上也還是同一個人；自己按登出才清（`out`）。
- 匯入的檔案先過 `trip.ts` 的 `asTrip`，存在這台的舊行程讀出來也會整理一次。一份壞的，不能讓整個首頁打不開。
- 沒登入時帳上的自己叫 `me`，第一次上傳換成帳號的代號，登出再換回來（`rename`）。
- `Tailscale-User-*` 標頭只在聽本機、而且不是從 Cloudflare 進來時才信。改 `auth.ts` 的 `who()` 時不要放寬。
- `web/public/sw.js` 只接首頁和 `/t/` 的換頁。多一個自己的頁面不用動它；讓它接了，那一頁會被當成首頁存起來，離線打開就錯了。
- app 自己的頁面有 CSP（`server/app.ts` 的 `OWN`），畫面要連新的網址就會被擋，先改那裡。
- 網址只能經過 `web/where.ts` 改。它會記得首頁是不是墊在底下，自己呼叫 `history` 會讓上一頁跳錯地方。
- 手機換頁有動畫（`App.tsx` 的 `slide`），畫面是下一格才換，不是按下去當場就換。測試送出一句之後要等自己那句出現，`helpers.ts` 的 `ask` 已經會等。
- 真的 `<select>` 是透明地蓋在整列上（`Pick`），旁邊看到的字是另外寫的。加新的選單用 `Pick`，不要自己放一個 `<select>`；日期、時間用 `PickWhen`，不要自己放 `<input type="date">`，iPhone 會把它撐到螢幕外面。
- 往左滑的那一列（`swipe.ts`）認的是 `li:has(>.wipe)`，會動的內容要包在 `.slide` 裡。
- 「自己排」打開的時候，後面的行程頁先不重畫（`TripPane` 的 `under`）。二十天的行程整頁重畫，慢的手機要一秒多。
- 面板要先放游標、再開始滑（`Sheet.tsx`）。iPhone 看游標進去那一刻那一格在哪，決定整頁往上推多少；邊滑邊放會推過頭，標題和那一格都不見。這裡沒有真的 iPhone，測試用 `helpers.ts` 的 `iphone` 假裝它的鍵盤和日期欄位。
- 面板的 `useEffect` 不要直接回傳瀏覽器函式的結果（例如 `scrollIntoView`，新的 Chrome 會回一個 Promise），React 會把它當成收尾的函式來呼叫，整頁就壞了。
- 圖示和分享封面由 `scripts/icons.ts` 產生，改完跑 `npm run icons`，產出的檔案一起 commit。
- `scripts/install.sh` 靠 systemd 和 Docker，本機多半測不到；CI 的 `install` 會真的裝、更新、公開分享頁、移除一次，只有 Tailscale 是假的（`test/fake-tailscale`）。

## 改完要跑

```bash
npm run typecheck && npm test
npm run build && npm run build:artifact && npm run test:e2e
```

動到同步（`web/cloud.ts`、`web/store.ts`、`server/trips.ts`）再跑亂數測試，兩台裝置三個分頁一起亂改，抓得到想不到的順序：

```bash
SEED=1 N=10 npm run test:chaos
```

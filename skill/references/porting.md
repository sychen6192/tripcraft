# 跨 Agent 移植指南

本 skill 平台無關：核心是一份指令（SKILL.md）＋六個純 JS 引擎＋兩份參考文件，沒綁任何廠商專有能力。模型只負責調研與寫 `trip.json`，組版面交給 Node 腳本——移植時千萬別讓模型自己寫 HTML，那會失去省 token 與版面穩定的核心優勢。

## 宿主 Agent 需要什麼能力

| 能力 | 用途 | 沒有怎麼辦 |
| :-- | :-- | :-- |
| 聯網搜尋／網頁擷取 | 調研座標、營業時間、天氣 | 退化為模型已知資訊（免責聲明要註明可能過時） |
| 執行 `node` 指令 | 跑 build.js 組裝、validate.js 檢核 | 沒有 Node 就無法機械組裝與檢核，不建議移植 |
| 讀寫檔案 | 存 trip.json 與輸出 .html | 必要能力 |

## 裝法

- **Claude Code**：`ln -s <repo>/travel-plan-tw ~/.claude/skills/travel-plan-tw`
- **OpenAI Codex**：`ln -s <repo>/travel-plan-tw ~/.codex/skills/travel-plan-tw`
- **其他 Agent（無 skills 機制）**：把下面的通用提示詞連同檔案路徑餵給它。

## 通用移植提示詞

```
你將扮演「台灣版旅遊行程視覺化」工具，請先讀這套檔案並嚴格遵循：
- SKILL.md：工作流（判斷模式 → 聯網調研 → 寫 trip.json → node build → node validate）
- references/page-contract.md：trip.json 的完整資料契約與檢核規則
- references/research-guide.md：調研規範（不查即時票價；圖片要驗證 200；全覆蓋免責聲明）

鐵則：你只產出 trip.json，絕不自己寫 HTML。組裝與檢核用（<skill目錄> 代入這套檔案
所在的絕對路徑，路徑加引號因為行程名常有空格）：
  node "<skill目錄>/assets/build.js" trip.json -o "行程.html"
  node "<skill目錄>/assets/validate.js" "行程.html"
validate 有 ERROR（含公休日撞期、時間軸順序、營業時間對不上）就修 trip.json 重跑到通過。
沒有某項能力（例如不能聯網）就用已知資訊，並在免責聲明說明，絕不編造可驗證的事實。
```

## 給安裝工具（skill 管理器、plugin 打包）的話

這套 skill 是純檔案 + Node CLI，**安裝時不需要改寫任何檔案內容**。`<skill目錄>` 佔位符由 Agent 在執行時代入（載入 skill 就會拿到絕對路徑），安裝階段做字串替換反而會有非冪等問題：重新拉取上游再套用一次，路徑會被疊改。要固定路徑的話，寫在你自己的安裝筆記或 wrapper 腳本裡，別動 SKILL.md 本體，這樣 `git pull` 才會乾淨。

需要的執行環境只有 Node（18 以上），沒有 npm 相依套件，`node --test test/*.test.js` 可以當安裝後的煙霧測試。

## 移植最容易翻車的點

- **讓模型自己寫 HTML**：版面會壞、token 爆量。永遠走 build.js。
- **跳過 validate**：公休撞期這類行程邏輯錯誤只有它會抓。
- **座標系**：規劃中國行程時，中文來源座標常是 GCJ-02，先用 `assets/map.js` 的 `gcj02ToWgs84` 轉換。
- **圖片**：用 Wikimedia 的 `Special:FilePath` 形式且驗證回 200 才收，驗不過就省略走降級。

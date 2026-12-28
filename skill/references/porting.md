# 裝到其他 Agent

這套 skill 是一份 Markdown 指令加幾支 Node 腳本，沒有綁定任何平台，也沒有 npm 套件要裝。

## 對方要做得到什麼

| 能力 | 用在哪 | 做不到時 |
| :-- | :-- | :-- |
| 讀寫檔案、執行 `node`（18 以上） | 存 `trip.json`、組裝頁面 | 沒辦法用這套 skill |
| 搜尋與讀網頁 | 查營業時間、交通、票價 | 只能把現成行程做成頁面；沒查證的項目寫「待確認」 |

## 怎麼裝

支援 [Agent Skills](https://agentskills.io) 格式的工具，把 `travel-plan-tw/` 這個資料夾放進它的 skills 目錄就好，資料夾名稱不要改。各家的目錄位置看它自己的文件，Codex 是 `~/.codex/skills/`，Claude Code 是 `~/.claude/skills/`。

沒有 skills 機制的工具，把這段貼給它，路徑換成你放的位置：

```
請先讀 /絕對路徑/travel-plan-tw/SKILL.md，照裡面的步驟幫我排行程。
文件裡的 <skill> 就是 /絕對路徑/travel-plan-tw。
你只寫 trip.json，HTML 由 assets/build.js 產生。
```

## 給安裝工具的作者

安裝時照原樣複製，不要改寫檔案內容。`<skill>` 是執行時才由 Agent 代入的記號；安裝階段把它換成固定路徑，下次更新再套一次就會疊出錯的路徑。

想確認裝好了，跑這一行，看到「✓ 檢核通過」就是正常：

```bash
node "<skill>/assets/validate.js" "任何一份行程.html"
```

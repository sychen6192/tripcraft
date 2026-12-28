# CLAUDE.md

給維護這個 repo 的 AI。使用說明見 `README.md`，artifact 部署見 `ARTIFACT.md`。

## 守住這幾條

- **行程只有一份**：任何修改（工具、文字協定、畫面操作）都要變成 `Op` 走 `shared/trip.ts` 的 `applyOp`，別另開一條路直接改 state。
- **模型不寫 HTML**：模型只給資料，版面歸 `skill/assets/template.html` 和 `render.js`。
- **`skill/` 不手改**：它是 [travel-plan-tw](https://github.com/sychen6192/travel-plan-tw) 的原檔，`npm run sync:skill` 會整批蓋掉。要改版面、檢核規則、資料契約，去那個 repo 改完再同步回來；這邊特有的行為包在外面。
- **不綁模型**：只靠 OpenAI Chat Completions。`text` 模式要一直能用，它是小模型和 artifact 的退路。
- **兩種部署只差兩個檔**：差異集中在 `web/transport.ts`、`web/platform.ts`。artifact 版必須是單檔、不載外部圖磚、不打外部網址，`test/e2e/static.ts` 用同樣嚴的 CSP 把關。
- **模型的輸出一律當成壞的**：進 `applyOp` 前後都有 `tidy` 收斂。新增欄位時想清楚漏給、給錯型別、給字串時會怎樣。
- **外部來的字串都是文字**：React 節點或 `textContent`，不進 `innerHTML`；連結只放行 http(s)。行程頁的 HTML 由引擎跳脫。
- 介面和文件用繁體中文、台灣用語、全形標點，講人話。

## 容易踩到的

- `web/trip-view.ts` 把樣板放進 shadow root，靠 class 掛按鈕。`sync:skill` 之後如果 `render.js` 的 class 變了，這裡要跟著改，e2e 會抓到。
- 手機上行程分頁常是隱藏的，量寬高會是 0。地圖靠 `ResizeObserver` 等看得到才對位。
- `useChat` 的回呼要讀「現在」的行程，用 `Workspace.tsx` 裡的 ref，不要讀 React state。
- 伺服器的 `.ts` 由 Node 直接執行，只能用可抹除的型別語法（沒有 enum、參數屬性）。

## 改完要跑

```bash
npm run typecheck && npm test
npm run build && npm run build:artifact && npm run test:e2e
```

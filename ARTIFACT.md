# 部署成 artifact

有兩種，看你要給別人的是「app」還是「一份排好的行程」。

## 整個 app

```bash
npm install
npm run build:artifact     # 產出 dist-artifact/index.html，單檔
```

把這個檔案丟給 Claude，貼上這段：

> 把附件這個 HTML 檔原封不動發布成 artifact，並宣告這些能力：
> `{"sample":{"webSearch":true},"db":{},"user":{},"downloads":{},"ui":{"claims":"all"}}`

跟自架版的差別：

| | 自架 | artifact |
| :-- | :-- | :-- |
| 模型 | 你的地端模型 | 打開頁面的人自己的 Claude，用他的額度 |
| 需要主機 | 要 | 不用 |
| 地圖 | 可以拖拉的地圖 | 示意動線圖，每天有「整天路線」連到 Google 地圖（artifact 不能載外部圖磚） |
| 座標 | 查 OpenStreetMap | 模型自己給 |
| 上網查證 | SearXNG 或 Tavily | Claude 內建，你組織以外的人不能用 |
| 路線時間 | 步行、開車查 OpenStreetMap | 模型自己估 |
| 存檔 | 登入後存在你的主機，沒登入存在瀏覽器 | 使用者自己的雲端空間。組織以外的人只存在瀏覽器，也不能下載檔案 |
| 記帳 | 一起編輯的人都能記，匯率自動查 | 一個人記，可以加名字分帳；匯率自己填 |
| 分享、一起編輯 | 有 | 沒有，要給別人就用下面的「一份行程」 |

## 一份行程

在 app 裡按「分享」（artifact 版是「匯出」）→「發布成 artifact」，照畫面上的三步做。那個檔案沒有 AI，就是一頁行程，看的人不花額度。

自架版登入後還有更快的：「分享 → 給別人看」直接產生連結，之後改了什麼，對方看到的都是最新的。

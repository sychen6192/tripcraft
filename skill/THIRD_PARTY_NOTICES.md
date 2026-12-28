# 第三方素材與服務

本 skill 以 MIT 授權釋出（見同資料夾的 `LICENSE`）。以下素材與服務有各自的授權，產出的行程頁轉傳、公開或商用時也適用。

## 收錄在本專案裡的

### Lucide 圖示

`assets/icons.js` 收錄 33 個取自 [Lucide](https://lucide.dev) 1.96.0 的圖示路徑，用到的會嵌進每一份行程頁。

ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

其中 `check`、`clock`、`info`、`navigation`、`smartphone`、`alert-triangle`（Lucide 現名 `triangle-alert`）源自 Feather，採 MIT License：

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## 行程頁連上網路時才載入的

不收錄在本專案，由讀者的瀏覽器直接從公開 CDN 與圖資單位取得。

| 項目 | 用途 | 授權或使用條件 |
| :-- | :-- | :-- |
| [Leaflet](https://leafletjs.com) 1.9.4 | 互動地圖 | BSD-2-Clause |
| [MapLibre GL JS](https://maplibre.org) 5.24.2 | 向量底圖 | BSD-3-Clause |
| [maplibre-gl-leaflet](https://github.com/maplibre/maplibre-gl-leaflet) 0.1.4 | 把兩者接起來 | ISC |
| [臺灣通用電子地圖](https://maps.nlsc.gov.tw/) | 台灣底圖 | 內政部國土測繪中心，依其使用條款標示出處 |
| [地理院タイル](https://maps.gsi.go.jp/development/ichiran.html) | 日本底圖 | 日本国土地理院，標示出處 |
| [OpenFreeMap](https://openfreemap.org) | 其他地區底圖 | © OpenMapTiles，資料來自 [OpenStreetMap](https://www.openstreetmap.org/copyright)（ODbL） |
| [Wikimedia Commons](https://commons.wikimedia.org) | 景點照片 | 每張各自標示作者與授權，多數要求轉用時保留標示 |

地圖右下角與照片角落的出處標示是使用條件的一部分，請不要拿掉。

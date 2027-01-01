# 用到別人的東西

這裡列的是直接寫進程式碼的。`skill/` 的在 [skill/THIRD_PARTY_NOTICES.md](skill/THIRD_PARTY_NOTICES.md)，套件的在各自的 `node_modules` 裡。打包的時候會把三邊併成一份 `licenses.txt`，網站的使用條款有連結。

## speak-human-tw（說人話）

`shared/words.ts` 的用語對照、空話清單，和 `shared/prompt.ts` 裡寫行程的規矩，取自這個 skill。

> MIT License
>
> Copyright (c) 2026 Raymond Hou (雷蒙三十)
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## OpenCC

`shared/words.ts` 的簡繁對照表，從 [OpenCC](https://github.com/BYVoid/OpenCC) 的 `STCharacters.txt` 挑出常用、一對一的八百多個字，部分改成台灣慣用的寫法。Apache License 2.0，全文在 [docs/apache-2.0.txt](docs/apache-2.0.txt)，Copyright 2010-2024 Carbo Kuo and contributors。

## OpenStreetMap

`exam/places.json` 記著考題寫到的地方在哪、幾點開，來自 © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors，照 [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 授權，這個檔也照同樣的授權。店家的位置有一部分來自下面的 Overture Maps。

## Overture Maps Foundation（店家清單）

主機會去抓 [Overture Maps](https://overturemaps.org) 的 places 資料，拿來核對店家、列出附近真的有的店。`test/fixtures/places.parquet` 是從裡面挑出來的六十幾筆。

- 多數是 [Community Data License Agreement – Permissive 2.0](https://cdla.dev/permissive-2-0/)，全文在 [docs/cdla-permissive-2.0.txt](docs/cdla-permissive-2.0.txt)。來源有 Overture Maps Foundation、Meta、Microsoft、PinMeTo、Uberall、DAC、OpenTravel。
- Foursquare 提供的是 Apache License 2.0：Copyright 2024 Foursquare Labs, Inc. All rights reserved.
- AllThePlaces 提供的是 CC0 1.0。

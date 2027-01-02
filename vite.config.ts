import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

// skill 引擎是給 Node 的 CommonJS。這裡包一層變成 ESM，原檔不動，上游更新直接生效。
// fs、http 這些只有命令列用得到，瀏覽器給空的就好；crypto 只用到 SHA-1，換成 shared/sha1.ts
const SHA1 = fileURLToPath(new URL('./shared/sha1.ts', import.meta.url));
const cjsEngine = (): Plugin => ({
  name: 'cjs-engine', enforce: 'pre',
  transform(code, id) {
    // 頁面腳本認得的是整頁的 document。包成函式，trip-view.ts 才能給它一個只看得到行程頁的版本
    if (/\/skill\/assets\/page\.js\?page$/.test(id)) return { code: `export default function (document, window, localStorage, IntersectionObserver, setInterval, collectPoints, initTravelMap, Date) {\n${code}\n}`, map: null };
    if (!/\/skill\/assets\/[\w-]+\.js$/.test(id)) return;
    const deps = [...new Set([...code.matchAll(/require\('(\.\/[^']+)'\)/g)].map(m => m[1]))];
    return {
      code: deps.map((d, i) => `import __d${i} from '${d}';`).join('') + `import * as __crypto from ${JSON.stringify(SHA1)};` +
        `const module = { exports: {} }; const require = n => ({ crypto: __crypto, ${deps.map((d, i) => `'${d}': __d${i}`).join(', ')} })[n] ?? {};` +
        `const Buffer = { byteLength: s => new TextEncoder().encode(s).length };\n${code}\nexport default module.exports;`, map: null,
    };
  },
});

/** 打包之後，各套件自己的版權聲明都不見了，授權規定散布時要附上。Vite 列出打包進去的，這裡再接上直接寫進程式碼的那些 */
const LICENSES = 'licenses.txt';
const notices = (dir: string) => [join(dir, LICENSES), ...['THIRD_PARTY_NOTICES.md', 'skill/THIRD_PARTY_NOTICES.md', 'docs/apache-2.0.txt', 'docs/cdla-permissive-2.0.txt'].map(f => fileURLToPath(new URL(f, import.meta.url)))].map(f => readFileSync(f, 'utf8').trim()).join('\n\n');

// artifact 版：全部收進一個 HTML，丟給 Claude 就能發布
const singleFile = (): Plugin => ({
  name: 'single-file', enforce: 'post',
  writeBundle({ dir }) {
    const at = (f: string) => join(dir!, f), safe = (s: string) => s.replace(/<\/(script|style)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
    let html = readFileSync(at('index.html'), 'utf8'), js = '';
    html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+)"[^>]*>/g, (_, f) => `<style>${readFileSync(at(f), 'utf8')}</style>`)
      .replace(/<script type="module"[^>]*src="\.\/(assets\/[^"]+)"[^>]*><\/script>/g, (_, f) => { js = readFileSync(at(f), 'utf8'); return ''; })
      .replace(/<link rel="modulepreload"[^>]*>/g, '');
    if (!js || readdirSync(at('assets')).filter(f => f.endsWith('.js')).length !== 1) throw new Error('artifact 版應該只有一個 JS，檢查有沒有動態 import 沒被消掉');
    html = html.replace('</body>', () => `<script type="module">${safe(js)}</script>\n</body>`) + `\n<!--\n${notices(dir!).replace(/--(?=!?>)/g, '- -')}\n-->\n`;
    writeFileSync(at('index.html'), html); rmSync(at('assets'), { recursive: true }); rmSync(at(LICENSES));
    console.log(`  ${basename(dir!)}/index.html  ${(html.length / 1024).toFixed(0)} KB（單檔）`);
  },
});

// 先壓好放在旁邊，伺服器挑瀏覽器看得懂的給，手機第一次打開少載四百多 KB。用 http 連的時候瀏覽器只收 gzip，所以兩種都要
const packed = (): Plugin => ({
  name: 'packed', enforce: 'post',
  writeBundle({ dir }) { writeFileSync(join(dir!, LICENSES), notices(dir!)); for (const f of readdirSync(join(dir!, 'assets')).filter(f => /\.(js|css)$/.test(f))) { const at = join(dir!, 'assets', f), raw = readFileSync(at); writeFileSync(at + '.br', brotliCompressSync(raw)); writeFileSync(at + '.gz', gzipSync(raw, { level: 9 })); } },
});

// 自架版可以裝到手機桌面；artifact 只有一個檔，沒有這些。
// 用到才載的（地圖）也列在首頁：瀏覽器有空就先抓，sw.js 也照這份清單存。沒列的話，還沒看過地圖就離線的人沒有地圖；換版的時候開著的頁面，舊檔名也已經抓不到了
const installable = (): Plugin => ({
  name: 'installable', transformIndexHtml: { order: 'post', handler: (html, { bundle }) => html.replace('</head>', Object.values(bundle ?? {}).filter(f => f.type === 'chunk' && f.isDynamicEntry).map(f => `<link rel="prefetch" href="./${f.fileName}">\n`).join('') + '<link rel="manifest" href="./manifest.webmanifest">\n<link rel="apple-touch-icon" href="./apple-touch-icon.png">\n<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f2f2f7">\n<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000000">\n<meta name="apple-mobile-web-app-capable" content="yes">\n</head>') },
});

export default defineConfig(({ mode }) => {
  const artifact = mode === 'artifact';
  return {
    root: 'web', base: './', plugins: [cjsEngine(), react(), ...(artifact ? [singleFile()] : [installable(), packed()])], publicDir: artifact ? false : 'public',
    define: { __ARTIFACT__: JSON.stringify(artifact) },
    build: { license: { fileName: LICENSES }, outDir: artifact ? '../dist-artifact' : '../dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1200 },
    server: { port: 5173, fs: { allow: ['..'] }, proxy: { '/api': `http://127.0.0.1:${process.env.PORT || 8787}` } },
  };
});

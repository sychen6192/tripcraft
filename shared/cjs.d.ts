// skill/assets/*.js 是給 Node 的 CommonJS，沒有型別；要用的在 engine.ts 標
declare module '*.js' { const m: any; export default m; }
/** page.js 包成函式，見 vite.config.ts */
declare module '*?page' { const run: (...scope: unknown[]) => void; export default run; }

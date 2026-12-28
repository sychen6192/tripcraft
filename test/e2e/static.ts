// 用跟 artifact 一樣嚴的 CSP 送 dist-artifact：不准外部圖磚、不准打外部網址。版本不小心用到就會壞在這裡
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'";
createServer((_, s) => { s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP }); s.end(readFileSync('dist-artifact/index.html')); }).listen(8898, '127.0.0.1');

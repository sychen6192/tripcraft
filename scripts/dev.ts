// npm run dev：後端（改了自動重啟）+ Vite
import { spawn } from 'node:child_process';
const run = (cmd: string, args: string[]) => spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
const kids = [run('node', ['--watch', 'server/index.ts']), run('npx', ['vite'])];
const stop = () => kids.forEach(k => k.kill());
process.on('SIGINT', stop); process.on('SIGTERM', stop); kids.forEach(k => k.on('exit', stop));

// npm run where -- index-xxx.js:12:3456 …：紀錄裡 [page] 那行講的位置，是原始碼的哪一行。
// 要在出錯的那一版跑：檔名跟著內容變，對不上就是版本不對。
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const asked = process.argv.slice(2).join(' ').match(/[\w.-]+\.js:\d+:\d+/g); if (!asked) { console.log('把 [page] 那行的位置貼在後面，例如：npm run where -- index-3OCXUDbw.js:31:20'); process.exit(1); }
const dir = mkdtempSync(join(tmpdir(), 'where-'));
execFileSync('npx', ['vite', 'build', '--sourcemap', 'hidden', '--outDir', dir, '--logLevel', 'error'], { stdio: 'inherit' });
for (const at of asked) {
  const [file, line, col] = at.split(':'), map = join(dir, 'assets', file + '.map'); if (!existsSync(map)) { console.log(`${at}　這一版沒有這個檔。切到出錯的那一版，npm ci 之後再跑`); continue; }
  const e = new SourceMap(JSON.parse(readFileSync(map, 'utf8'))).findEntry(+line - 1, +col - 1) as { originalSource?: string; originalLine?: number }; console.log(`${at}　${e.originalSource ? `${relative('.', resolve(dir, 'assets', e.originalSource))}:${e.originalLine! + 1}` : '對不到'}`);
}
rmSync(dir, { recursive: true });

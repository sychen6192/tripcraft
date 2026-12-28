// npm run sync:skill：從 travel-plan-tw 拿最新的引擎、資料契約和範例。skill/ 底下不要手改，會被這支蓋掉
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = 'https://github.com/sychen6192/travel-plan-tw', tmp = mkdtempSync(join(tmpdir(), 'skill-'));
try {
  execFileSync('git', ['clone', '--quiet', '--depth', '1', REPO, tmp], { stdio: 'inherit' });
  const sha = execFileSync('git', ['-C', tmp, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  for (const d of ['assets', 'references', 'samples']) rmSync(join('skill', d), { recursive: true, force: true });
  for (const d of ['assets', 'references']) cpSync(join(tmp, 'travel-plan-tw', d), join('skill', d), { recursive: true });
  mkdirSync('skill/samples', { recursive: true });
  for (const f of readdirSync(join(tmp, 'samples'))) if (f.endsWith('.trip.json')) cpSync(join(tmp, 'samples', f), join('skill/samples', f));
  cpSync(join(tmp, 'LICENSE'), 'skill/LICENSE');
  writeFileSync('skill/VERSION', `${REPO}/tree/${sha}\n`);
  console.log(`skill/ 已更新到 ${sha.slice(0, 7)}。跑一次 npm test 和 npm run build 確認沒壞。`);
} finally { rmSync(tmp, { recursive: true, force: true }); }

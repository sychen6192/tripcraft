// npm run sync:skill：從 travel-plan-tw 拿最新的引擎、資料契約和範例。skill/ 底下不要手改，會被這支蓋掉
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = 'https://github.com/sychen6192/travel-plan-tw', tmp = mkdtempSync(join(tmpdir(), 'skill-')), from = join(tmp, 'travel-plan-tw');
try {
  execFileSync('git', ['clone', '--quiet', '--depth', '1', REPO, tmp], { stdio: 'inherit' });
  const sha = execFileSync('git', ['-C', tmp, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const version = /^\s*version:\s*"?([\d.]+)/m.exec(readFileSync(join(from, 'SKILL.md'), 'utf8'))?.[1] ?? '0';
  for (const d of ['assets', 'references', 'samples']) rmSync(join('skill', d), { recursive: true, force: true });
  for (const f of ['assets', 'references', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) cpSync(join(from, f), join('skill', f), { recursive: true });
  mkdirSync('skill/samples', { recursive: true });
  for (const f of readdirSync(join(tmp, 'samples'))) if (f.endsWith('.trip.json')) cpSync(join(tmp, 'samples', f), join('skill/samples', f));
  writeFileSync('skill/VERSION', `${version} ${REPO}/tree/${sha}\n`);
  console.log(`skill/ 已更新到 ${version}（${sha.slice(0, 7)}）。接著跑 npm run typecheck && npm test && npm run build && npm run build:artifact && npm run test:e2e，確認沒壞。`);
} finally { rmSync(tmp, { recursive: true, force: true }); }

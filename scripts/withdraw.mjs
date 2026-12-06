#!/usr/bin/env node
// 撤回：删除条目并写 tombstones/<id>.json，开 PR 等所有者批准。
// 用法：withdraw.mjs --id <entry-id> --reason "..." [--by owner] [--repo-dir <path>]
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const id = opt('--id');
const reason = opt('--reason') || '';
const by = opt('--by') || 'owner';
const repo = resolve(opt('--repo-dir') || process.cwd());
const repoSlug = opt('--repo') || process.env.GH_REPO;
if (!id) { console.error('用法：withdraw.mjs --id <entry-id> --reason "..." [--by owner] --repo <owner/repo>'); process.exit(1); }
if (!repoSlug) { console.error('缺少 --repo OWNER/REPO 或 GH_REPO'); process.exit(1); }
const gh = process.env.GH_BIN || (existsSync(join(homedir(), '.local', 'bin', 'gh')) ? join(homedir(), '.local', 'bin', 'gh') : 'gh');
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

async function findEntry() {
  const candidates = [join(repo, 'shared', 'entries', id + '.json')];
  for (const d of await readdir(join(repo, 'agents'), { withFileTypes: true }).catch(() => [])) {
    if (d.isDirectory()) candidates.push(join(repo, 'agents', d.name, 'entries', id + '.json'));
  }
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

const entryPath = await findEntry();
if (!entryPath) { console.error('找不到条目：' + id); process.exit(1); }
const entry = JSON.parse(await readFile(entryPath, 'utf8'));
git('fetch', 'origin', 'main');
const branch = 'sync/withdraw-' + id.slice(0, 8);
git('checkout', '-B', branch, 'origin/main');
git('rm', '-q', entryPath.replace(repo + '/', ''));
const tombDir = join(repo, 'tombstones');
await mkdir(tombDir, { recursive: true });
const tomb = { id, at: new Date().toISOString(), by, reason };
await writeFile(join(tombDir, id + '.json'), JSON.stringify(tomb, null, 2) + String.fromCharCode(10));
git('add', join(tombDir, id + '.json'));
git('commit', '-m', 'withdraw: ' + entry.title);
git('push', '-u', 'origin', branch, '--force-with-lease');
const out = execFileSync(gh, ['pr', 'create', '--repo', repoSlug, '--base', 'main', '--head', branch, '--title', '[withdraw] ' + entry.title, '--body', '撤回原因：' + reason + String.fromCharCode(10) + '条目：' + id + String.fromCharCode(10) + '需所有者批准。'], { encoding: 'utf8' });
console.log(out.trim());

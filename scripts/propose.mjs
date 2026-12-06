#!/usr/bin/env node
// 在共享仓里为某个 Agent 创建 sync/<agent>-<id> 分支并开 PR。
// 用法：propose.mjs --agent <name> --file <entry.json> [--repo-dir <path>]
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const agent = opt('--agent');
const file = opt('--file');
const repoSlug = opt('--repo') || process.env.GH_REPO;
const repo = resolve(opt('--repo-dir') || process.cwd());
const gh = process.env.GH_BIN || (existsSync(join(homedir(), '.local', 'bin', 'gh')) ? join(homedir(), '.local', 'bin', 'gh') : 'gh');
if (!agent || !file) { console.error('用法：propose.mjs --agent <name> --file <entry.json> --repo <owner/repo>'); process.exit(1); }
if (!repoSlug) { console.error('缺少 --repo OWNER/REPO 或 GH_REPO'); process.exit(1); }
const entry = JSON.parse(await readFile(file, 'utf8'));
if (!entry.id) { console.error('条目缺少 id'); process.exit(1); }
const branch = 'sync/' + agent + '-' + entry.id.slice(0, 8);
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
try { git('fetch', 'origin', 'main'); } catch {}
git('checkout', '-B', branch, 'origin/main');
const dir = join(repo, 'agents', agent, 'entries');
await mkdir(dir, { recursive: true });
const target = join(dir, entry.id + '.json');
await writeFile(target, JSON.stringify(entry, null, 2) + '\n');
git('add', target);
git('commit', '-m', 'propose(' + agent + '): ' + entry.title);
git('push', '-u', 'origin', branch, '--force-with-lease');
const out = execFileSync(gh, ['pr', 'create', '--repo', repoSlug, '--base', 'main', '--head', branch, '--title', '[' + agent + '] ' + entry.title, '--body', '状态：' + entry.status + '\n范围：' + entry.scope + '\n来源：' + (entry.source?.ref || '') + '\n\n由 ' + agent + ' 提交，等待所有者/发布流程。'], { encoding: 'utf8' });
console.log(out.trim());

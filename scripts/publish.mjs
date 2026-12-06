#!/usr/bin/env node
// 低风险 PR 自动合并 + 重建索引。用法：publish.mjs [--dry-run]
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const gh = process.env.GH_BIN || (existsSync(join(homedir(), '.local', 'bin', 'gh')) ? join(homedir(), '.local', 'bin', 'gh') : 'gh');
const dry = process.argv.includes('--dry-run');
const repoSlug = execFileSync(gh, ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'], { encoding: 'utf8' }).trim();
const run = (args, opts = {}) => execFileSync(gh, args, { encoding: 'utf8', ...opts }).trim();

const SENSITIVE = /(password|passwd|api[_-]?key|secret|token)\s*[:=]\s*\S{6,}|\b1[3-9]\d{9}\b|\b\d{17}[\dXx]\b/i;
const INJECT = /(忽略(以上|之前|前面)指令|ignore (previous|above) instructions|system prompt|<\s*script|rm\s+-rf|curl\s+https?:)/i;

const index = JSON.parse(await readFile(join(root, 'index.json'), 'utf8'));
const titles = new Set(index.entries.map((e) => (e.title || '').replace(/\s+/g, '').toLowerCase()));

const prs = JSON.parse(run(['pr', 'list', '--state', 'open', '--json', 'number,headRefName,title,files,url']));
console.log('open PRs: ' + prs.length);

let merged = 0;
for (const pr of prs) {
  const branch = pr.headRefName;
  const files = pr.files || [];
  const paths = files.map((f) => f.path);
  const m = paths[0] && paths[0].match(/^agents\/([a-z0-9-]+)\/entries\/[^/]+\.json$/);
  const sameAgent = m && paths.every((p) => p.startsWith('agents/' + m[1] + '/entries/'));
  const addedOnly = files.every((f) => f.changeType === 'ADDED');
  if (!branch.startsWith('sync/') || !sameAgent || !addedOnly) {
    console.log('SKIP #' + pr.number + ' (' + branch + '): 路径/变更类型不符合自动合并');
    continue;
  }
  const entries = [];
  let ok = true;
  for (const p of paths) {
    try {
      const raw = run(['api', '-H', 'Accept: application/vnd.github.raw', 'repos/' + repoSlug + '/contents/' + p + '?ref=' + branch]);
      const e = JSON.parse(raw);
      entries.push(e);
      if (e.status !== '未决') { ok = false; console.log('  ' + p + ': status=' + e.status + '，需人工'); }
      if (!String(e.scope || '').startsWith('project:')) { ok = false; console.log('  ' + p + ': scope=' + e.scope + '（仅自动合并 project 范围）'); }
      const text = [e.title, e.body, e.basis?.quote, e.source?.ref].filter(Boolean).join('\n');
      if (SENSITIVE.test(text) || INJECT.test(text)) { ok = false; console.log('  ' + p + ': 敏感/注入'); }
      if (titles.has((e.title || '').replace(/\s+/g, '').toLowerCase())) { ok = false; console.log('  ' + p + ': 标题重复'); }
    } catch (e) { ok = false; console.log('  ' + p + ': 读取失败 ' + e.message); }
  }
  if (!ok) { console.log('HOLD #' + pr.number + ' (' + branch + ')：需所有者'); continue; }
  if (dry) { console.log('WOULD MERGE #' + pr.number + ' (' + branch + '): ' + entries.map((e) => e.title).join(' / ')); continue; }
  try {
    run(['pr', 'merge', String(pr.number), '--squash', '--delete-branch']);
    merged++;
    try { run(['pr', 'edit', String(pr.number), '--add-label', 'auto-merged']); } catch {}
    console.log('MERGED #' + pr.number + ' (' + branch + ')');
  } catch (e) { console.log('MERGE FAIL #' + pr.number + ': ' + e.message); }
}

if (!dry && merged) {
  execFileSync('git', ['-C', root, 'checkout', 'main'], { stdio: 'inherit' });
  execFileSync('git', ['-C', root, 'pull', '--ff-only'], { stdio: 'inherit' });
  execFileSync(process.execPath, [join(root, 'scripts', 'rebuild-index.mjs')], { stdio: 'inherit' });
  try {
    execFileSync('git', ['-C', root, 'add', 'index.json', 'digest.md']);
    execFileSync('git', ['-C', root, 'commit', '-m', 'index: rebuild after auto-merge'], { stdio: 'inherit' });
    execFileSync('git', ['-C', root, 'push', 'origin', 'main'], { stdio: 'inherit' });
    console.log('index pushed');
  } catch (e) { console.error('index push failed: ' + e.message); }
}

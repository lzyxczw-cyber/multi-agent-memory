#!/usr/bin/env node
// 生成周报：reports/weekly-YYYY-MM-DD.md
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const gh = process.env.GH_BIN || (existsSync(join(homedir(), '.local', 'bin', 'gh')) ? join(homedir(), '.local', 'bin', 'gh') : 'gh');
const ghJson = (args) => JSON.parse(execFileSync(gh, args, { encoding: 'utf8' }));
const index = JSON.parse(await readFile(join(root, 'index.json'), 'utf8'));
const mirrorPath = join(homedir(), '.agent-memory', 'mirror', 'sync-status.json');
let mirror = null;
try { mirror = JSON.parse(await readFile(mirrorPath, 'utf8')); } catch {}
const since = new Date(Date.now() - 7 * 864e5).toISOString();
const merged = ghJson(['pr', 'list', '--state', 'merged', '--limit', '100', '--json', 'number,title,mergedAt,headRefName,labels']).filter((p) => p.mergedAt >= since);
const isAuto = (p) => (p.labels || []).some((l) => l.name === 'auto-merged');
const auto = merged.filter(isAuto);
const manual = merged.filter((p) => !isAuto(p));
const open = ghJson(['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,title,headRefName']);
let commits = '';
try { commits = execFileSync('git', ['-C', root, 'log', '--since=7 days ago', '--no-merges', '--oneline'], { encoding: 'utf8' }).trim(); } catch {}
const tombstones = index.tombstones || [];
const latest = tombstones[0];
let delay = null;
if (latest && mirror && mirror.ok && mirror.at) delay = Math.max(0, Math.round((new Date(mirror.at) - new Date(latest.at)) / 1000));

const L = [];
L.push('# 记忆周报 ' + new Date().toISOString().slice(0, 10), '');
L.push('## 库状态', '');
L.push('- 总条数：' + index.counts.total + '（撤回 ' + (index.counts.tombstones || 0) + ' 条）');
L.push('- 状态：' + Object.entries(index.counts.byStatus).map(([k, v]) => k + ' ' + v).join(' / '));
L.push('- 归属：' + Object.entries(index.counts.byOwner).map(([k, v]) => k + ' ' + v).join(' / '));
L.push('', '## 自动合并（低风险）', '');
if (!auto.length) L.push('- 无');
for (const p of auto) L.push('- #' + p.number + ' ' + p.title + '（' + p.mergedAt.slice(0, 10) + '）');
L.push('', '## 人工合并', '');
if (!manual.length) L.push('- 无');
for (const p of manual) L.push('- #' + p.number + ' ' + p.title + '（' + p.mergedAt.slice(0, 10) + '）');
L.push('', '## 待所有者处理', '');
if (!open.length) L.push('- 无');
for (const p of open) L.push('- #' + p.number + ' ' + p.title + '（' + p.headRefName + '）');
L.push('', '## 撤回', '');
if (!tombstones.length) L.push('- 无');
for (const t of tombstones.slice(0, 5)) L.push('- ' + t.id.slice(0, 8) + ' · ' + (t.at || '').slice(0, 10) + ' · ' + (t.reason || ''));
L.push('', '## 指标', '');
L.push('- 自动合并：' + auto.length + ' 条；人工合并：' + manual.length + ' 条');
L.push('- 撤回传播延迟：' + (delay === null ? '无样本' : delay + ' 秒（最近一次 tombstone 到镜像）'));
L.push('- 镜像：' + (mirror ? (mirror.ok ? 'ok ' + String(mirror.commit).slice(0, 8) + ' @ ' + mirror.at : '失败 ' + mirror.at) : '无本地镜像'));
L.push('- 单次任务加载 token：待记录');
L.push('', '## 本周提交', '');
if (!commits) L.push('- 无');
for (const c of commits.split(String.fromCharCode(10))) L.push('- ' + c);

const dir = join(root, 'reports');
await mkdir(dir, { recursive: true });
const out = join(dir, 'weekly-' + new Date().toISOString().slice(0, 10) + '.md');
await writeFile(out, L.join(String.fromCharCode(10)) + String.fromCharCode(10));
console.log(out);

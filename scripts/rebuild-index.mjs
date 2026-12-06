#!/usr/bin/env node
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

async function walk(dir) {
  try { return await readdir(dir, { withFileTypes: true }); } catch { return []; }
}

export async function build() {
  const tombstones = [];
  for (const f of (await walk(join(root, 'tombstones'))).filter((d) => d.isFile() && d.name.endsWith('.json'))) {
    try {
      const t = JSON.parse(await readFile(join(root, 'tombstones', f.name), 'utf8'));
      tombstones.push({ id: t.id, at: t.at, by: t.by, reason: t.reason || '' });
    } catch {}
  }
  const tomb = new Set(tombstones.map((t) => t.id));
  const entries = [];
  const dirs = [
    { dir: join(root, 'shared', 'entries'), owner: 'shared' },
    ...(await walk(join(root, 'agents'))).filter((d) => d.isDirectory()).map((d) => ({ dir: join(root, 'agents', d.name, 'entries'), owner: d.name }))
  ];
  for (const { dir, owner } of dirs) {
    for (const f of (await walk(dir)).filter((d) => d.isFile() && d.name.endsWith('.json'))) {
      try {
        const e = JSON.parse(await readFile(join(dir, f.name), 'utf8'));
        if (tomb.has(e.id)) continue;
        entries.push({ id: e.id, title: e.title, scope: e.scope, status: e.status, topic: e.topic || null, owner, version: e.version, updatedAt: e.updatedAt, path: join(dir, f.name).replace(root + '/', '') });
      } catch {}
    }
  }
  entries.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const counts = {
    total: entries.length,
    tombstones: tombstones.length,
    byStatus: entries.reduce((m, e) => (m[e.status] = (m[e.status] || 0) + 1, m), {}),
    byOwner: entries.reduce((m, e) => (m[e.owner] = (m[e.owner] || 0) + 1, m), {})
  };
  tombstones.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { generatedAt: new Date().toISOString(), counts, tombstones, entries };
}

function digest(idx) {
  const lines = ['# 记忆摘要', '', '共 ' + idx.counts.total + ' 条 · 撤回 ' + idx.counts.tombstones + ' 条 · 生成于 ' + idx.generatedAt, '', '## 最近撤回', ''];
  if (!idx.tombstones.length) lines.push('- 无');
  for (const t of idx.tombstones.slice(0, 10)) lines.push('- ' + t.id.slice(0, 8) + ' · ' + (t.at || '').slice(0, 10) + ' · ' + (t.reason || ''));
  lines.push('', '## 状态', '');
  for (const [k, v] of Object.entries(idx.counts.byStatus)) lines.push('- ' + k + '：' + v);
  lines.push('', '## 归属', '');
  for (const [k, v] of Object.entries(idx.counts.byOwner)) lines.push('- ' + k + '：' + v);
  lines.push('', '## 最近变更', '');
  for (const e of idx.entries.slice(0, 10)) lines.push('- [' + e.id.slice(0, 8) + '] ' + e.status + ' · ' + e.scope + ' · ' + e.title + '（v' + e.version + '）');
  return lines.join(String.fromCharCode(10)) + String.fromCharCode(10);
}

async function main() {
  const idx = await build();
  await writeFile(join(root, 'index.json'), JSON.stringify(idx, null, 2) + String.fromCharCode(10));
  await writeFile(join(root, 'digest.md'), digest(idx));
  console.log('index.json / digest.md 已更新：' + idx.counts.total + ' 条，撤回 ' + idx.counts.tombstones + ' 条');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });

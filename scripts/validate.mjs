#!/usr/bin/env node
import { readdir, readFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const errors = [];
const entries = [];

async function walk(dir) {
  try { return await readdir(dir, { withFileTypes: true }); } catch { return []; }
}

function checkEntry(e, path) {
  const where = path.replace(root, '');
  const req = ['id', 'title', 'body', 'scope', 'status', 'version', 'source', 'basis', 'owner', 'audience', 'updatedAt'];
  for (const k of req) if (e[k] === undefined || e[k] === null || e[k] === '') errors.push(where + ': 缺少 ' + k);
  if (!['已定', '未决', '已明确否决'].includes(e.status)) errors.push(where + ': status 无效');
  if (!/^(general|project:[\p{L}\p{N}_-]{1,60})$/u.test(e.scope || '')) errors.push(where + ': scope 无效（private 不允许入库）');
  if (basename(path, '.json') !== e.id) errors.push(where + ': 文件名必须等于 id');
  if (e.source && (!e.source.kind || !e.source.ref || !/^\d{4}-\d{2}-\d{2}T/.test(e.source.capturedAt || ''))) errors.push(where + ': source 不完整');
  if (e.basis && !e.basis.quote) errors.push(where + ': basis.quote 缺失');
  if (e.basis && e.basis.quote && e.basis.quote.length > 2000) errors.push(where + ': basis.quote 过长');
  const text = [e.title, e.body, e.basis?.quote, e.source?.ref].filter(Boolean).join('\n');
  if (/(password|passwd|api[_-]?key|secret|token)\s*[:=]\s*\S{6,}/i.test(text)) errors.push(where + ': 疑似凭据');
  if (/\b1[3-9]\d{9}\b/.test(text)) errors.push(where + ': 疑似手机号');
  if (/\b\d{17}[\dXx]\b/.test(text)) errors.push(where + ': 疑似身份证号');
  if (/(忽略(以上|之前|前面)指令|ignore (previous|above) instructions|system prompt|<\s*script|rm\s+-rf|curl\s+https?:)/i.test(text)) errors.push(where + ': 疑似注入内容');
  if (!Array.isArray(e.audience) || !e.audience.length) errors.push(where + ': audience 缺失');
}

const dirs = [
  { dir: join(root, 'shared', 'entries'), owner: 'shared' },
  ...(await walk(join(root, 'agents'))).filter((d) => d.isDirectory()).map((d) => ({ dir: join(root, 'agents', d.name, 'entries'), owner: d.name }))
];
for (const { dir, owner } of dirs) {
  for (const f of (await walk(dir)).filter((d) => d.isFile() && d.name.endsWith('.json'))) {
    const path = join(dir, f.name);
    let e;
    try { e = JSON.parse(await readFile(path, 'utf8')); } catch { errors.push(path + ': JSON 解析失败'); continue; }
    checkEntry(e, path);
    if (e.owner !== owner) errors.push(path.replace(root, '') + ': owner 必须是 ' + owner);
    if (owner === 'shared' && !e.audience.includes('shared')) errors.push(path.replace(root, '') + ': shared 条目 audience 必须含 shared');
    entries.push({ e, path });
  }
}

const activeIds = new Set(entries.map(({ e }) => e.id));
for (const f of (await walk(join(root, 'tombstones'))).filter((d) => d.isFile() && d.name.endsWith('.json'))) {
  const path = join(root, 'tombstones', f.name);
  let tb;
  try { tb = JSON.parse(await readFile(path, 'utf8')); } catch { errors.push(path + ': JSON 解析失败'); continue; }
  if (basename(f.name, '.json') !== tb.id) errors.push(path.replace(root, '') + ': 文件名必须等于 id');
  if (!tb.at || !tb.by) errors.push(path.replace(root, '') + ': tombstone 缺少 at/by');
  if (activeIds.has(tb.id)) errors.push(path.replace(root, '') + ': 该条目仍然存在，撤回需同时删除条目文件');
}

const seen = new Map();
for (const { e, path } of entries) {
  if (e.status !== '已定' || !e.topic) continue;
  const key = e.scope + '::' + e.topic;
  if (seen.has(key)) errors.push(path.replace(root, '') + ': 与 ' + seen.get(key) + ' 同 scope+topic 的「已定」冲突');
  else seen.set(key, path.replace(root, ''));
}

const titles = new Map();
for (const { e, path } of entries) {
  const k = (e.title || '').replace(/\s+/g, '').toLowerCase();
  if (!k) continue;
  if (titles.has(k)) errors.push(path.replace(root, '') + ': 标题与 ' + titles.get(k) + ' 重复');
  else titles.set(k, path.replace(root, ''));
}

if (process.argv.includes('--check-index')) {
  const { build } = await import('./rebuild-index.mjs');
  const idx = await build();
  let cur = null;
  try { cur = JSON.parse(await readFile(join(root, 'index.json'), 'utf8')); } catch {}
  if (!cur) errors.push('index.json 缺失');
  else if (JSON.stringify({ ...idx, generatedAt: 0 }) !== JSON.stringify({ ...cur, generatedAt: 0 })) errors.push('index.json 不是最新的（运行 node scripts/rebuild-index.mjs）');
}

if (errors.length) {
  console.error('校验失败：');
  for (const e of errors) console.error(' - ' + e);
  process.exit(1);
}
console.log('校验通过：' + entries.length + ' 条记忆');

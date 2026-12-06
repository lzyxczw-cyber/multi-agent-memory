#!/usr/bin/env node
// 静默镜像共享记忆仓库，写 sync-status.json。用法：mirror.mjs --config <json>
import { readFile, writeFile, mkdir, rename, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const configPath = opt('--config', join(homedir(), 'agent-memory', 'mirror-config.json'));
const cfg = JSON.parse(await readFile(configPath, 'utf8'));
const mirrorDir = (cfg.mirror || '~/.agent-memory/mirror').replace('~', homedir());
const repoUrl = cfg.repo;
if (!repoUrl) { console.error('配置缺少 repo'); process.exit(1); }

const statusPath = join(mirrorDir, 'sync-status.json');
const alertLog = join(homedir(), 'agent-memory', 'alerts.log');
let prev = null;
try { prev = JSON.parse(await readFile(statusPath, 'utf8')); } catch {}
const alert = async (kind, msg) => {
  try { await appendFile(alertLog, new Date().toISOString() + ' [' + kind + '] ' + msg + String.fromCharCode(10)); } catch {}
  try { execFileSync('osascript', ['-e', 'display notification "' + msg.replace(/"/g, "'") + '" with title "agent 记忆镜像 ' + kind + '"']); } catch {}
};
const writeStatus = async (data) => { try { await writeFile(statusPath, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 }); } catch {} };

try {
  await mkdir(mirrorDir, { recursive: true, mode: 0o700 });
  let healthy = false;
  try {
    execFileSync('git', ['-C', mirrorDir, 'rev-parse', '--git-dir'], { encoding: 'utf8', stdio: 'ignore' });
    execFileSync('git', ['-C', mirrorDir, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: 'ignore' });
    healthy = true;
  } catch {}
  if (!healthy) {
    try { const st = await stat(mirrorDir); if (st.isDirectory()) await rename(mirrorDir, mirrorDir + '.broken-' + Date.now()); } catch {}
    execFileSync('git', ['clone', '--depth=1', repoUrl, mirrorDir], { encoding: 'utf8', stdio: 'pipe' });
  }
  execFileSync('git', ['-C', mirrorDir, 'fetch', '--depth=1', 'origin', 'main'], { encoding: 'utf8', stdio: 'pipe' });
  execFileSync('git', ['-C', mirrorDir, 'reset', '--hard', 'origin/main'], { encoding: 'utf8', stdio: 'pipe' });
  const commit = execFileSync('git', ['-C', mirrorDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  let counts = null;
  try { counts = JSON.parse(await readFile(join(mirrorDir, 'index.json'), 'utf8')).counts; } catch {}
  await writeStatus({ ok: true, at: new Date().toISOString(), commit, counts });
  if (prev && prev.ok === false) await alert('恢复', '镜像已恢复 ' + commit.slice(0, 8));
  console.log('mirror ok ' + commit.slice(0, 8) + ' entries=' + (counts?.total ?? '?'));
} catch (e) {
  try { await mkdir(mirrorDir, { recursive: true, mode: 0o700 }); } catch {}
  await writeStatus({ ok: false, at: new Date().toISOString(), error: String(e.message || e).slice(0, 300) });
  if (!prev || prev.ok !== false) await alert('失败', String(e.message || e).slice(0, 120));
  console.error('mirror failed: ' + (e.message || e));
  process.exit(1);
}

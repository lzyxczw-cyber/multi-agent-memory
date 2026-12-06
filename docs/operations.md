# 运维手册

## 日常

- 看摘要：`~/.agent-memory/mirror/digest.md`；
- 审 PR：GitHub Pull requests；低风险自动合并，高风险人工；
- 每周看周报：`reports/weekly-<date>.md`。

## 镜像

配置 `~/.agent-memory/config.json`，然后：

```bash
node scripts/mirror.mjs --config ~/.agent-memory/config.json
```

建议每小时运行。macOS 可用 LaunchAgent，Linux 用 cron：

```
0 * * * * node /path/to/repo/scripts/mirror.mjs --config ~/.agent-memory/config.json
```

失败会写 `sync-status.json`（`ok:false`）并保留上一份快照；如需要可在脚本外接通知。

## 发布

```bash
node scripts/publish.mjs
```

建议每晚跑一次（cron / LaunchAgent）。只合并 `sync/*` 分支里「仅新增、全部未决、`project:` 范围、无敏感/注入、无重复标题」的 PR，合并后重建索引并推送。

## 校验

```bash
node scripts/validate.mjs
node scripts/rebuild-index.mjs
```

CI 在 PR 和 main 推送时自动跑 `validate`。

## 撤回

```bash
node scripts/withdraw.mjs --id <id> --reason "..." --by owner --repo <owner>/<repo>
```

撤回 PR 属高风险，需要人工合并。

## 回滚

- 单条：在 GitHub 上 revert 对应提交；
- 全库：镜像回退到上一个 commit，重新运行 mirror；
- 仓库：Git 历史即备份，可 checkout 任意版本。

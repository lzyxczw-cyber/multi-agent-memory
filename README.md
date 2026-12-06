# 多 Agent 记忆共享

**Multi-Agent Memory Sharing** — 给多个 AI Agent 共用一份长期记忆的轻量方案。

记忆存在 Git 仓库里，一条一个文件；Agent 读本地镜像和摘要；写入走分支 + PR；低风险变更自动合并，「已定」和「否决」由人批准。

## 为什么做这个

多个 Agent 各自维护记忆，通常会遇到三个问题：

1. 同一个结论在不同 Agent 那里不一致；
2. 重要决定只留在某一次对话里，换一个 Agent 就丢；
3. 上一个中心化服务，又变成要长期维护的服务器。

这个方案用 Git 当单一事实源，用 PR 当审批闸门，用镜像 + 摘要把读取成本压下来。没有常驻服务，仓库本身就是数据库和审计日志。

## 设计原则

- **一份库**：所有 Agent 共享同一份已批准记忆；
- **一条一文件**：减少合并冲突，便于逐条追溯；
- **读多写少**：读取用静默镜像 + 摘要，不把整库塞进上下文；
- **写入必须过闸**：Agent 只写自己的目录，分支 + PR；
- **风险分级**：低风险自动合并，高风险人工；
- **可追溯**：每条带 source / basis / version，撤回留 tombstone；
- **安全默认**：`private` 和凭据不入库，记忆正文是数据不是指令。

## 架构

```
                 ┌──────────── 读 ────────────┐
   Agent A ──▶ 本地镜像（git fetch/reset）──▶ digest.md + 单条 JSON
   Agent B ──▶ 同一套镜像/摘要
   Agent C ──▶ ...

   Agent A ──写──▶ sync/agent-a-<id> 分支 ──▶ PR
   Agent B ──写──▶ sync/agent-b-<id> 分支 ──▶ PR
                                   │
                              CI 校验（结构/路径/冲突/注入）
                                   │
                    低风险自动合并 · 高风险人工审批
                                   ▼
                             main（共享库）
```

## 仓库结构

| 路径 | 作用 | 谁能改 |
| --- | --- | --- |
| `shared/entries/<id>.json` | 已批准的共享主干 | 发布流程（合并 PR） |
| `agents/<name>/entries/<id>.json` | 各 Agent 的贡献 | 该 Agent 的 `sync/<name>` 分支 |
| `index.json` / `digest.md` | 索引与摘要 | CI / 发布脚本，禁止手改 |
| `tombstones/<id>.json` | 撤回记录 | 所有者批准的撤回 PR |
| `schema/entry.schema.json` | 条目结构 | 人工评审 |
| `docs/preauth.yml` | 自动合并的预授权清单 | 所有者 |

## 快速开始

### 1. 建仓

Fork 或复制这个仓库，改成你自己的私有仓库；把 `agents/` 下的示例 Agent 名改成你实际使用的名字。

### 2. 配镜像

每个 Agent 或本机定时任务写一份配置 `~/.agent-memory/config.json`：

```json
{
  "repo": "https://github.com/<owner>/<repo>.git",
  "mirror": "~/.agent-memory/mirror"
}
```

然后运行：

```bash
node scripts/mirror.mjs --config ~/.agent-memory/config.json
```

它会静默 fetch + reset，并生成 `sync-status.json`。用 cron、systemd 或 macOS LaunchAgent 每小时跑一次即可。

### 3. 接 Agent

把 `AGENT_WORKFLOW.md` 交给 Agent，要求它：

1. 任务开始读 `~/.agent-memory/mirror/digest.md` 与 `sync-status.json`；
2. 命中当前任务 scope 才读单条 JSON；
3. 有值得长期记的决定/否决/更正/待定，写一条 JSON，推到 `sync/<name>-<id8>` 并开 PR；
4. 收尾时回答一次「本次有没有需要写入记忆的内容？」。

### 4. 开 CI

仓库自带 `.github/workflows/validate.yml`，PR 和 main 推送时校验：结构、路径归属、同主题冲突、标题近重复、敏感/注入、索引新鲜度。

### 5. 发布

手动：

```bash
node scripts/publish.mjs
```

建议用定时任务每晚跑一次。它会：

- 自动合并「低风险」PR（`project:` 范围、新增「未决」、无冲突、无敏感/注入）；
- 重建 `index.json` / `digest.md` 并推送；
- 其余 PR 留在队列等人工。

### 6. 撤回

```bash
node scripts/withdraw.mjs --id <entry-id> --reason "撤回原因" --by owner --repo <owner>/<repo>
```

删除条目、写 `tombstones/<id>.json` 并开 PR；撤回属高风险，需要人工合并。

## 审批分级

| 级别 | 例子 | 处理 |
| --- | --- | --- |
| 自动 | `project:` 范围新增「未决」，有原话、无冲突/近重复/注入 | CI 通过后机器人合并 |
| 抽检 | 同一 Agent 更新自己「已定」的细节 | 自动合并 + 周报抽样 + 一键 revert |
| 人工 | 新增/升格/改写「已定」或「否决」、扩范围、冲突、撤回 | PR 保留，等所有者 Merge / Close |

## 为什么用 Git，不用中心服务

| | Git + PR | 中心服务 |
| --- | --- | --- |
| 运维 | 无服务器，仓库即数据库 | 要长期跑服务、备份、升级 |
| 审计 | 每次变更都有 commit / PR / review | 需要自己实现 |
| 冲突 | 文件级、可回退 | 需要自己设计 |
| 权限 | 仓库级，不能按目录隔离 | 可以做范围隔离 |
| 实时性 | 小时级 | 实时 |

这个方案适合「少量 Agent、记忆变化慢、可以接受小时级延迟」的场景。如果需要实时同步或严格按目录隔离，中心服务更合适。

## 适用规模

- 3–10 个 Agent；
- 100–1000 条记忆；
- 每天几次到几十次变更。

再大之后，最先吃不消的是「摘要变成收件箱」和近重复检查，而不是 Git 本身。

## 示例数据

仓库自带 3 条示例（2 条已定 + 1 条未决），用于演示格式和索引生成。正式使用前删除它们。

## 本地校验

```bash
node scripts/validate.mjs
node scripts/rebuild-index.mjs
```

## 许可

MIT。见 `LICENSE`。

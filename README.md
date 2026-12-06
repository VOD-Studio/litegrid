# litegrid

表单配置、移动端优先的问题整改填报与打包导出平台。无前台门户，仅包含**管理后台**与**分享填报页**两套独立页面壳。

## 核心能力

- **表单与分享链接（Form / Share Link）**：管理生命周期（`draft` / `open` / `closed`），生成高熵可轮换的公开分享链接，支持可选表单口令与责任人直达链接。
- **名单与问题下发（Assignee / Issue）**：支持批量粘贴/复用责任人名单、单条或批量向多人/全员下发问题与现场原图，并支持共用表单自主填报模式。
- **移动端整改填报（Rectification）**：责任人免登录打开分享页，上传整改前后照片与说明；管理员可审阅或驳回（`pending` / `rectified` / `rejected`）并实时查看整改进度。
- **异步打包导出（Export Package）**：按表单、责任人或状态异步生成 ZIP 导出包，内含带嵌入缩略图的 Excel 汇总/明细表及分类整理的原始/整改照片目录。

## 技术栈与架构

- **后端（`api/`）**：Go 1.26、Chi、PostgreSQL 16（`pgx/v5`，不引入 Redis，见 [ADR-0003](docs/adr/0003-postgres-only-backend-and-spa-frontend.md)）、`go-playground/validator/v10`、`zerolog`、`excelize/v2`。采用 DDD 分层（`domain` / `application` / `infrastructure` / `interfaces`）与 `internal/app` 手工装配容器，本地磁盘卷存储图片（见 [ADR-0002](docs/adr/0002-local-file-storage-behind-port.md)）。
- **前端（`web/`）**：React 19、Vite 8（纯 SPA，不上 SSR）、TanStack 全家桶（Router / Query / Form / Table）、HeroUI v3、Zod、Tailwind CSS v4、Zustand、Biome、Vitest。包管理固定使用 `pnpm`（`packageManager: pnpm@11.9.0`）。

```text
.
├── api/                 # Go 后端服务（cmd/server、cmd/migrate、cmd/seed、migrations）
├── web/                 # React 19 SPA 前端（FSD 分层：routes/widgets/features/entities/shared）
├── deploy/              # 生产 Nginx 反代配置与 Compose CI 覆盖文件
├── scripts/             # 本地 dev.sh、CI 门禁脚本、事务化部署脚本 deploy-release.py 及单测
├── docs/                # ADR 架构决策、Agent 协作约定与发布运维手册
├── docker-compose.yml   # 生产容器编排（Podman / Docker Compose + nginx-proxy）
├── docker-compose.dev.yml
└── Makefile             # 常用开发与本地 CI 命令入口
```

## 本地快速启动

### 前置条件

- Go `1.26+`
- Node.js `22+` 与 `pnpm` `11.9.0`（可通过 `corepack enable` 自动对齐）
- Docker 或 Podman（用于启动本地 PostgreSQL 16）

### 一键启动

```bash
cp .env.example .env   # 可选，缺省自带本地开发配置
cd web && pnpm install --frozen-lockfile && cd ..
make dev               # 启动 PostgreSQL (:5433)、API (:8080) 与前端 (:5173)
```

- 后端健康检查：`GET http://127.0.0.1:8080/api/health`（含 3 秒超时数据库连通性探活）
- 默认本地引导超管：`admin` / `admin123456`
- 如需写入示范表单与模拟数据：`make api-seed`

### 常用命令

| 命令 | 说明 |
| :--- | :--- |
| `make dev` | 一键启动数据库、后端 API 与前端开发服务器（支持局域网手机访问） |
| `make dev-db` / `make dev-db-down` | 启动或停止本地开发 PostgreSQL（自动建 `litegrid_test` 测试库） |
| `make api-migrate` / `make api-seed` | 执行数据库迁移 / 写入示范种子数据 |
| `make api-lint` / `make api-test` | 运行 `go vet` + `golangci-lint` / 后端单元与全路由集成测试 |
| `make web-lint` / `make web-typecheck` | 运行 Biome 格式化与 lint / `tsr generate` + `tsc --noEmit` |
| `make web-test` / `make web-build` | 运行 Vitest 测试 / 构建前端生产包 |
| `make scripts-test` | 运行 CI 与部署脚本的 Python 单元测试 |
| `make ci` | 串联运行与 GitHub Actions 对齐的本地全量检查 |

## 生产部署与 CI/CD

生产环境基于单机 **Podman / Docker Compose** 部署，接入外部 `nginx-proxy` 与 Let's Encrypt 自动 HTTPS（详见 [release-runbook.md](docs/deploy/release-runbook.md)）。

### 环境变量

复制 [.env.prod.example](.env.prod.example) 为服务器部署目录（默认 `/root/docker/litegrid`）下的 `.env` 并设权限 `chmod 600 .env`。所有敏感字段均在 [docker-compose.yml](docker-compose.yml) 中采用 `${VAR:?required}` 强制校验，无明文默认密码。

### 工作流总览

| 工作流 | 触发条件 | 职责 |
| :--- | :--- | :--- |
| [ci.yml](.github/workflows/ci.yml) | PR / `push` 到 `main` / 手动 | PR 按变更路径增量检查；`main` 全量验收（Go lint/build/race 集成测试、Web Biome/路由树漂移/TS/Vitest/build、`actionlint`/`shellcheck`/Compose/`nginx -t`、依赖漏洞告警），构建并推送 `ghcr.io/vod-studio/litegrid-{api,web}`，产出不可变 `@sha256:` `release-manifest` |
| [deploy.yml](.github/workflows/deploy.yml) | `main` CI 成功后自动 / 手动 | `prepare` 在托管机下载并验签清单；`deploy` 在受限组织 Runner `[self-hosted, rua]` 上执行 `scripts/deploy/deploy-release.py`（`pg_dump` 备份 → 独立 `/app/litegrid-migrate` → 不可变 digest 切换 → 重建 `web` 规避 502 → 绕过代理直连公网验收 → 失败自动恢复） |
| [release.yml](.github/workflows/release.yml) | 推送 `v*.*.*` Tag | 校验提交属于 `main` 与成功 CI 证据，直接为原 digest 追加版本镜像标签（零重构建），创建 GitHub Release 并附带 `release-manifest` |
| [pick-runner.yml](.github/workflows/pick-runner.yml) | 内部复用 | 当 `SELF_HOSTED_RUNNER=true` 且在线空闲时优先调度组织级 `omarchy` Runner，否则自动回退 `ubuntu-latest` |

- **失败告警**：`main` CI 或生产 Deploy 失败时，由 [.github/actions/deploy-alert](.github/actions/deploy-alert/action.yml) 自动创建或追加 GitHub Issue（按 `run_id` 去重）并 `@` 维护者（可通过 repo variable `DEPLOY_ALERT_MENTIONS` 自定义）。
- **依赖更新**：[.github/dependabot.yml](.github/dependabot.yml) 每月按组提交 Go、pnpm、GitHub Actions 与 Dockerfile 的依赖升级 PR。

### 常用发布与回滚操作

```bash
# 打 SemVer 标签归档镜像并发布 GitHub Release
git tag v1.0.0 && git push origin v1.0.0

# 一键回滚到上一个健康归档（同时写入 paused.json 暂停后续自动部署）
gh workflow run deploy.yml --ref main -f rollback=previous -f reason="线上回退说明"

# 修复合并并通过 CI 后，显式解除暂停并恢复正向部署
gh workflow run deploy.yml --ref main -f resume=true -f reason="修复已验证"
```

## 相关文档

- 领域术语与统一语言：[CONTEXT.md](CONTEXT.md)
- 架构约束与提交规范：[AGENTS.md](AGENTS.md)
- 架构决策记录（ADR）：[docs/adr/](docs/adr/)
- 发布、回滚与 Runner 运维手册：[docs/deploy/release-runbook.md](docs/deploy/release-runbook.md)

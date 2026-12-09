# litegrid 发布、回滚与 CI/CD 运维手册

本仓库对齐 `VOD-Studio/violet` 现有基础设施：

- **镜像仓库**：GitHub Container Registry（`ghcr.io/vod-studio/litegrid-{api,web}`），全链路使用不可变 `@sha256:` digest，**不依赖 `latest`**。
- **CI Runner**：优先复用组织级 `omarchy`（`id: 216`，`vod-omarchy-docker-01`），未开启开关或离线时自动回退 `ubuntu-latest`；国内自托管机自动切换 `goproxy.cn` 与阿里云 APK 源。
- **生产 Runner**：运行在生产机 `VM-0-16-rockylinux` 上的 `[self-hosted, rua]`，经本机代理 `http://127.0.0.1:20171` 拉取 GHCR，公网健康验收显式**绕过代理直连** `https://litegrid.xunrua.top`。
- **失败告警**：复用零配置 GitHub Issue 告警（`.github/actions/deploy-alert`），按 `run_id` 去重，恢复后手动关闭对应 Issue。

---

## 1. 首次上线前一次性配置

### 1.1 将生产机 `rua` 升级为组织级 Runner（或并行挂载）

当前 `VM-0-16-rockylinux` 上的 `rua`（`id: 24`，标签 `rua,mishio`）仅注册在 `VOD-Studio/violet` 仓库级。GitHub 不支持网页一键转换仓库级 Runner，需要 **移除旧注册 → 重新注册到 `VOD-Studio` 组织**（保留 `rua,mishio` 标签，确保 `violet` 的 `deploy.yml` 零改动）：

1. **在 GitHub 组织后台准备 Runner Group**（`https://github.com/organizations/VOD-Studio/settings/actions/runner-groups`）：
   - 新建组（例如 `production-rua`），`Repository access` 选择 **Selected repositories**，仅勾选 `violet` 与 `litegrid`。
   - **重要**：由于 `VOD-Studio/violet` 是 **Public** 仓库，必须勾选 **Allow public repositories**，否则 `violet` 的 `deploy.yml` 将无法调度 `rua`（两仓的 `deploy.yml` 均校验 `head_repository == github.repository` 且仅主干触发，fork PR 无法触达 `rua`）。
   - 若组织套餐支持 **Workflow access**，建议进一步限定仅允许 `deploy.yml` 调用。
   - **若为 GitHub Free 组织无法新建 Runner Group**：**不要**把生产机放进对全组织公开的 `Default` 组；改为保留 `violet` 原仓库级 Runner 不动，在同机新建第二个目录（如 `/opt/actions-runner-litegrid`）注册为 `VOD-Studio/litegrid` 仓库级 Runner 并打上 `rua` 标签，同样无需改动本仓库 workflow。

2. **在生产机 `VM-0-16-rockylinux` 上重新注册**（先确认 `violet` 当前无运行中的 Deploy）：
   ```bash
   # 在原 runner 目录停止并注销（REMOVE_TOKEN 从 violet -> Settings -> Actions -> Runners 获取）
   cd <原 runner 目录>
   sudo ./svc.sh stop
   sudo ./svc.sh uninstall
   ./config.sh remove --token <VIOLET_REMOVE_TOKEN>

   # 重新注册为组织级 runner（REG_TOKEN 从 VOD-Studio -> Settings -> Actions -> Runners -> New runner 获取）
   ./config.sh \
     --url https://github.com/VOD-Studio \
     --token <ORG_REG_TOKEN> \
     --name VM-0-16-rockylinux \
     --labels rua,mishio \
     --runnergroup production-rua \
     --unattended

   sudo ./svc.sh install
   sudo ./svc.sh start
   ```

3. **验证注册结果**：
   ```bash
   gh api orgs/VOD-Studio/actions/runners --jq '.runners[] | {id, name, status, labels: [.labels[].name]}'
   ```
   确认 `VM-0-16-rockylinux` 状态为 `online` 且包含 `rua`、`mishio`。

### 1.2 核对生产机 `.env` 与轮换旧密码

新 `docker-compose.yml` 已移除明文默认密码并改为 `${VAR:?required}` 强制校验。首次触发 CI 自动部署前，请确认服务器部署目录（默认 `/root/docker/litegrid`）下存在 `.env`（参考仓库根目录 `.env.prod.example`）且权限为 `600`：

- `POSTGRES_PASSWORD`
- `SESSION_SECRET`（建议 `openssl rand -hex 32`）
- `COOKIE_SECURE=true`（HTTPS 生产环境）
- `CORS_ORIGINS=https://litegrid.xunrua.top`
- `BOOTSTRAP_ADMIN_PASSWORD`
- `LETSENCRYPT_EMAIL`

> 若线上此前曾使用过旧 `docker-compose.yml` 中的默认密码（`mimashiadmin` 或 `litegrid_prod_change_me`），请在服务器与数据库内立即修改密码。

### 1.3 配置 GitHub 仓库 Environment、Variables 与 Branch Protection

1. **Environment**：在 `VOD-Studio/litegrid` → `Settings → Environments` 新建 **`production`**，限定 `Deployment branches` 仅允许 **`main`**。
2. **可选 Variables / Secrets**（全部有合理默认值，按需覆写）：
   | 名称 | 类型 | 默认值 | 说明 |
   | :--- | :--- | :--- | :--- |
   | `SELF_HOSTED_RUNNER` | Variable | 未设置（走 `ubuntu-latest`） | 设为 `true` 启用组织级 `omarchy` CI runner |
   | `RUNNER_STATUS_TOKEN` | Secret | 未设置 | 只读组织 `Self-hosted runners` 权限 Token（可与 `violet` 共享） |
   | `DEPLOY_DIR` | Variable | `/root/docker/litegrid` | 生产机 Compose 部署目录 |
   | `SITE_URL` | Variable | `https://litegrid.xunrua.top` | 公网直连冒烟验收地址 |
   | `DEPLOY_HTTP_PROXY` / `DEPLOY_HTTPS_PROXY` | Variable | `http://127.0.0.1:20171` | 生产机拉取 GHCR 所用代理 |
   | `DEPLOY_ALERT_MENTIONS` | Variable | `@xunrua` | 失败告警 Issue `@` 列表（例如 `@DefectingCat @xunrua @JingpengZhang`） |
3. **Branch Protection / Ruleset（`main`）**：
   - Require status checks to pass before merging，勾选 3 个必检项：**`Backend (Go)`**、**`Frontend (React)`**、**`CI Gate`**。
   - 勾选 `Require branches to be up to date before merging`。
   - 禁止 force push 与删除 `main`。
4. **本地 remote 清理（可选）**：若本地 `git remote -v` 仍指向 `VOD-Studio/litegrid-.git`，可执行：
   ```bash
   git remote set-url origin git@github.com:VOD-Studio/litegrid.git
   ```

---

## 2. 日常开发、发布与打 Tag

### 2.1 本地预检

```bash
make ci
```

依次运行 `api-lint`、`api-test`、`web-lint`、`web-typecheck`、`web-test`、`web-build` 与 `scripts-test`（与 `ci.yml` 检查项一致）。

### 2.2 日常自动发布

1. PR 指向 `main`（标题须符合 Conventional Commits：`<type>(<scope>): <subject>`）。`ci.yml` 按变更路径仅跑受影响侧检查，由 `CI Gate` 汇总。
2. 合并到 `main` 后，`ci.yml` 自动执行**全量验收**，构建并推送 `ghcr.io/vod-studio/litegrid-{api,web}:sha-<sha>`，上传绑定精确 SHA、attempt 与双侧 `@sha256:` digest 的 `release-manifest-<attempt>`。
3. `deploy.yml` 监听 `CI` 成功事件，在 `rua` 上串行执行 `scripts/deploy/deploy-release.py`：
   - 首次运行自动把线上现有容器与配置捕获为 `.releases/versions/bootstrap-<id>/` 归档基线。
   - 拉取精确 digest → `pg_dump` 压缩备份（保留最近 14 份）→ 独立执行 `/app/litegrid-migrate` → 原子写入 Compose/Nginx 配置 → 重建 `api` 并强制重建 `web`（防止 Nginx 缓存旧 `litegrid-api` IP 导致 502）→ 重载 `nginx-proxy` → 绕过代理直连验收 `/api/health`、首页 HTML 与所有同源 JS/CSS。
   - **若切换后验收失败**：屏蔽二次 `SIGINT`/`SIGTERM` 自动恢复上一个健康归档；不写入 `paused.json`；工作流仍标红并触发 `deploy-alert` 开 Issue。

### 2.3 发版 PR、SemVer Tag 与 GitHub Release

版本号由 release-please 维护，不再手动打 tag：

1. 功能 PR 合入 `main` 后，`release-please.yml` 自动创建或更新「发版 PR」（`chore(main): release x.y.z`），内容是 `.release-please-manifest.json` 版本号与 `CHANGELOG.md`。`feat` 升次版本，`fix` / `perf` / `refactor` 升修订版本；纯 `docs` / `ci` / `chore` 不触发发版。
2. 发版 PR 由 `GITHUB_TOKEN`（`github-actions[bot]`）创建时，`pull_request` 触发的 CI 会停在 `action_required` 等待批准；工作流额外 dispatch 的 `ci.yml` 只能提前验证，其检查不关联 PR，不满足 `Protect main` 的必检。合并前需批准那次 CI：Actions 页面点 **Approve and run**，或 `gh api -X POST repos/VOD-Studio/litegrid/actions/runs/<run_id>/approve`，通过后 PR 变为可合并。配置 `RELEASE_PLEASE_TOKEN`（PAT 或 GitHub App token）后由该身份创建 PR，可免去这一步。
3. 合并发版 PR 后，`main` 上的 CI 全量验收成功，`release-tag.yml` 在该提交创建 `v<版本>` tag，并以 `--ref v<版本>` dispatch `release.yml`。
4. `release.yml` 校验 tag 提交已合入 `main` 且存在完整成功 CI 证据，**不重新构建**，用 `docker buildx imagetools create` 为原 digest 追加 `:v<版本>`（正式版另加 `:v<主>.<次>`），并以 `CHANGELOG.md` 中本版说明创建带 `release-manifest-v<版本>.json` 附件的 GitHub Release。

需要补发或手动发布时，仍可直接推送 tag：

```bash
git checkout main && git pull --ff-only
git tag -a v0.2.1 -m "v0.2.1"
git push origin v0.2.1
```

`v0.1.0` 是接入 release-please 前的基线版本，对应 `#21` 合入后的 `main`；1.0 之前 `feat` 只升次版本（0.1.0 → 0.2.0）。

---

## 3. 手动部署、回滚与恢复

### 3.1 一键回滚到上一个健康版本

```bash
gh workflow run deploy.yml --ref main \
  -f rollback=previous \
  -f reason="线上接口异常，临时回退"
```

也可将 `rollback` 设为服务器 `.releases/versions/` 下的具体目录名（含首次生成的 `bootstrap-*`）。

- 手动回滚**不构建、不拉远程镜像、不执行迁移**，强制恢复完整双侧版本（`component=both`）。
- 手动回滚会写入 `.releases/paused.json`，**自动暂停后续排队的正向部署**，防止刚回滚就被新 push 顶回去。

### 3.2 解除暂停并恢复正向部署

修复合并到 `main` 且 CI 变绿后，显式传 `resume=true`：

```bash
gh workflow run deploy.yml --ref main -f resume=true -f reason="修复已验证"
```

只有部署与公网验收**全部成功**才会删除 `paused.json`。

### 3.3 指定 SHA 重部署或单侧部署

```bash
gh workflow run deploy.yml --ref main -f revision=<40位SHA> -f component=web
```

> 同一版本归档绑定唯一镜像组合：不要先用某 SHA 仅部署 `api` 再用同一 SHA 补部署 `web`，请提交新变更后部署完整版本。

### 3.4 Runner 不可用时通过 SSH 应急回滚

```bash
cd /root/docker/litegrid
python3 /path/to/deploy-release.py --deploy-dir /root/docker/litegrid --rollback previous --reason "emergency ssh"
```

---

## 4. 数据库迁移纪律与备份恢复

### 4.1 向前兼容迁移（Expand-and-Contract）

`api/internal/migrate/migrate.go` 仅执行 `*.up.sql`（单文件事务，按文件名去重，忽略数据库中比旧镜像更新的 `schema_migrations` 记录）。因此：

- **日常变更须向前兼容**：先加可空列/新表，确认线上稳定后再于下个版本删除旧列，这样代码回滚到旧镜像无需回档数据库，也不会丢失期间责任人新提交的整改照片与反馈。
- **自动/手动回滚默认绝不覆写数据库**。

### 4.2 极端情况人工恢复数据库快照

发版前自动生成的快照位于 `<DEPLOY_DIR>/.releases/backups/litegrid-<UTC时间>-<short_sha>.sql.gz`（保留最近 14 份）。确需回档时，先在服务器停止 `api` 容器，确认目标快照后显式传入保护开关：

```bash
python3 scripts/deploy/deploy-release.py \
  --deploy-dir /root/docker/litegrid \
  --restore-db /root/docker/litegrid/.releases/backups/litegrid-YYYYMMDD-HHMMSS-xxxxxxx.sql.gz \
  --yes-i-understand-data-loss
```

---

## 5. 服务器状态目录说明

`<DEPLOY_DIR>/.releases/`：

| 路径 | 用途 |
| :--- | :--- |
| `current.json` | 当前已验证上线的镜像 digest、commit SHA 与已应用迁移列表 |
| `previous` | 上一个健康归档版本名（`--rollback previous` 依据） |
| `versions/<id>/` | 每次成功发布的清单、Compose 与 Nginx 配置快照 |
| `pending.json` | 进行中事务锁记录；若迁移阶段失败/中断会保留并阻断后续部署，须人工核对后方可移除 |
| `paused.json` | 手动回滚写入的暂停标记；`resume=true` 成功部署后自动清除 |
| `backups/` | 发版前 `pg_dump` 压缩快照（权限 `0600`，保留 14 份） |
| `history.log` | 每次发布、自动恢复、手动回滚与 DB 恢复的审计记录 |

---

## 6. 故障排查与后续加固项

- **GHCR 拉取 403**：`VOD-Studio/litegrid` 为私有仓，首次 `main` CI 推送后可在 GitHub Packages 的 `litegrid-api` / `litegrid-web` → `Package settings → Manage Actions access` 确认已授权本仓库 `Read`。
- **存在 `pending.json` 阻断**：查看 `pending.json` 的 `phase`、`docker ps` 实际镜像与 PostgreSQL `schema_migrations` 表；确认线上状态与 `current.json` 一致后再删除 `pending.json`。
- **后续切换 API 非 root（UID/GID `65532`）**：当前存量 `litegrid_storage` 卷文件属主为容器内 UID 0。未来在 `api/Dockerfile` 启用 `USER 65532:65532` 前，须在维护窗口对卷执行一次 `chown -R 65532:65532 /data/storage`，避免读取/写入存量照片报 `permission denied`。
- **每日定时备份建议**：除发版前自动快照外，建议在生产机通过 `cron` / `systemd timer` 每日凌晨执行 `pg_dump` 并定期同步 `litegrid_storage` 照片卷至异地备份。

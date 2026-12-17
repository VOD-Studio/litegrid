# LiteGrid Pro 部署与运维指南

本文档覆盖 **本地开发环境搭建**、**单机 Docker / Podman Compose 生产部署**、**环境变量配置**、**数据库迁移与备份恢复**以及**常见故障排查**。

---

## 1. 环境与端口概览

| 组件 | 镜像 / 运行时 | 开发端口 | 生产容器内端口 | 持久化数据 |
| :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL** | `postgres:16-alpine` | `127.0.0.1:5433` | `5432`（仅内网） | `litegrid_pgdata` 卷 |
| **API 后端** | Go `1.26`（静态二进制） | `:8080` | `:8080`（仅内网） | `litegrid_storage` 卷（`/data/storage`） |
| **Web 前端** | Node 22 + `pnpm@11.9.0` 构建，Nginx 托管 | `:5173` | `:80`（映射宿主 `127.0.0.1:${LITEGRID_PORT:-8090}`） | 无状态 |

> 系统严格不依赖 Redis 或第三方对象存储（见 `docs/adr/0002`、`docs/adr/0003`），单台 1C2G 以上 Linux 服务器即可稳定运行。

---

## 2. 本地开发部署

### 2.1 前置条件

- **Go** `1.26+`
- **Node.js** `22+` 与 **pnpm** `11.9.0`（建议执行 `corepack enable`，或使用 `corepack pnpm`）
- **Docker** 或 **Podman**（用于运行本地 PostgreSQL 16）

### 2.2 一键启动（Linux / macOS / Git Bash / WSL）

```bash
git clone https://github.com/jiwangjie/littleGrid.git litegrid
cd litegrid

# 1. 复制本地环境变量（可选）
cp .env.example .env

# 2. 安装前端依赖
cd web && corepack pnpm install --frozen-lockfile && cd ..

# 3. 启动数据库、API 与前端热更新服务
make dev
```

### 2.3 手动分步启动（Windows PowerShell 友好）

```powershell
# 1. 启动本地 PostgreSQL 16（映射到 127.0.0.1:5433）
docker compose -f docker-compose.dev.yml up -d --wait

# 2. 启动后端 API（启动时自动执行 migrations/0001..0006 迁移并引导默认超管）
cd api
$env:DATABASE_URL="postgres://litegrid:litegrid@127.0.0.1:5433/litegrid?sslmode=disable"
$env:STORAGE_DIR="./data/storage"
$env:SESSION_SECRET="dev-change-me-in-production-32bytes-min"
$env:COOKIE_SECURE="false"
$env:CORS_ORIGINS="http://localhost:5173,http://127.0.0.1:5173"
go run ./cmd/server

# 3. 另开终端：写入示范数据（含示范项目看板、3 名示范普通用户与示范整改表单）
cd api
$env:DATABASE_URL="postgres://litegrid:litegrid@127.0.0.1:5433/litegrid?sslmode=disable"
go run ./cmd/seed

# 4. 另开终端：启动前端开发服务器
cd web
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

### 2.4 本地验证入口与默认账号

- 前端登录地址：`http://localhost:5173/login`
- 后端健康检查：`http://127.0.0.1:8080/api/health`（返回 `{"status":"ok"}`）
- 引导超级管理员：`admin` / `admin123456`
- 示范普通用户（执行 `seed` 后）：`linchen` / `suqing` / `zhouming`（默认密码 `123456`）

---

## 3. 生产环境部署（Docker / Podman Compose）

### 3.1 准备目录与环境变量

在目标服务器上拉取代码并配置 `.env`：

```bash
mkdir -p /opt/litegrid && cd /opt/litegrid
git clone https://github.com/jiwangjie/littleGrid.git .

cp .env.prod.example .env
chmod 600 .env
```

编辑 `.env`，**必须替换所有占位密钥**：

```dotenv
# PostgreSQL
POSTGRES_USER=litegrid
POSTGRES_PASSWORD=<使用 openssl rand -hex 24 生成强密码>
POSTGRES_DB=litegrid

# API 安全与跨域
SESSION_SECRET=<使用 openssl rand -hex 32 生成 64 位随机串>
# 生产 HTTPS 环境务必保持 true；仅在纯 HTTP 内网测试时设为 false
COOKIE_SECURE=true
# 填写前端真实访问域名（多个域名以逗号分隔，切勿加末尾斜杠）
CORS_ORIGINS=https://tasks.example.com

# 首次启动自动引导的超级管理员（后续启动不会覆盖已有密码）
BOOTSTRAP_ADMIN_USERNAME=admin
BOOTSTRAP_ADMIN_PASSWORD=<设置高强度初始密码>
BOOTSTRAP_ADMIN_DISPLAY_NAME=系统管理员

# Web 入口端口与证书域名
LITEGRID_PORT=8090
LITEGRID_DOMAIN=tasks.example.com
LETSENCRYPT_EMAIL=ops@example.com
```

### 3.2 启动方式选择

#### 方案 A：独立单机部署（宿主机已有 Nginx / Caddy / 宝塔 / 1Panel 反代）

本仓库默认 [docker-compose.yml](../docker-compose.yml) 中 `web` 服务接入外部网络 `nginx-proxy` 并同时监听 `127.0.0.1:${LITEGRID_PORT:-8090}`。若服务器未部署 `nginx-proxy`，可先创建该网络即可直接启动：

```bash
docker network create nginx-proxy || true
docker compose up -d --build
```

随后在宿主机 Nginx / Caddy 中将您的 HTTPS 域名反代至 `http://127.0.0.1:8090`（请确保放开上传大小限制以支持多张高清现场照片）：

```nginx
server {
    listen 443 ssl http2;
    server_name tasks.example.com;

    # SSL 证书配置略...
    client_max_body_size 30m;

    location / {
        proxy_pass http://127.0.0.1:8090;
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 180s;
        proxy_send_timeout 180s;
    }
}
```

#### 方案 B：配合 `nginx-proxy` + `acme-companion` 自动 HTTPS

若服务器已运行 `jwilder/nginx-proxy`（网络名为 `nginx-proxy`），只需正确填写 `.env` 中的 `LITEGRID_DOMAIN` 与 `LETSENCRYPT_EMAIL`，然后执行：

```bash
docker compose up -d --build
```

#### 方案 C：仅内网纯 HTTP 快速试用（无域名）

1. 在 `.env` 中设置：
   - `COOKIE_SECURE=false`
   - `CORS_ORIGINS=http://<服务器内网IP>:8090`
2. 如需允许局域网设备直接访问 `8090` 端口，可将 `docker-compose.yml` 中 `web.ports` 的 `127.0.0.1:${LITEGRID_PORT:-8090}:80` 临时改为 `${LITEGRID_PORT:-8090}:80`（生产公网环境切勿裸露 HTTP 端口）。

### 3.3 部署后验收检查

```bash
# 1. 查看所有容器健康状态（应全为 Up / healthy）
docker compose ps

# 2. 验证 API 健康检查与数据库连通性
curl -fsS http://127.0.0.1:8090/api/health
# 期望输出: {"status":"ok"}

# 3. 检查数据库迁移是否已自动应用到 0006
docker exec litegrid-postgres psql -U litegrid -d litegrid -c "SELECT version, applied_at FROM schema_migrations ORDER BY version;"
```

---

## 4. 升级、备份与回滚运维

### 4.1 数据库与图片卷备份（推荐每日定时任务）

```bash
BACKUP_DIR="/opt/backups/litegrid/$(date +%F_%H%M%S)"
mkdir -p "$BACKUP_DIR"

# 1. 导出 PostgreSQL 逻辑备份
docker exec litegrid-postgres pg_dump -U litegrid -Fc litegrid > "$BACKUP_DIR/litegrid.dump"

# 2. 打包媒体与缩略图存储卷
docker run --rm \
  -v litegrid_litegrid_storage:/data/storage:ro \
  -v "$BACKUP_DIR":/backup \
  alpine tar czf /backup/storage.tar.gz -C /data storage
```

### 4.2 数据恢复

```bash
# 1. 停止 API 避免并发写入
docker compose stop api

# 2. 恢复 PostgreSQL 备份
docker exec -i litegrid-postgres pg_restore -U litegrid -d litegrid --clean --if-exists < /path/to/litegrid.dump

# 3. 恢复图片存储卷
docker run --rm \
  -v litegrid_litegrid_storage:/data/storage \
  -v /path/to/backup:/backup:ro \
  alpine sh -c "rm -rf /data/storage/* && tar xzf /backup/storage.tar.gz -C /data"

# 4. 重新启动服务
docker compose up -d
```

### 4.3 版本平滑升级

```bash
# 1. 先做数据库备份（见 4.1）
# 2. 拉取最新代码并重建镜像
git pull origin main
docker compose up -d --build

# 3. 确认健康状态
docker compose ps && curl -fsS http://127.0.0.1:8090/api/health
```

> 若使用 GitHub Actions 自动化发布与回滚，请另参阅 [docs/deploy/release-runbook.md](./deploy/release-runbook.md)。

---

## 5. 测试与质量检查

```bash
# 后端全量测试（需本地 Go 1.26+ 与 PostgreSQL 测试库）
make dev-db
make api-lint
make api-test

# 前端全量检查、测试与生产构建
cd web
corepack pnpm check        # Biome 代码规范与格式化
corepack pnpm typecheck    # TanStack Router 路由树 + TypeScript 类型检查
corepack pnpm test         # Vitest 单元测试与组件行为测试
corepack pnpm build        # Vite 生产打包验证
```

---

## 6. 常见故障排查（FAQ）

1. **登录后刷新立即跳回登录页**
   - 检查 `.env` 中 `COOKIE_SECURE` 配置：若通过纯 HTTP 访问而 `COOKIE_SECURE=true`，浏览器不会携带登录 Cookie；请启用 HTTPS 或在内网测试时将其设为 `false`。
   - 检查 `CORS_ORIGINS` 是否与浏览器地址栏完全一致（含协议与端口，无尾斜杠）。
2. **上传高清照片报错 413 Request Entity Too Large**
   - 容器内 `deploy/nginx/default.conf` 已配置 `client_max_body_size 30m`，如前置还有宿主机 Nginx / 网关，请同步设置 `client_max_body_size 30m;`。
3. **`web` 容器重启或 API 502**
   - 检查 `docker compose logs api --tail=100`，常见原因为 `.env` 缺少必填项（`SESSION_SECRET` / `POSTGRES_PASSWORD` / `BOOTSTRAP_ADMIN_PASSWORD`）或 `postgres` 尚未就绪。
4. **普通用户扫码 `/p/:token` 提示无法自主加入**
   - 管理员在项目设置中开启「允许新成员通过二维码/链接自主加入任务组」即可。

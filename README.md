# LiteGrid Pro · 轻量化项目任务分解、甘特图与整改填报平台

> 基于开源项目 [VOD-Studio/litegrid](https://github.com/VOD-Studio/litegrid) 演进升级。在**完整保留原有移动端整改表单功能**的基础上，全新扩展**大项目子任务分解、甘特图排期、自定义红/黄截止提醒、可视化进度百分比填报与历史照片时间线、二维码/口令自助加入与统一账号协作**能力。

采用清透明亮的**浅色「钴蓝·图纸」**视觉体系，面向工程交付、信息化实施、巡检整改与多成员协同场景，做到「管理员一眼掌控全局进度与风险，普通成员扫码即报、零学习成本」。

---

## 一、设计理念与核心原则

1. **两级扁平结构，拒绝冗余复杂度**：大项目直接拆解为子任务（无冗余阶段/看板泳道），信息密度恰到好处。
2. **双模式和平共存**：原有「整改表单（`/admin/forms/*`、`/f/:token`）」与全新「项目任务管理（`/admin/projects/*`、`/p/:token`、`/my/*`）」共享底层数据模型（`forms.kind = rectification | project`）与媒体/导出能力，互不干扰。
3. **双轨访问与极简协作**：
   - **免登录扫码直达（`/p/:token`）**：延续 LiteGrid 的高熵分享链接 + 二维码 + 可选访问口令，支持新成员自助加入任务组及可选 PIN / 手机尾号防误点校验。
   - **统一账号工作台（`/login` → `/my`）**：支持管理员统一维护普通用户账号，登录后可跨项目查看「我的全部待办」并随时退出登录。
4. **严格的权责与口径**：
   - 项目总体完成率 = 全部子任务完成进度百分比（`0–100%`）的**算术平均**；
   - 普通用户仅可编辑/删除**本人自建任务**的起止时间与内容，管理员指派任务排期锁定；
   - 普通用户端默认进入「任务清单」且隐藏「提醒规则」字段，降低认知干扰。
5. **极简技术栈，单机可部署**：后端仅依赖 PostgreSQL 16 + 本地磁盘存储（无 Redis、无对象存储依赖，见 [ADR-0002](docs/adr/0002-local-file-storage-behind-port.md) 与 [ADR-0003](docs/adr/0003-postgres-only-backend-and-spa-frontend.md)）。

---

## 二、核心功能介绍

### 1. 管理员工作台（`/admin`）

- **全局可搜索侧边栏**：左侧展示系统内全部项目并支持实时搜索切换，提供一键 `+` 新建项目、「风险与待复核」跨项目总览、「用户管理」、原有「整改表单」入口及底部「退出登录」。
- **显眼的项目整体进度横幅**：工作台顶部直出项目算术平均完成率大字号指标、宽幅进度条，以及可点击下钻的**已超期 / 红色预警 / 黄色预警 / 已完成**筛选胶囊。
- **自定义红/黄截止提醒**：支持按项目设定默认提醒阈值（默认提前 5 天黄色预警、提前 2 天红色预警），并支持对关键任务设置单任务独立提醒天数。
- **甘特图 + 任务清单双视图**：
  - 统一具备**任务搜索**与**成员筛选**；
  - **甘特图**：支持日视图 / 周览切换、一键定位今天、按成员泳道分组，以及管理员**直接拖拽条块平移或拉伸调整工期**；
  - **任务清单**：隐藏冗余的提醒规则列，支持多选任务**批量设置起止时间**（内置「起始日期 + 持续天数 ⇄ 截止日期」双向自动计算）与**批量删除**（5 秒内可撤销）。
- **多任务指派 & 批量导入**：
  - 全新「指派新任务」抽屉：支持为同一成员或多位成员通过**回车连加 / 多行粘贴自动拆条**一次性创建多条任务，每条支持展开补充**图文说明（文本 + 多张参考图）**；
  - 支持**多行文本粘贴**与 **标准 `.xlsx` Excel 模板下载/上传**批量导入成员与任务；
  - 支持**一键复制项目**（子任务进度自动清零，并按新起始日期自动顺延全部排期）。
- **二维码发布、复核与归档导出**：
  - 生成项目二维码、公开分享链接与单成员直达链接，可配置访问口令、自主加入开关与防误点 PIN 校验；
  - 查看每条任务的完整历史进度时间线与现场照片灯箱，支持复核通过或驳回（可选回退进度百分比）；
  - 复用异步 ZIP + Excel 导出引擎，自动附加「项目任务进度表」工作表与分类照片包。
- **系统用户管理（`/admin/users`）**：支持管理员对系统内所有普通用户进行增删改查、禁用/启用、重置密码、文本/Excel 批量导入。

### 2. 普通用户看板（`/my` 登录端 & `/p/:token` 扫码免登录端）

- **默认「任务清单」+ 可切「甘特图」**：
  - 任务清单支持按**完成状态筛选**（全部 / 未开始 / 进行中 / 已完成 / 已驳回）与关键词搜索；
  - 界面全程隐藏「提醒规则」字段，保持简洁专注；
  - 登录端左侧支持搜索切换自己参与的项目及「我的全部待办」，底部支持「退出登录」；免登录端支持「切换身份」。
- **随时填报工作进度（桌面右侧抽屉 / 移动端底部弹出）**：
  - **双向联动滑动条 + 手动数字输入（0–100%）** + 快捷进度档位（0% / 25% / 50% / 75% / 100%）；
  - 支持多张现场照片上传（自动前端压缩）与文字进度说明，提交后追加写入历史进度时间线，不覆盖过往记录。
- **给自己批量添加任务**：支持一次为自己添加多条任务（回车连加 / 多行粘贴、起始日期 + 持续天数自动算截止日、图文说明），且仅可编辑/删除本人自建任务。

### 3. 原有整改表单功能（完整保留）

- 保留原有表单生命周期（`draft` / `open` / `closed`）、指派/自助上报两种收集模式、移动端整改填报（`/f/:token`）、待复核队列（`/admin/review`）、每日进度报表（`/admin/reports`）及全局 ZIP 导出。

---

## 三、技术架构与目录结构

- **后端（`api/`）**：Go `1.26`、Chi v5、PostgreSQL 16（`pgx/v5`）、`go-playground/validator/v10`、`zerolog`、`excelize/v2`；DDD 分层（`domain` / `application` / `infrastructure` / `interfaces`）。
- **前端（`web/`）**：React 19、Vite 8（纯 SPA）、TanStack Router / Query / Form / Table、HeroUI v3、Tailwind CSS v4、Biome、Vitest；固定使用 `pnpm@11.9.0`。

```text
.
├── api/                 # Go 后端服务（cmd/server、cmd/migrate、cmd/seed、migrations）
├── web/                 # React 19 SPA 前端（routes / features / entities / shared）
├── deploy/              # 生产 Nginx 配置与 Compose CI 覆盖文件
├── scripts/             # 本地 dev.sh、CI 检查脚本与部署脚本
├── docs/
│   ├── DESIGN.md        # 详细设计文档（架构、数据模型、API 契约、交互规范）
│   ├── DEPLOYMENT.md    # 完整本地开发与生产部署指南
│   ├── adr/             # 架构决策记录（ADR-0001 ~ ADR-0003）
│   └── deploy/          # CI/CD 发布与回滚运维手册
├── docker-compose.yml   # 生产容器编排（PostgreSQL 16 + API + Nginx Web）
├── docker-compose.dev.yml
└── Makefile             # 常用开发、测试与迁移命令
```

---

## 四、快速开始（本地开发 & Docker 部署）

### 方式一：本地开发一键启动

前置条件：Go `1.26+`、Node.js `22+`（含 `corepack enable` 对齐 `pnpm@11.9.0`）、Docker 或 Podman。

```bash
# 1. 复制本地环境变量（可选，默认自带本地配置）
cp .env.example .env

# 2. 安装前端依赖
cd web && corepack pnpm install --frozen-lockfile && cd ..

# 3. 一键启动 PostgreSQL (:5433)、Go API (:8080) 与 Vite 前端 (:5173)
make dev

# 4. 写入示范整改表单 + 示范项目任务看板 + 普通用户账号
make api-seed
```

启动后访问 `http://localhost:5173/login`：
- **默认管理员**：`admin` / `admin123456`
- **示范普通用户**（运行 `make api-seed` 后）：`linchen` / `suqing` / `zhouming`，默认密码 `123456`
- **健康检查**：`GET http://127.0.0.1:8080/api/health`

### 方式二：Docker Compose 生产部署（简版）

```bash
# 1. 准备生产环境变量并填写真实密钥（POSTGRES_PASSWORD、SESSION_SECRET、BOOTSTRAP_ADMIN_PASSWORD 等）
cp .env.prod.example .env
chmod 600 .env

# 2. 若未使用外部 nginx-proxy，可先创建同名网络或改用独立映射端口（详见 docs/DEPLOYMENT.md）
docker network create nginx-proxy || true

# 3. 构建并启动全部服务（启动时会自动执行数据库迁移）
docker compose up -d --build
```

> 完整的单机独立部署、HTTPS 配置、数据库备份恢复、升级回滚及排查指南请查阅 **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**。

---

## 五、常用命令与测试

| 命令 | 说明 |
| :--- | :--- |
| `make dev` | 启动本地数据库、后端 API 与前端开发服务器 |
| `make api-migrate` / `make api-seed` | 执行数据库迁移 / 写入示范数据 |
| `make api-lint` / `make api-test` | 运行后端 `go vet` / 单元与路由集成测试 |
| `make web-lint` / `make web-typecheck` | 运行 Biome 检查 / 路由生成与 TypeScript 校验 |
| `make web-test` / `make web-build` | 运行 Vitest 测试套件 / 构建前端生产包 |

---

## 六、相关文档

- **详细设计文档**：[docs/DESIGN.md](docs/DESIGN.md)
- **完整部署与运维指南**：[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **架构决策记录（ADR）**：[docs/adr/](docs/adr/)
- **生产 CI/CD 发布手册**：[docs/deploy/release-runbook.md](docs/deploy/release-runbook.md)
- **领域术语与协作规范**：[CONTEXT.md](CONTEXT.md) / [AGENTS.md](AGENTS.md)

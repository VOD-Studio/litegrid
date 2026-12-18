# LiteGrid Pro 详细设计文档

> 本文档描述在 [VOD-Studio/litegrid](https://github.com/VOD-Studio/litegrid) 原有「问题整改填报平台」基础上，扩展实现**项目任务分解、甘特图排期、自定义截止提醒、进度百分比与照片填报、双轨用户协作**的完整架构、数据模型、接口契约与交互设计。

---

## 1. 系统定位与核心边界

### 1.1 目标用户与角色权限

| 角色 | 标识 (`admins.role`) | 登录/访问方式 | 核心权限边界 |
| :--- | :--- | :--- | :--- |
| **超级管理员** | `super_admin` | `/login` 统一账号登录 | 全部后台权限 + 管理员账号管理（`/admin/accounts`） |
| **管理员** | `admin` | `/login` 统一账号登录 | 项目/任务/成员全量 CRUD、批量排期、批量导入、自定义提醒阈值、复核驳回、ZIP+Excel 导出、系统普通用户管理（`/admin/users`）、原有整改表单全量管理 |
| **普通用户（登录）** | `member` | `/login` 统一账号登录 → `/my` | 查看跨项目「我的全部待办」、按项目查看个人看板（默认任务清单 / 甘特图）、填报个人任务进度百分比与现场照片、批量给自己添加任务、**仅可修改/删除本人自建任务**、随时退出登录 |
| **普通用户（免登录）** | —（对应项目内 `assignees` 记录） | 扫码/链接 `/p/:token`（可选口令 + 可选 PIN 核验） | 选择本人姓名或自助加入任务组，进入个人项目看板，能力与登录普通用户一致，顶部提供「切换身份」清空本地记忆 |

### 1.2 核心设计决策

1. **双业务共存**：通过 `forms.kind` 区分 `rectification`（原有整改表单）与 `project`（项目任务管理）。原有路由 `/admin/forms/*`、`/f/:token` 与所有历史测试保持完全兼容。
2. **两级扁平结构**：`项目（Project） → 子任务（Task）`，不引入「阶段/泳道/状态看板」，避免中小团队维护成本过高。
3. **项目整体进度口径**：采用全部子任务 `progress_pct`（`0–100`）的**算术平均**（四舍五入取整），空项目为 `0%`。
4. **自建任务排期保护**：
   - 管理员指派的任务 `created_by_role = 'admin'`，普通用户不可修改起止时间或删除，只能填报进度；
   - 普通用户给自己创建的任务 `created_by_role = 'member'`，允许本人修改标题、图文说明、起止时间及删除。
5. **普通用户端零干扰设计**：普通用户端（`/my*` 与 `/p/:token`）默认进入「任务清单」并支持按完成状态筛选，**全界面不展示「提醒规则」字段**，仅展示直观的到期徽标。
6. **浅色「钴蓝·图纸」视觉体系**：纸面浅底 `#f5f7fa`、纯白卡片 `#ffffff`、钴蓝主色 `#1f5bd8`，确保在办公室与工地强光下高可读。

---

## 2. 总体系统架构

```mermaid
flowchart LR
    subgraph Client["前端 SPA (React 19 + Vite 8 + TanStack)"]
        AdminUI["管理后台壳 (/admin/*)<br/>可搜索项目侧栏 / 甘特图 / 清单 / 用户管理"]
        MemberUI["普通用户工作台 (/my/*)<br/>全部待办 / 项目清单与甘特图 / 进度抽屉"]
        PublicUI["免登录扫码端 (/p/:token, /f/:token)<br/>口令门禁 / 自助加入 / PIN 校验 / 填报"]
    end

    subgraph API["Go 后端单体服务 (Chi v5 + DDD)"]
        MW["Middleware<br/>RequestID / Recover / CORS / RateLimit / SessionAuth / AdminAuth"]
        Handlers["HTTP Handlers<br/>Auth / Form & Project / Member / Public / Export"]
        Services["Application Services<br/>Auth / Form & Project / PublicForm / Media / ExportJob"]
        Domain["Domain Layer<br/>Form / Project / DeadlineAlert / ProgressCalc / Admin"]
        Infra["Infrastructure<br/>PostgreSQL Repo / Local Storage / Zip+Excel Exporter"]
    end

    PG[("PostgreSQL 16<br/>主业务 + 会话 + 进度日志")]
    FS[("本地存储卷<br/>原图 / 缩略图 / 导出 ZIP")]

    AdminUI & MemberUI & PublicUI --> MW --> Handlers --> Services --> Domain
    Services --> Infra
    Infra --> PG
    Infra --> FS
```

### 2.1 后端 DDD 分层

- **Domain** (`api/internal/domain/`)：纯领域实体与业务不变量（如 `ValidateAlertThresholds`、`ValidateTaskSchedule`、`ValidateProgressPct`、`ComputeAverageProgress`、`ComputeDeadlineAlert`）。
- **Application** (`api/internal/application/`)：编排用例与事务边界，包括 `auth`、`form`（含 `project_service.go` 及 `excelize/v2` 模板生成/解析）、`publicform`（含免登录项目协作）、`media`、`exportjob`。
- **Infrastructure** (`api/internal/infrastructure/`)：`postgres`（`pgx/v5` 参数化 SQL 仓储）、`storage`（本地磁盘媒体与缩略图存储）、`exporter`（ZIP + Excel 导出器，针对 `kind = 'project'` 自动生成「项目任务进度表」工作表）。
- **Interfaces** (`api/internal/interfaces/http/`)：Chi 路由装配、请求校验（`validator/v10`）与统一 DTO 转换。

### 2.2 前端 FSD 分层

- **`entities/`**：类型定义与纯前端领域计算（如 [deadline.ts](../web/src/entities/project/model/deadline.ts) 中的工期计算、预警等级判定、算术平均进度、文本批量导入解析）。
- **`features/projects/`**：项目管理 API Hooks（TanStack Query）与高内聚 UI 组件（甘特图、多任务快速添加抽屉、进度填报抽屉、批量导入/排期/分享/复制弹窗、免登录体验组件）。
- **`routes/`**：TanStack Router 文件式路由，清晰隔离 `/admin/*`、`/my/*`、`/p/$token`、`/f/$token`、`/login`。

---

## 3. 数据库设计（含 0006 迁移）

数据库沿用 PostgreSQL 16，新增迁移脚本 [0006_project_tasks_gantt.up.sql](../api/migrations/0006_project_tasks_gantt.up.sql) 对存量表做向后兼容扩展，并新增 2 张进度日志表：

```mermaid
erDiagram
    admins ||--o{ assignees : "optional user_id"
    forms ||--o{ assignees : "has members"
    forms ||--o{ issues : "has subtasks"
    assignees ||--o{ issues : "owns tasks"
    issues ||--o{ task_progress_logs : "append-only history"
    task_progress_logs ||--o{ task_progress_photos : "attaches photos"
    media_files ||--o{ task_progress_photos : "references"

    admins {
        uuid id PK
        text username UK
        text display_name
        text department
        text phone
        text pin_code
        text role "super_admin | admin | member"
        bool disabled
    }
    forms {
        uuid id PK
        text kind "rectification | project"
        text title
        text status "draft | open | closed"
        date start_date
        date end_date
        int warn_days_before "default 5"
        int urgent_days_before "default 2"
        bool allow_self_join "default true"
        bool require_member_pin "default false"
        text share_token UK
        text passcode_hash
    }
    assignees {
        uuid id PK
        uuid form_id FK
        uuid user_id FK
        text name
        text label
        text phone
        text pin_code
    }
    issues {
        uuid id PK
        uuid form_id FK
        uuid assignee_id FK
        text title
        text description
        text status "pending | partial | rectified | rejected"
        text created_by_role "admin | member"
        timestamptz start_at
        timestamptz due_at
        int warn_days_before "nullable override"
        int urgent_days_before "nullable override"
        int progress_pct "0..100"
    }
    task_progress_logs {
        uuid id PK
        uuid form_id FK
        uuid issue_id FK
        uuid assignee_id FK
        uuid submitted_by_user_id FK
        text actor_name
        int prev_progress_pct
        int progress_pct
        text note
        timestamptz created_at
    }
    task_progress_photos {
        uuid log_id PK,FK
        uuid media_id PK,FK
        int sort_order
    }
```

### 关键约束与兼容性处理

- `forms_alert_days_order_check`：`0 <= urgent_days_before <= warn_days_before <= 180`。
- `issues.progress_pct`：`0 <= progress_pct <= 100`；迁移时自动将存量 `status = 'rectified'` 回填 `100`，`status = 'partial'` 回填 `50`。
- 进度填报事务（`RecordTaskProgress`）在追加写入 `task_progress_logs` 与 `task_progress_photos` 的同时，同步更新 `issues.progress_pct`、`issues.status` 及 `rectifications` 最新摘要，无缝复用原有复核与导出链路。

---

## 4. 核心业务算法设计

### 4.1 截止提醒状态机

对任意任务，有效阈值优先取单任务独立覆写，否则继承所属项目默认设置：
- `effective_warn = COALESCE(issue.warn_days_before, form.warn_days_before)`（默认 5 天）
- `effective_urgent = COALESCE(issue.urgent_days_before, form.urgent_days_before)`（默认 2 天）

按 `Asia/Shanghai` 自然日差 `daysLeft = dueDate - today` 计算：

| 条件 | 预警级别 (`level`) | 视觉色标 | 说明 |
| :--- | :--- | :--- | :--- |
| `(progress_pct >= 100 \|\| status == 'rectified') && status != 'rejected'` | `completed` | 绿色 `#23855a` | 已完成（不再触发预警） |
| `due_at == null` | `normal` | 钴蓝 `#1f5bd8` | 未设截止日期 |
| `daysLeft < 0` | `overdue` | 深红 `#c8372d` | 已超期 `|daysLeft|` 天 |
| `0 <= daysLeft <= effective_urgent` | `red` | 红色 `#dc4c41` | 红色预警（今日截止 / 剩 N 天） |
| `effective_urgent < daysLeft <= effective_warn` | `yellow` | 琥珀黄 `#d4960d` | 黄色预警（剩 N 天） |
| `daysLeft > effective_warn` | `normal` | 钴蓝 `#1f5bd8` | 正常推进中 |

### 4.2 起止时间与持续天数双向联动

- **由起始日 + 持续天数算截止日**（含首尾自然日）：`dueDate = startDate + (durationDays - 1)`，最小 1 天、最大 365 天；
- **由起止日反推持续天数**：`durationDays = max(1, calendarDayDiff(startDate, dueDate) + 1)`；
- 校验规则：若同时设置 `start_at` 与 `due_at`，强制要求 `due_at >= start_at`。

### 4.3 进度百分比与任务状态映射

- `progress_pct == 0` → `pending`（未开始）
- `1 <= progress_pct <= 99` → `partial`（进行中）
- `progress_pct == 100` → `rectified`（已完成）
- 管理员驳回时 → `rejected`（已驳回），若原进度为 100% 默认回退至 85%（支持指定回退百分比）。

---

## 5. REST API 接口总览

### 5.1 认证与会话（`/api/v1/auth`）

| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `POST` | `/api/v1/auth/login` | 管理员 / 普通用户统一账号登录（写 HttpOnly Cookie） |
| `POST` | `/api/v1/auth/logout` | 退出登录（吊销数据库会话并清除 Cookie） |
| `GET` | `/api/v1/auth/me` | 获取当前登录用户身份与角色 |

### 5.2 管理员接口（`/api/v1/admin`，需 `AdminAuth`）

| 模块 | 方法与路径 | 说明 |
| :--- | :--- | :--- |
| **项目管理** | `GET /forms?kind=project&q=...`<br>`POST /forms` / `PATCH /forms/{formId}` / `DELETE /forms/{formId}`<br>`POST /forms/{formId}/duplicate-project`<br>`GET /projects/risk-overview` | 项目列表（含平均进度及超期/红/黄计数）、CRUD、一键复制并顺延排期、跨项目风险与待复核总览 |
| **任务与批量操作** | `POST /forms/{formId}/issues/batch`<br>`PATCH /forms/{formId}/issues/{issueId}`<br>`PATCH /forms/{formId}/issues/batch-schedule`<br>`POST /forms/{formId}/issues/batch-delete`<br>`GET /forms/{formId}/issues/{issueId}/progress-logs`<br>`POST /forms/{formId}/issues/{issueId}/reject-progress` | 多任务批量指派、单任务更新（排期/图文/独立预警）、批量设置起止时间、批量删除、查看进度时间线、驳回并可选回退进度 |
| **Excel 模板与导入** | `GET /templates/tasks.xlsx` / `GET /templates/members.xlsx`<br>`POST /forms/{formId}/issues/import-xlsx`<br>`POST /forms/{formId}/assignees/import-xlsx` | 下载标准导入模板、上传 Excel 批量导入任务（按姓名自动匹配/建成员）与项目成员 |
| **系统普通用户管理** | `GET /users` / `POST /users` / `PATCH /users/{id}` / `DELETE /users/{id}`<br>`POST /users/batch` / `POST /users/import-xlsx` | 系统内所有普通用户的增删改查、重置密码、启停控制、文本/Excel 批量导入 |

### 5.3 登录普通用户接口（`/api/v1/me`，需 `SessionAuth`）

| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/me/projects` | 查询当前登录用户参与或允许加入的项目列表 |
| `GET` | `/api/v1/me/tasks?form_id=...` | 查询全部待办或指定项目下的个人任务 |
| `POST` | `/api/v1/me/projects/{formId}/tasks/batch` | 一次性给自己批量添加多条自建任务 |
| `PATCH` / `DELETE` | `/api/v1/me/projects/{formId}/tasks/{issueId}` | 修改/删除本人自建任务（管理员指派任务返回 403） |
| `POST` | `/api/v1/me/projects/{formId}/tasks/{issueId}/progress` | 提交进度百分比（0–100）、说明与多张现场照片 |
| `GET` | `/api/v1/me/projects/{formId}/tasks/{issueId}/progress-logs` | 查询该任务的历史进度时间线 |
| `POST` / `GET` | `/api/v1/me/projects/{formId}/media[/{mediaId}]` | 上传与读取任务说明/进度照片 |

### 5.4 免登录扫码分享接口（`/api/v1/public/forms/{token}`）

| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET` / `POST` | `/`、`/unlock`、`/assignees` | 获取项目元信息、口令解锁、获取成员进度概览 |
| `POST` | `/join` | 开启自主加入时，新成员填写姓名/部门/手机号自助加入项目 |
| `POST` | `/assignees/{assigneeId}/verify-pin` | 开启防误点轻校验时，校验 PIN 码或预留手机号后 4 位 |
| `POST` / `PATCH` / `DELETE` | `/assignees/{assigneeId}/tasks/batch`<br>`/assignees/{assigneeId}/tasks/{issueId}` | 免登录端给自己批量添加任务、修改或删除本人自建任务 |
| `POST` / `GET` | `/assignees/{assigneeId}/tasks/{issueId}/progress`<br>`/issues/{issueId}/progress-logs` | 填报进度百分比与照片、查看进度时间线 |
| `POST` / `GET` | `/media`、`/media/{mediaId}` | 上传与读取照片 |

---

## 6. 前端路由与核心页面交互

| 路由 | 对应文件 | 核心功能 |
| :--- | :--- | :--- |
| `/login` | [login.tsx](../web/src/routes/login.tsx) | 统一登录页，按角色自动分流（`admin`/`super_admin` → `/admin`，`member` → `/my`） |
| `/admin/projects/$projectId` | [admin.projects.$projectId.tsx](../web/src/routes/admin.projects.$projectId.tsx) | 管理员项目工作台：整体进度横幅、甘特图（拖拽排期/分组）、任务清单（搜索+成员筛选+批量排期/删除）、成员管理、多任务指派、批量导入、二维码分享、复制项目、导出 |
| `/admin/projects/risk` | [admin.projects.risk.tsx](../web/src/routes/admin.projects.risk.tsx) | 跨项目超期、红/黄预警与待复核任务集中处理页 |
| `/admin/users` | [admin.users.tsx](../web/src/routes/admin.users.tsx) | 系统普通用户管理：搜索、新建、编辑、重置密码、启用/禁用、删除、文本/Excel 批量导入 |
| `/admin` | [admin.index.tsx](../web/src/routes/admin.index.tsx) | 原有整改表单列表（与项目隔离） |
| `/my` | [my.index.tsx](../web/src/routes/my.index.tsx) | 登录普通用户「我的全部待办」（跨项目清单 + 状态筛选 + 快捷填报进度） |
| `/my/projects/$projectId` | [my.projects.$projectId.tsx](../web/src/routes/my.projects.$projectId.tsx) | 登录普通用户单项目看板（默认任务清单 + 状态筛选 + 甘特图 + 多任务给自己添加） |
| `/p/$token` | [p.$token.tsx](../web/src/routes/p.$token.tsx) | 免登录扫码/链接项目入口（口令门禁 → 成员选择/自助加入 + PIN 核验 → 个人看板） |
| `/f/$token` | [f.$token.tsx](../web/src/routes/f.$token.tsx) | 原有移动端整改表单填报页 |

---

## 7. 项目中心化、分权管理与工程风改版（迁移 0007）

新增迁移 [0007_project_hierarchy_rbac.up.sql](../api/migrations/0007_project_hierarchy_rbac.up.sql) 与相应接口、界面升级：

1. **项目层级组织（`forms.parent_project_id`）**：
   - 每个项目（`kind='project'`）下既可发布工作任务，也可挂载多份验收整改表单（`kind='rectification', parent_project_id = project.id`）；
   - 创建项目整改表单默认自动同步项目成员名单，表单工作台支持一键「同步项目成员」；历史独立整改表单可通过项目总览页折叠区一键归属到目标项目。
2. **超级管理员与普通管理员分权（`project_admins`）**：
   - `super_admin` 拥有全局所有项目权限及管理员账号/负责项目范围管理（`PUT /api/v1/admin/accounts/{id}/projects`、`DELETE /api/v1/admin/accounts/{id}`），且仅超级管理员可全局禁用或删除系统普通用户；
   - `admin` 仅能访问 `project_admins` 授权范围或本人创建的项目及其下属整改表单，由中间件 `FormHandler.RequireFormAccess` 与 scoped 列表/报表/导出接口统一兜底隔离。
3. **多项目成员关联、批量指派、任务转派与管理员进度填报**：
   - 用户与项目多对多关联：`POST /api/v1/admin/forms/{formId}/members/add-users` 与 `PUT /api/v1/admin/users/{id}/projects`；
   - `MultiTaskComposerSheet` 支持「批量指派给指定用户」与「逐行指定负责人」双模式；
   - 单个/批量转派：`PATCH /api/v1/admin/forms/{formId}/issues/batch-reassign`，事务内自动向 `task_progress_logs` 写入 `【任务转派】` 审计记录；
   - 管理员直接填报进度：`POST /api/v1/admin/forms/{formId}/issues/{issueId}/progress`；
   - 登录成员端（`/my/projects/$projectId`）新增「项目整改」标签页，支持通过 `GET /api/v1/me/projects/{formId}/rectifications` 与 `POST /api/v1/me/rectifications/{rectFormId}/issues/{issueId}/submit` 免口令在线提交整改。
4. **现代极简工程风 UI 与移动端适配**：
   - 替换原无边框纸面风格为深石板灰固定侧栏（`#0f172a`）+ 1px 清晰边框 + 靛蓝主色（`#4f46e5`）；
   - 重组管理侧栏为三大分组（工作概览 / 全部项目 / 组织与权限），全局统一导入（`FileInput`）与导出（`FileOutput`）图标语义，并为管理端与成员端补齐移动端抽屉导航与卡片列表布局。

---

## 8. 后续规划（预留扩展）

以下能力按确认范围留作后续迭代，当前架构已预留扩展位：
- **外部主动提醒推送**：基于后台定时协程，每日固定时段扫描 `overdue / red / yellow` 任务，通过企业微信 / 钉钉 / 飞书群机器人 Webhook 或邮件发送汇总提醒。
- **成员多项目日历视图与资源负载统计**：基于 `assignees.user_id` 跨项目聚合个人排期密度。

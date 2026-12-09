# litegrid

表单配置、问题整改填报（移动端优先）与打包导出平台。无前台门户，仅包含管理后台与分享填报页。

## 架构与代码边界

- **后端**：Go、Chi、PostgreSQL（v1 不引入 Redis，见 ADR-0003），请求校验使用 `go-playground/validator/v10`。
- **前端**：纯 SPA（不上 SSR，见 ADR-0003），React 19、Vite、TanStack 全家桶（Router / Query / Form / Table）、HeroUI、Zod、Tailwind CSS、Zustand、Biome。前端只用 `pnpm`，不用 npm 或 yarn。

### 架构耦合约束

- **后端只用 DDD 分层**：`api/internal/domain` 管业务不变量，`application` 编排用例，`infrastructure` 实现适配器，`interfaces` 处理 HTTP。`app` 手工装配容器，不用 Wire。`internal/middleware/` 只放通用横切逻辑。
- **前端按实际消费方归属**：通用封装进 `web/src/shared/`，有业务语义的共用模型与逻辑进 `web/src/entities/`，只服务单个 feature 的逻辑留在该 feature（表单 Zod schema 放 `features/<name>/model/schema.ts`）。依赖自上而下：`widgets` → `features` → `entities` → `shared`，下层不反向依赖业务。
- **双页面壳隔离**：管理后台参考 `violet` 后台结构（侧栏 + 圆角卡片工作区 + 统一 `PageShell`）；分享填报页使用独立移动端极简布局，不套后台壳。
- **UI 组件复用**：优先复用 HeroUI 原生控件与 `shared/ui/` 已有封装，确有缺口再扩展，不重复造轮子。
- **选中环与焦点环画在内侧**：用 `inset` box-shadow、负 `outline-offset` 或 `::after { inset: 0 }` 叠加层表达选中、聚焦；滚动与 `overflow` 容器另留至少 3px 内边距。父级 `overflow` 会裁掉外扩的 `ring` / `box-shadow` 和 hover 位移（缩略条选中框被切成半圈就是这个原因）。

## 分支与议题规范

- 分支名用 `<type>/<scope>-<简述>`，例如 `feat/form-mobile-upload`。简述用小写英文或拼音，词间用 `-`。
- 同一功能的 PRD 与实施归属同一功能分支，不另建 `docs/*-prd` 分支。实施子任务可从功能分支切出，也可直接在功能分支提交。
- 议题标题用 `[scope] 描述`。

## Agent skills

### Issue tracker

GitHub Issues via `gh` CLI; external PRs are also a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`CONTEXT.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

<!-- MANUAL: Any manually added notes below this line are preserved on regeneration -->

## 提交流程规范

有入库改动就本地提交，默认不推送。只读分析、答疑或评审不建分支、不制造空提交。

### 原子性与职责边界

- 一个提交解决一个问题，带上该行为必需的测试、生成物与文档，不按文件或技术层机械拆分；每个提交连同前置提交都应可构建、可验证。
- 后端 API 与前端分开提交，接口提供方在先。
- 前端 `shared` / `entities` 公共能力先独立提交，再提交 feature 接入。
- feature 私有行为的组件、hook、schema、状态和测试一起提交。

### 提交信息

使用中文 Conventional Commits：`<type>(<scope>): <subject>`。scope 取最小改动单元；标题用祈使句，宜在 50 字内，不用 `+`、`、` 或连接词堆砌独立要点。正文用 bullet 列改动事实，决策理由放 PR 或 ADR。纯文档或流程规则用 `docs`。

## 代码注释规范

注释写契约、不变量和陷阱，不复述签名。Go 领域实体和值对象的命名字段必注，对外 DTO 只注释无法推断的语义；TS 导出符号使用简洁 TSDoc，不写演化历史与复读参数。

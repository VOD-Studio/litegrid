-- 0006_project_tasks_gantt.up.sql
-- 项目任务分解、甘特图排期、自定义红/黄截止提醒、进度百分比与历史日志、普通用户账号与扫码自助加入。

-- 1) 账号表扩展：支持普通用户（member）角色及部门、电话、轻校验 PIN
ALTER TABLE admins
    DROP CONSTRAINT IF EXISTS admins_role_check;

ALTER TABLE admins
    ADD CONSTRAINT admins_role_check
        CHECK (role IN ('super_admin', 'admin', 'member'));

ALTER TABLE admins
    ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS pin_code TEXT NOT NULL DEFAULT '';

-- 2) 顶层表单/项目表扩展（ADR-0001：kind 扩展为 rectification / project）
ALTER TABLE forms
    DROP CONSTRAINT IF EXISTS forms_kind_check;

ALTER TABLE forms
    ADD CONSTRAINT forms_kind_check
        CHECK (kind IN ('rectification', 'project'));

ALTER TABLE forms
    ADD COLUMN IF NOT EXISTS start_date DATE,
    ADD COLUMN IF NOT EXISTS end_date DATE,
    ADD COLUMN IF NOT EXISTS warn_days_before INT NOT NULL DEFAULT 5
        CHECK (warn_days_before >= 0 AND warn_days_before <= 180),
    ADD COLUMN IF NOT EXISTS urgent_days_before INT NOT NULL DEFAULT 2
        CHECK (urgent_days_before >= 0 AND urgent_days_before <= 180),
    ADD COLUMN IF NOT EXISTS allow_self_join BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS require_member_pin BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE forms
    DROP CONSTRAINT IF EXISTS forms_alert_days_order_check;

ALTER TABLE forms
    ADD CONSTRAINT forms_alert_days_order_check
        CHECK (urgent_days_before <= warn_days_before);

-- 3) 责任人/项目成员扩展：可选绑定系统普通用户账号、电话与 PIN
ALTER TABLE assignees
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS pin_code TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_assignees_user_id ON assignees(user_id) WHERE user_id IS NOT NULL;

-- 4) 问题项/子任务扩展：创建来源角色、计划起止时间、单任务独立提醒阈值、0-100 进度百分比
ALTER TABLE issues
    ADD COLUMN IF NOT EXISTS created_by_role TEXT NOT NULL DEFAULT 'admin'
        CHECK (created_by_role IN ('admin', 'member')),
    ADD COLUMN IF NOT EXISTS start_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS warn_days_before INT
        CHECK (warn_days_before IS NULL OR (warn_days_before >= 0 AND warn_days_before <= 180)),
    ADD COLUMN IF NOT EXISTS urgent_days_before INT
        CHECK (urgent_days_before IS NULL OR (urgent_days_before >= 0 AND urgent_days_before <= 180)),
    ADD COLUMN IF NOT EXISTS progress_pct INT NOT NULL DEFAULT 0
        CHECK (progress_pct >= 0 AND progress_pct <= 100);

-- 存量已完全整改的问题回填进度 100%，部分整改回填 50%
UPDATE issues SET progress_pct = 100 WHERE status = 'rectified' AND progress_pct = 0;
UPDATE issues SET progress_pct = 50 WHERE status = 'partial' AND progress_pct = 0;

-- 5) 任务进度填报历史日志与关联照片（追加式，完整保留历史进度与现场照片）
CREATE TABLE IF NOT EXISTS task_progress_logs (
    id UUID PRIMARY KEY,
    form_id UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    issue_id UUID NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    assignee_id UUID REFERENCES assignees(id) ON DELETE SET NULL,
    submitted_by_user_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL DEFAULT '',
    prev_progress_pct INT NOT NULL DEFAULT 0 CHECK (prev_progress_pct >= 0 AND prev_progress_pct <= 100),
    progress_pct INT NOT NULL DEFAULT 0 CHECK (progress_pct >= 0 AND progress_pct <= 100),
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_task_progress_logs_issue ON task_progress_logs(issue_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_progress_logs_form ON task_progress_logs(form_id, created_at DESC);

CREATE TABLE IF NOT EXISTS task_progress_photos (
    log_id UUID NOT NULL REFERENCES task_progress_logs(id) ON DELETE CASCADE,
    media_id UUID NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
    sort_order INT NOT NULL DEFAULT 0,
    PRIMARY KEY (log_id, media_id)
);

CREATE INDEX IF NOT EXISTS idx_task_progress_photos_media ON task_progress_photos(media_id);

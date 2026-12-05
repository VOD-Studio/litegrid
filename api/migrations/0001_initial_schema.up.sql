-- 0001_initial_schema.up.sql
-- litegrid v1 core schema (PostgreSQL)

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 管理员账号
CREATE TABLE IF NOT EXISTS admins (
    id UUID PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin')),
    disabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 管理员登录会话（PostgreSQL 持久化，免 Redis）
CREATE TABLE IF NOT EXISTS admin_sessions (
    id UUID PRIMARY KEY,
    admin_id UUID NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin_id ON admin_sessions(admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at ON admin_sessions(expires_at);

-- 表单（顶层聚合，保留 kind 扩展缝）
CREATE TABLE IF NOT EXISTS forms (
    id UUID PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'rectification' CHECK (kind IN ('rectification')),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
    require_rectification_note BOOLEAN NOT NULL DEFAULT FALSE,
    share_token TEXT NOT NULL UNIQUE,
    passcode_hash TEXT NOT NULL DEFAULT '',
    created_by UUID NOT NULL REFERENCES admins(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_forms_status_updated ON forms(status, updated_at DESC);

-- 责任人名单（隶属单个表单）
CREATE TABLE IF NOT EXISTS assignees (
    id UUID PRIMARY KEY,
    form_id UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (form_id, name, label)
);
CREATE INDEX IF NOT EXISTS idx_assignees_form_sort ON assignees(form_id, sort_order, created_at);

-- 问题项
CREATE TABLE IF NOT EXISTS issues (
    id UUID PRIMARY KEY,
    form_id UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    assignee_id UUID NOT NULL REFERENCES assignees(id) ON DELETE CASCADE,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rectified', 'rejected')),
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_issues_form_assignee ON issues(form_id, assignee_id, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_issues_form_status ON issues(form_id, status);

-- 整改反馈（与 Issue 1:1，仅维护当前最新记录；保留 extra_payload 扩展缝）
CREATE TABLE IF NOT EXISTS rectifications (
    issue_id UUID PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    rejected_reason TEXT NOT NULL DEFAULT '',
    rejected_at TIMESTAMPTZ,
    submitted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    extra_payload JSONB
);

-- 图片文件元数据
CREATE TABLE IF NOT EXISTS media_files (
    id UUID PRIMARY KEY,
    form_id UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    storage_key TEXT NOT NULL UNIQUE,
    thumbnail_key TEXT NOT NULL UNIQUE,
    original_filename TEXT NOT NULL DEFAULT '',
    mime_type TEXT NOT NULL,
    size_bytes BIGINT NOT NULL,
    width INT NOT NULL DEFAULT 0,
    height INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_media_files_form_created ON media_files(form_id, created_at);

-- 问题原图关联（0-9 张）
CREATE TABLE IF NOT EXISTS issue_photos (
    issue_id UUID NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    media_id UUID NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
    sort_order INT NOT NULL DEFAULT 0,
    PRIMARY KEY (issue_id, media_id)
);
CREATE INDEX IF NOT EXISTS idx_issue_photos_media_id ON issue_photos(media_id);

-- 整改照片关联（1-9 张）
CREATE TABLE IF NOT EXISTS rectification_photos (
    issue_id UUID NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    media_id UUID NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
    sort_order INT NOT NULL DEFAULT 0,
    PRIMARY KEY (issue_id, media_id)
);
CREATE INDEX IF NOT EXISTS idx_rectification_photos_media_id ON rectification_photos(media_id);

-- 异步导出任务
CREATE TABLE IF NOT EXISTS export_jobs (
    id UUID PRIMARY KEY,
    form_id UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    requested_by UUID NOT NULL REFERENCES admins(id),
    filter_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
    total_items INT NOT NULL DEFAULT 0,
    processed_items INT NOT NULL DEFAULT 0,
    archive_key TEXT NOT NULL DEFAULT '',
    archive_size_bytes BIGINT NOT NULL DEFAULT 0,
    error_message TEXT NOT NULL DEFAULT '',
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_export_jobs_form_created ON export_jobs(form_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_export_jobs_expires_at ON export_jobs(expires_at) WHERE expires_at IS NOT NULL;

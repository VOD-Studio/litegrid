-- 0007_project_hierarchy_rbac.up.sql
-- 以项目为单元组织整改表单与工作任务、管理员按项目范围授权（project_admins）。

-- 1) 整改表单归属到具体项目（parent_project_id 仅在 kind='rectification' 时指向 kind='project' 的项目）
ALTER TABLE forms
    ADD COLUMN IF NOT EXISTS parent_project_id UUID REFERENCES forms(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_forms_parent_project_id
    ON forms(parent_project_id) WHERE parent_project_id IS NOT NULL;

-- 2) 管理员项目管理范围映射表（超级管理员默认拥有全部项目权限，普通管理员仅管理已授权项目）
CREATE TABLE IF NOT EXISTS project_admins (
    project_id UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    admin_id UUID NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, admin_id)
);

CREATE INDEX IF NOT EXISTS idx_project_admins_admin ON project_admins(admin_id);

-- 将存量项目的创建者自动加入该项目的管理员授权范围
INSERT INTO project_admins (project_id, admin_id, created_at)
SELECT id, created_by, created_at
FROM forms
WHERE kind = 'project'
ON CONFLICT (project_id, admin_id) DO NOTHING;

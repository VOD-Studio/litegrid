-- 0009_admin_managed_members.up.sql
-- 管理员与所负责普通用户的多对多关联表（支持以人员为单位配置管理范围，同时兼容历史 project_admins 授权）

CREATE TABLE IF NOT EXISTS admin_managed_members (
    admin_id   UUID        NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    member_id  UUID        NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (admin_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_admin_managed_members_member ON admin_managed_members (member_id);

-- 将历史通过工作范围（project_admins / created_by）关联到的普通用户平滑回填至 admin_managed_members
INSERT INTO admin_managed_members (admin_id, member_id, created_at)
SELECT DISTINCT adm.id, m.id, NOW()
FROM admins adm
JOIN forms f ON (
    f.created_by = adm.id
    OR EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.id AND pa.admin_id = adm.id)
)
JOIN assignees a ON a.form_id = f.id
JOIN admins m ON m.role = 'member' AND (
    a.user_id = m.id
    OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(m.display_name))
)
WHERE adm.role = 'admin'
ON CONFLICT (admin_id, member_id) DO NOTHING;

-- 0010_admin_share_workspace.up.sql
-- 为每位管理员绑定专属分享工作任务空间（每人唯一二维码与分享链接，彻底隔离历史旧数据）

ALTER TABLE admins
    ADD COLUMN IF NOT EXISTS share_form_id UUID REFERENCES forms(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_admins_share_form_id
    ON admins (share_form_id)
    WHERE share_form_id IS NOT NULL;

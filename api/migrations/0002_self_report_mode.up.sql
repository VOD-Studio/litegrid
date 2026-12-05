-- 0002_self_report_mode.up.sql
-- 支持「所有人填同一份表单」（self_report）与「先指派问题」（assigned）两种收集模式，
-- 以及每人最多添加项数与单字段照片数量上限配置。

ALTER TABLE forms
    ADD COLUMN IF NOT EXISTS collection_mode TEXT NOT NULL DEFAULT 'self_report'
        CHECK (collection_mode IN ('self_report', 'assigned')),
    ADD COLUMN IF NOT EXISTS max_items_per_assignee INT NOT NULL DEFAULT 0
        CHECK (max_items_per_assignee >= 0 AND max_items_per_assignee <= 100),
    ADD COLUMN IF NOT EXISTS max_photos_per_field INT NOT NULL DEFAULT 6
        CHECK (max_photos_per_field >= 1 AND max_photos_per_field <= 9);

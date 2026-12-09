-- 0005_rectification_deadline.up.sql
-- 整改期限：forms.due_days 表示问题下发后多少天内完成（0 = 不设期限）；
-- issues.due_at 为单独设置的期限（延期），为空时按「下发时间 + 表单期限天数」计算。

ALTER TABLE forms
    ADD COLUMN IF NOT EXISTS due_days INT NOT NULL DEFAULT 0
        CHECK (due_days >= 0 AND due_days <= 365);

ALTER TABLE issues
    ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ;

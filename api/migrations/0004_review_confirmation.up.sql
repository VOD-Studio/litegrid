-- 0004_review_confirmation.up.sql
-- 复核确认：rectifications.reviewed_at 记录管理员确认「当前这次提交」的时间。
-- 责任人重新提交整改时清空，问题重新进入待复核队列；驳回后问题离开队列。

ALTER TABLE rectifications
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

-- 存量提交视为已复核，避免上线后待复核队列一次性堆满历史数据
UPDATE rectifications
SET reviewed_at = submitted_at
WHERE submitted_at IS NOT NULL AND reviewed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_rectifications_unreviewed
    ON rectifications(submitted_at)
    WHERE reviewed_at IS NULL AND submitted_at IS NOT NULL;

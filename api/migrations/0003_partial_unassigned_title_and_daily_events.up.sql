-- 0003_partial_unassigned_title_and_daily_events.up.sql
-- 1) issues 支持可选标题（title）、暂不指派（assignee_id 可空）与部分整改（partial）状态；
-- 2) 新增 issue_events 追加式事件表用于精确统计每日完成进度，并回填存量数据；
-- 3) export_jobs 支持跨全部/指定多表单的全局导出任务（form_id 可空 + scope 字段）。

ALTER TABLE issues
    ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';

ALTER TABLE issues
    ALTER COLUMN assignee_id DROP NOT NULL;

ALTER TABLE issues
    DROP CONSTRAINT IF EXISTS issues_status_check;

ALTER TABLE issues
    ADD CONSTRAINT issues_status_check
        CHECK (status IN ('pending', 'partial', 'rectified', 'rejected'));

CREATE INDEX IF NOT EXISTS idx_issues_form_unassigned
    ON issues(form_id, sort_order, created_at)
    WHERE assignee_id IS NULL;

CREATE TABLE IF NOT EXISTS issue_events (
    id UUID PRIMARY KEY,
    form_id UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    issue_id UUID NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    assignee_id UUID REFERENCES assignees(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('created', 'partial', 'rectified', 'rejected', 'claimed')),
    note TEXT NOT NULL DEFAULT '',
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_issue_events_form_occurred
    ON issue_events(form_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_issue_events_occurred
    ON issue_events(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_issue_events_issue_id
    ON issue_events(issue_id, occurred_at DESC);

-- 使用 pgcrypto-free 纯 md5 构造确定性 UUID，为存量问题与整改记录回填事件
INSERT INTO issue_events (id, form_id, issue_id, assignee_id, event_type, note, occurred_at)
SELECT (
    substr(md5('created:' || i.id::text), 1, 8) || '-' ||
    substr(md5('created:' || i.id::text), 9, 4) || '-' ||
    substr(md5('created:' || i.id::text), 13, 4) || '-' ||
    substr(md5('created:' || i.id::text), 17, 4) || '-' ||
    substr(md5('created:' || i.id::text), 21, 12)
)::uuid,
    i.form_id,
    i.id,
    i.assignee_id,
    'created',
    '',
    i.created_at
FROM issues i
WHERE NOT EXISTS (
    SELECT 1 FROM issue_events e WHERE e.issue_id = i.id AND e.event_type = 'created'
);

INSERT INTO issue_events (id, form_id, issue_id, assignee_id, event_type, note, occurred_at)
SELECT (
    substr(md5('rectified:' || i.id::text), 1, 8) || '-' ||
    substr(md5('rectified:' || i.id::text), 9, 4) || '-' ||
    substr(md5('rectified:' || i.id::text), 13, 4) || '-' ||
    substr(md5('rectified:' || i.id::text), 17, 4) || '-' ||
    substr(md5('rectified:' || i.id::text), 21, 12)
)::uuid,
    i.form_id,
    i.id,
    i.assignee_id,
    CASE WHEN i.status = 'partial' THEN 'partial' ELSE 'rectified' END,
    COALESCE(r.note, ''),
    r.submitted_at
FROM issues i
JOIN rectifications r ON r.issue_id = i.id
WHERE r.submitted_at IS NOT NULL
  AND i.status IN ('partial', 'rectified')
  AND NOT EXISTS (
      SELECT 1 FROM issue_events e
      WHERE e.issue_id = i.id AND e.event_type IN ('partial', 'rectified')
  );

INSERT INTO issue_events (id, form_id, issue_id, assignee_id, event_type, note, occurred_at)
SELECT (
    substr(md5('rejected:' || i.id::text), 1, 8) || '-' ||
    substr(md5('rejected:' || i.id::text), 9, 4) || '-' ||
    substr(md5('rejected:' || i.id::text), 13, 4) || '-' ||
    substr(md5('rejected:' || i.id::text), 17, 4) || '-' ||
    substr(md5('rejected:' || i.id::text), 21, 12)
)::uuid,
    i.form_id,
    i.id,
    i.assignee_id,
    'rejected',
    COALESCE(r.rejected_reason, ''),
    r.rejected_at
FROM issues i
JOIN rectifications r ON r.issue_id = i.id
WHERE r.rejected_at IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM issue_events e WHERE e.issue_id = i.id AND e.event_type = 'rejected'
  );

-- export_jobs 扩展为支持单表单与跨表单全局导出
ALTER TABLE export_jobs
    ALTER COLUMN form_id DROP NOT NULL;

ALTER TABLE export_jobs
    ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'form'
        CHECK (scope IN ('form', 'global'));

CREATE INDEX IF NOT EXISTS idx_export_jobs_scope_created
    ON export_jobs(scope, created_at DESC);

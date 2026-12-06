package postgres

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
)

func (r *FormRepository) GetFormProgress(ctx context.Context, formID uuid.UUID) (form.Progress, error) {
	var pending, partial, rectified, rejected int
	err := r.pool.QueryRow(ctx, `
		SELECT COALESCE(COUNT(*) FILTER (WHERE status = 'pending'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE status = 'partial'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE status = 'rectified'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE status = 'rejected'), 0)
		FROM issues WHERE form_id = $1
	`, formID).Scan(&pending, &partial, &rectified, &rejected)
	if err != nil {
		return form.Progress{}, shared.Internal("汇总表单进度失败", err)
	}
	return form.ComputeProgress(pending, partial, rectified, rejected), nil
}

func (r *FormRepository) CountTodaySubmitted(ctx context.Context, formID uuid.UUID, since time.Time) (int, error) {
	var cnt int
	err := r.pool.QueryRow(ctx, `
		SELECT COUNT(DISTINCT issue_id)
		FROM issue_events
		WHERE form_id = $1
		  AND event_type IN ('partial', 'rectified')
		  AND occurred_at >= $2
	`, formID, since).Scan(&cnt)
	if err != nil {
		return 0, shared.Internal("统计今日新增整改失败", err)
	}
	return cnt, nil
}

func (r *FormRepository) ListRecentActivity(ctx context.Context, formID uuid.UUID, limit int) ([]form.ActivityEvent, error) {
	if limit <= 0 {
		limit = 12
	}
	rows, err := r.pool.Query(ctx, `
		SELECT CASE WHEN e.event_type = 'rectified' THEN 'submitted' ELSE e.event_type END AS kind,
		       e.issue_id,
		       e.assignee_id,
		       COALESCE(a.name, '') AS assignee_name,
		       COALESCE(a.label, '') AS assignee_label,
		       i.title,
		       i.description,
		       e.note,
		       e.occurred_at
		FROM issue_events e
		JOIN issues i ON i.id = e.issue_id
		LEFT JOIN assignees a ON a.id = e.assignee_id
		WHERE e.form_id = $1
		ORDER BY e.occurred_at DESC
		LIMIT $2
	`, formID, limit)
	if err != nil {
		return nil, shared.Internal("查询最近动态失败", err)
	}
	defer rows.Close()

	events := make([]form.ActivityEvent, 0, limit)
	for rows.Next() {
		var ev form.ActivityEvent
		if err := rows.Scan(
			&ev.Kind, &ev.IssueID, &ev.AssigneeID, &ev.AssigneeName,
			&ev.AssigneeLabel, &ev.Title, &ev.Description, &ev.Reason, &ev.OccurredAt,
		); err != nil {
			return nil, shared.Internal("读取最近动态失败", err)
		}
		events = append(events, ev)
	}
	return events, rows.Err()
}

// GetDailyProgressReport 按自然日聚合单表单或跨表单的每日完成进度报表。
func (r *FormRepository) GetDailyProgressReport(
	ctx context.Context,
	formIDs []uuid.UUID,
	from, to time.Time,
	tzName string,
) (*form.DailyProgressReport, error) {
	if strings.TrimSpace(tzName) == "" {
		tzName = "Asia/Shanghai"
	}
	loc, err := time.LoadLocation(tzName)
	if err != nil {
		loc = time.FixedZone("CST", 8*3600)
		tzName = "Asia/Shanghai"
	}

	fromDay := time.Date(from.In(loc).Year(), from.In(loc).Month(), from.In(loc).Day(), 0, 0, 0, 0, loc)
	toDay := time.Date(to.In(loc).Year(), to.In(loc).Month(), to.In(loc).Day(), 0, 0, 0, 0, loc)
	fromStr := fromDay.Format("2006-01-02")
	toStr := toDay.Format("2006-01-02")

	// 1. 当前实时整体进度与未指派数
	var overallPending, overallPartial, overallRectified, overallRejected, unassigned int
	overallWhere := ""
	var overallArgs []any
	if len(formIDs) > 0 {
		overallWhere = "WHERE form_id = ANY($1)"
		overallArgs = []any{formIDs}
	}
	if err := r.pool.QueryRow(ctx, `
		SELECT COALESCE(COUNT(*) FILTER (WHERE status = 'pending'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE status = 'partial'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE status = 'rectified'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE status = 'rejected'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE assignee_id IS NULL), 0)
		FROM issues `+overallWhere, overallArgs...).Scan(
		&overallPending, &overallPartial, &overallRectified, &overallRejected, &unassigned,
	); err != nil {
		return nil, shared.Internal("查询整体进度失败", err)
	}

	// 2. 初始化连续日期桶
	var dates []string
	byDate := make(map[string]*form.DailyProgressRow)
	for cur := fromDay; !cur.After(toDay); cur = cur.AddDate(0, 0, 1) {
		key := cur.Format("2006-01-02")
		dates = append(dates, key)
		byDate[key] = &form.DailyProgressRow{Date: key}
	}

	// 3. 截至 fromStr 之前的历史基线（累计问题总数 & 累计当前完全整改数）
	var baseTotal, baseRectified int
	baseArgs := []any{tzName, fromStr}
	baseFilter := ""
	if len(formIDs) > 0 {
		baseArgs = append(baseArgs, formIDs)
		baseFilter = fmt.Sprintf(" AND i.form_id = ANY($%d)", len(baseArgs))
	}
	if err := r.pool.QueryRow(ctx, `
		SELECT COALESCE(COUNT(*) FILTER (WHERE (i.created_at AT TIME ZONE $1)::date < $2::date), 0),
		       COALESCE(COUNT(*) FILTER (
		           WHERE i.status = 'rectified'
		             AND (COALESCE(rec.submitted_at, i.updated_at) AT TIME ZONE $1)::date < $2::date
		       ), 0)
		FROM issues i
		LEFT JOIN rectifications rec ON rec.issue_id = i.id
		WHERE TRUE`+baseFilter, baseArgs...).Scan(&baseTotal, &baseRectified); err != nil {
		return nil, shared.Internal("统计历史累计基线失败", err)
	}

	// 4. 区间内每日新增问题数 & 每日净达标（当前 status='rectified' 的最后提交日）
	rangeArgs := []any{tzName, fromStr, toStr}
	rangeFilter := ""
	if len(formIDs) > 0 {
		rangeArgs = append(rangeArgs, formIDs)
		rangeFilter = fmt.Sprintf(" AND i.form_id = ANY($%d)", len(rangeArgs))
	}

	createdRows, err := r.pool.Query(ctx, `
		SELECT to_char((i.created_at AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS day,
		       COUNT(*) AS cnt
		FROM issues i
		WHERE (i.created_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date`+rangeFilter+`
		GROUP BY day
	`, rangeArgs...)
	if err != nil {
		return nil, shared.Internal("统计每日新增问题失败", err)
	}
	for createdRows.Next() {
		var day string
		var cnt int
		if err := createdRows.Scan(&day, &cnt); err != nil {
			createdRows.Close()
			return nil, shared.Internal("读取每日新增问题失败", err)
		}
		if bucket, ok := byDate[day]; ok {
			bucket.CreatedCount = cnt
		}
	}
	createdRows.Close()

	cumRectDelta := make(map[string]int)
	rectDoneRows, err := r.pool.Query(ctx, `
		SELECT to_char((COALESCE(rec.submitted_at, i.updated_at) AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS day,
		       COUNT(*) AS cnt
		FROM issues i
		LEFT JOIN rectifications rec ON rec.issue_id = i.id
		WHERE i.status = 'rectified'
		  AND (COALESCE(rec.submitted_at, i.updated_at) AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date`+rangeFilter+`
		GROUP BY day
	`, rangeArgs...)
	if err != nil {
		return nil, shared.Internal("统计每日累计完成失败", err)
	}
	for rectDoneRows.Next() {
		var day string
		var cnt int
		if err := rectDoneRows.Scan(&day, &cnt); err != nil {
			rectDoneRows.Close()
			return nil, shared.Internal("读取每日累计完成失败", err)
		}
		cumRectDelta[day] = cnt
	}
	rectDoneRows.Close()

	// 5. 区间内每日事件活跃（部分整改 / 完全整改 / 退回，按日+问题去重）
	evFilter := ""
	if len(formIDs) > 0 {
		evFilter = " AND e.form_id = ANY($4)"
	}
	evRows, err := r.pool.Query(ctx, `
		SELECT to_char((e.occurred_at AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS day,
		       COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'partial') AS partial_cnt,
		       COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'rectified') AS rectified_cnt,
		       COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'rejected') AS rejected_cnt
		FROM issue_events e
		WHERE (e.occurred_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date
		  AND e.event_type IN ('partial', 'rectified', 'rejected')`+evFilter+`
		GROUP BY day
	`, rangeArgs...)
	if err != nil {
		return nil, shared.Internal("统计每日整改事件失败", err)
	}
	for evRows.Next() {
		var day string
		var pCnt, rCnt, jCnt int
		if err := evRows.Scan(&day, &pCnt, &rCnt, &jCnt); err != nil {
			evRows.Close()
			return nil, shared.Internal("读取每日整改事件失败", err)
		}
		if bucket, ok := byDate[day]; ok {
			bucket.PartialCount = pCnt
			bucket.RectifiedCount = rCnt
			bucket.RejectedCount = jCnt
		}
	}
	evRows.Close()

	days := make([]form.DailyProgressRow, 0, len(dates))
	runningTotal := baseTotal
	runningRectified := baseRectified
	for _, d := range dates {
		row := *byDate[d]
		runningTotal += row.CreatedCount
		runningRectified += cumRectDelta[d]
		row.CumulativeTotal = runningTotal
		row.CumulativeRectified = runningRectified
		if runningTotal > 0 {
			row.CompletionRate = (runningRectified * 100) / runningTotal
		}
		days = append(days, row)
	}

	// 6. 按日 × 表单明细
	byFormRows, err := r.pool.Query(ctx, `
		SELECT to_char((e.occurred_at AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS day,
		       e.form_id,
		       f.title,
		       COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'created') AS created_cnt,
		       COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'partial') AS partial_cnt,
		       COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'rectified') AS rectified_cnt,
		       COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'rejected') AS rejected_cnt
		FROM issue_events e
		JOIN forms f ON f.id = e.form_id
		WHERE (e.occurred_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date
		  AND e.event_type IN ('created', 'partial', 'rectified', 'rejected')`+evFilter+`
		GROUP BY day, e.form_id, f.title
		ORDER BY day DESC, f.title ASC
	`, rangeArgs...)
	if err != nil {
		return nil, shared.Internal("统计按表单每日进度失败", err)
	}
	byForm := make([]form.DailyFormProgressRow, 0)
	for byFormRows.Next() {
		var row form.DailyFormProgressRow
		if err := byFormRows.Scan(
			&row.Date, &row.FormID, &row.FormTitle,
			&row.CreatedCount, &row.PartialCount, &row.RectifiedCount, &row.RejectedCount,
		); err != nil {
			byFormRows.Close()
			return nil, shared.Internal("读取按表单每日进度失败", err)
		}
		byForm = append(byForm, row)
	}
	byFormRows.Close()

	// 7. 按日 × 责任人明细
	byAssigneeRows, err := r.pool.Query(ctx, `
		SELECT to_char((e.occurred_at AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS day,
		       e.form_id,
		       f.title,
		       COALESCE(NULLIF(a.name, ''), '未指派') AS assignee_name,
		       COALESCE(a.label, '') AS assignee_label,
		       COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'partial') AS partial_cnt,
		       COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'rectified') AS rectified_cnt,
		       COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'rejected') AS rejected_cnt
		FROM issue_events e
		JOIN forms f ON f.id = e.form_id
		LEFT JOIN assignees a ON a.id = e.assignee_id
		WHERE (e.occurred_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date
		  AND e.event_type IN ('partial', 'rectified', 'rejected')`+evFilter+`
		GROUP BY day, e.form_id, f.title, assignee_name, assignee_label
		ORDER BY day DESC, f.title ASC, assignee_name ASC
	`, rangeArgs...)
	if err != nil {
		return nil, shared.Internal("统计按责任人每日进度失败", err)
	}
	byAssignee := make([]form.DailyAssigneeProgressRow, 0)
	for byAssigneeRows.Next() {
		var row form.DailyAssigneeProgressRow
		if err := byAssigneeRows.Scan(
			&row.Date, &row.FormID, &row.FormTitle, &row.AssigneeName, &row.AssigneeLabel,
			&row.PartialCount, &row.RectifiedCount, &row.RejectedCount,
		); err != nil {
			byAssigneeRows.Close()
			return nil, shared.Internal("读取按责任人每日进度失败", err)
		}
		byAssignee = append(byAssignee, row)
	}
	byAssigneeRows.Close()

	return &form.DailyProgressReport{
		From:            fromStr,
		To:              toStr,
		Overall:         form.ComputeProgress(overallPending, overallPartial, overallRectified, overallRejected),
		UnassignedCount: unassigned,
		Days:            days,
		ByForm:          byForm,
		ByAssignee:      byAssignee,
	}, nil
}

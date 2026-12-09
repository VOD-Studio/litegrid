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
// effectiveDueSQL 生效期限：单独设置的期限优先，否则下发时间 + 表单期限天数；不设期限时为 NULL。
// 依赖别名 i（issues）与 f（forms）。
const effectiveDueSQL = `COALESCE(i.due_at, CASE WHEN f.due_days > 0 THEN i.created_at + make_interval(days => f.due_days) END)`

// dueStatsSQL 期限与时效聚合列（依赖别名 i、f、rec），按实时状态统计，不受报表日期区间影响。
var dueStatsSQL = fmt.Sprintf(`
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status <> 'rectified' AND %[1]s < NOW()), 0) AS overdue_cnt,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status <> 'rectified' AND %[1]s >= NOW() AND %[1]s < NOW() + make_interval(days => %[2]d)), 0) AS due_soon_cnt,
		       ROUND((AVG(EXTRACT(EPOCH FROM (rec.submitted_at - i.created_at)) / 86400.0)
		             FILTER (WHERE i.status = 'rectified' AND rec.submitted_at IS NOT NULL))::numeric, 1)::float8 AS avg_rectify_days,
		       MIN(i.created_at) FILTER (WHERE i.status <> 'rectified') AS oldest_open_at`, effectiveDueSQL, form.DueSoonDays)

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

	// 1. 当前实时整体进度、未指派数与最早问题创建日
	var overallPending, overallPartial, overallRectified, overallRejected, unassigned int
	var earliestIssueDate string
	var overallDue form.DueStats
	overallWhere := ""
	overallArgs := []any{tzName}
	if len(formIDs) > 0 {
		overallWhere = "WHERE i.form_id = ANY($2)"
		overallArgs = append(overallArgs, formIDs)
	}
	if err := r.pool.QueryRow(ctx, `
		SELECT COALESCE(COUNT(*) FILTER (WHERE i.status = 'pending'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE i.status = 'partial'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE i.status = 'rectified'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE i.status = 'rejected'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE i.assignee_id IS NULL), 0),
		       COALESCE(to_char(MIN((i.created_at AT TIME ZONE $1)::date), 'YYYY-MM-DD'), ''),`+dueStatsSQL+`
		FROM issues i
		JOIN forms f ON f.id = i.form_id
		LEFT JOIN rectifications rec ON rec.issue_id = i.id
		`+overallWhere, overallArgs...).Scan(
		&overallPending, &overallPartial, &overallRectified, &overallRejected, &unassigned, &earliestIssueDate,
		&overallDue.OverdueCount, &overallDue.DueSoonCount, &overallDue.AvgRectifyDays, &overallDue.OldestOpenAt,
	); err != nil {
		return nil, shared.Internal("查询整体进度失败", err)
	}
	overall := form.ComputeProgress(overallPending, overallPartial, overallRectified, overallRejected)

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
	var periodCreated, periodNetRectified, activeDays int
	for _, d := range dates {
		row := *byDate[d]
		netRect := cumRectDelta[d]
		row.NetRectifiedCount = netRect
		runningTotal += row.CreatedCount
		runningRectified += netRect
		row.CumulativeTotal = runningTotal
		row.CumulativeRectified = runningRectified
		row.RemainingCount = runningTotal - runningRectified
		if row.RemainingCount < 0 {
			row.RemainingCount = 0
		}
		if runningTotal > 0 {
			row.CompletionRate = (runningRectified * 100) / runningTotal
			row.CompletionRatePct = form.RoundPercent(runningRectified, runningTotal)
		}
		periodCreated += row.CreatedCount
		periodNetRectified += netRect
		if row.CreatedCount > 0 || row.PartialCount > 0 || row.RectifiedCount > 0 || row.RejectedCount > 0 {
			activeDays++
		}
		days = append(days, row)
	}

	// 5b. 区间内跨天去重汇总（避免同一问题跨天重复提交被累加虚高）
	periodSummary := form.DailyPeriodSummary{
		CreatedCount:      periodCreated,
		NetRectifiedCount: periodNetRectified,
		ActiveDays:        activeDays,
	}
	if err := r.pool.QueryRow(ctx, `
		SELECT COALESCE(COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'partial'), 0),
		       COALESCE(COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'rectified'), 0),
		       COALESCE(COUNT(DISTINCT e.issue_id) FILTER (WHERE e.event_type = 'rejected'), 0),
		       COALESCE(COUNT(DISTINCT e.assignee_id) FILTER (WHERE e.event_type IN ('partial', 'rectified') AND e.assignee_id IS NOT NULL), 0)
		FROM issue_events e
		WHERE (e.occurred_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date
		  AND e.event_type IN ('partial', 'rectified', 'rejected')`+evFilter, rangeArgs...,
	).Scan(
		&periodSummary.PartialCount,
		&periodSummary.RectifiedCount,
		&periodSummary.RejectedCount,
		&periodSummary.ActiveAssigneeCount,
	); err != nil {
		return nil, shared.Internal("统计区间去重汇总失败", err)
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
		       e.assignee_id,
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
		GROUP BY day, e.form_id, f.title, e.assignee_id, assignee_name, assignee_label
		ORDER BY day DESC, f.title ASC, assignee_name ASC
	`, rangeArgs...)
	if err != nil {
		return nil, shared.Internal("统计按责任人每日进度失败", err)
	}
	byAssignee := make([]form.DailyAssigneeProgressRow, 0)
	for byAssigneeRows.Next() {
		var row form.DailyAssigneeProgressRow
		if err := byAssigneeRows.Scan(
			&row.Date, &row.FormID, &row.FormTitle, &row.AssigneeID, &row.AssigneeName, &row.AssigneeLabel,
			&row.PartialCount, &row.RectifiedCount, &row.RejectedCount,
		); err != nil {
			byAssigneeRows.Close()
			return nil, shared.Internal("读取按责任人每日进度失败", err)
		}
		byAssignee = append(byAssignee, row)
	}
	byAssigneeRows.Close()

	// 8. 按责任人实时进度与占总进度比例汇总（含 0 活跃成员与未指派桶）
	assigneeSummaries, err := r.queryAssigneeReportSummaries(ctx, formIDs, rangeArgs, evFilter, overall)
	if err != nil {
		return nil, err
	}

	return &form.DailyProgressReport{
		From:              fromStr,
		To:                toStr,
		EarliestIssueDate: earliestIssueDate,
		Overall:           overall,
		UnassignedCount:   unassigned,
		PeriodSummary:     periodSummary,
		Days:              days,
		ByForm:            byForm,
		ByAssignee:        byAssignee,
		AssigneeSummaries: assigneeSummaries,
		DueStats:          overallDue,
	}, nil
}

type assigneeSummaryKey struct {
	formID     uuid.UUID
	assigneeID uuid.UUID
}

type assigneeEventStats struct {
	firstSubmittedAt *time.Time
	periodRectified  int
	periodPartial    int
	periodRejected   int
}

func (r *FormRepository) queryAssigneeReportSummaries(
	ctx context.Context,
	formIDs []uuid.UUID,
	rangeArgs []any,
	evFilter string,
	overall form.Progress,
) ([]form.AssigneeReportRow, error) {
	statsByKey := make(map[assigneeSummaryKey]assigneeEventStats)
	evRows, err := r.pool.Query(ctx, `
		SELECT e.form_id,
		       e.assignee_id,
		       MIN(e.occurred_at) FILTER (WHERE e.event_type IN ('partial', 'rectified')) AS first_submitted_at,
		       COALESCE(COUNT(DISTINCT e.issue_id) FILTER (
		           WHERE (e.occurred_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date
		             AND e.event_type = 'rectified'
		       ), 0) AS period_rectified,
		       COALESCE(COUNT(DISTINCT e.issue_id) FILTER (
		           WHERE (e.occurred_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date
		             AND e.event_type = 'partial'
		       ), 0) AS period_partial,
		       COALESCE(COUNT(DISTINCT e.issue_id) FILTER (
		           WHERE (e.occurred_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date
		             AND e.event_type = 'rejected'
		       ), 0) AS period_rejected
		FROM issue_events e
		WHERE e.event_type IN ('partial', 'rectified', 'rejected')`+evFilter+`
		GROUP BY e.form_id, e.assignee_id
	`, rangeArgs...)
	if err != nil {
		return nil, shared.Internal("统计责任人区间提交活跃失败", err)
	}
	for evRows.Next() {
		var fid uuid.UUID
		var aid *uuid.UUID
		var st assigneeEventStats
		if err := evRows.Scan(&fid, &aid, &st.firstSubmittedAt, &st.periodRectified, &st.periodPartial, &st.periodRejected); err != nil {
			evRows.Close()
			return nil, shared.Internal("读取责任人区间提交活跃失败", err)
		}
		statsByKey[assigneeSummaryKey{formID: fid, assigneeID: assigneeBucketKey(aid)}] = st
	}
	evRows.Close()

	var scopeArgs []any
	assigneeWhere := ""
	unassignedWhere := "WHERE i.assignee_id IS NULL"
	if len(formIDs) > 0 {
		scopeArgs = []any{formIDs}
		assigneeWhere = "WHERE a.form_id = ANY($1)"
		unassignedWhere = "WHERE i.assignee_id IS NULL AND i.form_id = ANY($1)"
	}

	rows, err := r.pool.Query(ctx, `
		SELECT f.id, f.title, a.id, a.name, a.label,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'pending'), 0) AS pending_cnt,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'partial'), 0) AS partial_cnt,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'rectified'), 0) AS rectified_cnt,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'rejected'), 0) AS rejected_cnt,
		       MIN(i.created_at) AS first_assigned_at,
		       MAX(rec.submitted_at) AS latest_submitted_at,`+dueStatsSQL+`
		FROM assignees a
		JOIN forms f ON f.id = a.form_id
		LEFT JOIN issues i ON i.assignee_id = a.id AND i.form_id = a.form_id
		LEFT JOIN rectifications rec ON rec.issue_id = i.id
		`+assigneeWhere+`
		GROUP BY f.id, f.title, f.updated_at, a.id, a.name, a.label, a.sort_order, a.created_at
		ORDER BY f.updated_at DESC, f.id ASC, a.sort_order ASC, a.created_at ASC
	`, scopeArgs...)
	if err != nil {
		return nil, shared.Internal("查询责任人进度汇总失败", err)
	}
	defer rows.Close()

	out := make([]form.AssigneeReportRow, 0)
	for rows.Next() {
		var fid, aid uuid.UUID
		var fTitle, aName, aLabel string
		var pending, partial, rectified, rejected int
		var firstAssigned, latestSubmitted *time.Time
		var due form.DueStats
		if err := rows.Scan(
			&fid, &fTitle, &aid, &aName, &aLabel,
			&pending, &partial, &rectified, &rejected,
			&firstAssigned, &latestSubmitted,
			&due.OverdueCount, &due.DueSoonCount, &due.AvgRectifyDays, &due.OldestOpenAt,
		); err != nil {
			return nil, shared.Internal("读取责任人进度汇总失败", err)
		}
		aidCopy := aid
		prog := form.ComputeProgress(pending, partial, rectified, rejected)
		ev := statsByKey[assigneeSummaryKey{formID: fid, assigneeID: aid}]
		firstSub := ev.firstSubmittedAt
		if firstSub == nil {
			firstSub = latestSubmitted
		}
		out = append(out, form.AssigneeReportRow{
			FormID:                 fid,
			FormTitle:              fTitle,
			AssigneeID:             &aidCopy,
			AssigneeName:           aName,
			AssigneeLabel:          aLabel,
			Progress:               prog,
			CompletionRatePct:      form.RoundPercent(prog.Rectified, prog.Total),
			TaskSharePct:           form.RoundPercent(prog.Total, overall.Total),
			OverallContributionPct: form.RoundPercent(prog.Rectified, overall.Total),
			CompletedSharePct:      form.RoundPercent(prog.Rectified, overall.Rectified),
			PeriodRectified:        ev.periodRectified,
			PeriodPartial:          ev.periodPartial,
			PeriodRejected:         ev.periodRejected,
			FirstAssignedAt:        firstAssigned,
			FirstSubmittedAt:       firstSub,
			LatestSubmittedAt:      latestSubmitted,
			DueStats:               due,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, shared.Internal("遍历责任人进度汇总失败", err)
	}

	// 追加各表单未指派问题桶（仅当该表单存在未指派问题时）
	unRows, err := r.pool.Query(ctx, `
		SELECT f.id, f.title,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'pending'), 0) AS pending_cnt,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'partial'), 0) AS partial_cnt,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'rectified'), 0) AS rectified_cnt,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'rejected'), 0) AS rejected_cnt,
		       MIN(i.created_at) AS first_assigned_at,
		       MAX(rec.submitted_at) AS latest_submitted_at,`+dueStatsSQL+`
		FROM issues i
		JOIN forms f ON f.id = i.form_id
		LEFT JOIN rectifications rec ON rec.issue_id = i.id
		`+unassignedWhere+`
		GROUP BY f.id, f.title, f.updated_at
		ORDER BY f.updated_at DESC, f.id ASC
	`, scopeArgs...)
	if err != nil {
		return nil, shared.Internal("查询未指派问题汇总失败", err)
	}
	defer unRows.Close()

	for unRows.Next() {
		var fid uuid.UUID
		var fTitle string
		var pending, partial, rectified, rejected int
		var firstAssigned, latestSubmitted *time.Time
		var due form.DueStats
		if err := unRows.Scan(
			&fid, &fTitle,
			&pending, &partial, &rectified, &rejected,
			&firstAssigned, &latestSubmitted,
			&due.OverdueCount, &due.DueSoonCount, &due.AvgRectifyDays, &due.OldestOpenAt,
		); err != nil {
			return nil, shared.Internal("读取未指派问题汇总失败", err)
		}
		prog := form.ComputeProgress(pending, partial, rectified, rejected)
		if prog.Total == 0 {
			continue
		}
		ev := statsByKey[assigneeSummaryKey{formID: fid, assigneeID: uuid.Nil}]
		firstSub := ev.firstSubmittedAt
		if firstSub == nil {
			firstSub = latestSubmitted
		}
		out = append(out, form.AssigneeReportRow{
			FormID:                 fid,
			FormTitle:              fTitle,
			AssigneeID:             nil,
			AssigneeName:           "未指派",
			AssigneeLabel:          "待认领",
			Progress:               prog,
			CompletionRatePct:      form.RoundPercent(prog.Rectified, prog.Total),
			TaskSharePct:           form.RoundPercent(prog.Total, overall.Total),
			OverallContributionPct: form.RoundPercent(prog.Rectified, overall.Total),
			CompletedSharePct:      form.RoundPercent(prog.Rectified, overall.Rectified),
			PeriodRectified:        ev.periodRectified,
			PeriodPartial:          ev.periodPartial,
			PeriodRejected:         ev.periodRejected,
			FirstAssignedAt:        firstAssigned,
			FirstSubmittedAt:       firstSub,
			LatestSubmittedAt:      latestSubmitted,
			DueStats:               due,
		})
	}
	if err := unRows.Err(); err != nil {
		return nil, shared.Internal("遍历未指派问题汇总失败", err)
	}

	return out, nil
}

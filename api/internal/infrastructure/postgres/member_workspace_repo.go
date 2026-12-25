package postgres

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
)

// FindFirstOpenProjectForm 返回系统内（或指定管理员优先可见的）第一个开放状态工作容器；不存在时返回 nil, nil。
func (r *FormRepository) FindFirstOpenProjectForm(ctx context.Context, preferredAdminID *uuid.UUID) (*form.Form, error) {
	var query string
	var args []any
	if preferredAdminID != nil {
		query = `
			SELECT id, kind, collection_mode, title, description, status,
			       require_rectification_note, max_items_per_assignee, max_photos_per_field, due_days,
			       start_date, end_date, warn_days_before, urgent_days_before, allow_self_join, require_member_pin,
			       share_token, passcode_hash, parent_project_id, created_by, created_at, updated_at
			FROM forms
			WHERE kind = 'project' AND status = 'open'
			ORDER BY (created_by = $1 OR EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = forms.id AND pa.admin_id = $1)) DESC,
			         created_at ASC
			LIMIT 1
		`
		args = []any{*preferredAdminID}
	} else {
		query = `
			SELECT id, kind, collection_mode, title, description, status,
			       require_rectification_note, max_items_per_assignee, max_photos_per_field, due_days,
			       start_date, end_date, warn_days_before, urgent_days_before, allow_self_join, require_member_pin,
			       share_token, passcode_hash, parent_project_id, created_by, created_at, updated_at
			FROM forms
			WHERE kind = 'project' AND status = 'open'
			ORDER BY created_at ASC
			LIMIT 1
		`
	}
	var f form.Form
	var kind, collectionMode, status string
	err := r.pool.QueryRow(ctx, query, args...).Scan(
		&f.ID, &kind, &collectionMode, &f.Title, &f.Description, &status,
		&f.RequireRectificationNote, &f.MaxItemsPerAssignee, &f.MaxPhotosPerField, &f.DueDays,
		&f.StartDate, &f.EndDate, &f.WarnDaysBefore, &f.UrgentDaysBefore, &f.AllowSelfJoin, &f.RequireMemberPin,
		&f.ShareToken, &f.PasscodeHash, &f.ParentProjectID, &f.CreatedBy, &f.CreatedAt, &f.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, shared.Internal("查询默认任务空间失败", err)
	}
	f.Kind = form.FormKind(kind)
	f.CollectionMode = form.CollectionMode(collectionMode)
	f.Status = form.FormStatus(status)
	return &f, nil
}

// ListAllProjectTasks 返回全系统或指定人员集合名下的全部非草稿任务（kind = 'project'）。
// userIDs 为 nil 表示不按人员过滤（超管全量）；ownerAdminID 非空时一并包含该管理员名下未指派任务，确保「全员任务清单」与「待办与风险」口径完全一致。
func (r *FormRepository) ListAllProjectTasks(ctx context.Context, userIDs []uuid.UUID, ownerAdminID *uuid.UUID) ([]*form.Issue, error) {
	const orderClause = `ORDER BY (i.progress_pct >= 100 AND i.status != 'rejected') ASC, i.due_at ASC NULLS LAST, i.created_at DESC`
	if userIDs == nil {
		return r.queryIssues(
			ctx,
			`WHERE f.kind = 'project' AND f.status != 'draft'`,
			nil,
			orderClause,
		)
	}
	if len(userIDs) == 0 {
		if ownerAdminID == nil {
			return []*form.Issue{}, nil
		}
		return r.queryIssues(
			ctx,
			`WHERE f.kind = 'project' AND f.status != 'draft'
			   AND i.assignee_id IS NULL
			   AND (
			       f.created_by = $1
			       OR EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.id AND pa.admin_id = $1)
			   )`,
			[]any{*ownerAdminID},
			orderClause,
		)
	}
	if ownerAdminID == nil {
		return r.queryIssues(
			ctx,
			`WHERE f.kind = 'project' AND f.status != 'draft'
			   AND a.id IS NOT NULL
			   AND (
			       a.user_id = ANY($1)
			       OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) IN (
			           SELECT BTRIM(display_name) FROM admins WHERE id = ANY($1)
			       ))
			   )`,
			[]any{userIDs},
			orderClause,
		)
	}
	return r.queryIssues(
		ctx,
		`WHERE f.kind = 'project' AND f.status != 'draft'
		   AND (
		       (
		           a.id IS NOT NULL
		           AND (
		               a.user_id = ANY($1)
		               OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) IN (
		                   SELECT BTRIM(display_name) FROM admins WHERE id = ANY($1)
		               ))
		           )
		       )
		       OR (
		           i.assignee_id IS NULL
		           AND (
		               f.created_by = $2
		               OR EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.id AND pa.admin_id = $2)
		           )
		       )
		   )`,
		[]any{userIDs, *ownerAdminID},
		orderClause,
	)
}

// ListAllRectificationIssuesForUsers 返回全系统或指定人员集合名下的全部非草稿整改问题项（用于按人员聚合整改统计）。
func (r *FormRepository) ListAllRectificationIssuesForUsers(ctx context.Context, userIDs []uuid.UUID) ([]*form.Issue, error) {
	if userIDs == nil {
		return r.queryIssues(
			ctx,
			`WHERE f.kind = 'rectification' AND f.status != 'draft'`,
			nil,
			`ORDER BY i.updated_at DESC, i.created_at DESC`,
		)
	}
	if len(userIDs) == 0 {
		return []*form.Issue{}, nil
	}
	return r.queryIssues(
		ctx,
		`WHERE f.kind = 'rectification' AND f.status != 'draft'
		   AND a.id IS NOT NULL
		   AND (
		       a.user_id = ANY($1)
		       OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) IN (
		           SELECT BTRIM(display_name) FROM admins WHERE id = ANY($1)
		       ))
		   )`,
		[]any{userIDs},
		`ORDER BY i.updated_at DESC, i.created_at DESC`,
	)
}

// ListAllMemberRectifications 返回指定普通用户参与的全部非草稿整改表单及其个人名下整改问题（跨所有整改表单，按 user_id 或姓名关联）。
func (r *FormRepository) ListAllMemberRectifications(ctx context.Context, userID uuid.UUID) ([]*form.MemberRectificationForm, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT DISTINCT f.id, f.kind, f.collection_mode, f.title, f.description, f.status,
		       f.require_rectification_note, f.max_items_per_assignee, f.max_photos_per_field, f.due_days,
		       f.start_date, f.end_date, f.warn_days_before, f.urgent_days_before, f.allow_self_join, f.require_member_pin,
		       f.share_token, f.passcode_hash, f.parent_project_id, COALESCE(pp.title, ''),
		       f.created_by, f.created_at, f.updated_at
		FROM forms f
		LEFT JOIN forms pp ON pp.id = f.parent_project_id
		JOIN admins u ON u.id = $1
		JOIN assignees a ON a.form_id = f.id
		WHERE f.kind = 'rectification'
		  AND f.status != 'draft'
		  AND (
		      a.user_id = u.id
		      OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(u.display_name))
		  )
		ORDER BY f.updated_at DESC, f.created_at DESC
	`, userID)
	if err != nil {
		return nil, shared.Internal("查询人员全部整改表单失败", err)
	}
	defer rows.Close()

	var formsList []*form.Form
	for rows.Next() {
		var f form.Form
		var kind, collectionMode, status string
		if err := rows.Scan(
			&f.ID, &kind, &collectionMode, &f.Title, &f.Description, &status,
			&f.RequireRectificationNote, &f.MaxItemsPerAssignee, &f.MaxPhotosPerField, &f.DueDays,
			&f.StartDate, &f.EndDate, &f.WarnDaysBefore, &f.UrgentDaysBefore, &f.AllowSelfJoin, &f.RequireMemberPin,
			&f.ShareToken, &f.PasscodeHash, &f.ParentProjectID, &f.ParentProjectTitle,
			&f.CreatedBy, &f.CreatedAt, &f.UpdatedAt,
		); err != nil {
			return nil, shared.Internal("读取人员全部整改表单失败", err)
		}
		f.Kind = form.FormKind(kind)
		f.CollectionMode = form.CollectionMode(collectionMode)
		f.Status = form.FormStatus(status)
		formsList = append(formsList, &f)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	result := make([]*form.MemberRectificationForm, 0, len(formsList))
	for _, f := range formsList {
		a, err := r.FindAssigneeByUserID(ctx, f.ID, userID)
		if err != nil {
			var fallback form.Assignee
			fbErr := r.pool.QueryRow(ctx, `
				SELECT a.id, a.form_id, a.user_id, a.name, a.label, a.phone, a.pin_code, a.sort_order, a.created_at
				FROM assignees a
				JOIN admins u ON u.id = $2
				WHERE a.form_id = $1 AND a.user_id IS NULL AND BTRIM(a.name) = BTRIM(u.display_name)
				LIMIT 1
			`, f.ID, userID).Scan(&fallback.ID, &fallback.FormID, &fallback.UserID, &fallback.Name, &fallback.Label, &fallback.Phone, &fallback.PinCode, &fallback.SortOrder, &fallback.CreatedAt)
			if fbErr == nil {
				_, _ = r.pool.Exec(ctx, `UPDATE assignees SET user_id = $2 WHERE id = $1`, fallback.ID, userID)
				uidCopy := userID
				fallback.UserID = &uidCopy
				a = &fallback
			} else {
				a = nil
			}
		}
		var issues []*form.Issue
		if a != nil {
			issues, err = r.ListIssues(ctx, f.ID, form.IssueListFilter{AssigneeID: &a.ID})
			if err != nil {
				return nil, err
			}
		} else {
			issues = []*form.Issue{}
		}
		result = append(result, &form.MemberRectificationForm{
			Form:     f,
			Assignee: a,
			Issues:   issues,
		})
	}
	return result, nil
}

// ListTaskProgressLogsByUserID 返回指定普通用户名下全部任务的最近进度日志（含照片）。
func (r *FormRepository) ListTaskProgressLogsByUserID(ctx context.Context, userID uuid.UUID, limit int) ([]*form.TaskProgressLog, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	return r.queryTaskProgressLogs(ctx, `
		JOIN issues i ON i.id = l.issue_id
		JOIN assignees a ON a.id = i.assignee_id
		JOIN admins u ON u.id = $1
		WHERE (a.user_id = u.id OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(u.display_name)))
	`, []any{userID, limit}, `$2`)
}

// ListRecentTaskProgressLogs 返回全系统或指定人员集合的最近任务进度日志（含照片）。
func (r *FormRepository) ListRecentTaskProgressLogs(ctx context.Context, userIDs []uuid.UUID, limit int) ([]*form.TaskProgressLog, error) {
	if limit <= 0 || limit > 200 {
		limit = 30
	}
	if userIDs == nil {
		return r.queryTaskProgressLogs(ctx, `WHERE TRUE`, []any{limit}, `$1`)
	}
	if len(userIDs) == 0 {
		return []*form.TaskProgressLog{}, nil
	}
	return r.queryTaskProgressLogs(ctx, `
		JOIN issues i ON i.id = l.issue_id
		JOIN assignees a ON a.id = i.assignee_id
		WHERE (
			a.user_id = ANY($1)
			OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) IN (
				SELECT BTRIM(display_name) FROM admins WHERE id = ANY($1)
			))
		)
	`, []any{userIDs, limit}, `$2`)
}

func (r *FormRepository) queryTaskProgressLogs(ctx context.Context, joinAndWhere string, args []any, limitPlaceholder string) ([]*form.TaskProgressLog, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT l.id, l.form_id, l.issue_id, l.assignee_id, l.submitted_by_user_id, l.actor_name,
		       l.prev_progress_pct, l.progress_pct, l.note, l.created_at
		FROM task_progress_logs l
		`+joinAndWhere+`
		ORDER BY l.created_at DESC
		LIMIT `+limitPlaceholder, args...)
	if err != nil {
		return nil, shared.Internal("查询任务进度日志失败", err)
	}
	defer rows.Close()

	var logs []*form.TaskProgressLog
	var logIDs []uuid.UUID
	byID := make(map[uuid.UUID]*form.TaskProgressLog)
	for rows.Next() {
		var l form.TaskProgressLog
		if err := rows.Scan(
			&l.ID, &l.FormID, &l.IssueID, &l.AssigneeID, &l.SubmittedByUserID, &l.ActorName,
			&l.PrevProgressPct, &l.ProgressPct, &l.Note, &l.CreatedAt,
		); err != nil {
			return nil, shared.Internal("读取任务进度日志失败", err)
		}
		logs = append(logs, &l)
		logIDs = append(logIDs, l.ID)
		byID[l.ID] = &l
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(logIDs) > 0 {
		pRows, err := r.pool.Query(ctx, `
			SELECT p.log_id, p.media_id, p.sort_order, m.width, m.height
			FROM task_progress_photos p
			JOIN media_files m ON m.id = p.media_id
			WHERE p.log_id = ANY($1)
			ORDER BY p.sort_order ASC
		`, logIDs)
		if err != nil {
			return nil, shared.Internal("查询进度日志图片失败", err)
		}
		defer pRows.Close()
		for pRows.Next() {
			var lid uuid.UUID
			var ref form.PhotoRef
			if err := pRows.Scan(&lid, &ref.MediaID, &ref.SortOrder, &ref.Width, &ref.Height); err != nil {
				return nil, shared.Internal("读取进度日志图片失败", err)
			}
			if l := byID[lid]; l != nil {
				l.Photos = append(l.Photos, ref)
			}
		}
		if err := pRows.Err(); err != nil {
			return nil, err
		}
	}
	return logs, nil
}

// GetMemberDailyTrend 按日聚合单个人员在 [from, to] 内的任务进度填报次数、任务达标数与整改提交/完成数。
func (r *FormRepository) GetMemberDailyTrend(ctx context.Context, userID uuid.UUID, from, to time.Time, tzName string) ([]form.MemberDailyTrendPoint, error) {
	loc, err := time.LoadLocation(tzName)
	if err != nil {
		loc = time.FixedZone("CST", 8*3600)
		tzName = "Asia/Shanghai"
	}
	fromLocal := from.In(loc)
	toLocal := to.In(loc)
	startDay := time.Date(fromLocal.Year(), fromLocal.Month(), fromLocal.Day(), 0, 0, 0, 0, loc)
	endDay := time.Date(toLocal.Year(), toLocal.Month(), toLocal.Day(), 0, 0, 0, 0, loc)
	if endDay.Before(startDay) {
		startDay, endDay = endDay, startDay
	}
	rangeEndExclusive := endDay.AddDate(0, 0, 1)

	pointsMap := make(map[string]*form.MemberDailyTrendPoint)
	var dates []string
	for d := startDay; !d.After(endDay); d = d.AddDate(0, 0, 1) {
		key := d.Format("2006-01-02")
		dates = append(dates, key)
		pointsMap[key] = &form.MemberDailyTrendPoint{Date: key}
	}

	// 1. 任务进度填报与达标事件
	logRows, err := r.pool.Query(ctx, `
		SELECT TO_CHAR(l.created_at AT TIME ZONE $4, 'YYYY-MM-DD') AS day_key,
		       COUNT(*) AS updates,
		       COUNT(*) FILTER (WHERE l.progress_pct >= 100 AND l.prev_progress_pct < 100) AS completed_cnt
		FROM task_progress_logs l
		JOIN issues i ON i.id = l.issue_id
		JOIN assignees a ON a.id = i.assignee_id
		JOIN admins u ON u.id = $1
		WHERE (a.user_id = u.id OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(u.display_name)))
		  AND l.created_at >= $2 AND l.created_at < $3
		GROUP BY day_key
	`, userID, startDay.UTC(), rangeEndExclusive.UTC(), tzName)
	if err != nil {
		return nil, shared.Internal("统计人员每日任务推进失败", err)
	}
	for logRows.Next() {
		var dayKey string
		var updates, completed int
		if err := logRows.Scan(&dayKey, &updates, &completed); err != nil {
			logRows.Close()
			return nil, shared.Internal("读取人员每日任务推进失败", err)
		}
		if pt := pointsMap[dayKey]; pt != nil {
			pt.ProgressUpdates += updates
			pt.TasksCompleted += completed
		}
	}
	logRows.Close()

	// 2. 整改表单提交与完全整改事件
	evRows, err := r.pool.Query(ctx, `
		SELECT TO_CHAR(e.occurred_at AT TIME ZONE $4, 'YYYY-MM-DD') AS day_key,
		       COUNT(*) FILTER (WHERE e.event_type IN ('partial', 'rectified')) AS rect_sub,
		       COUNT(*) FILTER (WHERE e.event_type = 'rectified') AS rect_done
		FROM issue_events e
		JOIN forms f ON f.id = e.form_id
		JOIN issues i ON i.id = e.issue_id
		JOIN assignees a ON a.id = i.assignee_id
		JOIN admins u ON u.id = $1
		WHERE f.kind = 'rectification'
		  AND (a.user_id = u.id OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(u.display_name)))
		  AND e.occurred_at >= $2 AND e.occurred_at < $3
		GROUP BY day_key
	`, userID, startDay.UTC(), rangeEndExclusive.UTC(), tzName)
	if err != nil {
		return nil, shared.Internal("统计人员每日整改推进失败", err)
	}
	for evRows.Next() {
		var dayKey string
		var sub, done int
		if err := evRows.Scan(&dayKey, &sub, &done); err != nil {
			evRows.Close()
			return nil, shared.Internal("读取人员每日整改推进失败", err)
		}
		if pt := pointsMap[dayKey]; pt != nil {
			pt.RectSubmitted += sub
			pt.RectRectified += done
		}
	}
	evRows.Close()

	out := make([]form.MemberDailyTrendPoint, 0, len(dates))
	for _, d := range dates {
		out = append(out, *pointsMap[d])
	}
	return out, nil
}

// FindPrimaryMemberShareLink 返回指定成员在开放工作任务空间中的主分享 token 与 assignee_id（供扫码免登查看个人任务）。
func (r *FormRepository) FindPrimaryMemberShareLink(ctx context.Context, userID uuid.UUID) (string, uuid.UUID, bool, error) {
	var token string
	var assigneeID uuid.UUID
	err := r.pool.QueryRow(ctx, `
		SELECT f.share_token, a.id
		FROM assignees a
		JOIN forms f ON f.id = a.form_id
		JOIN admins u ON u.id = $1
		WHERE f.kind = 'project'
		  AND f.status = 'open'
		  AND (a.user_id = u.id OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(u.display_name)))
		ORDER BY f.updated_at DESC, f.created_at ASC
		LIMIT 1
	`, userID).Scan(&token, &assigneeID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", uuid.Nil, false, nil
	}
	if err != nil {
		return "", uuid.Nil, false, shared.Internal("查询成员分享链接失败", err)
	}
	return token, assigneeID, true, nil
}

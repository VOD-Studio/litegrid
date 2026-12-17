package postgres

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
)

// DuplicateProject 复制项目及其成员、子任务，重置进度为 0%，并支持按 shiftDays 顺延所有任务起止时间。
func (r *FormRepository) DuplicateProject(ctx context.Context, sourceFormID uuid.UUID, newForm *form.Form, copyAssignees, copyIssues bool, shiftDays int) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启复制项目事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `
		INSERT INTO forms (
			id, kind, collection_mode, title, description, status,
			require_rectification_note, max_items_per_assignee, max_photos_per_field, due_days,
			start_date, end_date, warn_days_before, urgent_days_before, allow_self_join, require_member_pin,
			share_token, passcode_hash, created_by, created_at, updated_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
	`, newForm.ID, string(newForm.Kind), string(newForm.CollectionMode), newForm.Title, newForm.Description, string(newForm.Status),
		newForm.RequireRectificationNote, newForm.MaxItemsPerAssignee, newForm.EffectiveMaxPhotos(), newForm.DueDays,
		newForm.StartDate, newForm.EndDate, newForm.WarnDaysBefore, newForm.UrgentDaysBefore, newForm.AllowSelfJoin, newForm.RequireMemberPin,
		newForm.ShareToken, newForm.PasscodeHash, newForm.CreatedBy, newForm.CreatedAt, newForm.UpdatedAt); err != nil {
		return shared.Internal("创建项目副本失败", err)
	}

	assigneeMap := make(map[uuid.UUID]uuid.UUID)
	if copyAssignees {
		type srcAssignee struct {
			id        uuid.UUID
			userID    *uuid.UUID
			name      string
			label     string
			phone     string
			pinCode   string
			sortOrder int
		}
		rows, err := tx.Query(ctx, `
			SELECT id, user_id, name, label, phone, pin_code, sort_order FROM assignees
			WHERE form_id = $1 ORDER BY sort_order ASC, created_at ASC
		`, sourceFormID)
		if err != nil {
			return shared.Internal("读取原项目成员失败", err)
		}
		var list []srcAssignee
		for rows.Next() {
			var it srcAssignee
			if err := rows.Scan(&it.id, &it.userID, &it.name, &it.label, &it.phone, &it.pinCode, &it.sortOrder); err != nil {
				rows.Close()
				return shared.Internal("扫描原项目成员失败", err)
			}
			list = append(list, it)
		}
		rows.Close()
		for _, it := range list {
			newID := uuid.New()
			assigneeMap[it.id] = newID
			if _, err := tx.Exec(ctx, `
				INSERT INTO assignees (id, form_id, user_id, name, label, phone, pin_code, sort_order, created_at)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			`, newID, newForm.ID, it.userID, it.name, it.label, it.phone, it.pinCode, it.sortOrder, newForm.CreatedAt); err != nil {
				return shared.Internal("复制项目成员失败", err)
			}
		}
	}

	if copyIssues {
		type srcIssue struct {
			assigneeID       *uuid.UUID
			title            string
			description      string
			sortOrder        int
			startAt          *time.Time
			dueAt            *time.Time
			warnDaysBefore   *int
			urgentDaysBefore *int
		}
		rows, err := tx.Query(ctx, `
			SELECT assignee_id, title, description, sort_order, start_at, due_at, warn_days_before, urgent_days_before
			FROM issues WHERE form_id = $1 ORDER BY sort_order ASC, created_at ASC
		`, sourceFormID)
		if err != nil {
			return shared.Internal("读取原项目任务失败", err)
		}
		var list []srcIssue
		for rows.Next() {
			var it srcIssue
			if err := rows.Scan(&it.assigneeID, &it.title, &it.description, &it.sortOrder, &it.startAt, &it.dueAt, &it.warnDaysBefore, &it.urgentDaysBefore); err != nil {
				rows.Close()
				return shared.Internal("扫描原项目任务失败", err)
			}
			list = append(list, it)
		}
		rows.Close()

		shift := time.Duration(shiftDays) * 24 * time.Hour
		for _, it := range list {
			if strings.TrimSpace(it.title) == "" && strings.TrimSpace(it.description) == "" {
				continue
			}
			var mappedAssignee *uuid.UUID
			if it.assigneeID != nil {
				if nextID, ok := assigneeMap[*it.assigneeID]; ok {
					idCopy := nextID
					mappedAssignee = &idCopy
				}
			}
			var nextStart, nextDue *time.Time
			if it.startAt != nil {
				v := it.startAt.Add(shift)
				nextStart = &v
			}
			if it.dueAt != nil {
				v := it.dueAt.Add(shift)
				nextDue = &v
			}
			newIssueID := uuid.New()
			if _, err := tx.Exec(ctx, `
				INSERT INTO issues (
					id, form_id, assignee_id, title, description, status, sort_order,
					created_by_role, start_at, due_at, warn_days_before, urgent_days_before, progress_pct,
					created_at, updated_at
				)
				VALUES ($1, $2, $3, $4, $5, 'pending', $6, 'admin', $7, $8, $9, $10, 0, $11, $12)
			`, newIssueID, newForm.ID, mappedAssignee, it.title, it.description, it.sortOrder,
				nextStart, nextDue, it.warnDaysBefore, it.urgentDaysBefore, newForm.CreatedAt, newForm.UpdatedAt); err != nil {
				return shared.Internal("复制项目任务失败", err)
			}
			if err := insertIssueEvent(ctx, tx, newForm.ID, newIssueID, mappedAssignee, "created", "", newForm.CreatedAt); err != nil {
				return err
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交复制项目事务失败", err)
	}
	return nil
}

// ListFormSummariesByUserID 返回当前登录普通用户参与的（或开放的）全部项目摘要及个人进度。
func (r *FormRepository) ListFormSummariesByUserID(ctx context.Context, userID uuid.UUID) ([]*form.FormSummary, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT f.id, f.kind, f.collection_mode, f.title, f.description, f.status,
		       f.require_rectification_note, f.max_items_per_assignee, f.max_photos_per_field, f.due_days,
		       f.start_date, f.end_date, f.warn_days_before, f.urgent_days_before, f.allow_self_join, f.require_member_pin,
		       f.share_token, f.passcode_hash, f.created_by, f.created_at, f.updated_at,
		       COALESCE(m.pending_cnt, 0), COALESCE(m.partial_cnt, 0), COALESCE(m.rectified_cnt, 0), COALESCE(m.rejected_cnt, 0),
		       COALESCE(m.avg_progress, 0)
		FROM forms f
		LEFT JOIN (
			SELECT a.form_id,
			       COUNT(i.id) FILTER (WHERE i.status = 'pending') AS pending_cnt,
			       COUNT(i.id) FILTER (WHERE i.status = 'partial') AS partial_cnt,
			       COUNT(i.id) FILTER (WHERE i.status = 'rectified') AS rectified_cnt,
			       COUNT(i.id) FILTER (WHERE i.status = 'rejected') AS rejected_cnt,
			       ROUND(COALESCE(AVG(i.progress_pct), 0))::int AS avg_progress
			FROM assignees a
			JOIN issues i ON i.assignee_id = a.id AND i.form_id = a.form_id
			WHERE a.user_id = $1
			GROUP BY a.form_id
		) m ON m.form_id = f.id
		WHERE f.kind = 'project'
		  AND f.status != 'draft'
		  AND (EXISTS (SELECT 1 FROM assignees a WHERE a.form_id = f.id AND a.user_id = $1) OR f.allow_self_join = TRUE)
		ORDER BY f.updated_at DESC, f.created_at DESC
	`, userID)
	if err != nil {
		return nil, shared.Internal("查询用户项目列表失败", err)
	}
	defer rows.Close()

	var result []*form.FormSummary
	for rows.Next() {
		var f form.Form
		var kind, collectionMode, status string
		var pending, partial, rectified, rejected, avgProgress int
		if err := rows.Scan(
			&f.ID, &kind, &collectionMode, &f.Title, &f.Description, &status,
			&f.RequireRectificationNote, &f.MaxItemsPerAssignee, &f.MaxPhotosPerField, &f.DueDays,
			&f.StartDate, &f.EndDate, &f.WarnDaysBefore, &f.UrgentDaysBefore, &f.AllowSelfJoin, &f.RequireMemberPin,
			&f.ShareToken, &f.PasscodeHash, &f.CreatedBy, &f.CreatedAt, &f.UpdatedAt,
			&pending, &partial, &rectified, &rejected, &avgProgress,
		); err != nil {
			return nil, shared.Internal("读取用户项目列表失败", err)
		}
		f.Kind = form.FormKind(kind)
		f.CollectionMode = form.CollectionMode(collectionMode)
		f.Status = form.FormStatus(status)
		result = append(result, &form.FormSummary{
			Form:            &f,
			Progress:        form.ComputeProgress(pending, partial, rectified, rejected),
			AverageProgress: avgProgress,
		})
	}
	return result, rows.Err()
}

// ListIssuesByUserID 查询登录普通用户跨全部项目或指定项目下负责的全部任务。
func (r *FormRepository) ListIssuesByUserID(ctx context.Context, userID uuid.UUID, formID *uuid.UUID) ([]*form.Issue, error) {
	if formID != nil {
		return r.queryIssues(ctx, `WHERE a.user_id = $1 AND i.form_id = $2`, []any{userID, *formID}, `ORDER BY i.due_at ASC NULLS LAST, i.created_at DESC`)
	}
	return r.queryIssues(ctx, `WHERE a.user_id = $1 AND f.kind = 'project' AND f.status != 'draft'`, []any{userID}, `ORDER BY (i.progress_pct >= 100 AND i.status != 'rejected') ASC, i.due_at ASC NULLS LAST, i.created_at DESC`)
}

// ListProjectRiskIssues 返回全系统开放项目中的超期/预警任务与待复核任务。
func (r *FormRepository) ListProjectRiskIssues(ctx context.Context) ([]*form.Issue, error) {
	return r.queryIssues(ctx, `
		WHERE f.kind = 'project'
		  AND f.status = 'open'
		  AND (
		      ((i.progress_pct < 100 OR i.status = 'rejected')
		       AND i.due_at IS NOT NULL
		       AND ((i.due_at AT TIME ZONE 'Asia/Shanghai')::date - (NOW() AT TIME ZONE 'Asia/Shanghai')::date) <= COALESCE(i.warn_days_before, f.warn_days_before))
		      OR (i.status IN ('partial', 'rectified') AND rec.submitted_at IS NOT NULL AND rec.reviewed_at IS NULL)
		  )
	`, nil, `ORDER BY i.due_at ASC NULLS LAST, i.updated_at DESC`)
}

// FindOrCreateProjectMemberForUser 根据登录用户 ID 查找或自动绑定/创建项目成员记录。
func (r *FormRepository) FindOrCreateProjectMemberForUser(ctx context.Context, formID, userID uuid.UUID, name, label, phone, pinCode string) (*form.Assignee, error) {
	var a form.Assignee
	err := r.pool.QueryRow(ctx, `
		SELECT id, form_id, user_id, name, label, phone, pin_code, sort_order, created_at
		FROM assignees WHERE form_id = $1 AND user_id = $2
		LIMIT 1
	`, formID, userID).Scan(&a.ID, &a.FormID, &a.UserID, &a.Name, &a.Label, &a.Phone, &a.PinCode, &a.SortOrder, &a.CreatedAt)
	if err == nil {
		return &a, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.Internal("查询项目成员绑定失败", err)
	}

	// 若同项目下存在同姓名尚未绑定的成员，则自动绑定 user_id
	err = r.pool.QueryRow(ctx, `
		UPDATE assignees
		SET user_id = $3
		WHERE id = (
			SELECT id FROM assignees
			WHERE form_id = $1 AND name = $2 AND user_id IS NULL
			ORDER BY sort_order ASC LIMIT 1
		)
		RETURNING id, form_id, user_id, name, label, phone, pin_code, sort_order, created_at
	`, formID, name, userID).Scan(&a.ID, &a.FormID, &a.UserID, &a.Name, &a.Label, &a.Phone, &a.PinCode, &a.SortOrder, &a.CreatedAt)
	if err == nil {
		return &a, nil
	}

	// 否则创建新成员记录
	uidCopy := userID
	next := &form.Assignee{
		ID:        uuid.New(),
		FormID:    formID,
		UserID:    &uidCopy,
		Name:      name,
		Label:     label,
		Phone:     phone,
		PinCode:   pinCode,
		CreatedAt: time.Now().UTC(),
	}
	created, _, err := r.CreateAssigneesBatch(ctx, formID, []form.Assignee{*next})
	if err != nil {
		return nil, err
	}
	if len(created) > 0 {
		return created[0], nil
	}
	return r.GetAssigneeByID(ctx, formID, next.ID)
}

// BatchUpdateIssueSchedule 在单个事务中批量更新多条任务的计划起止时间。
func (r *FormRepository) BatchUpdateIssueSchedule(ctx context.Context, formID uuid.UUID, issueIDs []uuid.UUID, startAt, dueAt *time.Time, updatedAt time.Time) (int, error) {
	if len(issueIDs) == 0 {
		return 0, nil
	}
	tag, err := r.pool.Exec(ctx, `
		UPDATE issues
		SET start_at = $3, due_at = $4, updated_at = $5
		WHERE form_id = $1 AND id = ANY($2)
	`, formID, issueIDs, startAt, dueAt, updatedAt)
	if err != nil {
		return 0, shared.Internal("批量更新任务起止时间失败", err)
	}
	_, _ = r.pool.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, formID, updatedAt)
	return int(tag.RowsAffected()), nil
}

// DeleteIssuesBatch 批量删除多条任务。
func (r *FormRepository) DeleteIssuesBatch(ctx context.Context, formID uuid.UUID, issueIDs []uuid.UUID) (int, error) {
	if len(issueIDs) == 0 {
		return 0, nil
	}
	tag, err := r.pool.Exec(ctx, `DELETE FROM issues WHERE form_id = $1 AND id = ANY($2)`, formID, issueIDs)
	if err != nil {
		return 0, shared.Internal("批量删除任务失败", err)
	}
	return int(tag.RowsAffected()), nil
}

// RecordTaskProgress 事务内追加进度填报日志（含多张照片），同步更新任务 progress_pct/status 与 rectifications。
func (r *FormRepository) RecordTaskProgress(ctx context.Context, logEntry *form.TaskProgressLog, photoIDs []uuid.UUID, newStatus form.IssueStatus) (*form.Issue, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启填报进度事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var prevPct int
	var assigneeID *uuid.UUID
	err = tx.QueryRow(ctx, `
		SELECT progress_pct, assignee_id FROM issues WHERE form_id = $1 AND id = $2 FOR UPDATE
	`, logEntry.FormID, logEntry.IssueID).Scan(&prevPct, &assigneeID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("任务")
	}
	if err != nil {
		return nil, shared.Internal("查询任务状态失败", err)
	}

	logEntry.PrevProgressPct = prevPct
	if logEntry.AssigneeID == nil {
		logEntry.AssigneeID = assigneeID
	}

	if _, err := tx.Exec(ctx, `
		UPDATE issues SET progress_pct = $3, status = $4, updated_at = $5
		WHERE form_id = $1 AND id = $2
	`, logEntry.FormID, logEntry.IssueID, logEntry.ProgressPct, string(newStatus), logEntry.CreatedAt); err != nil {
		return nil, shared.Internal("更新任务进度失败", err)
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO task_progress_logs (
			id, form_id, issue_id, assignee_id, submitted_by_user_id, actor_name,
			prev_progress_pct, progress_pct, note, created_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
	`, logEntry.ID, logEntry.FormID, logEntry.IssueID, logEntry.AssigneeID, logEntry.SubmittedByUserID, logEntry.ActorName,
		logEntry.PrevProgressPct, logEntry.ProgressPct, logEntry.Note, logEntry.CreatedAt); err != nil {
		return nil, shared.Internal("写入进度日志失败", err)
	}

	for idx, mediaID := range photoIDs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO task_progress_photos (log_id, media_id, sort_order) VALUES ($1, $2, $3)
		`, logEntry.ID, mediaID, idx); err != nil {
			return nil, shared.Internal("关联进度照片失败", err)
		}
	}

	// 同步写入 rectifications 与 rectification_photos，无缝复用现有待复核队列与 ZIP+Excel 导出器
	if _, err := tx.Exec(ctx, `
		INSERT INTO rectifications (issue_id, note, rejected_reason, rejected_at, submitted_at, reviewed_at, updated_at)
		VALUES ($1, $2, '', NULL, $3, NULL, $3)
		ON CONFLICT (issue_id) DO UPDATE SET
			note = EXCLUDED.note,
			rejected_reason = '',
			rejected_at = NULL,
			submitted_at = EXCLUDED.submitted_at,
			reviewed_at = NULL,
			updated_at = EXCLUDED.updated_at
	`, logEntry.IssueID, logEntry.Note, logEntry.CreatedAt); err != nil {
		return nil, shared.Internal("同步最新进度摘要失败", err)
	}

	if len(photoIDs) > 0 {
		if _, err := tx.Exec(ctx, `DELETE FROM rectification_photos WHERE issue_id = $1`, logEntry.IssueID); err != nil {
			return nil, shared.Internal("更新最新进度照片失败", err)
		}
		for idx, mediaID := range photoIDs {
			if _, err := tx.Exec(ctx, `
				INSERT INTO rectification_photos (issue_id, media_id, sort_order) VALUES ($1, $2, $3)
			`, logEntry.IssueID, mediaID, idx); err != nil {
				return nil, shared.Internal("关联最新进度照片失败", err)
			}
		}
	}

	eventKind := "partial"
	if newStatus == form.IssueStatusRectified {
		eventKind = "rectified"
	}
	if err := insertIssueEvent(ctx, tx, logEntry.FormID, logEntry.IssueID, logEntry.AssigneeID, eventKind, logEntry.Note, logEntry.CreatedAt); err != nil {
		return nil, err
	}
	_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, logEntry.FormID, logEntry.CreatedAt)

	if err := tx.Commit(ctx); err != nil {
		return nil, shared.Internal("提交进度填报失败", err)
	}
	return r.GetIssueByID(ctx, logEntry.FormID, logEntry.IssueID)
}

// ListTaskProgressLogs 返回单个任务的全部历史进度填报时间线及照片（倒序）。
func (r *FormRepository) ListTaskProgressLogs(ctx context.Context, formID, issueID uuid.UUID) ([]*form.TaskProgressLog, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, form_id, issue_id, assignee_id, submitted_by_user_id, actor_name,
		       prev_progress_pct, progress_pct, note, created_at
		FROM task_progress_logs
		WHERE form_id = $1 AND issue_id = $2
		ORDER BY created_at DESC
	`, formID, issueID)
	if err != nil {
		return nil, shared.Internal("查询任务进度日志失败", err)
	}
	defer rows.Close()

	var result []*form.TaskProgressLog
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
		l.Photos = []form.PhotoRef{}
		result = append(result, &l)
		logIDs = append(logIDs, l.ID)
		byID[l.ID] = &l
	}
	if err := rows.Err(); err != nil {
		return nil, shared.Internal("遍历进度日志失败", err)
	}
	if len(logIDs) == 0 {
		return result, nil
	}

	pRows, err := r.pool.Query(ctx, `
		SELECT tp.log_id, tp.media_id, tp.sort_order, m.width, m.height
		FROM task_progress_photos tp
		JOIN media_files m ON m.id = tp.media_id
		WHERE tp.log_id = ANY($1)
		ORDER BY tp.sort_order ASC
	`, logIDs)
	if err != nil {
		return nil, shared.Internal("加载进度照片失败", err)
	}
	defer pRows.Close()

	for pRows.Next() {
		var logID uuid.UUID
		var ref form.PhotoRef
		if err := pRows.Scan(&logID, &ref.MediaID, &ref.SortOrder, &ref.Width, &ref.Height); err != nil {
			return nil, shared.Internal("读取进度照片失败", err)
		}
		if l, ok := byID[logID]; ok {
			l.Photos = append(l.Photos, ref)
		}
	}
	return result, pRows.Err()
}

// RejectTaskProgress 管理员驳回任务进度，支持可选回退进度百分比。
func (r *FormRepository) RejectTaskProgress(ctx context.Context, formID, issueID uuid.UUID, reason string, rollbackPct *int, rejectedAt time.Time) (*form.Issue, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启驳回任务事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var currentPct int
	var assigneeID *uuid.UUID
	err = tx.QueryRow(ctx, `
		SELECT progress_pct, assignee_id FROM issues WHERE form_id = $1 AND id = $2 FOR UPDATE
	`, formID, issueID).Scan(&currentPct, &assigneeID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("任务")
	}
	if err != nil {
		return nil, shared.Internal("查询任务状态失败", err)
	}

	nextPct := currentPct
	if rollbackPct != nil {
		nextPct = *rollbackPct
	} else if currentPct >= 100 {
		nextPct = 85
	}

	if _, err := tx.Exec(ctx, `
		UPDATE issues SET status = 'rejected', progress_pct = $3, updated_at = $4
		WHERE form_id = $1 AND id = $2
	`, formID, issueID, nextPct, rejectedAt); err != nil {
		return nil, shared.Internal("更新驳回状态失败", err)
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO rectifications (issue_id, note, rejected_reason, rejected_at, reviewed_at, updated_at)
		VALUES ($1, '', $2, $3, NULL, $3)
		ON CONFLICT (issue_id) DO UPDATE SET
			rejected_reason = EXCLUDED.rejected_reason,
			rejected_at = EXCLUDED.rejected_at,
			reviewed_at = NULL,
			updated_at = EXCLUDED.updated_at
	`, issueID, reason, rejectedAt); err != nil {
		return nil, shared.Internal("写入驳回原因失败", err)
	}

	if err := insertIssueEvent(ctx, tx, formID, issueID, assigneeID, "rejected", reason, rejectedAt); err != nil {
		return nil, err
	}
	_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, formID, rejectedAt)

	if err := tx.Commit(ctx); err != nil {
		return nil, shared.Internal("提交驳回失败", err)
	}
	return r.GetIssueByID(ctx, formID, issueID)
}

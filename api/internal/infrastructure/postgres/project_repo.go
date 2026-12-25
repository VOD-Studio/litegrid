package postgres

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
)

// DuplicateProject 复制工作及其成员、子任务，重置进度为 0%，并支持按 shiftDays 顺延所有任务起止时间。
func (r *FormRepository) DuplicateProject(ctx context.Context, sourceFormID uuid.UUID, newForm *form.Form, copyAssignees, copyIssues bool, shiftDays int) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启复制工作事务失败", err)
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
		return shared.Internal("创建工作副本失败", err)
	}
	if newForm.Kind == form.FormKindProject {
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_admins (project_id, admin_id, created_at)
			VALUES ($1, $2, $3)
			ON CONFLICT (project_id, admin_id) DO NOTHING
		`, newForm.ID, newForm.CreatedBy, newForm.CreatedAt); err != nil {
			return shared.Internal("授权工作副本创建者失败", err)
		}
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
			return shared.Internal("读取原工作成员失败", err)
		}
		var list []srcAssignee
		for rows.Next() {
			var it srcAssignee
			if err := rows.Scan(&it.id, &it.userID, &it.name, &it.label, &it.phone, &it.pinCode, &it.sortOrder); err != nil {
				rows.Close()
				return shared.Internal("扫描原工作成员失败", err)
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
				return shared.Internal("复制工作成员失败", err)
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
			return shared.Internal("读取原工作任务失败", err)
		}
		var list []srcIssue
		for rows.Next() {
			var it srcIssue
			if err := rows.Scan(&it.assigneeID, &it.title, &it.description, &it.sortOrder, &it.startAt, &it.dueAt, &it.warnDaysBefore, &it.urgentDaysBefore); err != nil {
				rows.Close()
				return shared.Internal("扫描原工作任务失败", err)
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
				return shared.Internal("复制工作任务失败", err)
			}
			if err := insertIssueEvent(ctx, tx, newForm.ID, newIssueID, mappedAssignee, "created", "", newForm.CreatedAt); err != nil {
				return err
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交复制工作事务失败", err)
	}
	return nil
}

// ListFormSummariesByUserID 返回当前登录普通用户实际参与的全部工作摘要及个人进度（按 user_id 或姓名关联）。
func (r *FormRepository) ListFormSummariesByUserID(ctx context.Context, userID uuid.UUID) ([]*form.FormSummary, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT f.id, f.kind, f.collection_mode, f.title, f.description, f.status,
		       f.require_rectification_note, f.max_items_per_assignee, f.max_photos_per_field, f.due_days,
		       f.start_date, f.end_date, f.warn_days_before, f.urgent_days_before, f.allow_self_join, f.require_member_pin,
		       f.share_token, f.passcode_hash, f.created_by, f.created_at, f.updated_at,
		       COALESCE(m.pending_cnt, 0), COALESCE(m.partial_cnt, 0), COALESCE(m.rectified_cnt, 0), COALESCE(m.rejected_cnt, 0),
		       COALESCE(m.avg_progress, 0)
		FROM forms f
		JOIN admins u ON u.id = $1
		LEFT JOIN (
			SELECT a.form_id,
			       COUNT(i.id) FILTER (WHERE i.status = 'pending') AS pending_cnt,
			       COUNT(i.id) FILTER (WHERE i.status = 'partial') AS partial_cnt,
			       COUNT(i.id) FILTER (WHERE i.status = 'rectified') AS rectified_cnt,
			       COUNT(i.id) FILTER (WHERE i.status = 'rejected') AS rejected_cnt,
			       ROUND(COALESCE(AVG(i.progress_pct), 0))::int AS avg_progress
			FROM assignees a
			JOIN admins au ON au.id = $1
			JOIN issues i ON i.assignee_id = a.id AND i.form_id = a.form_id
			WHERE a.user_id = au.id
			   OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(au.display_name))
			GROUP BY a.form_id
		) m ON m.form_id = f.id
		WHERE f.kind = 'project'
		  AND f.status != 'draft'
		  AND EXISTS (
		      SELECT 1 FROM assignees a
		      WHERE a.form_id = f.id
		        AND (
		            a.user_id = u.id
		            OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(u.display_name))
		        )
		  )
		ORDER BY f.updated_at DESC, f.created_at DESC
	`, userID)
	if err != nil {
		return nil, shared.Internal("查询用户工作列表失败", err)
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
			return nil, shared.Internal("读取用户工作列表失败", err)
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

// ListIssuesByUserID 查询登录普通用户跨全部工作或指定工作下负责的全部任务（按 user_id 或姓名关联）。
func (r *FormRepository) ListIssuesByUserID(ctx context.Context, userID uuid.UUID, formID *uuid.UUID) ([]*form.Issue, error) {
	const memberCond = `a.id IS NOT NULL AND (a.user_id = $1 OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = (SELECT BTRIM(display_name) FROM admins WHERE id = $1)))`
	if formID != nil {
		return r.queryIssues(ctx, `WHERE `+memberCond+` AND i.form_id = $2`, []any{userID, *formID}, `ORDER BY i.due_at ASC NULLS LAST, i.created_at DESC`)
	}
	return r.queryIssues(ctx, `WHERE `+memberCond+` AND f.kind = 'project' AND f.status != 'draft'`, []any{userID}, `ORDER BY (i.progress_pct >= 100 AND i.status != 'rejected') ASC, i.due_at ASC NULLS LAST, i.created_at DESC`)
}

// ListProjectRiskIssues 返回全系统开放工作中的超期/预警与已驳回任务（与工作总览及人员风险统计口径完全一致）。
func (r *FormRepository) ListProjectRiskIssues(ctx context.Context) ([]*form.Issue, error) {
	return r.queryIssues(ctx, `
		WHERE f.kind = 'project'
		  AND f.status = 'open'
		  AND (
		      i.status = 'rejected'
		      OR (
		          i.progress_pct < 100
		          AND i.status <> 'rectified'
		          AND i.due_at IS NOT NULL
		          AND ((i.due_at AT TIME ZONE 'Asia/Shanghai')::date - (NOW() AT TIME ZONE 'Asia/Shanghai')::date) <= COALESCE(i.warn_days_before, f.warn_days_before)
		      )
		  )
	`, nil, `ORDER BY (i.status = 'rejected') DESC, i.due_at ASC NULLS LAST, i.updated_at DESC`)
}

// FindOrCreateProjectMemberForUser 根据登录用户 ID 查找或自动绑定/创建工作成员记录。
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
		return nil, shared.Internal("查询工作成员绑定失败", err)
	}

	// 若同工作下存在同姓名尚未绑定的成员，则自动绑定 user_id
	err = r.pool.QueryRow(ctx, `
		UPDATE assignees
		SET user_id = $3
		WHERE id = (
			SELECT id FROM assignees
			WHERE form_id = $1 AND BTRIM(name) = BTRIM($2) AND user_id IS NULL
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

// CanAdminAccessForm 检查普通管理员是否有权访问指定工作或整改表单。
func (r *FormRepository) CanAdminAccessForm(ctx context.Context, adminID, formID uuid.UUID) (bool, error) {
	var allowed bool
	err := r.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM forms f
			WHERE f.id = $2
			  AND (
			      (f.kind = 'project' AND (EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.id AND pa.admin_id = $1) OR f.created_by = $1))
			      OR (f.kind = 'rectification' AND f.parent_project_id IS NOT NULL AND (f.created_by = $1 OR EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.parent_project_id AND pa.admin_id = $1) OR EXISTS (SELECT 1 FROM forms pf WHERE pf.id = f.parent_project_id AND pf.created_by = $1)))
			      OR (f.kind = 'rectification' AND f.parent_project_id IS NULL AND f.created_by = $1)
			      OR EXISTS (
			          SELECT 1
			          FROM assignees a
			          JOIN admins m ON m.role = 'member'
			          WHERE a.form_id = f.id
			            AND (m.created_by = $1 OR EXISTS (SELECT 1 FROM admin_managed_members amm WHERE amm.admin_id = $1 AND amm.member_id = m.id))
			            AND (a.user_id = m.id OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(m.display_name)))
			      )
			  )
		)
	`, adminID, formID).Scan(&allowed)
	if err != nil {
		return false, shared.Internal("校验工作权限失败", err)
	}
	return allowed, nil
}

// ListAccessibleFormIDs 返回普通管理员管理范围内的全部表单与工作 ID 列表。
func (r *FormRepository) ListAccessibleFormIDs(ctx context.Context, adminID uuid.UUID) ([]uuid.UUID, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT f.id
		FROM forms f
		WHERE (f.kind = 'project' AND (EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.id AND pa.admin_id = $1) OR f.created_by = $1))
		   OR (f.kind = 'rectification' AND f.parent_project_id IS NOT NULL AND (f.created_by = $1 OR EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.parent_project_id AND pa.admin_id = $1) OR EXISTS (SELECT 1 FROM forms pf WHERE pf.id = f.parent_project_id AND pf.created_by = $1)))
		   OR (f.kind = 'rectification' AND f.parent_project_id IS NULL AND f.created_by = $1)
		   OR EXISTS (
		       SELECT 1
		       FROM assignees a
		       JOIN admins m ON m.role = 'member'
		       WHERE a.form_id = f.id
		         AND (m.created_by = $1 OR EXISTS (SELECT 1 FROM admin_managed_members amm WHERE amm.admin_id = $1 AND amm.member_id = m.id))
		         AND (a.user_id = m.id OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(m.display_name)))
		   )
	`, adminID)
	if err != nil {
		return nil, shared.Internal("查询可访问表单范围失败", err)
	}
	defer rows.Close()
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, shared.Internal("读取可访问表单范围失败", err)
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// AddProjectAdmin 为工作添加管理员授权（幂等）。
func (r *FormRepository) AddProjectAdmin(ctx context.Context, projectID, adminID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO project_admins (project_id, admin_id)
		VALUES ($1, $2)
		ON CONFLICT (project_id, admin_id) DO NOTHING
	`, projectID, adminID)
	if err != nil {
		return shared.Internal("授权工作管理员失败", err)
	}
	return nil
}

// ListProjectRiskIssuesScoped 返回指定管理员范围内的开放工作超期/预警与已驳回任务（与「全员任务清单」可见范围完全对齐，scopedAdminID 为 nil 返回全系统）。
func (r *FormRepository) ListProjectRiskIssuesScoped(ctx context.Context, scopedAdminID *uuid.UUID) ([]*form.Issue, error) {
	if scopedAdminID == nil {
		return r.ListProjectRiskIssues(ctx)
	}
	return r.queryIssues(ctx, `
		WHERE f.kind = 'project'
		  AND f.status = 'open'
		  AND (
		      (
		          i.assignee_id IS NULL
		          AND (
		              f.created_by = $1
		              OR EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.id AND pa.admin_id = $1)
		          )
		      )
		      OR (
		          a.id IS NOT NULL
		          AND EXISTS (
		              SELECT 1
		              FROM admins m
		              WHERE m.role = 'member'
		                AND (
		                    m.created_by = $1
		                    OR EXISTS (SELECT 1 FROM admin_managed_members amm WHERE amm.admin_id = $1 AND amm.member_id = m.id)
		                    OR EXISTS (
		                        SELECT 1
		                        FROM forms mf
		                        JOIN assignees ma ON ma.form_id = mf.id
		                        WHERE (mf.created_by = $1 OR EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = mf.id AND pa.admin_id = $1))
		                          AND (ma.user_id = m.id OR (ma.user_id IS NULL AND BTRIM(ma.name) <> '' AND BTRIM(ma.name) = BTRIM(m.display_name)))
		                    )
		                )
		                AND (a.user_id = m.id OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(m.display_name)))
		          )
		      )
		  )
		  AND (
		      i.status = 'rejected'
		      OR (
		          i.progress_pct < 100
		          AND i.status <> 'rectified'
		          AND i.due_at IS NOT NULL
		          AND ((i.due_at AT TIME ZONE 'Asia/Shanghai')::date - (NOW() AT TIME ZONE 'Asia/Shanghai')::date) <= COALESCE(i.warn_days_before, f.warn_days_before)
		      )
		  )
	`, []any{*scopedAdminID}, `ORDER BY (i.status = 'rejected') DESC, i.due_at ASC NULLS LAST, i.updated_at DESC`)
}

// FindAssigneeByUserID 查找用户在指定表单/工作中的成员记录。
func (r *FormRepository) FindAssigneeByUserID(ctx context.Context, formID, userID uuid.UUID) (*form.Assignee, error) {
	var a form.Assignee
	err := r.pool.QueryRow(ctx, `
		SELECT id, form_id, user_id, name, label, phone, pin_code, sort_order, created_at
		FROM assignees
		WHERE form_id = $1 AND user_id = $2
		LIMIT 1
	`, formID, userID).Scan(&a.ID, &a.FormID, &a.UserID, &a.Name, &a.Label, &a.Phone, &a.PinCode, &a.SortOrder, &a.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("工作成员")
	}
	if err != nil {
		return nil, shared.Internal("查询成员记录失败", err)
	}
	return &a, nil
}

// FindMemberUserIDByNameOrPhone 按姓名（优先）或手机号查找系统普通用户 ID，用于扫码/导入自动关联。
func (r *FormRepository) FindMemberUserIDByNameOrPhone(ctx context.Context, name, phone string) (*uuid.UUID, error) {
	trimmedName := strings.TrimSpace(name)
	trimmedPhone := strings.TrimSpace(phone)
	if trimmedName == "" && trimmedPhone == "" {
		return nil, nil
	}
	var uid uuid.UUID
	if trimmedName != "" {
		err := r.pool.QueryRow(ctx, `
			SELECT id FROM admins
			WHERE role = 'member' AND BTRIM(display_name) = $1
			ORDER BY created_at ASC
			LIMIT 1
		`, trimmedName).Scan(&uid)
		if err == nil {
			return &uid, nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, shared.Internal("按姓名匹配系统用户失败", err)
		}
	}
	if trimmedPhone != "" {
		err := r.pool.QueryRow(ctx, `
			SELECT id FROM admins
			WHERE role = 'member' AND phone <> '' AND phone = $1
			ORDER BY created_at ASC
			LIMIT 1
		`, trimmedPhone).Scan(&uid)
		if err == nil {
			return &uid, nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, shared.Internal("按手机号匹配系统用户失败", err)
		}
	}
	return nil, nil
}

// AddUsersToProject 将一批系统用户直接加入工作成员列表（幂等绑定已有同名成员或新增）。
func (r *FormRepository) AddUsersToProject(ctx context.Context, projectID uuid.UUID, userIDs []uuid.UUID) ([]*form.Assignee, int, error) {
	if len(userIDs) == 0 {
		return []*form.Assignee{}, 0, nil
	}
	rows, err := r.pool.Query(ctx, `
		SELECT id, display_name, department, phone, pin_code
		FROM admins
		WHERE id = ANY($1) AND role = 'member'
		ORDER BY display_name ASC
	`, userIDs)
	if err != nil {
		return nil, 0, shared.Internal("查询待添加用户失败", err)
	}
	type userRow struct {
		id         uuid.UUID
		name       string
		department string
		phone      string
		pinCode    string
	}
	var users []userRow
	for rows.Next() {
		var u userRow
		if err := rows.Scan(&u.id, &u.name, &u.department, &u.phone, &u.pinCode); err != nil {
			rows.Close()
			return nil, 0, shared.Internal("读取待添加用户失败", err)
		}
		users = append(users, u)
	}
	rows.Close()

	var created []*form.Assignee
	skipped := 0
	for _, u := range users {
		// 若已关联该 user_id 则跳过
		if _, err := r.FindAssigneeByUserID(ctx, projectID, u.id); err == nil {
			skipped++
			continue
		}
		a, err := r.FindOrCreateProjectMemberForUser(ctx, projectID, u.id, u.name, u.department, u.phone, u.pinCode)
		if err != nil {
			return nil, 0, err
		}
		created = append(created, a)
	}
	return created, skipped, nil
}

// SetUserProjects 在允许操作的工作集合内同步某普通用户的多工作参与关系。
// allowedProjectIDs 为 nil 表示超级管理员，可同步全部工作。
func (r *FormRepository) SetUserProjects(ctx context.Context, userID uuid.UUID, desiredProjectIDs []uuid.UUID, allowedProjectIDs []uuid.UUID) error {
	var name, dept, phone, pin string
	err := r.pool.QueryRow(ctx, `
		SELECT display_name, department, phone, pin_code
		FROM admins WHERE id = $1 AND role = 'member'
	`, userID).Scan(&name, &dept, &phone, &pin)
	if errors.Is(err, pgx.ErrNoRows) {
		return shared.NotFound("普通用户")
	}
	if err != nil {
		return shared.Internal("查询普通用户失败", err)
	}

	allowedSet := make(map[uuid.UUID]struct{}, len(allowedProjectIDs))
	for _, pid := range allowedProjectIDs {
		allowedSet[pid] = struct{}{}
	}
	desiredSet := make(map[uuid.UUID]struct{}, len(desiredProjectIDs))
	for _, pid := range desiredProjectIDs {
		if allowedProjectIDs != nil {
			if _, ok := allowedSet[pid]; !ok {
				continue
			}
		}
		desiredSet[pid] = struct{}{}
	}

	// 查询用户当前参与的所有工作
	rows, err := r.pool.Query(ctx, `
		SELECT a.id, a.form_id
		FROM assignees a
		JOIN forms f ON f.id = a.form_id
		WHERE a.user_id = $1 AND f.kind = 'project'
	`, userID)
	if err != nil {
		return shared.Internal("查询用户当前工作失败", err)
	}
	type curEntry struct {
		assigneeID uuid.UUID
		projectID  uuid.UUID
	}
	var current []curEntry
	currentSet := make(map[uuid.UUID]struct{})
	for rows.Next() {
		var c curEntry
		if err := rows.Scan(&c.assigneeID, &c.projectID); err != nil {
			rows.Close()
			return shared.Internal("读取用户当前工作失败", err)
		}
		current = append(current, c)
		currentSet[c.projectID] = struct{}{}
	}
	rows.Close()

	// 移除在允许范围内但不在目标集合中的工作成员关联（若该成员名下仍有任务，将其任务改为未指派再移除成员）
	for _, c := range current {
		if _, want := desiredSet[c.projectID]; want {
			continue
		}
		if allowedProjectIDs != nil {
			if _, ok := allowedSet[c.projectID]; !ok {
				continue
			}
		}
		_, _ = r.pool.Exec(ctx, `UPDATE issues SET assignee_id = NULL WHERE form_id = $1 AND assignee_id = $2`, c.projectID, c.assigneeID)
		_, _ = r.pool.Exec(ctx, `DELETE FROM assignees WHERE id = $1`, c.assigneeID)
	}

	// 添加新勾选的工作
	for pid := range desiredSet {
		if _, exists := currentSet[pid]; exists {
			continue
		}
		if _, err := r.FindOrCreateProjectMemberForUser(ctx, pid, userID, name, dept, phone, pin); err != nil {
			return err
		}
	}
	return nil
}

// SyncProjectMembersToForm 将所属工作的全部成员名单（含 user_id）同步到指定整改表单。
func (r *FormRepository) SyncProjectMembersToForm(ctx context.Context, projectID, rectFormID uuid.UUID) ([]*form.Assignee, int, error) {
	srcList, err := r.ListAssignees(ctx, projectID)
	if err != nil {
		return nil, 0, err
	}
	if len(srcList) == 0 {
		return []*form.Assignee{}, 0, nil
	}
	items := make([]form.Assignee, 0, len(srcList))
	for _, s := range srcList {
		items = append(items, form.Assignee{
			ID:        uuid.New(),
			FormID:    rectFormID,
			UserID:    s.UserID,
			Name:      s.Name,
			Label:     s.Label,
			Phone:     s.Phone,
			PinCode:   s.PinCode,
			CreatedAt: time.Now().UTC(),
		})
	}
	return r.CreateAssigneesBatch(ctx, rectFormID, items)
}

// BatchReassignIssues 在单事务内将一批任务转派给指定工作成员（或设为未指派），并自动写入转派审计日志。
func (r *FormRepository) BatchReassignIssues(
	ctx context.Context,
	formID uuid.UUID,
	issueIDs []uuid.UUID,
	targetAssigneeID *uuid.UUID,
	actorUserID *uuid.UUID,
	actorName string,
	now time.Time,
) (int, error) {
	if len(issueIDs) == 0 {
		return 0, nil
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return 0, shared.Internal("开启批量转派事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	targetName := "未指派"
	if targetAssigneeID != nil {
		var name, label string
		err := tx.QueryRow(ctx, `SELECT name, label FROM assignees WHERE form_id = $1 AND id = $2`, formID, *targetAssigneeID).Scan(&name, &label)
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, shared.NotFound("目标成员")
		}
		if err != nil {
			return 0, shared.Internal("校验目标成员失败", err)
		}
		targetName = name
		if strings.TrimSpace(label) != "" {
			targetName = name + "（" + label + "）"
		}
	}

	type issueRow struct {
		id            uuid.UUID
		assigneeID    *uuid.UUID
		assigneeName  string
		assigneeLabel string
		progressPct   int
	}
	rows, err := tx.Query(ctx, `
		SELECT i.id, i.assignee_id, COALESCE(a.name, ''), COALESCE(a.label, ''), i.progress_pct
		FROM issues i
		LEFT JOIN assignees a ON a.id = i.assignee_id
		WHERE i.form_id = $1 AND i.id = ANY($2)
		FOR UPDATE OF i
	`, formID, issueIDs)
	if err != nil {
		return 0, shared.Internal("锁定待转派任务失败", err)
	}
	var list []issueRow
	for rows.Next() {
		var it issueRow
		if err := rows.Scan(&it.id, &it.assigneeID, &it.assigneeName, &it.assigneeLabel, &it.progressPct); err != nil {
			rows.Close()
			return 0, shared.Internal("读取待转派任务失败", err)
		}
		list = append(list, it)
	}
	rows.Close()

	updated := 0
	for _, it := range list {
		same := (it.assigneeID == nil && targetAssigneeID == nil) ||
			(it.assigneeID != nil && targetAssigneeID != nil && *it.assigneeID == *targetAssigneeID)
		if same {
			continue
		}
		if _, err := tx.Exec(ctx, `
			UPDATE issues SET assignee_id = $3, updated_at = $4
			WHERE form_id = $1 AND id = $2
		`, formID, it.id, targetAssigneeID, now); err != nil {
			return 0, shared.Internal("更新任务负责人失败", err)
		}

		oldName := "未指派"
		if strings.TrimSpace(it.assigneeName) != "" {
			oldName = it.assigneeName
			if strings.TrimSpace(it.assigneeLabel) != "" {
				oldName = it.assigneeName + "（" + it.assigneeLabel + "）"
			}
		}
		auditNote := fmt.Sprintf("【任务转派】将负责人从「%s」转派给「%s」", oldName, targetName)
		if _, err := tx.Exec(ctx, `
			INSERT INTO task_progress_logs (
				id, form_id, issue_id, assignee_id, submitted_by_user_id, actor_name,
				prev_progress_pct, progress_pct, note, created_at
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		`, uuid.New(), formID, it.id, targetAssigneeID, actorUserID, actorName,
			it.progressPct, it.progressPct, auditNote, now); err != nil {
			return 0, shared.Internal("写入任务转派审计日志失败", err)
		}
		updated++
	}

	if updated > 0 {
		_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, formID, now)
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, shared.Internal("提交批量转派事务失败", err)
	}
	return updated, nil
}

// ListMemberProjectRectifications 返回登录用户在某工作下需要参与的整改表单及其个人名下整改问题。
func (r *FormRepository) ListMemberProjectRectifications(ctx context.Context, userID, projectID uuid.UUID) ([]*form.MemberRectificationForm, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT f.id, f.kind, f.collection_mode, f.title, f.description, f.status,
		       f.require_rectification_note, f.max_items_per_assignee, f.max_photos_per_field, f.due_days,
		       f.start_date, f.end_date, f.warn_days_before, f.urgent_days_before, f.allow_self_join, f.require_member_pin,
		       f.share_token, f.passcode_hash, f.parent_project_id, COALESCE(pp.title, ''),
		       f.created_by, f.created_at, f.updated_at
		FROM forms f
		LEFT JOIN forms pp ON pp.id = f.parent_project_id
		WHERE f.kind = 'rectification'
		  AND f.parent_project_id = $1
		  AND f.status != 'draft'
		ORDER BY f.updated_at DESC, f.created_at DESC
	`, projectID)
	if err != nil {
		return nil, shared.Internal("查询工作整改表单失败", err)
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
			return nil, shared.Internal("读取工作整改表单失败", err)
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
			// 尝试按同表单下相同姓名回退匹配尚未绑定 user_id 的记录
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

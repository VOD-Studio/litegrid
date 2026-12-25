package postgres

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
)

// FormRepository 基于 PostgreSQL 的表单域仓储实现。
type FormRepository struct {
	pool *pgxpool.Pool
}

func NewFormRepository(pool *pgxpool.Pool) *FormRepository {
	return &FormRepository{pool: pool}
}

func (r *FormRepository) CreateForm(ctx context.Context, f *form.Form) error {
	warnDays := f.WarnDaysBefore
	urgentDays := f.UrgentDaysBefore
	if f.Kind == form.FormKindProject && warnDays == 0 && urgentDays == 0 {
		warnDays = form.DefaultWarnDaysBefore
		urgentDays = form.DefaultUrgentDaysBefore
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启创建表单事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	_, err = tx.Exec(ctx, `
		INSERT INTO forms (
			id, kind, collection_mode, title, description, status,
			require_rectification_note, max_items_per_assignee, max_photos_per_field, due_days,
			start_date, end_date, warn_days_before, urgent_days_before, allow_self_join, require_member_pin,
			share_token, passcode_hash, parent_project_id, created_by, created_at, updated_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
	`, f.ID, string(f.Kind), string(f.CollectionMode), f.Title, f.Description, string(f.Status),
		f.RequireRectificationNote, f.MaxItemsPerAssignee, f.EffectiveMaxPhotos(), f.DueDays,
		f.StartDate, f.EndDate, warnDays, urgentDays, f.AllowSelfJoin, f.RequireMemberPin,
		f.ShareToken, f.PasscodeHash, f.ParentProjectID, f.CreatedBy, f.CreatedAt, f.UpdatedAt)
	if err != nil {
		if isUniqueViolation(err) {
			return shared.Conflict("分享令牌冲突，请重试")
		}
		return shared.Internal("创建表单失败", err)
	}
	if f.Kind == form.FormKindProject {
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_admins (project_id, admin_id, created_at)
			VALUES ($1, $2, $3)
			ON CONFLICT (project_id, admin_id) DO NOTHING
		`, f.ID, f.CreatedBy, f.CreatedAt); err != nil {
			return shared.Internal("授权工作创建者失败", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交创建表单失败", err)
	}
	return nil
}

func (r *FormRepository) GetFormByID(ctx context.Context, id uuid.UUID) (*form.Form, error) {
	return r.getForm(ctx, `WHERE f.id = $1`, id)
}

func (r *FormRepository) GetFormByShareToken(ctx context.Context, token string) (*form.Form, error) {
	return r.getForm(ctx, `WHERE f.share_token = $1`, token)
}

func (r *FormRepository) getForm(ctx context.Context, where string, arg any) (*form.Form, error) {
	var f form.Form
	var kind, collectionMode, status string
	err := r.pool.QueryRow(ctx, `
		SELECT f.id, f.kind, f.collection_mode, f.title, f.description, f.status,
		       f.require_rectification_note, f.max_items_per_assignee, f.max_photos_per_field, f.due_days,
		       f.start_date, f.end_date, f.warn_days_before, f.urgent_days_before, f.allow_self_join, f.require_member_pin,
		       f.share_token, f.passcode_hash, f.parent_project_id, COALESCE(pp.title, ''),
		       f.created_by, f.created_at, f.updated_at
		FROM forms f
		LEFT JOIN forms pp ON pp.id = f.parent_project_id
		`+where, arg).Scan(
		&f.ID, &kind, &collectionMode, &f.Title, &f.Description, &status,
		&f.RequireRectificationNote, &f.MaxItemsPerAssignee, &f.MaxPhotosPerField, &f.DueDays,
		&f.StartDate, &f.EndDate, &f.WarnDaysBefore, &f.UrgentDaysBefore, &f.AllowSelfJoin, &f.RequireMemberPin,
		&f.ShareToken, &f.PasscodeHash, &f.ParentProjectID, &f.ParentProjectTitle,
		&f.CreatedBy, &f.CreatedAt, &f.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("表单")
	}
	if err != nil {
		return nil, shared.Internal("查询表单失败", err)
	}
	f.Kind = form.FormKind(kind)
	f.CollectionMode = form.CollectionMode(collectionMode)
	f.Status = form.FormStatus(status)
	return &f, nil
}

func (r *FormRepository) ListFormSummaries(ctx context.Context, filter form.FormListFilter) ([]*form.FormSummary, error) {
	var conds []string
	var args []any
	if filter.Kind != "" {
		args = append(args, string(filter.Kind))
		conds = append(conds, fmt.Sprintf("f.kind = $%d", len(args)))
	}
	if filter.Status != "" {
		args = append(args, string(filter.Status))
		conds = append(conds, fmt.Sprintf("f.status = $%d", len(args)))
	}
	if filter.ParentProjectID != nil {
		args = append(args, *filter.ParentProjectID)
		conds = append(conds, fmt.Sprintf("f.parent_project_id = $%d", len(args)))
	} else if filter.UnassignedProjectOnly {
		conds = append(conds, "f.kind = 'rectification' AND f.parent_project_id IS NULL")
	}
	if filter.ScopedAdminID != nil {
		args = append(args, *filter.ScopedAdminID)
		pIdx := len(args)
		conds = append(conds, fmt.Sprintf(`(
			(f.kind = 'project' AND (EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.id AND pa.admin_id = $%d) OR f.created_by = $%d))
			OR (f.kind = 'rectification' AND f.parent_project_id IS NOT NULL AND (f.created_by = $%d OR EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.parent_project_id AND pa.admin_id = $%d) OR EXISTS (SELECT 1 FROM forms pf WHERE pf.id = f.parent_project_id AND pf.created_by = $%d)))
			OR (f.kind = 'rectification' AND f.parent_project_id IS NULL AND f.created_by = $%d)
			OR EXISTS (
				SELECT 1
				FROM assignees a
				JOIN admins m ON m.role = 'member'
				WHERE a.form_id = f.id
				  AND (m.created_by = $%d OR EXISTS (SELECT 1 FROM admin_managed_members amm WHERE amm.admin_id = $%d AND amm.member_id = m.id))
				  AND (a.user_id = m.id OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(m.display_name)))
			)
		)`, pIdx, pIdx, pIdx, pIdx, pIdx, pIdx, pIdx, pIdx))
	}
	if q := strings.TrimSpace(filter.Query); q != "" {
		args = append(args, "%"+q+"%")
		conds = append(conds, fmt.Sprintf("(f.title ILIKE $%d OR f.description ILIKE $%d)", len(args), len(args)))
	}
	where := ""
	if len(conds) > 0 {
		where = "WHERE " + strings.Join(conds, " AND ")
	}

	rows, err := r.pool.Query(ctx, `
		SELECT f.id, f.kind, f.collection_mode, f.title, f.description, f.status,
		       f.require_rectification_note, f.max_items_per_assignee, f.max_photos_per_field, f.due_days,
		       f.start_date, f.end_date, f.warn_days_before, f.urgent_days_before, f.allow_self_join, f.require_member_pin,
		       f.share_token, f.passcode_hash, f.parent_project_id, COALESCE(pp.title, ''),
		       f.created_by, f.created_at, f.updated_at,
		       COALESCE(a.cnt, 0) AS assignee_count,
		       COALESCE(i.submitted_assignee_cnt, 0) AS submitted_assignee_cnt,
		       COALESCE(i.unassigned_cnt, 0) AS unassigned_cnt,
		       COALESCE(i.pending_cnt, 0) AS pending_cnt,
		       COALESCE(i.partial_cnt, 0) AS partial_cnt,
		       COALESCE(i.rectified_cnt, 0) AS rectified_cnt,
		       COALESCE(i.rejected_cnt, 0) AS rejected_cnt,
		       i.latest_submitted_at,
		       COALESCE(i.review_cnt, 0) AS review_cnt,
		       COALESCE(i.avg_progress, 0) AS avg_progress,
		       COALESCE(i.overdue_cnt, 0) AS overdue_cnt,
		       COALESCE(i.red_cnt, 0) AS red_cnt,
		       COALESCE(i.yellow_cnt, 0) AS yellow_cnt,
		       COALESCE(rf.cnt, 0) AS rectification_form_cnt
		FROM forms f
		LEFT JOIN forms pp ON pp.id = f.parent_project_id
		LEFT JOIN (
			SELECT parent_project_id, COUNT(*) AS cnt
			FROM forms
			WHERE kind = 'rectification' AND parent_project_id IS NOT NULL
			GROUP BY parent_project_id
		) rf ON rf.parent_project_id = f.id
		LEFT JOIN (
			SELECT form_id, COUNT(*) AS cnt FROM assignees GROUP BY form_id
		) a ON a.form_id = f.id
		LEFT JOIN (
			SELECT iss.form_id,
			       COUNT(DISTINCT iss.assignee_id) FILTER (WHERE iss.assignee_id IS NOT NULL AND iss.status IN ('partial', 'rectified', 'rejected')) AS submitted_assignee_cnt,
			       COUNT(*) FILTER (WHERE iss.assignee_id IS NULL) AS unassigned_cnt,
			       COUNT(*) FILTER (WHERE iss.status = 'pending') AS pending_cnt,
			       COUNT(*) FILTER (WHERE iss.status = 'partial') AS partial_cnt,
			       COUNT(*) FILTER (WHERE iss.status = 'rectified') AS rectified_cnt,
			       COUNT(*) FILTER (WHERE iss.status = 'rejected') AS rejected_cnt,
			       MAX(rec.submitted_at) AS latest_submitted_at,
			       COUNT(*) FILTER (WHERE iss.status IN ('partial', 'rectified') AND rec.submitted_at IS NOT NULL AND rec.reviewed_at IS NULL) AS review_cnt,
			       ROUND(COALESCE(AVG(iss.progress_pct), 0))::int AS avg_progress,
			       COUNT(*) FILTER (
			           WHERE (iss.progress_pct < 100 OR iss.status = 'rejected')
			             AND iss.due_at IS NOT NULL
			             AND (iss.due_at AT TIME ZONE 'Asia/Shanghai')::date < (NOW() AT TIME ZONE 'Asia/Shanghai')::date
			       ) AS overdue_cnt,
			       COUNT(*) FILTER (
			           WHERE (iss.progress_pct < 100 OR iss.status = 'rejected')
			             AND iss.due_at IS NOT NULL
			             AND (iss.due_at AT TIME ZONE 'Asia/Shanghai')::date >= (NOW() AT TIME ZONE 'Asia/Shanghai')::date
			             AND ((iss.due_at AT TIME ZONE 'Asia/Shanghai')::date - (NOW() AT TIME ZONE 'Asia/Shanghai')::date) <= COALESCE(iss.urgent_days_before, fm.urgent_days_before)
			       ) AS red_cnt,
			       COUNT(*) FILTER (
			           WHERE (iss.progress_pct < 100 OR iss.status = 'rejected')
			             AND iss.due_at IS NOT NULL
			             AND ((iss.due_at AT TIME ZONE 'Asia/Shanghai')::date - (NOW() AT TIME ZONE 'Asia/Shanghai')::date) > COALESCE(iss.urgent_days_before, fm.urgent_days_before)
			             AND ((iss.due_at AT TIME ZONE 'Asia/Shanghai')::date - (NOW() AT TIME ZONE 'Asia/Shanghai')::date) <= COALESCE(iss.warn_days_before, fm.warn_days_before)
			       ) AS yellow_cnt
			FROM issues iss
			JOIN forms fm ON fm.id = iss.form_id
			LEFT JOIN rectifications rec ON rec.issue_id = iss.id
			GROUP BY iss.form_id
		) i ON i.form_id = f.id
		`+where+`
		ORDER BY f.updated_at DESC, f.created_at DESC
	`, args...)
	if err != nil {
		return nil, shared.Internal("查询表单列表失败", err)
	}
	defer rows.Close()

	var result []*form.FormSummary
	for rows.Next() {
		var f form.Form
		var kind, collectionMode, status string
		var assigneeCount, submittedAssigneeCount, unassignedCount, pending, partial, rectified, rejected, reviewCount int
		var avgProgress, overdueCnt, redCnt, yellowCnt, rectFormCnt int
		var latestSubmitted *time.Time
		if err := rows.Scan(
			&f.ID, &kind, &collectionMode, &f.Title, &f.Description, &status,
			&f.RequireRectificationNote, &f.MaxItemsPerAssignee, &f.MaxPhotosPerField, &f.DueDays,
			&f.StartDate, &f.EndDate, &f.WarnDaysBefore, &f.UrgentDaysBefore, &f.AllowSelfJoin, &f.RequireMemberPin,
			&f.ShareToken, &f.PasscodeHash, &f.ParentProjectID, &f.ParentProjectTitle,
			&f.CreatedBy, &f.CreatedAt, &f.UpdatedAt,
			&assigneeCount, &submittedAssigneeCount, &unassignedCount,
			&pending, &partial, &rectified, &rejected, &latestSubmitted, &reviewCount,
			&avgProgress, &overdueCnt, &redCnt, &yellowCnt, &rectFormCnt,
		); err != nil {
			return nil, shared.Internal("读取表单列表失败", err)
		}
		f.Kind = form.FormKind(kind)
		f.CollectionMode = form.CollectionMode(collectionMode)
		f.Status = form.FormStatus(status)
		result = append(result, &form.FormSummary{
			Form:                   &f,
			AssigneeCount:          assigneeCount,
			SubmittedAssigneeCount: submittedAssigneeCount,
			UnassignedCount:        unassignedCount,
			Progress:               form.ComputeProgress(pending, partial, rectified, rejected),
			LatestSubmittedAt:      latestSubmitted,
			ReviewCount:            reviewCount,
			AverageProgress:        avgProgress,
			OverdueCount:           overdueCnt,
			RedAlertCount:          redCnt,
			YellowAlertCount:       yellowCnt,
			RectificationFormCount: rectFormCnt,
		})
	}
	return result, rows.Err()
}

func (r *FormRepository) UpdateForm(ctx context.Context, f *form.Form) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE forms
		SET collection_mode = $2, title = $3, description = $4, status = $5,
		    require_rectification_note = $6, max_items_per_assignee = $7, max_photos_per_field = $8,
		    share_token = $9, passcode_hash = $10, updated_at = $11, due_days = $12,
		    start_date = $13, end_date = $14, warn_days_before = $15, urgent_days_before = $16,
		    allow_self_join = $17, require_member_pin = $18, parent_project_id = $19
		WHERE id = $1
	`, f.ID, string(f.CollectionMode), f.Title, f.Description, string(f.Status),
		f.RequireRectificationNote, f.MaxItemsPerAssignee, f.EffectiveMaxPhotos(),
		f.ShareToken, f.PasscodeHash, f.UpdatedAt, f.DueDays,
		f.StartDate, f.EndDate, f.WarnDaysBefore, f.UrgentDaysBefore,
		f.AllowSelfJoin, f.RequireMemberPin, f.ParentProjectID)
	if err != nil {
		if isUniqueViolation(err) {
			return shared.Conflict("分享令牌冲突，请重试")
		}
		return shared.Internal("更新表单失败", err)
	}
	if tag.RowsAffected() == 0 {
		return shared.NotFound("表单")
	}
	return nil
}

func (r *FormRepository) DeleteForm(ctx context.Context, id uuid.UUID) error {
	tag, err := r.pool.Exec(ctx, `DELETE FROM forms WHERE id = $1`, id)
	if err != nil {
		return shared.Internal("删除表单失败", err)
	}
	if tag.RowsAffected() == 0 {
		return shared.NotFound("表单")
	}
	return nil
}

// DuplicateForm 在单个事务中复制表单配置，按需复制责任人名单与问题文本（重置为 pending；不复制二进制照片以保持媒体隔离）。
func (r *FormRepository) DuplicateForm(ctx context.Context, sourceFormID uuid.UUID, newForm *form.Form, copyAssignees, copyIssues bool) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启复制表单事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `
		INSERT INTO forms (
			id, kind, collection_mode, title, description, status,
			require_rectification_note, max_items_per_assignee, max_photos_per_field, due_days,
			share_token, passcode_hash, parent_project_id, created_by, created_at, updated_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
	`, newForm.ID, string(newForm.Kind), string(newForm.CollectionMode), newForm.Title, newForm.Description, string(newForm.Status),
		newForm.RequireRectificationNote, newForm.MaxItemsPerAssignee, newForm.EffectiveMaxPhotos(), newForm.DueDays,
		newForm.ShareToken, newForm.PasscodeHash, newForm.ParentProjectID, newForm.CreatedBy, newForm.CreatedAt, newForm.UpdatedAt); err != nil {
		return shared.Internal("创建副本表单失败", err)
	}

	assigneeMap := make(map[uuid.UUID]uuid.UUID)
	if copyAssignees {
		type srcAssignee struct {
			id        uuid.UUID
			name      string
			label     string
			sortOrder int
		}
		rows, err := tx.Query(ctx, `
			SELECT id, name, label, sort_order FROM assignees
			WHERE form_id = $1 ORDER BY sort_order ASC, created_at ASC
		`, sourceFormID)
		if err != nil {
			return shared.Internal("读取原表单名单失败", err)
		}
		var list []srcAssignee
		for rows.Next() {
			var it srcAssignee
			if err := rows.Scan(&it.id, &it.name, &it.label, &it.sortOrder); err != nil {
				rows.Close()
				return shared.Internal("扫描原表单名单失败", err)
			}
			list = append(list, it)
		}
		rows.Close()
		for _, it := range list {
			newID := uuid.New()
			assigneeMap[it.id] = newID
			if _, err := tx.Exec(ctx, `
				INSERT INTO assignees (id, form_id, name, label, sort_order, created_at)
				VALUES ($1, $2, $3, $4, $5, $6)
			`, newID, newForm.ID, it.name, it.label, it.sortOrder, newForm.CreatedAt); err != nil {
				return shared.Internal("复制责任人名单失败", err)
			}
		}
	}

	if copyIssues {
		type srcIssue struct {
			assigneeID  *uuid.UUID
			title       string
			description string
			sortOrder   int
		}
		rows, err := tx.Query(ctx, `
			SELECT assignee_id, title, description, sort_order FROM issues
			WHERE form_id = $1 ORDER BY sort_order ASC, created_at ASC
		`, sourceFormID)
		if err != nil {
			return shared.Internal("读取原表单问题失败", err)
		}
		var list []srcIssue
		for rows.Next() {
			var it srcIssue
			if err := rows.Scan(&it.assigneeID, &it.title, &it.description, &it.sortOrder); err != nil {
				rows.Close()
				return shared.Internal("扫描原表单问题失败", err)
			}
			list = append(list, it)
		}
		rows.Close()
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
			newIssueID := uuid.New()
			if _, err := tx.Exec(ctx, `
				INSERT INTO issues (id, form_id, assignee_id, title, description, status, sort_order, created_at, updated_at)
				VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8)
			`, newIssueID, newForm.ID, mappedAssignee, it.title, it.description, it.sortOrder, newForm.CreatedAt, newForm.UpdatedAt); err != nil {
				return shared.Internal("复制问题项失败", err)
			}
			if err := insertIssueEvent(ctx, tx, newForm.ID, newIssueID, mappedAssignee, "created", "", newForm.CreatedAt); err != nil {
				return err
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交复制表单事务失败", err)
	}
	return nil
}

func (r *FormRepository) CreateAssignee(ctx context.Context, a *form.Assignee) error {
	if a.UserID == nil {
		if uid, err := r.FindMemberUserIDByNameOrPhone(ctx, a.Name, a.Phone); err == nil && uid != nil {
			a.UserID = uid
		}
	}
	_, err := r.pool.Exec(ctx, `
		INSERT INTO assignees (id, form_id, user_id, name, label, phone, pin_code, sort_order, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
	`, a.ID, a.FormID, a.UserID, a.Name, a.Label, a.Phone, a.PinCode, a.SortOrder, a.CreatedAt)
	if err != nil {
		if isUniqueViolation(err) {
			return shared.Conflict("该表单内已存在相同姓名与标签的责任人，请添加区分标签")
		}
		return shared.Internal("添加责任人失败", err)
	}
	return nil
}

func (r *FormRepository) CreateAssigneesBatch(ctx context.Context, formID uuid.UUID, items []form.Assignee) ([]*form.Assignee, int, error) {
	// 预先为尚未绑定 user_id 的成员按姓名/手机号匹配系统普通用户，使扫码与登录看板自动关联
	for idx := range items {
		if items[idx].UserID == nil {
			if uid, err := r.FindMemberUserIDByNameOrPhone(ctx, items[idx].Name, items[idx].Phone); err == nil && uid != nil {
				items[idx].UserID = uid
			}
		}
	}

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, 0, shared.Internal("开启批量写入事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var maxOrder int
	if err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(sort_order), 0) FROM assignees WHERE form_id = $1`, formID).Scan(&maxOrder); err != nil {
		return nil, 0, shared.Internal("查询责任人排序失败", err)
	}

	var created []*form.Assignee
	skipped := 0
	for _, item := range items {
		maxOrder++
		id := item.ID
		if id == uuid.Nil {
			id = uuid.New()
		}
		now := item.CreatedAt
		if now.IsZero() {
			now = time.Now().UTC()
		}
		tag, err := tx.Exec(ctx, `
			INSERT INTO assignees (id, form_id, user_id, name, label, phone, pin_code, sort_order, created_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			ON CONFLICT (form_id, name, label) DO NOTHING
		`, id, formID, item.UserID, item.Name, item.Label, item.Phone, item.PinCode, maxOrder, now)
		if err != nil {
			return nil, 0, shared.Internal("批量添加责任人失败", err)
		}
		if tag.RowsAffected() == 0 {
			skipped++
			continue
		}
		cp := &form.Assignee{
			ID:        id,
			FormID:    formID,
			UserID:    item.UserID,
			Name:      item.Name,
			Label:     item.Label,
			Phone:     item.Phone,
			PinCode:   item.PinCode,
			SortOrder: maxOrder,
			CreatedAt: now,
		}
		created = append(created, cp)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, 0, shared.Internal("提交批量写入失败", err)
	}
	return created, skipped, nil
}

func (r *FormRepository) GetAssigneeByID(ctx context.Context, formID, assigneeID uuid.UUID) (*form.Assignee, error) {
	var a form.Assignee
	err := r.pool.QueryRow(ctx, `
		SELECT id, form_id, user_id, name, label, phone, pin_code, sort_order, created_at
		FROM assignees WHERE form_id = $1 AND id = $2
	`, formID, assigneeID).Scan(&a.ID, &a.FormID, &a.UserID, &a.Name, &a.Label, &a.Phone, &a.PinCode, &a.SortOrder, &a.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("责任人")
	}
	if err != nil {
		return nil, shared.Internal("查询责任人失败", err)
	}
	return &a, nil
}

func (r *FormRepository) ListAssignees(ctx context.Context, formID uuid.UUID) ([]*form.Assignee, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, form_id, user_id, name, label, phone, pin_code, sort_order, created_at
		FROM assignees
		WHERE form_id = $1
		ORDER BY sort_order ASC, created_at ASC
	`, formID)
	if err != nil {
		return nil, shared.Internal("查询责任人名单失败", err)
	}
	defer rows.Close()

	var result []*form.Assignee
	for rows.Next() {
		var a form.Assignee
		if err := rows.Scan(&a.ID, &a.FormID, &a.UserID, &a.Name, &a.Label, &a.Phone, &a.PinCode, &a.SortOrder, &a.CreatedAt); err != nil {
			return nil, shared.Internal("读取责任人失败", err)
		}
		result = append(result, &a)
	}
	return result, rows.Err()
}

func (r *FormRepository) UpdateAssignee(ctx context.Context, a *form.Assignee) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE assignees SET name = $3, label = $4, phone = $5, pin_code = $6, sort_order = $7
		WHERE form_id = $1 AND id = $2
	`, a.FormID, a.ID, a.Name, a.Label, a.Phone, a.PinCode, a.SortOrder)
	if err != nil {
		if isUniqueViolation(err) {
			return shared.Conflict("该表单内已存在相同姓名与标签的责任人")
		}
		return shared.Internal("更新责任人失败", err)
	}
	if tag.RowsAffected() == 0 {
		return shared.NotFound("责任人")
	}
	return nil
}

func (r *FormRepository) DeleteAssignee(ctx context.Context, formID, assigneeID uuid.UUID) error {
	tag, err := r.pool.Exec(ctx, `DELETE FROM assignees WHERE form_id = $1 AND id = $2`, formID, assigneeID)
	if err != nil {
		return shared.Internal("删除责任人失败", err)
	}
	if tag.RowsAffected() == 0 {
		return shared.NotFound("责任人")
	}
	return nil
}

func (r *FormRepository) CountAssigneeIssues(ctx context.Context, formID, assigneeID uuid.UUID) (int, error) {
	var count int
	if err := r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM issues WHERE form_id = $1 AND assignee_id = $2`, formID, assigneeID).Scan(&count); err != nil {
		return 0, shared.Internal("统计责任人问题数失败", err)
	}
	return count, nil
}

func (r *FormRepository) CountUnassignedIssues(ctx context.Context, formID uuid.UUID) (int, error) {
	var count int
	if err := r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM issues WHERE form_id = $1 AND assignee_id IS NULL`, formID).Scan(&count); err != nil {
		return 0, shared.Internal("统计未指派问题数失败", err)
	}
	return count, nil
}

func (r *FormRepository) ListAssigneeProgress(ctx context.Context, formID uuid.UUID) ([]*form.AssigneeProgress, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT a.id, a.form_id, a.name, a.label, a.sort_order, a.created_at,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'pending'), 0) AS pending_cnt,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'partial'), 0) AS partial_cnt,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'rectified'), 0) AS rectified_cnt,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'rejected'), 0) AS rejected_cnt,
		       MAX(rec.submitted_at) AS latest_submitted_at
		FROM assignees a
		LEFT JOIN issues i ON i.assignee_id = a.id AND i.form_id = a.form_id
		LEFT JOIN rectifications rec ON rec.issue_id = i.id
		WHERE a.form_id = $1
		GROUP BY a.id
		ORDER BY a.sort_order ASC, a.created_at ASC
	`, formID)
	if err != nil {
		return nil, shared.Internal("查询整改进度失败", err)
	}
	defer rows.Close()

	var result []*form.AssigneeProgress
	for rows.Next() {
		var a form.Assignee
		var pending, partial, rectified, rejected int
		var latestSubmitted *time.Time
		if err := rows.Scan(
			&a.ID, &a.FormID, &a.Name, &a.Label, &a.SortOrder, &a.CreatedAt,
			&pending, &partial, &rectified, &rejected, &latestSubmitted,
		); err != nil {
			return nil, shared.Internal("读取整改进度失败", err)
		}
		result = append(result, &form.AssigneeProgress{
			Assignee:          &a,
			Progress:          form.ComputeProgress(pending, partial, rectified, rejected),
			LatestSubmittedAt: latestSubmitted,
		})
	}
	return result, rows.Err()
}

func assigneeBucketKey(id *uuid.UUID) uuid.UUID {
	if id == nil {
		return uuid.Nil
	}
	return *id
}

func queryMaxIssueOrder(ctx context.Context, tx pgx.Tx, formID uuid.UUID, assigneeID *uuid.UUID) (int, error) {
	var maxOrder int
	var err error
	if assigneeID == nil {
		err = tx.QueryRow(ctx, `SELECT COALESCE(MAX(sort_order), 0) FROM issues WHERE form_id = $1 AND assignee_id IS NULL`, formID).Scan(&maxOrder)
	} else {
		err = tx.QueryRow(ctx, `SELECT COALESCE(MAX(sort_order), 0) FROM issues WHERE form_id = $1 AND assignee_id = $2`, formID, *assigneeID).Scan(&maxOrder)
	}
	if err != nil {
		return 0, shared.Internal("计算问题排序失败", err)
	}
	return maxOrder, nil
}

func insertIssueEvent(ctx context.Context, tx pgx.Tx, formID, issueID uuid.UUID, assigneeID *uuid.UUID, eventType, note string, occurredAt time.Time) error {
	if _, err := tx.Exec(ctx, `
		INSERT INTO issue_events (id, form_id, issue_id, assignee_id, event_type, note, occurred_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
	`, uuid.New(), formID, issueID, assigneeID, eventType, note, occurredAt); err != nil {
		return shared.Internal("记录整改进度事件失败", err)
	}
	return nil
}

func (r *FormRepository) CreateIssue(ctx context.Context, issue *form.Issue, photoIDs []uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启创建问题事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	maxOrder, err := queryMaxIssueOrder(ctx, tx, issue.FormID, issue.AssigneeID)
	if err != nil {
		return err
	}
	issue.SortOrder = maxOrder + 1

	createdByRole := issue.CreatedByRole
	if createdByRole == "" {
		createdByRole = "admin"
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO issues (
			id, form_id, assignee_id, title, description, status, sort_order,
			created_by_role, start_at, due_at, warn_days_before, urgent_days_before, progress_pct,
			created_at, updated_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
	`, issue.ID, issue.FormID, issue.AssigneeID, issue.Title, issue.Description, string(issue.Status), issue.SortOrder,
		createdByRole, issue.StartAt, issue.DueAt, issue.WarnDaysBefore, issue.UrgentDaysBefore, issue.ProgressPct,
		issue.CreatedAt, issue.UpdatedAt)
	if err != nil {
		return shared.Internal("创建问题失败", err)
	}

	for idx, mediaID := range photoIDs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO issue_photos (issue_id, media_id, sort_order) VALUES ($1, $2, $3)
		`, issue.ID, mediaID, idx); err != nil {
			return shared.Internal("关联问题原图失败", err)
		}
	}

	if err := insertIssueEvent(ctx, tx, issue.FormID, issue.ID, issue.AssigneeID, "created", "", issue.CreatedAt); err != nil {
		return err
	}
	_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, issue.FormID, issue.UpdatedAt)

	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交创建问题失败", err)
	}
	return nil
}

func (r *FormRepository) CreateIssuesBatch(ctx context.Context, formID uuid.UUID, items []form.BatchIssueRecord) ([]uuid.UUID, error) {
	if len(items) == 0 {
		return nil, nil
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启批量创建问题事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	maxOrderByAssignee := make(map[uuid.UUID]int)
	createdIDs := make([]uuid.UUID, 0, len(items))
	var latest time.Time

	for _, rec := range items {
		iss := rec.Issue
		key := assigneeBucketKey(iss.AssigneeID)
		curMax, ok := maxOrderByAssignee[key]
		if !ok {
			curMax, err = queryMaxIssueOrder(ctx, tx, formID, iss.AssigneeID)
			if err != nil {
				return nil, err
			}
		}
		curMax++
		maxOrderByAssignee[key] = curMax
		iss.SortOrder = curMax

		createdByRole := iss.CreatedByRole
		if createdByRole == "" {
			createdByRole = "admin"
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO issues (
				id, form_id, assignee_id, title, description, status, sort_order,
				created_by_role, start_at, due_at, warn_days_before, urgent_days_before, progress_pct,
				created_at, updated_at
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
		`, iss.ID, iss.FormID, iss.AssigneeID, iss.Title, iss.Description, string(iss.Status), iss.SortOrder,
			createdByRole, iss.StartAt, iss.DueAt, iss.WarnDaysBefore, iss.UrgentDaysBefore, iss.ProgressPct,
			iss.CreatedAt, iss.UpdatedAt); err != nil {
			return nil, shared.Internal("批量创建问题失败", err)
		}

		for idx, mediaID := range rec.PhotoIDs {
			if _, err := tx.Exec(ctx, `
				INSERT INTO issue_photos (issue_id, media_id, sort_order) VALUES ($1, $2, $3)
			`, iss.ID, mediaID, idx); err != nil {
				return nil, shared.Internal("关联问题原图失败", err)
			}
		}

		if err := insertIssueEvent(ctx, tx, formID, iss.ID, iss.AssigneeID, "created", "", iss.CreatedAt); err != nil {
			return nil, err
		}

		createdIDs = append(createdIDs, iss.ID)
		if iss.UpdatedAt.After(latest) {
			latest = iss.UpdatedAt
		}
	}

	if !latest.IsZero() {
		_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, formID, latest)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, shared.Internal("提交批量创建问题失败", err)
	}
	return createdIDs, nil
}

func (r *FormRepository) GetIssueByID(ctx context.Context, formID, issueID uuid.UUID) (*form.Issue, error) {
	issues, err := r.queryIssues(ctx, `WHERE i.form_id = $1 AND i.id = $2`, []any{formID, issueID}, issueOrderDefault)
	if err != nil {
		return nil, err
	}
	if len(issues) == 0 {
		return nil, shared.NotFound("问题项")
	}
	return issues[0], nil
}

func (r *FormRepository) ListIssues(ctx context.Context, formID uuid.UUID, filter form.IssueListFilter) ([]*form.Issue, error) {
	conds := []string{"i.form_id = $1"}
	args := []any{formID}
	if filter.UnassignedOnly {
		conds = append(conds, "i.assignee_id IS NULL")
	} else if filter.AssigneeID != nil {
		args = append(args, *filter.AssigneeID)
		conds = append(conds, fmt.Sprintf("i.assignee_id = $%d", len(args)))
	}
	if filter.Status != "" {
		args = append(args, string(filter.Status))
		conds = append(conds, fmt.Sprintf("i.status = $%d", len(args)))
	}
	if q := strings.TrimSpace(filter.Query); q != "" {
		args = append(args, "%"+q+"%")
		conds = append(conds, fmt.Sprintf(
			"(i.title ILIKE $%d OR i.description ILIKE $%d OR COALESCE(a.name, '') ILIKE $%d OR COALESCE(a.label, '') ILIKE $%d)",
			len(args), len(args), len(args), len(args),
		))
	}
	where := "WHERE " + strings.Join(conds, " AND ")
	return r.queryIssues(ctx, where, args, issueOrderDefault)
}

func (r *FormRepository) ListIssuesByForms(ctx context.Context, formIDs []uuid.UUID, statuses []form.IssueStatus) ([]*form.Issue, error) {
	var conds []string
	var args []any
	if len(formIDs) > 0 {
		args = append(args, formIDs)
		conds = append(conds, fmt.Sprintf("i.form_id = ANY($%d)", len(args)))
	}
	if len(statuses) > 0 {
		raw := make([]string, 0, len(statuses))
		for _, s := range statuses {
			raw = append(raw, string(s))
		}
		args = append(args, raw)
		conds = append(conds, fmt.Sprintf("i.status = ANY($%d)", len(args)))
	}
	where := ""
	if len(conds) > 0 {
		where = "WHERE " + strings.Join(conds, " AND ")
	}
	return r.queryIssues(ctx, where, args, issueOrderByForm)
}

// ListReviewQueue 列出收集中表单里已提交、尚未确认的完全/部分整改，最早提交的排在前面。
func (r *FormRepository) ListReviewQueue(ctx context.Context) ([]*form.Issue, error) {
	return r.ListReviewQueueScoped(ctx, nil)
}

// ListReviewQueueScoped 按管理员管理范围列出待复核问题（scopedAdminID 为 nil 时返回全系统）。
func (r *FormRepository) ListReviewQueueScoped(ctx context.Context, scopedAdminID *uuid.UUID) ([]*form.Issue, error) {
	if scopedAdminID == nil {
		return r.queryIssues(ctx, `
			WHERE f.status = 'open'
			  AND f.kind = 'rectification'
			  AND i.status IN ('partial', 'rectified')
			  AND rec.submitted_at IS NOT NULL
			  AND rec.reviewed_at IS NULL`, nil, issueOrderSubmitted)
	}
	return r.queryIssues(ctx, `
		WHERE f.status = 'open'
		  AND f.kind = 'rectification'
		  AND i.status IN ('partial', 'rectified')
		  AND rec.submitted_at IS NOT NULL
		  AND rec.reviewed_at IS NULL
		  AND (
		      f.created_by = $1
		      OR (f.parent_project_id IS NOT NULL AND (EXISTS (SELECT 1 FROM project_admins pa WHERE pa.project_id = f.parent_project_id AND pa.admin_id = $1) OR EXISTS (SELECT 1 FROM forms pf WHERE pf.id = f.parent_project_id AND pf.created_by = $1)))
		      OR EXISTS (
		          SELECT 1
		          FROM assignees ma
		          JOIN admins m ON m.role = 'member'
		          WHERE ma.form_id = f.id
		            AND (m.created_by = $1 OR EXISTS (SELECT 1 FROM admin_managed_members amm WHERE amm.admin_id = $1 AND amm.member_id = m.id))
		            AND (ma.user_id = m.id OR (ma.user_id IS NULL AND BTRIM(ma.name) <> '' AND BTRIM(ma.name) = BTRIM(m.display_name)))
		      )
		  )`, []any{*scopedAdminID}, issueOrderSubmitted)
}

// SetIssueDueAt 写入或清空单独设置的整改期限。
func (r *FormRepository) SetIssueDueAt(ctx context.Context, formID, issueID uuid.UUID, dueAt *time.Time) (*form.Issue, error) {
	tag, err := r.pool.Exec(ctx, `UPDATE issues SET due_at = $3 WHERE form_id = $1 AND id = $2`, formID, issueID, dueAt)
	if err != nil {
		return nil, shared.Internal("更新整改期限失败", err)
	}
	if tag.RowsAffected() == 0 {
		return nil, shared.NotFound("问题项")
	}
	return r.GetIssueByID(ctx, formID, issueID)
}

// SetIssueReviewed 在行锁内校验状态后写入或清空复核确认时间。
func (r *FormRepository) SetIssueReviewed(ctx context.Context, formID, issueID uuid.UUID, reviewedAt *time.Time) (*form.Issue, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启复核确认事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var status string
	var submittedAt *time.Time
	err = tx.QueryRow(ctx, `
		SELECT i.status, rec.submitted_at
		FROM issues i
		LEFT JOIN rectifications rec ON rec.issue_id = i.id
		WHERE i.form_id = $1 AND i.id = $2
		FOR UPDATE OF i
	`, formID, issueID).Scan(&status, &submittedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("问题项")
	}
	if err != nil {
		return nil, shared.Internal("查询问题状态失败", err)
	}
	if err := form.CanConfirmReview(form.IssueStatus(status), submittedAt != nil); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE rectifications SET reviewed_at = $2 WHERE issue_id = $1`, issueID, reviewedAt); err != nil {
		return nil, shared.Internal("写入复核确认失败", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, shared.Internal("提交复核确认失败", err)
	}
	return r.GetIssueByID(ctx, formID, issueID)
}

// 问题列表排序：表单内按责任人与问题顺序；跨表单先按表单分组；待复核按提交时间。
const (
	issueOrderDefault   = `ORDER BY (i.assignee_id IS NULL) ASC, COALESCE(a.sort_order, 2147483647) ASC, i.sort_order ASC, i.created_at ASC`
	issueOrderByForm    = `ORDER BY f.updated_at DESC, f.id ASC, (i.assignee_id IS NULL) ASC, COALESCE(a.sort_order, 2147483647) ASC, i.sort_order ASC, i.created_at ASC`
	issueOrderSubmitted = `ORDER BY rec.submitted_at ASC, i.id ASC`
)

func (r *FormRepository) queryIssues(ctx context.Context, where string, args []any, orderClause string) ([]*form.Issue, error) {

	rows, err := r.pool.Query(ctx, `
		SELECT i.id, i.form_id, f.title, i.assignee_id, a.user_id, COALESCE(a.name, ''), COALESCE(a.label, ''),
		       i.title, i.description, i.status, i.sort_order, i.created_at, i.updated_at,
		       i.start_at, i.due_at, f.due_days,
		       i.created_by_role, i.warn_days_before, i.urgent_days_before, f.warn_days_before, f.urgent_days_before, i.progress_pct,
		       rec.issue_id, rec.note, rec.rejected_reason, rec.rejected_at, rec.submitted_at, rec.reviewed_at, rec.updated_at, rec.extra_payload
		FROM issues i
		JOIN forms f ON f.id = i.form_id
		LEFT JOIN assignees a ON a.id = i.assignee_id
		LEFT JOIN rectifications rec ON rec.issue_id = i.id
		`+where+`
		`+orderClause, args...)
	if err != nil {
		return nil, shared.Internal("查询问题列表失败", err)
	}
	defer rows.Close()

	var result []*form.Issue
	var issueIDs []uuid.UUID
	byID := make(map[uuid.UUID]*form.Issue)
	for rows.Next() {
		var iss form.Issue
		var status string
		var recIssueID *uuid.UUID
		var recNote, recRejectedReason *string
		var recRejectedAt, recSubmittedAt, recReviewedAt, recUpdatedAt *time.Time
		var recExtra []byte
		var dueOverride *time.Time
		var formDueDays, formWarnDays, formUrgentDays int
		if err := rows.Scan(
			&iss.ID, &iss.FormID, &iss.FormTitle, &iss.AssigneeID, &iss.AssigneeUserID, &iss.AssigneeName, &iss.AssigneeLabel,
			&iss.Title, &iss.Description, &status, &iss.SortOrder, &iss.CreatedAt, &iss.UpdatedAt,
			&iss.StartAt, &dueOverride, &formDueDays,
			&iss.CreatedByRole, &iss.WarnDaysBefore, &iss.UrgentDaysBefore, &formWarnDays, &formUrgentDays, &iss.ProgressPct,
			&recIssueID, &recNote, &recRejectedReason, &recRejectedAt, &recSubmittedAt, &recReviewedAt, &recUpdatedAt, &recExtra,
		); err != nil {
			return nil, shared.Internal("读取问题列表失败", err)
		}
		iss.Status = form.IssueStatus(status)
		iss.DueAt = form.EffectiveDueAt(iss.CreatedAt, formDueDays, dueOverride)
		iss.DueOverridden = dueOverride != nil
		if iss.WarnDaysBefore != nil {
			iss.EffectiveWarnDays = *iss.WarnDaysBefore
		} else {
			iss.EffectiveWarnDays = formWarnDays
		}
		if iss.UrgentDaysBefore != nil {
			iss.EffectiveUrgentDays = *iss.UrgentDaysBefore
		} else {
			iss.EffectiveUrgentDays = formUrgentDays
		}
		iss.OriginalPhotos = []form.PhotoRef{}
		if recIssueID != nil {
			rec := &form.Rectification{
				IssueID:        *recIssueID,
				Note:           derefString(recNote),
				RejectedReason: derefString(recRejectedReason),
				RejectedAt:     recRejectedAt,
				SubmittedAt:    recSubmittedAt,
				ReviewedAt:     recReviewedAt,
				ExtraPayload:   recExtra,
				Photos:         []form.PhotoRef{},
			}
			if recUpdatedAt != nil {
				rec.UpdatedAt = *recUpdatedAt
			}
			iss.Rectification = rec
		}
		result = append(result, &iss)
		issueIDs = append(issueIDs, iss.ID)
		byID[iss.ID] = &iss
	}
	if err := rows.Err(); err != nil {
		return nil, shared.Internal("遍历问题列表失败", err)
	}
	if len(issueIDs) == 0 {
		return result, nil
	}

	// 批量回填问题原图
	origRows, err := r.pool.Query(ctx, `
		SELECT ip.issue_id, ip.media_id, ip.sort_order, m.width, m.height
		FROM issue_photos ip
		JOIN media_files m ON m.id = ip.media_id
		WHERE ip.issue_id = ANY($1)
		ORDER BY ip.sort_order ASC
	`, issueIDs)
	if err != nil {
		return nil, shared.Internal("加载问题原图失败", err)
	}
	for origRows.Next() {
		var issueID uuid.UUID
		var ref form.PhotoRef
		if err := origRows.Scan(&issueID, &ref.MediaID, &ref.SortOrder, &ref.Width, &ref.Height); err != nil {
			origRows.Close()
			return nil, shared.Internal("读取问题原图失败", err)
		}
		if iss, ok := byID[issueID]; ok {
			iss.OriginalPhotos = append(iss.OriginalPhotos, ref)
		}
	}
	origRows.Close()

	// 批量回填整改照片
	recRows, err := r.pool.Query(ctx, `
		SELECT rp.issue_id, rp.media_id, rp.sort_order, m.width, m.height
		FROM rectification_photos rp
		JOIN media_files m ON m.id = rp.media_id
		WHERE rp.issue_id = ANY($1)
		ORDER BY rp.sort_order ASC
	`, issueIDs)
	if err != nil {
		return nil, shared.Internal("加载整改照片失败", err)
	}
	for recRows.Next() {
		var issueID uuid.UUID
		var ref form.PhotoRef
		if err := recRows.Scan(&issueID, &ref.MediaID, &ref.SortOrder, &ref.Width, &ref.Height); err != nil {
			recRows.Close()
			return nil, shared.Internal("读取整改照片失败", err)
		}
		if iss, ok := byID[issueID]; ok && iss.Rectification != nil {
			iss.Rectification.Photos = append(iss.Rectification.Photos, ref)
		}
	}
	recRows.Close()

	return result, nil
}

func (r *FormRepository) UpdateIssue(ctx context.Context, issue *form.Issue, photoIDs []uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启更新问题事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	tag, err := tx.Exec(ctx, `
		UPDATE issues
		SET assignee_id = $3, title = $4, description = $5,
		    start_at = $6, due_at = $7, warn_days_before = $8, urgent_days_before = $9,
		    updated_at = $10
		WHERE form_id = $1 AND id = $2
	`, issue.FormID, issue.ID, issue.AssigneeID, issue.Title, issue.Description,
		issue.StartAt, issue.DueAt, issue.WarnDaysBefore, issue.UrgentDaysBefore,
		issue.UpdatedAt)
	if err != nil {
		return shared.Internal("更新问题失败", err)
	}
	if tag.RowsAffected() == 0 {
		return shared.NotFound("问题项")
	}

	if _, err := tx.Exec(ctx, `DELETE FROM issue_photos WHERE issue_id = $1`, issue.ID); err != nil {
		return shared.Internal("清理旧问题原图关联失败", err)
	}
	for idx, mediaID := range photoIDs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO issue_photos (issue_id, media_id, sort_order) VALUES ($1, $2, $3)
		`, issue.ID, mediaID, idx); err != nil {
			return shared.Internal("写入问题原图关联失败", err)
		}
	}

	_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, issue.FormID, issue.UpdatedAt)

	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交更新问题失败", err)
	}
	return nil
}

// ClaimIssue 原子认领未指派问题，避免多人并发抢领覆盖。
func (r *FormRepository) ClaimIssue(ctx context.Context, formID, issueID, assigneeID uuid.UUID, claimedAt time.Time) (*form.Issue, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启认领问题事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	tag, err := tx.Exec(ctx, `
		UPDATE issues SET assignee_id = $3, updated_at = $4
		WHERE form_id = $1 AND id = $2 AND assignee_id IS NULL
	`, formID, issueID, assigneeID, claimedAt)
	if err != nil {
		return nil, shared.Internal("认领问题失败", err)
	}
	if tag.RowsAffected() == 0 {
		var exists bool
		if qErr := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM issues WHERE form_id = $1 AND id = $2)`, formID, issueID).Scan(&exists); qErr != nil {
			return nil, shared.Internal("检查问题状态失败", qErr)
		}
		if !exists {
			return nil, shared.NotFound("问题项")
		}
		return nil, shared.Conflict("该问题已被认领或已指派给他人")
	}

	idCopy := assigneeID
	if err := insertIssueEvent(ctx, tx, formID, issueID, &idCopy, "claimed", "", claimedAt); err != nil {
		return nil, err
	}
	_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, formID, claimedAt)

	if err := tx.Commit(ctx); err != nil {
		return nil, shared.Internal("提交认领事务失败", err)
	}
	return r.GetIssueByID(ctx, formID, issueID)
}

func (r *FormRepository) DeleteIssue(ctx context.Context, formID, issueID uuid.UUID) error {
	tag, err := r.pool.Exec(ctx, `DELETE FROM issues WHERE form_id = $1 AND id = $2`, formID, issueID)
	if err != nil {
		return shared.Internal("删除问题失败", err)
	}
	if tag.RowsAffected() == 0 {
		return shared.NotFound("问题项")
	}
	return nil
}

func (r *FormRepository) UpsertRectification(
	ctx context.Context,
	formID, issueID uuid.UUID,
	status form.IssueStatus,
	note string,
	photoIDs []uuid.UUID,
	submittedAt time.Time,
) (*form.Issue, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启提交整改事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var assigneeID *uuid.UUID
	err = tx.QueryRow(ctx, `
		UPDATE issues SET status = $3, updated_at = $4
		WHERE form_id = $1 AND id = $2
		RETURNING assignee_id
	`, formID, issueID, string(status), submittedAt).Scan(&assigneeID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("问题项")
	}
	if err != nil {
		return nil, shared.Internal("更新问题整改状态失败", err)
	}

	// 重新提交时覆盖当前整改反馈并清空退回原因
	_, err = tx.Exec(ctx, `
		INSERT INTO rectifications (issue_id, note, rejected_reason, rejected_at, submitted_at, updated_at)
		VALUES ($1, $2, '', NULL, $3, $3)
		ON CONFLICT (issue_id) DO UPDATE SET
			note = EXCLUDED.note,
			rejected_reason = '',
			rejected_at = NULL,
			submitted_at = EXCLUDED.submitted_at,
			reviewed_at = NULL,
			updated_at = EXCLUDED.updated_at
	`, issueID, note, submittedAt)
	if err != nil {
		return nil, shared.Internal("写入整改反馈失败", err)
	}

	if _, err := tx.Exec(ctx, `DELETE FROM rectification_photos WHERE issue_id = $1`, issueID); err != nil {
		return nil, shared.Internal("更新整改照片关联失败", err)
	}
	for idx, mediaID := range photoIDs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO rectification_photos (issue_id, media_id, sort_order) VALUES ($1, $2, $3)
		`, issueID, mediaID, idx); err != nil {
			return nil, shared.Internal("关联整改照片失败", err)
		}
	}

	if err := insertIssueEvent(ctx, tx, formID, issueID, assigneeID, string(status), note, submittedAt); err != nil {
		return nil, err
	}
	_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, formID, submittedAt)

	if err := tx.Commit(ctx); err != nil {
		return nil, shared.Internal("提交整改失败", err)
	}
	return r.GetIssueByID(ctx, formID, issueID)
}

func (r *FormRepository) RejectRectification(ctx context.Context, formID, issueID uuid.UUID, reason string, rejectedAt time.Time) (*form.Issue, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启退回整改事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var currentStatus string
	var assigneeID *uuid.UUID
	err = tx.QueryRow(ctx, `
		SELECT status, assignee_id FROM issues WHERE form_id = $1 AND id = $2 FOR UPDATE
	`, formID, issueID).Scan(&currentStatus, &assigneeID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("问题项")
	}
	if err != nil {
		return nil, shared.Internal("查询问题状态失败", err)
	}
	st := form.IssueStatus(currentStatus)
	if st != form.IssueStatusRectified && st != form.IssueStatusPartial {
		return nil, shared.Conflict("仅完全整改或部分整改状态的问题支持退回重改")
	}

	if _, err := tx.Exec(ctx, `
		UPDATE issues SET status = 'rejected', updated_at = $3 WHERE form_id = $1 AND id = $2
	`, formID, issueID, rejectedAt); err != nil {
		return nil, shared.Internal("更新问题退回状态失败", err)
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO rectifications (issue_id, note, rejected_reason, rejected_at, updated_at)
		VALUES ($1, '', $2, $3, $3)
		ON CONFLICT (issue_id) DO UPDATE SET
			rejected_reason = EXCLUDED.rejected_reason,
			rejected_at = EXCLUDED.rejected_at,
			updated_at = EXCLUDED.updated_at
	`, issueID, reason, rejectedAt); err != nil {
		return nil, shared.Internal("写入退回原因失败", err)
	}

	if err := insertIssueEvent(ctx, tx, formID, issueID, assigneeID, "rejected", reason, rejectedAt); err != nil {
		return nil, err
	}
	_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, formID, rejectedAt)

	if err := tx.Commit(ctx); err != nil {
		return nil, shared.Internal("提交退回操作失败", err)
	}
	return r.GetIssueByID(ctx, formID, issueID)
}

func (r *FormRepository) UpdateSelfReportSubmission(
	ctx context.Context,
	formID, issueID uuid.UUID,
	title, description string,
	origPhotoIDs []uuid.UUID,
	status form.IssueStatus,
	note string,
	recPhotoIDs []uuid.UUID,
	submittedAt time.Time,
) (*form.Issue, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启修改整改事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var assigneeID *uuid.UUID
	err = tx.QueryRow(ctx, `
		UPDATE issues SET title = $3, description = $4, status = $5, updated_at = $6
		WHERE form_id = $1 AND id = $2
		RETURNING assignee_id
	`, formID, issueID, title, description, string(status), submittedAt).Scan(&assigneeID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("问题项")
	}
	if err != nil {
		return nil, shared.Internal("更新整改记录失败", err)
	}

	if _, err := tx.Exec(ctx, `DELETE FROM issue_photos WHERE issue_id = $1`, issueID); err != nil {
		return nil, shared.Internal("清理旧现场照片失败", err)
	}
	for idx, mediaID := range origPhotoIDs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO issue_photos (issue_id, media_id, sort_order) VALUES ($1, $2, $3)
		`, issueID, mediaID, idx); err != nil {
			return nil, shared.Internal("写入现场照片失败", err)
		}
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO rectifications (issue_id, note, rejected_reason, rejected_at, submitted_at, updated_at)
		VALUES ($1, $2, '', NULL, $3, $3)
		ON CONFLICT (issue_id) DO UPDATE SET
			note = EXCLUDED.note,
			rejected_reason = '',
			rejected_at = NULL,
			submitted_at = EXCLUDED.submitted_at,
			reviewed_at = NULL,
			updated_at = EXCLUDED.updated_at
	`, issueID, note, submittedAt)
	if err != nil {
		return nil, shared.Internal("写入整改反馈失败", err)
	}

	if _, err := tx.Exec(ctx, `DELETE FROM rectification_photos WHERE issue_id = $1`, issueID); err != nil {
		return nil, shared.Internal("更新整改照片失败", err)
	}
	for idx, mediaID := range recPhotoIDs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO rectification_photos (issue_id, media_id, sort_order) VALUES ($1, $2, $3)
		`, issueID, mediaID, idx); err != nil {
			return nil, shared.Internal("关联整改照片失败", err)
		}
	}

	if err := insertIssueEvent(ctx, tx, formID, issueID, assigneeID, string(status), note, submittedAt); err != nil {
		return nil, err
	}
	_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, formID, submittedAt)

	if err := tx.Commit(ctx); err != nil {
		return nil, shared.Internal("提交修改整改失败", err)
	}
	return r.GetIssueByID(ctx, formID, issueID)
}

func (r *FormRepository) CreateSelfReportSubmissions(ctx context.Context, formID uuid.UUID, items []form.SelfReportRecord) ([]*form.Issue, error) {
	if len(items) == 0 {
		return []*form.Issue{}, nil
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启自主填报事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	maxOrderByAssignee := make(map[uuid.UUID]int)
	createdIDs := make([]uuid.UUID, 0, len(items))
	var latest time.Time

	for _, rec := range items {
		iss := rec.Issue
		if iss.Status != form.IssueStatusPartial {
			iss.Status = form.IssueStatusRectified
		}
		key := assigneeBucketKey(iss.AssigneeID)
		curMax, ok := maxOrderByAssignee[key]
		if !ok {
			curMax, err = queryMaxIssueOrder(ctx, tx, formID, iss.AssigneeID)
			if err != nil {
				return nil, err
			}
		}
		curMax++
		maxOrderByAssignee[key] = curMax
		iss.SortOrder = curMax

		if _, err := tx.Exec(ctx, `
			INSERT INTO issues (id, form_id, assignee_id, title, description, status, sort_order, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		`, iss.ID, formID, iss.AssigneeID, iss.Title, iss.Description, string(iss.Status), iss.SortOrder, iss.CreatedAt, iss.UpdatedAt); err != nil {
			return nil, shared.Internal("创建整改项失败", err)
		}

		for idx, mediaID := range rec.OriginalPhotoIDs {
			if _, err := tx.Exec(ctx, `
				INSERT INTO issue_photos (issue_id, media_id, sort_order) VALUES ($1, $2, $3)
			`, iss.ID, mediaID, idx); err != nil {
				return nil, shared.Internal("关联现场照片失败", err)
			}
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO rectifications (issue_id, note, rejected_reason, rejected_at, submitted_at, updated_at)
			VALUES ($1, $2, '', NULL, $3, $3)
		`, iss.ID, rec.Note, rec.SubmittedAt); err != nil {
			return nil, shared.Internal("写入整改反馈失败", err)
		}

		for idx, mediaID := range rec.RectificationPhotoIDs {
			if _, err := tx.Exec(ctx, `
				INSERT INTO rectification_photos (issue_id, media_id, sort_order) VALUES ($1, $2, $3)
			`, iss.ID, mediaID, idx); err != nil {
				return nil, shared.Internal("关联整改后照片失败", err)
			}
		}

		if err := insertIssueEvent(ctx, tx, formID, iss.ID, iss.AssigneeID, "created", "", iss.CreatedAt); err != nil {
			return nil, err
		}
		if err := insertIssueEvent(ctx, tx, formID, iss.ID, iss.AssigneeID, string(iss.Status), rec.Note, rec.SubmittedAt); err != nil {
			return nil, err
		}

		createdIDs = append(createdIDs, iss.ID)
		if rec.SubmittedAt.After(latest) {
			latest = rec.SubmittedAt
		}
	}

	if !latest.IsZero() {
		_, _ = tx.Exec(ctx, `UPDATE forms SET updated_at = $2 WHERE id = $1`, formID, latest)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, shared.Internal("提交整改单失败", err)
	}

	out := make([]*form.Issue, 0, len(createdIDs))
	for _, id := range createdIDs {
		iss, err := r.GetIssueByID(ctx, formID, id)
		if err != nil {
			return nil, err
		}
		out = append(out, iss)
	}
	return out, nil
}

func derefString(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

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
	_, err := r.pool.Exec(ctx, `
		INSERT INTO forms (
			id, kind, collection_mode, title, description, status,
			require_rectification_note, max_items_per_assignee, max_photos_per_field,
			share_token, passcode_hash, created_by, created_at, updated_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
	`, f.ID, string(f.Kind), string(f.CollectionMode), f.Title, f.Description, string(f.Status),
		f.RequireRectificationNote, f.MaxItemsPerAssignee, f.EffectiveMaxPhotos(),
		f.ShareToken, f.PasscodeHash, f.CreatedBy, f.CreatedAt, f.UpdatedAt)
	if err != nil {
		if isUniqueViolation(err) {
			return shared.Conflict("分享令牌冲突，请重试")
		}
		return shared.Internal("创建表单失败", err)
	}
	return nil
}

func (r *FormRepository) GetFormByID(ctx context.Context, id uuid.UUID) (*form.Form, error) {
	return r.getForm(ctx, `WHERE id = $1`, id)
}

func (r *FormRepository) GetFormByShareToken(ctx context.Context, token string) (*form.Form, error) {
	return r.getForm(ctx, `WHERE share_token = $1`, token)
}

func (r *FormRepository) getForm(ctx context.Context, where string, arg any) (*form.Form, error) {
	var f form.Form
	var kind, collectionMode, status string
	err := r.pool.QueryRow(ctx, `
		SELECT id, kind, collection_mode, title, description, status,
		       require_rectification_note, max_items_per_assignee, max_photos_per_field,
		       share_token, passcode_hash, created_by, created_at, updated_at
		FROM forms `+where, arg).Scan(
		&f.ID, &kind, &collectionMode, &f.Title, &f.Description, &status,
		&f.RequireRectificationNote, &f.MaxItemsPerAssignee, &f.MaxPhotosPerField,
		&f.ShareToken, &f.PasscodeHash,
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
	if filter.Status != "" {
		args = append(args, string(filter.Status))
		conds = append(conds, fmt.Sprintf("f.status = $%d", len(args)))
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
		       f.require_rectification_note, f.max_items_per_assignee, f.max_photos_per_field,
		       f.share_token, f.passcode_hash, f.created_by, f.created_at, f.updated_at,
		       COALESCE(a.cnt, 0) AS assignee_count,
		       COALESCE(i.submitted_assignee_cnt, 0) AS submitted_assignee_cnt,
		       COALESCE(i.pending_cnt, 0) AS pending_cnt,
		       COALESCE(i.rectified_cnt, 0) AS rectified_cnt,
		       COALESCE(i.rejected_cnt, 0) AS rejected_cnt,
		       i.latest_submitted_at
		FROM forms f
		LEFT JOIN (
			SELECT form_id, COUNT(*) AS cnt FROM assignees GROUP BY form_id
		) a ON a.form_id = f.id
		LEFT JOIN (
			SELECT iss.form_id,
			       COUNT(DISTINCT iss.assignee_id) FILTER (WHERE iss.status IN ('rectified', 'rejected')) AS submitted_assignee_cnt,
			       COUNT(*) FILTER (WHERE iss.status = 'pending') AS pending_cnt,
			       COUNT(*) FILTER (WHERE iss.status = 'rectified') AS rectified_cnt,
			       COUNT(*) FILTER (WHERE iss.status = 'rejected') AS rejected_cnt,
			       MAX(rec.submitted_at) AS latest_submitted_at
			FROM issues iss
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
		var assigneeCount, submittedAssigneeCount, pending, rectified, rejected int
		var latestSubmitted *time.Time
		if err := rows.Scan(
			&f.ID, &kind, &collectionMode, &f.Title, &f.Description, &status,
			&f.RequireRectificationNote, &f.MaxItemsPerAssignee, &f.MaxPhotosPerField,
			&f.ShareToken, &f.PasscodeHash, &f.CreatedBy, &f.CreatedAt, &f.UpdatedAt,
			&assigneeCount, &submittedAssigneeCount, &pending, &rectified, &rejected, &latestSubmitted,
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
			Progress:               form.ComputeProgress(pending, rectified, rejected),
			LatestSubmittedAt:      latestSubmitted,
		})
	}
	return result, rows.Err()
}

func (r *FormRepository) UpdateForm(ctx context.Context, f *form.Form) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE forms
		SET collection_mode = $2, title = $3, description = $4, status = $5,
		    require_rectification_note = $6, max_items_per_assignee = $7, max_photos_per_field = $8,
		    share_token = $9, passcode_hash = $10, updated_at = $11
		WHERE id = $1
	`, f.ID, string(f.CollectionMode), f.Title, f.Description, string(f.Status),
		f.RequireRectificationNote, f.MaxItemsPerAssignee, f.EffectiveMaxPhotos(),
		f.ShareToken, f.PasscodeHash, f.UpdatedAt)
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

func (r *FormRepository) CreateAssignee(ctx context.Context, a *form.Assignee) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO assignees (id, form_id, name, label, sort_order, created_at)
		VALUES ($1, $2, $3, $4, $5, $6)
	`, a.ID, a.FormID, a.Name, a.Label, a.SortOrder, a.CreatedAt)
	if err != nil {
		if isUniqueViolation(err) {
			return shared.Conflict("该表单内已存在相同姓名与标签的责任人，请添加区分标签")
		}
		return shared.Internal("添加责任人失败", err)
	}
	return nil
}

func (r *FormRepository) CreateAssigneesBatch(ctx context.Context, formID uuid.UUID, items []form.Assignee) ([]*form.Assignee, int, error) {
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
			INSERT INTO assignees (id, form_id, name, label, sort_order, created_at)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (form_id, name, label) DO NOTHING
		`, id, formID, item.Name, item.Label, maxOrder, now)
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
			Name:      item.Name,
			Label:     item.Label,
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
		SELECT id, form_id, name, label, sort_order, created_at
		FROM assignees WHERE form_id = $1 AND id = $2
	`, formID, assigneeID).Scan(&a.ID, &a.FormID, &a.Name, &a.Label, &a.SortOrder, &a.CreatedAt)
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
		SELECT id, form_id, name, label, sort_order, created_at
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
		if err := rows.Scan(&a.ID, &a.FormID, &a.Name, &a.Label, &a.SortOrder, &a.CreatedAt); err != nil {
			return nil, shared.Internal("读取责任人失败", err)
		}
		result = append(result, &a)
	}
	return result, rows.Err()
}

func (r *FormRepository) UpdateAssignee(ctx context.Context, a *form.Assignee) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE assignees SET name = $3, label = $4, sort_order = $5
		WHERE form_id = $1 AND id = $2
	`, a.FormID, a.ID, a.Name, a.Label, a.SortOrder)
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

func (r *FormRepository) ListAssigneeProgress(ctx context.Context, formID uuid.UUID) ([]*form.AssigneeProgress, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT a.id, a.form_id, a.name, a.label, a.sort_order, a.created_at,
		       COALESCE(COUNT(i.id) FILTER (WHERE i.status = 'pending'), 0) AS pending_cnt,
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
		var pending, rectified, rejected int
		var latestSubmitted *time.Time
		if err := rows.Scan(
			&a.ID, &a.FormID, &a.Name, &a.Label, &a.SortOrder, &a.CreatedAt,
			&pending, &rectified, &rejected, &latestSubmitted,
		); err != nil {
			return nil, shared.Internal("读取整改进度失败", err)
		}
		result = append(result, &form.AssigneeProgress{
			Assignee:          &a,
			Progress:          form.ComputeProgress(pending, rectified, rejected),
			LatestSubmittedAt: latestSubmitted,
		})
	}
	return result, rows.Err()
}

func (r *FormRepository) CreateIssue(ctx context.Context, issue *form.Issue, photoIDs []uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启创建问题事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var maxOrder int
	if err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(sort_order), 0) FROM issues WHERE form_id = $1 AND assignee_id = $2`, issue.FormID, issue.AssigneeID).Scan(&maxOrder); err != nil {
		return shared.Internal("计算问题排序失败", err)
	}
	issue.SortOrder = maxOrder + 1

	_, err = tx.Exec(ctx, `
		INSERT INTO issues (id, form_id, assignee_id, description, status, sort_order, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`, issue.ID, issue.FormID, issue.AssigneeID, issue.Description, string(issue.Status), issue.SortOrder, issue.CreatedAt, issue.UpdatedAt)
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
		curMax, ok := maxOrderByAssignee[iss.AssigneeID]
		if !ok {
			if err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(sort_order), 0) FROM issues WHERE form_id = $1 AND assignee_id = $2`, formID, iss.AssigneeID).Scan(&curMax); err != nil {
				return nil, shared.Internal("计算问题排序失败", err)
			}
		}
		curMax++
		maxOrderByAssignee[iss.AssigneeID] = curMax
		iss.SortOrder = curMax

		if _, err := tx.Exec(ctx, `
			INSERT INTO issues (id, form_id, assignee_id, description, status, sort_order, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		`, iss.ID, iss.FormID, iss.AssigneeID, iss.Description, string(iss.Status), iss.SortOrder, iss.CreatedAt, iss.UpdatedAt); err != nil {
			return nil, shared.Internal("批量创建问题失败", err)
		}

		for idx, mediaID := range rec.PhotoIDs {
			if _, err := tx.Exec(ctx, `
				INSERT INTO issue_photos (issue_id, media_id, sort_order) VALUES ($1, $2, $3)
			`, iss.ID, mediaID, idx); err != nil {
				return nil, shared.Internal("关联问题原图失败", err)
			}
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
	issues, err := r.queryIssues(ctx, `WHERE i.form_id = $1 AND i.id = $2`, []any{formID, issueID})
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
	if filter.AssigneeID != nil {
		args = append(args, *filter.AssigneeID)
		conds = append(conds, fmt.Sprintf("i.assignee_id = $%d", len(args)))
	}
	if filter.Status != "" {
		args = append(args, string(filter.Status))
		conds = append(conds, fmt.Sprintf("i.status = $%d", len(args)))
	}
	if q := strings.TrimSpace(filter.Query); q != "" {
		args = append(args, "%"+q+"%")
		conds = append(conds, fmt.Sprintf("(i.description ILIKE $%d OR a.name ILIKE $%d OR a.label ILIKE $%d)", len(args), len(args), len(args)))
	}
	where := "WHERE " + strings.Join(conds, " AND ")
	return r.queryIssues(ctx, where, args)
}

func (r *FormRepository) queryIssues(ctx context.Context, where string, args []any) ([]*form.Issue, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT i.id, i.form_id, i.assignee_id, a.name, a.label, i.description, i.status, i.sort_order, i.created_at, i.updated_at,
		       rec.issue_id, rec.note, rec.rejected_reason, rec.rejected_at, rec.submitted_at, rec.updated_at, rec.extra_payload
		FROM issues i
		JOIN assignees a ON a.id = i.assignee_id
		LEFT JOIN rectifications rec ON rec.issue_id = i.id
		`+where+`
		ORDER BY a.sort_order ASC, i.sort_order ASC, i.created_at ASC
	`, args...)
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
		var recRejectedAt, recSubmittedAt, recUpdatedAt *time.Time
		var recExtra []byte
		if err := rows.Scan(
			&iss.ID, &iss.FormID, &iss.AssigneeID, &iss.AssigneeName, &iss.AssigneeLabel,
			&iss.Description, &status, &iss.SortOrder, &iss.CreatedAt, &iss.UpdatedAt,
			&recIssueID, &recNote, &recRejectedReason, &recRejectedAt, &recSubmittedAt, &recUpdatedAt, &recExtra,
		); err != nil {
			return nil, shared.Internal("读取问题列表失败", err)
		}
		iss.Status = form.IssueStatus(status)
		iss.OriginalPhotos = []form.PhotoRef{}
		if recIssueID != nil {
			rec := &form.Rectification{
				IssueID:        *recIssueID,
				Note:           derefString(recNote),
				RejectedReason: derefString(recRejectedReason),
				RejectedAt:     recRejectedAt,
				SubmittedAt:    recSubmittedAt,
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
		UPDATE issues SET assignee_id = $3, description = $4, updated_at = $5
		WHERE form_id = $1 AND id = $2
	`, issue.FormID, issue.ID, issue.AssigneeID, issue.Description, issue.UpdatedAt)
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

func (r *FormRepository) UpsertRectification(ctx context.Context, formID, issueID uuid.UUID, note string, photoIDs []uuid.UUID, submittedAt time.Time) (*form.Issue, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启提交整改事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	tag, err := tx.Exec(ctx, `
		UPDATE issues SET status = 'rectified', updated_at = $3
		WHERE form_id = $1 AND id = $2
	`, formID, issueID, submittedAt)
	if err != nil {
		return nil, shared.Internal("更新问题整改状态失败", err)
	}
	if tag.RowsAffected() == 0 {
		return nil, shared.NotFound("问题项")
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
	err = tx.QueryRow(ctx, `SELECT status FROM issues WHERE form_id = $1 AND id = $2 FOR UPDATE`, formID, issueID).Scan(&currentStatus)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("问题项")
	}
	if err != nil {
		return nil, shared.Internal("查询问题状态失败", err)
	}
	if form.IssueStatus(currentStatus) != form.IssueStatusRectified {
		return nil, shared.Conflict("仅已整改状态的问题支持退回重改")
	}

	if _, err := tx.Exec(ctx, `
		UPDATE issues SET status = 'rejected', updated_at = $3 WHERE form_id = $1 AND id = $2
	`, formID, issueID, rejectedAt); err != nil {
		return nil, shared.Internal("更新问题退回状态失败", err)
	}

	if _, err := tx.Exec(ctx, `
		UPDATE rectifications SET rejected_reason = $2, rejected_at = $3, updated_at = $3 WHERE issue_id = $1
	`, issueID, reason, rejectedAt); err != nil {
		return nil, shared.Internal("写入退回原因失败", err)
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
	description string,
	origPhotoIDs []uuid.UUID,
	note string,
	recPhotoIDs []uuid.UUID,
	submittedAt time.Time,
) (*form.Issue, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, shared.Internal("开启修改整改事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	tag, err := tx.Exec(ctx, `
		UPDATE issues SET description = $3, status = 'rectified', updated_at = $4
		WHERE form_id = $1 AND id = $2
	`, formID, issueID, description, submittedAt)
	if err != nil {
		return nil, shared.Internal("更新整改记录失败", err)
	}
	if tag.RowsAffected() == 0 {
		return nil, shared.NotFound("问题项")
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
		curMax, ok := maxOrderByAssignee[iss.AssigneeID]
		if !ok {
			if err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(sort_order), 0) FROM issues WHERE form_id = $1 AND assignee_id = $2`, formID, iss.AssigneeID).Scan(&curMax); err != nil {
				return nil, shared.Internal("计算整改项排序失败", err)
			}
		}
		curMax++
		maxOrderByAssignee[iss.AssigneeID] = curMax
		iss.SortOrder = curMax

		if _, err := tx.Exec(ctx, `
			INSERT INTO issues (id, form_id, assignee_id, description, status, sort_order, created_at, updated_at)
			VALUES ($1, $2, $3, $4, 'rectified', $5, $6, $7)
		`, iss.ID, formID, iss.AssigneeID, iss.Description, iss.SortOrder, iss.CreatedAt, iss.UpdatedAt); err != nil {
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

	// 按创建顺序回读完整视图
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

func (r *FormRepository) GetFormProgress(ctx context.Context, formID uuid.UUID) (form.Progress, error) {
	var pending, rectified, rejected int
	err := r.pool.QueryRow(ctx, `
		SELECT COALESCE(COUNT(*) FILTER (WHERE status = 'pending'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE status = 'rectified'), 0),
		       COALESCE(COUNT(*) FILTER (WHERE status = 'rejected'), 0)
		FROM issues WHERE form_id = $1
	`, formID).Scan(&pending, &rectified, &rejected)
	if err != nil {
		return form.Progress{}, shared.Internal("汇总表单进度失败", err)
	}
	return form.ComputeProgress(pending, rectified, rejected), nil
}

func (r *FormRepository) CountTodaySubmitted(ctx context.Context, formID uuid.UUID, since time.Time) (int, error) {
	var cnt int
	err := r.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM issues i
		JOIN rectifications rec ON rec.issue_id = i.id
		WHERE i.form_id = $1 AND rec.submitted_at >= $2
	`, formID, since).Scan(&cnt)
	if err != nil {
		return 0, shared.Internal("统计今日新增整改失败", err)
	}
	return cnt, nil
}

func (r *FormRepository) ListRecentActivity(ctx context.Context, formID uuid.UUID, limit int) ([]form.ActivityEvent, error) {
	if limit <= 0 {
		limit = 10
	}
	rows, err := r.pool.Query(ctx, `
		SELECT kind, issue_id, assignee_id, assignee_name, assignee_label, description, reason, occurred_at
		FROM (
			SELECT 'submitted' AS kind,
			       i.id AS issue_id,
			       i.assignee_id,
			       a.name AS assignee_name,
			       a.label AS assignee_label,
			       i.description,
			       '' AS reason,
			       rec.submitted_at AS occurred_at
			FROM issues i
			JOIN assignees a ON a.id = i.assignee_id
			JOIN rectifications rec ON rec.issue_id = i.id
			WHERE i.form_id = $1 AND rec.submitted_at IS NOT NULL
			UNION ALL
			SELECT 'rejected' AS kind,
			       i.id AS issue_id,
			       i.assignee_id,
			       a.name AS assignee_name,
			       a.label AS assignee_label,
			       i.description,
			       rec.rejected_reason AS reason,
			       rec.rejected_at AS occurred_at
			FROM issues i
			JOIN assignees a ON a.id = i.assignee_id
			JOIN rectifications rec ON rec.issue_id = i.id
			WHERE i.form_id = $1 AND rec.rejected_at IS NOT NULL
		) ev
		ORDER BY occurred_at DESC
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
			&ev.AssigneeLabel, &ev.Description, &ev.Reason, &ev.OccurredAt,
		); err != nil {
			return nil, shared.Internal("读取最近动态失败", err)
		}
		events = append(events, ev)
	}
	return events, rows.Err()
}

func derefString(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

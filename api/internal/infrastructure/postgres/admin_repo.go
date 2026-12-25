package postgres

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/shared"
)

// AdminRepository 基于 PostgreSQL 的管理员与会话仓储实现。
type AdminRepository struct {
	pool *pgxpool.Pool
}

func NewAdminRepository(pool *pgxpool.Pool) *AdminRepository {
	return &AdminRepository{pool: pool}
}

func (r *AdminRepository) Create(ctx context.Context, a *admin.Admin) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO admins (id, username, display_name, department, phone, pin_code, password_hash, role, disabled, created_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
	`, a.ID, a.Username, a.DisplayName, a.Department, a.Phone, a.PinCode, a.PasswordHash, string(a.Role), a.Disabled, a.CreatedBy, a.CreatedAt, a.UpdatedAt)
	if err != nil {
		if isUniqueConstraintViolation(err, "idx_admins_phone_unique") {
			return shared.Conflict("该手机号已绑定其他账号")
		}
		if isUniqueViolation(err) {
			return shared.Conflict("用户名已存在")
		}
		return shared.Internal("创建账号失败", err)
	}
	return nil
}

func (r *AdminRepository) GetByID(ctx context.Context, id uuid.UUID) (*admin.Admin, error) {
	var a admin.Admin
	var role string
	err := r.pool.QueryRow(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, share_form_id, created_by, created_at, updated_at
		FROM admins WHERE id = $1
	`, id).Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("账号")
	}
	if err != nil {
		return nil, shared.Internal("查询账号失败", err)
	}
	a.Role = admin.Role(role)
	return &a, nil
}

func (r *AdminRepository) GetByShareFormID(ctx context.Context, formID uuid.UUID) (*admin.Admin, error) {
	var a admin.Admin
	var role string
	err := r.pool.QueryRow(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, share_form_id, created_by, created_at, updated_at
		FROM admins WHERE share_form_id = $1
		LIMIT 1
	`, formID).Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("管理员")
	}
	if err != nil {
		return nil, shared.Internal("按分享空间查询管理员失败", err)
	}
	a.Role = admin.Role(role)
	return &a, nil
}

func (r *AdminRepository) SetShareFormID(ctx context.Context, adminID, formID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `UPDATE admins SET share_form_id = $2, updated_at = NOW() WHERE id = $1`, adminID, formID)
	if err != nil {
		return shared.Internal("绑定管理员分享空间失败", err)
	}
	return nil
}

func (r *AdminRepository) GetByUsername(ctx context.Context, username string) (*admin.Admin, error) {
	var a admin.Admin
	var role string
	err := r.pool.QueryRow(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, share_form_id, created_by, created_at, updated_at
		FROM admins WHERE username = $1
	`, username).Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("账号")
	}
	if err != nil {
		return nil, shared.Internal("查询账号失败", err)
	}
	a.Role = admin.Role(role)
	return &a, nil
}

func (r *AdminRepository) GetByUsernameOrPhone(ctx context.Context, identifier string) (*admin.Admin, error) {
	idStr := strings.TrimSpace(identifier)
	var a admin.Admin
	var role string
	err := r.pool.QueryRow(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, share_form_id, created_by, created_at, updated_at
		FROM admins
		WHERE username = $1 OR (phone <> '' AND phone = $1)
		ORDER BY (phone <> '' AND phone = $1) DESC, (username = $1) DESC, created_at ASC
		LIMIT 1
	`, idStr).Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("账号")
	}
	if err != nil {
		return nil, shared.Internal("查询账号失败", err)
	}
	a.Role = admin.Role(role)
	return &a, nil
}

func (r *AdminRepository) GetByPhone(ctx context.Context, phone string) (*admin.Admin, error) {
	trimmed := strings.TrimSpace(phone)
	if trimmed == "" {
		return nil, shared.NotFound("账号")
	}
	var a admin.Admin
	var role string
	err := r.pool.QueryRow(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, share_form_id, created_by, created_at, updated_at
		FROM admins
		WHERE phone <> '' AND phone = $1
		LIMIT 1
	`, trimmed).Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("账号")
	}
	if err != nil {
		return nil, shared.Internal("查询手机号账号失败", err)
	}
	a.Role = admin.Role(role)
	return &a, nil
}

func (r *AdminRepository) GetMemberByDisplayName(ctx context.Context, displayName string) (*admin.Admin, error) {
	trimmed := strings.TrimSpace(displayName)
	if trimmed == "" {
		return nil, shared.NotFound("账号")
	}
	var a admin.Admin
	var role string
	err := r.pool.QueryRow(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, share_form_id, created_by, created_at, updated_at
		FROM admins
		WHERE role = 'member' AND BTRIM(display_name) = $1
		ORDER BY created_at ASC
		LIMIT 1
	`, trimmed).Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("账号")
	}
	if err != nil {
		return nil, shared.Internal("按姓名查询普通用户失败", err)
	}
	a.Role = admin.Role(role)
	return &a, nil
}

func (r *AdminRepository) ExistsMemberByDisplayName(ctx context.Context, displayName string, excludeID *uuid.UUID) (bool, error) {
	trimmed := strings.TrimSpace(displayName)
	if trimmed == "" {
		return false, nil
	}
	var exists bool
	err := r.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM admins
			WHERE role = 'member'
			  AND BTRIM(display_name) = $1
			  AND ($2::uuid IS NULL OR id <> $2)
		)
	`, trimmed, excludeID).Scan(&exists)
	if err != nil {
		return false, shared.Internal("校验普通用户重名失败", err)
	}
	return exists, nil
}

func (r *AdminRepository) BindAssigneesByDisplayName(ctx context.Context, userID uuid.UUID, displayName string) error {
	trimmed := strings.TrimSpace(displayName)
	if trimmed == "" {
		return nil
	}
	_, err := r.pool.Exec(ctx, `
		UPDATE assignees
		SET user_id = $1
		WHERE user_id IS NULL
		  AND BTRIM(name) = $2
	`, userID, trimmed)
	if err != nil {
		return shared.Internal("按姓名关联历史成员记录失败", err)
	}
	return nil
}

func (r *AdminRepository) List(ctx context.Context) ([]*admin.Admin, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, share_form_id, created_by, created_at, updated_at
		FROM admins ORDER BY created_at ASC
	`)
	if err != nil {
		return nil, shared.Internal("查询账号列表失败", err)
	}
	defer rows.Close()

	var result []*admin.Admin
	for rows.Next() {
		var a admin.Admin
		var role string
		if err := rows.Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, shared.Internal("读取账号列表失败", err)
		}
		a.Role = admin.Role(role)
		result = append(result, &a)
	}
	return result, rows.Err()
}

func (r *AdminRepository) ListAdminAccounts(ctx context.Context) ([]*admin.Admin, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, share_form_id, created_by, created_at, updated_at
		FROM admins
		WHERE role IN ('super_admin', 'admin')
		ORDER BY (role = 'super_admin') DESC, created_at ASC
	`)
	if err != nil {
		return nil, shared.Internal("查询管理员列表失败", err)
	}
	defer rows.Close()

	var result []*admin.Admin
	for rows.Next() {
		var a admin.Admin
		var role string
		if err := rows.Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, shared.Internal("读取管理员列表失败", err)
		}
		a.Role = admin.Role(role)
		result = append(result, &a)
	}
	return result, rows.Err()
}

func (r *AdminRepository) ListByRole(ctx context.Context, targetRole admin.Role) ([]*admin.Admin, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, share_form_id, created_by, created_at, updated_at
		FROM admins WHERE role = $1 ORDER BY created_at DESC
	`, string(targetRole))
	if err != nil {
		return nil, shared.Internal("查询用户列表失败", err)
	}
	defer rows.Close()

	var result []*admin.Admin
	for rows.Next() {
		var a admin.Admin
		var role string
		if err := rows.Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, shared.Internal("读取用户列表失败", err)
		}
		a.Role = admin.Role(role)
		result = append(result, &a)
	}
	return result, rows.Err()
}

func (r *AdminRepository) Count(ctx context.Context) (int64, error) {
	var count int64
	if err := r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM admins WHERE role IN ('super_admin', 'admin')`).Scan(&count); err != nil {
		return 0, shared.Internal("统计管理员数量失败", err)
	}
	return count, nil
}

func (r *AdminRepository) CountByRole(ctx context.Context, role admin.Role) (int64, error) {
	var count int64
	if err := r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM admins WHERE role = $1 AND disabled = FALSE`, string(role)).Scan(&count); err != nil {
		return 0, shared.Internal("统计角色数量失败", err)
	}
	return count, nil
}

func (r *AdminRepository) ListManagedProjectsMap(ctx context.Context, adminIDs []uuid.UUID) (map[uuid.UUID][]admin.ProjectBrief, error) {
	out := make(map[uuid.UUID][]admin.ProjectBrief)
	if len(adminIDs) == 0 {
		return out, nil
	}
	rows, err := r.pool.Query(ctx, `
		SELECT pa.admin_id, f.id, f.title
		FROM project_admins pa
		JOIN forms f ON f.id = pa.project_id
		WHERE pa.admin_id = ANY($1) AND f.kind = 'project'
		ORDER BY f.updated_at DESC, f.title ASC
	`, adminIDs)
	if err != nil {
		return nil, shared.Internal("查询管理员工作范围失败", err)
	}
	defer rows.Close()
	for rows.Next() {
		var aid uuid.UUID
		var p admin.ProjectBrief
		if err := rows.Scan(&aid, &p.ID, &p.Title); err != nil {
			return nil, shared.Internal("读取管理员工作范围失败", err)
		}
		out[aid] = append(out[aid], p)
	}
	return out, rows.Err()
}

func (r *AdminRepository) SetAdminManagedProjects(ctx context.Context, adminID uuid.UUID, projectIDs []uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启更新管理员工作范围事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `DELETE FROM project_admins WHERE admin_id = $1`, adminID); err != nil {
		return shared.Internal("清空管理员旧工作范围失败", err)
	}
	seen := make(map[uuid.UUID]struct{}, len(projectIDs))
	for _, pid := range projectIDs {
		if _, dup := seen[pid]; dup {
			continue
		}
		seen[pid] = struct{}{}
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_admins (project_id, admin_id)
			SELECT id, $2 FROM forms WHERE id = $1 AND kind = 'project'
			ON CONFLICT (project_id, admin_id) DO NOTHING
		`, pid, adminID); err != nil {
			return shared.Internal("写入管理员工作授权失败", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交管理员工作授权失败", err)
	}
	return nil
}

// ListMembersForAdmin 返回指定普通管理员管理范围内的普通用户（含本人创建、admin_managed_members 与历史工作范围并集）。
func (r *AdminRepository) ListMembersForAdmin(ctx context.Context, adminID uuid.UUID) ([]*admin.Admin, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT DISTINCT u.id, u.username, u.display_name, u.department, u.phone, u.pin_code,
		       u.password_hash, u.role, u.disabled, u.share_form_id, u.created_by, u.created_at, u.updated_at
		FROM admins u
		WHERE u.role = 'member'
		  AND (
		      u.created_by = $1
		      OR EXISTS (
		          SELECT 1 FROM admin_managed_members amm
		          WHERE amm.admin_id = $1 AND amm.member_id = u.id
		      )
		      OR EXISTS (
		          SELECT 1
		          FROM forms f
		          JOIN assignees a ON a.form_id = f.id
		          WHERE (f.created_by = $1 OR EXISTS (
		              SELECT 1 FROM project_admins pa WHERE pa.project_id = f.id AND pa.admin_id = $1
		          ))
		            AND (
		                a.user_id = u.id
		                OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(u.display_name))
		            )
		      )
		  )
		ORDER BY u.created_at DESC
	`, adminID)
	if err != nil {
		return nil, shared.Internal("查询管理员负责人员失败", err)
	}
	defer rows.Close()

	var result []*admin.Admin
	for rows.Next() {
		var a admin.Admin
		var role string
		if err := rows.Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, shared.Internal("读取管理员负责人员失败", err)
		}
		a.Role = admin.Role(role)
		result = append(result, &a)
	}
	return result, rows.Err()
}

func (r *AdminRepository) ListManagedMembersMap(ctx context.Context, adminIDs []uuid.UUID) (map[uuid.UUID][]admin.MemberBrief, error) {
	out := make(map[uuid.UUID][]admin.MemberBrief)
	if len(adminIDs) == 0 {
		return out, nil
	}
	rows, err := r.pool.Query(ctx, `
		SELECT DISTINCT scoped.admin_id, m.id, m.display_name, m.department
		FROM (
			SELECT amm.admin_id, amm.member_id
			FROM admin_managed_members amm
			WHERE amm.admin_id = ANY($1)
			UNION
			SELECT u.created_by AS admin_id, u.id AS member_id
			FROM admins u
			WHERE u.role = 'member' AND u.created_by = ANY($1)
		) scoped
		JOIN admins m ON m.id = scoped.member_id
		WHERE m.role = 'member'
		ORDER BY m.display_name ASC, m.id ASC
	`, adminIDs)
	if err != nil {
		return nil, shared.Internal("查询管理员负责人员范围失败", err)
	}
	defer rows.Close()
	for rows.Next() {
		var aid uuid.UUID
		var mb admin.MemberBrief
		if err := rows.Scan(&aid, &mb.ID, &mb.DisplayName, &mb.Department); err != nil {
			return nil, shared.Internal("读取管理员负责人员范围失败", err)
		}
		out[aid] = append(out[aid], mb)
	}
	return out, rows.Err()
}

func (r *AdminRepository) SetAdminManagedMembers(ctx context.Context, adminID uuid.UUID, memberIDs []uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启更新管理员人员范围事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `DELETE FROM admin_managed_members WHERE admin_id = $1`, adminID); err != nil {
		return shared.Internal("清空管理员旧人员范围失败", err)
	}
	seen := make(map[uuid.UUID]struct{}, len(memberIDs))
	dedup := make([]uuid.UUID, 0, len(memberIDs))
	for _, mid := range memberIDs {
		if _, dup := seen[mid]; dup {
			continue
		}
		seen[mid] = struct{}{}
		dedup = append(dedup, mid)
		if _, err := tx.Exec(ctx, `
			INSERT INTO admin_managed_members (admin_id, member_id)
			SELECT $1, id FROM admins WHERE id = $2 AND role = 'member'
			ON CONFLICT (admin_id, member_id) DO NOTHING
		`, adminID, mid); err != nil {
			return shared.Internal("写入管理员人员授权失败", err)
		}
	}
	// 若超级管理员显式将某成员移出该管理员范围，同步清除旧的 created_by 兜底关联
	if len(dedup) == 0 {
		if _, err := tx.Exec(ctx, `UPDATE admins SET created_by = NULL WHERE role = 'member' AND created_by = $1`, adminID); err != nil {
			return shared.Internal("同步成员创建归属失败", err)
		}
	} else {
		if _, err := tx.Exec(ctx, `UPDATE admins SET created_by = NULL WHERE role = 'member' AND created_by = $1 AND NOT (id = ANY($2))`, adminID, dedup); err != nil {
			return shared.Internal("同步成员创建归属失败", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交管理员人员授权失败", err)
	}
	return nil
}

// ListMemberAdminsMap 批量查询各普通用户归属的普通管理员列表（供超级管理员在用户管理页查看）。
func (r *AdminRepository) ListMemberAdminsMap(ctx context.Context, memberIDs []uuid.UUID) (map[uuid.UUID][]admin.AdminBrief, error) {
	out := make(map[uuid.UUID][]admin.AdminBrief)
	if len(memberIDs) == 0 {
		return out, nil
	}
	rows, err := r.pool.Query(ctx, `
		SELECT DISTINCT scoped.member_id, adm.id, adm.username, adm.display_name
		FROM (
			SELECT amm.member_id, amm.admin_id
			FROM admin_managed_members amm
			WHERE amm.member_id = ANY($1)
			UNION
			SELECT u.id AS member_id, u.created_by AS admin_id
			FROM admins u
			WHERE u.id = ANY($1) AND u.created_by IS NOT NULL
		) scoped
		JOIN admins adm ON adm.id = scoped.admin_id
		WHERE adm.role = 'admin'
		ORDER BY adm.display_name ASC, adm.username ASC
	`, memberIDs)
	if err != nil {
		return nil, shared.Internal("查询用户归属管理员失败", err)
	}
	defer rows.Close()
	for rows.Next() {
		var mid uuid.UUID
		var ab admin.AdminBrief
		if err := rows.Scan(&mid, &ab.ID, &ab.Username, &ab.DisplayName); err != nil {
			return nil, shared.Internal("读取用户归属管理员失败", err)
		}
		out[mid] = append(out[mid], ab)
	}
	return out, rows.Err()
}

// SetMemberManagedAdmins 由超级管理员指定某普通用户归属哪些普通管理员管理。
func (r *AdminRepository) SetMemberManagedAdmins(ctx context.Context, memberID uuid.UUID, adminIDs []uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启设置用户归属管理员事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `DELETE FROM admin_managed_members WHERE member_id = $1`, memberID); err != nil {
		return shared.Internal("清空用户旧归属管理员失败", err)
	}
	seen := make(map[uuid.UUID]struct{}, len(adminIDs))
	dedup := make([]uuid.UUID, 0, len(adminIDs))
	for _, aid := range adminIDs {
		if _, dup := seen[aid]; dup {
			continue
		}
		seen[aid] = struct{}{}
		dedup = append(dedup, aid)
		if _, err := tx.Exec(ctx, `
			INSERT INTO admin_managed_members (admin_id, member_id)
			SELECT id, $2 FROM admins WHERE id = $1 AND role = 'admin'
			ON CONFLICT (admin_id, member_id) DO NOTHING
		`, aid, memberID); err != nil {
			return shared.Internal("写入用户归属管理员失败", err)
		}
	}
	if len(dedup) == 0 {
		if _, err := tx.Exec(ctx, `UPDATE admins SET created_by = NULL WHERE id = $1 AND role = 'member'`, memberID); err != nil {
			return shared.Internal("清理用户创建归属失败", err)
		}
	} else {
		if _, err := tx.Exec(ctx, `
			UPDATE admins
			SET created_by = CASE WHEN created_by = ANY($2) THEN created_by ELSE $3 END
			WHERE id = $1 AND role = 'member'
		`, memberID, dedup, dedup[0]); err != nil {
			return shared.Internal("同步用户创建归属失败", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交用户归属管理员失败", err)
	}
	return nil
}

func (r *AdminRepository) AddAdminManagedMember(ctx context.Context, adminID, memberID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO admin_managed_members (admin_id, member_id)
		SELECT $1, id FROM admins WHERE id = $2 AND role = 'member'
		ON CONFLICT (admin_id, member_id) DO NOTHING
	`, adminID, memberID)
	if err != nil {
		return shared.Internal("关联管理员负责人员失败", err)
	}
	return nil
}

// CountOtherAdminsManagingMember 统计除 excludeAdminID 外还有多少位普通管理员显式管理着该成员。
func (r *AdminRepository) CountOtherAdminsManagingMember(ctx context.Context, memberID, excludeAdminID uuid.UUID) (int64, error) {
	var cnt int64
	err := r.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM admin_managed_members amm
		JOIN admins adm ON adm.id = amm.admin_id AND adm.role = 'admin'
		WHERE amm.member_id = $1 AND amm.admin_id <> $2
	`, memberID, excludeAdminID).Scan(&cnt)
	if err != nil {
		return 0, shared.Internal("统计成员归属管理员失败", err)
	}
	return cnt, nil
}

// DetachMemberFromAdmin 仅将该成员从指定普通管理员的管理范围及其所属工作空间移出（不删除被其他管理员共享的全局账号）。
func (r *AdminRepository) DetachMemberFromAdmin(ctx context.Context, adminID, memberID uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启移出成员事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var targetName string
	err = tx.QueryRow(ctx, `SELECT display_name FROM admins WHERE id = $1 AND role = 'member'`, memberID).Scan(&targetName)
	if errors.Is(err, pgx.ErrNoRows) {
		return shared.NotFound("账号")
	}
	if err != nil {
		return shared.Internal("查询待移出成员失败", err)
	}

	if _, err := tx.Exec(ctx, `
		DELETE FROM admin_managed_members
		WHERE admin_id = $1 AND member_id = $2
	`, adminID, memberID); err != nil {
		return shared.Internal("解除管理员与成员关联失败", err)
	}

	if _, err := tx.Exec(ctx, `
		UPDATE admins SET created_by = NULL WHERE id = $1 AND created_by = $2
	`, memberID, adminID); err != nil {
		return shared.Internal("清除成员创建归属失败", err)
	}

	// 仅清理该成员在当前管理员名下独占工作任务空间中的任务与成员占位，避免继续出现在当前管理员的人员列表或待办风险中
	if _, err := tx.Exec(ctx, `
		DELETE FROM issues
		WHERE assignee_id IN (
			SELECT a.id
			FROM assignees a
			JOIN forms f ON f.id = a.form_id
			WHERE f.kind = 'project'
			  AND f.created_by = $1
			  AND (a.user_id = $2 OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM($3)))
		)
	`, adminID, memberID, targetName); err != nil {
		return shared.Internal("清理移出成员在当前管理员空间的任务失败", err)
	}

	if _, err := tx.Exec(ctx, `
		DELETE FROM assignees a
		USING forms f
		WHERE a.form_id = f.id
		  AND f.kind = 'project'
		  AND f.created_by = $1
		  AND (a.user_id = $2 OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM($3)))
	`, adminID, memberID, targetName); err != nil {
		return shared.Internal("清理移出成员占位记录失败", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交移出成员事务失败", err)
	}
	return nil
}

func (r *AdminRepository) ListMemberProjectsMap(ctx context.Context, userIDs []uuid.UUID) (map[uuid.UUID][]admin.ProjectBrief, error) {
	out := make(map[uuid.UUID][]admin.ProjectBrief)
	if len(userIDs) == 0 {
		return out, nil
	}
	rows, err := r.pool.Query(ctx, `
		SELECT DISTINCT u.id, f.id, f.title
		FROM admins u
		JOIN assignees a ON (
			a.user_id = u.id
			OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM(u.display_name))
		)
		JOIN forms f ON f.id = a.form_id
		WHERE u.id = ANY($1) AND f.kind = 'project'
		ORDER BY f.title ASC
	`, userIDs)
	if err != nil {
		return nil, shared.Internal("查询用户参与工作失败", err)
	}
	defer rows.Close()
	for rows.Next() {
		var uid uuid.UUID
		var p admin.ProjectBrief
		if err := rows.Scan(&uid, &p.ID, &p.Title); err != nil {
			return nil, shared.Internal("读取用户参与工作失败", err)
		}
		out[uid] = append(out[uid], p)
	}
	return out, rows.Err()
}

func (r *AdminRepository) Update(ctx context.Context, a *admin.Admin) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE admins
		SET display_name = $2, department = $3, phone = $4, pin_code = $5, password_hash = $6, role = $7, disabled = $8, updated_at = $9
		WHERE id = $1
	`, a.ID, a.DisplayName, a.Department, a.Phone, a.PinCode, a.PasswordHash, string(a.Role), a.Disabled, a.UpdatedAt)
	if err != nil {
		if isUniqueConstraintViolation(err, "idx_admins_phone_unique") {
			return shared.Conflict("该手机号已绑定其他账号")
		}
		return shared.Internal("更新账号失败", err)
	}
	if tag.RowsAffected() == 0 {
		return shared.NotFound("账号")
	}
	return nil
}

func (r *AdminRepository) Delete(ctx context.Context, id uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return shared.Internal("开启删除账号事务失败", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var targetRole, targetName string
	err = tx.QueryRow(ctx, `SELECT role, display_name FROM admins WHERE id = $1`, id).Scan(&targetRole, &targetName)
	if errors.Is(err, pgx.ErrNoRows) {
		return shared.NotFound("账号")
	}
	if err != nil {
		return shared.Internal("查询待删除账号失败", err)
	}

	if targetRole == string(admin.RoleMember) {
		// 彻底清理该普通用户在工作任务空间下的任务及其成员占位记录，避免删除用户后在「待办与风险」或分享页残留无主幽灵任务
		if _, err := tx.Exec(ctx, `
			DELETE FROM issues
			WHERE assignee_id IN (
				SELECT a.id
				FROM assignees a
				JOIN forms f ON f.id = a.form_id
				WHERE f.kind = 'project'
				  AND (a.user_id = $1 OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM($2)))
			)
		`, id, targetName); err != nil {
			return shared.Internal("清理已删用户工作任务失败", err)
		}
		if _, err := tx.Exec(ctx, `
			DELETE FROM assignees a
			USING forms f
			WHERE a.form_id = f.id
			  AND f.kind = 'project'
			  AND (a.user_id = $1 OR (a.user_id IS NULL AND BTRIM(a.name) <> '' AND BTRIM(a.name) = BTRIM($2)))
		`, id, targetName); err != nil {
			return shared.Internal("清理已删用户任务空间成员记录失败", err)
		}
	}

	var fallbackID uuid.UUID
	if err := tx.QueryRow(ctx, `
		SELECT id FROM admins
		WHERE id <> $1 AND role IN ('super_admin', 'admin')
		ORDER BY (role = 'super_admin') DESC, created_at ASC
		LIMIT 1
	`, id).Scan(&fallbackID); err == nil && fallbackID != uuid.Nil {
		if _, err := tx.Exec(ctx, `UPDATE forms SET created_by = $2 WHERE created_by = $1`, id, fallbackID); err != nil {
			return shared.Internal("转移账号关联表单失败", err)
		}
		if _, err := tx.Exec(ctx, `UPDATE export_jobs SET requested_by = $2 WHERE requested_by = $1`, id, fallbackID); err != nil {
			return shared.Internal("转移账号关联导出任务失败", err)
		}
	}

	tag, err := tx.Exec(ctx, `DELETE FROM admins WHERE id = $1`, id)
	if err != nil {
		return shared.Internal("删除账号失败", err)
	}
	if tag.RowsAffected() == 0 {
		return shared.NotFound("账号")
	}
	if err := tx.Commit(ctx); err != nil {
		return shared.Internal("提交删除账号失败", err)
	}
	return nil
}

func (r *AdminRepository) CreateSession(ctx context.Context, s *admin.Session) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO admin_sessions (id, admin_id, token_hash, expires_at, created_at)
		VALUES ($1, $2, $3, $4, $5)
	`, s.ID, s.AdminID, s.TokenHash, s.ExpiresAt, s.CreatedAt)
	if err != nil {
		return shared.Internal("创建会话失败", err)
	}
	return nil
}

func (r *AdminRepository) GetSessionByTokenHash(ctx context.Context, tokenHash string) (*admin.Session, *admin.Admin, error) {
	var s admin.Session
	var a admin.Admin
	var role string
	err := r.pool.QueryRow(ctx, `
		SELECT s.id, s.admin_id, s.token_hash, s.expires_at, s.created_at,
		       a.id, a.username, a.display_name, a.department, a.phone, a.pin_code, a.password_hash, a.role, a.disabled, a.share_form_id, a.created_by, a.created_at, a.updated_at
		FROM admin_sessions s
		JOIN admins a ON a.id = s.admin_id
		WHERE s.token_hash = $1
	`, tokenHash).Scan(
		&s.ID, &s.AdminID, &s.TokenHash, &s.ExpiresAt, &s.CreatedAt,
		&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.ShareFormID, &a.CreatedBy, &a.CreatedAt, &a.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, shared.Unauthorized("登录已失效，请重新登录")
	}
	if err != nil {
		return nil, nil, shared.Internal("查询会话失败", err)
	}
	a.Role = admin.Role(role)
	return &s, &a, nil
}

func (r *AdminRepository) DeleteSessionByTokenHash(ctx context.Context, tokenHash string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM admin_sessions WHERE token_hash = $1`, tokenHash)
	if err != nil {
		return shared.Internal("注销会话失败", err)
	}
	return nil
}

func (r *AdminRepository) DeleteSessionsByAdminID(ctx context.Context, adminID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM admin_sessions WHERE admin_id = $1`, adminID)
	if err != nil {
		return shared.Internal("清理管理员会话失败", err)
	}
	return nil
}

func (r *AdminRepository) DeleteExpiredSessions(ctx context.Context, now time.Time) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM admin_sessions WHERE expires_at <= $1`, now)
	return err
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func isUniqueConstraintViolation(err error, constraint string) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == constraint
}

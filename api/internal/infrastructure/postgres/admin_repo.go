package postgres

import (
	"context"
	"errors"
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
		INSERT INTO admins (id, username, display_name, department, phone, pin_code, password_hash, role, disabled, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
	`, a.ID, a.Username, a.DisplayName, a.Department, a.Phone, a.PinCode, a.PasswordHash, string(a.Role), a.Disabled, a.CreatedAt, a.UpdatedAt)
	if err != nil {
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
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, created_at, updated_at
		FROM admins WHERE id = $1
	`, id).Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("账号")
	}
	if err != nil {
		return nil, shared.Internal("查询账号失败", err)
	}
	a.Role = admin.Role(role)
	return &a, nil
}

func (r *AdminRepository) GetByUsername(ctx context.Context, username string) (*admin.Admin, error) {
	var a admin.Admin
	var role string
	err := r.pool.QueryRow(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, created_at, updated_at
		FROM admins WHERE username = $1
	`, username).Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("账号")
	}
	if err != nil {
		return nil, shared.Internal("查询账号失败", err)
	}
	a.Role = admin.Role(role)
	return &a, nil
}

func (r *AdminRepository) List(ctx context.Context) ([]*admin.Admin, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, created_at, updated_at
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
		if err := rows.Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, shared.Internal("读取账号列表失败", err)
		}
		a.Role = admin.Role(role)
		result = append(result, &a)
	}
	return result, rows.Err()
}

func (r *AdminRepository) ListByRole(ctx context.Context, targetRole admin.Role) ([]*admin.Admin, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, username, display_name, department, phone, pin_code, password_hash, role, disabled, created_at, updated_at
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
		if err := rows.Scan(&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.CreatedAt, &a.UpdatedAt); err != nil {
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

func (r *AdminRepository) Update(ctx context.Context, a *admin.Admin) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE admins
		SET display_name = $2, department = $3, phone = $4, pin_code = $5, password_hash = $6, role = $7, disabled = $8, updated_at = $9
		WHERE id = $1
	`, a.ID, a.DisplayName, a.Department, a.Phone, a.PinCode, a.PasswordHash, string(a.Role), a.Disabled, a.UpdatedAt)
	if err != nil {
		return shared.Internal("更新账号失败", err)
	}
	if tag.RowsAffected() == 0 {
		return shared.NotFound("账号")
	}
	return nil
}

func (r *AdminRepository) Delete(ctx context.Context, id uuid.UUID) error {
	tag, err := r.pool.Exec(ctx, `DELETE FROM admins WHERE id = $1`, id)
	if err != nil {
		return shared.Internal("删除账号失败", err)
	}
	if tag.RowsAffected() == 0 {
		return shared.NotFound("账号")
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
		       a.id, a.username, a.display_name, a.department, a.phone, a.pin_code, a.password_hash, a.role, a.disabled, a.created_at, a.updated_at
		FROM admin_sessions s
		JOIN admins a ON a.id = s.admin_id
		WHERE s.token_hash = $1
	`, tokenHash).Scan(
		&s.ID, &s.AdminID, &s.TokenHash, &s.ExpiresAt, &s.CreatedAt,
		&a.ID, &a.Username, &a.DisplayName, &a.Department, &a.Phone, &a.PinCode, &a.PasswordHash, &role, &a.Disabled, &a.CreatedAt, &a.UpdatedAt,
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

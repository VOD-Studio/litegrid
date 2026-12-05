package admin

import (
	"context"
	"time"

	"github.com/google/uuid"
)

// Role 管理员角色，v1 仅区分 super_admin 与普通 admin。
type Role string

const (
	RoleSuperAdmin Role = "super_admin"
	RoleAdmin      Role = "admin"
)

// Admin 后台操作员实体。
type Admin struct {
	// ID 管理员唯一标识
	ID uuid.UUID
	// Username 登录用户名，全局唯一
	Username string
	// DisplayName 后台展示名称
	DisplayName string
	// PasswordHash bcrypt 密码哈希
	PasswordHash string
	// Role 管理员角色（super_admin 或 admin）
	Role Role
	// Disabled 是否已禁用；禁用后拒绝登录且现有会话失效
	Disabled bool
	// CreatedAt 创建时间
	CreatedAt time.Time
	// UpdatedAt 最近更新时间
	UpdatedAt time.Time
}

// Session 管理员持久化登录会话。
type Session struct {
	// ID 会话唯一标识
	ID uuid.UUID
	// AdminID 关联管理员 ID
	AdminID uuid.UUID
	// TokenHash 会话令牌的 SHA-256 摘要
	TokenHash string
	// ExpiresAt 过期时间
	ExpiresAt time.Time
	// CreatedAt 创建时间
	CreatedAt time.Time
}

// Repository 定义管理员与会话的持久化端口。
type Repository interface {
	Create(ctx context.Context, a *Admin) error
	GetByID(ctx context.Context, id uuid.UUID) (*Admin, error)
	GetByUsername(ctx context.Context, username string) (*Admin, error)
	List(ctx context.Context) ([]*Admin, error)
	Count(ctx context.Context) (int64, error)
	Update(ctx context.Context, a *Admin) error
	CreateSession(ctx context.Context, s *Session) error
	GetSessionByTokenHash(ctx context.Context, tokenHash string) (*Session, *Admin, error)
	DeleteSessionByTokenHash(ctx context.Context, tokenHash string) error
	DeleteSessionsByAdminID(ctx context.Context, adminID uuid.UUID) error
	DeleteExpiredSessions(ctx context.Context, now time.Time) error
}

package admin

import (
	"context"
	"time"

	"github.com/google/uuid"
)

// Role 账号角色：super_admin（超级管理员）、admin（管理员）、member（普通用户）。
type Role string

const (
	RoleSuperAdmin Role = "super_admin"
	RoleAdmin      Role = "admin"
	RoleMember     Role = "member"
)

// IsAdminRole 判断角色是否具有管理后台操作权限。
func (r Role) IsAdminRole() bool {
	return r == RoleSuperAdmin || r == RoleAdmin
}

// Admin 系统账号实体（覆盖管理员与普通用户）。
type Admin struct {
	// ID 账号唯一标识
	ID uuid.UUID
	// Username 登录用户名，全局唯一
	Username string
	// DisplayName 展示名称
	DisplayName string
	// Department 部门或岗位标签
	Department string
	// Phone 联系电话（可选）
	Phone string
	// PinCode 可选 4-8 位轻校验口令（免登录扫码核验）
	PinCode string
	// PasswordHash bcrypt 密码哈希
	PasswordHash string
	// Role 账号角色（super_admin / admin / member）
	Role Role
	// Disabled 是否已禁用；禁用后拒绝登录且现有会话失效
	Disabled bool
	// ShareFormID 管理员专属分享填报任务空间 ID（每位管理员唯一二维码/分享链接）
	ShareFormID *uuid.UUID
	// CreatedBy 创建该账号的管理员 ID（可选）
	CreatedBy *uuid.UUID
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

// ProjectBrief 账号关联的工作简要信息（用于管理员负责范围与普通用户参与工作展示）。
type ProjectBrief struct {
	// ID 工作唯一标识
	ID uuid.UUID
	// Title 工作标题
	Title string
}

// MemberBrief 管理员负责管理的普通用户简要信息。
type MemberBrief struct {
	// ID 用户唯一标识
	ID uuid.UUID
	// DisplayName 姓名
	DisplayName string
	// Department 部门或岗位标签
	Department string
}

// AdminBrief 普通用户归属的管理员简要信息（供超级管理员在用户管理页查看与分配）。
type AdminBrief struct {
	// ID 管理员唯一标识
	ID uuid.UUID
	// Username 登录账号名
	Username string
	// DisplayName 管理员展示名
	DisplayName string
}

// Repository 定义管理员与会话的持久化端口。
type Repository interface {
	Create(ctx context.Context, a *Admin) error
	GetByID(ctx context.Context, id uuid.UUID) (*Admin, error)
	GetByShareFormID(ctx context.Context, formID uuid.UUID) (*Admin, error)
	SetShareFormID(ctx context.Context, adminID, formID uuid.UUID) error
	GetByUsername(ctx context.Context, username string) (*Admin, error)
	GetByUsernameOrPhone(ctx context.Context, identifier string) (*Admin, error)
	GetByPhone(ctx context.Context, phone string) (*Admin, error)
	GetMemberByDisplayName(ctx context.Context, displayName string) (*Admin, error)
	ExistsMemberByDisplayName(ctx context.Context, displayName string, excludeID *uuid.UUID) (bool, error)
	BindAssigneesByDisplayName(ctx context.Context, userID uuid.UUID, displayName string) error
	List(ctx context.Context) ([]*Admin, error)
	ListAdminAccounts(ctx context.Context) ([]*Admin, error)
	ListByRole(ctx context.Context, role Role) ([]*Admin, error)
	ListMembersForAdmin(ctx context.Context, adminID uuid.UUID) ([]*Admin, error)
	Count(ctx context.Context) (int64, error)
	CountByRole(ctx context.Context, role Role) (int64, error)
	Update(ctx context.Context, a *Admin) error
	Delete(ctx context.Context, id uuid.UUID) error
	ListManagedProjectsMap(ctx context.Context, adminIDs []uuid.UUID) (map[uuid.UUID][]ProjectBrief, error)
	SetAdminManagedProjects(ctx context.Context, adminID uuid.UUID, projectIDs []uuid.UUID) error
	ListManagedMembersMap(ctx context.Context, adminIDs []uuid.UUID) (map[uuid.UUID][]MemberBrief, error)
	SetAdminManagedMembers(ctx context.Context, adminID uuid.UUID, memberIDs []uuid.UUID) error
	ListMemberAdminsMap(ctx context.Context, memberIDs []uuid.UUID) (map[uuid.UUID][]AdminBrief, error)
	SetMemberManagedAdmins(ctx context.Context, memberID uuid.UUID, adminIDs []uuid.UUID) error
	AddAdminManagedMember(ctx context.Context, adminID, memberID uuid.UUID) error
	CountOtherAdminsManagingMember(ctx context.Context, memberID, excludeAdminID uuid.UUID) (int64, error)
	DetachMemberFromAdmin(ctx context.Context, adminID, memberID uuid.UUID) error
	ListMemberProjectsMap(ctx context.Context, userIDs []uuid.UUID) (map[uuid.UUID][]ProjectBrief, error)
	CreateSession(ctx context.Context, s *Session) error
	GetSessionByTokenHash(ctx context.Context, tokenHash string) (*Session, *Admin, error)
	DeleteSessionByTokenHash(ctx context.Context, tokenHash string) error
	DeleteSessionsByAdminID(ctx context.Context, adminID uuid.UUID) error
	DeleteExpiredSessions(ctx context.Context, now time.Time) error
}

package auth

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/shared"
)

const sessionTTL = 7 * 24 * time.Hour

// Service 编排管理员认证、会话与账号管理用例。
type Service struct {
	repo admin.Repository
}

func NewService(repo admin.Repository) *Service {
	return &Service{repo: repo}
}

// EnsureBootstrapSuperAdmin 首次启动无管理员时，根据环境变量创建初始超级管理员。
func (s *Service) EnsureBootstrapSuperAdmin(ctx context.Context, username, password, displayName string) error {
	count, err := s.repo.Count(ctx)
	if err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	username = strings.TrimSpace(username)
	if username == "" || len(password) < 6 {
		return shared.Validation("初始管理员用户名不能为空且密码至少 6 位")
	}
	if strings.TrimSpace(displayName) == "" {
		displayName = "系统管理员"
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return shared.Internal("加密初始管理员密码失败", err)
	}
	now := time.Now().UTC()
	return s.repo.Create(ctx, &admin.Admin{
		ID:           uuid.New(),
		Username:     username,
		DisplayName:  displayName,
		PasswordHash: string(hash),
		Role:         admin.RoleSuperAdmin,
		Disabled:     false,
		CreatedAt:    now,
		UpdatedAt:    now,
	})
}

// Login 校验账号密码并签发持久化会话令牌。
func (s *Service) Login(ctx context.Context, username, password string) (*admin.Admin, string, time.Time, error) {
	a, err := s.repo.GetByUsername(ctx, strings.TrimSpace(username))
	if err != nil {
		return nil, "", time.Time{}, shared.Unauthorized("用户名或密码错误")
	}
	if a.Disabled {
		return nil, "", time.Time{}, shared.Forbidden("该管理员账号已被禁用")
	}
	if err := bcrypt.CompareHashAndPassword([]byte(a.PasswordHash), []byte(password)); err != nil {
		return nil, "", time.Time{}, shared.Unauthorized("用户名或密码错误")
	}

	rawToken, err := shared.NewHighEntropyToken(32)
	if err != nil {
		return nil, "", time.Time{}, shared.Internal("生成登录令牌失败", err)
	}
	now := time.Now().UTC()
	expiresAt := now.Add(sessionTTL)
	if err := s.repo.CreateSession(ctx, &admin.Session{
		ID:        uuid.New(),
		AdminID:   a.ID,
		TokenHash: shared.HashToken(rawToken),
		ExpiresAt: expiresAt,
		CreatedAt: now,
	}); err != nil {
		return nil, "", time.Time{}, err
	}
	return a, rawToken, expiresAt, nil
}

// Authenticate 根据原始会话令牌验证并返回有效管理员。
func (s *Service) Authenticate(ctx context.Context, rawToken string) (*admin.Admin, error) {
	if strings.TrimSpace(rawToken) == "" {
		return nil, shared.Unauthorized("请先登录")
	}
	sess, a, err := s.repo.GetSessionByTokenHash(ctx, shared.HashToken(rawToken))
	if err != nil {
		return nil, err
	}
	if sess.ExpiresAt.Before(time.Now().UTC()) {
		_ = s.repo.DeleteSessionByTokenHash(ctx, sess.TokenHash)
		return nil, shared.Unauthorized("登录已过期，请重新登录")
	}
	if a.Disabled {
		_ = s.repo.DeleteSessionsByAdminID(ctx, a.ID)
		return nil, shared.Forbidden("账号已被禁用")
	}
	return a, nil
}

// Logout 注销当前会话。
func (s *Service) Logout(ctx context.Context, rawToken string) error {
	if strings.TrimSpace(rawToken) == "" {
		return nil
	}
	return s.repo.DeleteSessionByTokenHash(ctx, shared.HashToken(rawToken))
}

// ListAdmins 返回全部账号（仅超管可调用）。
func (s *Service) ListAdmins(ctx context.Context) ([]*admin.Admin, error) {
	return s.repo.List(ctx)
}

// ListAdminAccounts 仅返回管理员及超级管理员账号（不含普通用户）。
func (s *Service) ListAdminAccounts(ctx context.Context) ([]*admin.Admin, error) {
	return s.repo.ListAdminAccounts(ctx)
}

// ListMembers 返回系统内全部普通用户（管理员与超管均可查看与维护）。
func (s *Service) ListMembers(ctx context.Context) ([]*admin.Admin, error) {
	return s.repo.ListByRole(ctx, admin.RoleMember)
}

// ListManagedProjectsMap 批量查询各管理员负责的项目列表。
func (s *Service) ListManagedProjectsMap(ctx context.Context, adminIDs []uuid.UUID) (map[uuid.UUID][]admin.ProjectBrief, error) {
	return s.repo.ListManagedProjectsMap(ctx, adminIDs)
}

// SetAdminManagedProjects 为指定管理员设置其负责的项目列表（仅超级管理员调用）。
func (s *Service) SetAdminManagedProjects(ctx context.Context, targetID uuid.UUID, projectIDs []uuid.UUID) error {
	target, err := s.repo.GetByID(ctx, targetID)
	if err != nil {
		return err
	}
	if !target.Role.IsAdminRole() {
		return shared.Validation("只能为管理员账号分配项目管理范围")
	}
	return s.repo.SetAdminManagedProjects(ctx, targetID, projectIDs)
}

// ListMemberProjectsMap 批量查询各普通用户参与的项目列表。
func (s *Service) ListMemberProjectsMap(ctx context.Context, userIDs []uuid.UUID) (map[uuid.UUID][]admin.ProjectBrief, error) {
	return s.repo.ListMemberProjectsMap(ctx, userIDs)
}

// CreateAdminInput 创建系统账号输入。
type CreateAdminInput struct {
	Username    string
	DisplayName string
	Department  string
	Phone       string
	PinCode     string
	Password    string
	Role        admin.Role
}

// CreateAdmin 创建新的管理员或普通用户账号。
func (s *Service) CreateAdmin(ctx context.Context, in CreateAdminInput) (*admin.Admin, error) {
	username := strings.TrimSpace(in.Username)
	displayName := strings.TrimSpace(in.DisplayName)
	if username == "" {
		return nil, shared.Validation("用户名不能为空")
	}
	if displayName == "" {
		displayName = username
	}
	password := in.Password
	if password == "" && in.Role == admin.RoleMember {
		password = "123456"
	}
	if len(password) < 6 {
		return nil, shared.Validation("密码长度至少为 6 位")
	}
	role := in.Role
	if role == "" {
		role = admin.RoleAdmin
	}
	if role != admin.RoleAdmin && role != admin.RoleSuperAdmin && role != admin.RoleMember {
		return nil, shared.Validation("无效的账号角色")
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, shared.Internal("加密密码失败", err)
	}
	now := time.Now().UTC()
	a := &admin.Admin{
		ID:           uuid.New(),
		Username:     username,
		DisplayName:  displayName,
		Department:   strings.TrimSpace(in.Department),
		Phone:        strings.TrimSpace(in.Phone),
		PinCode:      strings.TrimSpace(in.PinCode),
		PasswordHash: string(hash),
		Role:         role,
		Disabled:     false,
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	if err := s.repo.Create(ctx, a); err != nil {
		return nil, err
	}
	return a, nil
}

// UpdateAdminInput 更新系统账号输入。
type UpdateAdminInput struct {
	DisplayName *string
	Department  *string
	Phone       *string
	PinCode     *string
	Role        *admin.Role
	Disabled    *bool
	NewPassword *string
}

// UpdateAdmin 更新账号展示名、部门、电话、角色、启停状态或重置密码（禁用/降权/改密立即踢出会话）。
func (s *Service) UpdateAdmin(ctx context.Context, actorID, targetID uuid.UUID, in UpdateAdminInput) (*admin.Admin, error) {
	a, err := s.repo.GetByID(ctx, targetID)
	if err != nil {
		return nil, err
	}
	if in.DisplayName != nil {
		trimmed := strings.TrimSpace(*in.DisplayName)
		if trimmed == "" {
			return nil, shared.Validation("展示名称不能为空")
		}
		a.DisplayName = trimmed
	}
	if in.Department != nil {
		a.Department = strings.TrimSpace(*in.Department)
	}
	if in.Phone != nil {
		a.Phone = strings.TrimSpace(*in.Phone)
	}
	if in.PinCode != nil {
		a.PinCode = strings.TrimSpace(*in.PinCode)
	}
	revokeSessions := false
	if in.Role != nil && *in.Role != a.Role {
		if *in.Role != admin.RoleAdmin && *in.Role != admin.RoleSuperAdmin {
			return nil, shared.Validation("无效的管理员角色")
		}
		if actorID == targetID {
			return nil, shared.Validation("不能修改当前登录账号的角色")
		}
		if a.Role == admin.RoleSuperAdmin && *in.Role != admin.RoleSuperAdmin {
			cnt, err := s.repo.CountByRole(ctx, admin.RoleSuperAdmin)
			if err != nil {
				return nil, err
			}
			if cnt <= 1 {
				return nil, shared.Validation("系统至少需保留一位启用的超级管理员")
			}
		}
		a.Role = *in.Role
		revokeSessions = true
	}
	if in.Disabled != nil {
		if *in.Disabled && actorID == targetID {
			return nil, shared.Validation("不能禁用当前登录的账号")
		}
		if *in.Disabled && a.Role == admin.RoleSuperAdmin && !a.Disabled {
			cnt, err := s.repo.CountByRole(ctx, admin.RoleSuperAdmin)
			if err != nil {
				return nil, err
			}
			if cnt <= 1 {
				return nil, shared.Validation("不能禁用最后一位超级管理员")
			}
		}
		a.Disabled = *in.Disabled
		if a.Disabled {
			revokeSessions = true
		}
	}
	if in.NewPassword != nil && *in.NewPassword != "" {
		if len(*in.NewPassword) < 6 {
			return nil, shared.Validation("新密码长度至少为 6 位")
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(*in.NewPassword), bcrypt.DefaultCost)
		if err != nil {
			return nil, shared.Internal("加密密码失败", err)
		}
		a.PasswordHash = string(hash)
		revokeSessions = true
	}
	a.UpdatedAt = time.Now().UTC()
	if err := s.repo.Update(ctx, a); err != nil {
		return nil, err
	}
	if revokeSessions {
		_ = s.repo.DeleteSessionsByAdminID(ctx, a.ID)
	}
	return a, nil
}

// DeleteAdminAccount 超级管理员删除其他管理员账号（保留最后一位超级管理员）。
func (s *Service) DeleteAdminAccount(ctx context.Context, actorID, targetID uuid.UUID) error {
	if actorID == targetID {
		return shared.Validation("不能删除当前登录的账号")
	}
	target, err := s.repo.GetByID(ctx, targetID)
	if err != nil {
		return err
	}
	if !target.Role.IsAdminRole() {
		return shared.Forbidden("只能在此处删除管理员账号")
	}
	if target.Role == admin.RoleSuperAdmin {
		cnt, err := s.repo.CountByRole(ctx, admin.RoleSuperAdmin)
		if err != nil {
			return err
		}
		if cnt <= 1 {
			return shared.Validation("不能删除最后一位超级管理员")
		}
	}
	_ = s.repo.DeleteSessionsByAdminID(ctx, targetID)
	return s.repo.Delete(ctx, targetID)
}

// UpdateMember 管理员修改普通用户信息（限制目标必须为 member 角色，避免越权修改其他管理员）。
func (s *Service) UpdateMember(ctx context.Context, actorID, targetID uuid.UUID, in UpdateAdminInput) (*admin.Admin, error) {
	target, err := s.repo.GetByID(ctx, targetID)
	if err != nil {
		return nil, err
	}
	if target.Role != admin.RoleMember {
		return nil, shared.Forbidden("只能在此处修改普通用户账号")
	}
	in.Role = nil
	return s.UpdateAdmin(ctx, actorID, targetID, in)
}

// DeleteMember 删除普通用户账号并清理其会话。
func (s *Service) DeleteMember(ctx context.Context, targetID uuid.UUID) error {
	target, err := s.repo.GetByID(ctx, targetID)
	if err != nil {
		return err
	}
	if target.Role != admin.RoleMember {
		return shared.Forbidden("只能删除普通用户账号")
	}
	_ = s.repo.DeleteSessionsByAdminID(ctx, targetID)
	return s.repo.Delete(ctx, targetID)
}

// BatchCreateMembers 批量创建普通用户（已存在的用户名自动跳过）。
func (s *Service) BatchCreateMembers(ctx context.Context, inputs []CreateAdminInput) ([]*admin.Admin, int, error) {
	if len(inputs) == 0 {
		return nil, 0, shared.Validation("请至少提供一条有效的用户信息")
	}
	created := make([]*admin.Admin, 0, len(inputs))
	skipped := 0
	for _, in := range inputs {
		in.Role = admin.RoleMember
		if strings.TrimSpace(in.Username) == "" && strings.TrimSpace(in.DisplayName) != "" {
			in.Username = strings.TrimSpace(in.DisplayName)
		}
		a, err := s.CreateAdmin(ctx, in)
		if err != nil {
			if shared.IsCode(err, shared.CodeConflict) {
				skipped++
				continue
			}
			return nil, 0, err
		}
		created = append(created, a)
	}
	return created, skipped, nil
}

// CleanupExpiredSessions 清理已过期的管理员会话。
func (s *Service) CleanupExpiredSessions(ctx context.Context) error {
	return s.repo.DeleteExpiredSessions(ctx, time.Now().UTC())
}

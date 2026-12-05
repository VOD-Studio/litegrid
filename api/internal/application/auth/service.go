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

// ListAdmins 返回全部管理员账号（仅超管可调用）。
func (s *Service) ListAdmins(ctx context.Context) ([]*admin.Admin, error) {
	return s.repo.List(ctx)
}

// CreateAdminInput 创建管理员输入。
type CreateAdminInput struct {
	Username    string
	DisplayName string
	Password    string
	Role        admin.Role
}

// CreateAdmin 创建新的管理员账号。
func (s *Service) CreateAdmin(ctx context.Context, in CreateAdminInput) (*admin.Admin, error) {
	username := strings.TrimSpace(in.Username)
	displayName := strings.TrimSpace(in.DisplayName)
	if username == "" {
		return nil, shared.Validation("用户名不能为空")
	}
	if displayName == "" {
		displayName = username
	}
	if len(in.Password) < 6 {
		return nil, shared.Validation("密码长度至少为 6 位")
	}
	role := in.Role
	if role == "" {
		role = admin.RoleAdmin
	}
	if role != admin.RoleAdmin && role != admin.RoleSuperAdmin {
		return nil, shared.Validation("无效的管理员角色")
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, shared.Internal("加密密码失败", err)
	}
	now := time.Now().UTC()
	a := &admin.Admin{
		ID:           uuid.New(),
		Username:     username,
		DisplayName:  displayName,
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

// UpdateAdminInput 更新管理员输入。
type UpdateAdminInput struct {
	DisplayName *string
	Disabled    *bool
	NewPassword *string
}

// UpdateAdmin 更新管理员展示名、启停状态或重置密码（禁用后立即踢出会话）。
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
	revokeSessions := false
	if in.Disabled != nil {
		if *in.Disabled && actorID == targetID {
			return nil, shared.Validation("不能禁用当前登录的管理员账号")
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

// CleanupExpiredSessions 清理已过期的管理员会话。
func (s *Service) CleanupExpiredSessions(ctx context.Context) error {
	return s.repo.DeleteExpiredSessions(ctx, time.Now().UTC())
}

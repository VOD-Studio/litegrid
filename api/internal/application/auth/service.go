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

// Login 校验账号（管理员账号或普通用户手机号）与密码，并签发持久化会话令牌。
func (s *Service) Login(ctx context.Context, username, password string) (*admin.Admin, string, time.Time, error) {
	a, err := s.repo.GetByUsernameOrPhone(ctx, strings.TrimSpace(username))
	if err != nil {
		return nil, "", time.Time{}, shared.Unauthorized("账号/手机号或密码错误")
	}
	if a.Disabled {
		return nil, "", time.Time{}, shared.Forbidden("该账号已被禁用")
	}
	if err := bcrypt.CompareHashAndPassword([]byte(a.PasswordHash), []byte(password)); err != nil {
		return nil, "", time.Time{}, shared.Unauthorized("账号/手机号或密码错误")
	}

	// 普通用户登录时按姓名回填关联历史扫码/分享链接产生的未绑定任务记录
	if a.Role == admin.RoleMember {
		_ = s.repo.BindAssigneesByDisplayName(ctx, a.ID, a.DisplayName)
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

// ListMembersForActor 按操作者权限返回可见的普通用户列表（超管全量，普通管理员仅返回负责范围内人员）。
func (s *Service) ListMembersForActor(ctx context.Context, actor *admin.Admin) ([]*admin.Admin, error) {
	if actor == nil || actor.Role == admin.RoleSuperAdmin {
		return s.repo.ListByRole(ctx, admin.RoleMember)
	}
	return s.repo.ListMembersForAdmin(ctx, actor.ID)
}

// ListManagedProjectsMap 批量查询各管理员负责的工作列表。
func (s *Service) ListManagedProjectsMap(ctx context.Context, adminIDs []uuid.UUID) (map[uuid.UUID][]admin.ProjectBrief, error) {
	return s.repo.ListManagedProjectsMap(ctx, adminIDs)
}

// SetAdminManagedProjects 为指定管理员设置其负责的工作列表（仅超级管理员调用）。
func (s *Service) SetAdminManagedProjects(ctx context.Context, targetID uuid.UUID, projectIDs []uuid.UUID) error {
	target, err := s.repo.GetByID(ctx, targetID)
	if err != nil {
		return err
	}
	if !target.Role.IsAdminRole() {
		return shared.Validation("只能为管理员账号分配工作管理范围")
	}
	return s.repo.SetAdminManagedProjects(ctx, targetID, projectIDs)
}

// ListManagedMembersMap 批量查询各管理员负责的人员列表。
func (s *Service) ListManagedMembersMap(ctx context.Context, adminIDs []uuid.UUID) (map[uuid.UUID][]admin.MemberBrief, error) {
	return s.repo.ListManagedMembersMap(ctx, adminIDs)
}

// SetAdminManagedMembers 为指定管理员设置其负责管理的人员范围（仅超级管理员调用）。
func (s *Service) SetAdminManagedMembers(ctx context.Context, targetID uuid.UUID, memberIDs []uuid.UUID) error {
	target, err := s.repo.GetByID(ctx, targetID)
	if err != nil {
		return err
	}
	if !target.Role.IsAdminRole() {
		return shared.Validation("只能为管理员账号分配人员管理范围")
	}
	return s.repo.SetAdminManagedMembers(ctx, targetID, memberIDs)
}

// AddAdminManagedMember 将新创建的普通用户自动纳入当前普通管理员管理范围。
func (s *Service) AddAdminManagedMember(ctx context.Context, actor *admin.Admin, memberID uuid.UUID) {
	if actor == nil || actor.Role != admin.RoleAdmin {
		return
	}
	_ = s.repo.AddAdminManagedMember(ctx, actor.ID, memberID)
}

// CanAdminManageMember 判断操作者是否有权管理指定普通用户（超级管理员可管理全部普通用户，普通管理员仅可管理其账号负责范围内的普通用户）。
func (s *Service) CanAdminManageMember(ctx context.Context, actor *admin.Admin, memberID uuid.UUID) (bool, error) {
	if actor == nil {
		return false, nil
	}
	if actor.Role == admin.RoleSuperAdmin {
		return true, nil
	}
	if actor.Role != admin.RoleAdmin {
		return false, nil
	}
	members, err := s.repo.ListMembersForAdmin(ctx, actor.ID)
	if err != nil {
		return false, err
	}
	for _, m := range members {
		if m.ID == memberID {
			return true, nil
		}
	}
	return false, nil
}

// GetByID 根据账号 ID 查询账号实体。
func (s *Service) GetByID(ctx context.Context, id uuid.UUID) (*admin.Admin, error) {
	return s.repo.GetByID(ctx, id)
}

// GetByShareFormID 根据专属分享空间表单 ID 反查所属管理员。
func (s *Service) GetByShareFormID(ctx context.Context, formID uuid.UUID) (*admin.Admin, error) {
	return s.repo.GetByShareFormID(ctx, formID)
}

// SetShareFormID 为管理员绑定专属分享任务空间 ID。
func (s *Service) SetShareFormID(ctx context.Context, adminID, formID uuid.UUID) error {
	return s.repo.SetShareFormID(ctx, adminID, formID)
}

// ListMemberProjectsMap 批量查询各普通用户参与的工作列表。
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
	role := in.Role
	if role == "" {
		role = admin.RoleAdmin
	}
	if role != admin.RoleAdmin && role != admin.RoleSuperAdmin && role != admin.RoleMember {
		return nil, shared.Validation("无效的账号角色")
	}

	username := strings.TrimSpace(in.Username)
	displayName := strings.TrimSpace(in.DisplayName)
	phone := strings.TrimSpace(in.Phone)

	if role == admin.RoleMember {
		if displayName == "" {
			displayName = username
		}
		if displayName == "" {
			return nil, shared.Validation("用户姓名不能为空")
		}
		dupName, err := s.repo.ExistsMemberByDisplayName(ctx, displayName, nil)
		if err != nil {
			return nil, err
		}
		if dupName {
			return nil, shared.Conflict("已存在同名普通用户「" + displayName + "」，请添加后缀区分（如「" + displayName + "-一车间」）")
		}
		if phone != "" {
			if _, err := s.repo.GetByPhone(ctx, phone); err == nil {
				return nil, shared.Conflict("该手机号已绑定其他账号")
			}
		}
		if username == "" {
			username = s.generateInternalMemberUsername(ctx, phone)
		}
	} else {
		if username == "" {
			return nil, shared.Validation("用户名不能为空")
		}
		if displayName == "" {
			displayName = username
		}
		if phone != "" {
			if _, err := s.repo.GetByPhone(ctx, phone); err == nil {
				return nil, shared.Conflict("该手机号已绑定其他账号")
			}
		}
	}

	password := in.Password
	if password == "" && role == admin.RoleMember {
		password = "123456"
	}
	if len(password) < 6 {
		return nil, shared.Validation("密码长度至少为 6 位")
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
		Phone:        phone,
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
	if a.Role == admin.RoleMember {
		_ = s.repo.BindAssigneesByDisplayName(ctx, a.ID, a.DisplayName)
	}
	return a, nil
}

func (s *Service) generateInternalMemberUsername(ctx context.Context, phone string) string {
	if phone != "" {
		if _, err := s.repo.GetByUsername(ctx, phone); err != nil {
			return phone
		}
	}
	for i := 0; i < 6; i++ {
		candidate := "u_" + strings.ReplaceAll(uuid.New().String()[:8], "-", "")
		if _, err := s.repo.GetByUsername(ctx, candidate); err != nil {
			return candidate
		}
	}
	return "u_" + strings.ReplaceAll(uuid.New().String(), "-", "")[:16]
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
		if a.Role == admin.RoleMember && trimmed != strings.TrimSpace(a.DisplayName) {
			dupName, err := s.repo.ExistsMemberByDisplayName(ctx, trimmed, &a.ID)
			if err != nil {
				return nil, err
			}
			if dupName {
				return nil, shared.Conflict("已存在同名普通用户「" + trimmed + "」，请添加后缀区分")
			}
		}
		a.DisplayName = trimmed
	}
	if in.Department != nil {
		a.Department = strings.TrimSpace(*in.Department)
	}
	if in.Phone != nil {
		trimmedPhone := strings.TrimSpace(*in.Phone)
		if trimmedPhone != "" && trimmedPhone != a.Phone {
			if existing, err := s.repo.GetByPhone(ctx, trimmedPhone); err == nil && existing.ID != a.ID {
				return nil, shared.Conflict("该手机号已绑定其他账号")
			}
		}
		a.Phone = trimmedPhone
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
	if a.Role == admin.RoleMember {
		_ = s.repo.BindAssigneesByDisplayName(ctx, a.ID, a.DisplayName)
	}
	if revokeSessions {
		_ = s.repo.DeleteSessionsByAdminID(ctx, a.ID)
	}
	return a, nil
}

// ChangePassword 登录用户自助修改本人登录密码（校验旧密码，保留当前会话）。
func (s *Service) ChangePassword(ctx context.Context, userID uuid.UUID, oldPassword, newPassword string) error {
	if len(newPassword) < 6 {
		return shared.Validation("新密码长度至少为 6 位")
	}
	a, err := s.repo.GetByID(ctx, userID)
	if err != nil {
		return err
	}
	if err := bcrypt.CompareHashAndPassword([]byte(a.PasswordHash), []byte(oldPassword)); err != nil {
		return shared.Validation("当前密码不正确")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return shared.Internal("加密新密码失败", err)
	}
	a.PasswordHash = string(hash)
	a.UpdatedAt = time.Now().UTC()
	return s.repo.Update(ctx, a)
}

// QuickCreateOrReuseMember 指派任务时快捷新增或复用既有系统普通用户（返回用户及是否为复用）。
func (s *Service) QuickCreateOrReuseMember(ctx context.Context, in CreateAdminInput) (*admin.Admin, bool, error) {
	displayName := strings.TrimSpace(in.DisplayName)
	phone := strings.TrimSpace(in.Phone)
	dept := strings.TrimSpace(in.Department)
	if displayName == "" {
		return nil, false, shared.Validation("请输入用户姓名")
	}

	if phone != "" {
		if existing, err := s.repo.GetByPhone(ctx, phone); err == nil {
			if existing.Role == admin.RoleMember && strings.TrimSpace(existing.DisplayName) == displayName {
				_ = s.repo.BindAssigneesByDisplayName(ctx, existing.ID, existing.DisplayName)
				return existing, true, nil
			}
			return nil, false, shared.Conflict("该手机号已绑定其他账号")
		}
	}

	if existing, err := s.repo.GetMemberByDisplayName(ctx, displayName); err == nil {
		changed := false
		if phone != "" && existing.Phone == "" {
			existing.Phone = phone
			changed = true
		}
		if dept != "" && existing.Department == "" {
			existing.Department = dept
			changed = true
		}
		if changed {
			existing.UpdatedAt = time.Now().UTC()
			if err := s.repo.Update(ctx, existing); err != nil {
				return nil, false, err
			}
		}
		_ = s.repo.BindAssigneesByDisplayName(ctx, existing.ID, existing.DisplayName)
		return existing, true, nil
	}

	created, err := s.CreateAdmin(ctx, CreateAdminInput{
		DisplayName: displayName,
		Department:  dept,
		Phone:       phone,
		PinCode:     in.PinCode,
		Password:    in.Password,
		Role:        admin.RoleMember,
	})
	if err != nil {
		return nil, false, err
	}
	return created, false, nil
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

// BatchCreateMembers 批量创建普通用户（已存在的姓名或手机号自动跳过）。
func (s *Service) BatchCreateMembers(ctx context.Context, inputs []CreateAdminInput) ([]*admin.Admin, int, error) {
	if len(inputs) == 0 {
		return nil, 0, shared.Validation("请至少提供一条有效的用户信息")
	}
	created := make([]*admin.Admin, 0, len(inputs))
	skipped := 0
	for _, in := range inputs {
		in.Role = admin.RoleMember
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

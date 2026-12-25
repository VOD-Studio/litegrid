package publicform

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"

	appauth "litegrid-api/internal/application/auth"
	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
)

// JoinProjectInput 扫码/分享链接普通用户新建账户或自主加入任务组输入。
type JoinProjectInput struct {
	Name     string
	Label    string
	Phone    string
	Password string
	PinCode  string
}

// JoinProject 允许用户在开启 allow_self_join 的工作中自助新建账户并进入填报系统：
// 若已配置账号服务，则自动创建/关联系统普通用户账号，并将其加入当前管理员的用户列表中。
func (s *Service) JoinProject(ctx context.Context, shareToken, scopeCookie string, in JoinProjectInput) (*form.Assignee, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return nil, err
	}
	if !f.AllowSelfJoin {
		return nil, shared.Forbidden("该工作已关闭扫码自主加入，请联系管理员添加到名单")
	}
	name := strings.TrimSpace(in.Name)
	label := strings.TrimSpace(in.Label)
	phone := strings.TrimSpace(in.Phone)
	pinCode := strings.TrimSpace(in.PinCode)
	password := strings.TrimSpace(in.Password)
	if name == "" {
		return nil, shared.Validation("请输入您的姓名")
	}

	if s.auth != nil && f.Kind == form.FormKindProject {
		owner := s.resolveAdminWorkspaceOwner(ctx, f)
		if owner == nil && f.CreatedBy != uuid.Nil {
			owner, _ = s.auth.GetByID(ctx, f.CreatedBy)
		}
		var createdBy *uuid.UUID
		if owner != nil {
			id := owner.ID
			createdBy = &id
		}
		member, _, err := s.auth.QuickCreateOrReuseMember(ctx, appauth.CreateAdminInput{
			DisplayName: name,
			Department:  label,
			Phone:       phone,
			PinCode:     pinCode,
			Password:    password,
			Role:        admin.RoleMember,
			CreatedBy:   createdBy,
		})
		if err != nil {
			return nil, err
		}
		if owner != nil {
			if err := s.auth.AddAdminManagedMember(ctx, owner, member.ID); err != nil {
				return nil, err
			}
		}
		return s.forms.FindOrCreateProjectMemberForUser(
			ctx, f.ID, member.ID,
			member.DisplayName, member.Department, member.Phone, member.PinCode,
		)
	}

	existing, err := s.forms.ListAssignees(ctx, f.ID)
	if err != nil {
		return nil, err
	}
	for _, a := range existing {
		if strings.TrimSpace(a.Name) == name && strings.TrimSpace(a.Label) == label {
			return a, nil
		}
	}
	matchedUID, _ := s.forms.FindMemberUserIDByNameOrPhone(ctx, name, phone)
	a := form.Assignee{
		ID:        uuid.New(),
		FormID:    f.ID,
		UserID:    matchedUID,
		Name:      name,
		Label:     label,
		Phone:     phone,
		PinCode:   pinCode,
		CreatedAt: time.Now().UTC(),
	}
	created, _, err := s.forms.CreateAssigneesBatch(ctx, f.ID, []form.Assignee{a})
	if err != nil {
		return nil, err
	}
	if len(created) == 0 {
		return nil, shared.Conflict("加入任务组失败，请重试")
	}
	return created[0], nil
}

// VerifyMemberPin 当工作开启防误点轻校验时，校验成员 PIN 码或手机号后 4 位。
func (s *Service) VerifyMemberPin(ctx context.Context, shareToken, scopeCookie string, assigneeID uuid.UUID, pin string) error {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, true)
	if err != nil {
		return err
	}
	if !f.RequireMemberPin {
		return nil
	}
	a, err := s.forms.GetAssigneeByID(ctx, f.ID, assigneeID)
	if err != nil {
		return err
	}
	expected := strings.TrimSpace(a.PinCode)
	if expected == "" && len(a.Phone) >= 4 {
		expected = a.Phone[len(a.Phone)-4:]
	}
	if expected == "" {
		return nil
	}
	if strings.TrimSpace(pin) != expected {
		return shared.Unauthorized("个人校验码（PIN 或手机尾号）不正确")
	}
	return nil
}

// PublicSelfTaskItem 普通用户通过分享链接一次性给自己添加多条任务的单条输入。
type PublicSelfTaskItem struct {
	Title       string
	Description string
	PhotoIDs    []uuid.UUID
	StartAt     *time.Time
	DueAt       *time.Time
}

// CreateAssigneeTasksBatch 普通用户给自己批量添加多条自建任务（负责人锁定为本人）。
func (s *Service) CreateAssigneeTasksBatch(ctx context.Context, shareToken, scopeCookie string, assigneeID uuid.UUID, items []PublicSelfTaskItem) ([]*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return nil, err
	}
	if _, err := s.forms.GetAssigneeByID(ctx, f.ID, assigneeID); err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, shared.Validation("请至少添加 1 条任务")
	}
	if len(items) > 50 {
		return nil, shared.Validation("单次最多添加 50 条任务")
	}

	var allPhotos []uuid.UUID
	records := make([]form.BatchIssueRecord, 0, len(items))
	now := time.Now().UTC()
	for _, it := range items {
		title := strings.TrimSpace(it.Title)
		desc := strings.TrimSpace(it.Description)
		if err := form.ValidateIssueContent(title, desc, len(it.PhotoIDs)); err != nil {
			return nil, err
		}
		if len(it.PhotoIDs) > f.EffectiveMaxPhotos() {
			return nil, shared.Validation("说明图片数量超出工作上限")
		}
		if err := form.ValidateTaskSchedule(it.StartAt, it.DueAt); err != nil {
			return nil, err
		}
		allPhotos = append(allPhotos, it.PhotoIDs...)
		aidCopy := assigneeID
		records = append(records, form.BatchIssueRecord{
			Issue: &form.Issue{
				ID:            uuid.New(),
				FormID:        f.ID,
				AssigneeID:    &aidCopy,
				Title:         title,
				Description:   desc,
				Status:        form.IssueStatusPending,
				CreatedByRole: "member",
				StartAt:       it.StartAt,
				DueAt:         it.DueAt,
				ProgressPct:   0,
				CreatedAt:     now,
				UpdatedAt:     now,
			},
			PhotoIDs: it.PhotoIDs,
		})
	}
	if err := s.media.VerifyBelongsToForm(ctx, f.ID, allPhotos); err != nil {
		return nil, err
	}
	ids, err := s.forms.CreateIssuesBatch(ctx, f.ID, records)
	if err != nil {
		return nil, err
	}
	out := make([]*form.Issue, 0, len(ids))
	for _, id := range ids {
		iss, err := s.forms.GetIssueByID(ctx, f.ID, id)
		if err != nil {
			return nil, err
		}
		out = append(out, iss)
	}
	return out, nil
}

func (s *Service) resolvePublicMemberTask(ctx context.Context, f *form.Form, a *form.Assignee, issueID uuid.UUID) (*form.Issue, error) {
	iss, err := s.forms.GetIssueByID(ctx, f.ID, issueID)
	if err == nil {
		if iss.AssigneeID == nil || *iss.AssigneeID != a.ID {
			return nil, shared.Forbidden("只能操作本人名下的任务")
		}
		return iss, nil
	}
	if s.resolveAdminWorkspaceOwner(ctx, f) != nil && a.UserID != nil {
		allTasks, lErr := s.forms.ListIssuesByUserID(ctx, *a.UserID, nil)
		if lErr == nil {
			for _, candidate := range allTasks {
				if candidate.ID == issueID {
					return candidate, nil
				}
			}
		}
	}
	return nil, err
}

// UpdateAssigneeSelfTask 普通用户编辑本人自建任务（可修改起止时间与图文说明；管理员指派任务禁止修改）。
func (s *Service) UpdateAssigneeSelfTask(ctx context.Context, shareToken, scopeCookie string, assigneeID, issueID uuid.UUID, in PublicSelfTaskItem) (*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return nil, err
	}
	a, err := s.forms.GetAssigneeByID(ctx, f.ID, assigneeID)
	if err != nil {
		return nil, err
	}
	iss, err := s.resolvePublicMemberTask(ctx, f, a, issueID)
	if err != nil {
		return nil, err
	}
	if iss.CreatedByRole != "member" {
		return nil, shared.Forbidden("管理员指派任务的起止时间仅可由管理员修改")
	}
	title := strings.TrimSpace(in.Title)
	desc := strings.TrimSpace(in.Description)
	if err := form.ValidateIssueContent(title, desc, len(in.PhotoIDs)); err != nil {
		return nil, err
	}
	if err := form.ValidateTaskSchedule(in.StartAt, in.DueAt); err != nil {
		return nil, err
	}
	if len(in.PhotoIDs) > 0 {
		if err := s.media.VerifyBelongsToForm(ctx, f.ID, in.PhotoIDs); err != nil {
			if iss.FormID == f.ID || s.media.VerifyBelongsToForm(ctx, iss.FormID, in.PhotoIDs) != nil {
				return nil, err
			}
		}
	}
	iss.Title = title
	iss.Description = desc
	iss.StartAt = in.StartAt
	iss.DueAt = in.DueAt
	iss.UpdatedAt = time.Now().UTC()
	if err := s.forms.UpdateIssue(ctx, iss, in.PhotoIDs); err != nil {
		return nil, err
	}
	return s.forms.GetIssueByID(ctx, iss.FormID, issueID)
}

// DeleteAssigneeSelfTask 普通用户删除本人自建任务。
func (s *Service) DeleteAssigneeSelfTask(ctx context.Context, shareToken, scopeCookie string, assigneeID, issueID uuid.UUID) error {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return err
	}
	a, err := s.forms.GetAssigneeByID(ctx, f.ID, assigneeID)
	if err != nil {
		return err
	}
	iss, err := s.resolvePublicMemberTask(ctx, f, a, issueID)
	if err != nil {
		return err
	}
	if iss.CreatedByRole != "member" {
		return shared.Forbidden("只能删除本人自建的任务")
	}
	return s.forms.DeleteIssue(ctx, iss.FormID, issueID)
}

// SubmitTaskProgress 普通用户免登录填报任务进度百分比（0-100）、说明与多张现场照片。
func (s *Service) SubmitTaskProgress(ctx context.Context, shareToken, scopeCookie string, assigneeID, issueID uuid.UUID, progressPct int, note string, photoIDs []uuid.UUID) (*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return nil, err
	}
	if err := form.ValidateProgressPct(progressPct); err != nil {
		return nil, err
	}
	if len(photoIDs) > f.EffectiveMaxPhotos() {
		return nil, shared.Validation("单次上传照片数量超出上限")
	}
	if err := s.media.VerifyBelongsToForm(ctx, f.ID, photoIDs); err != nil {
		return nil, err
	}
	a, err := s.forms.GetAssigneeByID(ctx, f.ID, assigneeID)
	if err != nil {
		return nil, err
	}
	iss, err := s.resolvePublicMemberTask(ctx, f, a, issueID)
	if err != nil {
		return nil, err
	}
	entry := &form.TaskProgressLog{
		ID:                uuid.New(),
		FormID:            iss.FormID,
		IssueID:           iss.ID,
		AssigneeID:        iss.AssigneeID,
		SubmittedByUserID: a.UserID,
		ActorName:         a.Name,
		ProgressPct:       progressPct,
		Note:              strings.TrimSpace(note),
		CreatedAt:         time.Now().UTC(),
	}
	return s.forms.RecordTaskProgress(ctx, entry, photoIDs, form.StatusForProgress(progressPct))
}

// ListTaskProgressLogs 查看任务的进度填报时间线（在管理员专属分享空间中自动兼容跨容器历史任务）。
func (s *Service) ListTaskProgressLogs(ctx context.Context, shareToken, scopeCookie string, issueID uuid.UUID) ([]*form.TaskProgressLog, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, true)
	if err != nil {
		return nil, err
	}
	logs, err := s.forms.ListTaskProgressLogs(ctx, f.ID, issueID)
	if err != nil {
		return nil, err
	}
	if len(logs) > 0 {
		return logs, nil
	}
	if owner := s.resolveAdminWorkspaceOwner(ctx, f); owner != nil {
		var scopedIDs []uuid.UUID
		if owner.Role != admin.RoleSuperAdmin {
			members, _ := s.auth.ListMembersForActor(ctx, owner)
			for _, m := range members {
				scopedIDs = append(scopedIDs, m.ID)
			}
		}
		if allTasks, tErr := s.forms.ListAllProjectTasks(ctx, scopedIDs, nil); tErr == nil {
			for _, t := range allTasks {
				if t.ID == issueID && t.FormID != f.ID {
					return s.forms.ListTaskProgressLogs(ctx, t.FormID, issueID)
				}
			}
		}
	}
	return logs, nil
}

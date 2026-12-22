package publicform

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
)

// JoinProjectInput 扫码/分享链接普通用户自主加入任务组输入。
type JoinProjectInput struct {
	Name    string
	Label   string
	Phone   string
	PinCode string
}

// JoinProject 允许用户在开启 allow_self_join 的工作中自助加入成员名单（若姓名+标签已存在则直接返回既有成员）。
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
	if name == "" {
		return nil, shared.Validation("请输入您的姓名")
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
	phone := strings.TrimSpace(in.Phone)
	matchedUID, _ := s.forms.FindMemberUserIDByNameOrPhone(ctx, name, phone)
	a := form.Assignee{
		ID:        uuid.New(),
		FormID:    f.ID,
		UserID:    matchedUID,
		Name:      name,
		Label:     label,
		Phone:     phone,
		PinCode:   strings.TrimSpace(in.PinCode),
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

// UpdateAssigneeSelfTask 普通用户编辑本人自建任务（可修改起止时间与图文说明；管理员指派任务禁止修改）。
func (s *Service) UpdateAssigneeSelfTask(ctx context.Context, shareToken, scopeCookie string, assigneeID, issueID uuid.UUID, in PublicSelfTaskItem) (*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return nil, err
	}
	iss, err := s.forms.GetIssueByID(ctx, f.ID, issueID)
	if err != nil {
		return nil, err
	}
	if iss.AssigneeID == nil || *iss.AssigneeID != assigneeID {
		return nil, shared.Forbidden("只能修改本人名下的任务")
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
	if err := s.media.VerifyBelongsToForm(ctx, f.ID, in.PhotoIDs); err != nil {
		return nil, err
	}
	iss.Title = title
	iss.Description = desc
	iss.StartAt = in.StartAt
	iss.DueAt = in.DueAt
	iss.UpdatedAt = time.Now().UTC()
	if err := s.forms.UpdateIssue(ctx, iss, in.PhotoIDs); err != nil {
		return nil, err
	}
	return s.forms.GetIssueByID(ctx, f.ID, issueID)
}

// DeleteAssigneeSelfTask 普通用户删除本人自建任务。
func (s *Service) DeleteAssigneeSelfTask(ctx context.Context, shareToken, scopeCookie string, assigneeID, issueID uuid.UUID) error {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return err
	}
	iss, err := s.forms.GetIssueByID(ctx, f.ID, issueID)
	if err != nil {
		return err
	}
	if iss.AssigneeID == nil || *iss.AssigneeID != assigneeID || iss.CreatedByRole != "member" {
		return shared.Forbidden("只能删除本人自建的任务")
	}
	return s.forms.DeleteIssue(ctx, f.ID, issueID)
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
	iss, err := s.forms.GetIssueByID(ctx, f.ID, issueID)
	if err != nil {
		return nil, err
	}
	if iss.AssigneeID == nil || *iss.AssigneeID != assigneeID {
		return nil, shared.Forbidden("只能填报本人名下的任务进度")
	}
	aidCopy := assigneeID
	entry := &form.TaskProgressLog{
		ID:          uuid.New(),
		FormID:      f.ID,
		IssueID:     issueID,
		AssigneeID:  &aidCopy,
		ActorName:   a.Name,
		ProgressPct: progressPct,
		Note:        strings.TrimSpace(note),
		CreatedAt:   time.Now().UTC(),
	}
	return s.forms.RecordTaskProgress(ctx, entry, photoIDs, form.StatusForProgress(progressPct))
}

// ListTaskProgressLogs 查看任务的进度填报时间线。
func (s *Service) ListTaskProgressLogs(ctx context.Context, shareToken, scopeCookie string, issueID uuid.UUID) ([]*form.TaskProgressLog, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, true)
	if err != nil {
		return nil, err
	}
	return s.forms.ListTaskProgressLogs(ctx, f.ID, issueID)
}

package publicform

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
)

// PublicFormMeta 分享链接对外公开的表单基础信息（不含口令哈希与内部创建人）。
type PublicFormMeta struct {
	ID                       uuid.UUID
	Title                    string
	Description              string
	Status                   form.FormStatus
	RequireRectificationNote bool
	RequiresPasscode         bool
	Unlocked                 bool
}

// Service 编排免登录分享链接（Share Link）的访问、口令解锁与整改提交流程。
type Service struct {
	forms         form.Repository
	media         media.Repository
	sessionSecret string
}

func NewService(forms form.Repository, mediaRepo media.Repository, sessionSecret string) *Service {
	return &Service{forms: forms, media: mediaRepo, sessionSecret: sessionSecret}
}

// GetFormMeta 返回分享链接对应的表单元信息；draft 状态不可对外暴露。
func (s *Service) GetFormMeta(ctx context.Context, shareToken, scopeCookie string) (*PublicFormMeta, error) {
	f, err := s.loadPublicForm(ctx, shareToken)
	if err != nil {
		return nil, err
	}
	unlocked := !f.HasPasscode() || shared.VerifyScopeMAC(s.sessionSecret, f.ID.String(), f.PasscodeHash, scopeCookie)
	return &PublicFormMeta{
		ID:                       f.ID,
		Title:                    f.Title,
		Description:              f.Description,
		Status:                   f.Status,
		RequireRectificationNote: f.RequireRectificationNote,
		RequiresPasscode:         f.HasPasscode(),
		Unlocked:                 unlocked,
	}, nil
}

// VerifyPasscode 校验表单口令并返回该表单作用域的签名 Cookie 值。
func (s *Service) VerifyPasscode(ctx context.Context, shareToken, passcode string) (*form.Form, string, error) {
	f, err := s.loadPublicForm(ctx, shareToken)
	if err != nil {
		return nil, "", err
	}
	if !f.HasPasscode() {
		return f, "", nil
	}
	if err := bcrypt.CompareHashAndPassword([]byte(f.PasscodeHash), []byte(strings.TrimSpace(passcode))); err != nil {
		return nil, "", shared.PasscodeRequired("访问口令不正确，请重试")
	}
	mac := shared.SignScopeMAC(s.sessionSecret, f.ID.String(), f.PasscodeHash)
	return f, mac, nil
}

// AuthorizePublicAccess 校验 shareToken 与可选口令 Cookie；allowClosed 控制是否允许只读查看关闭表单。
func (s *Service) AuthorizePublicAccess(ctx context.Context, shareToken, scopeCookie string, allowClosed bool) (*form.Form, error) {
	f, err := s.loadPublicForm(ctx, shareToken)
	if err != nil {
		return nil, err
	}
	if !allowClosed {
		if err := f.CanAcceptPublicSubmission(); err != nil {
			return nil, err
		}
	}
	if f.HasPasscode() && !shared.VerifyScopeMAC(s.sessionSecret, f.ID.String(), f.PasscodeHash, scopeCookie) {
		return nil, shared.PasscodeRequired("请先输入表单访问口令")
	}
	return f, nil
}

// ListAssignees 返回分享链接下可供选择的责任人名单及各自进度摘要。
func (s *Service) ListAssignees(ctx context.Context, shareToken, scopeCookie string) ([]*form.AssigneeProgress, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, true)
	if err != nil {
		return nil, err
	}
	return s.forms.ListAssigneeProgress(ctx, f.ID)
}

// GetAssigneeIssues 返回指定责任人名下的全部问题项（按已退回 → 待整改 → 已整改排序）。
func (s *Service) GetAssigneeIssues(ctx context.Context, shareToken, scopeCookie string, assigneeID uuid.UUID) (*form.Assignee, form.Progress, []*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, true)
	if err != nil {
		return nil, form.Progress{}, nil, err
	}
	a, err := s.forms.GetAssigneeByID(ctx, f.ID, assigneeID)
	if err != nil {
		return nil, form.Progress{}, nil, err
	}
	issues, err := s.forms.ListIssues(ctx, f.ID, form.IssueListFilter{AssigneeID: &assigneeID})
	if err != nil {
		return nil, form.Progress{}, nil, err
	}

	var pending, rectified, rejected int
	for _, iss := range issues {
		switch iss.Status {
		case form.IssueStatusRectified:
			rectified++
		case form.IssueStatusRejected:
			rejected++
		default:
			pending++
		}
	}

	// 移动端展示优先级：已退回置顶 → 待整改其次 → 已整改放下方
	sort.SliceStable(issues, func(i, j int) bool {
		return issuePriority(issues[i].Status) < issuePriority(issues[j].Status)
	})

	return a, form.ComputeProgress(pending, rectified, rejected), issues, nil
}

// SubmitItem 单条整改提交项。
type SubmitItem struct {
	IssueID  uuid.UUID
	Note     string
	PhotoIDs []uuid.UUID
}

// SubmitRectifications 提交或更新单条或多条整改反馈（仅 open 表单允许）。
func (s *Service) SubmitRectifications(ctx context.Context, shareToken, scopeCookie string, assigneeID uuid.UUID, items []SubmitItem) ([]*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return nil, err
	}
	if _, err := s.forms.GetAssigneeByID(ctx, f.ID, assigneeID); err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, shared.Validation("请至少选择一条问题提交整改")
	}

	// 先统一校验所有条目，避免部分提交失败造成混乱
	var allPhotoIDs []uuid.UUID
	for _, item := range items {
		if err := form.ValidateRectificationContent(item.Note, len(item.PhotoIDs), f.RequireRectificationNote); err != nil {
			return nil, err
		}
		iss, err := s.forms.GetIssueByID(ctx, f.ID, item.IssueID)
		if err != nil {
			return nil, err
		}
		if iss.AssigneeID != assigneeID {
			return nil, shared.Forbidden("只能提交当前选中责任人名下的问题")
		}
		allPhotoIDs = append(allPhotoIDs, item.PhotoIDs...)
	}
	if err := s.media.VerifyBelongsToForm(ctx, f.ID, allPhotoIDs); err != nil {
		return nil, err
	}

	now := time.Now().UTC()
	updated := make([]*form.Issue, 0, len(items))
	for _, item := range items {
		iss, err := s.forms.UpsertRectification(ctx, f.ID, item.IssueID, strings.TrimSpace(item.Note), item.PhotoIDs, now)
		if err != nil {
			return nil, err
		}
		updated = append(updated, iss)
	}
	return updated, nil
}

func (s *Service) loadPublicForm(ctx context.Context, shareToken string) (*form.Form, error) {
	f, err := s.forms.GetFormByShareToken(ctx, strings.TrimSpace(shareToken))
	if err != nil {
		return nil, shared.NotFound("表单")
	}
	if f.Status == form.FormStatusDraft {
		return nil, shared.NotFound("表单")
	}
	return f, nil
}

func issuePriority(status form.IssueStatus) int {
	switch status {
	case form.IssueStatusRejected:
		return 0
	case form.IssueStatusPending:
		return 1
	default:
		return 2
	}
}

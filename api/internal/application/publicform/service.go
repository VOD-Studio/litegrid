package publicform

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	appauth "litegrid-api/internal/application/auth"
	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
)

// PublicFormMeta 分享链接对外公开的表单/工作基础信息（不含口令哈希与内部创建人）。
type PublicFormMeta struct {
	ID                       uuid.UUID
	Kind                     form.FormKind
	CollectionMode           form.CollectionMode
	Title                    string
	Description              string
	Status                   form.FormStatus
	RequireRectificationNote bool
	MaxItemsPerAssignee      int
	MaxPhotosPerField        int
	StartDate                *time.Time
	EndDate                  *time.Time
	WarnDaysBefore           int
	UrgentDaysBefore         int
	AllowSelfJoin            bool
	RequireMemberPin         bool
	RequiresPasscode         bool
	Unlocked                 bool
	Overall                  *form.Progress
	UnassignedCount          int
}

// Service 编排免登录分享链接（Share Link）的访问、口令解锁、新增/认领问题与整改提交流程。
type Service struct {
	forms         form.Repository
	media         media.Repository
	auth          *appauth.Service
	sessionSecret string
}

func NewService(forms form.Repository, mediaRepo media.Repository, sessionSecret string) *Service {
	return &Service{forms: forms, media: mediaRepo, sessionSecret: sessionSecret}
}

// WithAuthService 注入账号服务，支持管理员专属分享链接自动同步名下人员并将扫码新建账户自动加入该管理员用户列表。
func (s *Service) WithAuthService(authSvc *appauth.Service) *Service {
	s.auth = authSvc
	return s
}

func (s *Service) resolveAdminWorkspaceOwner(ctx context.Context, f *form.Form) *admin.Admin {
	if s.auth == nil || f == nil || f.Kind != form.FormKindProject {
		return nil
	}
	owner, err := s.auth.GetByShareFormID(ctx, f.ID)
	if err != nil || owner == nil {
		return nil
	}
	return owner
}

// GetFormMeta 返回分享链接对应的表单元信息；draft 状态不可对外暴露；已解锁时附带全表进度与待认领数。
func (s *Service) GetFormMeta(ctx context.Context, shareToken, scopeCookie string) (*PublicFormMeta, error) {
	f, err := s.loadPublicForm(ctx, shareToken)
	if err != nil {
		return nil, err
	}
	unlocked := !f.HasPasscode() || shared.VerifyScopeMAC(s.sessionSecret, f.ID.String(), f.PasscodeHash, scopeCookie)
	meta := &PublicFormMeta{
		ID:                       f.ID,
		Kind:                     f.Kind,
		CollectionMode:           f.CollectionMode,
		Title:                    f.Title,
		Description:              f.Description,
		Status:                   f.Status,
		RequireRectificationNote: f.RequireRectificationNote,
		MaxItemsPerAssignee:      f.MaxItemsPerAssignee,
		MaxPhotosPerField:        f.EffectiveMaxPhotos(),
		StartDate:                f.StartDate,
		EndDate:                  f.EndDate,
		WarnDaysBefore:           f.WarnDaysBefore,
		UrgentDaysBefore:         f.UrgentDaysBefore,
		AllowSelfJoin:            f.AllowSelfJoin,
		RequireMemberPin:         f.RequireMemberPin,
		RequiresPasscode:         f.HasPasscode(),
		Unlocked:                 unlocked,
	}
	if unlocked {
		if prog, pErr := s.forms.GetFormProgress(ctx, f.ID); pErr == nil {
			meta.Overall = &prog
		}
		if cnt, cErr := s.forms.CountUnassignedIssues(ctx, f.ID); cErr == nil {
			meta.UnassignedCount = cnt
		}
	}
	return meta, nil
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

// ListAssignees 返回分享链接下可供选择的责任人名单、全表整体进度与未指派问题数。
// 若该链接是管理员专属分享任务空间，则自动同步该管理员名下所有启用中的普通用户，并汇总其跨容器全部工作任务进度。
func (s *Service) ListAssignees(ctx context.Context, shareToken, scopeCookie string) ([]*form.AssigneeProgress, form.Progress, int, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, true)
	if err != nil {
		return nil, form.Progress{}, 0, err
	}
	if owner := s.resolveAdminWorkspaceOwner(ctx, f); owner != nil {
		members, mErr := s.auth.ListMembersForActor(ctx, owner)
		if mErr != nil {
			return nil, form.Progress{}, 0, mErr
		}
		activeMembers := make([]*admin.Admin, 0, len(members))
		activeIDs := make([]uuid.UUID, 0, len(members))
		for _, m := range members {
			if m.Disabled {
				continue
			}
			activeMembers = append(activeMembers, m)
			activeIDs = append(activeIDs, m.ID)
		}
		var scopedIDs []uuid.UUID
		if owner.Role != admin.RoleSuperAdmin {
			scopedIDs = activeIDs
		}
		tasks, tErr := s.forms.ListAllProjectTasks(ctx, scopedIDs, nil)
		if tErr != nil {
			return nil, form.Progress{}, 0, tErr
		}
		type stat struct{ pending, partial, rectified, rejected int }
		byUserID := make(map[uuid.UUID]*stat, len(activeMembers))
		byName := make(map[string]*stat, len(activeMembers))
		for _, m := range activeMembers {
			st := &stat{}
			byUserID[m.ID] = st
			if key := strings.TrimSpace(m.DisplayName); key != "" {
				if _, exists := byName[key]; !exists {
					byName[key] = st
				}
			}
		}
		var totalP, totalPart, totalRect, totalRej int
		for _, t := range tasks {
			var st *stat
			if t.AssigneeUserID != nil {
				st = byUserID[*t.AssigneeUserID]
			}
			if st == nil {
				st = byName[strings.TrimSpace(t.AssigneeName)]
			}
			if st == nil {
				continue
			}
			switch {
			case t.Status == form.IssueStatusRejected:
				st.rejected++
				totalRej++
			case t.ProgressPct >= 100 || t.Status == form.IssueStatusRectified:
				st.rectified++
				totalRect++
			case t.ProgressPct > 0 || t.Status == form.IssueStatusPartial:
				st.partial++
				totalPart++
			default:
				st.pending++
				totalP++
			}
		}
		result := make([]*form.AssigneeProgress, 0, len(activeMembers))
		for _, m := range activeMembers {
			a, aErr := s.forms.FindOrCreateProjectMemberForUser(ctx, f.ID, m.ID, m.DisplayName, m.Department, m.Phone, m.PinCode)
			if aErr != nil {
				return nil, form.Progress{}, 0, aErr
			}
			st := byUserID[m.ID]
			result = append(result, &form.AssigneeProgress{
				Assignee: a,
				Progress: form.ComputeProgress(st.pending, st.partial, st.rectified, st.rejected),
			})
		}
		return result, form.ComputeProgress(totalP, totalPart, totalRect, totalRej), 0, nil
	}

	list, err := s.forms.ListAssigneeProgress(ctx, f.ID)
	if err != nil {
		return nil, form.Progress{}, 0, err
	}
	overall, err := s.forms.GetFormProgress(ctx, f.ID)
	if err != nil {
		return nil, form.Progress{}, 0, err
	}
	unassignedCnt, err := s.forms.CountUnassignedIssues(ctx, f.ID)
	if err != nil {
		return nil, form.Progress{}, 0, err
	}
	return list, overall, unassignedCnt, nil
}

// ListUnassignedIssues 返回该表单下暂未指派（待认领）的全部问题项。
func (s *Service) ListUnassignedIssues(ctx context.Context, shareToken, scopeCookie string) ([]*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, true)
	if err != nil {
		return nil, err
	}
	issues, err := s.forms.ListIssues(ctx, f.ID, form.IssueListFilter{UnassignedOnly: true})
	if err != nil {
		return nil, err
	}
	sort.SliceStable(issues, func(i, j int) bool {
		return issuePriority(issues[i].Status) < issuePriority(issues[j].Status)
	})
	return issues, nil
}

// GetAssigneeIssues 返回指定责任人名下的全部问题项（按已退回 → 部分整改 → 待整改 → 完全整改排序）。
// 在管理员专属分享任务空间中，自动聚合该成员名下跨容器的全部工作任务。
func (s *Service) GetAssigneeIssues(ctx context.Context, shareToken, scopeCookie string, assigneeID uuid.UUID) (*form.Assignee, form.Progress, []*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, true)
	if err != nil {
		return nil, form.Progress{}, nil, err
	}
	a, err := s.forms.GetAssigneeByID(ctx, f.ID, assigneeID)
	if err != nil {
		return nil, form.Progress{}, nil, err
	}
	var issues []*form.Issue
	if s.resolveAdminWorkspaceOwner(ctx, f) != nil && a.UserID != nil {
		issues, err = s.forms.ListIssuesByUserID(ctx, *a.UserID, nil)
	} else {
		issues, err = s.forms.ListIssues(ctx, f.ID, form.IssueListFilter{AssigneeID: &assigneeID})
	}
	if err != nil {
		return nil, form.Progress{}, nil, err
	}

	var pending, partial, rectified, rejected int
	for _, iss := range issues {
		switch {
		case iss.Status == form.IssueStatusRejected:
			rejected++
		case iss.ProgressPct >= 100 || iss.Status == form.IssueStatusRectified:
			rectified++
		case iss.ProgressPct > 0 || iss.Status == form.IssueStatusPartial:
			partial++
		default:
			pending++
		}
	}

	sort.SliceStable(issues, func(i, j int) bool {
		return issuePriority(issues[i].Status) < issuePriority(issues[j].Status)
	})

	return a, form.ComputeProgress(pending, partial, rectified, rejected), issues, nil
}

// CreatePublicIssueInput 普通用户在分享页随时新增问题的输入（AssigneeID 为 nil 表示暂不指派）。
type CreatePublicIssueInput struct {
	AssigneeID  *uuid.UUID
	Title       string
	Description string
	PhotoIDs    []uuid.UUID
}

// CreatePublicIssue 普通用户在分享页新增待整改问题（可指派给名单内某人，也可暂不指派）。
func (s *Service) CreatePublicIssue(ctx context.Context, shareToken, scopeCookie string, in CreatePublicIssueInput) (*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return nil, err
	}
	title := strings.TrimSpace(in.Title)
	desc := strings.TrimSpace(in.Description)
	if err := form.ValidateIssueContent(title, desc, len(in.PhotoIDs)); err != nil {
		return nil, err
	}
	if len(in.PhotoIDs) > f.EffectiveMaxPhotos() {
		return nil, shared.Validation("问题现场照片数量超出表单上限")
	}
	if err := s.media.VerifyBelongsToForm(ctx, f.ID, in.PhotoIDs); err != nil {
		return nil, err
	}

	var assigneeID *uuid.UUID
	if in.AssigneeID != nil && *in.AssigneeID != uuid.Nil {
		a, err := s.forms.GetAssigneeByID(ctx, f.ID, *in.AssigneeID)
		if err != nil {
			return nil, err
		}
		idCopy := a.ID
		assigneeID = &idCopy
	}

	now := time.Now().UTC()
	iss := &form.Issue{
		ID:          uuid.New(),
		FormID:      f.ID,
		AssigneeID:  assigneeID,
		Title:       title,
		Description: desc,
		Status:      form.IssueStatusPending,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if err := s.forms.CreateIssue(ctx, iss, in.PhotoIDs); err != nil {
		return nil, err
	}
	return s.forms.GetIssueByID(ctx, f.ID, iss.ID)
}

// ClaimIssue 责任人认领一条未指派问题到自己名下（仅 open 表单允许）。
func (s *Service) ClaimIssue(ctx context.Context, shareToken, scopeCookie string, issueID, assigneeID uuid.UUID) (*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return nil, err
	}
	if _, err := s.forms.GetAssigneeByID(ctx, f.ID, assigneeID); err != nil {
		return nil, err
	}
	return s.forms.ClaimIssue(ctx, f.ID, issueID, assigneeID, time.Now().UTC())
}

// SubmitItem 单条整改提交项；Status 默认为 rectified（完全整改），可选 partial（部分整改）。
type SubmitItem struct {
	IssueID          uuid.UUID
	Title            *string
	Description      *string
	OriginalPhotoIDs []uuid.UUID
	Status           form.IssueStatus
	Note             string
	PhotoIDs         []uuid.UUID
}

// SelfReportItem 责任人自主新增的单条整改项（包含可选标题、问题描述、现场照片、整改后照片与可选说明）。
type SelfReportItem struct {
	Title                 string
	Description           string
	OriginalPhotoIDs      []uuid.UUID
	Status                form.IssueStatus
	RectificationPhotoIDs []uuid.UUID
	Note                  string
}

// CreateSelfReportSubmissions 责任人一次性新增并提交 1 条或多条自主填报整改项（仅 open 表单允许）。
func (s *Service) CreateSelfReportSubmissions(
	ctx context.Context,
	shareToken, scopeCookie string,
	assigneeID uuid.UUID,
	items []SelfReportItem,
) ([]*form.Issue, error) {
	f, err := s.AuthorizePublicAccess(ctx, shareToken, scopeCookie, false)
	if err != nil {
		return nil, err
	}
	if _, err := s.forms.GetAssigneeByID(ctx, f.ID, assigneeID); err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, shared.Validation("请至少添加 1 项整改后再提交")
	}
	if len(items) > 20 {
		return nil, shared.Validation("单次最多同时提交 20 项整改")
	}

	if f.MaxItemsPerAssignee > 0 {
		existingCnt, err := s.forms.CountAssigneeIssues(ctx, f.ID, assigneeID)
		if err != nil {
			return nil, err
		}
		if existingCnt+len(items) > f.MaxItemsPerAssignee {
			return nil, shared.Validation("已超出本表单每位责任人最多可提交的整改项数限制")
		}
	}

	maxPhotos := f.EffectiveMaxPhotos()
	var allPhotoIDs []uuid.UUID
	now := time.Now().UTC()
	records := make([]form.SelfReportRecord, 0, len(items))

	for _, it := range items {
		title := strings.TrimSpace(it.Title)
		desc := strings.TrimSpace(it.Description)
		if desc == "" && title == "" {
			return nil, shared.Validation("请填写问题标题或描述")
		}
		if len(it.OriginalPhotoIDs) < 1 {
			return nil, shared.Validation("请至少上传 1 张问题现场照片")
		}
		if len(it.OriginalPhotoIDs) > maxPhotos {
			return nil, shared.Validation("问题现场照片数量超出表单上限")
		}
		targetStatus := it.Status
		if targetStatus == "" {
			targetStatus = form.IssueStatusRectified
		}
		if err := form.ValidateRectification(targetStatus, it.Note, len(it.RectificationPhotoIDs), f.RequireRectificationNote); err != nil {
			return nil, err
		}
		if len(it.RectificationPhotoIDs) > maxPhotos {
			return nil, shared.Validation("整改后照片数量超出表单上限")
		}

		allPhotoIDs = append(allPhotoIDs, it.OriginalPhotoIDs...)
		allPhotoIDs = append(allPhotoIDs, it.RectificationPhotoIDs...)
		idCopy := assigneeID
		records = append(records, form.SelfReportRecord{
			Issue: &form.Issue{
				ID:          uuid.New(),
				FormID:      f.ID,
				AssigneeID:  &idCopy,
				Title:       title,
				Description: desc,
				Status:      targetStatus,
				CreatedAt:   now,
				UpdatedAt:   now,
			},
			OriginalPhotoIDs:      it.OriginalPhotoIDs,
			RectificationPhotoIDs: it.RectificationPhotoIDs,
			Note:                  strings.TrimSpace(it.Note),
			SubmittedAt:           now,
		})
	}

	if err := s.media.VerifyBelongsToForm(ctx, f.ID, allPhotoIDs); err != nil {
		return nil, err
	}

	return s.forms.CreateSelfReportSubmissions(ctx, f.ID, records)
}

// SubmitRectifications 提交或更新单条或多条整改反馈（支持 partial 部分整改 / rectified 完全整改；仅 open 表单允许）。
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

	maxPhotos := f.EffectiveMaxPhotos()
	var allPhotoIDs []uuid.UUID
	resolvedStatuses := make([]form.IssueStatus, len(items))
	for idx, item := range items {
		targetStatus := item.Status
		if targetStatus == "" {
			targetStatus = form.IssueStatusRectified
		}
		if err := form.ValidateRectification(targetStatus, item.Note, len(item.PhotoIDs), f.RequireRectificationNote); err != nil {
			return nil, err
		}
		if len(item.PhotoIDs) > maxPhotos {
			return nil, shared.Validation("整改后照片数量超出表单上限")
		}
		resolvedStatuses[idx] = targetStatus

		iss, err := s.forms.GetIssueByID(ctx, f.ID, item.IssueID)
		if err != nil {
			return nil, err
		}
		if iss.AssigneeID == nil || *iss.AssigneeID != assigneeID {
			return nil, shared.Forbidden("只能提交当前选中责任人名下的问题（未指派问题请先认领）")
		}
		if item.Title != nil && len([]rune(strings.TrimSpace(*item.Title))) > 120 {
			return nil, shared.Validation("问题标题最多 120 字")
		}
		if item.Description != nil || len(item.OriginalPhotoIDs) > 0 {
			if item.Description != nil && strings.TrimSpace(*item.Description) == "" && (item.Title == nil || strings.TrimSpace(*item.Title) == "") && strings.TrimSpace(iss.Title) == "" {
				return nil, shared.Validation("问题描述不能为空")
			}
			if len(item.OriginalPhotoIDs) > maxPhotos {
				return nil, shared.Validation("问题现场照片数量超出表单上限")
			}
			allPhotoIDs = append(allPhotoIDs, item.OriginalPhotoIDs...)
		}
		allPhotoIDs = append(allPhotoIDs, item.PhotoIDs...)
	}
	if err := s.media.VerifyBelongsToForm(ctx, f.ID, allPhotoIDs); err != nil {
		return nil, err
	}

	now := time.Now().UTC()
	updated := make([]*form.Issue, 0, len(items))
	for idx, item := range items {
		targetStatus := resolvedStatuses[idx]
		var iss *form.Issue
		if item.Title != nil || item.Description != nil || len(item.OriginalPhotoIDs) > 0 {
			existing, err := s.forms.GetIssueByID(ctx, f.ID, item.IssueID)
			if err != nil {
				return nil, err
			}
			title := existing.Title
			if item.Title != nil {
				title = strings.TrimSpace(*item.Title)
			}
			desc := existing.Description
			if item.Description != nil {
				desc = strings.TrimSpace(*item.Description)
			}
			origIDs := item.OriginalPhotoIDs
			if origIDs == nil {
				origIDs = make([]uuid.UUID, 0, len(existing.OriginalPhotos))
				for _, p := range existing.OriginalPhotos {
					origIDs = append(origIDs, p.MediaID)
				}
			}
			iss, err = s.forms.UpdateSelfReportSubmission(ctx, f.ID, item.IssueID, title, desc, origIDs, targetStatus, strings.TrimSpace(item.Note), item.PhotoIDs, now)
			if err != nil {
				return nil, err
			}
		} else {
			iss, err = s.forms.UpsertRectification(ctx, f.ID, item.IssueID, targetStatus, strings.TrimSpace(item.Note), item.PhotoIDs, now)
			if err != nil {
				return nil, err
			}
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
	case form.IssueStatusPartial:
		return 1
	case form.IssueStatusPending:
		return 2
	default:
		return 3
	}
}

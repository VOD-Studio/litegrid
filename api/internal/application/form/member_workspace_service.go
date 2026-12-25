package form

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
)

// TaskRef 表示跨容器操作时的单条任务定位（form_id + issue_id）。
type TaskRef struct {
	FormID  uuid.UUID
	IssueID uuid.UUID
}

// EnsureDefaultTaskContainer 返回或自动创建一个默认开放状态工作任务空间，确保管理员直接指派或成员零前置自建任务均可无缝落库。
func (s *Service) EnsureDefaultTaskContainer(ctx context.Context, creatorID uuid.UUID, preferredAdminID *uuid.UUID) (*form.Form, error) {
	existing, err := s.forms.FindFirstOpenProjectForm(ctx, preferredAdminID)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return existing, nil
	}
	shareToken, err := shared.NewHighEntropyToken(24)
	if err != nil {
		return nil, shared.Internal("生成默认任务空间分享令牌失败", err)
	}
	now := time.Now().UTC()
	f := &form.Form{
		ID:                       uuid.New(),
		Kind:                     form.FormKindProject,
		CollectionMode:           form.CollectionModeAssigned,
		Title:                    "常规工作任务",
		Description:              "系统默认任务空间（按人员聚合展示）",
		Status:                   form.FormStatusOpen,
		RequireRectificationNote: false,
		MaxItemsPerAssignee:      50,
		MaxPhotosPerField:        form.DefaultMaxPhotos,
		DueDays:                  0,
		WarnDaysBefore:           form.DefaultWarnDaysBefore,
		UrgentDaysBefore:         form.DefaultUrgentDaysBefore,
		AllowSelfJoin:            true,
		RequireMemberPin:         false,
		ShareToken:               shareToken,
		CreatedBy:                creatorID,
		CreatedAt:                now,
		UpdatedAt:                now,
	}
	if err := s.forms.CreateForm(ctx, f); err != nil {
		return nil, err
	}
	return f, nil
}

// EnsureAdminShareWorkspace 为指定管理员返回（或自动创建）专属的开放任务分享空间（绑定 admins.share_form_id），
// 确保每位管理员拥有唯一二维码与分享链接，且不混入历史旧工作表单的标题或残留数据。
func (s *Service) EnsureAdminShareWorkspace(ctx context.Context, actor *admin.Admin, bindShareForm func(ctx context.Context, adminID, formID uuid.UUID) error) (*form.Form, error) {
	if actor == nil {
		return nil, shared.Unauthorized("请先登录")
	}
	if actor.ShareFormID != nil && *actor.ShareFormID != uuid.Nil {
		existing, err := s.forms.GetFormByID(ctx, *actor.ShareFormID)
		if err == nil && existing != nil && existing.Kind == form.FormKindProject && existing.Status == form.FormStatusOpen {
			return existing, nil
		}
	}
	shareToken, err := shared.NewHighEntropyToken(24)
	if err != nil {
		return nil, shared.Internal("生成管理员分享链接令牌失败", err)
	}
	ownerName := strings.TrimSpace(actor.DisplayName)
	title := "工作任务填报空间"
	if ownerName != "" {
		title = ownerName + "的工作任务空间"
	}
	now := time.Now().UTC()
	f := &form.Form{
		ID:                       uuid.New(),
		Kind:                     form.FormKindProject,
		CollectionMode:           form.CollectionModeAssigned,
		Title:                    title,
		Description:              "选择您的姓名进入个人任务看板，或新建账户加入协作，随时填报任务进度与上传现场照片。",
		Status:                   form.FormStatusOpen,
		RequireRectificationNote: false,
		MaxItemsPerAssignee:      50,
		MaxPhotosPerField:        form.DefaultMaxPhotos,
		DueDays:                  0,
		WarnDaysBefore:           form.DefaultWarnDaysBefore,
		UrgentDaysBefore:         form.DefaultUrgentDaysBefore,
		AllowSelfJoin:            true,
		RequireMemberPin:         false,
		ShareToken:               shareToken,
		CreatedBy:                actor.ID,
		CreatedAt:                now,
		UpdatedAt:                now,
	}
	if err := s.forms.CreateForm(ctx, f); err != nil {
		return nil, err
	}
	if bindShareForm != nil {
		if err := bindShareForm(ctx, actor.ID, f.ID); err != nil {
			return nil, err
		}
	}
	idCopy := f.ID
	actor.ShareFormID = &idCopy
	return f, nil
}

// ListAllProjectTasks 返回全量或指定人员集合的全部工作任务（可选包含管理员名下未指派任务）。
func (s *Service) ListAllProjectTasks(ctx context.Context, userIDs []uuid.UUID, ownerAdminID *uuid.UUID) ([]*form.Issue, error) {
	return s.forms.ListAllProjectTasks(ctx, userIDs, ownerAdminID)
}

// ListAllRectificationIssuesForUsers 返回全量或指定人员集合的全部整改问题项。
func (s *Service) ListAllRectificationIssuesForUsers(ctx context.Context, userIDs []uuid.UUID) ([]*form.Issue, error) {
	return s.forms.ListAllRectificationIssuesForUsers(ctx, userIDs)
}

// ListAllMemberRectifications 返回指定普通用户在全系统所有整改表单中关联的表单及个人问题项。
func (s *Service) ListAllMemberRectifications(ctx context.Context, userID uuid.UUID) ([]*form.MemberRectificationForm, error) {
	return s.forms.ListAllMemberRectifications(ctx, userID)
}

// ListTaskProgressLogsByUserID 返回指定普通用户名下全部任务的最近进度日志。
func (s *Service) ListTaskProgressLogsByUserID(ctx context.Context, userID uuid.UUID, limit int) ([]*form.TaskProgressLog, error) {
	return s.forms.ListTaskProgressLogsByUserID(ctx, userID, limit)
}

// ListRecentTaskProgressLogs 返回全量或指定人员集合的最近任务进度日志。
func (s *Service) ListRecentTaskProgressLogs(ctx context.Context, userIDs []uuid.UUID, limit int) ([]*form.TaskProgressLog, error) {
	return s.forms.ListRecentTaskProgressLogs(ctx, userIDs, limit)
}

// GetMemberDailyTrend 返回单个人员在指定日期范围内的按日任务与整改推进趋势。
func (s *Service) GetMemberDailyTrend(ctx context.Context, userID uuid.UUID, from, to time.Time, tzName string) ([]form.MemberDailyTrendPoint, error) {
	return s.forms.GetMemberDailyTrend(ctx, userID, from, to, tzName)
}

// EnsureMemberShareLink 返回（或在需要时自动准备）指定成员的免登扫码直达路径 /p/<token>?a=<assigneeId>。
func (s *Service) EnsureMemberShareLink(ctx context.Context, actorID uuid.UUID, member *admin.Admin) (string, error) {
	if member == nil {
		return "", nil
	}
	if token, assigneeID, found, err := s.forms.FindPrimaryMemberShareLink(ctx, member.ID); err != nil {
		return "", err
	} else if found {
		return "/p/" + token + "?a=" + assigneeID.String(), nil
	}
	container, err := s.EnsureDefaultTaskContainer(ctx, actorID, &actorID)
	if err != nil {
		return "", err
	}
	a, err := s.forms.FindOrCreateProjectMemberForUser(
		ctx, container.ID, member.ID,
		member.DisplayName, member.Department, member.Phone, member.PinCode,
	)
	if err != nil {
		return "", err
	}
	return "/p/" + container.ShareToken + "?a=" + a.ID.String(), nil
}

// CreateMemberSelfTasksDirect 普通用户零前置条件直接给自己批量创建任务（自动复用或创建默认任务空间）。
func (s *Service) CreateMemberSelfTasksDirect(ctx context.Context, user *admin.Admin, items []BatchIssueItemInput) (*CreateIssuesBatchResult, uuid.UUID, error) {
	if user == nil {
		return nil, uuid.Nil, shared.Unauthorized("请先登录")
	}
	var targetFormID uuid.UUID
	existingProjects, err := s.forms.ListFormSummariesByUserID(ctx, user.ID)
	if err != nil {
		return nil, uuid.Nil, err
	}
	for _, p := range existingProjects {
		if p.Form != nil && p.Form.Status == form.FormStatusOpen {
			targetFormID = p.Form.ID
			break
		}
	}
	if targetFormID == uuid.Nil {
		container, err := s.EnsureDefaultTaskContainer(ctx, user.ID, nil)
		if err != nil {
			return nil, uuid.Nil, err
		}
		targetFormID = container.ID
	}
	res, err := s.CreateMemberTasksBatch(ctx, user, targetFormID, items)
	if err != nil {
		return nil, uuid.Nil, err
	}
	return res, targetFormID, nil
}

// ReassignTasksToUser 支持跨容器将一批任务批量转派给指定系统普通用户（targetUserID 为 nil 表示设为未指派）。
func (s *Service) ReassignTasksToUser(ctx context.Context, actor *admin.Admin, refs []TaskRef, targetUserID *uuid.UUID) (int, error) {
	if len(refs) == 0 {
		return 0, shared.Validation("请至少选择 1 条任务")
	}
	byForm := make(map[uuid.UUID][]uuid.UUID)
	for _, ref := range refs {
		if ref.FormID == uuid.Nil || ref.IssueID == uuid.Nil {
			continue
		}
		byForm[ref.FormID] = append(byForm[ref.FormID], ref.IssueID)
	}
	if len(byForm) == 0 {
		return 0, shared.Validation("请至少选择 1 条有效任务")
	}

	actorName := "管理员"
	var actorUID *uuid.UUID
	if actor != nil {
		uid := actor.ID
		actorUID = &uid
		actorName = strings.TrimSpace(actor.DisplayName) + "（管理员）"
	}
	now := time.Now().UTC()
	totalUpdated := 0
	for formID, issueIDs := range byForm {
		var targetAssigneeID *uuid.UUID
		if targetUserID != nil {
			if _, _, err := s.forms.AddUsersToProject(ctx, formID, []uuid.UUID{*targetUserID}); err != nil {
				return totalUpdated, err
			}
			a, err := s.forms.FindAssigneeByUserID(ctx, formID, *targetUserID)
			if err != nil {
				return totalUpdated, shared.NotFound("目标用户")
			}
			aid := a.ID
			targetAssigneeID = &aid
		}
		n, err := s.forms.BatchReassignIssues(ctx, formID, issueIDs, targetAssigneeID, actorUID, actorName, now)
		if err != nil {
			return totalUpdated, err
		}
		totalUpdated += n
	}
	return totalUpdated, nil
}

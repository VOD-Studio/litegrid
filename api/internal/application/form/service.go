package form

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
)

const defaultReportTimezone = "Asia/Shanghai"

// Service 编排后台管理端的 Form、Assignee、Issue、Progress、每日报表与退回用例。
type Service struct {
	forms form.Repository
	media media.Repository
}

func NewService(forms form.Repository, mediaRepo media.Repository) *Service {
	return &Service{forms: forms, media: mediaRepo}
}

// CreateFormInput 创建表单/工作输入。
type CreateFormInput struct {
	Kind                     form.FormKind
	CollectionMode           form.CollectionMode
	Title                    string
	Description              string
	Status                   form.FormStatus
	RequireRectificationNote bool
	MaxItemsPerAssignee      int
	MaxPhotosPerField        int
	// DueDays 整改期限天数；0 表示不设期限
	DueDays            int
	StartDate          *time.Time
	EndDate            *time.Time
	WarnDaysBefore     *int
	UrgentDaysBefore   *int
	AllowSelfJoin      *bool
	RequireMemberPin   *bool
	Passcode           string
	ParentProjectID    *uuid.UUID
	SyncProjectMembers *bool
	CreatedBy          uuid.UUID
}

// CreateForm 创建新的整改表单或工作并生成高熵 Share Link 令牌。
func (s *Service) CreateForm(ctx context.Context, in CreateFormInput) (*form.Form, error) {
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, shared.Validation("标题不能为空")
	}
	kind := in.Kind
	if kind == "" {
		kind = form.FormKindRectification
	}
	if !form.ValidFormKind(kind) {
		return nil, shared.Validation("无效的类型")
	}
	var parentTitle string
	if in.ParentProjectID != nil {
		if kind != form.FormKindRectification {
			return nil, shared.Validation("只有整改表单可以归属到工作")
		}
		parent, err := s.forms.GetFormByID(ctx, *in.ParentProjectID)
		if err != nil {
			return nil, shared.NotFound("所属工作")
		}
		if parent.Kind != form.FormKindProject {
			return nil, shared.Validation("所属目标必须是工作")
		}
		parentTitle = parent.Title
	}
	mode := in.CollectionMode
	if mode == "" {
		if kind == form.FormKindProject {
			mode = form.CollectionModeAssigned
		} else {
			mode = form.CollectionModeSelfReport
		}
	}
	if !form.ValidCollectionMode(mode) {
		return nil, shared.Validation("无效的收集模式")
	}
	status := in.Status
	if status == "" {
		status = form.FormStatusOpen
	}
	if !form.ValidFormStatus(status) {
		return nil, shared.Validation("无效的表单状态")
	}
	if in.MaxItemsPerAssignee < 0 || in.MaxItemsPerAssignee > 100 {
		return nil, shared.Validation("每人最多添加项数须在 0 到 100 之间")
	}
	maxPhotos := in.MaxPhotosPerField
	if maxPhotos == 0 {
		maxPhotos = form.DefaultMaxPhotos
	}
	if maxPhotos < 1 || maxPhotos > form.MaxRectificationPhotos {
		return nil, shared.Validation("单字段照片上限须在 1 到 9 张之间")
	}
	if err := form.ValidateDueDays(in.DueDays); err != nil {
		return nil, err
	}
	if err := form.ValidateTaskSchedule(in.StartDate, in.EndDate); err != nil {
		return nil, err
	}
	warnDays := form.DefaultWarnDaysBefore
	urgentDays := form.DefaultUrgentDaysBefore
	if in.WarnDaysBefore != nil {
		warnDays = *in.WarnDaysBefore
	}
	if in.UrgentDaysBefore != nil {
		urgentDays = *in.UrgentDaysBefore
	}
	if err := form.ValidateAlertThresholds(warnDays, urgentDays); err != nil {
		return nil, err
	}
	allowSelfJoin := true
	if in.AllowSelfJoin != nil {
		allowSelfJoin = *in.AllowSelfJoin
	}
	requireMemberPin := false
	if in.RequireMemberPin != nil {
		requireMemberPin = *in.RequireMemberPin
	}
	passcodeHash, err := hashOptionalPasscode(in.Passcode)
	if err != nil {
		return nil, err
	}
	token, err := shared.NewHighEntropyToken(24)
	if err != nil {
		return nil, shared.Internal("生成分享令牌失败", err)
	}
	now := time.Now().UTC()
	f := &form.Form{
		ID:                       uuid.New(),
		Kind:                     kind,
		CollectionMode:           mode,
		Title:                    title,
		Description:              strings.TrimSpace(in.Description),
		Status:                   status,
		RequireRectificationNote: in.RequireRectificationNote,
		MaxItemsPerAssignee:      in.MaxItemsPerAssignee,
		MaxPhotosPerField:        maxPhotos,
		DueDays:                  in.DueDays,
		StartDate:                in.StartDate,
		EndDate:                  in.EndDate,
		WarnDaysBefore:           warnDays,
		UrgentDaysBefore:         urgentDays,
		AllowSelfJoin:            allowSelfJoin,
		RequireMemberPin:         requireMemberPin,
		ShareToken:               token,
		PasscodeHash:             passcodeHash,
		ParentProjectID:          in.ParentProjectID,
		ParentProjectTitle:       parentTitle,
		CreatedBy:                in.CreatedBy,
		CreatedAt:                now,
		UpdatedAt:                now,
	}
	if err := s.forms.CreateForm(ctx, f); err != nil {
		return nil, err
	}
	// 工作内新建整改表单时默认自动带入工作成员名单（携带 user_id）
	if f.ParentProjectID != nil && (in.SyncProjectMembers == nil || *in.SyncProjectMembers) {
		_, _, _ = s.forms.SyncProjectMembersToForm(ctx, *f.ParentProjectID, f.ID)
	}
	return f, nil
}

func (s *Service) ListForms(ctx context.Context, filter form.FormListFilter) ([]*form.FormSummary, error) {
	return s.forms.ListFormSummaries(ctx, filter)
}

func (s *Service) GetForm(ctx context.Context, id uuid.UUID) (*form.Form, form.Progress, error) {
	f, err := s.forms.GetFormByID(ctx, id)
	if err != nil {
		return nil, form.Progress{}, err
	}
	prog, err := s.forms.GetFormProgress(ctx, id)
	if err != nil {
		return nil, form.Progress{}, err
	}
	return f, prog, nil
}

// UpdateFormInput 更新表单/工作基础配置输入。
type UpdateFormInput struct {
	CollectionMode           *form.CollectionMode
	Title                    *string
	Description              *string
	Status                   *form.FormStatus
	RequireRectificationNote *bool
	MaxItemsPerAssignee      *int
	MaxPhotosPerField        *int
	// DueDays 整改期限天数；nil 表示不修改，0 表示取消期限
	DueDays            *int
	StartDate          *time.Time
	EndDate            *time.Time
	ClearDates         bool
	WarnDaysBefore     *int
	UrgentDaysBefore   *int
	AllowSelfJoin      *bool
	RequireMemberPin   *bool
	ParentProjectID    *uuid.UUID
	ClearParentProject bool
	// Passcode 为 nil 表示不修改；为空字符串表示清除口令；非空表示设置新口令（4-16 字符）
	Passcode *string
}

func (s *Service) UpdateForm(ctx context.Context, id uuid.UUID, in UpdateFormInput) (*form.Form, error) {
	f, err := s.forms.GetFormByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if in.CollectionMode != nil {
		if !form.ValidCollectionMode(*in.CollectionMode) {
			return nil, shared.Validation("无效的收集模式")
		}
		f.CollectionMode = *in.CollectionMode
	}
	if in.Title != nil {
		trimmed := strings.TrimSpace(*in.Title)
		if trimmed == "" {
			return nil, shared.Validation("标题不能为空")
		}
		f.Title = trimmed
	}
	if in.Description != nil {
		f.Description = strings.TrimSpace(*in.Description)
	}
	if in.Status != nil {
		if !form.ValidFormStatus(*in.Status) {
			return nil, shared.Validation("无效的表单状态")
		}
		f.Status = *in.Status
	}
	if in.RequireRectificationNote != nil {
		f.RequireRectificationNote = *in.RequireRectificationNote
	}
	if in.MaxItemsPerAssignee != nil {
		if *in.MaxItemsPerAssignee < 0 || *in.MaxItemsPerAssignee > 100 {
			return nil, shared.Validation("每人最多添加项数须在 0 到 100 之间")
		}
		f.MaxItemsPerAssignee = *in.MaxItemsPerAssignee
	}
	if in.MaxPhotosPerField != nil {
		if *in.MaxPhotosPerField < 1 || *in.MaxPhotosPerField > form.MaxRectificationPhotos {
			return nil, shared.Validation("单字段照片上限须在 1 到 9 张之间")
		}
		f.MaxPhotosPerField = *in.MaxPhotosPerField
	}
	if in.DueDays != nil {
		if err := form.ValidateDueDays(*in.DueDays); err != nil {
			return nil, err
		}
		f.DueDays = *in.DueDays
	}
	if in.ClearDates {
		f.StartDate = nil
		f.EndDate = nil
	} else {
		if in.StartDate != nil {
			f.StartDate = in.StartDate
		}
		if in.EndDate != nil {
			f.EndDate = in.EndDate
		}
		if err := form.ValidateTaskSchedule(f.StartDate, f.EndDate); err != nil {
			return nil, err
		}
	}
	if in.WarnDaysBefore != nil || in.UrgentDaysBefore != nil {
		w := f.WarnDaysBefore
		u := f.UrgentDaysBefore
		if in.WarnDaysBefore != nil {
			w = *in.WarnDaysBefore
		}
		if in.UrgentDaysBefore != nil {
			u = *in.UrgentDaysBefore
		}
		if err := form.ValidateAlertThresholds(w, u); err != nil {
			return nil, err
		}
		f.WarnDaysBefore = w
		f.UrgentDaysBefore = u
	}
	if in.AllowSelfJoin != nil {
		f.AllowSelfJoin = *in.AllowSelfJoin
	}
	if in.RequireMemberPin != nil {
		f.RequireMemberPin = *in.RequireMemberPin
	}
	if in.ClearParentProject {
		f.ParentProjectID = nil
		f.ParentProjectTitle = ""
	} else if in.ParentProjectID != nil {
		if f.Kind != form.FormKindRectification {
			return nil, shared.Validation("只有整改表单可以关联所属工作")
		}
		parent, err := s.forms.GetFormByID(ctx, *in.ParentProjectID)
		if err != nil {
			return nil, shared.NotFound("所属工作")
		}
		if parent.Kind != form.FormKindProject {
			return nil, shared.Validation("所属目标必须是工作")
		}
		f.ParentProjectID = in.ParentProjectID
		f.ParentProjectTitle = parent.Title
	}
	if in.Passcode != nil {
		hash, err := hashOptionalPasscode(*in.Passcode)
		if err != nil {
			return nil, err
		}
		f.PasscodeHash = hash
	}
	f.UpdatedAt = time.Now().UTC()
	if err := s.forms.UpdateForm(ctx, f); err != nil {
		return nil, err
	}
	return f, nil
}

// DuplicateFormInput 复制表单输入。
type DuplicateFormInput struct {
	Title         string
	CopyAssignees bool
	CopyIssues    bool
	CreatedBy     uuid.UUID
}

// DuplicateForm 基于现有表单生成新的草稿副本（重新生成分享令牌，清除访问口令）。
func (s *Service) DuplicateForm(ctx context.Context, sourceID uuid.UUID, in DuplicateFormInput) (*form.Form, error) {
	src, err := s.forms.GetFormByID(ctx, sourceID)
	if err != nil {
		return nil, err
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = src.Title + "（副本）"
	}
	if len([]rune(title)) > 120 {
		runes := []rune(title)
		title = string(runes[:120])
	}
	token, err := shared.NewHighEntropyToken(24)
	if err != nil {
		return nil, shared.Internal("生成分享令牌失败", err)
	}
	now := time.Now().UTC()
	next := &form.Form{
		ID:                       uuid.New(),
		Kind:                     src.Kind,
		CollectionMode:           src.CollectionMode,
		Title:                    title,
		Description:              src.Description,
		Status:                   form.FormStatusDraft,
		RequireRectificationNote: src.RequireRectificationNote,
		MaxItemsPerAssignee:      src.MaxItemsPerAssignee,
		MaxPhotosPerField:        src.EffectiveMaxPhotos(),
		DueDays:                  src.DueDays,
		ShareToken:               token,
		PasscodeHash:             "",
		ParentProjectID:          src.ParentProjectID,
		ParentProjectTitle:       src.ParentProjectTitle,
		CreatedBy:                in.CreatedBy,
		CreatedAt:                now,
		UpdatedAt:                now,
	}
	if err := s.forms.DuplicateForm(ctx, sourceID, next, in.CopyAssignees, in.CopyIssues); err != nil {
		return nil, err
	}
	return next, nil
}

// RotateShareLink 重置表单的 Share Link 令牌，使旧链接立即失效。
func (s *Service) RotateShareLink(ctx context.Context, id uuid.UUID) (*form.Form, error) {
	f, err := s.forms.GetFormByID(ctx, id)
	if err != nil {
		return nil, err
	}
	token, err := shared.NewHighEntropyToken(24)
	if err != nil {
		return nil, shared.Internal("生成新分享令牌失败", err)
	}
	f.ShareToken = token
	f.UpdatedAt = time.Now().UTC()
	if err := s.forms.UpdateForm(ctx, f); err != nil {
		return nil, err
	}
	return f, nil
}

func (s *Service) DeleteForm(ctx context.Context, id uuid.UUID) error {
	return s.forms.DeleteForm(ctx, id)
}

// ============================================================
// Assignee 名单管理
// ============================================================

func (s *Service) ListAssignees(ctx context.Context, formID uuid.UUID) ([]*form.Assignee, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	return s.forms.ListAssignees(ctx, formID)
}

func (s *Service) CreateAssignee(ctx context.Context, formID uuid.UUID, name, label string) (*form.Assignee, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	name = strings.TrimSpace(name)
	label = strings.TrimSpace(label)
	if name == "" {
		return nil, shared.Validation("责任人姓名不能为空")
	}
	a := &form.Assignee{
		ID:        uuid.New(),
		FormID:    formID,
		Name:      name,
		Label:     label,
		CreatedAt: time.Now().UTC(),
	}
	created, skipped, err := s.forms.CreateAssigneesBatch(ctx, formID, []form.Assignee{*a})
	if err != nil {
		return nil, err
	}
	if skipped > 0 || len(created) == 0 {
		return nil, shared.Conflict("该表单内已存在相同姓名与标签的责任人，请补充区分标签")
	}
	return created[0], nil
}

// BatchPasteAssignees 解析多行粘贴文本并批量导入责任人，支持「姓名」「姓名,标签」「姓名\t标签」「姓名（标签）」。
func (s *Service) BatchPasteAssignees(ctx context.Context, formID uuid.UUID, rawText string) ([]*form.Assignee, int, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, 0, err
	}
	items := ParseAssigneeLines(rawText)
	if len(items) == 0 {
		return nil, 0, shared.Validation("请至少输入一位有效的责任人姓名")
	}
	return s.forms.CreateAssigneesBatch(ctx, formID, items)
}

// CopyAssigneesFromForm 从历史表单一键复制责任人名单到当前表单（已存在则自动跳过）。
func (s *Service) CopyAssigneesFromForm(ctx context.Context, targetFormID, sourceFormID uuid.UUID) ([]*form.Assignee, int, error) {
	if targetFormID == sourceFormID {
		return nil, 0, shared.Validation("不能从当前表单自身复制名单")
	}
	if _, err := s.forms.GetFormByID(ctx, targetFormID); err != nil {
		return nil, 0, err
	}
	if _, err := s.forms.GetFormByID(ctx, sourceFormID); err != nil {
		return nil, 0, err
	}
	sourceList, err := s.forms.ListAssignees(ctx, sourceFormID)
	if err != nil {
		return nil, 0, err
	}
	if len(sourceList) == 0 {
		return []*form.Assignee{}, 0, nil
	}
	items := make([]form.Assignee, 0, len(sourceList))
	for _, a := range sourceList {
		items = append(items, form.Assignee{Name: a.Name, Label: a.Label})
	}
	return s.forms.CreateAssigneesBatch(ctx, targetFormID, items)
}

func (s *Service) UpdateAssignee(ctx context.Context, formID, assigneeID uuid.UUID, name, label string) (*form.Assignee, error) {
	a, err := s.forms.GetAssigneeByID(ctx, formID, assigneeID)
	if err != nil {
		return nil, err
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, shared.Validation("责任人姓名不能为空")
	}
	a.Name = name
	a.Label = strings.TrimSpace(label)
	if err := s.forms.UpdateAssignee(ctx, a); err != nil {
		return nil, err
	}
	return a, nil
}

func (s *Service) DeleteAssignee(ctx context.Context, formID, assigneeID uuid.UUID, force bool) error {
	if !force {
		cnt, err := s.forms.CountAssigneeIssues(ctx, formID, assigneeID)
		if err != nil {
			return err
		}
		if cnt > 0 {
			return shared.Conflict("该责任人名下存在问题项，请确认强制删除或先转移问题")
		}
	}
	return s.forms.DeleteAssignee(ctx, formID, assigneeID)
}

// ProgressOverview 表单概览所需的整体进度、按人进度、未指派数、今日新增与最近动态。
type ProgressOverview struct {
	Overall                form.Progress
	Assignees              []*form.AssigneeProgress
	UnassignedCount        int
	SubmittedAssigneeCount int
	TodaySubmittedCount    int
	RecentActivity         []form.ActivityEvent
}

func (s *Service) ListAssigneeProgress(ctx context.Context, formID uuid.UUID) (form.Progress, []*form.AssigneeProgress, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return form.Progress{}, nil, err
	}
	overall, err := s.forms.GetFormProgress(ctx, formID)
	if err != nil {
		return form.Progress{}, nil, err
	}
	list, err := s.forms.ListAssigneeProgress(ctx, formID)
	if err != nil {
		return form.Progress{}, nil, err
	}
	return overall, list, nil
}

// GetProgressOverview 聚合表单概览视图所需指标与动态流。
func (s *Service) GetProgressOverview(ctx context.Context, formID uuid.UUID) (*ProgressOverview, error) {
	overall, list, err := s.ListAssigneeProgress(ctx, formID)
	if err != nil {
		return nil, err
	}
	unassignedCnt, err := s.forms.CountUnassignedIssues(ctx, formID)
	if err != nil {
		return nil, err
	}
	loc := loadReportLocation()
	now := time.Now().In(loc)
	todayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc).UTC()
	todayCnt, err := s.forms.CountTodaySubmitted(ctx, formID, todayStart)
	if err != nil {
		return nil, err
	}
	activity, err := s.forms.ListRecentActivity(ctx, formID, 15)
	if err != nil {
		return nil, err
	}
	submittedAssignees := 0
	for _, ap := range list {
		if ap.Progress.Rectified > 0 || ap.Progress.Partial > 0 || ap.Progress.Rejected > 0 {
			submittedAssignees++
		}
	}
	return &ProgressOverview{
		Overall:                overall,
		Assignees:              list,
		UnassignedCount:        unassignedCnt,
		SubmittedAssigneeCount: submittedAssignees,
		TodaySubmittedCount:    todayCnt,
		RecentActivity:         activity,
	}, nil
}

// GetDailyProgress 返回单表单或跨表单的每日完成进度报表（缺省近 14 天，最多 366 天）。
func (s *Service) GetDailyProgress(ctx context.Context, formIDs []uuid.UUID, fromStr, toStr string) (*form.DailyProgressReport, error) {
	if len(formIDs) == 1 {
		if _, err := s.forms.GetFormByID(ctx, formIDs[0]); err != nil {
			return nil, err
		}
	}
	from, to, err := ParseDateRange(fromStr, toStr, 14)
	if err != nil {
		return nil, err
	}
	return s.forms.GetDailyProgressReport(ctx, formIDs, from, to, defaultReportTimezone)
}

// ParseDateRange 解析 YYYY-MM-DD 日期区间，缺省回溯 defaultDays 天（含今日），最长 366 天。
func ParseDateRange(fromStr, toStr string, defaultDays int) (time.Time, time.Time, error) {
	loc := loadReportLocation()
	now := time.Now().In(loc)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)

	to := today
	if s := strings.TrimSpace(toStr); s != "" {
		parsed, err := time.ParseInLocation("2006-01-02", s, loc)
		if err != nil {
			return time.Time{}, time.Time{}, shared.Validation("截止日期格式应为 YYYY-MM-DD")
		}
		to = parsed
	}
	from := to.AddDate(0, 0, -(defaultDays - 1))
	if s := strings.TrimSpace(fromStr); s != "" {
		parsed, err := time.ParseInLocation("2006-01-02", s, loc)
		if err != nil {
			return time.Time{}, time.Time{}, shared.Validation("起始日期格式应为 YYYY-MM-DD")
		}
		from = parsed
	}
	if from.After(to) {
		return time.Time{}, time.Time{}, shared.Validation("起始日期不能晚于截止日期")
	}
	if int(to.Sub(from).Hours()/24) > 365 {
		return time.Time{}, time.Time{}, shared.Validation("单次统计日期跨度最多 366 天")
	}
	return from, to, nil
}

func loadReportLocation() *time.Location {
	loc, err := time.LoadLocation(defaultReportTimezone)
	if err != nil {
		return time.FixedZone("CST", 8*3600)
	}
	return loc
}

// ============================================================
// Issue 管理与退回重改
// ============================================================

// CreateIssueInput 创建问题/任务输入；AssigneeID 与 NewAssigneeName 均为空时创建「暂不指派」项。
type CreateIssueInput struct {
	AssigneeID       *uuid.UUID
	NewAssigneeName  string
	NewAssigneeLabel string
	Title            string
	Description      string
	PhotoIDs         []uuid.UUID
	StartAt          *time.Time
	DueAt            *time.Time
	WarnDaysBefore   *int
	UrgentDaysBefore *int
	CreatedByRole    string
}

func (s *Service) CreateIssue(ctx context.Context, formID uuid.UUID, in CreateIssueInput) (*form.Issue, error) {
	f, err := s.forms.GetFormByID(ctx, formID)
	if err != nil {
		return nil, err
	}
	title := strings.TrimSpace(in.Title)
	desc := strings.TrimSpace(in.Description)
	if err := form.ValidateIssueContent(title, desc, len(in.PhotoIDs)); err != nil {
		return nil, err
	}
	if err := form.ValidateTaskSchedule(in.StartAt, in.DueAt); err != nil {
		return nil, err
	}
	if err := validateOptionalAlertOverride(f, in.WarnDaysBefore, in.UrgentDaysBefore); err != nil {
		return nil, err
	}
	if err := s.media.VerifyBelongsToForm(ctx, formID, in.PhotoIDs); err != nil {
		return nil, err
	}

	var assigneeID *uuid.UUID
	if in.AssigneeID != nil && *in.AssigneeID != uuid.Nil {
		a, err := s.forms.GetAssigneeByID(ctx, formID, *in.AssigneeID)
		if err != nil {
			return nil, err
		}
		idCopy := a.ID
		assigneeID = &idCopy
	} else if strings.TrimSpace(in.NewAssigneeName) != "" {
		a, err := s.CreateAssignee(ctx, formID, in.NewAssigneeName, in.NewAssigneeLabel)
		if err != nil {
			if existing, lookupErr := s.findAssigneeByNameLabel(ctx, formID, in.NewAssigneeName, in.NewAssigneeLabel); lookupErr == nil && existing != nil {
				idCopy := existing.ID
				assigneeID = &idCopy
			} else {
				return nil, err
			}
		} else {
			idCopy := a.ID
			assigneeID = &idCopy
		}
	}

	role := in.CreatedByRole
	if role != "member" {
		role = "admin"
	}
	now := time.Now().UTC()
	issue := &form.Issue{
		ID:               uuid.New(),
		FormID:           formID,
		AssigneeID:       assigneeID,
		Title:            title,
		Description:      desc,
		Status:           form.IssueStatusPending,
		CreatedByRole:    role,
		StartAt:          in.StartAt,
		DueAt:            in.DueAt,
		WarnDaysBefore:   in.WarnDaysBefore,
		UrgentDaysBefore: in.UrgentDaysBefore,
		ProgressPct:      0,
		CreatedAt:        now,
		UpdatedAt:        now,
	}
	if err := s.forms.CreateIssue(ctx, issue, in.PhotoIDs); err != nil {
		return nil, err
	}
	return s.forms.GetIssueByID(ctx, formID, issue.ID)
}

// BatchIssueItemInput 批量下发中的单条问题/任务；支持起止时间、独立黄/红预警天数及系统用户 ID 自动加入工作。
type BatchIssueItemInput struct {
	Title            string
	Description      string
	PhotoIDs         []uuid.UUID
	TargetScope      string
	AssigneeIDs      []uuid.UUID
	UserIDs          []uuid.UUID
	StartAt          *time.Time
	DueAt            *time.Time
	WarnDaysBefore   *int
	UrgentDaysBefore *int
	CreatedByRole    string
}

// CreateIssuesBatchInput 批量下发问题输入：支持统一指派、暂不指派或逐条独立指派给不同责任人/系统用户。
type CreateIssuesBatchInput struct {
	TargetScope      string
	AssigneeIDs      []uuid.UUID
	UserIDs          []uuid.UUID
	NewAssigneeName  string
	NewAssigneeLabel string
	Issues           []BatchIssueItemInput
}

// CreateIssuesBatchResult 批量下发问题结果摘要。
type CreateIssuesBatchResult struct {
	CreatedCount    int
	AssigneeCount   int
	UnassignedCount int
	IssueCount      int
}

// CreateIssuesBatch 一次性批量创建问题/任务，支持每条分别指派、设置起止时间与独立预警阈值。
func (s *Service) CreateIssuesBatch(ctx context.Context, formID uuid.UUID, in CreateIssuesBatchInput) (*CreateIssuesBatchResult, error) {
	f, err := s.forms.GetFormByID(ctx, formID)
	if err != nil {
		return nil, err
	}
	if len(in.Issues) == 0 {
		return nil, shared.Validation("请至少添加 1 条任务")
	}
	if len(in.Issues) > 200 {
		return nil, shared.Validation("单次最多批量添加 200 条任务")
	}

	var allPhotoIDs []uuid.UUID
	userIDSet := make(map[uuid.UUID]struct{})
	for _, uid := range in.UserIDs {
		if uid != uuid.Nil {
			userIDSet[uid] = struct{}{}
		}
	}
	normalizedIssues := make([]BatchIssueItemInput, 0, len(in.Issues))
	for _, it := range in.Issues {
		title := strings.TrimSpace(it.Title)
		desc := strings.TrimSpace(it.Description)
		if err := form.ValidateIssueContent(title, desc, len(it.PhotoIDs)); err != nil {
			return nil, err
		}
		if err := form.ValidateTaskSchedule(it.StartAt, it.DueAt); err != nil {
			return nil, err
		}
		if err := validateOptionalAlertOverride(f, it.WarnDaysBefore, it.UrgentDaysBefore); err != nil {
			return nil, err
		}
		role := it.CreatedByRole
		if role != "member" {
			role = "admin"
		}
		allPhotoIDs = append(allPhotoIDs, it.PhotoIDs...)
		for _, uid := range it.UserIDs {
			if uid != uuid.Nil {
				userIDSet[uid] = struct{}{}
			}
		}
		normalizedIssues = append(normalizedIssues, BatchIssueItemInput{
			Title:            title,
			Description:      desc,
			PhotoIDs:         it.PhotoIDs,
			TargetScope:      strings.TrimSpace(it.TargetScope),
			AssigneeIDs:      it.AssigneeIDs,
			UserIDs:          it.UserIDs,
			StartAt:          it.StartAt,
			DueAt:            it.DueAt,
			WarnDaysBefore:   it.WarnDaysBefore,
			UrgentDaysBefore: it.UrgentDaysBefore,
			CreatedByRole:    role,
		})
	}
	if err := s.media.VerifyBelongsToForm(ctx, formID, allPhotoIDs); err != nil {
		return nil, err
	}

	// 若指定了用户库中的系统用户 ID，自动将其幂等加入当前工作成员名单
	if len(userIDSet) > 0 {
		allUserIDs := make([]uuid.UUID, 0, len(userIDSet))
		for uid := range userIDSet {
			allUserIDs = append(allUserIDs, uid)
		}
		if _, _, err := s.forms.AddUsersToProject(ctx, formID, allUserIDs); err != nil {
			return nil, err
		}
	}

	// 若同时内联填了新责任人，先创建并加入默认目标列表
	var inlineAssigneeID *uuid.UUID
	if strings.TrimSpace(in.NewAssigneeName) != "" {
		a, err := s.CreateAssignee(ctx, formID, in.NewAssigneeName, in.NewAssigneeLabel)
		if err != nil {
			if existing, lookupErr := s.findAssigneeByNameLabel(ctx, formID, in.NewAssigneeName, in.NewAssigneeLabel); lookupErr == nil && existing != nil {
				idCopy := existing.ID
				inlineAssigneeID = &idCopy
			} else {
				return nil, err
			}
		} else {
			idCopy := a.ID
			inlineAssigneeID = &idCopy
		}
	}

	existingAssignees, err := s.forms.ListAssignees(ctx, formID)
	if err != nil {
		return nil, err
	}
	validAssigneeSet := make(map[uuid.UUID]struct{}, len(existingAssignees))
	assigneeByUserID := make(map[uuid.UUID]uuid.UUID, len(existingAssignees))
	allAssigneeIDs := make([]uuid.UUID, 0, len(existingAssignees))
	for _, a := range existingAssignees {
		validAssigneeSet[a.ID] = struct{}{}
		allAssigneeIDs = append(allAssigneeIDs, a.ID)
		if a.UserID != nil {
			assigneeByUserID[*a.UserID] = a.ID
		}
	}

	resolveUserIDs := func(uids []uuid.UUID) ([]uuid.UUID, error) {
		if len(uids) == 0 {
			return nil, nil
		}
		resolved := make([]uuid.UUID, 0, len(uids))
		for _, uid := range uids {
			if uid == uuid.Nil {
				continue
			}
			aid, ok := assigneeByUserID[uid]
			if !ok {
				return nil, shared.NotFound("目标用户")
			}
			resolved = append(resolved, aid)
		}
		return resolved, nil
	}

	dedupValidIDs := func(ids []uuid.UUID, appendInline bool) ([]uuid.UUID, error) {
		seen := make(map[uuid.UUID]struct{}, len(ids)+1)
		out := make([]uuid.UUID, 0, len(ids)+1)
		add := func(id uuid.UUID) error {
			if id == uuid.Nil {
				return nil
			}
			if _, ok := validAssigneeSet[id]; !ok {
				return shared.NotFound("责任人")
			}
			if _, dup := seen[id]; !dup {
				seen[id] = struct{}{}
				out = append(out, id)
			}
			return nil
		}
		for _, id := range ids {
			if err := add(id); err != nil {
				return nil, err
			}
		}
		if appendInline && inlineAssigneeID != nil {
			if err := add(*inlineAssigneeID); err != nil {
				return nil, err
			}
		}
		return out, nil
	}

	now := time.Now().UTC()
	records := make([]form.BatchIssueRecord, 0, len(normalizedIssues))
	touchedAssignees := make(map[uuid.UUID]struct{})
	unassignedCreated := 0

	for _, item := range normalizedIssues {
		scope := item.TargetScope
		rawIDs := make([]uuid.UUID, 0, len(item.AssigneeIDs)+len(item.UserIDs))
		rawIDs = append(rawIDs, item.AssigneeIDs...)
		if len(item.UserIDs) > 0 {
			resolved, err := resolveUserIDs(item.UserIDs)
			if err != nil {
				return nil, err
			}
			rawIDs = append(rawIDs, resolved...)
		}
		useInline := false
		if scope == "" {
			if len(rawIDs) > 0 {
				scope = "selected"
			} else {
				scope = strings.TrimSpace(in.TargetScope)
				rawIDs = append(rawIDs[:0], in.AssigneeIDs...)
				if len(in.UserIDs) > 0 {
					resolved, err := resolveUserIDs(in.UserIDs)
					if err != nil {
						return nil, err
					}
					rawIDs = append(rawIDs, resolved...)
				}
				useInline = true
			}
		}

		switch scope {
		case "unassigned":
			records = append(records, form.BatchIssueRecord{
				Issue: &form.Issue{
					ID:               uuid.New(),
					FormID:           formID,
					AssigneeID:       nil,
					Title:            item.Title,
					Description:      item.Description,
					Status:           form.IssueStatusPending,
					CreatedByRole:    item.CreatedByRole,
					StartAt:          item.StartAt,
					DueAt:            item.DueAt,
					WarnDaysBefore:   item.WarnDaysBefore,
					UrgentDaysBefore: item.UrgentDaysBefore,
					CreatedAt:        now,
					UpdatedAt:        now,
				},
				PhotoIDs: item.PhotoIDs,
			})
			unassignedCreated++
		case "all":
			if len(allAssigneeIDs) == 0 {
				return nil, shared.Validation("当前没有可下发的责任人，请先导入名单或选择「暂不指派」")
			}
			for _, id := range allAssigneeIDs {
				idCopy := id
				touchedAssignees[id] = struct{}{}
				records = append(records, form.BatchIssueRecord{
					Issue: &form.Issue{
						ID:               uuid.New(),
						FormID:           formID,
						AssigneeID:       &idCopy,
						Title:            item.Title,
						Description:      item.Description,
						Status:           form.IssueStatusPending,
						CreatedByRole:    item.CreatedByRole,
						StartAt:          item.StartAt,
						DueAt:            item.DueAt,
						WarnDaysBefore:   item.WarnDaysBefore,
						UrgentDaysBefore: item.UrgentDaysBefore,
						CreatedAt:        now,
						UpdatedAt:        now,
					},
					PhotoIDs: item.PhotoIDs,
				})
			}
		case "selected", "":
			targets, err := dedupValidIDs(rawIDs, useInline)
			if err != nil {
				return nil, err
			}
			if len(targets) == 0 {
				return nil, shared.Validation("请为每条任务选择责任人，或将其设为「暂不指派」")
			}
			for _, id := range targets {
				idCopy := id
				touchedAssignees[id] = struct{}{}
				records = append(records, form.BatchIssueRecord{
					Issue: &form.Issue{
						ID:               uuid.New(),
						FormID:           formID,
						AssigneeID:       &idCopy,
						Title:            item.Title,
						Description:      item.Description,
						Status:           form.IssueStatusPending,
						CreatedByRole:    item.CreatedByRole,
						StartAt:          item.StartAt,
						DueAt:            item.DueAt,
						WarnDaysBefore:   item.WarnDaysBefore,
						UrgentDaysBefore: item.UrgentDaysBefore,
						CreatedAt:        now,
						UpdatedAt:        now,
					},
					PhotoIDs: item.PhotoIDs,
				})
			}
		default:
			return nil, shared.Validation("无效的指派范围（仅支持 all / selected / unassigned）")
		}
	}

	createdIDs, err := s.forms.CreateIssuesBatch(ctx, formID, records)
	if err != nil {
		return nil, err
	}
	return &CreateIssuesBatchResult{
		CreatedCount:    len(createdIDs),
		AssigneeCount:   len(touchedAssignees),
		UnassignedCount: unassignedCreated,
		IssueCount:      len(normalizedIssues),
	}, nil
}

func (s *Service) ListIssues(ctx context.Context, formID uuid.UUID, filter form.IssueListFilter) ([]*form.Issue, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	return s.forms.ListIssues(ctx, formID, filter)
}

// UpdateIssueInput 更新问题/任务输入；支持修改起止时间与独立红/黄预警覆盖。
type UpdateIssueInput struct {
	AssigneeID        *uuid.UUID
	ClearAssignee     bool
	Title             *string
	Description       string
	PhotoIDs          []uuid.UUID
	HasScheduleUpdate bool
	StartAt           *time.Time
	DueAt             *time.Time
	HasAlertUpdate    bool
	WarnDaysBefore    *int
	UrgentDaysBefore  *int
}

func (s *Service) UpdateIssue(ctx context.Context, formID, issueID uuid.UUID, in UpdateIssueInput) (*form.Issue, error) {
	f, err := s.forms.GetFormByID(ctx, formID)
	if err != nil {
		return nil, err
	}
	iss, err := s.forms.GetIssueByID(ctx, formID, issueID)
	if err != nil {
		return nil, err
	}
	title := iss.Title
	if in.Title != nil {
		title = strings.TrimSpace(*in.Title)
	}
	desc := strings.TrimSpace(in.Description)
	if err := form.ValidateIssueContent(title, desc, len(in.PhotoIDs)); err != nil {
		return nil, err
	}
	if in.ClearAssignee {
		iss.AssigneeID = nil
	} else if in.AssigneeID != nil && *in.AssigneeID != uuid.Nil {
		if iss.AssigneeID == nil || *in.AssigneeID != *iss.AssigneeID {
			if _, err := s.forms.GetAssigneeByID(ctx, formID, *in.AssigneeID); err != nil {
				return nil, err
			}
			idCopy := *in.AssigneeID
			iss.AssigneeID = &idCopy
		}
	}
	if in.HasScheduleUpdate {
		if err := form.ValidateTaskSchedule(in.StartAt, in.DueAt); err != nil {
			return nil, err
		}
		iss.StartAt = in.StartAt
		iss.DueAt = in.DueAt
	}
	if in.HasAlertUpdate {
		if err := validateOptionalAlertOverride(f, in.WarnDaysBefore, in.UrgentDaysBefore); err != nil {
			return nil, err
		}
		iss.WarnDaysBefore = in.WarnDaysBefore
		iss.UrgentDaysBefore = in.UrgentDaysBefore
	}
	if err := s.media.VerifyBelongsToForm(ctx, formID, in.PhotoIDs); err != nil {
		return nil, err
	}
	iss.Title = title
	iss.Description = desc
	iss.UpdatedAt = time.Now().UTC()
	if err := s.forms.UpdateIssue(ctx, iss, in.PhotoIDs); err != nil {
		return nil, err
	}
	return s.forms.GetIssueByID(ctx, formID, issueID)
}

func (s *Service) DeleteIssue(ctx context.Context, formID, issueID uuid.UUID) error {
	return s.forms.DeleteIssue(ctx, formID, issueID)
}

// RejectIssue 管理员将完全整改或部分整改的问题退回重改，保留原整改照片并记录可选退回原因。
func (s *Service) RejectIssue(ctx context.Context, formID, issueID uuid.UUID, reason string) (*form.Issue, error) {
	return s.forms.RejectRectification(ctx, formID, issueID, strings.TrimSpace(reason), time.Now().UTC())
}

// ConfirmReview 管理员确认当前这次整改提交，问题离开待复核队列；状态不变。
func (s *Service) ConfirmReview(ctx context.Context, formID, issueID uuid.UUID) (*form.Issue, error) {
	now := time.Now().UTC()
	return s.forms.SetIssueReviewed(ctx, formID, issueID, &now)
}

// UndoReview 撤销复核确认，问题回到待复核队列（用于「通过」后的撤销）。
func (s *Service) UndoReview(ctx context.Context, formID, issueID uuid.UUID) (*form.Issue, error) {
	return s.forms.SetIssueReviewed(ctx, formID, issueID, nil)
}

// SetIssueDueAt 单独设置某个问题的整改期限（延期）；dueAt 为 nil 时恢复按表单期限天数计算。
func (s *Service) SetIssueDueAt(ctx context.Context, formID, issueID uuid.UUID, dueAt *time.Time) (*form.Issue, error) {
	if dueAt != nil {
		iss, err := s.forms.GetIssueByID(ctx, formID, issueID)
		if err != nil {
			return nil, err
		}
		if err := form.ValidateIssueDueAt(iss.CreatedAt, *dueAt); err != nil {
			return nil, err
		}
		utc := dueAt.UTC()
		dueAt = &utc
	}
	return s.forms.SetIssueDueAt(ctx, formID, issueID, dueAt)
}

// ListReviewQueue 列出跨表单的待复核问题。
func (s *Service) ListReviewQueue(ctx context.Context) ([]*form.Issue, error) {
	return s.forms.ListReviewQueue(ctx)
}

func (s *Service) findAssigneeByNameLabel(ctx context.Context, formID uuid.UUID, name, label string) (*form.Assignee, error) {
	list, err := s.forms.ListAssignees(ctx, formID)
	if err != nil {
		return nil, err
	}
	name = strings.TrimSpace(name)
	label = strings.TrimSpace(label)
	for _, a := range list {
		if a.Name == name && a.Label == label {
			return a, nil
		}
	}
	return nil, nil
}

// ParseAssigneeLines 解析多行粘贴的责任人名单。
func ParseAssigneeLines(raw string) []form.Assignee {
	var items []form.Assignee
	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		var name, label string
		switch {
		case strings.Contains(line, "\t"):
			parts := strings.SplitN(line, "\t", 2)
			name, label = strings.TrimSpace(parts[0]), strings.TrimSpace(parts[1])
		case strings.Contains(line, ","):
			parts := strings.SplitN(line, ",", 2)
			name, label = strings.TrimSpace(parts[0]), strings.TrimSpace(parts[1])
		case strings.Contains(line, "，"):
			parts := strings.SplitN(line, "，", 2)
			name, label = strings.TrimSpace(parts[0]), strings.TrimSpace(parts[1])
		case strings.Contains(line, "（") && strings.HasSuffix(line, "）"):
			idx := strings.Index(line, "（")
			name = strings.TrimSpace(line[:idx])
			label = strings.TrimSpace(strings.TrimSuffix(line[idx+len("（"):], "）"))
		case strings.Contains(line, "(") && strings.HasSuffix(line, ")"):
			idx := strings.Index(line, "(")
			name = strings.TrimSpace(line[:idx])
			label = strings.TrimSpace(strings.TrimSuffix(line[idx+1:], ")"))
		default:
			fields := strings.Fields(line)
			if len(fields) >= 2 {
				name = fields[0]
				label = strings.Join(fields[1:], " ")
			} else {
				name = line
			}
		}
		if name != "" {
			items = append(items, form.Assignee{Name: name, Label: label})
		}
	}
	return items
}

func hashOptionalPasscode(passcode string) (string, error) {
	trimmed := strings.TrimSpace(passcode)
	if trimmed == "" {
		return "", nil
	}
	if len([]rune(trimmed)) < 4 || len([]rune(trimmed)) > 16 {
		return "", shared.Validation("访问口令长度应为 4 至 16 位")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(trimmed), bcrypt.DefaultCost)
	if err != nil {
		return "", shared.Internal("加密访问口令失败", err)
	}
	return string(hash), nil
}

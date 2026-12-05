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

// Service 编排后台管理端的 Form、Assignee、Issue、Progress 与退回用例。
type Service struct {
	forms form.Repository
	media media.Repository
}

func NewService(forms form.Repository, mediaRepo media.Repository) *Service {
	return &Service{forms: forms, media: mediaRepo}
}

// CreateFormInput 创建表单输入。
type CreateFormInput struct {
	CollectionMode           form.CollectionMode
	Title                    string
	Description              string
	Status                   form.FormStatus
	RequireRectificationNote bool
	MaxItemsPerAssignee      int
	MaxPhotosPerField        int
	Passcode                 string
	CreatedBy                uuid.UUID
}

// CreateForm 创建新的整改表单并生成高熵 Share Link 令牌。
func (s *Service) CreateForm(ctx context.Context, in CreateFormInput) (*form.Form, error) {
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, shared.Validation("表单标题不能为空")
	}
	mode := in.CollectionMode
	if mode == "" {
		mode = form.CollectionModeSelfReport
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
		Kind:                     form.FormKindRectification,
		CollectionMode:           mode,
		Title:                    title,
		Description:              strings.TrimSpace(in.Description),
		Status:                   status,
		RequireRectificationNote: in.RequireRectificationNote,
		MaxItemsPerAssignee:      in.MaxItemsPerAssignee,
		MaxPhotosPerField:        maxPhotos,
		ShareToken:               token,
		PasscodeHash:             passcodeHash,
		CreatedBy:                in.CreatedBy,
		CreatedAt:                now,
		UpdatedAt:                now,
	}
	if err := s.forms.CreateForm(ctx, f); err != nil {
		return nil, err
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

// UpdateFormInput 更新表单基础配置输入。
type UpdateFormInput struct {
	CollectionMode           *form.CollectionMode
	Title                    *string
	Description              *string
	Status                   *form.FormStatus
	RequireRectificationNote *bool
	MaxItemsPerAssignee      *int
	MaxPhotosPerField        *int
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
			return nil, shared.Validation("表单标题不能为空")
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

// ProgressOverview 表单概览所需的整体进度、按人进度、今日新增与最近动态。
type ProgressOverview struct {
	Overall                form.Progress
	Assignees              []*form.AssigneeProgress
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
	now := time.Now()
	todayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).UTC()
	todayCnt, err := s.forms.CountTodaySubmitted(ctx, formID, todayStart)
	if err != nil {
		return nil, err
	}
	activity, err := s.forms.ListRecentActivity(ctx, formID, 12)
	if err != nil {
		return nil, err
	}
	submittedAssignees := 0
	for _, ap := range list {
		if ap.Progress.Rectified > 0 || ap.Progress.Rejected > 0 {
			submittedAssignees++
		}
	}
	return &ProgressOverview{
		Overall:                overall,
		Assignees:              list,
		SubmittedAssigneeCount: submittedAssignees,
		TodaySubmittedCount:    todayCnt,
		RecentActivity:         activity,
	}, nil
}

// ============================================================
// Issue 管理与退回重改
// ============================================================

// CreateIssueInput 创建问题项输入；支持指定已有 AssigneeID 或直接内联建新责任人。
type CreateIssueInput struct {
	AssigneeID       *uuid.UUID
	NewAssigneeName  string
	NewAssigneeLabel string
	Description      string
	PhotoIDs         []uuid.UUID
}

func (s *Service) CreateIssue(ctx context.Context, formID uuid.UUID, in CreateIssueInput) (*form.Issue, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	desc := strings.TrimSpace(in.Description)
	if err := form.ValidateIssueContent(desc, len(in.PhotoIDs)); err != nil {
		return nil, err
	}
	if err := s.media.VerifyBelongsToForm(ctx, formID, in.PhotoIDs); err != nil {
		return nil, err
	}

	var assigneeID uuid.UUID
	if in.AssigneeID != nil && *in.AssigneeID != uuid.Nil {
		a, err := s.forms.GetAssigneeByID(ctx, formID, *in.AssigneeID)
		if err != nil {
			return nil, err
		}
		assigneeID = a.ID
	} else if strings.TrimSpace(in.NewAssigneeName) != "" {
		a, err := s.CreateAssignee(ctx, formID, in.NewAssigneeName, in.NewAssigneeLabel)
		if err != nil {
			// 若内联新建撞到同名同标签，直接复用该责任人，方便手机现场连续录问题
			if existing, lookupErr := s.findAssigneeByNameLabel(ctx, formID, in.NewAssigneeName, in.NewAssigneeLabel); lookupErr == nil && existing != nil {
				assigneeID = existing.ID
			} else {
				return nil, err
			}
		} else {
			assigneeID = a.ID
		}
	} else {
		return nil, shared.Validation("请选择责任人或填写新责任人姓名")
	}

	now := time.Now().UTC()
	issue := &form.Issue{
		ID:          uuid.New(),
		FormID:      formID,
		AssigneeID:  assigneeID,
		Description: desc,
		Status:      form.IssueStatusPending,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if err := s.forms.CreateIssue(ctx, issue, in.PhotoIDs); err != nil {
		return nil, err
	}
	return s.forms.GetIssueByID(ctx, formID, issue.ID)
}

// BatchIssueItemInput 批量下发中的单条问题内容。
type BatchIssueItemInput struct {
	Description string
	PhotoIDs    []uuid.UUID
}

// CreateIssuesBatchInput 批量下发问题输入：支持下发给全部责任人或指定多名责任人，并一次创建多条问题。
type CreateIssuesBatchInput struct {
	// TargetScope 为 "all" 时向当前表单全部责任人下发；否则按 AssigneeIDs 下发
	TargetScope      string
	AssigneeIDs      []uuid.UUID
	NewAssigneeName  string
	NewAssigneeLabel string
	Issues           []BatchIssueItemInput
}

// CreateIssuesBatchResult 批量下发问题结果摘要。
type CreateIssuesBatchResult struct {
	CreatedCount  int
	AssigneeCount int
	IssueCount    int
}

// CreateIssuesBatch 一次性将 1 条或多条问题下发给全部或指定多名责任人（共用同一批原图，无重复落盘）。
func (s *Service) CreateIssuesBatch(ctx context.Context, formID uuid.UUID, in CreateIssuesBatchInput) (*CreateIssuesBatchResult, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	if len(in.Issues) == 0 {
		return nil, shared.Validation("请至少添加 1 条问题")
	}
	if len(in.Issues) > 50 {
		return nil, shared.Validation("单次最多批量添加 50 条问题")
	}

	var allPhotoIDs []uuid.UUID
	normalizedIssues := make([]BatchIssueItemInput, 0, len(in.Issues))
	for _, it := range in.Issues {
		desc := strings.TrimSpace(it.Description)
		if err := form.ValidateIssueContent(desc, len(it.PhotoIDs)); err != nil {
			return nil, err
		}
		allPhotoIDs = append(allPhotoIDs, it.PhotoIDs...)
		normalizedIssues = append(normalizedIssues, BatchIssueItemInput{
			Description: desc,
			PhotoIDs:    it.PhotoIDs,
		})
	}
	if err := s.media.VerifyBelongsToForm(ctx, formID, allPhotoIDs); err != nil {
		return nil, err
	}

	var targetIDs []uuid.UUID
	seenAssignee := make(map[uuid.UUID]struct{})
	addTarget := func(id uuid.UUID) {
		if id == uuid.Nil {
			return
		}
		if _, ok := seenAssignee[id]; !ok {
			seenAssignee[id] = struct{}{}
			targetIDs = append(targetIDs, id)
		}
	}

	if in.TargetScope == "all" {
		allAssignees, err := s.forms.ListAssignees(ctx, formID)
		if err != nil {
			return nil, err
		}
		for _, a := range allAssignees {
			addTarget(a.ID)
		}
	} else {
		for _, id := range in.AssigneeIDs {
			a, err := s.forms.GetAssigneeByID(ctx, formID, id)
			if err != nil {
				return nil, err
			}
			addTarget(a.ID)
		}
	}

	// 若同时内联填了新责任人，一并创建并纳入本次下发
	if strings.TrimSpace(in.NewAssigneeName) != "" {
		a, err := s.CreateAssignee(ctx, formID, in.NewAssigneeName, in.NewAssigneeLabel)
		if err != nil {
			if existing, lookupErr := s.findAssigneeByNameLabel(ctx, formID, in.NewAssigneeName, in.NewAssigneeLabel); lookupErr == nil && existing != nil {
				addTarget(existing.ID)
			} else {
				return nil, err
			}
		} else {
			addTarget(a.ID)
		}
	}

	if len(targetIDs) == 0 {
		return nil, shared.Validation("当前没有可下发的责任人，请先导入名单或勾选/新建责任人")
	}

	now := time.Now().UTC()
	records := make([]form.BatchIssueRecord, 0, len(targetIDs)*len(normalizedIssues))
	for _, assigneeID := range targetIDs {
		for _, item := range normalizedIssues {
			records = append(records, form.BatchIssueRecord{
				Issue: &form.Issue{
					ID:          uuid.New(),
					FormID:      formID,
					AssigneeID:  assigneeID,
					Description: item.Description,
					Status:      form.IssueStatusPending,
					CreatedAt:   now,
					UpdatedAt:   now,
				},
				PhotoIDs: item.PhotoIDs,
			})
		}
	}

	createdIDs, err := s.forms.CreateIssuesBatch(ctx, formID, records)
	if err != nil {
		return nil, err
	}
	return &CreateIssuesBatchResult{
		CreatedCount:  len(createdIDs),
		AssigneeCount: len(targetIDs),
		IssueCount:    len(normalizedIssues),
	}, nil
}

func (s *Service) ListIssues(ctx context.Context, formID uuid.UUID, filter form.IssueListFilter) ([]*form.Issue, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	return s.forms.ListIssues(ctx, formID, filter)
}

// UpdateIssueInput 更新问题项输入。
type UpdateIssueInput struct {
	AssigneeID  uuid.UUID
	Description string
	PhotoIDs    []uuid.UUID
}

func (s *Service) UpdateIssue(ctx context.Context, formID, issueID uuid.UUID, in UpdateIssueInput) (*form.Issue, error) {
	iss, err := s.forms.GetIssueByID(ctx, formID, issueID)
	if err != nil {
		return nil, err
	}
	desc := strings.TrimSpace(in.Description)
	if err := form.ValidateIssueContent(desc, len(in.PhotoIDs)); err != nil {
		return nil, err
	}
	if in.AssigneeID != uuid.Nil && in.AssigneeID != iss.AssigneeID {
		if _, err := s.forms.GetAssigneeByID(ctx, formID, in.AssigneeID); err != nil {
			return nil, err
		}
		iss.AssigneeID = in.AssigneeID
	}
	if err := s.media.VerifyBelongsToForm(ctx, formID, in.PhotoIDs); err != nil {
		return nil, err
	}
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

// RejectIssue 管理员将已整改问题退回重改，保留原整改照片并记录可选退回原因。
func (s *Service) RejectIssue(ctx context.Context, formID, issueID uuid.UUID, reason string) (*form.Issue, error) {
	return s.forms.RejectRectification(ctx, formID, issueID, strings.TrimSpace(reason), time.Now().UTC())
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

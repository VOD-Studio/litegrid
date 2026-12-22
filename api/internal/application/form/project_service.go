package form

import (
	"bytes"
	"context"
	"io"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"

	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
)

func validateOptionalAlertOverride(f *form.Form, warnOverride, urgentOverride *int) error {
	if warnOverride == nil && urgentOverride == nil {
		return nil
	}
	w := f.WarnDaysBefore
	u := f.UrgentDaysBefore
	if warnOverride != nil {
		w = *warnOverride
	}
	if urgentOverride != nil {
		u = *urgentOverride
	}
	return form.ValidateAlertThresholds(w, u)
}

// DuplicateProjectInput 复制项目并按新起始日期自动顺延排期的输入。
type DuplicateProjectInput struct {
	Title          string
	CopyAssignees  bool
	CopyIssues     bool
	ShiftStartDate *time.Time
	CreatedBy      uuid.UUID
}

// DuplicateProject 复制项目模板，重置子任务进度为 0%，并支持按新的起始日期顺延所有任务起止时间。
func (s *Service) DuplicateProject(ctx context.Context, sourceID uuid.UUID, in DuplicateProjectInput) (*form.Form, error) {
	src, err := s.forms.GetFormByID(ctx, sourceID)
	if err != nil {
		return nil, err
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = src.Title + "（副本）"
	}
	token, err := shared.NewHighEntropyToken(24)
	if err != nil {
		return nil, shared.Internal("生成分享令牌失败", err)
	}

	shiftDays := 0
	var nextStart, nextEnd *time.Time
	if src.StartDate != nil {
		v := *src.StartDate
		nextStart = &v
	}
	if src.EndDate != nil {
		v := *src.EndDate
		nextEnd = &v
	}
	if in.ShiftStartDate != nil {
		base := time.Now().UTC()
		if src.StartDate != nil {
			base = *src.StartDate
		}
		shiftDays = int(in.ShiftStartDate.Sub(base).Hours() / 24.0)
		sVal := *in.ShiftStartDate
		nextStart = &sVal
		if src.EndDate != nil {
			eVal := src.EndDate.AddDate(0, 0, shiftDays)
			nextEnd = &eVal
		}
	}

	now := time.Now().UTC()
	next := &form.Form{
		ID:                       uuid.New(),
		Kind:                     src.Kind,
		CollectionMode:           src.CollectionMode,
		Title:                    title,
		Description:              src.Description,
		Status:                   form.FormStatusOpen,
		RequireRectificationNote: src.RequireRectificationNote,
		MaxItemsPerAssignee:      src.MaxItemsPerAssignee,
		MaxPhotosPerField:        src.EffectiveMaxPhotos(),
		DueDays:                  src.DueDays,
		StartDate:                nextStart,
		EndDate:                  nextEnd,
		WarnDaysBefore:           src.WarnDaysBefore,
		UrgentDaysBefore:         src.UrgentDaysBefore,
		AllowSelfJoin:            src.AllowSelfJoin,
		RequireMemberPin:         src.RequireMemberPin,
		ShareToken:               token,
		PasscodeHash:             "",
		CreatedBy:                in.CreatedBy,
		CreatedAt:                now,
		UpdatedAt:                now,
	}
	if err := s.forms.DuplicateProject(ctx, sourceID, next, in.CopyAssignees, in.CopyIssues, shiftDays); err != nil {
		return nil, err
	}
	return next, nil
}

// BatchUpdateSchedule 批量设置多条任务的计划起止时间。
func (s *Service) BatchUpdateSchedule(ctx context.Context, formID uuid.UUID, issueIDs []uuid.UUID, startAt, dueAt *time.Time) (int, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return 0, err
	}
	if len(issueIDs) == 0 {
		return 0, shared.Validation("请至少选择 1 条任务")
	}
	if err := form.ValidateTaskSchedule(startAt, dueAt); err != nil {
		return 0, err
	}
	return s.forms.BatchUpdateIssueSchedule(ctx, formID, issueIDs, startAt, dueAt, time.Now().UTC())
}

// DeleteIssuesBatch 批量删除多条任务。
func (s *Service) DeleteIssuesBatch(ctx context.Context, formID uuid.UUID, issueIDs []uuid.UUID) (int, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return 0, err
	}
	if len(issueIDs) == 0 {
		return 0, shared.Validation("请至少选择 1 条任务")
	}
	return s.forms.DeleteIssuesBatch(ctx, formID, issueIDs)
}

// ListTaskProgressLogs 查询单个任务的全部历史进度填报时间线。
func (s *Service) ListTaskProgressLogs(ctx context.Context, formID, issueID uuid.UUID) ([]*form.TaskProgressLog, error) {
	if _, err := s.forms.GetIssueByID(ctx, formID, issueID); err != nil {
		return nil, err
	}
	return s.forms.ListTaskProgressLogs(ctx, formID, issueID)
}

// RejectTaskProgress 管理员驳回任务进度（可选回退进度百分比）。
func (s *Service) RejectTaskProgress(ctx context.Context, formID, issueID uuid.UUID, reason string, rollbackPct *int) (*form.Issue, error) {
	if rollbackPct != nil {
		if err := form.ValidateProgressPct(*rollbackPct); err != nil {
			return nil, err
		}
	}
	return s.forms.RejectTaskProgress(ctx, formID, issueID, strings.TrimSpace(reason), rollbackPct, time.Now().UTC())
}

// ListProjectRiskIssues 返回全系统开放项目的超期/预警与待复核任务列表。
func (s *Service) ListProjectRiskIssues(ctx context.Context) ([]*form.Issue, error) {
	return s.forms.ListProjectRiskIssues(ctx)
}

// ============================================================
// Excel 模板生成与批量导入（成员 & 任务，复用 excelize/v2）
// ============================================================

// BuildMembersTemplateXLSX 生成成员批量导入标准 Excel 模板字节流。
func BuildMembersTemplateXLSX() ([]byte, error) {
	f := excelize.NewFile()
	defer func() { _ = f.Close() }()
	sheet := f.GetSheetName(0)
	_ = f.SetSheetRow(sheet, "A1", &[]any{"姓名（必填）", "手机号（选填，用于登录）", "部门/岗位（选填）"})
	_ = f.SetSheetRow(sheet, "A2", &[]any{"林晨", "13800138001", "弱电工程组"})
	_ = f.SetSheetRow(sheet, "A3", &[]any{"苏晴", "13800138002", "软件交付组"})
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, shared.Internal("生成成员导入模板失败", err)
	}
	return buf.Bytes(), nil
}

// BuildTasksTemplateXLSX 生成任务批量导入标准 Excel 模板字节流。
func BuildTasksTemplateXLSX() ([]byte, error) {
	f := excelize.NewFile()
	defer func() { _ = f.Close() }()
	sheet := f.GetSheetName(0)
	today := time.Now().In(loadReportLocation()).Format("2006-01-02")
	_ = f.SetSheetRow(sheet, "A1", &[]any{"任务名称（必填）", "负责人姓名", "开始日期（YYYY-MM-DD）", "持续天数", "任务说明"})
	_ = f.SetSheetRow(sheet, "A2", &[]any{"A栋门禁闸机安装", "林晨", today, 5, "完成4通道闸机安装与消防联动测试"})
	_ = f.SetSheetRow(sheet, "A3", &[]any{"园区大屏监控联调", "苏晴", today, 3, "接入实时通行数据与告警卡片"})
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, shared.Internal("生成任务导入模板失败", err)
	}
	return buf.Bytes(), nil
}

// ParsedTaskImportRow 批量导入任务解析结果行。
type ParsedTaskImportRow struct {
	Title        string
	AssigneeName string
	StartAt      *time.Time
	DueAt        *time.Time
	Description  string
}

// ParseTasksFromXLSX 读取上传的 Excel 表格并解析为待导入任务行。
func ParseTasksFromXLSX(r io.Reader) ([]ParsedTaskImportRow, error) {
	f, err := excelize.OpenReader(r)
	if err != nil {
		return nil, shared.Validation("无法解析 Excel 文件，请使用标准 .xlsx 模板")
	}
	defer func() { _ = f.Close() }()
	sheets := f.GetSheetList()
	if len(sheets) == 0 {
		return nil, shared.Validation("Excel 文件为空")
	}
	rows, err := f.GetRows(sheets[0])
	if err != nil {
		return nil, shared.Validation("读取 Excel 表格内容失败")
	}
	loc := loadReportLocation()
	var out []ParsedTaskImportRow
	for idx, row := range rows {
		if len(row) == 0 {
			continue
		}
		title := strings.TrimSpace(cellAt(row, 0))
		if title == "" {
			continue
		}
		// 跳过首行表头
		if idx == 0 && (strings.Contains(title, "任务名称") || strings.EqualFold(title, "title")) {
			continue
		}
		assigneeName := strings.TrimSpace(cellAt(row, 1))
		startStr := strings.TrimSpace(cellAt(row, 2))
		durStr := strings.TrimSpace(cellAt(row, 3))
		desc := strings.TrimSpace(cellAt(row, 4))

		startAt, dueAt := parseStartAndDuration(startStr, durStr, loc)
		out = append(out, ParsedTaskImportRow{
			Title:        title,
			AssigneeName: assigneeName,
			StartAt:      startAt,
			DueAt:        dueAt,
			Description:  desc,
		})
	}
	if len(out) == 0 {
		return nil, shared.Validation("Excel 中没有找到有效的任务数据行")
	}
	return out, nil
}

// ParseMembersFromXLSX 读取上传的 Excel 表格并解析为成员/用户行（兼容新版 3 列与旧版 4 列模板）。
func ParseMembersFromXLSX(r io.Reader) ([]form.Assignee, []string, error) {
	f, err := excelize.OpenReader(r)
	if err != nil {
		return nil, nil, shared.Validation("无法解析 Excel 文件，请使用标准 .xlsx 模板")
	}
	defer func() { _ = f.Close() }()
	sheets := f.GetSheetList()
	if len(sheets) == 0 {
		return nil, nil, shared.Validation("Excel 文件为空")
	}
	rows, err := f.GetRows(sheets[0])
	if err != nil {
		return nil, nil, shared.Validation("读取 Excel 表格内容失败")
	}
	var assignees []form.Assignee
	var usernames []string
	phoneSecondCol := false
	for idx, row := range rows {
		if len(row) == 0 {
			continue
		}
		name := strings.TrimSpace(cellAt(row, 0))
		if name == "" {
			continue
		}
		if idx == 0 && (strings.Contains(name, "姓名") || strings.EqualFold(name, "name")) {
			col1 := strings.TrimSpace(cellAt(row, 1))
			if strings.Contains(col1, "手机") || strings.Contains(col1, "电话") || strings.EqualFold(col1, "phone") {
				phoneSecondCol = true
			}
			continue
		}
		c1 := strings.TrimSpace(cellAt(row, 1))
		c2 := strings.TrimSpace(cellAt(row, 2))
		c3 := strings.TrimSpace(cellAt(row, 3))
		var label, username, phone string
		if phoneSecondCol || (c3 == "" && looksLikePhone(c1)) {
			phone = c1
			label = c2
		} else {
			label = c1
			username = c2
			phone = c3
			if phone == "" && looksLikePhone(username) {
				phone = username
				username = ""
			}
		}
		assignees = append(assignees, form.Assignee{
			Name:  name,
			Label: label,
			Phone: phone,
		})
		usernames = append(usernames, username)
	}
	if len(assignees) == 0 {
		return nil, nil, shared.Validation("Excel 中没有找到有效的成员行")
	}
	return assignees, usernames, nil
}

func looksLikePhone(s string) bool {
	if len(s) < 7 || len(s) > 20 {
		return false
	}
	digits := 0
	for _, r := range s {
		if r >= '0' && r <= '9' {
			digits++
		} else if r != '-' && r != '+' && r != ' ' {
			return false
		}
	}
	return digits >= 7
}

// ImportParsedTasks 将解析后的任务行批量写入项目，按姓名自动匹配或创建成员。
func (s *Service) ImportParsedTasks(ctx context.Context, formID uuid.UUID, rows []ParsedTaskImportRow) (*CreateIssuesBatchResult, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	existing, err := s.forms.ListAssignees(ctx, formID)
	if err != nil {
		return nil, err
	}
	byName := make(map[string]uuid.UUID, len(existing))
	for _, a := range existing {
		if _, exists := byName[a.Name]; !exists {
			byName[a.Name] = a.ID
		}
	}

	items := make([]BatchIssueItemInput, 0, len(rows))
	for _, r := range rows {
		var assigneeIDs []uuid.UUID
		scope := "unassigned"
		if r.AssigneeName != "" {
			aid, ok := byName[r.AssigneeName]
			if !ok {
				created, err := s.CreateAssignee(ctx, formID, r.AssigneeName, "")
				if err != nil {
					return nil, err
				}
				aid = created.ID
				byName[r.AssigneeName] = aid
			}
			assigneeIDs = []uuid.UUID{aid}
			scope = "selected"
		}
		items = append(items, BatchIssueItemInput{
			Title:         r.Title,
			Description:   r.Description,
			TargetScope:   scope,
			AssigneeIDs:   assigneeIDs,
			StartAt:       r.StartAt,
			DueAt:         r.DueAt,
			CreatedByRole: "admin",
		})
	}
	return s.CreateIssuesBatch(ctx, formID, CreateIssuesBatchInput{
		TargetScope: "",
		Issues:      items,
	})
}

func cellAt(row []string, idx int) string {
	if idx < len(row) {
		return row[idx]
	}
	return ""
}

func parseStartAndDuration(startStr, durStr string, loc *time.Location) (*time.Time, *time.Time) {
	now := time.Now().In(loc)
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	if startStr != "" {
		if parsed, err := time.ParseInLocation("2006-01-02", startStr, loc); err == nil {
			start = parsed
		}
	}
	dur := 5
	if durStr != "" {
		if n, err := strconv.Atoi(durStr); err == nil && n >= 1 && n <= 365 {
			dur = n
		}
	}
	due := start.AddDate(0, 0, dur-1)
	sUTC := start.UTC()
	dUTC := due.UTC()
	return &sUTC, &dUTC
}

// ============================================================
// 登录普通用户（member）工作台用例
// ============================================================

func (s *Service) ListMemberProjects(ctx context.Context, userID uuid.UUID) ([]*form.FormSummary, error) {
	return s.forms.ListFormSummariesByUserID(ctx, userID)
}

func (s *Service) ListMemberTasks(ctx context.Context, userID uuid.UUID, formID *uuid.UUID) ([]*form.Issue, error) {
	return s.forms.ListIssuesByUserID(ctx, userID, formID)
}

// CreateMemberTasksBatch 普通用户给自己一次性批量添加多条自建任务（负责人强制锁定为本人）。
func (s *Service) CreateMemberTasksBatch(ctx context.Context, user *admin.Admin, formID uuid.UUID, items []BatchIssueItemInput) (*CreateIssuesBatchResult, error) {
	f, err := s.forms.GetFormByID(ctx, formID)
	if err != nil {
		return nil, err
	}
	if err := f.CanAcceptPublicSubmission(); err != nil {
		return nil, err
	}
	member, err := s.forms.FindOrCreateProjectMemberForUser(ctx, formID, user.ID, user.DisplayName, user.Department, user.Phone, user.PinCode)
	if err != nil {
		return nil, err
	}
	locked := make([]BatchIssueItemInput, 0, len(items))
	for _, it := range items {
		it.TargetScope = "selected"
		it.AssigneeIDs = []uuid.UUID{member.ID}
		it.CreatedByRole = "member"
		it.WarnDaysBefore = nil
		it.UrgentDaysBefore = nil
		locked = append(locked, it)
	}
	return s.CreateIssuesBatch(ctx, formID, CreateIssuesBatchInput{Issues: locked})
}

// isIssueOwnedByMember 检查任务是否归属当前登录成员（支持 user_id 直接关联或同姓名扫码成员记录）。
func (s *Service) isIssueOwnedByMember(ctx context.Context, formID uuid.UUID, iss *form.Issue, member *form.Assignee, user *admin.Admin) bool {
	if iss.AssigneeID == nil {
		return false
	}
	if member != nil && *iss.AssigneeID == member.ID {
		return true
	}
	a, err := s.forms.GetAssigneeByID(ctx, formID, *iss.AssigneeID)
	if err != nil {
		return false
	}
	if a.UserID != nil {
		return *a.UserID == user.ID
	}
	return strings.TrimSpace(a.Name) != "" && strings.TrimSpace(a.Name) == strings.TrimSpace(user.DisplayName)
}

// UpdateMemberSelfTask 普通用户修改本人自建任务（允许修改起止时间、图文说明；管理员指派任务拒绝修改排期）。
func (s *Service) UpdateMemberSelfTask(ctx context.Context, user *admin.Admin, formID, issueID uuid.UUID, in UpdateIssueInput) (*form.Issue, error) {
	iss, err := s.forms.GetIssueByID(ctx, formID, issueID)
	if err != nil {
		return nil, err
	}
	member, err := s.forms.FindOrCreateProjectMemberForUser(ctx, formID, user.ID, user.DisplayName, user.Department, user.Phone, user.PinCode)
	if err != nil {
		return nil, err
	}
	if !s.isIssueOwnedByMember(ctx, formID, iss, member, user) {
		return nil, shared.Forbidden("只能修改本人名下的任务")
	}
	if iss.CreatedByRole != "member" {
		return nil, shared.Forbidden("管理员指派任务的起止时间与内容仅可由管理员修改")
	}
	in.AssigneeID = iss.AssigneeID
	in.ClearAssignee = false
	in.HasAlertUpdate = false
	return s.UpdateIssue(ctx, formID, issueID, in)
}

// DeleteMemberSelfTask 普通用户删除本人自建任务。
func (s *Service) DeleteMemberSelfTask(ctx context.Context, user *admin.Admin, formID, issueID uuid.UUID) error {
	iss, err := s.forms.GetIssueByID(ctx, formID, issueID)
	if err != nil {
		return err
	}
	member, err := s.forms.FindOrCreateProjectMemberForUser(ctx, formID, user.ID, user.DisplayName, user.Department, user.Phone, user.PinCode)
	if err != nil {
		return err
	}
	if !s.isIssueOwnedByMember(ctx, formID, iss, member, user) || iss.CreatedByRole != "member" {
		return shared.Forbidden("只能删除本人自建的任务")
	}
	return s.forms.DeleteIssue(ctx, formID, issueID)
}

// SubmitMemberTaskProgress 普通用户填报自己负责任务的 0-100% 进度、工作说明与现场照片。
func (s *Service) SubmitMemberTaskProgress(ctx context.Context, user *admin.Admin, formID, issueID uuid.UUID, progressPct int, note string, photoIDs []uuid.UUID) (*form.Issue, error) {
	f, err := s.forms.GetFormByID(ctx, formID)
	if err != nil {
		return nil, err
	}
	if err := f.CanAcceptPublicSubmission(); err != nil {
		return nil, err
	}
	if err := form.ValidateProgressPct(progressPct); err != nil {
		return nil, err
	}
	if len(photoIDs) > f.EffectiveMaxPhotos() {
		return nil, shared.Validation("单次上传照片数量超出项目上限")
	}
	if err := s.media.VerifyBelongsToForm(ctx, formID, photoIDs); err != nil {
		return nil, err
	}
	iss, err := s.forms.GetIssueByID(ctx, formID, issueID)
	if err != nil {
		return nil, err
	}
	member, err := s.forms.FindOrCreateProjectMemberForUser(ctx, formID, user.ID, user.DisplayName, user.Department, user.Phone, user.PinCode)
	if err != nil {
		return nil, err
	}
	if !s.isIssueOwnedByMember(ctx, formID, iss, member, user) {
		return nil, shared.Forbidden("只能填报本人负责的任务进度")
	}
	uidCopy := user.ID
	aidCopy := *iss.AssigneeID
	entry := &form.TaskProgressLog{
		ID:                uuid.New(),
		FormID:            formID,
		IssueID:           issueID,
		AssigneeID:        &aidCopy,
		SubmittedByUserID: &uidCopy,
		ActorName:         user.DisplayName,
		ProgressPct:       progressPct,
		Note:              strings.TrimSpace(note),
		CreatedAt:         time.Now().UTC(),
	}
	return s.forms.RecordTaskProgress(ctx, entry, photoIDs, form.StatusForProgress(progressPct))
}

// EnsureProjectMemberForUser 确保指定系统用户已加入该项目并返回其项目成员记录。
func (s *Service) EnsureProjectMemberForUser(ctx context.Context, projectID uuid.UUID, user *admin.Admin) (*form.Assignee, error) {
	if _, err := s.forms.GetFormByID(ctx, projectID); err != nil {
		return nil, err
	}
	return s.forms.FindOrCreateProjectMemberForUser(ctx, projectID, user.ID, user.DisplayName, user.Department, user.Phone, user.PinCode)
}

// ============================================================
// 项目权限隔离（RBAC）、任务转派、管理员填报进度、成员同步与登录用户项目整改
// ============================================================

// EnsureFormAccess 校验管理员对指定项目或表单的访问权限（超级管理员放行全系统）。
func (s *Service) EnsureFormAccess(ctx context.Context, actor *admin.Admin, formID uuid.UUID) error {
	if actor == nil {
		return shared.Unauthorized("请先登录")
	}
	if actor.Role == admin.RoleSuperAdmin {
		return nil
	}
	allowed, err := s.forms.CanAdminAccessForm(ctx, actor.ID, formID)
	if err != nil {
		return err
	}
	if !allowed {
		return shared.Forbidden("您没有该项目或表单的管理权限")
	}
	return nil
}

// ListAccessibleFormIDs 返回管理员可访问的全部表单/项目 ID；超级管理员返回 nil 表示无限制。
func (s *Service) ListAccessibleFormIDs(ctx context.Context, actor *admin.Admin) ([]uuid.UUID, error) {
	if actor == nil || actor.Role == admin.RoleSuperAdmin {
		return nil, nil
	}
	return s.forms.ListAccessibleFormIDs(ctx, actor.ID)
}

// ListProjectRiskIssuesScoped 按管理员权限范围返回开放项目的超期/预警与待复核任务。
func (s *Service) ListProjectRiskIssuesScoped(ctx context.Context, actor *admin.Admin) ([]*form.Issue, error) {
	if actor == nil || actor.Role == admin.RoleSuperAdmin {
		return s.forms.ListProjectRiskIssuesScoped(ctx, nil)
	}
	id := actor.ID
	return s.forms.ListProjectRiskIssuesScoped(ctx, &id)
}

// ListReviewQueueScoped 按管理员权限范围返回整改待复核队列。
func (s *Service) ListReviewQueueScoped(ctx context.Context, actor *admin.Admin) ([]*form.Issue, error) {
	if actor == nil || actor.Role == admin.RoleSuperAdmin {
		return s.forms.ListReviewQueueScoped(ctx, nil)
	}
	id := actor.ID
	return s.forms.ListReviewQueueScoped(ctx, &id)
}

// BatchReassignIssues 管理员单个或批量转派任务，自动写入转派审计日志。
func (s *Service) BatchReassignIssues(ctx context.Context, actor *admin.Admin, formID uuid.UUID, issueIDs []uuid.UUID, targetAssigneeID *uuid.UUID) (int, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return 0, err
	}
	if len(issueIDs) == 0 {
		return 0, shared.Validation("请至少选择 1 条任务")
	}
	actorName := "管理员"
	var actorUID *uuid.UUID
	if actor != nil {
		uid := actor.ID
		actorUID = &uid
		actorName = strings.TrimSpace(actor.DisplayName) + "（管理员）"
	}
	return s.forms.BatchReassignIssues(ctx, formID, issueIDs, targetAssigneeID, actorUID, actorName, time.Now().UTC())
}

// SubmitAdminTaskProgress 管理员代填或直接填报任务进度百分比、说明与现场照片。
func (s *Service) SubmitAdminTaskProgress(ctx context.Context, actor *admin.Admin, formID, issueID uuid.UUID, progressPct int, note string, photoIDs []uuid.UUID) (*form.Issue, error) {
	f, err := s.forms.GetFormByID(ctx, formID)
	if err != nil {
		return nil, err
	}
	if err := form.ValidateProgressPct(progressPct); err != nil {
		return nil, err
	}
	if len(photoIDs) > f.EffectiveMaxPhotos() {
		return nil, shared.Validation("单次上传照片数量超出项目上限")
	}
	if err := s.media.VerifyBelongsToForm(ctx, formID, photoIDs); err != nil {
		return nil, err
	}
	iss, err := s.forms.GetIssueByID(ctx, formID, issueID)
	if err != nil {
		return nil, err
	}
	actorName := "管理员"
	var actorUID *uuid.UUID
	if actor != nil {
		uid := actor.ID
		actorUID = &uid
		actorName = strings.TrimSpace(actor.DisplayName) + "（管理员）"
	}
	entry := &form.TaskProgressLog{
		ID:                uuid.New(),
		FormID:            formID,
		IssueID:           issueID,
		AssigneeID:        iss.AssigneeID,
		SubmittedByUserID: actorUID,
		ActorName:         actorName,
		ProgressPct:       progressPct,
		Note:              strings.TrimSpace(note),
		CreatedAt:         time.Now().UTC(),
	}
	return s.forms.RecordTaskProgress(ctx, entry, photoIDs, form.StatusForProgress(progressPct))
}

// SyncProjectMembersToForm 将整改表单所属项目的最新成员同步到该整改表单。
func (s *Service) SyncProjectMembersToForm(ctx context.Context, rectFormID uuid.UUID) ([]*form.Assignee, int, error) {
	f, err := s.forms.GetFormByID(ctx, rectFormID)
	if err != nil {
		return nil, 0, err
	}
	if f.ParentProjectID == nil {
		return nil, 0, shared.Validation("该整改表单尚未关联所属项目")
	}
	return s.forms.SyncProjectMembersToForm(ctx, *f.ParentProjectID, f.ID)
}

// AddUsersToProject 从系统普通用户库批量拉人进入指定项目。
func (s *Service) AddUsersToProject(ctx context.Context, projectID uuid.UUID, userIDs []uuid.UUID) ([]*form.Assignee, int, error) {
	if _, err := s.forms.GetFormByID(ctx, projectID); err != nil {
		return nil, 0, err
	}
	if len(userIDs) == 0 {
		return nil, 0, shared.Validation("请至少选择 1 位用户")
	}
	return s.forms.AddUsersToProject(ctx, projectID, userIDs)
}

// SetUserProjects 在当前管理员有权管理的项目范围内更新指定普通用户的参与项目列表。
func (s *Service) SetUserProjects(ctx context.Context, actor *admin.Admin, userID uuid.UUID, desiredProjectIDs []uuid.UUID) error {
	var allowed []uuid.UUID
	if actor != nil && actor.Role != admin.RoleSuperAdmin {
		projects, err := s.forms.ListFormSummaries(ctx, form.FormListFilter{
			Kind:          form.FormKindProject,
			ScopedAdminID: &actor.ID,
		})
		if err != nil {
			return err
		}
		allowed = make([]uuid.UUID, 0, len(projects))
		for _, p := range projects {
			allowed = append(allowed, p.Form.ID)
		}
	}
	return s.forms.SetUserProjects(ctx, userID, desiredProjectIDs, allowed)
}

// ListMemberProjectRectifications 返回登录用户在某项目下需要参与的整改表单与个人名下问题。
func (s *Service) ListMemberProjectRectifications(ctx context.Context, userID, projectID uuid.UUID) ([]*form.MemberRectificationForm, error) {
	return s.forms.ListMemberProjectRectifications(ctx, userID, projectID)
}

// SubmitMemberRectification 登录普通用户在个人工作台直接提交指定项目整改问题的整改反馈（无需分享口令）。
func (s *Service) SubmitMemberRectification(
	ctx context.Context,
	user *admin.Admin,
	rectFormID, issueID uuid.UUID,
	targetStatus form.IssueStatus,
	note string,
	photoIDs []uuid.UUID,
) (*form.Issue, error) {
	f, err := s.forms.GetFormByID(ctx, rectFormID)
	if err != nil {
		return nil, err
	}
	if err := f.CanAcceptPublicSubmission(); err != nil {
		return nil, err
	}
	if targetStatus == "" {
		targetStatus = form.IssueStatusRectified
	}
	if err := form.ValidateRectification(targetStatus, note, len(photoIDs), f.RequireRectificationNote); err != nil {
		return nil, err
	}
	if len(photoIDs) > f.EffectiveMaxPhotos() {
		return nil, shared.Validation("上传照片数量超出表单上限")
	}
	if err := s.media.VerifyBelongsToForm(ctx, rectFormID, photoIDs); err != nil {
		return nil, err
	}
	iss, err := s.forms.GetIssueByID(ctx, rectFormID, issueID)
	if err != nil {
		return nil, err
	}
	a, _ := s.forms.FindAssigneeByUserID(ctx, rectFormID, user.ID)
	if !s.isIssueOwnedByMember(ctx, rectFormID, iss, a, user) {
		return nil, shared.Forbidden("只能提交本人名下的整改问题")
	}
	return s.forms.UpsertRectification(ctx, rectFormID, issueID, targetStatus, strings.TrimSpace(note), photoIDs, time.Now().UTC())
}

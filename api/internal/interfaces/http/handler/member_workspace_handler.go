package handler

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"

	appform "litegrid-api/internal/application/form"
	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/infrastructure/exporter"
	"litegrid-api/internal/interfaces/http/response"
	"litegrid-api/internal/middleware"
)

// MemberOverviewDTO 人员维度汇总卡片数据（供左侧「人员列表」、全员排行榜及人员看板页眉共用）。
type MemberOverviewDTO struct {
	ID               uuid.UUID  `json:"id"`
	Username         string     `json:"username"`
	DisplayName      string     `json:"display_name"`
	Department       string     `json:"department"`
	Phone            string     `json:"phone"`
	Disabled         bool       `json:"disabled"`
	HasPin           bool       `json:"has_pin"`
	TaskTotal        int        `json:"task_total"`
	TaskPending      int        `json:"task_pending"`
	TaskInProgress   int        `json:"task_in_progress"`
	TaskCompleted    int        `json:"task_completed"`
	TaskRejected     int        `json:"task_rejected"`
	TaskRiskCount    int        `json:"task_risk_count"`
	AverageProgress  int        `json:"average_progress"`
	RectTotal        int        `json:"rect_total"`
	RectRectified    int        `json:"rect_rectified"`
	RectPending      int        `json:"rect_pending"`
	RectPartial      int        `json:"rect_partial"`
	RectRejected     int        `json:"rect_rejected"`
	RectFormCount    int        `json:"rect_form_count"`
	LatestActivityAt *time.Time `json:"latest_activity_at"`
}

// MemberDailyTrendPointDTO 单人按日推进趋势点。
type MemberDailyTrendPointDTO struct {
	Date            string `json:"date"`
	ProgressUpdates int    `json:"progress_updates"`
	TasksCompleted  int    `json:"tasks_completed"`
	RectSubmitted   int    `json:"rect_submitted"`
	RectRectified   int    `json:"rect_rectified"`
}

// buildMemberOverviews 将成员列表与跨容器任务、整改问题在内存中一次聚合为 MemberOverviewDTO 切片（O(M+N)，零 N+1 查询）。
func buildMemberOverviews(members []*admin.Admin, tasks []*form.Issue, rectIssues []*form.Issue, now time.Time) []MemberOverviewDTO {
	byID := make(map[uuid.UUID]*MemberOverviewDTO, len(members))
	byName := make(map[string]*MemberOverviewDTO, len(members))
	rectFormsByUser := make(map[uuid.UUID]map[uuid.UUID]struct{}, len(members))
	progressSumByUser := make(map[uuid.UUID]int, len(members))

	out := make([]MemberOverviewDTO, len(members))
	for i, m := range members {
		out[i] = MemberOverviewDTO{
			ID:          m.ID,
			Username:    m.Username,
			DisplayName: m.DisplayName,
			Department:  m.Department,
			Phone:       m.Phone,
			Disabled:    m.Disabled,
			HasPin:      m.PinCode != "",
		}
		ptr := &out[i]
		byID[m.ID] = ptr
		key := strings.TrimSpace(m.DisplayName)
		if key != "" {
			if _, exists := byName[key]; !exists {
				byName[key] = ptr
			}
		}
	}

	matchMember := func(iss *form.Issue) *MemberOverviewDTO {
		if iss.AssigneeUserID != nil {
			if m := byID[*iss.AssigneeUserID]; m != nil {
				return m
			}
		}
		if name := strings.TrimSpace(iss.AssigneeName); name != "" {
			return byName[name]
		}
		return nil
	}

	touchActivity := func(m *MemberOverviewDTO, t time.Time) {
		if t.IsZero() {
			return
		}
		if m.LatestActivityAt == nil || t.After(*m.LatestActivityAt) {
			cp := t
			m.LatestActivityAt = &cp
		}
	}

	for _, t := range tasks {
		m := matchMember(t)
		if m == nil {
			continue
		}
		m.TaskTotal++
		pct := t.ProgressPct
		if t.Status == form.IssueStatusRectified && pct == 0 {
			pct = 100
		}
		progressSumByUser[m.ID] += pct
		switch {
		case t.Status == form.IssueStatusRejected:
			m.TaskRejected++
		case pct >= 100 || t.Status == form.IssueStatusRectified:
			m.TaskCompleted++
		case pct > 0 || t.Status == form.IssueStatusPartial:
			m.TaskInProgress++
		default:
			m.TaskPending++
		}
		al := form.ComputeDeadlineAlert(t.DueAt, pct, t.Status, t.EffectiveWarnDays, t.EffectiveUrgentDays, now)
		if al.Level == form.AlertLevelOverdue || al.Level == form.AlertLevelRed || al.Level == form.AlertLevelYellow || t.Status == form.IssueStatusRejected {
			m.TaskRiskCount++
		}
		touchActivity(m, t.UpdatedAt)
	}

	for _, r := range rectIssues {
		m := matchMember(r)
		if m == nil {
			continue
		}
		m.RectTotal++
		switch r.Status {
		case form.IssueStatusRectified:
			m.RectRectified++
		case form.IssueStatusPartial:
			m.RectPartial++
		case form.IssueStatusRejected:
			m.RectRejected++
		default:
			m.RectPending++
		}
		if rectFormsByUser[m.ID] == nil {
			rectFormsByUser[m.ID] = make(map[uuid.UUID]struct{})
		}
		rectFormsByUser[m.ID][r.FormID] = struct{}{}
		touchActivity(m, r.UpdatedAt)
	}

	for i := range out {
		m := &out[i]
		if m.TaskTotal > 0 {
			m.AverageProgress = (progressSumByUser[m.ID] + m.TaskTotal/2) / m.TaskTotal
		}
		m.RectFormCount = len(rectFormsByUser[m.ID])
	}
	return out
}

func (h *FormHandler) loadScopedMembers(r *http.Request) ([]*admin.Admin, []uuid.UUID, error) {
	if h.authSvc == nil {
		return nil, nil, shared.Internal("用户服务未初始化", nil)
	}
	actor := middleware.CurrentAdmin(r.Context())
	members, err := h.authSvc.ListMembersForActor(r.Context(), actor)
	if err != nil {
		return nil, nil, err
	}
	if actor == nil || actor.Role == admin.RoleSuperAdmin {
		return members, nil, nil
	}
	ids := make([]uuid.UUID, 0, len(members))
	for _, m := range members {
		ids = append(ids, m.ID)
	}
	return members, ids, nil
}

func (h *FormHandler) resolveMemberAccess(r *http.Request, memberID uuid.UUID) (*admin.Admin, error) {
	if h.authSvc == nil {
		return nil, shared.Internal("用户服务未初始化", nil)
	}
	members, _, err := h.loadScopedMembers(r)
	if err != nil {
		return nil, err
	}
	for _, m := range members {
		if m.ID == memberID {
			return m, nil
		}
	}
	return nil, shared.Forbidden("无权查看或操作该人员")
}

func (h *FormHandler) ensureActorShareWorkspace(r *http.Request) (*form.Form, error) {
	actor := middleware.CurrentAdmin(r.Context())
	if actor == nil {
		return nil, shared.Unauthorized("请先登录")
	}
	var bind func(ctx context.Context, adminID, formID uuid.UUID) error
	if h.authSvc != nil {
		bind = h.authSvc.SetShareFormID
	}
	return h.formSvc.EnsureAdminShareWorkspace(r.Context(), actor, bind)
}

// ListMembersOverview 返回左侧「人员列表」所需的全量（或管理员负责范围内）人员汇总卡片、默认任务空间 ID 与管理员专属分享链接。
func (h *FormHandler) ListMembersOverview(w http.ResponseWriter, r *http.Request) {
	members, scopedUserIDs, err := h.loadScopedMembers(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	tasks, err := h.formSvc.ListAllProjectTasks(r.Context(), scopedUserIDs, nil)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	rectIssues, err := h.formSvc.ListAllRectificationIssuesForUsers(r.Context(), scopedUserIDs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var defaultFormID uuid.UUID
	var sharePath string
	if ws, wErr := h.ensureActorShareWorkspace(r); wErr == nil && ws != nil {
		defaultFormID = ws.ID
		sharePath = "/p/" + ws.ShareToken
	}
	items := buildMemberOverviews(members, tasks, rectIssues, time.Now())
	response.WriteJSON(w, http.StatusOK, map[string]any{
		"default_form_id": defaultFormID,
		"share_path":      sharePath,
		"items":           items,
	})
}

// RotateAdminShareLink 重置当前管理员专属分享链接与二维码，旧链接立即失效。
func (h *FormHandler) RotateAdminShareLink(w http.ResponseWriter, r *http.Request) {
	ws, err := h.ensureActorShareWorkspace(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	updated, err := h.formSvc.RotateShareLink(r.Context(), ws.ID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{
		"default_form_id": updated.ID,
		"share_path":      "/p/" + updated.ShareToken,
	})
}

// GetGlobalMemberWorkspace 返回「工作总览」全员一体化看板数据（人员汇总、全员任务、整改表单、每日进度图表与最近动态）。
func (h *FormHandler) GetGlobalMemberWorkspace(w http.ResponseWriter, r *http.Request) {
	actor := middleware.CurrentAdmin(r.Context())
	members, scopedUserIDs, err := h.loadScopedMembers(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var ownerAdminID *uuid.UUID
	if actor != nil && actor.Role != admin.RoleSuperAdmin {
		id := actor.ID
		ownerAdminID = &id
	}
	tasks, err := h.formSvc.ListAllProjectTasks(r.Context(), scopedUserIDs, ownerAdminID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	rectIssues, err := h.formSvc.ListAllRectificationIssuesForUsers(r.Context(), scopedUserIDs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}

	var scopedAdminID *uuid.UUID
	if actor != nil && actor.Role != admin.RoleSuperAdmin {
		id := actor.ID
		scopedAdminID = &id
	}
	rectForms, err := h.formSvc.ListForms(r.Context(), form.FormListFilter{
		Kind:          form.FormKindRectification,
		ScopedAdminID: scopedAdminID,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}

	// 计算全局每日进度报表范围（普通管理员按可访问表单过滤）
	var dailyFormIDs []uuid.UUID
	if actor != nil && actor.Role != admin.RoleSuperAdmin {
		allowed, err := h.formSvc.ListAccessibleFormIDs(r.Context(), actor)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		if len(allowed) == 0 {
			dailyFormIDs = []uuid.UUID{uuid.Nil}
		} else {
			dailyFormIDs = allowed
		}
	}
	dailyReport, err := h.formSvc.GetDailyProgress(
		r.Context(),
		dailyFormIDs,
		r.URL.Query().Get("from"),
		r.URL.Query().Get("to"),
	)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}

	recentLogs, err := h.formSvc.ListRecentTaskProgressLogs(r.Context(), scopedUserIDs, 30)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}

	var defaultFormID uuid.UUID
	var sharePath string
	if ws, wErr := h.ensureActorShareWorkspace(r); wErr == nil && ws != nil {
		defaultFormID = ws.ID
		sharePath = "/p/" + ws.ShareToken
	}

	memberOverviews := buildMemberOverviews(members, tasks, rectIssues, time.Now())

	// 若历史任务未绑定 user_id 但按姓名匹配到系统用户，回填 assignee_user_id 便于前端甘特图与筛选精确归人
	userIDByName := make(map[string]uuid.UUID, len(members))
	for _, m := range members {
		key := strings.TrimSpace(m.DisplayName)
		if key != "" {
			if _, exists := userIDByName[key]; !exists {
				userIDByName[key] = m.ID
			}
		}
	}
	taskDTOs := make([]IssueDTO, 0, len(tasks))
	for _, t := range tasks {
		dto := ToIssueDTO(t, adminMediaPrefix(t.FormID))
		if dto.AssigneeUserID == nil {
			if uid, ok := userIDByName[strings.TrimSpace(t.AssigneeName)]; ok {
				uidCopy := uid
				dto.AssigneeUserID = &uidCopy
			}
		}
		taskDTOs = append(taskDTOs, dto)
	}

	rectFormDTOs := make([]FormSummaryDTO, 0, len(rectForms))
	for _, rf := range rectForms {
		rectFormDTOs = append(rectFormDTOs, ToFormSummaryDTO(rf))
	}

	logDTOs := make([]TaskProgressLogDTO, 0, len(recentLogs))
	for _, l := range recentLogs {
		logDTOs = append(logDTOs, ToTaskProgressLogDTO(l, adminMediaPrefix(l.FormID)))
	}

	response.WriteJSON(w, http.StatusOK, map[string]any{
		"default_form_id":     defaultFormID,
		"share_path":          sharePath,
		"members":             memberOverviews,
		"tasks":               taskDTOs,
		"rectification_forms": rectFormDTOs,
		"daily_progress":      ToDailyProgressReportDTO(dailyReport),
		"recent_logs":         logDTOs,
	})
}

// GetMemberWorkspace 返回单个人员的专属看板数据（档案指标、甘特图/任务清单、整改表单、整改进度趋势与动态日志）。
func (h *FormHandler) GetMemberWorkspace(w http.ResponseWriter, r *http.Request) {
	memberID, err := parseUUIDParam(r, "userId", "人员 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	member, err := h.resolveMemberAccess(r, memberID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}

	tasks, err := h.formSvc.ListMemberTasks(r.Context(), member.ID, nil)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	rectForms, err := h.formSvc.ListAllMemberRectifications(r.Context(), member.ID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	recentLogs, err := h.formSvc.ListTaskProgressLogsByUserID(r.Context(), member.ID, 50)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}

	fromTime, toTime := parseMemberTrendRange(r.URL.Query().Get("from"), r.URL.Query().Get("to"))
	trend, err := h.formSvc.GetMemberDailyTrend(r.Context(), member.ID, fromTime, toTime, "Asia/Shanghai")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}

	var defaultFormID uuid.UUID
	var sharePath string
	if ws, wErr := h.ensureActorShareWorkspace(r); wErr == nil && ws != nil {
		defaultFormID = ws.ID
		sharePath = "/p/" + ws.ShareToken
	}

	flatRectIssues := make([]*form.Issue, 0)
	for _, rf := range rectForms {
		flatRectIssues = append(flatRectIssues, rf.Issues...)
	}
	overviews := buildMemberOverviews([]*admin.Admin{member}, tasks, flatRectIssues, time.Now())

	taskDTOs := make([]IssueDTO, 0, len(tasks))
	for _, t := range tasks {
		dto := ToIssueDTO(t, adminMediaPrefix(t.FormID))
		if dto.AssigneeUserID == nil {
			uid := member.ID
			dto.AssigneeUserID = &uid
		}
		taskDTOs = append(taskDTOs, dto)
	}

	rectDTOs := make([]MemberRectificationFormDTO, 0, len(rectForms))
	for _, entry := range rectForms {
		prefix := adminMediaPrefix(entry.Form.ID)
		issues := make([]IssueDTO, 0, len(entry.Issues))
		for _, iss := range entry.Issues {
			issues = append(issues, ToIssueDTO(iss, prefix))
		}
		var aDTO *AssigneeDTO
		if entry.Assignee != nil {
			dto := ToAssigneeDTO(entry.Assignee)
			aDTO = &dto
		}
		rectDTOs = append(rectDTOs, MemberRectificationFormDTO{
			Form:     ToFormDTO(entry.Form),
			Assignee: aDTO,
			Issues:   issues,
		})
	}

	logDTOs := make([]TaskProgressLogDTO, 0, len(recentLogs))
	for _, l := range recentLogs {
		logDTOs = append(logDTOs, ToTaskProgressLogDTO(l, adminMediaPrefix(l.FormID)))
	}

	trendDTOs := make([]MemberDailyTrendPointDTO, 0, len(trend))
	for _, pt := range trend {
		trendDTOs = append(trendDTOs, MemberDailyTrendPointDTO{
			Date:            pt.Date,
			ProgressUpdates: pt.ProgressUpdates,
			TasksCompleted:  pt.TasksCompleted,
			RectSubmitted:   pt.RectSubmitted,
			RectRectified:   pt.RectRectified,
		})
	}

	response.WriteJSON(w, http.StatusOK, map[string]any{
		"default_form_id": defaultFormID,
		"member":          overviews[0],
		"tasks":           taskDTOs,
		"rectifications":  rectDTOs,
		"recent_logs":     logDTOs,
		"daily_trend":     trendDTOs,
		"share_path":      sharePath,
	})
}

type createMemberTasksBatchRequest struct {
	FormID           *uuid.UUID              `json:"form_id"`
	TargetScope      string                  `json:"target_scope" validate:"omitempty,oneof=all selected unassigned per_item"`
	AssigneeIDs      []uuid.UUID             `json:"assignee_ids"`
	UserIDs          []uuid.UUID             `json:"user_ids"`
	NewAssigneeName  string                  `json:"new_assignee_name" validate:"max=64"`
	NewAssigneeLabel string                  `json:"new_assignee_label" validate:"max=64"`
	Issues           []batchIssueItemRequest `json:"issues" validate:"required,min=1,max=200,dive"`
}

// CreateMemberTasksBatch 管理员在「工作总览」或「人员看板」直接按人员指派批量任务（自动落入当前管理员专属任务空间）。
func (h *FormHandler) CreateMemberTasksBatch(w http.ResponseWriter, r *http.Request) {
	var req createMemberTasksBatchRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	var formID uuid.UUID
	if req.FormID != nil && *req.FormID != uuid.Nil {
		if err := h.formSvc.EnsureFormAccess(r.Context(), actor, *req.FormID); err != nil {
			response.RespondError(w, r, err)
			return
		}
		formID = *req.FormID
	} else {
		ws, err := h.ensureActorShareWorkspace(r)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		formID = ws.ID
	}

	items := make([]appform.BatchIssueItemInput, 0, len(req.Issues))
	for _, it := range req.Issues {
		items = append(items, appform.BatchIssueItemInput{
			Title:            it.Title,
			Description:      it.Description,
			PhotoIDs:         it.PhotoIDs,
			TargetScope:      it.TargetScope,
			AssigneeIDs:      it.AssigneeIDs,
			UserIDs:          it.UserIDs,
			StartAt:          it.StartAt,
			DueAt:            it.DueAt,
			WarnDaysBefore:   it.WarnDaysBefore,
			UrgentDaysBefore: it.UrgentDaysBefore,
			CreatedByRole:    "admin",
		})
	}
	scope := req.TargetScope
	if scope == "" {
		scope = "per_item"
	}
	res, err := h.formSvc.CreateIssuesBatch(r.Context(), formID, appform.CreateIssuesBatchInput{
		TargetScope:      scope,
		AssigneeIDs:      req.AssigneeIDs,
		UserIDs:          req.UserIDs,
		NewAssigneeName:  req.NewAssigneeName,
		NewAssigneeLabel: req.NewAssigneeLabel,
		Issues:           items,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, map[string]any{
		"form_id":       formID,
		"created_count": res.CreatedCount,
	})
}

type reassignMemberTaskItem struct {
	FormID  uuid.UUID `json:"form_id" validate:"required"`
	IssueID uuid.UUID `json:"issue_id" validate:"required"`
}

type reassignMemberTasksRequest struct {
	Tasks        []reassignMemberTaskItem `json:"tasks" validate:"required,min=1,max=200,dive"`
	TargetUserID *uuid.UUID               `json:"target_user_id"`
}

// ReassignMemberTasks 支持跨容器批量将任务转派给指定系统普通用户（或设为未指派）。
func (h *FormHandler) ReassignMemberTasks(w http.ResponseWriter, r *http.Request) {
	var req reassignMemberTasksRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	if req.TargetUserID != nil {
		if _, err := h.resolveMemberAccess(r, *req.TargetUserID); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	checkedForms := make(map[uuid.UUID]struct{})
	refs := make([]appform.TaskRef, 0, len(req.Tasks))
	for _, t := range req.Tasks {
		if _, ok := checkedForms[t.FormID]; !ok {
			if err := h.formSvc.EnsureFormAccess(r.Context(), actor, t.FormID); err != nil {
				response.RespondError(w, r, err)
				return
			}
			checkedForms[t.FormID] = struct{}{}
		}
		refs = append(refs, appform.TaskRef{FormID: t.FormID, IssueID: t.IssueID})
	}
	updated, err := h.formSvc.ReassignTasksToUser(r.Context(), actor, refs, req.TargetUserID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"updated": updated})
}

// DownloadMemberProgressXLSX 导出单个人员的「任务进度 + 整改问题」双表 Excel 工作簿。
func (h *FormHandler) DownloadMemberProgressXLSX(w http.ResponseWriter, r *http.Request) {
	memberID, err := parseUUIDParam(r, "userId", "人员 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	member, err := h.resolveMemberAccess(r, memberID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	tasks, err := h.formSvc.ListMemberTasks(r.Context(), member.ID, nil)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	rectForms, err := h.formSvc.ListAllMemberRectifications(r.Context(), member.ID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	data, err := exporter.BuildMemberProgressWorkbook(member, tasks, rectForms)
	if err != nil {
		response.RespondError(w, r, shared.Internal("生成人员进度 Excel 失败", err))
		return
	}
	filename := fmt.Sprintf("%s-工作与整改进度-%s.xlsx", member.DisplayName, time.Now().Format("20060102"))
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"member-progress.xlsx\"; filename*=UTF-8''%s", url.PathEscape(filename)))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func parseMemberTrendRange(fromStr, toStr string) (time.Time, time.Time) {
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		loc = time.FixedZone("CST", 8*3600)
	}
	now := time.Now().In(loc)
	endDay := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	startDay := endDay.AddDate(0, 0, -13)
	if s := strings.TrimSpace(fromStr); s != "" {
		if parsed, err := time.ParseInLocation("2006-01-02", s, loc); err == nil {
			startDay = parsed
		}
	}
	if s := strings.TrimSpace(toStr); s != "" {
		if parsed, err := time.ParseInLocation("2006-01-02", s, loc); err == nil {
			endDay = parsed
		}
	}
	return startDay, endDay
}

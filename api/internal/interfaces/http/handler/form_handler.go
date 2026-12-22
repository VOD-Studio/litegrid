package handler

import (
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"

	appauth "litegrid-api/internal/application/auth"
	appform "litegrid-api/internal/application/form"
	appmedia "litegrid-api/internal/application/media"
	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/interfaces/http/response"
	"litegrid-api/internal/middleware"
)

// FormHandler 处理后台 Form、Assignee、Issue、Progress 与管理员图片接口。
type FormHandler struct {
	formSvc  *appform.Service
	mediaSvc *appmedia.Service
	authSvc  *appauth.Service
	validate *validator.Validate
}

func NewFormHandler(formSvc *appform.Service, mediaSvc *appmedia.Service) *FormHandler {
	return &FormHandler{
		formSvc:  formSvc,
		mediaSvc: mediaSvc,
		validate: validator.New(),
	}
}

// WithAuthService 注入认证与用户服务，用于指派任务时快捷新增系统用户并加入工作。
func (h *FormHandler) WithAuthService(authSvc *appauth.Service) *FormHandler {
	h.authSvc = authSvc
	return h
}

func adminMediaPrefix(formID uuid.UUID) string {
	return fmt.Sprintf("/api/v1/admin/forms/%s/media", formID.String())
}

// RequireFormAccess 路由级权限中间件：拦截无权访问指定工作或表单的普通管理员。
func (h *FormHandler) RequireFormAccess(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		actor := middleware.CurrentAdmin(r.Context())
		if actor != nil && actor.Role == admin.RoleSuperAdmin {
			next.ServeHTTP(w, r)
			return
		}
		formID, err := parseUUIDParam(r, "formId", "表单 ID")
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		if err := h.formSvc.EnsureFormAccess(r.Context(), actor, formID); err != nil {
			response.RespondError(w, r, err)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ============================================================
// Form CRUD
// ============================================================

func (h *FormHandler) ListForms(w http.ResponseWriter, r *http.Request) {
	statusParam := form.FormStatus(r.URL.Query().Get("status"))
	if statusParam != "" && !form.ValidFormStatus(statusParam) {
		response.RespondError(w, r, shared.Validation("无效的状态筛选值"))
		return
	}
	kindParam := form.FormKind(r.URL.Query().Get("kind"))
	if kindParam != "" && !form.ValidFormKind(kindParam) {
		response.RespondError(w, r, shared.Validation("无效的类型筛选值"))
		return
	}
	var parentProjectID *uuid.UUID
	if rawParent := strings.TrimSpace(r.URL.Query().Get("parent_project_id")); rawParent != "" {
		id, err := uuid.Parse(rawParent)
		if err != nil {
			response.RespondError(w, r, shared.BadRequest("无效的所属工作 ID"))
			return
		}
		parentProjectID = &id
	}
	unassignedProjectOnly := r.URL.Query().Get("unassigned_project") == "true"

	actor := middleware.CurrentAdmin(r.Context())
	var scopedAdminID *uuid.UUID
	if actor != nil && actor.Role != admin.RoleSuperAdmin {
		id := actor.ID
		scopedAdminID = &id
	}
	summaries, err := h.formSvc.ListForms(r.Context(), form.FormListFilter{
		Kind:                  kindParam,
		Query:                 r.URL.Query().Get("q"),
		Status:                statusParam,
		ParentProjectID:       parentProjectID,
		UnassignedProjectOnly: unassignedProjectOnly,
		ScopedAdminID:         scopedAdminID,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]FormSummaryDTO, 0, len(summaries))
	for _, s := range summaries {
		items = append(items, ToFormSummaryDTO(s))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type createFormRequest struct {
	Kind                     string     `json:"kind" validate:"omitempty,oneof=rectification project"`
	CollectionMode           string     `json:"collection_mode" validate:"omitempty,oneof=self_report assigned"`
	Title                    string     `json:"title" validate:"required,max=120"`
	Description              string     `json:"description" validate:"max=2000"`
	Status                   string     `json:"status" validate:"omitempty,oneof=draft open closed"`
	RequireRectificationNote bool       `json:"require_rectification_note"`
	MaxItemsPerAssignee      int        `json:"max_items_per_assignee" validate:"min=0,max=100"`
	MaxPhotosPerField        int        `json:"max_photos_per_field" validate:"min=0,max=9"`
	DueDays                  int        `json:"due_days" validate:"min=0,max=365"`
	StartDate                *time.Time `json:"start_date"`
	EndDate                  *time.Time `json:"end_date"`
	WarnDaysBefore           *int       `json:"warn_days_before" validate:"omitempty,min=0,max=180"`
	UrgentDaysBefore         *int       `json:"urgent_days_before" validate:"omitempty,min=0,max=180"`
	AllowSelfJoin            *bool      `json:"allow_self_join"`
	RequireMemberPin         *bool      `json:"require_member_pin"`
	Passcode                 string     `json:"passcode" validate:"max=16"`
	ParentProjectID          *uuid.UUID `json:"parent_project_id"`
	SyncProjectMembers       *bool      `json:"sync_project_members"`
}

func (h *FormHandler) CreateForm(w http.ResponseWriter, r *http.Request) {
	var req createFormRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	if req.ParentProjectID != nil {
		if err := h.formSvc.EnsureFormAccess(r.Context(), actor, *req.ParentProjectID); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	f, err := h.formSvc.CreateForm(r.Context(), appform.CreateFormInput{
		Kind:                     form.FormKind(req.Kind),
		CollectionMode:           form.CollectionMode(req.CollectionMode),
		Title:                    req.Title,
		Description:              req.Description,
		Status:                   form.FormStatus(req.Status),
		RequireRectificationNote: req.RequireRectificationNote,
		MaxItemsPerAssignee:      req.MaxItemsPerAssignee,
		MaxPhotosPerField:        req.MaxPhotosPerField,
		DueDays:                  req.DueDays,
		StartDate:                req.StartDate,
		EndDate:                  req.EndDate,
		WarnDaysBefore:           req.WarnDaysBefore,
		UrgentDaysBefore:         req.UrgentDaysBefore,
		AllowSelfJoin:            req.AllowSelfJoin,
		RequireMemberPin:         req.RequireMemberPin,
		Passcode:                 req.Passcode,
		ParentProjectID:          req.ParentProjectID,
		SyncProjectMembers:       req.SyncProjectMembers,
		CreatedBy:                actor.ID,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToFormDTO(f))
}

func (h *FormHandler) GetForm(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	f, prog, err := h.formSvc.GetForm(r.Context(), formID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{
		"form":     ToFormDTO(f),
		"progress": ToProgressDTO(prog),
	})
}

type updateFormRequest struct {
	CollectionMode           *string    `json:"collection_mode" validate:"omitempty,oneof=self_report assigned"`
	Title                    *string    `json:"title" validate:"omitempty,max=120"`
	Description              *string    `json:"description" validate:"omitempty,max=2000"`
	Status                   *string    `json:"status" validate:"omitempty,oneof=draft open closed"`
	RequireRectificationNote *bool      `json:"require_rectification_note"`
	MaxItemsPerAssignee      *int       `json:"max_items_per_assignee" validate:"omitempty,min=0,max=100"`
	MaxPhotosPerField        *int       `json:"max_photos_per_field" validate:"omitempty,min=1,max=9"`
	DueDays                  *int       `json:"due_days" validate:"omitempty,min=0,max=365"`
	StartDate                *time.Time `json:"start_date"`
	EndDate                  *time.Time `json:"end_date"`
	ClearDates               bool       `json:"clear_dates"`
	WarnDaysBefore           *int       `json:"warn_days_before" validate:"omitempty,min=0,max=180"`
	UrgentDaysBefore         *int       `json:"urgent_days_before" validate:"omitempty,min=0,max=180"`
	AllowSelfJoin            *bool      `json:"allow_self_join"`
	RequireMemberPin         *bool      `json:"require_member_pin"`
	ParentProjectID          *uuid.UUID `json:"parent_project_id"`
	ClearParentProject       bool       `json:"clear_parent_project"`
	Passcode                 *string    `json:"passcode" validate:"omitempty,max=16"`
}

func (h *FormHandler) UpdateForm(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req updateFormRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	if req.ParentProjectID != nil {
		if err := h.formSvc.EnsureFormAccess(r.Context(), actor, *req.ParentProjectID); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	var mode *form.CollectionMode
	if req.CollectionMode != nil {
		v := form.CollectionMode(*req.CollectionMode)
		mode = &v
	}
	var st *form.FormStatus
	if req.Status != nil {
		v := form.FormStatus(*req.Status)
		st = &v
	}
	f, err := h.formSvc.UpdateForm(r.Context(), formID, appform.UpdateFormInput{
		CollectionMode:           mode,
		Title:                    req.Title,
		Description:              req.Description,
		Status:                   st,
		RequireRectificationNote: req.RequireRectificationNote,
		MaxItemsPerAssignee:      req.MaxItemsPerAssignee,
		MaxPhotosPerField:        req.MaxPhotosPerField,
		DueDays:                  req.DueDays,
		StartDate:                req.StartDate,
		EndDate:                  req.EndDate,
		ClearDates:               req.ClearDates,
		WarnDaysBefore:           req.WarnDaysBefore,
		UrgentDaysBefore:         req.UrgentDaysBefore,
		AllowSelfJoin:            req.AllowSelfJoin,
		RequireMemberPin:         req.RequireMemberPin,
		ParentProjectID:          req.ParentProjectID,
		ClearParentProject:       req.ClearParentProject,
		Passcode:                 req.Passcode,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToFormDTO(f))
}

func (h *FormHandler) RotateShareLink(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	f, err := h.formSvc.RotateShareLink(r.Context(), formID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToFormDTO(f))
}

func (h *FormHandler) DeleteForm(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	f, _, err := h.formSvc.GetForm(r.Context(), formID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	if f.Kind == form.FormKindProject && (actor == nil || (actor.Role != admin.RoleSuperAdmin && f.CreatedBy != actor.ID)) {
		response.RespondError(w, r, shared.Forbidden("仅超级管理员或工作创建者可删除该工作"))
		return
	}
	if err := h.formSvc.DeleteForm(r.Context(), formID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type duplicateFormRequest struct {
	Title         string `json:"title" validate:"max=120"`
	CopyAssignees *bool  `json:"copy_assignees"`
	CopyIssues    *bool  `json:"copy_issues"`
}

func (h *FormHandler) DuplicateForm(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req duplicateFormRequest
	if r.Body != nil && r.ContentLength != 0 {
		if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	copyAssignees := true
	if req.CopyAssignees != nil {
		copyAssignees = *req.CopyAssignees
	}
	copyIssues := false
	if req.CopyIssues != nil {
		copyIssues = *req.CopyIssues
	}
	actor := middleware.CurrentAdmin(r.Context())
	duplicated, err := h.formSvc.DuplicateForm(r.Context(), formID, appform.DuplicateFormInput{
		Title:         req.Title,
		CopyAssignees: copyAssignees,
		CopyIssues:    copyIssues,
		CreatedBy:     actor.ID,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToFormDTO(duplicated))
}

// ============================================================
// Assignee 名单与 Progress 进度
// ============================================================

func (h *FormHandler) ListAssignees(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	list, err := h.formSvc.ListAssignees(r.Context(), formID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]AssigneeDTO, 0, len(list))
	for _, a := range list {
		items = append(items, ToAssigneeDTO(a))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type assigneeRequest struct {
	Name  string `json:"name" validate:"required,max=64"`
	Label string `json:"label" validate:"max=64"`
}

func (h *FormHandler) CreateAssignee(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req assigneeRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	a, err := h.formSvc.CreateAssignee(r.Context(), formID, req.Name, req.Label)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToAssigneeDTO(a))
}

type batchAssigneesRequest struct {
	RawText string `json:"raw_text" validate:"required"`
}

func (h *FormHandler) BatchPasteAssignees(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req batchAssigneesRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	created, skipped, err := h.formSvc.BatchPasteAssignees(r.Context(), formID, req.RawText)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dtos := make([]AssigneeDTO, 0, len(created))
	for _, a := range created {
		dtos = append(dtos, ToAssigneeDTO(a))
	}
	response.WriteJSON(w, http.StatusCreated, map[string]any{"created": dtos, "skipped": skipped})
}

type copyAssigneesRequest struct {
	SourceFormID string `json:"source_form_id" validate:"required,uuid"`
}

func (h *FormHandler) CopyAssignees(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req copyAssigneesRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	srcID, err := uuid.Parse(req.SourceFormID)
	if err != nil {
		response.RespondError(w, r, shared.BadRequest("无效的来源表单 ID"))
		return
	}
	created, skipped, err := h.formSvc.CopyAssigneesFromForm(r.Context(), formID, srcID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dtos := make([]AssigneeDTO, 0, len(created))
	for _, a := range created {
		dtos = append(dtos, ToAssigneeDTO(a))
	}
	response.WriteJSON(w, http.StatusCreated, map[string]any{"created": dtos, "skipped": skipped})
}

func (h *FormHandler) UpdateAssignee(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	assigneeID, err := parseUUIDParam(r, "assigneeId", "责任人 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req assigneeRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	a, err := h.formSvc.UpdateAssignee(r.Context(), formID, assigneeID, req.Name, req.Label)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToAssigneeDTO(a))
}

func (h *FormHandler) DeleteAssignee(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	assigneeID, err := parseUUIDParam(r, "assigneeId", "责任人 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	force := r.URL.Query().Get("force") == "true"
	if err := h.formSvc.DeleteAssignee(r.Context(), formID, assigneeID, force); err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *FormHandler) GetProgress(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	overview, err := h.formSvc.GetProgressOverview(r.Context(), formID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]AssigneeProgressDTO, 0, len(overview.Assignees))
	for _, ap := range overview.Assignees {
		items = append(items, ToAssigneeProgressDTO(ap))
	}
	activity := make([]ActivityEventDTO, 0, len(overview.RecentActivity))
	for _, ev := range overview.RecentActivity {
		activity = append(activity, ToActivityEventDTO(ev))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{
		"overall":                  ToProgressDTO(overview.Overall),
		"assignees":                items,
		"unassigned_count":         overview.UnassignedCount,
		"submitted_assignee_count": overview.SubmittedAssigneeCount,
		"today_submitted_count":    overview.TodaySubmittedCount,
		"recent_activity":          activity,
	})
}

func (h *FormHandler) GetFormDailyProgress(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	report, err := h.formSvc.GetDailyProgress(
		r.Context(),
		[]uuid.UUID{formID},
		r.URL.Query().Get("from"),
		r.URL.Query().Get("to"),
	)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToDailyProgressReportDTO(report))
}

func (h *FormHandler) GetGlobalDailyProgress(w http.ResponseWriter, r *http.Request) {
	formIDs, err := parseUUIDListQuery(r.URL.Query().Get("form_ids"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	if actor != nil && actor.Role != admin.RoleSuperAdmin {
		allowed, err := h.formSvc.ListAccessibleFormIDs(r.Context(), actor)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		if len(allowed) == 0 {
			// 无授权工作时传入一个不存在的占位 ID 返回空报表
			formIDs = []uuid.UUID{uuid.Nil}
		} else if len(formIDs) == 0 {
			formIDs = allowed
		} else {
			allowedSet := make(map[uuid.UUID]struct{}, len(allowed))
			for _, id := range allowed {
				allowedSet[id] = struct{}{}
			}
			filtered := make([]uuid.UUID, 0, len(formIDs))
			for _, id := range formIDs {
				if _, ok := allowedSet[id]; ok {
					filtered = append(filtered, id)
				}
			}
			if len(filtered) == 0 {
				filtered = []uuid.UUID{uuid.Nil}
			}
			formIDs = filtered
		}
	}
	report, err := h.formSvc.GetDailyProgress(
		r.Context(),
		formIDs,
		r.URL.Query().Get("from"),
		r.URL.Query().Get("to"),
	)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToDailyProgressReportDTO(report))
}

func parseUUIDListQuery(raw string) ([]uuid.UUID, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, nil
	}
	parts := strings.Split(trimmed, ",")
	out := make([]uuid.UUID, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		id, err := uuid.Parse(p)
		if err != nil {
			return nil, shared.BadRequest("无效的表单 ID 列表参数")
		}
		out = append(out, id)
	}
	return out, nil
}

// ============================================================
// Issue 管理与退回重改
// ============================================================

func (h *FormHandler) ListIssues(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var assigneeID *uuid.UUID
	unassignedOnly := false
	if raw := r.URL.Query().Get("assignee_id"); raw != "" {
		if raw == "unassigned" {
			unassignedOnly = true
		} else {
			id, err := uuid.Parse(raw)
			if err != nil {
				response.RespondError(w, r, shared.BadRequest("无效的责任人筛选 ID"))
				return
			}
			assigneeID = &id
		}
	}
	statusParam := form.IssueStatus(r.URL.Query().Get("status"))
	if statusParam != "" && !form.ValidIssueStatus(statusParam) {
		response.RespondError(w, r, shared.Validation("无效的问题状态筛选"))
		return
	}
	issues, err := h.formSvc.ListIssues(r.Context(), formID, form.IssueListFilter{
		AssigneeID:     assigneeID,
		UnassignedOnly: unassignedOnly,
		Status:         statusParam,
		Query:          r.URL.Query().Get("q"),
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	prefix := adminMediaPrefix(formID)
	items := make([]IssueDTO, 0, len(issues))
	for _, iss := range issues {
		items = append(items, ToIssueDTO(iss, prefix))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type createIssueRequest struct {
	AssigneeID       *uuid.UUID  `json:"assignee_id"`
	NewAssigneeName  string      `json:"new_assignee_name" validate:"max=64"`
	NewAssigneeLabel string      `json:"new_assignee_label" validate:"max=64"`
	Title            string      `json:"title" validate:"max=120"`
	Description      string      `json:"description" validate:"max=2000"`
	PhotoIDs         []uuid.UUID `json:"photo_ids" validate:"max=9"`
	StartAt          *time.Time  `json:"start_at"`
	DueAt            *time.Time  `json:"due_at"`
	WarnDaysBefore   *int        `json:"warn_days_before" validate:"omitempty,min=0,max=180"`
	UrgentDaysBefore *int        `json:"urgent_days_before" validate:"omitempty,min=0,max=180"`
}

func (h *FormHandler) CreateIssue(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req createIssueRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	iss, err := h.formSvc.CreateIssue(r.Context(), formID, appform.CreateIssueInput{
		AssigneeID:       req.AssigneeID,
		NewAssigneeName:  req.NewAssigneeName,
		NewAssigneeLabel: req.NewAssigneeLabel,
		Title:            req.Title,
		Description:      req.Description,
		PhotoIDs:         req.PhotoIDs,
		StartAt:          req.StartAt,
		DueAt:            req.DueAt,
		WarnDaysBefore:   req.WarnDaysBefore,
		UrgentDaysBefore: req.UrgentDaysBefore,
		CreatedByRole:    "admin",
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToIssueDTO(iss, adminMediaPrefix(formID)))
}

type batchIssueItemRequest struct {
	Title            string      `json:"title" validate:"max=120"`
	Description      string      `json:"description" validate:"max=2000"`
	PhotoIDs         []uuid.UUID `json:"photo_ids" validate:"max=9"`
	TargetScope      string      `json:"target_scope" validate:"omitempty,oneof=all selected unassigned"`
	AssigneeIDs      []uuid.UUID `json:"assignee_ids"`
	UserIDs          []uuid.UUID `json:"user_ids"`
	StartAt          *time.Time  `json:"start_at"`
	DueAt            *time.Time  `json:"due_at"`
	WarnDaysBefore   *int        `json:"warn_days_before" validate:"omitempty,min=0,max=180"`
	UrgentDaysBefore *int        `json:"urgent_days_before" validate:"omitempty,min=0,max=180"`
}

type createIssuesBatchRequest struct {
	TargetScope      string                  `json:"target_scope" validate:"omitempty,oneof=all selected unassigned per_item"`
	AssigneeIDs      []uuid.UUID             `json:"assignee_ids"`
	UserIDs          []uuid.UUID             `json:"user_ids"`
	NewAssigneeName  string                  `json:"new_assignee_name" validate:"max=64"`
	NewAssigneeLabel string                  `json:"new_assignee_label" validate:"max=64"`
	Issues           []batchIssueItemRequest `json:"issues" validate:"required,min=1,max=200,dive"`
}

func (h *FormHandler) CreateIssuesBatch(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req createIssuesBatchRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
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
	if scope == "per_item" {
		scope = ""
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
		"created_count":    res.CreatedCount,
		"assignee_count":   res.AssigneeCount,
		"unassigned_count": res.UnassignedCount,
		"issue_count":      res.IssueCount,
	})
}

type updateIssueRequest struct {
	AssigneeID        *uuid.UUID  `json:"assignee_id"`
	ClearAssignee     bool        `json:"clear_assignee"`
	Title             *string     `json:"title" validate:"omitempty,max=120"`
	Description       string      `json:"description" validate:"max=2000"`
	PhotoIDs          []uuid.UUID `json:"photo_ids" validate:"max=9"`
	HasScheduleUpdate bool        `json:"has_schedule_update"`
	StartAt           *time.Time  `json:"start_at"`
	DueAt             *time.Time  `json:"due_at"`
	HasAlertUpdate    bool        `json:"has_alert_update"`
	WarnDaysBefore    *int        `json:"warn_days_before" validate:"omitempty,min=0,max=180"`
	UrgentDaysBefore  *int        `json:"urgent_days_before" validate:"omitempty,min=0,max=180"`
}

func (h *FormHandler) UpdateIssue(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "问题 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req updateIssueRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	hasSched := req.HasScheduleUpdate || req.StartAt != nil || req.DueAt != nil
	hasAlert := req.HasAlertUpdate || req.WarnDaysBefore != nil || req.UrgentDaysBefore != nil
	iss, err := h.formSvc.UpdateIssue(r.Context(), formID, issueID, appform.UpdateIssueInput{
		AssigneeID:        req.AssigneeID,
		ClearAssignee:     req.ClearAssignee,
		Title:             req.Title,
		Description:       req.Description,
		PhotoIDs:          req.PhotoIDs,
		HasScheduleUpdate: hasSched,
		StartAt:           req.StartAt,
		DueAt:             req.DueAt,
		HasAlertUpdate:    hasAlert,
		WarnDaysBefore:    req.WarnDaysBefore,
		UrgentDaysBefore:  req.UrgentDaysBefore,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(iss, adminMediaPrefix(formID)))
}

func (h *FormHandler) DeleteIssue(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "问题 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.formSvc.DeleteIssue(r.Context(), formID, issueID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type rejectIssueRequest struct {
	Reason string `json:"reason" validate:"max=500"`
}

func (h *FormHandler) RejectIssue(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "问题 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req rejectIssueRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	iss, err := h.formSvc.RejectIssue(r.Context(), formID, issueID, req.Reason)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(iss, adminMediaPrefix(formID)))
}

// ConfirmReview 确认当前这次整改提交（POST），DELETE 撤销确认。
func (h *FormHandler) ConfirmReview(w http.ResponseWriter, r *http.Request) {
	h.setReviewed(w, r, true)
}

func (h *FormHandler) UndoReview(w http.ResponseWriter, r *http.Request) {
	h.setReviewed(w, r, false)
}

func (h *FormHandler) setReviewed(w http.ResponseWriter, r *http.Request, confirm bool) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "问题 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var iss *form.Issue
	if confirm {
		iss, err = h.formSvc.ConfirmReview(r.Context(), formID, issueID)
	} else {
		iss, err = h.formSvc.UndoReview(r.Context(), formID, issueID)
	}
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(iss, adminMediaPrefix(formID)))
}

// setIssueDueRequest 单独设置整改期限；due_at 为 null 表示恢复按表单期限天数计算。
type setIssueDueRequest struct {
	DueAt *time.Time `json:"due_at"`
}

// SetIssueDue 单独设置某个问题的整改期限（延期）。
func (h *FormHandler) SetIssueDue(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "问题 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req setIssueDueRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	iss, err := h.formSvc.SetIssueDueAt(r.Context(), formID, issueID, req.DueAt)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(iss, adminMediaPrefix(formID)))
}

// ListReviewQueue 跨表单待复核队列；按当前管理员管理范围过滤，每项的图片地址按所属表单生成。
func (h *FormHandler) ListReviewQueue(w http.ResponseWriter, r *http.Request) {
	actor := middleware.CurrentAdmin(r.Context())
	issues, err := h.formSvc.ListReviewQueueScoped(r.Context(), actor)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]IssueDTO, 0, len(issues))
	for _, iss := range issues {
		items = append(items, ToIssueDTO(iss, adminMediaPrefix(iss.FormID)))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

// ============================================================
// 管理员图片上传与受控读取
// ============================================================

func (h *FormHandler) UploadMedia(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if _, _, err := h.formSvc.GetForm(r.Context(), formID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	mf, err := handleMultipartUpload(r, h.mediaSvc, formID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToMediaDTO(mf, adminMediaPrefix(formID)))
}

func (h *FormHandler) ServeMedia(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	mediaID, err := parseUUIDParam(r, "mediaId", "图片 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	serveFormMedia(w, r, h.mediaSvc, formID, mediaID)
}

func parseUUIDParam(r *http.Request, param, label string) (uuid.UUID, error) {
	id, err := uuid.Parse(chi.URLParam(r, param))
	if err != nil {
		return uuid.Nil, shared.BadRequest("无效的" + label)
	}
	return id, nil
}

func handleMultipartUpload(r *http.Request, mediaSvc *appmedia.Service, formID uuid.UUID) (*media.MediaFile, error) {
	if err := r.ParseMultipartForm(24 << 20); err != nil {
		return nil, shared.BadRequest("解析上传表单失败")
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		return nil, shared.Validation("请选择要上传的图片文件")
	}
	defer func() { _ = file.Close() }()
	return mediaSvc.UploadImage(r.Context(), formID, header.Filename, file)
}

func serveFormMedia(w http.ResponseWriter, r *http.Request, mediaSvc *appmedia.Service, formID, mediaID uuid.UUID) {
	thumb := r.URL.Query().Get("variant") == "thumb"
	mf, rc, err := mediaSvc.OpenForForm(r.Context(), formID, mediaID, thumb)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	defer func() { _ = rc.Close() }()

	variant := "full"
	if thumb {
		variant = "thumb"
	}
	etag := fmt.Sprintf(`"%s-%s"`, mf.ID.String(), variant)

	if mf.MimeType != "" {
		w.Header().Set("Content-Type", mf.MimeType)
	}
	// 每次上传都会生成新的不可变 mediaID，允许浏览器强缓存并通过 ETag 协商 304。
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	w.Header().Set("ETag", etag)

	if rs, ok := rc.(io.ReadSeeker); ok {
		http.ServeContent(w, r, mf.OriginalFilename, mf.CreatedAt, rs)
		return
	}

	// 兼容未实现 io.ReadSeeker 的流式存储适配器
	if !mf.CreatedAt.IsZero() {
		w.Header().Set("Last-Modified", mf.CreatedAt.UTC().Format(http.TimeFormat))
	}
	if matchETagHeader(r.Header.Get("If-None-Match"), etag) {
		w.Header().Del("Content-Type")
		w.WriteHeader(http.StatusNotModified)
		return
	}
	if !thumb && mf.SizeBytes > 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(mf.SizeBytes, 10))
	}
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, rc)
}

func matchETagHeader(header, target string) bool {
	if header == "" {
		return false
	}
	for _, part := range strings.Split(header, ",") {
		cand := strings.TrimSpace(part)
		if cand == "*" || cand == target || strings.TrimPrefix(cand, "W/") == target {
			return true
		}
	}
	return false
}

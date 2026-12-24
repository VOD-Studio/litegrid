package handler

import (
	"fmt"
	"net/http"
	"time"

	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"

	appform "litegrid-api/internal/application/form"
	appmedia "litegrid-api/internal/application/media"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/interfaces/http/response"
	"litegrid-api/internal/middleware"
)

// MemberHandler 处理统一账号登录后的普通用户个人工作台 HTTP 请求（/api/v1/me/*）。
type MemberHandler struct {
	formSvc  *appform.Service
	mediaSvc *appmedia.Service
	validate *validator.Validate
}

func NewMemberHandler(formSvc *appform.Service, mediaSvc *appmedia.Service) *MemberHandler {
	return &MemberHandler{
		formSvc:  formSvc,
		mediaSvc: mediaSvc,
		validate: validator.New(),
	}
}

func memberMediaPrefix(formID uuid.UUID) string {
	return fmt.Sprintf("/api/v1/me/projects/%s/media", formID.String())
}

func (h *MemberHandler) ListMyProjects(w http.ResponseWriter, r *http.Request) {
	user := middleware.CurrentAdmin(r.Context())
	list, err := h.formSvc.ListMemberProjects(r.Context(), user.ID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]FormSummaryDTO, 0, len(list))
	for _, s := range list {
		items = append(items, ToFormSummaryDTO(s))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *MemberHandler) ListMyTasks(w http.ResponseWriter, r *http.Request) {
	user := middleware.CurrentAdmin(r.Context())
	var formID *uuid.UUID
	if raw := r.URL.Query().Get("form_id"); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			response.RespondError(w, r, shared.BadRequest("无效的工作 ID"))
			return
		}
		formID = &id
	}
	tasks, err := h.formSvc.ListMemberTasks(r.Context(), user.ID, formID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]IssueDTO, 0, len(tasks))
	for _, iss := range tasks {
		items = append(items, ToIssueDTO(iss, memberMediaPrefix(iss.FormID)))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type memberTaskItemRequest struct {
	Title       string      `json:"title" validate:"required,max=120"`
	Description string      `json:"description" validate:"max=2000"`
	PhotoIDs    []uuid.UUID `json:"photo_ids" validate:"max=9"`
	StartAt     *time.Time  `json:"start_at"`
	DueAt       *time.Time  `json:"due_at"`
}

type memberCreateTasksBatchRequest struct {
	Tasks []memberTaskItemRequest `json:"tasks" validate:"required,min=1,max=50,dive"`
}

// GetMyWorkspace 返回登录普通用户一体化看板数据：默认任务空间 ID、个人全部任务与个人全部整改表单。
func (h *MemberHandler) GetMyWorkspace(w http.ResponseWriter, r *http.Request) {
	user := middleware.CurrentAdmin(r.Context())
	tasks, err := h.formSvc.ListMemberTasks(r.Context(), user.ID, nil)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	rectList, err := h.formSvc.ListAllMemberRectifications(r.Context(), user.ID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var defaultFormID uuid.UUID
	for _, t := range tasks {
		if t.FormID != uuid.Nil {
			defaultFormID = t.FormID
			break
		}
	}
	if defaultFormID == uuid.Nil {
		if container, cErr := h.formSvc.EnsureDefaultTaskContainer(r.Context(), user.ID, nil); cErr == nil && container != nil {
			defaultFormID = container.ID
		}
	}
	taskDTOs := make([]IssueDTO, 0, len(tasks))
	for _, iss := range tasks {
		taskDTOs = append(taskDTOs, ToIssueDTO(iss, memberMediaPrefix(iss.FormID)))
	}
	rectDTOs := make([]MemberRectificationFormDTO, 0, len(rectList))
	for _, entry := range rectList {
		prefix := memberRectMediaPrefix(entry.Form.ID)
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
	response.WriteJSON(w, http.StatusOK, map[string]any{
		"default_form_id": defaultFormID,
		"tasks":           taskDTOs,
		"rectifications":  rectDTOs,
	})
}

// CreateMyTasksDirect 普通用户零前置条件直接给自己批量创建任务（无需指定 formId）。
func (h *MemberHandler) CreateMyTasksDirect(w http.ResponseWriter, r *http.Request) {
	var req memberCreateTasksBatchRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	user := middleware.CurrentAdmin(r.Context())
	items := make([]appform.BatchIssueItemInput, 0, len(req.Tasks))
	for _, t := range req.Tasks {
		items = append(items, appform.BatchIssueItemInput{
			Title:       t.Title,
			Description: t.Description,
			PhotoIDs:    t.PhotoIDs,
			StartAt:     t.StartAt,
			DueAt:       t.DueAt,
		})
	}
	res, formID, err := h.formSvc.CreateMemberSelfTasksDirect(r.Context(), user, items)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, map[string]any{
		"created_count": res.CreatedCount,
		"form_id":       formID,
	})
}

func (h *MemberHandler) CreateMyTasksBatch(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req memberCreateTasksBatchRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	user := middleware.CurrentAdmin(r.Context())
	items := make([]appform.BatchIssueItemInput, 0, len(req.Tasks))
	for _, t := range req.Tasks {
		items = append(items, appform.BatchIssueItemInput{
			Title:       t.Title,
			Description: t.Description,
			PhotoIDs:    t.PhotoIDs,
			StartAt:     t.StartAt,
			DueAt:       t.DueAt,
		})
	}
	res, err := h.formSvc.CreateMemberTasksBatch(r.Context(), user, formID, items)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, map[string]any{"created_count": res.CreatedCount})
}

func (h *MemberHandler) UpdateMySelfTask(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "任务 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req memberTaskItemRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	user := middleware.CurrentAdmin(r.Context())
	title := req.Title
	updated, err := h.formSvc.UpdateMemberSelfTask(r.Context(), user, formID, issueID, appform.UpdateIssueInput{
		Title:             &title,
		Description:       req.Description,
		PhotoIDs:          req.PhotoIDs,
		HasScheduleUpdate: true,
		StartAt:           req.StartAt,
		DueAt:             req.DueAt,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(updated, memberMediaPrefix(formID)))
}

func (h *MemberHandler) DeleteMySelfTask(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "任务 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	user := middleware.CurrentAdmin(r.Context())
	if err := h.formSvc.DeleteMemberSelfTask(r.Context(), user, formID, issueID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type submitTaskProgressRequest struct {
	ProgressPct int         `json:"progress_pct" validate:"min=0,max=100"`
	Note        string      `json:"note" validate:"max=2000"`
	PhotoIDs    []uuid.UUID `json:"photo_ids" validate:"max=9"`
}

func (h *MemberHandler) SubmitTaskProgress(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "任务 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req submitTaskProgressRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	user := middleware.CurrentAdmin(r.Context())
	iss, err := h.formSvc.SubmitMemberTaskProgress(r.Context(), user, formID, issueID, req.ProgressPct, req.Note, req.PhotoIDs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(iss, memberMediaPrefix(formID)))
}

func (h *MemberHandler) ListTaskProgressLogs(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "任务 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	logs, err := h.formSvc.ListTaskProgressLogs(r.Context(), formID, issueID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	prefix := memberMediaPrefix(formID)
	items := make([]TaskProgressLogDTO, 0, len(logs))
	for _, l := range logs {
		items = append(items, ToTaskProgressLogDTO(l, prefix))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *MemberHandler) UploadMedia(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	mf, err := handleMultipartUpload(r, h.mediaSvc, formID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToMediaDTO(mf, memberMediaPrefix(formID)))
}

func (h *MemberHandler) ServeMedia(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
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

func memberRectMediaPrefix(rectFormID uuid.UUID) string {
	return fmt.Sprintf("/api/v1/me/rectifications/%s/media", rectFormID.String())
}

// MemberRectificationFormDTO 登录用户在某工作下需处理的整改表单及个人问题项。
type MemberRectificationFormDTO struct {
	Form     FormDTO      `json:"form"`
	Assignee *AssigneeDTO `json:"assignee"`
	Issues   []IssueDTO   `json:"issues"`
}

func (h *MemberHandler) ListMyProjectRectifications(w http.ResponseWriter, r *http.Request) {
	projectID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	user := middleware.CurrentAdmin(r.Context())
	list, err := h.formSvc.ListMemberProjectRectifications(r.Context(), user.ID, projectID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]MemberRectificationFormDTO, 0, len(list))
	for _, entry := range list {
		prefix := memberRectMediaPrefix(entry.Form.ID)
		issues := make([]IssueDTO, 0, len(entry.Issues))
		for _, iss := range entry.Issues {
			issues = append(issues, ToIssueDTO(iss, prefix))
		}
		var aDTO *AssigneeDTO
		if entry.Assignee != nil {
			v := ToAssigneeDTO(entry.Assignee)
			aDTO = &v
		}
		items = append(items, MemberRectificationFormDTO{
			Form:     ToFormDTO(entry.Form),
			Assignee: aDTO,
			Issues:   issues,
		})
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type submitMemberRectificationRequest struct {
	Status   string      `json:"status" validate:"omitempty,oneof=partial rectified"`
	Note     string      `json:"note" validate:"max=2000"`
	PhotoIDs []uuid.UUID `json:"photo_ids" validate:"max=9"`
}

func (h *MemberHandler) SubmitMyRectification(w http.ResponseWriter, r *http.Request) {
	rectFormID, err := parseUUIDParam(r, "rectFormId", "整改表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "问题 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req submitMemberRectificationRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	user := middleware.CurrentAdmin(r.Context())
	iss, err := h.formSvc.SubmitMemberRectification(
		r.Context(),
		user,
		rectFormID,
		issueID,
		form.IssueStatus(req.Status),
		req.Note,
		req.PhotoIDs,
	)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(iss, memberRectMediaPrefix(rectFormID)))
}

func (h *MemberHandler) UploadRectificationMedia(w http.ResponseWriter, r *http.Request) {
	rectFormID, err := parseUUIDParam(r, "rectFormId", "整改表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	mf, err := handleMultipartUpload(r, h.mediaSvc, rectFormID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToMediaDTO(mf, memberRectMediaPrefix(rectFormID)))
}

func (h *MemberHandler) ServeRectificationMedia(w http.ResponseWriter, r *http.Request) {
	rectFormID, err := parseUUIDParam(r, "rectFormId", "整改表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	mediaID, err := parseUUIDParam(r, "mediaId", "图片 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	serveFormMedia(w, r, h.mediaSvc, rectFormID, mediaID)
}

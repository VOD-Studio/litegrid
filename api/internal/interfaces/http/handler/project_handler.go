package handler

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"

	appauth "litegrid-api/internal/application/auth"
	appform "litegrid-api/internal/application/form"
	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/interfaces/http/response"
	"litegrid-api/internal/middleware"
)

// ListProjectRiskOverview 返回当前管理员管理范围内开放工作的超期/预警与已驳回任务列表。
func (h *FormHandler) ListProjectRiskOverview(w http.ResponseWriter, r *http.Request) {
	actor := middleware.CurrentAdmin(r.Context())
	issues, err := h.formSvc.ListProjectRiskIssuesScoped(r.Context(), actor)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	userIDByName := make(map[string]uuid.UUID)
	if h.authSvc != nil {
		if members, mErr := h.authSvc.ListMembersForActor(r.Context(), actor); mErr == nil {
			for _, m := range members {
				key := strings.TrimSpace(m.DisplayName)
				if key != "" {
					if _, exists := userIDByName[key]; !exists {
						userIDByName[key] = m.ID
					}
				}
			}
		}
	}
	items := make([]IssueDTO, 0, len(issues))
	for _, iss := range issues {
		dto := ToIssueDTO(iss, adminMediaPrefix(iss.FormID))
		if dto.AssigneeUserID == nil && strings.TrimSpace(iss.AssigneeName) != "" {
			if uid, ok := userIDByName[strings.TrimSpace(iss.AssigneeName)]; ok {
				uidCopy := uid
				dto.AssigneeUserID = &uidCopy
			}
		}
		items = append(items, dto)
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type batchScheduleRequest struct {
	IssueIDs []uuid.UUID `json:"issue_ids" validate:"required,min=1,max=200"`
	StartAt  *time.Time  `json:"start_at"`
	DueAt    *time.Time  `json:"due_at"`
}

// BatchUpdateSchedule 管理员批量设置多条任务的计划起止时间。
func (h *FormHandler) BatchUpdateSchedule(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req batchScheduleRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	updated, err := h.formSvc.BatchUpdateSchedule(r.Context(), formID, req.IssueIDs, req.StartAt, req.DueAt)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"updated_count": updated})
}

type batchDeleteIssuesRequest struct {
	IssueIDs []uuid.UUID `json:"issue_ids" validate:"required,min=1,max=200"`
}

// BatchDeleteIssues 管理员批量删除多条任务。
func (h *FormHandler) BatchDeleteIssues(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req batchDeleteIssuesRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	deleted, err := h.formSvc.DeleteIssuesBatch(r.Context(), formID, req.IssueIDs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"deleted_count": deleted})
}

// ListTaskProgressLogs 查看任务的历史进度填报时间线。
func (h *FormHandler) ListTaskProgressLogs(w http.ResponseWriter, r *http.Request) {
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
	prefix := adminMediaPrefix(formID)
	items := make([]TaskProgressLogDTO, 0, len(logs))
	for _, l := range logs {
		items = append(items, ToTaskProgressLogDTO(l, prefix))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type rejectTaskRequest struct {
	Reason      string `json:"reason" validate:"max=500"`
	RollbackPct *int   `json:"rollback_pct" validate:"omitempty,min=0,max=100"`
}

// RejectTaskProgress 管理员驳回工作任务进度（支持可选回退进度百分比）。
func (h *FormHandler) RejectTaskProgress(w http.ResponseWriter, r *http.Request) {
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
	var req rejectTaskRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	iss, err := h.formSvc.RejectTaskProgress(r.Context(), formID, issueID, req.Reason, req.RollbackPct)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(iss, adminMediaPrefix(formID)))
}

// DownloadTasksTemplateXLSX 下载批量导入任务标准 Excel 模板。
func (h *FormHandler) DownloadTasksTemplateXLSX(w http.ResponseWriter, r *http.Request) {
	data, err := appform.BuildTasksTemplateXLSX()
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", `attachment; filename="litegrid-tasks-template.xlsx"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

// DownloadMembersTemplateXLSX 下载批量导入成员/用户标准 Excel 模板。
func (h *FormHandler) DownloadMembersTemplateXLSX(w http.ResponseWriter, r *http.Request) {
	data, err := appform.BuildMembersTemplateXLSX()
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", `attachment; filename="litegrid-members-template.xlsx"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

// ImportTasksXLSX 上传标准 .xlsx 文件批量导入工作任务。
func (h *FormHandler) ImportTasksXLSX(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := r.ParseMultipartForm(10 << 20); err != nil {
		response.RespondError(w, r, shared.BadRequest("请上传不超过 10MB 的 Excel 文件"))
		return
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		response.RespondError(w, r, shared.BadRequest("缺少上传文件字段 file"))
		return
	}
	defer func() { _ = file.Close() }()

	rows, err := appform.ParseTasksFromXLSX(file)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	res, err := h.formSvc.ImportParsedTasks(r.Context(), formID, rows)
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

// ImportMembersXLSX 上传标准 .xlsx 文件批量导入工作成员。
func (h *FormHandler) ImportMembersXLSX(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := r.ParseMultipartForm(10 << 20); err != nil {
		response.RespondError(w, r, shared.BadRequest("请上传不超过 10MB 的 Excel 文件"))
		return
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		response.RespondError(w, r, shared.BadRequest("缺少上传文件字段 file"))
		return
	}
	defer func() { _ = file.Close() }()

	assignees, _, err := appform.ParseMembersFromXLSX(file)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	lines := make([]string, 0, len(assignees))
	for _, a := range assignees {
		if a.Label != "" {
			lines = append(lines, fmt.Sprintf("%s\t%s", a.Name, a.Label))
		} else {
			lines = append(lines, a.Name)
		}
	}
	created, skipped, err := h.formSvc.BatchPasteAssignees(r.Context(), formID, strings.Join(lines, "\n"))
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

type duplicateProjectRequest struct {
	Title          string     `json:"title" validate:"max=120"`
	CopyAssignees  *bool      `json:"copy_assignees"`
	CopyIssues     *bool      `json:"copy_issues"`
	ShiftStartDate *time.Time `json:"shift_start_date"`
}

// DuplicateProject 复制工作模板并按新的起始日期自动顺延任务排期、清零进度。
func (h *FormHandler) DuplicateProject(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req duplicateProjectRequest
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
	copyIssues := true
	if req.CopyIssues != nil {
		copyIssues = *req.CopyIssues
	}
	actor := middleware.CurrentAdmin(r.Context())
	duplicated, err := h.formSvc.DuplicateProject(r.Context(), formID, appform.DuplicateProjectInput{
		Title:          req.Title,
		CopyAssignees:  copyAssignees,
		CopyIssues:     copyIssues,
		ShiftStartDate: req.ShiftStartDate,
		CreatedBy:      actor.ID,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToFormDTO(duplicated))
}

type batchReassignRequest struct {
	IssueIDs   []uuid.UUID `json:"issue_ids" validate:"required,min=1,max=200"`
	AssigneeID *uuid.UUID  `json:"assignee_id"`
}

// BatchReassignIssues 管理员单个或批量转派任务，自动写入转派历史审计记录。
func (h *FormHandler) BatchReassignIssues(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req batchReassignRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	updated, err := h.formSvc.BatchReassignIssues(r.Context(), actor, formID, req.IssueIDs, req.AssigneeID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"updated_count": updated})
}

// SubmitAdminTaskProgress 管理员直接或代为填报任务进度百分比、说明与现场照片。
func (h *FormHandler) SubmitAdminTaskProgress(w http.ResponseWriter, r *http.Request) {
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
	actor := middleware.CurrentAdmin(r.Context())
	iss, err := h.formSvc.SubmitAdminTaskProgress(r.Context(), actor, formID, issueID, req.ProgressPct, req.Note, req.PhotoIDs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(iss, adminMediaPrefix(formID)))
}

// SyncProjectMembers 将整改表单所属工作的最新成员名单同步到该整改表单。
func (h *FormHandler) SyncProjectMembers(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	created, skipped, err := h.formSvc.SyncProjectMembersToForm(r.Context(), formID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dtos := make([]AssigneeDTO, 0, len(created))
	for _, a := range created {
		dtos = append(dtos, ToAssigneeDTO(a))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"created": dtos, "skipped": skipped})
}

type addUsersToProjectRequest struct {
	UserIDs []uuid.UUID `json:"user_ids" validate:"required,min=1,max=200"`
}

// AddProjectMembersFromUsers 从系统普通用户库批量拉入工作成员。
func (h *FormHandler) AddProjectMembersFromUsers(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req addUsersToProjectRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	created, skipped, err := h.formSvc.AddUsersToProject(r.Context(), formID, req.UserIDs)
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

// SetUserProjects 在当前管理员管理范围内更新某普通用户参与的工作列表。
func (h *FormHandler) SetUserProjects(w http.ResponseWriter, r *http.Request) {
	userID, err := parseUUIDParam(r, "id", "用户 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req setProjectsRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	if err := h.formSvc.SetUserProjects(r.Context(), actor, userID, req.ProjectIDs); err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type quickAddProjectUserRequest struct {
	DisplayName string `json:"display_name" validate:"required,min=1,max=64"`
	Phone       string `json:"phone" validate:"max=32"`
	Department  string `json:"department" validate:"max=64"`
	Password    string `json:"password" validate:"omitempty,min=6,max=128"`
}

// QuickAddProjectUser 管理员在指派任务时一步新增（或复用）普通用户并直接加入当前工作成员列表。
func (h *FormHandler) QuickAddProjectUser(w http.ResponseWriter, r *http.Request) {
	if h.authSvc == nil {
		response.RespondError(w, r, shared.Internal("用户服务未初始化", nil))
		return
	}
	formID, err := parseUUIDParam(r, "formId", "工作 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req quickAddProjectUserRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	var createdBy *uuid.UUID
	if actor != nil {
		id := actor.ID
		createdBy = &id
	}
	u, reused, err := h.authSvc.QuickCreateOrReuseMember(r.Context(), appauth.CreateAdminInput{
		DisplayName: req.DisplayName,
		Phone:       req.Phone,
		Department:  req.Department,
		Password:    req.Password,
		Role:        admin.RoleMember,
		CreatedBy:   createdBy,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.authSvc.AddAdminManagedMember(r.Context(), actor, u.ID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	assignee, err := h.formSvc.EnsureProjectMemberForUser(r.Context(), formID, u)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, map[string]any{
		"assignee": ToAssigneeDTO(assignee),
		"user":     ToAdminDTO(u),
		"reused":   reused,
	})
}

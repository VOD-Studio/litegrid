package handler

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	apppub "litegrid-api/internal/application/publicform"
	"litegrid-api/internal/interfaces/http/response"
)

type joinProjectRequest struct {
	Name     string `json:"name" validate:"required,max=64"`
	Label    string `json:"label" validate:"max=64"`
	Phone    string `json:"phone" validate:"max=32"`
	Password string `json:"password" validate:"omitempty,min=6,max=128"`
	PinCode  string `json:"pin_code" validate:"max=16"`
}

// JoinProject 普通用户通过管理员分享链接/二维码新建账户并自动加入当前管理员用户列表。
func (h *PublicHandler) JoinProject(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	var req joinProjectRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	a, err := h.pubSvc.JoinProject(r.Context(), token, readScopeCookie(r, token), apppub.JoinProjectInput{
		Name:     req.Name,
		Label:    req.Label,
		Phone:    req.Phone,
		Password: req.Password,
		PinCode:  req.PinCode,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToAssigneeDTO(a))
}

type verifyPinRequest struct {
	Pin string `json:"pin" validate:"required,max=16"`
}

// VerifyMemberPin 校验成员防误点个人 PIN 或手机号尾号。
func (h *PublicHandler) VerifyMemberPin(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	assigneeID, err := parseUUIDParam(r, "assigneeId", "成员 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req verifyPinRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.pubSvc.VerifyMemberPin(r.Context(), token, readScopeCookie(r, token), assigneeID, req.Pin); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, map[string]bool{"verified": true})
}

// CreateAssigneeTasksBatch 普通用户通过分享链接一次性给自己添加多条任务。
func (h *PublicHandler) CreateAssigneeTasksBatch(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	assigneeID, err := parseUUIDParam(r, "assigneeId", "成员 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req memberCreateTasksBatchRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]apppub.PublicSelfTaskItem, 0, len(req.Tasks))
	for _, t := range req.Tasks {
		items = append(items, apppub.PublicSelfTaskItem{
			Title:       t.Title,
			Description: t.Description,
			PhotoIDs:    t.PhotoIDs,
			StartAt:     t.StartAt,
			DueAt:       t.DueAt,
		})
	}
	created, err := h.pubSvc.CreateAssigneeTasksBatch(r.Context(), token, readScopeCookie(r, token), assigneeID, items)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	prefix := publicMediaPrefix(token)
	dtos := make([]IssueDTO, 0, len(created))
	for _, iss := range created {
		dtos = append(dtos, ToIssueDTO(iss, prefix))
	}
	response.WriteJSON(w, http.StatusCreated, map[string]any{"items": dtos})
}

// UpdateAssigneeSelfTask 普通用户编辑本人自建任务（管理员指派任务禁止修改）。
func (h *PublicHandler) UpdateAssigneeSelfTask(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	assigneeID, err := parseUUIDParam(r, "assigneeId", "成员 ID")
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
	updated, err := h.pubSvc.UpdateAssigneeSelfTask(r.Context(), token, readScopeCookie(r, token), assigneeID, issueID, apppub.PublicSelfTaskItem{
		Title:       req.Title,
		Description: req.Description,
		PhotoIDs:    req.PhotoIDs,
		StartAt:     req.StartAt,
		DueAt:       req.DueAt,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(updated, publicMediaPrefix(token)))
}

// DeleteAssigneeSelfTask 普通用户删除本人自建任务。
func (h *PublicHandler) DeleteAssigneeSelfTask(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	assigneeID, err := parseUUIDParam(r, "assigneeId", "成员 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	issueID, err := parseUUIDParam(r, "issueId", "任务 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.pubSvc.DeleteAssigneeSelfTask(r.Context(), token, readScopeCookie(r, token), assigneeID, issueID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// SubmitTaskProgress 普通用户免登录填报任务进度百分比（0-100）、说明与多张现场照片。
func (h *PublicHandler) SubmitTaskProgress(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	assigneeID, err := parseUUIDParam(r, "assigneeId", "成员 ID")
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
	updated, err := h.pubSvc.SubmitTaskProgress(r.Context(), token, readScopeCookie(r, token), assigneeID, issueID, req.ProgressPct, req.Note, req.PhotoIDs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(updated, publicMediaPrefix(token)))
}

// ListTaskProgressLogs 查看任务的进度填报时间线。
func (h *PublicHandler) ListTaskProgressLogs(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	issueID, err := parseUUIDParam(r, "issueId", "任务 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	logs, err := h.pubSvc.ListTaskProgressLogs(r.Context(), token, readScopeCookie(r, token), issueID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	prefix := publicMediaPrefix(token)
	items := make([]TaskProgressLogDTO, 0, len(logs))
	for _, l := range logs {
		items = append(items, ToTaskProgressLogDTO(l, prefix))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

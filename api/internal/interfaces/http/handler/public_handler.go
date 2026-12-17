package handler

import (
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"

	appmedia "litegrid-api/internal/application/media"
	apppub "litegrid-api/internal/application/publicform"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/interfaces/http/response"
)

// PublicHandler 处理免登录分享链接（Share Link）的公开访问、口令解锁、新增/认领问题与整改提交。
type PublicHandler struct {
	pubSvc       *apppub.Service
	mediaSvc     *appmedia.Service
	validate     *validator.Validate
	cookieSecure bool
}

func NewPublicHandler(pubSvc *apppub.Service, mediaSvc *appmedia.Service, cookieSecure bool) *PublicHandler {
	return &PublicHandler{
		pubSvc:       pubSvc,
		mediaSvc:     mediaSvc,
		validate:     validator.New(),
		cookieSecure: cookieSecure,
	}
}

func publicScopeCookieName(shareToken string) string {
	if len(shareToken) > 16 {
		shareToken = shareToken[:16]
	}
	return "litegrid_form_" + shareToken
}

func readScopeCookie(r *http.Request, shareToken string) string {
	c, err := r.Cookie(publicScopeCookieName(shareToken))
	if err != nil {
		return ""
	}
	return c.Value
}

func publicMediaPrefix(shareToken string) string {
	return fmt.Sprintf("/api/v1/public/forms/%s/media", shareToken)
}

type publicFormMetaDTO struct {
	ID                       uuid.UUID    `json:"id"`
	Kind                     string       `json:"kind"`
	CollectionMode           string       `json:"collection_mode"`
	Title                    string       `json:"title"`
	Description              string       `json:"description"`
	Status                   string       `json:"status"`
	RequireRectificationNote bool         `json:"require_rectification_note"`
	MaxItemsPerAssignee      int          `json:"max_items_per_assignee"`
	MaxPhotosPerField        int          `json:"max_photos_per_field"`
	StartDate                *time.Time   `json:"start_date"`
	EndDate                  *time.Time   `json:"end_date"`
	WarnDaysBefore           int          `json:"warn_days_before"`
	UrgentDaysBefore         int          `json:"urgent_days_before"`
	AllowSelfJoin            bool         `json:"allow_self_join"`
	RequireMemberPin         bool         `json:"require_member_pin"`
	RequiresPasscode         bool         `json:"requires_passcode"`
	Unlocked                 bool         `json:"unlocked"`
	Overall                  *ProgressDTO `json:"overall,omitempty"`
	UnassignedCount          int          `json:"unassigned_count"`
}

func toPublicMetaDTO(m *apppub.PublicFormMeta) publicFormMetaDTO {
	var overall *ProgressDTO
	if m.Overall != nil {
		dto := ToProgressDTO(*m.Overall)
		overall = &dto
	}
	return publicFormMetaDTO{
		ID:                       m.ID,
		Kind:                     string(m.Kind),
		CollectionMode:           string(m.CollectionMode),
		Title:                    m.Title,
		Description:              m.Description,
		Status:                   string(m.Status),
		RequireRectificationNote: m.RequireRectificationNote,
		MaxItemsPerAssignee:      m.MaxItemsPerAssignee,
		MaxPhotosPerField:        m.MaxPhotosPerField,
		StartDate:                m.StartDate,
		EndDate:                  m.EndDate,
		WarnDaysBefore:           m.WarnDaysBefore,
		UrgentDaysBefore:         m.UrgentDaysBefore,
		AllowSelfJoin:            m.AllowSelfJoin,
		RequireMemberPin:         m.RequireMemberPin,
		RequiresPasscode:         m.RequiresPasscode,
		Unlocked:                 m.Unlocked,
		Overall:                  overall,
		UnassignedCount:          m.UnassignedCount,
	}
}

func (h *PublicHandler) GetFormMeta(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	meta, err := h.pubSvc.GetFormMeta(r.Context(), token, readScopeCookie(r, token))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, toPublicMetaDTO(meta))
}

type unlockRequest struct {
	Passcode string `json:"passcode" validate:"required"`
}

func (h *PublicHandler) Unlock(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	var req unlockRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	_, mac, err := h.pubSvc.VerifyPasscode(r.Context(), token, req.Passcode)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if mac != "" {
		http.SetCookie(w, &http.Cookie{
			Name:     publicScopeCookieName(token),
			Value:    mac,
			Path:     "/",
			Expires:  time.Now().UTC().Add(30 * 24 * time.Hour),
			HttpOnly: true,
			SameSite: http.SameSiteLaxMode,
			Secure:   h.cookieSecure,
		})
	}
	meta, err := h.pubSvc.GetFormMeta(r.Context(), token, mac)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, toPublicMetaDTO(meta))
}

func (h *PublicHandler) ListAssignees(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	list, overall, unassignedCnt, err := h.pubSvc.ListAssignees(r.Context(), token, readScopeCookie(r, token))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]AssigneeProgressDTO, 0, len(list))
	for _, ap := range list {
		items = append(items, ToAssigneeProgressDTO(ap))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{
		"items":            items,
		"overall":          ToProgressDTO(overall),
		"unassigned_count": unassignedCnt,
	})
}

func (h *PublicHandler) ListUnassignedIssues(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	issues, err := h.pubSvc.ListUnassignedIssues(r.Context(), token, readScopeCookie(r, token))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	prefix := publicMediaPrefix(token)
	dtos := make([]IssueDTO, 0, len(issues))
	for _, iss := range issues {
		dtos = append(dtos, ToIssueDTO(iss, prefix))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": dtos})
}

func (h *PublicHandler) GetAssigneeIssues(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	assigneeID, err := parseUUIDParam(r, "assigneeId", "责任人 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	a, prog, issues, err := h.pubSvc.GetAssigneeIssues(r.Context(), token, readScopeCookie(r, token), assigneeID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	prefix := publicMediaPrefix(token)
	dtos := make([]IssueDTO, 0, len(issues))
	for _, iss := range issues {
		dtos = append(dtos, ToIssueDTO(iss, prefix))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{
		"assignee": ToAssigneeDTO(a),
		"progress": ToProgressDTO(prog),
		"issues":   dtos,
	})
}

type createPublicIssueRequest struct {
	AssigneeID  *uuid.UUID  `json:"assignee_id"`
	Title       string      `json:"title" validate:"max=120"`
	Description string      `json:"description" validate:"max=2000"`
	PhotoIDs    []uuid.UUID `json:"photo_ids" validate:"max=9"`
}

func (h *PublicHandler) CreatePublicIssue(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	var req createPublicIssueRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	iss, err := h.pubSvc.CreatePublicIssue(r.Context(), token, readScopeCookie(r, token), apppub.CreatePublicIssueInput{
		AssigneeID:  req.AssigneeID,
		Title:       req.Title,
		Description: req.Description,
		PhotoIDs:    req.PhotoIDs,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToIssueDTO(iss, publicMediaPrefix(token)))
}

type claimIssueRequest struct {
	AssigneeID uuid.UUID `json:"assignee_id" validate:"required"`
}

func (h *PublicHandler) ClaimIssue(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	issueID, err := parseUUIDParam(r, "issueId", "问题 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req claimIssueRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	iss, err := h.pubSvc.ClaimIssue(r.Context(), token, readScopeCookie(r, token), issueID, req.AssigneeID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToIssueDTO(iss, publicMediaPrefix(token)))
}

func (h *PublicHandler) UploadMedia(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	f, err := h.pubSvc.AuthorizePublicAccess(r.Context(), token, readScopeCookie(r, token), false)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	mf, err := handleMultipartUpload(r, h.mediaSvc, f.ID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToMediaDTO(mf, publicMediaPrefix(token)))
}

func (h *PublicHandler) ServeMedia(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	f, err := h.pubSvc.AuthorizePublicAccess(r.Context(), token, readScopeCookie(r, token), true)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	mediaID, err := parseUUIDParam(r, "mediaId", "图片 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	serveFormMedia(w, r, h.mediaSvc, f.ID, mediaID)
}

type submitRectificationItem struct {
	IssueID          uuid.UUID   `json:"issue_id" validate:"required"`
	Title            *string     `json:"title" validate:"omitempty,max=120"`
	Description      *string     `json:"description" validate:"omitempty,max=2000"`
	OriginalPhotoIDs []uuid.UUID `json:"original_photo_ids" validate:"omitempty,max=9"`
	Status           string      `json:"status" validate:"omitempty,oneof=partial rectified"`
	Note             string      `json:"note" validate:"max=2000"`
	PhotoIDs         []uuid.UUID `json:"photo_ids" validate:"max=9"`
}

type submitRectificationsRequest struct {
	Items []submitRectificationItem `json:"items" validate:"required,min=1,dive"`
}

func (h *PublicHandler) SubmitRectifications(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	assigneeID, err := parseUUIDParam(r, "assigneeId", "责任人 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req submitRectificationsRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]apppub.SubmitItem, 0, len(req.Items))
	for _, it := range req.Items {
		items = append(items, apppub.SubmitItem{
			IssueID:          it.IssueID,
			Title:            it.Title,
			Description:      it.Description,
			OriginalPhotoIDs: it.OriginalPhotoIDs,
			Status:           form.IssueStatus(it.Status),
			Note:             it.Note,
			PhotoIDs:         it.PhotoIDs,
		})
	}
	updated, err := h.pubSvc.SubmitRectifications(r.Context(), token, readScopeCookie(r, token), assigneeID, items)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	prefix := publicMediaPrefix(token)
	dtos := make([]IssueDTO, 0, len(updated))
	for _, iss := range updated {
		dtos = append(dtos, ToIssueDTO(iss, prefix))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"issues": dtos})
}

type selfReportSubmissionItem struct {
	Title                 string      `json:"title" validate:"max=120"`
	Description           string      `json:"description" validate:"max=2000"`
	OriginalPhotoIDs      []uuid.UUID `json:"original_photo_ids" validate:"required,min=1,max=9"`
	Status                string      `json:"status" validate:"omitempty,oneof=partial rectified"`
	RectificationPhotoIDs []uuid.UUID `json:"rectification_photo_ids" validate:"max=9"`
	Note                  string      `json:"note" validate:"max=2000"`
}

type createSelfReportSubmissionsRequest struct {
	Items []selfReportSubmissionItem `json:"items" validate:"required,min=1,max=20,dive"`
}

func (h *PublicHandler) CreateSelfReportSubmissions(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	assigneeID, err := parseUUIDParam(r, "assigneeId", "责任人 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req createSelfReportSubmissionsRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]apppub.SelfReportItem, 0, len(req.Items))
	for _, it := range req.Items {
		items = append(items, apppub.SelfReportItem{
			Title:                 it.Title,
			Description:           it.Description,
			OriginalPhotoIDs:      it.OriginalPhotoIDs,
			Status:                form.IssueStatus(it.Status),
			RectificationPhotoIDs: it.RectificationPhotoIDs,
			Note:                  it.Note,
		})
	}
	created, err := h.pubSvc.CreateSelfReportSubmissions(r.Context(), token, readScopeCookie(r, token), assigneeID, items)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	prefix := publicMediaPrefix(token)
	dtos := make([]IssueDTO, 0, len(created))
	for _, iss := range created {
		dtos = append(dtos, ToIssueDTO(iss, prefix))
	}
	response.WriteJSON(w, http.StatusCreated, map[string]any{"issues": dtos})
}

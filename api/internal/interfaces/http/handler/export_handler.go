package handler

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"

	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"

	appexport "litegrid-api/internal/application/exportjob"
	appform "litegrid-api/internal/application/form"
	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/exportjob"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/interfaces/http/response"
	"litegrid-api/internal/middleware"
)

// ExportHandler 处理单表单与跨表单异步 Export Package 及每日工作进度表 Excel 下载。
type ExportHandler struct {
	exportSvc *appexport.Service
	formSvc   *appform.Service
	validate  *validator.Validate
}

func NewExportHandler(exportSvc *appexport.Service) *ExportHandler {
	return &ExportHandler{
		exportSvc: exportSvc,
		validate:  validator.New(),
	}
}

// WithFormService 注入表单服务以在跨表单全局导出时校验普通管理员的工作范围权限。
func (h *ExportHandler) WithFormService(formSvc *appform.Service) *ExportHandler {
	h.formSvc = formSvc
	return h
}

type createExportRequest struct {
	AssigneeIDs       []uuid.UUID `json:"assignee_ids"`
	IncludeUnassigned bool        `json:"include_unassigned"`
	UnassignedOnly    bool        `json:"unassigned_only"`
	Statuses          []string    `json:"statuses"`
	From              string      `json:"from" validate:"max=10"`
	To                string      `json:"to" validate:"max=10"`
}

func (h *ExportHandler) CreateExport(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req createExportRequest
	if r.Body != nil && r.ContentLength != 0 {
		if err := response.DecodeAndValidate(r, h.validate, &req); err != nil && !errors.Is(err, io.EOF) {
			response.RespondError(w, r, err)
			return
		}
	}
	statuses := make([]form.IssueStatus, 0, len(req.Statuses))
	for _, s := range req.Statuses {
		statuses = append(statuses, form.IssueStatus(s))
	}
	actor := middleware.CurrentAdmin(r.Context())
	job, err := h.exportSvc.CreateAndDispatch(r.Context(), formID, actor.ID, exportjob.Filter{
		AssigneeIDs:       req.AssigneeIDs,
		IncludeUnassigned: req.IncludeUnassigned,
		UnassignedOnly:    req.UnassignedOnly,
		Statuses:          statuses,
		From:              req.From,
		To:                req.To,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusAccepted, ToExportJobDTO(job))
}

func (h *ExportHandler) ListExports(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	jobs, err := h.exportSvc.ListJobs(r.Context(), formID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]ExportJobDTO, 0, len(jobs))
	for _, j := range jobs {
		items = append(items, ToExportJobDTO(j))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *ExportHandler) GetExport(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	jobID, err := parseUUIDParam(r, "jobId", "导出任务 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	job, err := h.exportSvc.GetJob(r.Context(), formID, jobID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToExportJobDTO(job))
}

func (h *ExportHandler) DownloadExport(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	jobID, err := parseUUIDParam(r, "jobId", "导出任务 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	job, f, rc, err := h.exportSvc.OpenArchive(r.Context(), formID, jobID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	defer func() { _ = rc.Close() }()

	safeTitle := shared.SanitizeExportSegment(f.Title, 40, "整改导出包")
	filename := fmt.Sprintf("%s_%s.zip", safeTitle, job.CreatedAt.Local().Format("20060102_1504"))
	writeZipResponse(w, filename, "litegrid_export.zip", job.ArchiveSizeBytes, rc)
}

// ============================================================
// 跨表单全局导出（ZIP）与每日工作进度表（XLSX）
// ============================================================

type createGlobalExportRequest struct {
	FormIDs           []uuid.UUID `json:"form_ids"`
	AssigneeIDs       []uuid.UUID `json:"assignee_ids"`
	IncludeUnassigned bool        `json:"include_unassigned"`
	UnassignedOnly    bool        `json:"unassigned_only"`
	Statuses          []string    `json:"statuses"`
	From              string      `json:"from" validate:"max=10"`
	To                string      `json:"to" validate:"max=10"`
}

func (h *ExportHandler) scopeFormIDs(r *http.Request, requested []uuid.UUID) ([]uuid.UUID, error) {
	actor := middleware.CurrentAdmin(r.Context())
	if h.formSvc == nil || actor == nil || actor.Role == admin.RoleSuperAdmin {
		return requested, nil
	}
	allowed, err := h.formSvc.ListAccessibleFormIDs(r.Context(), actor)
	if err != nil {
		return nil, err
	}
	if len(allowed) == 0 {
		return []uuid.UUID{uuid.Nil}, nil
	}
	if len(requested) == 0 {
		return allowed, nil
	}
	allowedSet := make(map[uuid.UUID]struct{}, len(allowed))
	for _, id := range allowed {
		allowedSet[id] = struct{}{}
	}
	out := make([]uuid.UUID, 0, len(requested))
	for _, id := range requested {
		if _, ok := allowedSet[id]; ok {
			out = append(out, id)
		}
	}
	if len(out) == 0 {
		return []uuid.UUID{uuid.Nil}, nil
	}
	return out, nil
}

func (h *ExportHandler) CreateGlobalExport(w http.ResponseWriter, r *http.Request) {
	var req createGlobalExportRequest
	if r.Body != nil && r.ContentLength != 0 {
		if err := response.DecodeAndValidate(r, h.validate, &req); err != nil && !errors.Is(err, io.EOF) {
			response.RespondError(w, r, err)
			return
		}
	}
	scopedIDs, err := h.scopeFormIDs(r, req.FormIDs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	statuses := make([]form.IssueStatus, 0, len(req.Statuses))
	for _, s := range req.Statuses {
		statuses = append(statuses, form.IssueStatus(s))
	}
	actor := middleware.CurrentAdmin(r.Context())
	job, err := h.exportSvc.CreateGlobalAndDispatch(r.Context(), actor.ID, exportjob.Filter{
		FormIDs:           scopedIDs,
		AssigneeIDs:       req.AssigneeIDs,
		IncludeUnassigned: req.IncludeUnassigned,
		UnassignedOnly:    req.UnassignedOnly,
		Statuses:          statuses,
		From:              req.From,
		To:                req.To,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusAccepted, ToExportJobDTO(job))
}

func (h *ExportHandler) ListGlobalExports(w http.ResponseWriter, r *http.Request) {
	jobs, err := h.exportSvc.ListGlobalJobs(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]ExportJobDTO, 0, len(jobs))
	for _, j := range jobs {
		items = append(items, ToExportJobDTO(j))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *ExportHandler) GetGlobalExport(w http.ResponseWriter, r *http.Request) {
	jobID, err := parseUUIDParam(r, "jobId", "导出任务 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	job, err := h.exportSvc.GetGlobalJob(r.Context(), jobID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToExportJobDTO(job))
}

func (h *ExportHandler) DownloadGlobalExport(w http.ResponseWriter, r *http.Request) {
	jobID, err := parseUUIDParam(r, "jobId", "导出任务 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	job, rc, err := h.exportSvc.OpenGlobalArchive(r.Context(), jobID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	defer func() { _ = rc.Close() }()

	filename := fmt.Sprintf("全部表单数据_%s.zip", job.CreatedAt.Local().Format("20060102_1504"))
	writeZipResponse(w, filename, "litegrid_all_forms.zip", job.ArchiveSizeBytes, rc)
}

func (h *ExportHandler) DownloadFormDailyProgress(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	f, data, report, err := h.exportSvc.BuildFormDailyReportXLSX(
		r.Context(),
		formID,
		r.URL.Query().Get("from"),
		r.URL.Query().Get("to"),
	)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	safeTitle := shared.SanitizeExportSegment(f.Title, 32, "表单")
	filename := fmt.Sprintf("%s_每日进度_%s_%s.xlsx", safeTitle, report.From, report.To)
	writeXLSXResponse(w, filename, "daily_progress.xlsx", data)
}

func (h *ExportHandler) DownloadGlobalDailyProgress(w http.ResponseWriter, r *http.Request) {
	formIDs, err := parseUUIDListQuery(r.URL.Query().Get("form_ids"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	scopedIDs, err := h.scopeFormIDs(r, formIDs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	data, report, err := h.exportSvc.BuildDailyReportXLSX(
		r.Context(),
		scopedIDs,
		r.URL.Query().Get("from"),
		r.URL.Query().Get("to"),
		true,
	)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	filename := fmt.Sprintf("每日工作进度表_%s_%s.xlsx", report.From, report.To)
	writeXLSXResponse(w, filename, "daily_progress.xlsx", data)
}

func writeZipResponse(w http.ResponseWriter, filename, fallback string, sizeBytes int64, rc io.Reader) {
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"; filename*=UTF-8''%s", fallback, url.PathEscape(filename)))
	if sizeBytes > 0 {
		w.Header().Set("Content-Length", fmt.Sprintf("%d", sizeBytes))
	}
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, rc)
}

func writeXLSXResponse(w http.ResponseWriter, filename, fallback string, data []byte) {
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"; filename*=UTF-8''%s", fallback, url.PathEscape(filename)))
	w.Header().Set("Content-Length", fmt.Sprintf("%d", len(data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

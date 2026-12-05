package handler

import (
	"fmt"
	"io"
	"net/http"
	"net/url"

	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"

	appexport "litegrid-api/internal/application/exportjob"
	"litegrid-api/internal/domain/exportjob"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/interfaces/http/response"
	"litegrid-api/internal/middleware"
)

// ExportHandler 处理异步 Export Package 的创建、进度查询与流式下载。
type ExportHandler struct {
	exportSvc *appexport.Service
	validate  *validator.Validate
}

func NewExportHandler(exportSvc *appexport.Service) *ExportHandler {
	return &ExportHandler{
		exportSvc: exportSvc,
		validate:  validator.New(),
	}
}

type createExportRequest struct {
	AssigneeIDs []uuid.UUID `json:"assignee_ids"`
	Statuses    []string    `json:"statuses"`
}

func (h *ExportHandler) CreateExport(w http.ResponseWriter, r *http.Request) {
	formID, err := parseUUIDParam(r, "formId", "表单 ID")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req createExportRequest
	if r.Body != nil && r.ContentLength != 0 {
		if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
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
		AssigneeIDs: req.AssigneeIDs,
		Statuses:    statuses,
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
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"litegrid_export.zip\"; filename*=UTF-8''%s", url.PathEscape(filename)))
	if job.ArchiveSizeBytes > 0 {
		w.Header().Set("Content-Length", fmt.Sprintf("%d", job.ArchiveSizeBytes))
	}
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, rc)
}

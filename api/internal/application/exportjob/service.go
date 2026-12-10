package exportjob

import (
	"context"
	"fmt"
	"io"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"

	appform "litegrid-api/internal/application/form"
	"litegrid-api/internal/domain/exportjob"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/infrastructure/exporter"
)

const (
	exportRetention  = 24 * time.Hour
	maxExportWorkers = 2
	exportTimezone   = "Asia/Shanghai"
)

// Service 编排单表单与跨表单异步打包导出任务、即时每日进度 Excel 生成与过期清理。
type Service struct {
	jobs     exportjob.Repository
	forms    form.Repository
	media    media.Repository
	storage  media.FileStorage
	exporter *exporter.ZipExcelExporter

	sem chan struct{}
	wg  sync.WaitGroup
}

func NewService(
	jobs exportjob.Repository,
	forms form.Repository,
	mediaRepo media.Repository,
	storage media.FileStorage,
	exp *exporter.ZipExcelExporter,
) *Service {
	return &Service{
		jobs:     jobs,
		forms:    forms,
		media:    mediaRepo,
		storage:  storage,
		exporter: exp,
		sem:      make(chan struct{}, maxExportWorkers),
	}
}

// CreateAndDispatch 创建单表单导出任务并异步调度后台协程生成 Export Package。
func (s *Service) CreateAndDispatch(ctx context.Context, formID, requestedBy uuid.UUID, filter exportjob.Filter) (*exportjob.ExportJob, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	if err := validateExportStatuses(filter.Statuses); err != nil {
		return nil, err
	}
	if filter.From != "" || filter.To != "" {
		if _, _, err := appform.ParseDateRange(filter.From, filter.To, 30); err != nil {
			return nil, err
		}
	}

	fid := formID
	job := &exportjob.ExportJob{
		ID:          uuid.New(),
		Scope:       exportjob.ScopeForm,
		FormID:      &fid,
		RequestedBy: requestedBy,
		Filter:      filter,
		Status:      exportjob.StatusQueued,
		CreatedAt:   time.Now().UTC(),
	}
	if err := s.jobs.Create(ctx, job); err != nil {
		return nil, err
	}
	s.dispatch(job)
	return job, nil
}

// CreateGlobalAndDispatch 创建跨全部或指定表单的全量数据异步 ZIP 导出任务。
func (s *Service) CreateGlobalAndDispatch(ctx context.Context, requestedBy uuid.UUID, filter exportjob.Filter) (*exportjob.ExportJob, error) {
	if err := validateExportStatuses(filter.Statuses); err != nil {
		return nil, err
	}
	if filter.From != "" || filter.To != "" {
		if _, _, err := appform.ParseDateRange(filter.From, filter.To, 30); err != nil {
			return nil, err
		}
	}

	job := &exportjob.ExportJob{
		ID:          uuid.New(),
		Scope:       exportjob.ScopeGlobal,
		FormID:      nil,
		RequestedBy: requestedBy,
		Filter:      filter,
		Status:      exportjob.StatusQueued,
		CreatedAt:   time.Now().UTC(),
	}
	if err := s.jobs.Create(ctx, job); err != nil {
		return nil, err
	}
	s.dispatch(job)
	return job, nil
}

func (s *Service) dispatch(job *exportjob.ExportJob) {
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		s.sem <- struct{}{}
		defer func() { <-s.sem }()
		if job.Scope == exportjob.ScopeGlobal {
			s.runGlobalJob(context.Background(), job)
			return
		}
		s.runFormJob(context.Background(), job)
	}()
}

// BuildDailyReportXLSX 同步生成每日工作进度表 Excel 字节流（纯表格无图片，毫秒级返回）。
func (s *Service) BuildDailyReportXLSX(ctx context.Context, formIDs []uuid.UUID, fromStr, toStr string, includeFormSheet bool) ([]byte, *form.DailyProgressReport, error) {
	from, to, err := appform.ParseDateRange(fromStr, toStr, 14)
	if err != nil {
		return nil, nil, err
	}
	report, err := s.forms.GetDailyProgressReport(ctx, formIDs, from, to, exportTimezone)
	if err != nil {
		return nil, nil, err
	}
	data, err := s.exporter.BuildDailyReportExcel(report, includeFormSheet)
	if err != nil {
		return nil, nil, shared.Internal("生成每日进度表失败", err)
	}
	return data, report, nil
}

// BuildFormDailyReportXLSX 校验表单存在并返回单表单每日工作进度表 Excel 字节流与表单实体。
func (s *Service) BuildFormDailyReportXLSX(ctx context.Context, formID uuid.UUID, fromStr, toStr string) (*form.Form, []byte, *form.DailyProgressReport, error) {
	f, err := s.forms.GetFormByID(ctx, formID)
	if err != nil {
		return nil, nil, nil, err
	}
	data, report, err := s.BuildDailyReportXLSX(ctx, []uuid.UUID{formID}, fromStr, toStr, false)
	if err != nil {
		return nil, nil, nil, err
	}
	return f, data, report, nil
}

func (s *Service) GetJob(ctx context.Context, formID, jobID uuid.UUID) (*exportjob.ExportJob, error) {
	return s.jobs.GetByID(ctx, formID, jobID)
}

func (s *Service) GetGlobalJob(ctx context.Context, jobID uuid.UUID) (*exportjob.ExportJob, error) {
	return s.jobs.GetGlobalByID(ctx, jobID)
}

func (s *Service) ListJobs(ctx context.Context, formID uuid.UUID) ([]*exportjob.ExportJob, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	return s.jobs.ListByForm(ctx, formID, 20)
}

func (s *Service) ListGlobalJobs(ctx context.Context) ([]*exportjob.ExportJob, error) {
	return s.jobs.ListGlobal(ctx, 20)
}

// OpenArchive 打开已完成且未过期的单表单导出包文件流。
func (s *Service) OpenArchive(ctx context.Context, formID, jobID uuid.UUID) (*exportjob.ExportJob, *form.Form, io.ReadCloser, error) {
	f, err := s.forms.GetFormByID(ctx, formID)
	if err != nil {
		return nil, nil, nil, err
	}
	job, err := s.jobs.GetByID(ctx, formID, jobID)
	if err != nil {
		return nil, nil, nil, err
	}
	rc, err := s.openJobArchive(ctx, job)
	if err != nil {
		return nil, nil, nil, err
	}
	return job, f, rc, nil
}

// OpenGlobalArchive 打开已完成且未过期的跨表单全局导出包文件流。
func (s *Service) OpenGlobalArchive(ctx context.Context, jobID uuid.UUID) (*exportjob.ExportJob, io.ReadCloser, error) {
	job, err := s.jobs.GetGlobalByID(ctx, jobID)
	if err != nil {
		return nil, nil, err
	}
	rc, err := s.openJobArchive(ctx, job)
	if err != nil {
		return nil, nil, err
	}
	return job, rc, nil
}

func (s *Service) openJobArchive(ctx context.Context, job *exportjob.ExportJob) (io.ReadCloser, error) {
	if job.Status != exportjob.StatusCompleted || job.ArchiveKey == "" {
		return nil, shared.Conflict("导出包尚未生成完成或已过期清理")
	}
	if job.ExpiresAt != nil && job.ExpiresAt.Before(time.Now().UTC()) {
		return nil, shared.NotFound("导出包已过期，请重新生成")
	}
	rc, err := s.storage.Open(ctx, job.ArchiveKey)
	if err != nil {
		return nil, shared.NotFound("导出包文件已清理，请重新生成")
	}
	return rc, nil
}

// CleanupExpired 删除超过 24 小时有效期的导出 ZIP 包。
func (s *Service) CleanupExpired(ctx context.Context) int {
	expired, err := s.jobs.ListExpired(ctx, time.Now().UTC(), 50)
	if err != nil {
		return 0
	}
	cleaned := 0
	for _, job := range expired {
		_ = s.storage.Delete(ctx, job.ArchiveKey)
		if err := s.jobs.ClearArchive(ctx, job.ID); err == nil {
			cleaned++
		}
	}
	return cleaned
}

// Wait 等待正在运行中的后台导出任务退出（用于优雅关机或测试收尾）。
func (s *Service) Wait() {
	s.wg.Wait()
}

func (s *Service) runFormJob(ctx context.Context, job *exportjob.ExportJob) {
	if job.FormID == nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "缺少表单 ID")
		return
	}
	formID := *job.FormID
	f, err := s.forms.GetFormByID(ctx, formID)
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "表单不存在或已删除")
		return
	}

	allProgress, err := s.forms.ListAssigneeProgress(ctx, formID)
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "读取责任人进度失败")
		return
	}
	allIssues, err := s.forms.ListIssues(ctx, formID, form.IssueListFilter{})
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "读取问题明细失败")
		return
	}

	from, to, err := appform.ParseDateRange(job.Filter.From, job.Filter.To, 30)
	if err != nil {
		from, to, _ = appform.ParseDateRange("", "", 30)
	}
	dailyReport, err := s.forms.GetDailyProgressReport(ctx, []uuid.UUID{formID}, from, to, exportTimezone)
	if err != nil {
		log.Warn().Err(err).Str("job_id", job.ID.String()).Msg("生成单表单每日进度表失败，跳过该工作表")
		dailyReport = nil
	}

	filteredProgress, filteredIssues := applyExportFilter(allProgress, allIssues, job.Filter)
	if err := s.jobs.MarkRunning(ctx, job.ID, len(filteredIssues)); err != nil {
		log.Error().Err(err).Str("job_id", job.ID.String()).Msg("标记导出任务运行中失败")
	}

	mediaByID, err := s.loadMediaForIssues(ctx, filteredIssues)
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "读取图片元数据失败")
		return
	}

	archiveKey := fmt.Sprintf("forms/%s/exports/%s.zip", formID.String(), job.ID.String())
	lastReported := 0
	sizeBytes, err := s.exporter.BuildToStorage(ctx, archiveKey, exporter.BuildInput{
		Form:             f,
		AssigneeProgress: filteredProgress,
		Issues:           filteredIssues,
		DailyReport:      dailyReport,
		MediaByID:        mediaByID,
	}, func(processed int) {
		if processed-lastReported >= 5 || processed == len(filteredIssues) {
			lastReported = processed
			_ = s.jobs.UpdateProgress(ctx, job.ID, processed)
		}
	})
	if err != nil {
		log.Error().Err(err).Str("job_id", job.ID.String()).Msg("生成导出包失败")
		_ = s.jobs.MarkFailed(ctx, job.ID, "生成导出压缩包失败")
		return
	}

	expiresAt := time.Now().UTC().Add(exportRetention)
	if err := s.jobs.MarkCompleted(ctx, job.ID, archiveKey, sizeBytes, expiresAt); err != nil {
		log.Error().Err(err).Str("job_id", job.ID.String()).Msg("更新导出任务完成状态失败")
	}
}

func (s *Service) runGlobalJob(ctx context.Context, job *exportjob.ExportJob) {
	summaries, err := s.forms.ListFormSummaries(ctx, form.FormListFilter{})
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "读取表单总览失败")
		return
	}

	selectedForms := summaries
	if len(job.Filter.FormIDs) > 0 {
		allowed := make(map[uuid.UUID]struct{}, len(job.Filter.FormIDs))
		for _, id := range job.Filter.FormIDs {
			allowed[id] = struct{}{}
		}
		filtered := make([]*form.FormSummary, 0, len(job.Filter.FormIDs))
		for _, fs := range summaries {
			if _, ok := allowed[fs.Form.ID]; ok {
				filtered = append(filtered, fs)
			}
		}
		selectedForms = filtered
	}

	issues, err := s.forms.ListIssuesByForms(ctx, job.Filter.FormIDs, job.Filter.Statuses)
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "读取全部表单问题失败")
		return
	}
	issues = filterGlobalIssues(issues, job.Filter)

	from, to, err := appform.ParseDateRange(job.Filter.From, job.Filter.To, 30)
	if err != nil {
		from, to, _ = appform.ParseDateRange("", "", 30)
	}
	dailyReport, err := s.forms.GetDailyProgressReport(ctx, job.Filter.FormIDs, from, to, exportTimezone)
	if err != nil {
		log.Warn().Err(err).Str("job_id", job.ID.String()).Msg("读取全局每日进度表失败")
		dailyReport = nil
	} else {
		filterDailyReportByAssignees(dailyReport, job.Filter)
	}

	if err := s.jobs.MarkRunning(ctx, job.ID, len(issues)); err != nil {
		log.Error().Err(err).Str("job_id", job.ID.String()).Msg("标记全局导出任务运行中失败")
	}

	mediaByID, err := s.loadMediaForIssues(ctx, issues)
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "读取图片元数据失败")
		return
	}

	archiveKey := fmt.Sprintf("global/exports/%s.zip", job.ID.String())
	lastReported := 0
	sizeBytes, err := s.exporter.BuildGlobalToStorage(ctx, archiveKey, exporter.GlobalBuildInput{
		Forms:       selectedForms,
		DailyReport: dailyReport,
		Issues:      issues,
		MediaByID:   mediaByID,
	}, func(processed int) {
		if processed-lastReported >= 5 || processed == len(issues) {
			lastReported = processed
			_ = s.jobs.UpdateProgress(ctx, job.ID, processed)
		}
	})
	if err != nil {
		log.Error().Err(err).Str("job_id", job.ID.String()).Msg("生成全局导出包失败")
		_ = s.jobs.MarkFailed(ctx, job.ID, "生成全局导出压缩包失败")
		return
	}

	expiresAt := time.Now().UTC().Add(exportRetention)
	if err := s.jobs.MarkCompleted(ctx, job.ID, archiveKey, sizeBytes, expiresAt); err != nil {
		log.Error().Err(err).Str("job_id", job.ID.String()).Msg("更新全局导出任务完成状态失败")
	}
}

func (s *Service) loadMediaForIssues(ctx context.Context, issues []*form.Issue) (map[uuid.UUID]*media.MediaFile, error) {
	mediaIDSet := make(map[uuid.UUID]struct{})
	for _, iss := range issues {
		for _, p := range iss.OriginalPhotos {
			mediaIDSet[p.MediaID] = struct{}{}
		}
		if iss.Rectification != nil {
			for _, p := range iss.Rectification.Photos {
				mediaIDSet[p.MediaID] = struct{}{}
			}
		}
	}
	mediaIDs := make([]uuid.UUID, 0, len(mediaIDSet))
	for id := range mediaIDSet {
		mediaIDs = append(mediaIDs, id)
	}
	return s.media.ListByIDs(ctx, mediaIDs)
}

func validateExportStatuses(statuses []form.IssueStatus) error {
	for _, st := range statuses {
		if !form.ValidIssueStatus(st) {
			return shared.Validation("导出筛选包含无效的问题状态")
		}
	}
	return nil
}

func matchesAssigneeFilter(
	assigneeID *uuid.UUID,
	assigneeSet map[uuid.UUID]struct{},
	includeUnassigned bool,
	unassignedOnly bool,
) bool {
	isUnassigned := assigneeID == nil
	if unassignedOnly {
		return isUnassigned
	}
	if len(assigneeSet) == 0 {
		return true
	}
	if isUnassigned {
		return includeUnassigned
	}
	_, ok := assigneeSet[*assigneeID]
	return ok
}

func buildAssigneeFilter(filter exportjob.Filter) (map[uuid.UUID]struct{}, bool) {
	assigneeSet := make(map[uuid.UUID]struct{}, len(filter.AssigneeIDs))
	for _, id := range filter.AssigneeIDs {
		assigneeSet[id] = struct{}{}
	}
	unassignedOnly := filter.UnassignedOnly || (len(assigneeSet) == 0 && filter.IncludeUnassigned)
	return assigneeSet, unassignedOnly
}

func filterGlobalIssues(allIssues []*form.Issue, filter exportjob.Filter) []*form.Issue {
	assigneeSet, unassignedOnly := buildAssigneeFilter(filter)
	if !unassignedOnly && len(assigneeSet) == 0 {
		return allIssues
	}
	issues := make([]*form.Issue, 0, len(allIssues))
	for _, iss := range allIssues {
		if matchesAssigneeFilter(iss.AssigneeID, assigneeSet, filter.IncludeUnassigned, unassignedOnly) {
			issues = append(issues, iss)
		}
	}
	return issues
}

func filterDailyReportByAssignees(report *form.DailyProgressReport, filter exportjob.Filter) {
	if report == nil {
		return
	}
	assigneeSet, unassignedOnly := buildAssigneeFilter(filter)
	if !unassignedOnly && len(assigneeSet) == 0 {
		return
	}
	summaries := make([]form.AssigneeReportRow, 0, len(report.AssigneeSummaries))
	for _, row := range report.AssigneeSummaries {
		if matchesAssigneeFilter(row.AssigneeID, assigneeSet, filter.IncludeUnassigned, unassignedOnly) {
			summaries = append(summaries, row)
		}
	}
	report.AssigneeSummaries = summaries

	byAssignee := make([]form.DailyAssigneeProgressRow, 0, len(report.ByAssignee))
	for _, row := range report.ByAssignee {
		if matchesAssigneeFilter(row.AssigneeID, assigneeSet, filter.IncludeUnassigned, unassignedOnly) {
			byAssignee = append(byAssignee, row)
		}
	}
	report.ByAssignee = byAssignee
}

func applyExportFilter(
	allProgress []*form.AssigneeProgress,
	allIssues []*form.Issue,
	filter exportjob.Filter,
) ([]*form.AssigneeProgress, []*form.Issue) {
	assigneeSet, unassignedOnly := buildAssigneeFilter(filter)
	statusSet := make(map[form.IssueStatus]struct{}, len(filter.Statuses))
	for _, st := range filter.Statuses {
		statusSet[st] = struct{}{}
	}

	var progress []*form.AssigneeProgress
	if !unassignedOnly {
		for _, ap := range allProgress {
			if len(assigneeSet) > 0 {
				if _, ok := assigneeSet[ap.Assignee.ID]; !ok {
					continue
				}
			}
			progress = append(progress, ap)
		}
	}

	var issues []*form.Issue
	for _, iss := range allIssues {
		if !matchesAssigneeFilter(iss.AssigneeID, assigneeSet, filter.IncludeUnassigned, unassignedOnly) {
			continue
		}
		if len(statusSet) > 0 {
			if _, ok := statusSet[iss.Status]; !ok {
				continue
			}
		}
		issues = append(issues, iss)
	}
	return progress, issues
}

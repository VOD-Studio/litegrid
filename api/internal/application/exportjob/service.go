package exportjob

import (
	"context"
	"fmt"
	"io"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"

	"litegrid-api/internal/domain/exportjob"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/infrastructure/exporter"
)

const (
	exportRetention  = 24 * time.Hour
	maxExportWorkers = 2
)

// Service 编排异步打包导出任务的创建、受限并发执行、下载与过期清理。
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

// CreateAndDispatch 创建导出任务并异步调度后台协程生成 Export Package。
func (s *Service) CreateAndDispatch(ctx context.Context, formID, requestedBy uuid.UUID, filter exportjob.Filter) (*exportjob.ExportJob, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	for _, st := range filter.Statuses {
		if !form.ValidIssueStatus(st) {
			return nil, shared.Validation("导出筛选包含无效的问题状态")
		}
	}

	job := &exportjob.ExportJob{
		ID:          uuid.New(),
		FormID:      formID,
		RequestedBy: requestedBy,
		Filter:      filter,
		Status:      exportjob.StatusQueued,
		CreatedAt:   time.Now().UTC(),
	}
	if err := s.jobs.Create(ctx, job); err != nil {
		return nil, err
	}

	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		s.sem <- struct{}{}
		defer func() { <-s.sem }()
		s.runJob(context.Background(), job)
	}()

	return job, nil
}

func (s *Service) GetJob(ctx context.Context, formID, jobID uuid.UUID) (*exportjob.ExportJob, error) {
	return s.jobs.GetByID(ctx, formID, jobID)
}

func (s *Service) ListJobs(ctx context.Context, formID uuid.UUID) ([]*exportjob.ExportJob, error) {
	if _, err := s.forms.GetFormByID(ctx, formID); err != nil {
		return nil, err
	}
	return s.jobs.ListByForm(ctx, formID, 20)
}

// OpenArchive 打开已完成且未过期的导出包文件流。
func (s *Service) OpenArchive(ctx context.Context, formID, jobID uuid.UUID) (*exportjob.ExportJob, *form.Form, io.ReadCloser, error) {
	f, err := s.forms.GetFormByID(ctx, formID)
	if err != nil {
		return nil, nil, nil, err
	}
	job, err := s.jobs.GetByID(ctx, formID, jobID)
	if err != nil {
		return nil, nil, nil, err
	}
	if job.Status != exportjob.StatusCompleted || job.ArchiveKey == "" {
		return nil, nil, nil, shared.Conflict("导出包尚未生成完成或已过期清理")
	}
	if job.ExpiresAt != nil && job.ExpiresAt.Before(time.Now().UTC()) {
		return nil, nil, nil, shared.NotFound("导出包已过期，请重新生成")
	}
	rc, err := s.storage.Open(ctx, job.ArchiveKey)
	if err != nil {
		return nil, nil, nil, shared.NotFound("导出包文件已清理，请重新生成")
	}
	return job, f, rc, nil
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

func (s *Service) runJob(ctx context.Context, job *exportjob.ExportJob) {
	f, err := s.forms.GetFormByID(ctx, job.FormID)
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "表单不存在或已删除")
		return
	}

	allProgress, err := s.forms.ListAssigneeProgress(ctx, job.FormID)
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "读取责任人进度失败")
		return
	}
	allIssues, err := s.forms.ListIssues(ctx, job.FormID, form.IssueListFilter{})
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "读取问题明细失败")
		return
	}

	filteredProgress, filteredIssues := applyExportFilter(allProgress, allIssues, job.Filter)
	if err := s.jobs.MarkRunning(ctx, job.ID, len(filteredIssues)); err != nil {
		log.Error().Err(err).Str("job_id", job.ID.String()).Msg("标记导出任务运行中失败")
	}

	// 批量收集所有引用媒体
	mediaIDSet := make(map[uuid.UUID]struct{})
	for _, iss := range filteredIssues {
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
	mediaByID, err := s.media.ListByIDs(ctx, mediaIDs)
	if err != nil {
		_ = s.jobs.MarkFailed(ctx, job.ID, "读取图片元数据失败")
		return
	}

	archiveKey := fmt.Sprintf("forms/%s/exports/%s.zip", job.FormID.String(), job.ID.String())
	lastReported := 0
	sizeBytes, err := s.exporter.BuildToStorage(ctx, archiveKey, exporter.BuildInput{
		Form:             f,
		AssigneeProgress: filteredProgress,
		Issues:           filteredIssues,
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

func applyExportFilter(
	allProgress []*form.AssigneeProgress,
	allIssues []*form.Issue,
	filter exportjob.Filter,
) ([]*form.AssigneeProgress, []*form.Issue) {
	assigneeSet := make(map[uuid.UUID]struct{}, len(filter.AssigneeIDs))
	for _, id := range filter.AssigneeIDs {
		assigneeSet[id] = struct{}{}
	}
	statusSet := make(map[form.IssueStatus]struct{}, len(filter.Statuses))
	for _, st := range filter.Statuses {
		statusSet[st] = struct{}{}
	}

	var progress []*form.AssigneeProgress
	for _, ap := range allProgress {
		if len(assigneeSet) > 0 {
			if _, ok := assigneeSet[ap.Assignee.ID]; !ok {
				continue
			}
		}
		progress = append(progress, ap)
	}

	var issues []*form.Issue
	for _, iss := range allIssues {
		if len(assigneeSet) > 0 {
			if _, ok := assigneeSet[iss.AssigneeID]; !ok {
				continue
			}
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

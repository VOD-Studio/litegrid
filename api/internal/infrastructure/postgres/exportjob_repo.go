package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"litegrid-api/internal/domain/exportjob"
	"litegrid-api/internal/domain/shared"
)

// ExportJobRepository 基于 PostgreSQL 的异步导出任务仓储实现。
type ExportJobRepository struct {
	pool *pgxpool.Pool
}

func NewExportJobRepository(pool *pgxpool.Pool) *ExportJobRepository {
	return &ExportJobRepository{pool: pool}
}

func (r *ExportJobRepository) Create(ctx context.Context, job *exportjob.ExportJob) error {
	filterJSON, err := json.Marshal(job.Filter)
	if err != nil {
		return shared.Internal("序列化导出筛选条件失败", err)
	}
	scope := job.Scope
	if scope == "" {
		if job.FormID == nil {
			scope = exportjob.ScopeGlobal
		} else {
			scope = exportjob.ScopeForm
		}
	}
	_, err = r.pool.Exec(ctx, `
		INSERT INTO export_jobs (id, scope, form_id, requested_by, filter_snapshot, status, total_items, processed_items, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
	`, job.ID, string(scope), job.FormID, job.RequestedBy, filterJSON, string(job.Status), job.TotalItems, job.ProcessedItems, job.CreatedAt)
	if err != nil {
		return shared.Internal("创建导出任务失败", err)
	}
	return nil
}

func (r *ExportJobRepository) GetByID(ctx context.Context, formID, jobID uuid.UUID) (*exportjob.ExportJob, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, scope, form_id, requested_by, filter_snapshot, status, total_items, processed_items,
		       archive_key, archive_size_bytes, error_message, expires_at, created_at, completed_at
		FROM export_jobs
		WHERE id = $1 AND form_id = $2
	`, jobID, formID)
	job, err := scanExportJob(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("导出任务")
	}
	if err != nil {
		return nil, shared.Internal("查询导出任务失败", err)
	}
	return job, nil
}

func (r *ExportJobRepository) GetGlobalByID(ctx context.Context, jobID uuid.UUID) (*exportjob.ExportJob, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, scope, form_id, requested_by, filter_snapshot, status, total_items, processed_items,
		       archive_key, archive_size_bytes, error_message, expires_at, created_at, completed_at
		FROM export_jobs
		WHERE id = $1 AND scope = 'global'
	`, jobID)
	job, err := scanExportJob(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("导出任务")
	}
	if err != nil {
		return nil, shared.Internal("查询全局导出任务失败", err)
	}
	return job, nil
}

func (r *ExportJobRepository) ListByForm(ctx context.Context, formID uuid.UUID, limit int) ([]*exportjob.ExportJob, error) {
	if limit <= 0 {
		limit = 20
	}
	rows, err := r.pool.Query(ctx, `
		SELECT id, scope, form_id, requested_by, filter_snapshot, status, total_items, processed_items,
		       archive_key, archive_size_bytes, error_message, expires_at, created_at, completed_at
		FROM export_jobs
		WHERE form_id = $1
		ORDER BY created_at DESC
		LIMIT $2
	`, formID, limit)
	if err != nil {
		return nil, shared.Internal("查询导出历史失败", err)
	}
	defer rows.Close()

	var jobs []*exportjob.ExportJob
	for rows.Next() {
		job, err := scanExportJob(rows)
		if err != nil {
			return nil, shared.Internal("读取导出历史失败", err)
		}
		jobs = append(jobs, job)
	}
	return jobs, rows.Err()
}

func (r *ExportJobRepository) ListGlobal(ctx context.Context, limit int) ([]*exportjob.ExportJob, error) {
	if limit <= 0 {
		limit = 20
	}
	rows, err := r.pool.Query(ctx, `
		SELECT id, scope, form_id, requested_by, filter_snapshot, status, total_items, processed_items,
		       archive_key, archive_size_bytes, error_message, expires_at, created_at, completed_at
		FROM export_jobs
		WHERE scope = 'global'
		ORDER BY created_at DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, shared.Internal("查询全局导出历史失败", err)
	}
	defer rows.Close()

	var jobs []*exportjob.ExportJob
	for rows.Next() {
		job, err := scanExportJob(rows)
		if err != nil {
			return nil, shared.Internal("读取全局导出历史失败", err)
		}
		jobs = append(jobs, job)
	}
	return jobs, rows.Err()
}

func (r *ExportJobRepository) MarkRunning(ctx context.Context, jobID uuid.UUID, totalItems int) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE export_jobs SET status = 'running', total_items = $2, processed_items = 0 WHERE id = $1
	`, jobID, totalItems)
	return err
}

func (r *ExportJobRepository) UpdateProgress(ctx context.Context, jobID uuid.UUID, processedItems int) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE export_jobs SET processed_items = $2 WHERE id = $1
	`, jobID, processedItems)
	return err
}

func (r *ExportJobRepository) MarkCompleted(ctx context.Context, jobID uuid.UUID, archiveKey string, sizeBytes int64, expiresAt time.Time) error {
	now := time.Now().UTC()
	_, err := r.pool.Exec(ctx, `
		UPDATE export_jobs
		SET status = 'completed', archive_key = $2, archive_size_bytes = $3,
		    processed_items = total_items, expires_at = $4, completed_at = $5
		WHERE id = $1
	`, jobID, archiveKey, sizeBytes, expiresAt, now)
	return err
}

func (r *ExportJobRepository) MarkFailed(ctx context.Context, jobID uuid.UUID, errMsg string) error {
	now := time.Now().UTC()
	_, err := r.pool.Exec(ctx, `
		UPDATE export_jobs
		SET status = 'failed', error_message = $2, completed_at = $3
		WHERE id = $1
	`, jobID, errMsg, now)
	return err
}

func (r *ExportJobRepository) ListExpired(ctx context.Context, now time.Time, limit int) ([]*exportjob.ExportJob, error) {
	if limit <= 0 {
		limit = 50
	}
	rows, err := r.pool.Query(ctx, `
		SELECT id, scope, form_id, requested_by, filter_snapshot, status, total_items, processed_items,
		       archive_key, archive_size_bytes, error_message, expires_at, created_at, completed_at
		FROM export_jobs
		WHERE archive_key <> '' AND expires_at IS NOT NULL AND expires_at <= $1
		ORDER BY expires_at ASC
		LIMIT $2
	`, now, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var jobs []*exportjob.ExportJob
	for rows.Next() {
		job, err := scanExportJob(rows)
		if err != nil {
			return nil, err
		}
		jobs = append(jobs, job)
	}
	return jobs, rows.Err()
}

func (r *ExportJobRepository) ClearArchive(ctx context.Context, jobID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE export_jobs SET archive_key = '', archive_size_bytes = 0 WHERE id = $1
	`, jobID)
	return err
}

type exportScanner interface {
	Scan(dest ...any) error
}

func scanExportJob(s exportScanner) (*exportjob.ExportJob, error) {
	var job exportjob.ExportJob
	var filterBytes []byte
	var scope, status string
	if err := s.Scan(
		&job.ID, &scope, &job.FormID, &job.RequestedBy, &filterBytes, &status,
		&job.TotalItems, &job.ProcessedItems, &job.ArchiveKey, &job.ArchiveSizeBytes,
		&job.ErrorMessage, &job.ExpiresAt, &job.CreatedAt, &job.CompletedAt,
	); err != nil {
		return nil, err
	}
	job.Scope = exportjob.Scope(scope)
	job.Status = exportjob.Status(status)
	if len(filterBytes) > 0 {
		_ = json.Unmarshal(filterBytes, &job.Filter)
	}
	return &job, nil
}

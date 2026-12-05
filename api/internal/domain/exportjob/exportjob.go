package exportjob

import (
	"context"
	"time"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/form"
)

// Status 异步导出任务状态。
type Status string

const (
	StatusQueued    Status = "queued"
	StatusRunning   Status = "running"
	StatusCompleted Status = "completed"
	StatusFailed    Status = "failed"
)

// Filter 导出包的筛选范围快照；字段均为空表示导出整份表单。
type Filter struct {
	// AssigneeIDs 仅导出指定责任人列表
	AssigneeIDs []uuid.UUID `json:"assignee_ids,omitempty"`
	// Statuses 仅导出指定问题状态列表
	Statuses []form.IssueStatus `json:"statuses,omitempty"`
}

// ExportJob 异步打包导出任务实体。
type ExportJob struct {
	// ID 导出任务唯一标识
	ID uuid.UUID
	// FormID 所属表单 ID
	FormID uuid.UUID
	// RequestedBy 触发导出的管理员 ID
	RequestedBy uuid.UUID
	// Filter 筛选范围快照
	Filter Filter
	// Status 任务状态（queued / running / completed / failed）
	Status Status
	// TotalItems 计划处理的问题条目总数
	TotalItems int
	// ProcessedItems 已处理的问题条目数
	ProcessedItems int
	// ArchiveKey 生成的 ZIP 归档存储键
	ArchiveKey string
	// ArchiveSizeBytes ZIP 文件字节数
	ArchiveSizeBytes int64
	// ErrorMessage 失败原因摘要
	ErrorMessage string
	// ExpiresAt 归档过期时间（完成后 +24 小时）
	ExpiresAt *time.Time
	// CreatedAt 创建时间
	CreatedAt time.Time
	// CompletedAt 完成或失败时间
	CompletedAt *time.Time
}

// Repository 定义导出任务持久化端口。
type Repository interface {
	Create(ctx context.Context, job *ExportJob) error
	GetByID(ctx context.Context, formID, jobID uuid.UUID) (*ExportJob, error)
	ListByForm(ctx context.Context, formID uuid.UUID, limit int) ([]*ExportJob, error)
	MarkRunning(ctx context.Context, jobID uuid.UUID, totalItems int) error
	UpdateProgress(ctx context.Context, jobID uuid.UUID, processedItems int) error
	MarkCompleted(ctx context.Context, jobID uuid.UUID, archiveKey string, sizeBytes int64, expiresAt time.Time) error
	MarkFailed(ctx context.Context, jobID uuid.UUID, errMsg string) error
	ListExpired(ctx context.Context, now time.Time, limit int) ([]*ExportJob, error)
	ClearArchive(ctx context.Context, jobID uuid.UUID) error
}

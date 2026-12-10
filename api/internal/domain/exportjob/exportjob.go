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

// Scope 导出范围：单表单（form）或跨表单全局（global）。
type Scope string

const (
	ScopeForm   Scope = "form"
	ScopeGlobal Scope = "global"
)

// Filter 导出包的筛选范围快照；字段均为空表示导出范围内全部数据。
type Filter struct {
	// FormIDs 全局导出时可选限定表单 ID 列表（空表示全部表单）
	FormIDs []uuid.UUID `json:"form_ids,omitempty"`
	// AssigneeIDs 单表单或跨表单导出时可选限定责任人 ID 列表
	AssigneeIDs []uuid.UUID `json:"assignee_ids,omitempty"`
	// IncludeUnassigned 当指定 AssigneeIDs 时是否同时包含未指派问题
	IncludeUnassigned bool `json:"include_unassigned,omitempty"`
	// UnassignedOnly 仅导出未指派（待认领）问题，不包含已指派责任人问题
	UnassignedOnly bool `json:"unassigned_only,omitempty"`
	// Statuses 可选限定问题状态列表
	Statuses []form.IssueStatus `json:"statuses,omitempty"`
	// From 可选每日进度汇总起始日期（YYYY-MM-DD）
	From string `json:"from,omitempty"`
	// To 可选每日进度汇总截止日期（YYYY-MM-DD）
	To string `json:"to,omitempty"`
}

// ExportJob 异步打包导出任务实体。
type ExportJob struct {
	// ID 导出任务唯一标识
	ID uuid.UUID
	// Scope 导出范围（form / global）
	Scope Scope
	// FormID 所属表单 ID；全局导出时为 nil
	FormID *uuid.UUID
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
	GetGlobalByID(ctx context.Context, jobID uuid.UUID) (*ExportJob, error)
	ListByForm(ctx context.Context, formID uuid.UUID, limit int) ([]*ExportJob, error)
	ListGlobal(ctx context.Context, limit int) ([]*ExportJob, error)
	MarkRunning(ctx context.Context, jobID uuid.UUID, totalItems int) error
	UpdateProgress(ctx context.Context, jobID uuid.UUID, processedItems int) error
	MarkCompleted(ctx context.Context, jobID uuid.UUID, archiveKey string, sizeBytes int64, expiresAt time.Time) error
	MarkFailed(ctx context.Context, jobID uuid.UUID, errMsg string) error
	ListExpired(ctx context.Context, now time.Time, limit int) ([]*ExportJob, error)
	ClearArchive(ctx context.Context, jobID uuid.UUID) error
}

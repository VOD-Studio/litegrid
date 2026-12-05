package form

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/shared"
)

// FormKind 表单类型，v1 固定为 rectification，保留多类型演进边界（ADR-0001）。
type FormKind string

const (
	FormKindRectification FormKind = "rectification"
)

// CollectionMode 收集模式：self_report（所有人填同一份表单）或 assigned（先指派问题）。
type CollectionMode string

const (
	CollectionModeSelfReport CollectionMode = "self_report"
	CollectionModeAssigned   CollectionMode = "assigned"
)

// ValidCollectionMode 检查收集模式是否合法。
func ValidCollectionMode(m CollectionMode) bool {
	return m == CollectionModeSelfReport || m == CollectionModeAssigned
}

// FormStatus 表单生命周期状态。
type FormStatus string

const (
	FormStatusDraft  FormStatus = "draft"
	FormStatusOpen   FormStatus = "open"
	FormStatusClosed FormStatus = "closed"
)

// ValidFormStatus 检查表单状态是否合法。
func ValidFormStatus(s FormStatus) bool {
	return s == FormStatusDraft || s == FormStatusOpen || s == FormStatusClosed
}

// IssueStatus 问题项整改状态。
type IssueStatus string

const (
	IssueStatusPending   IssueStatus = "pending"
	IssueStatusRectified IssueStatus = "rectified"
	IssueStatusRejected  IssueStatus = "rejected"
)

// ValidIssueStatus 检查问题状态是否合法。
func ValidIssueStatus(s IssueStatus) bool {
	return s == IssueStatusPending || s == IssueStatusRectified || s == IssueStatusRejected
}

const (
	MaxIssuePhotos         = 9
	MaxRectificationPhotos = 9
	DefaultMaxPhotos       = 6
)

// Form 顶层表单聚合根，持有 Share Link、生命周期状态与导出范围。
type Form struct {
	// ID 表单唯一标识
	ID uuid.UUID
	// Kind 表单形态，v1 固定为 rectification
	Kind FormKind
	// CollectionMode 收集模式（self_report / assigned）
	CollectionMode CollectionMode
	// Title 表单标题
	Title string
	// Description 表单说明文字（填写须知）
	Description string
	// Status 表单状态（draft / open / closed）
	Status FormStatus
	// RequireRectificationNote 是否要求责任人提交整改时必须填写文字说明
	RequireRectificationNote bool
	// MaxItemsPerAssignee 每位责任人最多可提交的整改项数；0 表示不限
	MaxItemsPerAssignee int
	// MaxPhotosPerField 单字段（现场照片 / 整改后照片）最多上传张数（1-9，默认 6）
	MaxPhotosPerField int
	// ShareToken 高熵随机分享令牌，可重置
	ShareToken string
	// PasscodeHash 可选访问口令 bcrypt 哈希；为空表示免口令
	PasscodeHash string
	// CreatedBy 创建该表单的管理员 ID
	CreatedBy uuid.UUID
	// CreatedAt 创建时间
	CreatedAt time.Time
	// UpdatedAt 更新时间
	UpdatedAt time.Time
}

// EffectiveMaxPhotos 返回表单生效的单字段照片上限（默认 6，上限 9）。
func (f *Form) EffectiveMaxPhotos() int {
	if f.MaxPhotosPerField < 1 {
		return DefaultMaxPhotos
	}
	if f.MaxPhotosPerField > MaxRectificationPhotos {
		return MaxRectificationPhotos
	}
	return f.MaxPhotosPerField
}

// HasPasscode 判断该表单的分享链接是否启用了访问口令。
func (f *Form) HasPasscode() bool {
	return f.PasscodeHash != ""
}

// CanAcceptPublicSubmission 只有处于 open 状态的表单允许责任人上传或提交整改。
func (f *Form) CanAcceptPublicSubmission() error {
	switch f.Status {
	case FormStatusOpen:
		return nil
	case FormStatusClosed:
		return shared.FormClosed("该表单已关闭收集，当前仅支持查看")
	default:
		return shared.NotFound("表单")
	}
}

// Assignee 隶属于单个 Form 的责任人实体，由姓名与可选区分标签共同标识。
type Assignee struct {
	// ID 责任人唯一标识
	ID uuid.UUID
	// FormID 所属表单 ID
	FormID uuid.UUID
	// Name 责任人姓名
	Name string
	// Label 可选区分标签（部门/班组/工号）
	Label string
	// SortOrder 列表展示顺序
	SortOrder int
	// CreatedAt 创建时间
	CreatedAt time.Time
}

// DisplayName 返回附带区分标签的展示名，例如「张伟（一车间）」。
func (a *Assignee) DisplayName() string {
	if strings.TrimSpace(a.Label) == "" {
		return a.Name
	}
	return a.Name + "（" + a.Label + "）"
}

// PhotoRef 挂接在 Issue 或 Rectification 下的有序图片引用。
type PhotoRef struct {
	// MediaID 图片媒体 ID
	MediaID uuid.UUID
	// SortOrder 图片展示顺序
	SortOrder int
	// Width 图片宽度（像素）
	Width int
	// Height 图片高度（像素）
	Height int
}

// Issue 管理员下发给指定责任人的具体问题项。
type Issue struct {
	// ID 问题项唯一标识
	ID uuid.UUID
	// FormID 所属表单 ID
	FormID uuid.UUID
	// AssigneeID 分配的责任人 ID
	AssigneeID uuid.UUID
	// AssigneeName 责任人姓名（读取视图回填）
	AssigneeName string
	// AssigneeLabel 责任人区分标签（读取视图回填）
	AssigneeLabel string
	// Description 问题描述文字
	Description string
	// Status 当前整改状态（pending / rectified / rejected）
	Status IssueStatus
	// SortOrder 展示顺序
	SortOrder int
	// OriginalPhotos 问题原图列表（0-9 张）
	OriginalPhotos []PhotoRef
	// Rectification 当前整改反馈（尚未提交时为 nil）
	Rectification *Rectification
	// CreatedAt 创建时间
	CreatedAt time.Time
	// UpdatedAt 更新时间
	UpdatedAt time.Time
}

// ValidateIssueContent 校验问题项不变量：文字描述与问题原图至少填一项，原图最多 9 张。
func ValidateIssueContent(description string, photoCount int) error {
	if strings.TrimSpace(description) == "" && photoCount == 0 {
		return shared.Validation("问题描述与问题原图至少需要填写一项")
	}
	if photoCount > MaxIssuePhotos {
		return shared.Validation("问题原图最多上传 9 张")
	}
	return nil
}

// Rectification 责任人针对某条 Issue 提交的当前唯一整改反馈。
type Rectification struct {
	// IssueID 关联问题项 ID（1:1 主键）
	IssueID uuid.UUID
	// Note 整改文字说明
	Note string
	// RejectedReason 管理员最近一次退回原因；重新提交后清空
	RejectedReason string
	// RejectedAt 最近一次退回时间
	RejectedAt *time.Time
	// SubmittedAt 最近一次提交整改时间
	SubmittedAt *time.Time
	// UpdatedAt 更新时间
	UpdatedAt time.Time
	// ExtraPayload 未来附加扩展字段载荷（ADR-0001）
	ExtraPayload []byte
	// Photos 整改照片列表（1-9 张）
	Photos []PhotoRef
}

// ValidateRectificationContent 校验整改反馈不变量：必须有 1-9 张整改图，若表单要求必填说明则文字非空。
func ValidateRectificationContent(note string, photoCount int, requireNote bool) error {
	if photoCount < 1 {
		return shared.Validation("请至少上传 1 张整改照片")
	}
	if photoCount > MaxRectificationPhotos {
		return shared.Validation("整改照片最多上传 9 张")
	}
	if requireNote && strings.TrimSpace(note) == "" {
		return shared.Validation("该表单要求填写整改说明")
	}
	return nil
}

// Progress 派生整改进度统计，仅 rectified 计入完成数。
type Progress struct {
	// Total 总问题项数
	Total int
	// Rectified 已整改问题数
	Rectified int
	// Pending 待整改问题数
	Pending int
	// Rejected 已退回问题数
	Rejected int
}

// CompletionRate 返回 0-100 的完成率百分比；无问题时返回 0。
func (p Progress) CompletionRate() int {
	if p.Total <= 0 {
		return 0
	}
	return (p.Rectified * 100) / p.Total
}

// State 返回派生进度状态：not_started / in_progress / completed。
func (p Progress) State() string {
	if p.Total > 0 && p.Rectified == p.Total {
		return "completed"
	}
	if p.Rectified > 0 || p.Rejected > 0 {
		return "in_progress"
	}
	return "not_started"
}

// ComputeProgress 根据状态计数汇总 Progress。
func ComputeProgress(pending, rectified, rejected int) Progress {
	return Progress{
		Total:     pending + rectified + rejected,
		Rectified: rectified,
		Pending:   pending,
		Rejected:  rejected,
	}
}

// FormSummary 后台表单列表项（含聚合统计）。
type FormSummary struct {
	// Form 基础表单实体
	Form *Form
	// AssigneeCount 责任人总数
	AssigneeCount int
	// SubmittedAssigneeCount 至少提交过 1 条整改的责任人数
	SubmittedAssigneeCount int
	// Progress 整体整改进度
	Progress Progress
	// LatestSubmittedAt 最近一次整改提交时间
	LatestSubmittedAt *time.Time
}

// ActivityEvent 表单最近动态条目（提交或驳回事件）。
type ActivityEvent struct {
	// Kind 事件类型：submitted / rejected
	Kind string
	// IssueID 关联整改记录 ID
	IssueID uuid.UUID
	// AssigneeID 关联责任人 ID
	AssigneeID uuid.UUID
	// AssigneeName 责任人姓名
	AssigneeName string
	// AssigneeLabel 责任人区分标签
	AssigneeLabel string
	// Description 问题描述摘要
	Description string
	// Reason 驳回原因（仅 rejected 时非空）
	Reason string
	// OccurredAt 事件发生时间
	OccurredAt time.Time
}

// SelfReportRecord 责任人自主填报单条整改项的事务持久化载体。
type SelfReportRecord struct {
	// Issue 新建的问题/整改项实体（状态为 rectified）
	Issue *Issue
	// OriginalPhotoIDs 整改前现场照片 ID 列表
	OriginalPhotoIDs []uuid.UUID
	// RectificationPhotoIDs 整改后照片 ID 列表
	RectificationPhotoIDs []uuid.UUID
	// Note 整改文字说明
	Note string
	// SubmittedAt 提交时间
	SubmittedAt time.Time
}

// AssigneeProgress 单名责任人的整改进度聚合视图。
type AssigneeProgress struct {
	// Assignee 责任人实体
	Assignee *Assignee
	// Progress 该责任人名下的问题进度
	Progress Progress
	// LatestSubmittedAt 该责任人最近一次提交时间
	LatestSubmittedAt *time.Time
}

// FormListFilter 后台表单列表筛选条件。
type FormListFilter struct {
	// Query 按标题模糊搜索
	Query string
	// Status 按表单状态筛选
	Status FormStatus
}

// IssueListFilter 后台问题列表筛选条件。
type IssueListFilter struct {
	// AssigneeID 可选按责任人筛选
	AssigneeID *uuid.UUID
	// Status 可选按问题状态筛选
	Status IssueStatus
	// Query 可选按描述关键字搜索
	Query string
}

// BatchIssueRecord 批量事务写入单条问题项的持久化载体。
type BatchIssueRecord struct {
	// Issue 问题实体
	Issue *Issue
	// PhotoIDs 有序问题原图 ID 列表（可被多人共享复用）
	PhotoIDs []uuid.UUID
}

// Repository 定义表单域聚合与查询的持久化端口。
type Repository interface {
	CreateForm(ctx context.Context, f *Form) error
	GetFormByID(ctx context.Context, id uuid.UUID) (*Form, error)
	GetFormByShareToken(ctx context.Context, token string) (*Form, error)
	ListFormSummaries(ctx context.Context, filter FormListFilter) ([]*FormSummary, error)
	UpdateForm(ctx context.Context, f *Form) error
	DeleteForm(ctx context.Context, id uuid.UUID) error

	CreateAssignee(ctx context.Context, a *Assignee) error
	CreateAssigneesBatch(ctx context.Context, formID uuid.UUID, items []Assignee) ([]*Assignee, int, error)
	GetAssigneeByID(ctx context.Context, formID, assigneeID uuid.UUID) (*Assignee, error)
	ListAssignees(ctx context.Context, formID uuid.UUID) ([]*Assignee, error)
	UpdateAssignee(ctx context.Context, a *Assignee) error
	DeleteAssignee(ctx context.Context, formID, assigneeID uuid.UUID) error
	CountAssigneeIssues(ctx context.Context, formID, assigneeID uuid.UUID) (int, error)
	ListAssigneeProgress(ctx context.Context, formID uuid.UUID) ([]*AssigneeProgress, error)

	CreateIssue(ctx context.Context, issue *Issue, photoIDs []uuid.UUID) error
	CreateIssuesBatch(ctx context.Context, formID uuid.UUID, items []BatchIssueRecord) ([]uuid.UUID, error)
	GetIssueByID(ctx context.Context, formID, issueID uuid.UUID) (*Issue, error)
	ListIssues(ctx context.Context, formID uuid.UUID, filter IssueListFilter) ([]*Issue, error)
	UpdateIssue(ctx context.Context, issue *Issue, photoIDs []uuid.UUID) error
	DeleteIssue(ctx context.Context, formID, issueID uuid.UUID) error

	UpsertRectification(ctx context.Context, formID, issueID uuid.UUID, note string, photoIDs []uuid.UUID, submittedAt time.Time) (*Issue, error)
	UpdateSelfReportSubmission(ctx context.Context, formID, issueID uuid.UUID, description string, origPhotoIDs []uuid.UUID, note string, recPhotoIDs []uuid.UUID, submittedAt time.Time) (*Issue, error)
	CreateSelfReportSubmissions(ctx context.Context, formID uuid.UUID, items []SelfReportRecord) ([]*Issue, error)
	RejectRectification(ctx context.Context, formID, issueID uuid.UUID, reason string, rejectedAt time.Time) (*Issue, error)
	GetFormProgress(ctx context.Context, formID uuid.UUID) (Progress, error)
	CountTodaySubmitted(ctx context.Context, formID uuid.UUID, since time.Time) (int, error)
	ListRecentActivity(ctx context.Context, formID uuid.UUID, limit int) ([]ActivityEvent, error)
}

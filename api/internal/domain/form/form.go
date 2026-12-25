package form

import (
	"context"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/shared"
)

// FormKind 表单/工作类型：rectification（问题整改）或 project（工作任务看板）。
type FormKind string

const (
	FormKindRectification FormKind = "rectification"
	FormKindProject       FormKind = "project"
)

// ValidFormKind 检查顶层聚合类型是否合法。
func ValidFormKind(k FormKind) bool {
	return k == FormKindRectification || k == FormKindProject
}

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
	// IssueStatusPending 待整改（尚未提交任何整改反馈）
	IssueStatusPending IssueStatus = "pending"
	// IssueStatusPartial 部分整改（已提交阶段性反馈，尚未完全整改；不计入完成率分子）
	IssueStatusPartial IssueStatus = "partial"
	// IssueStatusRectified 完全整改（计入完成率分子）
	IssueStatusRectified IssueStatus = "rectified"
	// IssueStatusRejected 已退回（管理员驳回重改，不计入完成率分子）
	IssueStatusRejected IssueStatus = "rejected"
)

// ValidIssueStatus 检查问题状态是否合法。
func ValidIssueStatus(s IssueStatus) bool {
	return s == IssueStatusPending ||
		s == IssueStatusPartial ||
		s == IssueStatusRectified ||
		s == IssueStatusRejected
}

const (
	MaxIssuePhotos         = 9
	MaxRectificationPhotos = 9
	DefaultMaxPhotos       = 6
	// MaxDueDays 表单整改期限天数上限
	MaxDueDays = 365
	// DueSoonDays 「即将到期」窗口：期限落在此后若干天内的未完成问题
	DueSoonDays = 3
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
	// RequireRectificationNote 是否要求责任人提交完全整改时必须填写文字说明
	RequireRectificationNote bool
	// MaxItemsPerAssignee 每位责任人最多可提交的整改项数；0 表示不限
	MaxItemsPerAssignee int
	// MaxPhotosPerField 单字段（现场照片 / 整改后照片）最多上传张数（1-9，默认 6）
	MaxPhotosPerField int
	// DueDays 整改期限：问题下发后多少天内完成；0 表示不设期限
	DueDays int
	// StartDate 工作计划开始日期（kind=project 时使用）
	StartDate *time.Time
	// EndDate 工作计划结束日期（kind=project 时使用）
	EndDate *time.Time
	// WarnDaysBefore 黄色截止预警天数（默认 5 天）
	WarnDaysBefore int
	// UrgentDaysBefore 红色截止预警天数（默认 2 天）
	UrgentDaysBefore int
	// AllowSelfJoin 是否允许普通用户扫码/点链接自主加入任务组
	AllowSelfJoin bool
	// RequireMemberPin 是否要求免登录成员校验 4 位 PIN / 手机尾号
	RequireMemberPin bool
	// ShareToken 高熵随机分享令牌，可重置
	ShareToken string
	// PasscodeHash 可选访问口令 bcrypt 哈希；为空表示免口令
	PasscodeHash string
	// ParentProjectID 所属工作 ID（仅 kind=rectification 时可指向 kind=project 的父工作）
	ParentProjectID *uuid.UUID
	// ParentProjectTitle 所属工作标题（读取视图回填，便于面包屑展示）
	ParentProjectTitle string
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

// ValidateDueDays 校验表单整改期限天数（0 表示不设期限）。
func ValidateDueDays(days int) error {
	if days < 0 || days > MaxDueDays {
		return shared.Validation("整改期限须在 0 到 365 天之间")
	}
	return nil
}

// HasPasscode 判断该表单的分享链接是否启用了访问口令。
func (f *Form) HasPasscode() bool {
	return f.PasscodeHash != ""
}

// CanAcceptPublicSubmission 只有处于 open 状态的表单允许责任人上传、新增或提交整改。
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
	// FormID 所属表单/工作 ID
	FormID uuid.UUID
	// UserID 可选关联的系统普通用户 ID
	UserID *uuid.UUID
	// Name 责任人姓名
	Name string
	// Label 可选区分标签（部门/班组/工号）
	Label string
	// Phone 可选联系电话
	Phone string
	// PinCode 可选轻校验 PIN
	PinCode string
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

// Issue 具体问题项；AssigneeID 为 nil 表示暂未指派（待认领）。
type Issue struct {
	// ID 问题项唯一标识
	ID uuid.UUID
	// FormID 所属表单 ID
	FormID uuid.UUID
	// FormTitle 所属表单标题（跨表单导出读取视图回填）
	FormTitle string
	// AssigneeID 分配的责任人 ID；为 nil 表示暂未指派
	AssigneeID *uuid.UUID
	// AssigneeUserID 责任人绑定的系统普通用户 ID（读取视图回填，可为 nil）
	AssigneeUserID *uuid.UUID
	// AssigneeName 责任人姓名（读取视图回填，未指派时为空）
	AssigneeName string
	// AssigneeLabel 责任人区分标签（读取视图回填）
	AssigneeLabel string
	// Title 可选问题标题（便于概览与导出）
	Title string
	// Description 问题详细内容文字
	Description string
	// Status 当前整改状态（pending / partial / rectified / rejected）
	Status IssueStatus
	// SortOrder 展示顺序
	SortOrder int
	// OriginalPhotos 问题原图列表（0-9 张）
	OriginalPhotos []PhotoRef
	// DueAt 生效的整改/任务截止期限：单独设置的期限优先，否则为下发时间 + 表单期限天数；nil 表示不设期限
	DueAt *time.Time
	// DueOverridden 期限是否为单独设置（例如延期）
	DueOverridden bool
	// StartAt 任务计划开始时间（project 子任务排期）
	StartAt *time.Time
	// CreatedByRole 任务创建者角色：admin（管理员指派）或 member（普通用户自建）
	CreatedByRole string
	// WarnDaysBefore 单任务独立黄色预警天数；nil 表示继承工作默认
	WarnDaysBefore *int
	// UrgentDaysBefore 单任务独立红色预警天数；nil 表示继承工作默认
	UrgentDaysBefore *int
	// EffectiveWarnDays 生效的黄色预警天数（回填自单任务覆写或工作默认）
	EffectiveWarnDays int
	// EffectiveUrgentDays 生效的红色预警天数（回填自单任务覆写或工作默认）
	EffectiveUrgentDays int
	// ProgressPct 任务完成进度百分比（0-100）
	ProgressPct int
	// Rectification 当前整改反馈（尚未提交时为 nil）
	Rectification *Rectification
	// CreatedAt 创建时间
	CreatedAt time.Time
	// UpdatedAt 更新时间
	UpdatedAt time.Time
}

// IsUnassigned 判断问题项当前是否处于未指派状态。
func (i *Issue) IsUnassigned() bool {
	return i.AssigneeID == nil || *i.AssigneeID == uuid.Nil
}

// DisplayTitle 返回用于摘要/目录命名的标题，优先取 Title，其次取 Description。
func (i *Issue) DisplayTitle() string {
	if t := strings.TrimSpace(i.Title); t != "" {
		return t
	}
	if d := strings.TrimSpace(i.Description); d != "" {
		return d
	}
	return "未命名问题"
}

// EffectiveDueAt 计算生效的整改期限：单独设置的期限优先，否则按表单期限天数从下发时间起算。
func EffectiveDueAt(createdAt time.Time, dueDays int, override *time.Time) *time.Time {
	if override != nil {
		return override
	}
	if dueDays <= 0 {
		return nil
	}
	due := createdAt.Add(time.Duration(dueDays) * 24 * time.Hour)
	return &due
}

// ValidateIssueDueAt 校验单独设置的期限不早于问题下发时间。
func ValidateIssueDueAt(createdAt, dueAt time.Time) error {
	if !dueAt.After(createdAt) {
		return shared.Validation("整改期限不能早于问题下发时间")
	}
	return nil
}

// AwaitingReview 判断问题是否处于待复核：完全或部分整改已提交、管理员尚未确认这次提交。
func (i *Issue) AwaitingReview() bool {
	if i.Status != IssueStatusRectified && i.Status != IssueStatusPartial {
		return false
	}
	return i.Rectification != nil && i.Rectification.SubmittedAt != nil && i.Rectification.ReviewedAt == nil
}

// CanConfirmReview 校验复核确认不变量：只有已提交的完全或部分整改可以确认或撤销确认。
func CanConfirmReview(status IssueStatus, submitted bool) error {
	if (status != IssueStatusRectified && status != IssueStatusPartial) || !submitted {
		return shared.Conflict("只有已提交整改的问题可以确认复核")
	}
	return nil
}

// ValidateIssueContent 校验问题项不变量：标题、内容与问题原图至少填一项，原图最多 9 张。
func ValidateIssueContent(title, description string, photoCount int) error {
	if strings.TrimSpace(title) == "" && strings.TrimSpace(description) == "" && photoCount == 0 {
		return shared.Validation("问题标题、内容与现场照片至少需要填写一项")
	}
	if len([]rune(strings.TrimSpace(title))) > 120 {
		return shared.Validation("问题标题最多 120 字")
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
	// ReviewedAt 管理员确认当前这次提交的时间；重新提交时清空，为 nil 且已提交即处于待复核
	ReviewedAt *time.Time
	// UpdatedAt 更新时间
	UpdatedAt time.Time
	// ExtraPayload 未来附加扩展字段载荷（ADR-0001）
	ExtraPayload []byte
	// Photos 整改照片列表（完全整改 1-9 张；部分整改 0-9 张）
	Photos []PhotoRef
}

// ValidateRectification 按目标状态校验整改反馈：
// - rectified（完全整改）：必须有 1-9 张整改图，若表单要求必填说明则文字非空；
// - partial（部分整改）：最多 9 张整改图，照片与文字说明至少填写一项。
func ValidateRectification(targetStatus IssueStatus, note string, photoCount int, requireNote bool) error {
	if photoCount > MaxRectificationPhotos {
		return shared.Validation("整改照片最多上传 9 张")
	}
	switch targetStatus {
	case IssueStatusPartial:
		if photoCount < 1 && strings.TrimSpace(note) == "" {
			return shared.Validation("提交部分整改时，照片与整改说明至少填写一项")
		}
		return nil
	case IssueStatusRectified:
		if photoCount < 1 {
			return shared.Validation("提交完全整改请至少上传 1 张整改照片")
		}
		if requireNote && strings.TrimSpace(note) == "" {
			return shared.Validation("该表单要求填写整改说明")
		}
		return nil
	default:
		return shared.Validation("整改提交状态仅支持部分整改（partial）或完全整改（rectified）")
	}
}

// ValidateRectificationContent 校验完全整改反馈不变量。
func ValidateRectificationContent(note string, photoCount int, requireNote bool) error {
	return ValidateRectification(IssueStatusRectified, note, photoCount, requireNote)
}

// Progress 派生整改进度统计；分子仅计完全整改（Rectified），Partial 单独计数。
type Progress struct {
	// Total 总问题项数
	Total int
	// Rectified 完全整改问题数（唯一计入完成率分子的状态）
	Rectified int
	// Partial 部分整改问题数（不计入完成率分子）
	Partial int
	// Pending 待整改问题数
	Pending int
	// Rejected 已退回问题数
	Rejected int
}

// CompletionRate 返回 0-100 的完成率百分比（仅完全整改计入分子）；无问题时返回 0。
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
	if p.Rectified > 0 || p.Partial > 0 || p.Rejected > 0 {
		return "in_progress"
	}
	return "not_started"
}

// RoundPercent 计算保留 1 位小数的百分比（0.0-100.0）；分母或分子非正时返回 0。
func RoundPercent(numerator, denominator int) float64 {
	if denominator <= 0 || numerator <= 0 {
		return 0
	}
	return math.Round(float64(numerator)*1000.0/float64(denominator)) / 10.0
}

// ComputeProgress 根据四种状态计数汇总 Progress。
func ComputeProgress(pending, partial, rectified, rejected int) Progress {
	return Progress{
		Total:     pending + partial + rectified + rejected,
		Rectified: rectified,
		Partial:   partial,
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
	// SubmittedAssigneeCount 至少提交过 1 条整改（完全/部分/退回）的责任人数
	SubmittedAssigneeCount int
	// UnassignedCount 当前未指派问题数
	UnassignedCount int
	// Progress 整体整改进度（含未指派问题）
	Progress Progress
	// LatestSubmittedAt 最近一次整改提交时间
	LatestSubmittedAt *time.Time
	// ReviewCount 已提交整改但管理员尚未确认的问题数（待复核）
	ReviewCount int
	// AverageProgress 工作所有子任务进度百分比的算术平均（0-100）
	AverageProgress int
	// OverdueCount 已超期且未完成 100% 的任务数
	OverdueCount int
	// RedAlertCount 处于红色预警的任务数
	RedAlertCount int
	// YellowAlertCount 处于黄色预警的任务数
	YellowAlertCount int
	// RectificationFormCount 工作关联的验收整改表单数量（仅 kind=project 有效）
	RectificationFormCount int
}

// ActivityEvent 表单最近动态条目（新增、认领、部分整改、完全整改或驳回事件）。
type ActivityEvent struct {
	// Kind 事件类型：submitted / partial / rejected / created / claimed
	Kind string
	// IssueID 关联问题 ID
	IssueID uuid.UUID
	// AssigneeID 关联责任人 ID（未指派时为 nil）
	AssigneeID *uuid.UUID
	// AssigneeName 责任人姓名
	AssigneeName string
	// AssigneeLabel 责任人区分标签
	AssigneeLabel string
	// Title 问题标题
	Title string
	// Description 问题描述摘要
	Description string
	// Reason 驳回原因或备注
	Reason string
	// OccurredAt 事件发生时间
	OccurredAt time.Time
}

// DailyProgressRow 单日整体工作进度汇总行（按本地自然日 YYYY-MM-DD 归桶）。
type DailyProgressRow struct {
	// Date 自然日（YYYY-MM-DD）
	Date string
	// CreatedCount 当日新增问题数
	CreatedCount int
	// PartialCount 当日提交部分整改的问题数（去重）
	PartialCount int
	// RectifiedCount 当日完成完全整改的问题数（去重）
	RectifiedCount int
	// NetRectifiedCount 当日净达标完全整改数（当前状态为 rectified 且最后提交日在当日）
	NetRectifiedCount int
	// RejectedCount 当日被退回的问题数（去重）
	RejectedCount int
	// CumulativeTotal 截至当日累计存在的问题总数
	CumulativeTotal int
	// CumulativeRectified 截至当日累计处于完全整改状态的问题数
	CumulativeRectified int
	// RemainingCount 截至当日剩余未完全整改的问题数
	RemainingCount int
	// CompletionRate 截至当日累计完成率整数（0-100）
	CompletionRate int
	// CompletionRatePct 截至当日累计完成率百分比（0.0-100.0，保留 1 位小数）
	CompletionRatePct float64
}

// DailyPeriodSummary 所选日期区间内跨天去重后的汇总指标。
type DailyPeriodSummary struct {
	// CreatedCount 区间内新增问题总数
	CreatedCount int
	// PartialCount 区间内提交过部分整改的去重问题数
	PartialCount int
	// RectifiedCount 区间内提交过完全整改的去重问题数
	RectifiedCount int
	// NetRectifiedCount 区间内净达标完全整改数（与累计完成增量口径一致）
	NetRectifiedCount int
	// RejectedCount 区间内被退回的去重问题数
	RejectedCount int
	// ActiveDays 区间内至少有一条新增、整改或退回动态的天数
	ActiveDays int
	// ActiveAssigneeCount 区间内至少提交过一次整改的责任人数
	ActiveAssigneeCount int
}

// AssigneeReportRow 单名责任人（或未指派桶）在报表范围内的实时进度、占总进度比例与区间活跃汇总。
type AssigneeReportRow struct {
	// FormID 所属表单 ID
	FormID uuid.UUID
	// FormTitle 所属表单标题
	FormTitle string
	// AssigneeID 责任人 ID；未指派汇总行为 nil
	AssigneeID *uuid.UUID
	// AssigneeName 责任人姓名（未指派显示「未指派」）
	AssigneeName string
	// AssigneeLabel 责任人区分标签
	AssigneeLabel string
	// Progress 该责任人当前的实时问题进度
	Progress Progress
	// CompletionRatePct 个人完成率（个人完全整改 ÷ 个人总题数，保留 1 位小数）
	CompletionRatePct float64
	// TaskSharePct 任务量占比（个人总题数 ÷ 范围总题数，保留 1 位小数）
	TaskSharePct float64
	// OverallContributionPct 占总进度贡献（个人完全整改 ÷ 范围总题数，全员之和等于总完成率）
	OverallContributionPct float64
	// CompletedSharePct 占已完成占比（个人完全整改 ÷ 范围总完全整改数，全员之和为 100%）
	CompletedSharePct float64
	// PeriodRectified 所选区间内提交完全整改的去重问题数
	PeriodRectified int
	// PeriodPartial 所选区间内提交部分整改的去重问题数
	PeriodPartial int
	// PeriodRejected 所选区间内被退回的去重问题数
	PeriodRejected int
	// FirstAssignedAt 名下最早问题创建时间
	FirstAssignedAt *time.Time
	// FirstSubmittedAt 名下最早一次整改提交时间
	FirstSubmittedAt *time.Time
	// LatestSubmittedAt 名下最近一次整改提交时间
	LatestSubmittedAt *time.Time
	// DueStats 名下问题的期限与时效
	DueStats DueStats
}

// DueStats 一组问题当前的期限与时效统计（只看实时状态，不受报表日期区间影响）。
type DueStats struct {
	// OverdueCount 已过期限仍未完全整改的问题数
	OverdueCount int
	// DueSoonCount 期限在 DueSoonDays 天内、仍未完全整改的问题数
	DueSoonCount int
	// AvgRectifyDays 已完全整改问题从下发到最近一次提交的平均天数（保留 1 位小数）；没有已整改问题时为 nil
	AvgRectifyDays *float64
	// OldestOpenAt 仍未完全整改的问题里最早的下发时间；全部完成时为 nil
	OldestOpenAt *time.Time
}

// DailyFormProgressRow 单日 × 单表单的工作进度明细行。
type DailyFormProgressRow struct {
	// Date 自然日（YYYY-MM-DD）
	Date string
	// FormID 所属表单 ID
	FormID uuid.UUID
	// FormTitle 所属表单标题
	FormTitle string
	// CreatedCount 当日新增问题数
	CreatedCount int
	// PartialCount 当日部分整改问题数（去重）
	PartialCount int
	// RectifiedCount 当日完全整改问题数（去重）
	RectifiedCount int
	// RejectedCount 当日退回问题数（去重）
	RejectedCount int
}

// DailyAssigneeProgressRow 单日 × 责任人的工作进度明细行。
type DailyAssigneeProgressRow struct {
	// Date 自然日（YYYY-MM-DD）
	Date string
	// FormID 所属表单 ID
	FormID uuid.UUID
	// FormTitle 所属表单标题
	FormTitle string
	// AssigneeID 责任人 ID；未指派时为 nil
	AssigneeID *uuid.UUID
	// AssigneeName 责任人姓名（未指派显示「未指派」）
	AssigneeName string
	// AssigneeLabel 责任人区分标签
	AssigneeLabel string
	// PartialCount 当日部分整改问题数（去重）
	PartialCount int
	// RectifiedCount 当日完全整改问题数（去重）
	RectifiedCount int
	// RejectedCount 当日退回问题数（去重）
	RejectedCount int
}

// DailyProgressReport 每日进度统计聚合报表（支持单表单与跨表单）。
type DailyProgressReport struct {
	// From 统计起始日期（YYYY-MM-DD）
	From string
	// To 统计截止日期（YYYY-MM-DD）
	To string
	// EarliestIssueDate 范围内最早问题创建日期（YYYY-MM-DD，无问题时为空）
	EarliestIssueDate string
	// Overall 范围内当前实时整体进度
	Overall Progress
	// UnassignedCount 范围内当前未指派问题数
	UnassignedCount int
	// PeriodSummary 区间内跨天去重汇总指标
	PeriodSummary DailyPeriodSummary
	// Days 按日汇总序列（升序，覆盖 from..to 每一天）
	Days []DailyProgressRow
	// ByForm 按日 × 表单明细（仅包含有变更的条目）
	ByForm []DailyFormProgressRow
	// ByAssignee 按日 × 责任人明细（仅包含有整改/驳回变更的条目）
	ByAssignee []DailyAssigneeProgressRow
	// AssigneeSummaries 按责任人实时进度与占总进度比例汇总（含 0 活跃成员与未指派桶）
	AssigneeSummaries []AssigneeReportRow
	// DueStats 范围内全部问题的期限与时效
	DueStats DueStats
}

// SelfReportRecord 责任人自主填报单条整改项的事务持久化载体。
type SelfReportRecord struct {
	// Issue 新建的问题/整改项实体（状态为 rectified 或 partial）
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

// MemberRectificationForm 登录普通用户在某工作下需要处理的整改表单及其个人问题列表。
type MemberRectificationForm struct {
	// Form 整改表单实体
	Form *Form
	// Assignee 当前用户在该整改表单中的责任人记录（可能为 nil，表示自主填报或尚未加入名单）
	Assignee *Assignee
	// Issues 该用户在此整改表单名下的问题项列表
	Issues []*Issue
}

// FormListFilter 后台表单/工作列表筛选条件。
type FormListFilter struct {
	// Kind 可选按类型筛选（rectification / project）；空表示全部
	Kind FormKind
	// Query 按标题模糊搜索
	Query string
	// Status 按表单状态筛选
	Status FormStatus
	// ParentProjectID 仅查询归属于指定工作的整改表单
	ParentProjectID *uuid.UUID
	// UnassignedProjectOnly 仅查询未归属任何工作的历史整改表单（parent_project_id IS NULL）
	UnassignedProjectOnly bool
	// ScopedAdminID 非 nil 时仅返回该普通管理员管理范围内的工作及关联表单
	ScopedAdminID *uuid.UUID
}

// IssueListFilter 后台/公开问题列表筛选条件。
type IssueListFilter struct {
	// AssigneeID 可选按责任人筛选（与 UnassignedOnly 互斥）
	AssigneeID *uuid.UUID
	// UnassignedOnly 仅查询未指派（assignee_id IS NULL）的问题
	UnassignedOnly bool
	// Status 可选按问题状态筛选
	Status IssueStatus
	// Query 可选按标题/描述/责任人关键字搜索
	Query string
}

// BatchIssueRecord 批量事务写入单条问题项的持久化载体。
type BatchIssueRecord struct {
	// Issue 问题实体（AssigneeID 可为 nil）
	Issue *Issue
	// PhotoIDs 有序问题原图 ID 列表（可被多人共享复用）
	PhotoIDs []uuid.UUID
}

// MemberDailyTrendPoint 单个人员按日聚合的工作推进与整改趋势数据点。
type MemberDailyTrendPoint struct {
	Date            string
	ProgressUpdates int
	TasksCompleted  int
	RectSubmitted   int
	RectRectified   int
}

// Repository 定义表单域聚合与查询的持久化端口。
type Repository interface {
	CreateForm(ctx context.Context, f *Form) error
	GetFormByID(ctx context.Context, id uuid.UUID) (*Form, error)
	GetFormByShareToken(ctx context.Context, token string) (*Form, error)
	ListFormSummaries(ctx context.Context, filter FormListFilter) ([]*FormSummary, error)
	UpdateForm(ctx context.Context, f *Form) error
	DeleteForm(ctx context.Context, id uuid.UUID) error
	DuplicateForm(ctx context.Context, sourceFormID uuid.UUID, newForm *Form, copyAssignees, copyIssues bool) error
	DuplicateProject(ctx context.Context, sourceFormID uuid.UUID, newForm *Form, copyAssignees, copyIssues bool, shiftDays int) error
	CanAdminAccessForm(ctx context.Context, adminID, formID uuid.UUID) (bool, error)
	ListAccessibleFormIDs(ctx context.Context, adminID uuid.UUID) ([]uuid.UUID, error)
	AddProjectAdmin(ctx context.Context, projectID, adminID uuid.UUID) error
	FindFirstOpenProjectForm(ctx context.Context, preferredAdminID *uuid.UUID) (*Form, error)
	ListAllProjectTasks(ctx context.Context, userIDs []uuid.UUID, ownerAdminID *uuid.UUID) ([]*Issue, error)
	ListAllRectificationIssuesForUsers(ctx context.Context, userIDs []uuid.UUID) ([]*Issue, error)
	ListAllMemberRectifications(ctx context.Context, userID uuid.UUID) ([]*MemberRectificationForm, error)
	ListTaskProgressLogsByUserID(ctx context.Context, userID uuid.UUID, limit int) ([]*TaskProgressLog, error)
	ListRecentTaskProgressLogs(ctx context.Context, userIDs []uuid.UUID, limit int) ([]*TaskProgressLog, error)
	GetMemberDailyTrend(ctx context.Context, userID uuid.UUID, from, to time.Time, tzName string) ([]MemberDailyTrendPoint, error)
	FindPrimaryMemberShareLink(ctx context.Context, userID uuid.UUID) (string, uuid.UUID, bool, error)
	ListFormSummariesByUserID(ctx context.Context, userID uuid.UUID) ([]*FormSummary, error)
	ListIssuesByUserID(ctx context.Context, userID uuid.UUID, formID *uuid.UUID) ([]*Issue, error)
	ListMemberProjectRectifications(ctx context.Context, userID, projectID uuid.UUID) ([]*MemberRectificationForm, error)
	FindAssigneeByUserID(ctx context.Context, formID, userID uuid.UUID) (*Assignee, error)
	FindMemberUserIDByNameOrPhone(ctx context.Context, name, phone string) (*uuid.UUID, error)
	ListProjectRiskIssues(ctx context.Context) ([]*Issue, error)
	ListProjectRiskIssuesScoped(ctx context.Context, scopedAdminID *uuid.UUID) ([]*Issue, error)
	FindOrCreateProjectMemberForUser(ctx context.Context, formID, userID uuid.UUID, name, label, phone, pinCode string) (*Assignee, error)
	AddUsersToProject(ctx context.Context, projectID uuid.UUID, userIDs []uuid.UUID) ([]*Assignee, int, error)
	SetUserProjects(ctx context.Context, userID uuid.UUID, desiredProjectIDs []uuid.UUID, allowedProjectIDs []uuid.UUID) error
	SyncProjectMembersToForm(ctx context.Context, projectID, rectFormID uuid.UUID) ([]*Assignee, int, error)
	BatchUpdateIssueSchedule(ctx context.Context, formID uuid.UUID, issueIDs []uuid.UUID, startAt, dueAt *time.Time, updatedAt time.Time) (int, error)
	BatchReassignIssues(ctx context.Context, formID uuid.UUID, issueIDs []uuid.UUID, targetAssigneeID *uuid.UUID, actorUserID *uuid.UUID, actorName string, now time.Time) (int, error)
	DeleteIssuesBatch(ctx context.Context, formID uuid.UUID, issueIDs []uuid.UUID) (int, error)
	RecordTaskProgress(ctx context.Context, logEntry *TaskProgressLog, photoIDs []uuid.UUID, newStatus IssueStatus) (*Issue, error)
	ListTaskProgressLogs(ctx context.Context, formID, issueID uuid.UUID) ([]*TaskProgressLog, error)
	RejectTaskProgress(ctx context.Context, formID, issueID uuid.UUID, reason string, rollbackPct *int, rejectedAt time.Time) (*Issue, error)

	CreateAssignee(ctx context.Context, a *Assignee) error
	CreateAssigneesBatch(ctx context.Context, formID uuid.UUID, items []Assignee) ([]*Assignee, int, error)
	GetAssigneeByID(ctx context.Context, formID, assigneeID uuid.UUID) (*Assignee, error)
	ListAssignees(ctx context.Context, formID uuid.UUID) ([]*Assignee, error)
	UpdateAssignee(ctx context.Context, a *Assignee) error
	DeleteAssignee(ctx context.Context, formID, assigneeID uuid.UUID) error
	CountAssigneeIssues(ctx context.Context, formID, assigneeID uuid.UUID) (int, error)
	CountUnassignedIssues(ctx context.Context, formID uuid.UUID) (int, error)
	ListAssigneeProgress(ctx context.Context, formID uuid.UUID) ([]*AssigneeProgress, error)

	CreateIssue(ctx context.Context, issue *Issue, photoIDs []uuid.UUID) error
	CreateIssuesBatch(ctx context.Context, formID uuid.UUID, items []BatchIssueRecord) ([]uuid.UUID, error)
	GetIssueByID(ctx context.Context, formID, issueID uuid.UUID) (*Issue, error)
	ListIssues(ctx context.Context, formID uuid.UUID, filter IssueListFilter) ([]*Issue, error)
	ListIssuesByForms(ctx context.Context, formIDs []uuid.UUID, statuses []IssueStatus) ([]*Issue, error)
	UpdateIssue(ctx context.Context, issue *Issue, photoIDs []uuid.UUID) error
	ClaimIssue(ctx context.Context, formID, issueID, assigneeID uuid.UUID, claimedAt time.Time) (*Issue, error)
	DeleteIssue(ctx context.Context, formID, issueID uuid.UUID) error

	UpsertRectification(ctx context.Context, formID, issueID uuid.UUID, status IssueStatus, note string, photoIDs []uuid.UUID, submittedAt time.Time) (*Issue, error)
	UpdateSelfReportSubmission(ctx context.Context, formID, issueID uuid.UUID, title, description string, origPhotoIDs []uuid.UUID, status IssueStatus, note string, recPhotoIDs []uuid.UUID, submittedAt time.Time) (*Issue, error)
	CreateSelfReportSubmissions(ctx context.Context, formID uuid.UUID, items []SelfReportRecord) ([]*Issue, error)
	RejectRectification(ctx context.Context, formID, issueID uuid.UUID, reason string, rejectedAt time.Time) (*Issue, error)
	// SetIssueReviewed 写入或清空当前提交的复核确认时间；reviewedAt 为 nil 表示撤销确认。
	SetIssueReviewed(ctx context.Context, formID, issueID uuid.UUID, reviewedAt *time.Time) (*Issue, error)
	// ListReviewQueue 列出所有收集中表单里待复核的问题，按提交时间从早到晚。
	ListReviewQueue(ctx context.Context) ([]*Issue, error)
	// ListReviewQueueScoped 按管理员管理范围列出待复核问题；scopedAdminID 为 nil 表示全系统。
	ListReviewQueueScoped(ctx context.Context, scopedAdminID *uuid.UUID) ([]*Issue, error)
	// SetIssueDueAt 写入单独设置的整改期限；dueAt 为 nil 表示恢复按表单期限天数计算。
	SetIssueDueAt(ctx context.Context, formID, issueID uuid.UUID, dueAt *time.Time) (*Issue, error)
	GetFormProgress(ctx context.Context, formID uuid.UUID) (Progress, error)
	CountTodaySubmitted(ctx context.Context, formID uuid.UUID, since time.Time) (int, error)
	ListRecentActivity(ctx context.Context, formID uuid.UUID, limit int) ([]ActivityEvent, error)
	GetDailyProgressReport(ctx context.Context, formIDs []uuid.UUID, from, to time.Time, tzName string) (*DailyProgressReport, error)
}

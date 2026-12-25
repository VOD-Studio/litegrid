package handler

import (
	"fmt"
	"time"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/exportjob"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
)

// ProjectBriefDTO 工作简要信息（用于账号管理中展示负责/参与的工作）。
type ProjectBriefDTO struct {
	ID    uuid.UUID `json:"id"`
	Title string    `json:"title"`
}

func ToProjectBriefDTOs(list []admin.ProjectBrief) []ProjectBriefDTO {
	out := make([]ProjectBriefDTO, 0, len(list))
	for _, p := range list {
		out = append(out, ProjectBriefDTO{ID: p.ID, Title: p.Title})
	}
	return out
}

// MemberBriefDTO 管理员负责管理的普通用户简要信息。
type MemberBriefDTO struct {
	ID          uuid.UUID `json:"id"`
	DisplayName string    `json:"display_name"`
	Department  string    `json:"department"`
}

func ToMemberBriefDTOs(list []admin.MemberBrief) []MemberBriefDTO {
	out := make([]MemberBriefDTO, 0, len(list))
	for _, m := range list {
		out = append(out, MemberBriefDTO{ID: m.ID, DisplayName: m.DisplayName, Department: m.Department})
	}
	return out
}

// AdminBriefDTO 普通用户归属的管理员简要信息。
type AdminBriefDTO struct {
	ID          uuid.UUID `json:"id"`
	Username    string    `json:"username"`
	DisplayName string    `json:"display_name"`
}

func ToAdminBriefDTOs(list []admin.AdminBrief) []AdminBriefDTO {
	out := make([]AdminBriefDTO, 0, len(list))
	for _, a := range list {
		out = append(out, AdminBriefDTO{ID: a.ID, Username: a.Username, DisplayName: a.DisplayName})
	}
	return out
}

// AdminDTO 对外暴露的系统账号信息（不含密码哈希与明文 PIN）。
type AdminDTO struct {
	ID             uuid.UUID         `json:"id"`
	Username       string            `json:"username"`
	DisplayName    string            `json:"display_name"`
	Department     string            `json:"department"`
	Phone          string            `json:"phone"`
	HasPin         bool              `json:"has_pin"`
	Role           string            `json:"role"`
	Disabled       bool              `json:"disabled"`
	Projects       []ProjectBriefDTO `json:"projects,omitempty"`
	ManagedMembers []MemberBriefDTO  `json:"managed_members,omitempty"`
	ManagedAdmins  []AdminBriefDTO   `json:"managed_admins,omitempty"`
	Reused         bool              `json:"reused,omitempty"`
	CreatedAt      time.Time         `json:"created_at"`
	UpdatedAt      time.Time         `json:"updated_at"`
}

func ToAdminDTO(a *admin.Admin) AdminDTO {
	return AdminDTO{
		ID:          a.ID,
		Username:    a.Username,
		DisplayName: a.DisplayName,
		Department:  a.Department,
		Phone:       a.Phone,
		HasPin:      a.PinCode != "",
		Role:        string(a.Role),
		Disabled:    a.Disabled,
		CreatedAt:   a.CreatedAt,
		UpdatedAt:   a.UpdatedAt,
	}
}

func ToAdminDTOWithProjects(a *admin.Admin, projects []admin.ProjectBrief) AdminDTO {
	dto := ToAdminDTO(a)
	dto.Projects = ToProjectBriefDTOs(projects)
	return dto
}

func ToAdminDTOWithProjectsAndAdmins(a *admin.Admin, projects []admin.ProjectBrief, admins []admin.AdminBrief) AdminDTO {
	dto := ToAdminDTOWithProjects(a, projects)
	if len(admins) > 0 {
		dto.ManagedAdmins = ToAdminBriefDTOs(admins)
	}
	return dto
}

func ToAdminDTOWithScope(a *admin.Admin, projects []admin.ProjectBrief, members []admin.MemberBrief) AdminDTO {
	dto := ToAdminDTO(a)
	dto.Projects = ToProjectBriefDTOs(projects)
	dto.ManagedMembers = ToMemberBriefDTOs(members)
	return dto
}

// ProgressDTO 派生整改进度统计；CompletionRate 分子仅计完全整改（Rectified），Partial 单独展示。
type ProgressDTO struct {
	Total          int    `json:"total"`
	Rectified      int    `json:"rectified"`
	Partial        int    `json:"partial"`
	Pending        int    `json:"pending"`
	Rejected       int    `json:"rejected"`
	CompletionRate int    `json:"completion_rate"`
	State          string `json:"state"`
}

func ToProgressDTO(p form.Progress) ProgressDTO {
	return ProgressDTO{
		Total:          p.Total,
		Rectified:      p.Rectified,
		Partial:        p.Partial,
		Pending:        p.Pending,
		Rejected:       p.Rejected,
		CompletionRate: p.CompletionRate(),
		State:          p.State(),
	}
}

type FormDTO struct {
	ID                       uuid.UUID `json:"id"`
	Kind                     string    `json:"kind"`
	CollectionMode           string    `json:"collection_mode"`
	Title                    string    `json:"title"`
	Description              string    `json:"description"`
	Status                   string    `json:"status"`
	RequireRectificationNote bool      `json:"require_rectification_note"`
	MaxItemsPerAssignee      int       `json:"max_items_per_assignee"`
	MaxPhotosPerField        int       `json:"max_photos_per_field"`
	// DueDays 整改期限天数：问题下发后多少天内完成，0 表示不设期限
	DueDays            int        `json:"due_days"`
	StartDate          *time.Time `json:"start_date"`
	EndDate            *time.Time `json:"end_date"`
	WarnDaysBefore     int        `json:"warn_days_before"`
	UrgentDaysBefore   int        `json:"urgent_days_before"`
	AllowSelfJoin      bool       `json:"allow_self_join"`
	RequireMemberPin   bool       `json:"require_member_pin"`
	ShareToken         string     `json:"share_token"`
	HasPasscode        bool       `json:"has_passcode"`
	ParentProjectID    *uuid.UUID `json:"parent_project_id"`
	ParentProjectTitle string     `json:"parent_project_title,omitempty"`
	CreatedBy          uuid.UUID  `json:"created_by"`
	CreatedAt          time.Time  `json:"created_at"`
	UpdatedAt          time.Time  `json:"updated_at"`
}

func ToFormDTO(f *form.Form) FormDTO {
	return FormDTO{
		ID:                       f.ID,
		Kind:                     string(f.Kind),
		CollectionMode:           string(f.CollectionMode),
		Title:                    f.Title,
		Description:              f.Description,
		Status:                   string(f.Status),
		RequireRectificationNote: f.RequireRectificationNote,
		MaxItemsPerAssignee:      f.MaxItemsPerAssignee,
		MaxPhotosPerField:        f.EffectiveMaxPhotos(),
		DueDays:                  f.DueDays,
		StartDate:                f.StartDate,
		EndDate:                  f.EndDate,
		WarnDaysBefore:           f.WarnDaysBefore,
		UrgentDaysBefore:         f.UrgentDaysBefore,
		AllowSelfJoin:            f.AllowSelfJoin,
		RequireMemberPin:         f.RequireMemberPin,
		ShareToken:               f.ShareToken,
		HasPasscode:              f.HasPasscode(),
		ParentProjectID:          f.ParentProjectID,
		ParentProjectTitle:       f.ParentProjectTitle,
		CreatedBy:                f.CreatedBy,
		CreatedAt:                f.CreatedAt,
		UpdatedAt:                f.UpdatedAt,
	}
}

type FormSummaryDTO struct {
	FormDTO
	AssigneeCount          int         `json:"assignee_count"`
	SubmittedAssigneeCount int         `json:"submitted_assignee_count"`
	UnassignedCount        int         `json:"unassigned_count"`
	Progress               ProgressDTO `json:"progress"`
	LatestSubmittedAt      *time.Time  `json:"latest_submitted_at"`
	// ReviewCount 已提交但管理员尚未确认的问题数
	ReviewCount int `json:"review_count"`
	// AverageProgress 工作子任务进度百分比算术平均（0-100）
	AverageProgress        int `json:"average_progress"`
	OverdueCount           int `json:"overdue_count"`
	RedAlertCount          int `json:"red_alert_count"`
	YellowAlertCount       int `json:"yellow_alert_count"`
	RectificationFormCount int `json:"rectification_form_count"`
}

func ToFormSummaryDTO(s *form.FormSummary) FormSummaryDTO {
	return FormSummaryDTO{
		FormDTO:                ToFormDTO(s.Form),
		AssigneeCount:          s.AssigneeCount,
		SubmittedAssigneeCount: s.SubmittedAssigneeCount,
		UnassignedCount:        s.UnassignedCount,
		Progress:               ToProgressDTO(s.Progress),
		LatestSubmittedAt:      s.LatestSubmittedAt,
		ReviewCount:            s.ReviewCount,
		AverageProgress:        s.AverageProgress,
		OverdueCount:           s.OverdueCount,
		RedAlertCount:          s.RedAlertCount,
		YellowAlertCount:       s.YellowAlertCount,
		RectificationFormCount: s.RectificationFormCount,
	}
}

type ActivityEventDTO struct {
	Kind          string     `json:"kind"`
	IssueID       uuid.UUID  `json:"issue_id"`
	AssigneeID    *uuid.UUID `json:"assignee_id"`
	AssigneeName  string     `json:"assignee_name"`
	AssigneeLabel string     `json:"assignee_label"`
	Title         string     `json:"title"`
	Description   string     `json:"description"`
	Reason        string     `json:"reason,omitempty"`
	OccurredAt    time.Time  `json:"occurred_at"`
}

func ToActivityEventDTO(ev form.ActivityEvent) ActivityEventDTO {
	return ActivityEventDTO{
		Kind:          ev.Kind,
		IssueID:       ev.IssueID,
		AssigneeID:    ev.AssigneeID,
		AssigneeName:  ev.AssigneeName,
		AssigneeLabel: ev.AssigneeLabel,
		Title:         ev.Title,
		Description:   ev.Description,
		Reason:        ev.Reason,
		OccurredAt:    ev.OccurredAt,
	}
}

type DailyProgressRowDTO struct {
	Date                string  `json:"date"`
	CreatedCount        int     `json:"created_count"`
	PartialCount        int     `json:"partial_count"`
	RectifiedCount      int     `json:"rectified_count"`
	NetRectifiedCount   int     `json:"net_rectified_count"`
	RejectedCount       int     `json:"rejected_count"`
	CumulativeTotal     int     `json:"cumulative_total"`
	CumulativeRectified int     `json:"cumulative_rectified"`
	RemainingCount      int     `json:"remaining_count"`
	CompletionRate      int     `json:"completion_rate"`
	CompletionRatePct   float64 `json:"completion_rate_pct"`
}

type DailyPeriodSummaryDTO struct {
	CreatedCount        int `json:"created_count"`
	PartialCount        int `json:"partial_count"`
	RectifiedCount      int `json:"rectified_count"`
	NetRectifiedCount   int `json:"net_rectified_count"`
	RejectedCount       int `json:"rejected_count"`
	ActiveDays          int `json:"active_days"`
	ActiveAssigneeCount int `json:"active_assignee_count"`
}

type DailyFormProgressRowDTO struct {
	Date           string    `json:"date"`
	FormID         uuid.UUID `json:"form_id"`
	FormTitle      string    `json:"form_title"`
	CreatedCount   int       `json:"created_count"`
	PartialCount   int       `json:"partial_count"`
	RectifiedCount int       `json:"rectified_count"`
	RejectedCount  int       `json:"rejected_count"`
}

type DailyAssigneeProgressRowDTO struct {
	Date           string     `json:"date"`
	FormID         uuid.UUID  `json:"form_id"`
	FormTitle      string     `json:"form_title"`
	AssigneeID     *uuid.UUID `json:"assignee_id"`
	AssigneeName   string     `json:"assignee_name"`
	AssigneeLabel  string     `json:"assignee_label"`
	PartialCount   int        `json:"partial_count"`
	RectifiedCount int        `json:"rectified_count"`
	RejectedCount  int        `json:"rejected_count"`
}

// DueStatsDTO 期限与时效：按实时状态统计，不受报表日期区间影响。
type DueStatsDTO struct {
	OverdueCount int `json:"overdue_count"`
	DueSoonCount int `json:"due_soon_count"`
	// AvgRectifyDays 已完全整改问题从下发到提交的平均天数；没有已整改问题时为 null
	AvgRectifyDays *float64 `json:"avg_rectify_days"`
	// OldestOpenAt 仍未完全整改问题里最早的下发时间；全部完成时为 null
	OldestOpenAt *time.Time `json:"oldest_open_at"`
}

func toDueStatsDTO(d form.DueStats) DueStatsDTO {
	return DueStatsDTO{
		OverdueCount:   d.OverdueCount,
		DueSoonCount:   d.DueSoonCount,
		AvgRectifyDays: d.AvgRectifyDays,
		OldestOpenAt:   d.OldestOpenAt,
	}
}

// AssigneeReportRowDTO 责任人实时进度及占总体进度比例汇总。
type AssigneeReportRowDTO struct {
	FormID                 uuid.UUID   `json:"form_id"`
	FormTitle              string      `json:"form_title"`
	AssigneeID             *uuid.UUID  `json:"assignee_id"`
	AssigneeName           string      `json:"assignee_name"`
	AssigneeLabel          string      `json:"assignee_label"`
	Progress               ProgressDTO `json:"progress"`
	CompletionRatePct      float64     `json:"completion_rate_pct"`
	TaskSharePct           float64     `json:"task_share_pct"`
	OverallContributionPct float64     `json:"overall_contribution_pct"`
	CompletedSharePct      float64     `json:"completed_share_pct"`
	PeriodRectified        int         `json:"period_rectified"`
	PeriodPartial          int         `json:"period_partial"`
	PeriodRejected         int         `json:"period_rejected"`
	FirstAssignedAt        *time.Time  `json:"first_assigned_at"`
	FirstSubmittedAt       *time.Time  `json:"first_submitted_at"`
	LatestSubmittedAt      *time.Time  `json:"latest_submitted_at"`
	DueStats               DueStatsDTO `json:"due_stats"`
}

type DailyProgressReportDTO struct {
	From              string                        `json:"from"`
	To                string                        `json:"to"`
	EarliestIssueDate string                        `json:"earliest_issue_date"`
	Overall           ProgressDTO                   `json:"overall"`
	UnassignedCount   int                           `json:"unassigned_count"`
	PeriodSummary     DailyPeriodSummaryDTO         `json:"period_summary"`
	Days              []DailyProgressRowDTO         `json:"days"`
	ByForm            []DailyFormProgressRowDTO     `json:"by_form"`
	ByAssignee        []DailyAssigneeProgressRowDTO `json:"by_assignee"`
	AssigneeSummaries []AssigneeReportRowDTO        `json:"assignee_summaries"`
	DueStats          DueStatsDTO                   `json:"due_stats"`
}

func ToDailyProgressReportDTO(r *form.DailyProgressReport) DailyProgressReportDTO {
	days := make([]DailyProgressRowDTO, 0, len(r.Days))
	for _, d := range r.Days {
		days = append(days, DailyProgressRowDTO{
			Date:                d.Date,
			CreatedCount:        d.CreatedCount,
			PartialCount:        d.PartialCount,
			RectifiedCount:      d.RectifiedCount,
			NetRectifiedCount:   d.NetRectifiedCount,
			RejectedCount:       d.RejectedCount,
			CumulativeTotal:     d.CumulativeTotal,
			CumulativeRectified: d.CumulativeRectified,
			RemainingCount:      d.RemainingCount,
			CompletionRate:      d.CompletionRate,
			CompletionRatePct:   d.CompletionRatePct,
		})
	}
	byForm := make([]DailyFormProgressRowDTO, 0, len(r.ByForm))
	for _, f := range r.ByForm {
		byForm = append(byForm, DailyFormProgressRowDTO{
			Date:           f.Date,
			FormID:         f.FormID,
			FormTitle:      f.FormTitle,
			CreatedCount:   f.CreatedCount,
			PartialCount:   f.PartialCount,
			RectifiedCount: f.RectifiedCount,
			RejectedCount:  f.RejectedCount,
		})
	}
	byAssignee := make([]DailyAssigneeProgressRowDTO, 0, len(r.ByAssignee))
	for _, a := range r.ByAssignee {
		byAssignee = append(byAssignee, DailyAssigneeProgressRowDTO{
			Date:           a.Date,
			FormID:         a.FormID,
			FormTitle:      a.FormTitle,
			AssigneeID:     a.AssigneeID,
			AssigneeName:   a.AssigneeName,
			AssigneeLabel:  a.AssigneeLabel,
			PartialCount:   a.PartialCount,
			RectifiedCount: a.RectifiedCount,
			RejectedCount:  a.RejectedCount,
		})
	}
	summaries := make([]AssigneeReportRowDTO, 0, len(r.AssigneeSummaries))
	for _, s := range r.AssigneeSummaries {
		summaries = append(summaries, AssigneeReportRowDTO{
			FormID:                 s.FormID,
			FormTitle:              s.FormTitle,
			AssigneeID:             s.AssigneeID,
			AssigneeName:           s.AssigneeName,
			AssigneeLabel:          s.AssigneeLabel,
			Progress:               ToProgressDTO(s.Progress),
			CompletionRatePct:      s.CompletionRatePct,
			TaskSharePct:           s.TaskSharePct,
			OverallContributionPct: s.OverallContributionPct,
			CompletedSharePct:      s.CompletedSharePct,
			PeriodRectified:        s.PeriodRectified,
			PeriodPartial:          s.PeriodPartial,
			PeriodRejected:         s.PeriodRejected,
			FirstAssignedAt:        s.FirstAssignedAt,
			FirstSubmittedAt:       s.FirstSubmittedAt,
			LatestSubmittedAt:      s.LatestSubmittedAt,
			DueStats:               toDueStatsDTO(s.DueStats),
		})
	}
	return DailyProgressReportDTO{
		From:              r.From,
		To:                r.To,
		EarliestIssueDate: r.EarliestIssueDate,
		Overall:           ToProgressDTO(r.Overall),
		UnassignedCount:   r.UnassignedCount,
		PeriodSummary: DailyPeriodSummaryDTO{
			CreatedCount:        r.PeriodSummary.CreatedCount,
			PartialCount:        r.PeriodSummary.PartialCount,
			RectifiedCount:      r.PeriodSummary.RectifiedCount,
			NetRectifiedCount:   r.PeriodSummary.NetRectifiedCount,
			RejectedCount:       r.PeriodSummary.RejectedCount,
			ActiveDays:          r.PeriodSummary.ActiveDays,
			ActiveAssigneeCount: r.PeriodSummary.ActiveAssigneeCount,
		},
		Days:              days,
		ByForm:            byForm,
		ByAssignee:        byAssignee,
		AssigneeSummaries: summaries,
		DueStats:          toDueStatsDTO(r.DueStats),
	}
}

type AssigneeDTO struct {
	ID          uuid.UUID  `json:"id"`
	FormID      uuid.UUID  `json:"form_id"`
	UserID      *uuid.UUID `json:"user_id,omitempty"`
	Name        string     `json:"name"`
	Label       string     `json:"label"`
	Phone       string     `json:"phone,omitempty"`
	HasPin      bool       `json:"has_pin"`
	DisplayName string     `json:"display_name"`
	SortOrder   int        `json:"sort_order"`
	CreatedAt   time.Time  `json:"created_at"`
}

func ToAssigneeDTO(a *form.Assignee) AssigneeDTO {
	return AssigneeDTO{
		ID:          a.ID,
		FormID:      a.FormID,
		UserID:      a.UserID,
		Name:        a.Name,
		Label:       a.Label,
		Phone:       a.Phone,
		HasPin:      a.PinCode != "" || len(a.Phone) >= 4,
		DisplayName: a.DisplayName(),
		SortOrder:   a.SortOrder,
		CreatedAt:   a.CreatedAt,
	}
}

type AssigneeProgressDTO struct {
	Assignee          AssigneeDTO `json:"assignee"`
	Progress          ProgressDTO `json:"progress"`
	LatestSubmittedAt *time.Time  `json:"latest_submitted_at"`
}

func ToAssigneeProgressDTO(ap *form.AssigneeProgress) AssigneeProgressDTO {
	return AssigneeProgressDTO{
		Assignee:          ToAssigneeDTO(ap.Assignee),
		Progress:          ToProgressDTO(ap.Progress),
		LatestSubmittedAt: ap.LatestSubmittedAt,
	}
}

type PhotoRefDTO struct {
	MediaID   uuid.UUID `json:"media_id"`
	SortOrder int       `json:"sort_order"`
	Width     int       `json:"width"`
	Height    int       `json:"height"`
	ThumbURL  string    `json:"thumb_url"`
	FullURL   string    `json:"full_url"`
}

func ToPhotoRefDTOs(refs []form.PhotoRef, urlPrefix string) []PhotoRefDTO {
	out := make([]PhotoRefDTO, 0, len(refs))
	for _, ref := range refs {
		out = append(out, PhotoRefDTO{
			MediaID:   ref.MediaID,
			SortOrder: ref.SortOrder,
			Width:     ref.Width,
			Height:    ref.Height,
			ThumbURL:  fmt.Sprintf("%s/%s?variant=thumb", urlPrefix, ref.MediaID.String()),
			FullURL:   fmt.Sprintf("%s/%s?variant=full", urlPrefix, ref.MediaID.String()),
		})
	}
	return out
}

type RectificationDTO struct {
	Note           string     `json:"note"`
	RejectedReason string     `json:"rejected_reason"`
	RejectedAt     *time.Time `json:"rejected_at"`
	SubmittedAt    *time.Time `json:"submitted_at"`
	// ReviewedAt 管理员确认当前这次提交的时间；为 null 且已提交即待复核
	ReviewedAt *time.Time    `json:"reviewed_at"`
	UpdatedAt  time.Time     `json:"updated_at"`
	Photos     []PhotoRefDTO `json:"photos"`
}

type IssueDTO struct {
	ID             uuid.UUID         `json:"id"`
	FormID         uuid.UUID         `json:"form_id"`
	FormTitle      string            `json:"form_title,omitempty"`
	AssigneeID     *uuid.UUID        `json:"assignee_id"`
	AssigneeUserID *uuid.UUID        `json:"assignee_user_id,omitempty"`
	AssigneeName   string            `json:"assignee_name"`
	AssigneeLabel  string            `json:"assignee_label"`
	Title          string            `json:"title"`
	Description    string            `json:"description"`
	Status         string            `json:"status"`
	SortOrder      int               `json:"sort_order"`
	OriginalPhotos []PhotoRefDTO     `json:"original_photos"`
	Rectification  *RectificationDTO `json:"rectification"`
	// DueAt 生效的整改/任务截止期限；null 表示不设期限
	DueAt *time.Time `json:"due_at"`
	// DueOverridden 期限是否单独设置过（延期）
	DueOverridden bool `json:"due_overridden"`
	// StartAt 任务计划开始时间
	StartAt *time.Time `json:"start_at"`
	// CreatedByRole 任务创建者角色：admin / member
	CreatedByRole string `json:"created_by_role"`
	// WarnDaysBefore 单任务独立黄色预警天数；null 表示继承工作默认
	WarnDaysBefore *int `json:"warn_days_before"`
	// UrgentDaysBefore 单任务独立红色预警天数；null 表示继承工作默认
	UrgentDaysBefore *int `json:"urgent_days_before"`
	// EffectiveWarnDays 生效的黄色预警天数
	EffectiveWarnDays int `json:"effective_warn_days"`
	// EffectiveUrgentDays 生效的红色预警天数
	EffectiveUrgentDays int `json:"effective_urgent_days"`
	// ProgressPct 任务完成进度百分比（0-100）
	ProgressPct int       `json:"progress_pct"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

func ToIssueDTO(iss *form.Issue, mediaURLPrefix string) IssueDTO {
	var recDTO *RectificationDTO
	if iss.Rectification != nil {
		recDTO = &RectificationDTO{
			Note:           iss.Rectification.Note,
			RejectedReason: iss.Rectification.RejectedReason,
			RejectedAt:     iss.Rectification.RejectedAt,
			SubmittedAt:    iss.Rectification.SubmittedAt,
			ReviewedAt:     iss.Rectification.ReviewedAt,
			UpdatedAt:      iss.Rectification.UpdatedAt,
			Photos:         ToPhotoRefDTOs(iss.Rectification.Photos, mediaURLPrefix),
		}
	}
	createdRole := iss.CreatedByRole
	if createdRole == "" {
		createdRole = "admin"
	}
	return IssueDTO{
		ID:                  iss.ID,
		FormID:              iss.FormID,
		FormTitle:           iss.FormTitle,
		AssigneeID:          iss.AssigneeID,
		AssigneeUserID:      iss.AssigneeUserID,
		AssigneeName:        iss.AssigneeName,
		AssigneeLabel:       iss.AssigneeLabel,
		Title:               iss.Title,
		Description:         iss.Description,
		Status:              string(iss.Status),
		SortOrder:           iss.SortOrder,
		OriginalPhotos:      ToPhotoRefDTOs(iss.OriginalPhotos, mediaURLPrefix),
		Rectification:       recDTO,
		DueAt:               iss.DueAt,
		DueOverridden:       iss.DueOverridden,
		StartAt:             iss.StartAt,
		CreatedByRole:       createdRole,
		WarnDaysBefore:      iss.WarnDaysBefore,
		UrgentDaysBefore:    iss.UrgentDaysBefore,
		EffectiveWarnDays:   iss.EffectiveWarnDays,
		EffectiveUrgentDays: iss.EffectiveUrgentDays,
		ProgressPct:         iss.ProgressPct,
		CreatedAt:           iss.CreatedAt,
		UpdatedAt:           iss.UpdatedAt,
	}
}

// TaskProgressLogDTO 任务历史进度填报时间线条目。
type TaskProgressLogDTO struct {
	ID              uuid.UUID     `json:"id"`
	FormID          uuid.UUID     `json:"form_id"`
	IssueID         uuid.UUID     `json:"issue_id"`
	AssigneeID      *uuid.UUID    `json:"assignee_id"`
	ActorName       string        `json:"actor_name"`
	PrevProgressPct int           `json:"prev_progress_pct"`
	ProgressPct     int           `json:"progress_pct"`
	Note            string        `json:"note"`
	Photos          []PhotoRefDTO `json:"photos"`
	CreatedAt       time.Time     `json:"created_at"`
}

func ToTaskProgressLogDTO(l *form.TaskProgressLog, mediaURLPrefix string) TaskProgressLogDTO {
	return TaskProgressLogDTO{
		ID:              l.ID,
		FormID:          l.FormID,
		IssueID:         l.IssueID,
		AssigneeID:      l.AssigneeID,
		ActorName:       l.ActorName,
		PrevProgressPct: l.PrevProgressPct,
		ProgressPct:     l.ProgressPct,
		Note:            l.Note,
		Photos:          ToPhotoRefDTOs(l.Photos, mediaURLPrefix),
		CreatedAt:       l.CreatedAt,
	}
}

type MediaDTO struct {
	ID        uuid.UUID `json:"id"`
	FormID    uuid.UUID `json:"form_id"`
	MimeType  string    `json:"mime_type"`
	SizeBytes int64     `json:"size_bytes"`
	Width     int       `json:"width"`
	Height    int       `json:"height"`
	ThumbURL  string    `json:"thumb_url"`
	FullURL   string    `json:"full_url"`
	CreatedAt time.Time `json:"created_at"`
}

func ToMediaDTO(m *media.MediaFile, mediaURLPrefix string) MediaDTO {
	return MediaDTO{
		ID:        m.ID,
		FormID:    m.FormID,
		MimeType:  m.MimeType,
		SizeBytes: m.SizeBytes,
		Width:     m.Width,
		Height:    m.Height,
		ThumbURL:  fmt.Sprintf("%s/%s?variant=thumb", mediaURLPrefix, m.ID.String()),
		FullURL:   fmt.Sprintf("%s/%s?variant=full", mediaURLPrefix, m.ID.String()),
		CreatedAt: m.CreatedAt,
	}
}

type ExportJobDTO struct {
	ID               uuid.UUID        `json:"id"`
	Scope            string           `json:"scope"`
	FormID           *uuid.UUID       `json:"form_id"`
	RequestedBy      uuid.UUID        `json:"requested_by"`
	Filter           exportjob.Filter `json:"filter"`
	Status           string           `json:"status"`
	TotalItems       int              `json:"total_items"`
	ProcessedItems   int              `json:"processed_items"`
	ArchiveSizeBytes int64            `json:"archive_size_bytes"`
	Downloadable     bool             `json:"downloadable"`
	DownloadURL      string           `json:"download_url,omitempty"`
	ErrorMessage     string           `json:"error_message,omitempty"`
	ExpiresAt        *time.Time       `json:"expires_at"`
	CreatedAt        time.Time        `json:"created_at"`
	CompletedAt      *time.Time       `json:"completed_at"`
}

func ToExportJobDTO(job *exportjob.ExportJob) ExportJobDTO {
	scope := job.Scope
	if scope == "" {
		if job.FormID == nil {
			scope = exportjob.ScopeGlobal
		} else {
			scope = exportjob.ScopeForm
		}
	}
	downloadable := job.Status == exportjob.StatusCompleted &&
		job.ArchiveKey != "" &&
		(job.ExpiresAt == nil || job.ExpiresAt.After(time.Now().UTC()))
	downloadURL := ""
	if downloadable {
		if scope == exportjob.ScopeGlobal || job.FormID == nil {
			downloadURL = fmt.Sprintf("/api/v1/admin/exports/%s/download", job.ID.String())
		} else {
			downloadURL = fmt.Sprintf("/api/v1/admin/forms/%s/exports/%s/download", job.FormID.String(), job.ID.String())
		}
	}
	return ExportJobDTO{
		ID:               job.ID,
		Scope:            string(scope),
		FormID:           job.FormID,
		RequestedBy:      job.RequestedBy,
		Filter:           job.Filter,
		Status:           string(job.Status),
		TotalItems:       job.TotalItems,
		ProcessedItems:   job.ProcessedItems,
		ArchiveSizeBytes: job.ArchiveSizeBytes,
		Downloadable:     downloadable,
		DownloadURL:      downloadURL,
		ErrorMessage:     job.ErrorMessage,
		ExpiresAt:        job.ExpiresAt,
		CreatedAt:        job.CreatedAt,
		CompletedAt:      job.CompletedAt,
	}
}

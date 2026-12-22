package form

import (
	"math"
	"time"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/shared"
)

const (
	// DefaultWarnDaysBefore 默认黄色预警提前天数
	DefaultWarnDaysBefore = 5
	// DefaultUrgentDaysBefore 默认红色预警提前天数
	DefaultUrgentDaysBefore = 2
	// MaxAlertDaysBefore 预警提前天数上限
	MaxAlertDaysBefore = 180
)

// DeadlineAlertLevel 截止提醒等级。
type DeadlineAlertLevel string

const (
	AlertLevelCompleted DeadlineAlertLevel = "completed"
	AlertLevelOverdue   DeadlineAlertLevel = "overdue"
	AlertLevelRed       DeadlineAlertLevel = "red"
	AlertLevelYellow    DeadlineAlertLevel = "yellow"
	AlertLevelNormal    DeadlineAlertLevel = "normal"
)

// DeadlineAlert 单个任务的实时截止提醒计算结果。
type DeadlineAlert struct {
	// Level 预警级别（completed / overdue / red / yellow / normal）
	Level DeadlineAlertLevel
	// DaysLeft 距截止日自然日差（负数表示已超期天数，nil 表示无截止日期或已完成）
	DaysLeft *int
}

// TaskProgressLog 追加式任务进度填报日志实体。
type TaskProgressLog struct {
	// ID 日志唯一标识
	ID uuid.UUID
	// FormID 所属工作 ID
	FormID uuid.UUID
	// IssueID 所属任务 ID
	IssueID uuid.UUID
	// AssigneeID 提交对应的成员 ID
	AssigneeID *uuid.UUID
	// SubmittedByUserID 若通过登录账号提交则记录系统用户 ID
	SubmittedByUserID *uuid.UUID
	// ActorName 提交人姓名快照
	ActorName string
	// PrevProgressPct 提交前进度百分比
	PrevProgressPct int
	// ProgressPct 提交后进度百分比（0-100）
	ProgressPct int
	// Note 工作进度说明文字
	Note string
	// Photos 本次填报上传的现场照片列表
	Photos []PhotoRef
	// CreatedAt 提交时间
	CreatedAt time.Time
}

// ValidateAlertThresholds 校验黄/红预警天数不变量：0 <= urgent <= warn <= 180。
func ValidateAlertThresholds(warnDays, urgentDays int) error {
	if warnDays < 0 || warnDays > MaxAlertDaysBefore {
		return shared.Validation("黄色预警天数须在 0 到 180 天之间")
	}
	if urgentDays < 0 || urgentDays > MaxAlertDaysBefore {
		return shared.Validation("红色预警天数须在 0 到 180 天之间")
	}
	if urgentDays > warnDays {
		return shared.Validation("红色预警天数不能大于黄色预警天数")
	}
	return nil
}

// ValidateTaskSchedule 校验任务起止时间不变量：若同时设置起止日期，截止日期不能早于开始日期。
func ValidateTaskSchedule(startAt, dueAt *time.Time) error {
	if startAt != nil && dueAt != nil {
		if calendarDayDiff(*startAt, *dueAt) < 0 {
			return shared.Validation("截止时间不能早于起始时间")
		}
	}
	return nil
}

// ValidateProgressPct 校验进度百分比处于 0-100 区间。
func ValidateProgressPct(pct int) error {
	if pct < 0 || pct > 100 {
		return shared.Validation("任务完成进度百分比须在 0 到 100 之间")
	}
	return nil
}

// StatusForProgress 根据 0-100 进度百分比自动映射任务状态。
func StatusForProgress(pct int) IssueStatus {
	switch {
	case pct >= 100:
		return IssueStatusRectified
	case pct > 0:
		return IssueStatusPartial
	default:
		return IssueStatusPending
	}
}

// ComputeAverageProgress 计算所有子任务进度百分比的算术平均（四舍五入取整）。
func ComputeAverageProgress(pcts []int) int {
	if len(pcts) == 0 {
		return 0
	}
	sum := 0
	for _, p := range pcts {
		if p < 0 {
			p = 0
		} else if p > 100 {
			p = 100
		}
		sum += p
	}
	return int(math.Round(float64(sum) / float64(len(pcts))))
}

// ComputeDeadlineAlert 根据截止日期、完成进度与生效的黄/红预警天数计算当前预警状态。
func ComputeDeadlineAlert(
	dueAt *time.Time,
	progressPct int,
	status IssueStatus,
	warnDays, urgentDays int,
	now time.Time,
) DeadlineAlert {
	if (progressPct >= 100 || status == IssueStatusRectified) && status != IssueStatusRejected {
		return DeadlineAlert{Level: AlertLevelCompleted}
	}
	if dueAt == nil {
		return DeadlineAlert{Level: AlertLevelNormal}
	}
	left := calendarDayDiff(now, *dueAt)
	if left < 0 {
		return DeadlineAlert{Level: AlertLevelOverdue, DaysLeft: &left}
	}
	if left <= urgentDays {
		return DeadlineAlert{Level: AlertLevelRed, DaysLeft: &left}
	}
	if left <= warnDays {
		return DeadlineAlert{Level: AlertLevelYellow, DaysLeft: &left}
	}
	return DeadlineAlert{Level: AlertLevelNormal, DaysLeft: &left}
}

func calendarDayDiff(a, b time.Time) int {
	la := a.In(b.Location())
	da := time.Date(la.Year(), la.Month(), la.Day(), 0, 0, 0, 0, time.UTC)
	db := time.Date(b.Year(), b.Month(), b.Day(), 0, 0, 0, 0, time.UTC)
	return int(math.Round(db.Sub(da).Hours() / 24.0))
}

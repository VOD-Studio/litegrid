package handler

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/form"
)

func TestBuildMemberOverviews(t *testing.T) {
	now := time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC)
	yesterday := now.Add(-24 * time.Hour)
	nextWeek := now.Add(7 * 24 * time.Hour)

	u1 := uuid.New()
	u2 := uuid.New()
	fRect1 := uuid.New()

	members := []*admin.Admin{
		{ID: u1, Username: "lin", DisplayName: "林晨", Department: "前端组", Phone: "13800001111"},
		{ID: u2, Username: "su", DisplayName: "苏晴", Department: "后端组", Phone: "13800002222"},
	}

	tasks := []*form.Issue{
		{
			ID:                  uuid.New(),
			AssigneeUserID:      &u1,
			AssigneeName:        "林晨",
			Status:              form.IssueStatusPartial,
			ProgressPct:         50,
			DueAt:               &yesterday, // overdue -> risk
			EffectiveWarnDays:   5,
			EffectiveUrgentDays: 2,
			UpdatedAt:           now,
		},
		{
			ID:                  uuid.New(),
			AssigneeUserID:      &u1,
			AssigneeName:        "林晨",
			Status:              form.IssueStatusRectified,
			ProgressPct:         100,
			DueAt:               &nextWeek,
			EffectiveWarnDays:   5,
			EffectiveUrgentDays: 2,
			UpdatedAt:           now,
		},
		{
			// 历史按姓名关联（AssigneeUserID == nil）
			ID:                  uuid.New(),
			AssigneeName:        "苏晴",
			Status:              form.IssueStatusRejected,
			ProgressPct:         30,
			EffectiveWarnDays:   5,
			EffectiveUrgentDays: 2,
			UpdatedAt:           yesterday,
		},
	}

	rectIssues := []*form.Issue{
		{ID: uuid.New(), FormID: fRect1, AssigneeUserID: &u1, AssigneeName: "林晨", Status: form.IssueStatusRectified, UpdatedAt: now},
		{ID: uuid.New(), FormID: fRect1, AssigneeUserID: &u1, AssigneeName: "林晨", Status: form.IssueStatusPending, UpdatedAt: now},
	}

	got := buildMemberOverviews(members, tasks, rectIssues, now)
	if len(got) != 2 {
		t.Fatalf("expected 2 overviews, got %d", len(got))
	}

	m1 := got[0]
	if m1.TaskTotal != 2 || m1.TaskCompleted != 1 || m1.TaskInProgress != 1 || m1.TaskRiskCount != 1 {
		t.Fatalf("unexpected m1 task counts: %+v", m1)
	}
	if m1.AverageProgress != 75 {
		t.Fatalf("expected m1 avg progress 75, got %d", m1.AverageProgress)
	}
	if m1.RectTotal != 2 || m1.RectRectified != 1 || m1.RectPending != 1 || m1.RectFormCount != 1 {
		t.Fatalf("unexpected m1 rect counts: %+v", m1)
	}

	m2 := got[1]
	if m2.TaskTotal != 1 || m2.TaskRejected != 1 || m2.TaskRiskCount != 1 || m2.AverageProgress != 30 {
		t.Fatalf("unexpected m2 name-linked counts: %+v", m2)
	}
}

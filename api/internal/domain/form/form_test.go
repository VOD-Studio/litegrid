package form_test

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	appform "litegrid-api/internal/application/form"
	"litegrid-api/internal/domain/form"
)

func TestProgressDerivation(t *testing.T) {
	p0 := form.ComputeProgress(2, 0, 0, 0)
	require.Equal(t, 0, p0.CompletionRate())
	require.Equal(t, "not_started", p0.State())

	p1 := form.ComputeProgress(1, 0, 1, 0)
	require.Equal(t, 50, p1.CompletionRate())
	require.Equal(t, "in_progress", p1.State())

	// 部分整改与被退回项均不计入完成率分子，但状态推进为 in_progress
	pPartial := form.ComputeProgress(1, 2, 1, 0)
	require.Equal(t, 4, pPartial.Total)
	require.Equal(t, 2, pPartial.Partial)
	require.Equal(t, 25, pPartial.CompletionRate())
	require.Equal(t, "in_progress", pPartial.State())

	pRej := form.ComputeProgress(0, 0, 1, 1)
	require.Equal(t, 50, pRej.CompletionRate())
	require.Equal(t, "in_progress", pRej.State())

	pDone := form.ComputeProgress(0, 0, 3, 0)
	require.Equal(t, 100, pDone.CompletionRate())
	require.Equal(t, "completed", pDone.State())
}

func TestContentInvariants(t *testing.T) {
	require.Error(t, form.ValidateIssueContent("  ", "   ", 0))
	require.NoError(t, form.ValidateIssueContent("配电箱门未锁", "", 0))
	require.NoError(t, form.ValidateIssueContent("", "配电箱门未关", 0))
	require.NoError(t, form.ValidateIssueContent("", "", 1))
	require.Error(t, form.ValidateIssueContent("", "超限", 10))

	// 完全整改：必须至少 1 张图
	require.Error(t, form.ValidateRectificationContent("已改", 0, false))
	require.NoError(t, form.ValidateRectificationContent("", 1, false))
	require.Error(t, form.ValidateRectificationContent("   ", 1, true))
	require.NoError(t, form.ValidateRectificationContent("已重新上锁", 2, true))

	// 部分整改：照片与文字说明至少填一项
	require.Error(t, form.ValidateRectification(form.IssueStatusPartial, "  ", 0, false))
	require.NoError(t, form.ValidateRectification(form.IssueStatusPartial, "已先清理一半杂物", 0, true))
	require.NoError(t, form.ValidateRectification(form.IssueStatusPartial, "", 1, true))
	require.Error(t, form.ValidateRectification(form.IssueStatusPartial, "超限", 10, false))
}

func TestParseAssigneeLines(t *testing.T) {
	items := appform.ParseAssigneeLines("张三\n张伟,一车间\n张伟（二车间）\n李四\t质检部\n\n王五(维修组)")
	require.Len(t, items, 5)
	require.Equal(t, "张三", items[0].Name)
	require.Equal(t, "", items[0].Label)
	require.Equal(t, "张伟", items[1].Name)
	require.Equal(t, "一车间", items[1].Label)
	require.Equal(t, "张伟", items[2].Name)
	require.Equal(t, "二车间", items[2].Label)
	require.Equal(t, "李四", items[3].Name)
	require.Equal(t, "质检部", items[3].Label)
	require.Equal(t, "王五", items[4].Name)
	require.Equal(t, "维修组", items[4].Label)
}

func TestAwaitingReview(t *testing.T) {
	now := time.Now()
	submitted := &form.Rectification{SubmittedAt: &now}
	reviewed := &form.Rectification{SubmittedAt: &now, ReviewedAt: &now}

	cases := []struct {
		name string
		iss  form.Issue
		want bool
	}{
		{"完全整改未确认", form.Issue{Status: form.IssueStatusRectified, Rectification: submitted}, true},
		{"部分整改未确认", form.Issue{Status: form.IssueStatusPartial, Rectification: submitted}, true},
		{"已确认", form.Issue{Status: form.IssueStatusRectified, Rectification: reviewed}, false},
		{"已驳回", form.Issue{Status: form.IssueStatusRejected, Rectification: submitted}, false},
		{"未提交", form.Issue{Status: form.IssueStatusPending}, false},
	}
	for _, c := range cases {
		require.Equal(t, c.want, c.iss.AwaitingReview(), c.name)
	}

	require.Error(t, form.CanConfirmReview(form.IssueStatusPending, false), "待整改的问题不应允许确认复核")
	require.NoError(t, form.CanConfirmReview(form.IssueStatusRectified, true))
}

func TestEffectiveDueAt(t *testing.T) {
	created := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)
	require.Nil(t, form.EffectiveDueAt(created, 0, nil), "不设期限时没有期限")

	due := form.EffectiveDueAt(created, 7, nil)
	require.NotNil(t, due)
	require.Equal(t, created.AddDate(0, 0, 7), *due)

	override := created.AddDate(0, 0, 10)
	require.Equal(t, override, *form.EffectiveDueAt(created, 7, &override), "单独设置的期限优先")

	require.Error(t, form.ValidateIssueDueAt(created, created.Add(-time.Hour)))
	require.NoError(t, form.ValidateIssueDueAt(created, created.Add(time.Hour)))
	require.Error(t, form.ValidateDueDays(366))
	require.NoError(t, form.ValidateDueDays(0))
}

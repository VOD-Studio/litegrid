package form_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	appform "litegrid-api/internal/application/form"
	"litegrid-api/internal/domain/form"
)

func TestProgressDerivation(t *testing.T) {
	p0 := form.ComputeProgress(2, 0, 0)
	require.Equal(t, 0, p0.CompletionRate())
	require.Equal(t, "not_started", p0.State())

	p1 := form.ComputeProgress(1, 1, 0)
	require.Equal(t, 50, p1.CompletionRate())
	require.Equal(t, "in_progress", p1.State())

	// 被退回项不计入已完成
	pRej := form.ComputeProgress(0, 1, 1)
	require.Equal(t, 50, pRej.CompletionRate())
	require.Equal(t, "in_progress", pRej.State())

	pDone := form.ComputeProgress(0, 3, 0)
	require.Equal(t, 100, pDone.CompletionRate())
	require.Equal(t, "completed", pDone.State())
}

func TestContentInvariants(t *testing.T) {
	require.Error(t, form.ValidateIssueContent("   ", 0))
	require.NoError(t, form.ValidateIssueContent("配电箱门未关", 0))
	require.NoError(t, form.ValidateIssueContent("", 1))
	require.Error(t, form.ValidateIssueContent("超限", 10))

	require.Error(t, form.ValidateRectificationContent("已改", 0, false))
	require.NoError(t, form.ValidateRectificationContent("", 1, false))
	require.Error(t, form.ValidateRectificationContent("   ", 1, true))
	require.NoError(t, form.ValidateRectificationContent("已重新上锁", 2, true))
}

func TestParseAssigneeLines(t *testing.T) {
	items := appform.ParseAssigneeLines("张三\n张伟,一车间\n张伟（二车间）\n李四\t质检部\n\n王五(维修组)")
	require.Len(t, items, 5)
	require.Equal(t, "张三", items[0].Name)
	require.Equal(t, "", items[0].Label)
	require.Equal(t, "张伟", items[1].Name)
	require.Equal(t, "一车间", items[1].Label)
	require.Equal(t, "二车间", items[2].Label)
	require.Equal(t, "质检部", items[3].Label)
	require.Equal(t, "维修组", items[4].Label)
}

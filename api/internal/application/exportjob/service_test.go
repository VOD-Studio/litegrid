package exportjob

import (
	"testing"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/exportjob"
	"litegrid-api/internal/domain/form"
)

func TestGlobalExportAssigneeAndUnassignedFilter(t *testing.T) {
	a1 := uuid.New()
	a2 := uuid.New()
	f1 := uuid.New()

	issues := []*form.Issue{
		{ID: uuid.New(), FormID: f1, AssigneeID: &a1, Status: form.IssueStatusRectified},
		{ID: uuid.New(), FormID: f1, AssigneeID: &a2, Status: form.IssueStatusPending},
		{ID: uuid.New(), FormID: f1, AssigneeID: nil, Status: form.IssueStatusPartial},
	}

	makeReport := func() *form.DailyProgressReport {
		return &form.DailyProgressReport{
			AssigneeSummaries: []form.AssigneeReportRow{
				{FormID: f1, AssigneeID: &a1, AssigneeName: "张建国"},
				{FormID: f1, AssigneeID: &a2, AssigneeName: "赵敏"},
				{FormID: f1, AssigneeID: nil, AssigneeName: "未指派"},
			},
			ByAssignee: []form.DailyAssigneeProgressRow{
				{FormID: f1, AssigneeID: &a1, AssigneeName: "张建国"},
				{FormID: f1, AssigneeID: &a2, AssigneeName: "赵敏"},
				{FormID: f1, AssigneeID: nil, AssigneeName: "未指派"},
			},
		}
	}

	t.Run("空筛选保留全部问题与责任人", func(t *testing.T) {
		got := filterGlobalIssues(issues, exportjob.Filter{})
		if len(got) != 3 {
			t.Fatalf("expected 3 issues, got %d", len(got))
		}
		rep := makeReport()
		filterDailyReportByAssignees(rep, exportjob.Filter{})
		if len(rep.AssigneeSummaries) != 3 || len(rep.ByAssignee) != 3 {
			t.Fatalf("expected full report rows, got summaries=%d byAssignee=%d", len(rep.AssigneeSummaries), len(rep.ByAssignee))
		}
	})

	t.Run("指定责任人且不包含未指派", func(t *testing.T) {
		f := exportjob.Filter{AssigneeIDs: []uuid.UUID{a1}, IncludeUnassigned: false}
		got := filterGlobalIssues(issues, f)
		if len(got) != 1 || got[0].AssigneeID == nil || *got[0].AssigneeID != a1 {
			t.Fatalf("expected only a1 issue, got %d", len(got))
		}
		rep := makeReport()
		filterDailyReportByAssignees(rep, f)
		if len(rep.AssigneeSummaries) != 1 || rep.AssigneeSummaries[0].AssigneeName != "张建国" {
			t.Fatalf("expected only 张建国 summary, got %+v", rep.AssigneeSummaries)
		}
		if len(rep.ByAssignee) != 1 || rep.ByAssignee[0].AssigneeName != "张建国" {
			t.Fatalf("expected only 张建国 daily row, got %+v", rep.ByAssignee)
		}
	})

	t.Run("指定责任人且包含未指派", func(t *testing.T) {
		f := exportjob.Filter{AssigneeIDs: []uuid.UUID{a1}, IncludeUnassigned: true}
		got := filterGlobalIssues(issues, f)
		if len(got) != 2 {
			t.Fatalf("expected a1 + unassigned (2 issues), got %d", len(got))
		}
		rep := makeReport()
		filterDailyReportByAssignees(rep, f)
		if len(rep.AssigneeSummaries) != 2 {
			t.Fatalf("expected 2 summary rows, got %d", len(rep.AssigneeSummaries))
		}
	})

	t.Run("只导出未指派时忽略责任人列表", func(t *testing.T) {
		f := exportjob.Filter{AssigneeIDs: []uuid.UUID{a1, a2}, IncludeUnassigned: true, UnassignedOnly: true}
		got := filterGlobalIssues(issues, f)
		if len(got) != 1 || !got[0].IsUnassigned() {
			t.Fatalf("expected only unassigned issue, got %d", len(got))
		}
		rep := makeReport()
		filterDailyReportByAssignees(rep, f)
		if len(rep.AssigneeSummaries) != 1 || rep.AssigneeSummaries[0].AssigneeID != nil {
			t.Fatalf("expected only unassigned summary, got %+v", rep.AssigneeSummaries)
		}
		if len(rep.ByAssignee) != 1 || rep.ByAssignee[0].AssigneeID != nil {
			t.Fatalf("expected only unassigned daily row, got %+v", rep.ByAssignee)
		}
	})
}

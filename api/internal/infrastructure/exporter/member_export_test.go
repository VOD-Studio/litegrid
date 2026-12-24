package exporter

import (
	"bytes"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"

	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/form"
)

func TestBuildMemberProgressWorkbook(t *testing.T) {
	now := time.Now().UTC()
	due := now.Add(48 * time.Hour)
	member := &admin.Admin{
		ID:          uuid.New(),
		DisplayName: "林晨",
		Department:  "研发组",
	}
	tasks := []*form.Issue{
		{
			ID:                  uuid.New(),
			Title:               "完成核心甘特图视图",
			Status:              form.IssueStatusPartial,
			ProgressPct:         60,
			CreatedByRole:       "admin",
			StartAt:             &now,
			DueAt:               &due,
			EffectiveWarnDays:   5,
			EffectiveUrgentDays: 2,
		},
		{
			ID:                  uuid.New(),
			Title:               "补充移动端测试",
			Status:              form.IssueStatusRectified,
			ProgressPct:         100,
			CreatedByRole:       "member",
			EffectiveWarnDays:   5,
			EffectiveUrgentDays: 2,
		},
	}
	rectForms := []*form.MemberRectificationForm{
		{
			Form: &form.Form{ID: uuid.New(), Title: "一季度安全验收整改单"},
			Issues: []*form.Issue{
				{
					ID:          uuid.New(),
					Title:       "配电箱缺少警示标识",
					Status:      form.IssueStatusRectified,
					Description: "已张贴标准标识牌",
					Rectification: &form.Rectification{
						Note: "已张贴并拍照留档",
					},
				},
			},
		},
	}

	raw, err := BuildMemberProgressWorkbook(member, tasks, rectForms)
	if err != nil {
		t.Fatalf("BuildMemberProgressWorkbook failed: %v", err)
	}

	wb, err := excelize.OpenReader(bytes.NewReader(raw))
	if err != nil {
		t.Fatalf("open generated xlsx failed: %v", err)
	}
	defer func() { _ = wb.Close() }()

	sheets := wb.GetSheetList()
	if len(sheets) != 2 || sheets[0] != "任务进度明细" || sheets[1] != "整改问题明细" {
		t.Fatalf("unexpected sheets: %v", sheets)
	}
	val, err := wb.GetCellValue("任务进度明细", "B4")
	if err != nil || val != "完成核心甘特图视图" {
		t.Fatalf("expected task title in B4, got %q (err=%v)", val, err)
	}
	rectVal, err := wb.GetCellValue("整改问题明细", "B4")
	if err != nil || rectVal != "一季度安全验收整改单" {
		t.Fatalf("expected rect form title in B4, got %q (err=%v)", rectVal, err)
	}
}

package exporter

import (
	"bytes"
	"fmt"
	"strings"
	"time"

	"github.com/xuri/excelize/v2"

	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/form"
)

// BuildMemberProgressWorkbook 生成单个人员的「任务进度明细」+「整改问题明细」双表 Excel 字节流。
func BuildMemberProgressWorkbook(member *admin.Admin, tasks []*form.Issue, rectForms []*form.MemberRectificationForm) ([]byte, error) {
	wb := excelize.NewFile()
	defer func() { _ = wb.Close() }()

	styles := newWorkbookStyles(wb)

	taskSheet := "任务进度明细"
	_ = wb.SetSheetName(wb.GetSheetName(0), taskSheet)
	fillMemberTasksSheet(wb, taskSheet, member, tasks, styles)

	rectSheet := "整改问题明细"
	_, _ = wb.NewSheet(rectSheet)
	fillMemberRectificationsSheet(wb, rectSheet, member, rectForms, styles)

	var buf bytes.Buffer
	if err := wb.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func fillMemberTasksSheet(wb *excelize.File, sheet string, member *admin.Admin, tasks []*form.Issue, styles workbookStyles) {
	now := time.Now()
	pcts := make([]int, 0, len(tasks))
	for _, t := range tasks {
		pcts = append(pcts, t.ProgressPct)
	}
	avgPct := form.ComputeAverageProgress(pcts)

	dept := strings.TrimSpace(member.Department)
	if dept == "" {
		dept = "未填部门"
	}
	_ = wb.SetCellValue(sheet, "A1", fmt.Sprintf("人员：%s（%s）", member.DisplayName, dept))
	_ = wb.SetCellValue(sheet, "D1", fmt.Sprintf("任务总数：%d 条", len(tasks)))
	_ = wb.SetCellValue(sheet, "F1", fmt.Sprintf("平均完成进度：%d%%", avgPct))
	_ = wb.SetCellStyle(sheet, "A1", "H1", styles.sectionTitle)
	_ = wb.SetRowHeight(sheet, 1, 24)

	headers := []string{"序号", "任务名称", "任务来源", "计划开始", "计划截止", "完成进度", "到期状态", "最新进展说明"}
	for i, h := range headers {
		cell, _ := excelize.CoordinatesToCellName(i+1, 3)
		_ = wb.SetCellValue(sheet, cell, h)
	}
	_ = wb.SetCellStyle(sheet, "A3", "H3", styles.header)
	_ = wb.SetRowHeight(sheet, 3, 22)

	for idx, iss := range tasks {
		row := idx + 4
		startStr := "—"
		if iss.StartAt != nil {
			startStr = iss.StartAt.Format("2006-01-02")
		}
		dueStr := "—"
		if iss.DueAt != nil {
			dueStr = iss.DueAt.Format("2006-01-02")
		}
		sourceLabel := "管理员指派"
		if iss.CreatedByRole == "member" {
			sourceLabel = "本人自建"
		}
		al := form.ComputeDeadlineAlert(iss.DueAt, iss.ProgressPct, iss.Status, iss.EffectiveWarnDays, iss.EffectiveUrgentDays, now)
		latestNote := ""
		if iss.Rectification != nil {
			latestNote = iss.Rectification.Note
		}
		vals := []any{
			idx + 1,
			iss.DisplayTitle(),
			sourceLabel,
			startStr,
			dueStr,
			float64(iss.ProgressPct) / 100.0,
			alertLabelCN(al),
			latestNote,
		}
		for c, v := range vals {
			cell, _ := excelize.CoordinatesToCellName(c+1, row)
			_ = wb.SetCellValue(sheet, cell, v)
		}
		_ = wb.SetCellStyle(sheet, fmt.Sprintf("A%d", row), fmt.Sprintf("H%d", row), styles.cell)
		_ = wb.SetCellStyle(sheet, fmt.Sprintf("F%d", row), fmt.Sprintf("F%d", row), styles.cellPct)
	}

	_ = wb.SetColWidth(sheet, "A", "A", 8)
	_ = wb.SetColWidth(sheet, "B", "B", 36)
	_ = wb.SetColWidth(sheet, "C", "C", 14)
	_ = wb.SetColWidth(sheet, "D", "E", 14)
	_ = wb.SetColWidth(sheet, "F", "F", 12)
	_ = wb.SetColWidth(sheet, "G", "G", 18)
	_ = wb.SetColWidth(sheet, "H", "H", 38)
}

func fillMemberRectificationsSheet(wb *excelize.File, sheet string, member *admin.Admin, rectForms []*form.MemberRectificationForm, styles workbookStyles) {
	total := 0
	rectified := 0
	for _, rf := range rectForms {
		for _, iss := range rf.Issues {
			total++
			if iss.Status == form.IssueStatusRectified {
				rectified++
			}
		}
	}
	rate := 0
	if total > 0 {
		rate = rectified * 100 / total
	}
	_ = wb.SetCellValue(sheet, "A1", fmt.Sprintf("人员：%s · 整改表单汇总", member.DisplayName))
	_ = wb.SetCellValue(sheet, "D1", fmt.Sprintf("整改项：%d / %d（%d%%）", rectified, total, rate))
	_ = wb.SetCellStyle(sheet, "A1", "G1", styles.sectionTitle)
	_ = wb.SetRowHeight(sheet, 1, 24)

	headers := []string{"序号", "整改表单", "问题标题/描述", "当前状态", "整改期限", "整改反馈说明", "驳回原因"}
	for i, h := range headers {
		cell, _ := excelize.CoordinatesToCellName(i+1, 3)
		_ = wb.SetCellValue(sheet, cell, h)
	}
	_ = wb.SetCellStyle(sheet, "A3", "G3", styles.header)
	_ = wb.SetRowHeight(sheet, 3, 22)

	seq := 0
	for _, rf := range rectForms {
		if rf.Form == nil {
			continue
		}
		for _, iss := range rf.Issues {
			seq++
			row := seq + 3
			dueStr := "不限"
			if iss.DueAt != nil {
				dueStr = iss.DueAt.Format("2006-01-02")
			}
			note := ""
			rejectReason := ""
			if iss.Rectification != nil {
				note = iss.Rectification.Note
				rejectReason = iss.Rectification.RejectedReason
			}
			statusCN := rectStatusCN(iss.Status)
			vals := []any{
				seq,
				rf.Form.Title,
				iss.DisplayTitle(),
				statusCN,
				dueStr,
				note,
				rejectReason,
			}
			for c, v := range vals {
				cell, _ := excelize.CoordinatesToCellName(c+1, row)
				_ = wb.SetCellValue(sheet, cell, v)
			}
			_ = wb.SetCellStyle(sheet, fmt.Sprintf("A%d", row), fmt.Sprintf("G%d", row), styles.cell)
		}
	}

	_ = wb.SetColWidth(sheet, "A", "A", 8)
	_ = wb.SetColWidth(sheet, "B", "B", 26)
	_ = wb.SetColWidth(sheet, "C", "C", 34)
	_ = wb.SetColWidth(sheet, "D", "D", 14)
	_ = wb.SetColWidth(sheet, "E", "E", 14)
	_ = wb.SetColWidth(sheet, "F", "F", 34)
	_ = wb.SetColWidth(sheet, "G", "G", 26)
}

func rectStatusCN(st form.IssueStatus) string {
	switch st {
	case form.IssueStatusRectified:
		return "完全整改"
	case form.IssueStatusPartial:
		return "部分整改"
	case form.IssueStatusRejected:
		return "已驳回"
	default:
		return "待整改"
	}
}

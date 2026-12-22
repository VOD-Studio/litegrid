package exporter

import (
	"fmt"
	"time"

	"github.com/xuri/excelize/v2"

	"litegrid-api/internal/domain/form"
)

func fillProjectProgressSheet(wb *excelize.File, sheet string, f *form.Form, issues []*form.Issue, styles workbookStyles) {
	now := time.Now()
	pcts := make([]int, 0, len(issues))
	for _, iss := range issues {
		pcts = append(pcts, iss.ProgressPct)
	}
	avgPct := form.ComputeAverageProgress(pcts)

	_ = wb.SetCellValue(sheet, "A1", fmt.Sprintf("工作名称：%s", f.Title))
	_ = wb.SetCellValue(sheet, "D1", fmt.Sprintf("工作整体进度（算术平均）：%d%%", avgPct))
	_ = wb.SetCellValue(sheet, "G1", fmt.Sprintf("提醒规则：前 %d 天黄 / 前 %d 天红", f.WarnDaysBefore, f.UrgentDaysBefore))
	_ = wb.SetCellStyle(sheet, "A1", "I1", styles.sectionTitle)
	_ = wb.SetRowHeight(sheet, 1, 24)

	headers := []string{"序号", "任务名称", "负责人", "来源", "计划开始", "计划截止", "完成进度", "到期状态", "最新进展说明"}
	for i, h := range headers {
		cell, _ := excelize.CoordinatesToCellName(i+1, 3)
		_ = wb.SetCellValue(sheet, cell, h)
	}
	_ = wb.SetCellStyle(sheet, "A3", "I3", styles.header)
	_ = wb.SetRowHeight(sheet, 3, 22)

	for idx, iss := range issues {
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
			sourceLabel = "成员自建"
		}
		al := form.ComputeDeadlineAlert(iss.DueAt, iss.ProgressPct, iss.Status, iss.EffectiveWarnDays, iss.EffectiveUrgentDays, now)
		alertText := alertLabelCN(al)
		latestNote := ""
		if iss.Rectification != nil {
			latestNote = iss.Rectification.Note
		}
		owner := iss.AssigneeName
		if owner == "" {
			owner = "未指派"
		}

		vals := []any{
			idx + 1,
			iss.DisplayTitle(),
			owner,
			sourceLabel,
			startStr,
			dueStr,
			float64(iss.ProgressPct) / 100.0,
			alertText,
			latestNote,
		}
		for c, v := range vals {
			cell, _ := excelize.CoordinatesToCellName(c+1, row)
			_ = wb.SetCellValue(sheet, cell, v)
		}
		_ = wb.SetCellStyle(sheet, fmt.Sprintf("A%d", row), fmt.Sprintf("I%d", row), styles.cell)
		_ = wb.SetCellStyle(sheet, fmt.Sprintf("G%d", row), fmt.Sprintf("G%d", row), styles.cellPct)
	}

	_ = wb.SetColWidth(sheet, "A", "A", 8)
	_ = wb.SetColWidth(sheet, "B", "B", 34)
	_ = wb.SetColWidth(sheet, "C", "C", 14)
	_ = wb.SetColWidth(sheet, "D", "D", 14)
	_ = wb.SetColWidth(sheet, "E", "F", 14)
	_ = wb.SetColWidth(sheet, "G", "G", 12)
	_ = wb.SetColWidth(sheet, "H", "H", 16)
	_ = wb.SetColWidth(sheet, "I", "I", 36)
}

func alertLabelCN(al form.DeadlineAlert) string {
	switch al.Level {
	case form.AlertLevelCompleted:
		return "已完成"
	case form.AlertLevelOverdue:
		if al.DaysLeft != nil {
			return fmt.Sprintf("已超期 %d 天", -*al.DaysLeft)
		}
		return "已超期"
	case form.AlertLevelRed:
		if al.DaysLeft != nil && *al.DaysLeft == 0 {
			return "红色预警（今日截止）"
		}
		if al.DaysLeft != nil {
			return fmt.Sprintf("红色预警（剩 %d 天）", *al.DaysLeft)
		}
		return "红色预警"
	case form.AlertLevelYellow:
		if al.DaysLeft != nil {
			return fmt.Sprintf("黄色预警（剩 %d 天）", *al.DaysLeft)
		}
		return "黄色预警"
	default:
		if al.DaysLeft != nil {
			return fmt.Sprintf("正常（剩 %d 天）", *al.DaysLeft)
		}
		return "正常"
	}
}

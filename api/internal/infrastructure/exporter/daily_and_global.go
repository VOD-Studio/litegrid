package exporter

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
)

// GlobalBuildInput 跨全部或选定表单全量数据 ZIP 导出的数据快照。
type GlobalBuildInput struct {
	Forms       []*form.FormSummary
	DailyReport *form.DailyProgressReport
	Issues      []*form.Issue
	MediaByID   map[uuid.UUID]*media.MediaFile
}

// BuildDailyReportExcel 生成独立的「每日工作进度表.xlsx」字节流，含每日总览、责任人进度占比汇总、矩阵与原生图表。
func (e *ZipExcelExporter) BuildDailyReportExcel(report *form.DailyProgressReport, includeFormSheet bool) ([]byte, error) {
	wb := excelize.NewFile()
	defer func() { _ = wb.Close() }()

	styles := newWorkbookStyles(wb)

	overviewSheet := "每日进度总览"
	assigneeSummarySheet := "按责任人进度汇总"
	formSheet := "按表单每日进度"
	assigneeDailySheet := "按责任人每日进度"
	matrixSheet := "责任人×日期矩阵"
	chartSheet := "图表总览"

	defaultSheet := wb.GetSheetName(0)
	_ = wb.SetSheetName(defaultSheet, overviewSheet)
	_, _ = wb.NewSheet(assigneeSummarySheet)
	if includeFormSheet {
		_, _ = wb.NewSheet(formSheet)
	}
	_, _ = wb.NewSheet(assigneeDailySheet)
	_, _ = wb.NewSheet(matrixSheet)
	_, _ = wb.NewSheet(chartSheet)

	dailyDataEndRow := fillDailySummarySheet(wb, overviewSheet, report.Days, styles)
	summaryDataEndRow := fillAssigneeSummarySheet(wb, assigneeSummarySheet, report.AssigneeSummaries, includeFormSheet, styles)

	if includeFormSheet {
		fillFormDailySheet(wb, formSheet, report.ByForm, styles)
	}
	fillAssigneeDailySheet(wb, assigneeDailySheet, report.ByAssignee, report.AssigneeSummaries, includeFormSheet, styles)
	fillAssigneeDateMatrixSheet(wb, matrixSheet, report.Days, report.ByAssignee, report.AssigneeSummaries, includeFormSheet, styles)

	overall := report.Overall
	if overall.Total == 0 && len(report.AssigneeSummaries) > 0 {
		overall = sumSummaryProgress(report.AssigneeSummaries)
	}
	fillChartOverviewSheet(wb, chartSheet, chartSheetInput{
		Overall:           overall,
		AssigneeRows:      report.AssigneeSummaries,
		SummarySheet:      assigneeSummarySheet,
		SummaryDataEndRow: summaryDataEndRow,
		SummaryHasFormCol: includeFormSheet,
		DailySheet:        overviewSheet,
		DailyDataEndRow:   dailyDataEndRow,
		HasDaily:          len(report.Days) > 0,
	}, styles)

	var buf bytes.Buffer
	if err := wb.Write(&buf); err != nil {
		return nil, fmt.Errorf("encode daily progress excel: %w", err)
	}
	return buf.Bytes(), nil
}

// BuildGlobalToStorage 打包跨表单全量数据 ZIP（含表单总览、按人进度汇总、全量多图明细、每日进度、推进矩阵、图表总览与高清照片目录）。
func (e *ZipExcelExporter) BuildGlobalToStorage(
	ctx context.Context,
	archiveKey string,
	in GlobalBuildInput,
	onProgress func(processed int),
) (int64, error) {
	tmpFile, err := os.CreateTemp("", "litegrid-global-export-*.zip")
	if err != nil {
		return 0, fmt.Errorf("create global export temp zip: %w", err)
	}
	tmpPath := tmpFile.Name()
	defer func() {
		_ = tmpFile.Close()
		_ = os.Remove(tmpPath)
	}()

	zw := zip.NewWriter(tmpFile)
	wb := excelize.NewFile()
	defer func() { _ = wb.Close() }()

	styles := newWorkbookStyles(wb)

	formsSheet := "表单总览"
	assigneeSummarySheet := "按人进度汇总"
	detailSheet := "全部问题明细"
	dailySheet := "每日进度汇总"
	assigneeDailySheet := "按责任人每日进度"
	matrixSheet := "责任人×日期矩阵"
	chartSheet := "图表总览"

	defaultSheet := wb.GetSheetName(0)
	_ = wb.SetSheetName(defaultSheet, formsSheet)
	_, _ = wb.NewSheet(assigneeSummarySheet)
	_, _ = wb.NewSheet(detailSheet)
	if in.DailyReport != nil {
		_, _ = wb.NewSheet(dailySheet)
		_, _ = wb.NewSheet(assigneeDailySheet)
		_, _ = wb.NewSheet(matrixSheet)
	}
	_, _ = wb.NewSheet(chartSheet)

	// Sheet 1: 表单总览（含任务量占比、占总进度、占已完成比与合计行）
	fillFormsOverviewSheet(wb, formsSheet, in.Forms, styles)

	// Sheet 2: 按人进度汇总
	summaryRows := buildGlobalSummaryRows(in)
	overall := sumSummaryProgress(summaryRows)
	summaryDataEndRow := fillAssigneeSummarySheet(wb, assigneeSummarySheet, summaryRows, true, styles)

	// Sheet 3: 全部问题明细（动态多图缩略图列）
	if err := e.fillIssueDetailSheet(ctx, zw, wb, detailSheet, in.Issues, in.MediaByID, true, styles, onProgress); err != nil {
		return 0, err
	}

	// Sheet 4-6: 每日进度汇总、按责任人每日进度与推进矩阵
	var days []form.DailyProgressRow
	var dailyDataEndRow int
	if in.DailyReport != nil {
		days = in.DailyReport.Days
		dailyDataEndRow = fillDailySummarySheet(wb, dailySheet, days, styles)
		fillAssigneeDailySheet(wb, assigneeDailySheet, in.DailyReport.ByAssignee, summaryRows, true, styles)
		fillAssigneeDateMatrixSheet(wb, matrixSheet, days, in.DailyReport.ByAssignee, summaryRows, true, styles)
	}

	// Sheet 7: 图表总览
	fillChartOverviewSheet(wb, chartSheet, chartSheetInput{
		Overall:           overall,
		AssigneeRows:      summaryRows,
		SummarySheet:      assigneeSummarySheet,
		SummaryDataEndRow: summaryDataEndRow,
		SummaryHasFormCol: true,
		DailySheet:        dailySheet,
		DailyDataEndRow:   dailyDataEndRow,
		HasDaily:          in.DailyReport != nil && len(days) > 0,
	}, styles)

	return e.finalizeZipWorkbook(ctx, archiveKey, tmpFile, zw, wb, "全部表单数据汇总.xlsx")
}

func fillFormsOverviewSheet(wb *excelize.File, sheet string, forms []*form.FormSummary, styles workbookStyles) {
	headers := []string{
		"表单标题", "状态", "责任人数", "未指派数",
		"总问题数", "完全整改", "部分整改", "待整改", "已退回",
		"完成率", "任务量占比", "占总进度", "占已完成比",
		"最近提交时间", "创建时间",
	}
	numCols := map[int]bool{3: true, 4: true, 5: true, 6: true, 7: true, 8: true, 9: true}
	pctCols := map[int]bool{10: true, 11: true, 12: true, 13: true}
	rightCols := mergeBoolMaps(numCols, pctCols)
	writeStyledHeaderRow(wb, sheet, headers, rightCols, styles)

	_ = wb.SetColWidth(sheet, "A", "A", 30)
	_ = wb.SetColWidth(sheet, "B", "B", 10)
	_ = wb.SetColWidth(sheet, "C", "I", 10)
	_ = wb.SetColWidth(sheet, "J", "M", 12)
	_ = wb.SetColWidth(sheet, "N", "O", 20)

	var sumAssignees, sumUnassigned, sumTotal, sumRect, sumPartial, sumPending, sumRejected int
	for _, fs := range forms {
		sumAssignees += fs.AssigneeCount
		sumUnassigned += fs.UnassignedCount
		sumTotal += fs.Progress.Total
		sumRect += fs.Progress.Rectified
		sumPartial += fs.Progress.Partial
		sumPending += fs.Progress.Pending
		sumRejected += fs.Progress.Rejected
	}

	rowIdx := 2
	for _, fs := range forms {
		writeStyledDataRow(wb, sheet, rowIdx, []any{
			fs.Form.Title,
			formStatusCN(fs.Form.Status),
			fs.AssigneeCount,
			fs.UnassignedCount,
			fs.Progress.Total,
			fs.Progress.Rectified,
			fs.Progress.Partial,
			fs.Progress.Pending,
			fs.Progress.Rejected,
			safeRatio(fs.Progress.Rectified, fs.Progress.Total),
			safeRatio(fs.Progress.Total, sumTotal),
			safeRatio(fs.Progress.Rectified, sumTotal),
			safeRatio(fs.Progress.Rectified, sumRect),
			formatOptionalTime(fs.LatestSubmittedAt),
			formatTime(fs.Form.CreatedAt),
		}, numCols, pctCols, styles, 22, false)
		rowIdx++
	}

	if len(forms) > 0 {
		writeStyledDataRow(wb, sheet, rowIdx, []any{
			fmt.Sprintf("合计（%d 个表单）", len(forms)),
			"—",
			sumAssignees,
			sumUnassigned,
			sumTotal,
			sumRect,
			sumPartial,
			sumPending,
			sumRejected,
			safeRatio(sumRect, sumTotal),
			safeRatio(sumTotal, sumTotal),
			safeRatio(sumRect, sumTotal),
			safeRatio(sumRect, sumRect),
			"—",
			"—",
		}, numCols, pctCols, styles, 24, true)
		rowIdx++
	}

	finalizeSheet(wb, sheet, len(headers), rowIdx-1, true)
}

func fillAssigneeSummarySheet(
	wb *excelize.File,
	sheet string,
	rows []form.AssigneeReportRow,
	includeFormCol bool,
	styles workbookStyles,
) (dataEndRow int) {
	headers := make([]string, 0, 18)
	if includeFormCol {
		headers = append(headers, "所属表单")
	}
	headers = append(headers,
		"责任人", "区分标签",
		"总问题数", "完全整改", "部分整改", "待整改", "已退回",
		"个人完成率", "任务量占比", "占总进度", "占已完成比",
		"区间完全整改", "区间部分整改", "区间退回",
		"进度状态", "首次提交时间", "最近提交时间",
	)

	off := 0
	if includeFormCol {
		off = 1
	}
	numCols := map[int]bool{
		off + 3: true, off + 4: true, off + 5: true, off + 6: true, off + 7: true,
		off + 12: true, off + 13: true, off + 14: true,
	}
	pctCols := map[int]bool{
		off + 8: true, off + 9: true, off + 10: true, off + 11: true,
	}
	writeStyledHeaderRow(wb, sheet, headers, mergeBoolMaps(numCols, pctCols), styles)

	setColW := func(col int, w float64) {
		if name, err := excelize.ColumnNumberToName(col); err == nil {
			_ = wb.SetColWidth(sheet, name, name, w)
		}
	}
	if includeFormCol {
		setColW(1, 26)
	}
	setColW(off+1, 16)
	setColW(off+2, 14)
	for c := off + 3; c <= off+7; c++ {
		setColW(c, 10)
	}
	for c := off + 8; c <= off+11; c++ {
		setColW(c, 12)
	}
	for c := off + 12; c <= off+14; c++ {
		setColW(c, 13)
	}
	setColW(off+15, 11)
	setColW(off+16, 20)
	setColW(off+17, 20)

	var sumTotal, sumRect, sumPartial, sumPending, sumRejected int
	var sumPeriodRect, sumPeriodPartial, sumPeriodRej int
	for _, r := range rows {
		sumTotal += r.Progress.Total
		sumRect += r.Progress.Rectified
		sumPartial += r.Progress.Partial
		sumPending += r.Progress.Pending
		sumRejected += r.Progress.Rejected
		sumPeriodRect += r.PeriodRectified
		sumPeriodPartial += r.PeriodPartial
		sumPeriodRej += r.PeriodRejected
	}

	rowIdx := 2
	for _, r := range rows {
		vals := make([]any, 0, len(headers))
		if includeFormCol {
			vals = append(vals, r.FormTitle)
		}
		vals = append(vals,
			r.AssigneeName,
			r.AssigneeLabel,
			r.Progress.Total,
			r.Progress.Rectified,
			r.Progress.Partial,
			r.Progress.Pending,
			r.Progress.Rejected,
			safeRatio(r.Progress.Rectified, r.Progress.Total),
			safeRatio(r.Progress.Total, sumTotal),
			safeRatio(r.Progress.Rectified, sumTotal),
			safeRatio(r.Progress.Rectified, sumRect),
			r.PeriodRectified,
			r.PeriodPartial,
			r.PeriodRejected,
			progressStateCN(r.Progress.State()),
			formatOptionalTime(r.FirstSubmittedAt),
			formatOptionalTime(r.LatestSubmittedAt),
		)
		writeStyledDataRow(wb, sheet, rowIdx, vals, numCols, pctCols, styles, 22, false)
		rowIdx++
	}

	dataEndRow = rowIdx - 1
	if len(rows) > 0 {
		totalVals := make([]any, 0, len(headers))
		if includeFormCol {
			totalVals = append(totalVals, fmt.Sprintf("合计（%d 行）", len(rows)))
			totalVals = append(totalVals, "—", "—")
		} else {
			totalVals = append(totalVals, fmt.Sprintf("合计（%d 项分组）", len(rows)), "—")
		}
		totalVals = append(totalVals,
			sumTotal,
			sumRect,
			sumPartial,
			sumPending,
			sumRejected,
			safeRatio(sumRect, sumTotal),
			safeRatio(sumTotal, sumTotal),
			safeRatio(sumRect, sumTotal),
			safeRatio(sumRect, sumRect),
			sumPeriodRect,
			sumPeriodPartial,
			sumPeriodRej,
			progressStateCN(form.ComputeProgress(sumPending, sumPartial, sumRect, sumRejected).State()),
			"—",
			"—",
		)
		writeStyledDataRow(wb, sheet, rowIdx, totalVals, numCols, pctCols, styles, 24, true)
		rowIdx++
	}

	finalizeSheet(wb, sheet, len(headers), rowIdx-1, true)
	return dataEndRow
}

func fillDailySummarySheet(wb *excelize.File, sheet string, days []form.DailyProgressRow, styles workbookStyles) (dataEndRow int) {
	headers := []string{
		"日期", "当日新增问题", "当日部分整改", "当日完全整改", "当日净达标", "当日退回",
		"累计问题总数", "累计完全整改", "剩余待闭环", "累计完成率", "当日占总进度增量",
	}
	numCols := map[int]bool{2: true, 3: true, 4: true, 5: true, 6: true, 7: true, 8: true, 9: true}
	pctCols := map[int]bool{10: true, 11: true}
	writeStyledHeaderRow(wb, sheet, headers, mergeBoolMaps(numCols, pctCols), styles)

	_ = wb.SetColWidth(sheet, "A", "A", 14)
	_ = wb.SetColWidth(sheet, "B", "I", 13)
	_ = wb.SetColWidth(sheet, "J", "K", 16)

	var sumCreated, sumPartial, sumRect, sumNetRect, sumRej int
	rowIdx := 2
	for _, d := range days {
		remaining := d.RemainingCount
		if remaining == 0 && d.CumulativeTotal > d.CumulativeRectified {
			remaining = d.CumulativeTotal - d.CumulativeRectified
		}
		sumCreated += d.CreatedCount
		sumPartial += d.PartialCount
		sumRect += d.RectifiedCount
		sumNetRect += d.NetRectifiedCount
		sumRej += d.RejectedCount

		writeStyledDataRow(wb, sheet, rowIdx, []any{
			d.Date,
			d.CreatedCount,
			d.PartialCount,
			d.RectifiedCount,
			d.NetRectifiedCount,
			d.RejectedCount,
			d.CumulativeTotal,
			d.CumulativeRectified,
			remaining,
			safeRatio(d.CumulativeRectified, d.CumulativeTotal),
			safeRatio(d.NetRectifiedCount, d.CumulativeTotal),
		}, numCols, pctCols, styles, 22, false)
		rowIdx++
	}

	dataEndRow = rowIdx - 1
	if len(days) > 0 {
		last := days[len(days)-1]
		lastRem := last.CumulativeTotal - last.CumulativeRectified
		if lastRem < 0 {
			lastRem = 0
		}
		writeStyledDataRow(wb, sheet, rowIdx, []any{
			fmt.Sprintf("合计 / 期末（%d 天）", len(days)),
			sumCreated,
			sumPartial,
			sumRect,
			sumNetRect,
			sumRej,
			last.CumulativeTotal,
			last.CumulativeRectified,
			lastRem,
			safeRatio(last.CumulativeRectified, last.CumulativeTotal),
			safeRatio(sumNetRect, last.CumulativeTotal),
		}, numCols, pctCols, styles, 24, true)
		rowIdx++
	}

	finalizeSheet(wb, sheet, len(headers), rowIdx-1, true)
	return dataEndRow
}

func fillFormDailySheet(wb *excelize.File, sheet string, rows []form.DailyFormProgressRow, styles workbookStyles) {
	headers := []string{
		"日期", "表单标题", "当日新增问题", "当日部分整改", "当日完全整改", "当日退回",
	}
	numCols := map[int]bool{3: true, 4: true, 5: true, 6: true}
	writeStyledHeaderRow(wb, sheet, headers, numCols, styles)
	_ = wb.SetColWidth(sheet, "A", "A", 14)
	_ = wb.SetColWidth(sheet, "B", "B", 30)
	_ = wb.SetColWidth(sheet, "C", "F", 14)

	rowIdx := 2
	for _, r := range rows {
		writeStyledDataRow(wb, sheet, rowIdx, []any{
			r.Date, r.FormTitle, r.CreatedCount, r.PartialCount, r.RectifiedCount, r.RejectedCount,
		}, numCols, nil, styles, 22, false)
		rowIdx++
	}
	finalizeSheet(wb, sheet, len(headers), rowIdx-1, true)
}

func fillAssigneeDailySheet(
	wb *excelize.File,
	sheet string,
	rows []form.DailyAssigneeProgressRow,
	summaries []form.AssigneeReportRow,
	includeFormCol bool,
	styles workbookStyles,
) {
	lookupByID, lookupByName := indexSummaryRows(summaries)
	overall := sumSummaryProgress(summaries)

	headers := []string{"日期"}
	if includeFormCol {
		headers = append(headers, "所属表单")
	}
	headers = append(headers,
		"负责人", "区分标签",
		"当日部分整改", "当日完全整改", "当日退回",
		"个人总题数", "当前完全整改", "当前个人完成率", "当前占总进度",
	)
	off := 0
	if includeFormCol {
		off = 1
	}
	numCols := map[int]bool{
		off + 4: true, off + 5: true, off + 6: true, off + 7: true, off + 8: true,
	}
	pctCols := map[int]bool{
		off + 9: true, off + 10: true,
	}
	writeStyledHeaderRow(wb, sheet, headers, mergeBoolMaps(numCols, pctCols), styles)

	_ = wb.SetColWidth(sheet, "A", "A", 14)
	if includeFormCol {
		_ = wb.SetColWidth(sheet, "B", "B", 26)
		_ = wb.SetColWidth(sheet, "C", "D", 15)
		_ = wb.SetColWidth(sheet, "E", "K", 13)
	} else {
		_ = wb.SetColWidth(sheet, "B", "C", 15)
		_ = wb.SetColWidth(sheet, "D", "J", 13)
	}

	rowIdx := 2
	for _, r := range rows {
		snap := findSummaryRow(r.FormID, r.AssigneeID, r.AssigneeName, r.AssigneeLabel, lookupByID, lookupByName)
		vals := make([]any, 0, len(headers))
		vals = append(vals, r.Date)
		if includeFormCol {
			vals = append(vals, r.FormTitle)
		}
		vals = append(vals,
			r.AssigneeName,
			r.AssigneeLabel,
			r.PartialCount,
			r.RectifiedCount,
			r.RejectedCount,
			snap.Progress.Total,
			snap.Progress.Rectified,
			safeRatio(snap.Progress.Rectified, snap.Progress.Total),
			safeRatio(snap.Progress.Rectified, overall.Total),
		)
		writeStyledDataRow(wb, sheet, rowIdx, vals, numCols, pctCols, styles, 22, false)
		rowIdx++
	}
	finalizeSheet(wb, sheet, len(headers), rowIdx-1, true)
}

func fillAssigneeDateMatrixSheet(
	wb *excelize.File,
	sheet string,
	days []form.DailyProgressRow,
	byAssignee []form.DailyAssigneeProgressRow,
	summaries []form.AssigneeReportRow,
	includeFormCol bool,
	styles workbookStyles,
) {
	// 区间超过 31 天时仅保留有动态日期，避免列数过多难以阅读打印
	matrixDates := selectMatrixDates(days, byAssignee)

	headers := make([]string, 0, len(matrixDates)+10)
	if includeFormCol {
		headers = append(headers, "所属表单")
	}
	headers = append(headers, "责任人", "区分标签")
	dateStartCol := len(headers) + 1
	for _, d := range matrixDates {
		if len(d) >= 10 {
			headers = append(headers, d[5:])
		} else {
			headers = append(headers, d)
		}
	}
	trailStartCol := len(headers) + 1
	headers = append(headers, "区间完全整改", "区间部分整改", "区间退回", "当前完成", "总问题数", "个人完成率", "占总进度")

	numCols := make(map[int]bool)
	for i := range matrixDates {
		numCols[dateStartCol+i] = true
	}
	for i := 0; i < 5; i++ {
		numCols[trailStartCol+i] = true
	}
	pctCols := map[int]bool{
		trailStartCol + 5: true,
		trailStartCol + 6: true,
	}
	writeStyledHeaderRow(wb, sheet, headers, mergeBoolMaps(numCols, pctCols), styles)

	setColW := func(col int, w float64) {
		if name, err := excelize.ColumnNumberToName(col); err == nil {
			_ = wb.SetColWidth(sheet, name, name, w)
		}
	}
	col := 1
	if includeFormCol {
		setColW(col, 24)
		col++
	}
	setColW(col, 15)
	setColW(col+1, 13)
	for i := range matrixDates {
		setColW(dateStartCol+i, 8)
	}
	for i := 0; i < 7; i++ {
		setColW(trailStartCol+i, 12)
	}

	type cellKey struct {
		rowKey string
		date   string
	}
	rectByCell := make(map[cellKey]int)
	for _, r := range byAssignee {
		rk := assigneeRowKey(r.FormID, r.AssigneeID, r.AssigneeName, r.AssigneeLabel)
		rectByCell[cellKey{rowKey: rk, date: r.Date}] += r.RectifiedCount
	}

	overall := sumSummaryProgress(summaries)
	dateTotals := make([]int, len(matrixDates))
	var sumPeriodRect, sumPeriodPartial, sumPeriodRej int

	rowIdx := 2
	for _, s := range summaries {
		rk := assigneeRowKey(s.FormID, s.AssigneeID, s.AssigneeName, s.AssigneeLabel)
		vals := make([]any, 0, len(headers))
		if includeFormCol {
			vals = append(vals, s.FormTitle)
		}
		vals = append(vals, s.AssigneeName, s.AssigneeLabel)
		for i, d := range matrixDates {
			cnt := rectByCell[cellKey{rowKey: rk, date: d}]
			if cnt > 0 {
				vals = append(vals, cnt)
				dateTotals[i] += cnt
			} else {
				vals = append(vals, "")
			}
		}
		sumPeriodRect += s.PeriodRectified
		sumPeriodPartial += s.PeriodPartial
		sumPeriodRej += s.PeriodRejected

		vals = append(vals,
			s.PeriodRectified,
			s.PeriodPartial,
			s.PeriodRejected,
			s.Progress.Rectified,
			s.Progress.Total,
			safeRatio(s.Progress.Rectified, s.Progress.Total),
			safeRatio(s.Progress.Rectified, overall.Total),
		)
		writeStyledDataRow(wb, sheet, rowIdx, vals, numCols, pctCols, styles, 22, false)
		rowIdx++
	}

	if len(summaries) > 0 {
		totalVals := make([]any, 0, len(headers))
		if includeFormCol {
			totalVals = append(totalVals, "当日合计", "—", "—")
		} else {
			totalVals = append(totalVals, "当日合计", "—")
		}
		for _, t := range dateTotals {
			if t > 0 {
				totalVals = append(totalVals, t)
			} else {
				totalVals = append(totalVals, 0)
			}
		}
		totalVals = append(totalVals,
			sumPeriodRect,
			sumPeriodPartial,
			sumPeriodRej,
			overall.Rectified,
			overall.Total,
			safeRatio(overall.Rectified, overall.Total),
			safeRatio(overall.Rectified, overall.Total),
		)
		writeStyledDataRow(wb, sheet, rowIdx, totalVals, numCols, pctCols, styles, 24, true)
		rowIdx++
	}

	finalizeSheet(wb, sheet, len(headers), rowIdx-1, false)
}

func selectMatrixDates(days []form.DailyProgressRow, byAssignee []form.DailyAssigneeProgressRow) []string {
	if len(days) <= 31 {
		out := make([]string, 0, len(days))
		for _, d := range days {
			out = append(out, d.Date)
		}
		return out
	}
	active := make(map[string]bool)
	for _, r := range byAssignee {
		if r.RectifiedCount > 0 || r.PartialCount > 0 || r.RejectedCount > 0 {
			active[r.Date] = true
		}
	}
	var out []string
	for _, d := range days {
		if active[d.Date] || d.RectifiedCount > 0 || d.PartialCount > 0 || d.RejectedCount > 0 {
			out = append(out, d.Date)
		}
	}
	if len(out) == 0 && len(days) > 0 {
		start := len(days) - 14
		if start < 0 {
			start = 0
		}
		for _, d := range days[start:] {
			out = append(out, d.Date)
		}
	}
	return out
}

func buildSingleFormSummaryRows(in BuildInput) []form.AssigneeReportRow {
	var formID uuid.UUID
	var formTitle string
	if in.Form != nil {
		formID = in.Form.ID
		formTitle = in.Form.Title
	}
	var reportSummaries []form.AssigneeReportRow
	if in.DailyReport != nil {
		reportSummaries = in.DailyReport.AssigneeSummaries
	}
	byID, byName := indexSummaryRows(reportSummaries)

	rows := make([]form.AssigneeReportRow, 0, len(in.AssigneeProgress)+1)
	for _, ap := range in.AssigneeProgress {
		aid := ap.Assignee.ID
		aidCopy := aid
		snap := findSummaryRow(formID, &aidCopy, ap.Assignee.Name, ap.Assignee.Label, byID, byName)
		firstSub := snap.FirstSubmittedAt
		if firstSub == nil {
			firstSub = ap.LatestSubmittedAt
		}
		rows = append(rows, form.AssigneeReportRow{
			FormID:            formID,
			FormTitle:         formTitle,
			AssigneeID:        &aidCopy,
			AssigneeName:      ap.Assignee.Name,
			AssigneeLabel:     ap.Assignee.Label,
			Progress:          ap.Progress,
			PeriodRectified:   snap.PeriodRectified,
			PeriodPartial:     snap.PeriodPartial,
			PeriodRejected:    snap.PeriodRejected,
			FirstAssignedAt:   snap.FirstAssignedAt,
			FirstSubmittedAt:  firstSub,
			LatestSubmittedAt: ap.LatestSubmittedAt,
		})
	}

	var unPending, unPartial, unRect, unRej int
	var unFirstAssigned, unLatest *time.Time
	for _, iss := range in.Issues {
		if !iss.IsUnassigned() {
			continue
		}
		switch iss.Status {
		case form.IssueStatusRectified:
			unRect++
		case form.IssueStatusPartial:
			unPartial++
		case form.IssueStatusRejected:
			unRej++
		default:
			unPending++
		}
		if unFirstAssigned == nil || iss.CreatedAt.Before(*unFirstAssigned) {
			t := iss.CreatedAt
			unFirstAssigned = &t
		}
		if iss.Rectification != nil && iss.Rectification.SubmittedAt != nil {
			if unLatest == nil || iss.Rectification.SubmittedAt.After(*unLatest) {
				t := *iss.Rectification.SubmittedAt
				unLatest = &t
			}
		}
	}
	if unProg := form.ComputeProgress(unPending, unPartial, unRect, unRej); unProg.Total > 0 {
		snap := findSummaryRow(formID, nil, "未指派", "待认领", byID, byName)
		firstSub := snap.FirstSubmittedAt
		if firstSub == nil {
			firstSub = unLatest
		}
		rows = append(rows, form.AssigneeReportRow{
			FormID:            formID,
			FormTitle:         formTitle,
			AssigneeID:        nil,
			AssigneeName:      "未指派",
			AssigneeLabel:     "待认领",
			Progress:          unProg,
			PeriodRectified:   snap.PeriodRectified,
			PeriodPartial:     snap.PeriodPartial,
			PeriodRejected:    snap.PeriodRejected,
			FirstAssignedAt:   unFirstAssigned,
			FirstSubmittedAt:  firstSub,
			LatestSubmittedAt: unLatest,
		})
	}

	recomputeSummaryShares(rows)
	return rows
}

func buildGlobalSummaryRows(in GlobalBuildInput) []form.AssigneeReportRow {
	if in.DailyReport != nil && len(in.DailyReport.AssigneeSummaries) > 0 {
		out := make([]form.AssigneeReportRow, len(in.DailyReport.AssigneeSummaries))
		copy(out, in.DailyReport.AssigneeSummaries)
		recomputeSummaryShares(out)
		return out
	}

	// DailyReport 缺失时从导出的 Issues 快照兜底聚合按人进度
	type bucket struct {
		row form.AssigneeReportRow
	}
	var order []string
	buckets := make(map[string]*bucket)
	for _, iss := range in.Issues {
		name := iss.AssigneeName
		label := iss.AssigneeLabel
		var aidCopy *uuid.UUID
		if iss.IsUnassigned() || strings.TrimSpace(name) == "" {
			name = "未指派"
			label = "待认领"
		} else {
			v := *iss.AssigneeID
			aidCopy = &v
		}
		k := assigneeRowKey(iss.FormID, aidCopy, name, label)
		b, ok := buckets[k]
		if !ok {
			b = &bucket{row: form.AssigneeReportRow{
				FormID:        iss.FormID,
				FormTitle:     iss.FormTitle,
				AssigneeID:    aidCopy,
				AssigneeName:  name,
				AssigneeLabel: label,
			}}
			buckets[k] = b
			order = append(order, k)
		}
		b.row.Progress.Total++
		switch iss.Status {
		case form.IssueStatusRectified:
			b.row.Progress.Rectified++
		case form.IssueStatusPartial:
			b.row.Progress.Partial++
		case form.IssueStatusRejected:
			b.row.Progress.Rejected++
		default:
			b.row.Progress.Pending++
		}
		if iss.Rectification != nil && iss.Rectification.SubmittedAt != nil {
			t := *iss.Rectification.SubmittedAt
			if b.row.LatestSubmittedAt == nil || t.After(*b.row.LatestSubmittedAt) {
				b.row.LatestSubmittedAt = &t
			}
			if b.row.FirstSubmittedAt == nil || t.Before(*b.row.FirstSubmittedAt) {
				b.row.FirstSubmittedAt = &t
			}
		}
	}
	out := make([]form.AssigneeReportRow, 0, len(order))
	for _, k := range order {
		out = append(out, buckets[k].row)
	}
	recomputeSummaryShares(out)
	return out
}

func recomputeSummaryShares(rows []form.AssigneeReportRow) {
	overall := sumSummaryProgress(rows)
	for i := range rows {
		p := rows[i].Progress
		rows[i].CompletionRatePct = form.RoundPercent(p.Rectified, p.Total)
		rows[i].TaskSharePct = form.RoundPercent(p.Total, overall.Total)
		rows[i].OverallContributionPct = form.RoundPercent(p.Rectified, overall.Total)
		rows[i].CompletedSharePct = form.RoundPercent(p.Rectified, overall.Rectified)
	}
}

func sumSummaryProgress(rows []form.AssigneeReportRow) form.Progress {
	var pending, partial, rectified, rejected int
	for _, r := range rows {
		pending += r.Progress.Pending
		partial += r.Progress.Partial
		rectified += r.Progress.Rectified
		rejected += r.Progress.Rejected
	}
	return form.ComputeProgress(pending, partial, rectified, rejected)
}

func assigneeRowKey(formID uuid.UUID, assigneeID *uuid.UUID, name, label string) string {
	if assigneeID != nil && *assigneeID != uuid.Nil {
		return formID.String() + ":id:" + assigneeID.String()
	}
	if strings.TrimSpace(name) == "" || name == "未指派" {
		return formID.String() + ":unassigned"
	}
	return formID.String() + ":name:" + name + "\x00" + label
}

func indexSummaryRows(rows []form.AssigneeReportRow) (byID map[string]form.AssigneeReportRow, byName map[string]form.AssigneeReportRow) {
	byID = make(map[string]form.AssigneeReportRow, len(rows))
	byName = make(map[string]form.AssigneeReportRow, len(rows))
	for _, r := range rows {
		if r.AssigneeID != nil && *r.AssigneeID != uuid.Nil {
			byID[r.FormID.String()+":"+r.AssigneeID.String()] = r
		}
		if r.AssigneeID == nil {
			byID[r.FormID.String()+":unassigned"] = r
		}
		byName[r.FormID.String()+":"+r.AssigneeName+"\x00"+r.AssigneeLabel] = r
	}
	return byID, byName
}

func findSummaryRow(
	formID uuid.UUID,
	assigneeID *uuid.UUID,
	name, label string,
	byID, byName map[string]form.AssigneeReportRow,
) form.AssigneeReportRow {
	if assigneeID != nil && *assigneeID != uuid.Nil {
		if v, ok := byID[formID.String()+":"+assigneeID.String()]; ok {
			return v
		}
	} else if name == "未指派" || strings.TrimSpace(name) == "" {
		if v, ok := byID[formID.String()+":unassigned"]; ok {
			return v
		}
	}
	if v, ok := byName[formID.String()+":"+name+"\x00"+label]; ok {
		return v
	}
	return form.AssigneeReportRow{}
}

func mergeBoolMaps(a, b map[int]bool) map[int]bool {
	out := make(map[int]bool, len(a)+len(b))
	for k, v := range a {
		if v {
			out[k] = true
		}
	}
	for k, v := range b {
		if v {
			out[k] = true
		}
	}
	return out
}

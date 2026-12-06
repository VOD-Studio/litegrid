package exporter

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"os"
	"strings"

	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
)

// GlobalBuildInput 跨全部或选定表单全量数据 ZIP 导出的数据快照。
type GlobalBuildInput struct {
	Forms       []*form.FormSummary
	DailyReport *form.DailyProgressReport
	Issues      []*form.Issue
	MediaByID   map[uuid.UUID]*media.MediaFile
}

// BuildDailyReportExcel 生成独立的「每日工作进度表.xlsx」字节流（3 个工作表：总览、按表单、按责任人）。
func (e *ZipExcelExporter) BuildDailyReportExcel(report *form.DailyProgressReport, includeFormSheet bool) ([]byte, error) {
	wb := excelize.NewFile()
	defer func() { _ = wb.Close() }()

	headerStyle, cellStyle := newWorkbookStyles(wb)

	overviewSheet := "每日进度总览"
	defaultSheet := wb.GetSheetName(0)
	_ = wb.SetSheetName(defaultSheet, overviewSheet)
	fillDailySummarySheet(wb, overviewSheet, report.Days, headerStyle, cellStyle)

	if includeFormSheet {
		formSheet := "按表单每日进度"
		_, _ = wb.NewSheet(formSheet)
		writeHeaderRow(wb, formSheet, []string{
			"日期", "表单标题", "当日新增问题", "当日部分整改", "当日完全整改", "当日退回",
		}, headerStyle)
		_ = wb.SetColWidth(formSheet, "A", "A", 14)
		_ = wb.SetColWidth(formSheet, "B", "B", 30)
		_ = wb.SetColWidth(formSheet, "C", "F", 14)
		for i, r := range report.ByForm {
			writeDataRow(wb, formSheet, i+2, []any{
				r.Date, r.FormTitle, r.CreatedCount, r.PartialCount, r.RectifiedCount, r.RejectedCount,
			}, cellStyle, 22)
		}
	}

	assigneeSheet := "按责任人每日进度"
	_, _ = wb.NewSheet(assigneeSheet)
	writeHeaderRow(wb, assigneeSheet, []string{
		"日期", "所属表单", "负责人", "区分标签", "当日部分整改", "当日完全整改", "当日退回",
	}, headerStyle)
	_ = wb.SetColWidth(assigneeSheet, "A", "A", 14)
	_ = wb.SetColWidth(assigneeSheet, "B", "B", 28)
	_ = wb.SetColWidth(assigneeSheet, "C", "D", 16)
	_ = wb.SetColWidth(assigneeSheet, "E", "G", 14)
	for i, r := range report.ByAssignee {
		writeDataRow(wb, assigneeSheet, i+2, []any{
			r.Date, r.FormTitle, r.AssigneeName, r.AssigneeLabel, r.PartialCount, r.RectifiedCount, r.RejectedCount,
		}, cellStyle, 22)
	}

	var buf bytes.Buffer
	if err := wb.Write(&buf); err != nil {
		return nil, fmt.Errorf("encode daily progress excel: %w", err)
	}
	return buf.Bytes(), nil
}

func fillDailySummarySheet(wb *excelize.File, sheet string, days []form.DailyProgressRow, headerStyle, cellStyle int) {
	writeHeaderRow(wb, sheet, []string{
		"日期", "当日新增问题", "当日部分整改", "当日完全整改", "当日退回", "累计问题总数", "累计完全整改", "累计完成率",
	}, headerStyle)
	_ = wb.SetColWidth(sheet, "A", "A", 14)
	_ = wb.SetColWidth(sheet, "B", "H", 14)

	for i, d := range days {
		writeDataRow(wb, sheet, i+2, []any{
			d.Date,
			d.CreatedCount,
			d.PartialCount,
			d.RectifiedCount,
			d.RejectedCount,
			d.CumulativeTotal,
			d.CumulativeRectified,
			fmt.Sprintf("%d%%", d.CompletionRate),
		}, cellStyle, 22)
	}
}

// BuildGlobalToStorage 打包跨表单全量数据 ZIP（含表单总览、每日进度、按责任人每日进度、全部问题明细与高清照片目录）。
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

	headerStyle, cellStyle := newWorkbookStyles(wb)

	formsSheet := "表单总览"
	detailSheet := "全部问题明细"
	dailySheet := "每日进度汇总"
	assigneeDailySheet := "按责任人每日进度"

	defaultSheet := wb.GetSheetName(0)
	_ = wb.SetSheetName(defaultSheet, formsSheet)
	_, _ = wb.NewSheet(detailSheet)
	if in.DailyReport != nil {
		_, _ = wb.NewSheet(dailySheet)
		_, _ = wb.NewSheet(assigneeDailySheet)
	}

	// Sheet 1: 表单总览
	writeHeaderRow(wb, formsSheet, []string{
		"表单标题", "状态", "责任人数", "未指派数", "总问题数", "完全整改", "部分整改", "待整改", "已退回", "完成率", "最近提交时间", "创建时间",
	}, headerStyle)
	_ = wb.SetColWidth(formsSheet, "A", "A", 30)
	_ = wb.SetColWidth(formsSheet, "B", "J", 11)
	_ = wb.SetColWidth(formsSheet, "K", "L", 20)
	for i, fs := range in.Forms {
		writeDataRow(wb, formsSheet, i+2, []any{
			fs.Form.Title,
			formStatusCN(fs.Form.Status),
			fs.AssigneeCount,
			fs.UnassignedCount,
			fs.Progress.Total,
			fs.Progress.Rectified,
			fs.Progress.Partial,
			fs.Progress.Pending,
			fs.Progress.Rejected,
			fmt.Sprintf("%d%%", fs.Progress.CompletionRate()),
			formatOptionalTime(fs.LatestSubmittedAt),
			formatTime(fs.Form.CreatedAt),
		}, cellStyle, 22)
	}

	// Sheet 2: 全部问题明细（含所属表单、负责人、标题、内容、照片、整改照片、整改时间）
	writeHeaderRow(wb, detailSheet, []string{
		"序号", "所属表单", "负责人", "区分标签", "状态", "问题标题", "问题内容",
		"整改说明", "退回原因", "整改时间", "创建时间",
		"原图缩略图", "整改图缩略图", "原图路径", "整改图路径",
	}, headerStyle)
	_ = wb.SetColWidth(detailSheet, "A", "A", 8)
	_ = wb.SetColWidth(detailSheet, "B", "B", 26)
	_ = wb.SetColWidth(detailSheet, "C", "D", 15)
	_ = wb.SetColWidth(detailSheet, "E", "E", 12)
	_ = wb.SetColWidth(detailSheet, "F", "F", 22)
	_ = wb.SetColWidth(detailSheet, "G", "I", 28)
	_ = wb.SetColWidth(detailSheet, "J", "K", 20)
	_ = wb.SetColWidth(detailSheet, "L", "M", 20)
	_ = wb.SetColWidth(detailSheet, "N", "O", 40)

	formDirNames := make(map[uuid.UUID]string)
	usedFormDirs := make(map[string]int)
	assigneeDirsByForm := make(map[uuid.UUID]map[uuid.UUID]string)
	usedAssigneeDirsByForm := make(map[uuid.UUID]map[string]int)
	issueDirsByBucket := make(map[string]map[string]int)
	issueSeqByBucket := make(map[string]int)

	for idx, iss := range in.Issues {
		if err := ctx.Err(); err != nil {
			return 0, err
		}

		fDir, ok := formDirNames[iss.FormID]
		if !ok {
			sanitized := shared.SanitizeExportSegment(iss.FormTitle, 28, "未命名表单")
			fDir = shared.UniqueExportName(sanitized, usedFormDirs)
			formDirNames[iss.FormID] = fDir
			assigneeDirsByForm[iss.FormID] = make(map[uuid.UUID]string)
			usedAssigneeDirsByForm[iss.FormID] = make(map[string]int)
		}

		aKey := issueAssigneeKey(iss)
		aDir, ok := assigneeDirsByForm[iss.FormID][aKey]
		if !ok {
			sanitized := shared.SanitizeExportSegment(issueAssigneeDirLabel(iss), 24, "未指派")
			aDir = shared.UniqueExportName(sanitized, usedAssigneeDirsByForm[iss.FormID])
			assigneeDirsByForm[iss.FormID][aKey] = aDir
		}

		bucketKey := iss.FormID.String() + ":" + aKey.String()
		if issueDirsByBucket[bucketKey] == nil {
			issueDirsByBucket[bucketKey] = make(map[string]int)
		}
		issueSeqByBucket[bucketKey]++
		summaryPart := shared.SanitizeExportSegment(iss.DisplayTitle(), 20, "问题")
		iDir := shared.UniqueExportName(fmt.Sprintf("%02d_%s", issueSeqByBucket[bucketKey], summaryPart), issueDirsByBucket[bucketKey])
		baseDir := fmt.Sprintf("photos/%s/%s/%s", fDir, aDir, iDir)

		origPaths, origFirstThumb, err := e.writePhotosToZip(ctx, zw, baseDir, "原图", iss.OriginalPhotos, in.MediaByID)
		if err != nil {
			return 0, err
		}
		recPhotos, recNote, rejReason, submittedText := extractRectificationFields(iss)
		recPaths, recFirstThumb, err := e.writePhotosToZip(ctx, zw, baseDir, "整改", recPhotos, in.MediaByID)
		if err != nil {
			return 0, err
		}

		assigneeName := iss.AssigneeName
		if iss.IsUnassigned() || strings.TrimSpace(assigneeName) == "" {
			assigneeName = "未指派"
		}

		row := idx + 2
		height := 24.0
		if len(origFirstThumb) > 0 || len(recFirstThumb) > 0 {
			height = 84.0
		}
		writeDataRow(wb, detailSheet, row, []any{
			idx + 1,
			iss.FormTitle,
			assigneeName,
			iss.AssigneeLabel,
			issueStatusCN(iss.Status),
			iss.Title,
			iss.Description,
			recNote,
			rejReason,
			submittedText,
			formatTime(iss.CreatedAt),
			"",
			"",
			strings.Join(origPaths, "\n"),
			strings.Join(recPaths, "\n"),
		}, cellStyle, height)

		if len(origFirstThumb) > 0 {
			cell, _ := excelize.CoordinatesToCellName(12, row)
			_ = addThumbPicture(wb, detailSheet, cell, origFirstThumb)
		}
		if len(recFirstThumb) > 0 {
			cell, _ := excelize.CoordinatesToCellName(13, row)
			_ = addThumbPicture(wb, detailSheet, cell, recFirstThumb)
		}

		if onProgress != nil {
			onProgress(idx + 1)
		}
	}

	if in.DailyReport != nil {
		fillDailySummarySheet(wb, dailySheet, in.DailyReport.Days, headerStyle, cellStyle)
		writeHeaderRow(wb, assigneeDailySheet, []string{
			"日期", "所属表单", "负责人", "区分标签", "当日部分整改", "当日完全整改", "当日退回",
		}, headerStyle)
		_ = wb.SetColWidth(assigneeDailySheet, "A", "A", 14)
		_ = wb.SetColWidth(assigneeDailySheet, "B", "B", 28)
		_ = wb.SetColWidth(assigneeDailySheet, "C", "D", 16)
		_ = wb.SetColWidth(assigneeDailySheet, "E", "G", 14)
		for i, r := range in.DailyReport.ByAssignee {
			writeDataRow(wb, assigneeDailySheet, i+2, []any{
				r.Date, r.FormTitle, r.AssigneeName, r.AssigneeLabel, r.PartialCount, r.RectifiedCount, r.RejectedCount,
			}, cellStyle, 22)
		}
	}

	return e.finalizeZipWorkbook(ctx, archiveKey, tmpFile, zw, wb, "全部表单数据汇总.xlsx")
}

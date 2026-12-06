package exporter

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
)

// BuildInput 单表单打包导出所需的数据快照。
type BuildInput struct {
	Form             *form.Form
	AssigneeProgress []*form.AssigneeProgress
	Issues           []*form.Issue
	DailyReport      *form.DailyProgressReport
	MediaByID        map[uuid.UUID]*media.MediaFile
}

// ZipExcelExporter 生成带缩略图的 Excel 与 photos/ 高清目录 ZIP 导出包，以及独立每日工作进度表。
type ZipExcelExporter struct {
	storage media.FileStorage
}

func NewZipExcelExporter(storage media.FileStorage) *ZipExcelExporter {
	return &ZipExcelExporter{storage: storage}
}

func newWorkbookStyles(wb *excelize.File) (headerStyle, cellStyle int) {
	headerStyle, _ = wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "#1F2937"},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"#F3F4F6"}, Pattern: 1},
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "left", WrapText: true},
	})
	cellStyle, _ = wb.NewStyle(&excelize.Style{
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "left", WrapText: true},
	})
	return headerStyle, cellStyle
}

// BuildToStorage 构建单表单 Export Package 并写入 FileStorage，返回文件字节数。
func (e *ZipExcelExporter) BuildToStorage(
	ctx context.Context,
	archiveKey string,
	in BuildInput,
	onProgress func(processed int),
) (int64, error) {
	tmpFile, err := os.CreateTemp("", "litegrid-export-*.zip")
	if err != nil {
		return 0, fmt.Errorf("create export temp zip: %w", err)
	}
	tmpPath := tmpFile.Name()
	defer func() {
		_ = tmpFile.Close()
		_ = os.Remove(tmpPath)
	}()

	zw := zip.NewWriter(tmpFile)

	wb := excelize.NewFile()
	defer func() { _ = wb.Close() }()

	summarySheet := "按人进度汇总"
	detailSheet := "问题整改明细"
	dailySheet := "每日进度汇总"
	defaultSheet := wb.GetSheetName(0)
	_ = wb.SetSheetName(defaultSheet, summarySheet)
	_, _ = wb.NewSheet(detailSheet)
	if in.DailyReport != nil {
		_, _ = wb.NewSheet(dailySheet)
	}

	headerStyle, cellStyle := newWorkbookStyles(wb)

	// Sheet 1: 按人进度汇总（含部分整改列与未指派汇总行）
	summaryHeaders := []string{"责任人", "区分标签", "总问题数", "完全整改", "部分整改", "待整改", "已退回", "完成率", "进度状态", "最近提交时间"}
	writeHeaderRow(wb, summarySheet, summaryHeaders, headerStyle)
	_ = wb.SetColWidth(summarySheet, "A", "B", 18)
	_ = wb.SetColWidth(summarySheet, "C", "H", 11)
	_ = wb.SetColWidth(summarySheet, "I", "I", 13)
	_ = wb.SetColWidth(summarySheet, "J", "J", 22)

	rowIdx := 2
	for _, ap := range in.AssigneeProgress {
		submittedText := formatOptionalTime(ap.LatestSubmittedAt)
		vals := []any{
			ap.Assignee.Name,
			ap.Assignee.Label,
			ap.Progress.Total,
			ap.Progress.Rectified,
			ap.Progress.Partial,
			ap.Progress.Pending,
			ap.Progress.Rejected,
			fmt.Sprintf("%d%%", ap.Progress.CompletionRate()),
			progressStateCN(ap.Progress.State()),
			submittedText,
		}
		writeDataRow(wb, summarySheet, rowIdx, vals, cellStyle, 22)
		rowIdx++
	}

	// 汇总未指派问题行（若有）
	var unPending, unPartial, unRect, unRej int
	var unLatest *time.Time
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
		if iss.Rectification != nil && iss.Rectification.SubmittedAt != nil {
			if unLatest == nil || iss.Rectification.SubmittedAt.After(*unLatest) {
				t := *iss.Rectification.SubmittedAt
				unLatest = &t
			}
		}
	}
	if unProg := form.ComputeProgress(unPending, unPartial, unRect, unRej); unProg.Total > 0 {
		writeDataRow(wb, summarySheet, rowIdx, []any{
			"未指派",
			"待认领",
			unProg.Total,
			unProg.Rectified,
			unProg.Partial,
			unProg.Pending,
			unProg.Rejected,
			fmt.Sprintf("%d%%", unProg.CompletionRate()),
			progressStateCN(unProg.State()),
			formatOptionalTime(unLatest),
		}, cellStyle, 22)
	}

	// Sheet 2: 问题整改明细（含标题、内容、整改时间、原图/整改图缩略图与 ZIP 路径）
	detailHeaders := []string{
		"序号", "负责人", "区分标签", "状态", "问题标题", "问题内容",
		"整改说明", "退回原因", "整改时间", "创建时间",
		"原图缩略图", "整改图缩略图", "原图路径", "整改图路径",
	}
	writeHeaderRow(wb, detailSheet, detailHeaders, headerStyle)
	_ = wb.SetColWidth(detailSheet, "A", "A", 8)
	_ = wb.SetColWidth(detailSheet, "B", "C", 16)
	_ = wb.SetColWidth(detailSheet, "D", "D", 12)
	_ = wb.SetColWidth(detailSheet, "E", "E", 22)
	_ = wb.SetColWidth(detailSheet, "F", "H", 28)
	_ = wb.SetColWidth(detailSheet, "I", "J", 20)
	_ = wb.SetColWidth(detailSheet, "K", "L", 20)
	_ = wb.SetColWidth(detailSheet, "M", "N", 36)

	assigneeDirNames := make(map[uuid.UUID]string)
	usedAssigneeDirs := make(map[string]int)
	issueDirUsedByAssignee := make(map[uuid.UUID]map[string]int)
	issueIndexByAssignee := make(map[uuid.UUID]int)

	for idx, iss := range in.Issues {
		if err := ctx.Err(); err != nil {
			return 0, err
		}

		bucketID := issueAssigneeKey(iss)
		assigneeDir, ok := assigneeDirNames[bucketID]
		if !ok {
			rawName := issueAssigneeDirLabel(iss)
			sanitized := shared.SanitizeExportSegment(rawName, 32, "未指派")
			assigneeDir = shared.UniqueExportName(sanitized, usedAssigneeDirs)
			assigneeDirNames[bucketID] = assigneeDir
			issueDirUsedByAssignee[bucketID] = make(map[string]int)
		}

		issueIndexByAssignee[bucketID]++
		localSeq := issueIndexByAssignee[bucketID]
		summaryPart := shared.SanitizeExportSegment(iss.DisplayTitle(), 20, "问题")
		issueDir := shared.UniqueExportName(fmt.Sprintf("%02d_%s", localSeq, summaryPart), issueDirUsedByAssignee[bucketID])
		baseDir := fmt.Sprintf("photos/%s/%s", assigneeDir, issueDir)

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
		vals := []any{
			idx + 1,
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
		}
		height := 24.0
		if len(origFirstThumb) > 0 || len(recFirstThumb) > 0 {
			height = 84.0
		}
		writeDataRow(wb, detailSheet, row, vals, cellStyle, height)

		if len(origFirstThumb) > 0 {
			cell, _ := excelize.CoordinatesToCellName(11, row)
			_ = addThumbPicture(wb, detailSheet, cell, origFirstThumb)
		}
		if len(recFirstThumb) > 0 {
			cell, _ := excelize.CoordinatesToCellName(12, row)
			_ = addThumbPicture(wb, detailSheet, cell, recFirstThumb)
		}

		if onProgress != nil {
			onProgress(idx + 1)
		}
	}

	// Sheet 3: 每日进度汇总
	if in.DailyReport != nil {
		fillDailySummarySheet(wb, dailySheet, in.DailyReport.Days, headerStyle, cellStyle)
	}

	return e.finalizeZipWorkbook(ctx, archiveKey, tmpFile, zw, wb, "汇总表.xlsx")
}

func (e *ZipExcelExporter) finalizeZipWorkbook(
	ctx context.Context,
	archiveKey string,
	tmpFile *os.File,
	zw *zip.Writer,
	wb *excelize.File,
	xlsxName string,
) (int64, error) {
	var xlsxBuf bytes.Buffer
	if err := wb.Write(&xlsxBuf); err != nil {
		return 0, fmt.Errorf("encode workbook: %w", err)
	}
	xlsxHeader := &zip.FileHeader{
		Name:     xlsxName,
		Method:   zip.Deflate,
		Modified: time.Now(),
	}
	w, err := zw.CreateHeader(xlsxHeader)
	if err != nil {
		return 0, fmt.Errorf("create xlsx entry in zip: %w", err)
	}
	if _, err := w.Write(xlsxBuf.Bytes()); err != nil {
		return 0, fmt.Errorf("write xlsx entry in zip: %w", err)
	}
	if err := zw.Close(); err != nil {
		return 0, fmt.Errorf("finalize zip: %w", err)
	}
	if _, err := tmpFile.Seek(0, io.SeekStart); err != nil {
		return 0, fmt.Errorf("rewind temp zip: %w", err)
	}
	sizeBytes, err := e.storage.Put(ctx, archiveKey, tmpFile)
	if err != nil {
		return 0, fmt.Errorf("store export zip: %w", err)
	}
	return sizeBytes, nil
}

func (e *ZipExcelExporter) writePhotosToZip(
	ctx context.Context,
	zw *zip.Writer,
	baseDir string,
	prefix string,
	refs []form.PhotoRef,
	mediaByID map[uuid.UUID]*media.MediaFile,
) ([]string, []byte, error) {
	var paths []string
	var firstThumb []byte

	for i, ref := range refs {
		mf, ok := mediaByID[ref.MediaID]
		if !ok {
			continue
		}
		ext := extForMime(mf.MimeType, mf.OriginalFilename)
		entryPath := fmt.Sprintf("%s/%s_%d%s", baseDir, prefix, i+1, ext)

		rc, err := e.storage.Open(ctx, mf.StorageKey)
		if err != nil {
			continue
		}
		hdr := &zip.FileHeader{
			Name:     entryPath,
			Method:   zip.Store,
			Modified: mf.CreatedAt,
		}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			_ = rc.Close()
			return nil, nil, fmt.Errorf("create zip photo entry %s: %w", entryPath, err)
		}
		_, copyErr := io.Copy(w, rc)
		_ = rc.Close()
		if copyErr != nil {
			return nil, nil, fmt.Errorf("copy zip photo %s: %w", entryPath, copyErr)
		}
		paths = append(paths, entryPath)

		if i == 0 {
			if trc, err := e.storage.Open(ctx, mf.ThumbnailKey); err == nil {
				thumbBytes, readErr := io.ReadAll(trc)
				_ = trc.Close()
				if readErr == nil && len(thumbBytes) > 0 {
					firstThumb = thumbBytes
				}
			}
		}
	}
	return paths, firstThumb, nil
}

func writeHeaderRow(wb *excelize.File, sheet string, headers []string, style int) {
	for idx, h := range headers {
		cell, _ := excelize.CoordinatesToCellName(idx+1, 1)
		_ = wb.SetCellValue(sheet, cell, h)
	}
	_ = wb.SetRowStyle(sheet, 1, 1, style)
	_ = wb.SetRowHeight(sheet, 1, 24)
}

func writeDataRow(wb *excelize.File, sheet string, row int, vals []any, style int, height float64) {
	for col, v := range vals {
		cell, _ := excelize.CoordinatesToCellName(col+1, row)
		_ = wb.SetCellValue(sheet, cell, v)
	}
	_ = wb.SetRowStyle(sheet, row, row, style)
	_ = wb.SetRowHeight(sheet, row, height)
}

func issueAssigneeKey(iss *form.Issue) uuid.UUID {
	if iss.AssigneeID == nil {
		return uuid.Nil
	}
	return *iss.AssigneeID
}

func issueAssigneeDirLabel(iss *form.Issue) string {
	if iss.IsUnassigned() || strings.TrimSpace(iss.AssigneeName) == "" {
		return "未指派"
	}
	if strings.TrimSpace(iss.AssigneeLabel) != "" {
		return iss.AssigneeName + "_" + iss.AssigneeLabel
	}
	return iss.AssigneeName
}

func extractRectificationFields(iss *form.Issue) (photos []form.PhotoRef, note, rejReason, submittedText string) {
	if iss.Rectification != nil {
		photos = iss.Rectification.Photos
		note = iss.Rectification.Note
		rejReason = iss.Rectification.RejectedReason
		if iss.Rectification.SubmittedAt != nil {
			submittedText = formatTime(*iss.Rectification.SubmittedAt)
		}
	}
	if submittedText == "" {
		submittedText = "—"
	}
	return photos, note, rejReason, submittedText
}

func formatOptionalTime(t *time.Time) string {
	if t == nil {
		return "—"
	}
	return formatTime(*t)
}

func formatTime(t time.Time) string {
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		loc = time.Local
	}
	return t.In(loc).Format("2006-01-02 15:04:05")
}

func addThumbPicture(wb *excelize.File, sheet, cell string, imgBytes []byte) error {
	return wb.AddPictureFromBytes(sheet, cell, &excelize.Picture{
		Extension: ".jpg",
		File:      imgBytes,
		Format: &excelize.GraphicOptions{
			AutoFit:             true,
			AutoFitIgnoreAspect: false,
			LockAspectRatio:     true,
			OffsetX:             4,
			OffsetY:             4,
			Positioning:         "oneCell",
		},
	})
}

func extForMime(mimeType, origName string) string {
	switch strings.ToLower(mimeType) {
	case "image/png":
		return ".png"
	case "image/webp":
		return ".webp"
	case "image/jpeg", "image/jpg":
		return ".jpg"
	}
	if ext := strings.ToLower(filepath.Ext(origName)); ext != "" && len(ext) <= 5 {
		return ext
	}
	return ".jpg"
}

func issueStatusCN(s form.IssueStatus) string {
	switch s {
	case form.IssueStatusRectified:
		return "完全整改"
	case form.IssueStatusPartial:
		return "部分整改"
	case form.IssueStatusRejected:
		return "已退回"
	default:
		return "待整改"
	}
}

func formStatusCN(s form.FormStatus) string {
	switch s {
	case form.FormStatusOpen:
		return "收集中"
	case form.FormStatusClosed:
		return "已关闭"
	default:
		return "草稿"
	}
}

func progressStateCN(state string) string {
	switch state {
	case "completed":
		return "已完成"
	case "in_progress":
		return "进行中"
	default:
		return "未开始"
	}
}

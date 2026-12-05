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

// BuildInput 打包导出所需的数据快照。
type BuildInput struct {
	Form             *form.Form
	AssigneeProgress []*form.AssigneeProgress
	Issues           []*form.Issue
	MediaByID        map[uuid.UUID]*media.MediaFile
}

// ZipExcelExporter 生成包含双工作表带缩略图 汇总表.xlsx 与 photos/ 高清目录的 ZIP 导出包。
type ZipExcelExporter struct {
	storage media.FileStorage
}

func NewZipExcelExporter(storage media.FileStorage) *ZipExcelExporter {
	return &ZipExcelExporter{storage: storage}
}

// BuildToStorage 构建完整 Export Package 并写入 FileStorage，返回存储键与文件字节数。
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

	// 1. 生成双工作表 Excel，同时把每条问题的照片顺序写入 photos/ 目录
	wb := excelize.NewFile()
	defer func() { _ = wb.Close() }()

	summarySheet := "按人进度汇总"
	detailSheet := "问题整改明细"
	defaultSheet := wb.GetSheetName(0)
	_ = wb.SetSheetName(defaultSheet, summarySheet)
	_, _ = wb.NewSheet(detailSheet)

	headerStyle, _ := wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "#1F2937"},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"#F3F4F6"}, Pattern: 1},
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "left", WrapText: true},
	})
	cellStyle, _ := wb.NewStyle(&excelize.Style{
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "left", WrapText: true},
	})

	// Sheet 1: 按人进度汇总
	summaryHeaders := []string{"责任人", "区分标签", "总问题数", "已整改", "待整改", "已退回", "完成率", "进度状态", "最近提交时间"}
	for idx, h := range summaryHeaders {
		cell, _ := excelize.CoordinatesToCellName(idx+1, 1)
		_ = wb.SetCellValue(summarySheet, cell, h)
	}
	_ = wb.SetRowStyle(summarySheet, 1, 1, headerStyle)
	_ = wb.SetRowHeight(summarySheet, 1, 24)
	_ = wb.SetColWidth(summarySheet, "A", "B", 18)
	_ = wb.SetColWidth(summarySheet, "C", "G", 11)
	_ = wb.SetColWidth(summarySheet, "H", "H", 13)
	_ = wb.SetColWidth(summarySheet, "I", "I", 22)

	for i, ap := range in.AssigneeProgress {
		row := i + 2
		submittedText := "—"
		if ap.LatestSubmittedAt != nil {
			submittedText = ap.LatestSubmittedAt.Local().Format("2006-01-02 15:04:05")
		}
		vals := []any{
			ap.Assignee.Name,
			ap.Assignee.Label,
			ap.Progress.Total,
			ap.Progress.Rectified,
			ap.Progress.Pending,
			ap.Progress.Rejected,
			fmt.Sprintf("%d%%", ap.Progress.CompletionRate()),
			progressStateCN(ap.Progress.State()),
			submittedText,
		}
		for col, v := range vals {
			cell, _ := excelize.CoordinatesToCellName(col+1, row)
			_ = wb.SetCellValue(summarySheet, cell, v)
		}
		_ = wb.SetRowStyle(summarySheet, row, row, cellStyle)
		_ = wb.SetRowHeight(summarySheet, row, 22)
	}

	// Sheet 2: 问题整改明细（含原图与整改图缩略图 + 对应 ZIP 路径）
	detailHeaders := []string{
		"序号", "责任人", "区分标签", "状态", "问题描述",
		"整改说明", "退回原因", "提交时间",
		"原图缩略图", "整改图缩略图", "原图路径", "整改图路径",
	}
	for idx, h := range detailHeaders {
		cell, _ := excelize.CoordinatesToCellName(idx+1, 1)
		_ = wb.SetCellValue(detailSheet, cell, h)
	}
	_ = wb.SetRowStyle(detailSheet, 1, 1, headerStyle)
	_ = wb.SetRowHeight(detailSheet, 1, 24)
	_ = wb.SetColWidth(detailSheet, "A", "A", 8)
	_ = wb.SetColWidth(detailSheet, "B", "C", 16)
	_ = wb.SetColWidth(detailSheet, "D", "D", 11)
	_ = wb.SetColWidth(detailSheet, "E", "G", 28)
	_ = wb.SetColWidth(detailSheet, "H", "H", 20)
	_ = wb.SetColWidth(detailSheet, "I", "J", 20)
	_ = wb.SetColWidth(detailSheet, "K", "L", 34)

	assigneeDirNames := make(map[uuid.UUID]string)
	usedAssigneeDirs := make(map[string]int)
	issueDirUsedByAssignee := make(map[uuid.UUID]map[string]int)
	issueIndexByAssignee := make(map[uuid.UUID]int)

	for idx, iss := range in.Issues {
		if err := ctx.Err(); err != nil {
			return 0, err
		}

		// 稳定无冲突的责任人目录名
		assigneeDir, ok := assigneeDirNames[iss.AssigneeID]
		if !ok {
			rawName := iss.AssigneeName
			if strings.TrimSpace(iss.AssigneeLabel) != "" {
				rawName = iss.AssigneeName + "_" + iss.AssigneeLabel
			}
			sanitized := shared.SanitizeExportSegment(rawName, 32, "未命名责任人")
			assigneeDir = shared.UniqueExportName(sanitized, usedAssigneeDirs)
			assigneeDirNames[iss.AssigneeID] = assigneeDir
			issueDirUsedByAssignee[iss.AssigneeID] = make(map[string]int)
		}

		issueIndexByAssignee[iss.AssigneeID]++
		localSeq := issueIndexByAssignee[iss.AssigneeID]
		summaryPart := shared.SanitizeExportSegment(iss.Description, 20, "问题")
		issueDir := shared.UniqueExportName(fmt.Sprintf("%02d_%s", localSeq, summaryPart), issueDirUsedByAssignee[iss.AssigneeID])
		baseDir := fmt.Sprintf("photos/%s/%s", assigneeDir, issueDir)

		origPaths, origFirstThumb, err := e.writePhotosToZip(ctx, zw, baseDir, "原图", iss.OriginalPhotos, in.MediaByID)
		if err != nil {
			return 0, err
		}

		var recPhotos []form.PhotoRef
		var recNote, rejReason, submittedText string
		if iss.Rectification != nil {
			recPhotos = iss.Rectification.Photos
			recNote = iss.Rectification.Note
			rejReason = iss.Rectification.RejectedReason
			if iss.Rectification.SubmittedAt != nil {
				submittedText = iss.Rectification.SubmittedAt.Local().Format("2006-01-02 15:04:05")
			}
		}
		if submittedText == "" {
			submittedText = "—"
		}

		recPaths, recFirstThumb, err := e.writePhotosToZip(ctx, zw, baseDir, "整改", recPhotos, in.MediaByID)
		if err != nil {
			return 0, err
		}

		row := idx + 2
		vals := []any{
			idx + 1,
			iss.AssigneeName,
			iss.AssigneeLabel,
			issueStatusCN(iss.Status),
			iss.Description,
			recNote,
			rejReason,
			submittedText,
			"",
			"",
			strings.Join(origPaths, "\n"),
			strings.Join(recPaths, "\n"),
		}
		for col, v := range vals {
			cell, _ := excelize.CoordinatesToCellName(col+1, row)
			_ = wb.SetCellValue(detailSheet, cell, v)
		}
		_ = wb.SetRowStyle(detailSheet, row, row, cellStyle)

		hasThumb := false
		if len(origFirstThumb) > 0 {
			hasThumb = true
			cell, _ := excelize.CoordinatesToCellName(9, row)
			_ = addThumbPicture(wb, detailSheet, cell, origFirstThumb)
		}
		if len(recFirstThumb) > 0 {
			hasThumb = true
			cell, _ := excelize.CoordinatesToCellName(10, row)
			_ = addThumbPicture(wb, detailSheet, cell, recFirstThumb)
		}
		if hasThumb {
			_ = wb.SetRowHeight(detailSheet, row, 84)
		} else {
			_ = wb.SetRowHeight(detailSheet, row, 24)
		}

		if onProgress != nil {
			onProgress(idx + 1)
		}
	}

	// 将 汇总表.xlsx 写入 ZIP 根目录
	var xlsxBuf bytes.Buffer
	if err := wb.Write(&xlsxBuf); err != nil {
		return 0, fmt.Errorf("encode workbook: %w", err)
	}
	xlsxHeader := &zip.FileHeader{
		Name:     "汇总表.xlsx",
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
		// JPEG/WebP 照片已压缩，采用 Store 避免重复耗 CPU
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

		// 首张缩略图用于嵌入 Excel 单元格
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
		return "已整改"
	case form.IssueStatusRejected:
		return "已退回"
	default:
		return "待整改"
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

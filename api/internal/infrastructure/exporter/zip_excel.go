package exporter

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"math"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"
	"github.com/xuri/excelize/v2"
	_ "golang.org/x/image/webp"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
)

const (
	issueDirMaxRunes = 48
	thumbColWidth    = 18.0
	thumbRowHeight   = 88.0
)

// BuildInput 单表单打包导出所需的数据快照。
type BuildInput struct {
	Form             *form.Form
	AssigneeProgress []*form.AssigneeProgress
	Issues           []*form.Issue
	DailyReport      *form.DailyProgressReport
	MediaByID        map[uuid.UUID]*media.MediaFile
}

// ZipExcelExporter 生成带全量缩略图与原生图表的 Excel、photos/ 高清目录 ZIP 导出包，以及独立每日工作进度表。
type ZipExcelExporter struct {
	storage media.FileStorage
}

// NewZipExcelExporter 创建基于 FileStorage 的 ZIP/Excel 导出器。
func NewZipExcelExporter(storage media.FileStorage) *ZipExcelExporter {
	return &ZipExcelExporter{storage: storage}
}

type workbookStyles struct {
	header       int
	headerNum    int
	cell         int
	cellNum      int
	cellPct      int
	total        int
	totalNum     int
	totalPct     int
	sectionTitle int
}

func newWorkbookStyles(wb *excelize.File) workbookStyles {
	thinBorder := []excelize.Border{
		{Type: "left", Color: "#E5E7EB", Style: 1},
		{Type: "right", Color: "#E5E7EB", Style: 1},
		{Type: "top", Color: "#E5E7EB", Style: 1},
		{Type: "bottom", Color: "#E5E7EB", Style: 1},
	}
	headerBorder := []excelize.Border{
		{Type: "left", Color: "#D1D5DB", Style: 1},
		{Type: "right", Color: "#D1D5DB", Style: 1},
		{Type: "top", Color: "#D1D5DB", Style: 1},
		{Type: "bottom", Color: "#9CA3AF", Style: 2},
	}
	totalBorder := []excelize.Border{
		{Type: "left", Color: "#CBD5E1", Style: 1},
		{Type: "right", Color: "#CBD5E1", Style: 1},
		{Type: "top", Color: "#64748B", Style: 2},
		{Type: "bottom", Color: "#64748B", Style: 2},
	}
	pctFmt := "0.0%"

	header, _ := wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "#111827", Size: 10},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"#F3F4F6"}, Pattern: 1},
		Border:    headerBorder,
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "left", WrapText: true},
	})
	headerNum, _ := wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "#111827", Size: 10},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"#F3F4F6"}, Pattern: 1},
		Border:    headerBorder,
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "right", WrapText: true},
	})
	cell, _ := wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Color: "#1F2937", Size: 10},
		Border:    thinBorder,
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "left", WrapText: true},
	})
	cellNum, _ := wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Color: "#1F2937", Size: 10},
		Border:    thinBorder,
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "right"},
	})
	cellPct, _ := wb.NewStyle(&excelize.Style{
		Font:         &excelize.Font{Color: "#1F2937", Size: 10},
		Border:       thinBorder,
		CustomNumFmt: &pctFmt,
		Alignment:    &excelize.Alignment{Vertical: "center", Horizontal: "right"},
	})
	total, _ := wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "#0F172A", Size: 10},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"#EFF6FF"}, Pattern: 1},
		Border:    totalBorder,
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "left", WrapText: true},
	})
	totalNum, _ := wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "#0F172A", Size: 10},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"#EFF6FF"}, Pattern: 1},
		Border:    totalBorder,
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "right"},
	})
	totalPct, _ := wb.NewStyle(&excelize.Style{
		Font:         &excelize.Font{Bold: true, Color: "#0F172A", Size: 10},
		Fill:         excelize.Fill{Type: "pattern", Color: []string{"#EFF6FF"}, Pattern: 1},
		Border:       totalBorder,
		CustomNumFmt: &pctFmt,
		Alignment:    &excelize.Alignment{Vertical: "center", Horizontal: "right"},
	})
	sectionTitle, _ := wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "#0F172A", Size: 11},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"#E2E8F0"}, Pattern: 1},
		Alignment: &excelize.Alignment{Vertical: "center", Horizontal: "left"},
	})

	return workbookStyles{
		header:       header,
		headerNum:    headerNum,
		cell:         cell,
		cellNum:      cellNum,
		cellPct:      cellPct,
		total:        total,
		totalNum:     totalNum,
		totalPct:     totalPct,
		sectionTitle: sectionTitle,
	}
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
	assigneeDailySheet := "按责任人每日进度"
	matrixSheet := "责任人×日期矩阵"
	chartSheet := "图表总览"

	defaultSheet := wb.GetSheetName(0)
	_ = wb.SetSheetName(defaultSheet, summarySheet)
	_, _ = wb.NewSheet(detailSheet)
	if in.DailyReport != nil {
		_, _ = wb.NewSheet(dailySheet)
		_, _ = wb.NewSheet(assigneeDailySheet)
		_, _ = wb.NewSheet(matrixSheet)
	}
	_, _ = wb.NewSheet(chartSheet)

	styles := newWorkbookStyles(wb)

	if in.Form != nil && in.Form.Kind == form.FormKindProject {
		projSheet := "项目任务进度表"
		_, _ = wb.NewSheet(projSheet)
		fillProjectProgressSheet(wb, projSheet, in.Form, in.Issues, styles)
	}

	// Sheet 1: 按人进度汇总（含 4 项占比、区间活跃与合计行）
	summaryRows := buildSingleFormSummaryRows(in)
	overall := sumSummaryProgress(summaryRows)
	summaryDataEndRow := fillAssigneeSummarySheet(wb, summarySheet, summaryRows, false, styles)

	// Sheet 2: 问题整改明细（动态展开全部原图/整改图缩略图列，补齐标题回退与完整高清目录）
	if err := e.fillIssueDetailSheet(ctx, zw, wb, detailSheet, in.Issues, in.MediaByID, false, styles, onProgress); err != nil {
		return 0, err
	}

	// Sheet 3-5: 每日进度、按责任人每日进度与推进矩阵
	var days []form.DailyProgressRow
	var dailyDataEndRow int
	if in.DailyReport != nil {
		days = in.DailyReport.Days
		dailyDataEndRow = fillDailySummarySheet(wb, dailySheet, days, styles)
		fillAssigneeDailySheet(wb, assigneeDailySheet, in.DailyReport.ByAssignee, summaryRows, false, styles)
		fillAssigneeDateMatrixSheet(wb, matrixSheet, days, in.DailyReport.ByAssignee, summaryRows, false, styles)
	}

	// Sheet 6: 图表总览（原生 Excel 环形图 / 饼图 / 柱状图 / 折线图 / 横向条形图）
	fillChartOverviewSheet(wb, chartSheet, chartSheetInput{
		Overall:           overall,
		AssigneeRows:      summaryRows,
		SummarySheet:      summarySheet,
		SummaryDataEndRow: summaryDataEndRow,
		SummaryHasFormCol: false,
		DailySheet:        dailySheet,
		DailyDataEndRow:   dailyDataEndRow,
		HasDaily:          in.DailyReport != nil && len(days) > 0,
	}, styles)

	return e.finalizeZipWorkbook(ctx, archiveKey, tmpFile, zw, wb, "汇总表.xlsx")
}

func (e *ZipExcelExporter) fillIssueDetailSheet(
	ctx context.Context,
	zw *zip.Writer,
	wb *excelize.File,
	sheet string,
	issues []*form.Issue,
	mediaByID map[uuid.UUID]*media.MediaFile,
	includeFormCol bool,
	styles workbookStyles,
	onProgress func(processed int),
) error {
	maxOrigCols, maxRecCols := computeMaxPhotoCols(issues)

	headers := make([]string, 0, 16+maxOrigCols+maxRecCols)
	headers = append(headers, "序号")
	if includeFormCol {
		headers = append(headers, "所属表单")
	}
	headers = append(headers,
		"负责人", "区分标签", "状态", "问题标题", "问题内容",
		"整改说明", "退回原因", "整改时间", "创建时间",
	)
	origColStart := len(headers) + 1
	if maxOrigCols == 1 {
		headers = append(headers, "原图缩略图")
	} else {
		for i := 1; i <= maxOrigCols; i++ {
			headers = append(headers, fmt.Sprintf("原图 %d", i))
		}
	}
	recColStart := len(headers) + 1
	if maxRecCols == 1 {
		headers = append(headers, "整改图缩略图")
	} else {
		for i := 1; i <= maxRecCols; i++ {
			headers = append(headers, fmt.Sprintf("整改图 %d", i))
		}
	}
	origCountCol := len(headers) + 1
	recCountCol := origCountCol + 1
	headers = append(headers, "原图数", "整改图数", "原图路径", "整改图路径")

	numCols := map[int]bool{
		1:            true,
		origCountCol: true,
		recCountCol:  true,
	}
	writeStyledHeaderRow(wb, sheet, headers, numCols, styles)

	// 逐列设置清晰合理的宽度，保证中文内容与嵌图不拥挤
	setColW := func(col int, width float64) {
		name, err := excelize.ColumnNumberToName(col)
		if err == nil {
			_ = wb.SetColWidth(sheet, name, name, width)
		}
	}
	c := 1
	setColW(c, 7) // 序号
	c++
	if includeFormCol {
		setColW(c, 26) // 所属表单
		c++
	}
	setColW(c, 15)   // 负责人
	setColW(c+1, 14) // 区分标签
	setColW(c+2, 11) // 状态
	setColW(c+3, 26) // 问题标题
	setColW(c+4, 34) // 问题内容
	setColW(c+5, 28) // 整改说明
	setColW(c+6, 24) // 退回原因
	setColW(c+7, 20) // 整改时间
	setColW(c+8, 20) // 创建时间
	for i := 0; i < maxOrigCols; i++ {
		setColW(origColStart+i, thumbColWidth)
	}
	for i := 0; i < maxRecCols; i++ {
		setColW(recColStart+i, thumbColWidth)
	}
	setColW(origCountCol, 9)
	setColW(recCountCol, 9)
	setColW(recCountCol+1, 38)
	setColW(recCountCol+2, 38)

	formDirNames := make(map[uuid.UUID]string)
	usedFormDirs := make(map[string]int)
	assigneeDirsByForm := make(map[uuid.UUID]map[uuid.UUID]string)
	usedAssigneeDirsByForm := make(map[uuid.UUID]map[string]int)
	issueDirsByBucket := make(map[string]map[string]int)
	issueSeqByBucket := make(map[string]int)

	for idx, iss := range issues {
		if err := ctx.Err(); err != nil {
			return err
		}

		bucketID := issueAssigneeKey(iss)
		if assigneeDirsByForm[iss.FormID] == nil {
			assigneeDirsByForm[iss.FormID] = make(map[uuid.UUID]string)
			usedAssigneeDirsByForm[iss.FormID] = make(map[string]int)
		}
		aDir, ok := assigneeDirsByForm[iss.FormID][bucketID]
		if !ok {
			sanitized := shared.SanitizeExportSegment(issueAssigneeDirLabel(iss), 32, "未指派")
			aDir = shared.UniqueExportName(sanitized, usedAssigneeDirsByForm[iss.FormID])
			assigneeDirsByForm[iss.FormID][bucketID] = aDir
		}

		bucketKey := iss.FormID.String() + ":" + bucketID.String()
		if issueDirsByBucket[bucketKey] == nil {
			issueDirsByBucket[bucketKey] = make(map[string]int)
		}
		issueSeqByBucket[bucketKey]++
		summaryPart := shared.SanitizeExportSegment(iss.DisplayTitle(), issueDirMaxRunes, "问题")
		issueDir := shared.UniqueExportName(
			fmt.Sprintf("%02d_%s", issueSeqByBucket[bucketKey], summaryPart),
			issueDirsByBucket[bucketKey],
		)

		var baseDir string
		if includeFormCol {
			fDir, fOk := formDirNames[iss.FormID]
			if !fOk {
				sanitized := shared.SanitizeExportSegment(iss.FormTitle, 32, "未命名表单")
				fDir = shared.UniqueExportName(sanitized, usedFormDirs)
				formDirNames[iss.FormID] = fDir
			}
			baseDir = fmt.Sprintf("photos/%s/%s/%s", fDir, aDir, issueDir)
		} else {
			baseDir = fmt.Sprintf("photos/%s/%s", aDir, issueDir)
		}

		origPaths, origThumbs, err := e.writePhotosToZip(ctx, zw, baseDir, "原图", iss.OriginalPhotos, mediaByID)
		if err != nil {
			return err
		}

		recPhotos, recNote, rejReason, submittedText := extractRectificationFields(iss)
		recPaths, recThumbs, err := e.writePhotosToZip(ctx, zw, baseDir, "整改", recPhotos, mediaByID)
		if err != nil {
			return err
		}

		assigneeName := iss.AssigneeName
		if iss.IsUnassigned() || strings.TrimSpace(assigneeName) == "" {
			assigneeName = "未指派"
		}
		titleText := strings.TrimSpace(iss.Title)
		if titleText == "" {
			titleText = iss.DisplayTitle()
		}
		origPathText := strings.Join(origPaths, "\n")
		recPathText := strings.Join(recPaths, "\n")

		row := idx + 2
		vals := make([]any, 0, len(headers))
		vals = append(vals, idx+1)
		if includeFormCol {
			vals = append(vals, iss.FormTitle)
		}
		vals = append(vals,
			assigneeName,
			iss.AssigneeLabel,
			issueStatusCN(iss.Status),
			titleText,
			iss.Description,
			recNote,
			rejReason,
			submittedText,
			formatTime(iss.CreatedAt),
		)
		for i := 0; i < maxOrigCols; i++ {
			vals = append(vals, "")
		}
		for i := 0; i < maxRecCols; i++ {
			vals = append(vals, "")
		}
		vals = append(vals, len(origPaths), len(recPaths), origPathText, recPathText)

		height := estimateRowHeight(
			[]textColSpec{
				{text: titleText, width: 24},
				{text: iss.Description, width: 32},
				{text: recNote, width: 26},
				{text: rejReason, width: 22},
				{text: origPathText, width: 36},
				{text: recPathText, width: 36},
			},
			len(origThumbs) > 0 || len(recThumbs) > 0,
		)
		writeStyledDataRow(wb, sheet, row, vals, numCols, nil, styles, height, false)

		for i, thumb := range origThumbs {
			if i >= maxOrigCols || len(thumb) == 0 {
				continue
			}
			cell, _ := excelize.CoordinatesToCellName(origColStart+i, row)
			if picErr := addThumbPicture(wb, sheet, cell, thumb); picErr != nil {
				log.Warn().Err(picErr).Str("sheet", sheet).Str("cell", cell).Msg("嵌入原图缩略图失败")
			}
		}
		for i, thumb := range recThumbs {
			if i >= maxRecCols || len(thumb) == 0 {
				continue
			}
			cell, _ := excelize.CoordinatesToCellName(recColStart+i, row)
			if picErr := addThumbPicture(wb, sheet, cell, thumb); picErr != nil {
				log.Warn().Err(picErr).Str("sheet", sheet).Str("cell", cell).Msg("嵌入整改图缩略图失败")
			}
		}

		if onProgress != nil {
			onProgress(idx + 1)
		}
	}

	finalizeSheet(wb, sheet, len(headers), len(issues)+1, true)
	return nil
}

func computeMaxPhotoCols(issues []*form.Issue) (maxOrig, maxRec int) {
	maxOrig, maxRec = 1, 1
	for _, iss := range issues {
		if n := len(iss.OriginalPhotos); n > maxOrig {
			maxOrig = n
		}
		if iss.Rectification != nil {
			if n := len(iss.Rectification.Photos); n > maxRec {
				maxRec = n
			}
		}
	}
	return maxOrig, maxRec
}

type textColSpec struct {
	text  string
	width int
}

func estimateRowHeight(specs []textColSpec, hasThumb bool) float64 {
	maxLines := 1
	for _, s := range specs {
		if s.text == "" || s.width <= 0 {
			continue
		}
		lines := 0
		for _, seg := range strings.Split(s.text, "\n") {
			displayCols := 0
			for _, r := range seg {
				if utf8.RuneLen(r) > 1 {
					displayCols += 2
				} else {
					displayCols++
				}
			}
			if displayCols == 0 {
				lines++
			} else {
				lines += int(math.Ceil(float64(displayCols) / float64(s.width)))
			}
		}
		if lines > maxLines {
			maxLines = lines
		}
	}
	h := math.Max(24.0, float64(maxLines)*15.0+10.0)
	if h > 220.0 {
		h = 220.0
	}
	if hasThumb && h < thumbRowHeight {
		h = thumbRowHeight
	}
	return h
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
) ([]string, [][]byte, error) {
	var paths []string
	var thumbs [][]byte

	seq := 0
	for _, ref := range refs {
		mf, ok := mediaByID[ref.MediaID]
		if !ok {
			continue
		}
		rc, err := e.storage.Open(ctx, mf.StorageKey)
		if err != nil {
			log.Warn().Err(err).Str("media_id", ref.MediaID.String()).Str("key", mf.StorageKey).Msg("打开导出照片失败，已跳过")
			continue
		}
		seq++
		ext := extForMime(mf.MimeType, mf.OriginalFilename)
		entryPath := fmt.Sprintf("%s/%s_%d%s", baseDir, prefix, seq, ext)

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

		var thumbBytes []byte
		if mf.ThumbnailKey != "" {
			if trc, tErr := e.storage.Open(ctx, mf.ThumbnailKey); tErr == nil {
				b, readErr := io.ReadAll(trc)
				_ = trc.Close()
				if readErr == nil && len(b) > 0 {
					thumbBytes = b
				}
			}
		}
		// 缩略图缺失时回退读取归档原图，避免 Excel 出现空白图格
		if len(thumbBytes) == 0 {
			if frc, fErr := e.storage.Open(ctx, mf.StorageKey); fErr == nil {
				b, readErr := io.ReadAll(frc)
				_ = frc.Close()
				if readErr == nil && len(b) > 0 {
					thumbBytes = b
				}
			}
		}
		thumbs = append(thumbs, thumbBytes)
	}
	return paths, thumbs, nil
}

func writeStyledHeaderRow(wb *excelize.File, sheet string, headers []string, rightCols map[int]bool, styles workbookStyles) {
	for idx, h := range headers {
		col := idx + 1
		cell, _ := excelize.CoordinatesToCellName(col, 1)
		_ = wb.SetCellValue(sheet, cell, h)
		st := styles.header
		if rightCols[col] {
			st = styles.headerNum
		}
		_ = wb.SetCellStyle(sheet, cell, cell, st)
	}
	_ = wb.SetRowHeight(sheet, 1, 28)
}

func writeStyledDataRow(
	wb *excelize.File,
	sheet string,
	row int,
	vals []any,
	numCols map[int]bool,
	pctCols map[int]bool,
	styles workbookStyles,
	height float64,
	isTotal bool,
) {
	for idx, v := range vals {
		col := idx + 1
		cell, _ := excelize.CoordinatesToCellName(col, row)
		_ = wb.SetCellValue(sheet, cell, v)
		var st int
		switch {
		case isTotal && pctCols[col]:
			st = styles.totalPct
		case isTotal && numCols[col]:
			st = styles.totalNum
		case isTotal:
			st = styles.total
		case pctCols[col]:
			st = styles.cellPct
		case numCols[col]:
			st = styles.cellNum
		default:
			st = styles.cell
		}
		_ = wb.SetCellStyle(sheet, cell, cell, st)
	}
	_ = wb.SetRowHeight(sheet, row, height)
}

func finalizeSheet(wb *excelize.File, sheet string, colCount, rowCount int, autoFilter bool) {
	if colCount < 1 {
		colCount = 1
	}
	if rowCount < 1 {
		rowCount = 1
	}
	lastCell, err := excelize.CoordinatesToCellName(colCount, rowCount)
	if err == nil {
		// 显式写入准确 worksheet dimension，避免部分表格预览器读取默认 A1 而只显示首行
		_ = wb.SetSheetDimension(sheet, "A1:"+lastCell)
		if autoFilter && rowCount >= 2 {
			_ = wb.AutoFilter(sheet, "A1:"+lastCell, nil)
		}
	}
	_ = wb.SetPanes(sheet, &excelize.Panes{
		Freeze:      true,
		YSplit:      1,
		TopLeftCell: "A2",
		ActivePane:  "bottomLeft",
	})
}

func safeRatio(num, den int) float64 {
	if den <= 0 || num <= 0 {
		return 0
	}
	return float64(num) / float64(den)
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
		loc = time.FixedZone("CST", 8*3600)
	}
	return t.In(loc).Format("2006-01-02 15:04:05")
}

func detectImageExt(imgBytes []byte) string {
	_, format, err := image.DecodeConfig(bytes.NewReader(imgBytes))
	if err != nil {
		return ".jpg"
	}
	switch strings.ToLower(format) {
	case "png":
		return ".png"
	case "gif":
		return ".gif"
	case "webp":
		return ".webp"
	default:
		return ".jpg"
	}
}

func addThumbPicture(wb *excelize.File, sheet, cell string, imgBytes []byte) error {
	return wb.AddPictureFromBytes(sheet, cell, &excelize.Picture{
		Extension: detectImageExt(imgBytes),
		File:      imgBytes,
		Format: &excelize.GraphicOptions{
			AutoFit:             true,
			AutoFitIgnoreAspect: false,
			LockAspectRatio:     true,
			ScaleX:              0.90,
			ScaleY:              0.90,
			OffsetX:             4,
			OffsetY:             4,
			Positioning:         "twoCell",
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

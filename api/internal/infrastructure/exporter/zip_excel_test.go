package exporter_test

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/xml"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"github.com/xuri/excelize/v2"

	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/infrastructure/exporter"
	"litegrid-api/internal/infrastructure/storage"
)

func encodeTestJPEG(t *testing.T, w, h int, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, c)
		}
	}
	var buf bytes.Buffer
	require.NoError(t, jpeg.Encode(&buf, img, &jpeg.Options{Quality: 80}))
	return buf.Bytes()
}

func encodeTestPNG(t *testing.T, w, h int, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, c)
		}
	}
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return buf.Bytes()
}

func readZipBytes(t *testing.T, st *storage.LocalStorage, key string) []byte {
	t.Helper()
	rc, err := st.Open(context.Background(), key)
	require.NoError(t, err)
	defer func() { _ = rc.Close() }()
	data, err := io.ReadAll(rc)
	require.NoError(t, err)
	return data
}

func TestBuildToStorageMultiIssueMultiPhotoAndCharts(t *testing.T) {
	st, err := storage.NewLocalStorage(t.TempDir())
	require.NoError(t, err)
	exp := exporter.NewZipExcelExporter(st)
	ctx := context.Background()

	formID := uuid.New()
	a1ID := uuid.New()
	a2ID := uuid.New()
	now := time.Date(2026, 12, 8, 15, 22, 0, 0, time.UTC)
	day1 := time.Date(2026, 12, 5, 9, 0, 0, 0, time.UTC)

	mediaByID := make(map[uuid.UUID]*media.MediaFile)
	putMedia := func(fullBytes, thumbBytes []byte, mime, name string) uuid.UUID {
		id := uuid.New()
		sk := "media/" + id.String() + "_" + name
		_, putErr := st.Put(ctx, sk, bytes.NewReader(fullBytes))
		require.NoError(t, putErr)
		tk := ""
		if len(thumbBytes) > 0 {
			tk = "thumbs/" + id.String() + "_thumb.jpg"
			_, putErr = st.Put(ctx, tk, bytes.NewReader(thumbBytes))
			require.NoError(t, putErr)
		}
		mediaByID[id] = &media.MediaFile{
			ID:               id,
			FormID:           formID,
			StorageKey:       sk,
			ThumbnailKey:     tk,
			OriginalFilename: name,
			MimeType:         mime,
			CreatedAt:        now,
		}
		return id
	}

	orig1 := putMedia(encodeTestJPEG(t, 400, 300, color.RGBA{220, 40, 40, 255}), encodeTestJPEG(t, 200, 150, color.RGBA{220, 40, 40, 255}), "image/jpeg", "o1.jpg")
	orig2 := putMedia(encodeTestJPEG(t, 300, 400, color.RGBA{40, 120, 220, 255}), encodeTestJPEG(t, 150, 200, color.RGBA{40, 120, 220, 255}), "image/jpeg", "o2.jpg")
	orig3 := putMedia(encodeTestPNG(t, 320, 240, color.RGBA{180, 90, 220, 255}), nil, "image/png", "o3.png") // 无缩略图回退原图 PNG
	rec1 := putMedia(encodeTestJPEG(t, 400, 300, color.RGBA{16, 185, 129, 255}), encodeTestJPEG(t, 200, 150, color.RGBA{16, 185, 129, 255}), "image/jpeg", "r1.jpg")
	rec2 := putMedia(encodeTestJPEG(t, 400, 300, color.RGBA{34, 197, 94, 255}), encodeTestJPEG(t, 200, 150, color.RGBA{34, 197, 94, 255}), "image/jpeg", "r2.jpg")

	// 模拟第 1 张原图文件在磁盘缺失，验证第 2 张图仍能补位写入并嵌入 Excel
	missingID := uuid.New()
	mediaByID[missingID] = &media.MediaFile{
		ID:           missingID,
		FormID:       formID,
		StorageKey:   "media/does-not-exist.jpg",
		ThumbnailKey: "thumbs/does-not-exist.jpg",
		MimeType:     "image/jpeg",
		CreatedAt:    now,
	}

	longDesc := "王丙灿-灰水未纳入管网，厕所化粪池第三格未接入管网需要整体改造"
	in := exporter.BuildInput{
		Form: &form.Form{ID: formID, Title: "农村污水排查整改"},
		AssigneeProgress: []*form.AssigneeProgress{
			{
				Assignee:          &form.Assignee{ID: a1ID, FormID: formID, Name: "鲁安", Label: "东片区"},
				Progress:          form.ComputeProgress(0, 1, 1, 0),
				LatestSubmittedAt: &now,
			},
			{
				Assignee: &form.Assignee{ID: a2ID, FormID: formID, Name: "周伟", Label: "西片区"},
				Progress: form.ComputeProgress(1, 0, 0, 0),
			},
		},
		Issues: []*form.Issue{
			{
				ID:             uuid.New(),
				FormID:         formID,
				AssigneeID:     &a1ID,
				AssigneeName:   "鲁安",
				AssigneeLabel:  "东片区",
				Title:          "", // 模拟 v2 之前的存量问题（无 title）
				Description:    longDesc,
				Status:         form.IssueStatusRectified,
				OriginalPhotos: []form.PhotoRef{{MediaID: orig1}, {MediaID: orig2}, {MediaID: orig3}},
				Rectification: &form.Rectification{
					Note:        "已接入主管网并回填",
					SubmittedAt: &now,
					Photos:      []form.PhotoRef{{MediaID: rec1}, {MediaID: rec2}},
				},
				CreatedAt: day1,
			},
			{
				ID:             uuid.New(),
				FormID:         formID,
				AssigneeID:     &a1ID,
				AssigneeName:   "鲁安",
				AssigneeLabel:  "东片区",
				Title:          "张家爱-灰水未纳入管网",
				Description:    "厨房排水直排明沟",
				Status:         form.IssueStatusPartial,
				OriginalPhotos: []form.PhotoRef{{MediaID: missingID}, {MediaID: orig1}},
				Rectification: &form.Rectification{
					Note:        "管材已进场",
					SubmittedAt: &now,
				},
				CreatedAt: day1,
			},
			{
				ID:            uuid.New(),
				FormID:        formID,
				AssigneeID:    &a2ID,
				AssigneeName:  "周伟",
				AssigneeLabel: "西片区",
				Title:         "井盖破损",
				Description:   "村口主干道检查井",
				Status:        form.IssueStatusPending,
				CreatedAt:     day1,
			},
			{
				ID:          uuid.New(),
				FormID:      formID,
				AssigneeID:  nil,
				Title:       "公共沟渠淤堵",
				Description: "待认领清理",
				Status:      form.IssueStatusPending,
				CreatedAt:   day1,
			},
		},
		DailyReport: &form.DailyProgressReport{
			From:    "2026-12-05",
			To:      "2026-12-08",
			Overall: form.ComputeProgress(2, 1, 1, 0),
			Days: []form.DailyProgressRow{
				{Date: "2026-12-05", CreatedCount: 4, CumulativeTotal: 4, RemainingCount: 4},
				{Date: "2026-12-06", CumulativeTotal: 4, RemainingCount: 4},
				{Date: "2026-12-07", PartialCount: 1, CumulativeTotal: 4, RemainingCount: 4},
				{Date: "2026-12-08", RectifiedCount: 1, NetRectifiedCount: 1, CumulativeTotal: 4, CumulativeRectified: 1, RemainingCount: 3, CompletionRate: 25, CompletionRatePct: 25},
			},
			ByAssignee: []form.DailyAssigneeProgressRow{
				{Date: "2026-12-08", FormID: formID, FormTitle: "农村污水排查整改", AssigneeID: &a1ID, AssigneeName: "鲁安", AssigneeLabel: "东片区", RectifiedCount: 1},
				{Date: "2026-12-07", FormID: formID, FormTitle: "农村污水排查整改", AssigneeID: &a1ID, AssigneeName: "鲁安", AssigneeLabel: "东片区", PartialCount: 1},
			},
			AssigneeSummaries: []form.AssigneeReportRow{
				{FormID: formID, FormTitle: "农村污水排查整改", AssigneeID: &a1ID, AssigneeName: "鲁安", AssigneeLabel: "东片区", Progress: form.ComputeProgress(0, 1, 1, 0), PeriodRectified: 1, PeriodPartial: 1, FirstSubmittedAt: &now, LatestSubmittedAt: &now},
				{FormID: formID, FormTitle: "农村污水排查整改", AssigneeID: &a2ID, AssigneeName: "周伟", AssigneeLabel: "西片区", Progress: form.ComputeProgress(1, 0, 0, 0)},
			},
		},
		MediaByID: mediaByID,
	}

	var lastProcessed int
	sizeBytes, err := exp.BuildToStorage(ctx, "exports/test.zip", in, func(processed int) {
		lastProcessed = processed
	})
	require.NoError(t, err)
	require.Greater(t, sizeBytes, int64(0))
	require.Equal(t, 4, lastProcessed)

	zipRaw := readZipBytes(t, st, "exports/test.zip")
	zr, err := zip.NewReader(bytes.NewReader(zipRaw), int64(len(zipRaw)))
	require.NoError(t, err)

	var xlsxBytes []byte
	var foundLongDir bool
	photoEntries := 0
	for _, entry := range zr.File {
		if entry.Name == "汇总表.xlsx" {
			rc, openErr := entry.Open()
			require.NoError(t, openErr)
			xlsxBytes, err = io.ReadAll(rc)
			_ = rc.Close()
			require.NoError(t, err)
		}
		if strings.HasPrefix(entry.Name, "photos/") {
			photoEntries++
			if strings.Contains(entry.Name, "厕所化粪池第三格未接入管网") {
				foundLongDir = true
			}
		}
	}
	require.NotEmpty(t, xlsxBytes)
	require.Equal(t, 6, photoEntries, "应写入全部 6 张有效高清照片（题1: 3原图+2整改图，题2: 1有效原图）")
	require.True(t, foundLongDir, "问题目录名不应在 20 字处截断")

	// 验证 xlsx 内嵌原生图表 XML 与 twoCellAnchor 约束
	xz, err := zip.NewReader(bytes.NewReader(xlsxBytes), int64(len(xlsxBytes)))
	require.NoError(t, err)
	chartCount := 0
	var drawingXMLs [][]byte
	for _, xf := range xz.File {
		if strings.HasPrefix(xf.Name, "xl/charts/chart") && strings.HasSuffix(xf.Name, ".xml") {
			chartCount++
		}
		if strings.HasPrefix(xf.Name, "xl/drawings/drawing") && strings.HasSuffix(xf.Name, ".xml") {
			rc, openErr := xf.Open()
			require.NoError(t, openErr)
			b, readErr := io.ReadAll(rc)
			_ = rc.Close()
			require.NoError(t, readErr)
			drawingXMLs = append(drawingXMLs, b)
		}
	}
	require.Equal(t, 5, chartCount, "图表总览应生成 5 张原生 Excel 图表")

	// 确认明细表每张图片都严格锚定在单个单元格内（twoCellAnchor 且 from==to）
	type anchorPoint struct {
		Col int `xml:"col"`
		Row int `xml:"row"`
	}
	type twoCell struct {
		From *anchorPoint `xml:"from"`
		To   *anchorPoint `xml:"to"`
		Pic  *struct{}    `xml:"pic"`
	}
	type wsDr struct {
		TwoCells []twoCell `xml:"twoCellAnchor"`
	}
	picAnchors := 0
	for _, raw := range drawingXMLs {
		var dr wsDr
		require.NoError(t, xml.Unmarshal(raw, &dr))
		for _, tc := range dr.TwoCells {
			if tc.Pic == nil {
				continue
			}
			picAnchors++
			require.Equal(t, tc.From.Col, tc.To.Col, "缩略图不应横向溢出到相邻列")
			require.Equal(t, tc.From.Row, tc.To.Row, "缩略图不应纵向溢出到相邻行")
		}
	}
	require.Equal(t, 6, picAnchors, "6 张照片均应以 twoCellAnchor 独立嵌入 Excel")

	wb, err := excelize.OpenReader(bytes.NewReader(xlsxBytes))
	require.NoError(t, err)
	defer func() { _ = wb.Close() }()

	require.Equal(t, []string{
		"按人进度汇总", "问题整改明细", "每日进度汇总", "按责任人每日进度", "责任人×日期矩阵", "图表总览",
	}, wb.GetSheetList())

	// 校验每个数据工作表均有准确的 worksheet dimension（非默认 A1）
	detailDim, err := wb.GetSheetDimension("问题整改明细")
	require.NoError(t, err)
	require.Equal(t, "A1:S5", detailDim)

	detailRows, err := wb.GetRows("问题整改明细")
	require.NoError(t, err)
	require.Len(t, detailRows, 5, "表头 + 全部 4 条问题均应完整导出")
	require.Equal(t, []string{"原图 1", "原图 2", "原图 3", "整改图 1", "整改图 2"}, detailRows[0][10:15])
	require.Equal(t, longDesc, detailRows[1][4], "存量无 title 问题应自动回填完整标题")
	require.Equal(t, longDesc, detailRows[1][5])
	require.Equal(t, "3", detailRows[1][15])
	require.Equal(t, "2", detailRows[1][16])
	require.Equal(t, "1", detailRows[2][15], "题2 第 1 张图缺失时第 2 张图应正常计数")

	// 验证所有缩略图均落在各自单元格
	for _, cell := range []string{"K2", "L2", "M2", "N2", "O2", "K3"} {
		pics, pErr := wb.GetPictures("问题整改明细", cell)
		require.NoError(t, pErr)
		require.Len(t, pics, 1, "单元格 %s 应包含 1 张缩略图", cell)
	}

	// 验证按人进度汇总表（含未指派行与合计行，以及 4 项占比）
	summaryRows, err := wb.GetRows("按人进度汇总")
	require.NoError(t, err)
	require.Len(t, summaryRows, 5, "表头 + 2 位责任人 + 未指派 + 合计")
	require.Equal(t, "50.0%", summaryRows[1][7], "鲁安个人完成率 1/2")
	require.Equal(t, "50.0%", summaryRows[1][8], "鲁安任务量占比 2/4")
	require.Equal(t, "25.0%", summaryRows[1][9], "鲁安占总进度 1/4")
	require.Equal(t, "100.0%", summaryRows[1][10], "鲁安占已完成比 1/1")
	require.Equal(t, "未指派", summaryRows[3][0])
	require.True(t, strings.HasPrefix(summaryRows[4][0], "合计"))
	require.Equal(t, "25.0%", summaryRows[4][7])
}

func TestBuildDailyReportExcelEmptySafe(t *testing.T) {
	st, err := storage.NewLocalStorage(t.TempDir())
	require.NoError(t, err)
	exp := exporter.NewZipExcelExporter(st)

	data, err := exp.BuildDailyReportExcel(&form.DailyProgressReport{
		From: "2026-12-01",
		To:   "2026-12-01",
		Days: []form.DailyProgressRow{{Date: "2026-12-01"}},
	}, false)
	require.NoError(t, err)

	wb, err := excelize.OpenReader(bytes.NewReader(data))
	require.NoError(t, err)
	defer func() { _ = wb.Close() }()
	require.Equal(t, []string{
		"每日进度总览", "按责任人进度汇总", "按责任人每日进度", "责任人×日期矩阵", "图表总览",
	}, wb.GetSheetList())
}

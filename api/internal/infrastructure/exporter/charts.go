package exporter

import (
	"fmt"
	"sort"
	"strings"

	"github.com/rs/zerolog/log"
	"github.com/xuri/excelize/v2"

	"litegrid-api/internal/domain/form"
)

type chartSheetInput struct {
	Overall           form.Progress
	AssigneeRows      []form.AssigneeReportRow
	SummarySheet      string
	SummaryDataEndRow int
	SummaryHasFormCol bool
	DailySheet        string
	DailyDataEndRow   int
	HasDaily          bool
}

func quoteSheet(name string) string {
	return "'" + strings.ReplaceAll(name, "'", "''") + "'"
}

// fillChartOverviewSheet 生成「图表总览」工作表，包含辅助汇总区与原生 Excel 饼图/柱图/折线图/条形图。
func fillChartOverviewSheet(wb *excelize.File, sheet string, in chartSheetInput, styles workbookStyles) {
	_ = wb.SetColWidth(sheet, "A", "A", 18)
	_ = wb.SetColWidth(sheet, "B", "B", 11)
	_ = wb.SetColWidth(sheet, "C", "C", 11)
	_ = wb.SetColWidth(sheet, "D", "D", 3)

	numCols := map[int]bool{2: true}
	pctCols := map[int]bool{3: true}
	writeStyledHeaderRow(wb, sheet, []string{"整体状态", "问题数", "占比"}, mergeBoolMaps(numCols, pctCols), styles)

	statusItems := []struct {
		label string
		count int
	}{
		{"完全整改", in.Overall.Rectified},
		{"部分整改", in.Overall.Partial},
		{"待整改", in.Overall.Pending},
		{"已退回", in.Overall.Rejected},
	}
	for i, it := range statusItems {
		writeStyledDataRow(wb, sheet, i+2, []any{
			it.label,
			it.count,
			safeRatio(it.count, in.Overall.Total),
		}, numCols, pctCols, styles, 22, false)
	}
	writeStyledDataRow(wb, sheet, 6, []any{
		"合计",
		in.Overall.Total,
		safeRatio(in.Overall.Total, in.Overall.Total),
	}, numCols, pctCols, styles, 24, true)

	lastDataRow := 6
	qs := quoteSheet(sheet)
	varyTrue := true

	// 1. 整体状态分布环形图
	if in.Overall.Total > 0 {
		if err := wb.AddChart(sheet, "E1", &excelize.Chart{
			Type:       excelize.Doughnut,
			VaryColors: &varyTrue,
			HoleSize:   55,
			Title:      []excelize.RichTextRun{{Text: "整体整改状态分布"}},
			Dimension:  excelize.ChartDimension{Width: 480, Height: 290},
			Legend:     excelize.ChartLegend{Position: "bottom"},
			PlotArea: excelize.ChartPlotArea{
				ShowPercent: true,
				ShowVal:     true,
			},
			Series: []excelize.ChartSeries{
				{
					Name:       qs + "!$B$1",
					Categories: qs + "!$A$2:$A$5",
					Values:     qs + "!$B$2:$B$5",
				},
			},
		}); err != nil {
			log.Warn().Err(err).Msg("添加状态分布环形图失败")
		}
	}

	// 2. 责任人已完成贡献饼图（Top 12 + 其他）
	type contribItem struct {
		label string
		count int
	}
	var contribs []contribItem
	for _, r := range in.AssigneeRows {
		if r.Progress.Rectified <= 0 {
			continue
		}
		label := r.AssigneeName
		if r.AssigneeLabel != "" {
			label = fmt.Sprintf("%s(%s)", r.AssigneeName, r.AssigneeLabel)
		}
		if in.SummaryHasFormCol && r.FormTitle != "" {
			label = fmt.Sprintf("%s·%s", label, truncateRunes(r.FormTitle, 8))
		}
		contribs = append(contribs, contribItem{label: label, count: r.Progress.Rectified})
	}
	sort.SliceStable(contribs, func(i, j int) bool {
		return contribs[i].count > contribs[j].count
	})
	if len(contribs) > 12 {
		other := 0
		for _, c := range contribs[11:] {
			other += c.count
		}
		contribs = append(contribs[:11], contribItem{label: "其他成员", count: other})
	}
	if len(contribs) > 0 {
		headerRow := 8
		for col, h := range []string{"责任人完成贡献", "完全整改", "占已完成比"} {
			cell, _ := excelize.CoordinatesToCellName(col+1, headerRow)
			_ = wb.SetCellValue(sheet, cell, h)
			st := styles.header
			if col > 0 {
				st = styles.headerNum
			}
			_ = wb.SetCellStyle(sheet, cell, cell, st)
		}
		_ = wb.SetRowHeight(sheet, headerRow, 26)
		for i, c := range contribs {
			writeStyledDataRow(wb, sheet, headerRow+1+i, []any{
				c.label,
				c.count,
				safeRatio(c.count, in.Overall.Rectified),
			}, numCols, pctCols, styles, 21, false)
		}
		contribEndRow := headerRow + len(contribs)
		lastDataRow = contribEndRow

		if err := wb.AddChart(sheet, "M1", &excelize.Chart{
			Type:       excelize.Pie,
			VaryColors: &varyTrue,
			Title:      []excelize.RichTextRun{{Text: "责任人已完成贡献占比"}},
			Dimension:  excelize.ChartDimension{Width: 500, Height: 290},
			Legend:     excelize.ChartLegend{Position: "right"},
			PlotArea: excelize.ChartPlotArea{
				ShowPercent: true,
				ShowVal:     true,
			},
			Series: []excelize.ChartSeries{
				{
					Name:       fmt.Sprintf("%s!$B$%d", qs, headerRow),
					Categories: fmt.Sprintf("%s!$A$%d:$A$%d", qs, headerRow+1, contribEndRow),
					Values:     fmt.Sprintf("%s!$B$%d:$B$%d", qs, headerRow+1, contribEndRow),
				},
			},
		}); err != nil {
			log.Warn().Err(err).Msg("添加责任人贡献饼图失败")
		}
	}

	// 3. 每日整改趋势堆叠柱图 & 4. 累计完成率折线图
	if in.HasDaily && in.DailyDataEndRow >= 2 {
		qd := quoteSheet(in.DailySheet)
		catRange := fmt.Sprintf("%s!$A$2:$A$%d", qd, in.DailyDataEndRow)
		if err := wb.AddChart(sheet, "E17", &excelize.Chart{
			Type:      excelize.ColStacked,
			Title:     []excelize.RichTextRun{{Text: "每日整改动态趋势"}},
			Dimension: excelize.ChartDimension{Width: 480, Height: 290},
			Legend:    excelize.ChartLegend{Position: "bottom"},
			Series: []excelize.ChartSeries{
				{
					Name:       qd + "!$D$1",
					Categories: catRange,
					Values:     fmt.Sprintf("%s!$D$2:$D$%d", qd, in.DailyDataEndRow),
					Fill:       excelize.Fill{Type: "pattern", Color: []string{"#10B981"}, Pattern: 1},
				},
				{
					Name:       qd + "!$C$1",
					Categories: catRange,
					Values:     fmt.Sprintf("%s!$C$2:$C$%d", qd, in.DailyDataEndRow),
					Fill:       excelize.Fill{Type: "pattern", Color: []string{"#3B82F6"}, Pattern: 1},
				},
				{
					Name:       qd + "!$F$1",
					Categories: catRange,
					Values:     fmt.Sprintf("%s!$F$2:$F$%d", qd, in.DailyDataEndRow),
					Fill:       excelize.Fill{Type: "pattern", Color: []string{"#F43F5E"}, Pattern: 1},
				},
			},
		}); err != nil {
			log.Warn().Err(err).Msg("添加每日趋势柱图失败")
		}

		maxRate := 1.0
		minRate := 0.0
		if err := wb.AddChart(sheet, "M17", &excelize.Chart{
			Type:      excelize.Line,
			Title:     []excelize.RichTextRun{{Text: "累计完成率趋势"}},
			Dimension: excelize.ChartDimension{Width: 500, Height: 290},
			Legend:    excelize.ChartLegend{Position: "bottom"},
			YAxis: excelize.ChartAxis{
				Minimum: &minRate,
				Maximum: &maxRate,
			},
			Series: []excelize.ChartSeries{
				{
					Name:       qd + "!$J$1",
					Categories: catRange,
					Values:     fmt.Sprintf("%s!$J$2:$J$%d", qd, in.DailyDataEndRow),
					Fill:       excelize.Fill{Type: "pattern", Color: []string{"#10B981"}, Pattern: 1},
					Line:       excelize.ChartLine{Smooth: true, Width: 2.25},
					Marker:     excelize.ChartMarker{Symbol: "circle", Size: 5},
				},
			},
		}); err != nil {
			log.Warn().Err(err).Msg("添加累计完成率折线图失败")
		}
	}

	// 5. 责任人进度横向堆叠条形图（最多展示前 20 行以保证可读性）
	if in.SummaryDataEndRow >= 2 {
		barEndRow := in.SummaryDataEndRow
		if barEndRow > 21 {
			barEndRow = 21
		}
		qsum := quoteSheet(in.SummarySheet)
		off := 0
		if in.SummaryHasFormCol {
			off = 1
		}
		nameCol, _ := excelize.ColumnNumberToName(off + 1)
		rectCol, _ := excelize.ColumnNumberToName(off + 4)
		partCol, _ := excelize.ColumnNumberToName(off + 5)
		pendCol, _ := excelize.ColumnNumberToName(off + 6)
		rejCol, _ := excelize.ColumnNumberToName(off + 7)
		catRange := fmt.Sprintf("%s!$%s$2:$%s$%d", qsum, nameCol, nameCol, barEndRow)

		chartHeight := uint(260 + (barEndRow-1)*14)
		if chartHeight > 560 {
			chartHeight = 560
		}
		if err := wb.AddChart(sheet, "E33", &excelize.Chart{
			Type:      excelize.BarStacked,
			Title:     []excelize.RichTextRun{{Text: "责任人整改进度对比（前 20 位）"}},
			Dimension: excelize.ChartDimension{Width: 990, Height: chartHeight},
			Legend:    excelize.ChartLegend{Position: "bottom"},
			Series: []excelize.ChartSeries{
				{
					Name:       fmt.Sprintf("%s!$%s$1", qsum, rectCol),
					Categories: catRange,
					Values:     fmt.Sprintf("%s!$%s$2:$%s$%d", qsum, rectCol, rectCol, barEndRow),
					Fill:       excelize.Fill{Type: "pattern", Color: []string{"#10B981"}, Pattern: 1},
				},
				{
					Name:       fmt.Sprintf("%s!$%s$1", qsum, partCol),
					Categories: catRange,
					Values:     fmt.Sprintf("%s!$%s$2:$%s$%d", qsum, partCol, partCol, barEndRow),
					Fill:       excelize.Fill{Type: "pattern", Color: []string{"#3B82F6"}, Pattern: 1},
				},
				{
					Name:       fmt.Sprintf("%s!$%s$1", qsum, rejCol),
					Categories: catRange,
					Values:     fmt.Sprintf("%s!$%s$2:$%s$%d", qsum, rejCol, rejCol, barEndRow),
					Fill:       excelize.Fill{Type: "pattern", Color: []string{"#F43F5E"}, Pattern: 1},
				},
				{
					Name:       fmt.Sprintf("%s!$%s$1", qsum, pendCol),
					Categories: catRange,
					Values:     fmt.Sprintf("%s!$%s$2:$%s$%d", qsum, pendCol, pendCol, barEndRow),
					Fill:       excelize.Fill{Type: "pattern", Color: []string{"#CBD5E1"}, Pattern: 1},
				},
			},
		}); err != nil {
			log.Warn().Err(err).Msg("添加责任人进度条形图失败")
		}
	}

	_ = wb.SetSheetDimension(sheet, fmt.Sprintf("A1:C%d", lastDataRow))
}

func truncateRunes(s string, maxLen int) string {
	runes := []rune(s)
	if len(runes) <= maxLen {
		return s
	}
	return string(runes[:maxLen]) + "…"
}

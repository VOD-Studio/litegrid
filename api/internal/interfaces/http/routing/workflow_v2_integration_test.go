package routing_test

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image/color"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"github.com/xuri/excelize/v2"
)

func TestWorkflowV2PartialUnassignedPerItemAndReports(t *testing.T) {
	ts, container := setupTestServer(t)
	defer container.ExportService.Wait()

	adminClient := newHTTPClient(t)
	publicClient := newHTTPClient(t)

	// 1. 管理员登录并创建主表单 + 2 名责任人
	resp, body := doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]string{
		"username": "admin",
		"password": "admin123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms", map[string]any{
		"title":           "安全隐患排查表",
		"description":     "支持部分整改、未指派认领与逐条指派",
		"collection_mode": "assigned",
		"status":          "open",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var f1 struct {
		ID         string `json:"id"`
		ShareToken string `json:"share_token"`
	}
	require.NoError(t, json.Unmarshal(body, &f1))

	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+f1.ID+"/assignees/batch", map[string]any{
		"raw_text": "张三 一车间\n李四 二车间",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var pasted struct {
		Created []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"created"`
	}
	require.NoError(t, json.Unmarshal(body, &pasted))
	require.Len(t, pasted.Created, 2)
	idA, idB := pasted.Created[0].ID, pasted.Created[1].ID

	// 上传一张现场原图与一张整改图
	origJPG := makeSampleJPEG(t, 400, 300, color.RGBA{220, 38, 38, 255})
	recJPG := makeSampleJPEG(t, 400, 300, color.RGBA{16, 185, 129, 255})
	resp, body = uploadMultipartImage(t, adminClient, ts.URL+"/api/v1/admin/forms/"+f1.ID+"/media", "orig.jpg", origJPG)
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var origMedia struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &origMedia))

	// 2. 逐条独立指派批量创建：条1→A，条2→B，条3→暂不指派，条4→全员（共生成 5 条）
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+f1.ID+"/issues/batch", map[string]any{
		"target_scope": "per_item",
		"issues": []map[string]any{
			{"title": "配电箱未上锁", "description": "一车间北门配电箱", "target_scope": "selected", "assignee_ids": []string{idA}, "photo_ids": []string{origMedia.ID}},
			{"title": "灭火器过期", "description": "二车间东侧走廊", "target_scope": "selected", "assignee_ids": []string{idB}},
			{"title": "公共通道杂物", "description": "待现场认领清理", "target_scope": "unassigned"},
			{"title": "安全标识核查", "description": "全员自查一次", "target_scope": "all"},
		},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var batchRes struct {
		CreatedCount    int `json:"created_count"`
		AssigneeCount   int `json:"assignee_count"`
		UnassignedCount int `json:"unassigned_count"`
	}
	require.NoError(t, json.Unmarshal(body, &batchRes))
	require.Equal(t, 5, batchRes.CreatedCount)
	require.Equal(t, 2, batchRes.AssigneeCount)
	require.Equal(t, 1, batchRes.UnassignedCount)

	// 3. 普通用户在分享页随时新增未指派问题 + 查看待认领列表 + 认领（二次认领返回 409）
	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+f1.ShareToken+"/issues", map[string]any{
		"title":       "楼梯间照明故障",
		"description": "三楼声控灯不亮",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var pubCreated struct {
		ID         string  `json:"id"`
		AssigneeID *string `json:"assignee_id"`
		Title      string  `json:"title"`
	}
	require.NoError(t, json.Unmarshal(body, &pubCreated))
	require.Nil(t, pubCreated.AssigneeID)
	require.Equal(t, "楼梯间照明故障", pubCreated.Title)

	resp, body = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+f1.ShareToken+"/unassigned", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var unassignedResp struct {
		Items []struct {
			ID string `json:"id"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(body, &unassignedResp))
	require.Len(t, unassignedResp.Items, 2)

	// 张三认领「楼梯间照明故障」
	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+f1.ShareToken+"/issues/"+pubCreated.ID+"/claim", map[string]any{
		"assignee_id": idA,
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	// 李四重复认领被拒（409）
	resp, _ = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+f1.ShareToken+"/issues/"+pubCreated.ID+"/claim", map[string]any{
		"assignee_id": idB,
	})
	require.Equal(t, http.StatusConflict, resp.StatusCode)

	// 4. 张三提交 1 条「部分整改」（仅文字无需图）+ 1 条「完全整改」（带图）
	resp, body = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+f1.ShareToken+"/assignees/"+idA+"/issues", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var issuesA struct {
		Issues []struct {
			ID    string `json:"id"`
			Title string `json:"title"`
		} `json:"issues"`
	}
	require.NoError(t, json.Unmarshal(body, &issuesA))
	require.Len(t, issuesA.Issues, 3)

	resp, body = uploadMultipartImage(t, publicClient, ts.URL+"/api/v1/public/forms/"+f1.ShareToken+"/media", "rec.jpg", recJPG)
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var recMedia struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &recMedia))

	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+f1.ShareToken+"/assignees/"+idA+"/rectifications", map[string]any{
		"items": []map[string]any{
			{"issue_id": issuesA.Issues[0].ID, "status": "rectified", "note": "已上锁完成", "photo_ids": []string{recMedia.ID}},
			{"issue_id": issuesA.Issues[1].ID, "status": "partial", "note": "已采购配件待明天安装", "photo_ids": []string{}},
		},
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 验证口径：分子仅计完全整改（1/3 = 33%），partial 单独为 1
	resp, body = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+f1.ShareToken+"/assignees/"+idA+"/issues", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var progA struct {
		Progress struct {
			Total          int `json:"total"`
			Rectified      int `json:"rectified"`
			Partial        int `json:"partial"`
			Pending        int `json:"pending"`
			CompletionRate int `json:"completion_rate"`
		} `json:"progress"`
	}
	require.NoError(t, json.Unmarshal(body, &progA))
	require.Equal(t, 3, progA.Progress.Total)
	require.Equal(t, 1, progA.Progress.Rectified)
	require.Equal(t, 1, progA.Progress.Partial)
	require.Equal(t, 1, progA.Progress.Pending)
	require.Equal(t, 33, progA.Progress.CompletionRate)

	// 管理员可将 partial 问题退回重改
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+f1.ID+"/issues/"+issuesA.Issues[1].ID+"/reject", map[string]any{
		"reason": "请补充临时围挡照片",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 管理员清空某条问题指派（clear_assignee: true）
	resp, body = doJSON(t, adminClient, http.MethodPatch, ts.URL+"/api/v1/admin/forms/"+f1.ID+"/issues/"+issuesA.Issues[2].ID, map[string]any{
		"clear_assignee": true,
		"title":          "改回待认领",
		"description":    "等待重新分配",
		"photo_ids":      []string{},
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 5. 复制表单（含名单与问题文本，副本为 draft）
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+f1.ID+"/duplicate", map[string]any{
		"title":          "安全隐患排查表（下周复查）",
		"copy_assignees": true,
		"copy_issues":    true,
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var f2 struct {
		ID     string `json:"id"`
		Status string `json:"status"`
	}
	require.NoError(t, json.Unmarshal(body, &f2))
	require.Equal(t, "draft", f2.Status)

	// 6. 每日进度报表 JSON 与 XLSX 同步导出
	resp, body = doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/reports/daily", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var dailyResp struct {
		EarliestIssueDate string `json:"earliest_issue_date"`
		PeriodSummary     struct {
			RectifiedCount      int `json:"rectified_count"`
			PartialCount        int `json:"partial_count"`
			RejectedCount       int `json:"rejected_count"`
			ActiveAssigneeCount int `json:"active_assignee_count"`
		} `json:"period_summary"`
		Days []struct {
			Date           string `json:"date"`
			RectifiedCount int    `json:"rectified_count"`
			PartialCount   int    `json:"partial_count"`
			RejectedCount  int    `json:"rejected_count"`
		} `json:"days"`
		Overall struct {
			Total     int `json:"total"`
			Rectified int `json:"rectified"`
		} `json:"overall"`
		AssigneeSummaries []struct {
			AssigneeName           string  `json:"assignee_name"`
			TaskSharePct           float64 `json:"task_share_pct"`
			OverallContributionPct float64 `json:"overall_contribution_pct"`
			CompletedSharePct      float64 `json:"completed_share_pct"`
		} `json:"assignee_summaries"`
	}
	require.NoError(t, json.Unmarshal(body, &dailyResp))
	require.NotEmpty(t, dailyResp.EarliestIssueDate)
	require.Equal(t, 1, dailyResp.PeriodSummary.RectifiedCount)
	require.Equal(t, 1, dailyResp.PeriodSummary.PartialCount)
	require.Equal(t, 1, dailyResp.PeriodSummary.RejectedCount)
	require.Equal(t, 1, dailyResp.PeriodSummary.ActiveAssigneeCount)
	require.NotEmpty(t, dailyResp.AssigneeSummaries)
	require.Len(t, dailyResp.Days, 14)
	lastDay := dailyResp.Days[len(dailyResp.Days)-1]
	require.Equal(t, 1, lastDay.RectifiedCount)
	require.Equal(t, 1, lastDay.PartialCount)
	require.Equal(t, 1, lastDay.RejectedCount)

	resp, xlsxBytes := doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/reports/daily/export", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	dailyWB, err := excelize.OpenReader(bytes.NewReader(xlsxBytes))
	require.NoError(t, err)
	defer func() { _ = dailyWB.Close() }()
	require.Equal(t, []string{"每日进度总览", "按责任人进度汇总", "按表单每日进度", "按责任人每日进度", "责任人×日期矩阵", "图表总览"}, dailyWB.GetSheetList())

	// 6b. 单表单「仅导出未指派」筛选验证（不误导已指派责任人）
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+f1.ID+"/exports", map[string]any{
		"assignee_ids":       []string{},
		"include_unassigned": true,
	})
	require.Equal(t, http.StatusAccepted, resp.StatusCode, string(body))
	var unJob struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &unJob))
	var unDownloadURL string
	for range 40 {
		resp, body = doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/forms/"+f1.ID+"/exports/"+unJob.ID, nil)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		var poll struct {
			Status      string `json:"status"`
			DownloadURL string `json:"download_url"`
		}
		require.NoError(t, json.Unmarshal(body, &poll))
		if poll.Status == "completed" {
			unDownloadURL = poll.DownloadURL
			break
		}
		require.NotEqual(t, "failed", poll.Status, string(body))
		time.Sleep(50 * time.Millisecond)
	}
	require.NotEmpty(t, unDownloadURL)
	resp, unZipBytes := doJSON(t, adminClient, http.MethodGet, ts.URL+unDownloadURL, nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	unZR, err := zip.NewReader(bytes.NewReader(unZipBytes), int64(len(unZipBytes)))
	require.NoError(t, err)
	for _, entry := range unZR.File {
		if entry.Name == "汇总表.xlsx" {
			rc, openErr := entry.Open()
			require.NoError(t, openErr)
			wb, wbErr := excelize.OpenReader(rc)
			_ = rc.Close()
			require.NoError(t, wbErr)
			rows, _ := wb.GetRows("问题整改明细")
			require.Len(t, rows, 3, "仅导出未指派应只包含表头 + 2 条未指派问题")
			require.Equal(t, "未指派", rows[1][1])
			require.Equal(t, "未指派", rows[2][1])
			_ = wb.Close()
		}
	}

	// 7. 跨表单全量数据 ZIP 异步导出
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/exports", map[string]any{})
	require.Equal(t, http.StatusAccepted, resp.StatusCode, string(body))
	var gJob struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &gJob))

	var downloadURL string
	for range 40 {
		resp, body = doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/exports/"+gJob.ID, nil)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		var poll struct {
			Status      string `json:"status"`
			DownloadURL string `json:"download_url"`
		}
		require.NoError(t, json.Unmarshal(body, &poll))
		if poll.Status == "completed" {
			downloadURL = poll.DownloadURL
			break
		}
		require.NotEqual(t, "failed", poll.Status, string(body))
		time.Sleep(50 * time.Millisecond)
	}
	require.NotEmpty(t, downloadURL)

	resp, zipBytes := doJSON(t, adminClient, http.MethodGet, ts.URL+downloadURL, nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	zr, err := zip.NewReader(bytes.NewReader(zipBytes), int64(len(zipBytes)))
	require.NoError(t, err)
	var foundWorkbook, foundPhoto bool
	for _, entry := range zr.File {
		if entry.Name == "全部表单数据汇总.xlsx" {
			foundWorkbook = true
			rc, openErr := entry.Open()
			require.NoError(t, openErr)
			wb, wbErr := excelize.OpenReader(rc)
			_ = rc.Close()
			require.NoError(t, wbErr)
			require.Equal(t, []string{"表单总览", "按人进度汇总", "全部问题明细", "每日进度汇总", "按责任人每日进度", "责任人×日期矩阵", "图表总览"}, wb.GetSheetList())
			rows, _ := wb.GetRows("全部问题明细")
			require.GreaterOrEqual(t, len(rows), 13) // 表头 + 原表6条 + 副本6条
			require.Equal(t, []string{"序号", "所属表单", "负责人", "区分标签", "状态", "问题标题", "问题内容", "整改说明", "退回原因", "整改时间", "创建时间", "原图缩略图", "整改图缩略图", "原图数", "整改图数", "原图路径", "整改图路径"}, rows[0])
			_ = wb.Close()
		}
		if strings.HasPrefix(entry.Name, "photos/") && strings.HasSuffix(entry.Name, ".jpg") {
			foundPhoto = true
		}
	}
	require.True(t, foundWorkbook, "全局导出 ZIP 应包含 全部表单数据汇总.xlsx")
	require.True(t, foundPhoto, "全局导出 ZIP 应包含高清照片文件")
}

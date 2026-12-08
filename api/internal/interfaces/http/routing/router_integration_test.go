package routing_test

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"github.com/xuri/excelize/v2"

	"litegrid-api/internal/app"
	"litegrid-api/internal/infrastructure/config"
)

func setupTestServer(t *testing.T) (*httptest.Server, *app.Container) {
	t.Helper()
	dbURL := os.Getenv("TEST_DATABASE_URL")
	if dbURL == "" {
		dbURL = "postgres://litegrid:litegrid@127.0.0.1:5433/litegrid_test?sslmode=disable"
	}

	cfg := &config.Config{
		Port:                      "0",
		DatabaseURL:               dbURL,
		StorageDir:                t.TempDir(),
		SessionSecret:             "test-secret-for-integration-suite",
		CookieSecure:              false,
		CORSOrigins:               []string{"http://localhost:5173"},
		BootstrapAdminUsername:    "admin",
		BootstrapAdminPassword:    "admin123456",
		BootstrapAdminDisplayName: "超管",
	}

	ctx := context.Background()
	container, err := app.NewContainer(ctx, cfg)
	require.NoError(t, err)

	// 每次用例前清空业务表，保留 schema_migrations 并重建引导超管
	_, err = container.Pool.Exec(ctx, `
		TRUNCATE TABLE export_jobs, issue_events, rectification_photos, issue_photos, rectifications,
		               issues, assignees, media_files, forms, admin_sessions, admins CASCADE
	`)
	require.NoError(t, err)
	require.NoError(t, container.AuthService.EnsureBootstrapSuperAdmin(ctx, cfg.BootstrapAdminUsername, cfg.BootstrapAdminPassword, cfg.BootstrapAdminDisplayName))

	ts := httptest.NewServer(container.Router)
	t.Cleanup(func() {
		ts.Close()
		container.Close()
	})
	return ts, container
}

func newHTTPClient(t *testing.T) *http.Client {
	t.Helper()
	jar, err := cookiejar.New(nil)
	require.NoError(t, err)
	return &http.Client{Jar: jar, Timeout: 15 * time.Second}
}

func makeSampleJPEG(t *testing.T, w, h int, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, c)
		}
	}
	var buf bytes.Buffer
	require.NoError(t, jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85}))
	return buf.Bytes()
}

func doJSON(t *testing.T, client *http.Client, method, url string, body any) (*http.Response, []byte) {
	t.Helper()
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		require.NoError(t, err)
		r = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, url, r)
	require.NoError(t, err)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := client.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	return resp, data
}

func uploadMultipartImage(t *testing.T, client *http.Client, url, filename string, jpgBytes []byte) (*http.Response, []byte) {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	part, err := mw.CreateFormFile("file", filename)
	require.NoError(t, err)
	_, err = part.Write(jpgBytes)
	require.NoError(t, err)
	require.NoError(t, mw.Close())

	req, err := http.NewRequest(http.MethodPost, url, &body)
	require.NoError(t, err)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	resp, err := client.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	return resp, data
}

func TestFullRectificationAndExportLifecycle(t *testing.T) {
	ts, _ := setupTestServer(t)
	adminClient := newHTTPClient(t)
	publicClient := newHTTPClient(t)

	// 1. 未登录访问后台返回 401
	resp, _ := doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/forms", nil)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)

	// 2. 超级管理员登录并创建普通管理员 + 禁用踢出会话
	resp, body := doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]string{
		"username": "admin",
		"password": "admin123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/accounts", map[string]string{
		"username":     "inspector",
		"display_name": "巡检员小李",
		"password":     "pass123456",
		"role":         "admin",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var inspector struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &inspector))

	// 普通管理员不能管理账号（403）
	inspectorClient := newHTTPClient(t)
	resp, _ = doJSON(t, inspectorClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]string{
		"username": "inspector",
		"password": "pass123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode)
	resp, _ = doJSON(t, inspectorClient, http.MethodGet, ts.URL+"/api/v1/admin/accounts", nil)
	require.Equal(t, http.StatusForbidden, resp.StatusCode)

	// 超管禁用该账号后，其会话立即失效
	disabled := true
	resp, _ = doJSON(t, adminClient, http.MethodPatch, ts.URL+"/api/v1/admin/accounts/"+inspector.ID, map[string]any{
		"disabled": disabled,
	})
	require.Equal(t, http.StatusOK, resp.StatusCode)
	resp, _ = doJSON(t, inspectorClient, http.MethodGet, ts.URL+"/api/v1/auth/me", nil)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)

	// 3. 创建带口令的草稿表单，并验证草稿态对外不可见
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms", map[string]any{
		"title":                      "3月车间安全隐患整改",
		"description":                "请各责任人按照片指引完成现场整改并拍照上传",
		"status":                     "draft",
		"require_rectification_note": true,
		"passcode":                   "8899",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var createdForm struct {
		ID          string `json:"id"`
		ShareToken  string `json:"share_token"`
		HasPasscode bool   `json:"has_passcode"`
	}
	require.NoError(t, json.Unmarshal(body, &createdForm))
	require.True(t, createdForm.HasPasscode)

	resp, _ = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken, nil)
	require.Equal(t, http.StatusNotFound, resp.StatusCode)

	// 切为 open 状态
	resp, _ = doJSON(t, adminClient, http.MethodPatch, ts.URL+"/api/v1/admin/forms/"+createdForm.ID, map[string]any{
		"status": "open",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode)

	// 4. 批量粘贴责任人名单（含同名区分标签与重复跳过），再验证跨表单复制名单
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/assignees/batch", map[string]string{
		"raw_text": "张伟（一车间）\n张伟,二车间\n张伟（一车间）\n李四",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var batchResp struct {
		Created []struct {
			ID          string `json:"id"`
			Name        string `json:"name"`
			Label       string `json:"label"`
			DisplayName string `json:"display_name"`
		} `json:"created"`
		Skipped int `json:"skipped"`
	}
	require.NoError(t, json.Unmarshal(body, &batchResp))
	require.Len(t, batchResp.Created, 3)
	require.Equal(t, 1, batchResp.Skipped)
	zhangwei1ID := batchResp.Created[0].ID

	// 建第二个表单并复制名单
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms", map[string]any{
		"title": "4月复查整改",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode)
	var form2 struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &form2))
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+form2.ID+"/assignees/copy-from", map[string]string{
		"source_form_id": createdForm.ID,
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var copyResp struct {
		Created []any `json:"created"`
	}
	require.NoError(t, json.Unmarshal(body, &copyResp))
	require.Len(t, copyResp.Created, 3)

	// 5. 管理员上传问题原图并给张伟（一车间）创建问题 1
	origJPG := makeSampleJPEG(t, 800, 600, color.RGBA{R: 220, G: 60, B: 60, A: 255})
	resp, body = uploadMultipartImage(t, adminClient, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/media", "defect1.jpg", origJPG)
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var origMedia struct {
		ID       string `json:"id"`
		ThumbURL string `json:"thumb_url"`
		FullURL  string `json:"full_url"`
	}
	require.NoError(t, json.Unmarshal(body, &origMedia))

	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/issues", map[string]any{
		"assignee_id": zhangwei1ID,
		"description": "配电箱门未锁且堆放杂物",
		"photo_ids":   []string{origMedia.ID},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var issue1 struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &issue1))

	// 6. 公开分享链接：未输入口令不能看名单（403 PASSCODE_REQUIRED），输错口令报错，输对解锁
	resp, body = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/assignees", nil)
	require.Equal(t, http.StatusForbidden, resp.StatusCode, string(body))
	require.Contains(t, string(body), "PASSCODE_REQUIRED")

	resp, _ = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/unlock", map[string]string{
		"passcode": "0000",
	})
	require.Equal(t, http.StatusForbidden, resp.StatusCode)

	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/unlock", map[string]string{
		"passcode": "8899",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 公开读取原图缩略图与高清图均成功
	thumbResp, err := publicClient.Get(ts.URL + "/api/v1/public/forms/" + createdForm.ShareToken + "/media/" + origMedia.ID + "?variant=thumb")
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, thumbResp.StatusCode)
	_ = thumbResp.Body.Close()

	// 7. 责任人上传整改照片并提交（表单开启了必填说明，空说明应 400）
	recJPG := makeSampleJPEG(t, 800, 600, color.RGBA{R: 40, G: 180, B: 90, A: 255})
	resp, body = uploadMultipartImage(t, publicClient, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/media", "fixed1.jpg", recJPG)
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var recMedia struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &recMedia))

	resp, _ = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/assignees/"+zhangwei1ID+"/rectifications", map[string]any{
		"items": []map[string]any{{"issue_id": issue1.ID, "note": "", "photo_ids": []string{recMedia.ID}}},
	})
	require.Equal(t, http.StatusBadRequest, resp.StatusCode)

	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/assignees/"+zhangwei1ID+"/rectifications", map[string]any{
		"items": []map[string]any{{"issue_id": issue1.ID, "note": "杂物已清理并重新上锁", "photo_ids": []string{recMedia.ID}}},
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 此时后台进度为 1/1 (100%, completed)
	resp, body = doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/progress", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	var progResp struct {
		Overall struct {
			Total          int    `json:"total"`
			Rectified      int    `json:"rectified"`
			CompletionRate int    `json:"completion_rate"`
			State          string `json:"state"`
		} `json:"overall"`
	}
	require.NoError(t, json.Unmarshal(body, &progResp))
	require.Equal(t, 1, progResp.Overall.Total)
	require.Equal(t, 1, progResp.Overall.Rectified)
	require.Equal(t, 100, progResp.Overall.CompletionRate)
	require.Equal(t, "completed", progResp.Overall.State)

	// 8. 管理员中途给张伟（一车间）追加问题 2，进度自动回落至 1/2 (50%, in_progress)
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/issues", map[string]any{
		"assignee_id": zhangwei1ID,
		"description": "消防通道标识牌脱落",
		"photo_ids":   []string{},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/progress", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NoError(t, json.Unmarshal(body, &progResp))
	require.Equal(t, 2, progResp.Overall.Total)
	require.Equal(t, 1, progResp.Overall.Rectified)
	require.Equal(t, 50, progResp.Overall.CompletionRate)
	require.Equal(t, "in_progress", progResp.Overall.State)

	// 9. 管理员退回问题 1 并写退回原因 → 进度降为 0/2，旧照片和原因均保留给责任人看
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/issues/"+issue1.ID+"/reject", map[string]string{
		"reason": "照片偏暗，请补拍正面全景",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/assignees/"+zhangwei1ID+"/issues", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var pubIssues struct {
		Progress struct {
			Rectified int `json:"rectified"`
			Rejected  int `json:"rejected"`
		} `json:"progress"`
		Issues []struct {
			ID            string `json:"id"`
			Status        string `json:"status"`
			Rectification *struct {
				RejectedReason string `json:"rejected_reason"`
				Photos         []any  `json:"photos"`
			} `json:"rectification"`
		} `json:"issues"`
	}
	require.NoError(t, json.Unmarshal(body, &pubIssues))
	require.Equal(t, 0, pubIssues.Progress.Rectified)
	require.Equal(t, 1, pubIssues.Progress.Rejected)
	// 已退回的问题自动排在第一位
	require.Equal(t, issue1.ID, pubIssues.Issues[0].ID)
	require.Equal(t, "rejected", pubIssues.Issues[0].Status)
	require.NotNil(t, pubIssues.Issues[0].Rectification)
	require.Equal(t, "照片偏暗，请补拍正面全景", pubIssues.Issues[0].Rectification.RejectedReason)
	require.Len(t, pubIssues.Issues[0].Rectification.Photos, 1)

	// 责任人重新提交问题 1 → 恢复 rectified 且退回原因清空
	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/assignees/"+zhangwei1ID+"/rectifications", map[string]any{
		"items": []map[string]any{{"issue_id": issue1.ID, "note": "已补拍清晰正面照", "photo_ids": []string{recMedia.ID}}},
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 10. 触发异步导出 Export Package，轮询完成后下载 ZIP 并深度校验内容（Excel 双表 + 嵌图 + photos 目录）
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/exports", map[string]any{})
	require.Equal(t, http.StatusAccepted, resp.StatusCode, string(body))
	var exportJob struct {
		ID          string `json:"id"`
		Status      string `json:"status"`
		DownloadURL string `json:"download_url"`
	}
	require.NoError(t, json.Unmarshal(body, &exportJob))

	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		resp, body = doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/exports/"+exportJob.ID, nil)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.NoError(t, json.Unmarshal(body, &exportJob))
		if exportJob.Status == "completed" || exportJob.Status == "failed" {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	require.Equal(t, "completed", exportJob.Status)
	require.NotEmpty(t, exportJob.DownloadURL)

	dlResp, err := adminClient.Get(ts.URL + exportJob.DownloadURL)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, dlResp.StatusCode)
	zipBytes, err := io.ReadAll(dlResp.Body)
	_ = dlResp.Body.Close()
	require.NoError(t, err)

	zr, err := zip.NewReader(bytes.NewReader(zipBytes), int64(len(zipBytes)))
	require.NoError(t, err)

	entries := make(map[string]*zip.File)
	for _, f := range zr.File {
		entries[f.Name] = f
	}
	xlsxEntry, ok := entries["汇总表.xlsx"]
	require.True(t, ok, "ZIP 应包含根目录 汇总表.xlsx")

	// 验证 photos/<责任人>/<问题>/ 原图与整改图均存在且非空
	var foundOrig, foundRec bool
	for name, f := range entries {
		if strings.HasPrefix(name, "photos/张伟_一车间/01_") && strings.HasSuffix(name, "/原图_1.jpg") {
			foundOrig = f.UncompressedSize64 > 0
		}
		if strings.HasPrefix(name, "photos/张伟_一车间/01_") && strings.HasSuffix(name, "/整改_1.jpg") {
			foundRec = f.UncompressedSize64 > 0
		}
	}
	require.True(t, foundOrig, "ZIP 应包含按人按题归档的原图")
	require.True(t, foundRec, "ZIP 应包含按人按题归档的整改图")

	// 打开 Excel 验证两个工作表内容与单元格嵌图
	rc, err := xlsxEntry.Open()
	require.NoError(t, err)
	wb, err := excelize.OpenReader(rc)
	_ = rc.Close()
	require.NoError(t, err)
	defer func() { _ = wb.Close() }()

	require.Equal(t, []string{"按人进度汇总", "问题整改明细", "每日进度汇总", "按责任人每日进度", "责任人×日期矩阵", "图表总览"}, wb.GetSheetList())
	summaryRows, err := wb.GetRows("按人进度汇总")
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(summaryRows), 5) // 表头 + 3 位责任人 + 合计
	require.Equal(t, "张伟", summaryRows[1][0])
	require.Equal(t, "一车间", summaryRows[1][1])
	require.Equal(t, "50.0%", summaryRows[1][7])
	require.Equal(t, "100.0%", summaryRows[1][8])
	require.Equal(t, "50.0%", summaryRows[1][9])
	require.Equal(t, "100.0%", summaryRows[1][10])

	detailRows, err := wb.GetRows("问题整改明细")
	require.NoError(t, err)
	require.Len(t, detailRows, 3) // 表头 + 2 条问题
	require.Equal(t, "完全整改", detailRows[1][3])
	require.Equal(t, "配电箱门未锁且堆放杂物", detailRows[1][4]) // 无独立标题时自动回填
	require.Equal(t, "已补拍清晰正面照", detailRows[1][6])

	origPics, err := wb.GetPictures("问题整改明细", "K2")
	require.NoError(t, err)
	require.NotEmpty(t, origPics, "Excel 明细表 K2 应嵌入原图缩略图")
	recPics, err := wb.GetPictures("问题整改明细", "L2")
	require.NoError(t, err)
	require.NotEmpty(t, recPics, "Excel 明细表 L2 应嵌入整改图缩略图")

	// 11. 关闭表单后禁止提交（403 FORM_CLOSED），但仍可只读查看；重置 Share Link 后旧链接失效（404）
	resp, _ = doJSON(t, adminClient, http.MethodPatch, ts.URL+"/api/v1/admin/forms/"+createdForm.ID, map[string]any{
		"status": "closed",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode)

	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/assignees/"+zhangwei1ID+"/rectifications", map[string]any{
		"items": []map[string]any{{"issue_id": issue1.ID, "note": "关闭后尝试提交", "photo_ids": []string{recMedia.ID}}},
	})
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Contains(t, string(body), "FORM_CLOSED")

	resp, _ = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/assignees/"+zhangwei1ID+"/issues", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	oldToken := createdForm.ShareToken
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/rotate-link", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	var rotated struct {
		ShareToken string `json:"share_token"`
	}
	require.NoError(t, json.Unmarshal(body, &rotated))
	require.NotEqual(t, oldToken, rotated.ShareToken)

	resp, _ = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+oldToken, nil)
	require.Equal(t, http.StatusNotFound, resp.StatusCode)

	// 12. 验证批量下发：一次性给表单 2 的全部 3 名责任人同时下发 2 条相同问题（共 6 条，共用同一张原图）
	origJPG2 := makeSampleJPEG(t, 400, 300, color.RGBA{R: 50, G: 100, B: 220, A: 255})
	resp, body = uploadMultipartImage(t, adminClient, ts.URL+"/api/v1/admin/forms/"+form2.ID+"/media", "shared.jpg", origJPG2)
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var sharedMedia struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &sharedMedia))

	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+form2.ID+"/issues/batch", map[string]any{
		"target_scope": "all",
		"issues": []map[string]any{
			{"description": "统一自查：办公区电源关闭", "photo_ids": []string{sharedMedia.ID}},
			{"description": "统一自查：消防通道畅通", "photo_ids": []string{}},
		},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var batchIssueResp struct {
		CreatedCount  int `json:"created_count"`
		AssigneeCount int `json:"assignee_count"`
		IssueCount    int `json:"issue_count"`
	}
	require.NoError(t, json.Unmarshal(body, &batchIssueResp))
	require.Equal(t, 6, batchIssueResp.CreatedCount)
	require.Equal(t, 3, batchIssueResp.AssigneeCount)
	require.Equal(t, 2, batchIssueResp.IssueCount)
}

func TestSelfReportMultiItemFlow(t *testing.T) {
	ts, _ := setupTestServer(t)
	adminClient := newHTTPClient(t)
	publicClient := newHTTPClient(t)

	// 1. 管理员登录并创建「所有人填同一份表单」（self_report）模式表单，限制每人最多 3 项、最多 6 张照片
	resp, body := doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]string{
		"username": "admin",
		"password": "admin123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms", map[string]any{
		"collection_mode":            "self_report",
		"title":                      "12月消防隐患整改",
		"description":                "请于周五前上传消防隐患现场与整改后对比照。",
		"status":                     "open",
		"require_rectification_note": false,
		"max_items_per_assignee":     3,
		"max_photos_per_field":       6,
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var createdForm struct {
		ID                  string `json:"id"`
		CollectionMode      string `json:"collection_mode"`
		MaxItemsPerAssignee int    `json:"max_items_per_assignee"`
		MaxPhotosPerField   int    `json:"max_photos_per_field"`
		ShareToken          string `json:"share_token"`
	}
	require.NoError(t, json.Unmarshal(body, &createdForm))
	require.Equal(t, "self_report", createdForm.CollectionMode)
	require.Equal(t, 3, createdForm.MaxItemsPerAssignee)
	require.Equal(t, 6, createdForm.MaxPhotosPerField)

	// 2. 使用「姓名 + 空格 + 部门」批量粘贴导入责任人（含重复行去重）
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/assignees/batch", map[string]string{
		"raw_text": "张建国 一车间\n赵敏 安环部\n张建国 一车间\n周明 仓储组",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var batchResp struct {
		Created []struct {
			ID    string `json:"id"`
			Name  string `json:"name"`
			Label string `json:"label"`
		} `json:"created"`
		Skipped int `json:"skipped"`
	}
	require.NoError(t, json.Unmarshal(body, &batchResp))
	require.Len(t, batchResp.Created, 3)
	require.Equal(t, 1, batchResp.Skipped)
	require.Equal(t, "张建国", batchResp.Created[0].Name)
	require.Equal(t, "一车间", batchResp.Created[0].Label)
	zhangID := batchResp.Created[0].ID

	// 3. 责任人在移动端通过公开链接上传现场照与整改照，并一次性提交 2 项自主整改
	resp, body = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken, nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	var meta struct {
		CollectionMode      string `json:"collection_mode"`
		MaxItemsPerAssignee int    `json:"max_items_per_assignee"`
		MaxPhotosPerField   int    `json:"max_photos_per_field"`
	}
	require.NoError(t, json.Unmarshal(body, &meta))
	require.Equal(t, "self_report", meta.CollectionMode)
	require.Equal(t, 3, meta.MaxItemsPerAssignee)

	uploadPub := func(name string, c color.RGBA) string {
		r, b := uploadMultipartImage(t, publicClient, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/media", name, makeSampleJPEG(t, 480, 360, c))
		require.Equal(t, http.StatusCreated, r.StatusCode, string(b))
		var m struct {
			ID string `json:"id"`
		}
		require.NoError(t, json.Unmarshal(b, &m))
		return m.ID
	}
	before1 := uploadPub("before1.jpg", color.RGBA{220, 60, 60, 255})
	after1 := uploadPub("after1.jpg", color.RGBA{40, 180, 100, 255})
	before2 := uploadPub("before2.jpg", color.RGBA{230, 130, 40, 255})
	after2 := uploadPub("after2.jpg", color.RGBA{30, 150, 220, 255})

	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/assignees/"+zhangID+"/submissions", map[string]any{
		"items": []map[string]any{
			{
				"description":             "3 号楼东侧消防栓箱门无法完全闭合，门扣锈蚀",
				"original_photo_ids":      []string{before1},
				"rectification_photo_ids": []string{after1},
				"note":                    "已更换不锈钢门扣并除锈",
			},
			{
				"description":             "二楼安全出口指示灯闪烁故障",
				"original_photo_ids":      []string{before2},
				"rectification_photo_ids": []string{after2},
				"note":                    "已更换应急指示灯总成",
			},
		},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var submitResp struct {
		Issues []struct {
			ID             string `json:"id"`
			Status         string `json:"status"`
			OriginalPhotos []any  `json:"original_photos"`
			Rectification  *struct {
				Note   string `json:"note"`
				Photos []any  `json:"photos"`
			} `json:"rectification"`
		} `json:"issues"`
	}
	require.NoError(t, json.Unmarshal(body, &submitResp))
	require.Len(t, submitResp.Issues, 2)
	require.Equal(t, "rectified", submitResp.Issues[0].Status)
	require.Len(t, submitResp.Issues[0].OriginalPhotos, 1)
	require.NotNil(t, submitResp.Issues[0].Rectification)
	require.Len(t, submitResp.Issues[0].Rectification.Photos, 1)

	// 4. 再提交 2 项应触发每人最多 3 项限制（2 + 2 > 3 -> 400）
	resp, _ = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/assignees/"+zhangID+"/submissions", map[string]any{
		"items": []map[string]any{
			{"description": "超出项1", "original_photo_ids": []string{before1}, "rectification_photo_ids": []string{after1}},
			{"description": "超出项2", "original_photo_ids": []string{before2}, "rectification_photo_ids": []string{after2}},
		},
	})
	require.Equal(t, http.StatusBadRequest, resp.StatusCode)

	// 5. 管理员驳回第 2 项后，校验后台 progress 概览返回 today_submitted_count / submitted_assignee_count / recent_activity
	issue2ID := submitResp.Issues[1].ID
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/issues/"+issue2ID+"/reject", map[string]string{
		"reason": "照片反光太严重，看不清通电绿灯状态",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/forms/"+createdForm.ID+"/progress", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var progResp struct {
		SubmittedAssigneeCount int `json:"submitted_assignee_count"`
		TodaySubmittedCount    int `json:"today_submitted_count"`
		RecentActivity         []struct {
			Kind         string `json:"kind"`
			AssigneeName string `json:"assignee_name"`
			Reason       string `json:"reason"`
		} `json:"recent_activity"`
	}
	require.NoError(t, json.Unmarshal(body, &progResp))
	require.Equal(t, 1, progResp.SubmittedAssigneeCount)
	require.Equal(t, 2, progResp.TodaySubmittedCount)
	require.GreaterOrEqual(t, len(progResp.RecentActivity), 3)
	require.Equal(t, "rejected", progResp.RecentActivity[0].Kind)

	// 6. 责任人修改被驳回项的描述、现场照与整改照后重新提交
	after2Fixed := uploadPub("after2_fixed.jpg", color.RGBA{16, 185, 129, 255})
	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+createdForm.ShareToken+"/assignees/"+zhangID+"/rectifications", map[string]any{
		"items": []map[string]any{
			{
				"issue_id":           issue2ID,
				"description":        "二楼安全出口指示灯闪烁故障（已复检）",
				"original_photo_ids": []string{before2},
				"note":               "已关顶灯重新拍摄通电绿灯清晰照片",
				"photo_ids":          []string{after2Fixed},
			},
		},
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.Contains(t, string(body), `"status":"rectified"`)
	require.Contains(t, string(body), `已复检`)
}

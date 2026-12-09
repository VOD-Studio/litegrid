package routing_test

import (
	"encoding/json"
	"image/color"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"
)

// 复核确认：提交后进入跨表单待复核队列，确认后离开、撤销后回来，重新提交会再次进入，驳回后离开。
func TestReviewQueueConfirmUndoAndResubmit(t *testing.T) {
	ts, container := setupTestServer(t)
	defer container.ExportService.Wait()

	adminClient := newHTTPClient(t)
	publicClient := newHTTPClient(t)

	resp, body := doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]string{
		"username": "admin",
		"password": "admin123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms", map[string]any{
		"title":           "复核队列验证",
		"collection_mode": "assigned",
		"status":          "open",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var f struct {
		ID         string `json:"id"`
		ShareToken string `json:"share_token"`
	}
	require.NoError(t, json.Unmarshal(body, &f))

	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+f.ID+"/assignees/batch", map[string]any{
		"raw_text": "张三 一车间",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var pasted struct {
		Created []struct {
			ID string `json:"id"`
		} `json:"created"`
	}
	require.NoError(t, json.Unmarshal(body, &pasted))
	assigneeID := pasted.Created[0].ID

	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+f.ID+"/issues/batch", map[string]any{
		"target_scope": "per_item",
		"issues": []map[string]any{
			{"title": "配电箱未上锁", "target_scope": "selected", "assignee_ids": []string{assigneeID}},
		},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))

	resp, body = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+f.ShareToken+"/assignees/"+assigneeID+"/issues", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var mine struct {
		Issues []struct {
			ID string `json:"id"`
		} `json:"issues"`
	}
	require.NoError(t, json.Unmarshal(body, &mine))
	require.Len(t, mine.Issues, 1)
	issueID := mine.Issues[0].ID

	resp, body = uploadMultipartImage(t, publicClient, ts.URL+"/api/v1/public/forms/"+f.ShareToken+"/media", "rec.jpg",
		makeSampleJPEG(t, 320, 240, color.RGBA{16, 185, 129, 255}))
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var media struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &media))

	submit := func() {
		t.Helper()
		resp, body := doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+f.ShareToken+"/assignees/"+assigneeID+"/rectifications", map[string]any{
			"items": []map[string]any{
				{"issue_id": issueID, "status": "rectified", "note": "已上锁", "photo_ids": []string{media.ID}},
			},
		})
		require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	}
	queue := func() []string {
		t.Helper()
		resp, body := doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/review-queue", nil)
		require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
		var out struct {
			Items []struct {
				ID        string `json:"id"`
				FormTitle string `json:"form_title"`
			} `json:"items"`
		}
		require.NoError(t, json.Unmarshal(body, &out))
		ids := make([]string, 0, len(out.Items))
		for _, it := range out.Items {
			require.Equal(t, "复核队列验证", it.FormTitle)
			ids = append(ids, it.ID)
		}
		return ids
	}
	reviewCount := func() int {
		t.Helper()
		resp, body := doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/forms", nil)
		require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
		var out struct {
			Items []struct {
				ID          string `json:"id"`
				ReviewCount int    `json:"review_count"`
			} `json:"items"`
		}
		require.NoError(t, json.Unmarshal(body, &out))
		for _, it := range out.Items {
			if it.ID == f.ID {
				return it.ReviewCount
			}
		}
		t.Fatalf("表单列表里没有 %s", f.ID)
		return 0
	}
	reviewURL := ts.URL + "/api/v1/admin/forms/" + f.ID + "/issues/" + issueID + "/review"

	// 未提交前不能确认复核
	resp, _ = doJSON(t, adminClient, http.MethodPost, reviewURL, nil)
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, queue())

	submit()
	require.Equal(t, []string{issueID}, queue())
	require.Equal(t, 1, reviewCount())

	resp, body = doJSON(t, adminClient, http.MethodPost, reviewURL, nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var reviewed struct {
		Status        string `json:"status"`
		Rectification struct {
			ReviewedAt *string `json:"reviewed_at"`
		} `json:"rectification"`
	}
	require.NoError(t, json.Unmarshal(body, &reviewed))
	require.Equal(t, "rectified", reviewed.Status, "确认复核不改变整改状态")
	require.NotNil(t, reviewed.Rectification.ReviewedAt)
	require.Empty(t, queue())
	require.Equal(t, 0, reviewCount())

	// 撤销确认后回到队列
	resp, body = doJSON(t, adminClient, http.MethodDelete, reviewURL, nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.Equal(t, []string{issueID}, queue())

	// 确认后责任人重新提交，会再次进入队列
	resp, _ = doJSON(t, adminClient, http.MethodPost, reviewURL, nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	submit()
	require.Equal(t, []string{issueID}, queue())

	// 驳回后离开队列
	resp, body = doJSON(t, adminClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+f.ID+"/issues/"+issueID+"/reject", map[string]any{
		"reason": "照片看不清",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.Empty(t, queue())

	// 关闭收集的表单不进入队列
	submit()
	require.Len(t, queue(), 1)
	resp, body = doJSON(t, adminClient, http.MethodPatch, ts.URL+"/api/v1/admin/forms/"+f.ID, map[string]any{"status": "closed"})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.Empty(t, queue())
}

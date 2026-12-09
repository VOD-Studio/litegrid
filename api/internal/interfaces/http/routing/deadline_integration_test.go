package routing_test

import (
	"context"
	"encoding/json"
	"image/color"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

type dueIssue struct {
	ID            string     `json:"id"`
	Title         string     `json:"title"`
	CreatedAt     time.Time  `json:"created_at"`
	DueAt         *time.Time `json:"due_at"`
	DueOverridden bool       `json:"due_overridden"`
}

// 整改期限：表单期限天数生成默认期限，单个问题可延期或恢复；报表按实时状态统计超期、即将到期与平均整改天数。
func TestIssueDeadlineAndOverdueStats(t *testing.T) {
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
		"title":           "期限验证",
		"collection_mode": "assigned",
		"status":          "open",
		"due_days":        3,
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var f struct {
		ID         string `json:"id"`
		ShareToken string `json:"share_token"`
		DueDays    int    `json:"due_days"`
	}
	require.NoError(t, json.Unmarshal(body, &f))
	require.Equal(t, 3, f.DueDays)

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
			{"title": "已整改的问题", "target_scope": "selected", "assignee_ids": []string{assigneeID}},
			{"title": "超期的问题", "target_scope": "selected", "assignee_ids": []string{assigneeID}},
			{"title": "快到期的问题", "target_scope": "selected", "assignee_ids": []string{assigneeID}},
		},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))

	listIssues := func() map[string]dueIssue {
		t.Helper()
		resp, body := doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/forms/"+f.ID+"/issues", nil)
		require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
		var out struct {
			Items []dueIssue `json:"items"`
		}
		require.NoError(t, json.Unmarshal(body, &out))
		byTitle := make(map[string]dueIssue, len(out.Items))
		for _, it := range out.Items {
			byTitle[it.Title] = it
		}
		return byTitle
	}

	// 默认期限 = 下发时间 + 3 天
	issues := listIssues()
	done, overdue, soon := issues["已整改的问题"], issues["超期的问题"], issues["快到期的问题"]
	require.NotNil(t, overdue.DueAt)
	require.False(t, overdue.DueOverridden)
	require.WithinDuration(t, overdue.CreatedAt.Add(72*time.Hour), *overdue.DueAt, time.Second)

	// 单独延期、早于下发时间被拒、恢复默认
	dueURL := ts.URL + "/api/v1/admin/forms/" + f.ID + "/issues/" + soon.ID + "/due"
	extended := soon.DueAt.Add(48 * time.Hour)
	resp, body = doJSON(t, adminClient, http.MethodPut, dueURL, map[string]any{"due_at": extended})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var updated dueIssue
	require.NoError(t, json.Unmarshal(body, &updated))
	require.True(t, updated.DueOverridden)
	require.WithinDuration(t, extended, *updated.DueAt, time.Second)

	resp, body = doJSON(t, adminClient, http.MethodPut, dueURL, map[string]any{"due_at": soon.CreatedAt.Add(-time.Hour)})
	require.Equal(t, http.StatusBadRequest, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminClient, http.MethodPut, dueURL, map[string]any{"due_at": nil})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.NoError(t, json.Unmarshal(body, &updated))
	require.False(t, updated.DueOverridden)

	// 把前两题的下发时间拨回 5 天前：一题已超期，另一题提交整改后平均整改约 5 天
	_, err := container.Pool.Exec(context.Background(),
		`UPDATE issues SET created_at = NOW() - interval '5 days' WHERE id = ANY($1::uuid[])`,
		[]string{done.ID, overdue.ID})
	require.NoError(t, err)
	// 第三题下发 1 天前，期限还剩 2 天，落在「3 天内到期」
	_, err = container.Pool.Exec(context.Background(),
		`UPDATE issues SET created_at = NOW() - interval '1 day' WHERE id = $1::uuid`, soon.ID)
	require.NoError(t, err)

	resp, body = uploadMultipartImage(t, publicClient, ts.URL+"/api/v1/public/forms/"+f.ShareToken+"/media", "rec.jpg",
		makeSampleJPEG(t, 320, 240, color.RGBA{16, 185, 129, 255}))
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var media struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &media))
	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+f.ShareToken+"/assignees/"+assigneeID+"/rectifications", map[string]any{
		"items": []map[string]any{
			{"issue_id": done.ID, "status": "rectified", "note": "已完成", "photo_ids": []string{media.ID}},
		},
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminClient, http.MethodGet, ts.URL+"/api/v1/admin/forms/"+f.ID+"/progress/daily", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	type dueStats struct {
		OverdueCount   int        `json:"overdue_count"`
		DueSoonCount   int        `json:"due_soon_count"`
		AvgRectifyDays *float64   `json:"avg_rectify_days"`
		OldestOpenAt   *time.Time `json:"oldest_open_at"`
	}
	var report struct {
		DueStats          dueStats `json:"due_stats"`
		AssigneeSummaries []struct {
			AssigneeName string   `json:"assignee_name"`
			DueStats     dueStats `json:"due_stats"`
		} `json:"assignee_summaries"`
	}
	require.NoError(t, json.Unmarshal(body, &report))
	require.Equal(t, 1, report.DueStats.OverdueCount)
	require.Equal(t, 1, report.DueStats.DueSoonCount)
	require.NotNil(t, report.DueStats.AvgRectifyDays)
	require.InDelta(t, 5.0, *report.DueStats.AvgRectifyDays, 0.2)
	require.NotNil(t, report.DueStats.OldestOpenAt)

	require.Len(t, report.AssigneeSummaries, 1)
	require.Equal(t, "张三", report.AssigneeSummaries[0].AssigneeName)
	require.Equal(t, 1, report.AssigneeSummaries[0].DueStats.OverdueCount)
	require.Equal(t, 1, report.AssigneeSummaries[0].DueStats.DueSoonCount)

	// 取消表单期限后，未单独设置的问题不再有期限
	resp, body = doJSON(t, adminClient, http.MethodPatch, ts.URL+"/api/v1/admin/forms/"+f.ID, map[string]any{"due_days": 0})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	issues = listIssues()
	require.Nil(t, issues["超期的问题"].DueAt)
}

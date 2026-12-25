package routing_test

import (
	"encoding/json"
	"image/color"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestMemberWorkspaceAndProgressLogsIntegration(t *testing.T) {
	ts, _ := setupTestServer(t)
	client := newHTTPClient(t)

	// 1. 超管登录
	resp, body := doJSON(t, client, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "admin",
		"password": "admin123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 2. 创建普通用户
	resp, body = doJSON(t, client, http.MethodPost, ts.URL+"/api/v1/admin/users", map[string]any{
		"display_name": "张三",
		"department":   "研发一部",
		"phone":        "13800001111",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var member struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &member))
	require.NotEmpty(t, member.ID)

	// 3. 按人员直接指派任务
	resp, body = doJSON(t, client, http.MethodPost, ts.URL+"/api/v1/admin/members/tasks/batch", map[string]any{
		"target_scope": "per_item",
		"issues": []map[string]any{
			{
				"title":        "完成接口联调",
				"description":  "联调人员看板与甘特图接口",
				"target_scope": "selected",
				"user_ids":     []string{member.ID},
			},
		},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var batchRes struct {
		FormID       string `json:"form_id"`
		CreatedCount int    `json:"created_count"`
	}
	require.NoError(t, json.Unmarshal(body, &batchRes))
	require.Equal(t, 1, batchRes.CreatedCount)
	require.NotEmpty(t, batchRes.FormID)

	// 获取任务 ID 并上传一张现场照片后填报进度（覆盖 task_progress_logs + task_progress_photos 查询）
	resp, body = doJSON(t, client, http.MethodGet, ts.URL+"/api/v1/admin/forms/"+batchRes.FormID+"/issues", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var issuesResp struct {
		Items []struct {
			ID string `json:"id"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(body, &issuesResp))
	require.Len(t, issuesResp.Items, 1)
	issueID := issuesResp.Items[0].ID

	jpg := makeSampleJPEG(t, 64, 64, color.RGBA{R: 79, G: 70, B: 229, A: 255})
	resp, body = uploadMultipartImage(t, client, ts.URL+"/api/v1/admin/forms/"+batchRes.FormID+"/media", "progress.jpg", jpg)
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var uploaded struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &uploaded))
	require.NotEmpty(t, uploaded.ID)

	resp, body = doJSON(t, client, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+batchRes.FormID+"/issues/"+issueID+"/progress", map[string]any{
		"progress_pct": 60,
		"note":         "后端接口已完成联调",
		"photo_ids":    []string{uploaded.ID},
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 4. 创建一份整改表单并关联张三（覆盖 issue_events.occurred_at 趋势统计与整改汇总）
	resp, body = doJSON(t, client, http.MethodPost, ts.URL+"/api/v1/admin/forms", map[string]any{
		"kind":  "rectification",
		"title": "安全巡检整改单",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var rectForm struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &rectForm))

	resp, body = doJSON(t, client, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+rectForm.ID+"/assignees", map[string]any{
		"name":  "张三",
		"label": "研发一部",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var rectAssignee struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &rectAssignee))

	resp, body = doJSON(t, client, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+rectForm.ID+"/issues", map[string]any{
		"assignee_id": rectAssignee.ID,
		"title":       "配电箱缺少巡检记录",
		"description": "请补齐本周巡检登记并拍照上传",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))

	resp, body = doJSON(t, client, http.MethodPatch, ts.URL+"/api/v1/admin/forms/"+rectForm.ID, map[string]any{
		"status": "open",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 5. 验证工作总览与人员专属看板接口均返回 200 且数据完整
	resp, body = doJSON(t, client, http.MethodGet, ts.URL+"/api/v1/admin/members/overview", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, client, http.MethodGet, ts.URL+"/api/v1/admin/members/workspace", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var globalWS struct {
		Members    []map[string]any `json:"members"`
		Tasks      []map[string]any `json:"tasks"`
		RecentLogs []struct {
			Photos []map[string]any `json:"photos"`
		} `json:"recent_logs"`
	}
	require.NoError(t, json.Unmarshal(body, &globalWS))
	require.Len(t, globalWS.Members, 1)
	require.Len(t, globalWS.Tasks, 1)
	require.Len(t, globalWS.RecentLogs, 1)
	require.Len(t, globalWS.RecentLogs[0].Photos, 1)

	resp, body = doJSON(t, client, http.MethodGet, ts.URL+"/api/v1/admin/members/"+member.ID+"/workspace", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var memberWS struct {
		Member struct {
			ID              string `json:"id"`
			DisplayName     string `json:"display_name"`
			TaskTotal       int    `json:"task_total"`
			AverageProgress int    `json:"average_progress"`
			RectTotal       int    `json:"rect_total"`
		} `json:"member"`
		Tasks          []map[string]any `json:"tasks"`
		Rectifications []map[string]any `json:"rectifications"`
		RecentLogs     []struct {
			Photos []map[string]any `json:"photos"`
		} `json:"recent_logs"`
		DailyTrend []map[string]any `json:"daily_trend"`
		SharePath  string           `json:"share_path"`
	}
	require.NoError(t, json.Unmarshal(body, &memberWS))
	require.Equal(t, member.ID, memberWS.Member.ID)
	require.Equal(t, "张三", memberWS.Member.DisplayName)
	require.Equal(t, 1, memberWS.Member.TaskTotal)
	require.Equal(t, 60, memberWS.Member.AverageProgress)
	require.Equal(t, 1, memberWS.Member.RectTotal)
	require.Len(t, memberWS.Tasks, 1)
	require.Len(t, memberWS.Rectifications, 1)
	require.Len(t, memberWS.RecentLogs, 1)
	require.Len(t, memberWS.RecentLogs[0].Photos, 1)
	require.NotEmpty(t, memberWS.DailyTrend)
	require.NotEmpty(t, memberWS.SharePath)

	// 6. 验证单人 Excel 导出
	resp, body = doJSON(t, client, http.MethodGet, ts.URL+"/api/v1/admin/members/"+member.ID+"/export.xlsx", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotEmpty(t, body)
}

func TestRegularAdminUserManagementRBACIntegration(t *testing.T) {
	ts, _ := setupTestServer(t)
	superClient := newHTTPClient(t)
	adminAClient := newHTTPClient(t)
	adminBClient := newHTTPClient(t)

	// 超管登录并创建两位普通管理员
	resp, body := doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "admin",
		"password": "admin123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/admin/accounts", map[string]any{
		"username":     "admin_a",
		"display_name": "管理员甲",
		"password":     "pass123456",
		"role":         "admin",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))

	resp, body = doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/admin/accounts", map[string]any{
		"username":     "admin_b",
		"display_name": "管理员乙",
		"password":     "pass123456",
		"role":         "admin",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var adminB struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &adminB))

	// 两位普通管理员分别登录
	resp, body = doJSON(t, adminAClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "admin_a",
		"password": "pass123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminBClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "admin_b",
		"password": "pass123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 管理员甲与管理员乙分别新建自己的普通用户
	resp, body = doJSON(t, adminAClient, http.MethodPost, ts.URL+"/api/v1/admin/users", map[string]any{
		"display_name": "成员甲",
		"department":   "一组",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var memberA struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &memberA))

	resp, body = doJSON(t, adminBClient, http.MethodPost, ts.URL+"/api/v1/admin/users", map[string]any{
		"display_name": "成员乙",
		"department":   "二组",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var memberB struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &memberB))

	// 管理员甲可以查看、编辑、禁用/启用并查看其名下普通用户的工作看板
	resp, body = doJSON(t, adminAClient, http.MethodGet, ts.URL+"/api/v1/admin/members/"+memberA.ID+"/workspace", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminAClient, http.MethodPatch, ts.URL+"/api/v1/admin/users/"+memberA.ID, map[string]any{
		"department": "研发一组",
		"disabled":   true,
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 管理员甲不能越权查看、修改或删除管理员乙名下的普通用户
	resp, _ = doJSON(t, adminAClient, http.MethodGet, ts.URL+"/api/v1/admin/members/"+memberB.ID+"/workspace", nil)
	require.Equal(t, http.StatusForbidden, resp.StatusCode)

	resp, _ = doJSON(t, adminAClient, http.MethodPatch, ts.URL+"/api/v1/admin/users/"+memberB.ID, map[string]any{
		"department": "越权修改",
	})
	require.Equal(t, http.StatusForbidden, resp.StatusCode)

	resp, _ = doJSON(t, adminAClient, http.MethodDelete, ts.URL+"/api/v1/admin/users/"+memberB.ID, nil)
	require.Equal(t, http.StatusForbidden, resp.StatusCode)

	// 管理员甲也不能访问管理员账号管理接口
	resp, _ = doJSON(t, adminAClient, http.MethodGet, ts.URL+"/api/v1/admin/accounts", nil)
	require.Equal(t, http.StatusForbidden, resp.StatusCode)

	// 管理员甲可以删除自己账号下的普通用户
	resp, body = doJSON(t, adminAClient, http.MethodDelete, ts.URL+"/api/v1/admin/users/"+memberA.ID, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode, string(body))

	// 超级管理员可以删除任意普通用户及管理员账号
	resp, body = doJSON(t, superClient, http.MethodDelete, ts.URL+"/api/v1/admin/users/"+memberB.ID, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode, string(body))

	resp, body = doJSON(t, superClient, http.MethodDelete, ts.URL+"/api/v1/admin/accounts/"+adminB.ID, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode, string(body))
}

func TestAdminShareLinkSelfRegisterAndDeleteReaddIntegration(t *testing.T) {
	ts, _ := setupTestServer(t)
	superClient := newHTTPClient(t)
	adminAClient := newHTTPClient(t)
	adminBClient := newHTTPClient(t)
	publicClient := newHTTPClient(t)
	memberClient := newHTTPClient(t)

	// 1. 超管登录，并预先制造一个包含「环境」字样的历史旧项目，验证不会被管理员专属二维码复用
	resp, body := doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "admin",
		"password": "admin123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/admin/forms", map[string]any{
		"kind":        "project",
		"title":       "历史环境排查旧工作",
		"description": "历史环境残留数据",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var legacyProj struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &legacyProj))
	resp, body = doJSON(t, superClient, http.MethodPatch, ts.URL+"/api/v1/admin/forms/"+legacyProj.ID, map[string]any{
		"status": "open",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 创建两位普通管理员
	resp, body = doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/admin/accounts", map[string]any{
		"username":     "mgr_a",
		"display_name": "主管甲",
		"password":     "pass123456",
		"role":         "admin",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))

	resp, body = doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/admin/accounts", map[string]any{
		"username":     "mgr_b",
		"display_name": "主管乙",
		"password":     "pass123456",
		"role":         "admin",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminAClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "mgr_a",
		"password": "pass123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminBClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "mgr_b",
		"password": "pass123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 2. 验证两位管理员各自拥有独立唯一的专属分享链接，且不带「环境」历史残留
	resp, body = doJSON(t, adminAClient, http.MethodGet, ts.URL+"/api/v1/admin/members/overview", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var ovA struct {
		SharePath string `json:"share_path"`
	}
	require.NoError(t, json.Unmarshal(body, &ovA))
	require.True(t, strings.HasPrefix(ovA.SharePath, "/p/"))
	tokenA := strings.TrimPrefix(ovA.SharePath, "/p/")

	resp, body = doJSON(t, adminBClient, http.MethodGet, ts.URL+"/api/v1/admin/members/overview", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var ovB struct {
		SharePath string `json:"share_path"`
	}
	require.NoError(t, json.Unmarshal(body, &ovB))
	require.True(t, strings.HasPrefix(ovB.SharePath, "/p/"))
	require.NotEqual(t, ovA.SharePath, ovB.SharePath)

	resp, body = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+tokenA, nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var pubMeta struct {
		Title       string `json:"title"`
		Description string `json:"description"`
	}
	require.NoError(t, json.Unmarshal(body, &pubMeta))
	require.Equal(t, "主管甲的工作任务空间", pubMeta.Title)
	require.NotContains(t, pubMeta.Title, "环境")
	require.NotContains(t, pubMeta.Description, "环境")

	// 3. 普通用户扫码主管甲的分享链接并通过「新建账户」进入填报系统
	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+tokenA+"/join", map[string]any{
		"name":     "扫码新成员",
		"label":    "现场组",
		"phone":    "13900008888",
		"password": "member123",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var joinedAssignee struct {
		ID     string `json:"id"`
		UserID string `json:"user_id"`
		Name   string `json:"name"`
	}
	require.NoError(t, json.Unmarshal(body, &joinedAssignee))
	require.NotEmpty(t, joinedAssignee.UserID)

	// 验证该新用户已自动出现在主管甲的用户列表中，且不会出现在主管乙的用户列表中
	resp, body = doJSON(t, adminAClient, http.MethodGet, ts.URL+"/api/v1/admin/users", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var usersA struct {
		Items []struct {
			ID          string `json:"id"`
			DisplayName string `json:"display_name"`
			Phone       string `json:"phone"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(body, &usersA))
	require.Len(t, usersA.Items, 1)
	require.Equal(t, "扫码新成员", usersA.Items[0].DisplayName)
	require.Equal(t, "13900008888", usersA.Items[0].Phone)

	resp, body = doJSON(t, adminBClient, http.MethodGet, ts.URL+"/api/v1/admin/users", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var usersB struct {
		Items []map[string]any `json:"items"`
	}
	require.NoError(t, json.Unmarshal(body, &usersB))
	require.Empty(t, usersB.Items)

	// 验证该新用户既可通过分享链接自建任务并填报进度，也可用手机号+密码登录个人看板
	resp, body = doJSON(t, publicClient, http.MethodPost, ts.URL+"/api/v1/public/forms/"+tokenA+"/assignees/"+joinedAssignee.ID+"/tasks/batch", map[string]any{
		"tasks": []map[string]any{
			{"title": "扫码自建巡检任务", "description": "完成今日巡检"},
		},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))

	resp, body = doJSON(t, memberClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "13900008888",
		"password": "member123",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 4. 主管甲删除该普通用户后，彻底消失（用户管理与分享链接选人列表均不含该人），并可立即重新添加同名用户
	resp, body = doJSON(t, adminAClient, http.MethodDelete, ts.URL+"/api/v1/admin/users/"+usersA.Items[0].ID, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode, string(body))

	resp, body = doJSON(t, adminAClient, http.MethodGet, ts.URL+"/api/v1/admin/users", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var usersAAfter struct {
		Items []map[string]any `json:"items"`
	}
	require.NoError(t, json.Unmarshal(body, &usersAAfter))
	require.Empty(t, usersAAfter.Items)

	resp, body = doJSON(t, publicClient, http.MethodGet, ts.URL+"/api/v1/public/forms/"+tokenA+"/assignees", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var pubAssigneesAfter struct {
		Items []map[string]any `json:"items"`
	}
	require.NoError(t, json.Unmarshal(body, &pubAssigneesAfter))
	require.Empty(t, pubAssigneesAfter.Items)

	// 重新创建完全同名且同手机号的用户应成功返回 201 Created
	resp, body = doJSON(t, adminAClient, http.MethodPost, ts.URL+"/api/v1/admin/users", map[string]any{
		"display_name": "扫码新成员",
		"phone":        "13900008888",
		"department":   "现场二组",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
}

func TestAdminMemberOwnershipPhoneReuseAndRiskSyncIntegration(t *testing.T) {
	ts, _ := setupTestServer(t)
	superClient := newHTTPClient(t)
	liyingziClient := newHTTPClient(t)
	otherAdminClient := newHTTPClient(t)
	memberLoginClient := newHTTPClient(t)

	// 1. 超管登录，创建普通管理员 liyingzi 与另一位管理员 other_mgr
	resp, body := doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "admin",
		"password": "admin123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/admin/accounts", map[string]any{
		"username":     "liyingzi",
		"display_name": "李英姿",
		"password":     "pass123456",
		"role":         "admin",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var liyingzi struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &liyingzi))
	require.NotEmpty(t, liyingzi.ID)

	resp, body = doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/admin/accounts", map[string]any{
		"username":     "other_mgr",
		"display_name": "其他管理员",
		"password":     "pass123456",
		"role":         "admin",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var otherMgr struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(body, &otherMgr))
	require.NotEmpty(t, otherMgr.ID)

	resp, body = doJSON(t, liyingziClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "liyingzi",
		"password": "pass123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, otherAdminClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "other_mgr",
		"password": "pass123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 2. liyingzi 新建普通用户（带空格的手机号会自动清洗）：本人与超管立即可见，other_mgr 不可见
	resp, body = doJSON(t, liyingziClient, http.MethodPost, ts.URL+"/api/v1/admin/users", map[string]any{
		"display_name": "李英姿下属A",
		"department":   "巡检组",
		"phone":        " 138 0011 2233 ",
		"password":     "mem123456",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var memA struct {
		ID    string `json:"id"`
		Phone string `json:"phone"`
	}
	require.NoError(t, json.Unmarshal(body, &memA))
	require.NotEmpty(t, memA.ID)
	require.Equal(t, "13800112233", memA.Phone)

	resp, body = doJSON(t, liyingziClient, http.MethodGet, ts.URL+"/api/v1/admin/users", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var listLi struct {
		Items []struct {
			ID          string `json:"id"`
			DisplayName string `json:"display_name"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(body, &listLi))
	require.Len(t, listLi.Items, 1)
	require.Equal(t, memA.ID, listLi.Items[0].ID)

	resp, body = doJSON(t, otherAdminClient, http.MethodGet, ts.URL+"/api/v1/admin/users", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var listOther struct {
		Items []map[string]any `json:"items"`
	}
	require.NoError(t, json.Unmarshal(body, &listOther))
	require.Empty(t, listOther.Items)

	// 3. 超管直接为 liyingzi 新建普通用户，并验证 liyingzi 立即可见、超管可查看归属管理员并重新分配
	resp, body = doJSON(t, superClient, http.MethodPost, ts.URL+"/api/v1/admin/users", map[string]any{
		"display_name": "超管代建成员",
		"department":   "运维组",
		"phone":        "13800114455",
		"admin_ids":    []string{liyingzi.ID},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var delegatedMem struct {
		ID            string `json:"id"`
		ManagedAdmins []struct {
			ID string `json:"id"`
		} `json:"managed_admins"`
	}
	require.NoError(t, json.Unmarshal(body, &delegatedMem))
	require.Len(t, delegatedMem.ManagedAdmins, 1)
	require.Equal(t, liyingzi.ID, delegatedMem.ManagedAdmins[0].ID)

	resp, body = doJSON(t, liyingziClient, http.MethodGet, ts.URL+"/api/v1/admin/users", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.NoError(t, json.Unmarshal(body, &listLi))
	require.Len(t, listLi.Items, 2)

	// 超管将「超管代建成员」改配给 other_mgr
	resp, body = doJSON(t, superClient, http.MethodPatch, ts.URL+"/api/v1/admin/users/"+delegatedMem.ID, map[string]any{
		"set_admins": true,
		"admin_ids":  []string{otherMgr.ID},
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	resp, body = doJSON(t, liyingziClient, http.MethodGet, ts.URL+"/api/v1/admin/users", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.NoError(t, json.Unmarshal(body, &listLi))
	require.Len(t, listLi.Items, 1)

	resp, body = doJSON(t, otherAdminClient, http.MethodGet, ts.URL+"/api/v1/admin/users", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.NoError(t, json.Unmarshal(body, &listOther))
	require.Len(t, listOther.Items, 1)

	// 4. 跨管理员复用已有成员（不报假冲突）+ 共享成员删除仅解绑、不误删另一管理员账号
	resp, body = doJSON(t, liyingziClient, http.MethodPost, ts.URL+"/api/v1/admin/users", map[string]any{
		"display_name": "超管代建成员",
		"phone":        "13800114455",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var reusedRes struct {
		ID     string `json:"id"`
		Reused bool   `json:"reused"`
	}
	require.NoError(t, json.Unmarshal(body, &reusedRes))
	require.Equal(t, delegatedMem.ID, reusedRes.ID)
	require.True(t, reusedRes.Reused)

	// 重复添加本人范围内已存在的用户仍返回 409
	resp, _ = doJSON(t, liyingziClient, http.MethodPost, ts.URL+"/api/v1/admin/users", map[string]any{
		"display_name": "超管代建成员",
		"phone":        "13800114455",
	})
	require.Equal(t, http.StatusConflict, resp.StatusCode)

	// liyingzi 移除共享成员，仅解绑；other_mgr 依然能看到该成员
	resp, body = doJSON(t, liyingziClient, http.MethodDelete, ts.URL+"/api/v1/admin/users/"+delegatedMem.ID, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode, string(body))

	resp, body = doJSON(t, otherAdminClient, http.MethodGet, ts.URL+"/api/v1/admin/users", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.NoError(t, json.Unmarshal(body, &listOther))
	require.Len(t, listOther.Items, 1)

	// 5. 修改手机号后释放旧手机号，旧手机号不再残留于 username 或阻断新用户注册
	resp, body = doJSON(t, liyingziClient, http.MethodPatch, ts.URL+"/api/v1/admin/users/"+memA.ID, map[string]any{
		"phone": "138 0011 9999",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 旧手机号不能再登录 memA
	resp, _ = doJSON(t, memberLoginClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": "13800112233",
		"password": "mem123456",
	})
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)

	// 新手机号（带空格）可正常登录
	resp, body = doJSON(t, memberLoginClient, http.MethodPost, ts.URL+"/api/v1/auth/login", map[string]any{
		"username": " 138 0011 9999 ",
		"password": "mem123456",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 旧手机号可被新用户重新注册
	resp, body = doJSON(t, liyingziClient, http.MethodPost, ts.URL+"/api/v1/admin/users", map[string]any{
		"display_name": "接手旧号新成员",
		"phone":        "13800112233",
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))

	// 6. 验证「待办与风险」与「任务清单」口径完全一致：
	//    - 100% 已完成任务不会残留在待办与风险
	//    - 超期任务与已驳回任务出现在待办与风险，且全部存在于工作总览任务清单中
	//    - 删除单个任务或删除人员后，待办与风险立即归零（无幽灵提醒）
	pastDue := time.Now().Add(-48 * time.Hour).UTC().Format(time.RFC3339)
	resp, body = doJSON(t, liyingziClient, http.MethodPost, ts.URL+"/api/v1/admin/members/tasks/batch", map[string]any{
		"target_scope": "per_item",
		"issues": []map[string]any{
			{
				"title":        "超期巡检任务",
				"description":  "需立即处理",
				"target_scope": "selected",
				"user_ids":     []string{memA.ID},
				"due_at":       pastDue,
			},
			{
				"title":        "已完成归档任务",
				"description":  "填报100%后不应留在待办与风险",
				"target_scope": "selected",
				"user_ids":     []string{memA.ID},
			},
			{
				"title":        "被驳回返工任务",
				"description":  "无截止日期但驳回后应提示",
				"target_scope": "selected",
				"user_ids":     []string{memA.ID},
			},
		},
	})
	require.Equal(t, http.StatusCreated, resp.StatusCode, string(body))
	var batchTasks struct {
		FormID string `json:"form_id"`
	}
	require.NoError(t, json.Unmarshal(body, &batchTasks))

	resp, body = doJSON(t, liyingziClient, http.MethodGet, ts.URL+"/api/v1/admin/forms/"+batchTasks.FormID+"/issues", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var createdIssues struct {
		Items []struct {
			ID    string `json:"id"`
			Title string `json:"title"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(body, &createdIssues))
	require.Len(t, createdIssues.Items, 3)

	var overdueID, doneID, rejectedID string
	for _, it := range createdIssues.Items {
		switch it.Title {
		case "超期巡检任务":
			overdueID = it.ID
		case "已完成归档任务":
			doneID = it.ID
		case "被驳回返工任务":
			rejectedID = it.ID
		}
	}
	require.NotEmpty(t, overdueID)
	require.NotEmpty(t, doneID)
	require.NotEmpty(t, rejectedID)

	// 将「已完成归档任务」填报为 100%
	resp, body = doJSON(t, liyingziClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+batchTasks.FormID+"/issues/"+doneID+"/progress", map[string]any{
		"progress_pct": 100,
		"note":         "全部完成",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 将「被驳回返工任务」通过任务进度驳回接口驳回
	resp, body = doJSON(t, liyingziClient, http.MethodPost, ts.URL+"/api/v1/admin/forms/"+batchTasks.FormID+"/issues/"+rejectedID+"/reject-progress", map[string]any{
		"reason": "现场照片不清晰，请重新提交",
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))

	// 查询待办与风险：应恰好包含超期与驳回 2 条，绝不包含已完成归档任务
	resp, body = doJSON(t, liyingziClient, http.MethodGet, ts.URL+"/api/v1/admin/projects/risk-overview", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var riskResp struct {
		Items []struct {
			ID    string `json:"id"`
			Title string `json:"title"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(body, &riskResp))
	require.Len(t, riskResp.Items, 2)
	riskIDs := map[string]bool{}
	for _, it := range riskResp.Items {
		riskIDs[it.ID] = true
	}
	require.True(t, riskIDs[overdueID])
	require.True(t, riskIDs[rejectedID])
	require.False(t, riskIDs[doneID])

	// 查询工作总览任务清单，确认待办与风险是其严格子集
	resp, body = doJSON(t, liyingziClient, http.MethodGet, ts.URL+"/api/v1/admin/members/workspace", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	var wsResp struct {
		Tasks []struct {
			ID string `json:"id"`
		} `json:"tasks"`
	}
	require.NoError(t, json.Unmarshal(body, &wsResp))
	wsIDs := map[string]bool{}
	for _, tk := range wsResp.Tasks {
		wsIDs[tk.ID] = true
	}
	for id := range riskIDs {
		require.True(t, wsIDs[id], "risk issue %s must exist in workspace task list", id)
	}

	// 删除超期任务后，待办与风险立即只剩 1 条
	resp, body = doJSON(t, liyingziClient, http.MethodDelete, ts.URL+"/api/v1/admin/forms/"+batchTasks.FormID+"/issues/"+overdueID, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode, string(body))

	resp, body = doJSON(t, liyingziClient, http.MethodGet, ts.URL+"/api/v1/admin/projects/risk-overview", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.NoError(t, json.Unmarshal(body, &riskResp))
	require.Len(t, riskResp.Items, 1)
	require.Equal(t, rejectedID, riskResp.Items[0].ID)

	// 删除该成员后，其专属工作任务同步清理，待办与风险彻底归零（不会留下无主幽灵风险提醒）
	resp, body = doJSON(t, liyingziClient, http.MethodDelete, ts.URL+"/api/v1/admin/users/"+memA.ID, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode, string(body))

	resp, body = doJSON(t, liyingziClient, http.MethodGet, ts.URL+"/api/v1/admin/projects/risk-overview", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(body))
	require.NoError(t, json.Unmarshal(body, &riskResp))
	require.Empty(t, riskResp.Items)
}

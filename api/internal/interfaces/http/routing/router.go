package routing

import (
	"context"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/cors"

	appauth "litegrid-api/internal/application/auth"
	"litegrid-api/internal/interfaces/http/handler"
	"litegrid-api/internal/interfaces/http/response"
	"litegrid-api/internal/middleware"
)

// Deps 路由装配依赖集合（手工注入，不用 Wire）。
type Deps struct {
	CORSOrigins   []string
	HealthCheck   func(ctx context.Context) error
	AuthService   *appauth.Service
	AuthHandler   *handler.AuthHandler
	FormHandler   *handler.FormHandler
	PublicHandler *handler.PublicHandler
	MemberHandler *handler.MemberHandler
	ExportHandler *handler.ExportHandler
}

// NewRouter 装配完整的 Chi HTTP 路由（也是后端最高层级集成测试接缝）。
func NewRouter(d *Deps) chi.Router {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.Recover)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   d.CORSOrigins,
		AllowedMethods:   []string{"GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-Request-Id"},
		ExposedHeaders:   []string{"Content-Disposition", "X-Request-Id"},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	r.Get("/api/health", func(w http.ResponseWriter, r *http.Request) {
		if d.HealthCheck != nil {
			ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
			defer cancel()
			if err := d.HealthCheck(ctx); err != nil {
				response.WriteJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable"})
				return
			}
		}
		response.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	r.Route("/api/v1", func(v1 chi.Router) {
		// 账号认证（支持管理员与普通用户登录/登出/获取当前身份/修改密码）
		v1.Route("/auth", func(ar chi.Router) {
			ar.With(middleware.RateLimit(5, 20)).Post("/login", d.AuthHandler.Login)
			ar.Post("/logout", d.AuthHandler.Logout)
			ar.With(middleware.SessionAuth(d.AuthService)).Get("/me", d.AuthHandler.Me)
			ar.With(middleware.SessionAuth(d.AuthService)).Post("/change-password", d.AuthHandler.ChangeMyPassword)
		})

		// 登录普通用户工作台接口（需任意有效会话）
		if d.MemberHandler != nil {
			v1.Route("/me", func(me chi.Router) {
				me.Use(middleware.SessionAuth(d.AuthService))
				me.Get("/workspace", d.MemberHandler.GetMyWorkspace)
				me.Post("/tasks/batch", d.MemberHandler.CreateMyTasksDirect)
				me.Get("/projects", d.MemberHandler.ListMyProjects)
				me.Get("/tasks", d.MemberHandler.ListMyTasks)
				me.Get("/projects/{formId}/rectifications", d.MemberHandler.ListMyProjectRectifications)
				me.Post("/projects/{formId}/tasks/batch", d.MemberHandler.CreateMyTasksBatch)
				me.Patch("/projects/{formId}/tasks/{issueId}", d.MemberHandler.UpdateMySelfTask)
				me.Delete("/projects/{formId}/tasks/{issueId}", d.MemberHandler.DeleteMySelfTask)
				me.Post("/projects/{formId}/tasks/{issueId}/progress", d.MemberHandler.SubmitTaskProgress)
				me.Get("/projects/{formId}/tasks/{issueId}/progress-logs", d.MemberHandler.ListTaskProgressLogs)
				me.Post("/projects/{formId}/media", d.MemberHandler.UploadMedia)
				me.Get("/projects/{formId}/media/{mediaId}", d.MemberHandler.ServeMedia)
				me.Post("/rectifications/{rectFormId}/issues/{issueId}/submit", d.MemberHandler.SubmitMyRectification)
				me.Post("/rectifications/{rectFormId}/media", d.MemberHandler.UploadRectificationMedia)
				me.Get("/rectifications/{rectFormId}/media/{mediaId}", d.MemberHandler.ServeRectificationMedia)
			})
		}

		// 后台管理接口（需管理员登录）
		v1.Route("/admin", func(adm chi.Router) {
			adm.Use(middleware.AdminAuth(d.AuthService))

			// 超级管理员账号管理（含人员/工作范围授权与删除）
			adm.Route("/accounts", func(acc chi.Router) {
				acc.Use(middleware.SuperAdminOnly)
				acc.Get("/", d.AuthHandler.ListAccounts)
				acc.Post("/", d.AuthHandler.CreateAccount)
				acc.Patch("/{id}", d.AuthHandler.UpdateAccount)
				acc.Put("/{id}/projects", d.AuthHandler.SetAccountProjects)
				acc.Put("/{id}/members", d.AuthHandler.SetAccountMembers)
				acc.Delete("/{id}", d.AuthHandler.DeleteAccount)
			})

			// 管理员：系统普通用户管理（CRUD + 多工作绑定 + 批量导入文本/Excel）
			adm.Route("/users", func(usr chi.Router) {
				usr.Get("/", d.AuthHandler.ListUsers)
				usr.Post("/", d.AuthHandler.CreateUser)
				usr.Post("/batch", d.AuthHandler.BatchImportUsers)
				usr.Post("/import-xlsx", d.AuthHandler.ImportUsersXLSX)
				usr.Patch("/{id}", d.AuthHandler.UpdateUser)
				usr.Put("/{id}/projects", d.FormHandler.SetUserProjects)
				usr.Delete("/{id}", d.AuthHandler.DeleteUser)
			})

			// 以人员为核心的管理员工作台接口（人员列表汇总、工作总览、单人看板、直接指派、跨容器转派、单人 Excel 导出、管理员专属分享链接重置）
			adm.Route("/members", func(mem chi.Router) {
				mem.Get("/overview", d.FormHandler.ListMembersOverview)
				mem.Get("/workspace", d.FormHandler.GetGlobalMemberWorkspace)
				mem.Post("/share-link/rotate", d.FormHandler.RotateAdminShareLink)
				mem.Post("/tasks/batch", d.FormHandler.CreateMemberTasksBatch)
				mem.Patch("/tasks/reassign", d.FormHandler.ReassignMemberTasks)
				mem.Get("/{userId}/workspace", d.FormHandler.GetMemberWorkspace)
				mem.Get("/{userId}/export.xlsx", d.FormHandler.DownloadMemberProgressXLSX)
			})

			// 标准 Excel 导入模板下载
			adm.Get("/templates/tasks.xlsx", d.FormHandler.DownloadTasksTemplateXLSX)
			adm.Get("/templates/members.xlsx", d.FormHandler.DownloadMembersTemplateXLSX)

			// 跨工作风险预警与待复核总览（按管理员范围过滤）
			adm.Get("/projects/risk-overview", d.FormHandler.ListProjectRiskOverview)

			// 跨表单待复核队列（按管理员范围过滤）
			adm.Get("/review-queue", d.FormHandler.ListReviewQueue)

			// 跨表单每日进度报表与全量数据导出
			adm.Route("/reports", func(rep chi.Router) {
				rep.Get("/daily", d.FormHandler.GetGlobalDailyProgress)
				rep.Get("/daily/export", d.ExportHandler.DownloadGlobalDailyProgress)
			})
			adm.Route("/exports", func(ex chi.Router) {
				ex.Get("/", d.ExportHandler.ListGlobalExports)
				ex.Post("/", d.ExportHandler.CreateGlobalExport)
				ex.Get("/{jobId}", d.ExportHandler.GetGlobalExport)
				ex.Get("/{jobId}/download", d.ExportHandler.DownloadGlobalExport)
			})

			// 表单、工作、名单、问题、进度、图片与异步导出
			adm.Route("/forms", func(fr chi.Router) {
				fr.Get("/", d.FormHandler.ListForms)
				fr.Post("/", d.FormHandler.CreateForm)

				fr.Route("/{formId}", func(f chi.Router) {
					f.Use(d.FormHandler.RequireFormAccess)

					f.Get("/", d.FormHandler.GetForm)
					f.Patch("/", d.FormHandler.UpdateForm)
					f.Delete("/", d.FormHandler.DeleteForm)
					f.Post("/duplicate", d.FormHandler.DuplicateForm)
					f.Post("/duplicate-project", d.FormHandler.DuplicateProject)
					f.Post("/rotate-link", d.FormHandler.RotateShareLink)
					f.Post("/sync-project-members", d.FormHandler.SyncProjectMembers)
					f.Post("/members/add-users", d.FormHandler.AddProjectMembersFromUsers)
					f.Post("/members/quick-user", d.FormHandler.QuickAddProjectUser)
					f.Get("/progress", d.FormHandler.GetProgress)
					f.Get("/progress/daily", d.FormHandler.GetFormDailyProgress)
					f.Get("/progress/daily/export", d.ExportHandler.DownloadFormDailyProgress)

					f.Get("/assignees", d.FormHandler.ListAssignees)
					f.Post("/assignees", d.FormHandler.CreateAssignee)
					f.Post("/assignees/batch", d.FormHandler.BatchPasteAssignees)
					f.Post("/assignees/import-xlsx", d.FormHandler.ImportMembersXLSX)
					f.Post("/assignees/copy-from", d.FormHandler.CopyAssignees)
					f.Patch("/assignees/{assigneeId}", d.FormHandler.UpdateAssignee)
					f.Delete("/assignees/{assigneeId}", d.FormHandler.DeleteAssignee)

					f.Get("/issues", d.FormHandler.ListIssues)
					f.Post("/issues", d.FormHandler.CreateIssue)
					f.Post("/issues/batch", d.FormHandler.CreateIssuesBatch)
					f.Post("/issues/import-xlsx", d.FormHandler.ImportTasksXLSX)
					f.Patch("/issues/batch-schedule", d.FormHandler.BatchUpdateSchedule)
					f.Patch("/issues/batch-reassign", d.FormHandler.BatchReassignIssues)
					f.Post("/issues/batch-delete", d.FormHandler.BatchDeleteIssues)
					f.Patch("/issues/{issueId}", d.FormHandler.UpdateIssue)
					f.Delete("/issues/{issueId}", d.FormHandler.DeleteIssue)
					f.Post("/issues/{issueId}/progress", d.FormHandler.SubmitAdminTaskProgress)
					f.Post("/issues/{issueId}/reject", d.FormHandler.RejectIssue)
					f.Post("/issues/{issueId}/reject-progress", d.FormHandler.RejectTaskProgress)
					f.Get("/issues/{issueId}/progress-logs", d.FormHandler.ListTaskProgressLogs)
					f.Post("/issues/{issueId}/review", d.FormHandler.ConfirmReview)
					f.Delete("/issues/{issueId}/review", d.FormHandler.UndoReview)
					f.Put("/issues/{issueId}/due", d.FormHandler.SetIssueDue)

					f.Post("/media", d.FormHandler.UploadMedia)
					f.Get("/media/{mediaId}", d.FormHandler.ServeMedia)

					f.Post("/exports", d.ExportHandler.CreateExport)
					f.Get("/exports", d.ExportHandler.ListExports)
					f.Get("/exports/{jobId}", d.ExportHandler.GetExport)
					f.Get("/exports/{jobId}/download", d.ExportHandler.DownloadExport)
				})
			})
		})

		// 公开分享填报端接口（基于高熵 Share Link + 进程内限流）
		v1.Route("/public/forms/{token}", func(pub chi.Router) {
			pub.Use(middleware.RateLimit(20, 60))
			pub.Get("/", d.PublicHandler.GetFormMeta)
			pub.Post("/unlock", d.PublicHandler.Unlock)
			pub.Get("/assignees", d.PublicHandler.ListAssignees)
			pub.Get("/unassigned", d.PublicHandler.ListUnassignedIssues)
			pub.Post("/issues", d.PublicHandler.CreatePublicIssue)
			pub.Post("/issues/{issueId}/claim", d.PublicHandler.ClaimIssue)
			pub.Get("/assignees/{assigneeId}/issues", d.PublicHandler.GetAssigneeIssues)
			pub.Post("/assignees/{assigneeId}/submissions", d.PublicHandler.CreateSelfReportSubmissions)
			pub.Post("/assignees/{assigneeId}/rectifications", d.PublicHandler.SubmitRectifications)
			pub.Post("/join", d.PublicHandler.JoinProject)
			pub.Post("/assignees/{assigneeId}/verify-pin", d.PublicHandler.VerifyMemberPin)
			pub.Post("/assignees/{assigneeId}/tasks/batch", d.PublicHandler.CreateAssigneeTasksBatch)
			pub.Patch("/assignees/{assigneeId}/tasks/{issueId}", d.PublicHandler.UpdateAssigneeSelfTask)
			pub.Delete("/assignees/{assigneeId}/tasks/{issueId}", d.PublicHandler.DeleteAssigneeSelfTask)
			pub.Post("/assignees/{assigneeId}/tasks/{issueId}/progress", d.PublicHandler.SubmitTaskProgress)
			pub.Get("/issues/{issueId}/progress-logs", d.PublicHandler.ListTaskProgressLogs)
			pub.Post("/media", d.PublicHandler.UploadMedia)
			pub.Get("/media/{mediaId}", d.PublicHandler.ServeMedia)
		})
	})

	return r
}

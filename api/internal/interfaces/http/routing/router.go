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
		// 管理员认证
		v1.Route("/auth", func(ar chi.Router) {
			ar.With(middleware.RateLimit(5, 20)).Post("/login", d.AuthHandler.Login)
			ar.Post("/logout", d.AuthHandler.Logout)
			ar.With(middleware.AdminAuth(d.AuthService)).Get("/me", d.AuthHandler.Me)
		})

		// 后台管理接口（需管理员登录）
		v1.Route("/admin", func(adm chi.Router) {
			adm.Use(middleware.AdminAuth(d.AuthService))

			// 超级管理员账号管理
			adm.Route("/accounts", func(acc chi.Router) {
				acc.Use(middleware.SuperAdminOnly)
				acc.Get("/", d.AuthHandler.ListAccounts)
				acc.Post("/", d.AuthHandler.CreateAccount)
				acc.Patch("/{id}", d.AuthHandler.UpdateAccount)
			})

			// 跨表单待复核队列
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

			// 表单、名单、问题、进度、图片与异步导出
			adm.Route("/forms", func(fr chi.Router) {
				fr.Get("/", d.FormHandler.ListForms)
				fr.Post("/", d.FormHandler.CreateForm)

				fr.Route("/{formId}", func(f chi.Router) {
					f.Get("/", d.FormHandler.GetForm)
					f.Patch("/", d.FormHandler.UpdateForm)
					f.Delete("/", d.FormHandler.DeleteForm)
					f.Post("/duplicate", d.FormHandler.DuplicateForm)
					f.Post("/rotate-link", d.FormHandler.RotateShareLink)
					f.Get("/progress", d.FormHandler.GetProgress)
					f.Get("/progress/daily", d.FormHandler.GetFormDailyProgress)
					f.Get("/progress/daily/export", d.ExportHandler.DownloadFormDailyProgress)

					f.Get("/assignees", d.FormHandler.ListAssignees)
					f.Post("/assignees", d.FormHandler.CreateAssignee)
					f.Post("/assignees/batch", d.FormHandler.BatchPasteAssignees)
					f.Post("/assignees/copy-from", d.FormHandler.CopyAssignees)
					f.Patch("/assignees/{assigneeId}", d.FormHandler.UpdateAssignee)
					f.Delete("/assignees/{assigneeId}", d.FormHandler.DeleteAssignee)

					f.Get("/issues", d.FormHandler.ListIssues)
					f.Post("/issues", d.FormHandler.CreateIssue)
					f.Post("/issues/batch", d.FormHandler.CreateIssuesBatch)
					f.Patch("/issues/{issueId}", d.FormHandler.UpdateIssue)
					f.Delete("/issues/{issueId}", d.FormHandler.DeleteIssue)
					f.Post("/issues/{issueId}/reject", d.FormHandler.RejectIssue)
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
			pub.Post("/media", d.PublicHandler.UploadMedia)
			pub.Get("/media/{mediaId}", d.PublicHandler.ServeMedia)
		})
	})

	return r
}

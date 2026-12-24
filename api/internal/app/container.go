package app

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/rs/zerolog/log"

	appauth "litegrid-api/internal/application/auth"
	appexport "litegrid-api/internal/application/exportjob"
	appform "litegrid-api/internal/application/form"
	appmedia "litegrid-api/internal/application/media"
	apppub "litegrid-api/internal/application/publicform"
	"litegrid-api/internal/infrastructure/config"
	"litegrid-api/internal/infrastructure/exporter"
	"litegrid-api/internal/infrastructure/postgres"
	"litegrid-api/internal/infrastructure/storage"
	"litegrid-api/internal/interfaces/http/handler"
	"litegrid-api/internal/interfaces/http/routing"
	"litegrid-api/internal/migrate"
	"litegrid-api/migrations"
)

// Container 手工装配容器（遵循 AGENTS.md：不用 Wire）。
type Container struct {
	Config        *config.Config
	Pool          *pgxpool.Pool
	Router        http.Handler
	AuthService   *appauth.Service
	FormService   *appform.Service
	PublicService *apppub.Service
	MediaService  *appmedia.Service
	ExportService *appexport.Service

	cancelWorkers context.CancelFunc
}

// NewContainer 初始化数据库连接、自动迁移、本地存储、用例服务与 HTTP 路由。
func NewContainer(ctx context.Context, cfg *config.Config) (*Container, error) {
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return nil, fmt.Errorf("connect postgres: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping postgres: %w", err)
	}
	if err := migrate.Apply(ctx, pool, migrations.FS); err != nil {
		pool.Close()
		return nil, fmt.Errorf("apply migrations: %w", err)
	}

	localStore, err := storage.NewLocalStorage(cfg.StorageDir)
	if err != nil {
		pool.Close()
		return nil, fmt.Errorf("init local storage: %w", err)
	}

	adminRepo := postgres.NewAdminRepository(pool)
	formRepo := postgres.NewFormRepository(pool)
	mediaRepo := postgres.NewMediaRepository(pool)
	exportRepo := postgres.NewExportJobRepository(pool)

	zipExporter := exporter.NewZipExcelExporter(localStore)

	authSvc := appauth.NewService(adminRepo)
	if err := authSvc.EnsureBootstrapSuperAdmin(
		ctx,
		cfg.BootstrapAdminUsername,
		cfg.BootstrapAdminPassword,
		cfg.BootstrapAdminDisplayName,
	); err != nil {
		pool.Close()
		return nil, fmt.Errorf("bootstrap super admin: %w", err)
	}

	mediaSvc := appmedia.NewService(mediaRepo, localStore)
	formSvc := appform.NewService(formRepo, mediaRepo)
	pubSvc := apppub.NewService(formRepo, mediaRepo, cfg.SessionSecret).WithAuthService(authSvc)
	exportSvc := appexport.NewService(exportRepo, formRepo, mediaRepo, localStore, zipExporter)

	router := routing.NewRouter(&routing.Deps{
		CORSOrigins:   cfg.CORSOrigins,
		HealthCheck:   pool.Ping,
		AuthService:   authSvc,
		AuthHandler:   handler.NewAuthHandler(authSvc, cfg.CookieSecure),
		FormHandler:   handler.NewFormHandler(formSvc, mediaSvc).WithAuthService(authSvc),
		PublicHandler: handler.NewPublicHandler(pubSvc, mediaSvc, cfg.CookieSecure),
		MemberHandler: handler.NewMemberHandler(formSvc, mediaSvc),
		ExportHandler: handler.NewExportHandler(exportSvc).WithFormService(formSvc),
	})

	return &Container{
		Config:        cfg,
		Pool:          pool,
		Router:        router,
		AuthService:   authSvc,
		FormService:   formSvc,
		PublicService: pubSvc,
		MediaService:  mediaSvc,
		ExportService: exportSvc,
	}, nil
}

// StartBackgroundWorkers 启动过期导出包、孤立图片与过期会话的定时清理协程。
func (c *Container) StartBackgroundWorkers() {
	ctx, cancel := context.WithCancel(context.Background())
	c.cancelWorkers = cancel

	go func() {
		ticker := time.NewTicker(30 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				cleanedExports := c.ExportService.CleanupExpired(ctx)
				cleanedMedia := c.MediaService.CleanupOrphans(ctx, 24*time.Hour)
				_ = c.AuthService.CleanupExpiredSessions(ctx)
				if cleanedExports > 0 || cleanedMedia > 0 {
					log.Info().Int("expired_exports", cleanedExports).Int("orphan_media", cleanedMedia).Msg("后台定时清理完成")
				}
			}
		}
	}()
}

// Close 停止后台清理协程、等待运行中导出完成并释放数据库连接池。
func (c *Container) Close() {
	if c.cancelWorkers != nil {
		c.cancelWorkers()
	}
	c.ExportService.Wait()
	c.Pool.Close()
}

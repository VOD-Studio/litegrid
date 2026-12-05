package config

import (
	"os"
	"strings"

	"github.com/joho/godotenv"
)

// Config 后端运行配置（全部源自环境变量）。
type Config struct {
	Port                      string
	DatabaseURL               string
	StorageDir                string
	SessionSecret             string
	CookieSecure              bool
	CORSOrigins               []string
	BootstrapAdminUsername    string
	BootstrapAdminPassword    string
	BootstrapAdminDisplayName string
}

// Load 加载 .env（如存在）并解析环境变量，提供本地开发默认值。
func Load() *Config {
	_ = godotenv.Load("../.env")
	_ = godotenv.Load(".env")

	originsRaw := envOr("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
	var origins []string
	for _, item := range strings.Split(originsRaw, ",") {
		if trimmed := strings.TrimSpace(item); trimmed != "" {
			origins = append(origins, trimmed)
		}
	}

	return &Config{
		Port:                      envOr("PORT", "8080"),
		DatabaseURL:               envOr("DATABASE_URL", "postgres://litegrid:litegrid@127.0.0.1:5433/litegrid?sslmode=disable"),
		StorageDir:                envOr("STORAGE_DIR", "./data/storage"),
		SessionSecret:             envOr("SESSION_SECRET", "litegrid-dev-session-secret-change-in-production"),
		CookieSecure:              strings.EqualFold(os.Getenv("COOKIE_SECURE"), "true"),
		CORSOrigins:               origins,
		BootstrapAdminUsername:    envOr("BOOTSTRAP_ADMIN_USERNAME", "admin"),
		BootstrapAdminPassword:    envOr("BOOTSTRAP_ADMIN_PASSWORD", "admin123456"),
		BootstrapAdminDisplayName: envOr("BOOTSTRAP_ADMIN_DISPLAY_NAME", "系统管理员"),
	}
}

func envOr(key, fallback string) string {
	if val := strings.TrimSpace(os.Getenv(key)); val != "" {
		return val
	}
	return fallback
}

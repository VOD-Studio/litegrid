.PHONY: help dev dev-db dev-db-down api-dev api-migrate api-seed api-test api-lint web-dev web-lint web-typecheck web-test web-build scripts-test ci

DATABASE_URL ?= postgres://litegrid:litegrid@127.0.0.1:5433/litegrid?sslmode=disable
TEST_DATABASE_URL ?= postgres://litegrid:litegrid@127.0.0.1:5433/litegrid_test?sslmode=disable

help: ## 显示常用命令
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-16s %s\n", $$1, $$2}'

dev: ## 一键启动数据库、后端 API (:8080) 与前端开发服务 (:5173)
	@bash scripts/dev.sh

dev-db: ## 启动本地开发 PostgreSQL（端口 5433）并确保测试库存在
	docker compose -f docker-compose.dev.yml up -d --wait
	docker exec litegrid-postgres psql -U litegrid -d litegrid -tc "SELECT 1 FROM pg_database WHERE datname = 'litegrid_test'" | grep -q 1 || \
		docker exec litegrid-postgres psql -U litegrid -d litegrid -c "CREATE DATABASE litegrid_test"

dev-db-down: ## 停止本地开发 PostgreSQL
	docker compose -f docker-compose.dev.yml down

api-migrate: ## 执行后端数据库迁移
	cd api && DATABASE_URL="$(DATABASE_URL)" go run ./cmd/migrate

api-seed: ## 写入示范整改表单、责任人与模拟整改数据
	cd api && DATABASE_URL="$(DATABASE_URL)" go run ./cmd/seed

api-dev: ## 启动后端 API 服务（默认 :8080）
	cd api && DATABASE_URL="$(DATABASE_URL)" go run ./cmd/server

api-test: ## 运行后端单元与完整 HTTP Router 集成测试
	cd api && TEST_DATABASE_URL="$(TEST_DATABASE_URL)" go test -v ./...

api-lint: ## 运行后端静态检查（go vet 与 golangci-lint）
	cd api && go vet ./...
	@if command -v golangci-lint >/dev/null 2>&1; then \
		cd api && golangci-lint run --timeout 5m; \
	else \
		echo "[litegrid] 未安装 golangci-lint，已跳过扩展静态检查"; \
	fi

web-dev: ## 启动前端开发服务器（默认 :5173）
	cd web && pnpm dev

web-lint: ## 运行前端 Biome 检查
	cd web && pnpm check

web-typecheck: ## 运行前端 TypeScript 类型检查
	cd web && pnpm typecheck

web-test: ## 运行前端 Vitest 行为测试
	cd web && pnpm test

web-build: ## 构建前端生产包
	cd web && pnpm build

scripts-test: ## 运行 CI 与部署脚本单元测试
	python3 -m unittest discover -s scripts/tests -p 'test_*.py' -v

ci: api-lint api-test web-lint web-typecheck web-test web-build scripts-test ## 运行与 GitHub Actions 对齐的本地全量检查

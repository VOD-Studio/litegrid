#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

export DATABASE_URL="${DATABASE_URL:-postgres://litegrid:litegrid@127.0.0.1:5433/litegrid?sslmode=disable}"
export PORT="${PORT:-8080}"
export WEB_PORT="${WEB_PORT:-5173}"
export API_PORT="${PORT}"

if lsof -iTCP:"${PORT}" -sTCP:LISTEN >/dev/null 2>&1; then
	echo "[litegrid] 端口 ${PORT} 已被占用，请先停止占用进程，或改用 PORT=8090 WEB_PORT=5174 make dev" >&2
	exit 1
fi

TMP_BIN="$(mktemp "${TMPDIR:-/tmp}/litegrid-api.XXXXXX")"
API_PID=""
WEB_PID=""

cleanup() {
	trap - INT TERM EXIT
	echo ""
	echo "[litegrid] 正在停止本地服务..."
	if [[ -n "$WEB_PID" ]] && kill -0 "$WEB_PID" 2>/dev/null; then
		kill -TERM "$WEB_PID" 2>/dev/null || true
	fi
	if [[ -n "$API_PID" ]] && kill -0 "$API_PID" 2>/dev/null; then
		kill -TERM "$API_PID" 2>/dev/null || true
	fi
	wait 2>/dev/null || true
	rm -f "$TMP_BIN"
	echo "[litegrid] 已退出。"
}

trap cleanup INT TERM EXIT

echo "[litegrid] 1/3 检查并启动 PostgreSQL..."
make dev-db

echo "[litegrid] 2/3 编译并启动后端 API (http://127.0.0.1:${PORT})..."
(
	cd "$ROOT_DIR/api"
	go build -o "$TMP_BIN" ./cmd/server
)
(
	cd "$ROOT_DIR/api"
	exec "$TMP_BIN"
) &
API_PID=$!

for _ in $(seq 1 60); do
	if ! kill -0 "$API_PID" 2>/dev/null; then
		echo "[litegrid] 后端启动失败，请检查上方日志。" >&2
		exit 1
	fi
	if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
		break
	fi
	sleep 0.5
done

if ! curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
	echo "[litegrid] 等待后端健康检查超时。" >&2
	exit 1
fi

echo "[litegrid] 3/3 启动前端开发服务器 (http://localhost:${WEB_PORT})..."
echo "[litegrid] 默认超管账号：admin / admin123456（支持局域网手机直接访问；按 Ctrl+C 一键停止）"
(
	cd "$ROOT_DIR/web"
	pnpm generate-routes >/dev/null
	exec pnpm exec vite --port "${WEB_PORT}" --host
) &
WEB_PID=$!

while kill -0 "$API_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null; do
	sleep 0.5
done

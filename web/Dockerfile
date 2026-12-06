# syntax=docker/dockerfile:1

FROM docker.io/library/node:22-alpine AS builder
WORKDIR /app

RUN corepack enable

# corepack 首次拉取 pnpm tarball 无内置重试，先仅复制 package.json（锁定 packageManager）并带重试预热。
COPY package.json ./
RUN for i in 1 2 3 4 5; do \
      pnpm --version && exit 0; \
      echo "corepack 下载 pnpm 失败，重试 $i/5（等待 $((i * 10))s）" >&2; \
      sleep $((i * 10)); \
    done; exit 1

COPY pnpm-lock.yaml pnpm-workspace.yaml ./
ENV CI=true
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

FROM docker.io/library/nginx:1.31-alpine
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]

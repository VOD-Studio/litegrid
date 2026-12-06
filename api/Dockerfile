# syntax=docker/dockerfile:1

FROM docker.io/library/golang:1.26.10-alpine AS builder

# 国内自托管构建默认使用 goproxy.cn；GitHub 托管 runner 通过 build-args 传入官方代理。
ARG GOPROXY=https://goproxy.cn,direct
ENV GOPROXY=${GOPROXY}

WORKDIR /src

COPY go.mod go.sum ./
# GHA 跨 runner 仅恢复镜像层不恢复 cache mount，模块下载保留在镜像层内。
RUN go mod download

COPY . .
# 同时编译服务与独立迁移程序，生产发布在切换容器前单独执行 /app/litegrid-migrate。
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/litegrid-server ./cmd/server && \
    CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/litegrid-migrate ./cmd/migrate

FROM docker.io/library/alpine:3.24

# 优先使用指定镜像源，失败时回退官方源，避免单源故障阻断构建。
ARG APK_MIRROR=dl-cdn.alpinelinux.org
RUN sed -i "s#dl-cdn.alpinelinux.org#${APK_MIRROR}#g" /etc/apk/repositories && \
    (apk add --no-cache ca-certificates tzdata wget || \
     (sed -i "s#${APK_MIRROR}#dl-cdn.alpinelinux.org#g" /etc/apk/repositories && \
      apk add --no-cache ca-certificates tzdata wget))

ENV TZ=Asia/Shanghai

WORKDIR /app
COPY --from=builder /out/litegrid-server /app/litegrid-server
COPY --from=builder /out/litegrid-migrate /app/litegrid-migrate
# 存量 litegrid_storage 卷当前属主为容器内 UID 0；切换非 root (65532) 前须先迁移卷属主，见 docs/deploy/release-runbook.md。
RUN mkdir -p /data/storage

EXPOSE 8080
ENTRYPOINT ["/app/litegrid-server"]

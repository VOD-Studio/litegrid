FROM docker.io/library/golang:1.26.10-alpine AS builder
WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/litegrid-server ./cmd/server

FROM docker.io/library/alpine:3.24
RUN apk add --no-cache ca-certificates tzdata
ENV TZ=Asia/Shanghai

WORKDIR /app
COPY --from=builder /out/litegrid-server /app/litegrid-server
RUN mkdir -p /data/storage

EXPOSE 8080
ENTRYPOINT ["/app/litegrid-server"]

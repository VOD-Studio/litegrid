package middleware

import (
	"context"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"

	appauth "litegrid-api/internal/application/auth"
	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/interfaces/http/response"
)

const AdminSessionCookie = "litegrid_session"

type contextKey string

const adminCtxKey contextKey = "litegrid_admin"

// RequestID 为每个请求注入 X-Request-Id 头。
func RequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-Id")
		if id == "" {
			id = uuid.NewString()
			r.Header.Set("X-Request-Id", id)
		}
		w.Header().Set("X-Request-Id", id)
		next.ServeHTTP(w, r)
	})
}

// Recover 捕获 handler panic 并输出统一 500 JSON。
func Recover(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				log.Error().Interface("panic", rec).Str("path", r.URL.Path).Msg("HTTP panic recovered")
				response.RespondError(w, r, shared.Internal("服务器内部错误", nil))
			}
		}()
		next.ServeHTTP(w, r)
	})
}

// SessionAuth 校验 HttpOnly 会话 Cookie 并将当前登录用户（管理员或普通用户）写入上下文。
func SessionAuth(authSvc *appauth.Service) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cookie, err := r.Cookie(AdminSessionCookie)
			if err != nil || cookie.Value == "" {
				response.RespondError(w, r, shared.Unauthorized("请先登录"))
				return
			}
			a, err := authSvc.Authenticate(r.Context(), cookie.Value)
			if err != nil {
				response.RespondError(w, r, err)
				return
			}
			ctx := context.WithValue(r.Context(), adminCtxKey, a)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// AdminAuth 校验 HttpOnly 会话 Cookie 并要求角色为管理员（admin / super_admin）。
func AdminAuth(authSvc *appauth.Service) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cookie, err := r.Cookie(AdminSessionCookie)
			if err != nil || cookie.Value == "" {
				response.RespondError(w, r, shared.Unauthorized("请先登录管理后台"))
				return
			}
			a, err := authSvc.Authenticate(r.Context(), cookie.Value)
			if err != nil {
				response.RespondError(w, r, err)
				return
			}
			if !a.Role.IsAdminRole() {
				response.RespondError(w, r, shared.Forbidden("仅管理员可访问后台"))
				return
			}
			ctx := context.WithValue(r.Context(), adminCtxKey, a)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// SuperAdminOnly 限制仅超级管理员可访问。
func SuperAdminOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		a := CurrentAdmin(r.Context())
		if a == nil || a.Role != admin.RoleSuperAdmin {
			response.RespondError(w, r, shared.Forbidden("仅超级管理员可执行该操作"))
			return
		}
		next.ServeHTTP(w, r)
	})
}

// CurrentAdmin 从请求上下文取出已认证管理员。
func CurrentAdmin(ctx context.Context) *admin.Admin {
	a, _ := ctx.Value(adminCtxKey).(*admin.Admin)
	return a
}

type rateBucket struct {
	tokens     float64
	lastRefill time.Time
}

// RateLimit 提供轻量进程内按 IP 令牌桶限流（ADR-0003：不引入 Redis）。
func RateLimit(requestsPerSecond float64, burst int) func(http.Handler) http.Handler {
	var (
		mu      sync.Mutex
		buckets = make(map[string]*rateBucket)
		lastGC  = time.Now()
	)
	burstF := float64(burst)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ip := clientIP(r)
			now := time.Now()

			mu.Lock()
			if now.Sub(lastGC) > 5*time.Minute {
				for k, b := range buckets {
					if now.Sub(b.lastRefill) > 10*time.Minute {
						delete(buckets, k)
					}
				}
				lastGC = now
			}
			b, ok := buckets[ip]
			if !ok {
				b = &rateBucket{tokens: burstF, lastRefill: now}
				buckets[ip] = b
			} else {
				elapsed := now.Sub(b.lastRefill).Seconds()
				b.tokens += elapsed * requestsPerSecond
				if b.tokens > burstF {
					b.tokens = burstF
				}
				b.lastRefill = now
			}
			allowed := b.tokens >= 1
			if allowed {
				b.tokens -= 1
			}
			mu.Unlock()

			if !allowed {
				response.RespondError(w, r, shared.NewError(shared.CodeTooManyRequests, "操作过于频繁，请稍后再试"))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

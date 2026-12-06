package routing_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"

	"litegrid-api/internal/interfaces/http/handler"
	"litegrid-api/internal/interfaces/http/routing"
)

func TestHealthEndpoint(t *testing.T) {
	newRouter := func(check func(context.Context) error) http.Handler {
		return routing.NewRouter(&routing.Deps{
			HealthCheck:   check,
			AuthHandler:   &handler.AuthHandler{},
			FormHandler:   &handler.FormHandler{},
			PublicHandler: &handler.PublicHandler{},
			ExportHandler: &handler.ExportHandler{},
		})
	}

	t.Run("nil checker returns ok", func(t *testing.T) {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
		newRouter(nil).ServeHTTP(rec, req)
		require.Equal(t, http.StatusOK, rec.Code)

		var payload map[string]string
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &payload))
		require.Equal(t, "ok", payload["status"])
	})

	t.Run("healthy checker returns ok", func(t *testing.T) {
		called := false
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
		newRouter(func(ctx context.Context) error {
			called = true
			_, hasDeadline := ctx.Deadline()
			require.True(t, hasDeadline, "health check context must carry a bounded timeout")
			return nil
		}).ServeHTTP(rec, req)
		require.True(t, called)
		require.Equal(t, http.StatusOK, rec.Code)
	})

	t.Run("failing checker returns 503 unavailable", func(t *testing.T) {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
		newRouter(func(context.Context) error {
			return errors.New("db down")
		}).ServeHTTP(rec, req)
		require.Equal(t, http.StatusServiceUnavailable, rec.Code)

		var payload map[string]string
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &payload))
		require.Equal(t, "unavailable", payload["status"])
	})
}

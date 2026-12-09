package handler

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	appmedia "litegrid-api/internal/application/media"
	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/infrastructure/storage"
)

type stubMediaRepo struct {
	files map[uuid.UUID]*media.MediaFile
}

func (r *stubMediaRepo) Create(_ context.Context, m *media.MediaFile) error {
	r.files[m.ID] = m
	return nil
}

func (r *stubMediaRepo) GetByID(_ context.Context, id uuid.UUID) (*media.MediaFile, error) {
	mf, ok := r.files[id]
	if !ok {
		return nil, shared.NotFound("图片")
	}
	return mf, nil
}

func (r *stubMediaRepo) VerifyBelongsToForm(context.Context, uuid.UUID, []uuid.UUID) error {
	return nil
}

func (r *stubMediaRepo) ListByIDs(context.Context, []uuid.UUID) (map[uuid.UUID]*media.MediaFile, error) {
	return nil, nil
}

func (r *stubMediaRepo) ListOrphansOlderThan(context.Context, time.Time, int) ([]*media.MediaFile, error) {
	return nil, nil
}

func (r *stubMediaRepo) DeleteByID(context.Context, uuid.UUID) error {
	return nil
}

type streamOnlyStorage struct {
	data map[string][]byte
}

func (s *streamOnlyStorage) Put(_ context.Context, key string, r io.Reader) (int64, error) {
	b, err := io.ReadAll(r)
	if err != nil {
		return 0, err
	}
	s.data[key] = b
	return int64(len(b)), nil
}

func (s *streamOnlyStorage) Open(_ context.Context, key string) (io.ReadCloser, error) {
	b, ok := s.data[key]
	if !ok {
		return nil, io.EOF
	}
	return io.NopCloser(bytes.NewReader(b)), nil
}

func (s *streamOnlyStorage) Delete(_ context.Context, key string) error {
	delete(s.data, key)
	return nil
}

func TestServeMediaCachingAndContentLength(t *testing.T) {
	store, err := storage.NewLocalStorage(t.TempDir())
	require.NoError(t, err)

	formID := uuid.New()
	mediaID := uuid.New()
	fullBytes := bytes.Repeat([]byte("A"), 2048)
	thumbBytes := bytes.Repeat([]byte("T"), 312)
	fullKey := fmt.Sprintf("forms/%s/media/%s.jpg", formID, mediaID)
	thumbKey := fmt.Sprintf("forms/%s/thumbs/%s_thumb.jpg", formID, mediaID)

	_, err = store.Put(context.Background(), fullKey, bytes.NewReader(fullBytes))
	require.NoError(t, err)
	_, err = store.Put(context.Background(), thumbKey, bytes.NewReader(thumbBytes))
	require.NoError(t, err)

	createdAt := time.Date(2026, 12, 5, 8, 20, 59, 0, time.UTC)
	repo := &stubMediaRepo{
		files: map[uuid.UUID]*media.MediaFile{
			mediaID: {
				ID:               mediaID,
				FormID:           formID,
				StorageKey:       fullKey,
				ThumbnailKey:     thumbKey,
				OriginalFilename: "photo.jpg",
				MimeType:         "image/jpeg",
				SizeBytes:        int64(len(fullBytes)),
				CreatedAt:        createdAt,
			},
		},
	}

	h := NewFormHandler(nil, appmedia.NewService(repo, store))
	r := chi.NewRouter()
	r.Get("/forms/{formId}/media/{mediaId}", h.ServeMedia)

	// 1. 缩略图返回精确 Content-Length（非原图 SizeBytes）、immutable 缓存与独立 ETag
	thumbURL := fmt.Sprintf("/forms/%s/media/%s?variant=thumb", formID, mediaID)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, thumbURL, nil)
	r.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, "image/jpeg", rec.Header().Get("Content-Type"))
	require.Equal(t, strconv.Itoa(len(thumbBytes)), rec.Header().Get("Content-Length"))
	require.Equal(t, "private, max-age=31536000, immutable", rec.Header().Get("Cache-Control"))
	thumbETag := fmt.Sprintf(`"%s-thumb"`, mediaID)
	require.Equal(t, thumbETag, rec.Header().Get("ETag"))
	require.Equal(t, createdAt.Format(http.TimeFormat), rec.Header().Get("Last-Modified"))
	require.Equal(t, "bytes", rec.Header().Get("Accept-Ranges"))
	require.Equal(t, thumbBytes, rec.Body.Bytes())

	// 2. 命中 If-None-Match 返回 304 且不重复传输图片体
	rec304 := httptest.NewRecorder()
	req304 := httptest.NewRequest(http.MethodGet, thumbURL, nil)
	req304.Header.Set("If-None-Match", thumbETag)
	r.ServeHTTP(rec304, req304)

	require.Equal(t, http.StatusNotModified, rec304.Code)
	require.Equal(t, thumbETag, rec304.Header().Get("ETag"))
	require.Equal(t, "private, max-age=31536000, immutable", rec304.Header().Get("Cache-Control"))
	require.Empty(t, rec304.Body.Bytes())

	// 3. 原图 ETag 与缩略图区分，不互相误命中，且支持 Range 请求
	fullURL := fmt.Sprintf("/forms/%s/media/%s?variant=full", formID, mediaID)
	recFull := httptest.NewRecorder()
	reqFull := httptest.NewRequest(http.MethodGet, fullURL, nil)
	reqFull.Header.Set("If-None-Match", thumbETag)
	r.ServeHTTP(recFull, reqFull)

	require.Equal(t, http.StatusOK, recFull.Code)
	require.Equal(t, fmt.Sprintf(`"%s-full"`, mediaID), recFull.Header().Get("ETag"))
	require.Equal(t, strconv.Itoa(len(fullBytes)), recFull.Header().Get("Content-Length"))
	require.Equal(t, fullBytes, recFull.Body.Bytes())

	recRange := httptest.NewRecorder()
	reqRange := httptest.NewRequest(http.MethodGet, fullURL, nil)
	reqRange.Header.Set("Range", "bytes=0-99")
	r.ServeHTTP(recRange, reqRange)

	require.Equal(t, http.StatusPartialContent, recRange.Code)
	require.Equal(t, "100", recRange.Header().Get("Content-Length"))
	require.Equal(t, fullBytes[:100], recRange.Body.Bytes())
}

func TestServeMediaStreamOnlyFallback(t *testing.T) {
	formID := uuid.New()
	mediaID := uuid.New()
	fullBytes := bytes.Repeat([]byte("S"), 512)
	fullKey := "full.jpg"

	store := &streamOnlyStorage{data: map[string][]byte{fullKey: fullBytes}}
	createdAt := time.Date(2026, 12, 5, 8, 20, 59, 0, time.UTC)
	repo := &stubMediaRepo{
		files: map[uuid.UUID]*media.MediaFile{
			mediaID: {
				ID:         mediaID,
				FormID:     formID,
				StorageKey: fullKey,
				MimeType:   "image/jpeg",
				SizeBytes:  int64(len(fullBytes)),
				CreatedAt:  createdAt,
			},
		},
	}

	h := NewFormHandler(nil, appmedia.NewService(repo, store))
	r := chi.NewRouter()
	r.Get("/forms/{formId}/media/{mediaId}", h.ServeMedia)

	url := fmt.Sprintf("/forms/%s/media/%s?variant=full", formID, mediaID)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, url, nil))

	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, strconv.Itoa(len(fullBytes)), rec.Header().Get("Content-Length"))
	fullETag := fmt.Sprintf(`"%s-full"`, mediaID)
	require.Equal(t, fullETag, rec.Header().Get("ETag"))
	require.Equal(t, fullBytes, rec.Body.Bytes())

	rec304 := httptest.NewRecorder()
	req304 := httptest.NewRequest(http.MethodGet, url, nil)
	req304.Header.Set("If-None-Match", fullETag)
	r.ServeHTTP(rec304, req304)

	require.Equal(t, http.StatusNotModified, rec304.Code)
	require.Empty(t, rec304.Body.Bytes())
}

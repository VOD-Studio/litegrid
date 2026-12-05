package postgres

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
)

// MediaRepository 基于 PostgreSQL 的媒体文件元数据仓储实现。
type MediaRepository struct {
	pool *pgxpool.Pool
}

func NewMediaRepository(pool *pgxpool.Pool) *MediaRepository {
	return &MediaRepository{pool: pool}
}

func (r *MediaRepository) Create(ctx context.Context, m *media.MediaFile) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO media_files (id, form_id, storage_key, thumbnail_key, original_filename, mime_type, size_bytes, width, height, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
	`, m.ID, m.FormID, m.StorageKey, m.ThumbnailKey, m.OriginalFilename, m.MimeType, m.SizeBytes, m.Width, m.Height, m.CreatedAt)
	if err != nil {
		return shared.Internal("保存图片元数据失败", err)
	}
	return nil
}

func (r *MediaRepository) GetByID(ctx context.Context, id uuid.UUID) (*media.MediaFile, error) {
	var m media.MediaFile
	err := r.pool.QueryRow(ctx, `
		SELECT id, form_id, storage_key, thumbnail_key, original_filename, mime_type, size_bytes, width, height, created_at
		FROM media_files WHERE id = $1
	`, id).Scan(&m.ID, &m.FormID, &m.StorageKey, &m.ThumbnailKey, &m.OriginalFilename, &m.MimeType, &m.SizeBytes, &m.Width, &m.Height, &m.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, shared.NotFound("图片")
	}
	if err != nil {
		return nil, shared.Internal("查询图片失败", err)
	}
	return &m, nil
}

func (r *MediaRepository) VerifyBelongsToForm(ctx context.Context, formID uuid.UUID, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	unique := make([]uuid.UUID, 0, len(ids))
	seen := make(map[uuid.UUID]struct{}, len(ids))
	for _, id := range ids {
		if _, ok := seen[id]; !ok {
			seen[id] = struct{}{}
			unique = append(unique, id)
		}
	}

	var count int
	err := r.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM media_files WHERE form_id = $1 AND id = ANY($2)
	`, formID, unique).Scan(&count)
	if err != nil {
		return shared.Internal("校验图片归属失败", err)
	}
	if count != len(unique) {
		return shared.Validation("包含无效或不属于当前表单的图片")
	}
	return nil
}

func (r *MediaRepository) ListByIDs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]*media.MediaFile, error) {
	result := make(map[uuid.UUID]*media.MediaFile, len(ids))
	if len(ids) == 0 {
		return result, nil
	}
	rows, err := r.pool.Query(ctx, `
		SELECT id, form_id, storage_key, thumbnail_key, original_filename, mime_type, size_bytes, width, height, created_at
		FROM media_files WHERE id = ANY($1)
	`, ids)
	if err != nil {
		return nil, shared.Internal("批量查询图片失败", err)
	}
	defer rows.Close()

	for rows.Next() {
		var m media.MediaFile
		if err := rows.Scan(&m.ID, &m.FormID, &m.StorageKey, &m.ThumbnailKey, &m.OriginalFilename, &m.MimeType, &m.SizeBytes, &m.Width, &m.Height, &m.CreatedAt); err != nil {
			return nil, shared.Internal("读取图片信息失败", err)
		}
		result[m.ID] = &m
	}
	return result, rows.Err()
}

func (r *MediaRepository) ListOrphansOlderThan(ctx context.Context, cutoff time.Time, limit int) ([]*media.MediaFile, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := r.pool.Query(ctx, `
		SELECT m.id, m.form_id, m.storage_key, m.thumbnail_key, m.original_filename, m.mime_type, m.size_bytes, m.width, m.height, m.created_at
		FROM media_files m
		LEFT JOIN issue_photos ip ON ip.media_id = m.id
		LEFT JOIN rectification_photos rp ON rp.media_id = m.id
		WHERE ip.media_id IS NULL AND rp.media_id IS NULL AND m.created_at < $1
		ORDER BY m.created_at ASC
		LIMIT $2
	`, cutoff, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []*media.MediaFile
	for rows.Next() {
		var m media.MediaFile
		if err := rows.Scan(&m.ID, &m.FormID, &m.StorageKey, &m.ThumbnailKey, &m.OriginalFilename, &m.MimeType, &m.SizeBytes, &m.Width, &m.Height, &m.CreatedAt); err != nil {
			return nil, err
		}
		result = append(result, &m)
	}
	return result, rows.Err()
}

func (r *MediaRepository) DeleteByID(ctx context.Context, id uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM media_files WHERE id = $1`, id)
	return err
}

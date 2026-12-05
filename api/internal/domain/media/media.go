package media

import (
	"context"
	"io"
	"time"

	"github.com/google/uuid"
)

// MediaFile 上传并落盘的图片媒体元数据。
type MediaFile struct {
	// ID 媒体唯一标识
	ID uuid.UUID
	// FormID 所属表单 ID，用于受控访问边界校验
	FormID uuid.UUID
	// StorageKey 归档高清图的存储键
	StorageKey string
	// ThumbnailKey 预生成缩略图的存储键
	ThumbnailKey string
	// OriginalFilename 客户端原始文件名
	OriginalFilename string
	// MimeType 存储文件 MIME 类型
	MimeType string
	// SizeBytes 归档高清图字节数
	SizeBytes int64
	// Width 归档高清图宽度（像素）
	Width int
	// Height 归档高清图高度（像素）
	Height int
	// CreatedAt 上传时间
	CreatedAt time.Time
}

// FileStorage 文件存储端口，v1 默认本地磁盘，后续可替换为 S3/OSS 适配器（ADR-0002）。
type FileStorage interface {
	Put(ctx context.Context, key string, r io.Reader) (int64, error)
	Open(ctx context.Context, key string) (io.ReadCloser, error)
	Delete(ctx context.Context, key string) error
}

// Repository 定义媒体元数据持久化与引用校验端口。
type Repository interface {
	Create(ctx context.Context, m *MediaFile) error
	GetByID(ctx context.Context, id uuid.UUID) (*MediaFile, error)
	VerifyBelongsToForm(ctx context.Context, formID uuid.UUID, ids []uuid.UUID) error
	ListByIDs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]*MediaFile, error)
	ListOrphansOlderThan(ctx context.Context, cutoff time.Time, limit int) ([]*MediaFile, error)
	DeleteByID(ctx context.Context, id uuid.UUID) error
}

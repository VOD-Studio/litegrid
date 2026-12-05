package media

import (
	"bytes"
	"context"
	"fmt"
	"image"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"
	"io"
	"path/filepath"
	"time"

	"github.com/disintegration/imaging"
	"github.com/google/uuid"
	_ "golang.org/x/image/webp"

	"litegrid-api/internal/domain/media"
	"litegrid-api/internal/domain/shared"
)

const (
	maxUploadBytes   = 20 << 20 // 20 MiB 服务端硬上限（前端已压缩至 ~400KB，此处兜底异常大图）
	maxArchiveSide   = 2048
	maxThumbnailSide = 360
)

// Service 编排图片上传、缩略图预生成、受控读取与孤立文件清理。
type Service struct {
	repo    media.Repository
	storage media.FileStorage
}

func NewService(repo media.Repository, storage media.FileStorage) *Service {
	return &Service{repo: repo, storage: storage}
}

// UploadImage 解码并自动纠正方向，生成归档高清 JPEG 与 360px 缩略图并落盘。
func (s *Service) UploadImage(ctx context.Context, formID uuid.UUID, origFilename string, r io.Reader) (*media.MediaFile, error) {
	limited := io.LimitReader(r, maxUploadBytes+1)
	rawBytes, err := io.ReadAll(limited)
	if err != nil {
		return nil, shared.BadRequest("读取上传图片失败")
	}
	if len(rawBytes) == 0 {
		return nil, shared.Validation("上传的图片文件为空")
	}
	if len(rawBytes) > maxUploadBytes {
		return nil, shared.Validation("单张图片大小不能超过 20MB")
	}

	// 自动纠正 EXIF 旋转方向，确保手机竖拍照片不会歪斜
	img, err := imaging.Decode(bytes.NewReader(rawBytes), imaging.AutoOrientation(true))
	if err != nil {
		return nil, shared.Validation("不支持的图片格式，请上传 JPG、PNG 或 WebP 图片")
	}

	archiveImg := fitWithin(img, maxArchiveSide)
	thumbImg := fitWithin(archiveImg, maxThumbnailSide)

	var archiveBuf bytes.Buffer
	if err := jpeg.Encode(&archiveBuf, archiveImg, &jpeg.Options{Quality: 84}); err != nil {
		return nil, shared.Internal("编码归档图片失败", err)
	}
	var thumbBuf bytes.Buffer
	if err := jpeg.Encode(&thumbBuf, thumbImg, &jpeg.Options{Quality: 78}); err != nil {
		return nil, shared.Internal("编码缩略图失败", err)
	}

	mediaID := uuid.New()
	randPrefix, err := shared.NewHighEntropyToken(16)
	if err != nil {
		return nil, shared.Internal("生成存储键失败", err)
	}
	storageKey := fmt.Sprintf("forms/%s/media/%s_%s.jpg", formID.String(), mediaID.String(), randPrefix)
	thumbKey := fmt.Sprintf("forms/%s/thumbs/%s_%s_thumb.jpg", formID.String(), mediaID.String(), randPrefix)

	sizeBytes, err := s.storage.Put(ctx, storageKey, bytes.NewReader(archiveBuf.Bytes()))
	if err != nil {
		return nil, shared.Internal("保存归档图片失败", err)
	}
	if _, err := s.storage.Put(ctx, thumbKey, bytes.NewReader(thumbBuf.Bytes())); err != nil {
		_ = s.storage.Delete(ctx, storageKey)
		return nil, shared.Internal("保存缩略图失败", err)
	}

	bounds := archiveImg.Bounds()
	mf := &media.MediaFile{
		ID:               mediaID,
		FormID:           formID,
		StorageKey:       storageKey,
		ThumbnailKey:     thumbKey,
		OriginalFilename: filepath.Base(origFilename),
		MimeType:         "image/jpeg",
		SizeBytes:        sizeBytes,
		Width:            bounds.Dx(),
		Height:           bounds.Dy(),
		CreatedAt:        time.Now().UTC(),
	}
	if err := s.repo.Create(ctx, mf); err != nil {
		_ = s.storage.Delete(ctx, storageKey)
		_ = s.storage.Delete(ctx, thumbKey)
		return nil, err
	}
	return mf, nil
}

// OpenForForm 校验图片归属指定表单后返回归档图或缩略图读取流。
func (s *Service) OpenForForm(ctx context.Context, formID, mediaID uuid.UUID, thumbnail bool) (*media.MediaFile, io.ReadCloser, error) {
	mf, err := s.repo.GetByID(ctx, mediaID)
	if err != nil {
		return nil, nil, err
	}
	if mf.FormID != formID {
		return nil, nil, shared.NotFound("图片")
	}
	key := mf.StorageKey
	if thumbnail {
		key = mf.ThumbnailKey
	}
	rc, err := s.storage.Open(ctx, key)
	if err != nil {
		return nil, nil, shared.NotFound("图片文件")
	}
	return mf, rc, nil
}

// CleanupOrphans 删除超过指定时长仍未被任何 Issue 或 Rectification 引用的孤立图片。
func (s *Service) CleanupOrphans(ctx context.Context, olderThan time.Duration) int {
	cutoff := time.Now().UTC().Add(-olderThan)
	orphans, err := s.repo.ListOrphansOlderThan(ctx, cutoff, 100)
	if err != nil {
		return 0
	}
	cleaned := 0
	for _, mf := range orphans {
		_ = s.storage.Delete(ctx, mf.StorageKey)
		_ = s.storage.Delete(ctx, mf.ThumbnailKey)
		if err := s.repo.DeleteByID(ctx, mf.ID); err == nil {
			cleaned++
		}
	}
	return cleaned
}

func fitWithin(src image.Image, maxSide int) image.Image {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= maxSide && h <= maxSide {
		return src
	}
	return imaging.Fit(src, maxSide, maxSide, imaging.Lanczos)
}

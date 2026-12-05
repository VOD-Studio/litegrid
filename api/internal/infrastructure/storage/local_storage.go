package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// LocalStorage 基于本地磁盘的 FileStorage 适配器，防止路径穿越并采用原子落盘。
type LocalStorage struct {
	root string
}

// NewLocalStorage 初始化本地存储根目录。
func NewLocalStorage(root string) (*LocalStorage, error) {
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return nil, fmt.Errorf("resolve storage root: %w", err)
	}
	if err := os.MkdirAll(absRoot, 0o755); err != nil {
		return nil, fmt.Errorf("create storage root: %w", err)
	}
	return &LocalStorage{root: absRoot}, nil
}

func (s *LocalStorage) resolvePath(key string) (string, error) {
	cleaned := filepath.Clean(strings.TrimLeft(key, "/\\"))
	if cleaned == "." || cleaned == "" || strings.HasPrefix(cleaned, "..") {
		return "", fmt.Errorf("invalid storage key: %q", key)
	}
	full := filepath.Join(s.root, cleaned)
	rel, err := filepath.Rel(s.root, full)
	if err != nil || strings.HasPrefix(rel, "..") {
		return "", fmt.Errorf("storage key escapes root: %q", key)
	}
	return full, nil
}

// Put 将数据流原子写入目标键。
func (s *LocalStorage) Put(_ context.Context, key string, r io.Reader) (int64, error) {
	full, err := s.resolvePath(key)
	if err != nil {
		return 0, err
	}
	dir := filepath.Dir(full)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return 0, fmt.Errorf("mkdir %s: %w", dir, err)
	}

	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return 0, fmt.Errorf("create temp file: %w", err)
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	written, err := io.Copy(tmp, r)
	if err != nil {
		_ = tmp.Close()
		return 0, fmt.Errorf("write temp file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return 0, fmt.Errorf("close temp file: %w", err)
	}
	if err := os.Rename(tmpPath, full); err != nil {
		return 0, fmt.Errorf("rename temp file: %w", err)
	}
	cleanup = false
	return written, nil
}

// Open 打开存储键对应的只读文件句柄。
func (s *LocalStorage) Open(_ context.Context, key string) (io.ReadCloser, error) {
	full, err := s.resolvePath(key)
	if err != nil {
		return nil, err
	}
	return os.Open(full)
}

// Delete 删除存储键对应文件；若文件不存在视为幂等成功。
func (s *LocalStorage) Delete(_ context.Context, key string) error {
	full, err := s.resolvePath(key)
	if err != nil {
		return err
	}
	err = os.Remove(full)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

package shared

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"strings"
	"unicode/utf8"
)

// NewHighEntropyToken 生成不可猜测的 URL-safe 随机令牌（默认 24 字节 → 32 字符）。
func NewHighEntropyToken(numBytes int) (string, error) {
	if numBytes < 16 {
		numBytes = 24
	}
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate random token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// HashToken 对会话令牌做 SHA-256 十六进制摘要，避免数据库落明文。
func HashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

// SignScopeMAC 生成表单口令解锁 Cookie 的 HMAC-SHA256 签名，绑定 formID 与当前 passcodeHash。
func SignScopeMAC(secret, formID, passcodeHash string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(formID))
	mac.Write([]byte(":"))
	mac.Write([]byte(passcodeHash))
	return hex.EncodeToString(mac.Sum(nil))
}

// VerifyScopeMAC 恒定时间校验表单口令作用域签名。
func VerifyScopeMAC(secret, formID, passcodeHash, candidate string) bool {
	expected := SignScopeMAC(secret, formID, passcodeHash)
	return hmac.Equal([]byte(expected), []byte(candidate))
}

var invalidPathChars = strings.NewReplacer(
	"/", "_",
	"\\", "_",
	":", "_",
	"*", "_",
	"?", "_",
	"\"", "_",
	"<", "_",
	">", "_",
	"|", "_",
	"\r", " ",
	"\n", " ",
	"\t", " ",
)

// SanitizeExportSegment 清洗导出 ZIP 中的目录/文件名片段，防止路径穿越、非法字符和超长名称。
func SanitizeExportSegment(raw string, maxRunes int, fallback string) string {
	cleaned := invalidPathChars.Replace(strings.TrimSpace(raw))
	cleaned = strings.Trim(cleaned, ". _")
	for strings.Contains(cleaned, "..") {
		cleaned = strings.ReplaceAll(cleaned, "..", "_")
	}
	cleaned = strings.Join(strings.Fields(cleaned), "_")
	cleaned = strings.Trim(cleaned, ". _")
	if cleaned == "" {
		return fallback
	}
	if maxRunes > 0 && utf8.RuneCountInString(cleaned) > maxRunes {
		runes := []rune(cleaned)
		cleaned = strings.TrimRight(string(runes[:maxRunes]), ". _")
		if cleaned == "" {
			return fallback
		}
	}
	return cleaned
}

// UniqueExportName 在同级目录内为名称去重，冲突时追加 _2、_3 后缀。
func UniqueExportName(base string, used map[string]int) string {
	key := strings.ToLower(base)
	count := used[key]
	if count == 0 {
		used[key] = 1
		return base
	}
	for {
		count++
		candidate := fmt.Sprintf("%s_%d", base, count)
		candKey := strings.ToLower(candidate)
		if used[candKey] == 0 {
			used[key] = count
			used[candKey] = 1
			return candidate
		}
	}
}

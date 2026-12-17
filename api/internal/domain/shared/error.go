package shared

import (
	"errors"
	"fmt"
)

// ErrorCode 机器可读领域错误码，领域层不感知 HTTP 状态码。
type ErrorCode string

const (
	CodeNotFound         ErrorCode = "NOT_FOUND"
	CodeBadRequest       ErrorCode = "BAD_REQUEST"
	CodeUnauthorized     ErrorCode = "UNAUTHORIZED"
	CodeForbidden        ErrorCode = "FORBIDDEN"
	CodeConflict         ErrorCode = "CONFLICT"
	CodeValidation       ErrorCode = "VALIDATION_ERROR"
	CodePasscodeRequired ErrorCode = "PASSCODE_REQUIRED"
	CodeFormClosed       ErrorCode = "FORM_CLOSED"
	CodeTooManyRequests  ErrorCode = "TOO_MANY_REQUESTS"
	CodeInternal         ErrorCode = "INTERNAL_ERROR"
)

// DomainError 统一领域错误载体，由 HTTP 接口层翻译为状态码与 JSON 响应。
type DomainError struct {
	// Code 机器可读错误码
	Code ErrorCode
	// Message 面向用户的错误说明
	Message string
	// Err 底层包装错误，用于日志追踪与 errors.Is/As
	Err error
}

func (e *DomainError) Error() string {
	if e.Err != nil {
		return fmt.Sprintf("%s: %s (caused by: %v)", e.Code, e.Message, e.Err)
	}
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

func (e *DomainError) Unwrap() error { return e.Err }

func NewError(code ErrorCode, message string) *DomainError {
	return &DomainError{Code: code, Message: message}
}

func NotFound(resource string) *DomainError {
	return NewError(CodeNotFound, fmt.Sprintf("%s不存在", resource))
}

func BadRequest(message string) *DomainError {
	return NewError(CodeBadRequest, message)
}

func Unauthorized(message string) *DomainError {
	if message == "" {
		message = "请先登录"
	}
	return NewError(CodeUnauthorized, message)
}

func Forbidden(message string) *DomainError {
	if message == "" {
		message = "无权限执行该操作"
	}
	return NewError(CodeForbidden, message)
}

func Conflict(message string) *DomainError {
	return NewError(CodeConflict, message)
}

func Validation(message string) *DomainError {
	return NewError(CodeValidation, message)
}

func PasscodeRequired(message string) *DomainError {
	if message == "" {
		message = "该表单需要输入访问口令"
	}
	return NewError(CodePasscodeRequired, message)
}

func FormClosed(message string) *DomainError {
	if message == "" {
		message = "该表单已关闭收集"
	}
	return NewError(CodeFormClosed, message)
}

func Internal(message string, err error) *DomainError {
	return &DomainError{Code: CodeInternal, Message: message, Err: err}
}

// IsCode 判断错误链中是否包含指定领域错误码。
func IsCode(err error, code ErrorCode) bool {
	var de *DomainError
	return errors.As(err, &de) && de.Code == code
}

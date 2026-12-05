package response

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"

	"github.com/go-playground/validator/v10"
	"github.com/rs/zerolog/log"

	"litegrid-api/internal/domain/shared"
)

type errorEnvelope struct {
	Error     string              `json:"error"`
	Message   string              `json:"message"`
	RequestID string              `json:"request_id,omitempty"`
	Details   map[string][]string `json:"details,omitempty"`
}

// WriteJSON 输出 JSON 响应。
func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if payload != nil {
		_ = json.NewEncoder(w).Encode(payload)
	}
}

// DecodeAndValidate 解析请求 JSON 并用 validator/v10 执行 DTO 校验。
func DecodeAndValidate(r *http.Request, validate *validator.Validate, dst any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 2<<20))
	if err := dec.Decode(dst); err != nil {
		return err
	}
	if validate != nil {
		if err := validate.Struct(dst); err != nil {
			return err
		}
	}
	return nil
}

// RespondError 将 DomainError、validator 校验错误与 JSON 解析错误统一翻译为 HTTP 错误信封。
func RespondError(w http.ResponseWriter, r *http.Request, err error) {
	if err == nil {
		return
	}
	reqID := r.Header.Get("X-Request-Id")

	var de *shared.DomainError
	if errors.As(err, &de) {
		WriteJSON(w, httpStatusForCode(de.Code), errorEnvelope{
			Error:     string(de.Code),
			Message:   de.Message,
			RequestID: reqID,
		})
		return
	}

	var valErrs validator.ValidationErrors
	if errors.As(err, &valErrs) {
		details := make(map[string][]string, len(valErrs))
		for _, fe := range valErrs {
			details[fe.Field()] = append(details[fe.Field()], fmt.Sprintf("校验失败: %s", fe.Tag()))
		}
		WriteJSON(w, http.StatusBadRequest, errorEnvelope{
			Error:     string(shared.CodeValidation),
			Message:   "请求参数校验失败",
			RequestID: reqID,
			Details:   details,
		})
		return
	}

	var syntaxErr *json.SyntaxError
	if errors.As(err, &syntaxErr) {
		WriteJSON(w, http.StatusBadRequest, errorEnvelope{
			Error:     string(shared.CodeBadRequest),
			Message:   "请求体 JSON 格式错误",
			RequestID: reqID,
		})
		return
	}
	var unmarshalErr *json.UnmarshalTypeError
	if errors.As(err, &unmarshalErr) {
		WriteJSON(w, http.StatusBadRequest, errorEnvelope{
			Error:     string(shared.CodeBadRequest),
			Message:   fmt.Sprintf("字段 %s 类型错误", unmarshalErr.Field),
			RequestID: reqID,
		})
		return
	}
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		WriteJSON(w, http.StatusBadRequest, errorEnvelope{
			Error:     string(shared.CodeBadRequest),
			Message:   "请求体为空或不完整",
			RequestID: reqID,
		})
		return
	}

	log.Error().Err(err).Str("request_id", reqID).Str("path", r.URL.Path).Str("method", r.Method).Msg("未处理服务异常")
	WriteJSON(w, http.StatusInternalServerError, errorEnvelope{
		Error:     string(shared.CodeInternal),
		Message:   "服务器内部错误",
		RequestID: reqID,
	})
}

func httpStatusForCode(code shared.ErrorCode) int {
	switch code {
	case shared.CodeBadRequest, shared.CodeValidation:
		return http.StatusBadRequest
	case shared.CodeUnauthorized:
		return http.StatusUnauthorized
	case shared.CodeForbidden, shared.CodePasscodeRequired, shared.CodeFormClosed:
		return http.StatusForbidden
	case shared.CodeNotFound:
		return http.StatusNotFound
	case shared.CodeConflict:
		return http.StatusConflict
	case shared.CodeTooManyRequests:
		return http.StatusTooManyRequests
	default:
		return http.StatusInternalServerError
	}
}

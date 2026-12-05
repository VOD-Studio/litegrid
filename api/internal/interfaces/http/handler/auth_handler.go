package handler

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"

	appauth "litegrid-api/internal/application/auth"
	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/shared"
	"litegrid-api/internal/interfaces/http/response"
	"litegrid-api/internal/middleware"
)

// AuthHandler 处理管理员认证与超管账号管理 HTTP 请求。
type AuthHandler struct {
	authSvc      *appauth.Service
	validate     *validator.Validate
	cookieSecure bool
}

func NewAuthHandler(authSvc *appauth.Service, cookieSecure bool) *AuthHandler {
	return &AuthHandler{
		authSvc:      authSvc,
		validate:     validator.New(),
		cookieSecure: cookieSecure,
	}
}

type loginRequest struct {
	Username string `json:"username" validate:"required"`
	Password string `json:"password" validate:"required"`
}

func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	a, token, expiresAt, err := h.authSvc.Login(r.Context(), req.Username, req.Password)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     middleware.AdminSessionCookie,
		Value:    token,
		Path:     "/",
		Expires:  expiresAt,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   h.cookieSecure,
	})
	response.WriteJSON(w, http.StatusOK, ToAdminDTO(a))
}

func (h *AuthHandler) Logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(middleware.AdminSessionCookie); err == nil && c.Value != "" {
		_ = h.authSvc.Logout(r.Context(), c.Value)
	}
	http.SetCookie(w, &http.Cookie{
		Name:     middleware.AdminSessionCookie,
		Value:    "",
		Path:     "/",
		Expires:  time.Unix(0, 0),
		MaxAge:   -1,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   h.cookieSecure,
	})
	w.WriteHeader(http.StatusNoContent)
}

func (h *AuthHandler) Me(w http.ResponseWriter, r *http.Request) {
	a := middleware.CurrentAdmin(r.Context())
	if a == nil {
		response.RespondError(w, r, shared.Unauthorized(""))
		return
	}
	response.WriteJSON(w, http.StatusOK, ToAdminDTO(a))
}

func (h *AuthHandler) ListAccounts(w http.ResponseWriter, r *http.Request) {
	list, err := h.authSvc.ListAdmins(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]AdminDTO, 0, len(list))
	for _, a := range list {
		items = append(items, ToAdminDTO(a))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type createAccountRequest struct {
	Username    string `json:"username" validate:"required,min=2,max=64"`
	DisplayName string `json:"display_name" validate:"max=64"`
	Password    string `json:"password" validate:"required,min=6,max=128"`
	Role        string `json:"role" validate:"omitempty,oneof=admin super_admin"`
}

func (h *AuthHandler) CreateAccount(w http.ResponseWriter, r *http.Request) {
	var req createAccountRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	a, err := h.authSvc.CreateAdmin(r.Context(), appauth.CreateAdminInput{
		Username:    req.Username,
		DisplayName: req.DisplayName,
		Password:    req.Password,
		Role:        admin.Role(req.Role),
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusCreated, ToAdminDTO(a))
}

type updateAccountRequest struct {
	DisplayName *string `json:"display_name" validate:"omitempty,min=1,max=64"`
	Disabled    *bool   `json:"disabled"`
	NewPassword *string `json:"new_password" validate:"omitempty,min=6,max=128"`
}

func (h *AuthHandler) UpdateAccount(w http.ResponseWriter, r *http.Request) {
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		response.RespondError(w, r, shared.BadRequest("无效的管理员 ID"))
		return
	}
	var req updateAccountRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	updated, err := h.authSvc.UpdateAdmin(r.Context(), actor.ID, targetID, appauth.UpdateAdminInput{
		DisplayName: req.DisplayName,
		Disabled:    req.Disabled,
		NewPassword: req.NewPassword,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, ToAdminDTO(updated))
}

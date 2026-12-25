package handler

import (
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"

	appauth "litegrid-api/internal/application/auth"
	appform "litegrid-api/internal/application/form"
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

type changePasswordRequest struct {
	OldPassword string `json:"old_password" validate:"required"`
	NewPassword string `json:"new_password" validate:"required,min=6,max=128"`
}

func (h *AuthHandler) ChangeMyPassword(w http.ResponseWriter, r *http.Request) {
	actor := middleware.CurrentAdmin(r.Context())
	if actor == nil {
		response.RespondError(w, r, shared.Unauthorized(""))
		return
	}
	var req changePasswordRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.authSvc.ChangePassword(r.Context(), actor.ID, req.OldPassword, req.NewPassword); err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *AuthHandler) ListAccounts(w http.ResponseWriter, r *http.Request) {
	list, err := h.authSvc.ListAdminAccounts(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	ids := make([]uuid.UUID, 0, len(list))
	for _, a := range list {
		ids = append(ids, a.ID)
	}
	projMap, err := h.authSvc.ListManagedProjectsMap(r.Context(), ids)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	memberMap, err := h.authSvc.ListManagedMembersMap(r.Context(), ids)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items := make([]AdminDTO, 0, len(list))
	for _, a := range list {
		items = append(items, ToAdminDTOWithScope(a, projMap[a.ID], memberMap[a.ID]))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type createAccountRequest struct {
	Username    string      `json:"username" validate:"required,min=2,max=64"`
	DisplayName string      `json:"display_name" validate:"max=64"`
	Department  string      `json:"department" validate:"max=64"`
	Phone       string      `json:"phone" validate:"max=32"`
	Password    string      `json:"password" validate:"required,min=6,max=128"`
	Role        string      `json:"role" validate:"omitempty,oneof=admin super_admin"`
	ProjectIDs  []uuid.UUID `json:"project_ids"`
	MemberIDs   []uuid.UUID `json:"member_ids"`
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
		Department:  req.Department,
		Phone:       req.Phone,
		Password:    req.Password,
		Role:        admin.Role(req.Role),
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if len(req.ProjectIDs) > 0 && a.Role == admin.RoleAdmin {
		if err := h.authSvc.SetAdminManagedProjects(r.Context(), a.ID, req.ProjectIDs); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	if len(req.MemberIDs) > 0 && a.Role == admin.RoleAdmin {
		if err := h.authSvc.SetAdminManagedMembers(r.Context(), a.ID, req.MemberIDs); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	projMap, _ := h.authSvc.ListManagedProjectsMap(r.Context(), []uuid.UUID{a.ID})
	memberMap, _ := h.authSvc.ListManagedMembersMap(r.Context(), []uuid.UUID{a.ID})
	response.WriteJSON(w, http.StatusCreated, ToAdminDTOWithScope(a, projMap[a.ID], memberMap[a.ID]))
}

type updateAccountRequest struct {
	DisplayName *string     `json:"display_name" validate:"omitempty,min=1,max=64"`
	Department  *string     `json:"department" validate:"omitempty,max=64"`
	Phone       *string     `json:"phone" validate:"omitempty,max=32"`
	Role        *string     `json:"role" validate:"omitempty,oneof=admin super_admin"`
	Disabled    *bool       `json:"disabled"`
	NewPassword *string     `json:"new_password" validate:"omitempty,min=6,max=128"`
	ProjectIDs  []uuid.UUID `json:"project_ids"`
	SetProjects bool        `json:"set_projects"`
	MemberIDs   []uuid.UUID `json:"member_ids"`
	SetMembers  bool        `json:"set_members"`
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
	var rolePtr *admin.Role
	if req.Role != nil {
		rVal := admin.Role(*req.Role)
		rolePtr = &rVal
	}
	actor := middleware.CurrentAdmin(r.Context())
	updated, err := h.authSvc.UpdateAdmin(r.Context(), actor.ID, targetID, appauth.UpdateAdminInput{
		DisplayName: req.DisplayName,
		Department:  req.Department,
		Phone:       req.Phone,
		Role:        rolePtr,
		Disabled:    req.Disabled,
		NewPassword: req.NewPassword,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if req.SetProjects {
		if err := h.authSvc.SetAdminManagedProjects(r.Context(), targetID, req.ProjectIDs); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	if req.SetMembers {
		if err := h.authSvc.SetAdminManagedMembers(r.Context(), targetID, req.MemberIDs); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	projMap, _ := h.authSvc.ListManagedProjectsMap(r.Context(), []uuid.UUID{updated.ID})
	memberMap, _ := h.authSvc.ListManagedMembersMap(r.Context(), []uuid.UUID{updated.ID})
	response.WriteJSON(w, http.StatusOK, ToAdminDTOWithScope(updated, projMap[updated.ID], memberMap[updated.ID]))
}

type setProjectsRequest struct {
	ProjectIDs []uuid.UUID `json:"project_ids"`
}

func (h *AuthHandler) SetAccountProjects(w http.ResponseWriter, r *http.Request) {
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		response.RespondError(w, r, shared.BadRequest("无效的管理员 ID"))
		return
	}
	var req setProjectsRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.authSvc.SetAdminManagedProjects(r.Context(), targetID, req.ProjectIDs); err != nil {
		response.RespondError(w, r, err)
		return
	}
	projMap, _ := h.authSvc.ListManagedProjectsMap(r.Context(), []uuid.UUID{targetID})
	response.WriteJSON(w, http.StatusOK, map[string]any{"projects": ToProjectBriefDTOs(projMap[targetID])})
}

type setMembersRequest struct {
	MemberIDs []uuid.UUID `json:"member_ids"`
}

func (h *AuthHandler) SetAccountMembers(w http.ResponseWriter, r *http.Request) {
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		response.RespondError(w, r, shared.BadRequest("无效的管理员 ID"))
		return
	}
	var req setMembersRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.authSvc.SetAdminManagedMembers(r.Context(), targetID, req.MemberIDs); err != nil {
		response.RespondError(w, r, err)
		return
	}
	memberMap, _ := h.authSvc.ListManagedMembersMap(r.Context(), []uuid.UUID{targetID})
	response.WriteJSON(w, http.StatusOK, map[string]any{"managed_members": ToMemberBriefDTOs(memberMap[targetID])})
}

func (h *AuthHandler) DeleteAccount(w http.ResponseWriter, r *http.Request) {
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		response.RespondError(w, r, shared.BadRequest("无效的管理员 ID"))
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	if err := h.authSvc.DeleteAdminAccount(r.Context(), actor.ID, targetID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ============================================================
// 系统普通用户管理（超级管理员可管理全部普通用户；普通管理员可管理其账号下的普通用户：新建、编辑、启停、删除与批量导入）
// ============================================================

func (h *AuthHandler) ListUsers(w http.ResponseWriter, r *http.Request) {
	actor := middleware.CurrentAdmin(r.Context())
	list, err := h.authSvc.ListMembersForActor(r.Context(), actor)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	ids := make([]uuid.UUID, 0, len(list))
	for _, a := range list {
		ids = append(ids, a.ID)
	}
	projMap, err := h.authSvc.ListMemberProjectsMap(r.Context(), ids)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var adminMap map[uuid.UUID][]admin.AdminBrief
	if actor != nil && actor.Role == admin.RoleSuperAdmin {
		adminMap, err = h.authSvc.ListMemberAdminsMap(r.Context(), ids)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	items := make([]AdminDTO, 0, len(list))
	for _, a := range list {
		items = append(items, ToAdminDTOWithProjectsAndAdmins(a, projMap[a.ID], adminMap[a.ID]))
	}
	response.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

type createUserRequest struct {
	Username    string      `json:"username" validate:"omitempty,max=64"`
	DisplayName string      `json:"display_name" validate:"required,min=1,max=64"`
	Department  string      `json:"department" validate:"max=64"`
	Phone       string      `json:"phone" validate:"max=32"`
	PinCode     string      `json:"pin_code" validate:"max=16"`
	Password    string      `json:"password" validate:"omitempty,min=6,max=128"`
	AdminIDs    []uuid.UUID `json:"admin_ids"`
}

func (h *AuthHandler) CreateUser(w http.ResponseWriter, r *http.Request) {
	var req createUserRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	a, reused, err := h.authSvc.CreateOrAttachMemberForActor(r.Context(), actor, appauth.CreateAdminInput{
		Username:    req.Username,
		DisplayName: req.DisplayName,
		Department:  req.Department,
		Phone:       req.Phone,
		PinCode:     req.PinCode,
		Password:    req.Password,
		Role:        admin.RoleMember,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	// 超级管理员新建普通用户时，可直接指定归属的普通管理员
	if actor != nil && actor.Role == admin.RoleSuperAdmin && len(req.AdminIDs) > 0 {
		if err := h.authSvc.SetMemberManagedAdmins(r.Context(), a.ID, req.AdminIDs); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	projMap, _ := h.authSvc.ListMemberProjectsMap(r.Context(), []uuid.UUID{a.ID})
	var adminMap map[uuid.UUID][]admin.AdminBrief
	if actor != nil && actor.Role == admin.RoleSuperAdmin {
		adminMap, _ = h.authSvc.ListMemberAdminsMap(r.Context(), []uuid.UUID{a.ID})
	}
	dto := ToAdminDTOWithProjectsAndAdmins(a, projMap[a.ID], adminMap[a.ID])
	dto.Reused = reused
	response.WriteJSON(w, http.StatusCreated, dto)
}

type updateUserRequest struct {
	DisplayName *string     `json:"display_name" validate:"omitempty,min=1,max=64"`
	Department  *string     `json:"department" validate:"omitempty,max=64"`
	Phone       *string     `json:"phone" validate:"omitempty,max=32"`
	PinCode     *string     `json:"pin_code" validate:"omitempty,max=16"`
	Disabled    *bool       `json:"disabled"`
	NewPassword *string     `json:"new_password" validate:"omitempty,min=6,max=128"`
	AdminIDs    []uuid.UUID `json:"admin_ids"`
	SetAdmins   bool        `json:"set_admins"`
}

func (h *AuthHandler) UpdateUser(w http.ResponseWriter, r *http.Request) {
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		response.RespondError(w, r, shared.BadRequest("无效的用户 ID"))
		return
	}
	var req updateUserRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	actor := middleware.CurrentAdmin(r.Context())
	allowed, err := h.authSvc.CanAdminManageMember(r.Context(), actor, targetID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if !allowed {
		response.RespondError(w, r, shared.Forbidden("无权管理该普通用户账号"))
		return
	}
	updated, err := h.authSvc.UpdateMember(r.Context(), actor.ID, targetID, appauth.UpdateAdminInput{
		DisplayName: req.DisplayName,
		Department:  req.Department,
		Phone:       req.Phone,
		PinCode:     req.PinCode,
		Disabled:    req.Disabled,
		NewPassword: req.NewPassword,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if actor != nil && actor.Role == admin.RoleSuperAdmin && req.SetAdmins {
		if err := h.authSvc.SetMemberManagedAdmins(r.Context(), updated.ID, req.AdminIDs); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	projMap, _ := h.authSvc.ListMemberProjectsMap(r.Context(), []uuid.UUID{updated.ID})
	var adminMap map[uuid.UUID][]admin.AdminBrief
	if actor != nil && actor.Role == admin.RoleSuperAdmin {
		adminMap, _ = h.authSvc.ListMemberAdminsMap(r.Context(), []uuid.UUID{updated.ID})
	}
	response.WriteJSON(w, http.StatusOK, ToAdminDTOWithProjectsAndAdmins(updated, projMap[updated.ID], adminMap[updated.ID]))
}

func (h *AuthHandler) DeleteUser(w http.ResponseWriter, r *http.Request) {
	actor := middleware.CurrentAdmin(r.Context())
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		response.RespondError(w, r, shared.BadRequest("无效的用户 ID"))
		return
	}
	allowed, err := h.authSvc.CanAdminManageMember(r.Context(), actor, targetID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if !allowed {
		response.RespondError(w, r, shared.Forbidden("无权删除该普通用户账号"))
		return
	}
	if _, err := h.authSvc.DeleteOrDetachMemberForActor(r.Context(), actor, targetID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type batchImportUsersRequest struct {
	RawText string `json:"raw_text" validate:"required"`
}

func (h *AuthHandler) BatchImportUsers(w http.ResponseWriter, r *http.Request) {
	var req batchImportUsersRequest
	if err := response.DecodeAndValidate(r, h.validate, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	lines := strings.Split(strings.ReplaceAll(req.RawText, "\r\n", "\n"), "\n")
	inputs := make([]appauth.CreateAdminInput, 0, len(lines))
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		fields := splitUserImportFields(line)
		if len(fields) == 0 || fields[0] == "" {
			continue
		}
		displayName := fields[0]
		dept := ""
		username := ""
		phone := ""
		switch len(fields) {
		case 2:
			if isPhoneLikeField(fields[1]) {
				phone = fields[1]
			} else {
				dept = fields[1]
			}
		case 3:
			if isPhoneLikeField(fields[1]) {
				phone = fields[1]
				dept = fields[2]
			} else if isPhoneLikeField(fields[2]) {
				dept = fields[1]
				phone = fields[2]
			} else {
				dept = fields[1]
				username = fields[2]
			}
		default:
			if len(fields) >= 4 {
				dept = fields[1]
				username = fields[2]
				phone = fields[3]
			}
		}
		inputs = append(inputs, appauth.CreateAdminInput{
			Username:    username,
			DisplayName: displayName,
			Department:  dept,
			Phone:       phone,
			Role:        admin.RoleMember,
		})
	}
	actor := middleware.CurrentAdmin(r.Context())
	created, skipped, err := h.authSvc.BatchCreateMembersForActor(r.Context(), actor, inputs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dtos := make([]AdminDTO, 0, len(created))
	for _, a := range created {
		dtos = append(dtos, ToAdminDTO(a))
	}
	response.WriteJSON(w, http.StatusCreated, map[string]any{"created": dtos, "skipped": skipped})
}

func (h *AuthHandler) ImportUsersXLSX(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(10 << 20); err != nil {
		response.RespondError(w, r, shared.BadRequest("请上传不超过 10MB 的 Excel 文件"))
		return
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		response.RespondError(w, r, shared.BadRequest("缺少上传文件字段 file"))
		return
	}
	defer func() { _ = file.Close() }()

	assignees, usernames, err := appform.ParseMembersFromXLSX(file)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	inputs := make([]appauth.CreateAdminInput, 0, len(assignees))
	for i, a := range assignees {
		inputs = append(inputs, appauth.CreateAdminInput{
			Username:    strings.TrimSpace(usernames[i]),
			DisplayName: a.Name,
			Department:  a.Label,
			Phone:       a.Phone,
			Role:        admin.RoleMember,
		})
	}
	actor := middleware.CurrentAdmin(r.Context())
	created, skipped, err := h.authSvc.BatchCreateMembersForActor(r.Context(), actor, inputs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dtos := make([]AdminDTO, 0, len(created))
	for _, a := range created {
		dtos = append(dtos, ToAdminDTO(a))
	}
	response.WriteJSON(w, http.StatusCreated, map[string]any{"created": dtos, "skipped": skipped})
}

func isPhoneLikeField(s string) bool {
	if len(s) < 7 || len(s) > 20 {
		return false
	}
	digits := 0
	for _, r := range s {
		if r >= '0' && r <= '9' {
			digits++
		} else if r != '-' && r != '+' && r != ' ' {
			return false
		}
	}
	return digits >= 7
}

func splitUserImportFields(line string) []string {
	for _, sep := range []string{"\t", "|", "｜", ",", "，"} {
		if strings.Contains(line, sep) {
			parts := strings.Split(line, sep)
			out := make([]string, 0, len(parts))
			for _, p := range parts {
				out = append(out, strings.TrimSpace(p))
			}
			return out
		}
	}
	return strings.Fields(line)
}

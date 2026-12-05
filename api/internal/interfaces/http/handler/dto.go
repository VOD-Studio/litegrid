package handler

import (
	"fmt"
	"time"

	"github.com/google/uuid"

	"litegrid-api/internal/domain/admin"
	"litegrid-api/internal/domain/exportjob"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/domain/media"
)

// AdminDTO 对外暴露的管理员信息（不含密码哈希）。
type AdminDTO struct {
	ID          uuid.UUID `json:"id"`
	Username    string    `json:"username"`
	DisplayName string    `json:"display_name"`
	Role        string    `json:"role"`
	Disabled    bool      `json:"disabled"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

func ToAdminDTO(a *admin.Admin) AdminDTO {
	return AdminDTO{
		ID:          a.ID,
		Username:    a.Username,
		DisplayName: a.DisplayName,
		Role:        string(a.Role),
		Disabled:    a.Disabled,
		CreatedAt:   a.CreatedAt,
		UpdatedAt:   a.UpdatedAt,
	}
}

type ProgressDTO struct {
	Total          int    `json:"total"`
	Rectified      int    `json:"rectified"`
	Pending        int    `json:"pending"`
	Rejected       int    `json:"rejected"`
	CompletionRate int    `json:"completion_rate"`
	State          string `json:"state"`
}

func ToProgressDTO(p form.Progress) ProgressDTO {
	return ProgressDTO{
		Total:          p.Total,
		Rectified:      p.Rectified,
		Pending:        p.Pending,
		Rejected:       p.Rejected,
		CompletionRate: p.CompletionRate(),
		State:          p.State(),
	}
}

type FormDTO struct {
	ID                       uuid.UUID `json:"id"`
	Kind                     string    `json:"kind"`
	CollectionMode           string    `json:"collection_mode"`
	Title                    string    `json:"title"`
	Description              string    `json:"description"`
	Status                   string    `json:"status"`
	RequireRectificationNote bool      `json:"require_rectification_note"`
	MaxItemsPerAssignee      int       `json:"max_items_per_assignee"`
	MaxPhotosPerField        int       `json:"max_photos_per_field"`
	ShareToken               string    `json:"share_token"`
	HasPasscode              bool      `json:"has_passcode"`
	CreatedBy                uuid.UUID `json:"created_by"`
	CreatedAt                time.Time `json:"created_at"`
	UpdatedAt                time.Time `json:"updated_at"`
}

func ToFormDTO(f *form.Form) FormDTO {
	return FormDTO{
		ID:                       f.ID,
		Kind:                     string(f.Kind),
		CollectionMode:           string(f.CollectionMode),
		Title:                    f.Title,
		Description:              f.Description,
		Status:                   string(f.Status),
		RequireRectificationNote: f.RequireRectificationNote,
		MaxItemsPerAssignee:      f.MaxItemsPerAssignee,
		MaxPhotosPerField:        f.EffectiveMaxPhotos(),
		ShareToken:               f.ShareToken,
		HasPasscode:              f.HasPasscode(),
		CreatedBy:                f.CreatedBy,
		CreatedAt:                f.CreatedAt,
		UpdatedAt:                f.UpdatedAt,
	}
}

type FormSummaryDTO struct {
	FormDTO
	AssigneeCount          int         `json:"assignee_count"`
	SubmittedAssigneeCount int         `json:"submitted_assignee_count"`
	Progress               ProgressDTO `json:"progress"`
	LatestSubmittedAt      *time.Time  `json:"latest_submitted_at"`
}

func ToFormSummaryDTO(s *form.FormSummary) FormSummaryDTO {
	return FormSummaryDTO{
		FormDTO:                ToFormDTO(s.Form),
		AssigneeCount:          s.AssigneeCount,
		SubmittedAssigneeCount: s.SubmittedAssigneeCount,
		Progress:               ToProgressDTO(s.Progress),
		LatestSubmittedAt:      s.LatestSubmittedAt,
	}
}

type ActivityEventDTO struct {
	Kind          string    `json:"kind"`
	IssueID       uuid.UUID `json:"issue_id"`
	AssigneeID    uuid.UUID `json:"assignee_id"`
	AssigneeName  string    `json:"assignee_name"`
	AssigneeLabel string    `json:"assignee_label"`
	Description   string    `json:"description"`
	Reason        string    `json:"reason,omitempty"`
	OccurredAt    time.Time `json:"occurred_at"`
}

func ToActivityEventDTO(ev form.ActivityEvent) ActivityEventDTO {
	return ActivityEventDTO{
		Kind:          ev.Kind,
		IssueID:       ev.IssueID,
		AssigneeID:    ev.AssigneeID,
		AssigneeName:  ev.AssigneeName,
		AssigneeLabel: ev.AssigneeLabel,
		Description:   ev.Description,
		Reason:        ev.Reason,
		OccurredAt:    ev.OccurredAt,
	}
}

type AssigneeDTO struct {
	ID          uuid.UUID `json:"id"`
	FormID      uuid.UUID `json:"form_id"`
	Name        string    `json:"name"`
	Label       string    `json:"label"`
	DisplayName string    `json:"display_name"`
	SortOrder   int       `json:"sort_order"`
	CreatedAt   time.Time `json:"created_at"`
}

func ToAssigneeDTO(a *form.Assignee) AssigneeDTO {
	return AssigneeDTO{
		ID:          a.ID,
		FormID:      a.FormID,
		Name:        a.Name,
		Label:       a.Label,
		DisplayName: a.DisplayName(),
		SortOrder:   a.SortOrder,
		CreatedAt:   a.CreatedAt,
	}
}

type AssigneeProgressDTO struct {
	Assignee          AssigneeDTO `json:"assignee"`
	Progress          ProgressDTO `json:"progress"`
	LatestSubmittedAt *time.Time  `json:"latest_submitted_at"`
}

func ToAssigneeProgressDTO(ap *form.AssigneeProgress) AssigneeProgressDTO {
	return AssigneeProgressDTO{
		Assignee:          ToAssigneeDTO(ap.Assignee),
		Progress:          ToProgressDTO(ap.Progress),
		LatestSubmittedAt: ap.LatestSubmittedAt,
	}
}

type PhotoRefDTO struct {
	MediaID   uuid.UUID `json:"media_id"`
	SortOrder int       `json:"sort_order"`
	Width     int       `json:"width"`
	Height    int       `json:"height"`
	ThumbURL  string    `json:"thumb_url"`
	FullURL   string    `json:"full_url"`
}

func ToPhotoRefDTOs(refs []form.PhotoRef, urlPrefix string) []PhotoRefDTO {
	out := make([]PhotoRefDTO, 0, len(refs))
	for _, ref := range refs {
		out = append(out, PhotoRefDTO{
			MediaID:   ref.MediaID,
			SortOrder: ref.SortOrder,
			Width:     ref.Width,
			Height:    ref.Height,
			ThumbURL:  fmt.Sprintf("%s/%s?variant=thumb", urlPrefix, ref.MediaID.String()),
			FullURL:   fmt.Sprintf("%s/%s?variant=full", urlPrefix, ref.MediaID.String()),
		})
	}
	return out
}

type RectificationDTO struct {
	Note           string        `json:"note"`
	RejectedReason string        `json:"rejected_reason"`
	RejectedAt     *time.Time    `json:"rejected_at"`
	SubmittedAt    *time.Time    `json:"submitted_at"`
	UpdatedAt      time.Time     `json:"updated_at"`
	Photos         []PhotoRefDTO `json:"photos"`
}

type IssueDTO struct {
	ID             uuid.UUID         `json:"id"`
	FormID         uuid.UUID         `json:"form_id"`
	AssigneeID     uuid.UUID         `json:"assignee_id"`
	AssigneeName   string            `json:"assignee_name"`
	AssigneeLabel  string            `json:"assignee_label"`
	Description    string            `json:"description"`
	Status         string            `json:"status"`
	SortOrder      int               `json:"sort_order"`
	OriginalPhotos []PhotoRefDTO     `json:"original_photos"`
	Rectification  *RectificationDTO `json:"rectification"`
	CreatedAt      time.Time         `json:"created_at"`
	UpdatedAt      time.Time         `json:"updated_at"`
}

func ToIssueDTO(iss *form.Issue, mediaURLPrefix string) IssueDTO {
	var recDTO *RectificationDTO
	if iss.Rectification != nil {
		recDTO = &RectificationDTO{
			Note:           iss.Rectification.Note,
			RejectedReason: iss.Rectification.RejectedReason,
			RejectedAt:     iss.Rectification.RejectedAt,
			SubmittedAt:    iss.Rectification.SubmittedAt,
			UpdatedAt:      iss.Rectification.UpdatedAt,
			Photos:         ToPhotoRefDTOs(iss.Rectification.Photos, mediaURLPrefix),
		}
	}
	return IssueDTO{
		ID:             iss.ID,
		FormID:         iss.FormID,
		AssigneeID:     iss.AssigneeID,
		AssigneeName:   iss.AssigneeName,
		AssigneeLabel:  iss.AssigneeLabel,
		Description:    iss.Description,
		Status:         string(iss.Status),
		SortOrder:      iss.SortOrder,
		OriginalPhotos: ToPhotoRefDTOs(iss.OriginalPhotos, mediaURLPrefix),
		Rectification:  recDTO,
		CreatedAt:      iss.CreatedAt,
		UpdatedAt:      iss.UpdatedAt,
	}
}

type MediaDTO struct {
	ID        uuid.UUID `json:"id"`
	FormID    uuid.UUID `json:"form_id"`
	MimeType  string    `json:"mime_type"`
	SizeBytes int64     `json:"size_bytes"`
	Width     int       `json:"width"`
	Height    int       `json:"height"`
	ThumbURL  string    `json:"thumb_url"`
	FullURL   string    `json:"full_url"`
	CreatedAt time.Time `json:"created_at"`
}

func ToMediaDTO(m *media.MediaFile, mediaURLPrefix string) MediaDTO {
	return MediaDTO{
		ID:        m.ID,
		FormID:    m.FormID,
		MimeType:  m.MimeType,
		SizeBytes: m.SizeBytes,
		Width:     m.Width,
		Height:    m.Height,
		ThumbURL:  fmt.Sprintf("%s/%s?variant=thumb", mediaURLPrefix, m.ID.String()),
		FullURL:   fmt.Sprintf("%s/%s?variant=full", mediaURLPrefix, m.ID.String()),
		CreatedAt: m.CreatedAt,
	}
}

type ExportJobDTO struct {
	ID               uuid.UUID        `json:"id"`
	FormID           uuid.UUID        `json:"form_id"`
	RequestedBy      uuid.UUID        `json:"requested_by"`
	Filter           exportjob.Filter `json:"filter"`
	Status           string           `json:"status"`
	TotalItems       int              `json:"total_items"`
	ProcessedItems   int              `json:"processed_items"`
	ArchiveSizeBytes int64            `json:"archive_size_bytes"`
	Downloadable     bool             `json:"downloadable"`
	DownloadURL      string           `json:"download_url,omitempty"`
	ErrorMessage     string           `json:"error_message,omitempty"`
	ExpiresAt        *time.Time       `json:"expires_at"`
	CreatedAt        time.Time        `json:"created_at"`
	CompletedAt      *time.Time       `json:"completed_at"`
}

func ToExportJobDTO(job *exportjob.ExportJob) ExportJobDTO {
	downloadable := job.Status == exportjob.StatusCompleted &&
		job.ArchiveKey != "" &&
		(job.ExpiresAt == nil || job.ExpiresAt.After(time.Now().UTC()))
	downloadURL := ""
	if downloadable {
		downloadURL = fmt.Sprintf("/api/v1/admin/forms/%s/exports/%s/download", job.FormID.String(), job.ID.String())
	}
	return ExportJobDTO{
		ID:               job.ID,
		FormID:           job.FormID,
		RequestedBy:      job.RequestedBy,
		Filter:           job.Filter,
		Status:           string(job.Status),
		TotalItems:       job.TotalItems,
		ProcessedItems:   job.ProcessedItems,
		ArchiveSizeBytes: job.ArchiveSizeBytes,
		Downloadable:     downloadable,
		DownloadURL:      downloadURL,
		ErrorMessage:     job.ErrorMessage,
		ExpiresAt:        job.ExpiresAt,
		CreatedAt:        job.CreatedAt,
		CompletedAt:      job.CompletedAt,
	}
}

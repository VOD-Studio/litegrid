/** 表单生命周期状态 */
export type FormStatus = "draft" | "open" | "closed";

/** 问题项整改状态 */
export type IssueStatus = "pending" | "rectified" | "rejected";

/** 派生整改进度状态 */
export type ProgressState = "not_started" | "in_progress" | "completed";

/** 整改进度统计 */
export interface ProgressDTO {
	total: number;
	rectified: number;
	pending: number;
	rejected: number;
	completion_rate: number;
	state: ProgressState;
}

/** 表单实体 */
export interface FormDTO {
	id: string;
	kind: "rectification";
	title: string;
	description: string;
	status: FormStatus;
	require_rectification_note: boolean;
	share_token: string;
	has_passcode: boolean;
	created_by: string;
	created_at: string;
	updated_at: string;
}

/** 后台表单列表项（含进度与人数汇总） */
export interface FormSummaryDTO extends FormDTO {
	assignee_count: number;
	progress: ProgressDTO;
	latest_submitted_at: string | null;
}

/** 责任人实体 */
export interface AssigneeDTO {
	id: string;
	form_id: string;
	name: string;
	label: string;
	display_name: string;
	sort_order: number;
	created_at: string;
}

/** 责任人整改进度项 */
export interface AssigneeProgressDTO {
	assignee: AssigneeDTO;
	progress: ProgressDTO;
	latest_submitted_at: string | null;
}

/** 挂接在 Issue 或 Rectification 下的图片引用 */
export interface PhotoRefDTO {
	media_id: string;
	sort_order: number;
	width: number;
	height: number;
	thumb_url: string;
	full_url: string;
}

/** 整改反馈 */
export interface RectificationDTO {
	note: string;
	rejected_reason: string;
	rejected_at: string | null;
	submitted_at: string | null;
	updated_at: string;
	photos: PhotoRefDTO[];
}

/** 问题项 */
export interface IssueDTO {
	id: string;
	form_id: string;
	assignee_id: string;
	assignee_name: string;
	assignee_label: string;
	description: string;
	status: IssueStatus;
	sort_order: number;
	original_photos: PhotoRefDTO[];
	rectification: RectificationDTO | null;
	created_at: string;
	updated_at: string;
}

/** 图片上传响应 */
export interface MediaDTO {
	id: string;
	form_id: string;
	mime_type: string;
	size_bytes: number;
	width: number;
	height: number;
	thumb_url: string;
	full_url: string;
	created_at: string;
}

/** 异步导出任务 */
export interface ExportJobDTO {
	id: string;
	form_id: string;
	requested_by: string;
	filter: {
		assignee_ids?: string[];
		statuses?: IssueStatus[];
	};
	status: "queued" | "running" | "completed" | "failed";
	total_items: number;
	processed_items: number;
	archive_size_bytes: number;
	downloadable: boolean;
	download_url?: string;
	error_message?: string;
	expires_at: string | null;
	created_at: string;
	completed_at: string | null;
}

/** 公开分享链接表单元信息 */
export interface PublicFormMetaDTO {
	id: string;
	title: string;
	description: string;
	status: FormStatus;
	require_rectification_note: boolean;
	requires_passcode: boolean;
	unlocked: boolean;
}

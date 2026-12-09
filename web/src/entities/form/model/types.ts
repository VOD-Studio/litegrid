/** 表单生命周期状态 */
export type FormStatus = "draft" | "open" | "closed";

/** 表单收集模式：self_report（所有人填同一份表单）或 assigned（先指派问题） */
export type CollectionMode = "self_report" | "assigned";

/** 问题项整改状态：pending（待整改）/ partial（部分整改）/ rectified（完全整改）/ rejected（已驳回） */
export type IssueStatus = "pending" | "partial" | "rectified" | "rejected";

/** 派生整改进度状态 */
export type ProgressState = "not_started" | "in_progress" | "completed";

/** 整改进度统计；completion_rate 分子仅计完全整改（rectified），partial 单独计数 */
export interface ProgressDTO {
	total: number;
	rectified: number;
	partial: number;
	pending: number;
	rejected: number;
	completion_rate: number;
	state: ProgressState;
}

/** 表单实体 */
export interface FormDTO {
	id: string;
	kind: "rectification";
	collection_mode: CollectionMode;
	title: string;
	description: string;
	status: FormStatus;
	require_rectification_note: boolean;
	max_items_per_assignee: number;
	max_photos_per_field: number;
	share_token: string;
	has_passcode: boolean;
	created_by: string;
	created_at: string;
	updated_at: string;
}

/** 后台表单列表项（含进度、未指派数与人数汇总） */
export interface FormSummaryDTO extends FormDTO {
	assignee_count: number;
	submitted_assignee_count: number;
	unassigned_count: number;
	progress: ProgressDTO;
	latest_submitted_at: string | null;
}

/** 表单最近动态条目 */
export interface ActivityEventDTO {
	kind: "submitted" | "partial" | "rejected" | "created" | "claimed";
	issue_id: string;
	assignee_id: string | null;
	assignee_name: string;
	assignee_label: string;
	title: string;
	description: string;
	reason?: string;
	occurred_at: string;
}

/** 后台表单概览进度响应 */
export interface FormProgressOverviewDTO {
	overall: ProgressDTO;
	assignees: AssigneeProgressDTO[];
	unassigned_count: number;
	submitted_assignee_count: number;
	today_submitted_count: number;
	recent_activity: ActivityEventDTO[];
}

/** 单日整体工作进度行 */
export interface DailyProgressRowDTO {
	date: string;
	created_count: number;
	partial_count: number;
	rectified_count: number;
	net_rectified_count: number;
	rejected_count: number;
	cumulative_total: number;
	cumulative_rectified: number;
	remaining_count: number;
	completion_rate: number;
	completion_rate_pct: number;
}

/** 区间内跨天去重汇总指标 */
export interface DailyPeriodSummaryDTO {
	created_count: number;
	partial_count: number;
	rectified_count: number;
	net_rectified_count: number;
	rejected_count: number;
	active_days: number;
	active_assignee_count: number;
}

/** 单日 × 表单工作进度明细行 */
export interface DailyFormProgressRowDTO {
	date: string;
	form_id: string;
	form_title: string;
	created_count: number;
	partial_count: number;
	rectified_count: number;
	rejected_count: number;
}

/** 单日 × 责任人工作进度明细行 */
export interface DailyAssigneeProgressRowDTO {
	date: string;
	form_id: string;
	form_title: string;
	assignee_id: string | null;
	assignee_name: string;
	assignee_label: string;
	partial_count: number;
	rectified_count: number;
	rejected_count: number;
}

/** 责任人实时进度及占总体进度比例汇总 */
export interface AssigneeReportRowDTO {
	form_id: string;
	form_title: string;
	assignee_id: string | null;
	assignee_name: string;
	assignee_label: string;
	progress: ProgressDTO;
	/** 个人完成率（个人完全整改 ÷ 个人总题数，保留 1 位小数） */
	completion_rate_pct: number;
	/** 任务量占比（个人总题数 ÷ 全部总题数，保留 1 位小数） */
	task_share_pct: number;
	/** 占总进度贡献（个人完全整改 ÷ 全部总题数，全员之和等于总完成率） */
	overall_contribution_pct: number;
	/** 占已完成占比（个人完全整改 ÷ 全部完全整改数，全员之和为 100%） */
	completed_share_pct: number;
	period_rectified: number;
	period_partial: number;
	period_rejected: number;
	first_assigned_at: string | null;
	first_submitted_at: string | null;
	latest_submitted_at: string | null;
}

/** 每日完成进度聚合报表 */
export interface DailyProgressReportDTO {
	from: string;
	to: string;
	earliest_issue_date: string;
	overall: ProgressDTO;
	unassigned_count: number;
	period_summary: DailyPeriodSummaryDTO;
	days: DailyProgressRowDTO[];
	by_form: DailyFormProgressRowDTO[];
	by_assignee: DailyAssigneeProgressRowDTO[];
	assignee_summaries: AssigneeReportRowDTO[];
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

/** 问题项；assignee_id 为 null 表示暂未指派（待认领） */
export interface IssueDTO {
	id: string;
	form_id: string;
	form_title?: string;
	assignee_id: string | null;
	assignee_name: string;
	assignee_label: string;
	title: string;
	description: string;
	status: IssueStatus;
	sort_order: number;
	original_photos: PhotoRefDTO[];
	rectification: RectificationDTO | null;
	created_at: string;
	updated_at: string;
}

/** 格式化问题展示标题（优先取 title，其次取 description） */
export function getIssueDisplayTitle(issue: Pick<IssueDTO, "title" | "description">): string {
	const t = issue.title?.trim();
	if (t) return t;
	const d = issue.description?.trim();
	if (d) return d;
	return "（仅上传了现场照片）";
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

/** 异步导出任务（支持单表单与跨表单全局导出） */
export interface ExportJobDTO {
	id: string;
	scope?: "form" | "global";
	form_id: string | null;
	requested_by: string;
	filter: {
		form_ids?: string[];
		assignee_ids?: string[];
		include_unassigned?: boolean;
		unassigned_only?: boolean;
		statuses?: IssueStatus[];
		from?: string;
		to?: string;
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
	collection_mode: CollectionMode;
	title: string;
	description: string;
	status: FormStatus;
	require_rectification_note: boolean;
	max_items_per_assignee: number;
	max_photos_per_field: number;
	requires_passcode: boolean;
	unlocked: boolean;
	overall?: ProgressDTO;
	unassigned_count?: number;
}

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

/** 表单/工作类型 */
export type FormKind = "rectification" | "project";

/** 表单/工作实体 */
export interface FormDTO {
	id: string;
	kind: FormKind;
	collection_mode: CollectionMode;
	title: string;
	description: string;
	status: FormStatus;
	require_rectification_note: boolean;
	max_items_per_assignee: number;
	max_photos_per_field: number;
	/** 整改期限：问题下发后多少天内完成，0 表示不设期限 */
	due_days: number;
	/** 工作计划开始日期（kind=project） */
	start_date?: string | null;
	/** 工作计划结束日期（kind=project） */
	end_date?: string | null;
	/** 工作默认黄色预警天数 */
	warn_days_before?: number;
	/** 工作默认红色预警天数 */
	urgent_days_before?: number;
	/** 是否允许普通用户扫码自助加入任务组 */
	allow_self_join?: boolean;
	/** 是否开启成员轻校验 PIN */
	require_member_pin?: boolean;
	share_token: string;
	has_passcode: boolean;
	/** 所属工作 ID（仅整改表单可关联到具体工作） */
	parent_project_id?: string | null;
	/** 所属工作标题（面包屑展示） */
	parent_project_title?: string;
	created_by: string;
	created_at: string;
	updated_at: string;
}

/** 后台表单/工作列表项（含进度、未指派数与预警汇总） */
export interface FormSummaryDTO extends FormDTO {
	assignee_count: number;
	submitted_assignee_count: number;
	unassigned_count: number;
	progress: ProgressDTO;
	latest_submitted_at: string | null;
	/** 已提交整改、管理员尚未确认的问题数（待复核） */
	review_count: number;
	/** 工作所有子任务进度百分比算术平均（0-100） */
	average_progress?: number;
	overdue_count?: number;
	red_alert_count?: number;
	yellow_alert_count?: number;
	/** 工作下发布的验收整改表单数 */
	rectification_form_count?: number;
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

/** 期限与时效：按实时状态统计，不受报表日期区间影响 */
export interface DueStatsDTO {
	overdue_count: number;
	/** 期限在 3 天内、仍未完全整改的问题数 */
	due_soon_count: number;
	/** 已完全整改问题从下发到提交的平均天数；没有已整改问题时为 null */
	avg_rectify_days: number | null;
	/** 仍未完全整改的问题里最早的下发时间；全部完成时为 null */
	oldest_open_at: string | null;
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
	due_stats: DueStatsDTO;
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
	due_stats: DueStatsDTO;
}

/** 责任人/工作成员实体 */
export interface AssigneeDTO {
	id: string;
	form_id: string;
	user_id?: string | null;
	name: string;
	label: string;
	phone?: string;
	has_pin?: boolean;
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
	/** 管理员确认当前这次提交的时间；为 null 且已提交即待复核 */
	reviewed_at: string | null;
	updated_at: string;
	photos: PhotoRefDTO[];
}

/** 问题项；assignee_id 为 null 表示暂未指派（待认领） */
export interface IssueDTO {
	id: string;
	form_id: string;
	form_title?: string;
	assignee_id: string | null;
	assignee_user_id?: string | null;
	assignee_name: string;
	assignee_label: string;
	title: string;
	description: string;
	status: IssueStatus;
	sort_order: number;
	original_photos: PhotoRefDTO[];
	rectification: RectificationDTO | null;
	/** 生效的整改/任务截止期限；null 表示不设期限 */
	due_at: string | null;
	/** 期限是否单独设置过（延期） */
	due_overridden: boolean;
	/** 任务计划开始时间 */
	start_at?: string | null;
	/** 创建来源角色：admin（管理员指派）或 member（成员自建） */
	created_by_role?: "admin" | "member";
	/** 单任务独立黄色预警天数；null 表示继承工作默认 */
	warn_days_before?: number | null;
	/** 单任务独立红色预警天数；null 表示继承工作默认 */
	urgent_days_before?: number | null;
	/** 生效的黄色预警天数 */
	effective_warn_days?: number;
	/** 生效的红色预警天数 */
	effective_urgent_days?: number;
	/** 任务完成进度百分比（0-100） */
	progress_pct?: number;
	created_at: string;
	updated_at: string;
}

/** 任务历史进度填报时间线条目 */
export interface TaskProgressLogDTO {
	id: string;
	form_id: string;
	issue_id: string;
	assignee_id: string | null;
	actor_name: string;
	prev_progress_pct: number;
	progress_pct: number;
	note: string;
	photos: PhotoRefDTO[];
	created_at: string;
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

/** 公开分享链接表单/工作元信息 */
export interface PublicFormMetaDTO {
	id: string;
	kind?: FormKind;
	collection_mode: CollectionMode;
	title: string;
	description: string;
	status: FormStatus;
	require_rectification_note: boolean;
	max_items_per_assignee: number;
	max_photos_per_field: number;
	start_date?: string | null;
	end_date?: string | null;
	warn_days_before?: number;
	urgent_days_before?: number;
	allow_self_join?: boolean;
	require_member_pin?: boolean;
	requires_passcode: boolean;
	unlocked: boolean;
	overall?: ProgressDTO;
	unassigned_count?: number;
}

import type {
	AssigneeDTO,
	CollectionMode,
	DailyProgressReportDTO,
	ExportJobDTO,
	FormDTO,
	FormProgressOverviewDTO,
	FormStatus,
	FormSummaryDTO,
	IssueDTO,
	IssueStatus,
	ProgressDTO,
} from "@entities/form/model/types";
import { apiRequest } from "@shared/api/client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

/** 后台表单、报表与导出 TanStack Query 键集合。 */
export const formKeys = {
	all: ["admin", "forms"] as const,
	list: (q: string, status: string) => ["admin", "forms", "list", q, status] as const,
	detail: (formId: string) => ["admin", "forms", formId] as const,
	assignees: (formId: string) => ["admin", "forms", formId, "assignees"] as const,
	progress: (formId: string) => ["admin", "forms", formId, "progress"] as const,
	daily: (formId: string, from: string, to: string) =>
		["admin", "forms", formId, "daily", from, to] as const,
	globalDaily: (formIds: string[], from: string, to: string) =>
		["admin", "reports", "daily", [...formIds].sort().join(","), from, to] as const,
	issues: (formId: string, filters: { assigneeId?: string; status?: string; q?: string }) =>
		["admin", "forms", formId, "issues", filters] as const,
	exports: (formId: string) => ["admin", "forms", formId, "exports"] as const,
	globalExports: ["admin", "exports", "global"] as const,
};

function buildDailyQueryString(params: { formIds?: string[]; from?: string; to?: string }): string {
	const sp = new URLSearchParams();
	if (params.from) sp.set("from", params.from);
	if (params.to) sp.set("to", params.to);
	if (params.formIds && params.formIds.length > 0) {
		sp.set("form_ids", params.formIds.join(","));
	}
	const qs = sp.toString();
	return qs ? `?${qs}` : "";
}

/** 构造单表单每日工作进度表 Excel 下载链接。 */
export function getFormDailyExportUrl(formId: string, from?: string, to?: string): string {
	return `/api/v1/admin/forms/${formId}/progress/daily/export${buildDailyQueryString({ from, to })}`;
}

/** 构造跨表单全局每日工作进度表 Excel 下载链接。 */
export function getGlobalDailyExportUrl(formIds?: string[], from?: string, to?: string): string {
	return `/api/v1/admin/reports/daily/export${buildDailyQueryString({ formIds, from, to })}`;
}

/** 更新表单配置请求体。 */
export interface UpdateFormPayload {
	collection_mode?: CollectionMode;
	title?: string;
	description?: string;
	status?: FormStatus;
	require_rectification_note?: boolean;
	max_items_per_assignee?: number;
	max_photos_per_field?: number;
	/** 整改期限天数，0 表示不设期限 */
	due_days?: number;
	passcode?: string;
	parent_project_id?: string | null;
	clear_parent_project?: boolean;
}

/** 批量下发问题中的单条草稿项。 */
export interface BatchIssueDraftPayload {
	title?: string;
	description: string;
	photo_ids: string[];
	target_scope?: "all" | "selected" | "unassigned";
	assignee_ids?: string[];
}

export function useAdminForms(q = "", status = "") {
	return useQuery({
		queryKey: formKeys.list(q, status),
		queryFn: async () => {
			const params = new URLSearchParams();
			if (q.trim()) params.set("q", q.trim());
			if (status) params.set("status", status);
			const qs = params.toString();
			const res = await apiRequest<{ items: FormSummaryDTO[] }>(
				`/api/v1/admin/forms${qs ? `?${qs}` : ""}`,
			);
			return res.items;
		},
	});
}

/** 查询指定工作下的所有验收整改表单。 */
export function useProjectRectificationForms(projectId: string) {
	return useQuery({
		queryKey: ["admin", "forms", "by-project", projectId] as const,
		queryFn: async () => {
			const params = new URLSearchParams({
				kind: "rectification",
				parent_project_id: projectId,
			});
			const res = await apiRequest<{ items: FormSummaryDTO[] }>(
				`/api/v1/admin/forms?${params.toString()}`,
			);
			return res.items;
		},
		enabled: Boolean(projectId),
	});
}

/** 从整改表单所属工作同步最新成员到该整改表单。 */
export function useSyncProjectMembers(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () =>
			apiRequest<{ created: AssigneeDTO[]; skipped: number }>(
				`/api/v1/admin/forms/${formId}/sync-project-members`,
				{ method: "POST" },
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.assignees(formId) });
			void qc.invalidateQueries({ queryKey: formKeys.progress(formId) });
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export function useAdminFormDetail(formId: string) {
	return useQuery({
		queryKey: formKeys.detail(formId),
		queryFn: () =>
			apiRequest<{ form: FormDTO; progress: ProgressDTO }>(`/api/v1/admin/forms/${formId}`),
		enabled: Boolean(formId),
	});
}

export function useCreateForm() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			collection_mode?: CollectionMode;
			title: string;
			description: string;
			status: FormStatus;
			require_rectification_note: boolean;
			max_items_per_assignee?: number;
			max_photos_per_field?: number;
			due_days?: number;
			passcode: string;
			parent_project_id?: string | null;
			sync_project_members?: boolean;
		}) =>
			apiRequest<FormDTO>("/api/v1/admin/forms", {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "projects"] });
		},
	});
}

export function useUpdateForm(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: UpdateFormPayload) =>
			apiRequest<FormDTO>(`/api/v1/admin/forms/${formId}`, {
				method: "PATCH",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.detail(formId) });
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "projects"] });
		},
	});
}

/** 按动态 formId 更新表单配置（用于表单列表行内快捷切换状态/编辑/归属工作）。 */
export function useUpdateFormById() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ formId, ...body }: UpdateFormPayload & { formId: string }) =>
			apiRequest<FormDTO>(`/api/v1/admin/forms/${formId}`, {
				method: "PATCH",
				body: JSON.stringify(body),
			}),
		onSuccess: (_data, variables) => {
			void qc.invalidateQueries({ queryKey: formKeys.detail(variables.formId) });
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "projects"] });
		},
	});
}

/** 复制已有表单为新草稿（可选择复制责任人名单与问题文案）。 */
export function useDuplicateForm() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: {
			formId: string;
			title?: string;
			copy_assignees?: boolean;
			copy_issues?: boolean;
		}) =>
			apiRequest<FormDTO>(`/api/v1/admin/forms/${input.formId}/duplicate`, {
				method: "POST",
				body: JSON.stringify({
					title: input.title,
					copy_assignees: input.copy_assignees,
					copy_issues: input.copy_issues,
				}),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export function useRotateShareLink(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () =>
			apiRequest<FormDTO>(`/api/v1/admin/forms/${formId}/rotate-link`, { method: "POST" }),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.detail(formId) });
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export function useDeleteForm() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (formId: string) =>
			apiRequest<void>(`/api/v1/admin/forms/${formId}`, { method: "DELETE" }),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "reports"] });
			void qc.invalidateQueries({ queryKey: ["admin", "projects"] });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
			void qc.invalidateQueries({ queryKey: ["admin", "review"] });
		},
	});
}

export function useAdminProgress(formId: string) {
	return useQuery({
		queryKey: formKeys.progress(formId),
		queryFn: () =>
			apiRequest<FormProgressOverviewDTO>(`/api/v1/admin/forms/${formId}/progress`),
		enabled: Boolean(formId),
		refetchOnWindowFocus: true,
		refetchInterval: 30_000,
	});
}

/** 查询单个表单的每日完成进度聚合报表（切换日期保留上一次数据避免页面闪烁）。 */
export function useFormDailyProgress(formId: string, from = "", to = "") {
	return useQuery({
		queryKey: formKeys.daily(formId, from, to),
		queryFn: () =>
			apiRequest<DailyProgressReportDTO>(
				`/api/v1/admin/forms/${formId}/progress/daily${buildDailyQueryString({ from, to })}`,
			),
		enabled: Boolean(formId),
		placeholderData: keepPreviousData,
	});
}

/** 查询全部或指定多个表单的每日完成进度聚合报表（切换筛选保留上一次数据避免页面闪烁）。 */
export function useGlobalDailyProgress(formIds: string[] = [], from = "", to = "") {
	return useQuery({
		queryKey: formKeys.globalDaily(formIds, from, to),
		queryFn: () =>
			apiRequest<DailyProgressReportDTO>(
				`/api/v1/admin/reports/daily${buildDailyQueryString({ formIds, from, to })}`,
			),
		placeholderData: keepPreviousData,
	});
}

export function useAdminAssignees(formId: string) {
	return useQuery({
		queryKey: formKeys.assignees(formId),
		queryFn: async () => {
			const res = await apiRequest<{ items: AssigneeDTO[] }>(
				`/api/v1/admin/forms/${formId}/assignees`,
			);
			return res.items;
		},
		enabled: Boolean(formId),
	});
}

export function useBatchPasteAssignees(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (raw_text: string) =>
			apiRequest<{ created: AssigneeDTO[]; skipped: number }>(
				`/api/v1/admin/forms/${formId}/assignees/batch`,
				{ method: "POST", body: JSON.stringify({ raw_text }) },
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.assignees(formId) });
			void qc.invalidateQueries({ queryKey: formKeys.progress(formId) });
		},
	});
}

export function useCopyAssignees(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (source_form_id: string) =>
			apiRequest<{ created: AssigneeDTO[]; skipped: number }>(
				`/api/v1/admin/forms/${formId}/assignees/copy-from`,
				{ method: "POST", body: JSON.stringify({ source_form_id }) },
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.assignees(formId) });
			void qc.invalidateQueries({ queryKey: formKeys.progress(formId) });
		},
	});
}

export function useUpdateAssignee(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: { id: string; name: string; label: string }) =>
			apiRequest<AssigneeDTO>(`/api/v1/admin/forms/${formId}/assignees/${input.id}`, {
				method: "PATCH",
				body: JSON.stringify({ name: input.name, label: input.label }),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.assignees(formId) });
			void qc.invalidateQueries({ queryKey: formKeys.progress(formId) });
		},
	});
}

export function useDeleteAssignee(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: { id: string; force?: boolean }) =>
			apiRequest<void>(
				`/api/v1/admin/forms/${formId}/assignees/${input.id}${input.force ? "?force=true" : ""}`,
				{ method: "DELETE" },
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.assignees(formId) });
			void qc.invalidateQueries({ queryKey: formKeys.progress(formId) });
			void qc.invalidateQueries({ queryKey: ["admin", "forms", formId, "issues"] });
			void qc.invalidateQueries({ queryKey: ["admin", "projects"] });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
			void qc.invalidateQueries({ queryKey: ["admin", "review"] });
		},
	});
}

export function useAdminIssues(
	formId: string,
	filters: { assigneeId?: string; status?: string; q?: string } = {},
) {
	return useQuery({
		queryKey: formKeys.issues(formId, filters),
		queryFn: async () => {
			const params = new URLSearchParams();
			if (filters.assigneeId) params.set("assignee_id", filters.assigneeId);
			if (filters.status) params.set("status", filters.status);
			if (filters.q?.trim()) params.set("q", filters.q.trim());
			const qs = params.toString();
			const res = await apiRequest<{ items: IssueDTO[] }>(
				`/api/v1/admin/forms/${formId}/issues${qs ? `?${qs}` : ""}`,
			);
			return res.items;
		},
		enabled: Boolean(formId),
	});
}

export function useCreateIssue(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			assignee_id?: string | null;
			new_assignee_name?: string;
			new_assignee_label?: string;
			title?: string;
			description: string;
			photo_ids: string[];
		}) =>
			apiRequest<IssueDTO>(`/api/v1/admin/forms/${formId}/issues`, {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", formId] });
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "reports"] });
			void qc.invalidateQueries({ queryKey: ["admin", "projects"] });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
		},
	});
}

/** 批量创建/下发问题（支持统一全员、指定多人、暂不指派及逐条独立指派 per_item）。 */
export function useCreateIssuesBatch(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			target_scope: "all" | "selected" | "unassigned" | "per_item";
			assignee_ids?: string[];
			new_assignee_name?: string;
			new_assignee_label?: string;
			issues: BatchIssueDraftPayload[];
		}) =>
			apiRequest<{
				created_count: number;
				assignee_count: number;
				unassigned_count?: number;
				issue_count: number;
			}>(`/api/v1/admin/forms/${formId}/issues/batch`, {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", formId] });
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "reports"] });
			void qc.invalidateQueries({ queryKey: ["admin", "projects"] });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
		},
	});
}

/** 更新单条问题（支持修改标题、内容、原图、责任人或清空指派）。 */
export function useUpdateIssue(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: {
			issueId: string;
			assignee_id?: string | null;
			clear_assignee?: boolean;
			title?: string;
			description: string;
			photo_ids: string[];
		}) =>
			apiRequest<IssueDTO>(`/api/v1/admin/forms/${formId}/issues/${input.issueId}`, {
				method: "PATCH",
				body: JSON.stringify({
					assignee_id: input.clear_assignee ? null : input.assignee_id,
					clear_assignee: input.clear_assignee ?? false,
					title: input.title,
					description: input.description,
					photo_ids: input.photo_ids,
				}),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", formId] });
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "projects"] });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
		},
	});
}

export function useDeleteIssue(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (issueId: string) =>
			apiRequest<void>(`/api/v1/admin/forms/${formId}/issues/${issueId}`, {
				method: "DELETE",
			}),
		onSuccess: (_data, issueId) => {
			qc.setQueryData<IssueDTO[]>(["admin", "projects", "risk-overview"], (prev) =>
				prev ? prev.filter((item) => item.id !== issueId) : prev,
			);
			void qc.invalidateQueries({ queryKey: ["admin", "forms", formId] });
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "reports"] });
			void qc.invalidateQueries({ queryKey: ["admin", "projects"] });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
			void qc.invalidateQueries({ queryKey: ["admin", "review"] });
		},
	});
}

export function useRejectIssue(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: { issueId: string; reason: string }) =>
			apiRequest<IssueDTO>(`/api/v1/admin/forms/${formId}/issues/${input.issueId}/reject`, {
				method: "POST",
				body: JSON.stringify({ reason: input.reason }),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", formId] });
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "reports"] });
		},
	});
}

export function useAdminExports(formId: string) {
	return useQuery({
		queryKey: formKeys.exports(formId),
		queryFn: async () => {
			const res = await apiRequest<{ items: ExportJobDTO[] }>(
				`/api/v1/admin/forms/${formId}/exports`,
			);
			return res.items;
		},
		enabled: Boolean(formId),
		refetchInterval: (query) => {
			const data = query.state.data;
			const hasActive = data?.some((j) => j.status === "queued" || j.status === "running");
			return hasActive ? 1500 : false;
		},
	});
}

export function useCreateExport(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			assignee_ids?: string[];
			include_unassigned?: boolean;
			unassigned_only?: boolean;
			statuses?: IssueStatus[];
			from?: string;
			to?: string;
		}) =>
			apiRequest<ExportJobDTO>(`/api/v1/admin/forms/${formId}/exports`, {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.exports(formId) });
		},
	});
}

/** 查询跨表单全局异步导出任务列表（有进行中任务时自动 1.5s 轮询）。 */
export function useGlobalExports() {
	return useQuery({
		queryKey: formKeys.globalExports,
		queryFn: async () => {
			const res = await apiRequest<{ items: ExportJobDTO[] }>("/api/v1/admin/exports");
			return res.items;
		},
		refetchInterval: (query) => {
			const data = query.state.data;
			const hasActive = data?.some((j) => j.status === "queued" || j.status === "running");
			return hasActive ? 1500 : false;
		},
	});
}

/** 触发跨表单全部数据 ZIP 异步导出任务。 */
export function useCreateGlobalExport() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			form_ids?: string[];
			assignee_ids?: string[];
			include_unassigned?: boolean;
			unassigned_only?: boolean;
			statuses?: IssueStatus[];
			from?: string;
			to?: string;
		}) =>
			apiRequest<ExportJobDTO>("/api/v1/admin/exports", {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.globalExports });
		},
	});
}

import type { AdminDTO } from "@entities/admin/model/types";
import type {
	AssigneeDTO,
	FormDTO,
	FormStatus,
	FormSummaryDTO,
	IssueDTO,
	TaskProgressLogDTO,
} from "@entities/form/model/types";
import { formKeys } from "@features/admin-forms/api/forms-api";
import { publicKeys } from "@features/public-rectify/api/public-api";
import { apiRequest } from "@shared/api/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export const projectKeys = {
	all: ["admin", "projects"] as const,
	list: (q = "") => ["admin", "projects", "list", q] as const,
	riskOverview: () => ["admin", "projects", "risk-overview"] as const,
	taskLogs: (formId: string, issueId: string) =>
		["admin", "projects", formId, "issues", issueId, "logs"] as const,
	users: () => ["admin", "users"] as const,
	meProjects: () => ["me", "projects"] as const,
	meTasks: (formId?: string) => ["me", "tasks", formId ?? "all"] as const,
	meTaskLogs: (formId: string, issueId: string) =>
		["me", "projects", formId, "tasks", issueId, "logs"] as const,
	publicTaskLogs: (token: string, issueId: string) =>
		["public", token, "issues", issueId, "logs"] as const,
};

// ============================================================
// 管理员：工作管理 CRUD、批量排期、批量导入、风险总览
// ============================================================

export function useAdminProjects(q = "") {
	return useQuery({
		queryKey: projectKeys.list(q),
		queryFn: async () => {
			const params = new URLSearchParams({ kind: "project" });
			if (q.trim()) params.set("q", q.trim());
			const res = await apiRequest<{ items: FormSummaryDTO[] }>(
				`/api/v1/admin/forms?${params.toString()}`,
			);
			return res.items;
		},
	});
}

export interface ProjectCreatePayload {
	title: string;
	description?: string;
	status?: FormStatus;
	start_date?: string | null;
	end_date?: string | null;
	warn_days_before?: number;
	urgent_days_before?: number;
	allow_self_join?: boolean;
	require_member_pin?: boolean;
	passcode?: string;
}

export function useCreateProject() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: ProjectCreatePayload) =>
			apiRequest<FormDTO>("/api/v1/admin/forms", {
				method: "POST",
				body: JSON.stringify({
					kind: "project",
					collection_mode: "assigned",
					status: "open",
					...body,
				}),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export interface ProjectUpdatePayload {
	title?: string;
	description?: string;
	status?: FormStatus;
	start_date?: string | null;
	end_date?: string | null;
	clear_dates?: boolean;
	warn_days_before?: number;
	urgent_days_before?: number;
	allow_self_join?: boolean;
	require_member_pin?: boolean;
	passcode?: string;
}

export function useUpdateProject(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: ProjectUpdatePayload) =>
			apiRequest<FormDTO>(`/api/v1/admin/forms/${projectId}`, {
				method: "PATCH",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.detail(projectId) });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export function useUpdateProjectById() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ projectId, ...body }: { projectId: string } & ProjectUpdatePayload) =>
			apiRequest<FormDTO>(`/api/v1/admin/forms/${projectId}`, {
				method: "PATCH",
				body: JSON.stringify(body),
			}),
		onSuccess: (_data, vars) => {
			void qc.invalidateQueries({ queryKey: formKeys.detail(vars.projectId) });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export function useDuplicateProject() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (params: {
			projectId: string;
			title?: string;
			copy_assignees?: boolean;
			copy_issues?: boolean;
			shift_start_date?: string | null;
		}) =>
			apiRequest<FormDTO>(`/api/v1/admin/forms/${params.projectId}/duplicate-project`, {
				method: "POST",
				body: JSON.stringify({
					title: params.title ?? "",
					copy_assignees: params.copy_assignees ?? true,
					copy_issues: params.copy_issues ?? true,
					shift_start_date: params.shift_start_date ?? null,
				}),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export function useProjectRiskOverview() {
	return useQuery({
		queryKey: projectKeys.riskOverview(),
		queryFn: async () => {
			const res = await apiRequest<{ items: IssueDTO[] }>(
				"/api/v1/admin/projects/risk-overview",
			);
			return res.items;
		},
	});
}

export interface AdminBatchTaskDraft {
	title: string;
	description: string;
	photo_ids: string[];
	target_scope: "selected" | "all" | "unassigned";
	assignee_ids?: string[];
	user_ids?: string[];
	start_at?: string | null;
	due_at?: string | null;
	warn_days_before?: number | null;
	urgent_days_before?: number | null;
}

export function useCreateProjectTasksBatch(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (issues: AdminBatchTaskDraft[]) =>
			apiRequest<{ created_count: number }>(`/api/v1/admin/forms/${projectId}/issues/batch`, {
				method: "POST",
				body: JSON.stringify({ target_scope: "per_item", issues }),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.users() });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

export interface AdminUpdateTaskPayload {
	issueId: string;
	assignee_id?: string | null;
	clear_assignee?: boolean;
	title?: string;
	description: string;
	photo_ids: string[];
	has_schedule_update?: boolean;
	start_at?: string | null;
	due_at?: string | null;
	has_alert_update?: boolean;
	warn_days_before?: number | null;
	urgent_days_before?: number | null;
}

export function useUpdateProjectTask(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ issueId, ...body }: AdminUpdateTaskPayload) =>
			apiRequest<IssueDTO>(`/api/v1/admin/forms/${projectId}/issues/${issueId}`, {
				method: "PATCH",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

export function useBatchUpdateSchedule(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			issue_ids: string[];
			start_at: string | null;
			due_at: string | null;
		}) =>
			apiRequest<{ updated_count: number }>(
				`/api/v1/admin/forms/${projectId}/issues/batch-schedule`,
				{
					method: "PATCH",
					body: JSON.stringify(body),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
		},
	});
}

export function useBatchDeleteTasks(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (issueIds: string[]) =>
			apiRequest<{ deleted_count: number }>(
				`/api/v1/admin/forms/${projectId}/issues/batch-delete`,
				{
					method: "POST",
					body: JSON.stringify({ issue_ids: issueIds }),
				},
			),
		onSuccess: (_data, issueIds) => {
			const deletedSet = new Set(issueIds);
			qc.setQueryData<IssueDTO[]>(projectKeys.riskOverview(), (prev) =>
				prev ? prev.filter((item) => !deletedSet.has(item.id)) : prev,
			);
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
			void qc.invalidateQueries({ queryKey: ["admin", "review"] });
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export function useAdminTaskLogs(projectId: string, issueId: string | null) {
	return useQuery({
		queryKey: projectKeys.taskLogs(projectId, issueId ?? ""),
		queryFn: async () => {
			const res = await apiRequest<{ items: TaskProgressLogDTO[] }>(
				`/api/v1/admin/forms/${projectId}/issues/${issueId}/progress-logs`,
			);
			return res.items;
		},
		enabled: Boolean(projectId && issueId),
	});
}

export function useRejectTaskProgress(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: { issueId: string; reason: string; rollback_pct?: number }) =>
			apiRequest<IssueDTO>(
				`/api/v1/admin/forms/${projectId}/issues/${body.issueId}/reject-progress`,
				{
					method: "POST",
					body: JSON.stringify({ reason: body.reason, rollback_pct: body.rollback_pct }),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
		},
	});
}

export function useImportTasksXlsx(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (file: File) => {
			const fd = new FormData();
			fd.append("file", file);
			return apiRequest<{ created_count: number }>(
				`/api/v1/admin/forms/${projectId}/issues/import-xlsx`,
				{ method: "POST", body: fd },
			);
		},
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
		},
	});
}

export function useImportMembersXlsx(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (file: File) => {
			const fd = new FormData();
			fd.append("file", file);
			return apiRequest<{ created: AssigneeDTO[]; skipped: number }>(
				`/api/v1/admin/forms/${projectId}/assignees/import-xlsx`,
				{ method: "POST", body: fd },
			);
		},
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
		},
	});
}

// ============================================================
// 管理员：系统普通用户管理（CRUD + 批量导入文本/Excel）
// ============================================================

export function useAdminUsers() {
	return useQuery({
		queryKey: projectKeys.users(),
		queryFn: async () => {
			const res = await apiRequest<{ items: AdminDTO[] }>("/api/v1/admin/users");
			return res.items;
		},
	});
}

export function useCreateAdminUser() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			username?: string;
			display_name: string;
			department?: string;
			phone?: string;
			pin_code?: string;
			password?: string;
			admin_ids?: string[];
		}) =>
			apiRequest<AdminDTO>("/api/v1/admin/users", {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: projectKeys.users() });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
			void qc.invalidateQueries({ queryKey: ["admin", "accounts"] });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

export function useQuickAddProjectUser(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			display_name: string;
			phone?: string;
			department?: string;
			password?: string;
		}) =>
			apiRequest<{ assignee: AssigneeDTO; user: AdminDTO; reused: boolean }>(
				`/api/v1/admin/forms/${projectId}/members/quick-user`,
				{
					method: "POST",
					body: JSON.stringify(body),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: projectKeys.users() });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
			void qc.invalidateQueries({ queryKey: ["admin", "accounts"] });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
		},
	});
}

export function useUpdateAdminUser() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			id: string;
			display_name?: string;
			department?: string;
			phone?: string;
			pin_code?: string;
			disabled?: boolean;
			new_password?: string;
			admin_ids?: string[];
			set_admins?: boolean;
		}) => {
			const { id, ...patch } = body;
			return apiRequest<AdminDTO>(`/api/v1/admin/users/${id}`, {
				method: "PATCH",
				body: JSON.stringify(patch),
			});
		},
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: projectKeys.users() });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
			void qc.invalidateQueries({ queryKey: ["admin", "accounts"] });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

export function useDeleteAdminUser() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (id: string) =>
			apiRequest<void>(`/api/v1/admin/users/${id}`, { method: "DELETE" }),
		onSuccess: (_data, deletedId) => {
			qc.setQueryData<AdminDTO[]>(projectKeys.users(), (prev) =>
				prev ? prev.filter((u) => u.id !== deletedId) : prev,
			);
			void qc.invalidateQueries({ queryKey: projectKeys.users() });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
			void qc.invalidateQueries({ queryKey: ["admin", "accounts"] });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
			void qc.invalidateQueries({ queryKey: ["admin", "review"] });
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export function useBatchImportUsers() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (rawText: string) =>
			apiRequest<{ created: AdminDTO[]; skipped: number }>("/api/v1/admin/users/batch", {
				method: "POST",
				body: JSON.stringify({ raw_text: rawText }),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: projectKeys.users() });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
			void qc.invalidateQueries({ queryKey: ["admin", "accounts"] });
		},
	});
}

export function useImportUsersXlsx() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (file: File) => {
			const fd = new FormData();
			fd.append("file", file);
			return apiRequest<{ created: AdminDTO[]; skipped: number }>(
				"/api/v1/admin/users/import-xlsx",
				{ method: "POST", body: fd },
			);
		},
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: projectKeys.users() });
			void qc.invalidateQueries({ queryKey: ["admin", "members"] });
			void qc.invalidateQueries({ queryKey: ["admin", "accounts"] });
		},
	});
}

/** 管理员批量或单个转派任务（后端自动写入转派审计日志）。 */
export function useBatchReassignTasks(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: { issue_ids: string[]; assignee_id: string | null }) =>
			apiRequest<{ updated_count: number }>(
				`/api/v1/admin/forms/${projectId}/issues/batch-reassign`,
				{
					method: "PATCH",
					body: JSON.stringify(body),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

/** 管理员直接或代为填报任务进度百分比、说明与现场照片。 */
export function useAdminSubmitTaskProgress(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			issueId: string;
			progress_pct: number;
			note: string;
			photo_ids: string[];
		}) =>
			apiRequest<IssueDTO>(
				`/api/v1/admin/forms/${projectId}/issues/${body.issueId}/progress`,
				{
					method: "POST",
					body: JSON.stringify({
						progress_pct: body.progress_pct,
						note: body.note,
						photo_ids: body.photo_ids,
					}),
				},
			),
		onSuccess: (_data, vars) => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: projectKeys.taskLogs(projectId, vars.issueId) });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

/** 从系统普通用户库批量拉入工作成员。 */
export function useAddUsersToProject(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (userIds: string[]) =>
			apiRequest<{ created: AssigneeDTO[]; skipped: number }>(
				`/api/v1/admin/forms/${projectId}/members/add-users`,
				{
					method: "POST",
					body: JSON.stringify({ user_ids: userIds }),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", projectId] });
			void qc.invalidateQueries({ queryKey: projectKeys.users() });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
		},
	});
}

/** 在当前管理员管理范围内更新普通用户的多工作参与列表。 */
export function useSetUserProjects() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: { userId: string; project_ids: string[] }) =>
			apiRequest<void>(`/api/v1/admin/users/${body.userId}/projects`, {
				method: "PUT",
				body: JSON.stringify({ project_ids: body.project_ids }),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: projectKeys.users() });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "forms"] });
		},
	});
}

// ============================================================
// 登录普通用户工作台（/api/v1/me/*）
// ============================================================

export interface MemberRectificationFormDTO {
	form: FormDTO;
	assignee: AssigneeDTO | null;
	issues: IssueDTO[];
}

export function useMyProjects() {
	return useQuery({
		queryKey: projectKeys.meProjects(),
		queryFn: async () => {
			const res = await apiRequest<{ items: FormSummaryDTO[] }>("/api/v1/me/projects");
			return res.items;
		},
	});
}

export function useMyTasks(formId?: string) {
	return useQuery({
		queryKey: projectKeys.meTasks(formId),
		queryFn: async () => {
			const qs = formId ? `?form_id=${encodeURIComponent(formId)}` : "";
			const res = await apiRequest<{ items: IssueDTO[] }>(`/api/v1/me/tasks${qs}`);
			return res.items;
		},
	});
}

/** 查询登录用户在某工作下需处理的验收整改表单及个人问题项。 */
export function useMyProjectRectifications(projectId: string) {
	return useQuery({
		queryKey: ["me", "projects", projectId, "rectifications"] as const,
		queryFn: async () => {
			const res = await apiRequest<{ items: MemberRectificationFormDTO[] }>(
				`/api/v1/me/projects/${projectId}/rectifications`,
			);
			return res.items;
		},
		enabled: Boolean(projectId),
	});
}

/** 登录普通用户在线提交指定工作整改问题的整改反馈（无需分享口令）。 */
export function useSubmitMyRectification(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			rectFormId: string;
			issueId: string;
			status: "partial" | "rectified";
			note: string;
			photo_ids: string[];
		}) =>
			apiRequest<IssueDTO>(
				`/api/v1/me/rectifications/${body.rectFormId}/issues/${body.issueId}/submit`,
				{
					method: "POST",
					body: JSON.stringify({
						status: body.status,
						note: body.note,
						photo_ids: body.photo_ids,
					}),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({
				queryKey: ["me", "projects", projectId, "rectifications"],
			});
			void qc.invalidateQueries({ queryKey: ["me"] });
		},
	});
}

export interface SelfTaskItemPayload {
	title: string;
	description: string;
	photo_ids: string[];
	start_at?: string | null;
	due_at?: string | null;
}

export function useCreateMyTasksBatch(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (tasks: SelfTaskItemPayload[]) =>
			apiRequest<{ created_count: number }>(`/api/v1/me/projects/${projectId}/tasks/batch`, {
				method: "POST",
				body: JSON.stringify({ tasks }),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["me"] });
		},
	});
}

export function useUpdateMySelfTask(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ issueId, ...body }: SelfTaskItemPayload & { issueId: string }) =>
			apiRequest<IssueDTO>(`/api/v1/me/projects/${projectId}/tasks/${issueId}`, {
				method: "PATCH",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["me"] });
		},
	});
}

export function useDeleteMySelfTask(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (issueId: string) =>
			apiRequest<void>(`/api/v1/me/projects/${projectId}/tasks/${issueId}`, {
				method: "DELETE",
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["me"] });
		},
	});
}

export function useSubmitMyTaskProgress(projectId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			issueId: string;
			progress_pct: number;
			note: string;
			photo_ids: string[];
		}) =>
			apiRequest<IssueDTO>(
				`/api/v1/me/projects/${projectId}/tasks/${body.issueId}/progress`,
				{
					method: "POST",
					body: JSON.stringify({
						progress_pct: body.progress_pct,
						note: body.note,
						photo_ids: body.photo_ids,
					}),
				},
			),
		onSuccess: (_data, vars) => {
			void qc.invalidateQueries({ queryKey: ["me"] });
			void qc.invalidateQueries({
				queryKey: projectKeys.meTaskLogs(projectId, vars.issueId),
			});
		},
	});
}

export function useMyTaskLogs(projectId: string, issueId: string | null) {
	return useQuery({
		queryKey: projectKeys.meTaskLogs(projectId, issueId ?? ""),
		queryFn: async () => {
			const res = await apiRequest<{ items: TaskProgressLogDTO[] }>(
				`/api/v1/me/projects/${projectId}/tasks/${issueId}/progress-logs`,
			);
			return res.items;
		},
		enabled: Boolean(projectId && issueId),
	});
}

// ============================================================
// 免登录二维码 / 分享链接工作接口（/api/v1/public/forms/:token/*）
// ============================================================

export function useJoinPublicProject(token: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			name: string;
			label?: string;
			phone?: string;
			password?: string;
			pin_code?: string;
		}) =>
			apiRequest<AssigneeDTO>(`/api/v1/public/forms/${token}/join`, {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: publicKeys.assignees(token) });
		},
	});
}

export function useVerifyPublicPin(token: string) {
	return useMutation({
		mutationFn: (body: { assigneeId: string; pin: string }) =>
			apiRequest<{ verified: boolean }>(
				`/api/v1/public/forms/${token}/assignees/${body.assigneeId}/verify-pin`,
				{
					method: "POST",
					body: JSON.stringify({ pin: body.pin }),
				},
			),
	});
}

export function usePublicCreateTasksBatch(token: string, assigneeId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (tasks: SelfTaskItemPayload[]) =>
			apiRequest<{ items: IssueDTO[] }>(
				`/api/v1/public/forms/${token}/assignees/${assigneeId}/tasks/batch`,
				{
					method: "POST",
					body: JSON.stringify({ tasks }),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: publicKeys.issues(token, assigneeId) });
			void qc.invalidateQueries({ queryKey: publicKeys.assignees(token) });
		},
	});
}

export function usePublicUpdateSelfTask(token: string, assigneeId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ issueId, ...body }: SelfTaskItemPayload & { issueId: string }) =>
			apiRequest<IssueDTO>(
				`/api/v1/public/forms/${token}/assignees/${assigneeId}/tasks/${issueId}`,
				{
					method: "PATCH",
					body: JSON.stringify(body),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: publicKeys.issues(token, assigneeId) });
		},
	});
}

export function usePublicDeleteSelfTask(token: string, assigneeId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (issueId: string) =>
			apiRequest<void>(
				`/api/v1/public/forms/${token}/assignees/${assigneeId}/tasks/${issueId}`,
				{ method: "DELETE" },
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: publicKeys.issues(token, assigneeId) });
			void qc.invalidateQueries({ queryKey: publicKeys.assignees(token) });
		},
	});
}

export function usePublicSubmitTaskProgress(token: string, assigneeId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			issueId: string;
			progress_pct: number;
			note: string;
			photo_ids: string[];
		}) =>
			apiRequest<IssueDTO>(
				`/api/v1/public/forms/${token}/assignees/${assigneeId}/tasks/${body.issueId}/progress`,
				{
					method: "POST",
					body: JSON.stringify({
						progress_pct: body.progress_pct,
						note: body.note,
						photo_ids: body.photo_ids,
					}),
				},
			),
		onSuccess: (_data, vars) => {
			void qc.invalidateQueries({ queryKey: publicKeys.issues(token, assigneeId) });
			void qc.invalidateQueries({ queryKey: publicKeys.assignees(token) });
			void qc.invalidateQueries({
				queryKey: projectKeys.publicTaskLogs(token, vars.issueId),
			});
		},
	});
}

export function usePublicTaskLogs(token: string, issueId: string | null) {
	return useQuery({
		queryKey: projectKeys.publicTaskLogs(token, issueId ?? ""),
		queryFn: async () => {
			const res = await apiRequest<{ items: TaskProgressLogDTO[] }>(
				`/api/v1/public/forms/${token}/issues/${issueId}/progress-logs`,
			);
			return res.items;
		},
		enabled: Boolean(token && issueId),
	});
}

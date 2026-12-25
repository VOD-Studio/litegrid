import type {
	DailyProgressReportDTO,
	FormSummaryDTO,
	IssueDTO,
	TaskProgressLogDTO,
} from "@entities/form/model/types";
import { formKeys } from "@features/admin-forms/api/forms-api";
import { apiRequest } from "@shared/api/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	type AdminBatchTaskDraft,
	type MemberRectificationFormDTO,
	projectKeys,
} from "./projects-api";

export interface MemberOverviewDTO {
	id: string;
	username: string;
	display_name: string;
	department: string;
	phone: string;
	disabled: boolean;
	has_pin: boolean;
	task_total: number;
	task_pending: number;
	task_in_progress: number;
	task_completed: number;
	task_rejected: number;
	task_risk_count: number;
	average_progress: number;
	rect_total: number;
	rect_rectified: number;
	rect_pending: number;
	rect_partial: number;
	rect_rejected: number;
	rect_form_count: number;
	latest_activity_at: string | null;
}

export interface MemberDailyTrendPointDTO {
	date: string;
	progress_updates: number;
	tasks_completed: number;
	rect_submitted: number;
	rect_rectified: number;
}

export interface AdminMembersOverviewResponse {
	default_form_id: string;
	share_path: string;
	items: MemberOverviewDTO[];
}

export interface GlobalMemberWorkspaceDTO {
	default_form_id: string;
	share_path: string;
	members: MemberOverviewDTO[];
	tasks: IssueDTO[];
	rectification_forms: FormSummaryDTO[];
	daily_progress: DailyProgressReportDTO;
	recent_logs: TaskProgressLogDTO[];
}

export interface SingleMemberWorkspaceDTO {
	default_form_id: string;
	member: MemberOverviewDTO;
	tasks: IssueDTO[];
	rectifications: MemberRectificationFormDTO[];
	recent_logs: TaskProgressLogDTO[];
	daily_trend: MemberDailyTrendPointDTO[];
	share_path: string;
}

export interface MyUnifiedWorkspaceDTO {
	default_form_id: string;
	tasks: IssueDTO[];
	rectifications: MemberRectificationFormDTO[];
}

export const memberWorkspaceKeys = {
	all: ["admin", "members"] as const,
	overview: () => ["admin", "members", "overview"] as const,
	globalWorkspace: (from: string, to: string) =>
		["admin", "members", "workspace", from, to] as const,
	memberWorkspace: (userId: string, from: string, to: string) =>
		["admin", "members", userId, "workspace", from, to] as const,
	myWorkspace: () => ["me", "workspace"] as const,
};

/** 左侧「人员列表」与全局人员汇总数据 */
export function useAdminMembersOverview() {
	return useQuery({
		queryKey: memberWorkspaceKeys.overview(),
		queryFn: () => apiRequest<AdminMembersOverviewResponse>("/api/v1/admin/members/overview"),
	});
}

/** 重置当前管理员专属分享链接与二维码 */
export function useRotateAdminShareLink() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () =>
			apiRequest<{ default_form_id: string; share_path: string }>(
				"/api/v1/admin/members/share-link/rotate",
				{ method: "POST" },
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.all });
		},
	});
}

/** 工作总览：全员任务、整改表单、统计图表与最近动态 */
export function useGlobalMemberWorkspace(from: string, to: string) {
	return useQuery({
		queryKey: memberWorkspaceKeys.globalWorkspace(from, to),
		queryFn: () => {
			const qs = new URLSearchParams();
			if (from) qs.set("from", from);
			if (to) qs.set("to", to);
			return apiRequest<GlobalMemberWorkspaceDTO>(
				`/api/v1/admin/members/workspace?${qs.toString()}`,
			);
		},
	});
}

/** 单个人员的专属工作看板数据 */
export function useMemberWorkspace(userId: string, from: string, to: string) {
	return useQuery({
		queryKey: memberWorkspaceKeys.memberWorkspace(userId, from, to),
		queryFn: () => {
			const qs = new URLSearchParams();
			if (from) qs.set("from", from);
			if (to) qs.set("to", to);
			return apiRequest<SingleMemberWorkspaceDTO>(
				`/api/v1/admin/members/${userId}/workspace?${qs.toString()}`,
			);
		},
		enabled: Boolean(userId),
	});
}

/** 单人进度与整改 Excel 导出地址 */
export function getMemberExportUrl(userId: string): string {
	return `/api/v1/admin/members/${userId}/export.xlsx`;
}

/** 管理员直接按人员批量指派任务（无需先选工作容器） */
export function useCreateMemberTasksBatch() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: { form_id?: string; issues: AdminBatchTaskDraft[] }) =>
			apiRequest<{ form_id: string; created_count: number }>(
				"/api/v1/admin/members/tasks/batch",
				{
					method: "POST",
					body: JSON.stringify({
						form_id: body.form_id || undefined,
						target_scope: "per_item",
						issues: body.issues,
					}),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.users() });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

/** 管理员跨容器批量转派任务给指定人员（或未指派） */
export function useReassignMemberTasks() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			tasks: Array<{ form_id: string; issue_id: string }>;
			target_user_id: string | null;
		}) =>
			apiRequest<{ updated: number }>("/api/v1/admin/members/tasks/reassign", {
				method: "PATCH",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

/** 管理员跨容器填报任意任务进度 */
export function useAdminSubmitAnyTaskProgress() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			formId: string;
			issueId: string;
			progress_pct: number;
			note: string;
			photo_ids: string[];
		}) =>
			apiRequest<IssueDTO>(
				`/api/v1/admin/forms/${body.formId}/issues/${body.issueId}/progress`,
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
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.all });
			void qc.invalidateQueries({
				queryKey: projectKeys.taskLogs(vars.formId, vars.issueId),
			});
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

/** 管理员跨容器驳回任意任务进度 */
export function useAdminRejectAnyTaskProgress() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			formId: string;
			issueId: string;
			reason: string;
			rollback_pct?: number;
		}) =>
			apiRequest<IssueDTO>(
				`/api/v1/admin/forms/${body.formId}/issues/${body.issueId}/reject-progress`,
				{
					method: "POST",
					body: JSON.stringify({
						reason: body.reason,
						rollback_pct: body.rollback_pct,
					}),
				},
			),
		onSuccess: (_data, vars) => {
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.all });
			void qc.invalidateQueries({
				queryKey: projectKeys.taskLogs(vars.formId, vars.issueId),
			});
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

/** 管理员跨容器更新任意任务内容/排期/预警 */
export function useAdminUpdateAnyTask() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			formId: string;
			issueId: string;
			title?: string;
			description: string;
			photo_ids: string[];
			has_schedule_update?: boolean;
			start_at?: string | null;
			due_at?: string | null;
			has_alert_update?: boolean;
			warn_days_before?: number | null;
			urgent_days_before?: number | null;
		}) => {
			const { formId, issueId, ...payload } = body;
			return apiRequest<IssueDTO>(`/api/v1/admin/forms/${formId}/issues/${issueId}`, {
				method: "PATCH",
				body: JSON.stringify(payload),
			});
		},
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

/** 管理员跨容器删除任意单条任务 */
export function useAdminDeleteAnyTask() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: { formId: string; issueId: string }) =>
			apiRequest<void>(`/api/v1/admin/forms/${body.formId}/issues/${body.issueId}`, {
				method: "DELETE",
			}),
		onSuccess: (_data, vars) => {
			qc.setQueryData<IssueDTO[]>(projectKeys.riskOverview(), (prev) =>
				prev ? prev.filter((item) => item.id !== vars.issueId) : prev,
			);
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "review"] });
			void qc.invalidateQueries({ queryKey: ["admin", "reports"] });
		},
	});
}

/** 管理员跨容器批量删除任务 */
export function useAdminBatchDeleteAnyTasks() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: async (tasks: Array<{ form_id: string; issue_id: string }>) => {
			const byForm = new Map<string, string[]>();
			for (const t of tasks) {
				const arr = byForm.get(t.form_id) ?? [];
				arr.push(t.issue_id);
				byForm.set(t.form_id, arr);
			}
			let deleted = 0;
			for (const [formId, ids] of byForm.entries()) {
				const res = await apiRequest<{ deleted_count: number }>(
					`/api/v1/admin/forms/${formId}/issues/batch-delete`,
					{
						method: "POST",
						body: JSON.stringify({ issue_ids: ids }),
					},
				);
				deleted += res.deleted_count;
			}
			return { deleted_count: deleted };
		},
		onSuccess: (_data, vars) => {
			const deletedSet = new Set(vars.map((t) => t.issue_id));
			qc.setQueryData<IssueDTO[]>(projectKeys.riskOverview(), (prev) =>
				prev ? prev.filter((item) => !deletedSet.has(item.id)) : prev,
			);
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
			void qc.invalidateQueries({ queryKey: formKeys.all });
			void qc.invalidateQueries({ queryKey: ["admin", "review"] });
			void qc.invalidateQueries({ queryKey: ["admin", "reports"] });
		},
	});
}

/** 管理员跨容器批量调整排期 */
export function useAdminBatchScheduleAnyTasks() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: async (body: {
			tasks: Array<{ form_id: string; issue_id: string }>;
			start_at: string | null;
			due_at: string | null;
		}) => {
			const byForm = new Map<string, string[]>();
			for (const t of body.tasks) {
				const arr = byForm.get(t.form_id) ?? [];
				arr.push(t.issue_id);
				byForm.set(t.form_id, arr);
			}
			let updated = 0;
			for (const [formId, ids] of byForm.entries()) {
				const res = await apiRequest<{ updated_count: number }>(
					`/api/v1/admin/forms/${formId}/issues/batch-schedule`,
					{
						method: "PATCH",
						body: JSON.stringify({
							issue_ids: ids,
							start_at: body.start_at,
							due_at: body.due_at,
						}),
					},
				);
				updated += res.updated_count;
			}
			return { updated_count: updated };
		},
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.all });
			void qc.invalidateQueries({ queryKey: projectKeys.riskOverview() });
		},
	});
}

/** 超级管理员：配置某普通管理员负责管理的人员范围 */
export function useSetAccountMembers() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: { adminId: string; member_ids: string[] }) =>
			apiRequest<{
				managed_members: Array<{ id: string; display_name: string; department: string }>;
			}>(`/api/v1/admin/accounts/${body.adminId}/members`, {
				method: "PUT",
				body: JSON.stringify({ member_ids: body.member_ids }),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "accounts"] });
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.all });
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

// ============================================================
// 登录普通用户一体化工作台（无侧边栏）
// ============================================================

/** 普通用户一体化工作台：默认空间 ID + 全部个人任务 + 全部整改表单 */
export function useMyWorkspace() {
	return useQuery({
		queryKey: memberWorkspaceKeys.myWorkspace(),
		queryFn: () => apiRequest<MyUnifiedWorkspaceDTO>("/api/v1/me/workspace"),
	});
}

/** 普通用户零前置条件直接给自己批量添加任务 */
export function useCreateMyTasksDirect() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (
			tasks: Array<{
				title: string;
				description: string;
				photo_ids: string[];
				start_at?: string | null;
				due_at?: string | null;
			}>,
		) =>
			apiRequest<{ created_count: number; form_id: string }>("/api/v1/me/tasks/batch", {
				method: "POST",
				body: JSON.stringify({ tasks }),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.myWorkspace() });
			void qc.invalidateQueries({ queryKey: ["me"] });
		},
	});
}

/** 普通用户跨容器提交本人任务进度 */
export function useSubmitMyAnyTaskProgress() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			formId: string;
			issueId: string;
			progress_pct: number;
			note: string;
			photo_ids: string[];
		}) =>
			apiRequest<IssueDTO>(
				`/api/v1/me/projects/${body.formId}/tasks/${body.issueId}/progress`,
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
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.myWorkspace() });
			void qc.invalidateQueries({
				queryKey: projectKeys.meTaskLogs(vars.formId, vars.issueId),
			});
			void qc.invalidateQueries({ queryKey: ["me"] });
		},
	});
}

/** 普通用户跨容器编辑自建任务 */
export function useUpdateMyAnySelfTask() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			formId: string;
			issueId: string;
			title: string;
			description: string;
			photo_ids: string[];
			start_at?: string | null;
			due_at?: string | null;
		}) => {
			const { formId, issueId, ...payload } = body;
			return apiRequest<IssueDTO>(`/api/v1/me/projects/${formId}/tasks/${issueId}`, {
				method: "PATCH",
				body: JSON.stringify(payload),
			});
		},
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.myWorkspace() });
			void qc.invalidateQueries({ queryKey: ["me"] });
		},
	});
}

/** 普通用户跨容器删除自建任务 */
export function useDeleteMyAnySelfTask() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: { formId: string; issueId: string }) =>
			apiRequest<void>(`/api/v1/me/projects/${body.formId}/tasks/${body.issueId}`, {
				method: "DELETE",
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.myWorkspace() });
			void qc.invalidateQueries({ queryKey: ["me"] });
		},
	});
}

/** 普通用户跨容器在线提交整改反馈 */
export function useSubmitMyAnyRectification() {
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
			void qc.invalidateQueries({ queryKey: memberWorkspaceKeys.myWorkspace() });
			void qc.invalidateQueries({ queryKey: ["me"] });
		},
	});
}

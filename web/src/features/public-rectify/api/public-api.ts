import type {
	AssigneeDTO,
	AssigneeProgressDTO,
	IssueDTO,
	ProgressDTO,
	PublicFormMetaDTO,
} from "@entities/form/model/types";
import { apiRequest } from "@shared/api/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

/** 公开填报端 TanStack Query 键集合。 */
export const publicKeys = {
	meta: (token: string) => ["public", token, "meta"] as const,
	assignees: (token: string) => ["public", token, "assignees"] as const,
	unassigned: (token: string) => ["public", token, "unassigned"] as const,
	issues: (token: string, assigneeId: string) => ["public", token, "issues", assigneeId] as const,
	issuesAll: (token: string) => ["public", token, "issues"] as const,
};

/** 公开端责任人列表与全表汇总响应。 */
export interface PublicAssigneesOverviewDTO {
	items: AssigneeProgressDTO[];
	overall?: ProgressDTO;
	unassigned_count?: number;
}

/** 获取公开分享链接的表单元信息。 */
export function usePublicFormMeta(token: string) {
	return useQuery({
		queryKey: publicKeys.meta(token),
		queryFn: () => apiRequest<PublicFormMetaDTO>(`/api/v1/public/forms/${token}`),
		retry: false,
	});
}

/** 使用访问口令解锁公开表单。 */
export function useUnlockPublicForm(token: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (passcode: string) =>
			apiRequest<PublicFormMetaDTO>(`/api/v1/public/forms/${token}/unlock`, {
				method: "POST",
				body: JSON.stringify({ passcode }),
			}),
		onSuccess: (meta) => {
			qc.setQueryData(publicKeys.meta(token), meta);
			void qc.invalidateQueries({ queryKey: publicKeys.assignees(token) });
			void qc.invalidateQueries({ queryKey: publicKeys.unassigned(token) });
		},
	});
}

/** 获取公开端责任人名单及整表进度/待认领计数。 */
export function usePublicAssigneesOverview(token: string, enabled: boolean) {
	return useQuery({
		queryKey: publicKeys.assignees(token),
		queryFn: () =>
			apiRequest<PublicAssigneesOverviewDTO>(`/api/v1/public/forms/${token}/assignees`),
		enabled,
	});
}

/** 获取公开端责任人名单数组（兼容旧调用方）。 */
export function usePublicAssignees(token: string, enabled: boolean) {
	const query = usePublicAssigneesOverview(token, enabled);
	return {
		...query,
		data: query.data?.items,
	};
}

/** 获取公开表单中所有暂未指派（待认领）的问题列表。 */
export function usePublicUnassignedIssues(token: string, enabled: boolean) {
	return useQuery({
		queryKey: publicKeys.unassigned(token),
		queryFn: async () => {
			const res = await apiRequest<{ items: IssueDTO[] }>(
				`/api/v1/public/forms/${token}/unassigned`,
			);
			return res.items;
		},
		enabled,
	});
}

/** 获取指定责任人名下的全部整改问题与个人进度。 */
export function usePublicAssigneeIssues(
	token: string,
	assigneeId: string | null,
	enabled: boolean,
) {
	return useQuery({
		queryKey: publicKeys.issues(token, assigneeId ?? ""),
		queryFn: () =>
			apiRequest<{ assignee: AssigneeDTO; progress: ProgressDTO; issues: IssueDTO[] }>(
				`/api/v1/public/forms/${token}/assignees/${assigneeId}/issues`,
			),
		enabled: Boolean(enabled && assigneeId),
	});
}

/** 公开访客随时新增问题（可指派给名单内某人，或留空暂不指派进入待认领池）。 */
export function useCreatePublicIssue(token: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			assignee_id?: string | null;
			title?: string;
			description: string;
			photo_ids: string[];
		}) =>
			apiRequest<IssueDTO>(`/api/v1/public/forms/${token}/issues`, {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: publicKeys.meta(token) });
			void qc.invalidateQueries({ queryKey: publicKeys.assignees(token) });
			void qc.invalidateQueries({ queryKey: publicKeys.unassigned(token) });
			void qc.invalidateQueries({ queryKey: publicKeys.issuesAll(token) });
		},
	});
}

/** 原子认领一条未指派问题到指定责任人名下（已被他人认领时服务端返回 409）。 */
export function useClaimPublicIssue(token: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: { issueId: string; assignee_id: string }) =>
			apiRequest<IssueDTO>(`/api/v1/public/forms/${token}/issues/${input.issueId}/claim`, {
				method: "POST",
				body: JSON.stringify({ assignee_id: input.assignee_id }),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: publicKeys.meta(token) });
			void qc.invalidateQueries({ queryKey: publicKeys.assignees(token) });
			void qc.invalidateQueries({ queryKey: publicKeys.unassigned(token) });
			void qc.invalidateQueries({ queryKey: publicKeys.issuesAll(token) });
		},
	});
}

/** 批量提交责任人名下问题的整改结果（支持部分整改 partial 与完全整改 rectified）。 */
export function useSubmitRectifications(token: string, assigneeId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (
			items: Array<{
				issue_id: string;
				title?: string;
				description?: string;
				original_photo_ids?: string[];
				status?: "partial" | "rectified";
				note: string;
				photo_ids: string[];
			}>,
		) =>
			apiRequest<{ issues: IssueDTO[] }>(
				`/api/v1/public/forms/${token}/assignees/${assigneeId}/rectifications`,
				{ method: "POST", body: JSON.stringify({ items }) },
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: publicKeys.meta(token) });
			void qc.invalidateQueries({ queryKey: publicKeys.issues(token, assigneeId) });
			void qc.invalidateQueries({ queryKey: publicKeys.assignees(token) });
		},
	});
}

/** 责任人自主新增并提交 1 条或多条整改项（self_report 模式 C4）。 */
export function useCreateSelfReportSubmissions(token: string, assigneeId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (
			items: Array<{
				title?: string;
				description: string;
				original_photo_ids: string[];
				status?: "partial" | "rectified";
				rectification_photo_ids: string[];
				note: string;
			}>,
		) =>
			apiRequest<{ issues: IssueDTO[] }>(
				`/api/v1/public/forms/${token}/assignees/${assigneeId}/submissions`,
				{ method: "POST", body: JSON.stringify({ items }) },
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: publicKeys.meta(token) });
			void qc.invalidateQueries({ queryKey: publicKeys.issues(token, assigneeId) });
			void qc.invalidateQueries({ queryKey: publicKeys.assignees(token) });
		},
	});
}

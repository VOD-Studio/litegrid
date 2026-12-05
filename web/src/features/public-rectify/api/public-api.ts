import type {
	AssigneeDTO,
	AssigneeProgressDTO,
	IssueDTO,
	ProgressDTO,
	PublicFormMetaDTO,
} from "@entities/form/model/types";
import { apiRequest } from "@shared/api/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export const publicKeys = {
	meta: (token: string) => ["public", token, "meta"] as const,
	assignees: (token: string) => ["public", token, "assignees"] as const,
	issues: (token: string, assigneeId: string) => ["public", token, "issues", assigneeId] as const,
};

export function usePublicFormMeta(token: string) {
	return useQuery({
		queryKey: publicKeys.meta(token),
		queryFn: () => apiRequest<PublicFormMetaDTO>(`/api/v1/public/forms/${token}`),
		retry: false,
	});
}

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
		},
	});
}

export function usePublicAssignees(token: string, enabled: boolean) {
	return useQuery({
		queryKey: publicKeys.assignees(token),
		queryFn: async () => {
			const res = await apiRequest<{ items: AssigneeProgressDTO[] }>(
				`/api/v1/public/forms/${token}/assignees`,
			);
			return res.items;
		},
		enabled,
	});
}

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

export function useSubmitRectifications(token: string, assigneeId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (
			items: Array<{
				issue_id: string;
				description?: string;
				original_photo_ids?: string[];
				note: string;
				photo_ids: string[];
			}>,
		) =>
			apiRequest<{ issues: IssueDTO[] }>(
				`/api/v1/public/forms/${token}/assignees/${assigneeId}/rectifications`,
				{ method: "POST", body: JSON.stringify({ items }) },
			),
		onSuccess: () => {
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
				description: string;
				original_photo_ids: string[];
				rectification_photo_ids: string[];
				note: string;
			}>,
		) =>
			apiRequest<{ issues: IssueDTO[] }>(
				`/api/v1/public/forms/${token}/assignees/${assigneeId}/submissions`,
				{ method: "POST", body: JSON.stringify({ items }) },
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: publicKeys.issues(token, assigneeId) });
			void qc.invalidateQueries({ queryKey: publicKeys.assignees(token) });
		},
	});
}

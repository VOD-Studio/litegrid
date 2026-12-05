import type {
	AssigneeDTO,
	CollectionMode,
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export const formKeys = {
	all: ["admin", "forms"] as const,
	list: (q: string, status: string) => ["admin", "forms", "list", q, status] as const,
	detail: (formId: string) => ["admin", "forms", formId] as const,
	assignees: (formId: string) => ["admin", "forms", formId, "assignees"] as const,
	progress: (formId: string) => ["admin", "forms", formId, "progress"] as const,
	issues: (formId: string, filters: { assigneeId?: string; status?: string; q?: string }) =>
		["admin", "forms", formId, "issues", filters] as const,
	exports: (formId: string) => ["admin", "forms", formId, "exports"] as const,
};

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
			passcode: string;
		}) =>
			apiRequest<FormDTO>("/api/v1/admin/forms", {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export function useUpdateForm(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			collection_mode?: CollectionMode;
			title?: string;
			description?: string;
			status?: FormStatus;
			require_rectification_note?: boolean;
			max_items_per_assignee?: number;
			max_photos_per_field?: number;
			passcode?: string;
		}) =>
			apiRequest<FormDTO>(`/api/v1/admin/forms/${formId}`, {
				method: "PATCH",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.detail(formId) });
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
		},
	});
}

export function useCreateIssuesBatch(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: {
			target_scope: "all" | "selected";
			assignee_ids?: string[];
			new_assignee_name?: string;
			new_assignee_label?: string;
			issues: Array<{ description: string; photo_ids: string[] }>;
		}) =>
			apiRequest<{ created_count: number; assignee_count: number; issue_count: number }>(
				`/api/v1/admin/forms/${formId}/issues/batch`,
				{
					method: "POST",
					body: JSON.stringify(body),
				},
			),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", formId] });
			void qc.invalidateQueries({ queryKey: formKeys.all });
		},
	});
}

export function useUpdateIssue(formId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: {
			issueId: string;
			assignee_id: string;
			description: string;
			photo_ids: string[];
		}) =>
			apiRequest<IssueDTO>(`/api/v1/admin/forms/${formId}/issues/${input.issueId}`, {
				method: "PATCH",
				body: JSON.stringify({
					assignee_id: input.assignee_id,
					description: input.description,
					photo_ids: input.photo_ids,
				}),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", formId] });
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
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["admin", "forms", formId] });
			void qc.invalidateQueries({ queryKey: formKeys.all });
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
		mutationFn: (body: { assignee_ids?: string[]; statuses?: IssueStatus[] }) =>
			apiRequest<ExportJobDTO>(`/api/v1/admin/forms/${formId}/exports`, {
				method: "POST",
				body: JSON.stringify(body),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: formKeys.exports(formId) });
		},
	});
}

import { apiRequest } from "@shared/api/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { IssueDTO } from "../model/types";

/** 待复核队列的查询键（表单、报表相关缓存在改动后一并失效）。 */
export const reviewKeys = {
	queue: ["admin", "review", "queue"] as const,
};

function useInvalidateIssueViews() {
	const qc = useQueryClient();
	return () => {
		void qc.invalidateQueries({ queryKey: ["admin", "review"] });
		void qc.invalidateQueries({ queryKey: ["admin", "forms"] });
		void qc.invalidateQueries({ queryKey: ["admin", "reports"] });
		void qc.invalidateQueries({ queryKey: ["admin", "projects"] });
		void qc.invalidateQueries({ queryKey: ["admin", "members"] });
	};
}

/** 跨表单待复核队列（收集中表单里已提交、尚未确认的完全 / 部分整改，最早提交在前）。 */
export function useReviewQueue() {
	return useQuery({
		queryKey: reviewKeys.queue,
		queryFn: async () => {
			const res = await apiRequest<{ items: IssueDTO[] }>("/api/v1/admin/review-queue");
			return res.items;
		},
		refetchInterval: 60_000,
	});
}

/** 确认当前这次整改提交；问题状态不变，离开待复核队列。 */
export function useConfirmReview() {
	const invalidate = useInvalidateIssueViews();
	return useMutation({
		mutationFn: (input: { formId: string; issueId: string }) =>
			apiRequest<IssueDTO>(
				`/api/v1/admin/forms/${input.formId}/issues/${input.issueId}/review`,
				{
					method: "POST",
				},
			),
		onSuccess: invalidate,
	});
}

/** 撤销复核确认，问题回到待复核队列。 */
export function useUndoReview() {
	const invalidate = useInvalidateIssueViews();
	return useMutation({
		mutationFn: (input: { formId: string; issueId: string }) =>
			apiRequest<IssueDTO>(
				`/api/v1/admin/forms/${input.formId}/issues/${input.issueId}/review`,
				{
					method: "DELETE",
				},
			),
		onSuccess: invalidate,
	});
}

/** 驳回整改（跨表单使用，表单 ID 随调用传入）。 */
export function useRejectReview() {
	const invalidate = useInvalidateIssueViews();
	return useMutation({
		mutationFn: (input: { formId: string; issueId: string; reason: string }) =>
			apiRequest<IssueDTO>(
				`/api/v1/admin/forms/${input.formId}/issues/${input.issueId}/reject`,
				{
					method: "POST",
					body: JSON.stringify({ reason: input.reason }),
				},
			),
		onSuccess: invalidate,
	});
}

/** 单独设置某个问题的整改期限（延期）；dueAt 为 null 时恢复按表单期限天数计算。 */
export function useSetIssueDue() {
	const invalidate = useInvalidateIssueViews();
	return useMutation({
		mutationFn: (input: { formId: string; issueId: string; dueAt: string | null }) =>
			apiRequest<IssueDTO>(
				`/api/v1/admin/forms/${input.formId}/issues/${input.issueId}/due`,
				{
					method: "PUT",
					body: JSON.stringify({ due_at: input.dueAt }),
				},
			),
		onSuccess: invalidate,
	});
}

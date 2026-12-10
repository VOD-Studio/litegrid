import type {
	AssigneeProgressDTO,
	ExportJobDTO,
	IssueDTO,
	IssueStatus,
} from "@entities/form/model/types";
import { useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import { getFormDailyExportUrl, useAdminExports, useCreateExport } from "../api/forms-api";
import {
	ExportDrawer,
	type ExportDrawerAssigneeOption,
	type ExportSubmitPayload,
} from "./ExportDrawer";

export interface ExportDialogProps {
	open: boolean;
	onClose: () => void;
	formId: string;
	formTitle: string;
	assignees: AssigneeProgressDTO[];
	unassignedCount?: number;
	/** 传入当前表单问题列表以精确计算包含未指派各种状态的预计导出数与照片数 */
	issues?: IssueDTO[];
	/** 与页面每日进度区同步的起始日期（YYYY-MM-DD） */
	dailyFrom?: string;
	/** 与页面每日进度区同步的截止日期（YYYY-MM-DD） */
	dailyTo?: string;
}

const STATUS_LABELS: Record<IssueStatus, string> = {
	rectified: "完全整改",
	partial: "部分整改",
	pending: "待整改",
	rejected: "已驳回",
};

function emptyCounts(): Record<IssueStatus, number> {
	return { rectified: 0, partial: 0, pending: 0, rejected: 0 };
}

function issuePhotoCount(iss: IssueDTO): number {
	return iss.original_photos.length + (iss.rectification?.photos.length ?? 0);
}

/** 单表单右侧导出抽屉（对齐 UED Reports.dc.html 导出抽屉）。 */
export function ExportDialog({
	open,
	onClose,
	formId,
	formTitle,
	assignees,
	unassignedCount = 0,
	issues = [],
	dailyFrom = "",
	dailyTo = "",
}: ExportDialogProps) {
	const { data: jobs = [], isLoading: jobsLoading } = useAdminExports(formId);
	const createExport = useCreateExport(formId);
	const autoDownloadJobId = useRef<string | null>(null);

	useEffect(() => {
		if (!autoDownloadJobId.current) return;
		const matched = jobs.find((j) => j.id === autoDownloadJobId.current);
		if (!matched) return;
		if (matched.status === "completed" && matched.download_url) {
			autoDownloadJobId.current = null;
			toast.success("导出包已生成，正在开始下载");
			const a = document.createElement("a");
			a.href = matched.download_url;
			a.download = "";
			document.body.appendChild(a);
			a.click();
			a.remove();
		} else if (matched.status === "failed") {
			autoDownloadJobId.current = null;
			toast.error(matched.error_message || "导出包生成失败");
		}
	}, [jobs]);

	const { assigneeOptions, unassignedCounts, unassignedPhotoCounts, resolvedUnassignedCount } =
		useMemo(() => {
			const hasIssues = issues.length > 0;
			const byAssigneeCounts = new Map<string, Record<IssueStatus, number>>();
			const byAssigneePhotos = new Map<string, Record<IssueStatus, number>>();
			const unCounts = emptyCounts();
			const unPhotos = emptyCounts();
			let unTotal = 0;

			if (hasIssues) {
				for (const iss of issues) {
					const photos = issuePhotoCount(iss);
					if (iss.assignee_id === null) {
						unCounts[iss.status] += 1;
						unPhotos[iss.status] += photos;
						unTotal += 1;
					} else {
						const c = byAssigneeCounts.get(iss.assignee_id) ?? emptyCounts();
						const p = byAssigneePhotos.get(iss.assignee_id) ?? emptyCounts();
						c[iss.status] += 1;
						p[iss.status] += photos;
						byAssigneeCounts.set(iss.assignee_id, c);
						byAssigneePhotos.set(iss.assignee_id, p);
					}
				}
			} else if (unassignedCount > 0) {
				unCounts.pending = unassignedCount;
				unTotal = unassignedCount;
			}

			const options: ExportDrawerAssigneeOption[] = assignees.map((ap) => {
				const id = ap.assignee.id;
				const counts = hasIssues
					? (byAssigneeCounts.get(id) ?? emptyCounts())
					: {
							rectified: ap.progress.rectified,
							partial: ap.progress.partial,
							pending: ap.progress.pending,
							rejected: ap.progress.rejected,
						};
				return {
					key: id,
					name: ap.assignee.label
						? `${ap.assignee.name} · ${ap.assignee.label}`
						: ap.assignee.name,
					assigneeIds: [id],
					counts,
					photoCounts: hasIssues
						? (byAssigneePhotos.get(id) ?? emptyCounts())
						: undefined,
				};
			});

			return {
				assigneeOptions: options,
				unassignedCounts: unCounts,
				unassignedPhotoCounts: hasIssues ? unPhotos : undefined,
				resolvedUnassignedCount: hasIssues ? unTotal : unassignedCount,
			};
		}, [assignees, issues, unassignedCount]);

	const nameById = useMemo(
		() => new Map(assignees.map((ap) => [ap.assignee.id, ap.assignee.name])),
		[assignees],
	);

	const submit = async (payload: ExportSubmitPayload) => {
		try {
			const job = await createExport.mutateAsync(payload);
			autoDownloadJobId.current = job.id;
			toast.info("正在后台打包 Excel 与高清照片，完成后自动下载…");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "创建导出任务失败");
		}
	};

	const retryJob = async (job: ExportJobDTO) => {
		await submit({
			assignee_ids: job.filter.assignee_ids?.length ? job.filter.assignee_ids : undefined,
			include_unassigned: job.filter.include_unassigned || undefined,
			unassigned_only: job.filter.unassigned_only || undefined,
			statuses: job.filter.statuses?.length
				? job.filter.statuses
				: ["rectified", "partial", "pending", "rejected"],
			from: job.filter.from || undefined,
			to: job.filter.to || undefined,
		});
	};

	const formatJobTitle = (job: ExportJobDTO): string => {
		const parts: string[] = [];
		const ids = job.filter.assignee_ids ?? [];
		if (job.filter.unassigned_only) {
			parts.push("仅未指派");
		} else if (ids.length === 1 && !job.filter.include_unassigned) {
			parts.push(nameById.get(ids[0]) ?? "1 位责任人");
		} else if (ids.length > 0) {
			parts.push(`${ids.length} 位责任人${job.filter.include_unassigned ? " + 未指派" : ""}`);
		} else {
			parts.push("全部责任人");
		}
		if (job.filter.statuses?.length && job.filter.statuses.length < 4) {
			parts.push(job.filter.statuses.map((s) => STATUS_LABELS[s] ?? s).join(" / "));
		} else {
			parts.push("全部状态");
		}
		if (job.total_items > 0) {
			parts.push(`${job.total_items} 题`);
		}
		return parts.join(" · ");
	};

	return (
		<ExportDrawer
			open={open}
			onClose={onClose}
			scopeLabel={formTitle}
			assignees={assigneeOptions}
			unassignedCount={resolvedUnassignedCount}
			unassignedCounts={unassignedCounts}
			unassignedPhotoCounts={unassignedPhotoCounts}
			from={dailyFrom}
			to={dailyTo}
			jobs={jobs}
			jobsLoading={jobsLoading}
			isSubmitting={createExport.isPending}
			dailyExportUrl={getFormDailyExportUrl(formId, dailyFrom, dailyTo)}
			onStartExport={submit}
			onRetryJob={retryJob}
			formatJobTitle={formatJobTitle}
		/>
	);
}

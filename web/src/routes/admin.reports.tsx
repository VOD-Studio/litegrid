import type { ExportJobDTO, IssueStatus } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import {
	getGlobalDailyExportUrl,
	useAdminForms,
	useCreateGlobalExport,
	useGlobalDailyProgress,
	useGlobalExports,
} from "@features/admin-forms/api/forms-api";
import { DailyProgressSection } from "@features/admin-forms/ui/DailyProgressSection";
import {
	ExportDrawer,
	type ExportDrawerAssigneeOption,
	type ExportSubmitPayload,
} from "@features/admin-forms/ui/ExportDrawer";
import { cn } from "@shared/lib/cn";
import { offsetLocalISODate } from "@shared/lib/date";
import { LIST_HIGHLIGHT_ITEM, useListHighlight } from "@shared/ui/ListHighlight";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Check, ChevronDown, FileOutput, FileSpreadsheet, FileText } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button as AriaButton, Dialog, DialogTrigger, Popover } from "react-aria-components";
import { toast } from "sonner";

interface ReportsSearch {
	formIds?: string;
}

export const Route = createFileRoute("/admin/reports")({
	validateSearch: (search: Record<string, unknown>): ReportsSearch => {
		const raw = typeof search.formIds === "string" ? search.formIds.trim() : "";
		return raw ? { formIds: raw } : {};
	},
	component: AdminReportsPage,
});

const STATUS_LABELS: Record<IssueStatus, string> = {
	rectified: "完全整改",
	partial: "部分整改",
	pending: "待整改",
	rejected: "已驳回",
};

function emptyCounts(): Record<IssueStatus, number> {
	return { rectified: 0, partial: 0, pending: 0, rejected: 0 };
}

/**
 * 跨表单全局「每日进度与导出」页面（对齐 UED Reports.dc.html）：
 * 顶栏提供导出进度报表与右侧打包抽屉入口；正文直接展示表单范围筛选、区间排版汇总、四类图表与六维明细表。
 */
function AdminReportsPage() {
	const { formIds: formIdsParam } = Route.useSearch();
	const navigate = useNavigate();
	const { data: allForms = [] } = useAdminForms("", "");

	const selectedFormIds = useMemo(
		() =>
			formIdsParam
				? formIdsParam
						.split(",")
						.map((s) => s.trim())
						.filter(Boolean)
				: [],
		[formIdsParam],
	);

	const [from, setFrom] = useState(() => offsetLocalISODate(-13));
	const [to, setTo] = useState(() => offsetLocalISODate(0));
	const [exportOpen, setExportOpen] = useState(false);

	const dailyQuery = useGlobalDailyProgress(selectedFormIds, from, to);
	const { data: exportJobs = [], isLoading: exportsLoading } = useGlobalExports();
	const createGlobalExport = useCreateGlobalExport();
	const autoDownloadJobId = useRef<string | null>(null);

	useEffect(() => {
		if (!autoDownloadJobId.current) return;
		const matched = exportJobs.find((j) => j.id === autoDownloadJobId.current);
		if (!matched) return;
		if (matched.status === "completed" && matched.download_url) {
			autoDownloadJobId.current = null;
			toast.success("全部表单数据包已生成，正在开始下载");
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
	}, [exportJobs]);

	const setSelectedFormIds = (next: string[]) => {
		void navigate({
			to: "/admin/reports",
			search: next.length > 0 ? { formIds: next.join(",") } : {},
			replace: true,
		});
	};

	const toggleFormId = (id: string) => {
		if (selectedFormIds.includes(id)) {
			setSelectedFormIds(selectedFormIds.filter((x) => x !== id));
		} else {
			setSelectedFormIds([...selectedFormIds, id]);
		}
	};

	const dailyExportUrl = useMemo(
		() => getGlobalDailyExportUrl(selectedFormIds, from, to),
		[selectedFormIds, from, to],
	);

	const { assigneeOptions, unassignedCounts, unassignedCount, nameByAssigneeId } = useMemo(() => {
		const summaries = dailyQuery.data?.assignee_summaries ?? [];
		const grouped = new Map<string, ExportDrawerAssigneeOption>();
		const idToName = new Map<string, string>();
		const unCounts = emptyCounts();
		let unFromRows = 0;

		for (const row of summaries) {
			if (row.assignee_id === null) {
				unCounts.rectified += row.progress.rectified;
				unCounts.partial += row.progress.partial;
				unCounts.pending += row.progress.pending;
				unCounts.rejected += row.progress.rejected;
				unFromRows += row.progress.total;
				continue;
			}
			const displayName = row.assignee_label
				? `${row.assignee_name} · ${row.assignee_label}`
				: row.assignee_name;
			idToName.set(row.assignee_id, row.assignee_name);
			const key = `${row.assignee_name}\u0000${row.assignee_label}`;
			const existing = grouped.get(key);
			if (existing) {
				if (!existing.assigneeIds.includes(row.assignee_id)) {
					existing.assigneeIds.push(row.assignee_id);
				}
				existing.counts.rectified += row.progress.rectified;
				existing.counts.partial += row.progress.partial;
				existing.counts.pending += row.progress.pending;
				existing.counts.rejected += row.progress.rejected;
			} else {
				grouped.set(key, {
					key,
					name: displayName,
					assigneeIds: [row.assignee_id],
					counts: {
						rectified: row.progress.rectified,
						partial: row.progress.partial,
						pending: row.progress.pending,
						rejected: row.progress.rejected,
					},
				});
			}
		}

		const resolvedUnassigned = dailyQuery.data?.unassigned_count ?? unFromRows;
		if (unFromRows === 0 && resolvedUnassigned > 0) {
			unCounts.pending = resolvedUnassigned;
		}

		return {
			assigneeOptions: [...grouped.values()],
			unassignedCounts: unCounts,
			unassignedCount: resolvedUnassigned,
			nameByAssigneeId: idToName,
		};
	}, [dailyQuery.data]);

	const formTitleById = useMemo(() => new Map(allForms.map((f) => [f.id, f.title])), [allForms]);

	const scopeHighlightRef = useListHighlight<HTMLDivElement>();

	const scopeControl =
		allForms.length > 0 ? (
			<DialogTrigger>
				<AriaButton className="inline-flex h-9 w-[144px] items-center justify-between gap-2 rounded-[10px] bg-paper-2 px-3 font-medium text-ink-2 outline-none transition-colors hover:bg-mist hover:text-foreground focus-visible:shadow-[inset_0_0_0_1.5px_var(--focus)]">
					<FileText className="size-4 shrink-0 text-muted" />
					<span className="min-w-0 flex-1 truncate text-left">
						{selectedFormIds.length ? `${selectedFormIds.length} 个表单` : "全部表单"}
					</span>
					<ChevronDown className="size-3.5 shrink-0" />
				</AriaButton>
				<Popover placement="bottom start" offset={6} className="lg-popover w-[308px]">
					<Dialog aria-label="统计哪些表单" className="outline-none">
						<div className="flex items-center justify-between px-2.5 py-1.5 text-[12.5px] text-muted">
							统计哪些表单
							<button
								type="button"
								onClick={() => setSelectedFormIds([])}
								className="rounded-md px-1.5 py-0.5 font-medium text-brand hover:bg-brand-soft"
							>
								全部
							</button>
						</div>
						<ScrollArea
							className="max-h-[320px]"
							viewportRef={scopeHighlightRef}
							viewportProps={{ className: "lg-hl p-0 [--hl-radius:9px]" }}
							aria-label="表单范围列表"
						>
							{allForms.map((f) => {
								const on =
									selectedFormIds.length === 0 || selectedFormIds.includes(f.id);
								const explicitSelected = selectedFormIds.includes(f.id);
								return (
									<button
										key={f.id}
										type="button"
										role="checkbox"
										aria-checked={explicitSelected}
										onClick={() => toggleFormId(f.id)}
										{...LIST_HIGHLIGHT_ITEM}
										className="flex h-10 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-left text-ink-2 hover:text-foreground"
									>
										<span
											className={cn(
												"flex size-[18px] shrink-0 items-center justify-center rounded-md text-white transition-colors",
												explicitSelected
													? "bg-brand"
													: "bg-white shadow-[inset_0_0_0_1.5px_#b8c0cc]",
											)}
										>
											{explicitSelected && (
												<Check className="size-3" strokeWidth={3.5} />
											)}
										</span>
										<span
											className={cn(
												"min-w-0 flex-1 truncate",
												!on && "text-muted",
											)}
										>
											{f.title}
										</span>
										<FormStatusBadge status={f.status} />
									</button>
								);
							})}
						</ScrollArea>
					</Dialog>
				</Popover>
			</DialogTrigger>
		) : null;

	const startExport = async (payload: ExportSubmitPayload, overrideFormIds?: string[]) => {
		const formIds =
			overrideFormIds ?? (selectedFormIds.length > 0 ? selectedFormIds : undefined);
		try {
			const job = await createGlobalExport.mutateAsync({
				form_ids: formIds,
				...payload,
			});
			autoDownloadJobId.current = job.id;
			toast.info("正在后台打包全部表单 Excel 与高清照片，完成后自动下载…");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "创建全量导出任务失败");
		}
	};

	const retryJob = async (job: ExportJobDTO) => {
		await startExport(
			{
				assignee_ids: job.filter.assignee_ids?.length ? job.filter.assignee_ids : undefined,
				include_unassigned: job.filter.include_unassigned || undefined,
				unassigned_only: job.filter.unassigned_only || undefined,
				statuses: job.filter.statuses?.length
					? job.filter.statuses
					: ["rectified", "partial", "pending", "rejected"],
				from: job.filter.from || undefined,
				to: job.filter.to || undefined,
			},
			job.filter.form_ids?.length ? job.filter.form_ids : undefined,
		);
	};

	const formatJobTitle = (job: ExportJobDTO): string => {
		const parts: string[] = [];
		const fids = job.filter.form_ids ?? [];
		if (fids.length === 1) {
			parts.push(formTitleById.get(fids[0]) ?? "1 个表单");
		} else if (fids.length > 1) {
			parts.push(`${fids.length} 个表单`);
		} else {
			parts.push("全部表单");
		}

		const aids = job.filter.assignee_ids ?? [];
		if (job.filter.unassigned_only) {
			parts.push("仅未指派");
		} else if (aids.length > 0) {
			const uniqueNames = [
				...new Set(aids.map((id) => nameByAssigneeId.get(id)).filter(Boolean)),
			];
			if (uniqueNames.length === 1 && !job.filter.include_unassigned) {
				parts.push(uniqueNames[0] as string);
			} else {
				const count = uniqueNames.length || aids.length;
				parts.push(`${count} 位责任人${job.filter.include_unassigned ? " + 未指派" : ""}`);
			}
		} else {
			parts.push("全部责任人");
		}

		if (job.filter.statuses?.length && job.filter.statuses.length < 4) {
			parts.push(job.filter.statuses.map((s) => STATUS_LABELS[s] ?? s).join(" / "));
		} else {
			parts.push("全部状态");
		}
		return parts.join(" · ");
	};

	const scopeLabel =
		selectedFormIds.length > 0 ? `已选 ${selectedFormIds.length} 个表单` : undefined;

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="shrink-0 border-b border-line bg-white px-4 py-4 md:px-7">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="min-w-0">
						<h1 className="font-display text-[20px] leading-tight font-semibold text-foreground md:text-[22px]">
							报表与导出
						</h1>
						<p className="mt-1 text-[13px] text-muted">
							区间内按问题去重统计，同一个问题多次提交只算一次
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<a
							href={dailyExportUrl}
							className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-[13px] font-medium text-ink-2 transition-colors hover:bg-paper hover:text-foreground"
						>
							<FileSpreadsheet className="size-4" />
							导出进度报表
						</a>
						<button
							type="button"
							onClick={() => setExportOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-brand-deep active:scale-[0.98]"
						>
							<FileOutput className="size-4" />
							导出明细与照片
						</button>
					</div>
				</div>
			</header>

			<ScrollArea
				className="flex-1"
				viewportClassName="px-5 pt-5 pb-12 md:px-9"
				aria-label="每日进度"
			>
				<DailyProgressSection
					from={from}
					to={to}
					onRangeChange={(nextFrom, nextTo) => {
						setFrom(nextFrom);
						setTo(nextTo);
					}}
					report={dailyQuery.data}
					isLoading={dailyQuery.isLoading}
					error={dailyQuery.error instanceof Error ? dailyQuery.error : null}
					exportUrl={dailyExportUrl}
					scopeControl={scopeControl}
					includeFormBreakdown
				/>
			</ScrollArea>

			<ExportDrawer
				open={exportOpen}
				onClose={() => setExportOpen(false)}
				scopeLabel={scopeLabel}
				assignees={assigneeOptions}
				unassignedCount={unassignedCount}
				unassignedCounts={unassignedCounts}
				from={from}
				to={to}
				jobs={exportJobs}
				jobsLoading={exportsLoading}
				isSubmitting={createGlobalExport.isPending}
				onStartExport={(payload) => startExport(payload)}
				onRetryJob={retryJob}
				formatJobTitle={formatJobTitle}
			/>
		</div>
	);
}

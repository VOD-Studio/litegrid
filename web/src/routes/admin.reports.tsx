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
import { cn } from "@shared/lib/cn";
import { formatBytes, formatDateTime, offsetLocalISODate } from "@shared/lib/date";
import { LIST_HIGHLIGHT_ITEM, useListHighlight } from "@shared/ui/ListHighlight";
import { LoadingRegion, SkeletonRows } from "@shared/ui/Loading";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Segmented } from "@shared/ui/Segmented";
import { Sheet } from "@shared/ui/Sheet";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Check, ChevronDown, Download, FileSpreadsheet, FileText, Package, X } from "lucide-react";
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

const STATUS_DEFS: Array<{ key: IssueStatus; label: string; dot: string }> = [
	{ key: "rectified", label: "完全整改", dot: "#23855a" },
	{ key: "partial", label: "部分整改", dot: "#c48a0a" },
	{ key: "pending", label: "待整改", dot: "#8a93a3" },
	{ key: "rejected", label: "已驳回", dot: "#c8372d" },
];

const STATUS_LABELS: Record<IssueStatus, string> = {
	rectified: "完全整改",
	partial: "部分整改",
	pending: "待整改",
	rejected: "已驳回",
};

function formatShortDate(iso: string) {
	const parts = iso.split("-");
	if (parts.length !== 3) return iso;
	return `${Number(parts[1])}/${Number(parts[2])}`;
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

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="shrink-0 px-5 pt-7 pb-0 md:px-9">
				<div className="flex flex-wrap items-end justify-between gap-4">
					<div>
						<h1 className="font-display text-[26px] leading-tight font-semibold">
							每日进度
						</h1>
						<p className="mt-1.5 text-sm text-muted">
							区间内按问题去重统计，同一个问题多次提交只算一次
						</p>
					</div>
					<div className="flex items-center gap-2">
						<a
							href={dailyExportUrl}
							className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-paper-2 px-3.5 font-medium text-ink-2 transition-colors hover:bg-mist hover:text-foreground"
						>
							<FileSpreadsheet className="size-4" />
							导出进度报表
						</a>
						<button
							type="button"
							onClick={() => setExportOpen(true)}
							className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-brand px-4 font-medium text-white transition-colors hover:bg-brand-deep active:scale-[0.97]"
						>
							<Package className="size-4" />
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

			<GlobalExportDrawer
				open={exportOpen}
				onClose={() => setExportOpen(false)}
				selectedFormIds={selectedFormIds}
				from={from}
				to={to}
				overallTotal={dailyQuery.data?.overall.total ?? 0}
				jobs={exportJobs}
				jobsLoading={exportsLoading}
				isSubmitting={createGlobalExport.isPending}
				onStartExport={async (payload) => {
					try {
						const job = await createGlobalExport.mutateAsync(payload);
						autoDownloadJobId.current = job.id;
						toast.info("正在后台打包全部表单 Excel 与高清照片，完成后自动下载…");
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "创建全量导出任务失败");
					}
				}}
			/>
		</div>
	);
}

interface GlobalExportDrawerProps {
	open: boolean;
	onClose: () => void;
	selectedFormIds: string[];
	from: string;
	to: string;
	overallTotal: number;
	jobs: ExportJobDTO[];
	jobsLoading: boolean;
	isSubmitting: boolean;
	onStartExport: (payload: {
		form_ids?: string[];
		statuses: IssueStatus[];
		from?: string;
		to?: string;
	}) => Promise<void>;
}

/** 右侧打包照片与明细抽屉（对齐 UED Reports.dc.html 导出抽屉）。 */
function GlobalExportDrawer({
	open,
	onClose,
	selectedFormIds,
	from,
	to,
	overallTotal,
	jobs,
	jobsLoading,
	isSubmitting,
	onStartExport,
}: GlobalExportDrawerProps) {
	const [selectedStatuses, setSelectedStatuses] = useState<IssueStatus[]>([
		"rectified",
		"partial",
		"pending",
		"rejected",
	]);
	const [timeScope, setTimeScope] = useState<"range" | "all">("range");

	const toggleStatus = (key: IssueStatus) => {
		setSelectedStatuses((prev) =>
			prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
		);
	};

	const rangeShort = `${formatShortDate(from)}–${formatShortDate(to)}`;
	const scopeLabel =
		selectedFormIds.length > 0 ? `已选 ${selectedFormIds.length} 个表单` : "全部表单";

	const handleStart = async () => {
		if (selectedStatuses.length === 0) {
			toast.error("请至少选择一种问题状态");
			return;
		}
		await onStartExport({
			form_ids: selectedFormIds.length > 0 ? selectedFormIds : undefined,
			statuses: selectedStatuses,
			from: timeScope === "range" ? from : undefined,
			to: timeScope === "range" ? to : undefined,
		});
	};

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel="打包照片与明细"
			side="right"
			className="w-[min(460px,calc(100vw-20px))]"
		>
			<div className="flex shrink-0 items-start gap-3 px-6 pt-5 pb-2">
				<div className="min-w-0 flex-1">
					<h2 className="font-display text-[21px] font-semibold">打包照片与明细</h2>
					<p className="mt-1 text-[13px] leading-relaxed text-muted">
						生成 ZIP：Excel 汇总与明细（内嵌缩略图）+ 按人分好的原图、整改照片文件夹
					</p>
				</div>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-8 shrink-0 items-center justify-center rounded-full bg-mist text-muted transition-colors hover:bg-mist-2 hover:text-foreground"
				>
					<X className="size-4" />
				</button>
			</div>

			<ScrollArea
				className="flex-1"
				fadeColor="var(--background)"
				viewportClassName="px-6 pt-2 pb-6"
				aria-label="导出配置"
			>
				<div className="flex items-center justify-between rounded-[14px] bg-white px-4 py-3 text-sm shadow-[0_1px_2px_rgba(15,27,45,0.05)]">
					<span className="text-muted">表单范围</span>
					<span className="font-medium text-foreground">{scopeLabel}</span>
				</div>

				<div className="mt-5 font-medium">问题状态</div>
				<div className="mt-2.5 flex flex-wrap gap-1.5">
					{STATUS_DEFS.map((st) => {
						const on = selectedStatuses.includes(st.key);
						return (
							<button
								key={st.key}
								type="button"
								aria-pressed={on}
								onClick={() => toggleStatus(st.key)}
								className={cn(
									"inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors",
									on
										? "bg-ink text-paper"
										: "bg-white text-ink-2 shadow-[0_1px_2px_rgba(15,27,45,0.06)] hover:text-foreground",
								)}
							>
								<span
									className="size-2 rounded-full"
									style={{ backgroundColor: on ? "#f5f7fa" : st.dot }}
								/>
								{st.label}
							</button>
						);
					})}
				</div>

				<div className="mt-5 font-medium">每日表时间区间</div>
				<div className="mt-2.5">
					<Segmented
						ariaLabel="导出时间区间"
						size="sm"
						fill
						value={timeScope}
						onChange={setTimeScope}
						options={[
							{ value: "range", label: `跟随报表：${rangeShort}` },
							{ value: "all", label: "全部时间" },
						]}
					/>
				</div>

				<div className="mt-5 rounded-[14px] bg-brand-soft px-4 py-3.5 text-[13.5px] leading-relaxed text-brand-deep">
					{scopeLabel} · 已选 <b className="num">{selectedStatuses.length}</b> 种状态
					{overallTotal > 0 && (
						<>
							（当前共 <b className="num">{overallTotal}</b> 题）
						</>
					)}
				</div>

				<button
					type="button"
					disabled={isSubmitting || selectedStatuses.length === 0}
					onClick={() => void handleStart()}
					className="mt-3 flex h-[46px] w-full items-center justify-center rounded-[10px] bg-brand text-[15px] font-medium text-white transition-colors hover:bg-brand-deep disabled:bg-mist-2 disabled:text-[#8792a2]"
				>
					{isSubmitting ? "正在提交…" : "开始打包"}
				</button>

				<div className="mt-7 flex items-center justify-between">
					<span className="font-medium">最近的导出</span>
					<span className="text-[12.5px] text-muted">保留 24 小时</span>
				</div>

				<div className="mt-2.5 flex flex-col gap-2">
					{jobsLoading ? (
						<LoadingRegion label="正在加载导出记录">
							<SkeletonRows count={2} rowClassName="h-14" />
						</LoadingRegion>
					) : jobs.length === 0 ? (
						<div className="rounded-[14px] bg-white px-4 py-6 text-center text-xs text-muted">
							暂无导出记录，点击上方「开始打包」即可生成
						</div>
					) : (
						jobs.slice(0, 10).map((job) => {
							const running = job.status === "running" || job.status === "queued";
							const pct =
								job.total_items > 0
									? Math.min(
											99,
											Math.round(
												(job.processed_items * 100) / job.total_items,
											),
										)
									: 0;
							const scopeTitle = [
								job.filter.form_ids?.length
									? `${job.filter.form_ids.length} 个表单`
									: "全部表单",
								job.filter.statuses?.length
									? job.filter.statuses
											.map((s) => STATUS_LABELS[s] ?? s)
											.join(" / ")
									: "全部状态",
							].join(" · ");
							const sub =
								job.status === "running"
									? `正在打包 · ${job.processed_items}/${job.total_items}`
									: job.status === "queued"
										? "排队中…"
										: job.status === "failed"
											? job.error_message || "导出失败"
											: [
													job.archive_size_bytes > 0
														? formatBytes(job.archive_size_bytes)
														: null,
													formatDateTime(job.created_at),
												]
													.filter(Boolean)
													.join(" · ");
							return (
								<div
									key={job.id}
									className="rounded-[14px] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,27,45,0.05)]"
								>
									<div className="flex items-start gap-2.5">
										<div className="min-w-0 flex-1">
											<div className="truncate text-[13.5px] font-medium text-foreground">
												{scopeTitle}
											</div>
											<div
												className={cn(
													"num mt-0.5 text-[12.5px]",
													job.status === "failed"
														? "text-st-rej-fg"
														: "text-muted",
												)}
											>
												{sub}
											</div>
										</div>
										{job.downloadable && job.download_url ? (
											<a
												href={job.download_url}
												className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] bg-paper-2 px-3 text-[13px] font-medium text-ink-2 transition-colors hover:bg-mist hover:text-foreground"
											>
												<Download className="size-3.5" />
												下载
											</a>
										) : job.status === "completed" ? (
											<span className="shrink-0 text-xs text-muted">
												已过期
											</span>
										) : null}
									</div>
									{running && (
										<div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-mist">
											<div
												className={cn(
													"h-full rounded-full bg-brand transition-[width] duration-300",
													job.status === "queued" &&
														"lg-indeterminate relative w-[30%]",
												)}
												style={
													job.status === "running"
														? { width: `${pct}%` }
														: undefined
												}
											/>
										</div>
									)}
								</div>
							);
						})
					)}
				</div>
			</ScrollArea>
		</Sheet>
	);
}

import type { IssueStatus } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import {
	getGlobalDailyExportUrl,
	useAdminForms,
	useCreateGlobalExport,
	useGlobalDailyProgress,
	useGlobalExports,
} from "@features/admin-forms/api/forms-api";
import { DailyProgressSection } from "@features/admin-forms/ui/DailyProgressSection";
import { Button, Card, Checkbox, Chip, Label, ProgressBar, Spinner } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { formatBytes, formatDateTime, offsetLocalISODate } from "@shared/lib/date";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Download, FolderArchive } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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

/** 跨表单全局「每日进度与导出」页面。 */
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

	const [includeRectified, setIncludeRectified] = useState(true);
	const [includePartial, setIncludePartial] = useState(true);
	const [includePending, setIncludePending] = useState(true);
	const [includeRejected, setIncludeRejected] = useState(true);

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

	const selectedStatuses = useMemo<IssueStatus[]>(() => {
		const list: IssueStatus[] = [];
		if (includeRectified) list.push("rectified");
		if (includePartial) list.push("partial");
		if (includePending) list.push("pending");
		if (includeRejected) list.push("rejected");
		return list;
	}, [includeRectified, includePartial, includePending, includeRejected]);

	const overall = dailyQuery.data?.overall;
	const unassignedCount = dailyQuery.data?.unassigned_count ?? 0;

	const dailyExportUrl = useMemo(
		() => getGlobalDailyExportUrl(selectedFormIds, from, to),
		[selectedFormIds, from, to],
	);

	const handleStartGlobalExport = async () => {
		if (selectedStatuses.length === 0) {
			toast.error("请至少勾选一种问题状态");
			return;
		}
		try {
			const job = await createGlobalExport.mutateAsync({
				form_ids: selectedFormIds.length > 0 ? selectedFormIds : undefined,
				statuses: selectedStatuses,
				from,
				to,
			});
			autoDownloadJobId.current = job.id;
			toast.info("正在后台打包全部表单 Excel 与高清照片，完成后自动下载…");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "创建全量导出任务失败");
		}
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="shrink-0 border-b border-border px-5 pt-6 pb-4 md:px-8">
				<div className="space-y-1">
					<h1 className="text-xl font-semibold tracking-tight text-foreground">
						每日进度与导出
					</h1>
					<p className="text-xs text-muted">
						跨表单统计每天新增与完成进度，一键下载每日工作进度表（.xlsx）或打包导出全部表单数据与高清照片（.zip）。
					</p>
				</div>

				{/* 表单范围筛选 */}
				{allForms.length > 0 && (
					<div className="mt-4 flex flex-wrap items-center gap-1.5">
						<span className="mr-1 text-xs font-medium text-muted">统计范围：</span>
						<button
							type="button"
							onClick={() => setSelectedFormIds([])}
							className={cn(
								"rounded-full border px-3 py-1 text-xs font-medium transition",
								selectedFormIds.length === 0
									? "border-zinc-900 bg-zinc-900 text-white"
									: "border-border bg-white text-zinc-600 hover:bg-surface-secondary",
							)}
						>
							全部表单（{allForms.length}）
						</button>
						{allForms.map((f) => {
							const active = selectedFormIds.includes(f.id);
							return (
								<button
									key={f.id}
									type="button"
									onClick={() => toggleFormId(f.id)}
									className={cn(
										"inline-flex max-w-[220px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition",
										active
											? "border-accent bg-accent/10 font-medium text-accent"
											: "border-border bg-white text-zinc-600 hover:bg-surface-secondary",
									)}
								>
									<span className="truncate">{f.title}</span>
									<FormStatusBadge status={f.status} className="scale-90" />
								</button>
							);
						})}
					</div>
				)}
			</header>

			<div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 md:px-8">
				{/* 当前总体进度 KPI */}
				<div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
					<Card variant="secondary" className="p-4">
						<p className="text-xs text-muted">问题总数</p>
						<p className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
							{overall?.total ?? 0}
						</p>
						<p className="mt-1 text-[11px] text-muted">
							{selectedFormIds.length > 0
								? `已选 ${selectedFormIds.length} 个表单`
								: `覆盖 ${allForms.length} 个表单`}
						</p>
					</Card>

					<Card variant="secondary" className="p-4">
						<p className="text-xs text-muted">完全整改 / 完成率</p>
						<div className="mt-1 flex items-baseline gap-2">
							<span className="text-2xl font-semibold text-emerald-600 tabular-nums">
								{overall?.rectified ?? 0}
							</span>
							<span className="text-xs font-medium text-muted tabular-nums">
								{overall?.completion_rate ?? 0}%
							</span>
						</div>
						<ProgressBar
							aria-label="总体完成率"
							value={overall?.completion_rate ?? 0}
							size="sm"
							color={overall?.completion_rate === 100 ? "success" : "accent"}
							className="mt-2"
						>
							<ProgressBar.Track>
								<ProgressBar.Fill />
							</ProgressBar.Track>
						</ProgressBar>
					</Card>

					<Card variant="secondary" className="p-4">
						<p className="text-xs text-muted">部分整改</p>
						<p className="mt-1 text-2xl font-semibold text-accent tabular-nums">
							{overall?.partial ?? 0}
						</p>
						<p className="mt-1 text-[11px] text-muted">不计入完成率分子</p>
					</Card>

					<Card variant="secondary" className="p-4">
						<p className="text-xs text-muted">待整改 / 已驳回</p>
						<p className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
							{overall?.pending ?? 0}
							{(overall?.rejected ?? 0) > 0 && (
								<span className="ml-1.5 text-sm font-medium text-danger">
									· 驳回 {overall?.rejected}
								</span>
							)}
						</p>
						<p className="mt-1 text-[11px] text-muted">尚未完成闭环</p>
					</Card>

					<Card variant="secondary" className="col-span-2 p-4 lg:col-span-1">
						<p className="text-xs text-muted">暂未指派（待认领）</p>
						<p className="mt-1 text-2xl font-semibold text-warning tabular-nums">
							{unassignedCount}
						</p>
						<p className="mt-1 text-[11px] text-muted">可在分享页或后台认领指派</p>
					</Card>
				</div>

				{/* 每日完成进度趋势 + 明细 + Excel 导出 */}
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
					includeFormBreakdown
				/>

				{/* 导出全部表单数据（ZIP） */}
				<Card className="p-5">
					<div className="space-y-4">
						<div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
							<div className="space-y-1">
								<div className="flex items-center gap-2">
									<FolderArchive className="size-4 text-accent" />
									<h2 className="text-sm font-semibold text-foreground">
										导出全部表单数据（ZIP）
									</h2>
									<Chip size="sm" variant="soft" color="accent">
										{selectedFormIds.length > 0
											? `已选 ${selectedFormIds.length} 个表单`
											: "全部表单"}
									</Chip>
								</div>
								<p className="text-xs text-muted">
									内含 7
									工作表「全部表单数据汇总.xlsx」（表单总览、按人进度汇总[含 4
									项占比与合计]、全部问题明细[动态展开全部原图/整改图缩略图]、每日进度汇总、按责任人每日进度、责任人×日期矩阵、图表总览）与按「表单/负责人（或未指派）/完整问题标题」归档的高清原图与整改照片，保留
									24 小时。
								</p>
							</div>

							<Button
								size="sm"
								variant="primary"
								onPress={() => void handleStartGlobalExport()}
								isDisabled={
									createGlobalExport.isPending || selectedStatuses.length === 0
								}
								className="shrink-0"
							>
								<FolderArchive className="size-4" />
								{createGlobalExport.isPending ? "正在提交…" : "生成全量导出包"}
							</Button>
						</div>

						<div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-surface-secondary/50 px-3.5 py-2.5">
							<span className="text-xs font-medium text-muted">包含问题状态：</span>
							<Checkbox isSelected={includeRectified} onChange={setIncludeRectified}>
								<Checkbox.Content className="flex items-center gap-1.5">
									<Checkbox.Control>
										<Checkbox.Indicator />
									</Checkbox.Control>
									<Label className="text-xs font-normal">完全整改</Label>
								</Checkbox.Content>
							</Checkbox>
							<Checkbox isSelected={includePartial} onChange={setIncludePartial}>
								<Checkbox.Content className="flex items-center gap-1.5">
									<Checkbox.Control>
										<Checkbox.Indicator />
									</Checkbox.Control>
									<Label className="text-xs font-normal">部分整改</Label>
								</Checkbox.Content>
							</Checkbox>
							<Checkbox isSelected={includePending} onChange={setIncludePending}>
								<Checkbox.Content className="flex items-center gap-1.5">
									<Checkbox.Control>
										<Checkbox.Indicator />
									</Checkbox.Control>
									<Label className="text-xs font-normal">待整改</Label>
								</Checkbox.Content>
							</Checkbox>
							<Checkbox isSelected={includeRejected} onChange={setIncludeRejected}>
								<Checkbox.Content className="flex items-center gap-1.5">
									<Checkbox.Control>
										<Checkbox.Indicator />
									</Checkbox.Control>
									<Label className="text-xs font-normal">已驳回</Label>
								</Checkbox.Content>
							</Checkbox>
							<span className="ml-auto text-[11px] text-muted tabular-nums">
								内嵌每日进度区间：{from} ~ {to}
							</span>
						</div>

						{/* 历史全局导出任务 */}
						<div className="space-y-2">
							<p className="text-xs font-medium text-muted">最近全量导出记录</p>
							{exportsLoading ? (
								<div className="flex items-center gap-2 py-4 text-xs text-muted">
									<Spinner size="sm" />
									加载导出记录…
								</div>
							) : exportJobs.length === 0 ? (
								<div className="rounded-xl border border-dashed border-border py-6 text-center text-xs text-muted">
									暂无全量导出记录，点击右上角按钮即可打包生成
								</div>
							) : (
								<div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
									{exportJobs.slice(0, 10).map((job) => (
										<div
											key={job.id}
											className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
										>
											<div className="space-y-0.5">
												<div className="flex flex-wrap items-center gap-2">
													<Chip
														size="sm"
														variant="soft"
														color={
															job.status === "completed"
																? "success"
																: job.status === "failed"
																	? "danger"
																	: "accent"
														}
													>
														{job.status === "completed"
															? "已完成"
															: job.status === "failed"
																? "失败"
																: job.status === "running"
																	? `打包中 ${job.processed_items}/${job.total_items}`
																	: "排队中"}
													</Chip>
													<span className="text-muted tabular-nums">
														{formatDateTime(job.created_at)}
													</span>
													{job.archive_size_bytes > 0 && (
														<span className="font-medium text-foreground tabular-nums">
															{formatBytes(job.archive_size_bytes)}
														</span>
													)}
												</div>
												<p className="text-[11px] text-muted">
													{job.filter.form_ids?.length
														? `指定 ${job.filter.form_ids.length} 个表单`
														: "全部表单"}
													{job.filter.statuses?.length
														? ` · ${job.filter.statuses.map((s) => STATUS_LABELS[s] ?? s).join(" / ")}`
														: " · 全部状态"}
													{job.filter.from && job.filter.to
														? ` · 每日表 ${job.filter.from} ~ ${job.filter.to}`
														: ""}
												</p>
												{job.error_message && (
													<p className="text-[11px] text-danger">
														{job.error_message}
													</p>
												)}
											</div>

											<div>
												{job.downloadable && job.download_url ? (
													<a
														href={job.download_url}
														className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-foreground transition hover:opacity-90"
													>
														<Download className="size-3.5" />
														下载 ZIP
													</a>
												) : job.status === "completed" ? (
													<span className="text-[11px] text-muted">
														已过期
													</span>
												) : job.status === "running" ||
													job.status === "queued" ? (
													<Spinner size="sm" />
												) : null}
											</div>
										</div>
									))}
								</div>
							)}
						</div>
					</div>
				</Card>
			</div>
		</div>
	);
}

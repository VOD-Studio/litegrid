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
import { Button, Card, Checkbox, Chip, Label, Spinner } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { formatBytes, formatDateTime, offsetLocalISODate } from "@shared/lib/date";
import { LoadingRegion, SkeletonRows } from "@shared/ui/Loading";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Check, ChevronDown, Download, FolderArchive } from "lucide-react";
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
			<header className="shrink-0 px-5 pt-7 pb-2 md:px-10">
				<div className="flex flex-wrap items-end justify-between gap-4">
					<div>
						<h1 className="font-display text-[30px] leading-tight font-semibold">
							每日进度与导出
						</h1>
						<p className="mt-2 text-muted">
							区间内按问题去重统计，同一个问题多次提交只算一次
						</p>
					</div>
					{allForms.length > 0 && (
						<DialogTrigger>
							<AriaButton className="inline-flex h-9 w-[150px] items-center justify-between gap-2 rounded-[10px] bg-paper-2 px-3 font-medium text-ink-2 outline-none hover:bg-mist">
								<span className="truncate">
									{selectedFormIds.length
										? `${selectedFormIds.length} 个表单`
										: "全部表单"}
								</span>
								<ChevronDown className="size-3.5 shrink-0" />
							</AriaButton>
							<Popover
								placement="bottom end"
								offset={6}
								className="lg-popover w-[320px]"
							>
								<Dialog aria-label="统计哪些表单" className="outline-none">
									<div className="flex items-center justify-between px-2.5 py-1.5 text-[12.5px] text-muted">
										统计哪些表单
										<button
											type="button"
											onClick={() => setSelectedFormIds([])}
											className="font-medium text-brand"
										>
											全部
										</button>
									</div>
									<div className="max-h-[320px] overflow-y-auto">
										{allForms.map((f) => {
											const on = selectedFormIds.includes(f.id);
											return (
												<button
													key={f.id}
													type="button"
													role="checkbox"
													aria-checked={on}
													onClick={() => toggleFormId(f.id)}
													className="flex h-10 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-left text-ink-2 hover:bg-paper-2"
												>
													<span
														className={cn(
															"flex size-[18px] shrink-0 items-center justify-center rounded-md text-white",
															on
																? "bg-brand"
																: "shadow-[inset_0_0_0_1.5px_#b8c0cc]",
														)}
													>
														{on && (
															<Check
																className="size-3"
																strokeWidth={3.5}
															/>
														)}
													</span>
													<span className="min-w-0 flex-1 truncate">
														{f.title}
													</span>
													<FormStatusBadge status={f.status} />
												</button>
											);
										})}
									</div>
								</Dialog>
							</Popover>
						</DialogTrigger>
					)}
				</div>
			</header>

			<div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 pt-4 pb-12 md:px-10">
				{/* 当前整体状态：排版而非卡片，固定列宽避免数字位数变化时抖动 */}
				<div className="flex flex-wrap items-end gap-x-11 gap-y-5">
					{(
						[
							["问题总数", overall?.total ?? 0, undefined],
							["完全整改", overall?.rectified ?? 0, "var(--st-ok-fg)"],
							["部分整改", overall?.partial ?? 0, "var(--st-part-fg)"],
							["待整改", overall?.pending ?? 0, undefined],
							[
								"已驳回",
								overall?.rejected ?? 0,
								(overall?.rejected ?? 0) > 0 ? "var(--st-rej-fg)" : undefined,
							],
							["待认领", unassignedCount, undefined],
						] as const
					).map(([label, value, color]) => (
						<div key={label} className="w-[92px]">
							<div className="text-[13px] text-muted">{label}</div>
							<div
								className="num mt-1 text-[36px] leading-none font-medium"
								style={{ color }}
							>
								{value}
							</div>
						</div>
					))}
					<div className="ml-auto text-right">
						<div className="text-[13px] text-muted">当前整体完成</div>
						<div className="num mt-1 text-[36px] leading-none font-medium text-brand">
							{overall?.completion_rate ?? 0}
							<span className="text-xl">%</span>
						</div>
					</div>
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

						<div className="flex flex-wrap items-center gap-4 rounded-xl bg-surface-secondary/50 px-3.5 py-2.5">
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
								<LoadingRegion label="正在加载导出记录">
									<SkeletonRows count={2} rowClassName="h-12" />
								</LoadingRegion>
							) : exportJobs.length === 0 ? (
								<div className="rounded-xl border border-dashed border-border py-6 text-center text-xs text-muted">
									暂无全量导出记录，点击右上角按钮即可打包生成
								</div>
							) : (
								<div className="divide-y divide-border overflow-hidden rounded-xl">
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

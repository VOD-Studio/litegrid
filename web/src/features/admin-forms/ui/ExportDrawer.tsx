import type { ExportJobDTO, IssueStatus } from "@entities/form/model/types";
import { cn } from "@shared/lib/cn";
import { formatBytes, formatDateTime } from "@shared/lib/date";
import { LoadingRegion, SkeletonRows } from "@shared/ui/Loading";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Segmented } from "@shared/ui/Segmented";
import { Sheet } from "@shared/ui/Sheet";
import { SwitchRow } from "@shared/ui/SwitchRow";
import { Download, FileSpreadsheet, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

/** 导出抽屉内的责任人筛选选项（单表单按 ID、跨表单按姓名聚合多个表单 ID）。 */
export interface ExportDrawerAssigneeOption {
	key: string;
	name: string;
	assigneeIds: string[];
	counts: Record<IssueStatus, number>;
	photoCounts?: Record<IssueStatus, number>;
}

/** 提交导出任务的标准筛选载荷。 */
export interface ExportSubmitPayload {
	assignee_ids?: string[];
	include_unassigned?: boolean;
	unassigned_only?: boolean;
	statuses: IssueStatus[];
	from?: string;
	to?: string;
}

export interface ExportDrawerProps {
	open: boolean;
	onClose: () => void;
	/** 可选范围说明（如单表单标题或跨表单选定表单数） */
	scopeLabel?: string;
	/** 责任人可选项 */
	assignees: ExportDrawerAssigneeOption[];
	/** 未指派问题总数 */
	unassignedCount: number;
	/** 按状态拆分的未指派问题数（用于实时估算） */
	unassignedCounts: Record<IssueStatus, number>;
	/** 可选：按状态拆分的未指派照片数（提供时精确展示照片总数） */
	unassignedPhotoCounts?: Record<IssueStatus, number>;
	/** 跟随报表时间区间起点（YYYY-MM-DD） */
	from?: string;
	/** 跟随报表时间区间终点（YYYY-MM-DD） */
	to?: string;
	/** 最近导出任务列表 */
	jobs: ExportJobDTO[];
	jobsLoading: boolean;
	isSubmitting: boolean;
	/** 可选：单表单快捷下载纯 Excel 每日进度表链接 */
	dailyExportUrl?: string;
	/** 创建新导出任务 */
	onStartExport: (payload: ExportSubmitPayload) => Promise<void>;
	/** 失败任务重试 */
	onRetryJob: (job: ExportJobDTO) => Promise<void>;
	/** 任务卡片标题格式化（默认按 filter 自动拼装） */
	formatJobTitle?: (job: ExportJobDTO) => string;
}

const STATUS_DEFS: Array<{ key: IssueStatus; label: string; dot: string }> = [
	{ key: "rectified", label: "完全整改", dot: "#23855A" },
	{ key: "partial", label: "部分整改", dot: "#C48A0A" },
	{ key: "pending", label: "待整改", dot: "#8A93A3" },
	{ key: "rejected", label: "已驳回", dot: "#C8372D" },
];

const ALL_STATUSES: IssueStatus[] = ["rectified", "partial", "pending", "rejected"];

const STATUS_LABELS: Record<IssueStatus, string> = {
	rectified: "完全整改",
	partial: "部分整改",
	pending: "待整改",
	rejected: "已驳回",
};

function formatShortDate(iso: string): string {
	const parts = iso.split("-");
	if (parts.length !== 3) return iso;
	return `${parts[1]}/${parts[2]}`;
}

function defaultJobTitle(job: ExportJobDTO, formCountLabel?: string): string {
	const parts: string[] = [];
	if (formCountLabel) {
		parts.push(formCountLabel);
	} else if (job.scope === "global") {
		parts.push(
			job.filter.form_ids?.length ? `${job.filter.form_ids.length} 个表单` : "全部表单",
		);
	}
	if (job.filter.unassigned_only) {
		parts.push("仅未指派");
	} else if (job.filter.assignee_ids?.length) {
		parts.push(
			`${job.filter.assignee_ids.length} 位责任人${job.filter.include_unassigned ? " + 未指派" : ""}`,
		);
	} else {
		parts.push("全部责任人");
	}
	if (job.filter.statuses?.length && job.filter.statuses.length < 4) {
		parts.push(job.filter.statuses.map((s) => STATUS_LABELS[s] ?? s).join(" / "));
	} else {
		parts.push("全部状态");
	}
	return parts.join(" · ");
}

/**
 * 统一右侧导出抽屉（对齐 UED Reports.dc.html 导出抽屉）：
 * 支持责任人胶囊多选、未指派双开关、状态胶囊、时间区间切换、实时题数/照片数预计与任务进度/重试。
 */
export function ExportDrawer({
	open,
	onClose,
	scopeLabel,
	assignees,
	unassignedCount,
	unassignedCounts,
	unassignedPhotoCounts,
	from = "",
	to = "",
	jobs,
	jobsLoading,
	isSubmitting,
	dailyExportUrl,
	onStartExport,
	onRetryJob,
	formatJobTitle,
}: ExportDrawerProps) {
	const [selectedKeys, setSelectedKeys] = useState<string[]>(() => assignees.map((a) => a.key));
	const [includeUnassigned, setIncludeUnassigned] = useState(true);
	const [unassignedOnly, setUnassignedOnly] = useState(false);
	const [selectedStatuses, setSelectedStatuses] = useState<IssueStatus[]>(ALL_STATUSES);
	const [timeScope, setTimeScope] = useState<"range" | "all">(from && to ? "range" : "all");
	const touchedAssignees = useRef(false);
	const wasOpen = useRef(false);

	// 每次重新打开抽屉时重置为默认全选状态
	useEffect(() => {
		if (open && !wasOpen.current) {
			touchedAssignees.current = false;
			setSelectedKeys(assignees.map((a) => a.key));
			setIncludeUnassigned(true);
			setUnassignedOnly(false);
			setSelectedStatuses(ALL_STATUSES);
			setTimeScope(from && to ? "range" : "all");
		}
		wasOpen.current = open;
	}, [open, assignees, from, to]);

	// 抽屉已打开但责任人列表异步到达时，若用户尚未手动改选则自动全选
	useEffect(() => {
		if (!open || touchedAssignees.current) return;
		setSelectedKeys(assignees.map((a) => a.key));
	}, [open, assignees]);

	const toggleAssignee = (key: string) => {
		touchedAssignees.current = true;
		setSelectedKeys((prev) =>
			prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
		);
	};

	const selectAllAssignees = () => {
		touchedAssignees.current = true;
		setSelectedKeys(assignees.map((a) => a.key));
	};

	const clearAssignees = () => {
		touchedAssignees.current = true;
		setSelectedKeys([]);
	};

	const toggleStatus = (key: IssueStatus) => {
		setSelectedStatuses((prev) =>
			prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
		);
	};

	const estimate = useMemo(() => {
		const selectedSet = new Set(selectedKeys);
		let issueCount = 0;
		let photoCount = 0;
		let hasPhotoCounts = unassignedPhotoCounts !== undefined;

		if (!unassignedOnly) {
			for (const a of assignees) {
				if (!selectedSet.has(a.key)) continue;
				for (const st of selectedStatuses) {
					issueCount += a.counts[st] ?? 0;
					if (a.photoCounts) {
						photoCount += a.photoCounts[st] ?? 0;
					} else {
						hasPhotoCounts = false;
					}
				}
			}
		}

		if (unassignedOnly || includeUnassigned) {
			for (const st of selectedStatuses) {
				issueCount += unassignedCounts[st] ?? 0;
				if (unassignedPhotoCounts) {
					photoCount += unassignedPhotoCounts[st] ?? 0;
				}
			}
		}

		return { issueCount, photoCount: hasPhotoCounts ? photoCount : null };
	}, [
		assignees,
		selectedKeys,
		selectedStatuses,
		includeUnassigned,
		unassignedOnly,
		unassignedCounts,
		unassignedPhotoCounts,
	]);

	const hasRange = Boolean(from && to);
	const rangeShort = hasRange ? `${formatShortDate(from)}–${formatShortDate(to)}` : "";
	const allAssigneesSelected = assignees.length > 0 && selectedKeys.length === assignees.length;

	const handleStart = async () => {
		if (selectedStatuses.length === 0) {
			toast("请至少选择一种问题状态");
			return;
		}
		if (estimate.issueCount === 0) {
			toast("当前筛选下没有问题可导出");
			return;
		}

		const selectedIds = assignees
			.filter((a) => selectedKeys.includes(a.key))
			.flatMap((a) => a.assigneeIds);

		const isUnassignedOnly =
			unassignedOnly ||
			(selectedIds.length === 0 && includeUnassigned && unassignedCount > 0);
		const isFullScope =
			!isUnassignedOnly &&
			(allAssigneesSelected || assignees.length === 0) &&
			(includeUnassigned || unassignedCount === 0);

		const payload: ExportSubmitPayload = {
			statuses: selectedStatuses,
		};
		if (isUnassignedOnly) {
			payload.include_unassigned = true;
			payload.unassigned_only = true;
		} else if (!isFullScope) {
			payload.assignee_ids = selectedIds;
			if (includeUnassigned && unassignedCount > 0) {
				payload.include_unassigned = true;
			}
		}
		if (timeScope === "range" && hasRange) {
			payload.from = from;
			payload.to = to;
		}

		await onStartExport(payload);
	};

	return (
		<Sheet open={open} onClose={onClose} ariaLabel="打包照片与明细" side="right" width={460}>
			<div className="flex shrink-0 items-start gap-3 px-[26px] pt-[22px] pr-5 pb-2">
				<div className="min-w-0 flex-1">
					<h2 className="font-display text-[21px] font-semibold">打包照片与明细</h2>
					<p className="mt-1 text-[13px] leading-[1.6] text-muted">
						生成 ZIP：Excel 汇总与明细（内嵌缩略图）+ 按人分好的原图、整改照片文件夹
					</p>
				</div>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-8 shrink-0 items-center justify-center rounded-full bg-mist text-muted transition-colors hover:bg-mist-2 hover:text-foreground"
				>
					<X className="size-[15px]" />
				</button>
			</div>

			<ScrollArea
				className="flex-1"
				fadeColor="var(--background)"
				viewportClassName="px-[26px] pt-2.5 pb-6"
				aria-label="导出配置"
			>
				{/* 责任人胶囊多选 */}
				<div className="mt-1 flex items-center justify-between">
					<span className="font-medium">责任人</span>
					{assignees.length > 0 && (
						<span className="flex items-center gap-1">
							<button
								type="button"
								disabled={unassignedOnly}
								onClick={selectAllAssignees}
								className="h-7 rounded-lg px-2 text-[12.5px] text-ink-2 transition-colors hover:bg-mist hover:text-foreground disabled:pointer-events-none disabled:opacity-45"
							>
								全选
							</button>
							<button
								type="button"
								disabled={unassignedOnly}
								onClick={clearAssignees}
								className="h-7 rounded-lg px-2 text-[12.5px] text-ink-2 transition-colors hover:bg-mist hover:text-foreground disabled:pointer-events-none disabled:opacity-45"
							>
								清空
							</button>
						</span>
					)}
				</div>

				{assignees.length === 0 ? (
					<div className="mt-2.5 rounded-[12px] bg-white px-3.5 py-2.5 text-[13px] text-muted">
						当前范围内暂无已指派责任人
					</div>
				) : (
					<div className="mt-2.5 flex flex-wrap gap-1.5">
						{assignees.map((a) => {
							const on = selectedKeys.includes(a.key);
							return (
								<button
									key={a.key}
									type="button"
									aria-pressed={on}
									disabled={unassignedOnly}
									onClick={() => toggleAssignee(a.key)}
									className={cn(
										"inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium outline-none transition-colors focus-visible:shadow-[inset_0_0_0_1.5px_var(--focus)]",
										on
											? "bg-ink text-paper"
											: "bg-white text-ink-2 shadow-[0_1px_2px_rgba(15,27,45,0.06)] hover:text-foreground",
										unassignedOnly && "pointer-events-none opacity-45",
									)}
								>
									{a.name}
								</button>
							);
						})}
					</div>
				)}

				{/* 未指派双开关卡片 */}
				<div className="mt-4 flex flex-col gap-3 rounded-[14px] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,27,45,0.05)]">
					<SwitchRow
						title="包含未指派的问题"
						description={
							unassignedCount > 0
								? `共 ${unassignedCount} 个，放在「未指派」文件夹`
								: "当前范围内暂无未指派的问题"
						}
						isSelected={includeUnassigned}
						onChange={setIncludeUnassigned}
					/>
					<SwitchRow
						title="只导出未指派"
						description="打开后忽略上面的责任人选择"
						isSelected={unassignedOnly}
						onChange={setUnassignedOnly}
					/>
				</div>

				{/* 问题状态 */}
				<div className="mt-[22px] font-medium">问题状态</div>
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
									"inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium outline-none transition-colors focus-visible:shadow-[inset_0_0_0_1.5px_var(--focus)]",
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

				{/* 时间区间 */}
				{hasRange && (
					<>
						<div className="mt-[22px] font-medium">时间</div>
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
					</>
				)}

				{/* 蓝底预计条 */}
				<div className="mt-[22px] rounded-[14px] bg-brand-soft px-4 py-3.5 leading-[1.6] text-brand-deep">
					{scopeLabel && (
						<span className="mr-1.5 text-[13px] opacity-85">{scopeLabel} ·</span>
					)}
					预计包含 <b className="num text-[18px]">{estimate.issueCount}</b> 个问题
					{estimate.photoCount !== null && (
						<>
							、<b className="num text-[18px]">{estimate.photoCount}</b> 张照片
						</>
					)}
				</div>

				{/* 主提交按钮 */}
				<button
					type="button"
					disabled={isSubmitting || selectedStatuses.length === 0}
					onClick={() => void handleStart()}
					className="mt-3 flex h-[46px] w-full items-center justify-center rounded-[10px] bg-brand text-[15px] font-medium text-white transition-colors hover:bg-brand-deep active:scale-[0.98] disabled:bg-mist-2 disabled:text-[#8792a2]"
				>
					{isSubmitting ? "正在提交…" : "开始打包"}
				</button>

				{dailyExportUrl && (
					<a
						href={dailyExportUrl}
						className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-[10px] text-[13px] font-medium text-ink-2 transition-colors hover:bg-mist hover:text-foreground"
					>
						<FileSpreadsheet className="size-3.5 text-st-ok-fg" />
						仅导出进度报表 (.xlsx)
					</a>
				)}

				{/* 最近的导出 */}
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
						<div className="rounded-[14px] bg-white px-4 py-6 text-center text-xs text-muted shadow-[0_1px_2px_rgba(15,27,45,0.05)]">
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
							const title = formatJobTitle
								? formatJobTitle(job)
								: defaultJobTitle(job);
							const sub =
								job.status === "running"
									? `正在打包 · ${job.total_items > 0 ? `${pct}%` : `${job.processed_items} 题`}`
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
											<div className="font-medium leading-[1.45] text-foreground">
												{title}
											</div>
											<div
												className={cn(
													"mt-0.5 text-[12.5px]",
													job.status === "failed"
														? "text-st-rej-fg"
														: "text-muted",
												)}
											>
												{sub}
											</div>
										</div>
										{job.status === "completed" &&
										job.downloadable &&
										job.download_url ? (
											<a
												href={job.download_url}
												className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] bg-paper-2 px-3 text-[13px] font-medium text-ink-2 transition-colors hover:bg-mist hover:text-foreground"
											>
												<Download className="size-3.5" />
												下载
											</a>
										) : job.status === "completed" ? (
											<span className="shrink-0 text-xs text-muted">
												已过期
											</span>
										) : job.status === "failed" ? (
											<button
												type="button"
												disabled={isSubmitting}
												onClick={() => void onRetryJob(job)}
												className="inline-flex h-8 shrink-0 items-center rounded-[10px] bg-paper-2 px-3 text-[13px] font-medium text-ink-2 transition-colors hover:bg-mist hover:text-foreground disabled:opacity-50"
											>
												重试
											</button>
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

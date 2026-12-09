import type { AssigneeProgressDTO, IssueDTO, IssueStatus } from "@entities/form/model/types";
import { Button, Card, Checkbox, Chip, Label, Spinner, Tabs } from "@heroui/react";
import { formatBytes, formatRelativeTime } from "@shared/lib/date";
import { DialogShell } from "@shared/ui/DialogShell";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Download, FileSpreadsheet, FolderArchive } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { getFormDailyExportUrl, useAdminExports, useCreateExport } from "../api/forms-api";

export interface ExportDialogProps {
	open: boolean;
	onClose: () => void;
	formId: string;
	formTitle: string;
	assignees: AssigneeProgressDTO[];
	unassignedCount?: number;
	/** 传入当前表单问题列表以精确计算包含未指派各种状态的预计导出数与最大图数 */
	issues?: IssueDTO[];
	/** 与页面每日进度区同步的起始日期（YYYY-MM-DD） */
	dailyFrom?: string;
	/** 与页面每日进度区同步的截止日期（YYYY-MM-DD） */
	dailyTo?: string;
}

/** A5 导出整改包弹窗（打开时自动重置筛选，支持仅未指派导出、全量多图缩略图与原生图表 Excel）。 */
export function ExportDialog({
	open,
	onClose,
	formId,
	formTitle,
	assignees,
	unassignedCount = 0,
	issues,
	dailyFrom,
	dailyTo,
}: ExportDialogProps) {
	const [scope, setScope] = useState<"all" | "selected">("all");
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [includeUnassigned, setIncludeUnassigned] = useState(true);
	const [includeRectified, setIncludeRectified] = useState(true);
	const [includePartial, setIncludePartial] = useState(true);
	const [includeRejected, setIncludeRejected] = useState(true);
	const [includePending, setIncludePending] = useState(true);

	const prevOpen = useRef(false);
	useEffect(() => {
		if (open && !prevOpen.current) {
			setScope("all");
			setSelectedIds([]);
			setIncludeUnassigned(true);
			setIncludeRectified(true);
			setIncludePartial(true);
			setIncludeRejected(true);
			setIncludePending(true);
		}
		prevOpen.current = open;
	}, [open]);

	const { data: jobs = [] } = useAdminExports(formId);
	const createExport = useCreateExport(formId);
	const autoDownloadJobId = useRef<string | null>(null);

	useEffect(() => {
		if (!autoDownloadJobId.current) return;
		const matched = jobs.find((j) => j.id === autoDownloadJobId.current);
		if (!matched) return;
		if (matched.status === "completed" && matched.download_url) {
			autoDownloadJobId.current = null;
			toast.success("整改包已生成，正在开始下载");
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

	const toggleAssignee = (id: string) => {
		setSelectedIds((prev) =>
			prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
		);
	};

	const selectedStatuses = useMemo<IssueStatus[]>(() => {
		const list: IssueStatus[] = [];
		if (includeRectified) list.push("rectified");
		if (includePartial) list.push("partial");
		if (includeRejected) list.push("rejected");
		if (includePending) list.push("pending");
		return list;
	}, [includeRectified, includePartial, includeRejected, includePending]);

	const estimatedSummary = useMemo(() => {
		if (issues && issues.length > 0) {
			const statusSet = new Set<IssueStatus>(selectedStatuses);
			const idSet = new Set(selectedIds);
			let count = 0;
			let photoCount = 0;
			for (const iss of issues) {
				if (!statusSet.has(iss.status)) continue;
				if (scope === "selected") {
					if (iss.assignee_id === null) {
						if (!includeUnassigned) continue;
					} else if (!idSet.has(iss.assignee_id)) {
						continue;
					}
				}
				count++;
				photoCount += iss.original_photos.length + (iss.rectification?.photos.length ?? 0);
			}
			return { count, photoCount };
		}

		const targetAssignees =
			scope === "all"
				? assignees
				: assignees.filter((ap) => selectedIds.includes(ap.assignee.id));
		let sum = 0;
		for (const ap of targetAssignees) {
			if (includeRectified) sum += ap.progress.rectified;
			if (includePartial) sum += ap.progress.partial;
			if (includeRejected) sum += ap.progress.rejected;
			if (includePending) sum += ap.progress.pending;
		}
		if (
			unassignedCount > 0 &&
			(scope === "all" || includeUnassigned) &&
			selectedStatuses.length > 0
		) {
			sum += unassignedCount;
		}
		return { count: sum, photoCount: 0 };
	}, [
		issues,
		assignees,
		unassignedCount,
		scope,
		selectedIds,
		includeUnassigned,
		includeRectified,
		includePartial,
		includeRejected,
		includePending,
		selectedStatuses,
	]);

	const sampleAssignee =
		(scope === "selected"
			? assignees.find((a) => selectedIds.includes(a.assignee.id))
			: assignees[0]
		)?.assignee.name ?? "张建国";

	const handleGenerate = async () => {
		const isUnassignedOnly =
			scope === "selected" &&
			selectedIds.length === 0 &&
			includeUnassigned &&
			unassignedCount > 0;
		if (scope === "selected" && selectedIds.length === 0 && !isUnassignedOnly) {
			toast.error("请至少选择一位责任人，或勾选包含未指派问题");
			return;
		}
		if (selectedStatuses.length === 0) {
			toast.error("请至少勾选一种要包含的问题状态");
			return;
		}
		try {
			const job = await createExport.mutateAsync({
				assignee_ids:
					scope === "selected" && selectedIds.length > 0 ? selectedIds : undefined,
				include_unassigned: scope === "selected" ? includeUnassigned : undefined,
				unassigned_only: isUnassignedOnly ? true : undefined,
				statuses: selectedStatuses,
				from: dailyFrom || undefined,
				to: dailyTo || undefined,
			});
			autoDownloadJobId.current = job.id;
			toast.info("正在打包全量题目、多图缩略图、图表与高清照片，完成后自动下载…");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "创建导出任务失败");
		}
	};

	const safeZipName = `${formTitle.replace(/[\\/:*?"<>|]/g, "_") || "整改包"}.zip`;
	const dailyXlsxUrl = getFormDailyExportUrl(formId, dailyFrom, dailyTo);
	const canSubmitSelected = selectedIds.length > 0 || (includeUnassigned && unassignedCount > 0);

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title="导出整改包（完整题目与图片）"
			description="打包生成 6 工作表「汇总表.xlsx」（含责任人进度占比、动态展开全部原图/整改图缩略图、每日进度、推进矩阵与原生图表）及高清照片 ZIP"
			size="md"
			footer={
				<div className="flex w-full flex-wrap items-center justify-between gap-2">
					<a
						href={dailyXlsxUrl}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-foreground transition hover:bg-surface-secondary"
					>
						<FileSpreadsheet className="size-3.5 text-st-ok-fg" />
						仅导出进度报表 (.xlsx)
					</a>
					<div className="flex items-center gap-2">
						<Button variant="outline" onPress={onClose}>
							关闭
						</Button>
						<Button
							variant="primary"
							onPress={() => void handleGenerate()}
							isDisabled={
								createExport.isPending ||
								selectedStatuses.length === 0 ||
								(scope === "selected" && !canSubmitSelected)
							}
						>
							<FolderArchive className="size-4" />
							{createExport.isPending ? "正在提交…" : "生成导出包"}
						</Button>
					</div>
				</div>
			}
		>
			<div className="space-y-4">
				{/* 导出范围 */}
				<div className="space-y-2">
					<p className="text-xs font-semibold text-foreground">导出范围</p>
					<Tabs
						selectedKey={scope}
						onSelectionChange={(k) => setScope(String(k) as "all" | "selected")}
					>
						<Tabs.ListContainer>
							<Tabs.List aria-label="导出责任人范围">
								<Tabs.Tab id="all">
									全部（{assignees.length} 人
									{unassignedCount > 0 ? ` + ${unassignedCount} 待认领` : ""}）
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="selected">
									指定责任人
									{selectedIds.length > 0 ? `（${selectedIds.length}）` : ""}
									<Tabs.Indicator />
								</Tabs.Tab>
							</Tabs.List>
						</Tabs.ListContainer>

						<Tabs.Panel id="selected" className="space-y-2 pt-2">
							{assignees.length > 0 && (
								<div className="flex items-center justify-end gap-3 text-[11px]">
									<button
										type="button"
										onClick={() =>
											setSelectedIds(assignees.map((ap) => ap.assignee.id))
										}
										className="text-accent hover:underline"
									>
										全选 ({assignees.length})
									</button>
									<button
										type="button"
										onClick={() => setSelectedIds([])}
										className="text-muted hover:text-foreground hover:underline"
									>
										清空
									</button>
								</div>
							)}
							<Card variant="secondary">
								<Card.Content className="p-0">
									<ScrollArea
										className="max-h-36"
										fadeColor="var(--surface-secondary)"
										viewportClassName="p-2.5"
										aria-label="责任人列表"
									>
										{assignees.length === 0 ? (
											<p className="py-3 text-center text-xs text-muted">
												暂无责任人
											</p>
										) : (
											<div className="grid grid-cols-2 gap-2">
												{assignees.map((ap) => (
													<Checkbox
														key={ap.assignee.id}
														isSelected={selectedIds.includes(
															ap.assignee.id,
														)}
														onChange={() =>
															toggleAssignee(ap.assignee.id)
														}
													>
														<Checkbox.Content className="flex items-center gap-2">
															<Checkbox.Control>
																<Checkbox.Indicator />
															</Checkbox.Control>
															<Label className="truncate text-xs font-normal">
																{ap.assignee.name}
																{ap.assignee.label
																	? ` · ${ap.assignee.label}`
																	: ""}
															</Label>
														</Checkbox.Content>
													</Checkbox>
												))}
											</div>
										)}
									</ScrollArea>
								</Card.Content>
							</Card>
							{unassignedCount > 0 && (
								<Checkbox
									isSelected={includeUnassigned}
									onChange={setIncludeUnassigned}
								>
									<Checkbox.Content className="flex items-center gap-2">
										<Checkbox.Control>
											<Checkbox.Indicator />
										</Checkbox.Control>
										<Label className="text-xs font-normal">
											同时包含未指派（待认领）问题（{unassignedCount} 条）
											{selectedIds.length === 0 ? "（将仅导出未指派）" : ""}
										</Label>
									</Checkbox.Content>
								</Checkbox>
							)}
						</Tabs.Panel>
					</Tabs>
				</div>

				{/* 包含状态 */}
				<div className="space-y-2">
					<p className="text-xs font-semibold text-foreground">包含记录</p>
					<div className="flex flex-wrap gap-4">
						<Checkbox isSelected={includeRectified} onChange={setIncludeRectified}>
							<Checkbox.Content className="flex items-center gap-2">
								<Checkbox.Control>
									<Checkbox.Indicator />
								</Checkbox.Control>
								<Label className="text-xs font-normal">完全整改</Label>
							</Checkbox.Content>
						</Checkbox>

						<Checkbox isSelected={includePartial} onChange={setIncludePartial}>
							<Checkbox.Content className="flex items-center gap-2">
								<Checkbox.Control>
									<Checkbox.Indicator />
								</Checkbox.Control>
								<Label className="text-xs font-normal">部分整改</Label>
							</Checkbox.Content>
						</Checkbox>

						<Checkbox isSelected={includeRejected} onChange={setIncludeRejected}>
							<Checkbox.Content className="flex items-center gap-2">
								<Checkbox.Control>
									<Checkbox.Indicator />
								</Checkbox.Control>
								<Label className="text-xs font-normal">已驳回</Label>
							</Checkbox.Content>
						</Checkbox>

						<Checkbox isSelected={includePending} onChange={setIncludePending}>
							<Checkbox.Content className="flex items-center gap-2">
								<Checkbox.Control>
									<Checkbox.Indicator />
								</Checkbox.Control>
								<Label className="text-xs font-normal">待整改</Label>
							</Checkbox.Content>
						</Checkbox>
					</div>
				</div>

				{/* ZIP 目录树预览 */}
				<div className="space-y-1.5">
					<div className="flex flex-wrap items-center justify-between gap-2 text-xs">
						<span className="font-semibold text-foreground">导出包内容预览</span>
						<Chip size="sm" variant="soft" color="accent">
							预计 {estimatedSummary.count} 题
							{estimatedSummary.photoCount > 0
								? ` · ${estimatedSummary.photoCount} 张照片`
								: ""}
						</Chip>
					</div>
					<Card variant="secondary">
						<Card.Content className="p-3">
							<ScrollArea
								orientation="horizontal"
								fadeColor="var(--surface-secondary)"
								viewportClassName="p-0"
								aria-label="导出包目录预览"
							>
								<pre className="font-mono text-[11px] leading-relaxed text-foreground">
									{`${safeZipName}
├── 汇总表.xlsx
│   ├── 按人进度汇总（含完成率/任务占比/占总进度/占已完成比/合计）
│   ├── 问题整改明细（完整题目 + 动态展开全部原图/整改图缩略图）
│   ├── 每日进度汇总${dailyFrom && dailyTo ? `（${dailyFrom} ~ ${dailyTo}）` : ""}
│   ├── 按责任人每日进度 & 责任人×日期矩阵
│   └── 图表总览（原生 Excel 饼图 / 柱图 / 折线图 / 条形图）
└── photos/
    ├── ${sampleAssignee}/
    │   └── 01_完整问题标题/（原图_1..N.jpg + 整改_1..N.jpg）${
		unassignedCount > 0
			? `
    └── 未指派/
        └── 01_完整问题标题/（原图_1..N.jpg）`
			: ""
	}`}
								</pre>
							</ScrollArea>
						</Card.Content>
					</Card>
				</div>

				{/* 最近导出记录 */}
				{jobs.length > 0 && (
					<div className="space-y-2">
						<p className="text-xs font-semibold text-foreground">
							最近生成记录（保留 24 小时）
						</p>
						<Card className="overflow-hidden p-0">
							<ScrollArea
								className="max-h-40"
								viewportClassName="divide-y divide-border p-0"
								aria-label="最近生成记录"
							>
								{jobs.slice(0, 5).map((job) => (
									<div
										key={job.id}
										className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
									>
										<div className="flex min-w-0 items-center gap-2">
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
													? `已完成 (${job.total_items} 题)`
													: job.status === "failed"
														? "失败"
														: job.status === "running"
															? `${job.processed_items}/${job.total_items}`
															: "排队中"}
											</Chip>
											<span className="truncate text-muted">
												{formatRelativeTime(job.created_at)}
												{job.archive_size_bytes > 0
													? ` · ${formatBytes(job.archive_size_bytes)}`
													: ""}
											</span>
										</div>
										{job.downloadable && job.download_url ? (
											<a
												href={job.download_url}
												className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-3 py-1 text-[11px] font-medium text-accent-foreground hover:opacity-90"
											>
												<Download className="size-3" />
												下载 ZIP
											</a>
										) : job.status === "running" || job.status === "queued" ? (
											<Spinner size="sm" />
										) : (
											<span className="text-[11px] text-muted">不可下载</span>
										)}
									</div>
								))}
							</ScrollArea>
						</Card>
					</div>
				)}
			</div>
		</DialogShell>
	);
}

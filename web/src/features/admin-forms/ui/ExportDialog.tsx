import type { AssigneeProgressDTO, CollectionMode, IssueStatus } from "@entities/form/model/types";
import { Button, Checkbox, Chip, Spinner } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { formatBytes, formatRelativeTime } from "@shared/lib/date";
import { DialogShell } from "@shared/ui/DialogShell";
import { Download, FolderArchive } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useAdminExports, useCreateExport } from "../api/forms-api";

export interface ExportDialogProps {
	open: boolean;
	onClose: () => void;
	formId: string;
	formTitle: string;
	collectionMode: CollectionMode;
	assignees: AssigneeProgressDTO[];
}

/** A5 导出整改包弹窗：范围选择 + 包含状态 + ZIP 目录树预览 + 异步生成与下载记录。 */
export function ExportDialog({
	open,
	onClose,
	formId,
	formTitle,
	collectionMode,
	assignees,
}: ExportDialogProps) {
	const [scope, setScope] = useState<"all" | "selected">("all");
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [includeRectified, setIncludeRectified] = useState(true);
	const [includeRejected, setIncludeRejected] = useState(true);
	const [includePending, setIncludePending] = useState(collectionMode === "assigned");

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
		if (includeRejected) list.push("rejected");
		if (includePending) list.push("pending");
		return list;
	}, [includeRectified, includeRejected, includePending]);

	const estimatedCount = useMemo(() => {
		const targetAssignees =
			scope === "all"
				? assignees
				: assignees.filter((ap) => selectedIds.includes(ap.assignee.id));
		let sum = 0;
		for (const ap of targetAssignees) {
			if (includeRectified) sum += ap.progress.rectified;
			if (includeRejected) sum += ap.progress.rejected;
			if (includePending) sum += ap.progress.pending;
		}
		return sum;
	}, [assignees, scope, selectedIds, includeRectified, includeRejected, includePending]);

	const sampleAssignee =
		(scope === "selected"
			? assignees.find((a) => selectedIds.includes(a.assignee.id))
			: assignees[0]
		)?.assignee.name ?? "张建国";

	const handleGenerate = async () => {
		if (scope === "selected" && selectedIds.length === 0) {
			toast.error("请至少选择一位责任人");
			return;
		}
		if (selectedStatuses.length === 0) {
			toast.error("请至少勾选一种要包含的整改状态");
			return;
		}
		try {
			const job = await createExport.mutateAsync({
				assignee_ids: scope === "selected" ? selectedIds : undefined,
				statuses: selectedStatuses,
			});
			autoDownloadJobId.current = job.id;
			toast.info("正在打包 Excel 与高清照片，完成后自动下载…");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "创建导出任务失败");
		}
	};

	const safeZipName = `${formTitle.replace(/[\\/:*?"<>|]/g, "_") || "整改包"}.zip`;

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title="导出整改包"
			description="打包生成带缩略图的 Excel 汇总明细表与按人归档的高清照片 ZIP"
			size="md"
			footer={
				<>
					<Button variant="ghost" onPress={onClose}>
						关闭
					</Button>
					<Button
						onPress={() => void handleGenerate()}
						isDisabled={
							createExport.isPending ||
							selectedStatuses.length === 0 ||
							(scope === "selected" && selectedIds.length === 0)
						}
						className="bg-zinc-900 text-white hover:bg-zinc-800"
					>
						<FolderArchive className="size-4" />
						{createExport.isPending ? "正在提交…" : "生成导出包"}
					</Button>
				</>
			}
		>
			<div className="space-y-4">
				{/* 范围 */}
				<div className="space-y-2">
					<p className="text-xs font-semibold text-zinc-900">导出范围</p>
					<div className="grid grid-cols-2 gap-2">
						<button
							type="button"
							onClick={() => setScope("all")}
							className={cn(
								"rounded-xl border px-3 py-2.5 text-left transition",
								scope === "all"
									? "border-zinc-900 bg-zinc-900/[0.03] ring-1 ring-zinc-900"
									: "border-zinc-200 hover:border-zinc-300",
							)}
						>
							<p className="text-xs font-semibold text-zinc-900">
								全部责任人（{assignees.length} 位）
							</p>
							<p className="mt-0.5 text-[11px] text-zinc-500">打包整份表单全部记录</p>
						</button>
						<button
							type="button"
							onClick={() => setScope("selected")}
							className={cn(
								"rounded-xl border px-3 py-2.5 text-left transition",
								scope === "selected"
									? "border-zinc-900 bg-zinc-900/[0.03] ring-1 ring-zinc-900"
									: "border-zinc-200 hover:border-zinc-300",
							)}
						>
							<p className="text-xs font-semibold text-zinc-900">
								指定责任人
								{selectedIds.length > 0 ? `（已选 ${selectedIds.length}）` : ""}
							</p>
							<p className="mt-0.5 text-[11px] text-zinc-500">勾选部分人员单独归档</p>
						</button>
					</div>

					{scope === "selected" && (
						<div className="max-h-36 overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-50/70 p-2">
							{assignees.length === 0 ? (
								<p className="py-3 text-center text-xs text-zinc-400">暂无责任人</p>
							) : (
								<div className="grid grid-cols-2 gap-1.5">
									{assignees.map((ap) => (
										<Checkbox
											key={ap.assignee.id}
											isSelected={selectedIds.includes(ap.assignee.id)}
											onChange={() => toggleAssignee(ap.assignee.id)}
											className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-zinc-200/80"
										>
											<Checkbox.Content>
												<Checkbox.Control>
													<Checkbox.Indicator />
												</Checkbox.Control>
											</Checkbox.Content>
											<span className="truncate text-xs text-zinc-800">
												{ap.assignee.name}
												{ap.assignee.label ? ` · ${ap.assignee.label}` : ""}
											</span>
										</Checkbox>
									))}
								</div>
							)}
						</div>
					)}
				</div>

				{/* 包含状态 */}
				<div className="space-y-2">
					<p className="text-xs font-semibold text-zinc-900">包含记录</p>
					<div className="flex flex-wrap gap-3">
						<Checkbox
							isSelected={includeRectified}
							onChange={setIncludeRectified}
							className="flex items-center gap-2"
						>
							<Checkbox.Content>
								<Checkbox.Control>
									<Checkbox.Indicator />
								</Checkbox.Control>
							</Checkbox.Content>
							<span className="text-xs text-zinc-800">已提交的整改</span>
						</Checkbox>

						<Checkbox
							isSelected={includeRejected}
							onChange={setIncludeRejected}
							className="flex items-center gap-2"
						>
							<Checkbox.Content>
								<Checkbox.Control>
									<Checkbox.Indicator />
								</Checkbox.Control>
							</Checkbox.Content>
							<span className="text-xs text-zinc-800">已驳回的整改</span>
						</Checkbox>

						{collectionMode === "assigned" && (
							<Checkbox
								isSelected={includePending}
								onChange={setIncludePending}
								className="flex items-center gap-2"
							>
								<Checkbox.Content>
									<Checkbox.Control>
										<Checkbox.Indicator />
									</Checkbox.Control>
								</Checkbox.Content>
								<span className="text-xs text-zinc-800">待整改的问题</span>
							</Checkbox>
						)}
					</div>
				</div>

				{/* ZIP 目录树预览 */}
				<div className="space-y-1.5">
					<div className="flex items-center justify-between text-xs">
						<span className="font-semibold text-zinc-900">导出包内容预览</span>
						<span className="font-medium text-zinc-600 tabular-nums">
							将导出 {estimatedCount} 条整改
						</span>
					</div>
					<pre className="overflow-x-auto rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 font-mono text-[11px] leading-relaxed text-zinc-700">
						{`${safeZipName}
├── 汇总表.xlsx（按人进度汇总 + 整改明细与嵌入缩略图）
└── photos/
    └── ${sampleAssignee}/
        └── 01_问题描述/（原图_*.jpg + 整改_*.jpg）`}
					</pre>
				</div>

				{/* 最近导出记录 */}
				{jobs.length > 0 && (
					<div className="space-y-2">
						<p className="text-xs font-semibold text-zinc-900">
							最近生成记录（保留 24 小时）
						</p>
						<div className="max-h-40 divide-y divide-zinc-100 overflow-y-auto rounded-xl border border-zinc-200">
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
												? "已完成"
												: job.status === "failed"
													? "失败"
													: job.status === "running"
														? `${job.processed_items}/${job.total_items}`
														: "排队中"}
										</Chip>
										<span className="truncate text-zinc-500">
											{formatRelativeTime(job.created_at)}
											{job.archive_size_bytes > 0
												? ` · ${formatBytes(job.archive_size_bytes)}`
												: ""}
										</span>
									</div>
									{job.downloadable && job.download_url ? (
										<a
											href={job.download_url}
											className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-800"
										>
											<Download className="size-3" />
											下载 ZIP
										</a>
									) : job.status === "running" || job.status === "queued" ? (
										<Spinner size="sm" />
									) : (
										<span className="text-[11px] text-zinc-400">不可下载</span>
									)}
								</div>
							))}
						</div>
					</div>
				)}
			</div>
		</DialogShell>
	);
}

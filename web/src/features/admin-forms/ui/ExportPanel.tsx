import type { IssueStatus } from "@entities/form/model/types";
import { Button, Chip, Spinner } from "@heroui/react";
import { formatBytes, formatDateTime } from "@shared/lib/date";
import { Download, FileArchive, PackageCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useAdminExports, useCreateExport } from "../api/forms-api";

export interface ExportPanelProps {
	formId: string;
	/** 从进度表勾选的责任人 IDs；为空表示导出整份表单 */
	selectedAssigneeIds: string[];
	onClearSelection?: () => void;
}

/** 异步打包导出面板：支持整单/勾选责任人/状态筛选导出，自动轮询进度并在完成后触发下载。 */
export function ExportPanel({ formId, selectedAssigneeIds, onClearSelection }: ExportPanelProps) {
	const [statusFilter, setStatusFilter] = useState<"" | IssueStatus>("");
	const { data: jobs = [], isLoading } = useAdminExports(formId);
	const createExport = useCreateExport(formId);
	const autoDownloadJobId = useRef<string | null>(null);

	// 当我们刚触发的异步导出任务变为 completed 时自动拉起浏览器下载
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

	const handleTriggerExport = async (onlySelected: boolean) => {
		try {
			const job = await createExport.mutateAsync({
				assignee_ids: onlySelected ? selectedAssigneeIds : undefined,
				statuses: statusFilter ? [statusFilter] : undefined,
			});
			autoDownloadJobId.current = job.id;
			toast.info("正在后台打包 Excel 与高清照片，完成后自动下载...");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "创建导出任务失败");
		}
	};

	return (
		<div className="space-y-5">
			<div className="rounded-2xl border border-zinc-200 bg-zinc-50/60 p-4 sm:p-5">
				<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
					<div className="space-y-1">
						<div className="flex items-center gap-2">
							<FileArchive className="size-5 text-blue-600" />
							<h3 className="text-base font-semibold text-zinc-900">
								生成导出包（ZIP）
							</h3>
						</div>
						<p className="text-xs text-zinc-500">
							内含带原图/整改图缩略图的双工作表「汇总表.xlsx」+
							按「责任人/问题」归档的高清照片目录，保留 24 小时。
						</p>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<select
							aria-label="导出问题状态筛选"
							value={statusFilter}
							onChange={(e) => setStatusFilter(e.target.value as "" | IssueStatus)}
							className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-800 outline-none focus:border-blue-500"
						>
							<option value="">全部问题状态</option>
							<option value="rectified">仅已整改</option>
							<option value="pending">仅待整改</option>
							<option value="rejected">仅已退回</option>
						</select>

						{selectedAssigneeIds.length > 0 && (
							<Button
								size="sm"
								variant="secondary"
								onPress={() => void handleTriggerExport(true)}
								isDisabled={createExport.isPending}
							>
								导出已选 {selectedAssigneeIds.length} 人
							</Button>
						)}

						<Button
							size="sm"
							variant="primary"
							onPress={() => void handleTriggerExport(false)}
							isDisabled={createExport.isPending}
						>
							<PackageCheck className="size-4" />
							{createExport.isPending ? "提交中..." : "打包导出全部"}
						</Button>
					</div>
				</div>

				{selectedAssigneeIds.length > 0 && onClearSelection && (
					<div className="mt-3 flex items-center gap-2 text-xs text-blue-700">
						<span>已在「整改进度」表勾选 {selectedAssigneeIds.length} 位责任人</span>
						<button type="button" onClick={onClearSelection} className="underline">
							清空勾选
						</button>
					</div>
				)}
			</div>

			<div className="space-y-2.5">
				<h4 className="text-sm font-semibold text-zinc-800">最近导出记录</h4>
				{isLoading ? (
					<div className="flex items-center gap-2 py-8 text-sm text-zinc-500">
						<Spinner size="sm" />
						加载导出记录...
					</div>
				) : jobs.length === 0 ? (
					<div className="rounded-2xl border border-dashed border-zinc-200 py-10 text-center text-sm text-zinc-500">
						暂无导出记录，点击上方按钮即可生成首个打包归档
					</div>
				) : (
					<div className="divide-y divide-zinc-200/80 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
						{jobs.map((job) => (
							<div
								key={job.id}
								className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
							>
								<div className="space-y-1">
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
											{job.status === "queued"
												? "排队中"
												: job.status === "running"
													? `打包中 ${job.processed_items}/${job.total_items}`
													: job.status === "completed"
														? "已完成"
														: "失败"}
										</Chip>
										<span className="text-xs text-zinc-500">
											{formatDateTime(job.created_at)}
										</span>
										{job.archive_size_bytes > 0 && (
											<span className="text-xs font-medium text-zinc-700">
												{formatBytes(job.archive_size_bytes)}
											</span>
										)}
									</div>
									<p className="text-xs text-zinc-500">
										{job.filter.assignee_ids?.length
											? `指定 ${job.filter.assignee_ids.length} 位责任人`
											: "全表单责任人"}
										{job.filter.statuses?.length
											? ` · 状态：${job.filter.statuses.join("/")}`
											: " · 全部状态"}
										{job.expires_at
											? ` · 有效期至 ${formatDateTime(job.expires_at)}`
											: ""}
									</p>
									{job.error_message && (
										<p className="text-xs text-red-600">{job.error_message}</p>
									)}
								</div>

								<div>
									{job.downloadable && job.download_url ? (
										<a
											href={job.download_url}
											className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 text-xs font-medium text-white transition hover:bg-zinc-800"
										>
											<Download className="size-3.5" />
											下载 ZIP
										</a>
									) : job.status === "completed" ? (
										<span className="text-xs text-zinc-400">已过期清理</span>
									) : job.status === "running" || job.status === "queued" ? (
										<Spinner size="sm" />
									) : null}
								</div>
							</div>
						))}
					</div>
				)}
			</div>
		</div>
	);
}

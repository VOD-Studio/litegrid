import type { IssueStatus } from "@entities/form/model/types";
import { Button, Card, Chip, Spinner } from "@heroui/react";
import { formatBytes, formatDateTime } from "@shared/lib/date";
import { AppSelect } from "@shared/ui/AppSelect";
import { LoadingRegion, SkeletonRows } from "@shared/ui/Loading";
import { Download, FileArchive, FileSpreadsheet, PackageCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getFormDailyExportUrl, useAdminExports, useCreateExport } from "../api/forms-api";

const EXPORT_STATUS_OPTIONS = [
	{ value: "all", label: "全部问题状态" },
	{ value: "rectified", label: "仅完全整改" },
	{ value: "partial", label: "仅部分整改" },
	{ value: "pending", label: "仅待整改" },
	{ value: "rejected", label: "仅已驳回" },
];

const STATUS_LABELS: Record<IssueStatus, string> = {
	rectified: "完全整改",
	partial: "部分整改",
	pending: "待整改",
	rejected: "已驳回",
};

export interface ExportPanelProps {
	formId: string;
	selectedAssigneeIds: string[];
	onClearSelection?: () => void;
}

/** 异步打包导出面板（支持单表 ZIP 导出与每日进度 Excel 快捷下载）。 */
export function ExportPanel({ formId, selectedAssigneeIds, onClearSelection }: ExportPanelProps) {
	const [statusFilter, setStatusFilter] = useState<string>("all");
	const { data: jobs = [], isLoading } = useAdminExports(formId);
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

	const handleTriggerExport = async (onlySelected: boolean) => {
		try {
			const job = await createExport.mutateAsync({
				assignee_ids: onlySelected ? selectedAssigneeIds : undefined,
				statuses: statusFilter !== "all" ? [statusFilter as IssueStatus] : undefined,
			});
			autoDownloadJobId.current = job.id;
			toast.info("正在后台打包 Excel 与高清照片，完成后自动下载...");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "创建导出任务失败");
		}
	};

	return (
		<div className="space-y-5">
			<Card variant="secondary">
				<Card.Content className="space-y-3 p-4 sm:p-5">
					<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
						<div className="space-y-1">
							<div className="flex items-center gap-2">
								<FileArchive className="size-5 text-accent" />
								<h3 className="text-base font-semibold text-foreground">
									生成导出包（ZIP）
								</h3>
							</div>
							<p className="text-xs text-muted">
								内含带全量多图缩略图与原生图表的「汇总表.xlsx」（按人进度与占比、完整题目与多图明细、每日进度汇总、责任人×日期矩阵、图表总览）+
								按「责任人（或未指派）/问题」归档的高清照片目录，保留 24 小时。
							</p>
						</div>

						<div className="flex flex-wrap items-center gap-2">
							<AppSelect
								ariaLabel="导出问题状态筛选"
								options={EXPORT_STATUS_OPTIONS}
								value={statusFilter}
								onChange={setStatusFilter}
								fullWidth={false}
								className="w-40"
							/>

							<a
								href={getFormDailyExportUrl(formId)}
								className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-paper px-3 text-xs font-medium text-foreground transition hover:bg-surface-secondary"
							>
								<FileSpreadsheet className="size-3.5 text-st-ok-fg" />
								每日进度表
							</a>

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
						<div className="flex items-center gap-2 text-xs text-accent">
							<span>
								已在「整改进度」表勾选 {selectedAssigneeIds.length} 位责任人
							</span>
							<button type="button" onClick={onClearSelection} className="underline">
								清空勾选
							</button>
						</div>
					)}
				</Card.Content>
			</Card>

			<div className="space-y-2.5">
				<h4 className="text-sm font-semibold text-foreground">最近导出记录</h4>
				{isLoading ? (
					<LoadingRegion label="正在加载导出记录">
						<SkeletonRows count={2} rowClassName="h-14" />
					</LoadingRegion>
				) : jobs.length === 0 ? (
					<div className="rounded-2xl border border-dashed border-border py-10 text-center text-sm text-muted">
						暂无导出记录，点击上方按钮即可生成首个打包归档
					</div>
				) : (
					<Card className="overflow-hidden p-0">
						<div className="divide-y divide-border">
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
											<span className="text-xs text-muted">
												{formatDateTime(job.created_at)}
											</span>
											{job.archive_size_bytes > 0 && (
												<span className="text-xs font-medium text-foreground">
													{formatBytes(job.archive_size_bytes)}
												</span>
											)}
										</div>
										<p className="text-xs text-muted">
											{job.filter.unassigned_only ||
											(!job.filter.assignee_ids?.length &&
												job.filter.include_unassigned)
												? "仅未指派问题"
												: job.filter.assignee_ids?.length
													? `指定 ${job.filter.assignee_ids.length} 位责任人${job.filter.include_unassigned ? " + 未指派" : ""}`
													: "全表单问题"}
											{job.filter.statuses?.length
												? ` · 状态：${job.filter.statuses.map((s) => STATUS_LABELS[s] ?? s).join("/")}`
												: " · 全部状态"}
											{job.expires_at
												? ` · 有效期至 ${formatDateTime(job.expires_at)}`
												: ""}
										</p>
										{job.error_message && (
											<p className="text-xs text-danger">
												{job.error_message}
											</p>
										)}
									</div>

									<div>
										{job.downloadable && job.download_url ? (
											<a
												href={job.download_url}
												className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-medium text-accent-foreground transition hover:opacity-90"
											>
												<Download className="size-3.5" />
												下载 ZIP
											</a>
										) : job.status === "completed" ? (
											<span className="text-xs text-muted">已过期清理</span>
										) : job.status === "running" || job.status === "queued" ? (
											<Spinner size="sm" />
										) : null}
									</div>
								</div>
							))}
						</div>
					</Card>
				)}
			</div>
		</div>
	);
}

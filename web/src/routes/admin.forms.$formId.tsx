import type {
	AssigneeProgressDTO,
	IssueDTO,
	IssueStatus,
	ProgressState,
} from "@entities/form/model/types";
import {
	FormStatusBadge,
	IssueStatusBadge,
	ProgressStateBadge,
} from "@entities/form/ui/StatusBadge";
import {
	useAdminAssignees,
	useAdminFormDetail,
	useAdminIssues,
	useAdminProgress,
	useDeleteAssignee,
	useDeleteIssue,
} from "@features/admin-forms/api/forms-api";
import { AssigneeManagerDialog } from "@features/admin-forms/ui/AssigneeManagerDialog";
import { ExportPanel } from "@features/admin-forms/ui/ExportPanel";
import { FormModal } from "@features/admin-forms/ui/FormModal";
import { QuickAddIssueDialog } from "@features/admin-forms/ui/QuickAddIssueDialog";
import { RejectIssueDialog } from "@features/admin-forms/ui/RejectIssueDialog";
import { ShareLinkDialog } from "@features/admin-forms/ui/ShareLinkDialog";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { Button, Spinner } from "@heroui/react";
import { formatDateTime } from "@shared/lib/date";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import { createFileRoute, Link } from "@tanstack/react-router";
import { type ColumnDef, flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import {
	AlertTriangle,
	ArrowLeft,
	Copy,
	Edit3,
	FileArchive,
	ListChecks,
	Plus,
	RefreshCw,
	RotateCcw,
	Settings,
	Share2,
	Trash2,
	Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/forms/$formId")({
	component: AdminFormWorkspacePage,
});

function AdminFormWorkspacePage() {
	const { formId } = Route.useParams();
	const [activeTab, setActiveTab] = useState<"progress" | "issues" | "export">("progress");
	const [progressStateFilter, setProgressStateFilter] = useState<"" | ProgressState>("");
	const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([]);
	const [issueAssigneeFilter, setIssueAssigneeFilter] = useState("");
	const [issueStatusFilter, setIssueStatusFilter] = useState<"" | IssueStatus>("");
	const [issueQuery, setIssueQuery] = useState("");

	const [shareOpen, setShareOpen] = useState(false);
	const [editFormOpen, setEditFormOpen] = useState(false);
	const [batchAssigneeOpen, setBatchAssigneeOpen] = useState(false);
	const [quickAddOpen, setQuickAddOpen] = useState(false);
	const [quickAddDefaultAssignee, setQuickAddDefaultAssignee] = useState<string | undefined>();
	const [editingIssue, setEditingIssue] = useState<IssueDTO | null>(null);
	const [rejectingIssue, setRejectingIssue] = useState<IssueDTO | null>(null);
	const [lightbox, setLightbox] = useState<{
		images: Array<{ url: string; alt?: string }>;
		index: number | null;
	}>({ images: [], index: null });

	const detailQuery = useAdminFormDetail(formId);
	const progressQuery = useAdminProgress(formId);
	const assigneesQuery = useAdminAssignees(formId);
	const issuesQuery = useAdminIssues(formId, {
		assigneeId: issueAssigneeFilter || undefined,
		status: issueStatusFilter || undefined,
		q: issueQuery || undefined,
	});
	const deleteAssignee = useDeleteAssignee(formId);
	const deleteIssue = useDeleteIssue(formId);

	const form = detailQuery.data?.form;
	const overall = progressQuery.data?.overall ?? detailQuery.data?.progress;
	const allAssigneeProgress = progressQuery.data?.assignees ?? [];
	const assignees = assigneesQuery.data ?? [];

	const filteredAssigneeProgress = useMemo(() => {
		if (!progressStateFilter) return allAssigneeProgress;
		return allAssigneeProgress.filter((item) => item.progress.state === progressStateFilter);
	}, [allAssigneeProgress, progressStateFilter]);

	const toggleSelectAssignee = (id: string) => {
		setSelectedAssigneeIds((prev) =>
			prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
		);
	};

	const toggleSelectAll = () => {
		const visibleIds = filteredAssigneeProgress.map((item) => item.assignee.id);
		const allSelected =
			visibleIds.length > 0 && visibleIds.every((id) => selectedAssigneeIds.includes(id));
		setSelectedAssigneeIds(allSelected ? [] : visibleIds);
	};

	const copyDirectLink = async (assigneeId: string, displayName: string) => {
		if (!form) return;
		const url = `${window.location.origin}/f/${form.share_token}?a=${assigneeId}`;
		try {
			await navigator.clipboard.writeText(url);
			toast.success(`已复制「${displayName}」专属催办直达链接`);
		} catch {
			toast.error("复制失败");
		}
	};

	const handleDeleteAssignee = async (item: AssigneeProgressDTO) => {
		const hasIssues = item.progress.total > 0;
		const msg = hasIssues
			? `「${item.assignee.display_name}」名下有 ${item.progress.total} 条问题，删除后将同时删除这些问题与整改记录，确认删除？`
			: `确认从名单中移除「${item.assignee.display_name}」？`;
		if (!window.confirm(msg)) return;
		try {
			await deleteAssignee.mutateAsync({ id: item.assignee.id, force: hasIssues });
			toast.success("已移除责任人");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "删除失败");
		}
	};

	const progressColumns = useMemo<ColumnDef<AssigneeProgressDTO>[]>(
		() => [
			{
				id: "select",
				header: () => (
					<input
						type="checkbox"
						aria-label="全选责任人"
						checked={
							filteredAssigneeProgress.length > 0 &&
							filteredAssigneeProgress.every((x) =>
								selectedAssigneeIds.includes(x.assignee.id),
							)
						}
						onChange={toggleSelectAll}
						className="size-4 accent-zinc-900"
					/>
				),
				cell: ({ row }) => (
					<input
						type="checkbox"
						aria-label={`选择 ${row.original.assignee.display_name}`}
						checked={selectedAssigneeIds.includes(row.original.assignee.id)}
						onChange={() => toggleSelectAssignee(row.original.assignee.id)}
						className="size-4 accent-zinc-900"
					/>
				),
			},
			{
				header: "责任人",
				id: "name",
				cell: ({ row }) => {
					const a = row.original.assignee;
					return (
						<button
							type="button"
							onClick={() => {
								setIssueAssigneeFilter(a.id);
								setActiveTab("issues");
							}}
							className="text-left font-medium text-zinc-900 hover:text-blue-600"
						>
							{a.display_name}
						</button>
					);
				},
			},
			{
				header: "整改进度",
				id: "progress",
				cell: ({ row }) => {
					const p = row.original.progress;
					return (
						<div className="min-w-[140px] space-y-1">
							<div className="flex items-center justify-between text-xs">
								<span className="font-medium text-zinc-800">
									{p.rectified} / {p.total}
									{p.rejected > 0 && (
										<span className="ml-1 text-red-600">
											（退回 {p.rejected}）
										</span>
									)}
								</span>
								<span className="text-zinc-500">{p.completion_rate}%</span>
							</div>
							<div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
								<div
									className="h-full rounded-full bg-emerald-500 transition-all"
									style={{ width: `${p.completion_rate}%` }}
								/>
							</div>
						</div>
					);
				},
			},
			{
				header: "状态",
				id: "state",
				cell: ({ row }) => <ProgressStateBadge state={row.original.progress.state} />,
			},
			{
				header: "最近提交",
				id: "submitted",
				cell: ({ row }) => (
					<span className="whitespace-nowrap text-xs text-zinc-500">
						{formatDateTime(row.original.latest_submitted_at)}
					</span>
				),
			},
			{
				header: "操作",
				id: "actions",
				cell: ({ row }) => {
					const item = row.original;
					return (
						<div className="flex items-center justify-end gap-1">
							<Button
								size="sm"
								variant="ghost"
								onPress={() => {
									setQuickAddDefaultAssignee(item.assignee.id);
									setQuickAddOpen(true);
								}}
							>
								<Plus className="size-3.5" />
								加问题
							</Button>
							<Button
								size="sm"
								variant="ghost"
								onPress={() =>
									void copyDirectLink(
										item.assignee.id,
										item.assignee.display_name,
									)
								}
								aria-label="复制专属催办链接"
							>
								<Copy className="size-3.5" />
								催办链接
							</Button>
							<Button
								size="sm"
								variant="ghost"
								onPress={() => void handleDeleteAssignee(item)}
								aria-label="移除责任人"
							>
								<Trash2 className="size-3.5 text-red-500" />
							</Button>
						</div>
					);
				},
			},
		],
		[filteredAssigneeProgress, selectedAssigneeIds, form],
	);

	const progressTable = useReactTable({
		data: filteredAssigneeProgress,
		columns: progressColumns,
		getCoreRowModel: getCoreRowModel(),
	});

	if (detailQuery.isLoading) {
		return (
			<PageShell>
				<div className="flex items-center justify-center gap-2 py-20 text-sm text-zinc-500">
					<Spinner size="sm" />
					正在加载表单工作台...
				</div>
			</PageShell>
		);
	}

	if (!form) {
		return (
			<PageShell>
				<div className="py-16 text-center text-sm text-zinc-500">
					未找到该表单，
					<Link to="/admin" className="text-blue-600 underline">
						返回列表
					</Link>
				</div>
			</PageShell>
		);
	}

	return (
		<PageShell
			action={
				<div className="flex flex-wrap items-center gap-2">
					<Button
						size="sm"
						variant="ghost"
						onPress={() => {
							void progressQuery.refetch();
							void issuesQuery.refetch();
							toast.success("已刷新最新进度");
						}}
						aria-label="刷新进度"
					>
						<RefreshCw className="size-3.5" />
						刷新
					</Button>
					<Button size="sm" variant="outline" onPress={() => setEditFormOpen(true)}>
						<Settings className="size-3.5" />
						设置
					</Button>
					<Button size="sm" variant="secondary" onPress={() => setShareOpen(true)}>
						<Share2 className="size-3.5" />
						分享链接
					</Button>
					<Button
						size="sm"
						variant="primary"
						onPress={() => {
							setQuickAddDefaultAssignee(undefined);
							setQuickAddOpen(true);
						}}
					>
						<Plus className="size-4" />
						添加问题
					</Button>
				</div>
			}
			sticky={
				<div className="space-y-3">
					<div className="flex flex-wrap items-center gap-2">
						<Link
							to="/admin"
							className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900"
						>
							<ArrowLeft className="size-3.5" />
							返回表单列表
						</Link>
						<span className="text-zinc-300">/</span>
						<span className="text-sm font-semibold text-zinc-900">{form.title}</span>
						<FormStatusBadge status={form.status} />
					</div>

					<div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-200/80 pb-2">
						{(
							[
								{
									id: "progress",
									label: `整改进度与名单 (${allAssigneeProgress.length})`,
									icon: Users,
								},
								{
									id: "issues",
									label: `问题与核验 (${overall?.total ?? 0})`,
									icon: ListChecks,
								},
								{
									id: "export",
									label:
										selectedAssigneeIds.length > 0
											? `打包导出 (已选 ${selectedAssigneeIds.length} 人)`
											: "打包导出",
									icon: FileArchive,
								},
							] as const
						).map((tab) => {
							const Icon = tab.icon;
							return (
								<button
									key={tab.id}
									type="button"
									onClick={() => setActiveTab(tab.id)}
									className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
										activeTab === tab.id
											? "bg-zinc-900 text-white"
											: "bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70"
									}`}
								>
									<Icon className="size-3.5" />
									<span>{tab.label}</span>
								</button>
							);
						})}
					</div>
				</div>
			}
		>
			{/* 顶部汇总指标卡 */}
			{overall && (
				<div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
					<MetricCard label="总问题数" value={overall.total} />
					<MetricCard label="已整改" value={overall.rectified} tone="success" />
					<MetricCard label="待整改" value={overall.pending} tone="warning" />
					<MetricCard label="已退回" value={overall.rejected} tone="danger" />
					<MetricCard
						label="完成率"
						value={`${overall.completion_rate}%`}
						tone="accent"
					/>
				</div>
			)}

			{activeTab === "progress" && (
				<div className="space-y-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap items-center gap-1.5">
							{(
								[
									{ value: "", label: "全部" },
									{ value: "not_started", label: "未开始" },
									{ value: "in_progress", label: "进行中" },
									{ value: "completed", label: "已完成" },
								] as const
							).map((f) => (
								<button
									key={f.value || "all"}
									type="button"
									onClick={() => setProgressStateFilter(f.value)}
									className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
										progressStateFilter === f.value
											? "bg-zinc-900 text-white"
											: "bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70"
									}`}
								>
									{f.label}
								</button>
							))}
						</div>

						<div className="flex flex-wrap items-center gap-2">
							{selectedAssigneeIds.length > 0 && (
								<Button
									size="sm"
									variant="secondary"
									onPress={() => setActiveTab("export")}
								>
									<FileArchive className="size-3.5" />
									导出已选 {selectedAssigneeIds.length} 人
								</Button>
							)}
							<Button
								size="sm"
								variant="outline"
								onPress={() => setBatchAssigneeOpen(true)}
							>
								<Users className="size-3.5" />
								批量导入 / 复制名单
							</Button>
						</div>
					</div>

					{filteredAssigneeProgress.length === 0 ? (
						<div className="rounded-2xl border border-dashed border-zinc-200 py-12 text-center text-sm text-zinc-500">
							暂无责任人记录，点击「批量导入 /
							复制名单」或直接「添加问题」时新建责任人。
						</div>
					) : (
						<div className="overflow-x-auto rounded-2xl border border-zinc-200/90">
							<table className="w-full border-collapse text-left text-sm">
								<thead>
									{progressTable.getHeaderGroups().map((hg) => (
										<tr
											key={hg.id}
											className="border-b border-zinc-200/80 bg-zinc-50/70"
										>
											{hg.headers.map((header) => (
												<th
													key={header.id}
													className="px-4 py-3 text-xs font-semibold text-zinc-500 last:text-right"
												>
													{header.isPlaceholder
														? null
														: flexRender(
																header.column.columnDef.header,
																header.getContext(),
															)}
												</th>
											))}
										</tr>
									))}
								</thead>
								<tbody className="divide-y divide-zinc-100 bg-white">
									{progressTable.getRowModel().rows.map((row) => (
										<tr key={row.id} className="hover:bg-zinc-50/70">
											{row.getVisibleCells().map((cell) => (
												<td
													key={cell.id}
													className="px-4 py-3 align-middle"
												>
													{flexRender(
														cell.column.columnDef.cell,
														cell.getContext(),
													)}
												</td>
											))}
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
				</div>
			)}

			{activeTab === "issues" && (
				<div className="space-y-4">
					<div className="flex flex-wrap items-center gap-2">
						<select
							aria-label="按责任人筛选"
							value={issueAssigneeFilter}
							onChange={(e) => setIssueAssigneeFilter(e.target.value)}
							className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-800 outline-none focus:border-blue-500"
						>
							<option value="">全部责任人</option>
							{assignees.map((a) => (
								<option key={a.id} value={a.id}>
									{a.display_name}
								</option>
							))}
						</select>
						<select
							aria-label="按问题状态筛选"
							value={issueStatusFilter}
							onChange={(e) =>
								setIssueStatusFilter(e.target.value as "" | IssueStatus)
							}
							className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-800 outline-none focus:border-blue-500"
						>
							<option value="">全部状态</option>
							<option value="pending">待整改</option>
							<option value="rectified">已整改</option>
							<option value="rejected">已退回</option>
						</select>
						<input
							type="search"
							value={issueQuery}
							onChange={(e) => setIssueQuery(e.target.value)}
							placeholder="搜索问题描述或姓名..."
							className="h-9 min-w-[180px] flex-1 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 text-xs text-zinc-900 outline-none focus:border-blue-500 focus:bg-white sm:max-w-xs"
						/>
					</div>

					{issuesQuery.isLoading ? (
						<div className="flex items-center justify-center gap-2 py-12 text-sm text-zinc-500">
							<Spinner size="sm" />
							加载问题列表...
						</div>
					) : (issuesQuery.data ?? []).length === 0 ? (
						<div className="rounded-2xl border border-dashed border-zinc-200 py-12 text-center text-sm text-zinc-500">
							暂无匹配的问题项，点击右上角「添加问题」即可录入。
						</div>
					) : (
						<div className="space-y-3">
							{(issuesQuery.data ?? []).map((iss) => (
								<div
									key={iss.id}
									className="rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-2xs"
								>
									<div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
										<div className="flex flex-wrap items-center gap-2">
											<span className="rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-800">
												{iss.assignee_label
													? `${iss.assignee_name}（${iss.assignee_label}）`
													: iss.assignee_name}
											</span>
											<IssueStatusBadge status={iss.status} />
											<span className="text-xs text-zinc-400">
												创建于 {formatDateTime(iss.created_at)}
											</span>
										</div>
										<div className="flex items-center gap-1">
											{iss.status === "rectified" && (
												<Button
													size="sm"
													variant="danger-soft"
													onPress={() => setRejectingIssue(iss)}
												>
													<RotateCcw className="size-3.5" />
													退回重改
												</Button>
											)}
											<Button
												size="sm"
												variant="ghost"
												onPress={() => setEditingIssue(iss)}
												aria-label="编辑问题"
											>
												<Edit3 className="size-3.5" />
											</Button>
											<Button
												size="sm"
												variant="ghost"
												onPress={() => {
													if (
														!window.confirm(
															"确定删除该条问题及其整改记录？",
														)
													)
														return;
													deleteIssue.mutate(iss.id, {
														onSuccess: () =>
															toast.success("已删除问题"),
													});
												}}
												aria-label="删除问题"
											>
												<Trash2 className="size-3.5 text-red-500" />
											</Button>
										</div>
									</div>

									{/* 左右对照核验：问题原图 vs 整改后照片 */}
									<div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
										<div className="space-y-2 rounded-xl bg-zinc-50/70 p-3">
											<p className="text-xs font-semibold text-zinc-500">
												原问题
											</p>
											{iss.description && (
												<p className="whitespace-pre-wrap text-sm text-zinc-900">
													{iss.description}
												</p>
											)}
											{iss.original_photos.length > 0 ? (
												<div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
													{iss.original_photos.map((p, idx) => (
														<button
															key={p.media_id}
															type="button"
															onClick={() =>
																setLightbox({
																	images: iss.original_photos.map(
																		(x, i) => ({
																			url: x.full_url,
																			alt: `问题原图 ${i + 1}`,
																		}),
																	),
																	index: idx,
																})
															}
															className="aspect-square overflow-hidden rounded-lg border border-zinc-200 bg-white"
														>
															<img
																src={p.thumb_url}
																alt={`原图 ${idx + 1}`}
																className="size-full object-cover"
																loading="lazy"
															/>
														</button>
													))}
												</div>
											) : (
												<p className="text-xs text-zinc-400">无问题原图</p>
											)}
										</div>

										<div className="space-y-2 rounded-xl bg-emerald-50/40 p-3">
											<div className="flex items-center justify-between">
												<p className="text-xs font-semibold text-zinc-600">
													整改反馈
												</p>
												{iss.rectification?.submitted_at && (
													<span className="text-[11px] text-zinc-400">
														{formatDateTime(
															iss.rectification.submitted_at,
														)}
													</span>
												)}
											</div>
											{iss.status === "rejected" &&
												iss.rectification?.rejected_reason && (
													<div className="flex items-start gap-1.5 rounded-lg bg-red-50 p-2 text-xs text-red-700">
														<AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
														<span>
															退回原因：
															{iss.rectification.rejected_reason}
														</span>
													</div>
												)}
											{iss.rectification ? (
												<>
													{iss.rectification.note && (
														<p className="whitespace-pre-wrap text-sm text-zinc-900">
															{iss.rectification.note}
														</p>
													)}
													<div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
														{iss.rectification.photos.map((p, idx) => (
															<button
																key={p.media_id}
																type="button"
																onClick={() =>
																	setLightbox({
																		images: (
																			iss.rectification
																				?.photos ?? []
																		).map((x, i) => ({
																			url: x.full_url,
																			alt: `整改照片 ${i + 1}`,
																		})),
																		index: idx,
																	})
																}
																className="aspect-square overflow-hidden rounded-lg border border-emerald-200 bg-white"
															>
																<img
																	src={p.thumb_url}
																	alt={`整改图 ${idx + 1}`}
																	className="size-full object-cover"
																	loading="lazy"
																/>
															</button>
														))}
													</div>
												</>
											) : (
												<p className="py-4 text-xs text-zinc-400">
													责任人尚未上传整改照片
												</p>
											)}
										</div>
									</div>
								</div>
							))}
						</div>
					)}
				</div>
			)}

			{activeTab === "export" && (
				<ExportPanel
					formId={formId}
					selectedAssigneeIds={selectedAssigneeIds}
					onClearSelection={() => setSelectedAssigneeIds([])}
				/>
			)}

			<ShareLinkDialog open={shareOpen} onClose={() => setShareOpen(false)} form={form} />
			{editFormOpen && (
				<FormModal
					open={editFormOpen}
					editing={form}
					onClose={() => setEditFormOpen(false)}
				/>
			)}
			<AssigneeManagerDialog
				open={batchAssigneeOpen}
				onClose={() => setBatchAssigneeOpen(false)}
				formId={formId}
			/>
			<QuickAddIssueDialog
				open={quickAddOpen || Boolean(editingIssue)}
				onClose={() => {
					setQuickAddOpen(false);
					setEditingIssue(null);
				}}
				formId={formId}
				assignees={assignees}
				defaultAssigneeId={quickAddDefaultAssignee}
				editing={editingIssue}
			/>
			<RejectIssueDialog
				formId={formId}
				issue={rejectingIssue}
				onClose={() => setRejectingIssue(null)}
			/>
			<PhotoLightbox
				images={lightbox.images}
				index={lightbox.index}
				onChange={(idx) => setLightbox((prev) => ({ ...prev, index: idx }))}
			/>
		</PageShell>
	);
}

function MetricCard({
	label,
	value,
	tone = "default",
}: {
	label: string;
	value: number | string;
	tone?: "default" | "success" | "warning" | "danger" | "accent";
}) {
	const valueColor =
		tone === "success"
			? "text-emerald-600"
			: tone === "warning"
				? "text-amber-600"
				: tone === "danger"
					? "text-red-600"
					: tone === "accent"
						? "text-blue-600"
						: "text-zinc-900";
	return (
		<div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/50 px-4 py-3">
			<p className="text-xs text-zinc-500">{label}</p>
			<p className={`mt-1 text-xl font-semibold tracking-tight ${valueColor}`}>{value}</p>
		</div>
	);
}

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
import {
	Alert,
	Button,
	Card,
	Checkbox,
	Chip,
	ProgressBar,
	SearchField,
	Spinner,
	Tabs,
} from "@heroui/react";
import { formatDateTime } from "@shared/lib/date";
import { AppSelect } from "@shared/ui/AppSelect";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import { createFileRoute, Link } from "@tanstack/react-router";
import { type ColumnDef, flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import {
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
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

const ISSUE_STATUS_OPTIONS = [
	{ value: "all", label: "全部状态" },
	{ value: "pending", label: "待整改" },
	{ value: "rectified", label: "已整改" },
	{ value: "rejected", label: "已退回" },
];

export const Route = createFileRoute("/admin/forms/$formId")({
	component: AdminFormWorkspacePage,
});

function AdminFormWorkspacePage() {
	const { formId } = Route.useParams();
	const [activeTab, setActiveTab] = useState<"progress" | "issues" | "export">("progress");
	const [progressStateTab, setProgressStateTab] = useState<string>("all");
	const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([]);
	const [issueAssigneeFilter, setIssueAssigneeFilter] = useState("all");
	const [issueStatusFilter, setIssueStatusFilter] = useState<string>("all");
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
		assigneeId: issueAssigneeFilter === "all" ? undefined : issueAssigneeFilter,
		status: issueStatusFilter === "all" ? undefined : (issueStatusFilter as IssueStatus),
		q: issueQuery || undefined,
	});
	const deleteAssignee = useDeleteAssignee(formId);
	const deleteIssue = useDeleteIssue(formId);

	const form = detailQuery.data?.form;
	const overall = progressQuery.data?.overall ?? detailQuery.data?.progress;
	const allAssigneeProgress = progressQuery.data?.assignees ?? [];
	const assignees = assigneesQuery.data ?? [];

	const assigneeFilterOptions = useMemo(
		() => [
			{ value: "all", label: "全部责任人" },
			...assignees.map((a) => ({ value: a.id, label: a.display_name })),
		],
		[assignees],
	);

	const filteredAssigneeProgress = useMemo(() => {
		if (progressStateTab === "all") return allAssigneeProgress;
		return allAssigneeProgress.filter(
			(item) => item.progress.state === (progressStateTab as ProgressState),
		);
	}, [allAssigneeProgress, progressStateTab]);

	const toggleSelectAssignee = useCallback((id: string) => {
		setSelectedAssigneeIds((prev) =>
			prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
		);
	}, []);

	const toggleSelectAll = useCallback(() => {
		const visibleIds = filteredAssigneeProgress.map((item) => item.assignee.id);
		const allSelected =
			visibleIds.length > 0 && visibleIds.every((id) => selectedAssigneeIds.includes(id));
		setSelectedAssigneeIds(allSelected ? [] : visibleIds);
	}, [filteredAssigneeProgress, selectedAssigneeIds]);

	const copyDirectLink = useCallback(
		async (assigneeId: string, displayName: string) => {
			if (!form) return;
			const url = `${window.location.origin}/f/${form.share_token}?a=${assigneeId}`;
			try {
				await navigator.clipboard.writeText(url);
				toast.success(`已复制「${displayName}」专属催办直达链接`);
			} catch {
				toast.error("复制失败");
			}
		},
		[form],
	);

	const handleDeleteAssignee = useCallback(
		async (item: AssigneeProgressDTO) => {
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
		},
		[deleteAssignee],
	);

	const progressColumns = useMemo<ColumnDef<AssigneeProgressDTO>[]>(
		() => [
			{
				id: "select",
				header: () => (
					<Checkbox
						aria-label="全选责任人"
						isSelected={
							filteredAssigneeProgress.length > 0 &&
							filteredAssigneeProgress.every((x) =>
								selectedAssigneeIds.includes(x.assignee.id),
							)
						}
						onChange={toggleSelectAll}
					>
						<Checkbox.Content>
							<Checkbox.Control>
								<Checkbox.Indicator />
							</Checkbox.Control>
						</Checkbox.Content>
					</Checkbox>
				),
				cell: ({ row }) => (
					<Checkbox
						aria-label={`选择 ${row.original.assignee.display_name}`}
						isSelected={selectedAssigneeIds.includes(row.original.assignee.id)}
						onChange={() => toggleSelectAssignee(row.original.assignee.id)}
					>
						<Checkbox.Content>
							<Checkbox.Control>
								<Checkbox.Indicator />
							</Checkbox.Control>
						</Checkbox.Content>
					</Checkbox>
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
							className="text-left font-medium text-foreground hover:text-accent"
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
						<ProgressBar
							aria-label="个人整改进度"
							value={p.completion_rate}
							color="success"
							size="sm"
							className="min-w-[140px]"
						>
							<div className="mb-1 flex items-center justify-between text-xs">
								<span className="font-medium text-foreground">
									{p.rectified} / {p.total}
									{p.rejected > 0 && (
										<span className="ml-1 text-danger">
											（退回 {p.rejected}）
										</span>
									)}
								</span>
								<ProgressBar.Output className="text-muted" />
							</div>
							<ProgressBar.Track>
								<ProgressBar.Fill />
							</ProgressBar.Track>
						</ProgressBar>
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
					<span className="whitespace-nowrap text-xs text-muted">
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
								isIconOnly
								onPress={() => void handleDeleteAssignee(item)}
								aria-label="移除责任人"
							>
								<Trash2 className="size-3.5 text-danger" />
							</Button>
						</div>
					);
				},
			},
		],
		[
			filteredAssigneeProgress,
			selectedAssigneeIds,
			toggleSelectAll,
			toggleSelectAssignee,
			copyDirectLink,
			handleDeleteAssignee,
		],
	);

	const progressTable = useReactTable({
		data: filteredAssigneeProgress,
		columns: progressColumns,
		getCoreRowModel: getCoreRowModel(),
	});

	if (detailQuery.isLoading) {
		return (
			<PageShell>
				<div className="flex items-center justify-center gap-2 py-20 text-sm text-muted">
					<Spinner size="sm" />
					正在加载表单工作台...
				</div>
			</PageShell>
		);
	}

	if (!form) {
		return (
			<PageShell>
				<div className="py-16 text-center text-sm text-muted">
					未找到该表单，
					<Link to="/admin" className="text-accent underline">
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
							className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
						>
							<ArrowLeft className="size-3.5" />
							返回表单列表
						</Link>
						<span className="text-border">/</span>
						<span className="text-sm font-semibold text-foreground">{form.title}</span>
						<FormStatusBadge status={form.status} />
					</div>

					<Tabs
						selectedKey={activeTab}
						onSelectionChange={(k) =>
							setActiveTab(String(k) as "progress" | "issues" | "export")
						}
					>
						<Tabs.ListContainer>
							<Tabs.List aria-label="表单工作区切换">
								<Tabs.Tab id="progress">
									<Users className="size-3.5" />
									整改进度与名单 ({allAssigneeProgress.length})
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="issues">
									<ListChecks className="size-3.5" />
									问题与核验 ({overall?.total ?? 0})
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="export">
									<FileArchive className="size-3.5" />
									{selectedAssigneeIds.length > 0
										? `打包导出 (已选 ${selectedAssigneeIds.length} 人)`
										: "打包导出"}
									<Tabs.Indicator />
								</Tabs.Tab>
							</Tabs.List>
						</Tabs.ListContainer>
					</Tabs>
				</div>
			}
		>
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
						<Tabs
							selectedKey={progressStateTab}
							onSelectionChange={(k) => setProgressStateTab(String(k))}
						>
							<Tabs.ListContainer>
								<Tabs.List aria-label="按整改进度筛选">
									<Tabs.Tab id="all">
										全部
										<Tabs.Indicator />
									</Tabs.Tab>
									<Tabs.Tab id="not_started">
										未开始
										<Tabs.Indicator />
									</Tabs.Tab>
									<Tabs.Tab id="in_progress">
										进行中
										<Tabs.Indicator />
									</Tabs.Tab>
									<Tabs.Tab id="completed">
										已完成
										<Tabs.Indicator />
									</Tabs.Tab>
								</Tabs.List>
							</Tabs.ListContainer>
						</Tabs>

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
						<div className="rounded-2xl border border-dashed border-border py-12 text-center text-sm text-muted">
							暂无责任人记录，点击「批量导入 /
							复制名单」或直接「添加问题」时新建责任人。
						</div>
					) : (
						<div className="overflow-x-auto rounded-2xl border border-border">
							<table className="w-full border-collapse text-left text-sm">
								<thead>
									{progressTable.getHeaderGroups().map((hg) => (
										<tr
											key={hg.id}
											className="border-b border-border bg-default/40"
										>
											{hg.headers.map((header) => (
												<th
													key={header.id}
													className="px-4 py-3 text-xs font-semibold text-muted last:text-right"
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
								<tbody className="divide-y divide-border bg-surface">
									{progressTable.getRowModel().rows.map((row) => (
										<tr key={row.id} className="hover:bg-default/30">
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
					<div className="flex flex-wrap items-center gap-2.5">
						<AppSelect
							ariaLabel="按责任人筛选"
							options={assigneeFilterOptions}
							value={issueAssigneeFilter}
							onChange={setIssueAssigneeFilter}
							fullWidth={false}
							className="w-44"
						/>
						<AppSelect
							ariaLabel="按问题状态筛选"
							options={ISSUE_STATUS_OPTIONS}
							value={issueStatusFilter}
							onChange={setIssueStatusFilter}
							fullWidth={false}
							className="w-36"
						/>
						<SearchField
							aria-label="搜索问题描述或姓名"
							value={issueQuery}
							onChange={setIssueQuery}
							className="min-w-[200px] flex-1 sm:max-w-xs"
						>
							<SearchField.Group>
								<SearchField.SearchIcon />
								<SearchField.Input placeholder="搜索问题描述或姓名..." />
								<SearchField.ClearButton />
							</SearchField.Group>
						</SearchField>
					</div>

					{issuesQuery.isLoading ? (
						<div className="flex items-center justify-center gap-2 py-12 text-sm text-muted">
							<Spinner size="sm" />
							加载问题列表...
						</div>
					) : (issuesQuery.data ?? []).length === 0 ? (
						<div className="rounded-2xl border border-dashed border-border py-12 text-center text-sm text-muted">
							暂无匹配的问题项，点击右上角「添加问题」即可录入。
						</div>
					) : (
						<div className="space-y-3">
							{(issuesQuery.data ?? []).map((iss) => (
								<Card key={iss.id}>
									<Card.Header className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
										<div className="flex flex-wrap items-center gap-2">
											<Chip size="sm" variant="secondary">
												{iss.assignee_label
													? `${iss.assignee_name}（${iss.assignee_label}）`
													: iss.assignee_name}
											</Chip>
											<IssueStatusBadge status={iss.status} />
											<span className="text-xs text-muted">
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
												isIconOnly
												onPress={() => setEditingIssue(iss)}
												aria-label="编辑问题"
											>
												<Edit3 className="size-3.5" />
											</Button>
											<Button
												size="sm"
												variant="ghost"
												isIconOnly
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
												<Trash2 className="size-3.5 text-danger" />
											</Button>
										</div>
									</Card.Header>

									<Card.Content className="grid grid-cols-1 gap-4 pt-3 lg:grid-cols-2">
										<div className="space-y-2 rounded-xl bg-default/40 p-3.5">
											<p className="text-xs font-semibold text-muted">
												原问题
											</p>
											{iss.description && (
												<p className="whitespace-pre-wrap text-sm text-foreground">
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
															className="aspect-square overflow-hidden rounded-lg border border-border bg-surface"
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
												<p className="text-xs text-muted">无问题原图</p>
											)}
										</div>

										<div className="space-y-2 rounded-xl bg-success/5 p-3.5 ring-1 ring-success/15">
											<div className="flex items-center justify-between">
												<p className="text-xs font-semibold text-foreground">
													整改反馈
												</p>
												{iss.rectification?.submitted_at && (
													<span className="text-[11px] text-muted">
														{formatDateTime(
															iss.rectification.submitted_at,
														)}
													</span>
												)}
											</div>
											{iss.status === "rejected" &&
												iss.rectification?.rejected_reason && (
													<Alert status="danger">
														<Alert.Indicator />
														<Alert.Content>
															<Alert.Description>
																退回原因：
																{iss.rectification.rejected_reason}
															</Alert.Description>
														</Alert.Content>
													</Alert>
												)}
											{iss.rectification ? (
												<>
													{iss.rectification.note && (
														<p className="whitespace-pre-wrap text-sm text-foreground">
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
																className="aspect-square overflow-hidden rounded-lg border border-success/30 bg-surface"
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
												<p className="py-4 text-xs text-muted">
													责任人尚未上传整改照片
												</p>
											)}
										</div>
									</Card.Content>
								</Card>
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
			? "text-success"
			: tone === "warning"
				? "text-warning"
				: tone === "danger"
					? "text-danger"
					: tone === "accent"
						? "text-accent"
						: "text-foreground";
	return (
		<Card variant="secondary">
			<Card.Content className="px-4 py-3">
				<p className="text-xs text-muted">{label}</p>
				<p className={`mt-1 text-xl font-semibold tracking-tight ${valueColor}`}>{value}</p>
			</Card.Content>
		</Card>
	);
}

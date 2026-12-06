import type { FormStatus, FormSummaryDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import {
	useAdminAssignees,
	useAdminForms,
	useCreateGlobalExport,
	useDeleteForm,
	useGlobalExports,
	useUpdateFormById,
} from "@features/admin-forms/api/forms-api";
import { DuplicateFormDialog } from "@features/admin-forms/ui/DuplicateFormDialog";
import { FormModal } from "@features/admin-forms/ui/FormModal";
import { ShareLinkDialog } from "@features/admin-forms/ui/ShareLinkDialog";
import {
	Button,
	Card,
	Checkbox,
	Chip,
	ProgressBar,
	SearchField,
	Spinner,
	Tabs,
} from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { formatRelativeTime } from "@shared/lib/date";
import { DialogShell } from "@shared/ui/DialogShell";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowRight,
	BarChart3,
	Copy,
	FolderArchive,
	LayoutGrid,
	List,
	PauseCircle,
	Pencil,
	PlayCircle,
	Plus,
	Share2,
	Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

interface FormsListSearch {
	status?: FormStatus;
}

export const Route = createFileRoute("/admin/")({
	validateSearch: (search: Record<string, unknown>): FormsListSearch => {
		const raw = search.status;
		if (raw === "open" || raw === "draft" || raw === "closed") {
			return { status: raw };
		}
		return {};
	},
	component: AdminFormsListPage,
});

/** A1 表单管理控制台（支持搜索筛选、表格/卡片视图、多选批量导出、快捷编辑/状态切换/复制/删除）。 */
function AdminFormsListPage() {
	const { status } = Route.useSearch();
	const navigate = useNavigate();
	const [search, setSearch] = useState("");
	const [viewMode, setViewMode] = useState<"table" | "grid">("table");
	const [selectedIds, setSelectedIds] = useState<string[]>([]);

	const [shareTarget, setShareTarget] = useState<FormSummaryDTO | null>(null);
	const [editingTarget, setEditingTarget] = useState<FormSummaryDTO | null>(null);
	const [duplicateTarget, setDuplicateTarget] = useState<FormSummaryDTO | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<FormSummaryDTO | null>(null);

	const activeStatus: "all" | FormStatus = status ?? "all";
	const { data: allForms = [], isLoading } = useAdminForms("", "");
	const { data: shareAssignees = [] } = useAdminAssignees(shareTarget?.id ?? "");
	const updateForm = useUpdateFormById();
	const deleteForm = useDeleteForm();
	const createGlobalExport = useCreateGlobalExport();
	const { data: globalJobs = [] } = useGlobalExports();
	const autoDownloadJobId = useRef<string | null>(null);

	useEffect(() => {
		if (!autoDownloadJobId.current) return;
		const matched = globalJobs.find((j) => j.id === autoDownloadJobId.current);
		if (!matched) return;
		if (matched.status === "completed" && matched.download_url) {
			autoDownloadJobId.current = null;
			toast.success("所选表单导出包已生成，正在开始下载");
			const a = document.createElement("a");
			a.href = matched.download_url;
			a.download = "";
			document.body.appendChild(a);
			a.click();
			a.remove();
		} else if (matched.status === "failed") {
			autoDownloadJobId.current = null;
			toast.error(matched.error_message || "批量导出失败");
		}
	}, [globalJobs]);

	const filteredForms = useMemo(() => {
		const q = search.trim().toLowerCase();
		return allForms.filter((f) => {
			if (activeStatus !== "all" && f.status !== activeStatus) return false;
			if (
				q &&
				!f.title.toLowerCase().includes(q) &&
				!f.description.toLowerCase().includes(q)
			) {
				return false;
			}
			return true;
		});
	}, [allForms, activeStatus, search]);

	const filteredIds = useMemo(() => filteredForms.map((f) => f.id), [filteredForms]);
	const allVisibleSelected =
		filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id));

	const toggleSelect = (id: string) => {
		setSelectedIds((prev) =>
			prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
		);
	};

	const toggleSelectAllVisible = () => {
		if (allVisibleSelected) {
			setSelectedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
		} else {
			setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
		}
	};

	const reviewHighlight = useMemo(() => {
		const openWithSubmissions = allForms.filter(
			(f) => f.status === "open" && (f.progress.rectified > 0 || f.progress.partial > 0),
		);
		const totalSubmitted = openWithSubmissions.reduce(
			(acc, item) => acc + item.progress.rectified + item.progress.partial,
			0,
		);
		return {
			count: totalSubmitted,
			firstFormId: openWithSubmissions[0]?.id ?? null,
		};
	}, [allForms]);

	const handleSelectTab = (next: string) => {
		void navigate({
			to: "/admin",
			search: next === "all" ? {} : { status: next as FormStatus },
		});
	};

	const openFormTarget = (item: FormSummaryDTO) => {
		if (item.status === "draft") {
			void navigate({ to: "/admin/forms/$formId/setup", params: { formId: item.id } });
			return;
		}
		void navigate({ to: "/admin/forms/$formId", params: { formId: item.id } });
	};

	const handleQuickToggleStatus = async (item: FormSummaryDTO) => {
		const nextStatus: FormStatus = item.status === "open" ? "closed" : "open";
		try {
			await updateForm.mutateAsync({ formId: item.id, status: nextStatus });
			toast.success(
				nextStatus === "open"
					? `「${item.title}」已开启收集`
					: `「${item.title}」已关闭收集`,
			);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "切换状态失败");
		}
	};

	const handleConfirmDelete = async () => {
		if (!deleteTarget) return;
		try {
			await deleteForm.mutateAsync(deleteTarget.id);
			setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id));
			toast.success(`已删除表单「${deleteTarget.title}」`);
			setDeleteTarget(null);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "删除表单失败");
		}
	};

	const handleBatchExport = async () => {
		if (selectedIds.length === 0) return;
		try {
			const job = await createGlobalExport.mutateAsync({ form_ids: selectedIds });
			autoDownloadJobId.current = job.id;
			toast.info(`正在打包所选 ${selectedIds.length} 个表单的 Excel 与照片，完成后自动下载…`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "创建批量导出任务失败");
		}
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{/* 页头 */}
			<header className="shrink-0 px-5 pt-6 pb-4 md:px-8">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div className="space-y-1">
						<h1 className="text-xl font-semibold tracking-tight text-foreground">
							{activeStatus === "open"
								? "收集中"
								: activeStatus === "draft"
									? "草稿"
									: activeStatus === "closed"
										? "已关闭"
										: "表单管理"}
						</h1>
						<p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
							<span>
								统一管理整改表单，支持快捷编辑、启停收集、复制模板、删除与多选批量打包导出。
							</span>
							{reviewHighlight.count > 0 && reviewHighlight.firstFormId && (
								<Link
									to="/admin/forms/$formId"
									params={{ formId: reviewHighlight.firstFormId }}
									search={{ tab: "submissions" }}
									className="inline-flex items-center gap-0.5 font-medium text-warning hover:underline"
								>
									{reviewHighlight.count} 条整改可复核
									<ArrowRight className="size-3" />
								</Link>
							)}
						</p>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<Button
							size="sm"
							variant="secondary"
							onPress={() => void navigate({ to: "/admin/reports" })}
						>
							<BarChart3 className="size-3.5" />
							每日进度与导出
						</Button>
						<Button
							size="sm"
							variant="primary"
							onPress={() => void navigate({ to: "/admin/forms/new" })}
						>
							<Plus className="size-4" />
							新建表单
						</Button>
					</div>
				</div>

				{/* 筛选、搜索与视图切换栏 */}
				<div className="mt-5 flex flex-wrap items-center justify-between gap-3">
					<Tabs
						selectedKey={activeStatus}
						onSelectionChange={(k) => handleSelectTab(String(k))}
					>
						<Tabs.ListContainer>
							<Tabs.List aria-label="按表单状态筛选">
								<Tabs.Tab id="all">
									全部
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="open">
									收集中
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="draft">
									草稿
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="closed">
									已关闭
									<Tabs.Indicator />
								</Tabs.Tab>
							</Tabs.List>
						</Tabs.ListContainer>
					</Tabs>

					<div className="flex w-full items-center gap-2 sm:w-auto">
						<SearchField
							aria-label="搜索表单标题"
							value={search}
							onChange={setSearch}
							className="flex-1 sm:w-64"
						>
							<SearchField.Group>
								<SearchField.SearchIcon />
								<SearchField.Input placeholder="搜索表单标题…" />
								<SearchField.ClearButton />
							</SearchField.Group>
						</SearchField>

						<div className="inline-flex shrink-0 rounded-xl border border-border bg-surface-secondary p-0.5">
							<button
								type="button"
								onClick={() => setViewMode("table")}
								aria-label="表格视图"
								title="表格视图"
								className={cn(
									"flex size-8 items-center justify-center rounded-lg transition",
									viewMode === "table"
										? "bg-white text-zinc-950 shadow-2xs"
										: "text-zinc-500 hover:text-zinc-900",
								)}
							>
								<List className="size-4" />
							</button>
							<button
								type="button"
								onClick={() => setViewMode("grid")}
								aria-label="卡片视图"
								title="卡片视图"
								className={cn(
									"flex size-8 items-center justify-center rounded-lg transition",
									viewMode === "grid"
										? "bg-white text-zinc-950 shadow-2xs"
										: "text-zinc-500 hover:text-zinc-900",
								)}
							>
								<LayoutGrid className="size-4" />
							</button>
						</div>
					</div>
				</div>

				{/* 多选批量操作条 */}
				{selectedIds.length > 0 && (
					<div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/25 bg-accent/5 px-3.5 py-2 text-xs">
						<div className="flex items-center gap-2">
							<Chip size="sm" color="accent" variant="soft">
								已选 {selectedIds.length} 个表单
							</Chip>
							<button
								type="button"
								onClick={() => setSelectedIds([])}
								className="text-muted underline hover:text-foreground"
							>
								清空选择
							</button>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							<Button
								size="sm"
								variant="secondary"
								onPress={() =>
									void navigate({
										to: "/admin/reports",
										search: { formIds: selectedIds.join(",") },
									})
								}
							>
								<BarChart3 className="size-3.5" />
								查看每日进度
							</Button>
							<Button
								size="sm"
								variant="primary"
								onPress={() => void handleBatchExport()}
								isDisabled={createGlobalExport.isPending}
							>
								<FolderArchive className="size-3.5" />
								{createGlobalExport.isPending
									? "提交中…"
									: `批量导出已选 (${selectedIds.length})`}
							</Button>
						</div>
					</div>
				)}
			</header>

			{/* 表单数据区 */}
			<div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 md:px-8">
				{isLoading ? (
					<div className="flex items-center justify-center gap-2 py-20 text-xs text-muted">
						<Spinner size="sm" />
						加载表单列表中…
					</div>
				) : filteredForms.length === 0 ? (
					<Card variant="secondary" className="py-16 text-center">
						<Card.Content className="items-center gap-2">
							<p className="text-sm font-semibold text-foreground">
								{search || activeStatus !== "all"
									? "没有符合条件的表单"
									: "还没有整改表单"}
							</p>
							<p className="text-xs text-muted">
								{search || activeStatus !== "all"
									? "尝试清空搜索条件或切换状态筛选"
									: "点击「新建表单」，导入名单并配置好整改问题即可发出共用链接"}
							</p>
							{!search && activeStatus === "all" && (
								<Button
									size="sm"
									variant="primary"
									onPress={() => void navigate({ to: "/admin/forms/new" })}
									className="mt-2"
								>
									<Plus className="size-4" />
									新建第一个表单
								</Button>
							)}
						</Card.Content>
					</Card>
				) : viewMode === "table" ? (
					<Card className="overflow-hidden p-0">
						<div className="overflow-x-auto">
							<table className="w-full min-w-[780px] border-collapse text-left">
								<thead>
									<tr className="border-b border-border bg-surface-secondary text-xs font-medium text-muted">
										<th className="w-10 px-3 py-3 text-center">
											<Checkbox
												aria-label="全选当前表单"
												isSelected={allVisibleSelected}
												onChange={toggleSelectAllVisible}
											>
												<Checkbox.Content>
													<Checkbox.Control>
														<Checkbox.Indicator />
													</Checkbox.Control>
												</Checkbox.Content>
											</Checkbox>
										</th>
										<th className="px-3 py-3">表单</th>
										<th className="w-24 px-3 py-3">状态</th>
										<th className="w-60 px-3 py-3">
											整改进度（完全整改/总数）
										</th>
										<th className="w-32 px-3 py-3">最近提交</th>
										<th className="w-56 px-4 py-3 text-right">管理操作</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-border text-xs">
									{filteredForms.map((item) => {
										const pct = item.progress.completion_rate;
										const isSelected = selectedIds.includes(item.id);
										return (
											<tr
												key={item.id}
												onClick={() => openFormTarget(item)}
												className={cn(
													"group cursor-pointer transition hover:bg-surface-secondary/70",
													isSelected && "bg-accent/5",
												)}
											>
												<td
													className="px-3 py-3.5 text-center"
													onClick={(e) => e.stopPropagation()}
												>
													<Checkbox
														aria-label={`选择表单 ${item.title}`}
														isSelected={isSelected}
														onChange={() => toggleSelect(item.id)}
													>
														<Checkbox.Content>
															<Checkbox.Control>
																<Checkbox.Indicator />
															</Checkbox.Control>
														</Checkbox.Content>
													</Checkbox>
												</td>

												<td className="px-3 py-3.5">
													<div className="min-w-0">
														<p className="truncate text-sm font-medium text-foreground">
															{item.title}
														</p>
														<p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
															<span className="truncate">
																{item.description ||
																	`${item.assignee_count} 位责任人 · ${item.progress.total} 条问题`}
															</span>
															{item.unassigned_count > 0 && (
																<span className="font-medium text-warning">
																	· 未指派 {item.unassigned_count}
																</span>
															)}
															{item.progress.rejected > 0 && (
																<span className="font-medium text-danger">
																	· 驳回 {item.progress.rejected}
																</span>
															)}
														</p>
													</div>
												</td>

												<td className="px-3 py-3.5">
													<FormStatusBadge status={item.status} />
												</td>

												<td className="px-3 py-3.5">
													{item.status === "draft" &&
													item.progress.total === 0 ? (
														<span className="text-muted">
															{item.assignee_count > 0
																? `已导入 ${item.assignee_count} 位责任人`
																: "尚未发布"}
														</span>
													) : (
														<div className="space-y-1.5">
															<div className="flex items-center justify-between gap-2 text-[11px]">
																<span className="font-medium text-foreground tabular-nums">
																	{item.progress.rectified} /{" "}
																	{item.progress.total}
																	{item.progress.partial > 0 && (
																		<span className="ml-1.5 font-normal text-accent">
																			· 部分{" "}
																			{item.progress.partial}
																		</span>
																	)}
																</span>
																<span className="text-muted tabular-nums">
																	{pct}%
																</span>
															</div>
															<ProgressBar
																aria-label={`${item.title} 整改进度`}
																value={pct}
																size="sm"
																color={
																	pct === 100
																		? "success"
																		: "accent"
																}
															>
																<ProgressBar.Track>
																	<ProgressBar.Fill />
																</ProgressBar.Track>
															</ProgressBar>
														</div>
													)}
												</td>

												<td className="px-3 py-3.5 text-muted tabular-nums">
													{formatRelativeTime(item.latest_submitted_at)}
												</td>

												<td
													className="px-4 py-3.5 text-right"
													onClick={(e) => e.stopPropagation()}
												>
													<div className="inline-flex items-center justify-end gap-1">
														{item.status === "open" ? (
															<Button
																size="sm"
																variant="secondary"
																onPress={() => setShareTarget(item)}
																className="h-7 px-2.5 text-xs"
															>
																<Share2 className="size-3.5" />
																分享
															</Button>
														) : item.status === "draft" ? (
															<Button
																size="sm"
																variant="secondary"
																onPress={() =>
																	void navigate({
																		to: "/admin/forms/$formId/setup",
																		params: { formId: item.id },
																	})
																}
																className="h-7 px-2.5 text-xs"
															>
																继续设置
															</Button>
														) : (
															<Button
																size="sm"
																variant="secondary"
																onPress={() =>
																	void navigate({
																		to: "/admin/forms/$formId",
																		params: { formId: item.id },
																	})
																}
																className="h-7 px-2.5 text-xs"
															>
																工作台
															</Button>
														)}

														<Button
															size="sm"
															variant="ghost"
															isIconOnly
															onPress={() =>
																void handleQuickToggleStatus(item)
															}
															isDisabled={updateForm.isPending}
															aria-label={
																item.status === "open"
																	? `关闭表单 ${item.title}`
																	: `发布表单 ${item.title}`
															}
															className="size-7"
														>
															{item.status === "open" ? (
																<PauseCircle className="size-3.5 text-warning" />
															) : (
																<PlayCircle className="size-3.5 text-emerald-600" />
															)}
														</Button>

														<Button
															size="sm"
															variant="ghost"
															isIconOnly
															onPress={() => setEditingTarget(item)}
															aria-label={`编辑表单 ${item.title}`}
															className="size-7"
														>
															<Pencil className="size-3.5 text-muted" />
														</Button>

														<Button
															size="sm"
															variant="ghost"
															isIconOnly
															onPress={() => setDuplicateTarget(item)}
															aria-label={`复制表单 ${item.title}`}
															className="size-7"
														>
															<Copy className="size-3.5 text-muted" />
														</Button>

														<Button
															size="sm"
															variant="ghost"
															isIconOnly
															onPress={() => setDeleteTarget(item)}
															aria-label={`删除表单 ${item.title}`}
															className="size-7"
														>
															<Trash2 className="size-3.5 text-danger" />
														</Button>
													</div>
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					</Card>
				) : (
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
						{filteredForms.map((item) => {
							const pct = item.progress.completion_rate;
							const isSelected = selectedIds.includes(item.id);
							return (
								<Card
									key={item.id}
									onClick={() => openFormTarget(item)}
									className={cn(
										"cursor-pointer p-4 transition hover:border-zinc-300",
										isSelected && "ring-2 ring-accent/40",
									)}
								>
									<div className="flex h-full flex-col gap-3">
										<div className="flex items-start justify-between gap-2">
											<div className="flex min-w-0 items-start gap-2.5">
												<div
													className="pt-0.5"
													onClick={(e) => e.stopPropagation()}
												>
													<Checkbox
														aria-label={`选择表单 ${item.title}`}
														isSelected={isSelected}
														onChange={() => toggleSelect(item.id)}
													>
														<Checkbox.Content>
															<Checkbox.Control>
																<Checkbox.Indicator />
															</Checkbox.Control>
														</Checkbox.Content>
													</Checkbox>
												</div>
												<div className="min-w-0">
													<p className="truncate text-sm font-semibold text-foreground">
														{item.title}
													</p>
													<p className="mt-0.5 line-clamp-2 text-xs text-muted">
														{item.description ||
															`${item.assignee_count} 位责任人 · ${item.progress.total} 条问题`}
													</p>
												</div>
											</div>
											<FormStatusBadge status={item.status} />
										</div>

										<div className="space-y-1.5">
											<div className="flex items-center justify-between text-xs tabular-nums">
												<span className="font-medium text-foreground">
													已整改 {item.progress.rectified} /{" "}
													{item.progress.total}
													{item.progress.partial > 0 && (
														<span className="ml-1.5 font-normal text-accent">
															· 部分 {item.progress.partial}
														</span>
													)}
												</span>
												<span className="text-muted">{pct}%</span>
											</div>
											<ProgressBar
												aria-label={`${item.title} 整改进度`}
												value={pct}
												size="sm"
												color={pct === 100 ? "success" : "accent"}
											>
												<ProgressBar.Track>
													<ProgressBar.Fill />
												</ProgressBar.Track>
											</ProgressBar>
											<div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
												<span>{item.assignee_count} 人</span>
												{item.unassigned_count > 0 && (
													<span className="text-warning">
														未指派 {item.unassigned_count}
													</span>
												)}
												{item.progress.rejected > 0 && (
													<span className="text-danger">
														驳回 {item.progress.rejected}
													</span>
												)}
												<span className="ml-auto tabular-nums">
													{formatRelativeTime(item.latest_submitted_at)}
												</span>
											</div>
										</div>

										<div
											className="mt-auto flex items-center justify-between border-t border-border pt-2.5"
											onClick={(e) => e.stopPropagation()}
										>
											{item.status === "open" ? (
												<Button
													size="sm"
													variant="secondary"
													onPress={() => setShareTarget(item)}
													className="h-7 px-2.5 text-xs"
												>
													<Share2 className="size-3.5" />
													分享
												</Button>
											) : (
												<Button
													size="sm"
													variant="secondary"
													onPress={() => openFormTarget(item)}
													className="h-7 px-2.5 text-xs"
												>
													{item.status === "draft"
														? "继续设置"
														: "进入工作台"}
												</Button>
											)}
											<div className="flex items-center gap-0.5">
												<Button
													size="sm"
													variant="ghost"
													isIconOnly
													onPress={() =>
														void handleQuickToggleStatus(item)
													}
													aria-label={
														item.status === "open"
															? `关闭表单 ${item.title}`
															: `发布表单 ${item.title}`
													}
													className="size-7"
												>
													{item.status === "open" ? (
														<PauseCircle className="size-3.5 text-warning" />
													) : (
														<PlayCircle className="size-3.5 text-emerald-600" />
													)}
												</Button>
												<Button
													size="sm"
													variant="ghost"
													isIconOnly
													onPress={() => setEditingTarget(item)}
													aria-label={`编辑表单 ${item.title}`}
													className="size-7"
												>
													<Pencil className="size-3.5 text-muted" />
												</Button>
												<Button
													size="sm"
													variant="ghost"
													isIconOnly
													onPress={() => setDuplicateTarget(item)}
													aria-label={`复制表单 ${item.title}`}
													className="size-7"
												>
													<Copy className="size-3.5 text-muted" />
												</Button>
												<Button
													size="sm"
													variant="ghost"
													isIconOnly
													onPress={() => setDeleteTarget(item)}
													aria-label={`删除表单 ${item.title}`}
													className="size-7"
												>
													<Trash2 className="size-3.5 text-danger" />
												</Button>
											</div>
										</div>
									</div>
								</Card>
							);
						})}
					</div>
				)}
			</div>

			{shareTarget && (
				<ShareLinkDialog
					open={Boolean(shareTarget)}
					onClose={() => setShareTarget(null)}
					form={shareTarget}
					assignees={shareAssignees}
				/>
			)}

			{editingTarget && (
				<FormModal
					key={editingTarget.id}
					open={Boolean(editingTarget)}
					onClose={() => setEditingTarget(null)}
					editing={editingTarget}
				/>
			)}

			{duplicateTarget && (
				<DuplicateFormDialog
					key={duplicateTarget.id}
					open={Boolean(duplicateTarget)}
					onClose={() => setDuplicateTarget(null)}
					sourceForm={duplicateTarget}
					onDuplicated={(created) =>
						void navigate({
							to: "/admin/forms/$formId/setup",
							params: { formId: created.id },
						})
					}
				/>
			)}

			{deleteTarget && (
				<DialogShell
					open={Boolean(deleteTarget)}
					onClose={() => setDeleteTarget(null)}
					title="确认删除表单"
					description={`删除后「${deleteTarget.title}」下的所有责任人、问题项、整改记录与照片将被永久清除，无法恢复。`}
					size="sm"
					footer={
						<>
							<Button
								variant="outline"
								onPress={() => setDeleteTarget(null)}
								isDisabled={deleteForm.isPending}
							>
								取消
							</Button>
							<Button
								variant="danger"
								onPress={() => void handleConfirmDelete()}
								isDisabled={deleteForm.isPending}
							>
								<Trash2 className="size-3.5" />
								{deleteForm.isPending ? "删除中…" : "确认删除"}
							</Button>
						</>
					}
				>
					<p className="rounded-xl border border-danger/25 bg-danger/5 px-3.5 py-2.5 text-xs text-danger">
						该表单当前包含 {deleteTarget.assignee_count} 位责任人与{" "}
						{deleteTarget.progress.total} 条整改问题。如需留档，建议先批量导出 ZIP。
					</p>
				</DialogShell>
			)}
		</div>
	);
}

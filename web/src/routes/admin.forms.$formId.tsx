import type { CollectionMode, FormStatus, IssueDTO, IssueStatus } from "@entities/form/model/types";
import {
	AssigneeStatusDot,
	FormStatusBadge,
	IssueStatusBadge,
} from "@entities/form/ui/StatusBadge";
import {
	useAdminAssignees,
	useAdminFormDetail,
	useAdminIssues,
	useAdminProgress,
	useBatchPasteAssignees,
	useDeleteAssignee,
	useDeleteForm,
	useDeleteIssue,
	useUpdateForm,
} from "@features/admin-forms/api/forms-api";
import { ExportDialog } from "@features/admin-forms/ui/ExportDialog";
import { QuickAddIssueDialog } from "@features/admin-forms/ui/QuickAddIssueDialog";
import { RejectIssueDialog } from "@features/admin-forms/ui/RejectIssueDialog";
import { ShareLinkDialog } from "@features/admin-forms/ui/ShareLinkDialog";
import { Button, Input, SearchField, Spinner, Switch, TextArea } from "@heroui/react";
import { parseAssigneePaste } from "@shared/lib/assignee-parser";
import { cn } from "@shared/lib/cn";
import { formatDateTime, formatRelativeTime } from "@shared/lib/date";
import { AppSelect } from "@shared/ui/AppSelect";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	AlertTriangle,
	ArrowLeft,
	ArrowRight,
	Check,
	ChevronRight,
	Copy,
	Download,
	FolderArchive,
	KeyRound,
	Plus,
	RotateCcw,
	Share2,
	Trash2,
	UserPlus,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

type WorkspaceTab = "overview" | "submissions" | "assignees" | "settings";

interface FormWorkspaceSearch {
	tab?: WorkspaceTab;
	assigneeId?: string;
	issueId?: string;
}

export const Route = createFileRoute("/admin/forms/$formId")({
	validateSearch: (search: Record<string, unknown>): FormWorkspaceSearch => {
		const rawTab = search.tab;
		const tab: WorkspaceTab | undefined =
			rawTab === "overview" ||
			rawTab === "submissions" ||
			rawTab === "assignees" ||
			rawTab === "settings"
				? rawTab
				: undefined;
		return {
			tab,
			assigneeId: typeof search.assigneeId === "string" ? search.assigneeId : undefined,
			issueId: typeof search.issueId === "string" ? search.issueId : undefined,
		};
	},
	component: AdminFormWorkspacePage,
});

/**
 * 表单工作台（设计稿 A2 表单概览 + A3 提交记录双栏复核 + 责任人名单 + 表单设置）。
 */
function AdminFormWorkspacePage() {
	const { formId } = Route.useParams();
	const search = Route.useSearch();
	const navigate = useNavigate();

	const activeTab: WorkspaceTab = search.tab ?? "overview";

	const { data: detail, isLoading: detailLoading } = useAdminFormDetail(formId);
	const { data: progressData } = useAdminProgress(formId);
	const { data: assignees = [] } = useAdminAssignees(formId);
	const { data: allIssues = [], isLoading: issuesLoading } = useAdminIssues(formId, {});

	const updateForm = useUpdateForm(formId);
	const deleteForm = useDeleteForm();
	const deleteIssue = useDeleteIssue(formId);
	const batchPaste = useBatchPasteAssignees(formId);
	const deleteAssignee = useDeleteAssignee(formId);

	// 弹窗状态
	const [shareOpen, setShareOpen] = useState(false);
	const [exportOpen, setExportOpen] = useState(false);
	const [quickAddOpen, setQuickAddOpen] = useState(false);
	const [rejectTarget, setRejectTarget] = useState<IssueDTO | null>(null);
	const [copiedLink, setCopiedLink] = useState(false);

	// A2 概览内「责任人」筛选
	const [overviewFilter, setOverviewFilter] = useState<"all" | "unsubmitted" | "rejected">("all");

	// A3 提交记录双栏复核筛选与选中态
	const [statusFilter, setStatusFilter] = useState<"all" | IssueStatus>("all");
	const [assigneeFilter, setAssigneeFilter] = useState<string>(search.assigneeId ?? "all");
	const [issueSearch, setIssueSearch] = useState("");
	const [selectedIssueId, setSelectedIssueId] = useState<string | null>(search.issueId ?? null);
	const [lightbox, setLightbox] = useState<{
		images: Array<{ url: string; alt?: string }>;
		index: number;
	} | null>(null);

	// 责任人 Tab 粘贴文本
	const [pasteText, setPasteText] = useState("");

	// 设置 Tab 本地状态
	const [editTitle, setEditTitle] = useState("");
	const [editDesc, setEditDesc] = useState("");
	const [editMode, setEditMode] = useState<CollectionMode>("self_report");
	const [editRequireNote, setEditRequireNote] = useState(false);
	const [editMaxItems, setEditMaxItems] = useState(0);
	const [editStatus, setEditStatus] = useState<FormStatus>("open");

	useEffect(() => {
		if (detail?.form) {
			setEditTitle(detail.form.title);
			setEditDesc(detail.form.description);
			setEditMode(detail.form.collection_mode);
			setEditRequireNote(detail.form.require_rectification_note);
			setEditMaxItems(detail.form.max_items_per_assignee);
			setEditStatus(detail.form.status);
		}
	}, [detail?.form]);

	useEffect(() => {
		if (search.assigneeId) {
			setAssigneeFilter(search.assigneeId);
		}
		if (search.issueId) {
			setSelectedIssueId(search.issueId);
		}
	}, [search.assigneeId, search.issueId]);

	const form = detail?.form;
	const isSelfReport = (form?.collection_mode ?? "self_report") === "self_report";
	const assigneeProgressList = progressData?.assignees ?? [];
	const recentActivity = progressData?.recent_activity ?? [];

	const submittedAssigneeCount = progressData?.submitted_assignee_count ?? 0;
	const totalAssignees = assigneeProgressList.length;
	const unsubmittedCount = Math.max(0, totalAssignees - submittedAssigneeCount);
	const todaySubmittedCount = progressData?.today_submitted_count ?? 0;

	const receivedCount =
		(progressData?.overall.rectified ?? 0) + (progressData?.overall.rejected ?? 0);
	const rejectedCount = progressData?.overall.rejected ?? 0;

	const filteredOverviewAssignees = useMemo(() => {
		return assigneeProgressList.filter((ap) => {
			if (overviewFilter === "unsubmitted") {
				return ap.progress.rectified === 0 && ap.progress.rejected === 0;
			}
			if (overviewFilter === "rejected") {
				return ap.progress.rejected > 0;
			}
			return true;
		});
	}, [assigneeProgressList, overviewFilter]);

	const filteredIssues = useMemo(() => {
		const q = issueSearch.trim().toLowerCase();
		return allIssues.filter((iss) => {
			if (statusFilter !== "all" && iss.status !== statusFilter) return false;
			if (assigneeFilter !== "all" && iss.assignee_id !== assigneeFilter) return false;
			if (
				q &&
				!iss.description.toLowerCase().includes(q) &&
				!iss.assignee_name.toLowerCase().includes(q) &&
				!iss.assignee_label.toLowerCase().includes(q)
			) {
				return false;
			}
			return true;
		});
	}, [allIssues, statusFilter, assigneeFilter, issueSearch]);

	const activeIssue = useMemo(() => {
		if (filteredIssues.length === 0) return null;
		const matched = filteredIssues.find((i) => i.id === selectedIssueId);
		return matched ?? filteredIssues[0];
	}, [filteredIssues, selectedIssueId]);

	const existingKeys = useMemo(
		() => new Set(assignees.map((a) => `${a.name}\u0000${a.label}`)),
		[assignees],
	);
	const pastePreview = useMemo(
		() => parseAssigneePaste(pasteText, existingKeys),
		[pasteText, existingKeys],
	);

	const switchTab = (tab: WorkspaceTab, extra?: { assigneeId?: string; issueId?: string }) => {
		if (tab === "submissions" && !extra?.assigneeId && activeTab !== "submissions") {
			setAssigneeFilter("all");
		}
		void navigate({
			to: "/admin/forms/$formId",
			params: { formId },
			search: {
				tab,
				...(extra?.assigneeId ? { assigneeId: extra.assigneeId } : {}),
				...(extra?.issueId ? { issueId: extra.issueId } : {}),
			},
		});
	};

	if (detailLoading || !form) {
		return (
			<div className="flex flex-1 items-center justify-center gap-2 text-xs text-zinc-500">
				<Spinner size="sm" />
				正在加载表单工作台…
			</div>
		);
	}

	const shareUrl = `${window.location.origin}/f/${form.share_token}`;

	const handleCopyShareUrl = async () => {
		try {
			await navigator.clipboard.writeText(shareUrl);
			setCopiedLink(true);
			toast.success("分享链接已复制");
			setTimeout(() => setCopiedLink(false), 1800);
		} catch {
			toast.error("复制失败");
		}
	};

	const handleCopyDirectUrl = async (assigneeId: string, name: string) => {
		try {
			await navigator.clipboard.writeText(`${shareUrl}?a=${assigneeId}`);
			toast.success(`已复制「${name}」的单人直达链接`);
		} catch {
			toast.error("复制失败");
		}
	};

	const handleDownloadIssuePhotos = (iss: IssueDTO) => {
		const urls = [
			...iss.original_photos.map((p, i) => ({
				url: p.full_url,
				name: `${iss.assignee_name}_现场_${i + 1}.jpg`,
			})),
			...(iss.rectification?.photos ?? []).map((p, i) => ({
				url: p.full_url,
				name: `${iss.assignee_name}_整改后_${i + 1}.jpg`,
			})),
		];
		if (urls.length === 0) {
			toast.info("当前记录暂无照片");
			return;
		}
		for (const item of urls) {
			const a = document.createElement("a");
			a.href = item.url;
			a.download = item.name;
			a.target = "_blank";
			document.body.appendChild(a);
			a.click();
			a.remove();
		}
		toast.success(`已触发 ${urls.length} 张照片下载`);
	};

	const handleBatchImportAssignees = async () => {
		if (pastePreview.readyCount === 0) return;
		try {
			const res = await batchPaste.mutateAsync(pasteText);
			toast.success(
				`已新增 ${res.created.length} 位责任人${res.skipped > 0 ? `（忽略 ${res.skipped} 条重复）` : ""}`,
			);
			setPasteText("");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "导入失败");
		}
	};

	const handleRemoveAssignee = async (id: string, name: string) => {
		try {
			await deleteAssignee.mutateAsync({ id });
			toast.success(`已移除责任人「${name}」`);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "移除失败";
			if (msg.includes("问题")) {
				if (
					window.confirm(
						`「${name}」名下已有整改记录，强制删除将一并移除其记录，确认继续？`,
					)
				) {
					await deleteAssignee.mutateAsync({ id, force: true });
					toast.success(`已移除「${name}」及其记录`);
				}
				return;
			}
			toast.error(msg);
		}
	};

	const handleSaveSettings = async () => {
		if (!editTitle.trim()) {
			toast.error("表单标题不能为空");
			return;
		}
		try {
			await updateForm.mutateAsync({
				title: editTitle.trim(),
				description: editDesc.trim(),
				collection_mode: editMode,
				require_rectification_note: editRequireNote,
				max_items_per_assignee: editMaxItems,
				status: editStatus,
			});
			toast.success("表单设置已保存");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "保存失败");
		}
	};

	const handleDeleteForm = async () => {
		if (!window.confirm(`确认删除表单「${form.title}」？该操作不可恢复。`)) return;
		try {
			await deleteForm.mutateAsync(form.id);
			toast.success("表单已删除");
			await navigate({ to: "/admin" });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "删除失败");
		}
	};

	const submitPct =
		totalAssignees > 0
			? Math.min(100, Math.round((submittedAssigneeCount / totalAssignees) * 100))
			: 0;

	const tabItems: Array<{ key: WorkspaceTab; label: string; count?: number }> = [
		{ key: "overview", label: "概览" },
		{ key: "submissions", label: "提交记录", count: allIssues.length },
		{ key: "assignees", label: "责任人", count: assignees.length },
		{ key: "settings", label: "设置" },
	];

	const assigneeSelectOptions = [
		{ value: "all", label: "全部责任人" },
		...assignees.map((a) => ({
			value: a.id,
			label: a.label ? `${a.name} · ${a.label}` : a.name,
		})),
	];

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{/* 顶部标题栏 + 操作按钮 + 下划线 Tab */}
			<header className="shrink-0 border-b border-zinc-200/80 px-5 pt-5 md:px-8">
				<div className="flex flex-wrap items-center justify-between gap-3 pb-3">
					<div className="flex min-w-0 items-center gap-2.5">
						<Link
							to="/admin"
							className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900"
							aria-label="返回全部表单"
						>
							<ArrowLeft className="size-4" />
						</Link>
						<h1 className="truncate text-lg font-semibold tracking-tight text-zinc-950 md:text-xl">
							{form.title}
						</h1>
						<FormStatusBadge status={form.status} />
					</div>

					<div className="flex flex-wrap items-center gap-2">
						{form.status === "draft" && (
							<Button
								size="sm"
								variant="secondary"
								onPress={() =>
									void navigate({
										to: "/admin/forms/$formId/setup",
										params: { formId: form.id },
									})
								}
								className="h-8 rounded-lg px-3 text-xs"
							>
								继续向导设置
							</Button>
						)}
						{!isSelfReport && (
							<Button
								size="sm"
								variant="secondary"
								onPress={() => setQuickAddOpen(true)}
								className="h-8 rounded-lg px-3 text-xs"
							>
								<Plus className="size-3.5" />
								下发问题
							</Button>
						)}
						<Button
							size="sm"
							variant="secondary"
							onPress={() => setExportOpen(true)}
							className="h-8 rounded-lg px-3 text-xs"
						>
							<FolderArchive className="size-3.5" />
							导出
						</Button>
						<Button
							size="sm"
							onPress={() => setShareOpen(true)}
							className="h-8 rounded-lg bg-zinc-900 px-3 text-xs text-white hover:bg-zinc-800"
						>
							<Share2 className="size-3.5" />
							分享
						</Button>
					</div>
				</div>

				{/* 极简下划线 Tab 栏 */}
				<nav
					className="-mb-px flex items-center gap-6 overflow-x-auto"
					aria-label="表单视图"
				>
					{tabItems.map((tab) => {
						const active = activeTab === tab.key;
						return (
							<button
								key={tab.key}
								type="button"
								onClick={() => switchTab(tab.key)}
								className={cn(
									"relative flex shrink-0 items-center gap-1.5 pb-2.5 text-xs font-medium whitespace-nowrap transition",
									active ? "text-zinc-950" : "text-zinc-500 hover:text-zinc-900",
								)}
							>
								<span>{tab.label}</span>
								{tab.count !== undefined && (
									<span
										className={cn(
											"rounded-full px-1.5 py-0.2 text-[10px] tabular-nums",
											active
												? "bg-zinc-900 text-white"
												: "bg-zinc-100 text-zinc-500",
										)}
									>
										{tab.count}
									</span>
								)}
								{active && (
									<span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-zinc-950" />
								)}
							</button>
						);
					})}
				</nav>
			</header>

			{/* ======================================================
			    TAB 1: 概览（设计稿 A2）
			   ====================================================== */}
			{activeTab === "overview" && (
				<div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-8">
					<div className="space-y-5">
						{/* 4 张 KPI 卡片 */}
						<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
							<div className="rounded-2xl border border-zinc-200/80 bg-white p-4">
								<p className="text-xs text-zinc-500">提交进度</p>
								<p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 tabular-nums">
									{submittedAssigneeCount}
									<span className="text-sm font-normal text-zinc-400">
										{" "}
										/ {totalAssignees} 人
									</span>
								</p>
								<div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
									<div
										className="h-full rounded-full bg-zinc-900 transition-all"
										style={{ width: `${submitPct}%` }}
									/>
								</div>
							</div>

							<div className="rounded-2xl border border-zinc-200/80 bg-white p-4">
								<p className="text-xs text-zinc-500">收到整改</p>
								<p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 tabular-nums">
									{receivedCount}
									<span className="ml-1 text-sm font-normal text-zinc-400">
										条
									</span>
								</p>
								<p className="mt-2 text-xs text-zinc-400 tabular-nums">
									今天新增 {todaySubmittedCount} 条
								</p>
							</div>

							<div className="rounded-2xl border border-zinc-200/80 bg-white p-4">
								<p className="text-xs text-zinc-500">已驳回</p>
								<p
									className={cn(
										"mt-2 text-2xl font-semibold tracking-tight tabular-nums",
										rejectedCount > 0 ? "text-rose-600" : "text-zinc-950",
									)}
								>
									{rejectedCount}
									<span className="ml-1 text-sm font-normal text-zinc-400">
										条
									</span>
								</p>
								<p className="mt-2 text-xs text-zinc-400">等待责任人重新提交</p>
							</div>

							<div className="rounded-2xl border border-zinc-200/80 bg-white p-4">
								<p className="text-xs text-zinc-500">未提交</p>
								<p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 tabular-nums">
									{unsubmittedCount}
									<span className="ml-1 text-sm font-normal text-zinc-400">
										人
									</span>
								</p>
								<button
									type="button"
									onClick={() => setOverviewFilter("unsubmitted")}
									className="mt-2 inline-flex items-center gap-0.5 text-xs font-medium text-zinc-600 hover:text-zinc-950"
								>
									查看名单
									<ArrowRight className="size-3" />
								</button>
							</div>
						</div>

						{/* 主双栏：左侧责任人表 + 右侧分享链接 & 最近动态 */}
						<div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
							{/* 左栏：责任人表 */}
							<div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white">
								<div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3">
									<h2 className="text-sm font-semibold text-zinc-950">责任人</h2>
									<div className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 p-0.5 text-xs">
										{[
											{ key: "all", label: `全部 ${totalAssignees}` },
											{
												key: "unsubmitted",
												label: `未提交 ${unsubmittedCount}`,
											},
											{
												key: "rejected",
												label: `有驳回 ${assigneeProgressList.filter((a) => a.progress.rejected > 0).length}`,
											},
										].map((f) => (
											<button
												key={f.key}
												type="button"
												onClick={() =>
													setOverviewFilter(
														f.key as "all" | "unsubmitted" | "rejected",
													)
												}
												className={cn(
													"rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition",
													overviewFilter === f.key
														? "bg-white text-zinc-950 shadow-2xs"
														: "text-zinc-500 hover:text-zinc-900",
												)}
											>
												{f.label}
											</button>
										))}
									</div>
								</div>

								{filteredOverviewAssignees.length === 0 ? (
									<div className="py-12 text-center text-xs text-zinc-400">
										{totalAssignees === 0
											? "暂未导入责任人，前往「责任人」标签页即可批量粘贴导入"
											: "当前筛选下没有责任人"}
									</div>
								) : (
									<div className="overflow-x-auto">
										<table className="w-full border-collapse text-left text-xs">
											<thead>
												<tr className="border-b border-zinc-100 bg-zinc-50/60 text-[11px] font-medium text-zinc-400">
													<th className="px-4 py-2">姓名 · 部门</th>
													<th className="w-24 px-4 py-2">已提交</th>
													<th className="w-24 px-4 py-2">状态</th>
													<th className="w-32 px-4 py-2">最近提交</th>
													<th className="w-8 px-2 py-2" />
												</tr>
											</thead>
											<tbody className="divide-y divide-zinc-100">
												{filteredOverviewAssignees.map((ap) => {
													const submittedItems =
														ap.progress.rectified +
														ap.progress.rejected;
													return (
														<tr
															key={ap.assignee.id}
															onClick={() =>
																switchTab("submissions", {
																	assigneeId: ap.assignee.id,
																})
															}
															className="cursor-pointer transition hover:bg-zinc-50"
														>
															<td className="px-4 py-3">
																<span className="font-medium text-zinc-900">
																	{ap.assignee.name}
																</span>
																{ap.assignee.label && (
																	<span className="ml-2 text-zinc-400">
																		{ap.assignee.label}
																	</span>
																)}
															</td>
															<td className="px-4 py-3 tabular-nums text-zinc-700">
																{isSelfReport
																	? `${submittedItems} 条`
																	: `${ap.progress.rectified} / ${ap.progress.total}`}
															</td>
															<td className="px-4 py-3">
																<AssigneeStatusDot
																	rejected={ap.progress.rejected}
																	rectified={
																		ap.progress.rectified
																	}
																	pending={ap.progress.pending}
																	isSelfReport={isSelfReport}
																/>
															</td>
															<td className="px-4 py-3 tabular-nums text-zinc-400">
																{formatRelativeTime(
																	ap.latest_submitted_at,
																)}
															</td>
															<td className="px-2 py-3 text-right text-zinc-300">
																<ChevronRight className="size-4" />
															</td>
														</tr>
													);
												})}
											</tbody>
										</table>
									</div>
								)}
							</div>

							{/* 右栏：分享链接卡片 + 最近动态 */}
							<div className="space-y-4">
								<div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-4">
									<div className="flex items-center justify-between">
										<h3 className="text-sm font-semibold text-zinc-950">
											分享链接
										</h3>
										<button
											type="button"
											onClick={() => setShareOpen(true)}
											className="text-xs font-medium text-zinc-500 hover:text-zinc-950"
										>
											分享设置
										</button>
									</div>

									<div className="flex items-center gap-2">
										<Input
											readOnly
											value={shareUrl}
											fullWidth
											className="bg-zinc-50 font-mono text-[11px]"
										/>
										<Button
											size="sm"
											onPress={() => void handleCopyShareUrl()}
											className="shrink-0 bg-zinc-900 px-3 text-xs text-white hover:bg-zinc-800"
										>
											{copiedLink ? (
												<Check className="size-3.5" />
											) : (
												<Copy className="size-3.5" />
											)}
											{copiedLink ? "已复制" : "复制"}
										</Button>
									</div>

									<div className="flex items-center justify-between text-[11px] text-zinc-500">
										<span className="inline-flex items-center gap-1">
											<KeyRound className="size-3" />
											访问口令 ·{" "}
											{form.has_passcode ? "已开启" : "未开启（免密）"}
										</span>
										<a
											href={shareUrl}
											target="_blank"
											rel="noreferrer"
											className="font-medium text-zinc-700 hover:underline"
										>
											预览手机页 →
										</a>
									</div>
								</div>

								<div className="rounded-2xl border border-zinc-200/80 bg-white p-4">
									<h3 className="text-sm font-semibold text-zinc-950">
										最近动态
									</h3>
									{recentActivity.length === 0 ? (
										<p className="py-6 text-center text-xs text-zinc-400">
											暂未收到提交记录
										</p>
									) : (
										<ul className="mt-3 space-y-3">
											{recentActivity.slice(0, 6).map((ev) => (
												<li
													key={`${ev.kind}-${ev.issue_id}-${ev.occurred_at}`}
												>
													<button
														type="button"
														onClick={() =>
															switchTab("submissions", {
																issueId: ev.issue_id,
															})
														}
														className="group flex w-full items-start gap-2.5 text-left"
													>
														<span
															className={cn(
																"mt-1.5 size-1.5 shrink-0 rounded-full",
																ev.kind === "rejected"
																	? "bg-rose-500"
																	: "bg-emerald-500",
															)}
														/>
														<div className="min-w-0 flex-1">
															<p className="text-xs leading-snug text-zinc-700 group-hover:text-zinc-950">
																{ev.kind === "rejected" ? (
																	<>
																		<span className="font-medium text-rose-600">
																			已驳回
																		</span>{" "}
																		· {ev.assignee_name}
																	</>
																) : (
																	<>
																		<span className="font-medium text-zinc-950">
																			{ev.assignee_name}
																		</span>{" "}
																		提交了整改
																	</>
																)}
															</p>
															<p className="mt-0.5 truncate text-[11px] text-zinc-500">
																{ev.description}
															</p>
															<p className="mt-0.5 text-[10px] text-zinc-400 tabular-nums">
																{formatRelativeTime(ev.occurred_at)}
															</p>
														</div>
													</button>
												</li>
											))}
										</ul>
									)}
								</div>
							</div>
						</div>
					</div>
				</div>
			)}

			{/* ======================================================
			    TAB 2: 提交记录 · 复核（设计稿 A3 Master-Detail 双栏）
			   ====================================================== */}
			{activeTab === "submissions" && (
				<div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-4 md:px-8">
					{/* 筛选条 */}
					<div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2.5">
						<div className="flex flex-wrap items-center gap-2">
							<div className="inline-flex items-center gap-1 rounded-xl bg-zinc-100 p-1 text-xs">
								{[
									{ key: "all", label: `全部 ${allIssues.length}` },
									{
										key: "rectified",
										label: `已提交 ${allIssues.filter((i) => i.status === "rectified").length}`,
									},
									{
										key: "rejected",
										label: `已驳回 ${allIssues.filter((i) => i.status === "rejected").length}`,
									},
									...(!isSelfReport ||
									allIssues.some((i) => i.status === "pending")
										? [
												{
													key: "pending",
													label: `待整改 ${allIssues.filter((i) => i.status === "pending").length}`,
												},
											]
										: []),
								].map((f) => (
									<button
										key={f.key}
										type="button"
										onClick={() =>
											setStatusFilter(f.key as "all" | IssueStatus)
										}
										className={cn(
											"rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition",
											statusFilter === f.key
												? "bg-white text-zinc-950 shadow-2xs"
												: "text-zinc-500 hover:text-zinc-900",
										)}
									>
										{f.label}
									</button>
								))}
							</div>

							<div className="w-44">
								<AppSelect
									ariaLabel="按责任人筛选"
									options={assigneeSelectOptions}
									value={assigneeFilter}
									onChange={setAssigneeFilter}
								/>
							</div>
						</div>

						<SearchField
							aria-label="搜索提交记录"
							value={issueSearch}
							onChange={setIssueSearch}
							className="w-full sm:w-56"
						>
							<SearchField.Group className="h-9 rounded-xl border border-zinc-200 bg-white shadow-none">
								<SearchField.SearchIcon />
								<SearchField.Input
									placeholder="搜索描述或姓名…"
									className="text-xs"
								/>
								<SearchField.ClearButton />
							</SearchField.Group>
						</SearchField>
					</div>

					{/* 双栏 Master-Detail 复核区 */}
					{issuesLoading ? (
						<div className="flex flex-1 items-center justify-center gap-2 text-xs text-zinc-500">
							<Spinner size="sm" />
							加载提交记录中…
						</div>
					) : filteredIssues.length === 0 ? (
						<div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-200 text-center">
							<p className="text-sm font-medium text-zinc-700">
								暂无符合条件的整改记录
							</p>
							<p className="mt-1 text-xs text-zinc-400">
								把分享链接发给责任人后，收到的整改记录会实时出现在这里
							</p>
						</div>
					) : (
						<div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-[340px_minmax(0,1fr)]">
							{/* 左栏：记录列表 */}
							<div className="flex min-h-0 flex-col overflow-y-auto rounded-2xl border border-zinc-200/80 bg-zinc-50/40 p-2">
								<div className="space-y-1.5">
									{filteredIssues.map((iss) => {
										const selected = activeIssue?.id === iss.id;
										const timeRef =
											iss.rectification?.submitted_at ?? iss.updated_at;
										return (
											<button
												key={iss.id}
												type="button"
												onClick={() => setSelectedIssueId(iss.id)}
												className={cn(
													"w-full rounded-xl border p-3 text-left transition",
													selected
														? "border-zinc-900 bg-white shadow-2xs ring-1 ring-zinc-900"
														: "border-transparent bg-white/80 hover:border-zinc-200 hover:bg-white",
												)}
											>
												<div className="flex items-start justify-between gap-2">
													<p className="line-clamp-2 text-xs font-medium leading-relaxed text-zinc-900">
														{iss.description || "（仅照片记录）"}
													</p>
													<IssueStatusBadge status={iss.status} />
												</div>
												<div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
													<span className="truncate">
														{iss.assignee_name}
														{iss.assignee_label
															? ` · ${iss.assignee_label}`
															: ""}
													</span>
													<span className="shrink-0 tabular-nums">
														{formatRelativeTime(timeRef)}
													</span>
												</div>
											</button>
										);
									})}
								</div>
							</div>

							{/* 右栏：选中项复核详情 */}
							{activeIssue && (
								<div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white">
									<div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
										{/* 标题与元信息 */}
										<div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4">
											<div className="min-w-0 flex-1 space-y-1.5">
												<div className="flex flex-wrap items-center gap-2">
													<IssueStatusBadge status={activeIssue.status} />
													<span className="text-xs text-zinc-500">
														{activeIssue.assignee_name}
														{activeIssue.assignee_label
															? ` · ${activeIssue.assignee_label}`
															: ""}
													</span>
													<span className="text-xs text-zinc-400">
														· 提交于{" "}
														{formatDateTime(
															activeIssue.rectification
																?.submitted_at ??
																activeIssue.created_at,
														)}
													</span>
												</div>
												<h2 className="text-base font-semibold leading-snug text-zinc-950">
													{activeIssue.description || "（无文字描述）"}
												</h2>
											</div>

											<button
												type="button"
												title="删除此条记录"
												aria-label="删除此条记录"
												onClick={() => {
													if (window.confirm("确认删除此条整改记录？")) {
														deleteIssue.mutate(activeIssue.id, {
															onSuccess: () =>
																toast.success("已删除整改记录"),
														});
													}
												}}
												className="flex size-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
											>
												<Trash2 className="size-4" />
											</button>
										</div>

										{/* 驳回原因提示条 */}
										{activeIssue.status === "rejected" && (
											<div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-3 text-xs text-rose-800">
												<AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-500" />
												<div>
													<p className="font-semibold">
														已驳回，等待责任人重新提交
													</p>
													{activeIssue.rectification?.rejected_reason && (
														<p className="mt-0.5 text-rose-700">
															驳回原因：
															{
																activeIssue.rectification
																	.rejected_reason
															}
														</p>
													)}
												</div>
											</div>
										)}

										{/* 整改前照片 */}
										<div className="space-y-2">
											<p className="text-xs font-semibold text-zinc-900">
												整改前 · {activeIssue.original_photos.length} 张
											</p>
											{activeIssue.original_photos.length === 0 ? (
												<p className="rounded-xl border border-dashed border-zinc-200 py-5 text-center text-xs text-zinc-400">
													未上传整改前现场照片
												</p>
											) : (
												<div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
													{activeIssue.original_photos.map((p, idx) => (
														<button
															key={p.media_id}
															type="button"
															onClick={() =>
																setLightbox({
																	images: activeIssue.original_photos.map(
																		(x, i) => ({
																			url: x.full_url,
																			alt: `整改前 ${i + 1}`,
																		}),
																	),
																	index: idx,
																})
															}
															className="aspect-[4/3] overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 transition hover:opacity-90"
														>
															<img
																src={p.thumb_url}
																alt={`整改前 ${idx + 1}`}
																className="size-full object-cover"
															/>
														</button>
													))}
												</div>
											)}
										</div>

										{/* 整改后照片 */}
										<div className="space-y-2">
											<p className="text-xs font-semibold text-zinc-900">
												整改后 ·{" "}
												{activeIssue.rectification?.photos.length ?? 0} 张
											</p>
											{!activeIssue.rectification ||
											activeIssue.rectification.photos.length === 0 ? (
												<p className="rounded-xl border border-dashed border-zinc-200 py-5 text-center text-xs text-zinc-400">
													责任人尚未上传整改后照片
												</p>
											) : (
												<div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
													{activeIssue.rectification.photos.map(
														(p, idx) => (
															<button
																key={p.media_id}
																type="button"
																onClick={() =>
																	setLightbox({
																		images:
																			activeIssue.rectification?.photos.map(
																				(x, i) => ({
																					url: x.full_url,
																					alt: `整改后 ${i + 1}`,
																				}),
																			) ?? [],
																		index: idx,
																	})
																}
																className="aspect-[4/3] overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 transition hover:opacity-90"
															>
																<img
																	src={p.thumb_url}
																	alt={`整改后 ${idx + 1}`}
																	className="size-full object-cover"
																/>
															</button>
														),
													)}
												</div>
											)}
										</div>

										{/* 整改说明 */}
										<div className="space-y-1.5">
											<p className="text-xs font-semibold text-zinc-900">
												整改说明
											</p>
											<div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-3 text-xs leading-relaxed text-zinc-700">
												{activeIssue.rectification?.note || (
													<span className="text-zinc-400">
														责任人未填写文字说明
													</span>
												)}
											</div>
										</div>
									</div>

									{/* 底部复核动作条 */}
									<div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 bg-zinc-50/60 px-5 py-3">
										<p className="text-[11px] text-zinc-500">
											照片合格无需操作；不合格请驳回，让责任人重新提交。
										</p>
										<div className="flex items-center gap-2">
											<Button
												size="sm"
												variant="secondary"
												onPress={() =>
													handleDownloadIssuePhotos(activeIssue)
												}
												className="h-8 rounded-lg px-3 text-xs"
											>
												<Download className="size-3.5" />
												下载照片
											</Button>
											{activeIssue.status === "rectified" && (
												<Button
													size="sm"
													variant="danger-soft"
													onPress={() => setRejectTarget(activeIssue)}
													className="h-8 rounded-lg px-3 text-xs"
												>
													<RotateCcw className="size-3.5" />
													驳回重改…
												</Button>
											)}
										</div>
									</div>
								</div>
							)}
						</div>
					)}
				</div>
			)}

			{/* ======================================================
			    TAB 3: 责任人管理
			   ====================================================== */}
			{activeTab === "assignees" && (
				<div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-8">
					<div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
						{/* 已有责任人表 */}
						<div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white">
							<div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
								<h2 className="text-sm font-semibold text-zinc-950">
									已导入责任人（{assignees.length}）
								</h2>
								<span className="text-[11px] text-zinc-400">
									可随时增删，已提交记录安全保留
								</span>
							</div>

							{assignees.length === 0 ? (
								<div className="py-12 text-center text-xs text-zinc-400">
									暂无责任人，请在右侧粘贴名单导入
								</div>
							) : (
								<div className="divide-y divide-zinc-100">
									{assignees.map((a) => (
										<div
											key={a.id}
											className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
										>
											<div className="flex min-w-0 items-center gap-2.5">
												<span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-semibold text-zinc-700">
													{a.name.slice(0, 1)}
												</span>
												<div className="min-w-0">
													<p className="truncate font-medium text-zinc-900">
														{a.name}
													</p>
													{a.label && (
														<p className="truncate text-[11px] text-zinc-400">
															{a.label}
														</p>
													)}
												</div>
											</div>
											<div className="flex shrink-0 items-center gap-1.5">
												<Button
													size="sm"
													variant="ghost"
													onPress={() =>
														void handleCopyDirectUrl(a.id, a.name)
													}
													className="h-7 rounded-lg px-2 text-[11px] text-zinc-600"
												>
													<Copy className="size-3" />
													直达链接
												</Button>
												<button
													type="button"
													onClick={() =>
														void handleRemoveAssignee(a.id, a.name)
													}
													aria-label={`移除 ${a.name}`}
													className="flex size-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
												>
													<Trash2 className="size-3.5" />
												</button>
											</div>
										</div>
									))}
								</div>
							)}
						</div>

						{/* 右侧：快速批量粘贴新增 */}
						<div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-4">
							<div className="flex items-center justify-between">
								<div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-950">
									<UserPlus className="size-4" />
									批量追加责任人
								</div>
								{pastePreview.rows.length > 0 && (
									<span className="text-[11px] font-medium text-emerald-700">
										可导入 {pastePreview.readyCount} 人
									</span>
								)}
							</div>
							<TextArea
								fullWidth
								rows={8}
								value={pasteText}
								onChange={(e) => setPasteText(e.target.value)}
								placeholder={
									"每行一位：姓名 + 空格 + 部门或工号（可选）\n例如：\n张建国 一车间\n赵敏 安环部"
								}
								className="bg-white font-mono text-xs"
							/>
							<Button
								fullWidth
								isDisabled={pastePreview.readyCount === 0 || batchPaste.isPending}
								onPress={() => void handleBatchImportAssignees()}
								className="h-9 rounded-xl bg-zinc-900 text-xs font-medium text-white hover:bg-zinc-800"
							>
								{batchPaste.isPending
									? "导入中…"
									: pastePreview.readyCount > 0
										? `追加导入 ${pastePreview.readyCount} 位责任人`
										: "粘贴名单后点击导入"}
							</Button>
						</div>
					</div>
				</div>
			)}

			{/* ======================================================
			    TAB 4: 设置
			   ====================================================== */}
			{activeTab === "settings" && (
				<div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-8">
					<div className="mx-auto max-w-2xl space-y-5">
						<div className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-5">
							<h2 className="text-sm font-semibold text-zinc-950">基本配置</h2>

							<div className="space-y-1.5">
								<label
									htmlFor="set-title"
									className="text-xs font-medium text-zinc-700"
								>
									表单标题
								</label>
								<Input
									id="set-title"
									fullWidth
									value={editTitle}
									onChange={(e) => setEditTitle(e.target.value)}
								/>
							</div>

							<div className="space-y-1.5">
								<label
									htmlFor="set-desc"
									className="text-xs font-medium text-zinc-700"
								>
									填写须知
								</label>
								<TextArea
									id="set-desc"
									fullWidth
									rows={3}
									value={editDesc}
									onChange={(e) => setEditDesc(e.target.value)}
								/>
							</div>

							<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div className="space-y-1.5">
									<p className="text-xs font-medium text-zinc-700">表单状态</p>
									<div className="inline-flex w-full rounded-xl bg-zinc-100 p-1 text-xs">
										{(
											[
												{ value: "open", label: "收集中" },
												{ value: "draft", label: "草稿" },
												{ value: "closed", label: "已关闭" },
											] as const
										).map((opt) => (
											<button
												key={opt.value}
												type="button"
												onClick={() => setEditStatus(opt.value)}
												className={cn(
													"flex-1 rounded-lg py-1.5 font-medium transition",
													editStatus === opt.value
														? "bg-white text-zinc-950 shadow-2xs"
														: "text-zinc-500 hover:text-zinc-900",
												)}
											>
												{opt.label}
											</button>
										))}
									</div>
								</div>

								<div className="space-y-1.5">
									<p className="text-xs font-medium text-zinc-700">收集模式</p>
									<div className="inline-flex w-full rounded-xl bg-zinc-100 p-1 text-xs">
										{(
											[
												{ value: "self_report", label: "共用自主填报" },
												{ value: "assigned", label: "先指派问题" },
											] as const
										).map((opt) => (
											<button
												key={opt.value}
												type="button"
												onClick={() => setEditMode(opt.value)}
												className={cn(
													"flex-1 rounded-lg py-1.5 font-medium transition",
													editMode === opt.value
														? "bg-white text-zinc-950 shadow-2xs"
														: "text-zinc-500 hover:text-zinc-900",
												)}
											>
												{opt.label}
											</button>
										))}
									</div>
								</div>
							</div>

							<div className="border-t border-zinc-100 pt-3">
								<Switch
									isSelected={editRequireNote}
									onChange={setEditRequireNote}
									className="flex w-full items-center justify-between gap-3"
								>
									<div>
										<p className="text-xs font-semibold text-zinc-900">
											整改说明必须填写
										</p>
										<p className="text-[11px] text-zinc-500">
											开启后责任人除上传照片外还须填写整改文字说明
										</p>
									</div>
									<Switch.Content>
										<Switch.Control>
											<Switch.Thumb />
										</Switch.Control>
									</Switch.Content>
								</Switch>
							</div>

							{editMode === "self_report" && (
								<div className="flex items-center justify-between border-t border-zinc-100 pt-3">
									<span className="text-xs font-semibold text-zinc-900">
										每人最多添加项数
									</span>
									<div className="inline-flex rounded-xl bg-zinc-100 p-1 text-xs">
										{[
											{ value: 0, label: "不限" },
											{ value: 5, label: "5 项" },
											{ value: 10, label: "10 项" },
										].map((opt) => (
											<button
												key={opt.value}
												type="button"
												onClick={() => setEditMaxItems(opt.value)}
												className={cn(
													"rounded-lg px-3 py-1 font-medium transition",
													editMaxItems === opt.value
														? "bg-white text-zinc-950 shadow-2xs"
														: "text-zinc-500 hover:text-zinc-900",
												)}
											>
												{opt.label}
											</button>
										))}
									</div>
								</div>
							)}

							<div className="flex justify-end border-t border-zinc-100 pt-3">
								<Button
									onPress={() => void handleSaveSettings()}
									isDisabled={updateForm.isPending}
									className="h-9 rounded-xl bg-zinc-900 px-4 text-xs text-white hover:bg-zinc-800"
								>
									{updateForm.isPending ? "保存中…" : "保存设置"}
								</Button>
							</div>
						</div>

						<div className="flex items-center justify-between gap-4 rounded-2xl border border-rose-200/80 bg-rose-50/40 p-4">
							<div>
								<p className="text-xs font-semibold text-rose-700">删除表单</p>
								<p className="mt-0.5 text-[11px] text-rose-600/80">
									永久删除本表单及其全部责任人、提交记录与照片，不可恢复。
								</p>
							</div>
							<Button
								size="sm"
								variant="danger-soft"
								onPress={() => void handleDeleteForm()}
								isDisabled={deleteForm.isPending}
								className="shrink-0"
							>
								删除表单
							</Button>
						</div>
					</div>
				</div>
			)}

			{/* 弹窗们 */}
			<ShareLinkDialog
				open={shareOpen}
				onClose={() => setShareOpen(false)}
				form={form}
				assignees={assignees}
			/>

			<ExportDialog
				open={exportOpen}
				onClose={() => setExportOpen(false)}
				formId={form.id}
				formTitle={form.title}
				collectionMode={form.collection_mode}
				assignees={assigneeProgressList}
			/>

			<QuickAddIssueDialog
				open={quickAddOpen}
				onClose={() => setQuickAddOpen(false)}
				formId={form.id}
				assignees={assignees}
			/>

			<RejectIssueDialog
				onClose={() => setRejectTarget(null)}
				formId={form.id}
				issue={rejectTarget}
			/>

			<PhotoLightbox
				images={lightbox?.images ?? []}
				index={lightbox ? lightbox.index : null}
				onChange={(idx) =>
					setLightbox((prev) => (prev && idx !== null ? { ...prev, index: idx } : null))
				}
			/>
		</div>
	);
}

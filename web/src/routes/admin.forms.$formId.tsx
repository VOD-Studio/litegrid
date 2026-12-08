import {
	type FormStatus,
	getIssueDisplayTitle,
	type IssueDTO,
	type IssueStatus,
} from "@entities/form/model/types";
import {
	AssigneeStatusDot,
	FormStatusBadge,
	IssueStatusBadge,
} from "@entities/form/ui/StatusBadge";
import {
	getFormDailyExportUrl,
	useAdminAssignees,
	useAdminFormDetail,
	useAdminIssues,
	useAdminProgress,
	useBatchPasteAssignees,
	useDeleteAssignee,
	useDeleteForm,
	useDeleteIssue,
	useFormDailyProgress,
	useUpdateForm,
} from "@features/admin-forms/api/forms-api";
import { DailyProgressSection } from "@features/admin-forms/ui/DailyProgressSection";
import { ExportDialog } from "@features/admin-forms/ui/ExportDialog";
import { QuickAddIssueDialog } from "@features/admin-forms/ui/QuickAddIssueDialog";
import { RejectIssueDialog } from "@features/admin-forms/ui/RejectIssueDialog";
import { ShareLinkDialog } from "@features/admin-forms/ui/ShareLinkDialog";
import {
	Alert,
	Avatar,
	Button,
	Card,
	Chip,
	Input,
	Label,
	ProgressBar,
	SearchField,
	Separator,
	Spinner,
	Tabs,
	TextArea,
	TextField,
} from "@heroui/react";
import { parseAssigneePaste } from "@shared/lib/assignee-parser";
import { cn } from "@shared/lib/cn";
import { formatDateTime, formatRelativeTime, offsetLocalISODate } from "@shared/lib/date";
import { formatPercent } from "@shared/lib/format";
import { AppSelect } from "@shared/ui/AppSelect";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import { SwitchRow } from "@shared/ui/SwitchRow";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	ArrowRight,
	Check,
	ChevronRight,
	Copy,
	Download,
	FolderArchive,
	KeyRound,
	Pencil,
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

const FORM_STATUS_OPTIONS = [
	{ value: "open", label: "收集中" },
	{ value: "draft", label: "草稿" },
	{ value: "closed", label: "已关闭" },
];

/**
 * 表单工作台（全 HeroUI v3 组件）：
 * - 概览（A2）：4 张指标卡 + 责任人进度表 + 分享链接卡 + 最近动态
 * - 问题与复核（A3）：管理员配置问题/批量下发 + 双栏复核提交照片 + 驳回重改
 * - 责任人：名单增删、批量粘贴、单人直达链接
 * - 设置：基础配置、必填规则、状态切换与删除表单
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
	const [quickAddDefaultAssignee, setQuickAddDefaultAssignee] = useState<string | undefined>(
		undefined,
	);
	const [editingIssue, setEditingIssue] = useState<IssueDTO | null>(null);
	const [rejectTarget, setRejectTarget] = useState<IssueDTO | null>(null);
	const [copiedLink, setCopiedLink] = useState(false);

	// 概览内「责任人」筛选与每日进度区间
	const [overviewFilter, setOverviewFilter] = useState<"all" | "unsubmitted" | "rejected">("all");
	const [dailyFrom, setDailyFrom] = useState(() => offsetLocalISODate(-13));
	const [dailyTo, setDailyTo] = useState(() => offsetLocalISODate(0));
	const dailyProgressQuery = useFormDailyProgress(formId, dailyFrom, dailyTo);

	// 问题与复核双栏筛选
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

	// 设置 Tab 状态
	const [editTitle, setEditTitle] = useState("");
	const [editDesc, setEditDesc] = useState("");
	const [editRequireNote, setEditRequireNote] = useState(false);
	const [editStatus, setEditStatus] = useState<FormStatus>("open");

	useEffect(() => {
		if (detail?.form) {
			setEditTitle(detail.form.title);
			setEditDesc(detail.form.description);
			setEditRequireNote(detail.form.require_rectification_note);
			setEditStatus(detail.form.status);
		}
	}, [detail?.form]);

	useEffect(() => {
		if (search.assigneeId) setAssigneeFilter(search.assigneeId);
		if (search.issueId) setSelectedIssueId(search.issueId);
	}, [search.assigneeId, search.issueId]);

	const form = detail?.form;
	const assigneeProgressList = progressData?.assignees ?? [];
	const recentActivity = progressData?.recent_activity ?? [];

	const totalAssignees = assigneeProgressList.length;
	const unassignedCount = progressData?.unassigned_count ?? 0;
	const overall = progressData?.overall ?? {
		total: 0,
		rectified: 0,
		partial: 0,
		pending: 0,
		rejected: 0,
		completion_rate: 0,
		state: "not_started" as const,
	};
	const unsubmittedCount = assigneeProgressList.filter(
		(a) => a.progress.rectified === 0 && a.progress.partial === 0 && a.progress.rejected === 0,
	).length;
	const todaySubmittedCount = progressData?.today_submitted_count ?? 0;

	const filteredOverviewAssignees = useMemo(() => {
		return assigneeProgressList.filter((ap) => {
			if (overviewFilter === "unsubmitted") {
				return (
					ap.progress.rectified === 0 &&
					ap.progress.partial === 0 &&
					ap.progress.rejected === 0
				);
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
			if (assigneeFilter === "unassigned") {
				if (iss.assignee_id !== null) return false;
			} else if (assigneeFilter !== "all" && iss.assignee_id !== assigneeFilter) {
				return false;
			}
			if (
				q &&
				!iss.title.toLowerCase().includes(q) &&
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
		return filteredIssues.find((i) => i.id === selectedIssueId) ?? filteredIssues[0];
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
			<div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted">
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

	const handleDownloadIssuePhotos = async (iss: IssueDTO) => {
		const owner = iss.assignee_name || "未指派";
		const titlePart = getIssueDisplayTitle(iss)
			.replace(/[\\/:*?"<>|\s]+/g, "_")
			.slice(0, 20);
		const urls = [
			...iss.original_photos.map((p, i) => ({
				url: p.full_url,
				name: `${owner}_${titlePart}_现场_${i + 1}.jpg`,
			})),
			...(iss.rectification?.photos ?? []).map((p, i) => ({
				url: p.full_url,
				name: `${owner}_${titlePart}_整改后_${i + 1}.jpg`,
			})),
		];
		if (urls.length === 0) {
			toast.info("当前记录暂无照片");
			return;
		}
		toast.info(`正在依次下载本题 ${urls.length} 张照片…`);
		for (let i = 0; i < urls.length; i++) {
			const item = urls[i];
			const a = document.createElement("a");
			a.href = item.url;
			a.download = item.name;
			document.body.appendChild(a);
			a.click();
			a.remove();
			// 间隔触发下载，避免浏览器把同帧多次 a.click() 拦截为仅下载首张
			if (i < urls.length - 1) {
				await new Promise((resolve) => setTimeout(resolve, 220));
			}
		}
		toast.success(`已触发本题全部 ${urls.length} 张照片下载`);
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
						`「${name}」名下已有整改问题，强制删除将一并移除其记录，确认继续？`,
					)
				) {
					await deleteAssignee.mutateAsync({ id, force: true });
					toast.success(`已移除「${name}」及其问题`);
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
				require_rectification_note: editRequireNote,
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

	const assigneeSelectOptions = [
		{ value: "all", label: "全部责任人" },
		{ value: "unassigned", label: `未指派 / 待认领（${unassignedCount}）` },
		...assignees.map((a) => ({
			value: a.id,
			label: a.label ? `${a.name} · ${a.label}` : a.name,
		})),
	];

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{/* 顶部标题栏 + HeroUI 操作按钮 + HeroUI Tabs */}
			<header className="shrink-0 space-y-3 border-b border-border px-5 pt-5 pb-3 md:px-8">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex min-w-0 items-center gap-2.5">
						<Link
							to="/admin"
							className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-default hover:text-foreground"
							aria-label="返回全部表单"
						>
							<ArrowLeft className="size-4" />
						</Link>
						<h1 className="truncate text-lg font-semibold tracking-tight text-foreground md:text-xl">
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
							>
								继续向导设置
							</Button>
						)}
						<Button
							size="sm"
							variant="secondary"
							onPress={() => {
								setEditingIssue(null);
								setQuickAddDefaultAssignee(undefined);
								setQuickAddOpen(true);
							}}
						>
							<Plus className="size-3.5" />
							配置 / 下发问题
						</Button>
						<Button size="sm" variant="secondary" onPress={() => setExportOpen(true)}>
							<FolderArchive className="size-3.5" />
							导出
						</Button>
						<Button size="sm" variant="primary" onPress={() => setShareOpen(true)}>
							<Share2 className="size-3.5" />
							分享
						</Button>
					</div>
				</div>

				<Tabs
					selectedKey={activeTab}
					onSelectionChange={(k) => switchTab(String(k) as WorkspaceTab)}
				>
					<Tabs.ListContainer>
						<Tabs.List aria-label="表单视图导航">
							<Tabs.Tab id="overview">
								概览
								<Tabs.Indicator />
							</Tabs.Tab>
							<Tabs.Tab id="submissions">
								问题与复核（{allIssues.length}）
								<Tabs.Indicator />
							</Tabs.Tab>
							<Tabs.Tab id="assignees">
								责任人（{assignees.length}）
								<Tabs.Indicator />
							</Tabs.Tab>
							<Tabs.Tab id="settings">
								设置
								<Tabs.Indicator />
							</Tabs.Tab>
						</Tabs.List>
					</Tabs.ListContainer>
				</Tabs>
			</header>

			{/* ======================================================
			    TAB 1: 概览（A2）
			   ====================================================== */}
			{activeTab === "overview" && (
				<div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-8">
					<div className="space-y-5">
						{/* 5 张 HeroUI KPI Card */}
						<div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
							<Card>
								<Card.Content className="space-y-2 p-4">
									<div className="flex items-center justify-between text-xs text-muted">
										<span>整改进度（完全整改）</span>
										<span className="tabular-nums">
											{overall.completion_rate}%
										</span>
									</div>
									<p className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
										{overall.rectified}
										<span className="text-sm font-normal text-muted">
											{" "}
											/ {overall.total} 项
										</span>
									</p>
									<ProgressBar
										aria-label="整体整改进度"
										value={overall.completion_rate}
										size="sm"
										color={
											overall.completion_rate === 100 ? "success" : "accent"
										}
									>
										<ProgressBar.Track>
											<ProgressBar.Fill />
										</ProgressBar.Track>
									</ProgressBar>
								</Card.Content>
							</Card>

							<Card>
								<Card.Content className="space-y-1.5 p-4">
									<p className="text-xs text-muted">部分整改</p>
									<p className="text-2xl font-semibold tracking-tight text-accent tabular-nums">
										{overall.partial}
										<span className="ml-1 text-sm font-normal text-muted">
											条
										</span>
									</p>
									<p className="text-xs text-muted tabular-nums">
										今日提交 {todaySubmittedCount} 条
									</p>
								</Card.Content>
							</Card>

							<Card>
								<Card.Content className="space-y-1.5 p-4">
									<p className="text-xs text-muted">待整改 / 未提交</p>
									<p className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
										{overall.pending}
										<span className="ml-1 text-sm font-normal text-muted">
											条
										</span>
									</p>
									<Button
										size="sm"
										variant="ghost"
										onPress={() => setOverviewFilter("unsubmitted")}
										className="-ml-2 h-6 px-2 text-xs text-accent"
									>
										{unsubmittedCount} 人未提交
										<ArrowRight className="size-3" />
									</Button>
								</Card.Content>
							</Card>

							<Card>
								<Card.Content className="space-y-1.5 p-4">
									<p className="text-xs text-muted">已驳回</p>
									<p
										className={cn(
											"text-2xl font-semibold tracking-tight tabular-nums",
											overall.rejected > 0
												? "text-danger"
												: "text-foreground",
										)}
									>
										{overall.rejected}
										<span className="ml-1 text-sm font-normal text-muted">
											条
										</span>
									</p>
									<p className="text-xs text-muted">等待责任人重新提交</p>
								</Card.Content>
							</Card>

							<Card className="col-span-2 lg:col-span-1">
								<Card.Content className="space-y-1.5 p-4">
									<p className="text-xs text-muted">暂未指派（待认领）</p>
									<p
										className={cn(
											"text-2xl font-semibold tracking-tight tabular-nums",
											unassignedCount > 0
												? "text-warning"
												: "text-foreground",
										)}
									>
										{unassignedCount}
										<span className="ml-1 text-sm font-normal text-muted">
											条
										</span>
									</p>
									<Button
										size="sm"
										variant="ghost"
										onPress={() =>
											switchTab("submissions", { assigneeId: "unassigned" })
										}
										className="-ml-2 h-6 px-2 text-xs text-accent"
									>
										查看待认领池
										<ArrowRight className="size-3" />
									</Button>
								</Card.Content>
							</Card>
						</div>

						{/* 双栏：左责任人进度表 + 右分享卡片与最近动态 */}
						<div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
							<Card className="overflow-hidden p-0">
								<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
									<h2 className="text-sm font-semibold text-foreground">
										责任人进度
									</h2>
									<Tabs
										selectedKey={overviewFilter}
										onSelectionChange={(k) =>
											setOverviewFilter(
												String(k) as "all" | "unsubmitted" | "rejected",
											)
										}
									>
										<Tabs.ListContainer>
											<Tabs.List aria-label="按责任人进度筛选">
												<Tabs.Tab id="all">
													全部 {totalAssignees}
													<Tabs.Indicator />
												</Tabs.Tab>
												<Tabs.Tab id="unsubmitted">
													未提交 {unsubmittedCount}
													<Tabs.Indicator />
												</Tabs.Tab>
												<Tabs.Tab id="rejected">
													有驳回{" "}
													{
														assigneeProgressList.filter(
															(a) => a.progress.rejected > 0,
														).length
													}
													<Tabs.Indicator />
												</Tabs.Tab>
											</Tabs.List>
										</Tabs.ListContainer>
									</Tabs>
								</div>

								{filteredOverviewAssignees.length === 0 ? (
									<div className="py-12 text-center text-xs text-muted">
										{totalAssignees === 0
											? "暂未导入责任人，前往「责任人」标签页批量导入后即可配置问题"
											: "当前筛选下没有责任人"}
									</div>
								) : (
									<div className="overflow-x-auto">
										<table className="w-full border-collapse text-left text-xs">
											<thead>
												<tr className="border-b border-border bg-surface-secondary text-[11px] font-medium text-muted">
													<th className="px-4 py-2.5">姓名 · 部门</th>
													<th className="w-36 px-4 py-2.5">整改完成</th>
													<th className="w-24 px-4 py-2.5 text-right">
														占总进度
													</th>
													<th className="w-24 px-4 py-2.5">状态</th>
													<th className="w-32 px-4 py-2.5">最近提交</th>
													<th className="w-24 px-4 py-2.5 text-right">
														操作
													</th>
												</tr>
											</thead>
											<tbody className="divide-y divide-border">
												{filteredOverviewAssignees.map((ap) => (
													<tr
														key={ap.assignee.id}
														onClick={() =>
															switchTab("submissions", {
																assigneeId: ap.assignee.id,
															})
														}
														className="cursor-pointer transition hover:bg-surface-secondary/60"
													>
														<td className="px-4 py-3">
															<span className="font-medium text-foreground">
																{ap.assignee.name}
															</span>
															{ap.assignee.label && (
																<span className="ml-2 text-muted">
																	{ap.assignee.label}
																</span>
															)}
														</td>
														<td className="px-4 py-3 text-foreground tabular-nums">
															<span>
																{ap.progress.rectified} /{" "}
																{ap.progress.total} 项
															</span>
															{ap.progress.partial > 0 && (
																<span className="ml-1.5 text-[11px] text-accent">
																	· 部分 {ap.progress.partial}
																</span>
															)}
														</td>
														<td className="px-4 py-3 text-right font-medium text-emerald-700 tabular-nums">
															{overall.total > 0
																? formatPercent(
																		(ap.progress.rectified *
																			100) /
																			overall.total,
																	)
																: "0%"}
														</td>
														<td className="px-4 py-3">
															<AssigneeStatusDot
																rejected={ap.progress.rejected}
																rectified={ap.progress.rectified}
																partial={ap.progress.partial}
																pending={ap.progress.pending}
															/>
														</td>
														<td className="px-4 py-3 tabular-nums text-muted">
															{formatRelativeTime(
																ap.latest_submitted_at,
															)}
														</td>
														<td
															className="px-4 py-3 text-right"
															onClick={(e) => e.stopPropagation()}
														>
															<div className="inline-flex items-center gap-1">
																<Button
																	size="sm"
																	variant="ghost"
																	onPress={() => {
																		setEditingIssue(null);
																		setQuickAddDefaultAssignee(
																			ap.assignee.id,
																		);
																		setQuickAddOpen(true);
																	}}
																	className="h-7 px-2 text-xs"
																>
																	加问题
																</Button>
																<ChevronRight className="size-4 text-muted" />
															</div>
														</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>
								)}
							</Card>

							{/* 右栏：分享链接 + 最近动态 */}
							<div className="space-y-4">
								<Card>
									<Card.Header className="flex-row items-center justify-between pb-1">
										<Card.Title>分享链接</Card.Title>
										<Button
											size="sm"
											variant="ghost"
											onPress={() => setShareOpen(true)}
											className="h-7 px-2 text-xs text-muted"
										>
											分享设置
										</Button>
									</Card.Header>
									<Card.Content className="space-y-3">
										<div className="flex items-center gap-2">
											<Input
												readOnly
												value={shareUrl}
												fullWidth
												className="font-mono text-[11px]"
											/>
											<Button
												size="sm"
												variant="primary"
												onPress={() => void handleCopyShareUrl()}
												className="shrink-0"
											>
												{copiedLink ? (
													<Check className="size-3.5" />
												) : (
													<Copy className="size-3.5" />
												)}
												{copiedLink ? "已复制" : "复制"}
											</Button>
										</div>

										<div className="flex items-center justify-between text-[11px] text-muted">
											<span className="inline-flex items-center gap-1">
												<KeyRound className="size-3" />
												访问口令 ·{" "}
												{form.has_passcode ? "已开启" : "未开启（免密）"}
											</span>
											<a
												href={shareUrl}
												target="_blank"
												rel="noreferrer"
												className="font-medium text-accent hover:underline"
											>
												预览手机页 →
											</a>
										</div>
									</Card.Content>
								</Card>

								<Card>
									<Card.Header className="pb-1">
										<Card.Title>最近动态</Card.Title>
									</Card.Header>
									<Card.Content>
										{recentActivity.length === 0 ? (
											<p className="py-6 text-center text-xs text-muted">
												暂未收到提交记录
											</p>
										) : (
											<ul className="space-y-3">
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
																		? "bg-danger"
																		: ev.kind === "partial" ||
																				ev.kind ===
																					"claimed"
																			? "bg-accent"
																			: ev.kind === "created"
																				? "bg-zinc-400"
																				: "bg-success",
																)}
															/>
															<div className="min-w-0 flex-1">
																<p className="text-xs leading-snug text-foreground">
																	{ev.kind === "rejected" ? (
																		<>
																			<span className="font-medium text-danger">
																				已驳回
																			</span>{" "}
																			·{" "}
																			{ev.assignee_name ||
																				"未指派"}
																		</>
																	) : ev.kind === "partial" ? (
																		<>
																			<span className="font-medium">
																				{ev.assignee_name ||
																					"未指派"}
																			</span>{" "}
																			提交了部分整改
																		</>
																	) : ev.kind === "claimed" ? (
																		<>
																			<span className="font-medium">
																				{ev.assignee_name ||
																					"成员"}
																			</span>{" "}
																			认领了问题
																		</>
																	) : ev.kind === "created" ? (
																		<>
																			新增问题 ·{" "}
																			<span className="font-medium">
																				{ev.assignee_name ||
																					"未指派"}
																			</span>
																		</>
																	) : (
																		<>
																			<span className="font-medium">
																				{ev.assignee_name ||
																					"未指派"}
																			</span>{" "}
																			提交了完全整改
																		</>
																	)}
																</p>
																<p className="mt-0.5 truncate text-[11px] text-muted">
																	{ev.title ||
																		ev.description ||
																		"（仅照片问题）"}
																</p>
																<p className="mt-0.5 text-[10px] text-muted tabular-nums">
																	{formatRelativeTime(
																		ev.occurred_at,
																	)}
																</p>
															</div>
														</button>
													</li>
												))}
											</ul>
										)}
									</Card.Content>
								</Card>
							</div>
						</div>
						{/* 本表单每日完成进度与占比报表 */}
						<DailyProgressSection
							title="本表单每日进度与占比"
							subtitle="统计每日整改趋势、累计完成率、每人进度及占总进度比例，支持导出含图表的 Excel 或全量题目图片 ZIP"
							from={dailyFrom}
							to={dailyTo}
							onRangeChange={(nextFrom, nextTo) => {
								setDailyFrom(nextFrom);
								setDailyTo(nextTo);
							}}
							report={dailyProgressQuery.data}
							isLoading={dailyProgressQuery.isLoading}
							error={
								dailyProgressQuery.error instanceof Error
									? dailyProgressQuery.error
									: null
							}
							exportUrl={getFormDailyExportUrl(formId, dailyFrom, dailyTo)}
							onOpenPackageExport={() => setExportOpen(true)}
							onSelectAssignee={(aid) =>
								switchTab("submissions", {
									assigneeId: aid ?? "unassigned",
								})
							}
							compact
						/>
					</div>
				</div>
			)}

			{/* ======================================================
			    TAB 2: 问题与复核（A3 双栏复核）
			   ====================================================== */}
			{activeTab === "submissions" && (
				<div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-4 md:px-8">
					{/* 筛选条 */}
					<div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2.5">
						<div className="flex flex-wrap items-center gap-2">
							<Tabs
								selectedKey={statusFilter}
								onSelectionChange={(k) =>
									setStatusFilter(String(k) as "all" | IssueStatus)
								}
							>
								<Tabs.ListContainer>
									<Tabs.List aria-label="按整改状态筛选">
										<Tabs.Tab id="all">
											全部 {allIssues.length}
											<Tabs.Indicator />
										</Tabs.Tab>
										<Tabs.Tab id="pending">
											待整改{" "}
											{allIssues.filter((i) => i.status === "pending").length}
											<Tabs.Indicator />
										</Tabs.Tab>
										<Tabs.Tab id="partial">
											部分整改{" "}
											{allIssues.filter((i) => i.status === "partial").length}
											<Tabs.Indicator />
										</Tabs.Tab>
										<Tabs.Tab id="rectified">
											完全整改{" "}
											{
												allIssues.filter((i) => i.status === "rectified")
													.length
											}
											<Tabs.Indicator />
										</Tabs.Tab>
										<Tabs.Tab id="rejected">
											已驳回{" "}
											{
												allIssues.filter((i) => i.status === "rejected")
													.length
											}
											<Tabs.Indicator />
										</Tabs.Tab>
									</Tabs.List>
								</Tabs.ListContainer>
							</Tabs>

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
							aria-label="搜索问题与记录"
							value={issueSearch}
							onChange={setIssueSearch}
							className="w-full sm:w-56"
						>
							<SearchField.Group>
								<SearchField.SearchIcon />
								<SearchField.Input placeholder="搜索问题描述或姓名…" />
								<SearchField.ClearButton />
							</SearchField.Group>
						</SearchField>
					</div>

					{/* 双栏 Master-Detail 复核区 */}
					{issuesLoading ? (
						<div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted">
							<Spinner size="sm" />
							加载问题与提交记录中…
						</div>
					) : filteredIssues.length === 0 ? (
						<Card
							variant="secondary"
							className="flex flex-1 items-center justify-center"
						>
							<Card.Content className="items-center gap-2 py-12 text-center">
								<p className="text-sm font-medium text-foreground">
									暂无符合条件的问题记录
								</p>
								<p className="text-xs text-muted">
									点击右上角「配置 /
									下发问题」，可一次给全部或指定责任人配置多条问题
								</p>
								<Button
									size="sm"
									variant="primary"
									onPress={() => {
										setEditingIssue(null);
										setQuickAddDefaultAssignee(undefined);
										setQuickAddOpen(true);
									}}
									className="mt-2"
								>
									<Plus className="size-4" />
									配置 / 下发问题
								</Button>
							</Card.Content>
						</Card>
					) : (
						<div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-[340px_minmax(0,1fr)]">
							{/* 左栏：记录列表 */}
							<Card variant="secondary" className="min-h-0 overflow-y-auto p-2">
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
														? "border-accent bg-surface shadow-2xs ring-1 ring-accent"
														: "border-transparent bg-surface/80 hover:border-border hover:bg-surface",
												)}
											>
												<div className="flex items-start justify-between gap-2">
													<div className="min-w-0 flex-1">
														<p className="line-clamp-2 text-xs font-medium leading-relaxed text-foreground">
															{getIssueDisplayTitle(iss)}
														</p>
														{iss.title.trim() &&
															iss.description.trim() && (
																<p className="mt-0.5 line-clamp-1 text-[11px] text-muted">
																	{iss.description}
																</p>
															)}
													</div>
													<IssueStatusBadge status={iss.status} />
												</div>
												<div className="mt-2 flex items-center justify-between text-[11px] text-muted">
													<span className="truncate">
														{iss.assignee_id === null ? (
															<Chip
																size="sm"
																variant="soft"
																color="warning"
															>
																未指派
															</Chip>
														) : (
															<>
																{iss.assignee_name}
																{iss.assignee_label
																	? ` · ${iss.assignee_label}`
																	: ""}
															</>
														)}
													</span>
													<span className="shrink-0 tabular-nums">
														{formatRelativeTime(timeRef)}
													</span>
												</div>
											</button>
										);
									})}
								</div>
							</Card>

							{/* 右栏：选中项详情与复核 */}
							{activeIssue && (
								<Card className="flex min-h-0 flex-col overflow-hidden p-0">
									<div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
										<div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
											<div className="min-w-0 flex-1 space-y-1.5">
												<div className="flex flex-wrap items-center gap-2">
													<IssueStatusBadge status={activeIssue.status} />
													{activeIssue.assignee_id === null ? (
														<Chip
															size="sm"
															variant="soft"
															color="warning"
														>
															未指派（待认领）
														</Chip>
													) : (
														<span className="text-xs font-medium text-foreground">
															{activeIssue.assignee_name}
															{activeIssue.assignee_label
																? ` · ${activeIssue.assignee_label}`
																: ""}
														</span>
													)}
													<span className="text-xs text-muted tabular-nums">
														· 创建于{" "}
														{formatDateTime(activeIssue.created_at)}
													</span>
													{activeIssue.rectification?.submitted_at && (
														<span className="text-xs font-medium text-emerald-700 tabular-nums">
															· 整改时间{" "}
															{formatDateTime(
																activeIssue.rectification
																	.submitted_at,
															)}
														</span>
													)}
												</div>
												<h2 className="text-base font-semibold leading-snug text-foreground">
													{getIssueDisplayTitle(activeIssue)}
												</h2>
												{activeIssue.title.trim() &&
													activeIssue.description.trim() && (
														<p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">
															{activeIssue.description}
														</p>
													)}
											</div>

											<div className="flex items-center gap-1">
												<Button
													size="sm"
													variant="ghost"
													isIconOnly
													aria-label="编辑该问题"
													onPress={() => {
														setEditingIssue(activeIssue);
														setQuickAddOpen(true);
													}}
												>
													<Pencil className="size-4" />
												</Button>
												<Button
													size="sm"
													variant="ghost"
													isIconOnly
													aria-label="删除此条记录"
													onPress={() => {
														if (
															window.confirm("确认删除此条问题记录？")
														) {
															deleteIssue.mutate(activeIssue.id, {
																onSuccess: () =>
																	toast.success("已删除问题记录"),
															});
														}
													}}
												>
													<Trash2 className="size-4 text-danger" />
												</Button>
											</div>
										</div>

										{activeIssue.status === "rejected" && (
											<Alert status="danger">
												<Alert.Indicator />
												<Alert.Content>
													<Alert.Title>
														已驳回，等待责任人重新提交
													</Alert.Title>
													{activeIssue.rectification?.rejected_reason && (
														<Alert.Description>
															驳回原因：
															{
																activeIssue.rectification
																	.rejected_reason
															}
														</Alert.Description>
													)}
												</Alert.Content>
											</Alert>
										)}

										{/* 管理员下发的现场原图 */}
										<div className="space-y-2">
											<p className="text-xs font-semibold text-foreground">
												问题现场原图 · {activeIssue.original_photos.length}{" "}
												张
											</p>
											{activeIssue.original_photos.length === 0 ? (
												<p className="rounded-xl border border-dashed border-border py-4 text-center text-xs text-muted">
													下发问题时未附原图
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
																			alt: `现场原图 ${i + 1}`,
																		}),
																	),
																	index: idx,
																})
															}
															className="aspect-[4/3] overflow-hidden rounded-xl border border-border bg-default transition hover:opacity-90"
														>
															<img
																src={p.thumb_url}
																alt={`现场原图 ${idx + 1}`}
																className="size-full object-cover"
															/>
														</button>
													))}
												</div>
											)}
										</div>

										{/* 责任人上传的整改后照片 */}
										<div className="space-y-2">
											<p className="text-xs font-semibold text-foreground">
												整改后照片 ·{" "}
												{activeIssue.rectification?.photos.length ?? 0} 张
											</p>
											{!activeIssue.rectification ||
											activeIssue.rectification.photos.length === 0 ? (
												<p className="rounded-xl border border-dashed border-border py-5 text-center text-xs text-muted">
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
																className="aspect-[4/3] overflow-hidden rounded-xl border border-border bg-default transition hover:opacity-90"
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
											<p className="text-xs font-semibold text-foreground">
												整改说明
											</p>
											<Card variant="secondary">
												<Card.Content className="p-3 text-xs leading-relaxed text-foreground">
													{activeIssue.rectification?.note || (
														<span className="text-muted">
															责任人未填写文字说明
														</span>
													)}
												</Card.Content>
											</Card>
										</div>
									</div>

									{/* 底部复核动作条 */}
									<div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-secondary/70 px-5 py-3">
										<p className="text-[11px] text-muted">
											照片合格无需操作；不合格请驳回，让责任人重新提交。
										</p>
										<div className="flex flex-wrap items-center gap-2">
											<Button
												size="sm"
												variant="ghost"
												onPress={() => setExportOpen(true)}
											>
												<FolderArchive className="size-3.5" />
												导出整表包
											</Button>
											<Button
												size="sm"
												variant="secondary"
												onPress={() =>
													void handleDownloadIssuePhotos(activeIssue)
												}
											>
												<Download className="size-3.5" />
												下载本题照片（
												{activeIssue.original_photos.length +
													(activeIssue.rectification?.photos.length ?? 0)}
												）
											</Button>
											{(activeIssue.status === "rectified" ||
												activeIssue.status === "partial") && (
												<Button
													size="sm"
													variant="danger-soft"
													onPress={() => setRejectTarget(activeIssue)}
												>
													<RotateCcw className="size-3.5" />
													驳回重改…
												</Button>
											)}
										</div>
									</div>
								</Card>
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
						<Card className="overflow-hidden p-0">
							<div className="flex items-center justify-between border-b border-border px-4 py-3">
								<h2 className="text-sm font-semibold text-foreground">
									已导入责任人（{assignees.length}）
								</h2>
								<span className="text-[11px] text-muted">
									可随时增删或复制单人直达链接
								</span>
							</div>

							{assignees.length === 0 ? (
								<div className="py-12 text-center text-xs text-muted">
									暂无责任人，请在右侧粘贴名单导入
								</div>
							) : (
								<div className="divide-y divide-border">
									{assignees.map((a) => (
										<div
											key={a.id}
											className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
										>
											<div className="flex min-w-0 items-center gap-2.5">
												<Avatar size="sm">
													<Avatar.Fallback>
														{a.name.slice(0, 1)}
													</Avatar.Fallback>
												</Avatar>
												<div className="min-w-0">
													<p className="truncate font-medium text-foreground">
														{a.name}
													</p>
													{a.label && (
														<p className="truncate text-[11px] text-muted">
															{a.label}
														</p>
													)}
												</div>
											</div>
											<div className="flex shrink-0 items-center gap-1">
												<Button
													size="sm"
													variant="ghost"
													onPress={() =>
														void handleCopyDirectUrl(a.id, a.name)
													}
												>
													<Copy className="size-3" />
													直达链接
												</Button>
												<Button
													size="sm"
													variant="ghost"
													isIconOnly
													onPress={() =>
														void handleRemoveAssignee(a.id, a.name)
													}
													aria-label={`移除 ${a.name}`}
												>
													<Trash2 className="size-3.5 text-danger" />
												</Button>
											</div>
										</div>
									))}
								</div>
							)}
						</Card>

						<Card variant="secondary">
							<Card.Header className="flex-row items-center justify-between pb-1">
								<div className="flex items-center gap-1.5">
									<UserPlus className="size-4" />
									<Card.Title>批量追加责任人</Card.Title>
								</div>
								{pastePreview.rows.length > 0 && (
									<Chip size="sm" variant="soft" color="success">
										可导入 {pastePreview.readyCount} 人
									</Chip>
								)}
							</Card.Header>
							<Card.Content className="space-y-3">
								<TextField
									fullWidth
									aria-label="批量粘贴追加责任人"
									value={pasteText}
									onChange={setPasteText}
								>
									<TextArea
										rows={8}
										placeholder={
											"每行一位：姓名 + 空格 + 部门或工号（可选）\n例如：\n张建国 一车间\n赵敏 安环部"
										}
										className="bg-surface font-mono text-xs"
									/>
								</TextField>
								<Button
									fullWidth
									variant="primary"
									isDisabled={
										pastePreview.readyCount === 0 || batchPaste.isPending
									}
									onPress={() => void handleBatchImportAssignees()}
								>
									{batchPaste.isPending
										? "导入中…"
										: pastePreview.readyCount > 0
											? `追加导入 ${pastePreview.readyCount} 位责任人`
											: "粘贴名单后点击导入"}
								</Button>
							</Card.Content>
						</Card>
					</div>
				</div>
			)}

			{/* ======================================================
			    TAB 4: 设置
			   ====================================================== */}
			{activeTab === "settings" && (
				<div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-8">
					<div className="mx-auto max-w-2xl space-y-5">
						<Card>
							<Card.Header>
								<Card.Title>表单配置</Card.Title>
							</Card.Header>
							<Card.Content className="space-y-4">
								<TextField fullWidth value={editTitle} onChange={setEditTitle}>
									<Label>表单标题</Label>
									<Input />
								</TextField>

								<TextField fullWidth value={editDesc} onChange={setEditDesc}>
									<Label>填写须知</Label>
									<TextArea rows={3} />
								</TextField>

								<AppSelect
									label="表单状态"
									options={FORM_STATUS_OPTIONS}
									value={editStatus}
									onChange={(v) => setEditStatus(v as FormStatus)}
								/>

								<Separator />

								<SwitchRow
									title="要求责任人必填整改说明"
									description="开启后责任人除上传整改后照片外还须填写整改文字说明"
									isSelected={editRequireNote}
									onChange={setEditRequireNote}
								/>

								<div className="flex justify-end pt-2">
									<Button
										variant="primary"
										onPress={() => void handleSaveSettings()}
										isDisabled={updateForm.isPending}
									>
										{updateForm.isPending ? "保存中…" : "保存设置"}
									</Button>
								</div>
							</Card.Content>
						</Card>

						<Alert status="danger">
							<Alert.Indicator />
							<Alert.Content className="flex flex-row items-center justify-between gap-4">
								<div>
									<Alert.Title>删除表单</Alert.Title>
									<Alert.Description>
										永久删除本表单及其全部责任人、问题记录与照片，不可恢复。
									</Alert.Description>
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
							</Alert.Content>
						</Alert>
					</div>
				</div>
			)}

			{/* 弹窗 */}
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
				assignees={assigneeProgressList}
				unassignedCount={unassignedCount}
				issues={allIssues}
				dailyFrom={dailyFrom}
				dailyTo={dailyTo}
			/>

			<QuickAddIssueDialog
				open={quickAddOpen}
				onClose={() => {
					setQuickAddOpen(false);
					setEditingIssue(null);
					setQuickAddDefaultAssignee(undefined);
				}}
				formId={form.id}
				assignees={assignees}
				defaultAssigneeId={quickAddDefaultAssignee}
				editing={editingIssue}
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

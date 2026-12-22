import { getDueInfo } from "@entities/form/model/due";
import {
	type ActivityEventDTO,
	type AssigneeDTO,
	type AssigneeProgressDTO,
	type FormDTO,
	type FormStatus,
	getIssueDisplayTitle,
	type IssueDTO,
	type IssueStatus,
	type ProgressDTO,
} from "@entities/form/model/types";
import { DueBadge } from "@entities/form/ui/DueBadge";
import { issuePhotoUrls } from "@entities/form/ui/IssuePhotos";
import { AssigneeStatusDot, IssueStatusIcon } from "@entities/form/ui/StatusBadge";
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
	useSyncProjectMembers,
	useUpdateForm,
} from "@features/admin-forms/api/forms-api";
import { AddIssueSheet } from "@features/admin-forms/ui/AddIssueSheet";
import { DailyProgressSection } from "@features/admin-forms/ui/DailyProgressSection";
import { ExportDialog } from "@features/admin-forms/ui/ExportDialog";
import { IssuePeek } from "@features/admin-forms/ui/IssuePeek";
import { QuickAddIssueDialog } from "@features/admin-forms/ui/QuickAddIssueDialog";
import { ShareLinkDialog } from "@features/admin-forms/ui/ShareLinkDialog";
import { parseAssigneePaste } from "@shared/lib/assignee-parser";
import { cn } from "@shared/lib/cn";
import { formatRelativeTime, offsetLocalISODate } from "@shared/lib/date";
import { AppSelect } from "@shared/ui/AppSelect";
import { LIST_HIGHLIGHT_ITEM, useListHighlight } from "@shared/ui/ListHighlight";
import { LoadingRegion, PageSkeleton, SkeletonRows } from "@shared/ui/Loading";
import { preloadImages } from "@shared/ui/ProgressiveImage";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Segmented } from "@shared/ui/Segmented";
import { Sheet } from "@shared/ui/Sheet";
import { SwitchRow } from "@shared/ui/SwitchRow";
import { Tip } from "@shared/ui/Tip";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	ChevronDown,
	ChevronRight,
	ClipboardPaste,
	FileOutput,
	Link2,
	Plus,
	RefreshCw,
	Search,
	Trash2,
	UserPlus,
	X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button as AriaButton, Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import { toast } from "sonner";

type WorkspaceTab = "submissions" | "assignees" | "progress" | "activity" | "settings";

interface FormWorkspaceSearch {
	tab?: WorkspaceTab;
	assigneeId?: string;
	issueId?: string;
}

export const Route = createFileRoute("/admin/forms/$formId")({
	validateSearch: (search: Record<string, unknown>): FormWorkspaceSearch => {
		const rawTab = search.tab;
		const tab: WorkspaceTab | undefined =
			rawTab === "submissions" ||
			rawTab === "assignees" ||
			rawTab === "progress" ||
			rawTab === "activity" ||
			rawTab === "settings"
				? rawTab
				: rawTab === "overview"
					? "progress"
					: undefined;
		return {
			tab,
			assigneeId: typeof search.assigneeId === "string" ? search.assigneeId : undefined,
			issueId: typeof search.issueId === "string" ? search.issueId : undefined,
		};
	},
	component: AdminFormWorkspacePage,
});

const EMPTY_PROGRESS: ProgressDTO = {
	total: 0,
	rectified: 0,
	partial: 0,
	pending: 0,
	rejected: 0,
	completion_rate: 0,
	state: "not_started",
};

const UNDO_MS = 5000;

/**
 * 表单工作台：问题（分组列表 + 侧滑复核面板）、责任人、进度、动态、设置。
 * 删除问题采用 5 秒可撤销的延迟提交，驳回在复核面板内完成，不再弹窗。
 */
function AdminFormWorkspacePage() {
	const { formId } = Route.useParams();
	const search = Route.useSearch();
	const navigate = useNavigate();
	const tab: WorkspaceTab = search.tab ?? "submissions";

	const { data: detail, isLoading } = useAdminFormDetail(formId);
	const { data: progressData } = useAdminProgress(formId);
	const { data: assignees = [] } = useAdminAssignees(formId);
	const { data: allIssues = [], isLoading: issuesLoading } = useAdminIssues(formId, {});
	const updateForm = useUpdateForm(formId);
	const syncProjectMembers = useSyncProjectMembers(formId);

	const [shareOpen, setShareOpen] = useState(false);
	const [exportOpen, setExportOpen] = useState(false);
	const [quickAdd, setQuickAdd] = useState<{
		open: boolean;
		assigneeId?: string;
		editing?: IssueDTO | null;
	}>({
		open: false,
	});
	const [dailyFrom, setDailyFrom] = useState(() => offsetLocalISODate(-13));
	const [dailyTo, setDailyTo] = useState(() => offsetLocalISODate(0));

	const form = detail?.form;
	const overall = progressData?.overall ?? EMPTY_PROGRESS;
	const assigneeProgress = progressData?.assignees ?? [];
	const unassignedCount = progressData?.unassigned_count ?? 0;

	const switchTab = (next: WorkspaceTab, extra?: { assigneeId?: string; issueId?: string }) => {
		void navigate({
			to: "/admin/forms/$formId",
			params: { formId },
			search: { tab: next, ...extra },
		});
	};

	if (isLoading || !form) {
		return <PageSkeleton variant="workspace" label="正在打开表单" />;
	}

	const setStatus = async (status: FormStatus) => {
		try {
			await updateForm.mutateAsync({ status });
			toast.success(status === "open" ? "已开始收集" : "已关闭收集，责任人只能查看");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "切换状态失败");
		}
	};

	const overdueCount = allIssues.filter(
		(i) => getDueInfo(i.due_at, i.status)?.tone === "over",
	).length;

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-background">
			<header className="shrink-0 border-b border-border bg-white px-4 pt-4 pb-3.5 md:px-8 md:pt-5">
				<div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
					<Link to="/admin" className="hover:text-foreground">
						工作总览
					</Link>
					{form.parent_project_id && (
						<>
							<ChevronRight className="size-3.5 shrink-0" />
							<Link
								to="/admin/projects/$projectId"
								params={{ projectId: form.parent_project_id }}
								className="max-w-[200px] truncate font-medium text-brand hover:underline"
							>
								{form.parent_project_title || "所属工作"}
							</Link>
						</>
					)}
					<ChevronRight className="size-3.5 shrink-0" />
					<span className="truncate font-medium text-foreground">{form.title}</span>
				</div>
				<div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
					<div className="flex min-w-0 flex-wrap items-center gap-2.5">
						<h1 className="truncate font-display text-xl leading-tight font-bold text-foreground sm:text-2xl">
							{form.title}
						</h1>
						<StatusMenu form={form} onChange={(s) => void setStatus(s)} />
					</div>
					<div className="flex flex-wrap items-center gap-2">
						{form.parent_project_id && (
							<button
								type="button"
								disabled={syncProjectMembers.isPending}
								onClick={async () => {
									try {
										const res = await syncProjectMembers.mutateAsync();
										toast.success(
											res.created.length > 0
												? `已从所属工作同步 ${res.created.length} 位成员`
												: "成员名单已是最新",
										);
									} catch (err) {
										toast.error(
											err instanceof Error ? err.message : "同步成员失败",
										);
									}
								}}
								className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-ink-2 transition-colors hover:bg-paper-2 disabled:opacity-50"
							>
								<RefreshCw
									className={cn(
										"size-3.5",
										syncProjectMembers.isPending && "animate-spin",
									)}
								/>
								同步工作成员
							</button>
						)}
						<button
							type="button"
							onClick={() => setShareOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-ink-2 transition-colors hover:bg-paper-2 hover:text-foreground"
						>
							<Link2 className="size-4" />
							分享
						</button>
						<button
							type="button"
							onClick={() => setExportOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-ink-2 transition-colors hover:bg-paper-2 hover:text-foreground"
						>
							<FileOutput className="size-4" />
							导出
						</button>
						<button
							type="button"
							onClick={() => setQuickAdd({ open: true })}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold whitespace-nowrap text-white transition-colors hover:bg-brand-deep active:scale-[0.98]"
						>
							<Plus className="size-4" />
							添加问题
						</button>
					</div>
				</div>
				<div className="mt-5 flex flex-wrap items-center justify-between gap-3">
					<Segmented
						ariaLabel="工作台视图"
						size="sm"
						value={tab}
						onChange={(k) => switchTab(k)}
						options={[
							{ value: "submissions", label: "问题", count: allIssues.length },
							{ value: "assignees", label: "责任人", count: assignees.length },
							{ value: "progress", label: "进度" },
							{ value: "activity", label: "动态" },
							{ value: "settings", label: "设置" },
						]}
					/>
					<div className="flex items-center gap-3 text-[13px] text-muted">
						<span className="flex h-2 w-[200px] gap-0.5 overflow-hidden rounded bg-mist">
							{(
								[
									["rectified", "var(--st-ok)"],
									["partial", "var(--st-part)"],
									["rejected", "var(--st-rej)"],
								] as const
							).map(([k, c]) => (
								<span
									key={k}
									className="rounded transition-[width] duration-700"
									style={{
										width: `${overall.total ? (overall[k] / overall.total) * 100 : 0}%`,
										background: c,
									}}
								/>
							))}
						</span>
						<span>
							<span className="num text-base font-semibold text-foreground">
								{overall.rectified}
							</span>
							<span className="num"> / {overall.total}</span> 已整改
						</span>
						{overdueCount > 0 && (
							<span className="num inline-flex h-[22px] items-center rounded-full bg-st-rej-soft px-2 text-xs font-medium text-st-rej-fg">
								超期 {overdueCount}
							</span>
						)}
					</div>
				</div>
			</header>

			{tab === "submissions" && (
				<IssuesTab
					formId={formId}
					issues={allIssues}
					loading={issuesLoading}
					assignees={assignees}
					unassignedCount={unassignedCount}
					initialAssignee={search.assigneeId}
					initialIssueId={search.issueId}
					onEdit={(iss) => setQuickAdd({ open: true, editing: iss })}
					onAdd={() => setQuickAdd({ open: true })}
				/>
			)}
			{tab === "assignees" && (
				<AssigneesTab
					formId={formId}
					form={form}
					assignees={assignees}
					progress={assigneeProgress}
					onAddIssue={(aid) => setQuickAdd({ open: true, assigneeId: aid })}
					onOpenIssues={(aid) => switchTab("submissions", { assigneeId: aid })}
				/>
			)}
			{tab === "progress" && (
				<ScrollArea
					className="flex-1"
					viewportClassName="px-5 pt-2 pb-12 md:px-9"
					aria-label="每日进度"
				>
					<FormDailyProgress
						formId={formId}
						from={dailyFrom}
						to={dailyTo}
						onRangeChange={(f, t) => {
							setDailyFrom(f);
							setDailyTo(t);
						}}
						onSelectAssignee={(aid) =>
							switchTab("submissions", { assigneeId: aid ?? "unassigned" })
						}
					/>
				</ScrollArea>
			)}
			{tab === "activity" && (
				<ActivityTab
					events={progressData?.recent_activity ?? []}
					onOpen={(id) => switchTab("submissions", { issueId: id })}
				/>
			)}
			{tab === "settings" && <SettingsTab form={form} />}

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
				assignees={assigneeProgress}
				unassignedCount={unassignedCount}
				issues={allIssues}
				dailyFrom={dailyFrom}
				dailyTo={dailyTo}
			/>
			<AddIssueSheet
				open={quickAdd.open && !quickAdd.editing}
				onClose={() => setQuickAdd({ open: false })}
				formId={form.id}
				assignees={assignees}
				defaultAssigneeId={quickAdd.assigneeId}
			/>
			<QuickAddIssueDialog
				open={quickAdd.open && Boolean(quickAdd.editing)}
				onClose={() => setQuickAdd({ open: false })}
				formId={form.id}
				assignees={assignees}
				editing={quickAdd.editing ?? null}
			/>
		</div>
	);
}

function StatusMenu({ form, onChange }: { form: FormDTO; onChange: (s: FormStatus) => void }) {
	if (form.status === "draft") {
		return (
			<Link
				to="/admin/forms/$formId/setup"
				params={{ formId: form.id }}
				className="inline-flex h-7 items-center gap-1.5 rounded-full bg-st-pend-soft px-3 text-[13px] font-medium text-st-pend-fg hover:bg-mist-2"
			>
				草稿 · 继续设置
				<ChevronRight className="size-3.5" />
			</Link>
		);
	}
	const open = form.status === "open";
	return (
		<MenuTrigger>
			<AriaButton
				className={cn(
					"inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full pr-2.5 pl-3 text-[13px] font-medium outline-none transition-colors",
					open ? "bg-st-ok-soft text-st-ok-fg" : "bg-st-pend-soft text-st-pend-fg",
				)}
			>
				<span className="size-[7px] rounded-full bg-current" />
				{open ? "收集中" : "已关闭"}
				<ChevronDown className="size-3" />
			</AriaButton>
			<Popover placement="bottom start" offset={6} className="lg-popover w-[220px]">
				<Menu
					aria-label="收集状态"
					className="outline-none"
					onAction={(k) => {
						if (k !== form.status) onChange(k as FormStatus);
					}}
				>
					<MenuItem id="open" className="lg-menu-item">
						<span className="size-2 rounded-full bg-st-ok" />
						收集中
						{open && <span className="ml-auto text-brand">✓</span>}
					</MenuItem>
					<MenuItem id="closed" className="lg-menu-item">
						<span className="size-2 rounded-full bg-st-pend" />
						已关闭
						{!open && <span className="ml-auto text-brand">✓</span>}
					</MenuItem>
				</Menu>
			</Popover>
		</MenuTrigger>
	);
}

/* ===================== 问题与复核 ===================== */

const ISSUE_GROUPS: Array<{ status: IssueStatus; label: string }> = [
	{ status: "partial", label: "部分整改" },
	{ status: "rejected", label: "已驳回" },
	{ status: "pending", label: "待整改" },
	{ status: "rectified", label: "已整改" },
];

function IssuesTab({
	formId,
	issues,
	loading,
	assignees,
	unassignedCount,
	initialAssignee,
	initialIssueId,
	onEdit,
	onAdd,
}: {
	formId: string;
	issues: IssueDTO[];
	loading: boolean;
	assignees: AssigneeDTO[];
	unassignedCount: number;
	initialAssignee?: string;
	initialIssueId?: string;
	onEdit: (iss: IssueDTO) => void;
	onAdd: () => void;
}) {
	const deleteIssue = useDeleteIssue(formId);
	const [q, setQ] = useState("");
	const [who, setWho] = useState(initialAssignee ?? "all");
	const [peekId, setPeekId] = useState<string | null>(initialIssueId ?? null);
	const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
	const [hidden, setHidden] = useState<Record<string, boolean>>({});
	const listRef = useListHighlight<HTMLDivElement>();

	useEffect(() => {
		if (initialAssignee) setWho(initialAssignee);
	}, [initialAssignee]);
	useEffect(() => {
		if (initialIssueId) setPeekId(initialIssueId);
	}, [initialIssueId]);

	const filtered = useMemo(() => {
		const kw = q.trim().toLowerCase();
		return issues.filter((iss) => {
			if (hidden[iss.id]) return false;
			if (who === "unassigned" && iss.assignee_id !== null) return false;
			if (who !== "all" && who !== "unassigned" && iss.assignee_id !== who) return false;
			if (!kw) return true;
			return [iss.title, iss.description, iss.assignee_name, iss.assignee_label].some((s) =>
				s.toLowerCase().includes(kw),
			);
		});
	}, [issues, q, who, hidden]);

	const groups = useMemo(
		() =>
			ISSUE_GROUPS.map((g) => ({
				...g,
				rows: filtered
					.filter((i) => i.status === g.status)
					.sort((a, b) =>
						(b.rectification?.submitted_at ?? b.updated_at).localeCompare(
							a.rectification?.submitted_at ?? a.updated_at,
						),
					),
			})).filter((g) => g.rows.length > 0),
		[filtered],
	);
	const order = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
	const peek = order.find((i) => i.id === peekId) ?? null;
	const peekIndex = peek ? order.indexOf(peek) : -1;
	// 仅在当前图空闲后低优先级预取紧邻前后各 1 题（下一题优先），切题或关闭时自动取消队列
	useEffect(() => {
		if (peekIndex < 0 || order.length < 2) return;
		const seen = new Set<string>([peekId ?? ""]);
		const near: IssueDTO[] = [];
		for (const d of [1, -1]) {
			const cand = order[(peekIndex + d + order.length) % order.length];
			if (cand && !seen.has(cand.id)) {
				seen.add(cand.id);
				near.push(cand);
			}
		}
		return preloadImages(near.flatMap(issuePhotoUrls));
	}, [peekIndex, peekId, order]);

	const go = (d: number) => {
		if (!order.length) return;
		const next = order[(peekIndex + d + order.length) % order.length];
		setPeekId(next.id);
	};

	const removeWithUndo = (iss: IssueDTO) => {
		const nextIndex = peekIndex;
		setHidden((h) => ({ ...h, [iss.id]: true }));
		const rest = order.filter((i) => i.id !== iss.id);
		setPeekId(rest[Math.min(nextIndex, rest.length - 1)]?.id ?? null);
		let undone = false;
		const timer = setTimeout(() => {
			if (undone) return;
			deleteIssue.mutate(iss.id, {
				onError: (err) => {
					setHidden((h) => ({ ...h, [iss.id]: false }));
					toast.error(err instanceof Error ? err.message : "删除失败");
				},
			});
		}, UNDO_MS);
		toast(`已删除「${getIssueDisplayTitle(iss)}」`, {
			duration: UNDO_MS,
			action: {
				label: "撤销",
				onClick: () => {
					undone = true;
					clearTimeout(timer);
					setHidden((h) => ({ ...h, [iss.id]: false }));
				},
			},
		});
	};

	const downloadPhotos = async (iss: IssueDTO) => {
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
		if (!urls.length) {
			toast("这一条还没有照片");
			return;
		}
		toast(`正在依次下载 ${urls.length} 张照片…`);
		for (let i = 0; i < urls.length; i++) {
			const a = document.createElement("a");
			a.href = urls[i].url;
			a.download = urls[i].name;
			document.body.appendChild(a);
			a.click();
			a.remove();
			// 间隔触发，避免浏览器把同一帧内的多次下载拦截成只下第一张
			if (i < urls.length - 1) await new Promise((r) => setTimeout(r, 220));
		}
	};

	const whoOptions = [
		{ value: "all", label: "全部责任人" },
		{ value: "unassigned", label: `待认领（${unassignedCount}）` },
		...assignees.map((a) => ({
			value: a.id,
			label: a.label ? `${a.name} · ${a.label}` : a.name,
		})),
	];

	return (
		<div className="relative min-h-0 flex-1">
			<ScrollArea
				className="absolute inset-0 transition-[right] duration-500"
				style={{
					right: peek ? 550 : 0,
					transitionTimingFunction: "cubic-bezier(0.2,1,0.25,1)",
				}}
				viewportRef={listRef}
				viewportProps={{
					className: "lg-hl pt-0 pr-6 pb-20 pl-3 md:pl-6",
					style: {
						"--hl-color": "var(--color-paper)",
						"--hl-radius": "11px",
					} as React.CSSProperties,
				}}
				aria-label="问题列表"
			>
				<div className="flex flex-wrap items-center gap-2 px-3 pt-1 pb-2">
					<label className="flex h-9 w-[220px] items-center gap-2 rounded-[10px] bg-paper-2 px-3 text-muted focus-within:bg-white focus-within:shadow-[inset_0_0_0_1.5px_var(--focus)]">
						<Search className="size-4 shrink-0" />
						<input
							value={q}
							onChange={(e) => setQ(e.target.value)}
							placeholder="搜索问题或责任人"
							aria-label="搜索问题"
							className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted"
						/>
					</label>
					<AppSelect
						ariaLabel="按责任人筛选"
						options={whoOptions}
						value={who}
						onChange={setWho}
						className="w-[220px]"
					/>
				</div>

				{loading && (
					<LoadingRegion label="正在加载问题" className="pt-2">
						<SkeletonRows count={7} thumb />
					</LoadingRegion>
				)}
				{!loading && issues.length === 0 && (
					<div className="flex flex-col items-center py-20 text-center">
						<p className="font-display text-xl">还没有问题</p>
						<p className="mt-2 text-muted">
							添加问题并指派给责任人，他们打开链接就能看到。
						</p>
						<button
							type="button"
							onClick={onAdd}
							className="mt-6 inline-flex h-10 items-center gap-2 rounded-[10px] bg-brand px-5 font-medium text-white hover:bg-brand-deep"
						>
							<Plus className="size-4" />
							添加问题
						</button>
					</div>
				)}
				{!loading && issues.length > 0 && filtered.length === 0 && (
					<div className="px-4 py-14 text-center text-muted">没有符合条件的问题</div>
				)}

				{groups.map((g) => {
					const closed = !!collapsed[g.status];
					return (
						<section key={g.status}>
							<button
								type="button"
								onClick={() => setCollapsed((c) => ({ ...c, [g.status]: !closed }))}
								aria-expanded={!closed}
								className="mt-1.5 flex h-10 w-full items-center gap-2 px-3 text-[13px] font-medium text-muted hover:text-foreground"
							>
								<ChevronDown
									className={cn(
										"size-3.5 transition-transform duration-300",
										closed && "-rotate-90",
									)}
								/>
								<IssueStatusIcon status={g.status} />
								<span className="text-foreground">{g.label}</span>
								<span className="num">{g.rows.length}</span>
							</button>
							<div className="lg-collapse" data-open={!closed}>
								<div>
									{g.rows.map((iss) => (
										<IssueRow
											key={iss.id}
											issue={iss}
											active={peek?.id === iss.id}
											onClick={() => setPeekId(iss.id)}
										/>
									))}
								</div>
							</div>
						</section>
					);
				})}
			</ScrollArea>

			<div
				className={cn(
					"absolute top-2.5 right-2.5 bottom-2.5 z-10 w-[540px] overflow-hidden rounded-2xl bg-white shadow-[var(--shadow-soft)] transition-transform duration-500",
					peek ? "translate-x-0" : "pointer-events-none translate-x-[calc(100%+24px)]",
				)}
				style={{ transitionTimingFunction: "cubic-bezier(0.2,1.05,0.25,1)" }}
			>
				{peek && (
					<IssuePeek
						formId={formId}
						issue={peek}
						position={peekIndex + 1}
						total={order.length}
						onPrev={() => go(-1)}
						onNext={() => go(1)}
						onClose={() => setPeekId(null)}
						onEdit={() => onEdit(peek)}
						onDelete={() => removeWithUndo(peek)}
						onDownload={() => void downloadPhotos(peek)}
					/>
				)}
			</div>
		</div>
	);
}

function IssueRow({
	issue,
	active,
	onClick,
}: {
	issue: IssueDTO;
	active: boolean;
	onClick: () => void;
}) {
	const photos = [...(issue.rectification?.photos ?? []), ...issue.original_photos];
	const time = issue.rectification?.submitted_at ?? issue.updated_at;
	return (
		<button
			type="button"
			{...LIST_HIGHLIGHT_ITEM}
			onClick={onClick}
			aria-pressed={active}
			className={cn(
				"flex h-[46px] w-full items-center gap-3 rounded-[11px] pr-3.5 pl-3 text-left outline-none transition-colors focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)]",
				active && "bg-brand-soft",
			)}
		>
			<span className="min-w-0 flex-1 truncate font-medium">
				{getIssueDisplayTitle(issue)}
			</span>
			<span className="flex w-[76px] shrink-0 items-center gap-1.5">
				{photos[0] ? (
					<span className="h-[30px] w-11 shrink-0 overflow-hidden rounded-[7px] bg-mist">
						<img
							src={photos[0].thumb_url}
							alt=""
							className="size-full object-cover"
							loading="lazy"
						/>
					</span>
				) : (
					<span className="h-[30px] w-11" />
				)}
				{photos.length > 1 && (
					<span className="num text-[12.5px] text-muted">{photos.length}</span>
				)}
			</span>
			<span className="w-[84px] shrink-0">
				<DueBadge info={getDueInfo(issue.due_at, issue.status)} />
			</span>
			<span className="flex w-[110px] shrink-0 items-center gap-2 text-[13px] text-ink-2">
				{issue.assignee_id ? (
					<>
						<span className="font-num flex size-[22px] shrink-0 items-center justify-center rounded-full bg-mist-2 text-[11px] font-semibold">
							{issue.assignee_name.slice(0, 1)}
						</span>
						<span className="truncate">{issue.assignee_name}</span>
					</>
				) : (
					<span className="text-muted">待认领</span>
				)}
			</span>
			<span className="w-[76px] shrink-0 text-right text-[13px] text-muted">
				{formatRelativeTime(time)}
			</span>
		</button>
	);
}

/* ===================== 责任人 ===================== */

function AssigneesTab({
	formId,
	form,
	assignees,
	progress,
	onAddIssue,
	onOpenIssues,
}: {
	formId: string;
	form: FormDTO;
	assignees: AssigneeDTO[];
	progress: AssigneeProgressDTO[];
	onAddIssue: (assigneeId: string) => void;
	onOpenIssues: (assigneeId: string) => void;
}) {
	const batchPaste = useBatchPasteAssignees(formId);
	const deleteAssignee = useDeleteAssignee(formId);
	const [pasteOpen, setPasteOpen] = useState(false);
	const [pasteText, setPasteText] = useState("");
	const [confirmRemove, setConfirmRemove] = useState<AssigneeDTO | null>(null);

	const existingKeys = useMemo(
		() => new Set(assignees.map((a) => `${a.name}\u0000${a.label}`)),
		[assignees],
	);
	const preview = useMemo(
		() => parseAssigneePaste(pasteText, existingKeys),
		[pasteText, existingKeys],
	);
	const byId = useMemo(() => new Map(progress.map((p) => [p.assignee.id, p])), [progress]);
	const shareUrl = `${window.location.origin}/f/${form.share_token}`;

	const importPaste = async () => {
		if (!preview.readyCount) return;
		try {
			const res = await batchPaste.mutateAsync(pasteText);
			toast.success(
				`已添加 ${res.created.length} 位责任人${res.skipped ? `，忽略 ${res.skipped} 条重复` : ""}`,
			);
			setPasteText("");
			setPasteOpen(false);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "导入失败");
		}
	};

	const remove = async (a: AssigneeDTO, force = false) => {
		try {
			await deleteAssignee.mutateAsync({ id: a.id, force });
			toast.success(`已移除「${a.name}」`);
			setConfirmRemove(null);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "移除失败";
			if (!force && msg.includes("问题")) {
				setConfirmRemove(a);
				return;
			}
			toast.error(msg);
		}
	};

	return (
		<ScrollArea
			className="flex-1"
			viewportClassName="px-3 pt-0 pb-16 md:px-6"
			aria-label="责任人列表"
		>
			<div className="flex flex-wrap items-center justify-between gap-3 px-3 pb-2">
				<div className="flex items-center gap-1 text-muted">
					<span className="num">{assignees.length}</span> 位责任人
					<Tip>每个人都有专属直达链接，打开后直接进入自己的清单，不用再选名字。</Tip>
				</div>
				<button
					type="button"
					onClick={() => setPasteOpen((v) => !v)}
					aria-expanded={pasteOpen}
					className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-paper-2 px-3.5 font-medium text-ink-2 hover:bg-mist"
				>
					<ClipboardPaste className="size-4" />
					批量粘贴添加
				</button>
			</div>

			<div className="lg-collapse" data-open={pasteOpen}>
				<div>
					<div className="mx-3 mb-4 rounded-2xl bg-paper p-4">
						<textarea
							value={pasteText}
							onChange={(e) => setPasteText(e.target.value)}
							rows={4}
							placeholder={
								"每行一位：姓名 部门，可以从 Excel 直接复制两列\n张建国 一车间\n赵敏 安环部"
							}
							aria-label="粘贴责任人名单"
							className="block w-full resize-none rounded-[10px] bg-white px-3 py-2.5 font-mono text-[13px] leading-relaxed outline-none focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
						<div className="mt-3 flex flex-wrap items-center gap-1.5">
							{preview.rows.map((r) => (
								<span
									key={r.index}
									className={cn(
										"lg-pop inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[13px]",
										r.status === "ready"
											? "bg-white"
											: "bg-st-rej-soft text-st-rej-fg line-through",
									)}
								>
									{r.name}
									{r.label && (
										<span className="text-xs text-muted">{r.label}</span>
									)}
								</span>
							))}
							<span className="flex-1" />
							<button
								type="button"
								disabled={!preview.readyCount || batchPaste.isPending}
								onClick={() => void importPaste()}
								className="h-9 rounded-[10px] bg-brand px-4 font-medium text-white hover:bg-brand-deep disabled:bg-mist-2 disabled:text-[#8792a2]"
							>
								添加 <span className="num">{preview.readyCount}</span> 位
							</button>
						</div>
					</div>
				</div>
			</div>

			{assignees.map((a, i) => {
				const p = byId.get(a.id);
				const prog = p?.progress ?? EMPTY_PROGRESS;
				return (
					<div
						key={a.id}
						className="lg-rise group flex h-14 items-center gap-3 rounded-xl px-3 hover:bg-paper"
						style={{ "--i": Math.min(i, 12) } as React.CSSProperties}
					>
						<button
							type="button"
							onClick={() => onOpenIssues(a.id)}
							className="flex min-w-0 flex-1 items-center gap-3 text-left"
						>
							<span className="font-num flex size-[30px] shrink-0 items-center justify-center rounded-full bg-mist font-semibold text-ink-2">
								{a.name.slice(0, 1)}
							</span>
							<span className="min-w-0 truncate font-medium">{a.name}</span>
							<span className="truncate text-[13px] text-muted">{a.label}</span>
						</button>
						<span className="flex w-[110px] items-center gap-2">
							<ProgressRing
								value={prog.total ? prog.rectified / prog.total : 0}
								size={22}
								stroke={3}
							/>
							<span className="num text-[14px]">
								{prog.rectified}/{prog.total}
							</span>
						</span>
						<span className="w-[84px]">
							<AssigneeStatusDot
								rejected={prog.rejected}
								rectified={prog.rectified}
								partial={prog.partial}
								pending={prog.pending}
							/>
						</span>
						<span className="hidden w-[96px] text-[13px] text-muted md:block">
							{formatRelativeTime(p?.latest_submitted_at, "未提交")}
						</span>
						<span className="flex w-[220px] justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
							<button
								type="button"
								onClick={async () => {
									await navigator.clipboard.writeText(`${shareUrl}?a=${a.id}`);
									toast.success(`已复制「${a.name}」的直达链接`);
								}}
								className="h-8 rounded-[9px] px-2.5 text-[13px] text-ink-2 hover:bg-mist"
							>
								复制直达链接
							</button>
							<button
								type="button"
								onClick={() => onAddIssue(a.id)}
								className="inline-flex h-8 items-center gap-1 rounded-[9px] px-2.5 text-[13px] text-ink-2 hover:bg-mist"
							>
								<UserPlus className="size-3.5" />
								加问题
							</button>
							<button
								type="button"
								onClick={() => void remove(a)}
								aria-label={`移除 ${a.name}`}
								className="flex size-8 items-center justify-center rounded-[9px] text-muted hover:bg-st-rej-soft hover:text-st-rej-fg"
							>
								<X className="size-4" />
							</button>
						</span>
					</div>
				);
			})}

			<Sheet
				open={Boolean(confirmRemove)}
				onClose={() => setConfirmRemove(null)}
				ariaLabel="确认移除责任人"
				side="center"
			>
				<p className="font-display text-xl">移除「{confirmRemove?.name}」？</p>
				<p className="mt-2 leading-relaxed text-muted">
					TA 名下已有整改问题，移除会一并删除这些问题和已上传的整改记录，无法恢复。
				</p>
				<div className="mt-6 flex justify-end gap-2">
					<button
						type="button"
						onClick={() => setConfirmRemove(null)}
						className="h-9 rounded-[10px] px-4 font-medium text-ink-2 hover:bg-paper-2"
					>
						取消
					</button>
					<button
						type="button"
						onClick={() => confirmRemove && void remove(confirmRemove, true)}
						className="h-9 rounded-[10px] bg-st-rej px-4 font-medium text-white hover:bg-st-rej-fg"
					>
						连同问题一起移除
					</button>
				</div>
			</Sheet>
		</ScrollArea>
	);
}

/* ===================== 进度与动态 ===================== */

const ACTIVITY_TEXT: Record<ActivityEventDTO["kind"], string> = {
	submitted: "提交了完全整改",
	partial: "提交了部分整改",
	rejected: "的整改被驳回",
	created: "新增了问题",
	claimed: "认领了问题",
};

function ActivityTab({
	events,
	onOpen,
}: {
	events: ActivityEventDTO[];
	onOpen: (issueId: string) => void;
}) {
	return (
		<ScrollArea
			className="flex-1"
			viewportClassName="px-5 pt-2 pb-16 md:px-9"
			aria-label="动态记录"
		>
			{events.length === 0 ? (
				<div className="max-w-[660px] py-16 text-center text-sm text-muted">
					还没有整改动态，责任人提交后会按时间显示在这里
				</div>
			) : (
				<ul className="relative max-w-[660px]">
					<span
						className="absolute top-5 bottom-5 left-[13px] w-[1.5px] bg-mist"
						aria-hidden="true"
					/>
					{events.map((ev) => (
						<li key={`${ev.kind}-${ev.issue_id}-${ev.occurred_at}`}>
							<button
								type="button"
								onClick={() => onOpen(ev.issue_id)}
								className="relative flex w-full items-start gap-3.5 rounded-xl py-2.5 pr-3 text-left transition-colors hover:bg-paper"
							>
								<span className="font-num relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full bg-mist text-xs font-semibold text-ink-2 ring-4 ring-white">
									{(ev.assignee_name || "?").slice(0, 1)}
								</span>
								<span className="min-w-0 flex-1 leading-relaxed">
									<b className="font-medium text-foreground">
										{ev.assignee_name || "成员"}
									</b>{" "}
									<span className="text-ink-2">{ACTIVITY_TEXT[ev.kind]}</span>
									<span className="mt-0.5 block truncate text-[12.5px] text-muted">
										{ev.title || ev.description || "（仅照片问题）"} ·{" "}
										{formatRelativeTime(ev.occurred_at)}
									</span>
								</span>
							</button>
						</li>
					))}
				</ul>
			)}
		</ScrollArea>
	);
}

function FormDailyProgress({
	formId,
	from,
	to,
	onRangeChange,
	onSelectAssignee,
}: {
	formId: string;
	from: string;
	to: string;
	onRangeChange: (from: string, to: string) => void;
	onSelectAssignee: (assigneeId: string | null) => void;
}) {
	const query = useFormDailyProgress(formId, from, to);
	return (
		<DailyProgressSection
			from={from}
			to={to}
			onRangeChange={onRangeChange}
			report={query.data}
			isLoading={query.isLoading}
			error={query.error instanceof Error ? query.error : null}
			exportUrl={getFormDailyExportUrl(formId, from, to)}
			onSelectAssignee={onSelectAssignee}
			showInlineExport
		/>
	);
}

/* ===================== 设置 ===================== */

function normalizeDueDays(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0
		? Math.trunc(value)
		: 0;
}

function SettingsTab({ form }: { form: FormDTO }) {
	const updateForm = useUpdateForm(form.id);
	const deleteForm = useDeleteForm();
	const navigate = useNavigate();
	const initialDueDays = normalizeDueDays(form.due_days);
	const [title, setTitle] = useState(form.title);
	const [desc, setDesc] = useState(form.description);
	const [requireNote, setRequireNote] = useState(form.require_rectification_note);
	const [dueDays, setDueDays] = useState(String(initialDueDays));
	const [confirmDelete, setConfirmDelete] = useState(false);

	useEffect(() => {
		setTitle(form.title);
		setDesc(form.description);
		setRequireNote(form.require_rectification_note);
		setDueDays(String(initialDueDays));
	}, [form.title, form.description, form.require_rectification_note, initialDueDays]);

	const dirty =
		title !== form.title ||
		desc !== form.description ||
		requireNote !== form.require_rectification_note ||
		Number(dueDays) !== initialDueDays;
	const dueOptions = [0, 3, 5, 7, 10, 14, 30, initialDueDays]
		.filter((d, i, all) => Number.isFinite(d) && d >= 0 && all.indexOf(d) === i)
		.sort((a, b) => a - b)
		.map((d) => ({ value: String(d), label: d === 0 ? "不设期限" : `下发后 ${d} 天内` }));

	const save = async () => {
		if (!title.trim()) {
			toast.error("表单名称不能为空");
			return;
		}
		try {
			await updateForm.mutateAsync({
				title: title.trim(),
				description: desc.trim(),
				require_rectification_note: requireNote,
				due_days: Number(dueDays),
			});
			toast.success("设置已保存");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "保存失败");
		}
	};

	const remove = async () => {
		try {
			await deleteForm.mutateAsync(form.id);
			toast.success("表单已删除");
			await navigate({ to: "/admin" });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "删除失败");
		}
	};

	const field =
		"mt-2 block w-full rounded-[10px] bg-paper-2 px-3 outline-none transition focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]";

	return (
		<ScrollArea
			className="flex-1"
			viewportClassName="px-5 pt-0 pb-16 md:px-9"
			aria-label="表单设置"
		>
			<div className="flex max-w-[620px] flex-col gap-6 pt-3">
				<label className="block font-medium">
					表单名称
					<input
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						className={cn(field, "h-10")}
					/>
				</label>
				<label className="block font-medium">
					填写须知
					<textarea
						value={desc}
						onChange={(e) => setDesc(e.target.value)}
						rows={3}
						placeholder="会显示在责任人页面顶部，比如截止时间、拍照要求"
						className={cn(field, "resize-none py-2.5 leading-relaxed font-normal")}
					/>
				</label>
				<div className="flex flex-col gap-4 rounded-2xl bg-paper p-[18px]">
					<div className="flex items-center gap-3">
						<div className="flex-1">
							<div className="font-medium">整改期限</div>
							<div className="mt-0.5 text-[13px] text-muted">
								每个问题从下发时起算；单个问题可以在复核面板里延期
							</div>
						</div>
						<AppSelect
							ariaLabel="整改期限"
							options={dueOptions}
							value={dueDays}
							onChange={setDueDays}
							className="w-[168px]"
						/>
					</div>
					<SwitchRow
						title="整改说明必填"
						description="关闭时只需上传整改照片"
						isSelected={requireNote}
						onChange={setRequireNote}
					/>
				</div>
				<div className="flex justify-end">
					<button
						type="button"
						disabled={!dirty || updateForm.isPending}
						onClick={() => void save()}
						className="h-9 w-[104px] rounded-[10px] bg-brand font-medium text-white hover:bg-brand-deep disabled:bg-mist-2 disabled:text-[#8792a2]"
					>
						{updateForm.isPending ? "保存中…" : "保存更改"}
					</button>
				</div>
				<div className="flex items-center gap-3 pt-6">
					<div className="flex-1">
						<div className="font-medium text-st-rej-fg">删除表单</div>
						<div className="mt-0.5 text-[13px] text-muted">
							责任人、问题、整改记录和照片都会被永久删除
						</div>
					</div>
					<button
						type="button"
						onClick={() => setConfirmDelete(true)}
						className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-st-rej-soft px-4 font-medium text-st-rej-fg hover:bg-[#f8d7d3]"
					>
						<Trash2 className="size-4" />
						删除表单
					</button>
				</div>
			</div>

			<Sheet
				open={confirmDelete}
				onClose={() => setConfirmDelete(false)}
				ariaLabel="确认删除表单"
				side="center"
			>
				<p className="font-display text-xl">删除「{form.title}」？</p>
				<p className="mt-2 leading-relaxed text-muted">
					所有责任人、问题、整改记录与照片将被永久清除，无法恢复。
				</p>
				<div className="mt-6 flex justify-end gap-2">
					<button
						type="button"
						onClick={() => setConfirmDelete(false)}
						className="h-9 rounded-[10px] px-4 font-medium text-ink-2 hover:bg-paper-2"
					>
						取消
					</button>
					<button
						type="button"
						onClick={() => void remove()}
						className="h-9 rounded-[10px] bg-st-rej px-4 font-medium text-white hover:bg-st-rej-fg"
					>
						永久删除
					</button>
				</div>
			</Sheet>
		</ScrollArea>
	);
}

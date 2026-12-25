import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import {
	computeAverageProgress,
	computeTaskAlert,
	dateInputToISO,
	extractISODate,
	getTaskCompletionState,
	getTaskProgressPct,
	type TaskCompletionFilter,
} from "@entities/project/model/deadline";
import { useDeleteForm } from "@features/admin-forms/api/forms-api";
import { useMe } from "@features/auth/api/auth-api";
import {
	useAdminBatchDeleteAnyTasks,
	useAdminBatchScheduleAnyTasks,
	useAdminDeleteAnyTask,
	useAdminRejectAnyTaskProgress,
	useAdminSubmitAnyTaskProgress,
	useAdminUpdateAnyTask,
	useCreateMemberTasksBatch,
	useGlobalMemberWorkspace,
	useReassignMemberTasks,
} from "@features/projects/api/members-api";
import { useAdminTaskLogs, useCreateAdminUser } from "@features/projects/api/projects-api";
import { AdminShareDialog } from "@features/projects/ui/AdminShareDialog";
import {
	GlobalOverviewCharts,
	memberOverviewsToAdminDTOs,
} from "@features/projects/ui/MemberOverviewCharts";
import {
	MultiTaskComposerSheet,
	type MultiTaskOutputItem,
} from "@features/projects/ui/MultiTaskComposerSheet";
import { ProjectGanttChart } from "@features/projects/ui/ProjectGanttChart";
import { BatchScheduleModal, EditSingleTaskModal } from "@features/projects/ui/ProjectModals";
import { ReassignUserModal } from "@features/projects/ui/ReassignUserModal";
import { TaskProgressDrawer } from "@features/projects/ui/TaskProgressDrawer";
import { copyText } from "@shared/lib/clipboard";
import { cn } from "@shared/lib/cn";
import { offsetLocalISODate } from "@shared/lib/date";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { PageSkeleton } from "@shared/ui/Loading";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowRightLeft,
	BarChart3,
	Calendar,
	ClipboardCheck,
	Copy,
	GanttChartSquare,
	ListTodo,
	Plus,
	QrCode,
	Search,
	Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

type OverviewTab = "charts" | "gantt" | "tasks" | "rectifications";

interface OverviewSearch {
	tab?: OverviewTab;
}

export const Route = createFileRoute("/admin/")({
	validateSearch: (search: Record<string, unknown>): OverviewSearch => {
		const raw = typeof search.tab === "string" ? search.tab : "";
		if (raw === "charts" || raw === "gantt" || raw === "tasks" || raw === "rectifications") {
			return { tab: raw };
		}
		return {};
	},
	component: AdminOverviewPage,
});

const STATUS_BADGE = {
	pending: ["未开始", "bg-slate-100 text-slate-600"],
	in_progress: ["进行中", "bg-brand-soft text-brand-deep"],
	completed: ["已完成", "bg-st-ok-soft text-st-ok-fg"],
	rejected: ["已驳回", "bg-st-rej-soft text-st-rej-fg"],
} as const;

/**
 * 管理员「工作总览」一体化看板：
 * - 不再以工作容器卡片组织，改为全局汇总所有人员的甘特图、任务清单、整改表单与可视化统计；
 * - 默认聚焦「进度与整改可视化」标签页，支持图表点击下钻至对应人员看板。
 */
function AdminOverviewPage() {
	const navigate = useNavigate();
	const { tab: searchTab } = Route.useSearch();
	const activeTab: OverviewTab = searchTab ?? "charts";

	const [from, setFrom] = useState(() => offsetLocalISODate(-13));
	const [to, setTo] = useState(() => offsetLocalISODate(0));

	const { data: me } = useMe();
	const { data, isLoading } = useGlobalMemberWorkspace(from, to);
	const createTasksBatch = useCreateMemberTasksBatch();
	const createAdminUser = useCreateAdminUser();
	const reassignTasks = useReassignMemberTasks();
	const submitProgress = useAdminSubmitAnyTaskProgress();
	const rejectProgress = useAdminRejectAnyTaskProgress();
	const updateTask = useAdminUpdateAnyTask();
	const deleteTask = useAdminDeleteAnyTask();
	const batchDeleteTasks = useAdminBatchDeleteAnyTasks();
	const batchScheduleTasks = useAdminBatchScheduleAnyTasks();
	const deleteForm = useDeleteForm();

	// 筛选与批量选中状态
	const [memberFilter, setMemberFilter] = useState("all");
	const [statusFilter, setStatusFilter] = useState<TaskCompletionFilter>("all");
	const [taskSearch, setTaskSearch] = useState("");
	const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());

	const [rectStatusFilter, setRectStatusFilter] = useState<"all" | "open" | "draft" | "closed">(
		"all",
	);
	const [rectSearch, setRectSearch] = useState("");

	// 抽屉与弹窗
	const [composerOpen, setComposerOpen] = useState(false);
	const [shareOpen, setShareOpen] = useState(false);
	const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
	const [editingTask, setEditingTask] = useState<IssueDTO | null>(null);
	const [reassignTargets, setReassignTargets] = useState<IssueDTO[] | null>(null);
	const [batchScheduleOpen, setBatchScheduleOpen] = useState(false);
	const [deleteConfirm, setDeleteConfirm] = useState<
		| { kind: "single-task"; task: IssueDTO }
		| { kind: "batch-tasks"; tasks: IssueDTO[] }
		| { kind: "rect-form"; id: string; title: string }
		| null
	>(null);

	const members = data?.members ?? [];
	const tasks = data?.tasks ?? [];
	const rectForms = data?.rectification_forms ?? [];
	const recentLogs = data?.recent_logs ?? [];
	const defaultFormId = data?.default_form_id ?? "";
	const sharePath = data?.share_path ?? "";

	const systemUsers = useMemo(() => memberOverviewsToAdminDTOs(members), [members]);

	const activeTask = useMemo(
		() => (activeTaskId ? (tasks.find((t) => t.id === activeTaskId) ?? null) : null),
		[tasks, activeTaskId],
	);

	const { data: activeLogs = [], isLoading: logsLoading } = useAdminTaskLogs(
		activeTask?.form_id ?? "",
		activeTask?.id ?? null,
	);

	const setTab = (next: OverviewTab) => {
		void navigate({
			to: "/admin",
			search: next === "charts" ? {} : { tab: next },
			replace: true,
		});
	};

	// 全局 KPI 汇总
	const summary = useMemo(() => {
		const activeMembersCount = members.filter((m) => !m.disabled).length;
		const counts = { all: tasks.length, pending: 0, in_progress: 0, completed: 0, rejected: 0 };
		let riskCount = 0;
		for (const t of tasks) {
			counts[getTaskCompletionState(t)]++;
			const lv = computeTaskAlert(t).level;
			if (lv === "overdue" || lv === "red" || lv === "yellow" || t.status === "rejected") {
				riskCount++;
			}
		}
		const avgProgress = computeAverageProgress(tasks);
		const rectReviewCount = rectForms
			.filter((f) => f.status === "open")
			.reduce((sum, f) => sum + f.review_count, 0);
		return {
			activeMembersCount,
			counts,
			todoCount: counts.pending + counts.in_progress + counts.rejected,
			riskCount,
			avgProgress,
			rectReviewCount,
		};
	}, [members, tasks, rectForms]);

	// 甘特图与任务清单筛选结果
	const filteredTasks = useMemo(() => {
		const kw = taskSearch.trim().toLowerCase();
		return tasks.filter((t) => {
			if (memberFilter !== "all") {
				if (memberFilter === "__unassigned__") {
					if (t.assignee_user_id || t.assignee_name.trim()) return false;
				} else {
					const m = members.find((u) => u.id === memberFilter);
					const byUid = t.assignee_user_id === memberFilter;
					const byName =
						!t.assignee_user_id &&
						Boolean(m) &&
						t.assignee_name.trim() === m?.display_name.trim();
					if (!byUid && !byName) return false;
				}
			}
			if (statusFilter !== "all" && getTaskCompletionState(t) !== statusFilter) return false;
			if (kw) {
				const hit = [t.title, t.description, t.assignee_name, t.assignee_label].some((s) =>
					s.toLowerCase().includes(kw),
				);
				if (!hit) return false;
			}
			return true;
		});
	}, [tasks, members, memberFilter, statusFilter, taskSearch]);

	const ganttTasks = useMemo(() => {
		if (memberFilter === "all") return tasks;
		return filteredTasks;
	}, [tasks, memberFilter, filteredTasks]);

	const filteredRectForms = useMemo(() => {
		const kw = rectSearch.trim().toLowerCase();
		return rectForms.filter((f) => {
			if (rectStatusFilter !== "all" && f.status !== rectStatusFilter) return false;
			if (
				kw &&
				!f.title.toLowerCase().includes(kw) &&
				!f.description.toLowerCase().includes(kw)
			) {
				return false;
			}
			return true;
		});
	}, [rectForms, rectStatusFilter, rectSearch]);

	const selectedTaskObjects = useMemo(
		() => tasks.filter((t) => selectedTaskIds.has(t.id)),
		[tasks, selectedTaskIds],
	);

	const toggleSelectTask = (id: string) => {
		setSelectedTaskIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const toggleSelectAllFiltered = () => {
		if (filteredTasks.length === 0) return;
		const allSelected = filteredTasks.every((t) => selectedTaskIds.has(t.id));
		if (allSelected) {
			setSelectedTaskIds(new Set());
		} else {
			setSelectedTaskIds(new Set(filteredTasks.map((t) => t.id)));
		}
	};

	const handleSubmitBatchTasks = async (items: MultiTaskOutputItem[]) => {
		try {
			const res = await createTasksBatch.mutateAsync({
				form_id: defaultFormId || undefined,
				issues: items.map((it) => ({
					title: it.title,
					description: it.description,
					photo_ids: it.photo_ids,
					target_scope: it.assignee_id || it.assignee_user_id ? "selected" : "unassigned",
					assignee_ids: it.assignee_id ? [it.assignee_id] : [],
					user_ids: it.assignee_user_id ? [it.assignee_user_id] : [],
					start_at: it.start_at,
					due_at: it.due_at,
					warn_days_before: it.warn_days_before,
					urgent_days_before: it.urgent_days_before,
				})),
			});
			toast.success(`已成功指派 ${res.created_count} 条任务`);
			setComposerOpen(false);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "指派任务失败");
			throw err;
		}
	};

	if (isLoading && !data) {
		return <PageSkeleton variant="workspace" label="正在加载工作总览" />;
	}

	const tabs: Array<{
		key: OverviewTab;
		label: string;
		icon: React.ReactNode;
		badge?: number;
	}> = [
		{
			key: "charts",
			label: "进度与整改可视化",
			icon: <BarChart3 className="size-4" />,
		},
		{
			key: "gantt",
			label: "全员甘特图",
			icon: <GanttChartSquare className="size-4" />,
			badge: tasks.length,
		},
		{
			key: "tasks",
			label: "全员任务清单",
			icon: <ListTodo className="size-4" />,
			badge: tasks.length,
		},
		{
			key: "rectifications",
			label: "整改表单",
			icon: <ClipboardCheck className="size-4" />,
			badge: rectForms.length,
		},
	];

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-paper">
			{/* 页眉 + 核心指标 + 4 标签导航 */}
			<header className="shrink-0 border-b border-line bg-white">
				<div className="mx-auto max-w-[1440px] px-4 pt-4 md:px-7">
					<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
						<div className="min-w-0">
							<h1 className="font-display text-[20px] font-semibold text-foreground md:text-[22px]">
								工作总览
							</h1>
							<p className="mt-0.5 text-xs text-muted">
								按人员全局统筹所有工作任务的排期推进、整改表单及近期可视化统计。
							</p>
						</div>

						<div className="flex flex-wrap items-center gap-2">
							<button
								type="button"
								onClick={() => setComposerOpen(true)}
								className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-deep"
							>
								<Plus className="size-4" />
								<span>指派新任务</span>
							</button>
							<Link
								to="/admin/forms/new"
								className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3.5 text-xs font-semibold text-foreground transition hover:border-brand/40 hover:bg-paper"
							>
								<ClipboardCheck className="size-4 text-brand" />
								<span>发布整改表单</span>
							</Link>
							<button
								type="button"
								onClick={() => setShareOpen(true)}
								className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3.5 text-xs font-semibold text-foreground transition hover:border-brand/40 hover:bg-paper"
								title="当前管理员专属填报二维码与分享链接"
							>
								<QrCode className="size-4 text-brand" />
								<span>扫码分享</span>
							</button>
						</div>
					</div>

					{/* 5 项全局核心 KPI 卡 */}
					<div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-2.5">
							<div className="text-[11px] font-medium text-muted">在岗人员</div>
							<div className="num mt-1 text-xl font-bold text-foreground">
								{summary.activeMembersCount}
							</div>
						</div>
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-2.5">
							<div className="text-[11px] font-medium text-muted">进行中 / 待办</div>
							<div className="mt-1 flex items-baseline gap-1.5">
								<span className="num text-xl font-bold text-foreground">
									{summary.todoCount}
								</span>
								<span className="num text-[11px] text-muted">
									/ {summary.counts.all} 项
								</span>
							</div>
						</div>
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-2.5">
							<div className="text-[11px] font-medium text-muted">
								超期 / 预警任务
							</div>
							<div
								className={cn(
									"num mt-1 text-xl font-bold",
									summary.riskCount > 0 ? "text-st-rej" : "text-foreground",
								)}
							>
								{summary.riskCount}
							</div>
						</div>
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-2.5">
							<div className="text-[11px] font-medium text-muted">全员平均进度</div>
							<div className="mt-1 flex items-center gap-2">
								<span className="num text-xl font-bold text-brand">
									{summary.avgProgress}%
								</span>
								<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-mist">
									<div
										className={cn(
											"h-full rounded-full transition-[width]",
											summary.avgProgress >= 100 ? "bg-st-ok" : "bg-brand",
										)}
										style={{ width: `${summary.avgProgress}%` }}
									/>
								</div>
							</div>
						</div>
						<div className="col-span-2 rounded-xl border border-line bg-paper/70 px-3.5 py-2.5 sm:col-span-1">
							<div className="text-[11px] font-medium text-muted">
								整改表单 / 待复核
							</div>
							<div className="mt-1 flex items-baseline gap-2">
								<span className="num text-xl font-bold text-foreground">
									{rectForms.length}
								</span>
								{summary.rectReviewCount > 0 && (
									<span className="num rounded-full bg-amber-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700">
										{summary.rectReviewCount} 待复核
									</span>
								)}
							</div>
						</div>
					</div>

					{/* 4 个核心标签页 */}
					<nav
						aria-label="工作总览视图切换"
						className="-mb-px mt-3 flex gap-1 overflow-x-auto pb-0.5"
					>
						{tabs.map((t) => {
							const on = activeTab === t.key;
							return (
								<button
									key={t.key}
									type="button"
									onClick={() => setTab(t.key)}
									className={cn(
										"inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors sm:text-[13px]",
										on
											? "border-brand text-brand"
											: "border-transparent text-muted hover:text-foreground",
									)}
								>
									{t.icon}
									<span>{t.label}</span>
									{t.badge !== undefined && (
										<span
											className={cn(
												"num rounded-full px-1.5 py-0.5 text-[10.5px]",
												on
													? "bg-brand-soft text-brand-deep"
													: "bg-slate-100 text-slate-600",
											)}
										>
											{t.badge}
										</span>
									)}
								</button>
							);
						})}
					</nav>
				</div>
			</header>

			{/* 内容主区 */}
			<ScrollArea
				className="flex-1"
				viewportClassName="py-4 md:py-5"
				aria-label="工作总览内容"
			>
				<div className="mx-auto max-w-[1440px] space-y-4 px-4 md:px-7">
					{/* Tab 1: 进度与整改可视化 */}
					{activeTab === "charts" && (
						<GlobalOverviewCharts
							members={members}
							tasks={tasks}
							rectForms={rectForms}
							dailyProgress={data?.daily_progress}
							recentLogs={recentLogs}
							from={from}
							to={to}
							onRangeChange={(nextFrom, nextTo) => {
								setFrom(nextFrom);
								setTo(nextTo);
							}}
							onSelectMember={(userId) =>
								void navigate({ to: "/admin/members/$userId", params: { userId } })
							}
						/>
					)}

					{/* Tab 2: 全员甘特图 */}
					{activeTab === "gantt" && (
						<div className="space-y-3">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<div className="flex flex-wrap items-center gap-2">
									<select
										aria-label="甘特图按人员筛选"
										value={memberFilter}
										onChange={(e) => setMemberFilter(e.target.value)}
										className="h-9 rounded-lg border border-line bg-white px-3 text-xs font-medium text-foreground outline-none focus:border-brand"
									>
										<option value="all">全部人员（按泳道分组）</option>
										{members
											.filter((m) => !m.disabled)
											.map((m) => (
												<option key={m.id} value={m.id}>
													{m.display_name}
													{m.department ? `（${m.department}）` : ""}
												</option>
											))}
									</select>
									<span className="text-xs text-muted">
										支持拖拽任务条直接调整排期，点击任务条可填报或审核进度
									</span>
								</div>
								<button
									type="button"
									onClick={() => setComposerOpen(true)}
									className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand/30 bg-brand-soft px-3 text-xs font-semibold text-brand-deep hover:bg-indigo-100"
								>
									<Plus className="size-3.5" />
									<span>指派任务</span>
								</button>
							</div>

							<ProjectGanttChart
								tasks={ganttTasks}
								groupByMember={memberFilter === "all"}
								activeTaskId={activeTaskId}
								editableSchedule
								onSelectTask={(t) => setActiveTaskId(t.id)}
								onScheduleChange={(t, nextStart, nextDue) => {
									void updateTask
										.mutateAsync({
											formId: t.form_id,
											issueId: t.id,
											title: t.title,
											description: t.description,
											photo_ids: t.original_photos.map((p) => p.media_id),
											has_schedule_update: true,
											start_at: dateInputToISO(nextStart),
											due_at: dateInputToISO(nextDue),
										})
										.then(() => toast.success("已更新任务排期"))
										.catch((err) =>
											toast.error(
												err instanceof Error ? err.message : "排期更新失败",
											),
										);
								}}
							/>
						</div>
					)}

					{/* Tab 3: 全员任务清单 */}
					{activeTab === "tasks" && (
						<div className="space-y-3">
							<div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
								<div className="flex flex-wrap items-center gap-1.5">
									{(
										[
											["all", "全部"],
											["pending", "未开始"],
											["in_progress", "进行中"],
											["completed", "已完成"],
											["rejected", "已驳回"],
										] as const
									).map(([k, lbl]) => (
										<button
											key={k}
											type="button"
											onClick={() => setStatusFilter(k)}
											className={cn(
												"inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
												statusFilter === k
													? "border-brand/40 bg-brand-soft font-semibold text-brand-deep"
													: "border-line bg-white text-muted hover:bg-paper-2 hover:text-foreground",
											)}
										>
											<span>{lbl}</span>
											<span className="num font-bold">
												{summary.counts[k]}
											</span>
										</button>
									))}
								</div>

								<div className="flex flex-wrap items-center gap-2">
									<select
										aria-label="按人员筛选任务"
										value={memberFilter}
										onChange={(e) => setMemberFilter(e.target.value)}
										className="h-9 rounded-lg border border-line bg-white px-2.5 text-xs outline-none focus:border-brand"
									>
										<option value="all">全部人员</option>
										<option value="__unassigned__">未指派</option>
										{members
											.filter((m) => !m.disabled)
											.map((m) => (
												<option key={m.id} value={m.id}>
													{m.display_name}
												</option>
											))}
									</select>
									<label className="relative block min-w-0 flex-1 sm:w-52 sm:flex-none">
										<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
										<input
											type="text"
											value={taskSearch}
											onChange={(e) => setTaskSearch(e.target.value)}
											placeholder="搜索任务标题或负责人…"
											className="h-9 w-full rounded-lg border border-line bg-white pr-3 pl-8 text-xs outline-none focus:border-brand"
										/>
									</label>
								</div>
							</div>

							{/* 批量操作条 */}
							{selectedTaskObjects.length > 0 && (
								<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand/30 bg-brand-soft/70 px-3.5 py-2 text-xs">
									<span className="font-semibold text-brand-deep">
										已选中 {selectedTaskObjects.length} 条任务
									</span>
									<div className="flex flex-wrap items-center gap-1.5">
										<button
											type="button"
											onClick={() => setReassignTargets(selectedTaskObjects)}
											className="inline-flex h-7 items-center gap-1 rounded-md bg-white px-2.5 font-medium text-foreground shadow-xs hover:bg-paper"
										>
											<ArrowRightLeft className="size-3.5 text-brand" />
											<span>批量转派</span>
										</button>
										<button
											type="button"
											onClick={() => setBatchScheduleOpen(true)}
											className="inline-flex h-7 items-center gap-1 rounded-md bg-white px-2.5 font-medium text-foreground shadow-xs hover:bg-paper"
										>
											<Calendar className="size-3.5 text-brand" />
											<span>批量调期</span>
										</button>
										<button
											type="button"
											onClick={() =>
												setDeleteConfirm({
													kind: "batch-tasks",
													tasks: selectedTaskObjects,
												})
											}
											className="inline-flex h-7 items-center gap-1 rounded-md bg-rose-600 px-2.5 font-medium text-white hover:bg-rose-700"
										>
											<Trash2 className="size-3.5" />
											<span>批量删除</span>
										</button>
										<button
											type="button"
											onClick={() => setSelectedTaskIds(new Set())}
											className="h-7 px-2 text-muted hover:text-foreground"
										>
											取消
										</button>
									</div>
								</div>
							)}

							{filteredTasks.length === 0 ? (
								<div className="rounded-2xl border border-dashed border-line bg-white px-6 py-14 text-center">
									<p className="text-sm font-medium text-foreground">
										暂无符合条件的任务
									</p>
									<p className="mt-1 text-xs text-muted">
										点击右上角「指派新任务」，可直接向任意人员批量下发任务。
									</p>
								</div>
							) : (
								<>
									{/* 桌面端高密度任务表 */}
									<div className="hidden overflow-hidden rounded-2xl border border-line bg-white md:block">
										<table className="w-full text-left text-xs">
											<thead className="border-b border-line bg-paper/70 text-[11px] font-semibold text-muted">
												<tr>
													<th className="w-10 px-3 py-2.5">
														<input
															type="checkbox"
															aria-label="全选当前任务"
															checked={
																filteredTasks.length > 0 &&
																filteredTasks.every((t) =>
																	selectedTaskIds.has(t.id),
																)
															}
															onChange={toggleSelectAllFiltered}
															className="size-3.5 rounded accent-brand"
														/>
													</th>
													<th className="px-3 py-2.5">任务名称</th>
													<th className="px-3 py-2.5">负责人</th>
													<th className="px-3 py-2.5">排期</th>
													<th className="px-3 py-2.5">完成进度</th>
													<th className="px-3 py-2.5">状态</th>
													<th className="px-3 py-2.5 text-right">操作</th>
												</tr>
											</thead>
											<tbody className="divide-y divide-line">
												{filteredTasks.map((t) => {
													const pct = getTaskProgressPct(t);
													const state = getTaskCompletionState(t);
													const [stLabel, stCls] = STATUS_BADGE[state];
													const al = computeTaskAlert(t);
													const sISO = extractISODate(t.start_at);
													const dISO = extractISODate(t.due_at);
													return (
														<tr
															key={t.id}
															className="transition-colors hover:bg-paper/60"
														>
															<td className="px-3 py-2.5">
																<input
																	type="checkbox"
																	aria-label={`选择任务 ${getIssueDisplayTitle(t)}`}
																	checked={selectedTaskIds.has(
																		t.id,
																	)}
																	onChange={() =>
																		toggleSelectTask(t.id)
																	}
																	className="size-3.5 rounded accent-brand"
																/>
															</td>
															<td className="max-w-[320px] px-3 py-2.5">
																<button
																	type="button"
																	onClick={() =>
																		setActiveTaskId(t.id)
																	}
																	className="block max-w-full truncate text-left font-semibold text-foreground hover:text-brand"
																>
																	{getIssueDisplayTitle(t)}
																</button>
																{t.description && t.title && (
																	<div className="mt-0.5 truncate text-[11px] text-muted">
																		{t.description}
																	</div>
																)}
															</td>
															<td className="px-3 py-2.5">
																{t.assignee_user_id ? (
																	<Link
																		to="/admin/members/$userId"
																		params={{
																			userId: t.assignee_user_id,
																		}}
																		className="inline-flex items-center gap-1.5 font-medium text-foreground hover:text-brand"
																	>
																		<span className="flex size-5 items-center justify-center rounded bg-slate-100 text-[10px] font-bold text-slate-700">
																			{(
																				t.assignee_name ||
																				"?"
																			).slice(0, 1)}
																		</span>
																		<span>
																			{t.assignee_name}
																		</span>
																	</Link>
																) : (
																	<span className="text-muted">
																		{t.assignee_name ||
																			"未指派"}
																	</span>
																)}
															</td>
															<td className="num px-3 py-2.5 text-muted">
																{sISO || "—"} ~ {dISO || "—"}
																{(al.level === "overdue" ||
																	al.level === "red") && (
																	<span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
																		{al.label}
																	</span>
																)}
																{al.level === "yellow" && (
																	<span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
																		{al.label}
																	</span>
																)}
															</td>
															<td className="px-3 py-2.5">
																<div className="flex items-center gap-2">
																	<div className="h-1.5 w-20 overflow-hidden rounded-full bg-mist">
																		<div
																			className={cn(
																				"h-full rounded-full",
																				pct >= 100
																					? "bg-st-ok"
																					: "bg-brand",
																			)}
																			style={{
																				width: `${pct}%`,
																			}}
																		/>
																	</div>
																	<span className="num font-semibold text-foreground">
																		{pct}%
																	</span>
																</div>
															</td>
															<td className="px-3 py-2.5">
																<span
																	className={cn(
																		"inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
																		stCls,
																	)}
																>
																	{stLabel}
																</span>
															</td>
															<td className="px-3 py-2.5 text-right">
																<div className="inline-flex items-center gap-1">
																	<button
																		type="button"
																		onClick={() =>
																			setActiveTaskId(t.id)
																		}
																		className="rounded-md px-2 py-1 text-[11px] font-medium text-brand hover:bg-brand-soft"
																	>
																		进度/详情
																	</button>
																	<button
																		type="button"
																		onClick={() =>
																			setReassignTargets([t])
																		}
																		className="rounded-md px-2 py-1 text-[11px] font-medium text-muted hover:bg-paper-2 hover:text-foreground"
																	>
																		转派
																	</button>
																	<button
																		type="button"
																		aria-label="删除任务"
																		onClick={() =>
																			setDeleteConfirm({
																				kind: "single-task",
																				task: t,
																			})
																		}
																		className="rounded-md p-1 text-st-rej-fg hover:bg-st-rej-soft"
																	>
																		<Trash2 className="size-3.5" />
																	</button>
																</div>
															</td>
														</tr>
													);
												})}
											</tbody>
										</table>
									</div>

									{/* 移动端任务卡片列表 */}
									<div className="space-y-2.5 md:hidden">
										{filteredTasks.map((t) => {
											const pct = getTaskProgressPct(t);
											const state = getTaskCompletionState(t);
											const [stLabel, stCls] = STATUS_BADGE[state];
											const al = computeTaskAlert(t);
											return (
												<div
													key={t.id}
													className="rounded-xl border border-line bg-white p-3.5"
												>
													<div className="flex items-start justify-between gap-2">
														<button
															type="button"
															onClick={() => setActiveTaskId(t.id)}
															className="min-w-0 flex-1 text-left text-sm font-semibold text-foreground"
														>
															{getIssueDisplayTitle(t)}
														</button>
														<span
															className={cn(
																"shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
																stCls,
															)}
														>
															{stLabel}
														</span>
													</div>
													<div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
														<span>
															负责人：{t.assignee_name || "未指派"}
														</span>
														<span>·</span>
														<span className="num">
															截止{" "}
															{extractISODate(t.due_at) || "未设"}
														</span>
														{(al.level === "overdue" ||
															al.level === "red") && (
															<span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
																{al.label}
															</span>
														)}
													</div>
													<div className="mt-2.5 flex items-center gap-2">
														<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-mist">
															<div
																className={cn(
																	"h-full rounded-full",
																	pct >= 100
																		? "bg-st-ok"
																		: "bg-brand",
																)}
																style={{ width: `${pct}%` }}
															/>
														</div>
														<span className="num text-xs font-bold text-brand">
															{pct}%
														</span>
														<button
															type="button"
															onClick={() => setReassignTargets([t])}
															className="rounded-md border border-line px-2 py-1 text-[11px] font-medium text-foreground"
														>
															转派
														</button>
														<button
															type="button"
															aria-label="删除任务"
															onClick={() =>
																setDeleteConfirm({
																	kind: "single-task",
																	task: t,
																})
															}
															className="rounded-md border border-rose-200 px-2 py-1 text-[11px] font-medium text-st-rej-fg"
														>
															删除
														</button>
													</div>
												</div>
											);
										})}
									</div>
								</>
							)}
						</div>
					)}

					{/* Tab 4: 整改表单 */}
					{activeTab === "rectifications" && (
						<div className="space-y-3">
							<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
								<div className="flex flex-wrap items-center gap-1.5">
									{(
										[
											["all", "全部"],
											["open", "收集中"],
											["draft", "草稿"],
											["closed", "已关闭"],
										] as const
									).map(([k, lbl]) => (
										<button
											key={k}
											type="button"
											onClick={() => setRectStatusFilter(k)}
											className={cn(
												"rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
												rectStatusFilter === k
													? "border-brand/40 bg-brand-soft font-semibold text-brand-deep"
													: "border-line bg-white text-muted hover:bg-paper-2 hover:text-foreground",
											)}
										>
											{lbl}
										</button>
									))}
								</div>
								<div className="flex items-center gap-2">
									<label className="relative block flex-1 sm:w-56 sm:flex-none">
										<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
										<input
											type="text"
											value={rectSearch}
											onChange={(e) => setRectSearch(e.target.value)}
											placeholder="搜索整改表单标题…"
											className="h-9 w-full rounded-lg border border-line bg-white pr-3 pl-8 text-xs outline-none focus:border-brand"
										/>
									</label>
									<Link
										to="/admin/forms/new"
										className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-deep"
									>
										<Plus className="size-3.5" />
										<span>发布整改表单</span>
									</Link>
								</div>
							</div>

							{filteredRectForms.length === 0 ? (
								<div className="rounded-2xl border border-dashed border-line bg-white px-6 py-14 text-center">
									<p className="text-sm font-medium text-foreground">
										暂无整改表单
									</p>
									<p className="mt-1 text-xs text-muted">
										点击「发布整改表单」，可向指定人员下发验收问题并生成扫码填报链接。
									</p>
								</div>
							) : (
								<div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
									{filteredRectForms.map((f) => {
										const pct = f.progress.total
											? Math.round(
													(f.progress.rectified * 100) / f.progress.total,
												)
											: 0;
										const shareUrl = `${window.location.origin}/f/${f.share_token}`;
										return (
											<div
												key={f.id}
												className="flex flex-col justify-between rounded-2xl border border-line bg-white p-4 transition hover:border-brand/40 hover:shadow-sm"
											>
												<div>
													<div className="flex items-start justify-between gap-2">
														<Link
															to={
																f.status === "draft"
																	? "/admin/forms/$formId/setup"
																	: "/admin/forms/$formId"
															}
															params={{ formId: f.id }}
															className="min-w-0 flex-1 text-sm font-semibold text-foreground hover:text-brand"
														>
															{f.title}
														</Link>
														<FormStatusBadge status={f.status} />
													</div>
													{f.description && (
														<p className="mt-1 line-clamp-2 text-xs text-muted">
															{f.description}
														</p>
													)}
												</div>

												<div className="mt-4 space-y-3">
													<div className="flex items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2 text-xs">
														<div className="flex items-center gap-2">
															<ProgressRing
																value={pct / 100}
																size={22}
																stroke={2.6}
															/>
															<span className="num font-semibold text-foreground">
																{f.progress.rectified} /{" "}
																{f.progress.total} 已整改
															</span>
														</div>
														{f.review_count > 0 && (
															<span className="num rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700">
																{f.review_count} 待复核
															</span>
														)}
													</div>

													<div className="flex items-center justify-between gap-2 border-t border-line pt-2.5 text-xs">
														<div className="flex items-center gap-1.5">
															<button
																type="button"
																onClick={() =>
																	copyText(
																		shareUrl,
																		"整改单分享链接",
																	)
																}
																className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-white px-2 text-[11px] font-medium text-foreground hover:bg-paper"
															>
																<Copy className="size-3" />
																<span>复制链接</span>
															</button>
															<button
																type="button"
																onClick={() =>
																	setDeleteConfirm({
																		kind: "rect-form",
																		id: f.id,
																		title: f.title,
																	})
																}
																className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-muted hover:bg-rose-50 hover:text-rose-600"
															>
																<Trash2 className="size-3" />
															</button>
														</div>
														<Link
															to={
																f.status === "draft"
																	? "/admin/forms/$formId/setup"
																	: "/admin/forms/$formId"
															}
															params={{ formId: f.id }}
															className="font-semibold text-brand hover:underline"
														>
															{f.status === "draft"
																? "继续配置 →"
																: "进入管理 →"}
														</Link>
													</div>
												</div>
											</div>
										);
									})}
								</div>
							)}
						</div>
					)}
				</div>
			</ScrollArea>

			{/* 批量指派新任务抽屉 */}
			<MultiTaskComposerSheet
				open={composerOpen}
				onClose={() => setComposerOpen(false)}
				mode="admin"
				uploadUrl={defaultFormId ? `/api/v1/admin/forms/${defaultFormId}/media` : ""}
				assignees={[]}
				systemUsers={systemUsers}
				submitting={createTasksBatch.isPending}
				onQuickAddUser={async (payload) => {
					const created = await createAdminUser.mutateAsync({
						display_name: payload.display_name,
						phone: payload.phone || undefined,
						department: payload.department || undefined,
						password: payload.password || undefined,
					});
					return {
						id: `user:${created.id}`,
						form_id: defaultFormId,
						user_id: created.id,
						name: created.display_name,
						label: created.department ?? "",
						display_name: created.department
							? `${created.display_name}（${created.department}）`
							: created.display_name,
						sort_order: 0,
						created_at: created.created_at,
					};
				}}
				onSubmit={async (items) => {
					// 若 onQuickAddUser 返回了合成的 "user:<id>" assignee_id，自动归一为 assignee_user_id
					const normalized = items.map((it) => {
						if (it.assignee_id?.startsWith("user:")) {
							return {
								...it,
								assignee_id: null,
								assignee_user_id: it.assignee_id.slice(5),
							};
						}
						return it;
					});
					await handleSubmitBatchTasks(normalized);
				}}
			/>

			{/* 任务进度与详情抽屉 */}
			<TaskProgressDrawer
				task={activeTask}
				open={Boolean(activeTask)}
				onClose={() => setActiveTaskId(null)}
				viewerRole="admin"
				uploadUrl={activeTask ? `/api/v1/admin/forms/${activeTask.form_id}/media` : ""}
				logs={activeLogs}
				logsLoading={logsLoading}
				submittingProgress={submitProgress.isPending}
				onSubmitProgress={async (pct, note, photoIds) => {
					if (!activeTask) return;
					await submitProgress.mutateAsync({
						formId: activeTask.form_id,
						issueId: activeTask.id,
						progress_pct: pct,
						note,
						photo_ids: photoIds,
					});
					toast.success(`已更新进度至 ${pct}%`);
				}}
				onReject={async (t, reason, rollbackPct) => {
					await rejectProgress.mutateAsync({
						formId: t.form_id,
						issueId: t.id,
						reason,
						rollback_pct: rollbackPct,
					});
					toast.success("已驳回该任务进度");
				}}
				onEdit={(t) => setEditingTask(t)}
				onReassign={(t) => setReassignTargets([t])}
				onDelete={(t) => setDeleteConfirm({ kind: "single-task", task: t })}
			/>

			{/* 编辑单条任务弹窗 */}
			<EditSingleTaskModal
				open={Boolean(editingTask)}
				onClose={() => setEditingTask(null)}
				task={editingTask}
				mode="admin"
				uploadUrl={editingTask ? `/api/v1/admin/forms/${editingTask.form_id}/media` : ""}
				submitting={updateTask.isPending}
				onSave={async (payload) => {
					if (!editingTask) return;
					await updateTask.mutateAsync({
						formId: editingTask.form_id,
						issueId: editingTask.id,
						title: payload.title,
						description: payload.description,
						photo_ids: payload.photo_ids,
						has_schedule_update: true,
						start_at: payload.start_at,
						due_at: payload.due_at,
						has_alert_update: true,
						warn_days_before: payload.warn_days_before,
						urgent_days_before: payload.urgent_days_before,
					});
					toast.success("任务已更新");
					setEditingTask(null);
				}}
			/>

			{/* 跨容器转派人员弹窗 */}
			<ReassignUserModal
				open={Boolean(reassignTargets && reassignTargets.length > 0)}
				onClose={() => setReassignTargets(null)}
				members={members}
				taskCount={reassignTargets?.length ?? 0}
				taskTitle={
					reassignTargets?.length === 1
						? getIssueDisplayTitle(reassignTargets[0])
						: undefined
				}
				submitting={reassignTasks.isPending}
				onConfirm={async (targetUserId) => {
					if (!reassignTargets?.length) return;
					try {
						const res = await reassignTasks.mutateAsync({
							tasks: reassignTargets.map((t) => ({
								form_id: t.form_id,
								issue_id: t.id,
							})),
							target_user_id: targetUserId,
						});
						toast.success(`已转派 ${res.updated} 条任务`);
						setReassignTargets(null);
						setSelectedTaskIds(new Set());
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "转派失败");
					}
				}}
			/>

			{/* 批量调期弹窗 */}
			<BatchScheduleModal
				open={batchScheduleOpen}
				onClose={() => setBatchScheduleOpen(false)}
				count={selectedTaskObjects.length}
				submitting={batchScheduleTasks.isPending}
				onConfirm={async (startISO, dueISO) => {
					await batchScheduleTasks.mutateAsync({
						tasks: selectedTaskObjects.map((t) => ({
							form_id: t.form_id,
							issue_id: t.id,
						})),
						start_at: startISO,
						due_at: dueISO,
					});
					toast.success("已批量调整任务排期");
					setBatchScheduleOpen(false);
					setSelectedTaskIds(new Set());
				}}
			/>

			{/* 当前管理员专属填报二维码与分享链接 */}
			<AdminShareDialog
				open={shareOpen}
				onClose={() => setShareOpen(false)}
				sharePath={sharePath}
				adminName={me?.display_name}
			/>

			<ConfirmDialog
				open={Boolean(deleteConfirm)}
				onClose={() => setDeleteConfirm(null)}
				title={deleteConfirm?.kind === "rect-form" ? "确认删除整改表单" : "确认删除任务"}
				description="删除后不可恢复，并将同步从任务清单与待办风险中移除。"
				body={
					deleteConfirm?.kind === "single-task"
						? `确定永久删除任务「${getIssueDisplayTitle(deleteConfirm.task)}」吗？`
						: deleteConfirm?.kind === "batch-tasks"
							? `确定永久删除选中的 ${deleteConfirm.tasks.length} 条任务吗？`
							: deleteConfirm?.kind === "rect-form"
								? `确定永久删除整改表单「${deleteConfirm.title}」吗？`
								: undefined
				}
				pending={deleteTask.isPending || batchDeleteTasks.isPending || deleteForm.isPending}
				onConfirm={async () => {
					if (!deleteConfirm) return;
					const cur = deleteConfirm;
					try {
						if (cur.kind === "single-task") {
							await deleteTask.mutateAsync({
								formId: cur.task.form_id,
								issueId: cur.task.id,
							});
							if (activeTaskId === cur.task.id) setActiveTaskId(null);
							setSelectedTaskIds((prev) => {
								const next = new Set(prev);
								next.delete(cur.task.id);
								return next;
							});
							toast.success("已删除任务");
						} else if (cur.kind === "batch-tasks") {
							await batchDeleteTasks.mutateAsync(
								cur.tasks.map((t) => ({
									form_id: t.form_id,
									issue_id: t.id,
								})),
							);
							setSelectedTaskIds(new Set());
							toast.success(`已批量删除 ${cur.tasks.length} 条任务`);
						} else {
							await deleteForm.mutateAsync(cur.id);
							toast.success("已删除整改表单");
						}
						setDeleteConfirm(null);
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "删除失败");
					}
				}}
			/>
		</div>
	);
}

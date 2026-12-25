import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import {
	computeTaskAlert,
	dateInputToISO,
	extractISODate,
	getTaskCompletionState,
	getTaskProgressPct,
	type TaskCompletionFilter,
} from "@entities/project/model/deadline";
import {
	getMemberExportUrl,
	useAdminBatchDeleteAnyTasks,
	useAdminBatchScheduleAnyTasks,
	useAdminDeleteAnyTask,
	useAdminMembersOverview,
	useAdminRejectAnyTaskProgress,
	useAdminSubmitAnyTaskProgress,
	useAdminUpdateAnyTask,
	useCreateMemberTasksBatch,
	useMemberWorkspace,
	useReassignMemberTasks,
} from "@features/projects/api/members-api";
import { useAdminTaskLogs, useCreateAdminUser } from "@features/projects/api/projects-api";
import {
	memberOverviewsToAdminDTOs,
	SingleMemberProgressCharts,
} from "@features/projects/ui/MemberOverviewCharts";
import {
	MultiTaskComposerSheet,
	type MultiTaskOutputItem,
} from "@features/projects/ui/MultiTaskComposerSheet";
import { ProjectGanttChart } from "@features/projects/ui/ProjectGanttChart";
import { BatchScheduleModal, EditSingleTaskModal } from "@features/projects/ui/ProjectModals";
import { ReassignUserModal } from "@features/projects/ui/ReassignUserModal";
import { TaskProgressDrawer } from "@features/projects/ui/TaskProgressDrawer";
import { cn } from "@shared/lib/cn";
import { offsetLocalISODate } from "@shared/lib/date";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { PageSkeleton } from "@shared/ui/Loading";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	ArrowRightLeft,
	Calendar,
	ClipboardCheck,
	Download,
	GanttChartSquare,
	ListTodo,
	Phone,
	Plus,
	Search,
	Trash2,
	TrendingUp,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

type MemberTab = "gantt" | "tasks" | "rectifications" | "progress";

interface MemberSearch {
	tab?: MemberTab;
}

export const Route = createFileRoute("/admin/members/$userId")({
	validateSearch: (search: Record<string, unknown>): MemberSearch => {
		const raw = typeof search.tab === "string" ? search.tab : "";
		if (raw === "gantt" || raw === "tasks" || raw === "rectifications" || raw === "progress") {
			return { tab: raw };
		}
		return {};
	},
	component: AdminMemberWorkspacePage,
});

const STATUS_BADGE = {
	pending: ["未开始", "bg-slate-100 text-slate-600"],
	in_progress: ["进行中", "bg-brand-soft text-brand-deep"],
	completed: ["已完成", "bg-st-ok-soft text-st-ok-fg"],
	rejected: ["已驳回", "bg-st-rej-soft text-st-rej-fg"],
} as const;

const RECT_ISSUE_BADGE = {
	pending: ["待整改", "bg-slate-100 text-slate-600"],
	partial: ["部分整改", "bg-amber-50 text-amber-700"],
	rectified: ["已整改", "bg-st-ok-soft text-st-ok-fg"],
	rejected: ["已驳回", "bg-st-rej-soft text-st-rej-fg"],
} as const;

/**
 * 管理员 · 人员专属工作看板（/admin/members/$userId）：
 * - 点击左侧「人员列表」中的任意人员后展示；
 * - 顶部呈现个人档案与 4 项核心指标 + 指派任务给 TA / 发布整改表单 / 导出进度 Excel；
 * - 4 个核心标签页：甘特图 / 任务清单 / 整改表单 / 整改进度。
 */
function AdminMemberWorkspacePage() {
	const { userId } = Route.useParams();
	const { tab: searchTab } = Route.useSearch();
	const navigate = useNavigate();
	const activeTab: MemberTab = searchTab ?? "gantt";

	const [from, setFrom] = useState(() => offsetLocalISODate(-13));
	const [to, setTo] = useState(() => offsetLocalISODate(0));

	const { data, isLoading, isError, error, refetch } = useMemberWorkspace(userId, from, to);
	const { data: overviewResp } = useAdminMembersOverview();
	const createTasksBatch = useCreateMemberTasksBatch();
	const createAdminUser = useCreateAdminUser();
	const reassignTasks = useReassignMemberTasks();
	const submitProgress = useAdminSubmitAnyTaskProgress();
	const rejectProgress = useAdminRejectAnyTaskProgress();
	const updateTask = useAdminUpdateAnyTask();
	const deleteTask = useAdminDeleteAnyTask();
	const batchDeleteTasks = useAdminBatchDeleteAnyTasks();
	const batchScheduleTasks = useAdminBatchScheduleAnyTasks();

	const [statusFilter, setStatusFilter] = useState<TaskCompletionFilter>("all");
	const [taskSearch, setTaskSearch] = useState("");
	const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());

	const [composerOpen, setComposerOpen] = useState(false);
	const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
	const [editingTask, setEditingTask] = useState<IssueDTO | null>(null);
	const [reassignTargets, setReassignTargets] = useState<IssueDTO[] | null>(null);
	const [batchScheduleOpen, setBatchScheduleOpen] = useState(false);
	const [deleteConfirm, setDeleteConfirm] = useState<
		{ kind: "single-task"; task: IssueDTO } | { kind: "batch-tasks"; tasks: IssueDTO[] } | null
	>(null);

	// 切换左侧人员时重置本页筛选与抽屉/多选状态
	useEffect(() => {
		if (!userId) return;
		setStatusFilter("all");
		setTaskSearch("");
		setSelectedTaskIds(new Set());
		setActiveTaskId(null);
		setEditingTask(null);
		setReassignTargets(null);
		setComposerOpen(false);
		setBatchScheduleOpen(false);
		setDeleteConfirm(null);
	}, [userId]);

	const allMembers = overviewResp?.items ?? [];
	const systemUsers = useMemo(() => memberOverviewsToAdminDTOs(allMembers), [allMembers]);

	const member = data?.member;
	const tasks = data?.tasks ?? [];
	const rectifications = data?.rectifications ?? [];
	const recentLogs = data?.recent_logs ?? [];
	const dailyTrend = data?.daily_trend ?? [];
	const defaultFormId = data?.default_form_id ?? "";

	const activeTask = useMemo(
		() => (activeTaskId ? (tasks.find((t) => t.id === activeTaskId) ?? null) : null),
		[tasks, activeTaskId],
	);

	const { data: activeLogs = [], isLoading: logsLoading } = useAdminTaskLogs(
		activeTask?.form_id ?? "",
		activeTask?.id ?? null,
	);

	const taskCounts = useMemo(() => {
		const c = { all: tasks.length, pending: 0, in_progress: 0, completed: 0, rejected: 0 };
		for (const t of tasks) c[getTaskCompletionState(t)]++;
		return c;
	}, [tasks]);

	const filteredTasks = useMemo(() => {
		const kw = taskSearch.trim().toLowerCase();
		return tasks.filter((t) => {
			if (statusFilter !== "all" && getTaskCompletionState(t) !== statusFilter) return false;
			if (kw) {
				const hit = [t.title, t.description].some((s) => s.toLowerCase().includes(kw));
				if (!hit) return false;
			}
			return true;
		});
	}, [tasks, statusFilter, taskSearch]);

	const selectedTaskObjects = useMemo(
		() => tasks.filter((t) => selectedTaskIds.has(t.id)),
		[tasks, selectedTaskIds],
	);

	const setTab = (next: MemberTab) => {
		void navigate({
			to: "/admin/members/$userId",
			params: { userId },
			search: next === "gantt" ? {} : { tab: next },
			replace: true,
		});
	};

	const toggleSelectTask = (id: string) => {
		setSelectedTaskIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const handleSubmitBatchTasks = async (items: MultiTaskOutputItem[]) => {
		try {
			const res = await createTasksBatch.mutateAsync({
				form_id: defaultFormId || undefined,
				issues: items.map((it) => {
					let uid = it.assignee_user_id;
					let aid = it.assignee_id;
					if (aid?.startsWith("user:")) {
						uid = aid.slice(5);
						aid = null;
					}
					return {
						title: it.title,
						description: it.description,
						photo_ids: it.photo_ids,
						target_scope: aid || uid ? "selected" : "unassigned",
						assignee_ids: aid ? [aid] : [],
						user_ids: uid ? [uid] : [],
						start_at: it.start_at,
						due_at: it.due_at,
						warn_days_before: it.warn_days_before,
						urgent_days_before: it.urgent_days_before,
					};
				}),
			});
			toast.success(`已成功指派 ${res.created_count} 条任务`);
			setComposerOpen(false);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "指派任务失败");
			throw err;
		}
	};

	if (isLoading && !member) {
		return <PageSkeleton variant="workspace" label="正在打开人员工作看板" />;
	}

	if (isError && !member) {
		return (
			<div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
				<p className="text-sm font-medium text-foreground">加载人员工作看板失败</p>
				<p className="mt-1 text-xs text-muted">
					{error instanceof Error ? error.message : "请稍后重试"}
				</p>
				<div className="mt-4 flex items-center gap-2">
					<button
						type="button"
						onClick={() => void refetch()}
						className="inline-flex items-center gap-1 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-deep"
					>
						<span>重新加载</span>
					</button>
					<Link
						to="/admin"
						className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-4 py-2 text-xs font-semibold text-foreground hover:bg-paper"
					>
						<ArrowLeft className="size-3.5" />
						<span>返回工作总览</span>
					</Link>
				</div>
			</div>
		);
	}

	if (!member) {
		return (
			<div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
				<p className="text-sm font-medium text-foreground">未找到该人员或暂无查看权限</p>
				<Link
					to="/admin"
					className="mt-3 inline-flex items-center gap-1 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white"
				>
					<ArrowLeft className="size-3.5" />
					<span>返回工作总览</span>
				</Link>
			</div>
		);
	}

	const rectRate =
		member.rect_total > 0 ? Math.round((member.rect_rectified * 100) / member.rect_total) : 0;

	const tabs: Array<{
		key: MemberTab;
		label: string;
		icon: React.ReactNode;
		badge?: number;
	}> = [
		{
			key: "gantt",
			label: "甘特图",
			icon: <GanttChartSquare className="size-4" />,
			badge: tasks.length,
		},
		{
			key: "tasks",
			label: "任务清单",
			icon: <ListTodo className="size-4" />,
			badge: tasks.length,
		},
		{
			key: "rectifications",
			label: "整改表单",
			icon: <ClipboardCheck className="size-4" />,
			badge: rectifications.length,
		},
		{
			key: "progress",
			label: "整改进度",
			icon: <TrendingUp className="size-4" />,
		},
	];

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-paper">
			{/* 页眉：人员档案 + 核心按钮 + 4 指标卡 + 4 标签页 */}
			<header className="shrink-0 border-b border-line bg-white">
				<div className="mx-auto max-w-[1440px] px-4 pt-4 md:px-7">
					<div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
						<div className="flex min-w-0 items-center gap-3">
							<span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand text-base font-bold text-white shadow-xs">
								{member.display_name.slice(0, 1)}
							</span>
							<div className="min-w-0">
								<div className="flex flex-wrap items-center gap-2">
									<h1 className="truncate font-display text-lg font-semibold text-foreground md:text-xl">
										{member.display_name}
									</h1>
									{member.department && (
										<span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
											{member.department}
										</span>
									)}
									{member.task_risk_count > 0 && (
										<span className="num rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
											{member.task_risk_count} 项预警/超期
										</span>
									)}
								</div>
								<div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-muted">
									{member.phone && (
										<span className="inline-flex items-center gap-1">
											<Phone className="size-3" />
											<span className="num">{member.phone}</span>
										</span>
									)}
									<Link to="/admin" className="text-brand hover:underline">
										← 返回工作总览
									</Link>
								</div>
							</div>
						</div>

						{/* 清晰分层的操作按钮组 */}
						<div className="flex flex-wrap items-center gap-2">
							<button
								type="button"
								onClick={() => setComposerOpen(true)}
								className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-deep"
							>
								<Plus className="size-4" />
								<span>指派任务给 TA</span>
							</button>
							<Link
								to="/admin/forms/new"
								className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-foreground transition hover:border-brand/40 hover:bg-paper"
							>
								<ClipboardCheck className="size-3.5 text-brand" />
								<span>发布整改表单</span>
							</Link>
							<a
								href={getMemberExportUrl(member.id)}
								download
								className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-xs font-medium text-foreground transition hover:bg-paper"
								title="导出该人员任务与整改进度 Excel"
							>
								<Download className="size-3.5 text-slate-500" />
								<span className="hidden sm:inline">导出 Excel</span>
							</a>
						</div>
					</div>

					{/* 4 项个人核心指标卡 */}
					<div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-2.5">
							<div className="text-[11px] font-medium text-muted">
								参与任务 / 进行中
							</div>
							<div className="mt-1 flex items-baseline gap-2">
								<span className="num text-xl font-bold text-foreground">
									{member.task_total}
								</span>
								<span className="num text-[11px] text-muted">
									待办{" "}
									{member.task_pending +
										member.task_in_progress +
										member.task_rejected}
								</span>
							</div>
						</div>
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-2.5">
							<div className="text-[11px] font-medium text-muted">
								超期 / 预警 / 驳回
							</div>
							<div
								className={cn(
									"num mt-1 text-xl font-bold",
									member.task_risk_count > 0 ? "text-st-rej" : "text-foreground",
								)}
							>
								{member.task_risk_count}
							</div>
						</div>
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-2.5">
							<div className="text-[11px] font-medium text-muted">任务平均进度</div>
							<div className="mt-1 flex items-center gap-2">
								<span className="num text-xl font-bold text-brand">
									{member.average_progress}%
								</span>
								<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-mist">
									<div
										className={cn(
											"h-full rounded-full",
											member.average_progress >= 100
												? "bg-st-ok"
												: "bg-brand",
										)}
										style={{ width: `${member.average_progress}%` }}
									/>
								</div>
							</div>
						</div>
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-2.5">
							<div className="text-[11px] font-medium text-muted">整改表单完成率</div>
							<div className="mt-1 flex items-baseline gap-2">
								<span className="num text-xl font-bold text-st-ok-fg">
									{rectRate}%
								</span>
								<span className="num text-[11px] text-muted">
									{member.rect_rectified}/{member.rect_total} 项（
									{rectifications.length} 单）
								</span>
							</div>
						</div>
					</div>

					{/* 4 个核心标签页 */}
					<nav
						aria-label="人员看板视图切换"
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
				aria-label={`${member.display_name} 工作看板`}
			>
				<div className="mx-auto max-w-[1440px] space-y-4 px-4 md:px-7">
					{/* Tab 1: 甘特图 */}
					{activeTab === "gantt" && (
						<div className="space-y-3">
							<div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
								<span>
									展示 {member.display_name}{" "}
									名下全部任务排期，拖拽任务条可直接修改起止时间
								</span>
								<button
									type="button"
									onClick={() => setComposerOpen(true)}
									className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand/30 bg-brand-soft px-3 font-semibold text-brand-deep hover:bg-indigo-100"
								>
									<Plus className="size-3.5" />
									<span>给 TA 指派新任务</span>
								</button>
							</div>
							<ProjectGanttChart
								tasks={tasks}
								groupByMember={false}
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

					{/* Tab 2: 任务清单 */}
					{activeTab === "tasks" && (
						<div className="space-y-3">
							<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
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
											<span className="num font-bold">{taskCounts[k]}</span>
										</button>
									))}
								</div>
								<label className="relative block sm:w-56">
									<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
									<input
										type="text"
										value={taskSearch}
										onChange={(e) => setTaskSearch(e.target.value)}
										placeholder="搜索任务名称…"
										className="h-9 w-full rounded-lg border border-line bg-white pr-3 pl-8 text-xs outline-none focus:border-brand"
									/>
								</label>
							</div>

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
											<span>转派给他人</span>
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
											<span>删除</span>
										</button>
									</div>
								</div>
							)}

							{filteredTasks.length === 0 ? (
								<div className="rounded-2xl border border-dashed border-line bg-white px-6 py-14 text-center">
									<p className="text-sm font-medium text-foreground">
										{tasks.length === 0
											? `${member.display_name} 暂无任务`
											: "没有匹配当前筛选条件的任务"}
									</p>
									<button
										type="button"
										onClick={() => setComposerOpen(true)}
										className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep"
									>
										<Plus className="size-4" />
										<span>立即给 TA 指派任务</span>
									</button>
								</div>
							) : (
								<>
									<div className="hidden overflow-hidden rounded-2xl border border-line bg-white md:block">
										<table className="w-full text-left text-xs">
											<thead className="border-b border-line bg-paper/70 text-[11px] font-semibold text-muted">
												<tr>
													<th className="w-10 px-3 py-2.5">
														<input
															type="checkbox"
															aria-label="全选"
															checked={
																filteredTasks.length > 0 &&
																filteredTasks.every((t) =>
																	selectedTaskIds.has(t.id),
																)
															}
															onChange={() => {
																const all = filteredTasks.every(
																	(t) =>
																		selectedTaskIds.has(t.id),
																);
																setSelectedTaskIds(
																	all
																		? new Set()
																		: new Set(
																				filteredTasks.map(
																					(t) => t.id,
																				),
																			),
																);
															}}
															className="size-3.5 rounded accent-brand"
														/>
													</th>
													<th className="px-3 py-2.5">任务名称</th>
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
													return (
														<tr
															key={t.id}
															className="hover:bg-paper/60"
														>
															<td className="px-3 py-2.5">
																<input
																	type="checkbox"
																	checked={selectedTaskIds.has(
																		t.id,
																	)}
																	onChange={() =>
																		toggleSelectTask(t.id)
																	}
																	className="size-3.5 rounded accent-brand"
																/>
															</td>
															<td className="max-w-[360px] px-3 py-2.5">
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
															<td className="num px-3 py-2.5 text-muted">
																{extractISODate(t.start_at) || "—"}{" "}
																~ {extractISODate(t.due_at) || "—"}
																{(al.level === "overdue" ||
																	al.level === "red") && (
																	<span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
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
																	<span className="num font-semibold">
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
																		填报/详情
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

									<div className="space-y-2.5 md:hidden">
										{filteredTasks.map((t) => {
											const pct = getTaskProgressPct(t);
											const state = getTaskCompletionState(t);
											const [stLabel, stCls] = STATUS_BADGE[state];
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
															className="rounded-md border border-line px-2 py-1 text-[11px]"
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
															className="rounded-md border border-rose-200 px-2 py-1 text-[11px] text-st-rej-fg"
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

					{/* Tab 3: 整改表单 */}
					{activeTab === "rectifications" && (
						<div className="space-y-3">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-xs text-muted">
									汇总 {member.display_name}{" "}
									名下参与的所有验收整改表单及具体问题项
								</span>
								<Link
									to="/admin/forms/new"
									className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-deep"
								>
									<Plus className="size-3.5" />
									<span>发布整改表单</span>
								</Link>
							</div>

							{rectifications.length === 0 ? (
								<div className="rounded-2xl border border-dashed border-line bg-white px-6 py-14 text-center">
									<p className="text-sm font-medium text-foreground">
										{member.display_name} 暂无关联整改表单
									</p>
									<p className="mt-1 text-xs text-muted">
										发布整改表单并指派给 {member.display_name}{" "}
										后，会即时汇总在这里。
									</p>
								</div>
							) : (
								<div className="space-y-3">
									{rectifications.map((entry) => {
										const total = entry.issues.length;
										const done = entry.issues.filter(
											(i) => i.status === "rectified",
										).length;
										return (
											<div
												key={entry.form.id}
												className="overflow-hidden rounded-2xl border border-line bg-white"
											>
												<div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper/60 px-4 py-3">
													<div className="flex min-w-0 items-center gap-2">
														<h3 className="truncate text-sm font-semibold text-foreground">
															{entry.form.title}
														</h3>
														<FormStatusBadge
															status={entry.form.status}
														/>
														<span className="num text-xs text-muted">
															已整改 {done}/{total}
														</span>
													</div>
													<Link
														to="/admin/forms/$formId"
														params={{ formId: entry.form.id }}
														className="text-xs font-semibold text-brand hover:underline"
													>
														进入整改单复核 →
													</Link>
												</div>
												{entry.issues.length === 0 ? (
													<div className="px-4 py-5 text-xs text-muted">
														该整改单尚未向 {member.display_name}{" "}
														分配具体问题项
													</div>
												) : (
													<div className="divide-y divide-line">
														{entry.issues.map((iss) => {
															const [lbl, cls] =
																RECT_ISSUE_BADGE[iss.status];
															return (
																<div
																	key={iss.id}
																	className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
																>
																	<div className="min-w-0 flex-1">
																		<div className="flex flex-wrap items-center gap-2">
																			<span
																				className={cn(
																					"rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
																					cls,
																				)}
																			>
																				{lbl}
																			</span>
																			<span className="text-xs font-semibold text-foreground">
																				{getIssueDisplayTitle(
																					iss,
																				)}
																			</span>
																		</div>
																		{iss.rectification
																			?.note && (
																			<p className="mt-1 text-xs text-slate-600">
																				反馈：
																				{
																					iss
																						.rectification
																						.note
																				}
																			</p>
																		)}
																		{iss.status ===
																			"rejected" &&
																			iss.rectification
																				?.rejected_reason && (
																				<p className="mt-1 text-xs text-rose-600">
																					驳回原因：
																					{
																						iss
																							.rectification
																							.rejected_reason
																					}
																				</p>
																			)}
																	</div>
																	<span className="num shrink-0 text-[11px] text-muted">
																		期限{" "}
																		{extractISODate(
																			iss.due_at,
																		) || "不限"}
																	</span>
																</div>
															);
														})}
													</div>
												)}
											</div>
										);
									})}
								</div>
							)}
						</div>
					)}

					{/* Tab 4: 整改进度可视化 */}
					{activeTab === "progress" && (
						<SingleMemberProgressCharts
							member={member}
							tasks={tasks}
							trend={dailyTrend}
							recentLogs={recentLogs}
							from={from}
							to={to}
							onRangeChange={(nextFrom, nextTo) => {
								setFrom(nextFrom);
								setTo(nextTo);
							}}
							onSelectTask={(t) => setActiveTaskId(t.id)}
						/>
					)}
				</div>
			</ScrollArea>

			{/* 给 TA 指派新任务抽屉（默认锁定当前人员） */}
			<MultiTaskComposerSheet
				open={composerOpen}
				onClose={() => setComposerOpen(false)}
				mode="admin"
				uploadUrl={defaultFormId ? `/api/v1/admin/forms/${defaultFormId}/media` : ""}
				assignees={[]}
				systemUsers={systemUsers}
				defaultUserId={member.id}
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
				onSubmit={handleSubmitBatchTasks}
			/>

			{/* 任务详情与进度填报抽屉 */}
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

			<ReassignUserModal
				open={Boolean(reassignTargets && reassignTargets.length > 0)}
				onClose={() => setReassignTargets(null)}
				members={allMembers}
				taskCount={reassignTargets?.length ?? 0}
				taskTitle={
					reassignTargets?.length === 1
						? getIssueDisplayTitle(reassignTargets[0])
						: undefined
				}
				excludeUserId={member.id}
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

			<BatchScheduleModal
				open={batchScheduleOpen}
				onClose={() => setBatchScheduleOpen(false)}
				count={selectedTaskObjects.length}
				submitting={batchScheduleTasks.isPending}
				onConfirm={async (startISO, dueISO) => {
					try {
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
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "调期失败");
					}
				}}
			/>

			<ConfirmDialog
				open={Boolean(deleteConfirm)}
				onClose={() => setDeleteConfirm(null)}
				title="确认删除任务"
				description="删除后不可恢复，并将同步从任务清单与待办风险中移除。"
				body={
					deleteConfirm?.kind === "single-task"
						? `确定永久删除任务「${getIssueDisplayTitle(deleteConfirm.task)}」吗？`
						: deleteConfirm?.kind === "batch-tasks"
							? `确定永久删除选中的 ${deleteConfirm.tasks.length} 条任务吗？`
							: undefined
				}
				pending={deleteTask.isPending || batchDeleteTasks.isPending}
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
						} else {
							await batchDeleteTasks.mutateAsync(
								cur.tasks.map((t) => ({
									form_id: t.form_id,
									issue_id: t.id,
								})),
							);
							setSelectedTaskIds(new Set());
							toast.success(`已批量删除 ${cur.tasks.length} 条任务`);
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

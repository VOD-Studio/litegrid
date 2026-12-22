import { useConfirmReview } from "@entities/form/api/review-api";
import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import {
	calcDurationDays,
	computeAverageProgress,
	computeTaskAlert,
	dateInputToISO,
	extractISODate,
	getTaskProgressPct,
	type TaskAlertLevel,
} from "@entities/project/model/deadline";
import {
	useAdminAssignees,
	useAdminFormDetail,
	useAdminIssues,
	useAdminProgress,
	useBatchPasteAssignees,
	useDeleteAssignee,
	useDeleteForm,
	useDeleteIssue,
	useProjectRectificationForms,
	useRotateShareLink,
} from "@features/admin-forms/api/forms-api";
import { ExportDialog } from "@features/admin-forms/ui/ExportDialog";
import { useMe } from "@features/auth/api/auth-api";
import {
	useAddUsersToProject,
	useAdminSubmitTaskProgress,
	useAdminTaskLogs,
	useAdminUsers,
	useBatchDeleteTasks,
	useBatchReassignTasks,
	useBatchUpdateSchedule,
	useCreateProjectTasksBatch,
	useDuplicateProject,
	useImportMembersXlsx,
	useImportTasksXlsx,
	useQuickAddProjectUser,
	useRejectTaskProgress,
	useUpdateProject,
	useUpdateProjectTask,
} from "@features/projects/api/projects-api";
import { MultiTaskComposerSheet } from "@features/projects/ui/MultiTaskComposerSheet";
import {
	AddProjectUsersModal,
	ReassignTasksModal,
} from "@features/projects/ui/ProjectActionModals";
import { ProjectGanttChart } from "@features/projects/ui/ProjectGanttChart";
import {
	BatchImportMembersModal,
	BatchImportTasksModal,
	BatchScheduleModal,
	DuplicateProjectModal,
	EditSingleTaskModal,
	ProjectFormModal,
	ProjectShareModal,
} from "@features/projects/ui/ProjectModals";
import { TaskProgressDrawer } from "@features/projects/ui/TaskProgressDrawer";
import { cn } from "@shared/lib/cn";
import { offsetLocalISODate } from "@shared/lib/date";
import { PageSkeleton } from "@shared/ui/Loading";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowRight,
	ArrowRightLeft,
	CalendarRange,
	ClipboardCheck,
	Copy,
	FileInput,
	FileOutput,
	GanttChartSquare,
	Link2,
	ListTodo,
	Pencil,
	Plus,
	QrCode,
	Search,
	Trash2,
	UserPlus,
	Users,
	X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

type AdminProjectTab = "gantt" | "list" | "rectifications" | "members";

interface AdminProjectSearch {
	assignee?: string;
	task?: string;
	tab?: AdminProjectTab;
}

export const Route = createFileRoute("/admin/projects/$projectId")({
	validateSearch: (search: Record<string, unknown>): AdminProjectSearch => ({
		assignee:
			typeof search.assignee === "string" && search.assignee ? search.assignee : undefined,
		task: typeof search.task === "string" && search.task ? search.task : undefined,
		tab:
			search.tab === "gantt" ||
			search.tab === "list" ||
			search.tab === "rectifications" ||
			search.tab === "members"
				? (search.tab as AdminProjectTab)
				: undefined,
	}),
	component: AdminProjectWorkspacePage,
});

const ALERT_BADGE: Record<TaskAlertLevel, string> = {
	overdue: "border border-rose-200 bg-st-rej-soft text-st-rej-fg",
	red: "border border-rose-200 bg-st-rej-soft text-rose-700",
	yellow: "border border-amber-200 bg-st-part-soft text-st-part-fg",
	completed: "border border-emerald-200 bg-st-ok-soft text-st-ok-fg",
	normal: "border border-indigo-200 bg-brand-soft text-brand-deep",
};

const UNDO_MS = 5000;

/**
 * 管理员工作台（现代工程风 + 移动端卡片适配）：
 * - 以工作为单元整合 4 个核心视图：甘特图 / 任务清单 / 整改表单 / 工作成员；
 * - 支持左侧工作树直达指定成员视角（甘特图/任务清单联动筛选）与直达单条任务详情抽屉；
 * - 任务清单支持单个与批量转派（自动留痕）、批量排期、批量删除与管理员直接填报进度；
 * - 整改表单标签页可直接在本工作内发布验收整改表单（自动带入工作成员）；
 * - 工作成员标签页支持从系统用户库直接多选拉入成员并批量指派多条任务。
 */
function AdminProjectWorkspacePage() {
	const { projectId } = Route.useParams();
	const routeSearch = Route.useSearch();
	const navigate = useNavigate();
	const { data: me } = useMe();
	const isSuper = me?.role === "super_admin";

	const { data: detail, isLoading } = useAdminFormDetail(projectId);
	const { data: assignees = [] } = useAdminAssignees(projectId);
	const { data: allIssues = [] } = useAdminIssues(projectId, {});
	const { data: progressData } = useAdminProgress(projectId);
	const { data: rectForms = [] } = useProjectRectificationForms(projectId);
	const { data: systemUsers = [] } = useAdminUsers();

	const updateProject = useUpdateProject(projectId);
	const deleteProject = useDeleteForm();
	const duplicateProject = useDuplicateProject();
	const rotateShareLink = useRotateShareLink(projectId);

	const createTasksBatch = useCreateProjectTasksBatch(projectId);
	const updateTask = useUpdateProjectTask(projectId);
	const deleteIssue = useDeleteIssue(projectId);
	const batchSchedule = useBatchUpdateSchedule(projectId);
	const batchReassign = useBatchReassignTasks(projectId);
	const adminSubmitProgress = useAdminSubmitTaskProgress(projectId);
	const batchDelete = useBatchDeleteTasks(projectId);
	const importTasksXlsx = useImportTasksXlsx(projectId);
	const confirmReview = useConfirmReview();
	const rejectProgress = useRejectTaskProgress(projectId);

	const batchPasteAssignees = useBatchPasteAssignees(projectId);
	const importMembersXlsx = useImportMembersXlsx(projectId);
	const addUsersToProject = useAddUsersToProject(projectId);
	const quickAddProjectUser = useQuickAddProjectUser(projectId);
	const deleteAssignee = useDeleteAssignee(projectId);

	const [tab, setTab] = useState<AdminProjectTab>(routeSearch.tab ?? "gantt");
	const [alertFilter, setAlertFilter] = useState<"all" | TaskAlertLevel>("all");
	const [assigneeFilter, setAssigneeFilter] = useState(routeSearch.assignee ?? "all");
	const [search, setSearch] = useState("");
	const [groupByMember, setGroupByMember] = useState(false);
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});

	const [activeTaskId, setActiveTaskId] = useState<string | null>(routeSearch.task ?? null);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [duplicateOpen, setDuplicateOpen] = useState(false);
	const [shareOpen, setShareOpen] = useState(false);
	const [exportOpen, setExportOpen] = useState(false);
	const [multiAssign, setMultiAssign] = useState<{ open: boolean; defaultAssigneeId?: string }>({
		open: false,
	});
	const [reassignState, setReassignState] = useState<{
		open: boolean;
		issueIds: string[];
		taskTitle?: string;
		currentAssigneeId?: string | null;
	}>({ open: false, issueIds: [] });
	const [editingTask, setEditingTask] = useState<IssueDTO | null>(null);
	const [batchSchedOpen, setBatchSchedOpen] = useState(false);
	const [importTasksOpen, setImportTasksOpen] = useState(false);
	const [importMembersOpen, setImportMembersOpen] = useState(false);
	const [addUsersOpen, setAddUsersOpen] = useState(false);
	const [quickMemberName, setQuickMemberName] = useState("");
	const [quickMemberDept, setQuickMemberDept] = useState("");

	// 同步左侧树点击带来的 URL 参数（切换成员 / 直达具体任务详情）
	useEffect(() => {
		const nextAssignee = routeSearch.assignee ?? "all";
		setAssigneeFilter(nextAssignee);
		if (routeSearch.assignee) {
			setTab((prev) => (prev === "rectifications" || prev === "members" ? "gantt" : prev));
		}
	}, [routeSearch.assignee]);

	useEffect(() => {
		setActiveTaskId(routeSearch.task ?? null);
	}, [routeSearch.task]);

	useEffect(() => {
		if (routeSearch.tab) setTab(routeSearch.tab);
	}, [routeSearch.tab]);

	const syncAssigneeFilter = (next: string) => {
		setAssigneeFilter(next);
		void navigate({
			to: "/admin/projects/$projectId",
			params: { projectId },
			search: {
				assignee: next === "all" ? undefined : next,
				task: routeSearch.task,
				tab: routeSearch.tab,
			},
			replace: true,
		});
	};

	const closeTaskDrawer = () => {
		setActiveTaskId(null);
		if (routeSearch.task) {
			void navigate({
				to: "/admin/projects/$projectId",
				params: { projectId },
				search: {
					assignee: routeSearch.assignee,
					task: undefined,
					tab: routeSearch.tab,
				},
				replace: true,
			});
		}
	};

	const project = detail?.form;
	const warnDays = project?.warn_days_before ?? 5;
	const urgentDays = project?.urgent_days_before ?? 2;

	const visiblePool = useMemo(
		() => allIssues.filter((i) => !hiddenIds[i.id]),
		[allIssues, hiddenIds],
	);

	const stats = useMemo(() => {
		const avg = computeAverageProgress(visiblePool);
		let overdue = 0;
		let red = 0;
		let yellow = 0;
		let completed = 0;
		for (const t of visiblePool) {
			const lv = computeTaskAlert(t, warnDays, urgentDays).level;
			if (lv === "overdue") overdue++;
			else if (lv === "red") red++;
			else if (lv === "yellow") yellow++;
			else if (lv === "completed") completed++;
		}
		return { avg, total: visiblePool.length, overdue, red, yellow, completed };
	}, [visiblePool, warnDays, urgentDays]);

	const filteredTasks = useMemo(() => {
		const kw = search.trim().toLowerCase();
		return visiblePool.filter((t) => {
			if (assigneeFilter === "unassigned" && t.assignee_id !== null) return false;
			if (
				assigneeFilter !== "all" &&
				assigneeFilter !== "unassigned" &&
				t.assignee_id !== assigneeFilter
			)
				return false;
			if (alertFilter !== "all") {
				if (computeTaskAlert(t, warnDays, urgentDays).level !== alertFilter) return false;
			}
			if (kw) {
				const hit = [t.title, t.description, t.assignee_name, t.assignee_label].some((s) =>
					s.toLowerCase().includes(kw),
				);
				if (!hit) return false;
			}
			return true;
		});
	}, [visiblePool, assigneeFilter, alertFilter, search, warnDays, urgentDays]);

	const activeTask = useMemo(
		() => visiblePool.find((t) => t.id === activeTaskId) ?? null,
		[visiblePool, activeTaskId],
	);
	const { data: activeLogs = [], isLoading: logsLoading } = useAdminTaskLogs(
		projectId,
		activeTask?.id ?? null,
	);

	const existingAssigneeKeys = useMemo(
		() => new Set(assignees.map((a) => `${a.name}\u0000${a.label}`)),
		[assignees],
	);
	const existingUserIds = useMemo(
		() => new Set(assignees.map((a) => a.user_id).filter((id): id is string => Boolean(id))),
		[assignees],
	);

	const focusedMemberSummary = useMemo(() => {
		if (assigneeFilter === "all") return null;
		const memberObj =
			assigneeFilter === "unassigned"
				? null
				: (assignees.find((a) => a.id === assigneeFilter) ?? null);
		const memberTasks = visiblePool.filter((t) =>
			assigneeFilter === "unassigned"
				? t.assignee_id === null
				: t.assignee_id === assigneeFilter,
		);
		let completed = 0;
		let risk = 0;
		for (const t of memberTasks) {
			const lv = computeTaskAlert(t, warnDays, urgentDays).level;
			if (lv === "completed") completed++;
			if (lv === "overdue" || lv === "red" || t.status === "rejected") risk++;
		}
		return {
			id: assigneeFilter,
			name: assigneeFilter === "unassigned" ? "暂未指派" : (memberObj?.name ?? "工作成员"),
			department: memberObj?.label ?? "",
			total: memberTasks.length,
			completed,
			risk,
			avg: computeAverageProgress(memberTasks),
		};
	}, [assigneeFilter, assignees, visiblePool, warnDays, urgentDays]);

	if (isLoading || !project) {
		return <PageSkeleton variant="workspace" label="正在打开工作台" />;
	}

	const canDeleteProject = isSuper || project.created_by === me?.id;
	const uploadUrl = `/api/v1/admin/forms/${project.id}/media`;
	const allFilteredChecked =
		filteredTasks.length > 0 && filteredTasks.every((t) => selectedIds.includes(t.id));

	const removeTaskWithUndo = (t: IssueDTO) => {
		setHiddenIds((h) => ({ ...h, [t.id]: true }));
		closeTaskDrawer();
		setSelectedIds((prev) => prev.filter((id) => id !== t.id));
		let undone = false;
		const timer = setTimeout(() => {
			if (undone) return;
			deleteIssue.mutate(t.id, {
				onError: (err) => {
					setHiddenIds((h) => ({ ...h, [t.id]: false }));
					toast.error(err instanceof Error ? err.message : "删除失败");
				},
			});
		}, UNDO_MS);
		toast(`已删除任务「${getIssueDisplayTitle(t)}」`, {
			duration: UNDO_MS,
			action: {
				label: "撤销",
				onClick: () => {
					undone = true;
					clearTimeout(timer);
					setHiddenIds((h) => ({ ...h, [t.id]: false }));
				},
			},
		});
	};

	const pill = (key: "all" | TaskAlertLevel, label: string, count: number, toneCls: string) => {
		const on = alertFilter === key;
		return (
			<button
				type="button"
				onClick={() => setAlertFilter(key)}
				className={cn(
					"inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-all",
					on
						? `${toneCls} ring-1 ring-inset ring-current/25`
						: "border-border bg-white text-muted hover:bg-paper-2",
				)}
			>
				<span>{label}</span>
				<span className="num font-bold">{count}</span>
			</button>
		);
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-background">
			{/* 顶部工作头部条 */}
			<header className="shrink-0 border-b border-border bg-white px-4 pt-4 pb-3.5 md:px-8 md:pt-5">
				<div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
					<div className="min-w-0 space-y-1">
						<div className="flex flex-wrap items-center gap-2">
							<h1 className="truncate font-display text-xl leading-tight font-bold text-foreground sm:text-2xl">
								{project.title}
							</h1>
							<button
								type="button"
								onClick={() => setSettingsOpen(true)}
								className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
							>
								<Pencil className="size-3" />
								设置
							</button>
							<button
								type="button"
								onClick={() => setDuplicateOpen(true)}
								className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
							>
								<Copy className="size-3" />
								复制
							</button>
							{canDeleteProject && (
								<button
									type="button"
									aria-label="删除工作"
									title="删除工作"
									onClick={async () => {
										if (
											!window.confirm(
												`确定删除工作「${project.title}」及其全部任务和整改表单吗？`,
											)
										)
											return;
										try {
											await deleteProject.mutateAsync(project.id);
											toast.success("工作已删除");
											await navigate({ to: "/admin" });
										} catch (err) {
											toast.error(
												err instanceof Error ? err.message : "删除工作失败",
											);
										}
									}}
									className="flex size-7 items-center justify-center rounded-md border border-rose-200 text-st-rej-fg hover:bg-st-rej-soft"
								>
									<Trash2 className="size-3.5" />
								</button>
							)}
						</div>
						<p className="text-xs leading-relaxed text-muted">
							{project.description || "工作任务排期推进与验收整改统一工作台"}
							{project.start_date && project.end_date
								? ` · 计划周期 ${extractISODate(project.start_date)} 至 ${extractISODate(project.end_date)}`
								: ""}
						</p>
					</div>

					{/* 右侧操作按钮组（移动端自适应换行、图标语义准确） */}
					<div className="flex flex-wrap items-center gap-2">
						<button
							type="button"
							onClick={() => setShareOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
						>
							<QrCode className="size-4" />
							分享
						</button>
						<button
							type="button"
							onClick={() => setExportOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
						>
							<FileOutput className="size-4" />
							导出
						</button>
						<button
							type="button"
							onClick={() => setImportTasksOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
						>
							<FileInput className="size-4" />
							导入任务
						</button>
						<Link
							to="/admin/forms/new"
							search={{ projectId: project.id }}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-brand-soft px-3 text-xs font-semibold whitespace-nowrap text-brand-deep hover:bg-indigo-100"
						>
							<ClipboardCheck className="size-4" />
							发布整改表单
						</Link>
						<button
							type="button"
							onClick={() =>
								setMultiAssign({
									open: true,
									defaultAssigneeId:
										assigneeFilter !== "all" && assigneeFilter !== "unassigned"
											? assigneeFilter
											: undefined,
								})
							}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold whitespace-nowrap text-white shadow-xs hover:bg-brand-deep"
						>
							<Plus className="size-4" />
							指派任务
						</button>
					</div>
				</div>

				{/* 4 大工作视图 Tab 导航（移动端横向平滑滚动不换行挤压） */}
				<div className="mt-4 flex flex-wrap items-center justify-between gap-3">
					<div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-border bg-paper p-1 text-xs">
						{(
							[
								["gantt", "甘特图", GanttChartSquare, null],
								["list", "任务清单", ListTodo, stats.total],
								["rectifications", "整改表单", ClipboardCheck, rectForms.length],
								["members", "工作成员", Users, assignees.length],
							] as const
						).map(([k, lbl, Icon, count]) => (
							<button
								key={k}
								type="button"
								onClick={() => {
									setTab(k);
									setSelectedIds([]);
								}}
								className={cn(
									"inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 font-medium whitespace-nowrap transition-colors",
									tab === k
										? "bg-white font-semibold text-brand shadow-2xs ring-1 ring-border"
										: "text-muted hover:text-foreground",
								)}
							>
								<Icon className="size-3.5" />
								<span>{lbl}</span>
								{count !== null && (
									<span
										className={cn(
											"num rounded px-1.5 py-0.5 text-[11px]",
											tab === k
												? "bg-brand-soft text-brand-deep"
												: "bg-paper-2 text-muted",
										)}
									>
										{count}
									</span>
								)}
							</button>
						))}
					</div>

					{/* 紧凑进度汇总 */}
					<div className="flex items-center gap-3 text-xs">
						<span className="text-muted">
							任务进度{" "}
							<strong className="num text-base font-bold text-brand">
								{stats.avg}%
							</strong>
						</span>
						<div className="hidden h-2 w-28 overflow-hidden rounded-full bg-paper-2 sm:block">
							<div
								className="h-full rounded-full bg-brand transition-[width] duration-300"
								style={{ width: `${stats.avg}%` }}
							/>
						</div>
						<span className="num text-muted">
							完成 {stats.completed}/{stats.total}
						</span>
					</div>
				</div>
			</header>

			<ScrollArea
				className="flex-1"
				viewportClassName="px-4 py-4 md:px-8 md:py-5 space-y-4"
				aria-label="工作台内容"
			>
				{/* 左侧工作树选中具体成员时，展示成员工作进度聚焦横幅 */}
				{focusedMemberSummary && (tab === "gantt" || tab === "list") && (
					<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-brand-soft/65 px-4 py-3 text-xs">
						<div className="flex min-w-0 items-center gap-3">
							<span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand text-sm font-bold text-white">
								{focusedMemberSummary.name.slice(0, 1)}
							</span>
							<div className="min-w-0">
								<div className="flex flex-wrap items-center gap-2">
									<span className="text-sm font-bold text-foreground">
										{focusedMemberSummary.name}
									</span>
									{focusedMemberSummary.department && (
										<span className="rounded border border-indigo-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-muted">
											{focusedMemberSummary.department}
										</span>
									)}
									<span className="text-muted">的个人工作进度视图</span>
								</div>
								<div className="mt-1 flex flex-wrap items-center gap-3 text-muted">
									<span>
										任务{" "}
										<strong className="num text-foreground">
											{focusedMemberSummary.completed}/
											{focusedMemberSummary.total}
										</strong>{" "}
										已完成
									</span>
									<span>
										个人平均进度{" "}
										<strong className="num text-brand-deep">
											{focusedMemberSummary.avg}%
										</strong>
									</span>
									{focusedMemberSummary.risk > 0 && (
										<span className="font-semibold text-st-rej-fg">
											超期/预警 {focusedMemberSummary.risk} 项
										</span>
									)}
								</div>
							</div>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							{focusedMemberSummary.id !== "unassigned" && (
								<button
									type="button"
									onClick={() =>
										setMultiAssign({
											open: true,
											defaultAssigneeId: focusedMemberSummary.id,
										})
									}
									className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand px-3 font-semibold whitespace-nowrap text-white hover:bg-brand-deep"
								>
									<Plus className="size-3.5" />给 TA 指派任务
								</button>
							)}
							<button
								type="button"
								onClick={() => syncAssigneeFilter("all")}
								className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
							>
								<X className="size-3.5" />
								查看全部成员
							</button>
						</div>
					</div>
				)}

				{/* 甘特图与任务清单共享预警筛选与搜索栏 */}
				{(tab === "gantt" || tab === "list") && (
					<div className="space-y-3 rounded-xl border border-border bg-white p-3.5">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="flex flex-wrap items-center gap-1.5">
								{pill(
									"all",
									"全部",
									stats.total,
									"border-indigo-200 bg-brand-soft text-brand-deep",
								)}
								{pill(
									"overdue",
									"已超期",
									stats.overdue,
									"border-rose-200 bg-st-rej-soft text-st-rej-fg",
								)}
								{pill(
									"red",
									"红色预警",
									stats.red,
									"border-rose-200 bg-st-rej-soft text-rose-700",
								)}
								{pill(
									"yellow",
									"黄色预警",
									stats.yellow,
									"border-amber-200 bg-st-part-soft text-st-part-fg",
								)}
								{pill(
									"completed",
									"已完成",
									stats.completed,
									"border-emerald-200 bg-st-ok-soft text-st-ok-fg",
								)}
							</div>
							<button
								type="button"
								onClick={() => setSettingsOpen(true)}
								className="text-[11px] text-muted underline decoration-dotted hover:text-brand"
							>
								提醒规则：前 {warnDays} 天黄 / 前 {urgentDays} 天红
							</button>
						</div>

						<div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border pt-3">
							<div className="flex flex-1 flex-wrap items-center gap-2">
								<label className="relative block w-full sm:w-56">
									<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
									<input
										type="text"
										value={search}
										onChange={(e) => setSearch(e.target.value)}
										placeholder="搜索任务名称或说明…"
										className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-8 text-xs outline-none focus:border-brand"
									/>
								</label>
								<select
									aria-label="按成员筛选"
									value={assigneeFilter}
									onChange={(e) => syncAssigneeFilter(e.target.value)}
									className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-foreground outline-none focus:border-brand"
								>
									<option value="all">全部成员</option>
									<option value="unassigned">暂未指派</option>
									{assignees.map((a) => (
										<option key={a.id} value={a.id}>
											{a.display_name}
										</option>
									))}
								</select>
								{tab === "gantt" && (
									<label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted select-none">
										<input
											type="checkbox"
											checked={groupByMember}
											onChange={(e) => setGroupByMember(e.target.checked)}
											className="accent-brand"
										/>
										<span>按成员泳道分组</span>
									</label>
								)}
							</div>

							{/* 任务清单批量操作条：批量转派 + 批量排期 + 批量删除 */}
							{tab === "list" && selectedIds.length > 0 && (
								<div className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-brand-soft px-3 py-1.5 text-xs">
									<span className="num font-semibold text-brand-deep">
										已选 {selectedIds.length} 项
									</span>
									<button
										type="button"
										onClick={() =>
											setReassignState({
												open: true,
												issueIds: selectedIds,
											})
										}
										className="inline-flex h-7 items-center gap-1 rounded-md bg-brand px-2.5 font-semibold whitespace-nowrap text-white hover:bg-brand-deep"
									>
										<ArrowRightLeft className="size-3.5" />
										批量转派
									</button>
									<button
										type="button"
										onClick={() => setBatchSchedOpen(true)}
										className="inline-flex h-7 items-center gap-1 rounded-md border border-indigo-300 bg-white px-2.5 font-medium whitespace-nowrap text-brand-deep hover:bg-indigo-50"
									>
										<CalendarRange className="size-3.5" />
										批量排期
									</button>
									<button
										type="button"
										onClick={async () => {
											if (
												!window.confirm(
													`确定批量删除选中的 ${selectedIds.length} 条任务吗？`,
												)
											)
												return;
											await batchDelete.mutateAsync(selectedIds);
											toast.success(`已删除 ${selectedIds.length} 条任务`);
											setSelectedIds([]);
										}}
										className="h-7 rounded-md border border-rose-200 bg-white px-2.5 font-medium whitespace-nowrap text-st-rej-fg hover:bg-st-rej-soft"
									>
										批量删除
									</button>
									<button
										type="button"
										onClick={() => setSelectedIds([])}
										className="px-1 text-muted hover:text-foreground"
									>
										取消
									</button>
								</div>
							)}
						</div>
					</div>
				)}

				{/* 视图 1：甘特图 */}
				{tab === "gantt" && (
					<ProjectGanttChart
						tasks={filteredTasks}
						assignees={assignees}
						projectWarnDays={warnDays}
						projectUrgentDays={urgentDays}
						groupByMember={groupByMember}
						activeTaskId={activeTaskId}
						onSelectTask={(t) => setActiveTaskId(t.id)}
						editableSchedule
						onScheduleChange={async (task, nextStartISO, nextDueISO) => {
							try {
								await updateTask.mutateAsync({
									issueId: task.id,
									assignee_id: task.assignee_id,
									title: task.title,
									description: task.description,
									photo_ids: task.original_photos.map((p) => p.media_id),
									has_schedule_update: true,
									start_at: dateInputToISO(nextStartISO),
									due_at: dateInputToISO(nextDueISO),
								});
								toast.success(
									`已调整「${getIssueDisplayTitle(task)}」排期至 ${nextStartISO} ~ ${nextDueISO}`,
								);
							} catch (err) {
								toast.error(err instanceof Error ? err.message : "排期更新失败");
							}
						}}
					/>
				)}

				{/* 视图 2：任务清单（桌面表格 + 移动端卡片双适配，含单个与批量转派、管理员填报进度） */}
				{tab === "list" && (
					<>
						{/* 移动端卡片列表 */}
						<div className="space-y-2.5 md:hidden">
							{filteredTasks.length === 0 && (
								<div className="rounded-xl border border-border bg-white py-12 text-center text-xs text-muted">
									暂无符合条件的任务
								</div>
							)}
							{filteredTasks.map((t) => {
								const pct = getTaskProgressPct(t);
								const al = computeTaskAlert(t, warnDays, urgentDays);
								const sISO =
									extractISODate(t.start_at) || extractISODate(t.created_at);
								const dISO = extractISODate(t.due_at);
								const checked = selectedIds.includes(t.id);
								return (
									<div
										key={t.id}
										className={cn(
											"space-y-2.5 rounded-xl border bg-white p-3.5 text-xs",
											checked
												? "border-brand bg-brand-soft/20"
												: "border-border",
										)}
									>
										<div className="flex items-start gap-2.5">
											<input
												type="checkbox"
												aria-label={`选择任务 ${getIssueDisplayTitle(t)}`}
												checked={checked}
												onChange={(e) =>
													setSelectedIds((prev) =>
														e.target.checked
															? [...prev, t.id]
															: prev.filter((id) => id !== t.id),
													)
												}
												className="mt-0.5 size-4 shrink-0 accent-brand"
											/>
											<div
												onClick={() => setActiveTaskId(t.id)}
												className="min-w-0 flex-1 cursor-pointer"
											>
												<div className="font-semibold leading-snug text-foreground">
													{getIssueDisplayTitle(t)}
												</div>
												<div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
													<span>
														负责人：{t.assignee_name || "未指派"}
													</span>
													<span>·</span>
													<span className="num">
														{sISO || "—"} ~ {dISO || "—"}
													</span>
												</div>
											</div>
											<span
												className={cn(
													"shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
													ALERT_BADGE[al.level],
												)}
											>
												{al.label}
											</span>
										</div>

										<div className="flex items-center gap-2">
											<div className="h-2 flex-1 overflow-hidden rounded-full bg-paper-2">
												<div
													className={cn(
														"h-full rounded-full",
														pct >= 100 ? "bg-st-ok" : "bg-brand",
													)}
													style={{ width: `${pct}%` }}
												/>
											</div>
											<span className="num w-9 text-right font-bold">
												{pct}%
											</span>
										</div>

										<div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border pt-2.5">
											<button
												type="button"
												onClick={() =>
													setReassignState({
														open: true,
														issueIds: [t.id],
														taskTitle: getIssueDisplayTitle(t),
														currentAssigneeId: t.assignee_id,
													})
												}
												className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-medium whitespace-nowrap text-ink-2"
											>
												<ArrowRightLeft className="size-3.5" />
												转派
											</button>
											<button
												type="button"
												onClick={() => setActiveTaskId(t.id)}
												className="h-8 rounded-lg bg-brand-soft px-3 font-semibold whitespace-nowrap text-brand-deep"
											>
												填报 / 详情
											</button>
											<button
												type="button"
												aria-label="删除任务"
												onClick={() => removeTaskWithUndo(t)}
												className="flex size-8 items-center justify-center rounded-lg border border-rose-200 text-st-rej-fg"
											>
												<Trash2 className="size-3.5" />
											</button>
										</div>
									</div>
								);
							})}
						</div>

						{/* 桌面端高密度表格 */}
						<div className="hidden overflow-hidden rounded-xl border border-border bg-white md:block">
							<div className="overflow-x-auto">
								<table className="w-full border-collapse text-left text-xs">
									<thead>
										<tr className="border-b border-border bg-paper text-muted">
											<th className="w-9 py-2.5 pr-2 pl-4">
												<input
													type="checkbox"
													aria-label="全选任务"
													checked={allFilteredChecked}
													onChange={(e) =>
														setSelectedIds(
															e.target.checked
																? filteredTasks.map((t) => t.id)
																: [],
														)
													}
													className="accent-brand"
												/>
											</th>
											<th className="px-3 py-2.5 font-semibold">任务名称</th>
											<th className="px-3 py-2.5 font-semibold">负责人</th>
											<th className="px-3 py-2.5 font-semibold">
												起止时间（工期）
											</th>
											<th className="px-3 py-2.5 font-semibold">到期状态</th>
											<th className="w-36 px-3 py-2.5 font-semibold">
												完成进度
											</th>
											<th className="px-4 py-2.5 text-right font-semibold">
												操作
											</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-border">
										{filteredTasks.length === 0 && (
											<tr>
												<td
													colSpan={7}
													className="py-12 text-center text-muted"
												>
													暂无符合条件的任务
												</td>
											</tr>
										)}
										{filteredTasks.map((t) => {
											const pct = getTaskProgressPct(t);
											const al = computeTaskAlert(t, warnDays, urgentDays);
											const sISO =
												extractISODate(t.start_at) ||
												extractISODate(t.created_at);
											const dISO = extractISODate(t.due_at);
											const dur =
												sISO && dISO ? calcDurationDays(sISO, dISO) : null;
											const checked = selectedIds.includes(t.id);
											return (
												<tr
													key={t.id}
													className={cn(
														"hover:bg-paper",
														checked && "bg-brand-soft/35",
													)}
												>
													<td className="py-2.5 pr-2 pl-4">
														<input
															type="checkbox"
															aria-label={`选择任务 ${getIssueDisplayTitle(t)}`}
															checked={checked}
															onChange={(e) =>
																setSelectedIds((prev) =>
																	e.target.checked
																		? [...prev, t.id]
																		: prev.filter(
																				(id) => id !== t.id,
																			),
																)
															}
															className="accent-brand"
														/>
													</td>
													<td
														onClick={() => setActiveTaskId(t.id)}
														className="cursor-pointer px-3 py-2.5 font-semibold text-foreground"
													>
														<div className="flex items-center gap-1.5">
															<span>{getIssueDisplayTitle(t)}</span>
															{t.created_by_role === "member" && (
																<span className="rounded border border-border bg-paper px-1.5 text-[11px] font-normal text-muted">
																	自建
																</span>
															)}
															{t.original_photos.length > 0 && (
																<span className="text-[11px] font-normal text-brand">
																	[{t.original_photos.length}图]
																</span>
															)}
														</div>
													</td>
													<td className="px-3 py-2.5 whitespace-nowrap text-ink-2">
														{t.assignee_name || (
															<span className="text-muted">
																未指派
															</span>
														)}
													</td>
													<td className="num px-3 py-2.5 whitespace-nowrap text-muted">
														{sISO || "—"} ~ {dISO || "—"}
														{dur ? (
															<span className="ml-1 text-[11px] text-slate-400">
																({dur}天)
															</span>
														) : null}
													</td>
													<td className="px-3 py-2.5 whitespace-nowrap">
														<span
															className={cn(
																"rounded-md px-2 py-0.5 font-medium",
																ALERT_BADGE[al.level],
															)}
														>
															{al.label}
														</span>
													</td>
													<td className="px-3 py-2.5">
														<div className="flex items-center gap-2">
															<div className="h-2 flex-1 overflow-hidden rounded-full bg-paper-2">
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
															<span className="num w-9 text-right font-bold">
																{pct}%
															</span>
														</div>
													</td>
													<td className="px-4 py-2.5 text-right whitespace-nowrap">
														<div className="inline-flex items-center gap-1">
															<button
																type="button"
																onClick={() =>
																	setReassignState({
																		open: true,
																		issueIds: [t.id],
																		taskTitle:
																			getIssueDisplayTitle(t),
																		currentAssigneeId:
																			t.assignee_id,
																	})
																}
																className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 font-medium text-ink-2 hover:bg-paper-2"
															>
																<ArrowRightLeft className="size-3" />
																转派
															</button>
															<button
																type="button"
																onClick={() =>
																	setActiveTaskId(t.id)
																}
																className="rounded-md bg-brand-soft px-2.5 py-1 font-semibold text-brand-deep hover:bg-indigo-100"
															>
																填报 / 详情
															</button>
															<button
																type="button"
																aria-label="删除任务"
																onClick={() =>
																	removeTaskWithUndo(t)
																}
																className="rounded-md p-1.5 text-st-rej-fg hover:bg-st-rej-soft"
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
						</div>
					</>
				)}

				{/* 视图 3：工作验收整改表单（以工作为单元组织验收整改） */}
				{tab === "rectifications" && (
					<div className="space-y-3.5">
						<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-4">
							<div className="min-w-0">
								<h2 className="text-sm font-bold text-foreground">
									本工作验收整改表单（{rectForms.length}）
								</h2>
								<p className="mt-0.5 text-xs text-muted">
									发布验收整改表单时自动带入当前工作成员名单，成员可在个人工作台或扫码链接中提交整改照片。
								</p>
							</div>
							<Link
								to="/admin/forms/new"
								search={{ projectId: project.id }}
								className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-brand-deep"
							>
								<Plus className="size-4" />
								新建验收整改表单
							</Link>
						</div>

						{rectForms.length === 0 ? (
							<div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-xs text-muted">
								该工作尚未发布验收整改表单，点击右上角「新建验收整改表单」即可快速发起。
							</div>
						) : (
							<div className="grid grid-cols-1 gap-3 md:grid-cols-2">
								{rectForms.map((rf) => {
									const isDraft = rf.status === "draft";
									return (
										<div
											key={rf.id}
											className="flex flex-col justify-between rounded-xl border border-border bg-white p-4 shadow-[var(--shadow-soft)]"
										>
											<div>
												<div className="flex items-start justify-between gap-2">
													<Link
														to={
															isDraft
																? "/admin/forms/$formId/setup"
																: "/admin/forms/$formId"
														}
														params={{ formId: rf.id }}
														className="min-w-0 flex-1 font-display text-sm font-bold text-foreground hover:text-brand"
													>
														{rf.title}
													</Link>
													<span
														className={cn(
															"shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold",
															rf.status === "open"
																? "border border-emerald-200 bg-st-ok-soft text-st-ok-fg"
																: rf.status === "draft"
																	? "border border-amber-200 bg-st-part-soft text-st-part-fg"
																	: "border border-border bg-paper-2 text-muted",
														)}
													>
														{rf.status === "open"
															? "收集中"
															: rf.status === "draft"
																? "草稿"
																: "已关闭"}
													</span>
												</div>
												{rf.description && (
													<p className="mt-1 line-clamp-2 text-xs text-muted">
														{rf.description}
													</p>
												)}

												<div className="mt-3 space-y-1.5">
													<div className="flex items-center justify-between text-xs">
														<span className="text-muted">整改进度</span>
														<span className="num font-bold text-foreground">
															{rf.progress.completion_rate}%（
															{rf.progress.rectified}/
															{rf.progress.total}）
														</span>
													</div>
													<div className="h-2 w-full overflow-hidden rounded-full bg-paper-2">
														<div
															className="h-full rounded-full bg-st-ok transition-[width]"
															style={{
																width: `${rf.progress.completion_rate}%`,
															}}
														/>
													</div>
												</div>
											</div>

											<div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
												<div className="flex flex-wrap items-center gap-2 text-muted">
													<span>责任人 {rf.assignee_count}</span>
													{rf.review_count > 0 && (
														<span className="rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-semibold text-brand-deep">
															待复核 {rf.review_count}
														</span>
													)}
												</div>

												<div className="flex items-center gap-1.5">
													<button
														type="button"
														onClick={() => {
															const url = `${window.location.origin}/f/${rf.share_token}`;
															void navigator.clipboard?.writeText(
																url,
															);
															toast.success("已复制整改分享链接");
														}}
														className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
													>
														<Link2 className="size-3.5" />
														复制链接
													</button>
													<Link
														to={
															isDraft
																? "/admin/forms/$formId/setup"
																: "/admin/forms/$formId"
														}
														params={{ formId: rf.id }}
														className="inline-flex h-8 items-center gap-1 rounded-md bg-brand px-3 font-semibold whitespace-nowrap text-white hover:bg-brand-deep"
													>
														{isDraft ? "继续配置" : "进入管理"}
														<ArrowRight className="size-3.5" />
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

				{/* 视图 4：工作成员（系统用户库多选拉入 + 快捷新增 + 批量导入 + 批量指派） */}
				{tab === "members" && (
					<div className="space-y-3.5">
						<div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-white p-3.5">
							<div className="flex flex-wrap items-center gap-2">
								<button
									type="button"
									onClick={() => setAddUsersOpen(true)}
									className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-brand-deep"
								>
									<UserPlus className="size-4" />
									从系统用户添加
								</button>
								<button
									type="button"
									onClick={() => setImportMembersOpen(true)}
									className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
								>
									<FileInput className="size-3.5" />
									批量导入成员
								</button>
							</div>

							<form
								onSubmit={async (e) => {
									e.preventDefault();
									if (!quickMemberName.trim()) return;
									try {
										const line = quickMemberDept.trim()
											? `${quickMemberName.trim()} - ${quickMemberDept.trim()}`
											: quickMemberName.trim();
										await batchPasteAssignees.mutateAsync(line);
										setQuickMemberName("");
										setQuickMemberDept("");
										toast.success("已添加工作成员");
									} catch (err) {
										toast.error(
											err instanceof Error ? err.message : "添加失败",
										);
									}
								}}
								className="flex flex-wrap items-center gap-2"
							>
								<input
									type="text"
									value={quickMemberName}
									onChange={(e) => setQuickMemberName(e.target.value)}
									placeholder="快速录入姓名 *"
									className="h-9 w-32 rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-brand"
								/>
								<input
									type="text"
									value={quickMemberDept}
									onChange={(e) => setQuickMemberDept(e.target.value)}
									placeholder="部门（选填）"
									className="h-9 w-32 rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-brand"
								/>
								<button
									type="submit"
									disabled={
										!quickMemberName.trim() || batchPasteAssignees.isPending
									}
									className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-paper px-3 text-xs font-semibold whitespace-nowrap text-ink-2 hover:bg-paper-2 disabled:opacity-45"
								>
									<Plus className="size-3.5" />
									添加
								</button>
							</form>
						</div>

						{/* 移动端成员卡片 */}
						<div className="space-y-2.5 md:hidden">
							{assignees.map((a) => {
								const list = visiblePool.filter((t) => t.assignee_id === a.id);
								const avg = computeAverageProgress(list);
								return (
									<div
										key={a.id}
										className="space-y-2.5 rounded-xl border border-border bg-white p-3.5 text-xs"
									>
										<div className="flex items-center justify-between gap-2">
											<div>
												<div className="font-semibold text-foreground">
													{a.name}
													{a.user_id && (
														<span className="ml-1.5 rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-medium text-brand-deep">
															已关联账号
														</span>
													)}
												</div>
												<div className="mt-0.5 text-[11px] text-muted">
													{a.label || "未设部门"} · 负责 {list.length}{" "}
													项任务
												</div>
											</div>
											<span className="num text-sm font-bold text-brand">
												{avg}%
											</span>
										</div>
										<div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border pt-2.5">
											<button
												type="button"
												onClick={() =>
													setMultiAssign({
														open: true,
														defaultAssigneeId: a.id,
													})
												}
												className="h-8 rounded-lg bg-brand-soft px-2.5 font-semibold whitespace-nowrap text-brand-deep"
											>
												+ 批量指派
											</button>
											<button
												type="button"
												onClick={() => {
													const url = `${window.location.origin}/p/${project.share_token}?a=${a.id}`;
													void navigator.clipboard?.writeText(url);
													toast.success(`已复制 ${a.name} 的直达链接`);
												}}
												className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 font-medium whitespace-nowrap text-ink-2"
											>
												直达链接
											</button>
											<button
												type="button"
												aria-label="移除成员"
												onClick={async () => {
													await deleteAssignee.mutateAsync({
														id: a.id,
														force: true,
													});
													toast.success(`已移除「${a.name}」`);
												}}
												className="flex size-8 items-center justify-center rounded-lg border border-rose-200 text-st-rej-fg"
											>
												<Trash2 className="size-3.5" />
											</button>
										</div>
									</div>
								);
							})}
						</div>

						{/* 桌面端成员表格 */}
						<div className="hidden overflow-hidden rounded-xl border border-border bg-white md:block">
							<table className="w-full border-collapse text-left text-xs">
								<thead>
									<tr className="border-b border-border bg-paper text-muted">
										<th className="px-4 py-2.5 font-semibold">成员姓名</th>
										<th className="px-3 py-2.5 font-semibold">部门 / 标签</th>
										<th className="px-3 py-2.5 font-semibold">账号连接</th>
										<th className="px-3 py-2.5 font-semibold">负责任务数</th>
										<th className="px-3 py-2.5 font-semibold">个人平均进度</th>
										<th className="px-4 py-2.5 text-right font-semibold">
											操作
										</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-border">
									{assignees.length === 0 && (
										<tr>
											<td
												colSpan={6}
												className="py-10 text-center text-muted"
											>
												暂无工作成员，可点击左上角「从系统用户添加」
											</td>
										</tr>
									)}
									{assignees.map((a) => {
										const list = visiblePool.filter(
											(t) => t.assignee_id === a.id,
										);
										const avg = computeAverageProgress(list);
										return (
											<tr key={a.id} className="hover:bg-paper">
												<td className="px-4 py-2.5 font-semibold text-foreground">
													{a.name}
												</td>
												<td className="px-3 py-2.5 text-muted">
													{a.label || "—"}
												</td>
												<td className="px-3 py-2.5">
													{a.user_id ? (
														<span className="rounded-md border border-indigo-200 bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand-deep">
															系统用户
														</span>
													) : (
														<span className="text-muted">
															免登录成员
														</span>
													)}
												</td>
												<td className="num px-3 py-2.5 font-semibold">
													{list.length} 项
												</td>
												<td className="px-3 py-2.5">
													<div className="flex w-32 items-center gap-2">
														<div className="h-2 flex-1 overflow-hidden rounded-full bg-paper-2">
															<div
																className="h-full rounded-full bg-brand"
																style={{ width: `${avg}%` }}
															/>
														</div>
														<span className="num w-8 text-right font-semibold">
															{avg}%
														</span>
													</div>
												</td>
												<td className="px-4 py-2.5 text-right whitespace-nowrap">
													<div className="inline-flex items-center gap-1.5">
														<button
															type="button"
															onClick={() =>
																setMultiAssign({
																	open: true,
																	defaultAssigneeId: a.id,
																})
															}
															className="rounded-md bg-brand-soft px-2.5 py-1 font-semibold text-brand-deep hover:bg-indigo-100"
														>
															+ 批量指派
														</button>
														<button
															type="button"
															onClick={() => {
																const url = `${window.location.origin}/p/${project.share_token}?a=${a.id}`;
																void navigator.clipboard?.writeText(
																	url,
																);
																toast.success(
																	`已复制 ${a.name} 的直达链接`,
																);
															}}
															className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-ink-2 hover:bg-paper-2"
														>
															复制直达链接
														</button>
														<button
															type="button"
															aria-label="移除成员"
															onClick={async () => {
																try {
																	await deleteAssignee.mutateAsync(
																		{ id: a.id, force: true },
																	);
																	toast.success(
																		`已移除「${a.name}」`,
																	);
																} catch (err) {
																	toast.error(
																		err instanceof Error
																			? err.message
																			: "移除失败",
																	);
																}
															}}
															className="rounded-md p-1.5 text-st-rej-fg hover:bg-st-rej-soft"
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
					</div>
				)}
			</ScrollArea>

			{/* 右侧任务详情、管理员进度填报与转派抽屉 */}
			<TaskProgressDrawer
				task={activeTask}
				open={Boolean(activeTask)}
				onClose={closeTaskDrawer}
				viewerRole="admin"
				uploadUrl={uploadUrl}
				projectWarnDays={warnDays}
				projectUrgentDays={urgentDays}
				logs={activeLogs}
				logsLoading={logsLoading}
				submittingProgress={adminSubmitProgress.isPending}
				onSubmitProgress={async (pct, note, photoIds) => {
					if (!activeTask) return;
					await adminSubmitProgress.mutateAsync({
						issueId: activeTask.id,
						progress_pct: pct,
						note,
						photo_ids: photoIds,
					});
					toast.success(`管理员已更新任务进度至 ${pct}%`);
				}}
				onReassign={(t) =>
					setReassignState({
						open: true,
						issueIds: [t.id],
						taskTitle: getIssueDisplayTitle(t),
						currentAssigneeId: t.assignee_id,
					})
				}
				onEdit={(t) => setEditingTask(t)}
				onDelete={(t) => removeTaskWithUndo(t)}
				onApprove={async (t) => {
					await confirmReview.mutateAsync({ formId: project.id, issueId: t.id });
					toast.success(`已复核通过「${getIssueDisplayTitle(t)}」`);
				}}
				onReject={async (t, reason, rollbackPct) => {
					await rejectProgress.mutateAsync({
						issueId: t.id,
						reason,
						rollback_pct: rollbackPct,
					});
					toast.success("已驳回任务，成员将在看板中看到驳回原因");
				}}
			/>

			{/* 多任务指派抽屉（支持搜索全量用户、单人批量指派、逐行指定与原地新增用户） */}
			<MultiTaskComposerSheet
				open={multiAssign.open}
				onClose={() => setMultiAssign({ open: false })}
				mode="admin"
				uploadUrl={uploadUrl}
				assignees={assignees}
				systemUsers={systemUsers}
				defaultAssigneeId={multiAssign.defaultAssigneeId}
				projectWarnDays={warnDays}
				projectUrgentDays={urgentDays}
				submitting={createTasksBatch.isPending}
				onQuickAddUser={async (payload) => {
					const res = await quickAddProjectUser.mutateAsync(payload);
					toast.success(
						res.reused
							? `已将已有用户「${res.assignee.name}」加入本工作并选中`
							: `已新增用户「${res.assignee.name}」并加入本工作`,
					);
					return res.assignee;
				}}
				onSubmit={async (items) => {
					const res = await createTasksBatch.mutateAsync(
						items.map((it) => ({
							title: it.title,
							description: it.description,
							photo_ids: it.photo_ids,
							target_scope:
								it.assignee_id || it.assignee_user_id ? "selected" : "unassigned",
							assignee_ids: it.assignee_id ? [it.assignee_id] : [],
							user_ids: it.assignee_user_id ? [it.assignee_user_id] : [],
							start_at: it.start_at,
							due_at: it.due_at,
							warn_days_before: it.warn_days_before,
							urgent_days_before: it.urgent_days_before,
						})),
					);
					toast.success(`已一次性指派 ${res.created_count} 条任务`);
					setMultiAssign({ open: false });
				}}
			/>

			{/* 单个 / 批量转派弹窗 */}
			<ReassignTasksModal
				open={reassignState.open}
				onClose={() => setReassignState({ open: false, issueIds: [] })}
				count={reassignState.issueIds.length}
				taskTitle={reassignState.taskTitle}
				currentAssigneeId={reassignState.currentAssigneeId}
				assignees={assignees}
				submitting={batchReassign.isPending}
				onConfirm={async (targetAssigneeId) => {
					const res = await batchReassign.mutateAsync({
						issue_ids: reassignState.issueIds,
						assignee_id: targetAssigneeId,
					});
					toast.success(
						res.updated_count > 0
							? `已转派 ${res.updated_count} 条任务并写入操作记录`
							: "负责人未发生变化",
					);
					setReassignState({ open: false, issueIds: [] });
					setSelectedIds([]);
				}}
			/>

			{/* 从系统用户库拉人入工作弹窗 */}
			<AddProjectUsersModal
				open={addUsersOpen}
				onClose={() => setAddUsersOpen(false)}
				users={systemUsers}
				existingUserIds={existingUserIds}
				submitting={addUsersToProject.isPending}
				onConfirm={async (userIds) => {
					const res = await addUsersToProject.mutateAsync(userIds);
					toast.success(
						`已添加 ${res.created.length} 位用户到本工作${res.skipped ? `（跳过已在工作 ${res.skipped} 位）` : ""}`,
					);
					setAddUsersOpen(false);
				}}
			/>

			{/* 编辑单个任务弹窗 */}
			<EditSingleTaskModal
				open={Boolean(editingTask)}
				onClose={() => setEditingTask(null)}
				task={editingTask}
				mode="admin"
				uploadUrl={uploadUrl}
				assignees={assignees}
				projectWarnDays={warnDays}
				projectUrgentDays={urgentDays}
				submitting={updateTask.isPending}
				onSave={async (data) => {
					if (!editingTask) return;
					await updateTask.mutateAsync({
						issueId: editingTask.id,
						assignee_id: data.assignee_id,
						clear_assignee: !data.assignee_id,
						title: data.title,
						description: data.description,
						photo_ids: data.photo_ids,
						has_schedule_update: true,
						start_at: data.start_at,
						due_at: data.due_at,
						has_alert_update: true,
						warn_days_before: data.warn_days_before,
						urgent_days_before: data.urgent_days_before,
					});
					toast.success("任务已更新");
					setEditingTask(null);
				}}
			/>

			{/* 工作设置弹窗 */}
			<ProjectFormModal
				open={settingsOpen}
				onClose={() => setSettingsOpen(false)}
				editing={project}
				submitting={updateProject.isPending}
				onSubmit={async (payload) => {
					await updateProject.mutateAsync(payload);
					toast.success("工作设置与提醒规则已保存");
					setSettingsOpen(false);
				}}
			/>

			{/* 复制工作弹窗 */}
			<DuplicateProjectModal
				open={duplicateOpen}
				onClose={() => setDuplicateOpen(false)}
				sourceTitle={project.title}
				submitting={duplicateProject.isPending}
				onConfirm={async (title, shiftStart) => {
					const created = await duplicateProject.mutateAsync({
						projectId: project.id,
						title,
						shift_start_date: shiftStart,
					});
					toast.success(`已复制工作「${created.title}」`);
					setDuplicateOpen(false);
					await navigate({
						to: "/admin/projects/$projectId",
						params: { projectId: created.id },
					});
				}}
			/>

			{/* 批量设置起止时间弹窗 */}
			<BatchScheduleModal
				open={batchSchedOpen}
				onClose={() => setBatchSchedOpen(false)}
				count={selectedIds.length}
				submitting={batchSchedule.isPending}
				onConfirm={async (sISO, dISO) => {
					await batchSchedule.mutateAsync({
						issue_ids: selectedIds,
						start_at: dateInputToISO(sISO),
						due_at: dateInputToISO(dISO),
					});
					toast.success(`已批量更新 ${selectedIds.length} 条任务的起止时间`);
					setSelectedIds([]);
					setBatchSchedOpen(false);
				}}
			/>

			{/* 批量导入任务弹窗 */}
			<BatchImportTasksModal
				open={importTasksOpen}
				onClose={() => setImportTasksOpen(false)}
				assignees={assignees}
				submitting={createTasksBatch.isPending || importTasksXlsx.isPending}
				onImportText={async (rows) => {
					const nameMap = new Map(assignees.map((a) => [a.name.trim(), a.id]));
					const payloads = [];
					for (const r of rows) {
						let aid = r.assigneeId;
						if (!aid && r.assigneeName) {
							const existing = nameMap.get(r.assigneeName);
							if (existing) {
								aid = existing;
							} else {
								const resMember = await batchPasteAssignees.mutateAsync(
									r.assigneeName,
								);
								const created = resMember.created[0];
								if (created) {
									aid = created.id;
									nameMap.set(r.assigneeName, created.id);
								}
							}
						}
						payloads.push({
							title: r.title,
							description: r.description,
							photo_ids: [],
							target_scope: (aid ? "selected" : "unassigned") as
								| "selected"
								| "unassigned",
							assignee_ids: aid ? [aid] : [],
							start_at: dateInputToISO(r.startDate),
							due_at: dateInputToISO(r.dueDate),
						});
					}
					const res = await createTasksBatch.mutateAsync(payloads);
					toast.success(`成功批量导入 ${res.created_count} 条任务`);
					setImportTasksOpen(false);
				}}
				onImportXlsx={async (file) => {
					const res = await importTasksXlsx.mutateAsync(file);
					toast.success(`成功从 Excel 导入 ${res.created_count} 条任务`);
					setImportTasksOpen(false);
				}}
			/>

			{/* 批量导入工作成员弹窗 */}
			<BatchImportMembersModal
				open={importMembersOpen}
				onClose={() => setImportMembersOpen(false)}
				title="批量导入工作成员"
				existingKeys={existingAssigneeKeys}
				submitting={batchPasteAssignees.isPending || importMembersXlsx.isPending}
				onImportText={async (raw) => {
					const res = await batchPasteAssignees.mutateAsync(raw);
					toast.success(
						`已导入 ${res.created.length} 位成员${res.skipped ? `（跳过重复 ${res.skipped} 位）` : ""}`,
					);
					setImportMembersOpen(false);
				}}
				onImportXlsx={async (file) => {
					const res = await importMembersXlsx.mutateAsync(file);
					toast.success(
						`已从 Excel 导入 ${res.created.length} 位成员${res.skipped ? `（跳过重复 ${res.skipped} 位）` : ""}`,
					);
					setImportMembersOpen(false);
				}}
			/>

			{/* 发布与二维码分享弹窗 */}
			<ProjectShareModal
				open={shareOpen}
				onClose={() => setShareOpen(false)}
				project={project}
				assignees={assignees}
				onRotateLink={async () => {
					await rotateShareLink.mutateAsync();
					toast.success("已重置工作分享链接与二维码");
				}}
				onSavePasscode={async (passcode) => {
					await updateProject.mutateAsync({ passcode });
					toast.success(passcode ? "已更新免登录访问口令" : "已关闭访问口令");
				}}
				onToggleSelfJoin={async (allow) => {
					await updateProject.mutateAsync({ allow_self_join: allow });
					toast.success(allow ? "已开启扫码自主加入" : "已关闭扫码自主加入");
				}}
			/>

			{/* ZIP+Excel 汇报导出抽屉 */}
			<ExportDialog
				open={exportOpen}
				onClose={() => setExportOpen(false)}
				formId={project.id}
				formTitle={project.title}
				assignees={progressData?.assignees ?? []}
				unassignedCount={progressData?.unassigned_count ?? 0}
				issues={visiblePool}
				dailyFrom={offsetLocalISODate(-13)}
				dailyTo={offsetLocalISODate(0)}
			/>
		</div>
	);
}

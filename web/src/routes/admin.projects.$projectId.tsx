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
	useRotateShareLink,
} from "@features/admin-forms/api/forms-api";
import { ExportDialog } from "@features/admin-forms/ui/ExportDialog";
import {
	useAdminTaskLogs,
	useBatchDeleteTasks,
	useBatchUpdateSchedule,
	useCreateProjectTasksBatch,
	useDuplicateProject,
	useImportMembersXlsx,
	useImportTasksXlsx,
	useRejectTaskProgress,
	useUpdateProject,
	useUpdateProjectTask,
} from "@features/projects/api/projects-api";
import { MultiTaskComposerSheet } from "@features/projects/ui/MultiTaskComposerSheet";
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
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
	CalendarRange,
	Copy,
	Download,
	GanttChartSquare,
	ListTodo,
	Pencil,
	Plus,
	QrCode,
	Search,
	Trash2,
	Upload,
	Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/projects/$projectId")({
	component: AdminProjectWorkspacePage,
});

type AdminProjectTab = "gantt" | "list" | "members";

const ALERT_BADGE: Record<TaskAlertLevel, string> = {
	overdue: "bg-st-rej-soft text-st-rej-fg",
	red: "bg-st-rej-soft text-[#c8372d]",
	yellow: "bg-st-part-soft text-st-part-fg",
	completed: "bg-st-ok-soft text-st-ok-fg",
	normal: "bg-brand-soft text-brand-deep",
};

const UNDO_MS = 5000;

/**
 * 管理员项目工作台：
 * - 顶部显眼的项目整体进度横幅（算术平均完成率 + 宽幅进度条 + 预警筛选）；
 * - 甘特图与任务清单统一具备「搜索任务 + 成员筛选」，任务清单隐藏提醒规则列并支持多选批量排期；
 * - 支持多任务快速指派、文本/Excel 批量导入任务与成员、二维码/口令发布、一键复制项目与 ZIP 汇报导出。
 */
function AdminProjectWorkspacePage() {
	const { projectId } = Route.useParams();
	const navigate = useNavigate();

	const { data: detail, isLoading } = useAdminFormDetail(projectId);
	const { data: assignees = [] } = useAdminAssignees(projectId);
	const { data: allIssues = [] } = useAdminIssues(projectId, {});
	const { data: progressData } = useAdminProgress(projectId);

	const updateProject = useUpdateProject(projectId);
	const deleteProject = useDeleteForm();
	const duplicateProject = useDuplicateProject();
	const rotateShareLink = useRotateShareLink(projectId);

	const createTasksBatch = useCreateProjectTasksBatch(projectId);
	const updateTask = useUpdateProjectTask(projectId);
	const deleteIssue = useDeleteIssue(projectId);
	const batchSchedule = useBatchUpdateSchedule(projectId);
	const batchDelete = useBatchDeleteTasks(projectId);
	const importTasksXlsx = useImportTasksXlsx(projectId);
	const confirmReview = useConfirmReview();
	const rejectProgress = useRejectTaskProgress(projectId);

	const batchPasteAssignees = useBatchPasteAssignees(projectId);
	const importMembersXlsx = useImportMembersXlsx(projectId);
	const deleteAssignee = useDeleteAssignee(projectId);

	const [tab, setTab] = useState<AdminProjectTab>("gantt");
	const [alertFilter, setAlertFilter] = useState<"all" | TaskAlertLevel>("all");
	const [assigneeFilter, setAssigneeFilter] = useState("all");
	const [search, setSearch] = useState("");
	const [groupByMember, setGroupByMember] = useState(false);
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});

	const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [duplicateOpen, setDuplicateOpen] = useState(false);
	const [shareOpen, setShareOpen] = useState(false);
	const [exportOpen, setExportOpen] = useState(false);
	const [multiAssign, setMultiAssign] = useState<{ open: boolean; defaultAssigneeId?: string }>({
		open: false,
	});
	const [editingTask, setEditingTask] = useState<IssueDTO | null>(null);
	const [batchSchedOpen, setBatchSchedOpen] = useState(false);
	const [importTasksOpen, setImportTasksOpen] = useState(false);
	const [importMembersOpen, setImportMembersOpen] = useState(false);
	const [quickMemberName, setQuickMemberName] = useState("");
	const [quickMemberDept, setQuickMemberDept] = useState("");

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

	if (isLoading || !project) {
		return <PageSkeleton variant="workspace" label="正在打开项目看板" />;
	}

	const uploadUrl = `/api/v1/admin/forms/${project.id}/media`;
	const allFilteredChecked =
		filteredTasks.length > 0 && filteredTasks.every((t) => selectedIds.includes(t.id));

	const removeTaskWithUndo = (t: IssueDTO) => {
		setHiddenIds((h) => ({ ...h, [t.id]: true }));
		setActiveTaskId(null);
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
					"inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-all",
					on
						? `${toneCls} ring-2 ring-inset ring-current/25`
						: "bg-white text-muted hover:bg-paper-2",
				)}
			>
				<span>{label}</span>
				<span className="num font-bold">{count}</span>
			</button>
		);
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<ScrollArea
				className="flex-1"
				viewportClassName="px-5 py-6 md:px-9 space-y-5"
				aria-label="项目工作台"
			>
				{/* 顶部标题与操作栏 */}
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div className="min-w-0 space-y-1">
						<div className="flex flex-wrap items-center gap-2">
							<h1 className="truncate font-display text-[24px] leading-tight font-semibold">
								{project.title}
							</h1>
							<button
								type="button"
								onClick={() => setSettingsOpen(true)}
								className="inline-flex h-7 items-center gap-1 rounded-lg bg-paper-2 px-2.5 text-xs font-medium text-ink-2 hover:bg-mist"
							>
								<Pencil className="size-3" />
								项目设置
							</button>
							<button
								type="button"
								onClick={() => setDuplicateOpen(true)}
								className="inline-flex h-7 items-center gap-1 rounded-lg bg-paper-2 px-2.5 text-xs font-medium text-ink-2 hover:bg-mist"
							>
								<Copy className="size-3" />
								复制项目
							</button>
							<button
								type="button"
								aria-label="删除项目"
								onClick={async () => {
									if (
										!window.confirm(
											`确定删除项目「${project.title}」及其全部任务吗？`,
										)
									)
										return;
									await deleteProject.mutateAsync(project.id);
									toast.success("项目已删除");
									await navigate({ to: "/admin" });
								}}
								className="flex size-7 items-center justify-center rounded-lg text-st-rej-fg hover:bg-st-rej-soft"
							>
								<Trash2 className="size-3.5" />
							</button>
						</div>
						<p className="text-xs text-muted">
							{project.description || "大项目分解子任务、甘特图排期与进度跟踪"}
							{project.start_date && project.end_date
								? ` · 计划周期 ${extractISODate(project.start_date)} 至 ${extractISODate(project.end_date)}`
								: ""}
						</p>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<button
							type="button"
							onClick={() => setShareOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-paper-2 px-3 text-xs font-semibold text-ink-2 hover:bg-mist"
						>
							<QrCode className="size-4" />
							发布 / 二维码
						</button>
						<button
							type="button"
							onClick={() => setExportOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-paper-2 px-3 text-xs font-semibold text-ink-2 hover:bg-mist"
						>
							<Download className="size-4" />
							导出汇报包
						</button>
						<button
							type="button"
							onClick={() => setImportTasksOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-paper-2 px-3 text-xs font-semibold text-ink-2 hover:bg-mist"
						>
							<Upload className="size-4" />
							批量导入任务
						</button>
						<button
							type="button"
							onClick={() => setMultiAssign({ open: true })}
							className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep"
						>
							<Plus className="size-4" />
							指派任务
						</button>
					</div>
				</div>

				{/* 显眼的项目整体进度横幅 */}
				<div className="space-y-3.5 rounded-2xl border border-[#e7ebf0] bg-paper p-5">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div className="flex flex-wrap items-center gap-2.5">
							<span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand">
								项目整体进度
							</span>
							<button
								type="button"
								onClick={() => setSettingsOpen(true)}
								className="text-xs text-muted underline decoration-dotted hover:text-brand"
							>
								默认提醒规则：前 {warnDays} 天黄 / 前 {urgentDays} 天红
							</button>
						</div>
						<div className="flex items-baseline gap-2">
							<span className="num text-4xl font-extrabold tracking-tight text-brand">
								{stats.avg}%
							</span>
							<span className="num text-xs text-muted">
								已完成 {stats.completed} / {stats.total} 项
							</span>
						</div>
					</div>

					<div className="h-3.5 w-full overflow-hidden rounded-full bg-[#e2e7ef]">
						<div
							className="h-full rounded-full bg-brand transition-[width] duration-500"
							style={{ width: `${stats.avg}%` }}
						/>
					</div>

					<div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
						<div className="flex flex-wrap items-center gap-1.5">
							{pill("all", "全部", stats.total, "bg-brand-soft text-brand-deep")}
							{pill(
								"overdue",
								"已超期",
								stats.overdue,
								"bg-st-rej-soft text-st-rej-fg",
							)}
							{pill("red", "红色预警", stats.red, "bg-st-rej-soft text-[#c8372d]")}
							{pill(
								"yellow",
								"黄色预警",
								stats.yellow,
								"bg-st-part-soft text-st-part-fg",
							)}
							{pill(
								"completed",
								"已完成",
								stats.completed,
								"bg-st-ok-soft text-st-ok-fg",
							)}
						</div>

						<div className="inline-flex rounded-xl bg-[#e7ebf0] p-1 text-xs">
							{(
								[
									["gantt", "甘特图", GanttChartSquare],
									["list", "任务清单", ListTodo],
									["members", `项目成员 (${assignees.length})`, Users],
								] as const
							).map(([k, lbl, Icon]) => (
								<button
									key={k}
									type="button"
									onClick={() => {
										setTab(k);
										setSelectedIds([]);
									}}
									className={cn(
										"inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition-colors",
										tab === k
											? "bg-white font-semibold text-foreground shadow-2xs"
											: "text-muted hover:text-foreground",
									)}
								>
									<Icon className="size-3.5" />
									{lbl}
								</button>
							))}
						</div>
					</div>
				</div>

				{/* 甘特图与任务清单统一共享筛选条 */}
				{tab !== "members" && (
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div className="flex flex-wrap items-center gap-2.5">
							<label className="relative block w-52">
								<Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" />
								<input
									type="text"
									value={search}
									onChange={(e) => setSearch(e.target.value)}
									placeholder="搜索任务名称或说明…"
									className="h-9 w-full rounded-xl bg-paper-2 pr-3 pl-8 text-xs outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
								/>
							</label>
							<select
								aria-label="按成员筛选"
								value={assigneeFilter}
								onChange={(e) => setAssigneeFilter(e.target.value)}
								className="h-9 rounded-xl bg-paper-2 px-3 text-xs font-medium text-foreground outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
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
								<label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted select-none">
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

						{tab === "list" && selectedIds.length > 0 && (
							<div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#c5d7f9] bg-brand-soft px-3 py-1.5 text-xs">
								<span className="num font-semibold text-brand-deep">
									已选 {selectedIds.length} 项
								</span>
								<button
									type="button"
									onClick={() => setBatchSchedOpen(true)}
									className="inline-flex h-7 items-center gap-1 rounded-lg bg-brand px-2.5 font-semibold text-white hover:bg-brand-deep"
								>
									<CalendarRange className="size-3.5" />
									批量设置起止时间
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
									className="h-7 rounded-lg border border-[#f5c2bd] bg-white px-2.5 font-medium text-st-rej-fg hover:bg-st-rej-soft"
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

				{/* 视图 2：任务清单（无提醒规则列，带勾选批量排期） */}
				{tab === "list" && (
					<div className="overflow-hidden rounded-2xl border border-[#e7ebf0] bg-white">
						<div className="overflow-x-auto">
							<table className="w-full border-collapse text-left text-xs">
								<thead>
									<tr className="border-b border-[#e7ebf0] bg-[#f8fafc] text-muted">
										<th className="w-9 py-3 pr-2 pl-4">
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
										<th className="px-3 py-3 font-semibold">任务名称</th>
										<th className="px-3 py-3 font-semibold">负责人</th>
										<th className="px-3 py-3 font-semibold">
											起止时间（工期）
										</th>
										<th className="px-3 py-3 font-semibold">到期状态</th>
										<th className="w-36 px-3 py-3 font-semibold">完成进度</th>
										<th className="px-4 py-3 text-right font-semibold">操作</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-[#eef1f5]">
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
													"hover:bg-[#f8fafc]",
													checked && "bg-brand-soft/35",
												)}
											>
												<td className="py-3 pr-2 pl-4">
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
													className="cursor-pointer px-3 py-3 font-semibold text-foreground"
												>
													<div className="flex items-center gap-1.5">
														<span>{getIssueDisplayTitle(t)}</span>
														{t.created_by_role === "member" && (
															<span className="rounded bg-paper-2 px-1.5 text-[11px] font-normal text-muted">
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
												<td className="px-3 py-3 whitespace-nowrap text-ink-2">
													{t.assignee_name || (
														<span className="text-muted">未指派</span>
													)}
												</td>
												<td className="num px-3 py-3 whitespace-nowrap text-muted">
													{sISO || "—"} ~ {dISO || "—"}
													{dur ? (
														<span className="ml-1 text-[11px] text-[#8792a2]">
															({dur}天)
														</span>
													) : null}
												</td>
												<td className="px-3 py-3 whitespace-nowrap">
													<span
														className={cn(
															"rounded-md px-2 py-0.5 font-medium",
															ALERT_BADGE[al.level],
														)}
													>
														{al.label}
													</span>
												</td>
												<td className="px-3 py-3">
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
												<td className="px-4 py-3 text-right whitespace-nowrap">
													<div className="inline-flex items-center gap-1">
														<button
															type="button"
															onClick={() => setActiveTaskId(t.id)}
															className="rounded-lg bg-paper-2 px-2.5 py-1 font-medium hover:bg-mist"
														>
															详情
														</button>
														<button
															type="button"
															aria-label="删除任务"
															onClick={() => removeTaskWithUndo(t)}
															className="rounded-lg p-1.5 text-st-rej-fg hover:bg-st-rej-soft"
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

				{/* 视图 3：项目成员（含批量导入、给单人指派多任务、个人直达链接） */}
				{tab === "members" && (
					<div className="space-y-4">
						<div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#e7ebf0] bg-paper p-4">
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
										toast.success("已添加项目成员");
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
									placeholder="成员姓名 *"
									className="h-9 w-36 rounded-xl border border-[#dde2e9] bg-white px-3 text-xs outline-none focus:border-brand"
								/>
								<input
									type="text"
									value={quickMemberDept}
									onChange={(e) => setQuickMemberDept(e.target.value)}
									placeholder="部门 / 岗位（选填）"
									className="h-9 w-40 rounded-xl border border-[#dde2e9] bg-white px-3 text-xs outline-none focus:border-brand"
								/>
								<button
									type="submit"
									disabled={
										!quickMemberName.trim() || batchPasteAssignees.isPending
									}
									className="inline-flex h-9 items-center gap-1 rounded-xl bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-45"
								>
									<Plus className="size-3.5" />
									添加成员
								</button>
							</form>
							<button
								type="button"
								onClick={() => setImportMembersOpen(true)}
								className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#dde2e9] bg-white px-3.5 text-xs font-semibold text-ink-2 hover:bg-paper-2"
							>
								<Upload className="size-3.5" />
								批量导入成员（文本 / Excel）
							</button>
						</div>

						<div className="overflow-hidden rounded-2xl border border-[#e7ebf0] bg-white">
							<table className="w-full border-collapse text-left text-xs">
								<thead>
									<tr className="border-b border-[#e7ebf0] bg-[#f8fafc] text-muted">
										<th className="px-4 py-3 font-semibold">成员姓名</th>
										<th className="px-3 py-3 font-semibold">部门 / 标签</th>
										<th className="px-3 py-3 font-semibold">负责任务数</th>
										<th className="px-3 py-3 font-semibold">个人平均进度</th>
										<th className="px-4 py-3 text-right font-semibold">操作</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-[#eef1f5]">
									{assignees.map((a) => {
										const list = visiblePool.filter(
											(t) => t.assignee_id === a.id,
										);
										const avg = computeAverageProgress(list);
										return (
											<tr key={a.id} className="hover:bg-[#f8fafc]">
												<td className="px-4 py-3 font-semibold text-foreground">
													{a.name}
												</td>
												<td className="px-3 py-3 text-muted">
													{a.label || "—"}
												</td>
												<td className="num px-3 py-3 font-semibold">
													{list.length} 项
												</td>
												<td className="px-3 py-3">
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
												<td className="px-4 py-3 text-right whitespace-nowrap">
													<div className="inline-flex items-center gap-1.5">
														<button
															type="button"
															onClick={() =>
																setMultiAssign({
																	open: true,
																	defaultAssigneeId: a.id,
																})
															}
															className="rounded-lg bg-brand-soft px-2.5 py-1 font-semibold text-brand-deep hover:bg-[#dce7fb]"
														>
															+ 指派多任务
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
															className="rounded-lg bg-paper-2 px-2.5 py-1 font-medium text-ink-2 hover:bg-mist"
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
															className="rounded-lg p-1.5 text-st-rej-fg hover:bg-st-rej-soft"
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

			{/* 右侧任务详情与复核抽屉 */}
			<TaskProgressDrawer
				task={activeTask}
				open={Boolean(activeTask)}
				onClose={() => setActiveTaskId(null)}
				viewerRole="admin"
				uploadUrl={uploadUrl}
				projectWarnDays={warnDays}
				projectUrgentDays={urgentDays}
				logs={activeLogs}
				logsLoading={logsLoading}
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

			{/* 多任务指派抽屉 */}
			<MultiTaskComposerSheet
				open={multiAssign.open}
				onClose={() => setMultiAssign({ open: false })}
				mode="admin"
				uploadUrl={uploadUrl}
				assignees={assignees}
				defaultAssigneeId={multiAssign.defaultAssigneeId}
				projectWarnDays={warnDays}
				projectUrgentDays={urgentDays}
				submitting={createTasksBatch.isPending}
				onSubmit={async (items) => {
					const res = await createTasksBatch.mutateAsync(
						items.map((it) => ({
							title: it.title,
							description: it.description,
							photo_ids: it.photo_ids,
							target_scope: it.assignee_id ? "selected" : "unassigned",
							assignee_ids: it.assignee_id ? [it.assignee_id] : [],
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

			{/* 项目设置弹窗 */}
			<ProjectFormModal
				open={settingsOpen}
				onClose={() => setSettingsOpen(false)}
				editing={project}
				submitting={updateProject.isPending}
				onSubmit={async (payload) => {
					await updateProject.mutateAsync(payload);
					toast.success("项目设置与提醒规则已保存");
					setSettingsOpen(false);
				}}
			/>

			{/* 复制项目弹窗 */}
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
					toast.success(`已复制项目「${created.title}」`);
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

			{/* 批量导入项目成员弹窗 */}
			<BatchImportMembersModal
				open={importMembersOpen}
				onClose={() => setImportMembersOpen(false)}
				title="批量导入项目成员"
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
					toast.success("已重置项目分享链接与二维码");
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

			{/* 复用 LiteGrid 原生 ZIP+Excel 导出弹窗 */}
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

import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import {
	computeAverageProgress,
	computeTaskAlert,
	extractISODate,
	getTaskCompletionState,
	getTaskProgressPct,
	type TaskCompletionFilter,
} from "@entities/project/model/deadline";
import { useMe } from "@features/auth/api/auth-api";
import {
	useCreateMyTasksBatch,
	useDeleteMySelfTask,
	useMyProjects,
	useMyTaskLogs,
	useMyTasks,
	useSubmitMyTaskProgress,
	useUpdateMySelfTask,
} from "@features/projects/api/projects-api";
import { MultiTaskComposerSheet } from "@features/projects/ui/MultiTaskComposerSheet";
import { ProjectGanttChart } from "@features/projects/ui/ProjectGanttChart";
import { EditSingleTaskModal } from "@features/projects/ui/ProjectModals";
import { TaskProgressDrawer } from "@features/projects/ui/TaskProgressDrawer";
import { cn } from "@shared/lib/cn";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { createFileRoute } from "@tanstack/react-router";
import { GanttChartSquare, ListTodo, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/my/projects/$projectId")({
	component: MemberProjectBoardPage,
});

const STATUS_BADGE = {
	pending: ["未开始", "bg-paper-2 text-muted"],
	in_progress: ["进行中", "bg-brand-soft text-brand-deep"],
	completed: ["已完成", "bg-st-ok-soft text-st-ok-fg"],
	rejected: ["已驳回", "bg-st-rej-soft text-st-rej-fg"],
} as const;

/**
 * 普通用户单个项目工作看板：
 * - 默认选择「任务清单」，支持按完成状态筛选，随时切换「甘特图」；
 * - 支持一次给自己添加多条自建任务（含起止时间与图文说明），不展示「提醒规则」字段。
 */
function MemberProjectBoardPage() {
	const { projectId } = Route.useParams();
	const { data: me } = useMe();
	const { data: projects = [] } = useMyProjects();
	const { data: tasks = [], isLoading } = useMyTasks(projectId);

	const createBatch = useCreateMyTasksBatch(projectId);
	const updateSelfTask = useUpdateMySelfTask(projectId);
	const deleteSelfTask = useDeleteMySelfTask(projectId);
	const submitProgress = useSubmitMyTaskProgress(projectId);

	const [view, setView] = useState<"list" | "gantt">("list");
	const [statusFilter, setStatusFilter] = useState<TaskCompletionFilter>("all");
	const [search, setSearch] = useState("");
	const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
	const [addOpen, setAddOpen] = useState(false);
	const [editingTask, setEditingTask] = useState<IssueDTO | null>(null);

	const project = projects.find((p) => p.id === projectId);
	const activeTask = useMemo(
		() => tasks.find((t) => t.id === activeTaskId) ?? null,
		[tasks, activeTaskId],
	);
	const { data: logs = [], isLoading: logsLoading } = useMyTaskLogs(
		projectId,
		activeTask?.id ?? null,
	);

	const counts = useMemo(() => {
		const c = { all: tasks.length, pending: 0, in_progress: 0, completed: 0, rejected: 0 };
		for (const t of tasks) c[getTaskCompletionState(t)]++;
		return c;
	}, [tasks]);

	const filtered = useMemo(() => {
		const kw = search.trim().toLowerCase();
		return tasks.filter((t) => {
			if (statusFilter !== "all" && getTaskCompletionState(t) !== statusFilter) return false;
			if (kw && !`${t.title}${t.description}`.toLowerCase().includes(kw)) return false;
			return true;
		});
	}, [tasks, statusFilter, search]);

	const avg = computeAverageProgress(tasks);
	const uploadUrl = `/api/v1/me/projects/${projectId}/media`;

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<ScrollArea
				className="flex-1"
				viewportClassName="px-5 py-6 md:px-9 space-y-5"
				aria-label="项目个人看板"
			>
				<div className="flex flex-wrap items-center justify-between gap-4">
					<div className="min-w-0">
						<span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-deep">
							我的工作看板
						</span>
						<h1 className="mt-1.5 truncate font-display text-[24px] font-semibold">
							{project?.title || "项目看板"}
						</h1>
					</div>

					<div className="flex flex-wrap items-center gap-3">
						<div className="flex items-center gap-2.5 rounded-xl border border-[#e7ebf0] bg-paper px-3.5 py-2">
							<span className="text-xs text-muted">个人进度</span>
							<div className="h-2 w-24 overflow-hidden rounded-full bg-[#e2e7ef]">
								<div
									className="h-full rounded-full bg-brand"
									style={{ width: `${avg}%` }}
								/>
							</div>
							<span className="num text-sm font-bold text-brand">{avg}%</span>
						</div>
						<button
							type="button"
							onClick={() => setAddOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep"
						>
							<Plus className="size-4" />
							给自己添加任务
						</button>
					</div>
				</div>

				{/* 状态筛选 + 搜索 + 视图切换 */}
				<div className="flex flex-wrap items-center justify-between gap-3">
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
									"inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-all",
									statusFilter === k
										? "bg-brand-soft font-semibold text-brand-deep ring-2 ring-inset ring-brand/25"
										: "bg-paper text-muted hover:bg-paper-2",
								)}
							>
								<span>{lbl}</span>
								<span className="num font-bold">{counts[k]}</span>
							</button>
						))}
					</div>

					<div className="flex flex-wrap items-center gap-2.5">
						<label className="relative block w-44">
							<Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" />
							<input
								type="text"
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder="搜索我的任务…"
								className="h-9 w-full rounded-xl bg-paper-2 pr-3 pl-8 text-xs outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
							/>
						</label>
						<div className="inline-flex rounded-xl bg-paper-2 p-1 text-xs">
							<button
								type="button"
								onClick={() => setView("list")}
								className={cn(
									"inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium",
									view === "list"
										? "bg-white font-semibold shadow-2xs"
										: "text-muted",
								)}
							>
								<ListTodo className="size-3.5" />
								任务清单
							</button>
							<button
								type="button"
								onClick={() => setView("gantt")}
								className={cn(
									"inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium",
									view === "gantt"
										? "bg-white font-semibold shadow-2xs"
										: "text-muted",
								)}
							>
								<GanttChartSquare className="size-3.5" />
								甘特图
							</button>
						</div>
					</div>
				</div>

				{view === "list" ? (
					<div className="overflow-hidden rounded-2xl border border-[#e7ebf0] bg-white">
						<div className="overflow-x-auto">
							<table className="w-full border-collapse text-left text-xs">
								<thead>
									<tr className="border-b border-[#e7ebf0] bg-[#f8fafc] text-muted">
										<th className="px-4 py-3 font-semibold">任务名称</th>
										<th className="px-3 py-3 font-semibold">起止时间</th>
										<th className="px-3 py-3 font-semibold">完成状态</th>
										<th className="px-3 py-3 font-semibold">到期提醒</th>
										<th className="w-40 px-3 py-3 font-semibold">进度</th>
										<th className="px-4 py-3 text-right font-semibold">操作</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-[#eef1f5]">
									{isLoading && (
										<tr>
											<td
												colSpan={6}
												className="py-10 text-center text-muted"
											>
												正在加载任务…
											</td>
										</tr>
									)}
									{!isLoading && filtered.length === 0 && (
										<tr>
											<td
												colSpan={6}
												className="py-12 text-center text-muted"
											>
												暂无任务，可点击右上角「给自己添加任务」
											</td>
										</tr>
									)}
									{filtered.map((t) => {
										const pct = getTaskProgressPct(t);
										const st = STATUS_BADGE[getTaskCompletionState(t)];
										const al = computeTaskAlert(
											t,
											project?.warn_days_before,
											project?.urgent_days_before,
										);
										return (
											<tr
												key={t.id}
												onClick={() => setActiveTaskId(t.id)}
												className="cursor-pointer hover:bg-[#f8fafc]"
											>
												<td className="px-4 py-3.5 font-semibold text-foreground">
													<div className="flex items-center gap-1.5">
														<span>{getIssueDisplayTitle(t)}</span>
														{t.created_by_role === "member" && (
															<span className="rounded bg-paper-2 px-1.5 text-[11px] font-normal text-muted">
																自建
															</span>
														)}
													</div>
												</td>
												<td className="num px-3 py-3.5 whitespace-nowrap text-muted">
													{extractISODate(t.start_at) || "—"} ~{" "}
													{extractISODate(t.due_at) || "—"}
												</td>
												<td className="px-3 py-3.5 whitespace-nowrap">
													<span
														className={cn(
															"rounded-md px-2 py-0.5 font-medium",
															st[1],
														)}
													>
														{st[0]}
													</span>
												</td>
												<td className="px-3 py-3.5 whitespace-nowrap">
													<span
														className={cn(
															"rounded-md px-2 py-0.5 font-medium",
															al.level === "overdue" ||
																al.level === "red"
																? "bg-st-rej-soft text-st-rej-fg"
																: al.level === "yellow"
																	? "bg-st-part-soft text-st-part-fg"
																	: al.level === "completed"
																		? "bg-st-ok-soft text-st-ok-fg"
																		: "bg-brand-soft text-brand-deep",
														)}
													>
														{al.label}
													</span>
												</td>
												<td className="px-3 py-3.5">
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
												<td className="px-4 py-3.5 text-right whitespace-nowrap">
													<button
														type="button"
														className="rounded-lg bg-brand-soft px-3 py-1.5 font-semibold text-brand-deep hover:bg-[#dce7fb]"
													>
														填报进度
													</button>
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					</div>
				) : (
					<ProjectGanttChart
						tasks={filtered}
						projectWarnDays={project?.warn_days_before}
						projectUrgentDays={project?.urgent_days_before}
						activeTaskId={activeTaskId}
						onSelectTask={(t) => setActiveTaskId(t.id)}
					/>
				)}
			</ScrollArea>

			<TaskProgressDrawer
				task={activeTask}
				open={Boolean(activeTask)}
				onClose={() => setActiveTaskId(null)}
				viewerRole="member"
				uploadUrl={uploadUrl}
				logs={logs}
				logsLoading={logsLoading}
				submittingProgress={submitProgress.isPending}
				onEdit={(t) => setEditingTask(t)}
				onDelete={async (t) => {
					await deleteSelfTask.mutateAsync(t.id);
					setActiveTaskId(null);
					toast.success("已删除自建任务");
				}}
				onSubmitProgress={async (pct, note, photoIds) => {
					if (!activeTask) return;
					await submitProgress.mutateAsync({
						issueId: activeTask.id,
						progress_pct: pct,
						note,
						photo_ids: photoIds,
					});
					toast.success(`进度已更新至 ${pct}%`);
				}}
			/>

			<MultiTaskComposerSheet
				open={addOpen}
				onClose={() => setAddOpen(false)}
				mode="member"
				uploadUrl={uploadUrl}
				memberDisplayName={me?.display_name ?? "本人"}
				submitting={createBatch.isPending}
				onSubmit={async (items) => {
					const res = await createBatch.mutateAsync(
						items.map((it) => ({
							title: it.title,
							description: it.description,
							photo_ids: it.photo_ids,
							start_at: it.start_at,
							due_at: it.due_at,
						})),
					);
					toast.success(`已为自己添加 ${res.created_count} 条任务`);
					setAddOpen(false);
				}}
			/>

			<EditSingleTaskModal
				open={Boolean(editingTask)}
				onClose={() => setEditingTask(null)}
				task={editingTask}
				mode="member"
				uploadUrl={uploadUrl}
				submitting={updateSelfTask.isPending}
				onSave={async (data) => {
					if (!editingTask) return;
					await updateSelfTask.mutateAsync({
						issueId: editingTask.id,
						title: data.title,
						description: data.description,
						photo_ids: data.photo_ids,
						start_at: data.start_at,
						due_at: data.due_at,
					});
					toast.success("自建任务已更新");
					setEditingTask(null);
				}}
			/>
		</div>
	);
}

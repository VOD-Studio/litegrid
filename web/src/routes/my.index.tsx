import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import {
	computeAverageProgress,
	computeTaskAlert,
	extractISODate,
	getTaskCompletionState,
	getTaskProgressPct,
	type TaskCompletionFilter,
} from "@entities/project/model/deadline";
import {
	useMyProjects,
	useMyTaskLogs,
	useMyTasks,
	useSubmitMyTaskProgress,
} from "@features/projects/api/projects-api";
import { ProjectGanttChart } from "@features/projects/ui/ProjectGanttChart";
import { TaskProgressDrawer } from "@features/projects/ui/TaskProgressDrawer";
import { cn } from "@shared/lib/cn";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { createFileRoute } from "@tanstack/react-router";
import { Calendar, FolderKanban, GanttChartSquare, ListTodo, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/my/")({
	component: MyAllTasksPage,
});

const STATUS_BADGE = {
	pending: ["未开始", "bg-slate-100 text-slate-600"],
	in_progress: ["进行中", "bg-brand-soft text-brand-deep"],
	completed: ["已完成", "bg-st-ok-soft text-st-ok-fg"],
	rejected: ["已驳回", "bg-st-rej-soft text-st-rej-fg"],
} as const;

/**
 * 普通用户「我的全部待办」（跨所有参与工作）：
 * - 现代工程风页眉 + 4 项个人工作指标卡 + 桌面高密度表格 + 移动端卡片列表；
 * - 支持按完成状态筛选（全部 / 未开始 / 进行中 / 已完成 / 已驳回）与甘特图切换。
 */
function MyAllTasksPage() {
	const { data: projects = [] } = useMyProjects();
	const { data: tasks = [], isLoading } = useMyTasks();
	const [view, setView] = useState<"list" | "gantt">("list");
	const [statusFilter, setStatusFilter] = useState<TaskCompletionFilter>("all");
	const [search, setSearch] = useState("");
	const [activeTask, setActiveTask] = useState<IssueDTO | null>(null);

	const activeProjectId = activeTask?.form_id ?? "";
	const submitProgress = useSubmitMyTaskProgress(activeProjectId);
	const { data: logs = [], isLoading: logsLoading } = useMyTaskLogs(
		activeProjectId,
		activeTask?.id ?? null,
	);

	const { counts, riskCount } = useMemo(() => {
		const c = { all: tasks.length, pending: 0, in_progress: 0, completed: 0, rejected: 0 };
		let risk = 0;
		for (const t of tasks) {
			c[getTaskCompletionState(t)]++;
			const lv = computeTaskAlert(t).level;
			if (lv === "overdue" || lv === "red" || lv === "yellow" || t.status === "rejected") {
				risk++;
			}
		}
		return { counts: c, riskCount: risk };
	}, [tasks]);

	const filtered = useMemo(() => {
		const kw = search.trim().toLowerCase();
		return tasks.filter((t) => {
			if (statusFilter !== "all" && getTaskCompletionState(t) !== statusFilter) return false;
			if (kw) {
				const hit = [t.title, t.description, t.form_title ?? ""].some((s) =>
					s.toLowerCase().includes(kw),
				);
				if (!hit) return false;
			}
			return true;
		});
	}, [tasks, statusFilter, search]);

	const avg = computeAverageProgress(tasks);
	const activeTodoCount = counts.pending + counts.in_progress + counts.rejected;

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="shrink-0 border-b border-line bg-white px-4 py-4 md:px-7">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="min-w-0">
						<h1 className="font-display text-[20px] font-semibold text-foreground md:text-[22px]">
							我的全部待办
						</h1>
						<p className="mt-1 text-xs text-muted">
							汇总您参与的所有工作及扫码关联任务，点击任意任务即可填报进度百分比与现场照片。
						</p>
					</div>
				</div>

				{/* 个人工作概览 4 项指标卡 */}
				<div className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
					<div className="rounded-xl border border-line bg-paper px-3.5 py-3">
						<div className="text-[11px] font-medium text-muted">参与工作数</div>
						<div className="num mt-1 text-2xl font-bold text-foreground">
							{projects.length}
						</div>
					</div>
					<div className="rounded-xl border border-line bg-paper px-3.5 py-3">
						<div className="text-[11px] font-medium text-muted">进行中 / 待办</div>
						<div className="mt-1 flex items-baseline gap-2">
							<span className="num text-2xl font-bold text-foreground">
								{activeTodoCount}
							</span>
							<span className="num text-[11px] text-muted">共 {counts.all} 项</span>
						</div>
					</div>
					<div className="rounded-xl border border-line bg-paper px-3.5 py-3">
						<div className="text-[11px] font-medium text-muted">超期 / 预警 / 驳回</div>
						<div
							className={cn(
								"num mt-1 text-2xl font-bold",
								riskCount > 0 ? "text-st-rej" : "text-foreground",
							)}
						>
							{riskCount}
						</div>
					</div>
					<div className="rounded-xl border border-line bg-paper px-3.5 py-3">
						<div className="text-[11px] font-medium text-muted">个人平均进度</div>
						<div className="mt-1 flex items-center gap-2.5">
							<span className="num text-2xl font-bold text-brand">{avg}%</span>
							<div className="h-2 flex-1 overflow-hidden rounded-full bg-mist">
								<div
									className={cn(
										"h-full rounded-full transition-[width] duration-300",
										avg >= 100 ? "bg-st-ok" : "bg-brand",
									)}
									style={{ width: `${avg}%` }}
								/>
							</div>
						</div>
					</div>
				</div>
			</header>

			<ScrollArea
				className="flex-1"
				viewportClassName="p-4 md:px-7 md:py-5 space-y-4"
				aria-label="我的全部待办"
			>
				{/* 状态筛选 + 搜索 + 视图切换 */}
				<div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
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
									"inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
									statusFilter === k
										? "border-brand/40 bg-brand-soft font-semibold text-brand-deep"
										: "border-line bg-white text-muted hover:bg-paper-2 hover:text-foreground",
								)}
							>
								<span>{lbl}</span>
								<span className="num font-bold">{counts[k]}</span>
							</button>
						))}
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<label className="relative block min-w-0 flex-1 sm:w-52 sm:flex-none">
							<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
							<input
								type="text"
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder="搜索任务或工作…"
								className="h-9 w-full rounded-md border border-line bg-white pr-3 pl-8 text-xs outline-none focus:border-brand"
							/>
						</label>
						<div className="inline-flex shrink-0 rounded-md border border-line bg-white p-0.5 text-xs">
							<button
								type="button"
								onClick={() => setView("list")}
								className={cn(
									"inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 font-medium transition-colors",
									view === "list"
										? "bg-brand text-white"
										: "text-muted hover:text-foreground",
								)}
							>
								<ListTodo className="size-3.5" />
								任务清单
							</button>
							<button
								type="button"
								onClick={() => setView("gantt")}
								className={cn(
									"inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 font-medium transition-colors",
									view === "gantt"
										? "bg-brand text-white"
										: "text-muted hover:text-foreground",
								)}
							>
								<GanttChartSquare className="size-3.5" />
								甘特图
							</button>
						</div>
					</div>
				</div>

				{view === "list" ? (
					<>
						{/* 移动端卡片列表 */}
						<div className="space-y-2.5 md:hidden">
							{isLoading && (
								<div className="rounded-lg border border-line bg-white py-10 text-center text-xs text-muted">
									正在加载我的任务…
								</div>
							)}
							{!isLoading && filtered.length === 0 && (
								<div className="rounded-lg border border-line bg-white py-10 text-center text-xs text-muted">
									当前状态下暂无任务
								</div>
							)}
							{filtered.map((t) => {
								const pct = getTaskProgressPct(t);
								const st = STATUS_BADGE[getTaskCompletionState(t)];
								const al = computeTaskAlert(t);
								return (
									<div
										key={t.id}
										onClick={() => setActiveTask(t)}
										className="rounded-lg border border-line bg-white p-3.5 shadow-2xs active:bg-paper"
									>
										<div className="flex items-start justify-between gap-2">
											<h3 className="min-w-0 flex-1 text-sm leading-snug font-semibold text-foreground">
												{getIssueDisplayTitle(t)}
											</h3>
											<span
												className={cn(
													"shrink-0 rounded px-2 py-0.5 text-[11px] font-medium",
													st[1],
												)}
											>
												{st[0]}
											</span>
										</div>

										<div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
											<span className="inline-flex items-center gap-1">
												<FolderKanban className="size-3" />
												{t.form_title || "—"}
											</span>
											<span className="num inline-flex items-center gap-1">
												<Calendar className="size-3" />
												{extractISODate(t.start_at) || "—"} ~{" "}
												{extractISODate(t.due_at) || "—"}
											</span>
										</div>

										<div className="mt-3 flex items-center gap-2.5">
											<div className="h-2 flex-1 overflow-hidden rounded-full bg-paper-2">
												<div
													className={cn(
														"h-full rounded-full",
														pct >= 100 ? "bg-st-ok" : "bg-brand",
													)}
													style={{ width: `${pct}%` }}
												/>
											</div>
											<span className="num w-9 text-right text-xs font-bold">
												{pct}%
											</span>
										</div>

										<div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2.5">
											<span
												className={cn(
													"rounded px-2 py-0.5 text-[11px] font-medium",
													al.level === "overdue" || al.level === "red"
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
											<button
												type="button"
												onClick={(e) => {
													e.stopPropagation();
													setActiveTask(t);
												}}
												className="h-8 rounded-md bg-brand px-3 text-xs font-medium text-white hover:bg-brand-deep"
											>
												填报进度
											</button>
										</div>
									</div>
								);
							})}
						</div>

						{/* 桌面端高密度工程表格 */}
						<div className="hidden overflow-hidden rounded-lg border border-line bg-white md:block">
							<div className="overflow-x-auto">
								<table className="w-full border-collapse text-left text-xs">
									<thead>
										<tr className="border-b border-line bg-paper text-muted">
											<th className="px-4 py-2.5 font-semibold">任务名称</th>
											<th className="px-3 py-2.5 font-semibold">所属工作</th>
											<th className="px-3 py-2.5 font-semibold">起止时间</th>
											<th className="px-3 py-2.5 font-semibold">完成状态</th>
											<th className="px-3 py-2.5 font-semibold">到期提醒</th>
											<th className="w-36 px-3 py-2.5 font-semibold">进度</th>
											<th className="px-4 py-2.5 text-right font-semibold">
												操作
											</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-line">
										{isLoading && (
											<tr>
												<td
													colSpan={7}
													className="py-10 text-center text-muted"
												>
													正在加载我的任务…
												</td>
											</tr>
										)}
										{!isLoading && filtered.length === 0 && (
											<tr>
												<td
													colSpan={7}
													className="py-12 text-center text-muted"
												>
													当前状态下暂无任务
												</td>
											</tr>
										)}
										{filtered.map((t) => {
											const pct = getTaskProgressPct(t);
											const st = STATUS_BADGE[getTaskCompletionState(t)];
											const al = computeTaskAlert(t);
											return (
												<tr
													key={t.id}
													onClick={() => setActiveTask(t)}
													className="cursor-pointer transition-colors hover:bg-paper"
												>
													<td className="px-4 py-3 font-medium text-foreground">
														{getIssueDisplayTitle(t)}
													</td>
													<td className="px-3 py-3 text-muted">
														{t.form_title || "—"}
													</td>
													<td className="num px-3 py-3 whitespace-nowrap text-muted">
														{extractISODate(t.start_at) || "—"} ~{" "}
														{extractISODate(t.due_at) || "—"}
													</td>
													<td className="px-3 py-3 whitespace-nowrap">
														<span
															className={cn(
																"rounded px-2 py-0.5 font-medium",
																st[1],
															)}
														>
															{st[0]}
														</span>
													</td>
													<td className="px-3 py-3 whitespace-nowrap">
														<span
															className={cn(
																"rounded px-2 py-0.5 font-medium",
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
													<td className="px-3 py-3">
														<div className="flex items-center gap-2">
															<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper-2">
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
															<span className="num w-9 text-right font-semibold">
																{pct}%
															</span>
														</div>
													</td>
													<td className="px-4 py-3 text-right whitespace-nowrap">
														<button
															type="button"
															className="rounded-md border border-brand/30 bg-brand-soft px-2.5 py-1 font-medium text-brand-deep hover:bg-brand hover:text-white"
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
					</>
				) : (
					<div className="rounded-lg border border-line bg-white p-2">
						<ProjectGanttChart
							tasks={filtered}
							activeTaskId={activeTask?.id}
							onSelectTask={(t) => setActiveTask(t)}
						/>
					</div>
				)}
			</ScrollArea>

			<TaskProgressDrawer
				task={activeTask}
				open={Boolean(activeTask)}
				onClose={() => setActiveTask(null)}
				viewerRole="member"
				uploadUrl={activeProjectId ? `/api/v1/me/projects/${activeProjectId}/media` : ""}
				logs={logs}
				logsLoading={logsLoading}
				submittingProgress={submitProgress.isPending}
				onSubmitProgress={async (pct, note, photoIds) => {
					if (!activeTask) return;
					const updated = await submitProgress.mutateAsync({
						issueId: activeTask.id,
						progress_pct: pct,
						note,
						photo_ids: photoIds,
					});
					setActiveTask(updated);
					toast.success(`进度已更新至 ${pct}%`);
				}}
			/>
		</div>
	);
}

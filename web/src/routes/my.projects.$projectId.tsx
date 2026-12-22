import { type FormDTO, getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import { IssueStatusBadge } from "@entities/form/ui/StatusBadge";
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
	useMyProjectRectifications,
	useMyProjects,
	useMyTaskLogs,
	useMyTasks,
	useSubmitMyRectification,
	useSubmitMyTaskProgress,
	useUpdateMySelfTask,
} from "@features/projects/api/projects-api";
import { MultiTaskComposerSheet } from "@features/projects/ui/MultiTaskComposerSheet";
import { ProjectGanttChart } from "@features/projects/ui/ProjectGanttChart";
import { EditSingleTaskModal } from "@features/projects/ui/ProjectModals";
import { TaskProgressDrawer } from "@features/projects/ui/TaskProgressDrawer";
import { cn } from "@shared/lib/cn";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
	AlertCircle,
	Calendar,
	CheckCircle2,
	ClipboardCheck,
	GanttChartSquare,
	ListTodo,
	Plus,
	Search,
	X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

type MemberProjectTab = "list" | "gantt" | "rectifications";

interface MemberProjectSearch {
	task?: string;
	tab?: MemberProjectTab;
}

export const Route = createFileRoute("/my/projects/$projectId")({
	validateSearch: (search: Record<string, unknown>): MemberProjectSearch => ({
		task: typeof search.task === "string" && search.task ? search.task : undefined,
		tab:
			search.tab === "list" || search.tab === "gantt" || search.tab === "rectifications"
				? (search.tab as MemberProjectTab)
				: undefined,
	}),
	component: MemberProjectBoardPage,
});

const STATUS_BADGE = {
	pending: ["未开始", "bg-slate-100 text-slate-600"],
	in_progress: ["进行中", "bg-brand-soft text-brand-deep"],
	completed: ["已完成", "bg-st-ok-soft text-st-ok-fg"],
	rejected: ["已驳回", "bg-st-rej-soft text-st-rej-fg"],
} as const;

/**
 * 普通用户单个项目工作看板：
 * - 三标签页：「任务清单」 / 「甘特图」 / 「项目整改」；
 * - 支持左侧项目任务树点击直达单条任务详情抽屉；
 * - 支持移动端卡片视图与桌面端高密度工程表格；
 * - 「项目整改」支持直接查看该项目下所有验收整改表单并在线上传照片提交整改（无需分享口令）。
 */
function MemberProjectBoardPage() {
	const { projectId } = Route.useParams();
	const routeSearch = Route.useSearch();
	const navigate = useNavigate();
	const { data: me } = useMe();
	const { data: projects = [] } = useMyProjects();
	const { data: tasks = [], isLoading } = useMyTasks(projectId);
	const { data: rectForms = [], isLoading: rectLoading } = useMyProjectRectifications(projectId);

	const createBatch = useCreateMyTasksBatch(projectId);
	const updateSelfTask = useUpdateMySelfTask(projectId);
	const deleteSelfTask = useDeleteMySelfTask(projectId);
	const submitProgress = useSubmitMyTaskProgress(projectId);
	const submitRect = useSubmitMyRectification(projectId);

	const [tab, setTab] = useState<MemberProjectTab>(routeSearch.tab ?? "list");
	const [statusFilter, setStatusFilter] = useState<TaskCompletionFilter>("all");
	const [search, setSearch] = useState("");
	const [activeTaskId, setActiveTaskId] = useState<string | null>(routeSearch.task ?? null);
	const [addOpen, setAddOpen] = useState(false);
	const [editingTask, setEditingTask] = useState<IssueDTO | null>(null);
	const [activeRectTarget, setActiveRectTarget] = useState<{
		form: FormDTO;
		issue: IssueDTO;
	} | null>(null);

	useEffect(() => {
		setActiveTaskId(routeSearch.task ?? null);
	}, [routeSearch.task]);

	useEffect(() => {
		if (routeSearch.tab) setTab(routeSearch.tab);
	}, [routeSearch.tab]);

	const closeTaskDrawer = () => {
		setActiveTaskId(null);
		if (routeSearch.task) {
			void navigate({
				to: "/my/projects/$projectId",
				params: { projectId },
				search: { task: undefined, tab: routeSearch.tab },
				replace: true,
			});
		}
	};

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

	const pendingRectCount = useMemo(
		() =>
			rectForms.reduce(
				(sum, rf) =>
					sum +
					rf.issues.filter((it) => it.status === "pending" || it.status === "rejected")
						.length,
				0,
			),
		[rectForms],
	);

	const avg = computeAverageProgress(tasks);
	const uploadUrl = `/api/v1/me/projects/${projectId}/media`;

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{/* 页眉 + 导航标签 */}
			<header className="shrink-0 border-b border-line bg-white px-4 pt-4 md:px-7">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="min-w-0">
						<div className="flex items-center gap-2">
							<span className="rounded bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand-deep">
								项目工作台
							</span>
							{project?.start_date && project?.end_date && (
								<span className="num text-[11.5px] text-muted">
									{extractISODate(project.start_date)} ~{" "}
									{extractISODate(project.end_date)}
								</span>
							)}
						</div>
						<h1 className="mt-1 truncate font-display text-[20px] font-semibold text-foreground md:text-[22px]">
							{project?.title || "项目看板"}
						</h1>
					</div>

					<div className="flex flex-wrap items-center gap-2.5">
						<div className="flex items-center gap-2.5 rounded-lg border border-line bg-paper px-3 py-1.5">
							<span className="text-xs text-muted">我的进度</span>
							<div className="h-2 w-20 overflow-hidden rounded-full bg-mist">
								<div
									className="h-full rounded-full bg-brand"
									style={{ width: `${avg}%` }}
								/>
							</div>
							<span className="num text-xs font-bold text-brand">{avg}%</span>
						</div>
						<button
							type="button"
							onClick={() => setAddOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3.5 text-xs font-medium text-white transition-colors hover:bg-brand-deep"
						>
							<Plus className="size-4" />
							给自己添加任务
						</button>
					</div>
				</div>

				{/* 三标签页栏 */}
				<div className="mt-3.5 -mb-px flex items-center gap-1 overflow-x-auto">
					{(
						[
							{ id: "list", label: "任务清单", icon: ListTodo, badge: tasks.length },
							{ id: "gantt", label: "甘特图", icon: GanttChartSquare, badge: 0 },
							{
								id: "rectifications",
								label: "项目整改",
								icon: ClipboardCheck,
								badge: pendingRectCount,
								alert: pendingRectCount > 0,
							},
						] as const
					).map((item) => {
						const Icon = item.icon;
						const active = tab === item.id;
						return (
							<button
								key={item.id}
								type="button"
								onClick={() => setTab(item.id)}
								className={cn(
									"inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-[13px] font-medium transition-colors",
									active
										? "border-brand text-brand"
										: "border-transparent text-muted hover:text-foreground",
								)}
							>
								<Icon className="size-4" />
								<span>{item.label}</span>
								{item.badge > 0 && (
									<span
										className={cn(
											"num rounded-full px-1.5 py-0.2 text-[11px] font-semibold",
											"alert" in item && item.alert
												? "bg-st-rej-soft text-st-rej-fg"
												: active
													? "bg-brand-soft text-brand"
													: "bg-paper-2 text-muted",
										)}
									>
										{item.badge}
									</span>
								)}
							</button>
						);
					})}
				</div>
			</header>

			<ScrollArea
				className="flex-1"
				viewportClassName="p-4 md:px-7 md:py-5 space-y-4"
				aria-label="项目个人看板"
			>
				{tab !== "rectifications" && (
					<>
						{/* 状态筛选 + 搜索 */}
						<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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

							<label className="relative block w-full sm:w-52">
								<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
								<input
									type="text"
									value={search}
									onChange={(e) => setSearch(e.target.value)}
									placeholder="搜索我的任务…"
									className="h-9 w-full rounded-md border border-line bg-white pr-3 pl-8 text-xs outline-none focus:border-brand"
								/>
							</label>
						</div>

						{tab === "list" ? (
							<>
								{/* 移动端卡片列表 */}
								<div className="space-y-2.5 md:hidden">
									{isLoading && (
										<div className="rounded-lg border border-line bg-white py-10 text-center text-xs text-muted">
											正在加载任务…
										</div>
									)}
									{!isLoading && filtered.length === 0 && (
										<div className="rounded-lg border border-line bg-white py-10 text-center text-xs text-muted">
											暂无任务，可点击右上角「给自己添加任务」
										</div>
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
											<div
												key={t.id}
												onClick={() => setActiveTaskId(t.id)}
												className="rounded-lg border border-line bg-white p-3.5 shadow-2xs active:bg-paper"
											>
												<div className="flex items-start justify-between gap-2">
													<div className="min-w-0 flex-1">
														<div className="flex flex-wrap items-center gap-1.5">
															<h3 className="text-sm leading-snug font-semibold text-foreground">
																{getIssueDisplayTitle(t)}
															</h3>
															{t.created_by_role === "member" && (
																<span className="rounded bg-paper-2 px-1.5 py-0.5 text-[10.5px] font-normal text-muted">
																	自建
																</span>
															)}
														</div>
													</div>
													<span
														className={cn(
															"shrink-0 rounded px-2 py-0.5 text-[11px] font-medium",
															st[1],
														)}
													>
														{st[0]}
													</span>
												</div>

												<div className="num mt-2 flex items-center gap-1.5 text-[11.5px] text-muted">
													<Calendar className="size-3" />
													{extractISODate(t.start_at) || "—"} ~{" "}
													{extractISODate(t.due_at) || "—"}
												</div>

												<div className="mt-3 flex items-center gap-2.5">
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
													<span className="num w-9 text-right text-xs font-bold">
														{pct}%
													</span>
												</div>

												<div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2.5">
													<span
														className={cn(
															"rounded px-2 py-0.5 text-[11px] font-medium",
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
													<button
														type="button"
														onClick={(e) => {
															e.stopPropagation();
															setActiveTaskId(t.id);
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

								{/* 桌面端高密度表格 */}
								<div className="hidden overflow-hidden rounded-lg border border-line bg-white md:block">
									<div className="overflow-x-auto">
										<table className="w-full border-collapse text-left text-xs">
											<thead>
												<tr className="border-b border-line bg-paper text-muted">
													<th className="px-4 py-2.5 font-semibold">
														任务名称
													</th>
													<th className="px-3 py-2.5 font-semibold">
														起止时间
													</th>
													<th className="px-3 py-2.5 font-semibold">
														完成状态
													</th>
													<th className="px-3 py-2.5 font-semibold">
														到期提醒
													</th>
													<th className="w-40 px-3 py-2.5 font-semibold">
														进度
													</th>
													<th className="px-4 py-2.5 text-right font-semibold">
														操作
													</th>
												</tr>
											</thead>
											<tbody className="divide-y divide-line">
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
													const st =
														STATUS_BADGE[getTaskCompletionState(t)];
													const al = computeTaskAlert(
														t,
														project?.warn_days_before,
														project?.urgent_days_before,
													);
													return (
														<tr
															key={t.id}
															onClick={() => setActiveTaskId(t.id)}
															className="cursor-pointer transition-colors hover:bg-paper"
														>
															<td className="px-4 py-3 font-medium text-foreground">
																<div className="flex items-center gap-1.5">
																	<span>
																		{getIssueDisplayTitle(t)}
																	</span>
																	{t.created_by_role ===
																		"member" && (
																		<span className="rounded bg-paper-2 px-1.5 text-[11px] font-normal text-muted">
																			自建
																		</span>
																	)}
																</div>
															</td>
															<td className="num px-3 py-3 whitespace-nowrap text-muted">
																{extractISODate(t.start_at) || "—"}{" "}
																~ {extractISODate(t.due_at) || "—"}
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
																				: al.level ===
																						"completed"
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
																			style={{
																				width: `${pct}%`,
																			}}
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
									projectWarnDays={project?.warn_days_before}
									projectUrgentDays={project?.urgent_days_before}
									activeTaskId={activeTaskId}
									onSelectTask={(t) => setActiveTaskId(t.id)}
								/>
							</div>
						)}
					</>
				)}

				{/* 项目整改标签页 */}
				{tab === "rectifications" && (
					<div className="space-y-4">
						{rectLoading && (
							<div className="rounded-lg border border-line bg-white py-12 text-center text-xs text-muted">
								正在加载项目验收整改单…
							</div>
						)}
						{!rectLoading && rectForms.length === 0 && (
							<div className="rounded-lg border border-line bg-white px-6 py-12 text-center">
								<ClipboardCheck className="mx-auto size-9 text-slate-300" />
								<p className="mt-2.5 text-sm font-medium text-foreground">
									当前项目暂无需要您处理的整改表单
								</p>
								<p className="mt-1 text-xs text-muted">
									管理员在项目中发布验收整改单并指派给您后，会直接出现在这里，无需输入口令即可在线填报。
								</p>
							</div>
						)}

						{rectForms.map((rf) => {
							const doneCnt = rf.issues.filter(
								(it) => it.status === "rectified",
							).length;
							const totalCnt = rf.issues.length;
							return (
								<section
									key={rf.form.id}
									className="overflow-hidden rounded-lg border border-line bg-white"
								>
									<div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper px-4 py-3">
										<div className="min-w-0">
											<div className="flex flex-wrap items-center gap-2">
												<h2 className="text-sm font-semibold text-foreground">
													{rf.form.title}
												</h2>
												<span className="num rounded bg-white px-2 py-0.5 text-[11px] font-medium text-muted ring-1 ring-line">
													已完成 {doneCnt}/{totalCnt}
												</span>
											</div>
											{rf.form.description && (
												<p className="mt-1 text-xs text-muted">
													{rf.form.description}
												</p>
											)}
										</div>
									</div>

									{rf.issues.length === 0 ? (
										<div className="px-4 py-6 text-center text-xs text-muted">
											该整改表单中暂无指派给您的问题项
										</div>
									) : (
										<div className="divide-y divide-line">
											{rf.issues.map((iss) => {
												const needsAction =
													iss.status === "pending" ||
													iss.status === "rejected" ||
													iss.status === "partial";
												return (
													<div
														key={iss.id}
														className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
													>
														<div className="min-w-0 flex-1 space-y-2">
															<div className="flex flex-wrap items-center gap-2">
																<IssueStatusBadge
																	status={iss.status}
																/>
																<h3 className="text-sm font-medium text-foreground">
																	{getIssueDisplayTitle(iss)}
																</h3>
															</div>
															{iss.title.trim() &&
																iss.description.trim() && (
																	<p className="text-xs leading-relaxed whitespace-pre-wrap text-muted">
																		{iss.description}
																	</p>
																)}
															{iss.status === "rejected" &&
																iss.rectification
																	?.rejected_reason && (
																	<div className="flex items-start gap-1.5 rounded-md border border-rose-200 bg-st-rej-soft px-3 py-2 text-xs text-st-rej-fg">
																		<AlertCircle className="mt-0.5 size-3.5 shrink-0" />
																		<span>
																			驳回原因：
																			{
																				iss.rectification
																					.rejected_reason
																			}
																		</span>
																	</div>
																)}
															{iss.original_photos.length > 0 && (
																<div className="flex flex-wrap gap-2 pt-0.5">
																	{iss.original_photos.map(
																		(ph) => (
																			<a
																				key={ph.media_id}
																				href={ph.full_url}
																				target="_blank"
																				rel="noreferrer"
																				className="block size-14 overflow-hidden rounded-md border border-line bg-paper"
																			>
																				<img
																					src={
																						ph.thumb_url
																					}
																					alt="现场问题照片"
																					className="size-full object-cover"
																				/>
																			</a>
																		),
																	)}
																</div>
															)}
															{iss.due_at && (
																<div className="num text-[11.5px] text-muted">
																	整改期限：
																	{extractISODate(iss.due_at)}
																</div>
															)}
														</div>

														<div className="flex shrink-0 items-center sm:pt-0.5">
															<button
																type="button"
																onClick={() =>
																	setActiveRectTarget({
																		form: rf.form,
																		issue: iss,
																	})
																}
																className={cn(
																	"h-9 w-full rounded-md px-3.5 text-xs font-medium transition-colors sm:w-auto",
																	needsAction
																		? "bg-brand text-white hover:bg-brand-deep"
																		: "border border-line bg-white text-ink-2 hover:bg-paper",
																)}
															>
																{iss.status === "rectified"
																	? "查看 / 补充"
																	: iss.status === "rejected"
																		? "重新整改"
																		: "填报整改"}
															</button>
														</div>
													</div>
												);
											})}
										</div>
									)}
								</section>
							);
						})}
					</div>
				)}
			</ScrollArea>

			<TaskProgressDrawer
				task={activeTask}
				open={Boolean(activeTask)}
				onClose={closeTaskDrawer}
				viewerRole="member"
				uploadUrl={uploadUrl}
				logs={logs}
				logsLoading={logsLoading}
				submittingProgress={submitProgress.isPending}
				onEdit={(t) => setEditingTask(t)}
				onDelete={async (t) => {
					await deleteSelfTask.mutateAsync(t.id);
					closeTaskDrawer();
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

			<MemberRectificationSheet
				target={activeRectTarget}
				onClose={() => setActiveRectTarget(null)}
				submitting={submitRect.isPending}
				onSubmit={async (payload) => {
					await submitRect.mutateAsync(payload);
					toast.success("整改反馈已提交，等待管理员复核");
					setActiveRectTarget(null);
				}}
			/>
		</div>
	);
}

/** 成员端在线整改填报侧滑抽屉 */
function MemberRectificationSheet({
	target,
	onClose,
	submitting,
	onSubmit,
}: {
	target: { form: FormDTO; issue: IssueDTO } | null;
	onClose: () => void;
	submitting: boolean;
	onSubmit: (payload: {
		rectFormId: string;
		issueId: string;
		status: "partial" | "rectified";
		note: string;
		photo_ids: string[];
	}) => Promise<void>;
}) {
	const [status, setStatus] = useState<"rectified" | "partial">("rectified");
	const [note, setNote] = useState("");
	const [photos, setPhotos] = useState<UploadedPhotoItem[]>([]);

	useEffect(() => {
		if (!target) return;
		const { issue } = target;
		setStatus(issue.status === "partial" ? "partial" : "rectified");
		setNote(issue.rectification?.note ?? "");
		setPhotos(
			(issue.rectification?.photos ?? []).map((p) => ({
				localId: p.media_id,
				mediaId: p.media_id,
				thumbUrl: p.thumb_url,
				fullUrl: p.full_url,
				status: "done",
				progress: 100,
			})),
		);
	}, [target]);

	if (!target) return null;

	const { form, issue } = target;
	const uploading = photos.some((p) => p.status === "uploading");
	const donePhotoIds = photos
		.filter((p) => p.status === "done" && p.mediaId)
		.map((p) => p.mediaId as string);

	const handleSubmit = async () => {
		if (uploading) {
			toast.error("照片仍在上传中，请稍候");
			return;
		}
		if (form.require_rectification_note && !note.trim()) {
			toast.error("该整改单要求必须填写整改说明");
			return;
		}
		if (donePhotoIds.length === 0 && !note.trim()) {
			toast.error("请至少上传一张整改后照片或填写整改说明");
			return;
		}
		try {
			await onSubmit({
				rectFormId: form.id,
				issueId: issue.id,
				status,
				note: note.trim(),
				photo_ids: donePhotoIds,
			});
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "提交整改失败");
		}
	};

	return (
		<Sheet
			open={Boolean(target)}
			onClose={onClose}
			side="right"
			width={520}
			ariaLabel="在线填报整改"
		>
			<div className="flex h-full flex-col bg-white">
				<div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
					<div className="min-w-0">
						<div className="truncate text-sm font-semibold text-foreground">
							在线填报整改
						</div>
						<div className="truncate text-[11.5px] text-muted">{form.title}</div>
					</div>
					<button
						type="button"
						onClick={onClose}
						aria-label="关闭抽屉"
						className="flex size-8 items-center justify-center rounded-md text-muted hover:bg-paper hover:text-foreground"
					>
						<X className="size-4" />
					</button>
				</div>

				<ScrollArea className="flex-1" viewportClassName="p-5 space-y-5">
					<div className="rounded-lg border border-line bg-paper p-3.5">
						<div className="flex items-center justify-between gap-2">
							<span className="text-[11.5px] font-medium text-muted">待整改问题</span>
							<IssueStatusBadge status={issue.status} />
						</div>
						<h3 className="mt-1.5 text-sm font-semibold text-foreground">
							{getIssueDisplayTitle(issue)}
						</h3>
						{issue.title.trim() && issue.description.trim() && (
							<p className="mt-1 text-xs leading-relaxed whitespace-pre-wrap text-muted">
								{issue.description}
							</p>
						)}
						{issue.original_photos.length > 0 && (
							<div className="mt-3 flex flex-wrap gap-2">
								{issue.original_photos.map((ph) => (
									<a
										key={ph.media_id}
										href={ph.full_url}
										target="_blank"
										rel="noreferrer"
										className="block size-16 overflow-hidden rounded-md border border-line bg-white"
									>
										<img
											src={ph.thumb_url}
											alt="现场原图"
											className="size-full object-cover"
										/>
									</a>
								))}
							</div>
						)}
					</div>

					{issue.status === "rejected" && issue.rectification?.rejected_reason && (
						<div className="rounded-lg border border-rose-200 bg-st-rej-soft p-3 text-xs text-st-rej-fg">
							<div className="font-semibold">管理员驳回原因</div>
							<p className="mt-1">{issue.rectification.rejected_reason}</p>
						</div>
					)}

					<div className="space-y-2">
						<div className="text-xs font-semibold text-foreground">整改完成状态</div>
						<div className="grid grid-cols-2 gap-2">
							{(
								[
									{
										value: "rectified",
										label: "完全整改",
										desc: "问题已彻底闭环",
									},
									{ value: "partial", label: "部分整改", desc: "阶段性推进中" },
								] as const
							).map((opt) => (
								<button
									key={opt.value}
									type="button"
									onClick={() => setStatus(opt.value)}
									className={cn(
										"rounded-lg border p-3 text-left transition-colors",
										status === opt.value
											? "border-brand bg-brand-soft"
											: "border-line bg-white hover:bg-paper",
									)}
								>
									<div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
										<CheckCircle2
											className={cn(
												"size-3.5",
												status === opt.value
													? "text-brand"
													: "text-slate-300",
											)}
										/>
										{opt.label}
									</div>
									<div className="mt-0.5 text-[11px] text-muted">{opt.desc}</div>
								</button>
							))}
						</div>
					</div>

					<div className="space-y-2">
						<div className="text-xs font-semibold text-foreground">整改后现场照片</div>
						<MobilePhotoUploader
							uploadUrl={`/api/v1/me/rectifications/${form.id}/media`}
							value={photos}
							onChange={setPhotos}
							maxCount={form.max_photos_per_field || 6}
						/>
					</div>

					<div className="space-y-1.5">
						<label className="block text-xs font-semibold text-foreground">
							整改说明
							{form.require_rectification_note && (
								<span className="ml-1 text-st-rej-fg">*必填</span>
							)}
						</label>
						<textarea
							value={note}
							onChange={(e) => setNote(e.target.value)}
							rows={3}
							placeholder="填写采取的整改措施、验收结果或现场补充说明…"
							className="w-full rounded-md border border-line bg-white p-3 text-xs outline-none focus:border-brand"
						/>
					</div>
				</ScrollArea>

				<div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-paper px-5 py-3">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-md border border-line bg-white px-4 text-xs font-medium text-ink-2 hover:bg-paper-2"
					>
						取消
					</button>
					<button
						type="button"
						disabled={submitting || uploading}
						onClick={() => void handleSubmit()}
						className="h-9 rounded-md bg-brand px-4 text-xs font-medium text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "提交中…" : "提交整改反馈"}
					</button>
				</div>
			</div>
		</Sheet>
	);
}

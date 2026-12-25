import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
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
	useCreateMyTasksDirect,
	useDeleteMyAnySelfTask,
	useMyWorkspace,
	useSubmitMyAnyRectification,
	useSubmitMyAnyTaskProgress,
	useUpdateMyAnySelfTask,
} from "@features/projects/api/members-api";
import { useMyTaskLogs } from "@features/projects/api/projects-api";
import {
	MultiTaskComposerSheet,
	type MultiTaskOutputItem,
} from "@features/projects/ui/MultiTaskComposerSheet";
import { ProjectGanttChart } from "@features/projects/ui/ProjectGanttChart";
import { EditSingleTaskModal } from "@features/projects/ui/ProjectModals";
import { TaskProgressDrawer } from "@features/projects/ui/TaskProgressDrawer";
import { cn } from "@shared/lib/cn";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { PageSkeleton } from "@shared/ui/Loading";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import { createFileRoute } from "@tanstack/react-router";
import {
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

export const Route = createFileRoute("/my/")({
	component: MyUnifiedDashboardPage,
});

const STATUS_BADGE = {
	pending: ["未开始", "bg-slate-100 text-slate-600"],
	in_progress: ["进行中", "bg-brand-soft text-brand-deep"],
	completed: ["已完成", "bg-st-ok-soft text-st-ok-fg"],
	rejected: ["已驳回", "bg-st-rej-soft text-st-rej-fg"],
} as const;

const RECT_BADGE = {
	pending: ["待整改", "bg-slate-100 text-slate-600"],
	partial: ["部分整改", "bg-amber-50 text-amber-700"],
	rectified: ["已整改", "bg-st-ok-soft text-st-ok-fg"],
	rejected: ["已驳回", "bg-st-rej-soft text-st-rej-fg"],
} as const;

/**
 * 普通用户一体化个人看板（无侧边栏）：
 * - 顶部 4 项核心指标卡：参与任务数、进行中/待办、超期/预警/驳回、个人平均进度；
 * - 3 个清晰标签页：任务清单 / 甘特图 / 工作整改；
 * - 支持直接给自己添加任务（零前置条件）、填报进度百分比与现场照片、自建任务编辑/删除，以及在线提交工作整改。
 */
function MyUnifiedDashboardPage() {
	const { data: me } = useMe();
	const { data: workspace, isLoading } = useMyWorkspace();

	const createMyTasks = useCreateMyTasksDirect();
	const submitProgress = useSubmitMyAnyTaskProgress();
	const updateSelfTask = useUpdateMyAnySelfTask();
	const deleteSelfTask = useDeleteMyAnySelfTask();
	const submitRect = useSubmitMyAnyRectification();

	const [activeTab, setActiveTab] = useState<"tasks" | "gantt" | "rectifications">("tasks");
	const [statusFilter, setStatusFilter] = useState<TaskCompletionFilter>("all");
	const [search, setSearch] = useState("");

	const [composerOpen, setComposerOpen] = useState(false);
	const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
	const [editingTask, setEditingTask] = useState<IssueDTO | null>(null);
	const [deleteTaskTarget, setDeleteTaskTarget] = useState<IssueDTO | null>(null);
	const [rectDrawer, setRectDrawer] = useState<{
		rectFormId: string;
		formTitle: string;
		maxPhotos: number;
		requireNote: boolean;
		issue: IssueDTO;
	} | null>(null);

	const tasks = workspace?.tasks ?? [];
	const rectifications = workspace?.rectifications ?? [];
	const defaultFormId = workspace?.default_form_id ?? "";

	const activeTask = useMemo(
		() => (activeTaskId ? (tasks.find((t) => t.id === activeTaskId) ?? null) : null),
		[tasks, activeTaskId],
	);

	const { data: logs = [], isLoading: logsLoading } = useMyTaskLogs(
		activeTask?.form_id ?? "",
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

	const rectPendingCount = useMemo(
		() =>
			rectifications.reduce(
				(sum, rf) => sum + rf.issues.filter((i) => i.status !== "rectified").length,
				0,
			),
		[rectifications],
	);

	const filteredTasks = useMemo(() => {
		const kw = search.trim().toLowerCase();
		return tasks.filter((t) => {
			if (statusFilter !== "all" && getTaskCompletionState(t) !== statusFilter) return false;
			if (kw) {
				const hit = [t.title, t.description].some((s) => s.toLowerCase().includes(kw));
				if (!hit) return false;
			}
			return true;
		});
	}, [tasks, statusFilter, search]);

	const avg = computeAverageProgress(tasks);
	const activeTodoCount = counts.pending + counts.in_progress + counts.rejected;

	if (isLoading && !workspace) {
		return <PageSkeleton variant="workspace" label="正在加载个人看板" />;
	}

	const handleCreateSelfTasks = async (items: MultiTaskOutputItem[]) => {
		try {
			const res = await createMyTasks.mutateAsync(
				items.map((it) => ({
					title: it.title,
					description: it.description,
					photo_ids: it.photo_ids,
					start_at: it.start_at,
					due_at: it.due_at,
				})),
			);
			toast.success(`已添加 ${res.created_count} 条个人任务`);
			setComposerOpen(false);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "添加任务失败");
			throw err;
		}
	};

	const tabs = [
		{
			key: "tasks" as const,
			label: "任务清单",
			icon: <ListTodo className="size-4" />,
			badge: tasks.length,
		},
		{
			key: "gantt" as const,
			label: "甘特图",
			icon: <GanttChartSquare className="size-4" />,
			badge: tasks.length,
		},
		{
			key: "rectifications" as const,
			label: "工作整改",
			icon: <ClipboardCheck className="size-4" />,
			badge: rectPendingCount > 0 ? rectPendingCount : rectifications.length,
			highlight: rectPendingCount > 0,
		},
	];

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-paper">
			{/* 顶部摘要、4 项核心 KPI 与 3 个主标签页 */}
			<section className="shrink-0 border-b border-line bg-white">
				<div className="mx-auto max-w-[1320px] px-4 pt-4 md:px-7">
					<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
						<div className="min-w-0">
							<h1 className="font-display text-[20px] font-semibold text-foreground md:text-[22px]">
								{me?.display_name
									? `${me.display_name} 的个人看板`
									: "我的工作看板"}
							</h1>
							<p className="mt-0.5 text-xs text-muted">
								集中查看并推进您的全部任务排期与验收整改，点击任意任务即可填报完成进度。
							</p>
						</div>

						<button
							type="button"
							onClick={() => setComposerOpen(true)}
							className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-deep"
						>
							<Plus className="size-4" />
							<span>给自己添加任务</span>
						</button>
					</div>

					{/* 4 项个人核心指标卡 */}
					<div className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-3">
							<div className="text-[11px] font-medium text-muted">参与任务数</div>
							<div className="mt-1 flex items-baseline gap-2">
								<span className="num text-2xl font-bold text-foreground">
									{counts.all}
								</span>
								<span className="num text-[11px] text-st-ok-fg">
									已完成 {counts.completed}
								</span>
							</div>
						</div>
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-3">
							<div className="text-[11px] font-medium text-muted">进行中 / 待办</div>
							<div className="mt-1 flex items-baseline gap-2">
								<span className="num text-2xl font-bold text-foreground">
									{activeTodoCount}
								</span>
								<span className="num text-[11px] text-muted">
									未开始 {counts.pending}
								</span>
							</div>
						</div>
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-3">
							<div className="text-[11px] font-medium text-muted">
								超期 / 预警 / 驳回
							</div>
							<div
								className={cn(
									"num mt-1 text-2xl font-bold",
									riskCount > 0 ? "text-st-rej" : "text-foreground",
								)}
							>
								{riskCount}
							</div>
						</div>
						<div className="rounded-xl border border-line bg-paper/70 px-3.5 py-3">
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

					{/* 3 个核心标签页 */}
					<nav
						aria-label="个人看板视图切换"
						className="-mb-px mt-3 flex gap-1 overflow-x-auto pb-0.5"
					>
						{tabs.map((t) => {
							const on = activeTab === t.key;
							return (
								<button
									key={t.key}
									type="button"
									onClick={() => setActiveTab(t.key)}
									className={cn(
										"inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors sm:text-[13px]",
										on
											? "border-brand text-brand"
											: "border-transparent text-muted hover:text-foreground",
									)}
								>
									{t.icon}
									<span>{t.label}</span>
									<span
										className={cn(
											"num rounded-full px-1.5 py-0.5 text-[10.5px]",
											t.highlight
												? "bg-amber-100 text-amber-800"
												: on
													? "bg-brand-soft text-brand-deep"
													: "bg-slate-100 text-slate-600",
										)}
									>
										{t.badge}
									</span>
								</button>
							);
						})}
					</nav>
				</div>
			</section>

			{/* 主内容区 */}
			<ScrollArea
				className="flex-1"
				viewportClassName="py-4 md:py-5"
				aria-label="个人工作看板内容"
			>
				<div className="mx-auto max-w-[1320px] space-y-4 px-4 md:px-7">
					{/* Tab 1: 任务清单 */}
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
											<span className="num font-bold">{counts[k]}</span>
										</button>
									))}
								</div>

								<label className="relative block sm:w-56">
									<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
									<input
										type="text"
										value={search}
										onChange={(e) => setSearch(e.target.value)}
										placeholder="搜索任务标题或说明…"
										className="h-9 w-full rounded-lg border border-line bg-white pr-3 pl-8 text-xs outline-none focus:border-brand"
									/>
								</label>
							</div>

							{filteredTasks.length === 0 ? (
								<div className="rounded-2xl border border-dashed border-line bg-white px-6 py-14 text-center">
									<p className="text-sm font-medium text-foreground">
										{tasks.length === 0
											? "当前暂无任务"
											: "没有符合筛选条件的任务"}
									</p>
									<p className="mt-1 text-xs text-muted">
										您可以点击右上角「给自己添加任务」制定工作计划，或等待管理员指派。
									</p>
								</div>
							) : (
								<>
									{/* 桌面端任务表格 */}
									<div className="hidden overflow-hidden rounded-2xl border border-line bg-white md:block">
										<table className="w-full text-left text-xs">
											<thead className="border-b border-line bg-paper/70 text-[11px] font-semibold text-muted">
												<tr>
													<th className="px-4 py-2.5">任务名称</th>
													<th className="px-3 py-2.5">来源</th>
													<th className="px-3 py-2.5">计划排期</th>
													<th className="px-3 py-2.5">完成进度</th>
													<th className="px-3 py-2.5">状态</th>
													<th className="px-4 py-2.5 text-right">操作</th>
												</tr>
											</thead>
											<tbody className="divide-y divide-line">
												{filteredTasks.map((t) => {
													const pct = getTaskProgressPct(t);
													const st = getTaskCompletionState(t);
													const [stLabel, stCls] = STATUS_BADGE[st];
													const al = computeTaskAlert(t);
													return (
														<tr
															key={t.id}
															className="transition-colors hover:bg-paper/60"
														>
															<td className="max-w-[380px] px-4 py-3">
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
															<td className="px-3 py-3 whitespace-nowrap">
																<span
																	className={cn(
																		"rounded px-1.5 py-0.5 text-[10.5px] font-medium",
																		t.created_by_role ===
																			"member"
																			? "bg-indigo-50 text-indigo-700"
																			: "bg-slate-100 text-slate-600",
																	)}
																>
																	{t.created_by_role === "member"
																		? "自建"
																		: "管理员指派"}
																</span>
															</td>
															<td className="num px-3 py-3 whitespace-nowrap text-muted">
																{extractISODate(t.start_at) || "—"}{" "}
																~ {extractISODate(t.due_at) || "—"}
																{(al.level === "overdue" ||
																	al.level === "red") && (
																	<span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
																		{al.label}
																	</span>
																)}
															</td>
															<td className="px-3 py-3">
																<div className="flex items-center gap-2">
																	<div className="h-1.5 w-24 overflow-hidden rounded-full bg-mist">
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
															<td className="px-3 py-3">
																<span
																	className={cn(
																		"inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
																		stCls,
																	)}
																>
																	{stLabel}
																</span>
															</td>
															<td className="px-4 py-3 text-right">
																<button
																	type="button"
																	onClick={() =>
																		setActiveTaskId(t.id)
																	}
																	className="rounded-lg bg-brand-soft px-2.5 py-1 text-[11.5px] font-semibold text-brand-deep hover:bg-indigo-100"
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

									{/* 移动端任务卡片 */}
									<div className="space-y-2.5 md:hidden">
										{filteredTasks.map((t) => {
											const pct = getTaskProgressPct(t);
											const st = getTaskCompletionState(t);
											const [stLabel, stCls] = STATUS_BADGE[st];
											const al = computeTaskAlert(t);
											return (
												<button
													key={t.id}
													type="button"
													onClick={() => setActiveTaskId(t.id)}
													className="block w-full rounded-xl border border-line bg-white p-3.5 text-left transition active:bg-paper"
												>
													<div className="flex items-start justify-between gap-2">
														<span className="min-w-0 flex-1 text-sm font-semibold text-foreground">
															{getIssueDisplayTitle(t)}
														</span>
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
														<span className="inline-flex items-center gap-1">
															<Calendar className="size-3" />
															<span className="num">
																截止{" "}
																{extractISODate(t.due_at) || "未设"}
															</span>
														</span>
														{t.created_by_role === "member" && (
															<span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
																自建
															</span>
														)}
														{(al.level === "overdue" ||
															al.level === "red") && (
															<span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
																{al.label}
															</span>
														)}
													</div>
													<div className="mt-2.5 flex items-center gap-2.5">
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
													</div>
												</button>
											);
										})}
									</div>
								</>
							)}
						</div>
					)}

					{/* Tab 2: 个人甘特图 */}
					{activeTab === "gantt" && (
						<div className="space-y-2.5">
							<p className="text-xs text-muted">
								点击任意任务进度条即可打开详情抽屉填报完成百分比与现场照片。
							</p>
							<ProjectGanttChart
								tasks={tasks}
								groupByMember={false}
								activeTaskId={activeTaskId}
								onSelectTask={(t) => setActiveTaskId(t.id)}
							/>
						</div>
					)}

					{/* Tab 3: 工作整改 */}
					{activeTab === "rectifications" && (
						<div className="space-y-3">
							{rectifications.length === 0 ? (
								<div className="rounded-2xl border border-dashed border-line bg-white px-6 py-14 text-center">
									<CheckCircle2 className="mx-auto size-8 text-emerald-500" />
									<p className="mt-2 text-sm font-medium text-foreground">
										当前暂无需要您处理的整改表单
									</p>
									<p className="mt-1 text-xs text-muted">
										管理员发布验收整改单并指派给您后，将自动汇总显示在这里，无需口令即可在线填报。
									</p>
								</div>
							) : (
								rectifications.map((entry) => {
									const doneCount = entry.issues.filter(
										(i) => i.status === "rectified",
									).length;
									const canSubmit = entry.form.status === "open";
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
													<FormStatusBadge status={entry.form.status} />
												</div>
												<span className="num text-xs font-medium text-muted">
													已完成 {doneCount} / {entry.issues.length}
												</span>
											</div>

											{entry.issues.length === 0 ? (
												<div className="px-4 py-6 text-xs text-muted">
													本整改单下暂无指派给您的问题项
												</div>
											) : (
												<div className="divide-y divide-line">
													{entry.issues.map((iss) => {
														const [lbl, cls] = RECT_BADGE[iss.status];
														return (
															<div
																key={iss.id}
																className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
															>
																<div className="min-w-0 flex-1 space-y-1">
																	<div className="flex flex-wrap items-center gap-2">
																		<span
																			className={cn(
																				"rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
																				cls,
																			)}
																		>
																			{lbl}
																		</span>
																		<span className="text-sm font-semibold text-foreground">
																			{getIssueDisplayTitle(
																				iss,
																			)}
																		</span>
																	</div>
																	{iss.description &&
																		iss.title && (
																			<p className="text-xs text-muted">
																				{iss.description}
																			</p>
																		)}
																	{iss.status === "rejected" &&
																		iss.rectification
																			?.rejected_reason && (
																			<div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
																				驳回原因：
																				{
																					iss
																						.rectification
																						.rejected_reason
																				}
																			</div>
																		)}
																	{iss.rectification?.note && (
																		<p className="text-xs text-slate-600">
																			上次反馈：
																			{iss.rectification.note}
																		</p>
																	)}
																	{iss.original_photos.length >
																		0 && (
																		<div className="flex flex-wrap gap-1.5 pt-1">
																			{iss.original_photos.map(
																				(p) => (
																					<img
																						key={
																							p.media_id
																						}
																						src={
																							p.thumb_url ||
																							p.full_url
																						}
																						alt="现场原图"
																						className="size-12 rounded-lg border border-line object-cover"
																					/>
																				),
																			)}
																		</div>
																	)}
																</div>

																<div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
																	<span className="num text-[11px] text-muted">
																		期限{" "}
																		{extractISODate(
																			iss.due_at,
																		) || "不限"}
																	</span>
																	{canSubmit && (
																		<button
																			type="button"
																			onClick={() =>
																				setRectDrawer({
																					rectFormId:
																						entry.form
																							.id,
																					formTitle:
																						entry.form
																							.title,
																					maxPhotos:
																						entry.form
																							.max_photos_per_field ||
																						6,
																					requireNote:
																						entry.form
																							.require_rectification_note,
																					issue: iss,
																				})
																			}
																			className="inline-flex h-8 items-center rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-deep"
																		>
																			{iss.status ===
																			"rectified"
																				? "更新整改"
																				: "提交整改"}
																		</button>
																	)}
																</div>
															</div>
														);
													})}
												</div>
											)}
										</div>
									);
								})
							)}
						</div>
					)}
				</div>
			</ScrollArea>

			{/* 给自己添加任务抽屉（零前置条件） */}
			<MultiTaskComposerSheet
				open={composerOpen}
				onClose={() => setComposerOpen(false)}
				mode="member"
				uploadUrl={defaultFormId ? `/api/v1/me/projects/${defaultFormId}/media` : ""}
				memberDisplayName={me?.display_name ?? "本人"}
				submitting={createMyTasks.isPending}
				onSubmit={handleCreateSelfTasks}
			/>

			{/* 任务详情与进度填报抽屉 */}
			<TaskProgressDrawer
				task={activeTask}
				open={Boolean(activeTask)}
				onClose={() => setActiveTaskId(null)}
				viewerRole="member"
				uploadUrl={activeTask ? `/api/v1/me/projects/${activeTask.form_id}/media` : ""}
				logs={logs}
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
					toast.success(`进度已更新至 ${pct}%`);
				}}
				onEdit={(t) => setEditingTask(t)}
				onDelete={(t) => setDeleteTaskTarget(t)}
			/>

			<ConfirmDialog
				open={Boolean(deleteTaskTarget)}
				onClose={() => setDeleteTaskTarget(null)}
				title="确认删除自建任务"
				description="删除后该任务及其进度记录将被永久移除。"
				body={
					deleteTaskTarget
						? `确定删除自建任务「${getIssueDisplayTitle(deleteTaskTarget)}」吗？`
						: undefined
				}
				pending={deleteSelfTask.isPending}
				onConfirm={async () => {
					if (!deleteTaskTarget) return;
					const target = deleteTaskTarget;
					try {
						await deleteSelfTask.mutateAsync({
							formId: target.form_id,
							issueId: target.id,
						});
						setDeleteTaskTarget(null);
						if (activeTaskId === target.id) setActiveTaskId(null);
						toast.success("已删除任务");
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "删除失败");
					}
				}}
			/>

			{/* 编辑本人自建任务弹窗 */}
			<EditSingleTaskModal
				open={Boolean(editingTask)}
				onClose={() => setEditingTask(null)}
				task={editingTask}
				mode="member"
				uploadUrl={editingTask ? `/api/v1/me/projects/${editingTask.form_id}/media` : ""}
				submitting={updateSelfTask.isPending}
				onSave={async (payload) => {
					if (!editingTask) return;
					await updateSelfTask.mutateAsync({
						formId: editingTask.form_id,
						issueId: editingTask.id,
						title: payload.title,
						description: payload.description,
						photo_ids: payload.photo_ids,
						start_at: payload.start_at,
						due_at: payload.due_at,
					});
					toast.success("任务已更新");
					setEditingTask(null);
				}}
			/>

			{/* 在线提交工作整改抽屉 */}
			<MemberRectificationSubmitSheet
				target={rectDrawer}
				onClose={() => setRectDrawer(null)}
				submitting={submitRect.isPending}
				onSubmit={async (status, note, photoIds) => {
					if (!rectDrawer) return;
					await submitRect.mutateAsync({
						rectFormId: rectDrawer.rectFormId,
						issueId: rectDrawer.issue.id,
						status,
						note,
						photo_ids: photoIds,
					});
					toast.success(status === "rectified" ? "已提交完全整改" : "已保存部分整改进展");
					setRectDrawer(null);
				}}
			/>
		</div>
	);
}

function MemberRectificationSubmitSheet({
	target,
	onClose,
	submitting,
	onSubmit,
}: {
	target: {
		rectFormId: string;
		formTitle: string;
		maxPhotos: number;
		requireNote: boolean;
		issue: IssueDTO;
	} | null;
	onClose: () => void;
	submitting: boolean;
	onSubmit: (status: "partial" | "rectified", note: string, photoIds: string[]) => Promise<void>;
}) {
	const [status, setStatus] = useState<"rectified" | "partial">("rectified");
	const [note, setNote] = useState("");
	const [photos, setPhotos] = useState<UploadedPhotoItem[]>([]);

	useEffect(() => {
		if (!target) return;
		setStatus(target.issue.status === "partial" ? "partial" : "rectified");
		setNote(target.issue.rectification?.note ?? "");
		setPhotos(
			(target.issue.rectification?.photos ?? []).map((p) => ({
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

	const handleSubmit = async () => {
		const doneMediaIds = photos
			.filter((p) => p.status === "done" && p.mediaId)
			.map((p) => p.mediaId as string);
		if (photos.some((p) => p.status === "uploading")) {
			toast.error("仍有照片正在上传，请稍候");
			return;
		}
		if (status === "rectified" && doneMediaIds.length === 0) {
			toast.error("提交「完全整改」至少需要上传 1 张整改后照片");
			return;
		}
		if (target.requireNote && !note.trim()) {
			toast.error("请填写整改情况说明");
			return;
		}
		try {
			await onSubmit(status, note.trim(), doneMediaIds);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "提交整改失败");
		}
	};

	return (
		<Sheet
			open={Boolean(target)}
			onClose={onClose}
			ariaLabel="提交整改反馈"
			side="right"
			width={460}
			className="p-0"
		>
			<div className="flex h-full flex-col">
				<div className="flex items-start justify-between gap-2 border-b border-line px-5 py-4">
					<div className="min-w-0">
						<div className="text-[11px] font-medium text-muted">{target.formTitle}</div>
						<h3 className="mt-0.5 truncate font-display text-base font-semibold text-foreground">
							{getIssueDisplayTitle(target.issue)}
						</h3>
					</div>
					<button
						type="button"
						onClick={onClose}
						aria-label="关闭"
						className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line text-muted hover:bg-paper"
					>
						<X className="size-4" />
					</button>
				</div>

				<div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
					<div className="space-y-1.5">
						<span className="font-semibold text-foreground">整改状态</span>
						<div className="grid grid-cols-2 gap-2">
							{(
								[
									["rectified", "已完成整改", "需上传整改后现场照片"],
									["partial", "仍在整改中", "可先上报阶段进展与说明"],
								] as const
							).map(([val, lbl, hint]) => (
								<button
									key={val}
									type="button"
									onClick={() => setStatus(val)}
									className={cn(
										"rounded-xl border p-3 text-left transition-colors",
										status === val
											? "border-brand bg-brand-soft/60 text-brand-deep"
											: "border-line bg-white text-foreground hover:bg-paper",
									)}
								>
									<div className="font-semibold">{lbl}</div>
									<div className="mt-0.5 text-[11px] text-muted">{hint}</div>
								</button>
							))}
						</div>
					</div>

					<label className="block space-y-1.5">
						<span className="font-semibold text-foreground">
							整改说明 {target.requireNote ? "*" : "（选填）"}
						</span>
						<textarea
							rows={4}
							value={note}
							onChange={(e) => setNote(e.target.value)}
							placeholder="简述本次整改措施或当前阶段进展…"
							className="w-full rounded-xl border border-line bg-white p-3 text-xs outline-none focus:border-brand"
						/>
					</label>

					<div className="space-y-1.5">
						<span className="font-semibold text-foreground">
							整改后现场照片（最多 {target.maxPhotos} 张）
						</span>
						<MobilePhotoUploader
							uploadUrl={`/api/v1/me/rectifications/${target.rectFormId}/media`}
							value={photos}
							onChange={setPhotos}
							maxCount={target.maxPhotos}
						/>
					</div>
				</div>

				<div className="flex justify-end gap-2 border-t border-line bg-paper px-5 py-3.5">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-lg border border-line bg-white px-4 text-xs font-medium text-foreground hover:bg-paper"
					>
						取消
					</button>
					<button
						type="button"
						disabled={submitting}
						onClick={() => void handleSubmit()}
						className="h-9 rounded-lg bg-brand px-5 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "提交中…" : "提交整改反馈"}
					</button>
				</div>
			</div>
		</Sheet>
	);
}

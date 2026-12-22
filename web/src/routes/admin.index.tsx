import type { FormSummaryDTO } from "@entities/form/model/types";
import { extractISODate } from "@entities/project/model/deadline";
import {
	useAdminForms,
	useDeleteForm,
	useUpdateFormById,
} from "@features/admin-forms/api/forms-api";
import { useMe } from "@features/auth/api/auth-api";
import {
	useAdminProjects,
	useCreateProject,
	useUpdateProjectById,
} from "@features/projects/api/projects-api";
import { ProjectFormModal } from "@features/projects/ui/ProjectModals";
import { cn } from "@shared/lib/cn";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	AlertTriangle,
	ArrowRight,
	ChevronDown,
	ClipboardCheck,
	FolderKanban,
	FolderPlus,
	Link2,
	Pencil,
	Plus,
	Search,
	Trash2,
	Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/")({
	component: AdminProjectHubPage,
});

/**
 * 管理员首页（项目总览）：
 * - 以项目为核心单元，集中呈现每个项目的任务推进进度、验收整改表单数、成员规模与告警状态；
 * - 当前管理员可对自己创建的项目（及超管对全部项目）直接执行修改与删除操作；
 * - 底部提供「未归属项目的历史整改表单」折叠区，支持一键归属到指定项目，确保历史数据平滑兼容。
 */
function AdminProjectHubPage() {
	const navigate = useNavigate();
	const { data: me } = useMe();
	const { data: projects = [], isLoading: projectsLoading } = useAdminProjects("");
	const { data: allForms = [] } = useAdminForms("", "");
	const createProject = useCreateProject();
	const updateProjectById = useUpdateProjectById();
	const deleteProject = useDeleteForm();
	const updateFormById = useUpdateFormById();

	const [search, setSearch] = useState("");
	const [createOpen, setCreateOpen] = useState(false);
	const [editingProject, setEditingProject] = useState<FormSummaryDTO | null>(null);
	const [legacyOpen, setLegacyOpen] = useState(false);
	const [attachTargets, setAttachTargets] = useState<Record<string, string>>({});

	const isSuper = me?.role === "super_admin";

	// 历史未归属任何项目的整改表单（parent_project_id 为空）
	const orphanRectForms = useMemo(
		() => allForms.filter((f) => f.kind !== "project" && !f.parent_project_id),
		[allForms],
	);

	// 按项目聚合关联整改表单统计
	const rectByProject = useMemo(() => {
		const map = new Map<string, FormSummaryDTO[]>();
		for (const f of allForms) {
			if (f.kind !== "project" && f.parent_project_id) {
				const arr = map.get(f.parent_project_id) ?? [];
				arr.push(f);
				map.set(f.parent_project_id, arr);
			}
		}
		return map;
	}, [allForms]);

	const filteredProjects = useMemo(() => {
		const kw = search.trim().toLowerCase();
		if (!kw) return projects;
		return projects.filter(
			(p) => p.title.toLowerCase().includes(kw) || p.description.toLowerCase().includes(kw),
		);
	}, [projects, search]);

	const summary = useMemo(() => {
		let totalAvg = 0;
		let totalRisk = 0;
		let totalRectForms = 0;
		let totalPendingReview = 0;
		for (const p of projects) {
			totalAvg += p.average_progress ?? 0;
			totalRisk += (p.overdue_count ?? 0) + (p.red_alert_count ?? 0);
			const rects = rectByProject.get(p.id) ?? [];
			totalRectForms += p.rectification_form_count ?? rects.length;
			totalPendingReview +=
				(p.review_count ?? 0) + rects.reduce((acc, rf) => acc + rf.review_count, 0);
		}
		return {
			count: projects.length,
			avgProgress: projects.length ? Math.round(totalAvg / projects.length) : 0,
			totalRisk,
			totalRectForms,
			totalPendingReview,
		};
	}, [projects, rectByProject]);

	const handleAttachLegacy = async (formItem: FormSummaryDTO) => {
		const targetPid = attachTargets[formItem.id] || projects[0]?.id;
		if (!targetPid) {
			toast.error("请先创建至少一个项目");
			return;
		}
		try {
			await updateFormById.mutateAsync({
				formId: formItem.id,
				parent_project_id: targetPid,
			});
			const targetProj = projects.find((p) => p.id === targetPid);
			toast.success(`已将「${formItem.title}」归属至项目「${targetProj?.title ?? ""}」`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "归属失败");
		}
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-background">
			{/* 顶部标题栏 */}
			<header className="shrink-0 border-b border-border bg-white px-4 py-4 md:px-8 md:py-5">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="min-w-0">
						<div className="flex flex-wrap items-center gap-2">
							<h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
								项目总览
							</h1>
							<span className="rounded-md border border-border bg-paper px-2 py-0.5 text-[11px] font-medium text-muted">
								{isSuper ? "全系统视图" : "我的管理范围"}
							</span>
						</div>
						<p className="mt-1 text-xs text-muted">
							以项目为单元统一推进工作任务排期与项目验收整改闭环。
						</p>
					</div>

					<button
						type="button"
						onClick={() => setCreateOpen(true)}
						className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold whitespace-nowrap text-white shadow-xs transition hover:bg-brand-deep"
					>
						<Plus className="size-4" />
						新建项目
					</button>
				</div>

				{/* 核心汇总指标 */}
				<div className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
					<div className="rounded-xl border border-border bg-paper px-3.5 py-3">
						<div className="text-[11px] font-medium text-muted">管理项目数</div>
						<div className="num mt-1 text-2xl font-bold text-foreground">
							{summary.count}
						</div>
					</div>
					<div className="rounded-xl border border-border bg-paper px-3.5 py-3">
						<div className="text-[11px] font-medium text-muted">项目平均进度</div>
						<div className="num mt-1 text-2xl font-bold text-brand">
							{summary.avgProgress}%
						</div>
					</div>
					<div className="rounded-xl border border-border bg-paper px-3.5 py-3">
						<div className="text-[11px] font-medium text-muted">
							超期 / 红色预警任务
						</div>
						<div
							className={cn(
								"num mt-1 text-2xl font-bold",
								summary.totalRisk > 0 ? "text-st-rej" : "text-foreground",
							)}
						>
							{summary.totalRisk}
						</div>
					</div>
					<div className="rounded-xl border border-border bg-paper px-3.5 py-3">
						<div className="text-[11px] font-medium text-muted">关联验收整改表单</div>
						<div className="mt-1 flex items-baseline gap-2">
							<span className="num text-2xl font-bold text-foreground">
								{summary.totalRectForms}
							</span>
							{summary.totalPendingReview > 0 && (
								<Link
									to="/admin/projects/risk"
									className="text-[11px] font-semibold text-brand hover:underline"
								>
									{summary.totalPendingReview} 待复核
								</Link>
							)}
						</div>
					</div>
				</div>
			</header>

			{/* 主体滚动区 */}
			<ScrollArea
				className="flex-1"
				viewportClassName="px-4 py-4 md:px-8 md:py-5 space-y-5"
				aria-label="项目列表内容"
			>
				{/* 搜索过滤条 */}
				<div className="flex flex-wrap items-center justify-between gap-3">
					<label className="relative block w-full sm:w-72">
						<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
						<input
							type="text"
							value={search}
							onChange={(e) => setSearch(e.target.value)}
							placeholder="搜索项目名称或说明…"
							className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-xs outline-none focus:border-brand"
						/>
					</label>
					<span className="num text-xs text-muted">
						显示 {filteredProjects.length} / {projects.length} 个项目
					</span>
				</div>

				{/* 项目卡片网格 */}
				{projectsLoading ? (
					<div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
						{[1, 2, 3].map((n) => (
							<div
								key={n}
								className="h-44 rounded-xl border border-border bg-white p-4"
							>
								<div className="lg-skeleton h-5 w-2/3" />
								<div className="lg-skeleton mt-3 h-3 w-full" />
								<div className="lg-skeleton mt-6 h-2.5 w-full" />
							</div>
						))}
					</div>
				) : filteredProjects.length === 0 ? (
					<div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
						<div className="flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
							<FolderPlus className="size-5" />
						</div>
						<h2 className="mt-3 text-sm font-bold text-foreground">
							{projects.length === 0 ? "还没有管理中的项目" : "未找到匹配的项目"}
						</h2>
						<p className="mt-1 max-w-md text-xs text-muted">
							{projects.length === 0
								? "创建一个项目后，即可在项目内分解工作任务、排期甘特图并发布项目验收整改表单。"
								: "尝试更换关键词搜索，或清空筛选条件查看全部项目。"}
						</p>
						{projects.length === 0 && (
							<button
								type="button"
								onClick={() => setCreateOpen(true)}
								className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep"
							>
								<Plus className="size-4" />
								新建第一个项目
							</button>
						)}
					</div>
				) : (
					<div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
						{filteredProjects.map((p) => {
							const avg = p.average_progress ?? 0;
							const rects = rectByProject.get(p.id) ?? [];
							const rectCount = p.rectification_form_count ?? rects.length;
							const riskCount = (p.overdue_count ?? 0) + (p.red_alert_count ?? 0);
							const yellowCount = p.yellow_alert_count ?? 0;
							const rectReview = rects.reduce((n, r) => n + r.review_count, 0);

							return (
								<div
									key={p.id}
									className="group flex flex-col justify-between rounded-xl border border-border bg-white p-4 shadow-[var(--shadow-soft)] transition hover:border-indigo-300"
								>
									<div>
										<div className="flex items-start justify-between gap-2">
											<Link
												to="/admin/projects/$projectId"
												params={{ projectId: p.id }}
												className="min-w-0 flex-1"
											>
												<h2 className="truncate font-display text-[15px] font-bold text-foreground transition-colors group-hover:text-brand">
													{p.title}
												</h2>
											</Link>
											<div className="flex shrink-0 items-center gap-1">
												<span
													className={cn(
														"rounded-md px-2 py-0.5 text-[11px] font-semibold",
														p.status === "open"
															? "border border-emerald-200 bg-st-ok-soft text-st-ok-fg"
															: "border border-border bg-paper-2 text-muted",
													)}
												>
													{p.status === "open"
														? "推进中"
														: p.status === "closed"
															? "已归档"
															: "草稿"}
												</span>
												{(isSuper || p.created_by === me?.id) && (
													<>
														<button
															type="button"
															aria-label={`修改项目：${p.title}`}
															title="修改项目"
															onClick={() => setEditingProject(p)}
															className="flex size-6 items-center justify-center rounded-md border border-slate-200 bg-white text-muted hover:border-indigo-200 hover:bg-brand-soft hover:text-brand-deep"
														>
															<Pencil className="size-3" />
														</button>
														<button
															type="button"
															aria-label={`删除项目：${p.title}`}
															title="删除项目"
															onClick={async () => {
																if (
																	!window.confirm(
																		`确定删除项目「${p.title}」及其全部任务和整改表单吗？`,
																	)
																)
																	return;
																try {
																	await deleteProject.mutateAsync(
																		p.id,
																	);
																	toast.success(
																		`已删除项目「${p.title}」`,
																	);
																} catch (err) {
																	toast.error(
																		err instanceof Error
																			? err.message
																			: "删除项目失败",
																	);
																}
															}}
															className="flex size-6 items-center justify-center rounded-md border border-rose-200 bg-white text-st-rej-fg hover:bg-st-rej-soft"
														>
															<Trash2 className="size-3" />
														</button>
													</>
												)}
											</div>
										</div>

										<p className="mt-1.5 line-clamp-2 min-h-[32px] text-xs leading-relaxed text-muted">
											{p.description || "暂无项目说明"}
										</p>

										{(p.start_date || p.end_date) && (
											<div className="num mt-2 text-[11px] text-muted">
												周期：{extractISODate(p.start_date) || "—"} 至{" "}
												{extractISODate(p.end_date) || "—"}
											</div>
										)}

										{/* 进度条 */}
										<div className="mt-3.5 space-y-1.5">
											<div className="flex items-center justify-between text-xs">
												<span className="text-muted">工作任务进度</span>
												<span className="num font-bold text-foreground">
													{avg}%{" "}
													<span className="font-normal text-muted">
														({p.progress.rectified}/{p.progress.total})
													</span>
												</span>
											</div>
											<div className="h-2 w-full overflow-hidden rounded-full bg-paper-2">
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

									{/* 底部状态徽标与进入按钮 */}
									<div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
										<div className="flex flex-wrap items-center gap-2 text-muted">
											<span className="inline-flex items-center gap-1">
												<Users className="size-3.5" />
												<span className="num">{p.assignee_count}</span>
											</span>
											<span className="inline-flex items-center gap-1">
												<ClipboardCheck className="size-3.5" />
												<span className="num">{rectCount}</span> 整改单
											</span>
											{riskCount > 0 && (
												<span className="inline-flex items-center gap-0.5 rounded bg-st-rej-soft px-1.5 py-0.5 text-[11px] font-semibold text-st-rej-fg">
													<AlertTriangle className="size-3" />
													{riskCount}
												</span>
											)}
											{riskCount === 0 && yellowCount > 0 && (
												<span className="rounded bg-st-part-soft px-1.5 py-0.5 text-[11px] font-semibold text-st-part-fg">
													预警 {yellowCount}
												</span>
											)}
											{rectReview > 0 && (
												<span className="rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-semibold text-brand-deep">
													待复核 {rectReview}
												</span>
											)}
										</div>

										<Link
											to="/admin/projects/$projectId"
											params={{ projectId: p.id }}
											className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-brand hover:text-brand-deep"
										>
											进入工作台
											<ArrowRight className="size-3.5" />
										</Link>
									</div>
								</div>
							);
						})}
					</div>
				)}

				{/* 历史未归属项目的整改表单折叠兼容区 */}
				{orphanRectForms.length > 0 && (
					<section className="overflow-hidden rounded-xl border border-border bg-white">
						<button
							type="button"
							onClick={() => setLegacyOpen((v) => !v)}
							className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-paper"
						>
							<div className="flex min-w-0 items-center gap-2">
								<FolderKanban className="size-4 shrink-0 text-amber-600" />
								<span className="truncate text-xs font-bold text-foreground sm:text-sm">
									未归属项目的历史整改表单（{orphanRectForms.length}）
								</span>
								<span className="hidden text-xs text-muted sm:inline">
									· 可一键归属到指定项目统一管理
								</span>
							</div>
							<ChevronDown
								className={cn(
									"size-4 shrink-0 text-muted transition-transform",
									legacyOpen && "rotate-180",
								)}
							/>
						</button>

						{legacyOpen && (
							<div className="divide-y divide-border border-t border-border">
								{orphanRectForms.map((rf) => (
									<div
										key={rf.id}
										className="flex flex-col gap-2.5 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
									>
										<div className="min-w-0">
											<Link
												to="/admin/forms/$formId"
												params={{ formId: rf.id }}
												className="font-semibold text-foreground hover:text-brand"
											>
												{rf.title}
											</Link>
											<div className="mt-0.5 text-[11px] text-muted">
												进度 {rf.progress.completion_rate}%（
												{rf.progress.rectified}/{rf.progress.total}）·
												责任人 {rf.assignee_count} 位
											</div>
										</div>

										<div className="flex flex-wrap items-center gap-2">
											{projects.length > 0 && (
												<>
													<select
														aria-label={`选择归属项目：${rf.title}`}
														value={
															attachTargets[rf.id] ??
															projects[0]?.id ??
															""
														}
														onChange={(e) =>
															setAttachTargets((prev) => ({
																...prev,
																[rf.id]: e.target.value,
															}))
														}
														className="h-8 max-w-[180px] rounded-lg border border-slate-300 bg-white px-2 text-xs outline-none focus:border-brand"
													>
														{projects.map((p) => (
															<option key={p.id} value={p.id}>
																{p.title}
															</option>
														))}
													</select>
													<button
														type="button"
														disabled={updateFormById.isPending}
														onClick={() => void handleAttachLegacy(rf)}
														className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-soft px-2.5 font-semibold whitespace-nowrap text-brand-deep hover:bg-indigo-100"
													>
														<Link2 className="size-3.5" />
														归属到项目
													</button>
												</>
											)}
											<Link
												to="/admin/forms/$formId"
												params={{ formId: rf.id }}
												className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-2.5 font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
											>
												打开表单
											</Link>
										</div>
									</div>
								))}
							</div>
						)}
					</section>
				)}
			</ScrollArea>

			<ProjectFormModal
				open={createOpen}
				onClose={() => setCreateOpen(false)}
				submitting={createProject.isPending}
				onSubmit={async (payload) => {
					const created = await createProject.mutateAsync(payload);
					toast.success(`已创建项目「${created.title}」`);
					setCreateOpen(false);
					await navigate({
						to: "/admin/projects/$projectId",
						params: { projectId: created.id },
					});
				}}
			/>

			<ProjectFormModal
				open={Boolean(editingProject)}
				editing={editingProject}
				onClose={() => setEditingProject(null)}
				submitting={updateProjectById.isPending}
				onSubmit={async (payload) => {
					if (!editingProject) return;
					await updateProjectById.mutateAsync({
						projectId: editingProject.id,
						...payload,
					});
					toast.success("项目信息已更新");
					setEditingProject(null);
				}}
			/>
		</div>
	);
}

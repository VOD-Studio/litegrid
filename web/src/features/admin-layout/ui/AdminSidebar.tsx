import type { AdminDTO } from "@entities/admin/model/types";
import {
	type FormSummaryDTO,
	getIssueDisplayTitle,
	type IssueDTO,
} from "@entities/form/model/types";
import {
	computeAverageProgress,
	computeTaskAlert,
	getTaskProgressPct,
} from "@entities/project/model/deadline";
import {
	useAdminAssignees,
	useAdminIssues,
	useDeleteForm,
} from "@features/admin-forms/api/forms-api";
import {
	useAdminProjects,
	useAdminUsers,
	useCreateProject,
	useProjectRiskOverview,
	useUpdateProjectById,
} from "@features/projects/api/projects-api";
import { ProjectFormModal } from "@features/projects/ui/ProjectModals";
import { cn } from "@shared/lib/cn";
import { Logo, LogoMark } from "@shared/ui/Logo";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
	AlertTriangle,
	BarChart3,
	ChevronRight,
	FolderKanban,
	LayoutGrid,
	LogOut,
	Menu,
	Pencil,
	Plus,
	Search,
	ShieldCheck,
	Trash2,
	Users,
	X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useOpenCommandPalette } from "./CommandPalette";

export interface AdminSidebarProps {
	admin: AdminDTO;
	pathname: string;
	forms: FormSummaryDTO[];
	onLogout: () => void;
}

const NAV_ITEM =
	"group flex h-9 w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors";
const NAV_ON = "bg-indigo-500/20 text-white shadow-[inset_0_0_0_1px_rgba(129,140,248,0.32)]";
const NAV_OFF = "text-slate-300 hover:bg-slate-800/85 hover:text-white";

function NavIcon({ active, children }: { active: boolean; children: ReactNode }) {
	return (
		<span
			className={cn(
				"shrink-0 transition-colors",
				active ? "text-indigo-300" : "text-slate-400 group-hover:text-slate-200",
			)}
		>
			{children}
		</span>
	);
}

/**
 * 管理员看板左侧侧边栏（深石板灰工程风 + 三级项目树导航 + 移动端完整抽屉）：
 * - 分组 1「工作概览」：项目总览、待办与风险中心、报表与导出；
 * - 分组 2「我的项目 / 全部项目」：可展开三级树（项目 ▸ 项目成员 ▸ 成员任务），支持搜项目或成员名；
 *   当前管理员可对自己创建的项目（及超管对全部项目）直接修改与删除；
 * - 分组 3「组织与权限」：用户管理、管理员管理（仅超级管理员可见）。
 */
export function AdminSidebar({ admin, pathname, forms, onLogout }: AdminSidebarProps) {
	const navigate = useNavigate();
	const openPalette = useOpenCommandPalette();
	const searchStr = useRouterState({ select: (s) => s.location.searchStr });

	const [projectQuery, setProjectQuery] = useState("");
	const [createProjOpen, setCreateProjOpen] = useState(false);
	const [editingProject, setEditingProject] = useState<FormSummaryDTO | null>(null);
	const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

	const { data: projects = [] } = useAdminProjects("");
	const { data: systemUsers = [] } = useAdminUsers();
	const { data: riskIssues = [] } = useProjectRiskOverview();
	const createProject = useCreateProject();
	const updateProjectById = useUpdateProjectById();
	const deleteProject = useDeleteForm();

	const activeParams = useMemo(() => {
		const sp = new URLSearchParams(searchStr);
		return {
			assignee: sp.get("assignee"),
			task: sp.get("task"),
		};
	}, [searchStr]);

	const isSuper = admin.role === "super_admin";
	const isHome = pathname === "/admin" || pathname === "/admin/";
	const isRisk =
		pathname.startsWith("/admin/projects/risk") || pathname.startsWith("/admin/review");
	const isReports = pathname.startsWith("/admin/reports");
	const isUsers = pathname.startsWith("/admin/users");
	const isAccounts = pathname.startsWith("/admin/accounts");

	const rectReviewCount = useMemo(
		() =>
			forms
				.filter((f) => f.kind !== "project" && f.status === "open")
				.reduce((n, f) => n + f.review_count, 0),
		[forms],
	);
	const totalAlertCount = riskIssues.length + rectReviewCount;

	// 支持按项目名称或项目成员姓名同时检索，命中成员时自动展开所属项目
	const { filteredProjects, memberMatchedProjectIds } = useMemo(() => {
		const kw = projectQuery.trim().toLowerCase();
		if (!kw) {
			return {
				filteredProjects: projects,
				memberMatchedProjectIds: new Set<string>(),
			};
		}
		const matchedByMember = new Set<string>();
		for (const u of systemUsers) {
			const hit = [u.display_name, u.department ?? "", u.phone ?? ""].some((s) =>
				s.toLowerCase().includes(kw),
			);
			if (hit) {
				for (const p of u.projects ?? []) {
					matchedByMember.add(p.id);
				}
			}
		}
		const list = projects.filter(
			(p) =>
				p.title.toLowerCase().includes(kw) ||
				p.description.toLowerCase().includes(kw) ||
				matchedByMember.has(p.id),
		);
		return {
			filteredProjects: list,
			memberMatchedProjectIds: matchedByMember,
		};
	}, [projects, systemUsers, projectQuery]);

	// 路由或查询参数变化时自动关闭移动端抽屉
	useEffect(() => {
		if (pathname || searchStr) setMobileDrawerOpen(false);
	}, [pathname, searchStr]);

	const currentTitle = useMemo(() => {
		if (isHome) return "项目总览";
		if (isRisk) return "待办与风险";
		if (isReports) return "报表与导出";
		if (isUsers) return "用户管理";
		if (isAccounts) return "管理员管理";
		const proj = projects.find((p) => pathname === `/admin/projects/${p.id}`);
		if (proj) return proj.title;
		const rectForm = forms.find((f) => pathname.startsWith(`/admin/forms/${f.id}`));
		if (rectForm) return rectForm.title;
		return "LiteGrid";
	}, [pathname, isHome, isRisk, isReports, isUsers, isAccounts, projects, forms]);

	const handleDeleteProject = async (p: FormSummaryDTO) => {
		if (!window.confirm(`确定删除项目「${p.title}」及其全部任务和整改表单吗？`)) return;
		try {
			await deleteProject.mutateAsync(p.id);
			toast.success(`已删除项目「${p.title}」`);
			if (pathname === `/admin/projects/${p.id}`) {
				await navigate({ to: "/admin" });
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "删除项目失败");
		}
	};

	const sidebarContent = (
		<div className="flex h-full flex-col bg-[#0f172a] text-slate-200 select-none">
			{/* 品牌与快捷搜索 */}
			<div className="shrink-0 border-b border-slate-800 px-3.5 pt-4 pb-3">
				<div className="flex items-center justify-between gap-2 px-1">
					<Link
						to="/admin"
						className="inline-flex items-center"
						aria-label="LiteGrid 首页"
					>
						<Logo dark size={26} />
					</Link>
					{mobileDrawerOpen && (
						<button
							type="button"
							onClick={() => setMobileDrawerOpen(false)}
							aria-label="关闭菜单"
							className="flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white md:hidden"
						>
							<X className="size-4" />
						</button>
					)}
				</div>

				<button
					type="button"
					onClick={() => {
						setMobileDrawerOpen(false);
						openPalette();
					}}
					className="mt-3 flex h-8 w-full items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-800/70 px-2.5 text-xs text-slate-400 transition-colors hover:border-slate-600 hover:bg-slate-800 hover:text-slate-200"
				>
					<Search className="size-3.5 shrink-0" />
					<span className="flex-1 text-left">快速跳转项目或表单…</span>
					<kbd className="hidden rounded border border-slate-600 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-block">
						⌘K
					</kbd>
				</button>
			</div>

			{/* 分组 1：工作概览 */}
			<div className="shrink-0 px-3 pt-3 pb-2">
				<div className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
					工作概览
				</div>
				<nav className="flex flex-col gap-0.5" aria-label="主导航">
					<Link
						to="/admin"
						aria-current={isHome ? "page" : undefined}
						className={cn(NAV_ITEM, isHome ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isHome}>
							<LayoutGrid className="size-4" />
						</NavIcon>
						<span className="flex-1 truncate">项目总览</span>
						<span className="num rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-400">
							{projects.length}
						</span>
					</Link>

					<Link
						to="/admin/projects/risk"
						aria-current={isRisk ? "page" : undefined}
						className={cn(NAV_ITEM, isRisk ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isRisk}>
							<AlertTriangle className="size-4" />
						</NavIcon>
						<span className="flex-1 truncate">待办与风险</span>
						{totalAlertCount > 0 && (
							<span className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-semibold text-white">
								{totalAlertCount}
							</span>
						)}
					</Link>

					<Link
						to="/admin/reports"
						aria-current={isReports ? "page" : undefined}
						className={cn(NAV_ITEM, isReports ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isReports}>
							<BarChart3 className="size-4" />
						</NavIcon>
						<span className="flex-1 truncate">报表与导出</span>
					</Link>
				</nav>
			</div>

			{/* 分组 2：可展开三级项目树（项目 ▸ 成员 ▸ 任务） */}
			<div className="flex min-h-0 flex-1 flex-col border-t border-slate-800/80 px-3 pt-3">
				<div className="mb-2 flex items-center justify-between px-2">
					<span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
						<FolderKanban className="size-3.5 text-indigo-400" />
						{isSuper ? "全部项目" : "我的项目"} ({filteredProjects.length})
					</span>
					<button
						type="button"
						onClick={() => {
							setMobileDrawerOpen(false);
							setCreateProjOpen(true);
						}}
						aria-label="新建项目"
						title="新建项目"
						className="inline-flex h-6 items-center gap-0.5 rounded-md bg-indigo-500/20 px-1.5 text-[11px] font-medium text-indigo-300 transition-colors hover:bg-indigo-500 hover:text-white"
					>
						<Plus className="size-3.5" />
						<span>新建</span>
					</button>
				</div>

				<label className="relative mb-2 block">
					<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-500" />
					<input
						type="text"
						value={projectQuery}
						onChange={(e) => setProjectQuery(e.target.value)}
						placeholder="筛选项目或成员姓名…"
						aria-label="筛选项目或成员"
						className="h-8 w-full rounded-lg border border-slate-800 bg-slate-900/90 pr-2.5 pl-8 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-indigo-500"
					/>
				</label>

				<ScrollArea
					className="min-h-0 flex-1"
					fadeColor="#0f172a"
					viewportClassName="flex flex-col gap-0.5 p-0 pb-2"
					aria-label="项目列表"
				>
					{filteredProjects.length === 0 && (
						<div className="px-2 py-6 text-center text-xs text-slate-500">
							{projects.length === 0 ? "暂无项目，点击上方新建" : "无匹配项目或成员"}
						</div>
					)}
					{filteredProjects.map((p) => {
						const isActiveProject = pathname === `/admin/projects/${p.id}`;
						const canManageProject = isSuper || p.created_by === admin.id;
						return (
							<ProjectTreeNode
								key={p.id}
								project={p}
								isActiveProject={isActiveProject}
								activeAssigneeId={isActiveProject ? activeParams.assignee : null}
								activeTaskId={isActiveProject ? activeParams.task : null}
								canManageProject={canManageProject}
								searchQuery={projectQuery.trim()}
								forceExpand={memberMatchedProjectIds.has(p.id)}
								onEdit={() => {
									setMobileDrawerOpen(false);
									setEditingProject(p);
								}}
								onDelete={() => void handleDeleteProject(p)}
								onSelectMember={(assigneeId) => {
									setMobileDrawerOpen(false);
									void navigate({
										to: "/admin/projects/$projectId",
										params: { projectId: p.id },
										search: { assignee: assigneeId },
									});
								}}
								onSelectTask={(assigneeId, taskId) => {
									setMobileDrawerOpen(false);
									void navigate({
										to: "/admin/projects/$projectId",
										params: { projectId: p.id },
										search: { assignee: assigneeId, task: taskId },
									});
								}}
							/>
						);
					})}
				</ScrollArea>
			</div>

			{/* 分组 3：组织与权限 */}
			<div className="shrink-0 border-t border-slate-800 px-3 py-2.5">
				<div className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
					组织与权限
				</div>
				<nav className="flex flex-col gap-0.5" aria-label="组织管理">
					<Link
						to="/admin/users"
						aria-current={isUsers ? "page" : undefined}
						className={cn(NAV_ITEM, isUsers ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isUsers}>
							<Users className="size-4" />
						</NavIcon>
						<span className="flex-1 truncate">用户管理</span>
					</Link>
					{isSuper && (
						<Link
							to="/admin/accounts"
							aria-current={isAccounts ? "page" : undefined}
							className={cn(NAV_ITEM, isAccounts ? NAV_ON : NAV_OFF)}
						>
							<NavIcon active={isAccounts}>
								<ShieldCheck className="size-4" />
							</NavIcon>
							<span className="flex-1 truncate">管理员管理</span>
						</Link>
					)}
				</nav>
			</div>

			{/* 底部账号卡片 */}
			<div className="flex shrink-0 items-center gap-2.5 border-t border-slate-800 bg-slate-950/60 px-3.5 py-3">
				<span className="font-num flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/25 text-xs font-bold text-indigo-200 ring-1 ring-inset ring-indigo-400/30">
					{admin.display_name.slice(0, 1).toUpperCase()}
				</span>
				<div className="min-w-0 flex-1 leading-tight">
					<div className="truncate text-[13px] font-medium text-white">
						{admin.display_name}
					</div>
					<div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
						<span
							className={cn(
								"inline-block size-1.5 rounded-full",
								isSuper ? "bg-indigo-400" : "bg-emerald-400",
							)}
						/>
						<span>{isSuper ? "超级管理员" : "项目管理员"}</span>
					</div>
				</div>
				<button
					type="button"
					onClick={onLogout}
					aria-label="退出登录"
					title="退出登录"
					className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs text-slate-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
				>
					<LogOut className="size-3.5" />
					<span className="sr-only sm:not-sr-only">退出</span>
				</button>
			</div>
		</div>
	);

	return (
		<>
			{/* 移动端顶部紧凑导航条 */}
			<header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-[#0f172a] px-3 text-white md:hidden">
				<div className="flex min-w-0 items-center gap-2">
					<button
						type="button"
						onClick={() => setMobileDrawerOpen(true)}
						aria-label="打开导航菜单"
						className="flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-200 hover:bg-slate-800 active:bg-slate-700"
					>
						<Menu className="size-5" />
					</button>
					<Link to="/admin" aria-label="LiteGrid 首页" className="shrink-0">
						<LogoMark size={24} />
					</Link>
					<span className="truncate text-sm font-semibold text-white">
						{currentTitle}
					</span>
				</div>

				<div className="flex shrink-0 items-center gap-1">
					<button
						type="button"
						onClick={openPalette}
						aria-label="快速搜索"
						className="flex size-9 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800"
					>
						<Search className="size-4" />
					</button>
					<Link
						to="/admin/projects/risk"
						aria-label="待办与风险"
						className="relative flex size-9 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800"
					>
						<AlertTriangle className="size-4" />
						{totalAlertCount > 0 && (
							<span className="num absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
								{totalAlertCount > 99 ? "99+" : totalAlertCount}
							</span>
						)}
					</Link>
				</div>
			</header>

			{/* 移动端左侧滑出完整导航抽屉 */}
			{mobileDrawerOpen && (
				<div
					className="fixed inset-0 z-50 flex md:hidden"
					role="dialog"
					aria-modal="true"
					aria-label="导航菜单"
				>
					<div
						className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
						onClick={() => setMobileDrawerOpen(false)}
					/>
					<div className="relative z-10 flex h-full w-[290px] max-w-[88vw] flex-col shadow-2xl">
						{sidebarContent}
					</div>
				</div>
			)}

			{/* 桌面端固定左侧侧边栏 */}
			<aside
				className="hidden w-[268px] shrink-0 flex-col border-r border-slate-800 md:flex"
				aria-label="侧栏"
			>
				{sidebarContent}
			</aside>

			<ProjectFormModal
				open={createProjOpen}
				onClose={() => setCreateProjOpen(false)}
				submitting={createProject.isPending}
				onSubmit={async (payload) => {
					const created = await createProject.mutateAsync(payload);
					toast.success(`已创建项目「${created.title}」`);
					setCreateProjOpen(false);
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
		</>
	);
}

interface ProjectTreeNodeProps {
	project: FormSummaryDTO;
	isActiveProject: boolean;
	activeAssigneeId: string | null;
	activeTaskId: string | null;
	canManageProject: boolean;
	searchQuery: string;
	forceExpand: boolean;
	onEdit: () => void;
	onDelete: () => void;
	onSelectMember: (assigneeId: string) => void;
	onSelectTask: (assigneeId: string, taskId: string) => void;
}

function ProjectTreeNode({
	project,
	isActiveProject,
	activeAssigneeId,
	activeTaskId,
	canManageProject,
	searchQuery,
	forceExpand,
	onEdit,
	onDelete,
	onSelectMember,
	onSelectTask,
}: ProjectTreeNodeProps) {
	const [expanded, setExpanded] = useState(isActiveProject || forceExpand);

	useEffect(() => {
		if (isActiveProject || forceExpand) {
			setExpanded(true);
		}
	}, [isActiveProject, forceExpand]);

	const avg = project.average_progress ?? project.progress.completion_rate ?? 0;
	const hasRisk = (project.overdue_count ?? 0) + (project.red_alert_count ?? 0) > 0;
	const projectRowActive = isActiveProject && !activeAssigneeId && !activeTaskId;

	return (
		<div className="space-y-0.5">
			<div
				className={cn(
					"group flex h-9 w-full items-center gap-1 rounded-lg px-1.5 text-[13px] font-medium transition-colors",
					projectRowActive
						? NAV_ON
						: isActiveProject
							? "bg-slate-800/75 text-white"
							: NAV_OFF,
				)}
			>
				<button
					type="button"
					onClick={() => setExpanded((v) => !v)}
					aria-label={
						expanded ? `收起项目：${project.title}` : `展开项目：${project.title}`
					}
					aria-expanded={expanded}
					className="flex size-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-700/80 hover:text-white"
				>
					<ChevronRight
						className={cn("size-3.5 transition-transform", expanded && "rotate-90")}
					/>
				</button>

				<Link
					to="/admin/projects/$projectId"
					params={{ projectId: project.id }}
					aria-current={projectRowActive ? "page" : undefined}
					className="flex min-w-0 flex-1 items-center gap-2 py-1"
				>
					<ProgressRing
						value={avg / 100}
						size={15}
						stroke={2.2}
						className={isActiveProject ? "text-indigo-400" : "text-slate-400"}
					/>
					<span className="min-w-0 flex-1 truncate">{project.title}</span>
				</Link>

				{canManageProject && (
					<div className="flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
						<button
							type="button"
							aria-label={`修改项目：${project.title}`}
							title="修改项目"
							onClick={(e) => {
								e.stopPropagation();
								onEdit();
							}}
							className="flex size-5 items-center justify-center rounded text-slate-400 hover:bg-slate-700 hover:text-white"
						>
							<Pencil className="size-3" />
						</button>
						<button
							type="button"
							aria-label={`删除项目：${project.title}`}
							title="删除项目"
							onClick={(e) => {
								e.stopPropagation();
								onDelete();
							}}
							className="flex size-5 items-center justify-center rounded text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
						>
							<Trash2 className="size-3" />
						</button>
					</div>
				)}

				{hasRisk && (
					<span
						className="size-1.5 shrink-0 rounded-full bg-rose-400"
						title="含超期或红色预警任务"
					/>
				)}
				<span className="num shrink-0 pr-1 text-[11px] font-semibold text-slate-400">
					{avg}%
				</span>
			</div>

			{expanded && (
				<ProjectTreeChildren
					project={project}
					activeAssigneeId={activeAssigneeId}
					activeTaskId={activeTaskId}
					searchQuery={searchQuery}
					onSelectMember={onSelectMember}
					onSelectTask={onSelectTask}
				/>
			)}
		</div>
	);
}

function ProjectTreeChildren({
	project,
	activeAssigneeId,
	activeTaskId,
	searchQuery,
	onSelectMember,
	onSelectTask,
}: {
	project: FormSummaryDTO;
	activeAssigneeId: string | null;
	activeTaskId: string | null;
	searchQuery: string;
	onSelectMember: (assigneeId: string) => void;
	onSelectTask: (assigneeId: string, taskId: string) => void;
}) {
	const { data: assignees = [], isLoading: loadingAssignees } = useAdminAssignees(project.id);
	const { data: issues = [], isLoading: loadingIssues } = useAdminIssues(project.id, {});
	const [expandedMembers, setExpandedMembers] = useState<Record<string, boolean>>({});

	const warnDays = project.warn_days_before ?? 5;
	const urgentDays = project.urgent_days_before ?? 2;

	const issuesByMember = useMemo(() => {
		const map = new Map<string, IssueDTO[]>();
		for (const iss of issues) {
			const key = iss.assignee_id ?? "unassigned";
			const arr = map.get(key) ?? [];
			arr.push(iss);
			map.set(key, arr);
		}
		return map;
	}, [issues]);

	const memberNodes = useMemo(() => {
		const kw = searchQuery.toLowerCase();
		const titleMatched =
			!kw ||
			project.title.toLowerCase().includes(kw) ||
			project.description.toLowerCase().includes(kw);

		const list: Array<{
			id: string;
			name: string;
			subLabel: string;
			tasks: IssueDTO[];
			avg: number;
			matchedByQuery: boolean;
		}> = [];

		for (const a of assignees) {
			const tasks = issuesByMember.get(a.id) ?? [];
			const matchedMember =
				Boolean(kw) &&
				(a.name.toLowerCase().includes(kw) ||
					a.label.toLowerCase().includes(kw) ||
					a.display_name.toLowerCase().includes(kw));
			if (!titleMatched && !matchedMember) continue;
			list.push({
				id: a.id,
				name: a.name,
				subLabel: a.label,
				tasks,
				avg: computeAverageProgress(tasks),
				matchedByQuery: matchedMember,
			});
		}

		const unassignedTasks = issuesByMember.get("unassigned") ?? [];
		if (unassignedTasks.length > 0 && titleMatched) {
			list.push({
				id: "unassigned",
				name: "暂未指派",
				subLabel: "",
				tasks: unassignedTasks,
				avg: computeAverageProgress(unassignedTasks),
				matchedByQuery: false,
			});
		}
		return list;
	}, [assignees, issuesByMember, searchQuery, project.title, project.description]);

	// 选中某成员或搜索命中该成员时自动展开其任务清单
	useEffect(() => {
		if (activeAssigneeId) {
			setExpandedMembers((prev) =>
				prev[activeAssigneeId] ? prev : { ...prev, [activeAssigneeId]: true },
			);
		}
	}, [activeAssigneeId]);

	if (loadingAssignees || loadingIssues) {
		return <div className="py-1.5 pl-7 text-[11px] text-slate-500">正在加载成员与任务…</div>;
	}

	if (memberNodes.length === 0) {
		return (
			<div className="py-1.5 pl-7 text-[11px] text-slate-500">
				暂无项目成员（点击项目添加）
			</div>
		);
	}

	return (
		<div className="ml-3.5 space-y-0.5 border-l border-slate-800 pl-2">
			{memberNodes.map((m) => {
				const isMemberOpen = Boolean(expandedMembers[m.id] || m.matchedByQuery);
				const isMemberActive = activeAssigneeId === m.id && !activeTaskId;
				return (
					<div key={m.id} className="space-y-0.5">
						<div
							className={cn(
								"flex h-8 items-center gap-1 rounded-md px-1.5 text-xs transition-colors",
								isMemberActive
									? "bg-indigo-500/25 font-semibold text-white ring-1 ring-inset ring-indigo-400/35"
									: "text-slate-300 hover:bg-slate-800/80 hover:text-white",
							)}
						>
							<button
								type="button"
								onClick={() =>
									setExpandedMembers((prev) => ({
										...prev,
										[m.id]: !isMemberOpen,
									}))
								}
								aria-label={
									isMemberOpen ? `收起${m.name}的任务` : `展开${m.name}的任务`
								}
								aria-expanded={isMemberOpen}
								className="flex size-4 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-700 hover:text-slate-200"
							>
								<ChevronRight
									className={cn(
										"size-3 transition-transform",
										isMemberOpen && "rotate-90",
									)}
								/>
							</button>
							<button
								type="button"
								onClick={() => {
									setExpandedMembers((prev) => ({ ...prev, [m.id]: true }));
									onSelectMember(m.id);
								}}
								className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
							>
								<span className="flex size-4 shrink-0 items-center justify-center rounded bg-slate-800 text-[10px] font-bold text-indigo-300">
									{m.name.slice(0, 1)}
								</span>
								<span className="min-w-0 flex-1 truncate">{m.name}</span>
								<span className="num shrink-0 text-[10px] text-slate-400">
									{m.tasks.length}项 · {m.avg}%
								</span>
							</button>
						</div>

						{isMemberOpen && (
							<div className="ml-3 space-y-0.5 border-l border-slate-800/80 pl-2">
								{m.tasks.length === 0 ? (
									<div className="py-1 pl-1.5 text-[11px] text-slate-500">
										暂无指派任务
									</div>
								) : (
									m.tasks.map((t) => {
										const pct = getTaskProgressPct(t);
										const alert = computeTaskAlert(t, warnDays, urgentDays);
										const isTaskActive = activeTaskId === t.id;
										const dotCls =
											alert.level === "completed"
												? "bg-emerald-400"
												: alert.level === "overdue" ||
														alert.level === "red" ||
														t.status === "rejected"
													? "bg-rose-400"
													: alert.level === "yellow" ||
															t.status === "partial"
														? "bg-amber-400"
														: "bg-indigo-400";
										return (
											<button
												key={t.id}
												type="button"
												onClick={() => onSelectTask(m.id, t.id)}
												className={cn(
													"flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-[11px] transition-colors",
													isTaskActive
														? "bg-indigo-500/30 font-semibold text-white ring-1 ring-inset ring-indigo-400/40"
														: "text-slate-400 hover:bg-slate-800/75 hover:text-slate-100",
												)}
											>
												<span
													className={cn(
														"size-1.5 shrink-0 rounded-full",
														dotCls,
													)}
												/>
												<span className="min-w-0 flex-1 truncate">
													{getIssueDisplayTitle(t)}
												</span>
												<span className="num shrink-0 text-[10px] text-slate-400">
													{pct}%
												</span>
											</button>
										);
									})
								)}
							</div>
						)}
					</div>
				);
			})}
		</div>
	);
}

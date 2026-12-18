import type { AdminDTO } from "@entities/admin/model/types";
import type { FormSummaryDTO } from "@entities/form/model/types";
import {
	useAdminProjects,
	useCreateProject,
	useProjectRiskOverview,
} from "@features/projects/api/projects-api";
import { ProjectFormModal } from "@features/projects/ui/ProjectModals";
import { cn } from "@shared/lib/cn";
import { Logo, LogoMark } from "@shared/ui/Logo";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	AlertTriangle,
	BarChart3,
	FolderKanban,
	LayoutGrid,
	LogOut,
	Menu,
	Plus,
	Search,
	ShieldCheck,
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
 * 管理员看板左侧侧边栏（深石板灰工程风 + 移动端完整抽屉导航）：
 * - 分组 1「工作概览」：项目总览、待办与风险中心（合并任务预警与整改待复核）、报表与导出；
 * - 分组 2「项目导航」：实时搜索、快捷新建项目、每个项目显示综合进度与告警标记；
 * - 分组 3「组织与权限」：用户管理、管理员管理（仅超级管理员可见）；
 * - 移动端提供顶部紧凑条 + 左侧滑出完整导航抽屉，解决窄屏无法切换项目与挤压排版问题。
 */
export function AdminSidebar({ admin, pathname, forms, onLogout }: AdminSidebarProps) {
	const navigate = useNavigate();
	const openPalette = useOpenCommandPalette();
	const [projectQuery, setProjectQuery] = useState("");
	const [createProjOpen, setCreateProjOpen] = useState(false);
	const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

	const { data: projects = [] } = useAdminProjects("");
	const { data: riskIssues = [] } = useProjectRiskOverview();
	const createProject = useCreateProject();

	const isSuper = admin.role === "super_admin";
	const isHome = pathname === "/admin" || pathname === "/admin/";
	const isRisk =
		pathname.startsWith("/admin/projects/risk") || pathname.startsWith("/admin/review");
	const isReports = pathname.startsWith("/admin/reports");
	const isUsers = pathname.startsWith("/admin/users");
	const isAccounts = pathname.startsWith("/admin/accounts");

	// 汇总整改待复核 + 项目任务风险总数
	const rectReviewCount = useMemo(
		() =>
			forms
				.filter((f) => f.kind !== "project" && f.status === "open")
				.reduce((n, f) => n + f.review_count, 0),
		[forms],
	);
	const totalAlertCount = riskIssues.length + rectReviewCount;

	const filteredProjects = useMemo(() => {
		const kw = projectQuery.trim().toLowerCase();
		if (!kw) return projects;
		return projects.filter(
			(p) => p.title.toLowerCase().includes(kw) || p.description.toLowerCase().includes(kw),
		);
	}, [projects, projectQuery]);

	// 路由变化时自动关闭移动端抽屉
	useEffect(() => {
		if (pathname) setMobileDrawerOpen(false);
	}, [pathname]);

	// 移动端顶部条显示当前页面名称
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

			{/* 分组 2：项目列表（核心工作单元） */}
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
						placeholder="筛选项目名称…"
						aria-label="筛选项目"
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
							{projects.length === 0 ? "暂无项目，点击上方新建" : "无匹配项目"}
						</div>
					)}
					{filteredProjects.map((p) => {
						const on = pathname === `/admin/projects/${p.id}`;
						const avg = p.average_progress ?? p.progress.completion_rate ?? 0;
						const hasRisk = (p.overdue_count ?? 0) + (p.red_alert_count ?? 0) > 0;
						return (
							<Link
								key={p.id}
								to="/admin/projects/$projectId"
								params={{ projectId: p.id }}
								aria-current={on ? "page" : undefined}
								className={cn(NAV_ITEM, on ? NAV_ON : NAV_OFF)}
							>
								<ProgressRing
									value={avg / 100}
									size={15}
									stroke={2.2}
									className={on ? "text-indigo-400" : "text-slate-400"}
								/>
								<span className="min-w-0 flex-1 truncate">{p.title}</span>
								{hasRisk && (
									<span
										className="size-1.5 shrink-0 rounded-full bg-rose-400"
										title="含超期或红色预警任务"
									/>
								)}
								<span className="num shrink-0 text-[11px] font-semibold text-slate-400">
									{avg}%
								</span>
							</Link>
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
					<div className="relative z-10 flex h-full w-[280px] max-w-[85vw] flex-col shadow-2xl">
						{sidebarContent}
					</div>
				</div>
			)}

			{/* 桌面端固定左侧侧边栏 */}
			<aside
				className="hidden w-[252px] shrink-0 flex-col border-r border-slate-800 md:flex"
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
		</>
	);
}

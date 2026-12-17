import type { AdminDTO } from "@entities/admin/model/types";
import type { FormSummaryDTO } from "@entities/form/model/types";
import { useAdminProjects, useCreateProject } from "@features/projects/api/projects-api";
import { ProjectFormModal } from "@features/projects/ui/ProjectModals";
import { cn } from "@shared/lib/cn";
import { LIST_HIGHLIGHT_ITEM, ListHighlight, useListHighlight } from "@shared/ui/ListHighlight";
import { Logo, LogoMark } from "@shared/ui/Logo";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	AlertTriangle,
	BarChart3,
	ClipboardList,
	FolderKanban,
	Inbox,
	LogOut,
	Plus,
	Search,
	ShieldCheck,
	Users,
} from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";
import { useOpenCommandPalette } from "./CommandPalette";

export interface AdminSidebarProps {
	admin: AdminDTO;
	pathname: string;
	forms: FormSummaryDTO[];
	onLogout: () => void;
}

const NAV_BASE =
	"flex h-9 w-full shrink-0 items-center gap-2.5 rounded-[9px] px-2.5 text-ink-2 transition-colors";
const NAV_ON = "bg-white font-medium text-foreground shadow-[var(--shadow-soft)]";
const NAV_OFF = "hover:text-foreground";
const HL_COLOR = "rgba(91,101,119,0.09)";

function NavIcon({ active, children }: { active: boolean; children: ReactNode }) {
	return <span className={cn("shrink-0", active ? "text-brand" : "text-muted")}>{children}</span>;
}

/**
 * 后台侧栏：
 * - 左侧常驻「全部项目」搜索与快捷切换列表 + 新建项目按钮；
 * - 顶部包含「风险与待复核」「用户管理」以及原有「整改表单」「待复核」「每日进度」共存导航；
 * - 底部常驻当前登录账号与「退出登录」。
 */
export function AdminSidebar({ admin, pathname, forms, onLogout }: AdminSidebarProps) {
	const navigate = useNavigate();
	const openPalette = useOpenCommandPalette();
	const projectsRef = useListHighlight<HTMLDivElement>();
	const [projectQuery, setProjectQuery] = useState("");
	const [createProjOpen, setCreateProjOpen] = useState(false);

	const { data: projects = [] } = useAdminProjects("");
	const createProject = useCreateProject();

	const isSuper = admin.role === "super_admin";
	const isRisk = pathname.startsWith("/admin/projects/risk");
	const isUsers = pathname.startsWith("/admin/users");
	const isForms = pathname === "/admin" || pathname.startsWith("/admin/forms");
	const isReports = pathname.startsWith("/admin/reports");
	const isReview = pathname.startsWith("/admin/review");
	const isAccounts = pathname.startsWith("/admin/accounts");

	const rectificationForms = useMemo(() => forms.filter((f) => f.kind !== "project"), [forms]);
	const reviewCount = rectificationForms
		.filter((f) => f.status === "open")
		.reduce((n, f) => n + f.review_count, 0);

	const filteredProjects = useMemo(() => {
		const kw = projectQuery.trim().toLowerCase();
		if (!kw) return projects;
		return projects.filter(
			(p) => p.title.toLowerCase().includes(kw) || p.description.toLowerCase().includes(kw),
		);
	}, [projects, projectQuery]);

	const pill = (on: boolean) =>
		cn(
			"rounded-lg px-2.5 py-1.5 whitespace-nowrap",
			on ? "bg-white shadow-[var(--shadow-soft)]" : "text-muted",
		);

	return (
		<>
			{/* 窄屏顶部条 */}
			<div className="flex items-center justify-between gap-2 px-4 py-3 md:hidden">
				<Link to="/admin" aria-label="Litegrid 首页">
					<LogoMark size={28} />
				</Link>
				<nav
					className="flex items-center gap-1 overflow-x-auto text-[13px]"
					aria-label="主导航"
				>
					<Link to="/admin/projects/risk" className={pill(isRisk)}>
						风险
					</Link>
					<Link to="/admin/users" className={pill(isUsers)}>
						用户
					</Link>
					<Link to="/admin" className={pill(isForms)}>
						表单
					</Link>
					<Link to="/admin/reports" className={pill(isReports)}>
						进度
					</Link>
					<button
						type="button"
						onClick={onLogout}
						aria-label="退出登录"
						className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted"
					>
						<LogOut className="size-4" />
					</button>
				</nav>
			</div>

			<aside
				className="hidden w-[256px] shrink-0 flex-col py-[18px] pr-3.5 pl-4 md:flex"
				aria-label="侧栏"
			>
				<Link to="/admin" className="px-2 pb-[18px]" aria-label="Litegrid 首页">
					<Logo />
				</Link>

				<button
					type="button"
					onClick={openPalette}
					className="mb-3 flex h-8 w-full items-center gap-2 rounded-[9px] bg-paper-2 px-2.5 text-xs text-muted transition-colors hover:bg-mist"
				>
					<Search className="size-3.5" />
					<span className="flex-1 text-left">快速跳转</span>
					<span className="flex gap-[3px]">
						<kbd className="inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-[4px] bg-white px-1 font-mono text-[10px]">
							⌘K
						</kbd>
					</span>
				</button>

				<ListHighlight
					as="nav"
					color={HL_COLOR}
					radius={9}
					className="flex flex-col gap-0.5 text-[13.5px]"
					aria-label="主导航"
				>
					<Link
						to="/admin/projects/risk"
						{...LIST_HIGHLIGHT_ITEM}
						aria-current={isRisk ? "page" : undefined}
						className={cn(NAV_BASE, isRisk ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isRisk}>
							<AlertTriangle className="size-[16px]" />
						</NavIcon>
						<span className="flex-1">风险与待复核</span>
					</Link>
					<Link
						to="/admin/users"
						{...LIST_HIGHLIGHT_ITEM}
						aria-current={isUsers ? "page" : undefined}
						className={cn(NAV_BASE, isUsers ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isUsers}>
							<Users className="size-[16px]" />
						</NavIcon>
						<span className="flex-1">用户管理</span>
					</Link>
					<Link
						to="/admin"
						{...LIST_HIGHLIGHT_ITEM}
						aria-current={isForms ? "page" : undefined}
						className={cn(NAV_BASE, isForms ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isForms}>
							<ClipboardList className="size-[16px]" />
						</NavIcon>
						<span className="flex-1">整改表单</span>
						<span className="num text-xs text-muted">{rectificationForms.length}</span>
					</Link>
					<Link
						to="/admin/review"
						{...LIST_HIGHLIGHT_ITEM}
						aria-current={isReview ? "page" : undefined}
						className={cn(NAV_BASE, isReview ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isReview}>
							<Inbox className="size-[16px]" />
						</NavIcon>
						<span className="flex-1">整改待复核</span>
						{reviewCount > 0 && (
							<span className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-white">
								{reviewCount}
							</span>
						)}
					</Link>
					<Link
						to="/admin/reports"
						{...LIST_HIGHLIGHT_ITEM}
						aria-current={isReports ? "page" : undefined}
						className={cn(NAV_BASE, isReports ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isReports}>
							<BarChart3 className="size-[16px]" />
						</NavIcon>
						<span className="flex-1">每日进度与导出</span>
					</Link>
					{isSuper && (
						<Link
							to="/admin/accounts"
							{...LIST_HIGHLIGHT_ITEM}
							aria-current={isAccounts ? "page" : undefined}
							className={cn(NAV_BASE, isAccounts ? NAV_ON : NAV_OFF)}
						>
							<NavIcon active={isAccounts}>
								<ShieldCheck className="size-[16px]" />
							</NavIcon>
							<span className="flex-1">管理员账号</span>
						</Link>
					)}
				</ListHighlight>

				{/* 全部项目区域（带实时搜索与快速切换） */}
				<div className="mt-5 flex min-h-0 flex-1 flex-col">
					<div className="mx-2 mb-2 flex items-center justify-between">
						<span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
							<FolderKanban className="size-3.5" />
							全部项目（{filteredProjects.length}）
						</span>
						<button
							type="button"
							onClick={() => setCreateProjOpen(true)}
							aria-label="新建项目"
							title="新建大项目"
							className="flex size-6 items-center justify-center rounded-md text-brand hover:bg-mist"
						>
							<Plus className="size-4" />
						</button>
					</div>

					<label className="relative mx-1 mb-2 block">
						<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
						<input
							type="text"
							value={projectQuery}
							onChange={(e) => setProjectQuery(e.target.value)}
							placeholder="搜索项目名称…"
							aria-label="搜索项目"
							className="h-8 w-full rounded-[9px] bg-paper-2 pr-2.5 pl-8 text-xs outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>

					<ScrollArea
						className="min-h-0 flex-1"
						fadeColor="var(--background)"
						viewportRef={projectsRef}
						viewportProps={{
							className: "lg-hl flex flex-col gap-0.5 p-0",
							style: {
								"--hl-color": HL_COLOR,
								"--hl-radius": "9px",
							} as CSSProperties,
						}}
						aria-label="项目列表"
					>
						{filteredProjects.length === 0 && (
							<div className="px-2.5 py-4 text-center text-xs text-muted">
								{projects.length === 0 ? "点击右上角 + 新建项目" : "无匹配项目"}
							</div>
						)}
						{filteredProjects.map((p) => {
							const on = pathname === `/admin/projects/${p.id}`;
							const avg = p.average_progress ?? p.progress.completion_rate ?? 0;
							return (
								<Link
									key={p.id}
									to="/admin/projects/$projectId"
									params={{ projectId: p.id }}
									{...LIST_HIGHLIGHT_ITEM}
									aria-current={on ? "page" : undefined}
									className={cn(NAV_BASE, "text-[13px]", on ? NAV_ON : NAV_OFF)}
								>
									<ProgressRing value={avg / 100} size={15} stroke={2.2} />
									<span className="min-w-0 flex-1 truncate">{p.title}</span>
									<span className="num shrink-0 text-[11.5px] font-semibold text-muted">
										{avg}%
									</span>
								</Link>
							);
						})}
					</ScrollArea>
				</div>

				{/* 底部当前账号与退出登录 */}
				<div className="mt-auto flex items-center gap-2.5 border-t border-[#e2e7ef] px-2 pt-3">
					<span className="font-num flex size-[30px] shrink-0 items-center justify-center rounded-full bg-brand-soft font-semibold text-brand-deep">
						{admin.display_name.slice(0, 1).toUpperCase()}
					</span>
					<span className="min-w-0 flex-1 leading-tight">
						<span className="block truncate text-[13px] font-medium">
							{admin.display_name}
						</span>
						<span className="text-[11.5px] text-muted">
							{isSuper ? "超级管理员" : "管理员"}
						</span>
					</span>
					<button
						type="button"
						onClick={onLogout}
						aria-label="退出登录"
						title="退出登录"
						className="inline-flex h-8 items-center gap-1 rounded-[9px] px-2 text-xs text-muted transition-colors hover:bg-st-rej-soft hover:text-st-rej-fg"
					>
						<LogOut className="size-3.5" />
						<span>退出</span>
					</button>
				</div>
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

import { authKeys, fetchMe, useLogout, useMe } from "@features/auth/api/auth-api";
import { useMyProjects } from "@features/projects/api/projects-api";
import { cn } from "@shared/lib/cn";
import { Logo, LogoMark } from "@shared/ui/Logo";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ScrollArea } from "@shared/ui/ScrollArea";
import {
	createFileRoute,
	Link,
	Outlet,
	redirect,
	useNavigate,
	useRouterState,
} from "@tanstack/react-router";
import { CheckSquare, FolderKanban, LogOut, Menu, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/my")({
	beforeLoad: async ({ context }) => {
		try {
			await context.queryClient.ensureQueryData({
				queryKey: authKeys.me(),
				queryFn: fetchMe,
				staleTime: 60_000,
			});
		} catch {
			throw redirect({ to: "/login", replace: true });
		}
	},
	component: MemberLayout,
});

/**
 * 普通用户统一登录工作台壳（现代工程风深石板灰侧栏 + 移动端抽屉导航）：
 * - 左侧常驻「我的全部待办」+ 带实时搜索的「我参与的项目」列表；
 * - 移动端提供顶部暗色导航条 + 滑出式侧栏抽屉，便于随时切换多个参与项目。
 */
function MemberLayout() {
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const navigate = useNavigate();
	const { data: me } = useMe();
	const { data: projects = [] } = useMyProjects();
	const logout = useLogout();
	const [projQuery, setProjQuery] = useState("");
	const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

	const filteredProjects = useMemo(() => {
		const kw = projQuery.trim().toLowerCase();
		if (!kw) return projects;
		return projects.filter((p) => p.title.toLowerCase().includes(kw));
	}, [projects, projQuery]);

	if (!me) return null;

	const handleLogout = async () => {
		await logout.mutateAsync();
		toast.success("已退出登录");
		await navigate({ to: "/login", replace: true });
	};

	const isTodo = pathname === "/my" || pathname === "/my/";
	const activeProject = projects.find((p) => pathname === `/my/projects/${p.id}`);

	const sidebarContent = (onNavigate?: () => void) => (
		<div className="flex h-full flex-col bg-[#0f172a] text-slate-200">
			<div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-800/90 px-4">
				<Link
					to="/my"
					onClick={onNavigate}
					className="flex items-center gap-2 focus:outline-none"
				>
					<Logo dark size={26} />
					<span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-300">
						成员端
					</span>
				</Link>
				{onNavigate && (
					<button
						type="button"
						onClick={onNavigate}
						aria-label="关闭导航菜单"
						className="flex size-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white"
					>
						<X className="size-4" />
					</button>
				)}
			</div>

			<div className="shrink-0 px-3 pt-3">
				<div className="mb-1.5 px-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
					工作概览
				</div>
				<Link
					to="/my"
					onClick={onNavigate}
					className={cn(
						"flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] transition-colors",
						isTodo
							? "bg-indigo-600 font-medium text-white shadow-xs"
							: "text-slate-300 hover:bg-slate-800/80 hover:text-white",
					)}
				>
					<CheckSquare
						className={cn("size-4 shrink-0", isTodo ? "text-white" : "text-slate-400")}
					/>
					<span className="flex-1 truncate">我的全部待办</span>
				</Link>
			</div>

			<div className="mt-4 flex min-h-0 flex-1 flex-col px-3">
				<div className="mb-2 flex items-center gap-1.5 px-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
					<FolderKanban className="size-3.5" />
					<span>参与的项目 ({filteredProjects.length})</span>
				</div>

				<label className="relative mb-2 block">
					<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-500" />
					<input
						type="text"
						value={projQuery}
						onChange={(e) => setProjQuery(e.target.value)}
						placeholder="搜索项目名称…"
						className="h-8 w-full rounded-md border border-slate-800 bg-slate-900/90 pr-2.5 pl-8 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-500"
					/>
				</label>

				<ScrollArea className="min-h-0 flex-1" aria-label="我的项目列表">
					<div className="flex flex-col gap-0.5 pb-3">
						{filteredProjects.length === 0 && (
							<div className="px-2 py-6 text-center text-xs text-slate-500">
								暂无参与项目
							</div>
						)}
						{filteredProjects.map((p) => {
							const active = pathname === `/my/projects/${p.id}`;
							const avg = p.average_progress ?? 0;
							return (
								<Link
									key={p.id}
									to="/my/projects/$projectId"
									params={{ projectId: p.id }}
									onClick={onNavigate}
									className={cn(
										"flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors",
										active
											? "bg-slate-800 font-medium text-white ring-1 ring-indigo-500/40"
											: "text-slate-300 hover:bg-slate-800/70 hover:text-white",
									)}
								>
									<ProgressRing value={avg / 100} size={15} stroke={2.4} />
									<span className="min-w-0 flex-1 truncate">{p.title}</span>
									<span className="num text-[11.5px] text-slate-400">{avg}%</span>
								</Link>
							);
						})}
					</div>
				</ScrollArea>
			</div>

			{/* 底部用户信息与退出登录 */}
			<div className="mt-auto flex items-center gap-2.5 border-t border-slate-800/90 px-3 py-3">
				<span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-indigo-500/20 text-xs font-bold text-indigo-300 ring-1 ring-indigo-500/30">
					{me.display_name.slice(0, 1)}
				</span>
				<div className="min-w-0 flex-1 leading-tight">
					<div className="truncate text-[13px] font-medium text-slate-100">
						{me.display_name}
					</div>
					<div className="truncate text-[11px] text-slate-400">
						{me.department || "普通成员"}
					</div>
				</div>
				<button
					type="button"
					onClick={() => void handleLogout()}
					title="退出登录"
					aria-label="退出登录"
					className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-slate-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
				>
					<LogOut className="size-3.5" />
					<span className="hidden sm:inline">退出</span>
				</button>
			</div>
		</div>
	);

	return (
		<div className="flex h-dvh min-w-0 flex-col bg-paper md:flex-row">
			{/* 移动端顶部导航条 */}
			<header className="flex h-13 shrink-0 items-center gap-2.5 border-b border-slate-800 bg-[#0f172a] px-3.5 text-white md:hidden">
				<button
					type="button"
					onClick={() => setMobileDrawerOpen(true)}
					aria-label="打开项目与菜单"
					className="flex size-9 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-white"
				>
					<Menu className="size-5" />
				</button>
				<Link to="/my" className="flex min-w-0 flex-1 items-center gap-2">
					<LogoMark size={24} />
					<span className="truncate text-sm font-semibold">
						{activeProject ? activeProject.title : "我的工作台"}
					</span>
				</Link>
				<button
					type="button"
					onClick={() => void handleLogout()}
					aria-label="退出登录"
					className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
				>
					<LogOut className="size-3.5" />
					退出
				</button>
			</header>

			{/* 移动端侧栏滑出抽屉 */}
			{mobileDrawerOpen && (
				<div className="fixed inset-0 z-50 flex md:hidden">
					<div
						className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
						onClick={() => setMobileDrawerOpen(false)}
					/>
					<aside
						aria-label="移动端成员导航"
						className="relative z-10 flex h-full w-[280px] max-w-[85vw] flex-col shadow-2xl"
					>
						{sidebarContent(() => setMobileDrawerOpen(false))}
					</aside>
				</div>
			)}

			{/* 桌面左侧固定深色侧边栏 */}
			<aside
				className="hidden w-[248px] shrink-0 flex-col border-r border-slate-800 md:flex"
				aria-label="普通用户侧栏"
			>
				{sidebarContent()}
			</aside>

			{/* 右侧全铺主工作区 */}
			<div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-paper">
				<main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
					<Outlet />
				</main>
			</div>
		</div>
	);
}

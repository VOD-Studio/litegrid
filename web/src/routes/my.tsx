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
import { CheckSquare, FolderKanban, LogOut, Search } from "lucide-react";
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
 * 普通用户统一登录工作台壳：
 * - 左侧常驻「我的全部待办」+ 带实时搜索的「全部参与项目」侧边栏；
 * - 底部提供退出登录功能；右侧为圆角纯白工作区。
 */
function MemberLayout() {
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const navigate = useNavigate();
	const { data: me } = useMe();
	const { data: projects = [] } = useMyProjects();
	const logout = useLogout();
	const [projQuery, setProjQuery] = useState("");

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

	return (
		<div className="flex h-dvh min-w-0 flex-col bg-paper md:flex-row">
			{/* 移动端顶部条 */}
			<div className="flex items-center justify-between px-4 py-3 md:hidden">
				<Link to="/my" aria-label="我的工作台">
					<LogoMark size={28} />
				</Link>
				<div className="flex items-center gap-2 text-xs">
					<Link
						to="/my"
						className={cn(
							"rounded-lg px-2.5 py-1.5 font-medium",
							isTodo ? "bg-white shadow-xs" : "text-muted",
						)}
					>
						全部待办
					</Link>
					<button
						type="button"
						onClick={() => void handleLogout()}
						className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-st-rej-fg"
					>
						<LogOut className="size-3.5" />
						退出
					</button>
				</div>
			</div>

			{/* 桌面左侧侧边栏 */}
			<aside
				className="hidden w-[252px] shrink-0 flex-col py-[18px] pr-3.5 pl-4 md:flex"
				aria-label="普通用户侧栏"
			>
				<Link to="/my" className="px-2 pb-[18px]">
					<Logo />
				</Link>

				<Link
					to="/my"
					className={cn(
						"mb-4 flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13.5px] transition-colors",
						isTodo
							? "bg-white font-semibold text-foreground shadow-[var(--shadow-soft)]"
							: "text-ink-2 hover:bg-mist/60",
					)}
				>
					<CheckSquare className={cn("size-4", isTodo ? "text-brand" : "text-muted")} />
					<span className="flex-1">我的全部待办</span>
				</Link>

				<div className="mx-2 mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted">
					<FolderKanban className="size-3.5" />
					<span>全部项目（{filteredProjects.length}）</span>
				</div>

				<label className="relative mx-1 mb-2 block">
					<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
					<input
						type="text"
						value={projQuery}
						onChange={(e) => setProjQuery(e.target.value)}
						placeholder="搜索项目名称…"
						className="h-8 w-full rounded-[9px] bg-paper-2 pr-2.5 pl-8 text-xs outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
				</label>

				<ScrollArea
					className="min-h-0 flex-1"
					fadeColor="var(--background)"
					aria-label="我的项目列表"
				>
					<div className="flex flex-col gap-1">
						{filteredProjects.length === 0 && (
							<div className="px-2 py-5 text-center text-xs text-muted">暂无项目</div>
						)}
						{filteredProjects.map((p) => {
							const active = pathname === `/my/projects/${p.id}`;
							const avg = p.average_progress ?? 0;
							return (
								<Link
									key={p.id}
									to="/my/projects/$projectId"
									params={{ projectId: p.id }}
									className={cn(
										"flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13px] transition-colors",
										active
											? "bg-white font-semibold text-brand shadow-[var(--shadow-soft)]"
											: "text-ink-2 hover:bg-mist/60",
									)}
								>
									<ProgressRing value={avg / 100} size={15} stroke={2.2} />
									<span className="min-w-0 flex-1 truncate">{p.title}</span>
									<span className="num text-xs text-muted">{avg}%</span>
								</Link>
							);
						})}
					</div>
				</ScrollArea>

				{/* 底部退出登录 */}
				<div className="mt-auto flex items-center gap-2.5 border-t border-[#e2e7ef] px-2 pt-3">
					<span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-deep">
						{me.display_name.slice(0, 1)}
					</span>
					<div className="min-w-0 flex-1 leading-tight">
						<div className="truncate text-[13px] font-semibold">{me.display_name}</div>
						<div className="truncate text-[11.5px] text-muted">
							{me.department || "普通用户"}
						</div>
					</div>
					<button
						type="button"
						onClick={() => void handleLogout()}
						className="inline-flex h-8 items-center gap-1 rounded-[9px] px-2 text-xs text-muted hover:bg-st-rej-soft hover:text-st-rej-fg"
					>
						<LogOut className="size-3.5" />
						退出
					</button>
				</div>
			</aside>

			{/* 右侧纯白圆角主工作区 */}
			<div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-white md:my-2.5 md:mr-2.5 md:overflow-hidden md:rounded-[18px] md:shadow-[var(--shadow-soft)]">
				<main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
					<Outlet />
				</main>
			</div>
		</div>
	);
}

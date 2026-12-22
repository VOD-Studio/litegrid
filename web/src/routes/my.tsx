import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import { computeTaskAlert, getTaskProgressPct } from "@entities/project/model/deadline";
import {
	authKeys,
	fetchMe,
	useChangeMyPassword,
	useLogout,
	useMe,
} from "@features/auth/api/auth-api";
import { useMyProjects, useMyTasks } from "@features/projects/api/projects-api";
import { cn } from "@shared/lib/cn";
import { Logo, LogoMark } from "@shared/ui/Logo";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import {
	createFileRoute,
	Link,
	Outlet,
	redirect,
	useNavigate,
	useRouterState,
} from "@tanstack/react-router";
import {
	CheckSquare,
	ChevronRight,
	FolderKanban,
	KeyRound,
	LogOut,
	Menu,
	Search,
	X,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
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
 * 普通用户统一登录工作台壳（深石板灰工程风 + 二级项目任务树 + 自助改密 + 移动端抽屉）：
 * - 左侧「工作概览」常驻「我的全部待办」；
 * - 左侧「我的项目」仅展示当前用户实际参与的项目（含按姓名自动关联的扫码任务项目），支持展开直达单条任务详情；
 * - 底部支持查看个人手机号、自助修改登录密码与退出登录。
 */
function MemberLayout() {
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const searchStr = useRouterState({ select: (s) => s.location.searchStr });
	const navigate = useNavigate();
	const { data: me } = useMe();
	const { data: projects = [] } = useMyProjects();
	const { data: allMyTasks = [] } = useMyTasks();
	const logout = useLogout();
	const changePwd = useChangeMyPassword();

	const [projQuery, setProjQuery] = useState("");
	const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});
	const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
	const [pwdModalOpen, setPwdModalOpen] = useState(false);

	const activeTaskId = useMemo(() => new URLSearchParams(searchStr).get("task"), [searchStr]);

	const tasksByProject = useMemo(() => {
		const map = new Map<string, IssueDTO[]>();
		for (const t of allMyTasks) {
			const arr = map.get(t.form_id) ?? [];
			arr.push(t);
			map.set(t.form_id, arr);
		}
		return map;
	}, [allMyTasks]);

	const { filteredProjects, taskMatchedProjectIds } = useMemo(() => {
		const kw = projQuery.trim().toLowerCase();
		if (!kw) {
			return {
				filteredProjects: projects,
				taskMatchedProjectIds: new Set<string>(),
			};
		}
		const matchedByTask = new Set<string>();
		for (const t of allMyTasks) {
			if (t.title.toLowerCase().includes(kw) || t.description.toLowerCase().includes(kw)) {
				matchedByTask.add(t.form_id);
			}
		}
		return {
			filteredProjects: projects.filter(
				(p) => p.title.toLowerCase().includes(kw) || matchedByTask.has(p.id),
			),
			taskMatchedProjectIds: matchedByTask,
		};
	}, [projects, allMyTasks, projQuery]);

	// 打开某个项目时自动展开其任务列表
	useEffect(() => {
		const active = projects.find((p) => pathname === `/my/projects/${p.id}`);
		if (active) {
			setExpandedProjects((prev) =>
				prev[active.id] ? prev : { ...prev, [active.id]: true },
			);
		}
	}, [pathname, projects]);

	if (!me) return null;

	const handleLogout = async () => {
		await logout.mutateAsync();
		toast.success("已退出登录");
		await navigate({ to: "/login", replace: true });
	};

	const isTodo = pathname === "/my" || pathname === "/my/";
	const activeProject = projects.find((p) => pathname === `/my/projects/${p.id}`);
	const kwLower = projQuery.trim().toLowerCase();

	const sidebarContent = (onNavigate?: () => void) => (
		<div className="flex h-full flex-col bg-[#0f172a] text-slate-200 select-none">
			<div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-800/90 px-4">
				<Link
					to="/my"
					onClick={onNavigate}
					className="flex items-center gap-2 focus:outline-none"
				>
					<Logo dark size={26} />
					<span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-300">
						个人看板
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
						"flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors",
						isTodo
							? "bg-indigo-500/20 font-medium text-white shadow-[inset_0_0_0_1px_rgba(129,140,248,0.32)]"
							: "text-slate-300 hover:bg-slate-800/80 hover:text-white",
					)}
				>
					<CheckSquare
						className={cn(
							"size-4 shrink-0",
							isTodo ? "text-indigo-300" : "text-slate-400",
						)}
					/>
					<span className="flex-1 truncate">我的全部待办</span>
					<span className="num rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-400">
						{allMyTasks.length}
					</span>
				</Link>
			</div>

			<div className="mt-4 flex min-h-0 flex-1 flex-col border-t border-slate-800/80 px-3 pt-3">
				<div className="mb-2 flex items-center gap-1.5 px-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
					<FolderKanban className="size-3.5 text-indigo-400" />
					<span>我的项目 ({filteredProjects.length})</span>
				</div>

				<label className="relative mb-2 block">
					<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-500" />
					<input
						type="text"
						value={projQuery}
						onChange={(e) => setProjQuery(e.target.value)}
						placeholder="搜索项目或任务名…"
						aria-label="搜索项目或任务"
						className="h-8 w-full rounded-lg border border-slate-800 bg-slate-900/90 pr-2.5 pl-8 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-500"
					/>
				</label>

				<ScrollArea
					className="min-h-0 flex-1"
					fadeColor="#0f172a"
					viewportClassName="flex flex-col gap-0.5 pb-3"
					aria-label="我的项目列表"
				>
					{filteredProjects.length === 0 && (
						<div className="px-2 py-6 text-center text-xs text-slate-500">
							{projects.length === 0
								? "暂未参与任何项目（扫码加入或由管理员添加后自动显示）"
								: "无匹配项目或任务"}
						</div>
					)}
					{filteredProjects.map((p) => {
						const isActiveProject = pathname === `/my/projects/${p.id}`;
						const avg = p.average_progress ?? 0;
						const projTasks = tasksByProject.get(p.id) ?? [];
						const isExpanded = Boolean(
							expandedProjects[p.id] || taskMatchedProjectIds.has(p.id),
						);
						const titleMatched = !kwLower || p.title.toLowerCase().includes(kwLower);
						const visibleTasks = titleMatched
							? projTasks
							: projTasks.filter(
									(t) =>
										t.title.toLowerCase().includes(kwLower) ||
										t.description.toLowerCase().includes(kwLower),
								);
						const projectRowActive = isActiveProject && !activeTaskId;

						return (
							<div key={p.id} className="space-y-0.5">
								<div
									className={cn(
										"flex h-9 items-center gap-1 rounded-lg px-1.5 text-[13px] transition-colors",
										projectRowActive
											? "bg-indigo-500/20 font-medium text-white shadow-[inset_0_0_0_1px_rgba(129,140,248,0.32)]"
											: isActiveProject
												? "bg-slate-800/75 text-white"
												: "text-slate-300 hover:bg-slate-800/70 hover:text-white",
									)}
								>
									<button
										type="button"
										onClick={() =>
											setExpandedProjects((prev) => ({
												...prev,
												[p.id]: !isExpanded,
											}))
										}
										aria-label={
											isExpanded
												? `收起项目任务：${p.title}`
												: `展开项目任务：${p.title}`
										}
										aria-expanded={isExpanded}
										className="flex size-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-700 hover:text-white"
									>
										<ChevronRight
											className={cn(
												"size-3.5 transition-transform",
												isExpanded && "rotate-90",
											)}
										/>
									</button>
									<Link
										to="/my/projects/$projectId"
										params={{ projectId: p.id }}
										onClick={onNavigate}
										className="flex min-w-0 flex-1 items-center gap-2 py-1"
									>
										<ProgressRing
											value={avg / 100}
											size={15}
											stroke={2.4}
											className={
												isActiveProject
													? "text-indigo-400"
													: "text-slate-400"
											}
										/>
										<span className="min-w-0 flex-1 truncate">{p.title}</span>
										<span className="num pr-1 text-[11px] font-semibold text-slate-400">
											{avg}%
										</span>
									</Link>
								</div>

								{isExpanded && (
									<div className="ml-3.5 space-y-0.5 border-l border-slate-800 pl-2">
										{visibleTasks.length === 0 ? (
											<div className="py-1 pl-1.5 text-[11px] text-slate-500">
												该项目下暂无任务
											</div>
										) : (
											visibleTasks.map((t) => {
												const pct = getTaskProgressPct(t);
												const al = computeTaskAlert(t);
												const isTaskOn =
													isActiveProject && activeTaskId === t.id;
												const dotCls =
													al.level === "completed"
														? "bg-emerald-400"
														: al.level === "overdue" ||
																al.level === "red" ||
																t.status === "rejected"
															? "bg-rose-400"
															: al.level === "yellow" ||
																	t.status === "partial"
																? "bg-amber-400"
																: "bg-indigo-400";
												return (
													<button
														key={t.id}
														type="button"
														onClick={() => {
															onNavigate?.();
															void navigate({
																to: "/my/projects/$projectId",
																params: { projectId: p.id },
																search: { task: t.id },
															});
														}}
														className={cn(
															"flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-[11.5px] transition-colors",
															isTaskOn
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
														<span className="num shrink-0 text-[10.5px] text-slate-400">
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
				</ScrollArea>
			</div>

			{/* 底部用户信息、修改密码与退出登录 */}
			<div className="mt-auto border-t border-slate-800/90 bg-slate-950/60 px-3 py-3">
				<div className="flex items-center gap-2.5">
					<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/20 text-xs font-bold text-indigo-300 ring-1 ring-indigo-500/30">
						{me.display_name.slice(0, 1)}
					</span>
					<div className="min-w-0 flex-1 leading-tight">
						<div className="truncate text-[13px] font-medium text-slate-100">
							{me.display_name}
						</div>
						<div className="num truncate text-[11px] text-slate-400">
							{me.phone || me.department || "普通成员"}
						</div>
					</div>
					<button
						type="button"
						onClick={() => {
							onNavigate?.();
							setPwdModalOpen(true);
						}}
						title="修改登录密码"
						aria-label="修改登录密码"
						className="flex size-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
					>
						<KeyRound className="size-3.5" />
					</button>
					<button
						type="button"
						onClick={() => void handleLogout()}
						title="退出登录"
						aria-label="退出登录"
						className="flex size-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
					>
						<LogOut className="size-3.5" />
					</button>
				</div>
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
					onClick={() => setPwdModalOpen(true)}
					aria-label="修改密码"
					className="flex size-8 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-white"
				>
					<KeyRound className="size-4" />
				</button>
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
						className="relative z-10 flex h-full w-[288px] max-w-[88vw] flex-col shadow-2xl"
					>
						{sidebarContent(() => setMobileDrawerOpen(false))}
					</aside>
				</div>
			)}

			{/* 桌面左侧固定深色侧边栏 */}
			<aside
				className="hidden w-[260px] shrink-0 flex-col border-r border-slate-800 md:flex"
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

			<ChangePasswordModal
				open={pwdModalOpen}
				onClose={() => setPwdModalOpen(false)}
				submitting={changePwd.isPending}
				onSubmit={async (oldPassword, newPassword) => {
					await changePwd.mutateAsync({
						old_password: oldPassword,
						new_password: newPassword,
					});
					toast.success("登录密码已修改");
					setPwdModalOpen(false);
				}}
			/>
		</div>
	);
}

function ChangePasswordModal({
	open,
	onClose,
	submitting,
	onSubmit,
}: {
	open: boolean;
	onClose: () => void;
	submitting: boolean;
	onSubmit: (oldPwd: string, newPwd: string) => Promise<void>;
}) {
	const [oldPwd, setOldPwd] = useState("");
	const [newPwd, setNewPwd] = useState("");
	const [confirmPwd, setConfirmPwd] = useState("");

	useEffect(() => {
		if (!open) return;
		setOldPwd("");
		setNewPwd("");
		setConfirmPwd("");
	}, [open]);

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();
		if (newPwd.length < 6) {
			toast.error("新密码长度至少为 6 位");
			return;
		}
		if (newPwd !== confirmPwd) {
			toast.error("两次输入的新密码不一致");
			return;
		}
		try {
			await onSubmit(oldPwd, newPwd);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "修改密码失败");
		}
	};

	const inputCls =
		"h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand";

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel="修改登录密码"
			side="center"
			width={400}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-border px-5 py-4">
				<h3 className="font-display text-base font-bold">修改登录密码</h3>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-8 items-center justify-center rounded-lg border border-border text-muted hover:bg-paper-2"
				>
					<X className="size-4" />
				</button>
			</div>
			<form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-5 text-xs">
				<label className="block space-y-1">
					<span className="font-semibold">当前密码 *</span>
					<input
						type="password"
						required
						value={oldPwd}
						onChange={(e) => setOldPwd(e.target.value)}
						placeholder="初始密码默认为 123456"
						className={inputCls}
					/>
				</label>
				<label className="block space-y-1">
					<span className="font-semibold">新密码 *</span>
					<input
						type="password"
						required
						minLength={6}
						value={newPwd}
						onChange={(e) => setNewPwd(e.target.value)}
						placeholder="至少 6 位字符"
						className={inputCls}
					/>
				</label>
				<label className="block space-y-1">
					<span className="font-semibold">确认新密码 *</span>
					<input
						type="password"
						required
						minLength={6}
						value={confirmPwd}
						onChange={(e) => setConfirmPwd(e.target.value)}
						placeholder="再次输入新密码"
						className={inputCls}
					/>
				</label>
				<div className="flex justify-end gap-2 pt-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-lg border border-slate-300 bg-white px-4 font-medium text-ink-2 hover:bg-paper-2"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={submitting}
						className="h-9 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "保存中…" : "确认修改"}
					</button>
				</div>
			</form>
		</Sheet>
	);
}

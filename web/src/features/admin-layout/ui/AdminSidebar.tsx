import type { AdminDTO } from "@entities/admin/model/types";
import { useReviewQueue } from "@entities/form/api/review-api";
import type { FormSummaryDTO } from "@entities/form/model/types";
import { useAdminMembersOverview } from "@features/projects/api/members-api";
import { useCreateAdminUser, useProjectRiskOverview } from "@features/projects/api/projects-api";
import { AdminShareDialog } from "@features/projects/ui/AdminShareDialog";
import { cn } from "@shared/lib/cn";
import { DialogShell } from "@shared/ui/DialogShell";
import { Logo, LogoMark } from "@shared/ui/Logo";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
	AlertTriangle,
	ArrowDownUp,
	LayoutGrid,
	LogOut,
	Menu,
	QrCode,
	Search,
	ShieldCheck,
	UserPlus,
	Users,
	X,
} from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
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
 * 管理员看板左侧侧边栏（以「人员列表」为核心）：
 * - 分组 1「工作概览」：工作总览、待办与风险；
 * - 分组 2「人员列表」：支持按姓名/部门/手机号搜索、按部门筛选与「风险优先」排序，
 *   点击任意人员直达其专属工作看板（甘特图 / 任务清单 / 整改表单 / 整改进度），支持一键新增人员；
 * - 分组 3「组织与权限」：用户管理、管理员管理（仅超级管理员可见），并提供当前管理员专属扫码分享入口。
 */
export function AdminSidebar({ admin, pathname, forms, onLogout }: AdminSidebarProps) {
	const navigate = useNavigate();
	const openPalette = useOpenCommandPalette();
	const searchStr = useRouterState({ select: (s) => s.location.searchStr });

	const [memberQuery, setMemberQuery] = useState("");
	const [deptFilter, setDeptFilter] = useState("all");
	const [sortMode, setSortMode] = useState<"default" | "risk">("default");
	const [addMemberOpen, setAddMemberOpen] = useState(false);
	const [shareOpen, setShareOpen] = useState(false);
	const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

	const { data: membersResp } = useAdminMembersOverview();
	const { data: riskIssues = [] } = useProjectRiskOverview();
	const { data: reviewQueue = [] } = useReviewQueue();
	const createUser = useCreateAdminUser();

	const members = membersResp?.items ?? [];
	const adminSharePath = membersResp?.share_path ?? "";
	const activeMembers = useMemo(() => members.filter((m) => !m.disabled), [members]);

	const departments = useMemo(() => {
		const set = new Set<string>();
		for (const m of activeMembers) {
			if (m.department.trim()) set.add(m.department.trim());
		}
		return Array.from(set).sort((a, b) => a.localeCompare(b, "zh-CN"));
	}, [activeMembers]);

	const filteredMembers = useMemo(() => {
		const kw = memberQuery.trim().toLowerCase();
		const list = activeMembers.filter((m) => {
			if (deptFilter !== "all" && m.department.trim() !== deptFilter) return false;
			if (!kw) return true;
			return [m.display_name, m.department, m.phone].some((s) =>
				s.toLowerCase().includes(kw),
			);
		});
		if (sortMode === "risk") {
			return [...list].sort((a, b) => {
				if (b.task_risk_count !== a.task_risk_count) {
					return b.task_risk_count - a.task_risk_count;
				}
				if (b.rect_rejected !== a.rect_rejected) {
					return b.rect_rejected - a.rect_rejected;
				}
				return a.average_progress - b.average_progress;
			});
		}
		return list;
	}, [activeMembers, deptFilter, memberQuery, sortMode]);

	const isSuper = admin.role === "super_admin";
	const isHome = pathname === "/admin" || pathname === "/admin/";
	const isRisk =
		pathname.startsWith("/admin/projects/risk") || pathname.startsWith("/admin/review");
	const isUsers = pathname.startsWith("/admin/users");
	const isAccounts = pathname.startsWith("/admin/accounts");

	const totalAlertCount = riskIssues.length + reviewQueue.length;

	useEffect(() => {
		if (pathname || searchStr) setMobileDrawerOpen(false);
	}, [pathname, searchStr]);

	const currentTitle = useMemo(() => {
		if (isHome) return "工作总览";
		if (isRisk) return "待办与风险";
		if (pathname.startsWith("/admin/reports")) return "报表与导出";
		if (isUsers) return "用户管理";
		if (isAccounts) return "管理员管理";
		const mem = members.find((m) => pathname === `/admin/members/${m.id}`);
		if (mem) return mem.display_name;
		const rectForm = forms.find((f) => pathname.startsWith(`/admin/forms/${f.id}`));
		if (rectForm) return rectForm.title;
		return "LiteGrid";
	}, [pathname, isHome, isRisk, isUsers, isAccounts, members, forms]);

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
					<span className="flex-1 text-left">快速跳转人员或整改表单…</span>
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
						<span className="flex-1 truncate">工作总览</span>
						<span className="num rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-400">
							{activeMembers.length}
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
				</nav>
			</div>

			{/* 分组 2：人员列表（支持搜索、按部门筛选、风险优先排序、点击进入个人工作看板） */}
			<div className="flex min-h-0 flex-1 flex-col border-t border-slate-800/80 px-3 pt-3">
				<div className="mb-2 flex items-center justify-between px-2">
					<span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
						<Users className="size-3.5 text-indigo-400" />
						人员列表 ({filteredMembers.length})
					</span>
					<button
						type="button"
						onClick={() => {
							setMobileDrawerOpen(false);
							setAddMemberOpen(true);
						}}
						aria-label="新增人员"
						title="新增人员"
						className="inline-flex h-6 items-center gap-0.5 rounded-md bg-indigo-500/20 px-1.5 text-[11px] font-medium text-indigo-300 transition-colors hover:bg-indigo-500 hover:text-white"
					>
						<UserPlus className="size-3" />
						<span>新增</span>
					</button>
				</div>

				<label className="relative mb-1.5 block">
					<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-500" />
					<input
						type="text"
						value={memberQuery}
						onChange={(e) => setMemberQuery(e.target.value)}
						placeholder="搜索姓名、部门或手机号…"
						aria-label="搜索人员列表"
						className="h-8 w-full rounded-lg border border-slate-800 bg-slate-900/90 pr-2.5 pl-8 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-indigo-500"
					/>
				</label>

				{/* 部门筛选 + 风险优先排序 */}
				<div className="mb-2 flex items-center gap-1.5">
					{departments.length > 0 && (
						<select
							aria-label="按部门筛选人员"
							value={deptFilter}
							onChange={(e) => setDeptFilter(e.target.value)}
							className="h-7 min-w-0 flex-1 rounded-md border border-slate-800 bg-slate-900/90 px-2 text-[11px] text-slate-300 outline-none focus:border-indigo-500"
						>
							<option value="all">全部部门</option>
							{departments.map((d) => (
								<option key={d} value={d}>
									{d}
								</option>
							))}
						</select>
					)}
					<button
						type="button"
						onClick={() => setSortMode((s) => (s === "default" ? "risk" : "default"))}
						title="切换排序方式"
						className={cn(
							"inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors",
							sortMode === "risk"
								? "border-rose-500/40 bg-rose-500/15 text-rose-300"
								: "border-slate-800 bg-slate-900/90 text-slate-400 hover:border-slate-700 hover:text-slate-200",
						)}
					>
						<ArrowDownUp className="size-3" />
						<span>{sortMode === "risk" ? "风险优先" : "默认序"}</span>
					</button>
				</div>

				<ScrollArea
					className="min-h-0 flex-1"
					fadeColor="#0f172a"
					viewportClassName="flex flex-col gap-1 p-0 pb-2"
					aria-label="人员列表"
				>
					{filteredMembers.length === 0 && (
						<div className="px-2 py-6 text-center text-xs text-slate-500">
							{activeMembers.length === 0
								? "暂无人员，点击上方「新增」添加"
								: "无匹配人员"}
						</div>
					)}
					{filteredMembers.map((m) => {
						const active = pathname === `/admin/members/${m.id}`;
						return (
							<Link
								key={m.id}
								to="/admin/members/$userId"
								params={{ userId: m.id }}
								aria-current={active ? "page" : undefined}
								className={cn(
									"group flex items-center gap-2 rounded-lg px-2 py-2 transition-colors",
									active
										? "bg-indigo-500/20 text-white shadow-[inset_0_0_0_1px_rgba(129,140,248,0.34)]"
										: "text-slate-300 hover:bg-slate-800/80 hover:text-white",
								)}
							>
								<span
									className={cn(
										"flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold",
										active
											? "bg-indigo-500 text-white"
											: "bg-slate-800 text-slate-200 group-hover:bg-slate-700",
									)}
								>
									{m.display_name.slice(0, 1)}
								</span>
								<div className="min-w-0 flex-1 leading-tight">
									<div className="flex items-center gap-1.5">
										<span className="truncate text-[13px] font-medium">
											{m.display_name}
										</span>
										{m.task_risk_count > 0 && (
											<span className="num shrink-0 rounded bg-rose-500/25 px-1 py-0.5 text-[10px] font-semibold text-rose-300">
												{m.task_risk_count} 警
											</span>
										)}
									</div>
									<div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
										<span className="truncate">
											{m.department || "未设部门"}
										</span>
										<span className="text-slate-600">·</span>
										<span className="num shrink-0">{m.task_total} 任务</span>
									</div>
								</div>
								<div className="flex shrink-0 items-center gap-1">
									<ProgressRing
										value={m.average_progress / 100}
										size={16}
										stroke={2.2}
										trackColor="rgba(148,163,184,0.22)"
										color={
											m.average_progress >= 100
												? "#34d399"
												: m.task_risk_count > 0
													? "#fb7185"
													: "#818cf8"
										}
									/>
									<span className="num w-7 text-right text-[10.5px] text-slate-400">
										{m.average_progress}%
									</span>
								</div>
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
				<nav className="flex flex-col gap-0.5" aria-label="权限导航">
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
			<div className="shrink-0 border-t border-slate-800 bg-slate-950/50 px-3.5 py-3">
				<div className="flex items-center gap-2">
					<div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/20 text-xs font-bold text-indigo-300 ring-1 ring-indigo-500/30">
						{admin.display_name.slice(0, 1)}
					</div>
					<div className="min-w-0 flex-1 leading-tight">
						<div className="truncate text-[13px] font-medium text-white">
							{admin.display_name}
						</div>
						<div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
							<span>{isSuper ? "超级管理员" : "管理员"}</span>
							<span>·</span>
							<span className="truncate font-mono">{admin.username}</span>
						</div>
					</div>
					<button
						type="button"
						onClick={() => {
							setMobileDrawerOpen(false);
							setShareOpen(true);
						}}
						aria-label="管理员扫码分享"
						title="我的填报二维码与分享链接"
						className="flex size-8 shrink-0 items-center justify-center rounded-lg text-indigo-300 transition-colors hover:bg-slate-800 hover:text-white"
					>
						<QrCode className="size-4" />
					</button>
					<button
						type="button"
						onClick={onLogout}
						aria-label="退出登录"
						title="退出登录"
						className="flex size-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
					>
						<LogOut className="size-4" />
					</button>
				</div>
			</div>
		</div>
	);

	return (
		<>
			{/* 移动端顶部固定栏 */}
			<header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-[#0f172a] px-3 text-white md:hidden">
				<div className="flex min-w-0 items-center gap-2">
					<button
						type="button"
						onClick={() => setMobileDrawerOpen(true)}
						aria-label="打开导航菜单"
						className="flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
					>
						<Menu className="size-5" />
					</button>
					<LogoMark size={22} />
					<span className="truncate text-sm font-semibold">{currentTitle}</span>
				</div>
				<div className="flex shrink-0 items-center gap-1">
					<button
						type="button"
						onClick={() => setShareOpen(true)}
						aria-label="扫码分享"
						title="管理员专属填报二维码"
						className="flex size-9 items-center justify-center rounded-lg text-indigo-300 hover:bg-slate-800 hover:text-white"
					>
						<QrCode className="size-4" />
					</button>
					<button
						type="button"
						onClick={openPalette}
						aria-label="全局搜索"
						className="flex size-9 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
					>
						<Search className="size-4" />
					</button>
					<button
						type="button"
						onClick={() => setAddMemberOpen(true)}
						aria-label="新增人员"
						className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-xs font-medium text-white hover:bg-indigo-500"
					>
						<UserPlus className="size-3.5" />
						<span>人员</span>
					</button>
				</div>
			</header>

			{/* 移动端抽屉遮罩与侧栏 */}
			{mobileDrawerOpen && (
				<div className="fixed inset-0 z-50 flex md:hidden">
					<button
						type="button"
						aria-label="关闭菜单遮罩"
						onClick={() => setMobileDrawerOpen(false)}
						className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
					/>
					<aside className="relative z-10 flex h-full w-[280px] max-w-[84vw] flex-col shadow-2xl">
						{sidebarContent}
					</aside>
				</div>
			)}

			{/* 桌面端固定左侧侧边栏 */}
			<aside className="hidden h-full w-[256px] shrink-0 flex-col border-r border-slate-800 md:flex">
				{sidebarContent}
			</aside>

			{/* 侧栏快捷新增人员弹窗 */}
			<QuickAddMemberModal
				open={addMemberOpen}
				onClose={() => setAddMemberOpen(false)}
				submitting={createUser.isPending}
				onSubmit={async (payload) => {
					const created = await createUser.mutateAsync(payload);
					toast.success(
						created.reused
							? `已将系统已有用户「${created.display_name}」加入您的管理列表`
							: `已新增人员「${created.display_name}」`,
					);
					setAddMemberOpen(false);
					await navigate({
						to: "/admin/members/$userId",
						params: { userId: created.id },
					});
				}}
			/>

			{/* 管理员专属填报二维码与分享链接弹窗 */}
			<AdminShareDialog
				open={shareOpen}
				onClose={() => setShareOpen(false)}
				sharePath={adminSharePath}
				adminName={admin.display_name}
			/>
		</>
	);
}

function QuickAddMemberModal({
	open,
	onClose,
	submitting,
	onSubmit,
}: {
	open: boolean;
	onClose: () => void;
	submitting?: boolean;
	onSubmit: (payload: {
		display_name: string;
		phone?: string;
		department?: string;
		password?: string;
	}) => Promise<void>;
}) {
	const [name, setName] = useState("");
	const [phone, setPhone] = useState("");
	const [dept, setDept] = useState("");
	const [password, setPassword] = useState("");

	useEffect(() => {
		if (!open) return;
		setName("");
		setPhone("");
		setDept("");
		setPassword("");
	}, [open]);

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();
		if (!name.trim()) {
			toast.error("请输入人员姓名");
			return;
		}
		try {
			await onSubmit({
				display_name: name.trim(),
				phone: phone.trim() || undefined,
				department: dept.trim() || undefined,
				password: password.trim() || undefined,
			});
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "新增人员失败");
		}
	};

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title="新增人员"
			description="填写姓名即可创建；填入手机号后对方可用手机号+密码（默认 123456）登录个人看板。"
			size="sm"
		>
			<form onSubmit={handleSubmit} className="space-y-4 px-1 pb-2">
				<div className="space-y-3">
					<label className="block space-y-1 text-xs">
						<span className="font-semibold text-foreground">姓名 *</span>
						<input
							type="text"
							required
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder="例如：张伟"
							className="h-9 w-full rounded-lg border border-line bg-white px-3 text-xs outline-none focus:border-brand"
						/>
					</label>
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<label className="block space-y-1 text-xs">
							<span className="font-semibold text-foreground">部门 / 岗位</span>
							<input
								type="text"
								value={dept}
								onChange={(e) => setDept(e.target.value)}
								placeholder="例如：研发一组"
								className="h-9 w-full rounded-lg border border-line bg-white px-3 text-xs outline-none focus:border-brand"
							/>
						</label>
						<label className="block space-y-1 text-xs">
							<span className="font-semibold text-foreground">手机号</span>
							<input
								type="text"
								value={phone}
								onChange={(e) => setPhone(e.target.value)}
								placeholder="用于手机号登录（选填）"
								className="h-9 w-full rounded-lg border border-line bg-white px-3 text-xs outline-none focus:border-brand"
							/>
						</label>
					</div>
					<label className="block space-y-1 text-xs">
						<span className="font-semibold text-foreground">初始登录密码</span>
						<input
							type="text"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							placeholder="留空默认 123456"
							className="h-9 w-full rounded-lg border border-line bg-white px-3 text-xs outline-none focus:border-brand"
						/>
					</label>
				</div>

				<div className="flex justify-end gap-2 pt-1">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-lg border border-line bg-white px-4 text-xs font-medium text-foreground hover:bg-paper"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={submitting}
						className="h-9 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "创建中…" : "创建并查看看板"}
					</button>
				</div>
			</form>
		</DialogShell>
	);
}

import type { AdminDTO } from "@entities/admin/model/types";
import type { FormSummaryDTO } from "@entities/form/model/types";
import { cn } from "@shared/lib/cn";
import { Logo, LogoMark } from "@shared/ui/Logo";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { Link } from "@tanstack/react-router";
import { BarChart3, ClipboardList, Inbox, LogOut, Search, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { useOpenCommandPalette } from "./CommandPalette";

export interface AdminSidebarProps {
	admin: AdminDTO;
	pathname: string;
	forms: FormSummaryDTO[];
	onLogout: () => void;
}

const NAV_BASE =
	"flex h-9 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-ink-2 transition-colors";
const NAV_ON = "bg-white font-medium text-foreground shadow-[var(--shadow-soft)]";
const NAV_OFF = "hover:bg-[rgba(115,114,108,0.09)] hover:text-foreground";

function NavIcon({ active, children }: { active: boolean; children: ReactNode }) {
	return (
		<span className={cn("shrink-0", active ? "text-clay-strong" : "text-muted")}>
			{children}
		</span>
	);
}

/**
 * 后台侧栏：直接坐在象牙底上，不用边框；导航 + 正在收集的表单（带完成环）+ 账号。
 * 窄屏退化为顶部紧凑条。
 */
export function AdminSidebar({ admin, pathname, forms, onLogout }: AdminSidebarProps) {
	const openPalette = useOpenCommandPalette();
	const isSuper = admin.role === "super_admin";
	const isForms = pathname === "/admin" || pathname.startsWith("/admin/forms");
	const isReports = pathname.startsWith("/admin/reports");
	const isAccounts = pathname.startsWith("/admin/accounts");

	const openForms = forms.filter((f) => f.status === "open");
	const reviewForms = openForms.filter((f) => f.progress.rectified + f.progress.partial > 0);
	const reviewCount = reviewForms.reduce(
		(n, f) => n + f.progress.rectified + f.progress.partial,
		0,
	);
	const pill = (on: boolean) =>
		cn("rounded-lg px-2.5 py-1.5", on ? "bg-white shadow-[var(--shadow-soft)]" : "text-muted");

	return (
		<>
			{/* 窄屏顶部条 */}
			<div className="flex items-center justify-between px-4 py-3 md:hidden">
				<Link to="/admin" aria-label="Litegrid 首页">
					<LogoMark size={28} />
				</Link>
				<nav className="flex items-center gap-1 text-[13px]" aria-label="主导航">
					<Link to="/admin" className={pill(isForms)}>
						表单
					</Link>
					<Link to="/admin/reports" className={pill(isReports)}>
						进度
					</Link>
					{isSuper && (
						<Link to="/admin/accounts" className={pill(isAccounts)}>
							账号
						</Link>
					)}
					<button
						type="button"
						onClick={onLogout}
						aria-label="退出登录"
						className="flex size-8 items-center justify-center rounded-lg text-muted"
					>
						<LogOut className="size-4" />
					</button>
				</nav>
			</div>

			<aside
				className="hidden w-[244px] shrink-0 flex-col py-[18px] pr-3.5 pl-4 md:flex"
				aria-label="侧栏"
			>
				<Link to="/admin" className="px-2 pb-[22px]" aria-label="Litegrid 首页">
					<Logo />
				</Link>

				<button
					type="button"
					onClick={openPalette}
					className="mb-3.5 flex h-9 w-full items-center gap-2.5 rounded-[9px] bg-ivory-2 px-2.5 text-muted transition-colors hover:bg-oat"
				>
					<Search className="size-4" />
					<span className="flex-1 text-left">搜索或跳转</span>
					<span className="flex gap-[3px]">
						<kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] bg-white px-1 font-mono text-[10.5px]">
							⌘
						</kbd>
						<kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] bg-white px-1 font-mono text-[10.5px]">
							K
						</kbd>
					</span>
				</button>

				<nav className="flex flex-col gap-0.5" aria-label="主导航">
					{reviewForms[0] && (
						<Link
							to="/admin/forms/$formId"
							params={{ formId: reviewForms[0].id }}
							search={{ tab: "submissions" }}
							className={cn(NAV_BASE, NAV_OFF)}
						>
							<NavIcon active={false}>
								<Inbox className="size-[17px]" />
							</NavIcon>
							<span className="flex-1">整改可复核</span>
							<span className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-clay px-1.5 text-[11.5px] font-semibold text-white">
								{reviewCount}
							</span>
						</Link>
					)}
					<Link
						to="/admin"
						aria-current={isForms ? "page" : undefined}
						className={cn(NAV_BASE, isForms ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isForms}>
							<ClipboardList className="size-[17px]" />
						</NavIcon>
						<span className="flex-1">整改表单</span>
						<span className="num text-[12.5px] text-muted">{forms.length}</span>
					</Link>
					<Link
						to="/admin/reports"
						aria-current={isReports ? "page" : undefined}
						className={cn(NAV_BASE, isReports ? NAV_ON : NAV_OFF)}
					>
						<NavIcon active={isReports}>
							<BarChart3 className="size-[17px]" />
						</NavIcon>
						<span className="flex-1">每日进度与导出</span>
					</Link>
					{isSuper && (
						<Link
							to="/admin/accounts"
							aria-current={isAccounts ? "page" : undefined}
							className={cn(NAV_BASE, isAccounts ? NAV_ON : NAV_OFF)}
						>
							<NavIcon active={isAccounts}>
								<ShieldCheck className="size-[17px]" />
							</NavIcon>
							<span className="flex-1">管理员</span>
						</Link>
					)}
				</nav>

				{openForms.length > 0 && (
					<>
						<p className="mx-2.5 mt-[26px] mb-2 text-xs text-muted">正在收集</p>
						<div className="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
							{openForms.slice(0, 8).map((f) => {
								const on = pathname.startsWith(`/admin/forms/${f.id}`);
								return (
									<Link
										key={f.id}
										to="/admin/forms/$formId"
										params={{ formId: f.id }}
										aria-current={on ? "page" : undefined}
										className={cn(
											NAV_BASE,
											"text-[13.5px]",
											on ? NAV_ON : NAV_OFF,
										)}
									>
										<ProgressRing
											value={
												f.progress.total
													? f.progress.rectified / f.progress.total
													: 0
											}
											size={15}
											stroke={2.2}
										/>
										<span className="min-w-0 flex-1 truncate">{f.title}</span>
									</Link>
								);
							})}
						</div>
					</>
				)}

				<div className="mt-auto flex items-center gap-2.5 px-2.5 pt-3">
					<span className="font-num flex size-[30px] items-center justify-center rounded-full bg-oat-2 font-semibold text-ink-2">
						{admin.display_name.slice(0, 1).toUpperCase()}
					</span>
					<span className="min-w-0 flex-1 leading-tight">
						<span className="block truncate font-medium">{admin.display_name}</span>
						<span className="text-xs text-muted">
							{isSuper ? "超级管理员" : "管理员"}
						</span>
					</span>
					<button
						type="button"
						onClick={onLogout}
						aria-label="退出登录"
						className="flex size-8 items-center justify-center rounded-[9px] text-muted transition-colors hover:bg-oat hover:text-foreground"
					>
						<LogOut className="size-4" />
					</button>
				</div>
			</aside>
		</>
	);
}

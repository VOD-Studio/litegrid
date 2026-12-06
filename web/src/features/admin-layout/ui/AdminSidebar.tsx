import type { AdminDTO } from "@entities/admin/model/types";
import type { FormStatus, FormSummaryDTO } from "@entities/form/model/types";
import { Button } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { Link } from "@tanstack/react-router";
import {
	BarChart3,
	ClipboardList,
	LogOut,
	PanelLeftClose,
	PanelLeftOpen,
	Plus,
	ShieldCheck,
} from "lucide-react";
import { useAdminSidebarStore } from "../model/sidebar-store";

export interface AdminSidebarProps {
	admin: AdminDTO;
	pathname: string;
	forms: FormSummaryDTO[];
	activeStatus: "" | FormStatus;
	onSelectStatus: (status: "" | FormStatus) => void;
	onCreateNew: () => void;
	onLogout: () => void;
}

/**
 * 后台双栏侧栏（参照 violet 工具方言：最左深色图标轨 + 次级浅灰分区面板），
 * 桌面端支持收起分区面板，窄屏自动切为顶部紧凑导航栏。
 */
export function AdminSidebar({
	admin,
	pathname,
	forms,
	activeStatus,
	onSelectStatus,
	onCreateNew,
	onLogout,
}: AdminSidebarProps) {
	const collapsed = useAdminSidebarStore((s) => s.collapsed);
	const toggle = useAdminSidebarStore((s) => s.toggle);

	const isFormsSection = pathname === "/admin" || pathname.startsWith("/admin/forms");
	const isReportsSection = pathname.startsWith("/admin/reports");
	const isAccountsSection = pathname.startsWith("/admin/accounts");

	const openCount = forms.filter((f) => f.status === "open").length;
	const draftCount = forms.filter((f) => f.status === "draft").length;
	const closedCount = forms.filter((f) => f.status === "closed").length;

	const filterRows: Array<{ key: "" | FormStatus; label: string; count: number }> = [
		{ key: "", label: "全部表单", count: forms.length },
		{ key: "open", label: "收集中", count: openCount },
		{ key: "draft", label: "草稿", count: draftCount },
		{ key: "closed", label: "已关闭", count: closedCount },
	];

	const recentForms = forms.slice(0, 4);

	return (
		<>
			{/* 移动端顶部紧凑条 */}
			<div className="flex items-center justify-between border-b border-zinc-200/80 bg-zinc-950 px-3.5 py-2.5 text-white md:hidden">
				<Link to="/admin" className="flex items-center gap-2">
					<div className="flex size-7 items-center justify-center rounded-lg bg-white text-[11px] font-bold text-zinc-950">
						LG
					</div>
					<span className="text-sm font-semibold tracking-tight">Litegrid</span>
				</Link>
				<div className="flex items-center gap-1">
					<Link
						to="/admin"
						className={cn(
							"inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium",
							isFormsSection ? "bg-white/15 text-white" : "text-zinc-400",
						)}
					>
						<ClipboardList className="size-3.5" />
						表单
					</Link>
					<Link
						to="/admin/reports"
						className={cn(
							"inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium",
							isReportsSection ? "bg-white/15 text-white" : "text-zinc-400",
						)}
					>
						<BarChart3 className="size-3.5" />
						进度导出
					</Link>
					{admin.role === "super_admin" && (
						<Link
							to="/admin/accounts"
							className={cn(
								"inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium",
								isAccountsSection ? "bg-white/15 text-white" : "text-zinc-400",
							)}
						>
							<ShieldCheck className="size-3.5" />
							账号
						</Link>
					)}
					<button
						type="button"
						onClick={onLogout}
						className="flex size-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"
						aria-label="退出登录"
					>
						<LogOut className="size-4" />
					</button>
				</div>
			</div>

			{/* 桌面端：深色图标轨 + 分区面板 */}
			<aside className="hidden shrink-0 items-stretch gap-2.5 py-3 pl-3 md:flex">
				{/* 深色图标轨 */}
				<div className="lg-admin-rail flex w-14 shrink-0 flex-col items-center rounded-2xl py-3 shadow-xs">
					<Link
						to="/admin"
						title="Litegrid 整改表单"
						className="flex size-9 items-center justify-center rounded-xl bg-white text-xs font-bold tracking-tight text-zinc-950 shadow-xs"
					>
						LG
					</Link>

					<div className="my-3 h-px w-6 bg-white/12" />

					<nav className="flex flex-1 flex-col items-center gap-1.5" aria-label="主导航">
						<Link
							to="/admin"
							title="整改表单"
							data-active={isFormsSection}
							className="lg-admin-rail__btn flex size-10 items-center justify-center rounded-xl"
						>
							<ClipboardList className="size-[18px]" />
						</Link>

						<Link
							to="/admin/reports"
							title="每日进度与导出"
							data-active={isReportsSection}
							className="lg-admin-rail__btn flex size-10 items-center justify-center rounded-xl"
						>
							<BarChart3 className="size-[18px]" />
						</Link>

						{admin.role === "super_admin" && (
							<Link
								to="/admin/accounts"
								title="管理员账号"
								data-active={isAccountsSection}
								className="lg-admin-rail__btn flex size-10 items-center justify-center rounded-xl"
							>
								<ShieldCheck className="size-[18px]" />
							</Link>
						)}
					</nav>

					<div className="mt-auto flex flex-col items-center gap-2">
						{isFormsSection && (
							<button
								type="button"
								onClick={toggle}
								title={collapsed ? "展开侧栏面板" : "收起侧栏面板"}
								aria-label={collapsed ? "展开侧栏面板" : "收起侧栏面板"}
								className="lg-admin-rail__btn flex size-9 items-center justify-center rounded-xl"
							>
								{collapsed ? (
									<PanelLeftOpen className="size-4" />
								) : (
									<PanelLeftClose className="size-4" />
								)}
							</button>
						)}

						<div
							title={`${admin.display_name}（${admin.role === "super_admin" ? "超级管理员" : "管理员"}）`}
							className="flex size-8 items-center justify-center rounded-full bg-white/14 text-xs font-semibold text-white"
						>
							{admin.display_name.slice(0, 1).toUpperCase()}
						</div>

						<button
							type="button"
							onClick={onLogout}
							title="退出登录"
							aria-label="退出登录"
							className="lg-admin-rail__btn flex size-9 items-center justify-center rounded-xl"
						>
							<LogOut className="size-4" />
						</button>
					</div>
				</div>

				{/* 次级分区面板（仅在表单模块且未收起时展示） */}
				{isFormsSection && !collapsed && (
					<div className="flex w-[216px] shrink-0 flex-col rounded-2xl border border-zinc-200/80 bg-[#f7f7f8] p-3">
						<div className="px-2 pt-1 pb-3">
							<p className="text-sm font-semibold tracking-tight text-zinc-900">
								整改表单
							</p>
							<p className="mt-0.5 text-[11px] text-zinc-500">
								{forms.length} 个表单 · {openCount} 个收集中
							</p>
						</div>

						<div className="space-y-0.5">
							{filterRows.map((row) => {
								const selected = pathname === "/admin" && activeStatus === row.key;
								return (
									<button
										key={row.key || "all"}
										type="button"
										onClick={() => onSelectStatus(row.key)}
										className={cn(
											"flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-[13px] transition",
											selected
												? "bg-white font-semibold text-zinc-950 shadow-2xs ring-1 ring-zinc-200/80"
												: "text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-900",
										)}
									>
										<span>{row.label}</span>
										<span
											className={cn(
												"text-xs tabular-nums",
												selected ? "text-zinc-700" : "text-zinc-400",
											)}
										>
											{row.count}
										</span>
									</button>
								);
							})}
						</div>

						{recentForms.length > 0 && (
							<div className="mt-5 flex min-h-0 flex-1 flex-col">
								<p className="px-2.5 pb-1.5 text-[11px] font-medium text-zinc-400">
									最近打开
								</p>
								<div className="space-y-0.5 overflow-y-auto">
									{recentForms.map((item) => {
										const targetHref =
											item.status === "draft"
												? `/admin/forms/${item.id}/setup`
												: `/admin/forms/${item.id}`;
										const isCurrent = pathname.startsWith(
											`/admin/forms/${item.id}`,
										);
										return (
											<Link
												key={item.id}
												to={targetHref}
												className={cn(
													"flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs transition",
													isCurrent
														? "bg-white font-medium text-zinc-950 shadow-2xs ring-1 ring-zinc-200/80"
														: "text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-900",
												)}
											>
												<span
													className={cn(
														"size-1.5 shrink-0 rounded-full",
														item.status === "open"
															? "bg-emerald-500"
															: item.status === "draft"
																? "bg-zinc-400"
																: "bg-zinc-300",
													)}
												/>
												<span className="truncate">{item.title}</span>
											</Link>
										);
									})}
								</div>
							</div>
						)}

						<div className="mt-auto pt-3">
							<Button
								fullWidth
								onPress={onCreateNew}
								className="h-9 rounded-xl bg-zinc-900 text-xs font-medium text-white hover:bg-zinc-800"
							>
								<Plus className="size-3.5" />
								新建表单
							</Button>
						</div>
					</div>
				)}
			</aside>
		</>
	);
}

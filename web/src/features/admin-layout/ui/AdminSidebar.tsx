import type { AdminDTO } from "@entities/admin/model/types";
import { cn } from "@shared/lib/cn";
import { Link } from "@tanstack/react-router";
import { ClipboardCheck, LogOut, PanelLeftClose, PanelLeftOpen, ShieldCheck } from "lucide-react";
import { useAdminSidebarStore } from "../model/sidebar-store";

export interface AdminSidebarProps {
	admin: AdminDTO;
	pathname: string;
	onLogout: () => void;
}

/**
 * 后台侧栏导航（参考 violet 侧栏 + 移动端顶部紧凑条），
 * 桌面端支持折叠收起，窄屏自动切为顶部导航条便于手机端现场巡检操作。
 */
export function AdminSidebar({ admin, pathname, onLogout }: AdminSidebarProps) {
	const collapsed = useAdminSidebarStore((s) => s.collapsed);
	const toggle = useAdminSidebarStore((s) => s.toggle);

	const navItems = [
		{
			to: "/admin" as const,
			label: "整改表单",
			icon: ClipboardCheck,
			active: pathname === "/admin" || pathname.startsWith("/admin/forms"),
		},
		...(admin.role === "super_admin"
			? [
					{
						to: "/admin/accounts" as const,
						label: "管理员账号",
						icon: ShieldCheck,
						active: pathname.startsWith("/admin/accounts"),
					},
				]
			: []),
	];

	return (
		<>
			{/* 移动端顶部紧凑栏 */}
			<div className="flex items-center justify-between border-b border-zinc-200/80 bg-white px-4 py-2.5 md:hidden">
				<div className="flex items-center gap-2">
					<div className="flex size-8 items-center justify-center rounded-xl bg-zinc-900 text-xs font-bold text-white">
						LG
					</div>
					<span className="text-sm font-semibold tracking-tight text-zinc-900">
						Litegrid
					</span>
				</div>
				<div className="flex items-center gap-1.5">
					{navItems.map((item) => {
						const Icon = item.icon;
						return (
							<Link
								key={item.to}
								to={item.to}
								className={cn(
									"inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
									item.active
										? "bg-zinc-900 text-white"
										: "text-zinc-600 hover:bg-zinc-100",
								)}
							>
								<Icon className="size-3.5" />
								<span>{item.label}</span>
							</Link>
						);
					})}
					<button
						type="button"
						onClick={onLogout}
						className="flex size-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
						aria-label="退出登录"
					>
						<LogOut className="size-4" />
					</button>
				</div>
			</div>

			{/* 桌面端可折叠侧栏 */}
			<aside
				className={cn(
					"hidden shrink-0 flex-col py-4 pl-3.5 transition-[width] duration-200 md:flex",
					collapsed ? "w-[74px]" : "w-60",
				)}
			>
				<div className="flex items-center justify-between px-2 pb-5">
					<Link to="/admin" className="flex items-center gap-2.5 overflow-hidden">
						<div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-xs font-bold tracking-wider text-white shadow-xs">
							LG
						</div>
						{!collapsed && (
							<div className="min-w-0">
								<p className="truncate text-sm font-semibold tracking-tight text-zinc-900">
									Litegrid
								</p>
								<p className="truncate text-[11px] text-zinc-500">整改收集工作台</p>
							</div>
						)}
					</Link>
					{!collapsed && (
						<button
							type="button"
							onClick={toggle}
							className="flex size-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
							aria-label="收起侧栏"
						>
							<PanelLeftClose className="size-4" />
						</button>
					)}
				</div>

				{collapsed && (
					<div className="mb-3 flex justify-center">
						<button
							type="button"
							onClick={toggle}
							className="flex size-9 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
							aria-label="展开侧栏"
						>
							<PanelLeftOpen className="size-4" />
						</button>
					</div>
				)}

				<nav className="flex flex-1 flex-col gap-1 px-1" aria-label="后台导航">
					{navItems.map((item) => {
						const Icon = item.icon;
						return (
							<Link
								key={item.to}
								to={item.to}
								title={item.label}
								className={cn(
									"flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition",
									collapsed && "justify-center px-0",
									item.active
										? "bg-white text-zinc-950 shadow-2xs ring-1 ring-zinc-200/90"
										: "text-zinc-600 hover:bg-zinc-200/55 hover:text-zinc-900",
								)}
							>
								<Icon className="size-4 shrink-0" />
								{!collapsed && <span className="truncate">{item.label}</span>}
							</Link>
						);
					})}
				</nav>

				<div className="mt-auto border-t border-zinc-200/80 pt-3">
					<div
						className={cn(
							"flex items-center gap-2.5 rounded-xl px-2 py-2",
							collapsed && "flex-col justify-center",
						)}
					>
						<div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-900/10 text-xs font-semibold text-zinc-800">
							{admin.display_name.slice(0, 1).toUpperCase()}
						</div>
						{!collapsed && (
							<div className="min-w-0 flex-1">
								<p className="truncate text-xs font-semibold text-zinc-900">
									{admin.display_name}
								</p>
								<p className="truncate text-[11px] text-zinc-500">
									{admin.role === "super_admin" ? "超级管理员" : "管理员"}
								</p>
							</div>
						)}
						<button
							type="button"
							onClick={onLogout}
							title="退出登录"
							aria-label="退出登录"
							className="flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
						>
							<LogOut className="size-4" />
						</button>
					</div>
				</div>
			</aside>
		</>
	);
}

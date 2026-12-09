import { useAdminForms } from "@features/admin-forms/api/forms-api";
import { AdminSidebar } from "@features/admin-layout/ui/AdminSidebar";
import { CommandPaletteProvider } from "@features/admin-layout/ui/CommandPalette";
import { AdminHeaderActionSlotProvider } from "@features/admin-layout/ui/PageShell";
import { authKeys, fetchMe, useLogout, useMe } from "@features/auth/api/auth-api";
import {
	createFileRoute,
	Outlet,
	redirect,
	useNavigate,
	useRouterState,
} from "@tanstack/react-router";
import { toast } from "sonner";

export const Route = createFileRoute("/admin")({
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
	component: AdminLayout,
});

/**
 * 管理后台主壳：页面底色上的无边框侧栏 + 白色纸面工作区（仅 shadow-soft 分层）。
 * 新建 / 继续设置表单是专注任务，全屏展示、不带侧栏。
 */
function AdminLayout() {
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const navigate = useNavigate();
	const { data: admin } = useMe();
	const { data: allForms = [] } = useAdminForms("", "");
	const logout = useLogout();

	if (!admin) return null;

	const handleLogout = async () => {
		await logout.mutateAsync();
		toast.success("已退出登录");
		await navigate({ to: "/login", replace: true });
	};

	const focusMode = pathname.endsWith("/forms/new") || pathname.endsWith("/setup");

	return (
		<CommandPaletteProvider forms={allForms} isSuperAdmin={admin.role === "super_admin"}>
			{focusMode ? (
				<div className="flex h-dvh min-w-0 flex-col bg-paper">
					<Outlet />
				</div>
			) : (
				<div className="flex h-dvh min-w-0 flex-col bg-paper md:flex-row">
					<AdminSidebar
						admin={admin}
						pathname={pathname}
						forms={allForms}
						onLogout={() => void handleLogout()}
					/>
					<div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white md:my-2.5 md:mr-2.5 md:overflow-hidden md:rounded-[18px] md:shadow-[var(--shadow-soft)]">
						<AdminHeaderActionSlotProvider slot={null}>
							<main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
								<Outlet />
							</main>
						</AdminHeaderActionSlotProvider>
					</div>
				</div>
			)}
		</CommandPaletteProvider>
	);
}

import { useAdminForms } from "@features/admin-forms/api/forms-api";
import { AdminSidebar } from "@features/admin-layout/ui/AdminSidebar";
import { CommandPaletteProvider } from "@features/admin-layout/ui/CommandPalette";
import { AdminHeaderActionSlotProvider } from "@features/admin-layout/ui/PageShell";
import { authKeys, fetchMe, useLogout, useMe } from "@features/auth/api/auth-api";
import { TopProgress } from "@shared/ui/Loading";
import { useIsFetching } from "@tanstack/react-query";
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
			const me = await context.queryClient.ensureQueryData({
				queryKey: authKeys.me(),
				queryFn: fetchMe,
				staleTime: 60_000,
			});
			if (me.role === "member") {
				throw redirect({ to: "/my", replace: true });
			}
		} catch (err) {
			if (err && typeof err === "object" && "to" in err) throw err;
			throw redirect({ to: "/login", replace: true });
		}
	},
	component: AdminLayout,
});

/**
 * 管理后台主壳（现代极简工程风 · 深石板灰固定侧栏 + 平铺高密度工作区）。
 * 新建 / 继续设置整改表单保持专注模式全屏展示。
 */
function AdminLayout() {
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const navigate = useNavigate();
	const { data: admin } = useMe();
	const { data: allForms = [] } = useAdminForms("", "");
	const logout = useLogout();
	const firstLoads = useIsFetching({ predicate: (q) => q.state.data === undefined });
	const routePending = useRouterState({ select: (s) => s.status === "pending" });
	const busy = firstLoads > 0 || routePending;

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
				<div className="relative flex h-dvh min-w-0 flex-col bg-background">
					<TopProgress active={busy} />
					<Outlet />
				</div>
			) : (
				<div className="flex h-dvh min-w-0 flex-col bg-background md:flex-row">
					<AdminSidebar
						admin={admin}
						pathname={pathname}
						forms={allForms}
						onLogout={() => void handleLogout()}
					/>
					<div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background">
						<TopProgress active={busy} />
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

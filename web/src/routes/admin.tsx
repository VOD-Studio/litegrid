import { AdminSidebar } from "@features/admin-layout/ui/AdminSidebar";
import { AdminHeaderActionSlotProvider } from "@features/admin-layout/ui/PageShell";
import { authKeys, fetchMe, useLogout, useMe } from "@features/auth/api/auth-api";
import {
	createFileRoute,
	Outlet,
	redirect,
	useNavigate,
	useRouterState,
} from "@tanstack/react-router";
import { useState } from "react";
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

function resolvePageTitle(pathname: string): string {
	if (pathname.startsWith("/admin/accounts")) return "管理员账号";
	if (pathname.startsWith("/admin/forms/")) return "表单整改工作台";
	return "整改表单管理";
}

/** 管理后台主壳（参考 violet AdminLayout：浅灰画布 + 左侧可折叠侧栏 + 右侧圆角卡片工作区 + 顶栏操作插槽）。 */
function AdminLayout() {
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const navigate = useNavigate();
	const { data: admin } = useMe();
	const logout = useLogout();
	const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);

	if (!admin) return null;

	const title = resolvePageTitle(pathname);

	const handleLogout = async () => {
		await logout.mutateAsync();
		toast.success("已退出登录");
		await navigate({ to: "/login", replace: true });
	};

	return (
		<div className="flex h-dvh min-w-0 flex-col bg-[#f4f5f7] md:flex-row">
			<AdminSidebar admin={admin} pathname={pathname} onLogout={() => void handleLogout()} />

			<div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white md:my-3.5 md:mr-3.5 md:ml-3 md:overflow-hidden md:rounded-2xl md:border md:border-zinc-200/80 md:shadow-xs">
				<header className="flex shrink-0 flex-wrap items-center gap-3 px-4 pt-4 pb-2 md:px-8 md:pt-6">
					<h1 className="shrink-0 text-xl font-semibold tracking-tight text-zinc-900 md:text-2xl">
						{title}
					</h1>
					<div className="ml-auto flex flex-wrap items-center justify-end gap-2">
						<div ref={setHeaderSlot} className="contents" />
					</div>
				</header>

				<AdminHeaderActionSlotProvider slot={headerSlot}>
					<main className="min-h-0 min-w-0 flex-1 overflow-hidden">
						<Outlet />
					</main>
				</AdminHeaderActionSlotProvider>
			</div>
		</div>
	);
}

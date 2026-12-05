import type { FormStatus } from "@entities/form/model/types";
import { useAdminForms } from "@features/admin-forms/api/forms-api";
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

/** 管理后台主壳（参照 violet 工具方言：浅灰画布 + 深色图标轨 + 分区面板 + 右侧白色圆角工作区）。 */
function AdminLayout() {
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const searchStr = useRouterState({ select: (s) => s.location.searchStr });
	const navigate = useNavigate();
	const { data: admin } = useMe();
	const { data: allForms = [] } = useAdminForms("", "");
	const logout = useLogout();

	if (!admin) return null;

	const params = new URLSearchParams(searchStr);
	const rawStatus = params.get("status");
	const activeStatus: "" | FormStatus =
		rawStatus === "open" || rawStatus === "draft" || rawStatus === "closed" ? rawStatus : "";

	const handleLogout = async () => {
		await logout.mutateAsync();
		toast.success("已退出登录");
		await navigate({ to: "/login", replace: true });
	};

	const handleSelectStatus = (status: "" | FormStatus) => {
		void navigate({
			to: "/admin",
			search: status ? { status } : {},
		});
	};

	const handleCreateNew = () => {
		void navigate({ to: "/admin/forms/new" });
	};

	return (
		<div className="flex h-dvh min-w-0 flex-col bg-[#f1f2f4] md:flex-row">
			<AdminSidebar
				admin={admin}
				pathname={pathname}
				forms={allForms}
				activeStatus={activeStatus}
				onSelectStatus={handleSelectStatus}
				onCreateNew={handleCreateNew}
				onLogout={() => void handleLogout()}
			/>

			<div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white md:my-3 md:mr-3 md:ml-2.5 md:overflow-hidden md:rounded-2xl md:border md:border-zinc-200/80 md:shadow-2xs">
				<AdminHeaderActionSlotProvider slot={null}>
					<main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
						<Outlet />
					</main>
				</AdminHeaderActionSlotProvider>
			</div>
		</div>
	);
}

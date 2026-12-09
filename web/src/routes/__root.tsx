import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet, useRouterState } from "@tanstack/react-router";
import { Toaster } from "sonner";

export interface RouterContext {
	queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
	component: RootLayout,
});

function RootLayout() {
	// 分享填报页在手机上用，通知从顶部出现以免挡住底部操作；后台在右下角堆叠
	const isPublic = useRouterState({ select: (s) => s.location.pathname.startsWith("/f/") });
	return (
		<>
			<Outlet />
			<Toaster
				position={isPublic ? "top-center" : "bottom-right"}
				gap={10}
				toastOptions={{
					style: {
						background: "#141413",
						color: "#f5f4ed",
						border: "none",
						borderRadius: 14,
						boxShadow: "var(--shadow-soft)",
						fontFamily: "inherit",
					},
				}}
			/>
		</>
	);
}

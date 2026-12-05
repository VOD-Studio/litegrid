import { createFileRoute, redirect } from "@tanstack/react-router";

/** 无前台门户，访问根路径直接进入管理后台（未登录由后台守卫跳转登录页）。 */
export const Route = createFileRoute("/")({
	beforeLoad: () => {
		throw redirect({ to: "/admin", replace: true });
	},
});

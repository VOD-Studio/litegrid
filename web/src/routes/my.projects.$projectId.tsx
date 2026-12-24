import { createFileRoute, redirect } from "@tanstack/react-router";

/** 历史单工作路由兼容重定向至一体化个人看板 */
export const Route = createFileRoute("/my/projects/$projectId")({
	beforeLoad: () => {
		throw redirect({ to: "/my", replace: true });
	},
	component: () => null,
});

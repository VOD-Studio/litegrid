import { PublicProjectExperience } from "@features/projects/ui/PublicProjectExperience";
import { createFileRoute } from "@tanstack/react-router";

interface PublicProjectSearch {
	a?: string;
}

export const Route = createFileRoute("/p/$token")({
	validateSearch: (search: Record<string, unknown>): PublicProjectSearch => ({
		a: typeof search.a === "string" && search.a.trim() ? search.a.trim() : undefined,
	}),
	component: PublicProjectPage,
});

/** 免登录二维码 / 分享链接项目工作台入口（支持 ?a=<assigneeId> 成员直达） */
function PublicProjectPage() {
	const { token } = Route.useParams();
	const { a } = Route.useSearch();
	return <PublicProjectExperience token={token} initialAssigneeId={a} />;
}

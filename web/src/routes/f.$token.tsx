import { PublicRectifyExperience } from "@features/public-rectify/ui/PublicRectifyExperience";
import { createFileRoute } from "@tanstack/react-router";

interface PublicFormSearch {
	a?: string;
}

export const Route = createFileRoute("/f/$token")({
	validateSearch: (search: Record<string, unknown>): PublicFormSearch => ({
		a: typeof search.a === "string" && search.a.trim() ? search.a.trim() : undefined,
	}),
	component: PublicFormPage,
});

/** 免登录移动端分享填报页（独立极简壳，不套管理后台壳，支持 ?a=<assigneeId> 单人直达）。 */
function PublicFormPage() {
	const { token } = Route.useParams();
	const { a } = Route.useSearch();
	return <PublicRectifyExperience token={token} initialAssigneeId={a} />;
}

import { PublicRectifyExperience } from "@features/public-rectify/ui/PublicRectifyExperience";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const shareSearchSchema = z.object({
	a: z.string().optional(),
});

/** 独立移动端极简分享填报页路由（不套管理后台壳），支持 ?a=<assigneeId> 定向催办直达。 */
export const Route = createFileRoute("/f/$token")({
	validateSearch: shareSearchSchema,
	component: PublicFormRoute,
});

function PublicFormRoute() {
	const { token } = Route.useParams();
	const { a } = Route.useSearch();
	return <PublicRectifyExperience token={token} initialAssigneeId={a} />;
}

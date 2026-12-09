import { ReviewInbox } from "@features/admin-review/ui/ReviewInbox";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/review")({
	component: ReviewInbox,
});

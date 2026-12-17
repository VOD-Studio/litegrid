import { FormComposer } from "@features/admin-forms/ui/FormComposer";
import { createFileRoute } from "@tanstack/react-router";

interface NewFormSearch {
	projectId?: string;
}

export const Route = createFileRoute("/admin/forms/new")({
	validateSearch: (search: Record<string, unknown>): NewFormSearch => ({
		projectId:
			typeof search.projectId === "string" && search.projectId ? search.projectId : undefined,
	}),
	component: NewFormPage,
});

function NewFormPage() {
	const { projectId } = Route.useSearch();
	return <FormComposer parentProjectId={projectId} />;
}

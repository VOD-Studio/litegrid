import { FormComposer } from "@features/admin-forms/ui/FormComposer";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/forms/new")({
	component: NewFormPage,
});

function NewFormPage() {
	return <FormComposer />;
}

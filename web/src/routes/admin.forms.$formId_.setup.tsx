import { useAdminFormDetail } from "@features/admin-forms/api/forms-api";
import { FormComposer } from "@features/admin-forms/ui/FormComposer";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/forms/$formId_/setup")({
	component: FormSetupPage,
});

function FormSetupPage() {
	const { formId } = Route.useParams();
	const { data, isLoading } = useAdminFormDetail(formId);
	if (isLoading || !data) {
		return (
			<div className="flex flex-1 items-center justify-center text-muted">正在打开表单…</div>
		);
	}
	return <FormComposer key={data.form.id} initialForm={data.form} />;
}

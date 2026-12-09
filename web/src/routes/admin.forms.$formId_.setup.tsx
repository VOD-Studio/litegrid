import { useAdminFormDetail } from "@features/admin-forms/api/forms-api";
import { FormComposer } from "@features/admin-forms/ui/FormComposer";
import { PageSkeleton } from "@shared/ui/Loading";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/forms/$formId_/setup")({
	component: FormSetupPage,
});

function FormSetupPage() {
	const { formId } = Route.useParams();
	const { data, isLoading } = useAdminFormDetail(formId);
	if (isLoading || !data) {
		return <PageSkeleton variant="list" label="正在打开表单" />;
	}
	return <FormComposer key={data.form.id} initialForm={data.form} />;
}

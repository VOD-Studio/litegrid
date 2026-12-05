import { useAdminFormDetail } from "@features/admin-forms/api/forms-api";
import { FormSetupWizard } from "@features/admin-forms/ui/FormSetupWizard";
import { Spinner } from "@heroui/react";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/forms/$formId_/setup")({
	component: FormSetupPage,
});

function FormSetupPage() {
	const { formId } = Route.useParams();
	const { data, isLoading } = useAdminFormDetail(formId);

	if (isLoading || !data) {
		return (
			<div className="flex flex-1 items-center justify-center gap-2 text-sm text-zinc-500">
				<Spinner size="sm" />
				正在加载表单配置…
			</div>
		);
	}

	return <FormSetupWizard initialForm={data.form} />;
}

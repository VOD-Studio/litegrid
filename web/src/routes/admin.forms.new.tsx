import { FormSetupWizard } from "@features/admin-forms/ui/FormSetupWizard";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/forms/new")({
	component: NewFormWizardPage,
});

function NewFormWizardPage() {
	return <FormSetupWizard />;
}

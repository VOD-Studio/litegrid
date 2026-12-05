import type { IssueDTO } from "@entities/form/model/types";
import { Button, TextArea } from "@heroui/react";
import { DialogShell } from "@shared/ui/DialogShell";
import { useForm } from "@tanstack/react-form";
import { toast } from "sonner";
import { useRejectIssue } from "../api/forms-api";
import { rejectIssueSchema } from "../model/schema";

export interface RejectIssueDialogProps {
	formId: string;
	issue: IssueDTO | null;
	onClose: () => void;
}

/** 管理员将已整改问题退回重改弹窗 */
export function RejectIssueDialog({ formId, issue, onClose }: RejectIssueDialogProps) {
	const rejectMutation = useRejectIssue(formId);

	const form = useForm({
		defaultValues: { reason: "" },
		validators: { onSubmit: rejectIssueSchema },
		onSubmit: async ({ value }) => {
			if (!issue) return;
			try {
				await rejectMutation.mutateAsync({ issueId: issue.id, reason: value.reason });
				toast.success("已退回重改，责任人打开链接将看到退回提示");
				form.reset();
				onClose();
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "退回失败");
			}
		},
	});

	return (
		<DialogShell
			open={Boolean(issue)}
			onClose={onClose}
			title="退回重改"
			description={
				issue
					? `将「${issue.assignee_name}」的该条问题置为已退回，原整改照片保留便于对照重拍`
					: undefined
			}
			size="sm"
			footer={
				<>
					<Button
						variant="outline"
						onPress={onClose}
						isDisabled={rejectMutation.isPending}
					>
						取消
					</Button>
					<Button
						type="submit"
						form="reject-issue-form"
						variant="danger"
						isDisabled={rejectMutation.isPending}
					>
						{rejectMutation.isPending ? "处理中..." : "确认退回"}
					</Button>
				</>
			}
		>
			<form
				id="reject-issue-form"
				className="space-y-3"
				onSubmit={(e) => {
					e.preventDefault();
					e.stopPropagation();
					void form.handleSubmit();
				}}
			>
				<form.Field name="reason">
					{(field) => (
						<div className="space-y-1.5">
							<label
								htmlFor="reject-reason"
								className="block text-sm font-medium text-zinc-800"
							>
								退回原因（可选，建议写明重拍要求）
							</label>
							<TextArea
								id="reject-reason"
								fullWidth
								rows={3}
								placeholder="例如：照片偏模糊，请补拍整改后正面清晰全景"
								value={field.state.value}
								onChange={(e) => field.handleChange(e.target.value)}
							/>
						</div>
					)}
				</form.Field>
			</form>
		</DialogShell>
	);
}

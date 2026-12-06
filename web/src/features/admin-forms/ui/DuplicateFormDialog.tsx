import type { FormDTO } from "@entities/form/model/types";
import { Button, Checkbox, Input, Label, TextField } from "@heroui/react";
import { DialogShell } from "@shared/ui/DialogShell";
import { Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useDuplicateForm } from "../api/forms-api";

export interface DuplicateFormDialogProps {
	open: boolean;
	onClose: () => void;
	sourceForm: FormDTO;
	onDuplicated?: (created: FormDTO) => void;
}

/** 复制已有表单弹窗：创建为新草稿（生成全新分享链接，不复制访问口令与图片附件）。 */
export function DuplicateFormDialog({
	open,
	onClose,
	sourceForm,
	onDuplicated,
}: DuplicateFormDialogProps) {
	const [title, setTitle] = useState(`${sourceForm.title}（副本）`);
	const [copyAssignees, setCopyAssignees] = useState(true);
	const [copyIssues, setCopyIssues] = useState(false);
	const duplicate = useDuplicateForm();

	const handleSubmit = async () => {
		const trimmed = title.trim();
		if (!trimmed) {
			toast.error("请输入新表单标题");
			return;
		}
		try {
			const created = await duplicate.mutateAsync({
				formId: sourceForm.id,
				title: trimmed,
				copy_assignees: copyAssignees,
				copy_issues: copyIssues,
			});
			toast.success("已复制为新草稿表单");
			onClose();
			onDuplicated?.(created);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "复制表单失败");
		}
	};

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title="复制表单"
			description="新表单将以「草稿」状态创建并生成全新分享链接；不会复制原访问口令与照片文件。"
			size="sm"
			footer={
				<>
					<Button variant="outline" onPress={onClose} isDisabled={duplicate.isPending}>
						取消
					</Button>
					<Button
						variant="primary"
						onPress={() => void handleSubmit()}
						isDisabled={duplicate.isPending || !title.trim()}
					>
						<Copy className="size-3.5" />
						{duplicate.isPending ? "复制中…" : "确认复制"}
					</Button>
				</>
			}
		>
			<div className="space-y-4">
				<TextField fullWidth isRequired value={title} onChange={setTitle}>
					<Label>新表单标题</Label>
					<Input maxLength={120} placeholder="输入副本标题" />
				</TextField>

				<div className="space-y-2.5 rounded-xl border border-border bg-surface-secondary/50 p-3">
					<p className="text-xs font-medium text-foreground">复制内容选项</p>
					<Checkbox isSelected={copyAssignees} onChange={setCopyAssignees}>
						<Checkbox.Content className="flex items-start gap-2">
							<Checkbox.Control className="mt-0.5">
								<Checkbox.Indicator />
							</Checkbox.Control>
							<div className="space-y-0.5">
								<Label className="text-xs font-medium">复制责任人名单</Label>
								<p className="text-[11px] text-muted">
									沿用原表单的全部责任人姓名与区分标签
								</p>
							</div>
						</Checkbox.Content>
					</Checkbox>

					<Checkbox isSelected={copyIssues} onChange={setCopyIssues}>
						<Checkbox.Content className="flex items-start gap-2">
							<Checkbox.Control className="mt-0.5">
								<Checkbox.Indicator />
							</Checkbox.Control>
							<div className="space-y-0.5">
								<Label className="text-xs font-medium">复制问题标题与描述</Label>
								<p className="text-[11px] text-muted">
									仅复制文字文案（重置为待整改，不含原图与整改记录）
								</p>
							</div>
						</Checkbox.Content>
					</Checkbox>
				</div>
			</div>
		</DialogShell>
	);
}
